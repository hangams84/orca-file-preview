// Writes plugin/editor/renderers/orcad/fixtures.ts: a small synthetic OrCAD Capture design (.dsn)
// built from scratch with the `cfb` package (devDependency) for orcad.test.ts. Every name in it is
// generic (DEMO, SCHEMATIC1, PAGE1, R1, U1); it is not OrCAD output and holds no real design data.
// (The cfb package always adds its own 4-byte "\x01Sh33tJ5" stream, which then appears in the file structure list.)
//
//   node tools/orcad/make-fixtures.mjs
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import CFB from 'cfb'

const enc = (s) => Buffer.from(s, 'latin1')
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const zero = (n) => Buffer.alloc(n)
/** Capture string: uint16 length, bytes, NUL. */
const ls = (s) => Buffer.concat([u16(enc(s).length), enc(s), zero(1)])
const cat = (...p) => Buffer.concat(p)
const date = 1700000000 // 2023-11-14

function library() {
  const intro = Buffer.alloc(32, 0x20)
  enc('OrCAD Windows Design').copy(intro)
  intro[20] = 0
  return cat(
    intro, u16(3), u16(2), u32(date), u32(date + 3600), zero(4),
    u16(2), zero(60), // one font record
    u16(24), zero(48), zero(8),
    ...Array.from({ length: 8 }, (_, i) => ls(i === 0 ? 'Value' : '')),
    zero(156), // page settings
    u32(4), ls('Value'), ls('10k'), ls('DEMO'), ls('Part Reference'),
    u16(1), ls('RES'), ls('RES_0'),
    zero(4), u16(0), u16(0), ls('SCHEMATIC1')
  )
}

function directory(items) {
  return cat(u32(date), u16(items.length), ...items.map(([name, kind]) => cat(ls(name), u16(kind), zero(14), u16(472), u16(0), zero(2))))
}

const page = (name, size, body) => cat(zero(9), ls(name), ls(size), zero(40), ...body)

const files = {
  Library: library(),
  'Views Directory': directory([['SCHEMATIC1', 9]]),
  'Packages Directory': directory([['RES_0', 31], ['U/DEMO', 31]]),
  'Parts Directory': directory([['RES_0.Normal', 24]]),
  'Cells Directory': directory([['RES_0', 6]]),
  'Symbols Directory': directory([['GND', 33], ['TitleBlock0', 64]]),
  'Views/SCHEMATIC1/Schematic': cat(zero(12), ls('SCHEMATIC1'), zero(4), u16(2), ls('PAGE2'), ls('PAGE1'), zero(6)),
  'Views/SCHEMATIC1/Pages/PAGE1': page('PAGE1', 'A', [ls('NET_A'), zero(7), ls('RES_0.Normal'), zero(20), ls('R1'), zero(14), ls('RES'), zero(5), ls('U.Normal'), zero(9), ls('U1'), zero(3), ls('GND'), zero(8)]),
  'Views/SCHEMATIC1/Pages/PAGE2': page('PAGE2', 'B', [ls('RES_0.Normal'), zero(3), ls('R2'), zero(8)]),
  'Packages/RES_0': cat(zero(6), ls('RES_0'), ls('RES_0.Normal'), ls('1'), ls('2'), zero(11), ls('RES_0'), ls(''), ls('R'), ls(''), ls('DEMO_0603'), u16(1), zero(7), ls('RES_0'), ls(''), u16(2), ls('1'), zero(1), ls('2'), zero(1)),
  'Packages/U\u0002DEMO': cat(zero(6), ls('U/DEMO'), ls('U/DEMO.Normal'), zero(4)),
  'Symbols/GND': cat(zero(4), ls('GND'), zero(4)),
  Cache: cat(zero(4), ls('RES_0.Normal'), zero(3), ls('DEMO.OLB'), zero(4)),
  DsnStream: cat(ls('DEMO'), zero(8))
}

const doc = CFB.utils.cfb_new()
for (const [path, data] of Object.entries(files)) CFB.utils.cfb_add(doc, '/' + path, data)
const bytes = Buffer.from(CFB.write(doc, { type: 'buffer' }))
const b64 = bytes.toString('base64')
const lines = b64.match(/.{1,120}/g).map((l) => `  '${l}'`).join(' +\n')
const out = `/** Test fixture: a tiny synthetic OrCAD Capture design (.dsn) written from scratch by
 *  tools/orcad/make-fixtures.mjs (generic names: SCHEMATIC1, PAGE1, PAGE2, R1, R2, U1, RES_0). It is
 *  not OrCAD output. Used by orcad.test.ts only. */

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export const DEMO_DSN = b64(
${lines}
)
`
writeFileSync(fileURLToPath(new URL('../../plugin/editor/renderers/orcad/fixtures.ts', import.meta.url)), out)
console.log('fixtures.ts:', bytes.length, 'bytes')
