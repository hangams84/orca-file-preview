/** Saved line layout that cannot be trusted, and the layout this viewer makes in its place.
 *
 *  Hangul saves every paragraph with its line segments (PARA_LINE_SEG / <hp:lineseg>) and the
 *  page view draws from them. Files written by programs (python-hwpx, LLM agents writing OWPML,
 *  templates edited by tools) often carry none, a copy of one placeholder segment in every
 *  paragraph, or segments that no longer match the text. Hangul lays such paragraphs out again
 *  when it opens the file; so does this module:
 *
 *  - `listTrusted` checks a paragraph list (section body, cell, text box, caption, header…)
 *    for segments that cannot be Hangul's: missing, text positions out of order or past the text,
 *    lines going back up inside a cell, paragraphs drawn over each other, a text height far from
 *    the character size, a line far narrower than its text, a table line shorter than its table.
 *  - an untrusted list is laid out again from the top (`relayList`): line breaks from measured
 *    text widths and Hangul's break rules, heights from the character size and line spacing,
 *    tables and paragraph-anchored objects taking their room, pages filled to the body height.
 *    Paragraphs whose own segments look right keep their line breaks and heights.
 *  - tab widths follow Hangul's tab rules (`tabReach`): the paragraph's tab stops (left, right,
 *    centre, decimal, with leaders), the automatic right stop at the text edge, then the
 *    section's default stops. A tab Hangul saved with its width keeps that width.
 *
 *  Lists Hangul saved are left exactly as they are. Pure computation: text widths come from a
 *  `Measure` (canvas in the page, an estimate in tests). */
import { anchorAbove, capTop, columnBoxes, headRows, numberParas, rowCut, splitRows, tableGeom } from './layout.ts'
import {
  DEFAULT_CHAR,
  DEFAULT_PARA,
  paperSize,
  type CharShape,
  type HangulDoc,
  type LineSeg,
  type Obj,
  type Para,
  type ParaShape,
  type Section,
  type TabDef,
  type TabType
} from './model.ts'

/** Width (HWPUNIT) of `text` drawn with char shape `cs` (size, ratio and letter spacing included). */
export type Measure = (text: string, cs: CharShape) => number

const relaid = new WeakSet<HangulDoc>()

/** Effective character size (HWPUNIT) of a char shape. */
export const charSize = (cs: CharShape): number => (cs.height * (cs.relSize || 100)) / 100

/** A measure without fonts: Hangul / CJK full width, Latin by rough classes. Used in tests and as
 *  the fallback when no canvas is available. */
export function estimateMeasure(): Measure {
  return (text, cs) => {
    const size = charSize(cs)
    let w = 0
    for (const ch of text) {
      const c = ch.codePointAt(0)!
      let em: number
      if (isWide(c)) em = 1
      else if (ch === ' ') em = 0.33
      else if ('iljI.,:;\'|!`()[]{}'.includes(ch)) em = 0.3
      else if ('mwMW@%'.includes(ch)) em = 0.85
      else if (c >= 0x30 && c <= 0x39) em = 0.55
      else if (c >= 0x41 && c <= 0x5a) em = 0.65
      else em = 0.52
      // 자간 is a share of each character's own advance (measured on Hangul's PDF output).
      w += em * size * ((cs.ratio || 100) / 100) * (1 + cs.spacing / 100)
    }
    return w
  }
}

// ASCII advance widths (1/1000 em, U+0020-U+007E) of Hangul's default faces, from the fonts Hancom
// ships (함초롬바탕 = HCR Batang, 함초롬돋움 = HCR Dotum; bold has the same advances). Hangul
// syllables, jamo and most CJK symbols are 970, ideographs 1000. Used whatever fonts the viewer has,
// so line breaks follow Hangul even where these fonts are not installed.
const HCR_BATANG = [300, 320, 320, 610, 610, 830, 724, 320, 320, 320, 550, 550, 320, 550, 320, 550, 550, 550, 550, 550, 550, 550, 550, 550, 550, 550, 320, 320, 550, 550, 550, 550, 830, 706, 605, 685, 719, 627, 617, 683, 734, 305, 315, 660, 605, 839, 734, 732, 603, 705, 660, 627, 664, 731, 706, 910, 705, 705, 626, 320, 550, 320, 550, 550, 320, 569, 597, 552, 597, 536, 356, 562, 635, 287, 288, 582, 287, 907, 635, 588, 597, 579, 478, 496, 356, 635, 563, 720, 542, 543, 486, 320, 320, 320, 550]
const HCR_DOTUM = [300, 333, 339, 686, 626, 853, 761, 260, 313, 313, 498, 548, 258, 466, 270, 374, 550, 550, 550, 550, 550, 550, 550, 550, 550, 550, 312, 312, 600, 534, 600, 570, 865, 654, 664, 633, 701, 625, 609, 645, 694, 317, 515, 664, 584, 826, 728, 676, 660, 681, 683, 617, 573, 702, 594, 897, 607, 581, 584, 338, 373, 329, 562, 532, 373, 563, 581, 513, 578, 567, 336, 563, 594, 271, 268, 559, 258, 919, 595, 582, 552, 552, 427, 513, 349, 595, 469, 760, 483, 466, 479, 372, 342, 372, 546]
const HCR_SYMBOLS: Record<string, [number, number]> = {
  '·': [320, 294], '‘': [320, 288], '’': [320, 288], '“': [480, 451], '”': [480, 453], '…': [960, 702], '※': [770, 690],
  '–': [625, 348], '—': [875, 522], '•': [399, 586], '°': [291, 306], '×': [617, 587], '「': [500, 500], '」': [500, 500]
}

/** Advance (em) of a character in one of Hangul's default faces, or null for other faces. */
export function hcrAdvance(ch: string, face: string): number | null {
  const f = face.replace(/\s+/g, '').toLowerCase()
  const dotum = f === '함초롬돋움' || f === 'hcrdotum'
  if (!dotum && f !== '함초롬바탕' && f !== 'hcrbatang') return null
  const c = ch.charCodeAt(0)
  if (c >= 0x20 && c <= 0x7e) return (dotum ? HCR_DOTUM : HCR_BATANG)[c - 0x20] / 1000
  const sym = HCR_SYMBOLS[ch]
  if (sym) return sym[dotum ? 1 : 0] / 1000
  if (c >= 0x4e00 && c <= 0x9fff) return 1
  if (isWide(c) || (c >= 0x2460 && c <= 0x25ff)) return 0.97
  return null
}

/** Hangul's own width rules on top of a font measure: a space is half the character size unless the
 *  char shape uses the font's space (글꼴에 어울리는 빈칸), and Hangul's default faces use their real
 *  advances. Ratio (장평) and letter spacing (자간) apply as in Hangul. */
export function hangulMeasure(base: Measure): Measure {
  return (text, cs) => {
    const size = charSize(cs)
    const ratio = (cs.ratio || 100) / 100
    const k = 1 + cs.spacing / 100
    let w = 0
    let rest = ''
    for (const ch of text) {
      let em: number | null = null
      if (ch === ' ' && !cs.fontSpace) em = 0.5
      else {
        const c = ch.charCodeAt(0)
        em = hcrAdvance(ch, c < 0x80 ? cs.latinFace : cs.hangulFace)
      }
      if (em == null) rest += ch
      else w += em * size * ratio * k
    }
    return rest ? w + base(rest, cs) : w
  }
}

function isWide(c: number): boolean {
  return (
    (c >= 0x1100 && c <= 0x11ff) ||
    (c >= 0x2e80 && c <= 0xa4cf) ||
    (c >= 0xac00 && c <= 0xd7a3) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0xfe30 && c <= 0xfe4f) ||
    (c >= 0xff00 && c <= 0xff60) ||
    (c >= 0xffe0 && c <= 0xffe6) ||
    (c >= 0x3000 && c <= 0x303f)
  )
}

const isHangulOrCjk = (ch: string): boolean => {
  const c = ch.charCodeAt(0)
  return (c >= 0xac00 && c <= 0xd7a3) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3130 && c <= 0x318f)
}
/** Characters that never start a line (closing marks) or never end one (opening marks). */
const NO_START = new Set([...')]}>.,:;!?%’”」』〉》）．，、。·…‥~-'])
const NO_END = new Set([...'([{<‘“「『〈《（'])

interface Ctx {
  doc: HangulDoc
  measure: Measure
  prefixes: Map<Para, string>
  tabStop: number
}

// ---------------------------------------------------------------- entry

/** Checks every paragraph list of the document and lays out again the lists whose saved segments
 *  cannot be Hangul's. Fills each paragraph's tab widths. Idempotent (once per document). */
export function relayout(doc: HangulDoc, fontMeasure: Measure = estimateMeasure()): void {
  if (relaid.has(doc)) return
  relaid.add(doc)
  joinCells(doc)
  const measure = hangulMeasure(fontMeasure)
  const prefixes = numberParas(doc)
  for (const sec of doc.sections) {
    const ctx: Ctx = { doc, measure, prefixes, tabStop: sec.tabStop && sec.tabStop > 0 ? sec.tabStop : 4000 }
    const size = paperSize(sec.page)
    const p = sec.page
    const bodyW = Math.max(1000, size.width - p.left - p.right - p.gutter)
    const bodyH = Math.max(1000, size.height - p.top - p.header - p.bottom - p.footer)
    const colW = firstColumnWidth(sec.paras, bodyW)
    for (const m of sec.masters ?? []) relayBox(m, bodyW, ctx)
    for (const para of sec.paras) nested(para, colW, bodyW, ctx)
    if (!listTrusted(sec.paras, ctx, { body: bodyH, width: colW, cols: multiColumn(sec.paras) })) relayBody(sec, colW, bodyH, ctx)
    else for (const para of sec.paras) fillTabs(para, colW, ctx)
  }
}

/** Lists inside the objects and controls of a paragraph, innermost first. */
function nested(para: Para, colW: number, bodyW: number, ctx: Ctx): void {
  for (const c of para.ctrls) {
    if (!c) continue
    if (c.kind === 'header' || c.kind === 'footer' || c.kind === 'footnote' || c.kind === 'endnote') relayBox(c.paras, bodyW, ctx)
    else if (c.kind === 'section') for (const m of c.masters ?? []) relayBox(m, bodyW, ctx)
    else if (c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') objLists(c, colW, ctx)
  }
}

/** A cell Hangul split over pages (셀 단위로 나눔) saves the lines after the page break from the
 *  top again. Joins them into one column: each line that goes back up continues below the line
 *  before it, as the cell's content runs on in one piece. */
export function joinSplitCell(paras: Para[]): void {
  let shift = 0
  let prev: LineSeg | null = null
  let prevTop = -Infinity
  for (const p of paras) {
    for (let li = 0; li < p.lines.length; li++) {
      const l = p.lines[li]
      const top = l.y + shift
      if (prev && top < prevTop) {
        // Equal starts beside a floating object stay; a line above the last one is the next page.
        shift += prev.y + prev.height + prev.spacing - l.y
      }
      if (shift) p.lines[li] = { ...l, y: l.y + shift }
      prev = p.lines[li]
      prevTop = prev.y
    }
  }
}

/** Joins every split cell of the document (tables in cells, boxes and notes included) before any
 *  table geometry is measured. */
function joinCells(doc: HangulDoc): void {
  const seen = new WeakSet<object>()
  const list = (paras: Para[]) => {
    for (const p of paras) for (const c of p.ctrls) if (c) ctrl(c)
  }
  const ctrl = (c: NonNullable<Para['ctrls'][number]>) => {
    if (seen.has(c)) return
    seen.add(c)
    if (c.kind === 'table') for (const cell of c.cells) {
      joinSplitCell(cell.paras)
      list(cell.paras)
    }
    else if (c.kind === 'shape') {
      if (c.text) list(c.text.paras)
      for (const ch of c.children ?? []) ctrl(ch)
    } else if ('paras' in c && Array.isArray(c.paras)) list(c.paras)
  }
  for (const sec of doc.sections) list(sec.paras)
}

function objLists(o: Obj, colW: number, ctx: Ctx): void {
  if (o.kind === 'table') {
    for (const cell of o.cells) {
      const w = Math.max(500, cell.width - cell.margin[0] - cell.margin[1])
      for (const p of cell.paras) nested(p, w, w, ctx)
      relayBox(cell.paras, w, ctx)
    }
  } else if (o.kind === 'shape') {
    if (o.text) {
      const w = Math.max(500, o.pos.width - o.text.margin[0] - o.text.margin[1])
      for (const p of o.text.paras) nested(p, w, w, ctx)
      relayBox(o.text.paras, w, ctx)
    }
    for (const ch of o.children ?? []) objLists(ch, colW, ctx)
  }
  if (o.caption) {
    const w = o.caption.side === 'left' || o.caption.side === 'right' ? o.caption.width || 8504 : o.kind === 'table' ? tableWidth(o) : o.pos.width
    for (const p of o.caption.paras) nested(p, w, w, ctx)
    relayBox(o.caption.paras, Math.max(500, w), ctx)
  }
}

/** Width of a table from its cells' widths, without computing (and caching) its row heights. */
function tableWidth(t: Extract<Obj, { kind: 'table' }>): number {
  let max = 0
  const rows = new Map<number, number>()
  for (const c of t.cells) rows.set(c.row, (rows.get(c.row) ?? 0) + c.width)
  for (const w of rows.values()) max = Math.max(max, w)
  return max || t.pos.width
}

function relayBox(paras: Para[], width: number, ctx: Ctx): void {
  if (!paras.length) return
  if (listTrusted(paras, ctx, { body: 0, width })) {
    for (const p of paras) fillTabs(p, width, ctx)
    return
  }
  relayList(paras, width, ctx)
}

// ---------------------------------------------------------------- trust

const ps = (ctx: Ctx, p: Para): ParaShape => ctx.doc.paraShapes[p.ps] ?? DEFAULT_PARA
const csAt = (ctx: Ctx, p: Para, i: number): CharShape => {
  let cs = p.runs[0]?.cs ?? 0
  for (const r of p.runs) if (r.start <= i) cs = r.cs
  return ctx.doc.charShapes[cs] ?? DEFAULT_CHAR
}

/** The width of the first column of a section (the body width without a columns control). */
function firstColumnWidth(paras: Para[], bodyW: number): number {
  for (const c of paras[0]?.ctrls ?? []) if (c?.kind === 'columns') return columnBoxes(c, bodyW)[0]?.w ?? bodyW
  return bodyW
}

/** A section with several columns: its lines go back up at each column, full or balanced short. */
const multiColumn = (paras: Para[]) => paras.some((p) => p.ctrls.some((c) => c?.kind === 'columns' && c.count > 1))

const visible = (ch: string) => ch !== '\t' && ch !== '\n' && ch !== '￼' && ch.trim() !== ''

/** Why a paragraph list's saved segments cannot be Hangul's, or null when they can.
 *  `body` is the page body height for a section body (lines may go back up there: next page or
 *  column), 0 for lists that do not break over pages. */
export function untrustReason(paras: Para[], ctx: Ctx, area: { body: number; width: number; cols?: boolean }): string | null {
  let prevTop = -Infinity
  let prevBottom = -Infinity
  let firstTops = 0
  let sameTop = 0
  let lastFirst = NaN
  for (let pi = 0; pi < paras.length; pi++) {
    const p = paras[pi]
    if (!p.lines.length) return `paragraph ${pi}: no line segments`
    const before = prevBottom
    let k = -1
    for (let li = 0; li < p.lines.length; li++) {
      const l = p.lines[li]
      // Equal starts happen (Hangul repeats a line beside a floating object); going back does not.
      if (li > 0 && l.start < p.lines[li - 1].start) return `paragraph ${pi}: text positions out of order`
      if (l.start > p.text.length) return `paragraph ${pi}: text position past the text`
      if (!(l.height >= 0) || l.height > 2_000_000) return `paragraph ${pi}: line height ${l.height}`
      const top = l.y
      // A paragraph Hangul's pagination rules move to the next page leaves the page short: it starts
      // on a new page (쪽 나눔 / 문단 앞에서 항상 쪽 나눔) or keeps itself, its lines or the next
      // paragraph together (문단 보호, 외톨이줄 보호, 다음 문단과 함께).
      const sh = ps(ctx, p)
      const ruled = !!(p.pageBreak || p.columnBreak || sh.pageBreakBefore || sh.keepLines || sh.widowOrphan || (pi > 0 && ps(ctx, paras[pi - 1]).keepWithNext))
      // A paragraph at the same place as the previous one that reaches over half the body below it
      // (a page-high table set as a character) starts the next page.
      const sameTopPage =
        area.body > 0 && li === 0 && top <= prevTop && (prevBottom - top > area.body * 0.5 || (top <= 1 && !!(p.pageBreak || p.columnBreak || sh.pageBreakBefore)))
      const pageBack = sameTopPage || (area.body > 0 && top < prevTop && (area.cols || (ruled || li > 0 ? prevBottom > area.body * 0.5 || top < prevTop / 2 || (ruled && top <= 1) : prevBottom > area.body * 0.5)))
      if (li === 0) {
        if (top === lastFirst && !p.pageBreak && !p.columnBreak && !sh.pageBreakBefore) sameTop++
        lastFirst = top
        firstTops++
        if (pi > 0 && top < prevBottom - Math.max(300, 0.5 * (p.lines[0].height || 0)) && !pageBack) return `paragraph ${pi}: starts above the end of the previous one`
      } else if (top < prevTop && !pageBack) return `paragraph ${pi}: line ${li} goes back up`
      // Text height against the characters of the line (no objects on it).
      const s = l.start
      const e = Math.min(p.text.length, li + 1 < p.lines.length ? p.lines[li + 1].start : p.text.length)
      let maxSize = 0
      let hasObj = false
      let hasTab = false
      let txt = ''
      for (let i = s; i < e; i++) {
        const ch = p.text[i]
        if (ch === '￼') {
          k = ctrlNo(p, i)
          const c = p.ctrls[k]
          if (c && (c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder' || c.kind === 'autonum')) hasObj = true
          continue
        }
        if (ch === '\t') hasTab = true
        if (!visible(ch)) continue
        maxSize = Math.max(maxSize, charSize(csAt(ctx, p, i)))
        txt += ch
      }
      if (!hasObj && maxSize > 0) {
        const th = l.textHeight || l.height
        if (th > 0 && (th < maxSize * 0.55 || th > maxSize * 2.6)) return `paragraph ${pi}: text height ${th} for ${maxSize} characters`
        if (!hasTab && txt.length >= 6 && l.width > 0) {
          const natural = measureRange(p, s, e, ctx)
          if (natural > l.width * 1.3 + 500) return `paragraph ${pi}: line ${li} text ${Math.round(natural)} wide in ${l.width}`
        }
        if (l.width <= 0 && txt.length >= 2) return `paragraph ${pi}: line ${li} has no width`
        if (area.width > 0 && l.x + l.width > area.width * 1.02 + 300) return `paragraph ${pi}: line ${li} reaches ${l.x + l.width} in a ${Math.round(area.width)} wide area`
      }
      // A table set as a character alone on its line: the line is as tall as the table.
      if (hasObj) {
        for (let i = s; i < e; i++) {
          if (p.text[i] !== '￼') continue
          const c = p.ctrls[ctrlNo(p, i)]
          if (c && c.kind === 'table' && c.pos.inline) {
            // The cells are laid out before the list holding the table, so the grown rows count.
            const want = Math.max(c.pos.height, tableGeom(c).height)
            if (want > 2000 && l.height < want * 0.6) return `paragraph ${pi}: table line ${l.height} for a ${want} table`
          }
        }
      }
      prevTop = top
      prevBottom = pageBack ? top + l.height : Math.max(prevBottom, top + l.height)
    }
    // Paragraph-anchored objects that push text down count as the paragraph's bottom (a table
    // running onto the next pages lets the next paragraph start at the top of a page).
    for (const c of p.ctrls) {
      if (!c || !(c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder')) continue
      if (c.pos.inline || c.pos.vertRel !== 'para' || !(c.pos.wrap === 'topbottom' || c.pos.wrap === 'square')) continue
      // Hangul saves the anchor paragraph's first line under a top-and-bottom object that pushed it.
      const top0 = c.pos.wrap === 'topbottom' ? (anchorAbove(c, p.lines[0].y, Math.max(0, before)) ?? p.lines[0].y) : p.lines[0].y
      // A table's saved size is its first state; rows grown by their cells make it run further, so a
      // table saved just under the body height can still run onto the next pages.
      const height = c.kind === 'table' ? Math.max(c.pos.height, tableGeom(c).height) : c.pos.height
      const bottom = top0 + c.pos.y + height
      if (area.body > 0 && bottom > area.body) {
        // It runs onto the next page: the text after it continues wherever the table ends there.
        prevTop = -Infinity
        prevBottom = -Infinity
        break
      }
      prevBottom = Math.max(prevBottom, bottom)
    }
  }
  if (firstTops >= 3 && sameTop >= Math.max(2, firstTops * 0.4)) return `${sameTop} paragraphs share one position`
  return null
}

export function listTrusted(paras: Para[], ctx: Ctx, area: { body: number; width: number; cols?: boolean }): boolean {
  return untrustReason(paras, ctx, area) == null
}

const ctrlNoCache = new WeakMap<Para, Int32Array>()
function ctrlNo(p: Para, i: number): number {
  let a = ctrlNoCache.get(p)
  if (!a) {
    a = new Int32Array(p.text.length + 1)
    let n = -1
    for (let j = 0; j < p.text.length; j++) {
      if (p.text.charCodeAt(j) === 0xfffc) n++
      a[j] = n
    }
    ctrlNoCache.set(p, a)
  }
  return a[i]
}

function measureRange(p: Para, s: number, e: number, ctx: Ctx): number {
  let w = 0
  let buf = ''
  let cs: CharShape | null = null
  for (let i = s; i < e; i++) {
    const ch = p.text[i]
    if (ch === '￼' || ch === '\n') continue
    const c = csAt(ctx, p, i)
    if (c !== cs) {
      if (buf && cs) w += ctx.measure(buf, cs)
      buf = ''
      cs = c
    }
    buf += ch === '\t' ? ' ' : ch
  }
  if (buf && cs) w += ctx.measure(buf, cs)
  return w
}

// ---------------------------------------------------------------- tabs

/** How far a tab at `x` reaches on a line ending at `right` (both from the column's left edge):
 *  Hangul's rule (as measured by python-hwpx against Hancom Office). The paragraph's stops come
 *  first, the first past `x` whose text can take it: a left stop starts the text there, a right
 *  stop ends it there, a centre stop centres it, a decimal stop puts its last full stop there; an
 *  aligned text does not pass the line's end. The automatic right stop sits at the line's end.
 *  Then the default stops every `interval`. Returns the width and the stop's leader. */
export function tabReach(
  x: number,
  right: number,
  def: TabDef | undefined,
  indent: { left: number; indent: number },
  interval: number,
  after: (toPoint: boolean) => number
): { width: number; leader: number; type: TabType } {
  const stops: { pos: number; type: TabType; leader: number }[] = [...(def?.stops ?? [])]
  if (def?.autoLeft && indent.indent < 0) stops.push({ pos: indent.left - indent.indent, type: 'left', leader: 0 })
  if (def?.autoRight) stops.push({ pos: right, type: 'right', leader: 0 })
  stops.sort((a, b) => a.pos - b.pos)
  let passed = false
  for (const s of stops) {
    if (s.pos <= x + 1) continue
    let start = s.type === 'right' ? s.pos - after(false) : s.type === 'center' ? s.pos - after(false) / 2 : s.type === 'decimal' ? s.pos - after(true) : s.pos
    if (s.type !== 'left' || passed) start = Math.min(start, right - after(false))
    if (start >= x) return { width: start - x, leader: s.leader, type: s.type }
    passed = true
  }
  const step = interval > 0 ? interval : 4000
  const reach = (Math.floor(x / step) + 1) * step - x
  return { width: passed && x + reach + after(false) > right ? 0 : reach, leader: 0, type: 'left' }
}

/** Where the text of line `li` starts inside its line box: Hangul's saved lines (horzpos /
 *  horzsize) leave out the paragraph indent, a first-line indent (들여쓰기) moving line 0 right and
 *  a hanging one (내어쓰기) the lines after it. */
export function indentShift(shape: ParaShape | undefined, li: number): number {
  const ind = shape?.indent ?? 0
  return li === 0 ? Math.max(ind, 0) : Math.max(-ind, 0)
}

/** Tab widths of a paragraph laid out from its (saved or made) lines. A tab Hangul saved with its
 *  width keeps it; others follow `tabReach` from the measured text before them. */
function fillTabs(p: Para, colW: number, ctx: Ctx): void {
  if (!p.text.includes('\t')) return
  const shape = ps(ctx, p)
  const def = ctx.doc.tabDefs?.[shape.tabDef ?? 0]
  const widths: number[] = []
  const leaders: number[] = []
  let k = 0
  p.lines.forEach((l, li) => {
    const s = l.start
    const e = li + 1 < p.lines.length ? p.lines[li + 1].start : p.text.length
    let x = l.x + indentShift(shape, li)
    const right = l.x + l.width
    for (let i = s; i < e; i++) {
      const ch = p.text[i]
      if (ch !== '\t') {
        if (ch !== '￼' && ch !== '\n') x += ctx.measure(ch, csAt(ctx, p, i))
        else if (ch === '￼') x += inlineWidth(p, i)
        continue
      }
      const saved = p.tabs?.[k]
      let w: number
      let leader: number
      const r = tabReach(x, right || colW, def, { left: shape.left, indent: shape.indent }, ctx.tabStop, (pt) => textAfter(p, i, e, pt, ctx))
      if (saved && saved.width > 0 && !p.relaid && !staleTab(saved.width, r)) {
        w = saved.width
        leader = saved.leader
      } else {
        w = r.width
        leader = saved?.leader || r.leader
      }
      widths[k] = w
      leaders[k] = leader
      x += w
      k++
    }
  })
  p.tabW = widths
  p.tabLeader = leaders
}

/** A saved tab width that misses the right, centre or decimal stop it aims at by more than text
 *  measurement can explain: written by a tool (a template copied, the text changed after), not
 *  by Hangul, which saves the width it drew. Left and default stops keep the saved width. */
export function staleTab(saved: number, reach: { width: number; type: TabType }): boolean {
  return reach.type !== 'left' && Math.abs(saved - reach.width) > Math.max(1500, reach.width * 0.1)
}

function textAfter(p: Para, tab: number, end: number, toPoint: boolean, ctx: Ctx): number {
  let stop = p.text.indexOf('\t', tab + 1)
  if (stop < 0 || stop > end) stop = end
  const nl = p.text.indexOf('\n', tab + 1)
  if (nl >= 0 && nl < stop) stop = nl
  if (toPoint) {
    const dot = p.text.lastIndexOf('.', stop - 1)
    if (dot > tab) stop = dot
  }
  let w = 0
  for (let i = tab + 1; i < stop; i++) {
    const ch = p.text[i]
    if (ch === '￼') w += inlineWidth(p, i)
    else if (ch !== '\n') w += ctx.measure(ch, csAt(ctx, p, i))
  }
  // Trailing spaces hang past the line end.
  for (let i = stop - 1; i > tab && p.text[i] === ' '; i--) w -= ctx.measure(' ', csAt(ctx, p, i))
  return Math.max(0, w)
}

/** Width an inline object takes on its line (with its outer margins); 0 for other controls. */
function inlineWidth(p: Para, i: number): number {
  const c = p.ctrls[ctrlNo(p, i)]
  if (!c || !(c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') || !c.pos.inline) return 0
  const w = c.kind === 'table' ? tableGeom(c).width : c.pos.width
  return w + c.pos.margin[0] + c.pos.margin[1]
}

function inlineHeight(p: Para, i: number): number {
  const c = p.ctrls[ctrlNo(p, i)]
  if (!c || !(c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') || !c.pos.inline) return 0
  return objOuterHeight(c) + c.pos.margin[2] + c.pos.margin[3]
}

function objOuterHeight(o: Obj): number {
  const h = o.kind === 'table' ? tableGeom(o).height : o.pos.height
  const cap = o.caption
  if (!cap || cap.side === 'left' || cap.side === 'right') return h
  let ch = 0
  for (const p of cap.paras) for (const l of p.lines) ch = Math.max(ch, l.y + l.height)
  return h + cap.gap + ch
}

// ---------------------------------------------------------------- line breaking

interface Made {
  lines: LineSeg[]
  /** Height from the first line's top to the last line's bottom plus its spacing. */
  advance: number
}

/** Breaks a paragraph into lines `width` wide (from the column's left edge) and gives each the
 *  metrics Hangul would: text height = the largest character, baseline at 85 %, spacing from the
 *  paragraph's line spacing; an inline object makes its line as tall as itself. y starts at 0. */
export function breakLines(p: Para, width: number, ctx: Ctx): LineSeg[] {
  const shape = ps(ctx, p)
  const pre = ctx.prefixes.get(p)
  const label = pre ? ctx.measure(pre + ' ', csAt(ctx, p, 0)) : 0
  const firstX = shape.left + Math.max(shape.indent, 0) + label
  const restX = shape.left + Math.max(-shape.indent, 0)
  const right = width - shape.right
  const def = ctx.doc.tabDefs?.[shape.tabDef ?? 0]
  const keepLatin = shape.breakLatin !== 'break'
  const keepHangul = shape.breakNonLatin === 'keep'
  const text = p.text
  const n = text.length
  const starts: number[] = [0]
  const tabW: number[] = []
  const tabL: number[] = []
  let x = firstX
  let lineStart = 0
  let lastBreak = -1 // index where the next line may start
  let tabK = 0
  const tabIndex = (i: number) => {
    let k = 0
    for (let j = 0; j < i; j++) if (text[j] === '\t') k++
    return k
  }
  const canBreakBefore = (i: number): boolean => {
    if (i <= lineStart) return false
    const a = text[i - 1]
    const b = text[i]
    if (b === ' ') return false
    if (a === ' ' || a === '\t') return true
    if (a === '￼' || b === '￼') return true
    if (NO_START.has(b) || NO_END.has(a)) return false
    if (isHangulOrCjk(a) || isHangulOrCjk(b)) {
      if (isHangulOrCjk(a) && isHangulOrCjk(b)) return !keepHangul
      return true
    }
    return !keepLatin
  }
  for (let i = 0; i < n; i++) {
    const ch = text[i]
    if (ch === '\n') {
      starts.push(i + 1)
      lineStart = i + 1
      lastBreak = -1
      x = restX
      continue
    }
    if (canBreakBefore(i)) lastBreak = i
    let w: number
    if (ch === '\t') {
      const k = tabIndex(i)
      const lineEnd = (() => {
        const nl = text.indexOf('\n', i + 1)
        return nl < 0 ? n : nl
      })()
      const r = tabReach(x, right, def, { left: shape.left, indent: shape.indent }, ctx.tabStop, (pt) => textAfter(p, i, lineEnd, pt, ctx))
      w = r.width
      tabW[k] = w
      tabL[k] = p.tabs?.[k]?.leader || r.leader
      tabK = k
    } else if (ch === '￼') w = inlineWidth(p, i)
    else w = ctx.measure(ch, csAt(ctx, p, i))
    if (ch !== ' ' && x + w > right + 1 && i > lineStart) {
      const at = lastBreak > lineStart ? lastBreak : i
      starts.push(at)
      lineStart = at
      lastBreak = -1
      // Re-measure the carried-over text on the new line.
      x = restX
      for (let j = at; j < i; j++) {
        const cj = text[j]
        if (cj === '\t') x += tabW[tabIndex(j)] ?? 0
        else if (cj === '￼') x += inlineWidth(p, j)
        else x += ctx.measure(cj, csAt(ctx, p, j))
      }
      if (ch === '\t') {
        // The tab moved to the new line: measure it again there.
        const lineEnd = text.indexOf('\n', i + 1) < 0 ? n : text.indexOf('\n', i + 1)
        const r = tabReach(x, right, def, { left: shape.left, indent: shape.indent }, ctx.tabStop, (pt) => textAfter(p, i, lineEnd, pt, ctx))
        w = r.width
        tabW[tabK] = w
      }
    }
    x += w
  }
  p.tabW = tabW
  p.tabLeader = tabL
  // Metrics per line.
  const lines: LineSeg[] = []
  const baseSize = charSize(csAt(ctx, p, 0))
  for (let li = 0; li < starts.length; li++) {
    const s = starts[li]
    const e = li + 1 < starts.length ? starts[li + 1] : n
    let size = 0
    let objH = 0
    for (let i = s; i < e; i++) {
      const ch = text[i]
      if (ch === '￼') objH = Math.max(objH, inlineHeight(p, i))
      else if (ch !== '\n') size = Math.max(size, charSize(csAt(ctx, p, i)))
    }
    if (!size) size = li === 0 ? baseSize : charSize(csAt(ctx, p, Math.max(0, s - 1)))
    const th = Math.max(size, objH)
    const spacing = lineSpacing(shape, size)
    // Saved as Hangul saves lines: the box without the indent, which is applied when drawing.
    const x0 = (li === 0 ? firstX : restX) - indentShift(shape, li)
    lines.push({ start: s, y: 0, height: th, textHeight: th, baseline: Math.round(th * 0.85), spacing, x: x0, width: Math.max(0, right - x0), flags: 0 })
  }
  return lines
}

function lineSpacing(shape: ParaShape, size: number): number {
  const v = shape.lineSpacing
  switch (shape.lineSpacingType) {
    case 'fixed':
      return v > 0 ? v - size : 0
    case 'space':
      return Math.max(0, v)
    case 'atleast':
      return Math.max(Math.round(size * 0.6), v - size)
    default:
      return Math.round((size * ((v || 160) - 100)) / 100)
  }
}

/** Lines of a paragraph: its own when they look right, else broken again. y from 0. */
function paraLines(p: Para, width: number, ctx: Ctx, keep: boolean): Made {
  let lines: LineSeg[]
  if (keep && p.lines.length && listTrusted([p], ctx, { body: 0, width })) {
    // Its own line breaks and heights, one line after another.
    let y = 0
    lines = p.lines.map((l) => {
      const out = { ...l, y }
      y += l.height + l.spacing
      return out
    })
    const tmp = { ...p, lines } as Para
    fillTabs(tmp, width, ctx)
    p.tabW = tmp.tabW
    p.tabLeader = tmp.tabLeader
  } else {
    p.relaid = true
    lines = breakLines(p, width, ctx)
    let y = 0
    for (const l of lines) {
      l.y = y
      y += l.height + l.spacing
    }
  }
  const last = lines[lines.length - 1]
  return { lines, advance: last ? last.y + last.height + last.spacing : 0 }
}

// ---------------------------------------------------------------- lists

/** A list that does not break over pages (cell, text box, caption, header…): paragraphs one after
 *  another from y = 0. */
export function relayList(paras: Para[], width: number, ctx: Ctx): void {
  let y = 0
  for (const p of paras) {
    const shape = ps(ctx, p)
    y += shape.before
    const m = paraLines(p, width, ctx, true)
    for (const l of m.lines) l.y += y
    p.lines = m.lines
    y += m.advance + shape.after
    y = Math.max(y, floatBottom(p, m.lines[0]?.y ?? y))
  }
}

/** Bottom of the paragraph-anchored objects that push text down (top-and-bottom / square
 *  wrapping), relative to the list; -Infinity when there are none. */
function floatBottom(p: Para, paraTop: number): number {
  let b = -Infinity
  for (const c of p.ctrls) {
    if (!c || !(c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder')) continue
    if (c.pos.inline || c.pos.vertRel !== 'para' || !(c.pos.wrap === 'topbottom' || c.pos.wrap === 'square')) continue
    b = Math.max(b, paraTop + c.pos.y + c.pos.margin[2] + objOuterHeight(c) + c.pos.margin[3])
  }
  return b
}

/** A section body: paragraphs one after another, a line that does not fit the page body starts
 *  the next page (y back to 0, which the page layout reads as a new page). A table taller than
 *  the room left continues on the next pages row by row, as the page layout places it. Hangul's
 *  pagination rules apply: 문단 앞에서 항상 쪽 나눔 (page break before), 문단 보호 (keep the lines
 *  together), 외톨이줄 보호 (no single first or last line of a paragraph alone on a page) and
 *  다음 문단과 함께 (keep with the first line of the next paragraph). */
function relayBody(sec: Section, width: number, bodyH: number, ctx: Ctx): void {
  const paras = sec.paras
  const made = paras.map((p) => paraLines(p, width, ctx, true))
  /** Height of lines [0, n) of a made paragraph (tops relative to its first line). */
  const span = (m: Made, n: number) => {
    const l = m.lines[Math.min(n, m.lines.length) - 1]
    return l ? l.y + l.height : 0
  }
  const fits = (y: number, h: number) => y + h <= bodyH + 1
  let y = 0
  let first = true
  for (let pi = 0; pi < paras.length; pi++) {
    const p = paras[pi]
    const shape = ps(ctx, p)
    const m = made[pi]
    if ((p.pageBreak || p.columnBreak || shape.pageBreakBefore) && !first && y > 0) y = 0
    if (y > 0) y += shape.before
    const out: LineSeg[] = []
    const table = soleTable(p)
    const n = m.lines.length
    // Whether the paragraph moves whole to the next page, and where its first page break falls.
    let breakAt = -1
    if (y > 0 && !table && n) {
      const all = span(m, n)
      let k = 0
      while (k < n && fits(y, span(m, k + 1))) k++
      if (k < n) breakAt = k
      let move = false
      if (shape.keepLines && breakAt >= 0 && all <= bodyH) move = true
      if (!move && shape.widowOrphan && breakAt === 1 && n >= 2) move = true
      if (!move && shape.widowOrphan && breakAt >= 2 && breakAt === n - 1) breakAt = n - 2
      if (!move && breakAt < 0 && shape.keepWithNext && pi + 1 < paras.length) {
        const nx = made[pi + 1]
        const nshape = ps(ctx, paras[pi + 1])
        const last = m.lines[n - 1]
        const nextTop = y + last.y + last.height + last.spacing + shape.after + nshape.before
        const need = nx.lines.length ? span(nx, nshape.widowOrphan ? 2 : 1) : 0
        if (!(paras[pi + 1].pageBreak || nshape.pageBreakBefore) && !fits(nextTop, need) && span(m, n) + shape.after + need <= bodyH) move = true
      }
      if (move) {
        y = 0
        breakAt = -1
      }
    }
    m.lines.forEach((l, li) => {
      if (li > 0) y += m.lines[li - 1].height + m.lines[li - 1].spacing
      // A line that does not fit starts the next page; a table taller than a page splits from here.
      if (y > 0 && (li === breakAt || (y + l.height > bodyH + 1 && !(table && l.height > bodyH)))) y = 0
      out.push({ ...l, y })
    })
    p.lines = out
    first = false
    const last = out[out.length - 1]
    if (!last) continue
    // Where the text after this paragraph starts: below its last line, below a split table, below
    // the paragraph-anchored objects that push text down.
    let next = last.y + last.height + last.spacing
    let spilled = false
    if (table) {
      const top = last.y + table.pos.margin[2] + capTop(table)
      const r = splitRows(tableGeom(table).rowY, top, 0, bodyH, headRows(table), rowCut(table), table.pageBreak === 'none')
      if (r.pages > 0) {
        next = r.endY + table.pos.margin[3] + last.spacing
        spilled = true
      }
    }
    for (const f of floatObjs(p)) {
      const top = out[0].y + f.pos.y + f.pos.margin[2]
      const r = f.kind === 'table' ? splitRows(tableGeom(f).rowY, top + capTop(f), 0, bodyH, headRows(f), rowCut(f), f.pageBreak === 'none') : { pages: 0, endY: 0 }
      if (r.pages > 0) {
        next = r.endY + f.pos.margin[3]
        spilled = true
      } else if (!spilled) next = Math.max(next, top + objOuterHeight(f) + f.pos.margin[3])
    }
    y = next + shape.after
  }
}

function soleTable(p: Para): Extract<Obj, { kind: 'table' }> | null {
  let t: Extract<Obj, { kind: 'table' }> | null = null
  for (let i = 0; i < p.text.length; i++) {
    const ch = p.text[i]
    if (ch === '￼') {
      const c = p.ctrls[ctrlNo(p, i)]
      if (c && c.kind === 'table' && c.pos.inline) {
        if (t) return null
        t = c
      }
    } else if (ch.trim()) return null
  }
  return t
}

function floatObjs(p: Para): Obj[] {
  const out: Obj[] = []
  for (const c of p.ctrls) {
    if (!c || !(c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder')) continue
    if (c.pos.inline || c.pos.vertRel !== 'para' || !(c.pos.wrap === 'topbottom' || c.pos.wrap === 'square')) continue
    out.push(c)
  }
  return out
}

/** Every paragraph list the viewer would lay out again, with the reason (diagnostics and tests). */
export function trustReport(doc: HangulDoc, fontMeasure: Measure = estimateMeasure()): string[] {
  joinCells(doc)
  const measure = hangulMeasure(fontMeasure)
  const prefixes = numberParas(doc)
  const out: string[] = []
  doc.sections.forEach((sec, si) => {
    const ctx: Ctx = { doc, measure, prefixes, tabStop: sec.tabStop ?? 4000 }
    const size = paperSize(sec.page)
    const p = sec.page
    const bodyH = Math.max(1000, size.height - p.top - p.header - p.bottom - p.footer)
    const bodyW = Math.max(1000, size.width - p.left - p.right - p.gutter)
    const cols = multiColumn(sec.paras)
    const check = (where: string, paras: Para[], body: number, width: number) => {
      const r = paras.length ? untrustReason(paras, ctx, { body, width, cols: body > 0 && cols }) : null
      if (r) out.push(`${where}: ${r}`)
    }
    const objs = (where: string, o: Obj) => {
      if (o.kind === 'table') o.cells.forEach((c, ci) => {
        check(`${where} cell ${ci} (r${c.row} c${c.col})`, c.paras, 0, c.width)
        c.paras.forEach((q, qi) => q.ctrls.forEach((cc) => cc && 'pos' in cc && objs(`${where} cell ${ci} p${qi}`, cc)))
      })
      if (o.kind === 'shape' && o.text) check(`${where} text`, o.text.paras, 0, o.pos.width)
      if (o.caption) check(`${where} caption`, o.caption.paras, 0, o.pos.width)
    }
    check(`section ${si} body`, sec.paras, bodyH, firstColumnWidth(sec.paras, bodyW))
    sec.paras.forEach((q, qi) =>
      q.ctrls.forEach((c) => {
        if (!c) return
        if ('pos' in c) objs(`section ${si} p${qi} ${c.kind}`, c)
        else if (c.kind === 'header' || c.kind === 'footer' || c.kind === 'footnote' || c.kind === 'endnote') check(`section ${si} p${qi} ${c.kind}`, c.paras, 0, bodyW)
      })
    )
  })
  return out
}
