/** What the viewer draws on top of the text, as plain data (no DOM): formatting marks (조판 부호 /
 *  문단 부호: ↵ paragraph ends, ↓ line breaks, → tabs, · spaces, page / column / section breaks)
 *  and memo balloons (메모: shape, stacking in the margin, leader lines). */
import { DEFAULT_MEMO_SHAPE, type HangulDoc, type Memo, type MemoShape, type Para, type ParaShape } from './model.ts'

export type MarkKind = 'space' | 'tab' | 'line' | 'para'

/** The glyph Hangul draws for each mark. */
export const MARK_GLYPH: Record<MarkKind, string> = { space: '·', tab: '→', line: '↓', para: '↵' }

/** Marks of text range [s, e) of a paragraph, in order. `paraEnd` adds the paragraph mark at e. */
export function rangeMarks(text: string, s: number, e: number, paraEnd: boolean): { at: number; kind: MarkKind }[] {
  const out: { at: number; kind: MarkKind }[] = []
  for (let i = s; i < e; i++) {
    const ch = text[i]
    if (ch === ' ') out.push({ at: i, kind: 'space' })
    else if (ch === '\t') out.push({ at: i, kind: 'tab' })
    else if (ch === '\n') out.push({ at: i, kind: 'line' })
  }
  if (paraEnd) out.push({ at: e, kind: 'para' })
  return out
}

export type BreakKind = 'page' | 'column' | 'section'

export const BREAK_LABEL: Record<BreakKind, [string, string]> = {
  page: ['쪽 나누기', 'Page break'],
  column: ['단 나누기', 'Column break'],
  section: ['구역 나누기', 'Section break']
}

/** The break before a paragraph, if any: a new section (not the first), a page break (a forced
 *  one or 문단 앞에서 항상 쪽 나눔) or a column break. */
export function breakBefore(para: Para, ps: ParaShape | undefined, firstOfSection: boolean, section: number): BreakKind | null {
  if (firstOfSection && section > 0) return 'section'
  if (para.pageBreak || ps?.pageBreakBefore) return 'page'
  if (para.columnBreak) return 'column'
  return null
}

// ---------------------------------------------------------------- memos

/** The shape (colours, width) of a memo: by id, else the document's first, else Hangul's default. */
export function memoShape(doc: HangulDoc, memo: Memo): MemoShape {
  const shapes = doc.memoShapes ?? []
  return shapes[memo.shapeId] ?? shapes.find((s) => !!s) ?? DEFAULT_MEMO_SHAPE
}

/** Hangul's memo layout (measured on its PDF export, HWPUNIT): balloons start 2712 right of the
 *  text area (over the page's right margin) and leave 4794 after them; a balloon's middle sits 1000
 *  above the top of its anchor; balloons are 286 apart and none starts above 1980 over the body. */
export const MEMO = { left: 2712, right: 4794, centre: 1000, gap: 286, above: 1980 }

/** Where the balloons of a page go (x from the paper's left edge) and how much the memo pane adds
 *  to the page's width: from the widest balloon of the document. */
export function memoPane(doc: HangulDoc, page: { width: number; body: { x: number; w: number } }): { x: number; extra: number } {
  if (!doc.memos?.length) return { x: page.width, extra: 0 }
  const w = Math.max(...doc.memos.map((m) => memoShape(doc, m).width))
  const x = page.body.x + page.body.w + MEMO.left
  return { x, extra: Math.max(0, x + w + MEMO.right - page.width) }
}

/** Balloon tops, for balloons in anchor order (top to bottom, then left to right; Hangul keeps
 *  that order). Each wants its own top (`want`, from its anchor); balloons that would overlap form
 *  a group laid out one under the other (`gap` apart) and the group is placed as near as it can be
 *  to what its balloons want (least squares: two memos on one line straddle it, as in Hangul),
 *  never above `minTop`. */
export function stackBalloons(items: { want: number; height: number }[], gap: number, minTop = -Infinity): number[] {
  const order = items.map((it, i) => ({ ...it, i }))
  type Group = { members: typeof order; start: number; size: number }
  const place = (g: Group) => {
    // Offsets of the members inside the group, then the start that best fits their wants.
    let off = 0
    let sum = 0
    for (const m of g.members) {
      sum += m.want - off
      off += m.height + gap
    }
    g.size = off - gap
    g.start = Math.max(minTop, sum / g.members.length)
  }
  const groups: Group[] = []
  for (const it of order) {
    const g: Group = { members: [it], start: 0, size: 0 }
    place(g)
    groups.push(g)
    // Merge with the group before while they overlap (a merged group may then reach further up).
    while (groups.length > 1) {
      const cur = groups[groups.length - 1]
      const prev = groups[groups.length - 2]
      if (cur.start >= prev.start + prev.size + gap) break
      prev.members.push(...cur.members)
      place(prev)
      groups.pop()
    }
  }
  const tops = new Array<number>(items.length)
  for (const g of groups) {
    let y = g.start
    for (const m of g.members) {
      tops[m.i] = y
      y += m.height + gap
    }
  }
  return tops
}

/** Leader line from the end of an anchor: along its baseline to the right edge of the text area,
 *  then across to the balloon's left edge near its top (as Hangul draws it). */
export function leaderPoints(anchor: { x: number; y: number }, textRight: number, balloon: { x: number; y: number }): [number, number][] {
  const right = Math.max(anchor.x, textRight)
  return [
    [anchor.x, anchor.y],
    [right, anchor.y],
    [balloon.x, balloon.y]
  ]
}

/** Text positions where the decoration of a paragraph changes (memo anchors, highlighter marks). */
export function decorBounds(para: Para): Set<number> {
  const b = new Set<number>()
  for (const m of para.memos ?? []) b.add(m.start), b.add(m.end)
  for (const m of para.marks ?? []) b.add(m.start), b.add(m.end)
  return b
}

/** The decoration in effect at text index i: the innermost memo anchor and highlighter colour. */
export function decorAt(para: Para, i: number): { memo: Memo | null; first: boolean; mark: string | null } {
  let memo: Memo | null = null
  let first = false
  let best = -1
  for (const m of para.memos ?? []) {
    if (m.start <= i && i < m.end && m.start >= best) {
      memo = m.memo
      best = m.start
      first = m.start === i
    }
  }
  let mark: string | null = null
  for (const m of para.marks ?? []) if (m.start <= i && i < m.end) mark = m.color
  return { memo, first, mark }
}
