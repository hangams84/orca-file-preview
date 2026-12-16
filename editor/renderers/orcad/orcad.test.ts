import { assert, test } from 'orca/testing'
import { formatOf, isAllegro, otherStrings, readBoard, readHeader, readStrings, unitName } from './allegro.ts'
import { compareRefs, displayName, lenString, readCapture, readDirectory, readLibraryStream, readPackage, readPage, scanStrings, CaptureError } from './capture.ts'
import { DEMO_DSN } from './fixtures.ts'
import { baseName, parseSx, readProject, OpjError } from './opj.ts'
import { decodeBytes } from './strings.ts'

// ------------------------------------------------------------------------------- byte builders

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
const le16 = (n: number) => Uint8Array.of(n & 0xff, (n >> 8) & 0xff)
const le32 = (n: number) => Uint8Array.of(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff)
const zero = (n: number) => new Uint8Array(n)
/** Capture string: uint16 length, bytes, NUL. */
const ls = (s: string) => cat(le16(enc(s).length), enc(s), zero(1))

// ------------------------------------------------------------------------------------- .opj

const PROJECT = `(ExpressProject "DEMO"
  (ProjectVersion "19981106")
  (ProjectType "Analog or A/D Mixed Mode")
  (Folder "Design Resources"
    (Folder "Library"
      (File ".\\lib\\demo.olb"
        (Type "Schematic Library")))
    (File ".\\demo.dsn"
      (Type "Schematic Design"))
    (ANNOTATE_Scope "0")
    ("Create Allegro Netlist" "TRUE"))
  (Folder "Outputs"
    (File ".\\allegro\\pstxnet.dat"
      (Type "Report")
      (DisplayName "pstxnet.dat")))
  (Folder "PSpice Resources"
    (Folder "Simulation Profiles"
      (File.PSpice.{00000000-0000-0000-0000-000000000000}
         ".\\demo-pspicefiles\\schematic1\\tran.sim"
        (DisplayName "SCHEMATIC1-tran")
        (Type "PSpice Profile"))))
  (PartMRUSelector
    (R
      (FullPartName "R.Normal")
      (LibraryName ".\\lib\\demo.olb")
      (DeviceIndex "0")))
  (GlobalState
    (Doc
      (Type "COrSchematicDoc")
      (Path ".\\demo.dsn")
      (Schematic "SCHEMATIC1")
      (Page "PAGE1"))))
`

test('opj: S-expressions keep Windows backslashes and bare atoms', () => {
  const [root] = parseSx('(A "C:\\x\\y" b (c "d e"))')
  assert.equal(root.items[0], 'A')
  assert.equal(root.items[1], 'C:\\x\\y')
  assert.equal(root.items[2], 'b')
  assert.throws(() => parseSx('(A (b)'))
  assert.throws(() => parseSx('(A "open)'))
  assert.throws(() => parseSx(')'))
})

test('opj: project tree, file types, settings, recent parts and open pages', () => {
  const p = readProject(PROJECT)
  assert.equal(p.name, 'DEMO')
  assert.equal(p.version, '19981106')
  assert.equal(p.type, 'Analog or A/D Mixed Mode')
  assert.equal(p.fileCount, 4)
  const res = p.root.folders.find((f) => f.name === 'Design Resources')!
  assert.equal(res.files[0].path, '.\\demo.dsn')
  assert.equal(res.files[0].type, 'Schematic Design')
  assert.equal(res.folders[0].files[0].type, 'Schematic Library')
  assert.deepEqual(res.settings, [
    ['ANNOTATE_Scope', '0'],
    ['Create Allegro Netlist', 'TRUE']
  ])
  const sim = p.root.folders.find((f) => f.name === 'PSpice Resources')!.folders[0].files[0]
  assert.equal(sim.type, 'PSpice Profile')
  assert.equal(sim.displayName, 'SCHEMATIC1-tran')
  assert.ok(sim.tag?.startsWith('File.PSpice'))
  assert.equal(p.root.folders.find((f) => f.name === 'Outputs')!.files[0].displayName, 'pstxnet.dat')
  assert.deepEqual(p.recentParts, [{ name: 'R', part: 'R.Normal', library: '.\\lib\\demo.olb' }])
  assert.equal(p.openDocs[0].schematic, 'SCHEMATIC1')
  assert.equal(p.openDocs[0].page, 'PAGE1')
  assert.equal(baseName('C:\\a\\b\\demo.dsn'), 'demo.dsn')
})

test('opj: refuses text without an ExpressProject form', () => {
  let caught: unknown = null
  try {
    readProject('(kicad_pcb (version 1))')
  } catch (e) {
    caught = e
  }
  assert.ok(caught instanceof OpjError)
})

// ---------------------------------------------------------------------------------- Capture

test('capture: length-prefixed strings and the string scanner', () => {
  const b = cat(zero(3), ls('R1'), zero(2), ls('"'), ls('10k'), Uint8Array.of(5, 0, 0x41, 0x42))
  assert.equal(lenString(b, 3)?.text, 'R1')
  assert.equal(lenString(b, 0)?.text, '') // an empty string is valid
  assert.equal(lenString(b, 4), null)
  // punctuation-only strings are noise; a truncated string at the end is ignored
  assert.deepEqual(scanStrings(b), ['R1', '10k'])
  assert.equal(displayName('U\u0002SO'), 'U/SO')
  assert.ok(compareRefs('C2', 'C10') < 0)
})

test('capture: directory stream items', () => {
  const item = (name: string, kind: number) => cat(ls(name), le16(kind), zero(14), le16(472), le16(0), zero(2))
  const d = readDirectory('Packages Directory', cat(le32(1700000000), le16(2), item('RES_0', 31), item('CAP_0', 31)))
  assert.ok(d.complete)
  assert.deepEqual(
    d.items.map((i) => [i.name, i.kind, i.version]),
    [
      ['RES_0', 31, 472],
      ['CAP_0', 31, 472]
    ]
  )
  assert.equal(d.modified?.getUTCFullYear(), 2023)
  // a count larger than the data: what was there is kept, the list is marked incomplete
  const cut = readDirectory('x', cat(le32(0), le16(3), item('A', 6)))
  assert.equal(cut.items.length, 1)
  assert.ok(!cut.complete)
})

test('capture: Library stream with a 16-bit string count, aliases', () => {
  const intro = new Uint8Array(32).fill(0x20)
  intro.set(enc('OrCAD Windows Library'))
  intro[21] = 0
  const lib = cat(
    intro,
    le16(2),
    le16(0),
    le32(1000000000),
    le32(1000003600),
    zero(4),
    le16(1),
    le16(24),
    zero(48),
    zero(8),
    ...Array.from({ length: 8 }, () => ls('')),
    zero(156),
    le16(2),
    ls('Part Reference'),
    ls('Value'),
    le16(1),
    ls('R_ALT'),
    ls('R')
  )
  const h = readLibraryStream(lib)
  assert.equal(h.kind, 'library')
  assert.equal(h.version, '2.0')
  assert.ok(h.complete)
  assert.deepEqual(h.strings, ['Part Reference', 'Value'])
  assert.deepEqual(h.aliases, [['R_ALT', 'R']])
  // a damaged tail keeps the header
  const cut = readLibraryStream(lib.subarray(0, 60))
  assert.equal(cut.version, '2.0')
  assert.ok(!cut.complete)
  assert.throws(() => readLibraryStream(enc('Something else'.padEnd(64, ' '))))
})

test('capture: placed parts on a page and the package record', () => {
  const page = readPage('p', 'PAGE1', cat(zero(4), ls('PAGE1'), ls('A'), zero(9), ls('C.Normal'), zero(5), ls('C1'), zero(3), ls('VCC'), ls('U.Convert'), ls('U2')))
  assert.equal(page.pageSize, 'A')
  assert.deepEqual(page.parts, [
    { reference: 'C1', part: 'C' },
    { reference: 'U2', part: 'U' }
  ])
  const pkg = readPackage('x', 'CAP_0', cat(ls('CAP_0'), ls('CAP_0.Normal'), zero(3), ls('CAP_0'), ls(''), ls('C'), ls(''), ls('DEMO_0402'), le16(1), zero(5), ls(''), le16(2), ls('1'), zero(1), ls('2'), zero(1)))
  assert.equal(pkg.refPrefix, 'C')
  assert.equal(pkg.pcbFootprint, 'DEMO_0402')
  assert.equal(pkg.devices, 1)
  assert.deepEqual(pkg.pins, ['1', '2'])
  // no record: text only
  const bare = readPackage('x', 'CAP_0', cat(ls('CAP_0'), ls('X')))
  assert.equal(bare.devices, undefined)
})

test('capture: synthetic design end to end (CFB fixture)', () => {
  const f = readCapture(DEMO_DSN)
  assert.equal(f.kind, 'design')
  assert.equal(f.header?.rootSchematic, 'SCHEMATIC1')
  assert.deepEqual(f.header?.strings, ['Value', '10k', 'DEMO', 'Part Reference'])
  assert.equal(f.schematics.length, 1)
  // page order comes from the Schematic stream, not the alphabet
  assert.deepEqual(
    f.schematics[0].pages.map((p) => p.name),
    ['PAGE2', 'PAGE1']
  )
  const p1 = f.schematics[0].pages[1]
  assert.deepEqual(
    p1.parts.map((p) => `${p.reference}=${p.part}`),
    ['R1=RES_0', 'U1=U']
  )
  assert.ok(p1.strings.includes('GND'))
  const res = f.packages.find((p) => p.name === 'RES_0')!
  assert.equal(res.pcbFootprint, 'DEMO_0603')
  assert.deepEqual(res.pins, ['1', '2'])
  // `/` is stored as 0x02 in stream names
  assert.ok(f.packages.some((p) => p.name === 'U/DEMO'))
  assert.deepEqual(f.cache.parts, ['RES_0'])
  assert.deepEqual(f.cache.libraries, ['DEMO.OLB'])
  assert.equal(f.directories.find((d) => d.name === 'Symbols Directory')?.items.length, 2)
  assert.ok(f.streams.some((s) => s.path === 'Views/SCHEMATIC1/Pages/PAGE1'))
  assert.ok(!f.truncated)
})

test('capture: non-CFB and truncated input fail cleanly', () => {
  let caught: unknown = null
  try {
    readCapture(enc('(pcb demo (parser))'))
  } catch (e) {
    caught = e
  }
  assert.ok(caught instanceof CaptureError && caught.code === 'not-cfb')
  // a truncated compound file must not hang; it either reads partially or throws
  for (const n of [512, 1024, 2048, 4096]) {
    try {
      readCapture(DEMO_DSN.subarray(0, n))
    } catch (e) {
      assert.ok(e instanceof Error)
    }
  }
})

// ---------------------------------------------------------------------------------- Allegro

interface Obj {
  bytes: Uint8Array
}

/** A minimal synthetic Allegro board in the 17.2 layout (or 16.6 with `v16`): header, string
 *  table, and the objects this reader follows. Keys are small numbers; names are generic. */
function board(v16 = false): Uint8Array {
  const strings: [number, string][] = [
    [101, 'GND'],
    [102, 'NET_A'],
    [103, 'PAD_DEMO'],
    [104, 'DEMO_0603'],
    [105, 'R1'],
    [106, 'R2'],
    [107, 'RES_DEMO'],
    [108, 'TOP']
  ]
  const objs: Obj[] = []
  const obj = (...words: (number | [number, number, number, number])[]) => {
    // first entry: type and three bytes
    const parts = words.map((w) => (Array.isArray(w) ? Uint8Array.of(...w) : le32(w)))
    objs.push({ bytes: cat(...parts) })
  }
  // nets 0x1B: key 1 → 2
  obj([0x1b, 0, 0, 0], 1, 2, 101, 0, ...(v16 ? [] : [0]), 0, 0, 0, 0, 0, 0, 0, 0, 0)
  obj([0x1b, 0, 0, 0], 2, 0x99, 102, 0, ...(v16 ? [] : [0]), 0, 0, 0, 0, 0, 0, 0, 0, 0)
  // padstack 0x1C
  obj([0x1c, 0, 0, 0], 10, 0x9a, 103, 0, 0, 0)
  // device 0x06
  obj([0x06, 0, 0, 0], 20, 0x9b, 107, 0, 0, 0, 0, 0)
  // footprint definition 0x2B: key, name, unknown, 4 coords, next, first instance
  obj([0x2b, 0, 0, 0], 30, 104, 0, 0, 0, 0, 0, 0x9c, 40, 0, 0, 0, 0, 0, 0, 0)
  // instances 0x2D (second on the bottom) and their 0x07 records
  const inst = (key: number, next: number, bottom: boolean, ref: number, x: number, y: number, rot: number) => {
    if (v16) obj([0x2d, 0, bottom ? 1 : 0, 0], key, next, ref, 0, 0, rot, x, y, 0, 0, 0, 0, 0, 0, 0)
    else obj([0x2d, 0, bottom ? 1 : 0, 0], key, next, 30, 0, 0, 0, rot, x, y, ref, 0, 0, 0, 0, 0, 0, 0)
  }
  inst(40, 41, false, 50, 1000, 2000, 90000)
  inst(41, 30, true, 51, -500, 0, 0)
  const ref = (key: number, s: number) => (v16 ? obj([0x07, 0, 0, 0], key, 0, 0, 0, s, 0, 0, 0, 0) : obj([0x07, 0, 0, 0], key, 0, 0, 0, 0, 0, s, 0, 0, 0, 0))
  ref(50, 105)
  ref(51, 106)

  const head = new Uint8Array(0x1200)
  const dv = new DataView(head.buffer)
  dv.setUint32(0, v16 ? 0x00131503 : 0x00140400, true)
  dv.setUint32(4, 3, true)
  dv.setUint32(8, 1, true)
  dv.setUint32(12, 3, true)
  dv.setUint32(16, 9, true)
  dv.setUint32(20, objs.length, true)
  const ll = (i: number, head: number, tail: number) => {
    dv.setUint32(0x3c + i * 8, tail, true)
    dv.setUint32(0x3c + i * 8 + 4, head, true)
  }
  ll(1, 20, 0x9b)
  ll(5, 1, 0x99)
  ll(6, 10, 0x9a)
  ll(9, 30, 0x9c)
  head.set(enc('allv17-2 01/01/'), 0xf8)
  head[0x180] = 3 // mm
  dv.setUint32(0x194, strings.length, true)
  dv.setUint32(0x26c, 1000, true)
  const table = cat(
    ...strings.map(([id, s]) => {
      const body = cat(le32(id), enc(s), zero(1))
      return cat(body, zero((4 - (body.length % 4)) % 4))
    })
  )
  return cat(head, table, ...objs.map((o) => o.bytes), zero(32))
}

test('allegro: format generations from the magic', () => {
  assert.equal(formatOf(0x00140400)?.release, '17.2')
  assert.equal(formatOf(0x00131503)?.release, '16.6')
  assert.equal(formatOf(0x00150200)?.layout, 'v181')
  assert.equal(formatOf(0x00160100)?.release, '19.0')
  assert.equal(formatOf(0x00100003)?.layout, 'pre16')
  assert.ok(formatOf(0x00141f00)?.guessed)
  assert.equal(formatOf(0x04034b50), null) // a ZIP header
  assert.equal(unitName(3), 'mm')
})

test('allegro: header, string table, nets, padstacks and placements (17.2 layout)', () => {
  const b = board()
  assert.ok(isAllegro(b))
  const h = readHeader(b)
  assert.equal(h.release, '17.2')
  assert.equal(h.role, 1)
  assert.equal(h.units, 3)
  assert.equal(h.divisor, 1000)
  assert.equal(h.versionText, 'allv17-2 01/01/')
  const st = readStrings(b, h.stringCount)
  assert.ok(st.complete)
  assert.equal(st.strings.get(104), 'DEMO_0603')
  const brd = readBoard(b)
  assert.deepEqual(brd.nets, ['GND', 'NET_A'])
  assert.deepEqual(brd.padstacks, ['PAD_DEMO'])
  assert.deepEqual(brd.devices, ['RES_DEMO'])
  assert.deepEqual(brd.footprints, [{ name: 'DEMO_0603', count: 2 }])
  assert.deepEqual(brd.listsBroken, [])
  assert.deepEqual(brd.placements, [
    { reference: 'R1', footprint: 'DEMO_0603', rotation: 90, x: 1, y: 2, bottom: false },
    { reference: 'R2', footprint: 'DEMO_0603', rotation: 0, x: -0.5, y: 0, bottom: true }
  ])
  assert.deepEqual(otherStrings(brd), ['TOP'])
})

test('allegro: 16.x object layout', () => {
  const brd = readBoard(board(true))
  assert.equal(brd.header.release, '16.6')
  assert.deepEqual(
    brd.placements.map((p) => [p.reference, p.x, p.y, p.rotation, p.bottom]),
    [
      ['R1', 1, 2, 90, false],
      ['R2', -0.5, 0, 0, true]
    ]
  )
  assert.deepEqual(brd.nets, ['GND', 'NET_A'])
})

test('allegro: other formats and damaged boards', () => {
  assert.ok(!isAllegro(enc('<?xml version="1.0"?><eagle version="9"></eagle>'.padEnd(1024, ' '))))
  assert.ok(!isAllegro(enc('PCBNEW-BOARD Version 1'.padEnd(1024, ' '))))
  // truncated in the string table: header still read, strings flagged incomplete
  const b = board()
  const cut = readBoard(b.subarray(0, 0x1200 + 20))
  assert.ok(!cut.stringsComplete)
  assert.equal(cut.nets.length, 0)
  // a broken list pointer stops the walk instead of looping
  const loop = board()
  new DataView(loop.buffer).setUint32(0x3c + 5 * 8, 0x12345678, true) // a tail no object has
  const r = readBoard(loop)
  assert.deepEqual(r.nets, ['GND', 'NET_A'])
  assert.deepEqual(r.listsBroken, ['nets'])
  // the header's data end past the end of the file marks it truncated
  const short = board()
  new DataView(short.buffer).setUint32(0x18c, short.length + 1000, true)
  assert.ok(readBoard(short).truncated)
  assert.ok(!readBoard(board()).truncated)
  // pre-16 databases: only the header
  const old = new Uint8Array(0x400)
  old.set(le32(0x00100003))
  old.set(enc('Allegro PCB Design 00000000'), 0xf8)
  assert.ok(isAllegro(old))
  assert.equal(readBoard(old).header.layout, 'pre16')
})

test('strings: code pages', () => {
  assert.equal(decodeBytes(enc('ABC')), 'ABC')
  assert.equal(decodeBytes(Uint8Array.of(0xc3, 0xa9)), 'é')
  assert.equal(decodeBytes(Uint8Array.of(0xb0, 0xa1)), '가')
  assert.equal(decodeBytes(Uint8Array.of(0xb5)), 'µ')
})
