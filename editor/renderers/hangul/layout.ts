/** Page layout from Hangul's saved line segments. Every line of body text carries the vertical
 *  position, height, baseline, start x and width Hangul computed when it saved the file; a line
 *  whose position goes back up starts the next column or page. Objects anchored to paragraphs are
 *  placed from their offsets, tables taller than the remaining page continue on the next page.
 *  Pure computation (no DOM): HWPUNIT in, HWPUNIT out. */
import {
  DEFAULT_OUTLINE,
  formatNumber,
  paperSize,
  type Cell,
  type Columns,
  type HangulDoc,
  type HeaderFooter,
  type Note,
  type Obj,
  type ObjPos,
  type PageNumberPos,
  type Para,
  type Section,
  type Table
} from './model.ts'
import { relayout, type Measure } from './reflow.ts'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Inline (treatAsChar) tables the page layout placed as blocks of their own (a table alone on its
 *  line, so it can continue on the next page). The page view draws them from `Page.objs` and must not
 *  draw them a second time inside their line. */
export const placedAsBlock = new WeakSet<Obj>()

export interface PlacedLine {
  para: Para
  li: number
  x: number
  y: number
}

export interface PlacedObj {
  obj: Obj
  x: number
  y: number
  /** For a table split over pages: the rows shown here [from, to). */
  rows?: [number, number]
  /** Table offsets [a, b) shown when a row is split between its lines (셀 단위로 나눔). */
  clip?: [number, number]
  /** Title rows [0, head) drawn above `rows` (a continued table with repeated title rows). */
  head?: number
  /** Paragraph the object belongs to, for its caption numbering. */
  para: Para
}

export interface Page {
  index: number
  /** Page number shown by page-number fields (1-based, continuous). */
  number: number
  section: number
  width: number
  height: number
  body: Box
  lines: PlacedLine[]
  objs: PlacedObj[]
  header: HeaderFooter | null
  footer: HeaderFooter | null
  footnotes: Note[]
  endnotes: Note[]
  pageNum: PageNumberPos | null
  /** The section had no saved line layout: draw its paragraphs as flowing text in this page. */
  flow?: Section
  /** Master page lists drawn behind the body. */
  masters?: Para[][]
  pageFill?: Section['pageFill']
}

export interface Layout {
  pages: Page[]
  /** Paragraph number / bullet prefixes. */
  prefixes: Map<Para, string>
}

/** The line index of a text position within a paragraph. */
export function lineOf(para: Para, textIndex: number): number {
  let li = 0
  for (let i = 1; i < para.lines.length; i++) if (para.lines[i].start <= textIndex) li = i
  return li
}

/** Text index of the k-th U+FFFC (control k). */
export function ctrlIndex(para: Para, k: number): number {
  let n = -1
  for (let i = 0; i < para.text.length; i++) {
    if (para.text.charCodeAt(i) === 0xfffc && ++n === k) return i
  }
  return -1
}

/** Lines with layout in a share of the paragraphs: below half, the section is drawn as flow. */
export function hasLineLayout(paras: Para[]): boolean {
  if (!paras.length) return false
  let n = 0
  for (const p of paras) if (p.lines.length) n++
  return n / paras.length >= 0.5
}

/** Height of a paragraph list from its saved lines (bottom of the lowest line). */
export function listHeight(paras: Para[]): number {
  let h = 0
  for (const p of paras) for (const l of p.lines) h = Math.max(h, l.y + l.height)
  return h
}

export interface TableGeom {
  colX: number[]
  rowY: number[]
  width: number
  height: number
}

const geomCache = new WeakMap<Table, TableGeom>()

/** Column and row boundaries from the cells' sizes and content. Hangul stores each cell's width
 *  and a minimum height; rows grow to fit the saved line layout of their cells. */
export function tableGeom(t: Table): TableGeom {
  const hit = geomCache.get(t)
  if (hit) return hit
  const cols = Math.max(1, t.cols, ...t.cells.map((c) => c.col + c.colSpan))
  const rows = Math.max(1, t.rows, ...t.cells.map((c) => c.row + c.rowSpan))
  const colX = boundaries(
    cols,
    t.cells.map((c) => ({ a: c.col, n: c.colSpan, size: c.width })),
    t.pos.width
  )
  const need = (c: Cell) => Math.max(c.height, listHeight(c.paras) + c.margin[2] + c.margin[3])
  const heights = new Array<number>(rows).fill(0)
  for (const c of t.cells) if (c.rowSpan === 1 && c.row < rows) heights[c.row] = Math.max(heights[c.row], need(c))
  // Spans ending higher up settle first, so a tall cell spanning further only adds what is still
  // missing at its own last row (otherwise two spans over the same rows both add their excess).
  const spanned = t.cells.filter((c) => c.rowSpan > 1).sort((a, b) => a.row + a.rowSpan - (b.row + b.rowSpan) || a.rowSpan - b.rowSpan)
  for (const c of spanned) {
    let sum = 0
    for (let r = c.row; r < Math.min(rows, c.row + c.rowSpan); r++) sum += heights[r]
    const want = need(c)
    if (sum < want) heights[Math.min(rows, c.row + c.rowSpan) - 1] += want - sum
  }
  const rowY = [0]
  for (let r = 0; r < rows; r++) rowY.push(rowY[r] + heights[r])
  const g = { colX, rowY, width: colX[cols], height: rowY[rows] }
  geomCache.set(t, g)
  return g
}

/** Boundaries 0..n from spans {start, count, size}: solved left to right, gaps filled evenly. */
export function boundaries(n: number, spans: { a: number; n: number; size: number }[], total: number): number[] {
  const x: (number | null)[] = new Array(n + 1).fill(null)
  x[0] = 0
  for (let pass = 0; pass < n + 1; pass++) {
    let changed = false
    for (const s of spans) {
      const e = Math.min(n, s.a + s.n)
      if (x[s.a] != null && x[e] == null) {
        x[e] = x[s.a]! + s.size
        changed = true
      } else if (x[e] != null && x[s.a] == null) {
        x[s.a] = x[e]! - s.size
        changed = true
      }
    }
    if (!changed) break
  }
  if (x[n] == null) x[n] = total > 0 ? total : Math.max(0, ...x.filter((v): v is number => v != null)) || n * 1000
  // Fill unknown boundaries by interpolation between known ones.
  for (let i = 1; i < n; i++) {
    if (x[i] != null) continue
    let j = i + 1
    while (x[j] == null) j++
    const a = x[i - 1]!
    const b = x[j]!
    x[i] = a + (b - a) / (j - i + 1)
  }
  return x as number[]
}

/** Column boxes (x offset and width inside the body) for a column definition. */
export function columnBoxes(c: Columns | null, bodyWidth: number): { x: number; w: number }[] {
  const n = c ? Math.max(1, Math.min(c.count, 16)) : 1
  if (n === 1) return [{ x: 0, w: bodyWidth }]
  const out: { x: number; w: number }[] = []
  if (c && c.widths.length >= n) {
    // OWPML / HWP store relative widths and gaps (fractions of 32768).
    const ws = c.widths.slice(0, n)
    const gaps = c.gaps ?? []
    const sum = ws.reduce((a, b) => a + b, 0) + gaps.slice(0, n - 1).reduce((a, b) => a + b, 0)
    const scale = sum > 0 ? bodyWidth / sum : 1
    let x = 0
    for (let i = 0; i < n; i++) {
      out.push({ x, w: ws[i] * scale })
      x += ws[i] * scale + (gaps[i] ?? 0) * scale
    }
    return out
  }
  const gap = c?.gap ?? 0
  const w = (bodyWidth - gap * (n - 1)) / n
  for (let i = 0; i < n; i++) out.push({ x: i * (w + gap), w })
  return out
}

/** Size of an object's outer box including its caption. */
export function objHeight(o: Obj): number {
  const h = o.kind === 'table' ? tableGeom(o).height : o.pos.height
  const cap = o.caption
  if (!cap || cap.side === 'left' || cap.side === 'right') return h
  return h + cap.gap + listHeight(cap.paras)
}

/** Rows of a table whose top is at `top` in a page body [bodyTop, bottom]: where each page's part
 *  goes and where the table ends. A row that does not fit starts the next page (whose part starts
 *  at bodyTop); a row taller than a page is shown anyway. `pages` is 0 when the table fits. */
export interface RowPart {
  page: number
  /** Rows [from, to) the part touches. */
  from: number
  to: number
  y: number
  head: number
  /** The table offsets [a, b) the part shows: row boundaries, or inside a row split between lines. */
  a: number
  b: number
}

/** Where row `row` may be cut, as a table offset in (lo, hi]: the lowest line end at or above `hi`
 *  that no line of the row's cells crosses; null when not even one line fits. */
export type RowCut = ((row: number, lo: number, hi: number) => number | null) & {
  /** How far each row's last line, with its spacing, reaches below the row (0 when it does not). */
  over: number[]
}

export function splitRows(rowY: number[], top: number, bodyTop: number, bottom: number, head = 0, cut?: RowCut, whole = false): { pages: number; endY: number; parts: RowPart[] } {
  const n = rowY.length - 1
  const height = rowY[n] - rowY[0]
  if (top + height <= bottom + 200 || height <= 0) return { pages: 0, endY: top + height, parts: [{ page: 0, from: 0, to: n, y: top, head: 0, a: rowY[0], b: rowY[n] }] }
  if (whole) {
    // 나누지 않음: the table goes whole to the next page and what does not fit there is cut off.
    const page = top > bodyTop + 1 ? 1 : 0
    const y = page ? bodyTop : top
    const b = Math.min(rowY[n], rowY[0] + Math.max(0, bottom - y))
    const end = b >= rowY[n] ? n : Math.max(1, rowY.findIndex((v) => v >= b))
    return { pages: page, endY: y + (b - rowY[0]), parts: [{ page, from: 0, to: end, y, head: 0, a: rowY[0], b }] }
  }
  const parts: RowPart[] = []
  // Repeated title rows take their height at the top of every continuation page.
  const headH = head > 0 && head < n ? rowY[head] - rowY[0] : 0
  let from = 0
  let a = rowY[0]
  let y = top
  let page = 0
  let guard = 0
  let h0 = 0
  while (a < rowY[n] && guard++ < 2000) {
    const room = bottom + 200 - y - h0
    let to = from
    // Rows that split between lines fit only when their last line's spacing fits as well.
    while (to < n && (cut ? rowY[to + 1] - a + (cut.over[to] ?? 0) <= room - 200 : rowY[to + 1] - a <= room)) to++
    let b = rowY[to]
    if (to < n && cut) {
      // 셀 단위로 나눔: the row that does not fit splits between its lines.
      const at = cut(to, Math.max(a, rowY[to]), a + room - 200)
      if (at != null && at > Math.max(a, rowY[to])) b = at
    }
    if (b <= a && !(y > bodyTop + 1)) {
      // Nothing fits on an empty page: show the row anyway, cut at the page bottom when it may be.
      b = cut ? Math.min(rowY[to + 1], a + room) : rowY[to + 1]
    }
    if (b > a) {
      const end = b >= rowY[n] ? n : rowY.findIndex((v) => v >= b)
      parts.push({ page, from, to: Math.max(from + 1, end), y, head: h0 ? head : 0, a, b })
      a = b
      while (from < n && rowY[from + 1] <= a) from++
    }
    if (a >= rowY[n]) break
    page++
    y = bodyTop
    h0 = headH
  }
  const last = parts[parts.length - 1]
  return { pages: page, endY: last ? last.y + (last.head ? headH : 0) + (last.b - last.a) : y, parts }
}

/** The cut points of a table that splits rows between lines (셀 단위로 나눔): the line ends of the
 *  cells, where no other line of a cell crossing the row is cut through. */
/** A cell whose saved lines leave room in its rows and that is centred or bottom-aligned: when its
 *  rows split across pages Hangul does not cut it but sets it in the piece where it starts. */
export function floatsInSplit(c: Cell, g: TableGeom): boolean {
  if (c.vAlign === 'top' || !hasLineLayout(c.paras)) return false
  const r1 = Math.min(g.rowY.length - 1, c.row + c.rowSpan)
  return listHeight(c.paras) + c.margin[2] + c.margin[3] < g.rowY[r1] - g.rowY[c.row] - 1
}

export function rowCut(t: Table): RowCut | undefined {
  if (t.pageBreak !== 'cell') return undefined
  const g = tableGeom(t)
  const spans = new Map<number, { top: number; bottom: number; need: number }[]>()
  for (const c of t.cells) {
    if (!hasLineLayout(c.paras) || floatsInSplit(c, g)) continue
    const r1 = Math.min(g.rowY.length - 1, c.row + c.rowSpan)
    const mt = c.margin[2]
    const room = g.rowY[r1] - g.rowY[c.row] - mt - c.margin[3]
    const contentH = listHeight(c.paras)
    const off = c.vAlign === 'center' ? (room - contentH) / 2 : c.vAlign === 'bottom' ? room - contentH : 0
    const base = g.rowY[c.row] + mt + Math.max(0, off)
    // A line stays on the page when its spacing below fits too (measured on Hangul's output).
    const lines = c.paras.flatMap((p) => p.lines.map((l) => ({ top: base + l.y, bottom: base + l.y + l.height, need: base + l.y + l.height + l.spacing })))
    for (let r = c.row; r < r1; r++) {
      const list = spans.get(r) ?? []
      list.push(...lines)
      spans.set(r, list)
    }
  }
  // Lines of a cell spanning several rows lie further down: only a line ending in the row counts.
  const over = g.rowY.slice(1).map((end, r) => {
    let m = 0
    for (const l of spans.get(r) ?? []) if (l.bottom <= end + 1 && l.need > end) m = Math.max(m, l.need - end)
    return m
  })
  const fn = (row: number, lo: number, hi: number): number | null => {
    const lines = spans.get(row)
    if (!lines?.length) return null
    let best: number | null = null
    for (const l of lines) {
      const at = l.bottom
      if (at <= lo || l.need > hi || (best != null && at <= best)) continue
      if (lines.some((o) => o.top < at - 1 && o.bottom > at + 1)) continue
      best = at
    }
    return best
  }
  return Object.assign(fn, { over })
}

/** Title rows a table repeats on its continuation pages: the leading rows made of title cells. */
export function headRows(t: Table): number {
  if (!t.repeatHeader) return 0
  let n = 0
  for (;;) {
    const row = t.cells.filter((c) => c.row === n)
    if (!row.length || !row.every((c) => c.header && c.rowSpan === 1)) break
    n++
  }
  return n
}

export interface LayoutOptions {
  /** Text widths for paragraphs laid out by the viewer (canvas in the page; an estimate otherwise). */
  measure?: Measure
}

/** Room a caption above an object takes over it (its lines and gap): the object's own box starts
 *  that much lower than the anchor puts the whole (caption + object). */
export function capTop(o: Obj): number {
  const cap = o.caption
  if (!cap || cap.side !== 'top') return 0
  return cap.gap + listHeight(cap.paras)
}

export function layoutDoc(doc: HangulDoc, opts: LayoutOptions = {}): Layout {
  relayout(doc, opts.measure)
  const pages: Page[] = []
  let number = 0
  doc.sections.forEach((sec, si) => {
    const size = paperSize(sec.page)
    const p = sec.page
    const body: Box = {
      x: p.left + p.gutter,
      y: p.top + p.header,
      w: Math.max(1000, size.width - p.left - p.right - p.gutter),
      h: Math.max(1000, size.height - p.top - p.header - p.bottom - p.footer)
    }
    let header: HeaderFooter | null = null
    let footer: HeaderFooter | null = null
    let evenHeader: HeaderFooter | null = null
    let evenFooter: HeaderFooter | null = null
    let pageNum: PageNumberPos | null = null
    let cols = columnBoxes(null, body.w)
    const newPage = (): Page => {
      const pg: Page = {
        index: pages.length,
        number: ++number,
        section: si,
        width: size.width,
        height: size.height,
        body,
        lines: [],
        objs: [],
        header: null,
        footer: null,
        footnotes: [],
        endnotes: [],
        pageNum,
        masters: sec.masters,
        pageFill: sec.pageFill
      }
      pages.push(pg)
      return pg
    }
    const assign = (pg: Page) => {
      const even = pg.number % 2 === 0
      pg.header = (even ? evenHeader : header) ?? header
      pg.footer = (even ? evenFooter : footer) ?? footer
      pg.pageNum = pageNum
    }

    if (!hasLineLayout(sec.paras)) {
      // No saved layout (written by a tool, not Hangul): one flowing page per section.
      const pg = newPage()
      pg.flow = sec
      for (const para of sec.paras) collectSectionCtrls(para)
      assign(pg)
      return
    }

    let pageIdx = pages.length
    let col = 0
    let lastY = -Infinity
    /** Bottom of the last line placed in the current column (0 at the top of a page or column). */
    let prevBottom = 0
    let started = false
    let pg = newPage()
    pageIdx = pg.index
    const advance = (forcePage: boolean) => {
      if (!forcePage && col < cols.length - 1) {
        col++
      } else {
        col = 0
        if (pageIdx + 1 < pages.length) pageIdx++
        else {
          newPage()
          pageIdx = pages.length - 1
        }
        pg = pages[pageIdx]
        assign(pg)
      }
      lastY = -Infinity
      prevBottom = 0
    }
    function collectSectionCtrls(para: Para) {
      for (const c of para.ctrls) {
        if (!c) continue
        if (c.kind === 'header') {
          if (c.apply === 'even') evenHeader = c
          else header = c
        } else if (c.kind === 'footer') {
          if (c.apply === 'even') evenFooter = c
          else footer = c
        } else if (c.kind === 'pagenum') pageNum = c.where ? c : null
        else if (c.kind === 'columns') cols = columnBoxes(c, body.w)
      }
    }
    assign(pg)

    for (const para of sec.paras) {
      collectSectionCtrls(para)
      assign(pg)
      if ((para.pageBreak || doc.paraShapes[para.ps]?.pageBreakBefore) && started && pg.lines.length) advance(true)
      else if (para.columnBreak && started) advance(false)
      const linePage: number[] = []
      /** Bottom of the text before this paragraph's first line (after any page or column change). */
      let paraPrevBottom = prevBottom
      const lineCol: number[] = []
      para.lines.forEach((line, li) => {
        // A line above the last one is on the next column or page. So is a paragraph starting at the
        // same place as the one before when that one reaches far below it (a page-high table set as
        // a character at the top of the page, then the next paragraph at the top of the next page).
        if (started && (line.y < lastY - 10 || (li === 0 && line.y <= lastY + 10 && prevBottom - line.y > body.h * 0.5))) advance(false)
        started = true
        if (li === 0) paraPrevBottom = prevBottom
        lastY = line.y
        prevBottom = Math.max(prevBottom, line.y + line.height)
        linePage[li] = pageIdx
        lineCol[li] = col
        pg.lines.push({ para, li, x: body.x + cols[col].x + line.x, y: body.y + line.y })
      })
      if (!para.lines.length) {
        linePage[0] = pageIdx
        lineCol[0] = col
      }
      // Objects and notes anchored in this paragraph.
      let k = -1
      for (let i = 0; i < para.text.length; i++) {
        if (para.text.charCodeAt(i) !== 0xfffc) continue
        k++
        const c = para.ctrls[k]
        if (!c) continue
        const li = lineOf(para, i)
        const at = pages[linePage[li] ?? pageIdx]
        const line = para.lines[li]
        const colBox = cols[lineCol[li] ?? col] ?? cols[0]
        if (c.kind === 'footnote') at.footnotes.push(c)
        else if (c.kind === 'endnote') pages[pages.length - 1].endnotes.push(c)
        else if (c.kind === 'table' || c.kind === 'picture' || c.kind === 'shape' || c.kind === 'placeholder') {
          if (c.pos.inline) {
            // A table alone on its line is laid out as a block so it can continue on the next page.
            if (c.kind === 'table' && line && soleObject(para, li)) {
              const g = tableGeom(c)
              const lineX = body.x + colBox.x + line.x
              const free = line.width - g.width - c.pos.margin[0] - c.pos.margin[1]
              const ps = doc.paraShapes[para.ps]
              const off = ps?.align === 'center' ? free / 2 : ps?.align === 'right' ? free : 0
              const top = body.y + line.y + c.pos.margin[2]
              placedAsBlock.add(c)
              const end = placeTable(c, para, at.index, lineX + c.pos.margin[0] + Math.max(0, off), top)
              if (end) {
                pageIdx = end.page
                pg = pages[pageIdx]
                lastY = end.y - body.y - 3000
              }
            }
            continue
          }
          // Hangul pushes the text of a paragraph below a top-and-bottom object anchored to it, so the
          // saved first line can sit under the object: the object starts where the paragraph starts.
          const lineTop = para.lines[0]?.y ?? Math.max(0, lastY)
          const pushed = c.pos.vertRel === 'para' && c.pos.wrap === 'topbottom' && para.lines[0] ? anchorAbove(c, lineTop, paraPrevBottom) : null
          const paraTop = body.y + (pushed ?? lineTop)
          const paraLeft = body.x + colBox.x + (doc.paraShapes[para.ps]?.left ?? 0)
          const { x, y } = objPosition(c.pos, objWidth(c), objHeight(c), {
            paper: { x: 0, y: 0, w: size.width, h: size.height },
            page: body,
            column: { x: body.x + colBox.x, y: body.y, w: colBox.w, h: body.h },
            para: { x: paraLeft, y: paraTop, w: colBox.w, h: body.h }
          })
          if (c.kind === 'table' && c.pos.vertRel === 'para' && (c.pos.wrap === 'topbottom' || c.pos.wrap === 'square')) {
            const end = placeTable(c, para, at.index, x, y)
            if (end) {
              pageIdx = end.page
              pg = pages[pageIdx]
              lastY = end.y - body.y - 3000
            }
          } else at.objs.push({ obj: c, x, y: y + capTop(c), para })
        }
      }
    }

    /** Places a table at (x, y) on page `pi`; rows that do not fit continue on following pages.
     *  Returns the last page and bottom when it spilled over. */
    function placeTable(t: Table, para: Para, pi: number, x: number, y: number): { page: number; y: number } | null {
      const g = tableGeom(t)
      y += capTop(t)
      const r = splitRows(g.rowY, y, body.y, body.y + body.h, headRows(t), rowCut(t), t.pageBreak === 'none')
      if (!r.pages) {
        pages[pi].objs.push({ obj: t, x, y, para })
        return null
      }
      for (const part of r.parts) {
        while (pi + part.page >= pages.length) assign(newPage())
        const clip: [number, number] | null = part.a !== g.rowY[part.from] || part.b !== g.rowY[part.to] ? [part.a, part.b] : null
        pages[pi + part.page].objs.push({ obj: t, x, y: part.y, rows: [part.from, part.to], para, ...(part.head ? { head: part.head } : {}), ...(clip ? { clip } : {}) })
      }
      while (pi + r.pages >= pages.length) assign(newPage())
      return { page: pi + r.pages, y: r.endY }
    }
  })
  if (!pages.length) {
    pages.push({
      index: 0,
      number: 1,
      section: 0,
      width: 59528,
      height: 84188,
      body: { x: 8504, y: 9920, w: 42520, h: 66016 },
      lines: [],
      objs: [],
      header: null,
      footer: null,
      footnotes: [],
      endnotes: [],
      pageNum: null
    })
  }
  return { pages, prefixes: numberParas(doc) }
}

/** Where a top-and-bottom object anchored to a paragraph starts when Hangul saved that paragraph's
 *  first line below it: the line minus the object (with its outer margins and caption), but not above
 *  the text before it. Null when the line was not pushed (the object sits at the line). */
export function anchorAbove(o: Obj, lineTop: number, prevBottom: number): number | null {
  const h = objHeight(o) + o.pos.margin[2] + o.pos.margin[3] + capTop(o)
  if (lineTop - prevBottom < h * 0.9) return null
  return Math.max(prevBottom, lineTop - h)
}

function soleObject(para: Para, li: number): boolean {
  const start = para.lines[li]?.start ?? 0
  const end = para.lines[li + 1]?.start ?? para.text.length
  const s = para.text.slice(start, end)
  let objs = 0
  for (const ch of s) {
    if (ch === '￼') objs++
    else if (ch.trim()) return false
  }
  return objs >= 1
}

export function objWidth(o: Obj): number {
  return o.kind === 'table' ? tableGeom(o).width : o.pos.width
}

/** Top-left of a floating object from its reference box, alignment and offsets. */
export function objPosition(pos: ObjPos, w: number, h: number, ref: Record<'paper' | 'page' | 'column' | 'para', Box>): { x: number; y: number } {
  const v = ref[pos.vertRel] ?? ref.para
  const hz = ref[pos.horzRel] ?? ref.column
  let y: number
  if (pos.vertRel === 'para') y = v.y + pos.y
  else if (pos.vertAlign === 'center') y = v.y + (v.h - h) / 2 + pos.y
  else if (pos.vertAlign === 'bottom' || pos.vertAlign === 'outside') y = v.y + v.h - h - pos.y
  else y = v.y + pos.y
  let x: number
  if (pos.horzAlign === 'center') x = hz.x + (hz.w - w) / 2 + pos.x
  else if (pos.horzAlign === 'right' || pos.horzAlign === 'outside') x = hz.x + hz.w - w - pos.x
  else x = hz.x + pos.x
  // Outer margins push text-flow objects away from their anchor.
  if (pos.wrap === 'topbottom' || pos.wrap === 'square') {
    if (pos.vertRel === 'para') y += pos.margin[2]
    if (pos.horzRel !== 'paper' && pos.horzAlign === 'left') x += pos.margin[0]
  }
  return { x, y }
}

// ---------------------------------------------------------------- numbering

/** Paragraph heading prefixes: outline / numbering counters and bullets, in document order. */
export function numberParas(doc: HangulDoc): Map<Para, string> {
  const out = new Map<Para, string>()
  const counters = new Map<number, number[]>()
  const visit = (p: Para) => {
    const ps = doc.paraShapes[p.ps]
    if (!ps || ps.heading === 'none') return
    const level = Math.max(0, Math.min(9, ps.level))
    if (ps.heading === 'bullet') {
      const b = doc.bullets[ps.headingId - 1] ?? doc.bullets[ps.headingId]
      out.set(p, b?.char || '•')
      return
    }
    // Outline headings take the numbering the section names (OWPML outlineShapeIDRef), else the
    // first; a numbering the document does not define gets Hangul's default outline. A level the
    // numbering leaves empty (or does not list) draws no number, as in Hangul.
    const key = ps.heading === 'outline' ? -1 - outlineId : ps.headingId
    const named = ps.heading === 'outline' ? (outlineId > 0 ? doc.numberings[outlineId - 1] : undefined) ?? doc.numberings[0] : doc.numberings[ps.headingId - 1]
    const def = named ?? DEFAULT_OUTLINE
    const lv = named ? def.levels[level] : DEFAULT_OUTLINE.levels[level]
    if (!lv || !lv.format) return
    let c = counters.get(key)
    if (!c) {
      c = def.levels.map((l) => (l?.start ?? 1) - 1)
      counters.set(key, c)
    }
    c[level] = (c[level] ?? (lv.start ?? 1) - 1) + 1
    for (let i = level + 1; i < c.length; i++) c[i] = (def.levels[i]?.start ?? 1) - 1
    const text = lv.format.replace(/\^(\d+)/g, (_m, d: string) => {
      const n = Number(d) - 1
      const style = def.levels[n]?.style ?? 0
      return formatNumber(Math.max(1, c![n] ?? 1), style)
    })
    out.set(p, text)
  }
  let outlineId = 0
  for (const s of doc.sections) {
    outlineId = s.outlineId ?? 0
    for (const p of s.paras) visit(p)
  }
  return out
}
