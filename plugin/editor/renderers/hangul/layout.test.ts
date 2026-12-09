import { assert, test } from 'orca/testing'
import { anchorAbove, boundaries, columnBoxes, layoutDoc, numberParas, objPosition, placedAsBlock, tableGeom } from './layout.ts'
import { A4, DEFAULT_CHAR, DEFAULT_PARA, DEFAULT_POS, type HangulDoc, type LineSeg, type Para, type ParaShape, type Table } from './model.ts'
import { fontStack } from './fonts.ts'

const line = (y: number, start = 0, h = 1000): LineSeg => ({ start, y, height: h, textHeight: h, baseline: 850, spacing: 600, x: 0, width: 42520, flags: 0x60000 })
const para = (text: string, lines: LineSeg[], ps = 0): Para => ({ ps, style: 0, text, runs: [{ start: 0, cs: 0 }], lines, ctrls: [], pageBreak: false, columnBreak: false })
const doc = (paras: Para[], paraShapes: ParaShape[] = [DEFAULT_PARA]): HangulDoc => ({
  format: 'HWP',
  version: '5.0.3.4',
  charShapes: [DEFAULT_CHAR],
  paraShapes,
  borderFills: [],
  numberings: [{ start: 1, levels: [{ format: '^1.', style: 0, start: 1 }, { format: '^2)', style: 8, start: 1 }] }],
  bullets: [{ char: '●' }],
  bin: () => null,
  sections: [{ page: { ...A4 }, paras }],
  notes: []
})

test('layout: boundaries from spans, merged cells and gaps', () => {
  assert.deepEqual(boundaries(3, [{ a: 0, n: 1, size: 10 }, { a: 1, n: 1, size: 20 }, { a: 2, n: 1, size: 30 }], 60), [0, 10, 30, 60])
  // only a merged first row and the last column are known
  assert.deepEqual(boundaries(3, [{ a: 0, n: 3, size: 60 }, { a: 2, n: 1, size: 20 }], 60), [0, 20, 40, 60])
})

test('layout: table rows grow to the saved height of their cell text', () => {
  const cellPara = (n: number) => Array.from({ length: n }, (_, i) => para('x', [line(i * 1600)]))
  const t: Table = {
    kind: 'table',
    pos: { ...DEFAULT_POS, width: 20000, height: 0 },
    rows: 2,
    cols: 2,
    cellSpacing: 0,
    borderFillId: 0,
    cells: [
      { col: 0, row: 0, colSpan: 1, rowSpan: 1, width: 10000, height: 282, margin: [510, 510, 141, 141], borderFillId: 0, vAlign: 'center', paras: cellPara(2) },
      { col: 1, row: 0, colSpan: 1, rowSpan: 2, width: 10000, height: 282, margin: [510, 510, 141, 141], borderFillId: 0, vAlign: 'center', paras: cellPara(5) },
      { col: 0, row: 1, colSpan: 1, rowSpan: 1, width: 10000, height: 282, margin: [510, 510, 141, 141], borderFillId: 0, vAlign: 'center', paras: cellPara(1) }
    ]
  }
  const g = tableGeom(t)
  assert.deepEqual(g.colX, [0, 10000, 20000])
  assert.equal(g.rowY[1], 2600 + 282, 'two lines (1600 + 1000) plus margins')
  assert.equal(g.rowY[2], 7400 + 282, 'the row-spanning cell stretches the last row it covers')
})

test('layout: columns with relative widths', () => {
  const cols = columnBoxes({ kind: 'columns', count: 3, gap: 0, widths: [6552, 12234, 12236], gaps: [873, 873, 0] }, 42520)
  assert.deepEqual(cols.map((c) => Math.round(c.w)), [8502, 15875, 15878])
  assert.equal(Math.round(cols[1].x), 8502 + 1133)
  const same = columnBoxes({ kind: 'columns', count: 2, gap: 1000, widths: [] }, 42520)
  assert.deepEqual(same, [{ x: 0, w: 20760 }, { x: 21760, w: 20760 }])
})

test('layout: a line placed higher than the previous one starts the next page', () => {
  const d = doc([para('a', [line(0)]), para('b', [line(60000)]), para('c', [line(0)]), para('d', [line(1600)])])
  const { pages } = layoutDoc(d)
  assert.equal(pages.length, 2)
  assert.deepEqual(pages.map((p) => p.lines.length), [2, 2])
  const body = pages[0].body
  assert.equal(body.y, A4.top + A4.header)
  assert.equal(body.x, A4.left)
  assert.equal(pages[1].lines[1].y, body.y + 1600)
  assert.equal(pages[1].number, 2)
})

test('layout: multi-column sections fill columns before pages', () => {
  // Hangul saves lines as wide as the column (20760 of 42520 with a 1000 gap).
  const col = (y: number): LineSeg => ({ ...line(y), width: 20760 })
  const p0 = para('￼1', [col(0)])
  p0.ctrls = [{ kind: 'columns', count: 2, gap: 1000, widths: [] }]
  const d = doc([p0, para('2', [col(1600)]), para('3', [col(0)]), para('4', [col(1600)]), para('5', [col(0)])])
  const { pages } = layoutDoc(d)
  assert.equal(pages.length, 2)
  assert.equal(pages[0].lines[2].x, A4.left + 21760, 'third line in the second column')
  assert.equal(pages[1].lines[0].x, A4.left)
})

test('layout: sections without saved lines are laid out by the viewer, page by page', () => {
  const paras = Array.from({ length: 100 }, (_, i) => para(`문단 ${i}`, []))
  const { pages } = layoutDoc(doc(paras))
  assert.equal(pages.length, 3, '100 lines of 1600, 41 to a page body')
  assert.ok(!pages[0].flow)
  assert.equal(pages[0].lines[1].y - pages[0].lines[0].y, 1600)
  assert.ok(paras.every((p) => p.relaid))
})

test('layout: floating object positions', () => {
  const ref = { paper: { x: 0, y: 0, w: 59528, h: 84188 }, page: { x: 8504, y: 9920, w: 42520, h: 66016 }, column: { x: 8504, y: 9920, w: 42520, h: 66016 }, para: { x: 8504, y: 12000, w: 42520, h: 66016 } }
  const paper = objPosition({ ...DEFAULT_POS, inline: false, vertRel: 'paper', horzRel: 'paper', x: 100, y: 200, wrap: 'front' }, 1000, 1000, ref)
  assert.deepEqual(paper, { x: 100, y: 200 })
  const centred = objPosition({ ...DEFAULT_POS, inline: false, vertRel: 'page', horzRel: 'page', horzAlign: 'center', vertAlign: 'bottom', wrap: 'front' }, 2520, 1000, ref)
  assert.deepEqual(centred, { x: 8504 + 20000, y: 9920 + 66016 - 1000 })
  const para = objPosition({ ...DEFAULT_POS, inline: false, vertRel: 'para', horzRel: 'column', y: 0, wrap: 'topbottom', margin: [283, 283, 283, 283] }, 1000, 1000, ref)
  assert.deepEqual(para, { x: 8504 + 283, y: 12000 + 283 }, 'outer margins push text-flow objects')
})

test('layout: paragraph numbering and bullets', () => {
  const ps: ParaShape[] = [
    DEFAULT_PARA,
    { ...DEFAULT_PARA, heading: 'number', headingId: 1, level: 0 },
    { ...DEFAULT_PARA, heading: 'number', headingId: 1, level: 1 },
    { ...DEFAULT_PARA, heading: 'bullet', headingId: 1 }
  ]
  const ps1 = [para('a', [], 1), para('b', [], 2), para('c', [], 2), para('d', [], 1), para('e', [], 2), para('f', [], 3)]
  const pre = numberParas(doc(ps1, ps))
  assert.deepEqual(ps1.map((p) => pre.get(p)), ['1.', '가)', '나)', '2.', '가)', '●'])
})

test('fonts: Hangul faces map to serif or sans Korean stacks', () => {
  assert.ok(fontStack('함초롬바탕', '함초롬바탕').includes('Noto Serif KR'))
  assert.ok(fontStack('Times New Roman', '휴먼명조').startsWith('"Times New Roman", "휴먼명조", "함초롬바탕"'))
  assert.ok(fontStack('맑은 고딕', '맑은 고딕').includes('Noto Sans KR'))
  assert.ok(fontStack('함초롬돋움', '함초롬돋움').endsWith('sans-serif'))
  assert.ok(!fontStack('a"b;c', '').includes(';'), 'names are sanitised')
})

const benchTable = (inline: boolean): Table => {
  const cellPara = () => [para('x', [line(0)])]
  const cells = [0, 1, 2].flatMap((row) =>
    [0, 1].map((col) => ({ col, row, colSpan: 1, rowSpan: 1, width: 10000, height: 0, margin: [510, 510, 141, 141] as [number, number, number, number], borderFillId: 0, vAlign: 'center' as const, paras: cellPara() }))
  )
  return { kind: 'table', pos: { ...DEFAULT_POS, inline, vertRel: 'para', wrap: 'topbottom', width: 20000, height: 3 * 1282 }, rows: 3, cols: 2, cellSpacing: 0, borderFillId: 0, cells }
}

test('layout: an anchored top-and-bottom table starts above the paragraph line Hangul pushed under it', () => {
  const t = benchTable(false)
  assert.equal(anchorAbove(t, 1600 + 3846 + 400, 1000), 1600 + 400, 'line minus the table')
  assert.equal(anchorAbove(t, 1600, 1000), null, 'a line that was not pushed keeps the object at the line')
  const caption = para('<표 1>', [line(0)])
  const anchor: Para = { ...para('￼', [line(1600 + 3846 + 400)]), ctrls: [t] }
  const after = para('after', [line(1600 + 3846 + 400 + 1600)])
  const pages = layoutDoc(doc([caption, anchor, after])).pages
  const placed = pages[0].objs.find((o) => o.obj === t)
  assert.ok(placed, 'the table is placed on the first page')
  const body = pages[0].body
  assert.ok(placed.y - body.y < 1600 + 600, `table top ${placed.y - body.y} sits under the caption, not at the pushed line`)
})

test('layout: a table set as a character alone on its line is drawn once, as a block', () => {
  const t = benchTable(true)
  const p: Para = { ...para('￼', [{ ...line(0), height: 3846 }]), ctrls: [t] }
  const pages = layoutDoc(doc([p])).pages
  assert.equal(pages[0].objs.filter((o) => o.obj === t).length, 1)
  assert.ok(placedAsBlock.has(t), 'the line drawing must skip it')
})

// ---------------------------------------------------------------- pagination rules (Hangul's 줄 나눔 기준)

/** n one-line paragraphs, laid out by the viewer: 41 fit an A4 body. */
const ones = (n: number, ps = 0) => Array.from({ length: n }, (_, i) => para(`문단 ${i}`, [], ps))
const long = (lines: number, ps = 0) => para(Array.from({ length: lines }, () => '가나다라마바사아자차카타파하'.repeat(3)).join(''), [], ps)
const linesPerPage = (paras: Para[], shapes: ParaShape[]) => layoutDoc(doc(paras, shapes)).pages.map((p) => p.lines.length)

test('layout: 문단 앞에서 항상 쪽 나눔 (pageBreakBefore) starts a new page, with saved lines too', () => {
  const shapes = [DEFAULT_PARA, { ...DEFAULT_PARA, pageBreakBefore: true }]
  assert.deepEqual(linesPerPage([para('a', [line(0)]), para('b', [line(1600)], 1), para('c', [line(3200)])], shapes), [1, 2])
  assert.deepEqual(linesPerPage([...ones(3), ...ones(1, 1), ...ones(2)], shapes), [3, 3])
})

test('layout: 다음 문단과 함께 (keepWithNext) moves a heading to the page of the paragraph after it', () => {
  const shapes = [DEFAULT_PARA, { ...DEFAULT_PARA, keepWithNext: true }]
  // 40 lines, a heading (line 41) and a paragraph that cannot start on page 1.
  assert.deepEqual(linesPerPage([...ones(40), ...ones(1, 0), long(3)], shapes).slice(0, 1), [41])
  const pages = linesPerPage([...ones(40), ...ones(1, 1), long(3)], shapes)
  assert.equal(pages[0], 40, 'the heading goes with its paragraph')
})

test('layout: 문단 보호 (keepLines) moves a paragraph that would split; 외톨이줄 보호 (widowOrphan) avoids single lines', () => {
  const keep = [DEFAULT_PARA, { ...DEFAULT_PARA, keepLines: true }]
  assert.equal(linesPerPage([...ones(39), long(3, 0)], keep)[0], 41, 'without it the paragraph splits')
  assert.equal(linesPerPage([...ones(39), long(3, 1)], keep)[0], 39, 'with it the paragraph moves whole')
  const wo = [DEFAULT_PARA, { ...DEFAULT_PARA, widowOrphan: true }]
  assert.equal(linesPerPage([...ones(40), long(3, 0)], wo)[0], 41, 'an orphan line without the rule')
  assert.equal(linesPerPage([...ones(40), long(3, 1)], wo)[0], 40, 'no orphan: the paragraph moves')
  assert.equal(linesPerPage([...ones(39), long(3, 1)], wo)[0], 40, 'no widow: one line moves with the last')
})
