import { assert, test } from 'orca/testing'
import { fixCellAddrs, readHeader, readObject, readP, readTabPr } from './hwpx.ts'
import { headRows, layoutDoc, numberParas, rowCut, splitRows, tableGeom } from './layout.ts'
import { A4, DEFAULT_CHAR, DEFAULT_PARA, DEFAULT_POS, type Cell, type HangulDoc, type LineSeg, type Para, type ParaShape, type Table, type TabDef } from './model.ts'
import { estimateMeasure, hangulMeasure, joinSplitCell, relayout, staleTab, tabReach, trustReport } from './reflow.ts'
import { parseXml } from './xml.ts'

const line = (y: number, start = 0, h = 1000, width = 42520): LineSeg => ({ start, y, height: h, textHeight: h, baseline: 850, spacing: 600, x: 0, width, flags: 0x60000 })
const para = (text: string, lines: LineSeg[], ps = 0, ctrls: Para['ctrls'] = []): Para => ({ ps, style: 0, text, runs: [{ start: 0, cs: 0 }], lines, ctrls, pageBreak: false, columnBreak: false })
const doc = (paras: Para[], paraShapes: ParaShape[] = [DEFAULT_PARA], extra: Partial<HangulDoc> = {}): HangulDoc => ({
  format: 'HWPX',
  version: '',
  charShapes: [DEFAULT_CHAR, { ...DEFAULT_CHAR, height: 2000 }],
  paraShapes,
  borderFills: [],
  numberings: [],
  bullets: [],
  bin: () => null,
  sections: [{ page: { ...A4 }, paras }],
  notes: [],
  ...extra
})
const cell = (row: number, col: number, text: string, lines: LineSeg[] = []): Cell => ({
  col,
  row,
  colSpan: 1,
  rowSpan: 1,
  width: 20000,
  height: 282,
  margin: [510, 510, 141, 141],
  borderFillId: 0,
  vAlign: 'center',
  paras: [para(text, lines)]
})
const table = (cells: Cell[], rows: number, extra: Partial<Table> = {}): Table => ({ kind: 'table', pos: { ...DEFAULT_POS, width: 40000, height: rows * 282 }, rows, cols: 2, cellSpacing: 0, borderFillId: 0, cells, ...extra })

// ---------------------------------------------------------------- trust

test('reflow: saved segments that look like Hangul\'s are kept as they are', () => {
  const paras = [para('가나다', [line(0)]), para('라마바', [line(1600)]), para('사아자', [line(3200)])]
  const before = JSON.stringify(paras.map((p) => p.lines))
  const d = doc(paras)
  assert.deepEqual(trustReport(d), [])
  layoutDoc(d)
  assert.equal(JSON.stringify(paras.map((p) => p.lines)), before)
  assert.ok(!paras.some((p) => p.relaid))
})

test('reflow: placeholder segments copied into every paragraph are not trusted', () => {
  const paras = ['제목', '첫 문단', '둘째 문단', '셋째 문단'].map((t) => para(t, [line(0)]))
  const r = trustReport(doc(paras))
  assert.ok(r.some((x) => /starts above|share one position/.test(x)), r.join('; '))
  layoutDoc(doc(paras))
  assert.deepEqual(paras.map((p) => p.lines[0].y), [0, 1600, 3200, 4800], 'laid out one after another')
})

test('reflow: missing segments, text positions past the text, wrong text heights', () => {
  const r1 = trustReport(doc([para('a', [line(0)]), para('b', [])]))
  assert.ok(r1[0].includes('no line segments'))
  const r2 = trustReport(doc([para('ab', [line(0), line(1600, 9)])]))
  assert.ok(r2[0].includes('past the text'))
  // A 20 pt heading saved with a 10 pt placeholder segment.
  const big = { ...para('큰 제목입니다', [line(0)]), runs: [{ start: 0, cs: 1 }] }
  const r3 = trustReport(doc([big, para('본문', [line(1600)])]))
  assert.ok(r3[0].includes('text height 1000 for 2000'), r3.join('; '))
})

test('reflow: a long paragraph saved as one line is broken into lines again', () => {
  const long = '공개된 로봇 조작 벤치마크를 과제 구성, 평가 지표, 제조 현장 조건의 반영 정도에 따라 비교하고 본 과제의 데이터셋 설계에 필요한 시사점을 정리한다.'
  const p = para(long, [line(0)])
  const d = doc([p, para('다음', [line(1600)])])
  assert.ok(trustReport(d)[0].includes('wide in 42520'))
  layoutDoc(d)
  assert.ok(p.lines.length >= 2, `${p.lines.length} lines`)
  assert.equal(p.lines[1].y, 1600)
  assert.equal(d.sections[0].paras[1].lines[0].y, 1600 * p.lines.length)
})

test('reflow: a page body that is full starts the next page, a page break too', () => {
  const paras = Array.from({ length: 50 }, (_, i) => para(`줄 ${i}`, []))
  paras[45].pageBreak = true
  const { pages } = layoutDoc(doc(paras))
  assert.equal(pages.length, 3)
  assert.equal(pages[2].lines[0].para, paras[45])
})

// ---------------------------------------------------------------- tables

test('reflow: a table set as a character takes its height in the text, rows grow to their text', () => {
  const t = table([cell(0, 0, '버전'), cell(0, 1, '0.01'), cell(1, 0, '작성일'), cell(1, 1, '2026년 12월 8일')], 2)
  // Placeholder segments: the table paragraph saved one text line tall.
  const paras = [para('제목', [line(0)]), para('￼', [line(1600)], 0, [t]), para('다음 문단', [line(3200)])]
  const d = doc(paras)
  layoutDoc(d)
  const g = tableGeom(t)
  assert.equal(g.rowY[1], 1000 + 282, 'each row as tall as its line plus the cell margins')
  assert.equal(paras[1].lines[0].height, g.height, 'the table line is as tall as the table')
  assert.equal(paras[2].lines[0].y, paras[1].lines[0].y + g.height + 600, 'the next paragraph starts below it, no extra gap')
})

test('reflow: a table taller than the room left continues on the next page with its title rows', () => {
  const cells: Cell[] = []
  for (let r = 0; r < 60; r++) for (let c = 0; c < 2; c++) cells.push({ ...cell(r, c, `${r}`), header: r === 0 })
  const t = table(cells, 60, { repeatHeader: true, pos: { ...DEFAULT_POS, inline: false, width: 40000, height: 60 * 282 } })
  assert.equal(headRows(t), 1)
  const paras = [para('표 앞 문단', []), para('￼', [], 0, [t]), para('표 다음 문단', [])]
  const { pages } = layoutDoc(doc(paras))
  const parts = pages.flatMap((p, i) => p.objs.map((o) => ({ page: i, rows: o.rows, head: o.head })))
  assert.ok(parts.length >= 2)
  assert.equal(parts[0].rows?.[0], 0)
  assert.equal(parts[1].head, 1, 'the continuation repeats the title row')
  assert.equal(parts[1].rows?.[0], parts[0].rows?.[1], 'no row lost or repeated between parts')
  const after = pages.findIndex((p) => p.lines.some((l) => l.para === paras[2]))
  assert.equal(after, parts[parts.length - 1].page, 'the next paragraph follows the last part on its page')
})

test('layout: splitRows keeps room for repeated title rows', () => {
  const rowY = [0, 1000, 2000, 3000, 4000, 5000]
  const r = splitRows(rowY, 0, 0, 2500, 1)
  assert.deepEqual(r.parts.map((p) => [p.from, p.to, p.head]), [[0, 2, 0], [2, 3, 1], [3, 4, 1], [4, 5, 1]])
  assert.equal(r.endY, 2000)
})

test('layout: 셀 단위로 나눔 splits a row between its lines; the cut line and its spacing must fit', () => {
  // Two rows; the second holds five lines (1000 high, 600 spacing) and does not fit whole.
  const lines = [0, 1600, 3200, 4800, 6400].map((y) => line(y))
  const t = table([cell(0, 0, 'a'), cell(0, 1, 'b'), { ...cell(1, 0, 'c', lines), height: 8000, vAlign: 'top' }, cell(1, 1, 'd')], 2, { pageBreak: 'cell' })
  const g = tableGeom(t)
  const cut = rowCut(t)
  assert.ok(cut)
  assert.equal(rowCut({ ...t, pageBreak: undefined }), undefined, '나눔 (the default) keeps rows whole')
  const r = splitRows(g.rowY, 0, 0, g.rowY[1] + 141 + 3200 + 1000 + 600 + 200, 0, cut)
  assert.equal(r.parts.length, 2)
  assert.equal(r.parts[0].b, g.rowY[1] + 141 + 3200 + 1000, 'cut below the third line of the second row')
  assert.equal(r.parts[1].a, r.parts[0].b, 'the next page goes on from the cut')
  assert.equal(r.parts[1].b, g.rowY[2])
})

test('layout: cells spanning the same rows grow them once (shorter spans settle first)', () => {
  // Rows 0-2: a 2-row span needing 6082 and a 3-row span needing 9282 (six lines): Hangul's rows total 9282.
  const tall = (n: number) => Array.from({ length: n }, (_, i) => line(i * 1600))
  const cells: Cell[] = [
    { ...cell(0, 0, 'a'), height: 1547 },
    { ...cell(0, 1, 'b', tall(4)), rowSpan: 2, height: 4280 },
    { ...cell(0, 2, 'c', tall(6)), rowSpan: 3, height: 6560 },
    { ...cell(2, 0, 'd'), height: 2280 },
    { ...cell(2, 1, 'e'), height: 2280 }
  ]
  const g = tableGeom(table(cells, 3, { cols: 3 }))
  assert.equal(g.height, 9000 + 282, 'the tallest span sets the height, not the sum of both excesses')
})

test('layout: a short centred cell does not stop a row splitting between the lines beside it', () => {
  const lines = [0, 1600, 3200, 4800, 6400].map((y) => line(y))
  const t = table([{ ...cell(0, 0, 'label'), height: 8000 }, { ...cell(0, 1, 'text', lines), vAlign: 'top' }], 1, { pageBreak: 'cell' })
  const cut = rowCut(t)!
  // The label's line sits in the middle of the row, across the cut below the third line.
  assert.equal(cut(0, 0, 141 + 4200 + 600), 141 + 4200)
})

test('layout: 나누지 않음 moves the table whole to the next page', () => {
  const rowY = [0, 1000, 2000, 3000, 4000, 5000]
  const r = splitRows(rowY, 1500, 0, 4500, 0, undefined, true)
  assert.deepEqual(r.parts.map((p) => [p.page, p.from, p.to, p.y, p.a, p.b]), [[1, 0, 5, 0, 0, 4500]], 'not split; cut off at the page bottom')
  assert.equal(r.pages, 1)
})

test('reflow: a cell split across pages is joined back into one column of lines', () => {
  // Hangul restarts the line positions at 0 after the page break inside a cell.
  const ps = [para('가', [line(0), line(1600)]), para('나', [line(0)]), para('다', [line(1600)])]
  joinSplitCell(ps)
  assert.deepEqual(ps.flatMap((p) => p.lines.map((l) => l.y)), [0, 1600, 3200, 4800])
})

test('layout: page-high tables saved at the same top each start a new page', () => {
  const tall = (r: number) => table([{ ...cell(0, 0, `${r}`), height: 60000 }, cell(0, 1, '')], 1, { pos: { ...DEFAULT_POS, width: 40000, height: 60000 } })
  const tl = (y: number) => ({ ...line(y), height: 60000, textHeight: 60000 })
  const paras = [para('￼', [tl(0)], 0, [tall(0)]), para('￼', [tl(0)], 0, [tall(1)]), para('￼', [tl(0)], 0, [tall(2)])]
  const { pages } = layoutDoc(doc(paras))
  assert.equal(pages.length, 3, 'one table per page, not drawn over each other')
})

test('hwpx: cell addresses copied with a template row follow the rows as written', () => {
  const cells = [cell(0, 0, 'a'), cell(0, 1, 'b'), cell(1, 0, 'c'), cell(1, 1, 'd'), cell(1, 0, 'e'), cell(1, 1, 'f')]
  assert.ok(fixCellAddrs(cells, [0, 0, 1, 1, 2, 2]))
  assert.deepEqual(cells.map((c) => [c.row, c.col]), [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]])
  // Consistent addresses (with a row span) are left alone.
  const ok = [{ ...cell(0, 0, 'a'), rowSpan: 2 }, cell(0, 1, 'b'), cell(1, 1, 'c')]
  assert.ok(!fixCellAddrs(ok, [0, 0, 1]))
  assert.deepEqual(ok.map((c) => [c.row, c.col]), [[0, 0], [0, 1], [1, 1]])
})

// ---------------------------------------------------------------- tabs

test('tabs: a right stop at the text edge with a dot leader (차례)', () => {
  const def = readTabPr(parseXml(`<hh:tabPr xmlns:hh="h" xmlns:hp="p" id="3" autoTabLeft="0" autoTabRight="0"><hp:switch><hp:case><hh:tabItem pos="42520" type="RIGHT" leader="DOT"/></hp:case><hp:default><hh:tabItem pos="85040" type="RIGHT" leader="DOT"/></hp:default></hp:switch></hh:tabPr>`))
  assert.deepEqual(def.stops, [{ pos: 42520, type: 'right', leader: 2 }])
  const r = tabReach(8000, 42520, def, { left: 0, indent: 0 }, 4000, () => 600)
  assert.equal(r.width, 42520 - 600 - 8000, 'the page number ends at the right edge')
  assert.equal(r.leader, 2)
  // The automatic right tab (autoTabRight) does the same without a stop.
  const auto: TabDef = { autoLeft: false, autoRight: true, stops: [] }
  assert.equal(tabReach(5000, 42520, auto, { left: 0, indent: 0 }, 4000, () => 1000).width, 42520 - 1000 - 5000)
  // Centre and decimal stops; default stops every 4000 without any.
  const cd: TabDef = { autoLeft: false, autoRight: false, stops: [{ pos: 20000, type: 'center', leader: 0 }, { pos: 30000, type: 'decimal', leader: 0 }] }
  assert.equal(tabReach(1000, 42520, cd, { left: 0, indent: 0 }, 4000, () => 2000).width, 20000 - 1000 - 1000)
  assert.equal(tabReach(25000, 42520, cd, { left: 0, indent: 0 }, 4000, (pt) => (pt ? 1500 : 2500)).width, 30000 - 1500 - 25000)
  assert.equal(tabReach(4500, 42520, undefined, { left: 0, indent: 0 }, 4000, () => 0).width, 3500)
})

test('tabs: a TOC line laid out by the viewer puts its page number at the right edge', () => {
  const def: TabDef = { autoLeft: false, autoRight: false, stops: [{ pos: 42520, type: 'right', leader: 3 }] }
  const ps: ParaShape = { ...DEFAULT_PARA, align: 'left', tabDef: 1 }
  const p = para('1. 개요\t2', [], 1)
  const d = doc([p], [DEFAULT_PARA, ps], { tabDefs: [{ autoLeft: false, autoRight: false, stops: [] }, def] })
  const m = estimateMeasure()
  relayout(d, m)
  // relayout measures with Hangul's widths (a space is half an em).
  const hm = hangulMeasure(m)
  const before = hm('1. 개요', DEFAULT_CHAR)
  const after = hm('2', DEFAULT_CHAR)
  assert.equal(Math.round(before + p.tabW![0] + after), 42520)
  assert.equal(p.tabLeader![0], 3)
})

test('tabs: a width Hangul saved on <hp:tab> is used as it is', () => {
  const p = readP(parseXml(`<hp:p xmlns:hp="p" paraPrIDRef="0"><hp:run charPrIDRef="0"><hp:t>개요<hp:tab width="30000" leader="3" type="2"/>2</hp:t></hp:run><hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="1000" textheight="1000" baseline="850" spacing="600" horzpos="0" horzsize="42520" flags="393216"/></hp:linesegarray></hp:p>`), { notes: new Set() })
  assert.deepEqual(p.tabs, [{ width: 30000, leader: 3, type: 'right' }])
  const d = doc([p])
  relayout(d)
  assert.deepEqual(p.tabW, [30000])
})

test('tabs: a saved width that misses its right stop is laid out again (a stale width from a tool)', () => {
  const def: TabDef = { autoLeft: false, autoRight: false, stops: [{ pos: 42520, type: 'right', leader: 3 }] }
  const ps: ParaShape = { ...DEFAULT_PARA, align: 'left', tabDef: 1 }
  const p = para('1. 개요\t2', [line(0)], 1)
  p.tabs = [{ width: 20000, leader: 3, type: 'right' }]
  const m = estimateMeasure()
  relayout(doc([p], [DEFAULT_PARA, ps], { tabDefs: [{ autoLeft: false, autoRight: false, stops: [] }, def] }), m)
  const hm = hangulMeasure(m)
  assert.equal(Math.round(hm('1. 개요', DEFAULT_CHAR) + p.tabW![0] + hm('2', DEFAULT_CHAR)), 42520)
  // Hangul's own widths differ from ours only by font measurement: kept.
  assert.ok(!staleTab(31000, { width: 30200, type: 'right' }))
  assert.ok(staleTab(20000, { width: 30200, type: 'right' }))
  assert.ok(!staleTab(20000, { width: 3000, type: 'left' }))
})

// ---------------------------------------------------------------- numbering

test('numbering: outline headings take the numbering the section names; empty levels draw none', () => {
  const head = readHeader(
    parseXml(`<hh:head xmlns:hh="h"><hh:numberings><hh:numbering id="1" start="0"><hh:paraHead level="1" numFormat="DIGIT">^1.</hh:paraHead></hh:numbering><hh:numbering id="2" start="0"><hh:paraHead level="1" numFormat="DIGIT"/><hh:paraHead level="2" numFormat="DIGIT"></hh:paraHead></hh:numbering></hh:numberings></hh:head>`)
  )
  const ps: ParaShape[] = [DEFAULT_PARA, { ...DEFAULT_PARA, heading: 'outline', level: 0 }, { ...DEFAULT_PARA, heading: 'outline', level: 4 }]
  const h1 = para('2. 공개 조작 벤치마크 분석', [], 1)
  const deep = para('깊은 수준', [], 2)
  const base = doc([h1, deep], ps, { numberings: head.numberings })
  // Section without outlineShapeIDRef: numbering 1 (Hangul would show "1. 2. …").
  assert.equal(numberParas(base).get(h1), '1.')
  // outlineShapeIDRef="2": an emptied numbering, the typed number is the only one.
  base.sections[0].outlineId = 2
  const pre = numberParas(base)
  assert.equal(pre.get(h1), undefined)
  assert.equal(pre.get(deep), undefined, 'a level the numbering does not list draws no number')
  // A document naming a numbering it does not define gets Hangul's default outline.
  const none = doc([para('제목', [], 1)], ps)
  assert.equal(numberParas(none).get(none.sections[0].paras[0]), '1.')
})

test('hwpx: secPr default tab stop and outline numbering, tabPr in the header', () => {
  const p = readP(
    parseXml(`<hp:p xmlns:hp="p"><hp:run><hp:secPr tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="2"><hp:pagePr width="59528" height="84188"><hp:margin left="8504" right="8504" top="5668" bottom="4252" header="4252" footer="4252" gutter="0"/></hp:pagePr></hp:secPr></hp:run></hp:p>`),
    { notes: new Set() }
  )
  const sec = p.ctrls[0]
  assert.ok(sec && sec.kind === 'section' && sec.tabStop === 4000 && sec.outlineId === 2)
  const head = readHeader(parseXml(`<hh:head xmlns:hh="h"><hh:tabProperties><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/><hh:tabPr id="2" autoTabLeft="0" autoTabRight="1"/></hh:tabProperties></hh:head>`))
  assert.equal(head.tabDefs[2].autoRight, true)
  const tbl = readObject(
    parseXml(`<hp:tbl xmlns:hp="p" rowCnt="2" colCnt="1" repeatHeader="1"><hp:sz width="1000" height="564"/><hp:pos treatAsChar="0"/><hp:tr><hp:tc header="1"><hp:subList/><hp:cellAddr colAddr="0" rowAddr="0"/><hp:cellSz width="1000" height="282"/></hp:tc></hp:tr><hp:tr><hp:tc><hp:subList/><hp:cellAddr colAddr="0" rowAddr="0"/><hp:cellSz width="1000" height="282"/></hp:tc></hp:tr></hp:tbl>`),
    { notes: new Set() }
  )
  assert.ok(tbl && tbl.kind === 'table' && tbl.repeatHeader && tbl.cells[0].header)
  assert.deepEqual(tbl!.kind === 'table' ? tbl.cells.map((c) => c.row) : [], [0, 1], 'stale rowAddr fixed from the row order')
})
