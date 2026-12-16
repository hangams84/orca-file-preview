/** Draws a HangulDoc. Page view: white pages at Hangul's paper size with every line placed where
 *  Hangul's saved line segments put it (lines are then fitted to the saved width, so a missing
 *  Hancom font does not change line breaks), tables / pictures / text boxes positioned from their
 *  anchors, header / footer, footnotes and page numbers. Pages are painted when they come near
 *  the viewport. Reading view: the same content as flowing text that wraps at the screen width
 *  (the default on phones). All lengths are em of the wrapper: 1em = 1000 HWPUNIT (10 pt). */
import type { PreviewContext } from '../../core/types.ts'
import { bindZoomGestures, clampZoom, createZoom, h, objectUrl } from '../../core/ui.ts'
import { FontBook, fontStack } from './fonts.ts'
import { charSize, estimateMeasure, indentShift, type Measure } from './reflow.ts'
import {
  capTop,
  ctrlIndex,
  floatsInSplit,
  hasLineLayout,
  layoutDoc,
  listHeight,
  objHeight,
  objPosition,
  objWidth,
  placedAsBlock,
  tableGeom,
  type Layout,
  type Page,
  type PlacedObj
} from './layout.ts'
import { BREAK_LABEL, breakBefore, decorAt, decorBounds, leaderPoints, MARK_GLYPH, MEMO, memoPane, memoShape, stackBalloons, type BreakKind, type MarkKind } from './annot.ts'
import { EMPTY_BORDER_FILL, type Border, type BorderFill, type Caption, type CharShape, type HangulDoc, type HeaderFooter, type Obj, type Para, type ParaShape, type Table } from './model.ts'

/** px per em at 100 %: 10 pt. */
const BASE_PX = 40 / 3
/** Headroom above the baseline used by the baseline spacer of each line (HWPUNIT). */
const ASC = 3000
const PAGE_GAP_PX = 14

export const em = (u: number): string => `${Math.round(u) / 1000}em`
const hairline = (mmw: number): string => `max(${Math.round((mmw / 25.4) * 7200) / 1000}em, 0.75px)`

const STYLE = `
.fp-hwp { box-sizing: border-box; padding: 14px 12px 28px; width: max-content; min-width: 100%; }
.fp-hwp .hp-page { position: relative; background: #fff; color: #000; margin: 0 auto ${PAGE_GAP_PX}px; overflow: hidden;
  box-shadow: 0 1px 4px rgba(0,0,0,.28); contain: layout paint; }
.fp-hwp .hl { position: absolute; display: flex; align-items: baseline; white-space: pre; line-height: normal; tab-size: 4em; }
.fp-hwp .hl > i { display: block; width: 0; flex: none; }
.fp-hwp .hl > .ht { flex: none; }
.fp-hwp .hl.c { justify-content: center; } .fp-hwp .hl.r { justify-content: flex-end; }
.fp-hwp .ho { position: absolute; box-sizing: border-box; }
.fp-hwp .hi { display: inline-block; position: relative; vertical-align: baseline; white-space: normal; }
.fp-hwp .hc { position: absolute; box-sizing: border-box; }
.fp-hwp .hd { position: absolute; pointer-events: none; border: 0 solid transparent; }
.fp-hwp .hph { position: absolute; box-sizing: border-box; display: flex; align-items: center; justify-content: center; overflow: hidden;
  border: 1px dashed #8a8f98; background: #f4f5f7; color: #4b5563; text-align: center; font: 0.9em/1.3 system-ui, sans-serif; padding: 0.2em; white-space: normal; }
.fp-hwp .hph b { font-weight: 600; margin-right: .35em; }
.fp-hwp .hp-sep { position: absolute; border-top: 1px solid #000; height: 0; }
.fp-hwp .hp-flow { position: absolute; }
.fp-hwp img.ho { object-fit: fill; }
.fp-hwp .hl .hpre::before { content: attr(data-pre); position: absolute; right: 100%; top: auto; padding-right: .25em; white-space: pre; }
.fp-hwp .hl .hpre { position: static; }
.fp-hwp sup.hn { font-size: .6em; vertical-align: super; line-height: 0; }
/* Tabs: as wide as laid out, with Hangul's leaders (채울 모양) drawn along the baseline. */
.fp-hwp .tb { display: inline-block; height: .32em; vertical-align: baseline; background-repeat: repeat-x; background-position: 0 100%; }
.fp-hwp .tb.l1 { background-image: linear-gradient(currentColor, currentColor); background-size: 100% .06em; background-repeat: no-repeat; }
.fp-hwp .tb.l2 { background-image: radial-gradient(circle, currentColor .055em, transparent .07em); background-size: .3em .14em; }
.fp-hwp .tb.l3 { background-image: radial-gradient(circle, currentColor .045em, transparent .06em); background-size: .2em .12em; }
.fp-hwp .tb.l4 { background-image: repeating-linear-gradient(90deg, currentColor 0 .3em, transparent .3em .42em, currentColor .42em .48em, transparent .48em .6em); background-size: 100% .06em; background-repeat: no-repeat; }
.fp-hwp .tb.l5 { background-image: repeating-linear-gradient(90deg, currentColor 0 .3em, transparent .3em .4em, currentColor .4em .46em, transparent .46em .56em, currentColor .56em .62em, transparent .62em .72em); background-size: 100% .06em; background-repeat: no-repeat; }
.fp-hwp .tb.l6 { background-image: repeating-linear-gradient(90deg, currentColor 0 .5em, transparent .5em .75em); background-size: 100% .06em; background-repeat: no-repeat; }
.fp-hwp .tb.l7 { background-image: radial-gradient(circle, currentColor .09em, transparent .1em); background-size: .4em .22em; }
.fp-hwp .tb.l8, .fp-hwp .tb.l9, .fp-hwp .tb.l10, .fp-hwp .tb.l11 { background-image: linear-gradient(currentColor, currentColor), linear-gradient(currentColor, currentColor);
  background-size: 100% .05em, 100% .05em; background-position: 0 100%, 0 70%; background-repeat: no-repeat; }
.fp-hwp .tb.l9 { background-size: 100% .05em, 100% .1em; } .fp-hwp .tb.l10 { background-size: 100% .1em, 100% .05em; }
.fp-hwp .hr-p.tf { display: flex; align-items: baseline; }
.fp-hwp .hr-p.tf > .tb.fill { flex: 1 1 auto; min-width: 1.5em; margin: 0 .2em; }
/* Reading view */
.fp-hwp.reading { width: auto; min-width: 0; padding: 0; }
.fp-hwp .hr-sec { background: #fff; color: #000; padding: 1.4em 1.3em 2em; margin: 0 0 2px; overflow-wrap: anywhere; }
.fp-hwp .hr-p { margin: 0; white-space: pre-wrap; tab-size: 4em; min-height: 1em; }
.fp-hwp .hr-p.e { min-height: 1.2em; }
.fp-hwp .hr-tw { overflow-x: auto; max-width: 100%; margin: .3em 0; -webkit-overflow-scrolling: touch; }
.fp-hwp table.hr-t { border-collapse: collapse; table-layout: fixed; }
.fp-hwp td.hr-c { box-sizing: border-box; vertical-align: middle; overflow-wrap: anywhere; }
.fp-hwp .hr-img { display: block; max-width: 100%; height: auto; margin: .3em 0; }
.fp-hwp .hr-box { box-sizing: border-box; max-width: 100%; margin: .3em 0; padding: .4em .6em; }
.fp-hwp .hr-ph { display: inline-block; max-width: 100%; box-sizing: border-box; border: 1px dashed #8a8f98; background: #f4f5f7; color: #4b5563;
  font: 0.9em/1.4 system-ui, sans-serif; padding: .25em .6em; margin: .2em 0; white-space: normal; }
>>>

.fp-hwp .hr-notes { margin-top: 1.4em; padding-top: .6em; border-top: 1px solid #999; font-size: .92em; }
.fp-hwp .hr-hf { color: #555; border-bottom: 1px dashed #ccc; margin: 0 0 1em; padding-bottom: .4em; }
.fp-hwp .hr-hf.f { border-bottom: 0; border-top: 1px dashed #ccc; margin: 1.4em 0 0; padding: .4em 0 0; }
.fp-hwp .hr-cap { font-size: .95em; margin: .2em 0 .6em; }
/* Formatting marks (조판 부호): glyphs from CSS so copy and search see only the text. */
.fp-hwp .fm { display: inline-block; width: 0; overflow: visible; white-space: pre; text-decoration: none; font-style: normal; font-weight: 400; }
.fp-hwp .fm::before { content: attr(data-g); color: #2f7ad9; font: .82em/1 system-ui, sans-serif; padding-left: .08em; }
.fp-hwp .fm-s, .fp-hwp .tb.fm-t { position: relative; }
.fp-hwp .fm-s::before { content: '·'; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #2f7ad9; font-weight: 400; font-style: normal; }
.fp-hwp .fm-z { display: inline-block; width: .25em; margin-right: -.25em; }
.fp-hwp .tb.fm-t::before { content: '→'; position: absolute; left: 0; bottom: -.15em; color: #2f7ad9; font: .8em/1 system-ui, sans-serif; }
.fp-hwp .fm-br { position: absolute; height: 0; border-top: 1px dashed #2f7ad9; pointer-events: none; }
.fp-hwp .fm-br > span, .fp-hwp .hr-pb > span { position: absolute; right: 0; top: -.75em; background: #fff; color: #2f7ad9; font: .7em/1.2 system-ui, sans-serif; padding: 0 .3em; }
.fp-hwp:not(.marks) .fm-only, .fp-hwp:not(.marks) .hr-pb > span { display: none; }
.fp-hwp .hr-pb { position: relative; height: 0; border-top: 1px dashed #b8bcc4; margin: 1.2em 0; }
.fp-hwp.marks .hr-pb { border-top-color: #2f7ad9; }
/* Memos (메모): anchors highlighted, balloons in a pane right of the page, leader lines. */
.fp-hwp.memos .mm { background-color: var(--mm, #cfe8c6); box-shadow: 0 -.08em 0 var(--mm, #cfe8c6), 0 .08em 0 var(--mm, #cfe8c6); }
.fp-hwp .mm[data-n] { position: relative; }
.fp-hwp.memos .mm[data-n]::after { content: attr(data-n); position: absolute; left: -.15em; top: -.75em; font: 600 .55em/1 system-ui, sans-serif; color: #3f7a34; }
.fp-hwp .mm.me { display: inline-block; width: 0; height: 1em; border-left: 2px solid #6aa85f; }
.fp-hwp:not(.memos) .mm.me { display: none; }
.fp-hwp .hp-row { display: flex; align-items: stretch; width: max-content; margin: 0 auto; }
.fp-hwp .hp-row > .hp-page { margin: 0 0 ${PAGE_GAP_PX}px; }
.fp-hwp .hm-pane { position: relative; flex: none; margin-bottom: ${PAGE_GAP_PX}px; background: #fff; border-left: 1px dashed #e3e6e1;
  box-shadow: 1px 1px 4px rgba(0,0,0,.2); }
.fp-hwp .hm-b { position: absolute; box-sizing: border-box; padding: .22em .5em .3em; border-style: solid; border-radius: .22em; color: #000;
  line-height: 1.3; overflow: hidden; }
/* The balloon's own font stays at the page's em (its top / left / width are in page em). */
.fp-hwp .hm-b > * { font-size: .9em; }
.fp-hwp .hm-h { display: flex; gap: .4em; align-items: baseline; font: .8em/1.3 system-ui, sans-serif; color: #978d84; margin-bottom: .25em; }
.fp-hwp .hm-h b { color: #fff; background: #6aa85f; border-radius: .7em; min-width: 1.4em; text-align: center; font-weight: 600; padding: 0 .3em; }
.fp-hwp .hm-h .a { color: #333; } .fp-hwp .hm-h .d { margin-left: auto; }
.fp-hwp .hm-b .hr-p { white-space: pre-wrap; }
.fp-hwp svg.hm-l { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; }
.fp-hwp:not(.memos) .hm-pane, .fp-hwp:not(.memos) .hm-b, .fp-hwp:not(.memos) .hm-l, .fp-hwp:not(.memos) .hr-memo { display: none; }
.fp-hwp .hr-memo { max-width: 42em; margin: .25em 0 .5em 1.2em; border-left: 3px solid #b6d7ae; background: #f0ffe9; padding: .3em .6em; border-radius: 0 .3em .3em 0; font-size: .92em; }
.fp-hwp .hr-memo.on { outline: 2px solid #6aa85f; }
.fp-hwp.reading.memos .mm { cursor: pointer; }
.fp-hwp-note { margin: 0 auto 8px; max-width: 800px; padding: 6px 10px; border-radius: var(--orca-radius, 6px); box-sizing: border-box;
  background: var(--orca-muted, #f4f4f5); color: var(--orca-foreground, #111); font-size: 12px; }
`

/** Character shape classes: one CSS rule per shape instead of inline styles on every run. */
function charCss(shapes: CharShape[]): string {
  const rules: string[] = []
  const book = new FontBook()
  shapes.forEach((c, i) => {
    const size = (c.height * (c.relSize || 100)) / 100
    const d: string[] = [`font-family:${book.stack(c.latinFace, c.hangulFace)}`, `font-size:${em(size * (c.sup || c.sub ? 0.7 : 1))}`]
    if (c.bold) d.push('font-weight:700')
    if (c.italic) d.push('font-style:italic')
    if (c.color && c.color !== '#000000') d.push(`color:${c.color}`)
    if (c.spacing) d.push(`letter-spacing:${c.spacing / 100}em`)
    // Latin and other narrow characters (about half an em wide on average) lose half as much.
    if (c.spacing) rules.push(`.fp-hwp .k${i}.ln{letter-spacing:${c.spacing / 200}em}`)
    if (c.spacing < 0) rules.push(`.fp-hwp.reading .k${i}{word-spacing:${-c.spacing / 100}em}`)
    d.push(...extraCss(c))
    rules.push(`.fp-hwp .k${i}{${d.join(';')}}`)
    // 강조점: drawn over each character (text-emphasis keeps the advance as it is).
    if (c.emphasis) rules.push(`.fp-hwp .k${i}{text-emphasis:'${c.emphasis.replace(/'/g, '')}';-webkit-text-emphasis:'${c.emphasis.replace(/'/g, '')}';text-emphasis-position:over right;-webkit-text-emphasis-position:over}`)
  })
  return book.css() + '\n' + rules.join('\n')
}

/** Decorations of a char shape beyond font, size and colour: underline / strike-through with their
 *  shape and colour, shade, super / subscript, outline, shadow, emboss / engrave and the vertical
 *  offset (글자 위치: a negative offset raises the text, as in Hangul). */
export function extraCss(c: CharShape): string[] {
  const d: string[] = []
  const deco = [c.underline === 'below' ? 'underline' : c.underline === 'above' ? 'overline' : '', c.strike ? 'line-through' : ''].filter(Boolean)
  if (deco.length) {
    d.push(`text-decoration-line:${deco.join(' ')}`)
    if (c.underline !== 'none' && c.underlineStyle && c.underlineStyle !== 'solid') d.push(`text-decoration-style:${c.underlineStyle}`)
    const color = c.underline !== 'none' ? c.underlineColor : c.strike ? c.strikeColor : null
    if (color && color !== c.color) d.push(`text-decoration-color:${color}`)
    if (c.underline === 'below') d.push('text-underline-offset:.12em')
  }
  if (c.shade && c.shade !== '#ffffff') d.push(`background:${c.shade}`)
  if (c.sup) d.push('vertical-align:super')
  if (c.sub) d.push('vertical-align:sub')
  const shadows: string[] = []
  if (c.shadow && (c.shadow.x || c.shadow.y)) shadows.push(`${c.shadow.x / 100}em ${c.shadow.y / 100}em 0 ${c.shadow.color}`)
  // 양각 / 음각: Hangul keeps the text colour and adds a light edge on one side.
  if (c.emboss) shadows.push('.03em .03em 0 #b0b0b0')
  if (c.engrave) shadows.push('-.03em -.03em 0 #b0b0b0')
  if (c.outline) {
    d.push(`-webkit-text-stroke:.035em ${c.color || '#000'}`, '-webkit-text-fill-color:#fff')
  }
  if (shadows.length) d.push(`text-shadow:${shadows.join(',')}`)
  if (c.offset) d.push('position:relative', `top:${c.offset / 100}em`)
  return d
}

interface Env {
  doc: HangulDoc
  layout: Layout
  tr: PreviewContext['tr']
  page: Page | null
  totalPages: number
  url(bin: string): string | null
  /** Text spans painted since the last fit pass. */
  fits: Fit[]
  /** Formatting marks (조판 부호) are drawn. */
  marks: boolean
  /** Building the reading view: memos follow their paragraphs as side notes. */
  readingMemos?: boolean
  /** Inside a flowParas call (cells, boxes, memo bodies). */
  nested?: boolean
  /** Page-view flow fallback (no saved line layout): floating objects are positioned on this page. */
  flowPage?: { page: Page; frag: DocumentFragment } | null
}

interface Fit {
  el: HTMLElement
  target: number
  mode: 'shrink' | 'justify' | 'distribute'
  spaces: number
  chars: number
  align: 'l' | 'c' | 'r'
}

// ---------------------------------------------------------------- runs

/** Index of the run in effect at text index i (runs are sorted by start). */
function runAt(para: Para, i: number): number {
  let lo = 0
  let hi = para.runs.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (para.runs[mid].start <= i) lo = mid
    else hi = mid - 1
  }
  return lo
}

const ctrlCounts = new WeakMap<Para, Int32Array>()
/** Number of controls (U+FFFC) before text index i, cached per paragraph. */
function ctrlsBefore(para: Para, i: number): number {
  let a = ctrlCounts.get(para)
  if (!a) {
    a = new Int32Array(para.text.length + 1)
    for (let j = 0; j < para.text.length; j++) a[j + 1] = a[j] + (para.text.charCodeAt(j) === 0xfffc ? 1 : 0)
    ctrlCounts.set(para, a)
  }
  return a[Math.max(0, Math.min(i, a.length - 1))]
}

/** Text of an auto number / note reference. */
function ctrlText(c: NonNullable<Para['ctrls'][number]>, env: Env, inNote: boolean): string | null {
  if (c.kind === 'autonum') {
    if (c.what === 'page') return String(env.page?.number ?? 1)
    if (c.what === 'totalpages') return String(env.totalPages)
    if (c.what === 'footnote' || c.what === 'endnote') return inNote ? `${c.number})` : String(c.number)
    return String(c.number)
  }
  return null
}

/** Appends the content of text range [s, e) of a paragraph: runs as classed spans, inline
 *  objects as inline boxes, note references as superscripts. Returns counts for fitting. */
function appendRange(
  parent: HTMLElement,
  para: Para,
  s: number,
  e: number,
  env: Env,
  opts: { inNote: boolean; flow: boolean; lineH?: number; lineBase?: number }
): { spaces: number; chars: number; objects: number } {
  let k = ctrlsBefore(para, s) - 1
  let tk = 0
  for (let j = 0; j < s; j++) if (para.text[j] === '\t') tk++
  let ri = runAt(para, s)
  let spaces = 0
  let chars = 0
  let objects = 0
  let buf = ''
  let cls = -1
  // Memo anchors and highlighter marks: spans carry them as classes; they change only at `bounds`.
  const bounds = para.memos?.length || para.marks?.length ? decorBounds(para) : null
  let decor = bounds ? decorAt(para, s) : null
  let firstPending = !!decor?.first
  const span = (cl: string, text: string): HTMLElement => {
    const el = h('span', cl, text)
    if (decor?.memo) {
      el.classList.add('mm')
      el.dataset.m = String(decor.memo.number)
      if (firstPending) {
        el.dataset.n = String(decor.memo.number)
        firstPending = false
      }
    }
    if (decor?.mark) {
      el.classList.add('mk')
      el.style.backgroundColor = decor.mark
    }
    return el
  }
  const flush = () => {
    if (!buf) return
    // Hangul's letter spacing (자간) is a share of each character's own advance: narrow (Latin)
    // characters lose less than full-width ones. CSS spacing is per em, so they get their own span.
    if (env.doc.charShapes[cls]?.spacing && /[!-ɏ]/.test(buf) && /[^\u0000-ɏ]/.test(buf)) {
      for (const m of buf.match(/[\u0000-ɏ]+|[^\u0000-ɏ]+/g) ?? []) parent.append(span(/^[\u0000-ɏ]/.test(m) ? `k${cls} ln` : `k${cls}`, m))
    } else parent.append(span(/^[\u0000-ɏ]*$/.test(buf) && env.doc.charShapes[cls]?.spacing ? `k${cls} ln` : `k${cls}`, buf))
    buf = ''
  }
  /** Memos anchored on an empty range at i (a memo inserted without a selection). */
  const emptyAnchors = (i: number) => {
    for (const m of para.memos ?? []) {
      if (m.start !== i || m.end !== i) continue
      const el = h('span', 'mm me')
      el.dataset.m = el.dataset.n = String(m.memo.number)
      parent.append(el)
    }
  }
  for (let i = s; i < e; i++) {
    const ch = para.text[i]
    while (ri + 1 < para.runs.length && para.runs[ri + 1].start <= i) ri++
    const cs = para.runs[ri]?.cs ?? 0
    if (cs !== cls) {
      flush()
      cls = cs
    }
    if (bounds && i > s && bounds.has(i)) {
      flush()
      decor = decorAt(para, i)
      firstPending = decor.first
    }
    if (bounds) emptyAnchors(i)
    if (ch === '￼') {
      k++
      const c = para.ctrls[k]
      if (!c) continue
      const t = ctrlText(c, env, opts.inNote)
      if (t != null) {
        buf += t
        chars += t.length
        continue
      }
      if (c.kind === 'footnote' || c.kind === 'endnote') {
        flush()
        parent.append(h('sup', `k${cs} hn`, String(c.number)))
        continue
      }
      if ((c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') && (c.pos.inline || opts.flow)) {
        flush()
        if (opts.flow) {
          if (c.pos.inline) parent.append(flowObj(c, env, true))
        } else if (placedAsBlock.has(c)) {
          // Drawn by the page from Page.objs (a table alone on its line); its line keeps the saved height.
          objects++
        } else {
          const box = h('span', 'hi')
          const [ml, mr, mt, mb] = c.pos.margin
          const w = objWidth(c)
          const oh = objHeight(c)
          box.style.width = em(w + ml + mr)
          box.style.height = em(oh + mt + mb)
          if (opts.lineH != null && opts.lineBase != null) box.style.marginBottom = em(-(opts.lineH - opts.lineBase))
          const el = paintObj(c, env)
          el.style.left = em(ml)
          el.style.top = em(mt + capTop(c))
          box.append(el)
          parent.append(box)
          objects++
        }
      }
      continue
    }
    if (ch === '\t') {
      // A tab is a box as wide as the layout made it, with its leader; in the reading view a tab
      // to a right-aligned stop (차례 page numbers) stretches to the right edge.
      flush()
      const w = para.tabW?.[tk]
      const leader = para.tabLeader?.[tk] ?? para.tabs?.[tk]?.leader ?? 0
      const tb = span(`tb k${cs}` + (leader > 0 ? ` l${Math.min(11, leader)}` : '') + (env.marks ? ' fm-t' : ''), '')
      if (opts.flow) {
        const rest = para.text.slice(i + 1)
        const last = !rest.includes('\t') && !rest.includes('\n')
        if (leader > 0 || (last && rest.trim().length <= 8 && (w ?? 0) > 8000)) tb.classList.add('fill')
        else tb.style.width = em(Math.min(w ?? 4000, 12000))
      } else tb.style.width = em(Math.max(0, w ?? 4000))
      parent.append(tb)
      tk++
      chars++
      continue
    }
    if (ch === '\n' && !opts.flow) continue
    if (ch === '\n' && env.marks) {
      flush()
      parent.append(markEl('line'))
    }
    if (ch === ' ') spaces++
    chars++
    if (ch === ' ' && env.marks) {
      // A space with its mark: a span of its own so the dot sits over it.
      flush()
      parent.append(span(`k${cs} fm-s`, ' '))
      continue
    }
    buf += ch
  }
  flush()
  if (bounds && e === para.text.length) emptyAnchors(e)
  return { spaces, chars, objects }
}

/** A formatting mark that takes no width (↵ paragraph end, ↓ line break); the glyph comes from CSS
 *  so copying and searching the text do not pick it up. */
function markEl(kind: MarkKind): HTMLElement {
  const el = h('span', `fm fm-${kind === 'para' ? 'p' : 'n'}`)
  el.dataset.g = MARK_GLYPH[kind]
  el.setAttribute('aria-hidden', 'true')
  return el
}

// ---------------------------------------------------------------- positioned lines

function alignOf(ps: ParaShape | undefined): 'l' | 'c' | 'r' {
  const a = ps?.align ?? 'justify'
  return a === 'center' ? 'c' : a === 'right' ? 'r' : 'l'
}

function paintLine(parent: HTMLElement | DocumentFragment, para: Para, li: number, x: number, y: number, env: Env, inNote = false): void {
  const line = para.lines[li]
  const s = Math.max(0, Math.min(para.text.length, line.start))
  let e = li + 1 < para.lines.length ? para.lines[li + 1].start : para.text.length
  e = Math.max(s, Math.min(para.text.length, e))
  // Hangul does not draw trailing spaces of a line.
  let end = e
  while (end > s && (para.text[end - 1] === ' ' || para.text[end - 1] === '\n')) end--
  const ps = env.doc.paraShapes[para.ps]
  const align = alignOf(ps)
  const div = h('div', 'hl' + (align === 'c' ? ' c' : align === 'r' ? ' r' : ''))
  const shift = indentShift(ps, li)
  const width = Math.max(0, line.width - shift)
  div.style.left = em(x + shift)
  div.style.top = em(y - ASC)
  div.style.width = em(width)
  const spacer = h('i')
  spacer.style.height = em(line.baseline + ASC)
  const tx = h('span', 'ht')
  if (li === 0) {
    const pre = env.layout.prefixes.get(para)
    if (pre) {
      const s0 = h('span', `k${para.runs[0]?.cs ?? 0} hpre`)
      s0.dataset.pre = pre + ' '
      tx.append(s0)
    }
  }
  const st = appendRange(tx, para, s, end, env, { inNote, flow: false, lineH: line.height, lineBase: line.baseline })
  if (env.marks) {
    // Spaces Hangul leaves out at the line end still show their marks (taking no width), then ↓ / ↵.
    for (let i = end; i < e; i++) if (para.text[i] === ' ') tx.append(h('span', 'fm-s fm-z'))
    if (para.text[e - 1] === '\n') tx.append(markEl('line'))
    else if (li === para.lines.length - 1) tx.append(markEl('para'))
  }
  div.append(spacer, tx)
  parent.append(div)
  if (!st.chars || st.objects) return
  const last = li === para.lines.length - 1 || para.text[e - 1] === '\n'
  const a = ps?.align ?? 'justify'
  // 배분 정렬 spreads characters and 나눔 정렬 spaces, both on every line (the last too).
  const mode: Fit['mode'] = a === 'distribute' ? 'distribute' : a === 'divide' || (a === 'justify' && !last) ? 'justify' : 'shrink'
  env.fits.push({ el: tx, target: width, mode, spaces: st.spaces, chars: st.chars, align })
}

/** Measures painted lines once, then writes the adjustments: lines wider than Hangul's saved width
 *  are condensed, justified lines are spread to it. Stored in em so zooming keeps them. */
function fitLines(fits: Fit[], basePx: number): void {
  if (!fits.length) return
  const widths = fits.map((f) => f.el.getBoundingClientRect().width / basePx)
  fits.forEach((f, i) => {
    const natural = widths[i] * 1000
    const target = f.target
    if (!(natural > 0) || !(target > 0)) return
    if (natural > target * 1.003) {
      f.el.style.transform = `scaleX(${Math.max(0.5, target / natural).toFixed(4)})`
      f.el.style.transformOrigin = f.align === 'c' ? '50% 0' : f.align === 'r' ? '100% 0' : '0 0'
    } else if (f.mode !== 'shrink' && natural < target) {
      const gap = target - natural
      if (f.mode === 'justify' && f.spaces > 0) f.el.style.wordSpacing = em(gap / f.spaces)
      else if (f.chars > 1) f.el.style.letterSpacing = em(gap / f.chars)
    }
  })
}

// ---------------------------------------------------------------- lists (cells, boxes, notes)

/** Paragraphs of a sub-list at (0, 0) of `parent`, from their own saved lines. */
function paintList(parent: HTMLElement, paras: Para[], width: number, env: Env, inNote = false): void {
  if (!hasLineLayout(paras)) {
    const flow = h('div')
    flow.style.width = em(width)
    const saved = env.flowPage
    env.flowPage = null
    flow.append(flowParas(paras, env))
    env.flowPage = saved
    parent.append(flow)
    return
  }
  for (const para of paras) {
    para.lines.forEach((l, li) => paintLine(parent, para, li, l.x, l.y, env, inNote))
    anchored(parent, para, env, 0, para.lines[0]?.y ?? 0, width)
  }
}

/** Floating objects of a paragraph inside a list, relative to the list box. */
function anchored(parent: HTMLElement, para: Para, env: Env, x0: number, paraY: number, width: number): void {
  para.ctrls.forEach((c) => {
    if (!c || !(c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') || c.pos.inline) return
    const w = objWidth(c)
    let x = x0 + c.pos.x + (c.pos.horzAlign === 'center' ? (width - w) / 2 : c.pos.horzAlign === 'right' ? width - w - 2 * c.pos.x : 0)
    const y = (c.pos.vertRel === 'para' ? paraY : 0) + c.pos.y + (c.pos.vertRel === 'para' ? c.pos.margin[2] : 0)
    if (c.pos.horzAlign === 'left') x += c.pos.margin[0]
    placeObj(parent, c, x, y + capTop(c), env)
  })
}

// ---------------------------------------------------------------- objects

function borderCss(el: HTMLElement, side: 'Left' | 'Right' | 'Top' | 'Bottom', b: Border): void {
  if (b.style === 'none') return
  const w = hairline(b.style === 'double' ? Math.max(b.width, 0.5) : b.width)
  el.style.setProperty(`border-${side.toLowerCase()}`, `${w} ${b.style} ${b.color}`)
}

/** Background of a border fill: colour, gradient or a stretched picture. */
function fillCss(el: HTMLElement, bf: BorderFill, env: Env): void {
  const img = bf.image ? env.url(bf.image) : null
  if (img) {
    el.style.backgroundImage = `url("${img}")`
    el.style.backgroundSize = '100% 100%'
  } else if (bf.gradient && bf.gradient.colors.length > 1) el.style.backgroundImage = `linear-gradient(${(bf.gradient.angle + 180) % 360}deg, ${bf.gradient.colors.join(', ')})`
  if (bf.fill) el.style.backgroundColor = bf.fill
  else if (!img && bf.gradient?.colors.length === 1) el.style.backgroundColor = bf.gradient.colors[0]
}

function placeObj(parent: HTMLElement | DocumentFragment, o: Obj, x: number, y: number, env: Env, rows?: [number, number], head = 0, clip?: [number, number]): void {
  let el: HTMLElement
  if (o.kind === 'table' && rows && clip) {
    // A row split between its lines (셀 단위로 나눔): this page shows table offsets [a, b) of the
    // rows, closed by a rule where the row was cut.
    const g = tableGeom(o)
    const headH = head > 0 ? g.rowY[head] - g.rowY[0] : 0
    const [a, b] = clip
    el = h('div', 'ho')
    el.style.width = em(g.width)
    el.style.height = em(headH + b - a)
    el.style.overflow = 'visible'
    if (headH) {
      const top = paintTable(o, env, [0, head])
      top.style.left = '0'
      top.style.top = '0'
      el.append(top)
    }
    const win = h('div', 'ho')
    win.style.left = '0'
    win.style.top = em(headH)
    win.style.width = em(g.width)
    win.style.height = em(b - a)
    win.style.overflow = 'hidden'
    const rest = paintObj(o, env, rows, clip)
    rest.style.left = '0'
    rest.style.top = em(g.rowY[rows[0]] - a)
    win.append(rest)
    el.append(win)
    const rule = (at: number) => {
      const r = h('i', 'hd')
      r.style.left = '0'
      r.style.right = '0'
      r.style.top = em(at)
      r.style.height = '0'
      r.style.borderTop = `${hairline(0.12)} solid currentColor`
      el.append(r)
    }
    if (a > g.rowY[rows[0]] + 1) rule(headH)
    if (b < g.rowY[rows[1]] - 1) rule(headH + b - a)
  } else if (o.kind === 'table' && rows && head > 0) {
    // A continued table: its title rows again, then this page's rows.
    const g = tableGeom(o)
    const headH = g.rowY[head] - g.rowY[0]
    el = h('div', 'ho')
    el.style.width = em(g.width)
    el.style.height = em(headH + g.rowY[rows[1]] - g.rowY[rows[0]])
    el.style.overflow = 'visible'
    const top = paintTable(o, env, [0, head])
    top.style.left = '0'
    top.style.top = '0'
    const rest = paintObj(o, env, rows)
    rest.style.left = '0'
    rest.style.top = em(headH)
    el.append(top, rest)
  } else el = paintObj(o, env, rows)
  el.style.left = em(x)
  el.style.top = em(y)
  if (o.pos.wrap === 'behind') el.style.zIndex = '0'
  else if (o.pos.wrap === 'front') el.style.zIndex = '2'
  parent.append(el)
}

function paintObj(o: Obj, env: Env, rows?: [number, number], win?: [number, number]): HTMLElement {
  let el: HTMLElement
  let height = o.pos.height
  if (o.kind === 'table') {
    el = paintTable(o, env, rows, win)
    const g = tableGeom(o)
    height = rows ? g.rowY[rows[1]] - g.rowY[rows[0]] : g.height
  } else if (o.kind === 'picture') {
    const url = env.url(o.bin)
    if (url) {
      const img = h('img', 'ho')
      img.alt = env.tr('그림', 'Picture')
      img.decoding = 'async'
      img.src = url
      el = img
    } else el = placeholder(env.tr('그림', 'Picture'), '', env)
    el.style.width = em(o.pos.width)
    el.style.height = em(o.pos.height)
  } else if (o.kind === 'placeholder') {
    el = placeholder(placeholderTitle(o.what, env), o.label, env)
    el.style.width = em(o.pos.width)
    el.style.height = em(o.pos.height)
  } else {
    el = h('div', 'ho')
    el.style.width = em(o.pos.width)
    el.style.height = em(o.pos.height)
    if (o.shape === 'line') {
      const svgNs = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(svgNs, 'svg')
      svg.setAttribute('width', '100%')
      svg.setAttribute('height', '100%')
      svg.setAttribute('preserveAspectRatio', 'none')
      svg.setAttribute('viewBox', `0 0 ${Math.max(1, o.pos.width)} ${Math.max(1, o.pos.height)}`)
      svg.style.overflow = 'visible'
      svg.style.position = 'absolute'
      const ln = document.createElementNS(svgNs, 'line')
      ln.setAttribute('x1', '0')
      ln.setAttribute('y1', '0')
      ln.setAttribute('x2', String(o.pos.width))
      ln.setAttribute('y2', String(o.pos.height))
      ln.setAttribute('stroke', o.line.color ?? '#000')
      ln.setAttribute('stroke-width', String(Math.max(20, o.line.width)))
      ln.setAttribute('vector-effect', 'non-scaling-stroke')
      svg.append(ln)
      el.append(svg)
    } else if (o.bin) {
      const url = env.url(o.bin)
      if (url) {
        const img = h('img')
        img.src = url
        img.alt = env.tr('그림', 'Picture')
        img.style.cssText = 'width:100%;height:100%;display:block'
        el.append(img)
      }
    } else {
      if (o.line.color && o.shape !== 'group') el.style.border = `${hairline((o.line.width / 7200) * 25.4)} solid ${o.line.color}`
      if (o.fill && o.shape !== 'group') el.style.background = o.fill
      if (o.shape === 'ellipse') el.style.borderRadius = '50%'
      else if (o.shape === 'rect' && o.round) el.style.borderRadius = `${Math.min(50, o.round)}%`
    }
    if (o.text) {
      const [ml, mr, mt, mb] = o.text.margin
      const inner = h('div', 'ho')
      const contentH = listHeight(o.text.paras)
      const room = o.pos.height - mt - mb
      const off = o.text.vAlign === 'center' ? (room - contentH) / 2 : o.text.vAlign === 'bottom' ? room - contentH : 0
      inner.style.left = em(ml)
      inner.style.top = em(mt + Math.max(0, off))
      inner.style.width = em(Math.max(0, o.pos.width - ml - mr))
      paintList(inner, o.text.paras, o.pos.width - ml - mr, env)
      el.append(inner)
    }
    for (const c of o.children ?? []) placeObj(el, c, c.pos.x, c.pos.y, env)
  }
  // A caption above goes with the first part of a split table, one below (or beside) with the last.
  if (o.caption && (!rows || (o.caption.side === 'top' ? rows[0] === 0 : rows[1] >= tableGeom(o as Table).rowY.length - 1))) paintCaption(el, o.caption, objWidth(o), height, env)
  return el
}

function placeholderTitle(what: string, env: Env): string {
  switch (what) {
    case 'equation':
      return env.tr('수식', 'Equation')
    case 'chart':
      return env.tr('차트', 'Chart')
    case 'ole':
      return env.tr('OLE 개체', 'OLE object')
    case 'video':
      return env.tr('동영상', 'Video')
    case 'form':
      return env.tr('양식 개체', 'Form control')
    case 'textart':
      return env.tr('글맵시', 'Text art')
    default:
      return env.tr('개체', 'Object')
  }
}

function placeholder(title: string, label: string, _env: Env): HTMLElement {
  const el = h('div', 'hph')
  el.append(h('b', undefined, title))
  if (label) el.append(document.createTextNode(label.length > 160 ? label.slice(0, 160) + '…' : label))
  el.title = label ? `${title}: ${label}` : title
  return el
}

function paintCaption(objEl: HTMLElement, cap: Caption, w: number, hgt: number, env: Env): void {
  const box = h('div', 'ho')
  const cw = cap.side === 'left' || cap.side === 'right' ? cap.width || 8504 : w
  box.style.width = em(cw)
  const ch = listHeight(cap.paras)
  if (cap.side === 'bottom') box.style.top = em(hgt + cap.gap)
  else if (cap.side === 'top') box.style.top = em(-cap.gap - ch)
  else box.style.top = '0'
  if (cap.side === 'left') box.style.left = em(-cap.gap - cw)
  else if (cap.side === 'right') box.style.left = em(w + cap.gap)
  else box.style.left = '0'
  paintList(box, cap.paras, cw, env)
  objEl.style.overflow = 'visible'
  objEl.append(box)
}

/** `win`: the table offsets shown on this page when a row is split between its lines. */
function paintTable(t: Table, env: Env, rows?: [number, number], win?: [number, number]): HTMLElement {
  const g = tableGeom(t)
  const from = rows?.[0] ?? 0
  const to = rows?.[1] ?? g.rowY.length - 1
  const el = h('div', 'ho')
  el.style.width = em(g.width)
  el.style.height = em(g.rowY[to] - g.rowY[from])
  el.setAttribute('role', 'table')
  for (const c of t.cells) {
    const r0 = c.row
    const r1 = Math.min(g.rowY.length - 1, c.row + c.rowSpan)
    if (r1 <= from || r0 >= to) continue
    const top = g.rowY[Math.max(r0, from)] - g.rowY[from]
    const bottom = g.rowY[Math.min(r1, to)] - g.rowY[from]
    const x0 = g.colX[Math.min(c.col, g.colX.length - 1)]
    const x1 = g.colX[Math.min(c.col + c.colSpan, g.colX.length - 1)]
    const cell = h('div', 'hc')
    cell.setAttribute('role', 'cell')
    cell.style.left = em(x0)
    cell.style.top = em(top)
    cell.style.width = em(x1 - x0)
    cell.style.height = em(bottom - top)
    const bf = env.doc.borderFills[c.borderFillId - 1] ?? EMPTY_BORDER_FILL
    fillCss(cell, bf, env)
    // Each shared edge is drawn once (by the cell left of / above it), centred on the edge.
    const bd = h('i', 'hd')
    const lastCol = c.col + c.colSpan >= g.colX.length - 1
    const lastRow = Math.min(r1, to) >= to
    const half = (b: Border) => (b.style === 'none' ? '0' : `calc(${hairline(b.width)} / -2)`)
    bd.style.left = half(bf.left)
    bd.style.top = half(bf.top)
    bd.style.right = lastCol ? half(bf.right) : '0'
    bd.style.bottom = lastRow ? half(bf.bottom) : '0'
    borderCss(bd, 'Left', bf.left)
    borderCss(bd, 'Top', bf.top)
    if (lastCol) borderCss(bd, 'Right', bf.right)
    if (lastRow) borderCss(bd, 'Bottom', bf.bottom)
    // A short centred cell in a split row sits in the piece where its rows start (as Hangul sets it).
    const split = !!win && (g.rowY[r0] < win[0] - 1 || g.rowY[r1] > win[1] + 1) && floatsInSplit(c, g)
    if (r0 >= from && !(split && g.rowY[r0] < win![0] - 1)) {
      const [ml, mr, mt, mb] = c.margin
      const inner = h('div', 'ho')
      const contentH = listHeight(c.paras)
      const room = (split ? Math.min(g.rowY[r1], win![1]) : g.rowY[r1]) - g.rowY[r0] - mt - mb
      const off = c.vAlign === 'center' ? (room - contentH) / 2 : c.vAlign === 'bottom' ? room - contentH : 0
      inner.style.left = em(ml)
      inner.style.width = em(Math.max(0, x1 - x0 - ml - mr))
      if (hasLineLayout(c.paras)) inner.style.top = em(mt + Math.max(0, off))
      else {
        // No saved lines: let the browser centre the flowing text in the cell.
        inner.style.top = em(mt)
        inner.style.height = em(Math.max(0, room))
        inner.style.display = 'flex'
        inner.style.flexDirection = 'column'
        inner.style.justifyContent = c.vAlign === 'center' ? 'center' : c.vAlign === 'bottom' ? 'flex-end' : 'flex-start'
      }
      paintList(inner, c.paras, x1 - x0 - ml - mr, env)
      cell.append(inner)
    }
    cell.append(bd)
    el.append(cell)
  }
  return el
}

// ---------------------------------------------------------------- pages

function paintPage(el: HTMLElement, page: Page, env: Env): void {
  env.page = page
  const frag = document.createDocumentFragment()
  const objs = [...page.objs].sort((a, b) => a.obj.pos.z - b.obj.pos.z)
  const behind = objs.filter((o) => o.obj.pos.wrap === 'behind')
  const rest = objs.filter((o) => o.obj.pos.wrap !== 'behind')
  const place = (p: PlacedObj) => placeObj(frag, p.obj, p.x, p.y, env, p.rows, p.head, p.clip)
  if (page.pageFill) {
    const bf = env.doc.borderFills[page.pageFill.id - 1]
    if (bf && (bf.fill || bf.image || bf.gradient)) {
      const bg = h('div', 'ho')
      const b = page.pageFill.area === 'paper' ? { x: 0, y: 0, w: page.width, h: page.height } : page.body
      bg.style.left = em(b.x)
      bg.style.top = em(b.y)
      bg.style.width = em(b.w)
      bg.style.height = em(b.h)
      fillCss(bg, bf, env)
      frag.append(bg)
    }
  }
  for (const m of page.masters ?? []) {
    const box = h('div', 'ho')
    box.style.left = em(page.body.x)
    box.style.top = em(page.body.y)
    box.style.width = em(page.body.w)
    paintList(box, m, page.body.w, env)
    frag.append(box)
  }
  behind.forEach(place)
  if (page.flow) {
    const flow = h('div', 'hp-flow')
    flow.style.left = em(page.body.x)
    flow.style.top = em(page.body.y)
    flow.style.width = em(page.body.w)
    env.flowPage = { page, frag }
    try {
      flow.append(flowParas(page.flow.paras, env))
    } finally {
      env.flowPage = null
    }
    frag.append(flow)
  }
  for (const l of page.lines) paintLine(frag, l.para, l.li, l.x, l.y, env)
  if (env.marks) {
    // A break is drawn where it was entered: a dashed line under the last line of the paragraph
    // before it (the end of a page, column or section), with the kind of break.
    const paras = env.doc.sections[page.section]?.paras ?? []
    for (const l of page.lines) {
      if (l.li !== l.para.lines.length - 1) continue
      const at = paras.indexOf(l.para)
      if (at < 0) continue
      const next = paras[at + 1] ?? env.doc.sections[page.section + 1]?.paras[0]
      if (!next) continue
      const kind = breakBefore(next, env.doc.paraShapes[next.ps], at + 1 >= paras.length, page.section + (at + 1 >= paras.length ? 1 : 0))
      const line = l.para.lines[l.li]
      if (kind) frag.append(breakLine(kind, page.body.x, l.y + line.height + Math.max(150, line.spacing / 2), page.body.w, env))
    }
  }
  rest.forEach(place)
  const sec = env.doc.sections[page.section]
  if (sec) {
    const p = sec.page
    if (page.header) paintHf(frag, page.header, page.body.x, p.top, page.body.w, p.header, env)
    if (page.footer) paintHf(frag, page.footer, page.body.x, page.height - p.bottom - p.footer, page.body.w, p.footer, env)
    if (page.pageNum) {
      const n = page.pageNum
      const where = n.where
      const top = where >= 1 && where <= 3 ? p.top + p.header / 2 : where === 7 || where === 9 ? p.top + p.header / 2 : page.height - p.bottom - p.footer / 2
      const div = h('div', 'hl' + ([2, 5].includes(where) ? ' c' : [3, 6].includes(where) || (where >= 7 && page.number % 2 === (where <= 8 ? 1 : 0)) ? ' r' : ''))
      div.style.left = em(page.body.x)
      div.style.top = em(top - 500 - ASC)
      div.style.width = em(page.body.w)
      const sp = h('i')
      sp.style.height = em(850 + ASC)
      const t = h('span', 'ht k0', n.dash ? `- ${page.number} -` : String(page.number))
      div.append(sp, t)
      frag.append(div)
    }
  }
  if (page.footnotes.length) paintNotes(frag, page.footnotes, page, env, 'bottom')
  if (page.endnotes.length) paintNotes(frag, page.endnotes, page, env, 'end')
  el.append(frag)
}

function breakLine(kind: BreakKind, x: number, y: number, w: number, env: Env): HTMLElement {
  const d = h('div', 'fm-br')
  d.style.left = em(x)
  d.style.top = em(y)
  d.style.width = em(w)
  d.append(h('span', undefined, env.tr(...BREAK_LABEL[kind])))
  d.setAttribute('aria-hidden', 'true')
  return d
}

/** Memo balloons of a painted page: one per memo anchored on it, in the pane right of the page at
 *  the height of its anchor (stacked when they would overlap), with a leader line from the anchor.
 *  Anchor positions come from the painted spans, so this runs after the page is laid out. */
function paintBalloons(shell: HTMLElement, pane: HTMLElement, page: Page, env: Env, basePx: number): void {
  const doc = env.doc
  pane.replaceChildren()
  const firsts = [...shell.querySelectorAll<HTMLElement>('.mm[data-n]')]
  if (!firsts.length) return
  const byNum = new Map(doc.memos!.map((m) => [m.number, m]))
  const box = shell.getBoundingClientRect()
  const unit = 1000 / (parseFloat(getComputedStyle(shell).fontSize) || basePx)
  const seen = new Set<number>()
  const items: { memo: NonNullable<HangulDoc['memos']>[number]; ax: number; ay: number; top: number; el: HTMLElement }[] = []
  for (const f of firsts) {
    const n = Number(f.dataset.n)
    const memo = byNum.get(n)
    if (!memo || seen.has(n)) continue
    seen.add(n)
    const r = f.getBoundingClientRect()
    // The anchor's part on its first line ends at the right of the last span at that height.
    let right = r.right
    for (const s of shell.querySelectorAll<HTMLElement>(`.mm[data-m="${n}"]`)) {
      const q = s.getBoundingClientRect()
      if (Math.abs(q.top - r.top) < 2) right = Math.max(right, q.right)
    }
    items.push({ memo, ax: (right - box.left) * unit, ay: (r.bottom - box.top) * unit, top: (r.top - box.top) * unit, el: h('div', 'hm-b') })
  }
  items.sort((a, b) => a.top - b.top || a.ax - b.ax)
  const geo = memoPane(doc, page)
  const x0 = geo.x
  for (const it of items) {
    const shape = memoShape(doc, it.memo)
    const el = it.el
    el.style.left = em(x0 - page.width)
    el.style.width = em(shape.width)
    el.style.background = shape.fillColor
    el.style.borderColor = shape.lineColor
    el.style.borderWidth = `${Math.max(1, shape.lineWidth)}px`
    el.dataset.memo = String(it.memo.number)
    const head = h('div', 'hm-h')
    head.append(h('b', undefined, String(it.memo.number)), h('span', 'a', it.memo.author || env.tr('메모', 'Memo')), h('span', 'd', it.memo.date))
    el.append(head)
    el.append(flowParas(it.memo.paras, env))
    pane.append(el)
  }
  const svgNs = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNs, 'svg')
  svg.setAttribute('class', 'hm-l')
  svg.setAttribute('viewBox', `0 0 ${page.width + geo.extra} ${page.height}`)
  svg.style.width = em(page.width + geo.extra)
  svg.style.height = em(page.height)
  svg.setAttribute('aria-hidden', 'true')
  // Over the page and the pane, in page coordinates (the pane starts at the page's right edge).
  svg.style.left = em(-page.width)
  pane.append(svg)
  // Stacks the balloons from their heights (HWPUNIT from the page's em) and draws the leaders;
  // again whenever a balloon changes size (fonts arriving, zoom).
  const stack = () => {
    const fs = parseFloat(getComputedStyle(pane).fontSize)
    if (!(fs > 0) || !pane.isConnected) return
    const heights = items.map((it) => (it.el.offsetHeight * 1000) / fs)
    // Hangul's placement (see MEMO): centred a little above the anchor, grouped when they overlap.
    const tops = stackBalloons(items.map((it, i) => ({ want: it.top - MEMO.centre - heights[i] / 2, height: heights[i] })), MEMO.gap, page.body.y - MEMO.above)
    svg.replaceChildren()
    items.forEach((it, i) => {
      it.el.style.top = em(tops[i])
      const shape = memoShape(doc, it.memo)
      const pts = leaderPoints({ x: it.ax, y: it.ay }, page.body.x + page.body.w, { x: x0, y: tops[i] + 450 })
      const pl = document.createElementNS(svgNs, 'polyline')
      pl.setAttribute('points', pts.map((p) => p.map((v) => Math.round(v)).join(',')).join(' '))
      pl.setAttribute('fill', 'none')
      pl.setAttribute('stroke', shape.lineColor === '#b6d7ae' ? '#9cc792' : shape.lineColor)
      pl.setAttribute('stroke-width', '25')
      svg.append(pl)
    })
  }
  stack()
  observers.get(shell)?.disconnect()
  if (typeof ResizeObserver === 'function') {
    let pending = 0
    const ro = new ResizeObserver(() => {
      if (pending) return
      pending = window.setTimeout(() => {
        pending = 0
        stack()
      }, 0)
    })
    items.forEach((it) => ro.observe(it.el))
    observers.set(shell, ro)
  }
}

/** Balloon size watchers per page, dropped when the page is painted again. */
const observers = new WeakMap<HTMLElement, ResizeObserver>()

function paintHf(parent: DocumentFragment, hf: HeaderFooter, x: number, y: number, w: number, hgt: number, env: Env): void {
  const box = h('div', 'ho')
  box.style.left = em(x)
  box.style.width = em(w)
  const contentH = listHeight(hf.paras)
  // Footers sit at the bottom of their area when their content is shorter than it.
  const top = hf.kind === 'footer' && contentH < hgt ? y + hgt - contentH : y
  box.style.top = em(top)
  paintList(box, hf.paras, w, env)
  parent.append(box)
}

function paintNotes(parent: DocumentFragment, notes: { paras: Para[] }[], page: Page, env: Env, where: 'bottom' | 'end'): void {
  const gap = 283
  const heights = notes.map((n) => Math.max(listHeight(n.paras), 1000))
  const total = heights.reduce((a, b) => a + b, 0) + gap * (notes.length - 1)
  let y: number
  if (where === 'bottom') y = page.body.y + page.body.h - total
  else {
    let bottom = page.body.y
    for (const l of page.lines) bottom = Math.max(bottom, l.y + l.para.lines[l.li].height)
    y = bottom + 1700
  }
  const sep = h('div', 'hp-sep')
  sep.style.left = em(page.body.x)
  sep.style.top = em(y - 567)
  sep.style.width = em(Math.min(page.body.w, 14173))
  parent.append(sep)
  notes.forEach((n, i) => {
    const box = h('div', 'ho')
    box.style.left = em(page.body.x)
    box.style.top = em(y)
    box.style.width = em(page.body.w)
    paintList(box, n.paras, page.body.w, env, true)
    parent.append(box)
    y += heights[i] + gap
  })
}

// ---------------------------------------------------------------- reading (flow) view

function lineHeightCss(ps: ParaShape | undefined): string {
  if (!ps) return '1.6'
  const v = ps.lineSpacing
  switch (ps.lineSpacingType) {
    case 'fixed':
      return v > 0 ? em(v) : '1.6'
    case 'space':
      return `calc(1.2em + ${em(Math.max(0, v))})`
    case 'atleast':
      return '1.6'
    default:
      return String(Math.max(0.8, Math.min(5, (v || 160) / 100)))
  }
}

function flowParas(paras: Para[], env: Env): DocumentFragment {
  // Memo side notes go after top-level paragraphs only (a memo in a table cell follows the table).
  const top = !env.nested
  env.nested = true
  try {
    return flowParasIn(paras, env, top)
  } finally {
    env.nested = !top
  }
}

/** Memos anchored in a paragraph or in the tables, text boxes and captions it holds. */
function memosIn(p: Para, out: NonNullable<Para['memos']>[number]['memo'][] = []): NonNullable<Para['memos']>[number]['memo'][] {
  for (const a of p.memos ?? []) if (!out.includes(a.memo)) out.push(a.memo)
  for (const c of p.ctrls) {
    if (!c) continue
    if (c.kind === 'table') for (const cell of c.cells) for (const q of cell.paras) memosIn(q, out)
    if ((c.kind === 'shape' || c.kind === 'picture' || c.kind === 'table') && c.caption) for (const q of c.caption.paras) memosIn(q, out)
    if (c.kind === 'shape' && c.text) for (const q of c.text.paras) memosIn(q, out)
  }
  return out
}

function flowParasIn(paras: Para[], env: Env, top: boolean): DocumentFragment {
  const frag = document.createDocumentFragment()
  for (const p of paras) {
    const ps = env.doc.paraShapes[p.ps]
    // Floating objects of the paragraph come first: as blocks in the reading view; in a page
    // without saved layout, at their offsets (paper / page objects on the page itself).
    const fp = env.flowPage
    p.ctrls.forEach((c) => {
      if (!c || !(c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') || c.pos.inline) return
      if (!fp) {
        frag.append(flowObj(c, env, false))
        return
      }
      const body = fp.page.body
      const w = objWidth(c)
      const hh = objHeight(c)
      if (c.pos.vertRel !== 'para') {
        const at = objPosition(c.pos, w, hh, {
          paper: { x: 0, y: 0, w: fp.page.width, h: fp.page.height },
          page: body,
          column: body,
          para: body
        })
        placeObj(fp.frag, c, at.x, at.y, env)
        return
      }
      const at = objPosition(c.pos, w, hh, {
        paper: { x: -body.x, y: 0, w: fp.page.width, h: fp.page.height },
        page: { ...body, x: 0, y: 0 },
        column: { ...body, x: 0, y: 0 },
        para: { ...body, x: 0, y: 0 }
      })
      if (c.pos.wrap === 'topbottom') {
        // Takes its height in the text flow.
        const holder = h('div')
        holder.style.cssText = `position:relative;height:${em(hh + c.pos.margin[2] + c.pos.margin[3])}`
        placeObj(holder, c, at.x, c.pos.margin[2] + Math.max(0, c.pos.y), env)
        frag.append(holder)
      } else {
        const anchor = h('div')
        anchor.style.cssText = 'position:relative;height:0'
        placeObj(anchor, c, at.x, at.y, env)
        frag.append(anchor)
      }
    })
    const div = h('div', 'hr-p')
    const st = div.style
    if (ps) {
      if (ps.left > 0) st.marginLeft = em(ps.left)
      if (ps.right > 0) st.marginRight = em(ps.right)
      if (ps.indent < 0) {
        st.paddingLeft = em(-ps.indent)
        st.textIndent = em(ps.indent)
      } else if (ps.indent > 0) st.textIndent = em(ps.indent)
      if (ps.before > 0) st.marginTop = em(ps.before)
      if (ps.after > 0) st.marginBottom = em(ps.after)
      st.lineHeight = lineHeightCss(ps)
      const a = ps.align
      if (a === 'center' || a === 'right') st.textAlign = a
      else if (a === 'justify' || a === 'distribute' || a === 'divide') st.textAlign = 'justify'
    }
    if (env.marks) {
      const kind = breakBefore(p, ps, false, 0)
      if (kind === 'column') {
        const b = h('div', 'hr-pb fm-only')
        b.append(h('span', undefined, env.tr(...BREAK_LABEL[kind])))
        frag.append(b)
      }
    }
    const pre = env.layout.prefixes.get(p)
    if (pre) div.append(h('span', `k${p.runs[0]?.cs ?? 0}`, pre + ' '))
    // An empty paragraph keeps the height of its character size; one holding only objects set as
    // characters (a table) is as tall as they are, with no text line around them (as in Hangul).
    const objOnly = !p.text.replace(/￼/g, '').trim() && p.ctrls.some((c) => !!c && (c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') && c.pos.inline)
    div.classList.toggle('e', !p.text.replace(/￼/g, '').trim() && !objOnly)
    if (div.classList.contains('e')) div.append(h('span', `k${p.runs[0]?.cs ?? 0}`, '​'))
    if (objOnly) {
      st.lineHeight = '0'
      st.minHeight = '0'
    }
    appendRange(div, p, 0, p.text.length, env, { inNote: false, flow: true })
    if (env.marks) div.append(markEl('para'))
    if (div.querySelector(':scope > .tb.fill')) div.classList.add('tf')
    frag.append(div)
    // Reading view: the paragraph's memos as side notes right after it.
    if (top && !env.flowPage && env.readingMemos) {
      for (const memo of memosIn(p)) {
        const shape = memoShape(env.doc, memo)
        const note = h('aside', 'hr-memo')
        note.dataset.memo = String(memo.number)
        note.style.background = shape.fillColor
        note.style.borderLeftColor = shape.lineColor
        const head = h('div', 'hm-h')
        head.append(h('b', undefined, String(memo.number)), h('span', 'a', memo.author || env.tr('메모', 'Memo')), h('span', 'd', memo.date))
        note.append(head, flowParas(memo.paras, env))
        frag.append(note)
      }
    }
  }
  return frag
}

function flowObj(o: Obj, env: Env, inline: boolean): HTMLElement {
  if (o.kind === 'table') {
    const wrap = h(inline ? 'span' : 'div', 'hr-tw')
    if (inline) wrap.style.display = 'block'
    const g = tableGeom(o)
    const t = h('table', 'hr-t')
    t.style.width = em(g.width)
    // Narrow tables shrink to the screen; wide ones keep their widths and scroll sideways.
    const fitWidth = g.colX.length - 1 <= 5
    if (fitWidth) t.style.maxWidth = '100%'
    const cg = h('colgroup')
    for (let i = 0; i + 1 < g.colX.length; i++) {
      const col = h('col')
      const w = g.colX[i + 1] - g.colX[i]
      col.style.width = fitWidth && g.width > 0 ? `${((w / g.width) * 100).toFixed(3)}%` : em(w)
      cg.append(col)
    }
    t.append(cg)
    const rows = g.rowY.length - 1
    for (let r = 0; r < rows; r++) {
      const tr = h('tr')
      for (const c of o.cells.filter((c) => c.row === r).sort((a, b) => a.col - b.col)) {
        const td = h('td', 'hr-c')
        if (c.colSpan > 1) td.colSpan = c.colSpan
        if (c.rowSpan > 1) td.rowSpan = c.rowSpan
        const bf = env.doc.borderFills[c.borderFillId - 1] ?? EMPTY_BORDER_FILL
        borderCss(td, 'Left', bf.left)
        borderCss(td, 'Right', bf.right)
        borderCss(td, 'Top', bf.top)
        borderCss(td, 'Bottom', bf.bottom)
        if (bf.fill) td.style.background = bf.fill
        td.style.padding = `${em(c.margin[2])} ${em(c.margin[1])} ${em(c.margin[3])} ${em(c.margin[0])}`
        td.style.verticalAlign = c.vAlign === 'center' ? 'middle' : c.vAlign
        if (r === c.row) td.style.height = em(Math.min(c.height, g.rowY[Math.min(rows, r + c.rowSpan)] - g.rowY[r]))
        td.append(flowParas(c.paras, env))
        tr.append(td)
      }
      t.append(tr)
    }
    wrap.append(t)
    if (o.caption) addCaption(wrap, o.caption, env)
    return wrap
  }
  if (o.kind === 'picture') {
    const url = env.url(o.bin)
    if (!url) return flowPlaceholder(env.tr('그림', 'Picture'), '', env)
    const img = h('img', 'hr-img')
    img.src = url
    img.alt = env.tr('그림', 'Picture')
    img.loading = 'lazy'
    img.decoding = 'async'
    img.style.width = em(o.pos.width)
    if (inline) img.style.display = 'inline-block'
    if (!o.caption) return img
    const box = h('div')
    box.append(img)
    addCaption(box, o.caption, env)
    return box
  }
  if (o.kind === 'placeholder') return flowPlaceholder(placeholderTitle(o.what, env), o.label, env)
  const box = h('div', 'hr-box')
  if (o.line.color && o.shape !== 'line' && o.shape !== 'group') box.style.border = `${hairline((o.line.width / 7200) * 25.4)} solid ${o.line.color}`
  if (o.fill) box.style.background = o.fill
  if (o.shape === 'ellipse') box.style.borderRadius = '50%'
  box.style.width = em(o.pos.width)
  if (o.text) box.append(flowParas(o.text.paras, env))
  for (const c of o.children ?? []) box.append(flowObj(c, env, false))
  if (o.bin) {
    const url = env.url(o.bin)
    if (url) {
      const img = h('img', 'hr-img')
      img.src = url
      img.alt = env.tr('그림', 'Picture')
      box.append(img)
    }
  }
  if (!o.text && !o.children?.length && !o.bin) {
    // A plain drawing without text: keep its outline at its size.
    box.style.height = em(Math.min(o.pos.height, 30000))
    if (o.shape === 'line') {
      box.style.height = '0'
      box.style.borderTop = `1px solid ${o.line.color ?? '#000'}`
    }
  }
  if (o.caption) addCaption(box, o.caption, env)
  return box
}

/** A caption above the object (top) or after it (bottom, left, right: the reading view stacks). */
function addCaption(box: HTMLElement, cap: Caption, env: Env): void {
  if (cap.side === 'top') box.prepend(flowCaption(cap, env))
  else box.append(flowCaption(cap, env))
}

function flowCaption(cap: Caption, env: Env): HTMLElement {
  const d = h('div', 'hr-cap')
  d.append(flowParas(cap.paras, env))
  return d
}

function flowPlaceholder(title: string, label: string, _env: Env): HTMLElement {
  const el = h('span', 'hr-ph')
  el.append(h('b', undefined, title + (label ? ': ' : '')))
  if (label) el.append(document.createTextNode(label))
  return el
}

// ---------------------------------------------------------------- render

export interface ViewOptions {
  /** Banner above the pages. */
  note?: string
}

/** Text widths from the installed fonts (canvas), per character and char shape, for the paragraphs
 *  the viewer lays out itself. */
export function canvasMeasure(): Measure {
  let g: CanvasRenderingContext2D | null = null
  try {
    g = document.createElement('canvas').getContext('2d')
  } catch {
    g = null
  }
  if (!g) return estimateMeasure()
  const fallback = estimateMeasure()
  const cache = new Map<CharShape, Map<string, number>>()
  return (text, cs) => {
    let m = cache.get(cs)
    if (!m) {
      m = new Map()
      cache.set(cs, m)
    }
    const size = charSize(cs)
    let w = 0
    for (const ch of text) {
      let u = m.get(ch)
      if (u == null) {
        try {
          g!.font = `${cs.italic ? 'italic ' : ''}${cs.bold ? '700 ' : ''}100px ${fontStack(cs.latinFace, cs.hangulFace)}`
          u = g!.measureText(ch).width / 100
        } catch {
          u = fallback(ch, { ...cs, height: 100, relSize: 100, ratio: 100, spacing: 0 }) / 100
        }
        if (!(u >= 0) || u > 3) u = fallback(ch, { ...cs, height: 100, relSize: 100, ratio: 100, spacing: 0 }) / 100
        m.set(ch, u)
      }
      w += u * size * ((cs.ratio || 100) / 100) * (1 + cs.spacing / 100)
    }
    return w
  }
}

export function renderHangul(ctx: PreviewContext, doc: HangulDoc, opts: ViewOptions = {}): () => void {
  const { root, toolbar, tr, signal } = ctx
  const layout = layoutDoc(doc, { measure: canvasMeasure() })
  const pages = layout.pages
  const urls = new Map<string, string | null>()
  const memoCount = doc.memos?.length ?? 0
  // Memo pane width per page (0 without memos).
  const paneW = pages.map((p) => memoPane(doc, p).extra)
  // Formatting marks: off by default, remembered for the session; memos: shown when there are any.
  let marks = false
  try {
    marks = window.sessionStorage.getItem(MARKS_KEY) === '1'
  } catch {
    marks = false
  }
  let memos = memoCount > 0
  const env: Env = {
    doc,
    layout,
    tr,
    page: null,
    totalPages: pages.length,
    fits: [],
    marks,
    url(bin) {
      if (urls.has(bin)) return urls.get(bin)!
      const item = doc.bin(bin)
      const ok = item && /^image\/(png|jpeg|gif|bmp|webp|svg\+xml)$/.test(item.mime)
      const u = ok ? objectUrl(item.bytes, item.mime, signal) : null
      urls.set(bin, u)
      return u
    }
  }

  const style = h('style', undefined, STYLE + '\n' + charCss(doc.charShapes))
  const wrap = h('div', 'fp-hwp')
  const pagesBox = h('div')
  const readBox = h('div')
  wrap.append(pagesBox, readBox)
  const empty = isEmptyDoc(doc)
  const noteText = [opts.note, empty ? tr('내용이 없는 빈 문서입니다.', 'This document is empty.') : ''].filter(Boolean).join(' ')
  const banner = noteText ? h('div', 'fp-hwp-note', noteText) : null

  // Page shells with their final size, painted on demand.
  const shells = pages.map((p, i) => {
    const el = h('div', 'hp-page fp-page')
    el.setAttribute('data-fp-page', String(i + 1))
    el.style.width = em(p.width)
    // A page without saved layout grows with its flowing text.
    if (p.flow) el.style.minHeight = em(p.height)
    else el.style.height = em(p.height)
    el.setAttribute('role', 'document')
    el.setAttribute('aria-label', `${tr('쪽', 'Page')} ${i + 1}`)
    return el
  })
  const painted = new Uint8Array(pages.length)
  const ballooned = new Uint8Array(pages.length)
  // With memos, each page sits in a row with its memo pane on the right (the page keeps its size).
  const panes = shells.map((shell, i) => {
    if (!paneW[i]) return null
    const pane = h('div', 'hm-pane')
    pane.style.width = em(paneW[i])
    if (!pages[i].flow) pane.style.height = em(pages[i].height)
    return pane
  })
  pagesBox.append(
    ...shells.map((shell, i) => {
      const pane = panes[i]
      if (!pane) return shell
      const row = h('div', 'hp-row')
      row.append(shell, pane)
      return row
    })
  )
  wrap.classList.toggle('marks', marks)
  wrap.classList.toggle('memos', memos)

  let scale = 1
  let reading = false
  let readBuilt = false
  const basePx = () => BASE_PX * scale
  const balloons = (idx: number[]) => {
    if (!memos || !memoCount) return
    for (const i of idx) {
      if (!painted[i] || ballooned[i]) continue
      ballooned[i] = 1
      try {
        if (panes[i]) paintBalloons(shells[i], panes[i]!, pages[i], env, basePx())
      } catch (e) {
        console.warn('hwp: memo balloons failed', e)
      }
    }
  }
  const paint = (idx: number[]) => {
    env.fits = []
    const done: number[] = []
    for (const i of idx) {
      if (painted[i]) continue
      painted[i] = 1
      done.push(i)
      try {
        paintPage(shells[i], pages[i], env)
      } catch (e) {
        console.warn('hwp: page paint failed', e)
      }
    }
    fitLines(env.fits, basePx())
    env.fits = []
    balloons(done)
  }
  /** Pages in or near the viewport, from their geometry (no IntersectionObserver). */
  const check = () => {
    if (reading || signal.aborted) return
    const top = root.scrollTop
    const bottom = top + root.clientHeight
    const margin = root.clientHeight * 0.75 + 200
    const need: number[] = []
    let lo = 0
    let hi = shells.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const el = shells[mid]
      if (el.offsetTop + el.offsetHeight < top - margin) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < shells.length; i++) {
      const el = shells[i]
      if (el.offsetTop > bottom + margin) break
      if (!painted[i]) need.push(i)
    }
    if (need.length) paint(need)
  }

  // Background: paint the rest a page at a time so search and printing see everything.
  let timer = 0
  const idle = () => {
    if (signal.aborted) return
    if (!reading) {
      const next = painted.indexOf(0)
      if (next < 0) return
      paint([next])
    }
    timer = window.setTimeout(idle, 60)
  }

  const buildReading = () => {
    if (readBuilt) return
    readBuilt = true
    env.readingMemos = memoCount > 0
    doc.sections.forEach((sec, si) => {
      const box = h('div', 'hr-sec')
      env.page = pages.find((p) => p.section === doc.sections.indexOf(sec)) ?? null
      if (si > 0) {
        const b = h('div', 'hr-pb fm-only')
        b.append(h('span', undefined, tr(...BREAK_LABEL.section)))
        box.append(b)
      }
      const chunks: Para[][] = [[]]
      for (const p of sec.paras) {
        if ((p.pageBreak || doc.paraShapes[p.ps]?.pageBreakBefore) && chunks[chunks.length - 1].length) chunks.push([])
        chunks[chunks.length - 1].push(p)
      }
      const hf = (kind: 'header' | 'footer') => {
        for (const p of sec.paras) for (const c of p.ctrls) if (c && c.kind === kind && c.paras.some((q) => visibleText(q))) return c
        return null
      }
      const head = hf('header')
      if (head && head.kind === 'header') {
        const d = h('div', 'hr-hf')
        d.append(flowParas(head.paras, env))
        box.append(d)
      }
      for (const m of sec.masters ?? []) {
        if (!m.some(visibleText)) continue
        const d = h('div', 'hr-hf')
        d.append(flowParas(m, env))
        box.append(d)
      }
      chunks.forEach((ch, i) => {
        if (i) {
          const b = h('div', 'hr-pb')
          b.setAttribute('role', 'separator')
          b.append(h('span', undefined, tr(...BREAK_LABEL.page)))
          box.append(b)
        }
        box.append(flowParas(ch, env))
      })
      const foot = hf('footer')
      if (foot && foot.kind === 'footer') {
        const d = h('div', 'hr-hf f')
        d.append(flowParas(foot.paras, env))
        box.append(d)
      }
      // Footnotes and endnotes of the section at its end.
      const notes: { n: number; paras: Para[] }[] = []
      for (const p of sec.paras) for (const c of p.ctrls) if (c && (c.kind === 'footnote' || c.kind === 'endnote')) notes.push({ n: c.number, paras: c.paras })
      if (notes.length) {
        const nb = h('div', 'hr-notes')
        for (const n of notes) {
          const d = h('div')
          for (const p of n.paras) {
            const line = h('div', 'hr-p')
            appendRange(line, p, 0, p.text.length, env, { inNote: true, flow: true })
            d.append(line)
          }
          nb.append(d)
        }
        box.append(nb)
      }
      readBox.append(box)
    })
    env.readingMemos = false
  }

  const naturalWidth = () => Math.max(...pages.map((p, i) => p.width + (memos ? paneW[i] : 0))) / 1000 * BASE_PX + 24
  const fit = () => (reading ? 1 : clampZoom((root.clientWidth - 8) / naturalWidth(), 0.2, 4))
  const zoom = createZoom(
    1,
    (s) => {
      const ratio = root.scrollHeight > 0 ? root.scrollTop / root.scrollHeight : 0
      scale = s
      wrap.style.fontSize = `${BASE_PX * s}px`
      root.scrollTop = ratio * root.scrollHeight
      check()
    },
    fit,
    { min: 0.2, max: 5 }
  )
  wrap.style.fontSize = `${BASE_PX}px`

  const readBtn = toolbar.button({
    label: tr('읽기', 'Reading'),
    title: tr('읽기 모드: 화면 폭에 맞춰 줄바꿈', 'Reading layout: text wraps to the screen'),
    onClick: () => setMode(true)
  })
  const pageBtn = toolbar.button({
    label: tr('페이지', 'Page'),
    title: tr('페이지 모드: 한글과 같은 쪽 배치', 'Page layout: pages as Hangul lays them out'),
    onClick: () => setMode(false)
  })
  // 조판 부호: page and reading views are painted again with the marks.
  const marksBtn = toolbar.button({
    label: '¶',
    title: tr('조판 부호 보기 / 숨기기 (문단 끝, 줄 바꿈, 탭, 공백, 나누기)', 'Show / hide formatting marks (paragraph ends, line breaks, tabs, spaces, breaks)'),
    onClick: () => {
      marks = !marks
      env.marks = marks
      try {
        window.sessionStorage.setItem(MARKS_KEY, marks ? '1' : '0')
      } catch {
        /* storage unavailable: the choice lasts for this view */
      }
      marksBtn.setAttribute('aria-pressed', String(marks))
      wrap.classList.toggle('marks', marks)
      painted.fill(0)
      ballooned.fill(0)
      shells.forEach((el) => el.replaceChildren())
      panes.forEach((el) => el?.replaceChildren())
      readBuilt = false
      readBox.replaceChildren()
      if (reading) buildReading()
      check()
    }
  })
  marksBtn.setAttribute('aria-pressed', String(marks))
  if (memoCount) {
    const memoBtn = toolbar.button({
      label: `${tr('메모', 'Memos')} ${memoCount}`,
      title: tr(`메모 보기 / 숨기기 (${memoCount}개)`, `Show / hide memos (${memoCount})`),
      onClick: () => {
        memos = !memos
        memoBtn.setAttribute('aria-pressed', String(memos))
        wrap.classList.toggle('memos', memos)
        if (!reading) {
          if (root.clientWidth < naturalWidth() || scale < 1) zoom.set(fit())
          balloons(shells.map((_, i) => i))
        }
        check()
      }
    })
    memoBtn.setAttribute('aria-pressed', String(memos))
    // Reading view: a click on an anchor brings its note into view and marks it.
    readBox.addEventListener(
      'click',
      (ev) => {
        const a = (ev.target as HTMLElement | null)?.closest?.('.mm') as HTMLElement | null
        if (!a || !memos) return
        const note = readBox.querySelector<HTMLElement>(`.hr-memo[data-memo="${a.dataset.m}"]`)
        if (!note) return
        readBox.querySelectorAll('.hr-memo.on').forEach((el) => el.classList.remove('on'))
        note.classList.add('on')
        note.scrollIntoView({ block: 'nearest' })
      },
      { signal }
    )
  }
  const count = pages.length
  const info = [doc.format === 'HWP' ? `HWP ${doc.version}` : 'HWPX', `${count.toLocaleString()} ${tr('쪽', count === 1 ? 'page' : 'pages')}`]
  if (doc.notes.includes('equation')) info.push(tr('수식은 자리 표시', 'equations as placeholders'))
  toolbar.info(info.join(' · '))
  toolbar.zoom(zoom)
  bindZoomGestures(root, zoom, signal)

  const setMode = (next: boolean) => {
    reading = next
    readBtn.setAttribute('aria-pressed', String(reading))
    pageBtn.setAttribute('aria-pressed', String(!reading))
    wrap.classList.toggle('reading', reading)
    if (reading) buildReading()
    pagesBox.style.display = reading ? 'none' : ''
    readBox.style.display = reading ? '' : 'none'
    if (reading) zoom.set(1)
    else if (root.clientWidth < naturalWidth()) zoom.set(fit())
    else zoom.set(1)
    root.scrollTo(0, 0)
    check()
  }

  root.replaceChildren(style, ...(banner ? [banner] : []), wrap)
  root.addEventListener('scroll', check, { passive: true, signal })
  window.addEventListener('resize', check, { signal })
  setMode(ctx.compact)
  if (!reading) check()
  timer = window.setTimeout(idle, 250)
  return () => window.clearTimeout(timer)
}

const MARKS_KEY = 'fp-hwp-marks'

const visibleText = (p: Para): boolean => !!p.text.replace(/￼/g, '').trim()

/** No text, objects, headers or master pages anywhere. */
function isEmptyDoc(doc: HangulDoc): boolean {
  for (const s of doc.sections) {
    if (s.masters?.some((m) => m.some(visibleText))) return false
    for (const p of s.paras) {
      if (visibleText(p)) return false
      for (const c of p.ctrls) {
        if (!c) continue
        if (c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') return false
        if ((c.kind === 'header' || c.kind === 'footer' || c.kind === 'footnote' || c.kind === 'endnote') && c.paras.some(visibleText)) return false
      }
    }
  }
  return true
}

export { ctrlIndex }
