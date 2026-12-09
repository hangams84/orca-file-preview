// Reproduction corpus, part 3: a report whose line layout cache (<hp:linesegarray>) follows Hangul's own
// rules, as files saved by Hangul (or by tools that copy Hangul's layout) carry it. Two things a viewer
// must get right with such a cache:
//   1. a table that is "treated as a character" and alone on its line (the cover table) is drawn once:
//      as a block that may continue on the next page, not a second time inside its line;
//   2. a table anchored to a paragraph with top-and-bottom wrap pushes that paragraph's text below it,
//      so the saved first line of the anchor paragraph lies under the table. The table starts where the
//      paragraph starts (just under the caption), not at that pushed line.
// The page view used to draw the cover table twice (rows over each other) and drop the anchored table
// one table-height too low (a gap under the caption, the table over the following text).
//
//   node samples/hangul-gen/gen_anchored.mjs   →  hangul-anchored.hwpx
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { container, esc, header, hpf, NS, version, XML, zip } from './gen_owpml.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const W = 42520
const LINE = 1000 // text height of the 10 pt body text
const ROW = 141 + LINE + 141 // cell margins + one line
let id = 2000

const seg = (y, h, w = W) =>
  `<hp:linesegarray><hp:lineseg textpos="0" vertpos="${y}" vertsize="${h}" textheight="${h}" baseline="${Math.round(h * 0.85)}" spacing="600" horzpos="0" horzsize="${w}" flags="393216"/></hp:linesegarray>`
const t = (s) => `<hp:t>${esc(s)}</hp:t>`
const p = (inner, y, h, { ps = 0, cs = 0 } = {}) =>
  `<hp:p id="${id++}" paraPrIDRef="${ps}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${cs}">${inner}</hp:run>${seg(y, h)}</hp:p>`
const cell = (r, c, text, w, head) =>
  `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${head ? 3 : 2}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0"><hp:p id="${id++}" paraPrIDRef="4" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0">${t(text)}</hp:run>${seg(0, LINE, w - 1020)}</hp:p></hp:subList><hp:cellAddr colAddr="${c}" rowAddr="${r}"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="${w}" height="0"/><hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>`
const table = (rows, widths, inline) => {
  const total = widths.reduce((a, b) => a + b, 0)
  const trs = rows.map((row, r) => `<hp:tr>${row.map((s, c) => cell(r, c, s, widths[c], r === 0 && !inline)).join('')}</hp:tr>`).join('')
  return `<hp:tbl id="${id++}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="${inline ? 'NONE' : 'TABLE'}" repeatHeader="1" rowCnt="${rows.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="2" noAdjust="0"><hp:sz width="${total}" widthRelTo="ABSOLUTE" height="${rows.length * ROW}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="${inline ? 1 : 0}" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="CENTER" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>${trs}</hp:tbl>`
}

const COVER = [['버전', '0.01'], ['작성일', '2026년 12월 8일'], ['작성자', '연구원'], ['작성 기관', 'AI 에이전트 전문 기업']]
const BENCH = [['벤치마크', '과제 구성', '평가 지표'], ['과제 A', '집기와 놓기', '성공률'], ['과제 B', '삽입과 체결', '완료 단계 수'], ['과제 C', '정렬과 적재', '소요 시간']]
const secPr = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/><hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/><hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY"><hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/></hp:pagePr></hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>`

const coverH = COVER.length * ROW
const benchH = BENCH.length * ROW
const out = []
let y = 0
out.push(p(secPr + t('공정별 데이터셋 구축 기준'), y, 2000, { ps: 4, cs: 3 }))
y += 2000 + 1200
// 1. The cover table alone on its line: the line is as tall as the table.
out.push(p(table(COVER, [12000, 30520], true) + t(''), y, coverH))
y += coverH + 1600
out.push(p(t('목차'), y, 1300, { cs: 2 }))
y += 1300 + 1200
out.push(p(t('<표 1> 공개 조작 벤치마크 비교'), y, LINE, { ps: 4 }))
y += LINE + 600
// 2. The anchored table: Hangul saved its paragraph's (empty) line under the table.
out.push(p(table(BENCH, [12000, 18520, 12000], false) + t(''), y + benchH + 400, LINE))
y += benchH + 400 + LINE + 600
out.push(p(t('표 다음 문단: 비교에서 확인한 점과 이 문서에 반영한 방향은 다음과 같다.'), y, LINE))
y += LINE + 600
out.push(p(t('두 번째 문단: 이 줄은 표 아래에 있어야 하며 표와 겹치지 않는다.'), y, LINE))

const section = `${XML}<hs:sec ${NS}>${out.join('')}</hs:sec>`
const bytes = zip([
  ['mimetype', 'application/hwp+zip'],
  ['version.xml', version],
  ['META-INF/container.xml', container],
  ['Contents/content.hpf', hpf],
  ['Contents/header.xml', header({ outline2: false })],
  ['Contents/section0.xml', section]
])
writeFileSync(join(HERE, 'hangul-anchored.hwpx'), bytes)
console.log(`hangul-anchored.hwpx ${bytes.length} bytes`)
