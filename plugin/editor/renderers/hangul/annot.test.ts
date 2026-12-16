import { assert, test } from 'orca/testing'
import { BREAK_LABEL, breakBefore, decorAt, decorBounds, leaderPoints, MARK_GLYPH, MEMO, memoPane, memoShape, rangeMarks, stackBalloons } from './annot.ts'
import { DEFAULT_CHAR, DEFAULT_MEMO_SHAPE, DEFAULT_PARA, type HangulDoc, type Memo, type Para } from './model.ts'
import { breakLines, estimateMeasure, hangulMeasure, hcrAdvance, indentShift } from './reflow.ts'

const para = (text: string, extra: Partial<Para> = {}): Para => ({ ps: 0, style: 0, text, runs: [{ start: 0, cs: 0 }], lines: [], ctrls: [], pageBreak: false, columnBreak: false, ...extra })
const memo = (number: number, shapeId = 65535): Memo => ({ kind: 'memo', number, paras: [], shapeId, author: '담당자 A', date: '2026/12/09 16:29' })
const docWith = (memos: Memo[], memoShapes?: HangulDoc['memoShapes']): HangulDoc =>
  ({ format: 'HWPX', version: '', charShapes: [DEFAULT_CHAR], paraShapes: [DEFAULT_PARA], borderFills: [], numberings: [], bullets: [], bin: () => null, sections: [], notes: [], memos, memoShapes }) as HangulDoc

// ---------------------------------------------------------------- formatting marks

test('marks: spaces, tabs and line breaks in a range, the paragraph mark at its end', () => {
  const text = '가 나\t다\n라'
  assert.deepEqual(rangeMarks(text, 0, text.length, true), [
    { at: 1, kind: 'space' },
    { at: 3, kind: 'tab' },
    { at: 5, kind: 'line' },
    { at: 7, kind: 'para' }
  ])
  assert.deepEqual(rangeMarks(text, 2, 5, false), [{ at: 3, kind: 'tab' }], 'a line in the middle has no paragraph mark')
  assert.deepEqual(MARK_GLYPH, { space: '·', tab: '→', line: '↓', para: '↵' })
})

test('marks: the break before a paragraph: section, page (forced or 문단 앞에서 쪽 나눔), column', () => {
  assert.equal(breakBefore(para('a'), DEFAULT_PARA, true, 0), null, 'the first section has no break mark')
  assert.equal(breakBefore(para('a'), DEFAULT_PARA, true, 1), 'section')
  assert.equal(breakBefore(para('a', { pageBreak: true }), DEFAULT_PARA, false, 0), 'page')
  assert.equal(breakBefore(para('a'), { ...DEFAULT_PARA, pageBreakBefore: true }, false, 0), 'page')
  assert.equal(breakBefore(para('a', { columnBreak: true }), DEFAULT_PARA, false, 0), 'column')
  assert.equal(breakBefore(para('a'), DEFAULT_PARA, false, 0), null)
  assert.deepEqual(BREAK_LABEL.page, ['쪽 나누기', 'Page break'])
})

// ---------------------------------------------------------------- memos

test('memos: anchor decoration: innermost memo, its first character, highlighter colour', () => {
  const a = memo(1)
  const b = memo(2)
  const p = para('0123456789', { memos: [{ memo: a, start: 2, end: 8 }, { memo: b, start: 4, end: 6 }], marks: [{ start: 0, end: 3, color: '#ffff00' }] })
  assert.deepEqual([...decorBounds(p)].sort((x, y) => x - y), [0, 2, 3, 4, 6, 8])
  assert.deepEqual(decorAt(p, 1), { memo: null, first: false, mark: '#ffff00' })
  assert.deepEqual(decorAt(p, 2), { memo: a, first: true, mark: '#ffff00' })
  assert.deepEqual(decorAt(p, 3), { memo: a, first: false, mark: null })
  assert.deepEqual(decorAt(p, 4), { memo: b, first: true, mark: null }, 'the inner memo wins')
  assert.deepEqual(decorAt(p, 6), { memo: a, first: false, mark: null })
  assert.deepEqual(decorAt(p, 8), { memo: null, first: false, mark: null })
})

test('memos: shapes by id, else the first, else Hangul’s default; pane width from the widest', () => {
  const custom = { width: 20000, lineWidth: 1, lineColor: '#000000', fillColor: '#ffffff', activeColor: '#eeeeee' }
  assert.deepEqual(memoShape(docWith([memo(1)]), memo(1)), DEFAULT_MEMO_SHAPE)
  assert.deepEqual(memoShape(docWith([memo(1)], [custom]), memo(1, 0)), custom)
  assert.deepEqual(memoShape(docWith([memo(1)], [custom]), memo(1, 65535)), custom, 'an unknown id (65535) takes the document’s shape')
  // A4 with 30 mm side margins: balloons over the right margin, the pane adds what sticks out.
  const a4 = { width: 59528, body: { x: 8504, w: 42520 } }
  assert.deepEqual(memoPane(docWith([]), a4), { x: 59528, extra: 0 })
  const geo = memoPane(docWith([memo(1)]), a4)
  assert.equal(geo.x, 8504 + 42520 + MEMO.left)
  assert.equal(geo.extra, geo.x + DEFAULT_MEMO_SHAPE.width + MEMO.right - 59528)
  assert.ok(Math.abs(geo.extra - 14569) < 100, 'as wide as Hangul’s PDF memo pane (14569)')
})

test('memos: balloons sit at their anchors; overlapping ones form a group placed as near as it can be', () => {
  assert.deepEqual(stackBalloons([{ want: 1000, height: 2000 }, { want: 9000, height: 500 }], 300), [1000, 9000], 'far apart: at their anchors')
  // Two memos on one line (same want): the pair straddles it, as in Hangul (memos-far, 둘째 / 셋째).
  assert.deepEqual(stackBalloons([{ want: 10000, height: 3000 }, { want: 10000, height: 3000 }], 300), [8350, 11650])
  assert.deepEqual(stackBalloons([{ want: 1000, height: 1000 }, { want: -5000, height: 8000 }], 100, 0), [0, 1100], 'anchor order is kept: a tall later balloon stays under the first')
  assert.deepEqual(stackBalloons([{ want: -500, height: 100 }], 300, 300), [300], 'never above the top margin')
  // A group pushed against the top margin stacks down from it; a later far balloon stays at its anchor.
  assert.deepEqual(stackBalloons([{ want: 0, height: 1000 }, { want: 0, height: 1000 }, { want: 0, height: 1000 }, { want: 20000, height: 1000 }], 100, 500), [500, 1600, 2700, 20000])
  // A group that grows into the next balloon takes it in.
  const t = stackBalloons([{ want: 1000, height: 4000 }, { want: 1000, height: 4000 }, { want: 7000, height: 1000 }], 100)
  assert.ok(t[2] >= t[1] + 4000 + 100 && t[1] >= t[0] + 4100, 'no overlap after merging')
})

test('memos: the leader runs along the anchor baseline to the text edge, then to the balloon', () => {
  assert.deepEqual(leaderPoints({ x: 20000, y: 12000 }, 51024, { x: 60378, y: 9000 }), [
    [20000, 12000],
    [51024, 12000],
    [60378, 9000]
  ])
  assert.deepEqual(leaderPoints({ x: 52000, y: 100 }, 51024, { x: 60000, y: 100 })[1], [52000, 100], 'an anchor past the edge goes straight across')
})

// ---------------------------------------------------------------- Hangul's widths and line breaks

test('measure: a space is half an em unless the char shape uses the font space; HCR advances', () => {
  const m = hangulMeasure(() => 999)
  const cs = { ...DEFAULT_CHAR, hangulFace: '함초롬바탕', latinFace: '함초롬바탕', height: 1000 }
  assert.equal(m(' ', cs), 500)
  assert.equal(m(' ', { ...cs, fontSpace: true }), 300, 'the font’s own space (HCR: 0.3 em)')
  assert.equal(m(' ', { ...cs, latinFace: 'Arial', fontSpace: true }), 999, 'another face: its measured space')
  assert.equal(m('가', cs), 970)
  assert.equal(m('A', cs), 706)
  assert.equal(m('가', { ...cs, ratio: 50 }), 485, '장평 50 %')
  assert.equal(m('가', { ...cs, spacing: -10 }), 873, '자간 -10 % of the character’s own advance')
  assert.equal(hcrAdvance('a', '함초롬돋움'), 0.563)
  assert.equal(hcrAdvance('a', 'Arial'), null, 'other faces fall back to the font measure')
})

test('line breaks: Hangul’s half-em spaces decide where lines end (more lines than a narrow font space)', () => {
  // 40 words of "가나" + space: 2 × 970 + 500 = 2440 a word → 17 words to a 42520 line.
  const text = Array.from({ length: 40 }, () => '가나').join(' ')
  const cs = { ...DEFAULT_CHAR, hangulFace: '함초롬바탕', latinFace: '함초롬바탕', height: 1000 }
  const d = docWith([])
  d.charShapes = [cs]
  d.paraShapes = [{ ...DEFAULT_PARA, breakNonLatin: 'keep' }] // 어절: words stay whole
  const ctx = { doc: d, measure: hangulMeasure(estimateMeasure()), prefixes: new Map(), tabStop: 8000 }
  const lines = breakLines(para(text), 42520, ctx as never)
  assert.equal(lines.length, 3)
  assert.equal(lines[1].start, 17 * 3, 'the second line starts after 17 words')
  // With a 0.3 em space (a typical font) 19 words would fit: the old cause of too few lines.
  const narrow = breakLines(para(text), 42520, { ...ctx, measure: (t: string, c: typeof cs) => [...t].reduce((w, ch) => w + (ch === ' ' ? 300 : 970), 0) * (c.height / 1000) } as never)
  assert.equal(narrow[1].start, 19 * 3)
})

test('indent: saved lines leave the indent out; it moves the first line (들여쓰기) or the rest (내어쓰기)', () => {
  assert.equal(indentShift({ ...DEFAULT_PARA, indent: 2000 }, 0), 2000)
  assert.equal(indentShift({ ...DEFAULT_PARA, indent: 2000 }, 1), 0)
  assert.equal(indentShift({ ...DEFAULT_PARA, indent: -2000 }, 0), 0)
  assert.equal(indentShift({ ...DEFAULT_PARA, indent: -2000 }, 3), 2000)
  assert.equal(indentShift(undefined, 0), 0)
  // Lines the viewer makes are stored the same way.
  const d = docWith([])
  d.paraShapes = [{ ...DEFAULT_PARA, indent: 2000 }]
  const ctx = { doc: d, measure: hangulMeasure(estimateMeasure()), prefixes: new Map(), tabStop: 8000 }
  const lines = breakLines(para('가'.repeat(100)), 42520, ctx as never)
  assert.equal(lines[0].x, 0)
  assert.equal(lines[0].width, 42520)
  assert.ok(lines[1].start <= 42, 'the first line holds fewer characters (it starts 2000 in)')
})
