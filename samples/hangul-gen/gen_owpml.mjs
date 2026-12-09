// Reproduction corpus, part 2: hand-written OWPML (HWPX) the way LLM agents and template tools
// write it, without Hangul. Each file holds the same report (fictitious content): a cover table,
// a TOC with right-aligned dot-leader tabs, outline headings with and without their number typed
// in the text, a caption + table with wrapping rows, tables between paragraphs, a floating table
// with outer margins and a table running over pages with a repeated header row.
//
//   node samples/hangul-gen/gen_owpml.mjs
//
// Variants (what the line layout cache, <hp:linesegarray>, holds):
//   owpml-noseg.hwpx        none at all (Hangul lays the file out when it opens it)
//   owpml-placeholder.hwpx  one placeholder segment copied into every paragraph and cell (vertpos 0)
//   owpml-naive.hwpx        one segment per paragraph, vertpos += 1600 per paragraph whatever its
//                           length or the tables in it; cells at vertpos 0; TOC tabs with a stale width
//   owpml-stale-rows.hwpx   naive segments, and a cover table whose rows were copied from a template
//                           row without renumbering <hp:cellAddr rowAddr>
//   owpml-outline2.hwpx     no segments; the section's outline numbering (outlineShapeIDRef="2") is
//                           an emptied one while numbering 1 still has ^1. — headings carry their
//                           number as text, so Hangul draws it once
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

const HERE = dirname(fileURLToPath(import.meta.url))

// ---------------------------------------------------------------- zip (store mimetype, deflate the rest)
export function zip(files) {
  const chunks = []
  const central = []
  let offset = 0
  const dosTime = 0
  const dosDate = (2026 - 1980) << 9 | 12 << 5 | 8
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8')
    const store = name === 'mimetype'
    const body = store ? data : deflateRawSync(data, { level: 9 })
    const nameBuf = Buffer.from(name, 'utf8')
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(store ? 0 : 8, 8)
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    chunks.push(local, nameBuf, body)
    const cen = Buffer.alloc(46)
    cen.writeUInt32LE(0x02014b50, 0)
    cen.writeUInt16LE(20, 4)
    cen.writeUInt16LE(20, 6)
    cen.writeUInt16LE(0x0800, 8)
    cen.writeUInt16LE(store ? 0 : 8, 10)
    cen.writeUInt16LE(dosTime, 12)
    cen.writeUInt16LE(dosDate, 14)
    cen.writeUInt32LE(crc, 16)
    cen.writeUInt32LE(body.length, 20)
    cen.writeUInt32LE(data.length, 24)
    cen.writeUInt16LE(nameBuf.length, 28)
    cen.writeUInt32LE(offset, 42)
    central.push(cen, nameBuf)
    offset += 30 + nameBuf.length + body.length
  }
  const cenSize = central.reduce((n, b) => n + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cenSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, ...central, end])
}

// ---------------------------------------------------------------- package parts
export const NS =
  'xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf/"'
export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>'
export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const container = `${XML}<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/></ocf:rootfiles></ocf:container>`
export const hpf = `${XML}<opf:package ${NS} version="" unique-identifier="" id=""><opf:metadata><opf:title>공개 조작 벤치마크 분석 보고서</opf:title><opf:language>ko</opf:language></opf:metadata><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/><opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/></opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`
export const version = `${XML}<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="1" os="1" xmlVersion="1.4" application="gen_owpml" appVersion="1"/>`

const font = (id, face) => `<hh:font id="${id}" face="${face}" type="TTF" isEmbedded="0"/>`
const fontfaces = ['HANGUL', 'LATIN', 'HANJA', 'JAPANESE', 'OTHER', 'SYMBOL', 'USER']
  .map((lang) => `<hh:fontface lang="${lang}" fontCnt="2">${font(0, '함초롬바탕')}${font(1, '함초롬돋움')}</hh:fontface>`)
  .join('')
const charPr = (id, height, { bold = false, face = 0 } = {}) =>
  `<hh:charPr id="${id}" height="${height}" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1"><hh:fontRef hangul="${face}" latin="${face}" hanja="${face}" japanese="${face}" other="${face}" symbol="${face}" user="${face}"/><hh:ratio hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/><hh:spacing hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/><hh:relSz hangul="100" latin="100" hanja="100" japanese="100" other="100" symbol="100" user="100"/><hh:offset hangul="0" latin="0" hanja="0" japanese="0" other="0" symbol="0" user="0"/>${bold ? '<hh:bold/>' : ''}<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>`
const paraPr = (id, { align = 'JUSTIFY', heading = 'NONE', level = 0, tab = 0, prev = 0, next = 0, line = 160 } = {}) =>
  `<hh:paraPr id="${id}" tabPrIDRef="${tab}" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0"><hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="${heading}" idRef="${heading === 'NONE' ? 0 : 1}" level="${level}"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="BREAK_WORD" widowOrphan="0" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar"><hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="${prev}" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/></hp:case><hp:default><hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="${prev * 2}" unit="HWPUNIT"/><hc:next value="${next * 2}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/></hp:default></hp:switch><hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`
const border = (id, type) => {
  const side = (n) => `<hh:${n} type="${type}" width="0.12 mm" color="#000000"/>`
  return `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${side('leftBorder')}${side('rightBorder')}${side('topBorder')}${side('bottomBorder')}<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/></hh:borderFill>`
}
const shadedBorder = (id) => border(id, 'SOLID').replace('</hh:borderFill>', '<hc:fillBrush><hc:winBrush faceColor="#E7ECF5" hatchColor="#999999" alpha="0"/></hc:fillBrush></hh:borderFill>')
const paraHead = (level, text, fmt = 'DIGIT') =>
  `<hh:paraHead start="1" level="${level}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="${fmt}" charPrIDRef="4294967295" checkable="0">${text}</hh:paraHead>`
const numbering1 = `<hh:numbering id="1" start="0">${paraHead(1, '^1.')}${paraHead(2, '^1.^2', 'DIGIT')}${paraHead(3, '^3)')}</hh:numbering>`
const numbering2 = `<hh:numbering id="2" start="0">${[1, 2, 3, 4, 5, 6, 7].map((l) => `<hh:paraHead start="1" level="${l}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0"/>`).join('')}</hh:numbering>`

export function header({ outline2 }) {
  return `${XML}<hh:head ${NS} version="1.4" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList><hh:fontfaces itemCnt="7">${fontfaces}</hh:fontfaces><hh:borderFills itemCnt="3">${border(1, 'NONE')}${border(2, 'SOLID')}${shadedBorder(3)}</hh:borderFills><hh:charProperties itemCnt="4">${charPr(0, 1000)}${charPr(1, 1600, { bold: true, face: 1 })}${charPr(2, 1300, { bold: true, face: 1 })}${charPr(3, 2000, { bold: true, face: 1 })}</hh:charProperties><hh:tabProperties itemCnt="3"><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/><hh:tabPr id="1" autoTabLeft="0" autoTabRight="1"/><hh:tabPr id="2" autoTabLeft="0" autoTabRight="0"><hp:switch><hp:case hp:required-namespace="http://www.hancom.co.kr/hwpml/2016/HwpUnitChar"><hh:tabItem pos="42520" type="RIGHT" leader="DOT" unit="HWPUNIT"/></hp:case><hp:default><hh:tabItem pos="85040" type="RIGHT" leader="DOT"/></hp:default></hp:switch></hh:tabPr></hh:tabProperties><hh:numberings itemCnt="${outline2 ? 2 : 1}">${numbering1}${outline2 ? numbering2 : ''}</hh:numberings><hh:paraProperties itemCnt="6">${paraPr(0)}${paraPr(1, { heading: 'OUTLINE', level: 0, prev: 1200, next: 600, align: 'LEFT' })}${paraPr(2, { heading: 'OUTLINE', level: 1, prev: 600, next: 300, align: 'LEFT' })}${paraPr(3, { tab: 2, align: 'LEFT' })}${paraPr(4, { align: 'CENTER' })}${paraPr(5, { align: 'LEFT', line: 130 })}</hh:paraProperties><hh:styles itemCnt="1"><hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/></hh:styles></hh:refList><hh:compatibleDocument targetProgram="HWP201X"/></hh:head>`
}

// ---------------------------------------------------------------- body
const TEXT_W = 42520 // 210 mm - 2 x 30 mm
const BODY_H = 84188 - 5668 - 4252 - 4252 - 4252
const COVER = [['버전', '0.01'], ['작성일', '2026년 12월 8일'], ['작성자', '담당자 A, 담당자 B'], ['작성 기관', 'AI 에이전트 전문 기업']]
const TOC = [['1. 개요', '2'], ['2. 공개 조작 벤치마크 분석', '2'], ['3. 평가 방법', '3'], ['4. 데이터셋', '3'], ['4.1 데이터셋 구성', '4'], ['5. 결론', '5']]
const BENCH = [
  ['벤치마크', '과제 구성', '평가 지표', '제조 조건 반영'],
  ['RLBench', '100개 과제로 구성되며 시뮬레이션 기반의 다양한 조작 과제와 시연 데이터를 함께 제공한다', '성공률', '낮음'],
  ['ManiSkill', '물리 시뮬레이션 기반의 조립·삽입 과제', '성공률, 소요 시간', '중간'],
  ['FurnitureBench', '실제 가구 조립 과제 8종, 장기 과제와 정밀 삽입을 포함한다', '완료 단계 수', '높음']
]
const BODY = '공개된 로봇 조작 벤치마크를 과제 구성, 평가 지표, 제조 현장 조건의 반영 정도에 따라 비교하고 본 과제의 데이터셋 설계에 필요한 시사점을 정리한다.'

function makeBody(v) {
  let id = 1000
  let y = 0
  const seg = (h = 1000) => {
    if (v.segs === 'none') return ''
    if (v.segs === 'placeholder') return '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="1000" textheight="1000" baseline="850" spacing="600" horzpos="0" horzsize="42520" flags="393216"/></hp:linesegarray>'
    // naive: one segment, the next paragraph 1600 lower whatever this one holds
    const out = `<hp:linesegarray><hp:lineseg textpos="0" vertpos="${y}" vertsize="${h}" textheight="${h}" baseline="${Math.round(h * 0.85)}" spacing="600" horzpos="0" horzsize="${TEXT_W}" flags="393216"/></hp:linesegarray>`
    y += 1600
    if (y > BODY_H - 1000) y = 0
    return out
  }
  const cellSeg = () =>
    v.segs === 'none' ? '' : '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="1000" textheight="1000" baseline="850" spacing="600" horzpos="0" horzsize="20000" flags="393216"/></hp:linesegarray>'
  const p = (inner, { ps = 0, cs = 0, pageBreak = false, segH } = {}) =>
    `<hp:p id="${id++}" paraPrIDRef="${ps}" styleIDRef="0" pageBreak="${pageBreak ? 1 : 0}" columnBreak="0" merged="0"><hp:run charPrIDRef="${cs}">${inner}</hp:run>${seg(segH)}</hp:p>`
  const t = (s) => `<hp:t>${esc(s)}</hp:t>`
  const cell = (r, c, text, { w, span = 1, header = false, bf = 2, cs = 0, ps = 0 } = {}) =>
    `<hp:tc name="" header="${header ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${header ? 3 : bf}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0"><hp:p id="${id++}" paraPrIDRef="${ps}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${cs}">${t(text)}</hp:run>${cellSeg()}</hp:p></hp:subList><hp:cellAddr colAddr="${c}" rowAddr="${r}"/><hp:cellSpan colSpan="${span}" rowSpan="1"/><hp:cellSz width="${w}" height="282"/><hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>`
  const table = (rows, widths, { inline = true, header = false, caption = null, outMargin = 0, rowAddr = (r) => r, repeat = false } = {}) => {
    const total = widths.reduce((a, b) => a + b, 0)
    const trs = rows
      .map((row, r) => `<hp:tr>${row.map((text, c) => cell(rowAddr(r), c, text, { w: widths[c], header: header && r === 0, cs: header && r === 0 ? 0 : 0, ps: header && r === 0 ? 4 : 5 })).join('')}</hp:tr>`)
      .join('')
    const cap = caption
      ? `<hp:caption side="TOP" fullSz="0" width="${total}" gap="850" lastWidth="${total}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="${total}" textHeight="0" hasTextRef="0" hasNumRef="0"><hp:p id="${id++}" paraPrIDRef="4" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0">${t(caption)}</hp:run>${cellSeg()}</hp:p></hp:subList></hp:caption>`
      : ''
    return `<hp:tbl id="${id++}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="${repeat ? 1 : 0}" rowCnt="${rows.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="2" noAdjust="0"><hp:sz width="${total}" widthRelTo="ABSOLUTE" height="${rows.length * 282}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="${inline ? 1 : 0}" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="${outMargin}" right="${outMargin}" top="${outMargin}" bottom="${outMargin}"/>${cap}<hp:inMargin left="510" right="510" top="141" bottom="141"/>${trs}</hp:tbl>`
  }
  const secPr = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="${v.outline2 ? 2 : 1}" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/><hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/><hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY"><hp:margin header="4252" footer="4252" gutter="0" left="8504" right="8504" top="5668" bottom="4252"/></hp:pagePr></hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>`
  const out = []
  out.push(p(secPr + t('공개 조작 벤치마크 분석 보고서'), { ps: 4, cs: 3, segH: 2000 }))
  const coverRows = v.staleRows ? [COVER[0], COVER[1], COVER[2], COVER[3]] : COVER
  // A template row copied three times: every copy keeps rowAddr="1".
  const rowAddr = v.staleRows ? (r) => Math.min(r, 1) : (r) => r
  out.push(p(table(coverRows, [12000, 30520], { rowAddr }), { segH: 1000 }))
  out.push(p(t('')))
  out.push(p(t('목차'), { cs: 2 }))
  for (const [title, page] of TOC) {
    const w = v.segs === 'naive' ? 20000 : 0 // stale width copied from a template entry
    out.push(p(`<hp:t>${esc(title)}<hp:tab width="${w}" leader="3" type="2"/>${esc(page)}</hp:t>`, { ps: 3 }))
  }
  out.push(p(t('1. 개요'), { ps: 1, cs: 1, pageBreak: true, segH: 1600 }))
  out.push(p(t('본 문서는 공개 조작 벤치마크를 정리한다. ' + BODY)))
  out.push(p(t('2. 공개 조작 벤치마크 분석'), { ps: 1, cs: 1, segH: 1600 }))
  out.push(p(t(BODY)))
  out.push(p(t('<표 1> 공개 조작 벤치마크 비교'), { ps: 4 }))
  out.push(p(table(BENCH, [8000, 16520, 9000, 9000], { header: true })))
  out.push(p(t('표 다음 문단: ' + BODY)))
  out.push(p(t('평가 방법'), { ps: 1, cs: 1, segH: 1600 }))
  out.push(p(t('표 사이의 문단이다. ' + BODY)))
  out.push(p(table([['항목', '값', '비고'], ['성공률', '82%', '10회 평균']], [14000, 14000, 14520], { header: true })))
  out.push(p(t('두 표 사이의 문단. 아래 표는 글자처럼 취급하지 않고 위아래 배치에 바깥 여백 1 mm를 둔다.')))
  out.push(p(table([['구분', '내용'], ['환경', '시뮬레이션']], [12000, 30520], { inline: false, outMargin: 283, caption: '<표 2> 바깥 여백이 있는 표' })))
  out.push(p(t('표 다음 문단.')))
  out.push(p(t('4. 데이터셋'), { ps: 1, cs: 1, segH: 1600 }))
  out.push(p(t('4.1 데이터셋 구성'), { ps: 2, cs: 2, segH: 1300 }))
  out.push(p(t('<표 3> 수집 데이터 목록 (여러 쪽에 걸친 표, 제목 행 반복)'), { ps: 4 }))
  const rows = [['번호', '과제', '설명']]
  for (let i = 1; i <= 45; i++) rows.push([String(i), `과제 ${i}`, i % 3 === 0 ? '부품을 집어 지그에 삽입한 뒤 체결 상태를 확인한다' : '집기와 놓기'])
  out.push(p(table(rows, [6000, 12000, 24520], { inline: false, header: true, repeat: true })))
  out.push(p(t('긴 표 다음 문단.')))
  out.push(p(t('결론'), { ps: 1, cs: 1, segH: 1600 }))
  out.push(p(t(BODY)))
  return `${XML}<hs:sec ${NS}>${out.join('')}</hs:sec>`
}

const VARIANTS = [
  ['owpml-noseg', { segs: 'none' }],
  ['owpml-placeholder', { segs: 'placeholder' }],
  ['owpml-naive', { segs: 'naive' }],
  ['owpml-stale-rows', { segs: 'naive', staleRows: true }],
  ['owpml-outline2', { segs: 'none', outline2: true }]
]
// Run only as a script (gen_anchored.mjs imports the helpers above).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) for (const [name, v] of VARIANTS) {
  const bytes = zip([
    ['mimetype', 'application/hwp+zip'],
    ['version.xml', version],
    ['META-INF/container.xml', container],
    ['Contents/content.hpf', hpf],
    ['Contents/header.xml', header(v)],
    ['Contents/section0.xml', makeBody(v)]
  ])
  writeFileSync(join(HERE, `${name}.hwpx`), bytes)
  console.log(`${name}.hwpx ${bytes.length} bytes`)
}
