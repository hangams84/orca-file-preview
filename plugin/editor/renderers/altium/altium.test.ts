import { assert, test } from 'orca/testing'
import { detectKind } from '../altium.ts'
import { ASCII_SCHDOC, DEMO_INTLIB, DEMO_PCBDOC, POWER_SCHDOC } from './fixtures.ts'
import { readIntLib, readParamRecords, unpack } from './intlib.ts'
import { boardOutline, layerInfo, readPcb, v7Layer } from './pcb.ts'
import { drawOrder, drawPcb, pcbCss, pcbSvg } from './pcbdraw.ts'
import { parseHarness, parseProject, parseStructure, textKind } from './project.ts'
import { AltiumError, color, mils, overlineRuns, parseProps, readSchStream, readTextRecords } from './records.ts'
import { bom, buildNets, drawSheet, readSchematic, resolveRef, sheetSize, sheetSymbols } from './sch.ts'
import { drawSymbol, readSchLib, storageName } from './schlib.ts'

const tr = (_ko: string, en: string) => en
const paint = (c: string) => c
const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff)
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
const le32 = (n: number) => Uint8Array.of(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff)
const rec = (s: string, kind = 0) => {
  const b = cat(enc(s), Uint8Array.of(0))
  return cat(le32(b.length | (kind << 24)), b)
}

// ------------------------------------------------------------------------------------- records

test('property lists: Windows-1252 values, upper-case keys, %UTF8% copies win', () => {
  const utf8 = new TextEncoder().encode('저항')
  const p = parseProps(cat(enc('|RECORD=41|Name=Comment|TEXT=?? \xb5F|%UTF8%TEXT='), utf8, Uint8Array.of(0)))
  assert.equal(p.get('RECORD'), '41')
  assert.equal(p.get('NAME'), 'Comment')
  assert.equal(p.get('TEXT'), '저항')
  assert.equal(parseProps(enc('|TEXT=4.7 \xb5F')).get('TEXT'), '4.7 µF')
})

test('schematic streams: header, records, binary records and truncation', () => {
  const pin = cat(Uint8Array.of(2, 0, 0, 0, 0), Uint8Array.of(1, 0, 0, 0, 0, 0, 0), Uint8Array.of(0), Uint8Array.of(1, 4, 0x18), Uint8Array.of(20, 0, 10, 0, 246, 255), le32(0), Uint8Array.of(2), enc('IN'), Uint8Array.of(1), enc('3'), Uint8Array.of(0))
  const s = cat(rec('|HEADER=Protel for Windows - Schematic Capture Binary File Version 5.0'), rec('|RECORD=1|LIBREFERENCE=X'), cat(le32(pin.length | (1 << 24)), pin))
  const r = readSchStream(s)
  assert.equal(r.header?.get('HEADER')?.startsWith('Protel'), true)
  assert.equal(r.records.length, 2)
  assert.equal(r.records[1].type, 2)
  assert.equal(r.records[1].props.get('NAME'), 'IN')
  assert.equal(r.records[1].props.get('DESIGNATOR'), '3')
  assert.equal(r.records[1].props.get('LOCATION.Y'), '-10')
  assert.equal(r.records[1].props.get('PINLENGTH'), '20')
  assert.equal(r.truncated, false)
  const cut = readSchStream(s.subarray(0, s.length - 5))
  assert.equal(cut.truncated, true)
  assert.equal(cut.records.length, 1)
  // zero padding (a damaged compound file) ends the stream
  assert.equal(readSchStream(cat(s, new Uint8Array(64))).truncated, true)
})

test('value helpers: colours, units, overlines', () => {
  assert.equal(color(255), '#ff0000')
  assert.equal(color(0x800000), '#000080')
  assert.equal(mils('25.4mm'), 1000)
  assert.equal(mils('12.5mil'), 12.5)
  assert.deepEqual(overlineRuns('R\\S\\T\\'), [{ text: 'RST', over: true }])
  assert.deepEqual(overlineRuns('EN'), [{ text: 'EN', over: false }])
  assert.equal(readTextRecords(cat(le32(8), enc('|NAME=A|'), le32(8), enc('|NAME=B|'))).map((p) => p.get('NAME')).join(), 'A,B')
  assert.equal(resolveRef('=Value', (n) => (n === 'Value' ? '10k' : undefined)), '10k')
})

// ------------------------------------------------------------------------------------ schematics

test('binary schematic: components, models, nets and the drawing', () => {
  const m = readSchematic(POWER_SCHDOC)
  assert.equal(m.ascii, false)
  assert.equal(m.truncated, false)
  assert.equal(sheetSize(m.sheet).name, 'A4')
  const d = drawSheet(m, { tr, paint })
  const des = d.components.map((c) => c.shown).sort()
  assert.deepEqual(des, ['C1', 'C2', 'R1', 'U1'])
  const u1 = d.components.find((c) => c.shown === 'U1')!
  assert.equal(u1.comment, 'LDO 3V3') // "=Value" resolved
  assert.equal(u1.footprint, 'SOT23-5')
  assert.equal(u1.pins.length, 5)
  assert.ok(d.svg.includes('<text'))
  assert.equal(d.skipped.size, 0)
  const { nets } = buildNets(m, d.components)
  const names = nets.map((n) => n.name)
  for (const n of ['GND', 'VIN', 'VOUT', 'PGOOD']) assert.ok(names.includes(n), n)
  const gnd = nets.find((n) => n.name === 'GND')!
  assert.ok(gnd.pins.some((p) => p.comp === 'U1' && p.pin === '2'))
  const rows = bom(d.components)
  assert.equal(rows.find((r) => r.comment === '10uF')?.footprint, 'C0805')
})

test('ASCII schematic: the same records from text, Korean labels', () => {
  assert.equal(detectKind(ASCII_SCHDOC, 'schdoc'), 'text')
  const text = new TextDecoder().decode(ASCII_SCHDOC)
  assert.equal(textKind(text), 'schematic')
  const m = readSchematic(ASCII_SCHDOC)
  assert.equal(m.ascii, true)
  const d = drawSheet(m, { tr, paint })
  assert.deepEqual(d.components.map((c) => c.shown).sort(), ['C10', 'R10'])
  assert.ok(m.records.some((r) => r.props.get('TEXT') === '필터_출력'))
  assert.ok(sheetParamsTitle(m).includes('RC'))
})
const sheetParamsTitle = (m: ReturnType<typeof readSchematic>) => m.records.find((r) => r.type === 41 && r.props.get('NAME') === 'Title')?.props.get('TEXT') ?? ''

test('damaged schematics end in Altium errors', () => {
  assert.throws(() => readSchematic(enc('hello')), (e) => e instanceof AltiumError && e.code === 'not-altium')
  assert.throws(() => readSchematic(POWER_SCHDOC.subarray(0, 600)), (e) => e instanceof AltiumError)
  const cut = readSchematic(cat(enc('|HEADER=Protel for Windows - Schematic Capture Ascii File Version 5.0\r\n'), enc('|RECORD=31|SHEETSTYLE=1\r\n')))
  assert.equal(sheetSize(cut.sheet).name, 'A3')
  assert.equal(sheetSymbols(cut).length, 0)
})

// --------------------------------------------------------------------------------- libraries

test('integrated library: embedded schematic and PCB libraries, parameters', () => {
  assert.equal(detectKind(DEMO_INTLIB, 'intlib'), 'intlib')
  const lib = readIntLib(DEMO_INTLIB)
  assert.equal(lib.symbols.length, 6)
  assert.equal(lib.footprints.length, 8)
  const op = lib.symbols.find((s) => s.name === 'Dual OpAmp')!
  assert.equal(op.info.parts, 2)
  assert.equal(op.info.displayModes, 2)
  assert.equal(op.info.footprint, 'SOIC-8')
  assert.equal(op.info.params.find(([k]) => k === '공급 전압')?.[1], '±15 V')
  // part B in the alternate display mode draws other primitives than part A normal
  const a = drawSymbol(op, 1, 0, tr, paint)
  const b = drawSymbol(op, 2, 1, tr, paint)
  assert.notEqual(a.svg, b.svg)
  assert.ok(a.hits.some((h) => h.kind === 'pin'))
  const sensor = lib.symbols.find((s) => s.name === 'Sensor IC')!
  assert.equal(sensor.description, '온도 센서 (I2C)')
  assert.equal(sensor.info.pins.find((p) => p.designator === '11')?.hidden, true)
  assert.equal(lib.params.find((p) => p.get('Library Reference') === 'Resistor')?.get('Footprint'), 'R0603')
  assert.equal(lib.footprints.find((f) => f.name === 'QFN-11')?.pads.length, 12)
  assert.ok(lib.footprints.some((f) => f.name === '테스트_패드'))
})

test('schematic library read on its own, storage names', () => {
  const inner = readIntLib(DEMO_INTLIB)
  assert.ok(inner.parts.some((p) => p.kind === 'SchLib' && !p.error))
  assert.equal(storageName('A/B'), 'A_B')
  assert.equal(storageName('x'.repeat(40)).length, 31)
  assert.throws(() => readSchLib(enc('not a library')), (e) => e instanceof AltiumError)
  assert.deepEqual(readParamRecords(cat(le32(13), enc('A=1|Footprint'))).length, 1)
  assert.equal(unpack(Uint8Array.of(1, 2, 3)).length, 3)
})

// ---------------------------------------------------------------------------------------- PCB

test('board: layers, primitives, components, nets, outline', () => {
  assert.equal(detectKind(DEMO_PCBDOC, 'pcbdoc'), 'pcb')
  const m = readPcb(DEMO_PCBDOC)
  assert.equal(m.library, false)
  assert.equal(m.version, 'PCB 5.0 Binary File')
  const copper = m.layers.filter((l) => l.kind === 'copper').map((l) => l.name)
  assert.deepEqual(copper, ['Top Layer', 'Inner 1 (GND)', 'Inner 2 (PWR)', 'Bottom Layer'])
  assert.equal(m.components.length, 7)
  const u2 = m.components.find((c) => c.designator === 'U2')!
  assert.equal(u2.comment, '온도 센서') // wide string
  assert.equal(u2.pattern, 'QFN-11')
  assert.ok(m.nets.includes('VCC_3V3'))
  assert.ok(m.pads.some((p) => p.shape[0] === 9 && p.radius[0] > 0), 'rounded rectangle pads')
  assert.ok(m.pads.some((p) => p.hole > 0))
  assert.ok(m.vias.length >= 7)
  assert.ok(m.regions.some((r) => r.cutout))
  assert.ok(m.regions.some((r) => !r.cutout && r.layer === 32 && r.outline.length === 4))
  assert.ok(m.outline.length > 6, 'arc vertex expanded')
  assert.equal(m.classes[0]?.name, 'Power')
  const d = drawPcb(m, { components: m.components, nets: m.nets, outline: m.outline, tr })
  assert.ok(d.hits.some((h) => h.kind === 'component'))
  assert.ok(d.hits.some((h) => h.kind === 'pad' && h.net != null && h.net >= 0))
  const svg = pcbSvg(d, drawOrder(m.layers, false))
  assert.ok(svg.includes('al-L1') && svg.includes('al-L32'))
  const css = pcbCss('dark', m.layers, new Set(['33']), m.nets.indexOf('GND'))
  assert.match(css, /al-L33[^{]*\{[^}]*display:\s*none/)
  // flipped: bottom copper drawn after top copper
  const order = drawOrder(m.layers, true)
  assert.ok(order.indexOf(32) > order.indexOf(1))
})

test('board helpers and a damaged board', () => {
  assert.equal(layerInfo(57).name, 'Mechanical 1')
  assert.equal(layerInfo(74).kind, 'multi')
  assert.equal(v7Layer('MID3'), 4)
  assert.equal(v7Layer('MECHANICAL13'), 69)
  const o = boardOutline(new Map([['VX0', '0mil'], ['VY0', '0mil'], ['VX1', '100mil'], ['VY1', '0mil'], ['VX2', '100mil'], ['VY2', '100mil']]))
  assert.equal(o.length, 3)
  assert.throws(() => readPcb(DEMO_PCBDOC.subarray(0, 1536)), (e) => e instanceof AltiumError)
  assert.throws(() => readPcb(enc('|RECORD=Board|')), (e) => e instanceof AltiumError && e.code === 'unsupported')
})

// ------------------------------------------------------------------------------------- projects

const PROJECT = [
  '\uFEFF[Design]',
  'Version=1.0',
  'HierarchyMode=0',
  '[Document1]',
  'DocumentPath=Top.SchDoc',
  '[Document2]',
  'DocumentPath=Board.PcbDoc',
  '[Document3]',
  'DocumentPath=Lib\\Parts.SchLib',
  '[GeneratedDocument1]',
  'DocumentPath=Out\\Board.pdf',
  '[Parameter1]',
  'Name=Revision',
  'Value=B',
  '[ProjectVariant1]',
  'Description=Lite',
  'AllowFabrication=0',
  'Variation1=Designator=R1|UniqueId=\\X|Kind=1|AlternatePart=',
  'ParamVariation1=ParameterName=Value|VariantValue=4.7k',
  'ParamDesignator1=R2',
  '[OutputGroup1]',
  'Name=Fabrication',
  'OutputType1=Gerber',
  'OutputName1=Gerber Files',
  'OutputDocumentPath1=Board.PcbDoc'
].join('\r\n')

test('project: documents by kind, parameters, variants, outputs', () => {
  assert.equal(textKind(PROJECT), 'project')
  const p = parseProject(PROJECT)
  assert.equal(p.kind, 'project')
  assert.deepEqual(
    p.documents.map((d) => `${d.kind}${d.generated ? '*' : ''}`),
    ['schematic', 'pcb', 'library', 'output*']
  )
  assert.deepEqual(p.parameters, [['Revision', 'B']])
  assert.equal(p.variants[0].name, 'Lite')
  assert.deepEqual(p.variants[0].variations[0], { designator: 'R1', kind: 'Not fitted', alternate: '' })
  assert.deepEqual(p.variants[0].params[0], { designator: 'R2', name: 'Value', value: '4.7k' })
  assert.equal(p.outputGroups[0].outputs[0].type, 'Gerber')
})

test('output jobs, structure caches and harness definitions', () => {
  assert.equal(textKind('[OutputJobFile]\r\nVersion=1.0\r\n[OutputGroup1]\r\nOutputType1=Gerber'), 'outjob')
  const s = parseStructure('Record=TopLevelDocument|FileName=Top.SchDoc\r\nRecord=SheetSymbol|SourceDocument=Top.SchDoc|Designator=U_A|FileName=A.SchDoc\r\n')
  assert.deepEqual(s.top, ['Top.SchDoc'])
  assert.deepEqual(s.links, [{ parent: 'Top.SchDoc', child: 'A.SchDoc', designator: 'U_A' }])
  assert.deepEqual(parseHarness('I2C=SCL,SDA\r\nPower=VIN, GND\r\n'), [
    { name: 'I2C', entries: ['SCL', 'SDA'] },
    { name: 'Power', entries: ['VIN', 'GND'] }
  ])
  assert.equal(textKind('* SPICE\nR1 1 0 1k\n'), null)
})
