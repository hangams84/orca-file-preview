// Writes samples/altium/: synthetic Altium Designer files built from scratch (no Altium output, no real
// design data; every name is generic) for the Altium preview (plugin/editor/renderers/altium.ts):
//   Demo.PrjPcb with Top.SchDoc → Power.SchDoc, Sensor.SchDoc (sheet symbols), Demo.PcbDoc (4 layers),
//   Demo.OutJob, Demo.PrjPcbStructure, Demo.Harness; Demo-Ascii.SchDoc (ASCII save format), Demo.SchDot
//   (sheet template), Demo.SchLib (multi-part, two display modes, binary pins), Demo.PcbLib, Demo.IntLib,
//   and broken/truncated files. Korean text is stored the way Altium does (a `%UTF8%` copy of the key).
// It also writes plugin/editor/renderers/altium/fixtures.ts (some of the same files, base64) for the unit tests.
// Compound files are written with the `cfb` package (devDependency, Apache-2.0); it adds its own
// "\x01Sh33tJ5" stream, which the preview ignores.
//
//   node tools/make-altium-samples.mjs
import CFB from 'cfb'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'samples', 'altium')
mkdirSync(OUT, { recursive: true })

// ---------------------------------------------------------------------------------------------- bytes
const cat = (...p) => Buffer.concat(p.map((x) => (Buffer.isBuffer(x) ? x : Buffer.from(x))))
const u8 = (n) => Buffer.from([n & 255])
const u16 = (n) => {
  const b = Buffer.alloc(2)
  b.writeUInt16LE(n & 0xffff)
  return b
}
const i16 = (n) => {
  const b = Buffer.alloc(2)
  b.writeInt16LE(n)
  return b
}
const u32 = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n >>> 0)
  return b
}
const i32 = (n) => {
  const b = Buffer.alloc(4)
  b.writeInt32LE(Math.round(n))
  return b
}
const f64 = (n) => {
  const b = Buffer.alloc(8)
  b.writeDoubleLE(n)
  return b
}
const latin = (s) => Buffer.from(s.replace(/[^\x00-\xff]/g, '?'), 'latin1')
const pstr = (s) => cat(u8(latin(s).length), latin(s))
const utf16 = (s) => Buffer.from(s, 'utf16le')

/** `|K=V|K=V` with a `%UTF8%K` copy for text outside Windows-1252 (written as '?' in the plain key). */
function propBytes(obj, { nul = true } = {}) {
  const parts = []
  for (const [k, v0] of Object.entries(obj)) {
    if (v0 == null) continue
    const v = String(v0)
    parts.push(latin(`|${k}=${v}`))
    if (/[^\x00-\xff]/.test(v)) parts.push(latin(`|%UTF8%${k}=`), Buffer.from(v, 'utf8'))
  }
  if (nul) parts.push(Buffer.from([0]))
  return cat(...parts)
}
/** Schematic record: 32-bit word (24-bit length, kind 0) + NUL-terminated property list. */
const schRec = (obj) => {
  const b = propBytes(obj)
  return cat(u32(b.length), b)
}
/** Binary record (kind 1), used by library pins and the image storage. */
const binRec = (b) => cat(u32(b.length | (1 << 24)), b)
/** PCB text record: 32-bit length + property list. */
const textRec = (obj) => {
  const b = propBytes(obj)
  return cat(u32(b.length), b)
}
const zlib = (b) => deflateSync(b)

function cfb(files) {
  const doc = CFB.utils.cfb_new()
  for (const [path, data] of Object.entries(files)) CFB.utils.cfb_add(doc, '/' + path, Buffer.from(data))
  return Buffer.from(CFB.write(doc, { type: 'buffer' }))
}

// ------------------------------------------------------------------------------------- a tiny PNG
function crc32(b) {
  let c = ~0
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}
function png(w, h, pixel) {
  const raw = []
  for (let y = 0; y < h; y++) {
    raw.push(0)
    for (let x = 0; x < w; x++) raw.push(...pixel(x, y))
  }
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'latin1')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(cat(t, data)))
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    return cat(len, t, data, crc)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return cat(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0)))
}
const LOGO = png(32, 16, (x, y) => ((x >> 2) + (y >> 2)) % 2 ? [40, 120, 200] : [240, 200, 60])

// --------------------------------------------------------------------------------------- schematics
const FONTS = { FONTIDCOUNT: 3, SIZE1: 10, FONTNAME1: 'Times New Roman', SIZE2: 12, FONTNAME2: 'Arial', BOLD2: 'T', SIZE3: 8, FONTNAME3: 'Arial', ITALIC3: 'T', SYSTEMFONT: 1 }

class Sheet {
  constructor() {
    this.recs = []
  }
  add(obj) {
    this.recs.push(obj)
    return this.recs.length - 1
  }
  sheet(extra = {}) {
    return this.add({ RECORD: 31, ...FONTS, USEMBCS: 'T', ISBOC: 'T', HOTSPOTGRIDON: 'T', HOTSPOTGRIDSIZE: 4, SHEETSTYLE: 0, BORDERON: 'T', TITLEBLOCKON: 'T', SHEETNUMBERSPACESIZE: 4, AREACOLOR: 16317695, SNAPGRIDON: 'T', SNAPGRIDSIZE: 10, VISIBLEGRIDON: 'T', VISIBLEGRIDSIZE: 10, DISPLAY_UNIT: 4, ...extra })
  }
  param(name, text, extra = {}) {
    return this.add({ RECORD: 41, NAME: name, TEXT: text, ISHIDDEN: 'T', ...extra })
  }
  wire(...pts) {
    const o = { RECORD: 27, OWNERPARTID: -1, LINEWIDTH: 1, COLOR: 8388608, LOCATIONCOUNT: pts.length }
    pts.forEach(([x, y], i) => Object.assign(o, { [`X${i + 1}`]: x, [`Y${i + 1}`]: y }))
    return this.add(o)
  }
  bus(...pts) {
    const o = { RECORD: 26, OWNERPARTID: -1, LINEWIDTH: 2, COLOR: 8388608, LOCATIONCOUNT: pts.length }
    pts.forEach(([x, y], i) => Object.assign(o, { [`X${i + 1}`]: x, [`Y${i + 1}`]: y }))
    return this.add(o)
  }
  junction(x, y) {
    return this.add({ RECORD: 29, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y, COLOR: 128 })
  }
  label(x, y, text, extra = {}) {
    return this.add({ RECORD: 25, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y, COLOR: 128, FONTID: 1, TEXT: text, ...extra })
  }
  power(x, y, text, style, orientation, extra = {}) {
    return this.add({ RECORD: 17, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y, COLOR: 128, STYLE: style, ORIENTATION: orientation, SHOWNETNAME: 'T', TEXT: text, FONTID: 1, ...extra })
  }
  port(x, y, name, iotype, style, width = 60, extra = {}) {
    return this.add({ RECORD: 18, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y, NAME: name, IOTYPE: iotype, STYLE: style, WIDTH: width, HEIGHT: 10, ALIGNMENT: 1, COLOR: 128, AREACOLOR: 8454143, TEXTCOLOR: 128, FONTID: 1, ...extra })
  }
  text(x, y, text, extra = {}) {
    return this.add({ RECORD: 4, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y, COLOR: 8388608, FONTID: 1, TEXT: text, ...extra })
  }
  /** A two-pin passive (R/C): body rectangle between the pins, pins pointing left and right. */
  passive(des, comment, libRef, footprint, x, y, { vertical = false, params = {}, description = '' } = {}) {
    const c = this.add({ RECORD: 1, LIBREFERENCE: libRef, COMPONENTDESCRIPTION: description, PARTCOUNT: 2, DISPLAYMODECOUNT: 1, CURRENTPARTID: 1, 'LOCATION.X': x, 'LOCATION.Y': y, ORIENTATION: vertical ? 1 : 0, SOURCELIBRARYNAME: 'Demo.SchLib', COLOR: 128, AREACOLOR: 11599871, DESIGNITEMID: libRef, UNIQUEID: uid(des) })
    if (vertical) {
      this.add({ RECORD: 14, OWNERINDEX: c, OWNERPARTID: 1, 'LOCATION.X': x - 4, 'LOCATION.Y': y + 10, 'CORNER.X': x + 4, 'CORNER.Y': y + 30, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 })
      this.pin(c, x, y + 10, 10, 3, '1', '1', 4, { hideName: true })
      this.pin(c, x, y + 30, 10, 1, '2', '2', 4, { hideName: true })
      this.add({ RECORD: 34, OWNERINDEX: c, OWNERPARTID: -1, 'LOCATION.X': x + 8, 'LOCATION.Y': y + 24, COLOR: 8388608, FONTID: 1, TEXT: des, NAME: 'Designator' })
      this.add({ RECORD: 41, OWNERINDEX: c, OWNERPARTID: -1, 'LOCATION.X': x + 8, 'LOCATION.Y': y + 14, COLOR: 8388608, FONTID: 1, TEXT: comment, NAME: 'Comment' })
    } else {
      this.add({ RECORD: 14, OWNERINDEX: c, OWNERPARTID: 1, 'LOCATION.X': x + 10, 'LOCATION.Y': y - 4, 'CORNER.X': x + 30, 'CORNER.Y': y + 4, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 })
      this.pin(c, x + 10, y, 10, 2, '1', '1', 4, { hideName: true })
      this.pin(c, x + 30, y, 10, 0, '2', '2', 4, { hideName: true })
      this.add({ RECORD: 34, OWNERINDEX: c, OWNERPARTID: -1, 'LOCATION.X': x + 12, 'LOCATION.Y': y + 8, COLOR: 8388608, FONTID: 1, TEXT: des, NAME: 'Designator' })
      this.add({ RECORD: 41, OWNERINDEX: c, OWNERPARTID: -1, 'LOCATION.X': x + 12, 'LOCATION.Y': y - 14, COLOR: 8388608, FONTID: 1, TEXT: comment, NAME: 'Comment' })
    }
    for (const [k, v] of Object.entries(params)) this.add({ RECORD: 41, OWNERINDEX: c, OWNERPARTID: -1, NAME: k, TEXT: v, ISHIDDEN: 'T', 'LOCATION.X': x, 'LOCATION.Y': y })
    this.models(c, footprint)
    return c
  }
  pin(owner, x, y, len, orient, des, name, electrical, { part = 1, hideName = false, hidden = false, dot = false, clock = false, mode = 0 } = {}) {
    return this.add({
      RECORD: 2,
      OWNERINDEX: owner,
      OWNERPARTID: part,
      OWNERPARTDISPLAYMODE: mode || undefined,
      'LOCATION.X': x,
      'LOCATION.Y': y,
      PINLENGTH: len,
      PINCONGLOMERATE: (orient & 3) | (hidden ? 4 : 0) | (hideName ? 0 : 8) | 16,
      ELECTRICAL: electrical,
      SYMBOL_OUTEREDGE: dot ? 1 : undefined,
      SYMBOL_INNEREDGE: clock ? 3 : undefined,
      NAME: name,
      DESIGNATOR: des,
      COLOR: 0
    })
  }
  models(c, footprint) {
    if (!footprint) return
    const list = this.add({ RECORD: 44, OWNERINDEX: c })
    this.add({ RECORD: 45, OWNERINDEX: list, MODELNAME: footprint, MODELTYPE: 'PCBLIB', DATAFILECOUNT: 1, MODELDATAFILEENTITY0: footprint, MODELDATAFILEKIND0: 'PCBLib', ISCURRENT: 'T', DESCRIPTION: 'Footprint' })
  }
  /** FileHeader stream (binary save format). */
  binary(weightExtra = {}) {
    return cat(schRec({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0', WEIGHT: this.recs.length, ...weightExtra }), ...this.recs.map(schRec))
  }
  ascii() {
    const line = (o) =>
      Object.entries(o)
        .filter(([, v]) => v != null)
        .map(([k, v]) => {
          const s = String(v)
          return /[^\x00-\x7f]/.test(s) ? `|${k}=${s.replace(/[^\x00-\x7f]/g, '?')}|%UTF8%${k}=${s}` : `|${k}=${s}`
        })
        .join('')
    return Buffer.from([line({ HEADER: 'Protel for Windows - Schematic Capture Ascii File Version 5.0', WEIGHT: this.recs.length }), ...this.recs.map(line)].join('\r\n') + '\r\n', 'utf8')
  }
}
let uidN = 0
const uid = () => `DEMO${String(++uidN).padStart(4, '0')}`

function titleParams(s, title, number) {
  s.param('Title', title)
  s.param('DocumentNumber', number)
  s.param('Revision', 'B')
  s.param('CompanyName', 'Demo Workshop')
  s.param('DrawnBy', 'Designer')
  s.param('Date', '2026-01-15')
  s.param('SheetNumber', number.split('-').pop())
  s.param('SheetTotal', '3')
}

/** Storage stream with embedded images: header record, then 0xD0, file name, size, zlib data. */
function imageStorage(images) {
  return cat(
    schRec({ HEADER: 'Icon storage', WEIGHT: images.length }),
    ...images.map(([name, data]) => {
      const z = zlib(data)
      return binRec(cat(u8(0xd0), pstr(name), u32(z.length), z))
    })
  )
}

// ---- Top.SchDoc: two sheet symbols, wires between their entries, a connector and a frame
function topSheet() {
  const s = new Sheet()
  s.sheet()
  titleParams(s, 'Demo Board – Top', 'DB-001')
  const sym = (x, y, w, h, name, file, entries) => {
    const r = s.add({ RECORD: 15, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y, XSIZE: w, YSIZE: h, COLOR: 128, AREACOLOR: 8454016, ISSOLID: 'T', LINEWIDTH: 1, UNIQUEID: uid() })
    s.add({ RECORD: 32, OWNERINDEX: r, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y + 4, COLOR: 8388608, FONTID: 1, TEXT: name })
    s.add({ RECORD: 33, OWNERINDEX: r, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y - h - 10, COLOR: 8388608, FONTID: 1, TEXT: file })
    for (const [side, dist, n, io] of entries) s.add({ RECORD: 16, OWNERINDEX: r, OWNERPARTID: -1, SIDE: side, DISTANCEFROMTOP: dist, NAME: n, IOTYPE: io, STYLE: io === 1 ? 2 : io === 2 ? 1 : 3, COLOR: 128, AREACOLOR: 8454143, TEXTCOLOR: 128, ARROWKIND: 'Block & Triangle' })
    return r
  }
  sym(200, 600, 160, 160, 'U_Power', 'Power.SchDoc', [
    [0, 4, 'VIN', 1],
    [1, 4, 'VOUT', 2],
    [1, 12, 'PGOOD', 2]
  ])
  sym(600, 600, 180, 200, 'U_Sensor', 'Sensor.SchDoc', [
    [0, 4, 'VDD', 1],
    [0, 12, 'RESET', 1],
    [1, 6, 'SDA', 3],
    [1, 10, 'SCL', 1],
    [1, 16, 'D[0..3]', 3]
  ])
  // VIN from the input connector J1
  const j = s.add({ RECORD: 1, LIBREFERENCE: 'Header 2', COMPONENTDESCRIPTION: 'Input connector, 2 pins', PARTCOUNT: 2, DISPLAYMODECOUNT: 1, CURRENTPARTID: 1, 'LOCATION.X': 80, 'LOCATION.Y': 560, SOURCELIBRARYNAME: 'Demo.SchLib', UNIQUEID: uid() })
  s.add({ RECORD: 14, OWNERINDEX: j, OWNERPARTID: 1, 'LOCATION.X': 80, 'LOCATION.Y': 530, 'CORNER.X': 100, 'CORNER.Y': 570, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T' })
  s.pin(j, 100, 560, 20, 0, '1', 'VIN', 7, { hideName: true })
  s.pin(j, 100, 540, 20, 0, '2', 'GND', 7, { hideName: true })
  s.add({ RECORD: 34, OWNERINDEX: j, OWNERPARTID: -1, 'LOCATION.X': 80, 'LOCATION.Y': 575, FONTID: 1, TEXT: 'J1', NAME: 'Designator', COLOR: 8388608 })
  s.add({ RECORD: 41, OWNERINDEX: j, OWNERPARTID: -1, 'LOCATION.X': 80, 'LOCATION.Y': 515, FONTID: 1, TEXT: 'Header 2', NAME: 'Comment', COLOR: 8388608 })
  s.models(j, 'HDR-2P')
  s.wire([120, 560], [200, 560])
  s.wire([120, 540], [140, 540], [140, 500])
  s.power(140, 500, 'GND', 4, 3)
  s.wire([360, 560], [600, 560])
  s.label(470, 560, 'VCC_3V3')
  s.junction(460, 560)
  s.wire([460, 560], [460, 640])
  s.power(460, 640, 'VCC_3V3', 2, 1)
  s.wire([360, 480], [600, 480])
  s.label(380, 480, 'PGOOD')
  // I2C and data bus to the outside
  s.wire([780, 540], [880, 540])
  s.port(880, 540, 'SDA', 3, 3)
  s.wire([780, 500], [880, 500])
  s.port(880, 500, 'SCL', 2, 2)
  s.bus([780, 440], [900, 440])
  s.label(820, 440, 'D[0..3]')
  // an off-sheet connector and a no-ERC marker
  s.power(140, 420, 'SPARE', 0, 2, { ISCROSSSHEETCONNECTOR: 'T', SHOWNETNAME: 'T' })
  s.wire([140, 420], [200, 420])
  s.add({ RECORD: 22, OWNERPARTID: -1, 'LOCATION.X': 200, 'LOCATION.Y': 420, COLOR: 255, ISACTIVE: 'T', SYMBOL: 1 })
  // a note frame with wrapped text and an embedded logo
  s.add({ RECORD: 28, OWNERPARTID: -1, 'LOCATION.X': 60, 'LOCATION.Y': 120, 'CORNER.X': 400, 'CORNER.Y': 220, COLOR: 0, AREACOLOR: 13434879, ISSOLID: 'T', SHOWBORDER: 'T', FONTID: 3, WORDWRAP: 'T', ALIGNMENT: 1, TEXTMARGIN: 5, TEXT: 'Notes:~11. Sub-sheets: power supply and sensor.~12. Open the project folder to follow a sheet symbol.~13. Bus D[0..3] carries the sensor data lines.' })
  s.add({ RECORD: 30, OWNERPARTID: -1, 'LOCATION.X': 440, 'LOCATION.Y': 120, 'CORNER.X': 520, 'CORNER.Y': 160, FILENAME: 'C:\\Demo\\logo.png', EMBEDIMAGE: 'T', KEEPASPECT: 'T' })
  s.text(440, 180, 'Demo Board', { FONTID: 2 })
  return cfb({ FileHeader: s.binary(), Storage: imageStorage([['C:\\Demo\\logo.png', LOGO]]), Additional: schRec({ HEADER: 'Protel for Windows - Schematic Capture Binary File Version 5.0' }) })
}

// ---- Power.SchDoc: regulator with capacitors, ports, power ports
function regulator(s, des, x, y) {
  const u = s.add({ RECORD: 1, LIBREFERENCE: 'LDO Regulator', COMPONENTDESCRIPTION: 'Low-dropout regulator, 3.3 V', PARTCOUNT: 2, DISPLAYMODECOUNT: 1, CURRENTPARTID: 1, 'LOCATION.X': x, 'LOCATION.Y': y, SOURCELIBRARYNAME: 'Demo.SchLib', UNIQUEID: uid() })
  s.add({ RECORD: 14, OWNERINDEX: u, OWNERPARTID: 1, 'LOCATION.X': x, 'LOCATION.Y': y - 40, 'CORNER.X': x + 60, 'CORNER.Y': y + 10, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 })
  s.pin(u, x, y, 20, 2, '1', 'IN', 4)
  s.pin(u, x, y - 20, 20, 2, '3', 'EN', 0)
  s.pin(u, x + 30, y - 40, 20, 3, '2', 'GND', 7)
  s.pin(u, x + 60, y, 20, 0, '5', 'OUT', 7)
  s.pin(u, x + 60, y - 20, 20, 0, '4', 'P\\G\\O\\O\\D\\', 6, { dot: true })
  s.add({ RECORD: 34, OWNERINDEX: u, OWNERPARTID: -1, 'LOCATION.X': x, 'LOCATION.Y': y + 14, FONTID: 1, TEXT: des, NAME: 'Designator', COLOR: 8388608 })
  s.add({ RECORD: 41, OWNERINDEX: u, OWNERPARTID: -1, 'LOCATION.X': x + 30, 'LOCATION.Y': y + 14, FONTID: 1, TEXT: '=Value', NAME: 'Comment', COLOR: 8388608 })
  s.add({ RECORD: 41, OWNERINDEX: u, OWNERPARTID: -1, NAME: 'Value', TEXT: 'LDO 3V3', ISHIDDEN: 'T', 'LOCATION.X': x, 'LOCATION.Y': y })
  s.add({ RECORD: 41, OWNERINDEX: u, OWNERPARTID: -1, NAME: 'Manufacturer Part', TEXT: 'GEN-LDO-33', ISHIDDEN: 'T', 'LOCATION.X': x, 'LOCATION.Y': y })
  s.models(u, 'SOT23-5')
  return u
}
function powerSheet() {
  const s = new Sheet()
  s.sheet()
  titleParams(s, 'Demo Board – Power', 'DB-002')
  s.port(100, 500, 'VIN', 1, 2)
  s.wire([160, 500], [300, 500])
  s.junction(220, 500)
  s.passive('C1', '10uF', 'Capacitor', 'C0805', 220, 440, { vertical: true, description: 'Ceramic capacitor', params: { Voltage: '25V' } })
  s.wire([220, 480], [220, 500])
  s.wire([220, 440], [220, 420])
  s.power(220, 420, 'GND', 4, 3)
  regulator(s, 'U1', 320, 500)
  s.wire([300, 480], [280, 480], [280, 500])
  s.junction(280, 500)
  s.wire([350, 440], [350, 420])
  s.power(350, 420, 'GND', 4, 3)
  s.wire([400, 500], [540, 500])
  s.junction(480, 500)
  s.passive('C2', '22uF', 'Capacitor', 'C0805', 480, 440, { vertical: true, description: 'Ceramic capacitor', params: { Voltage: '10V' } })
  s.wire([480, 480], [480, 500])
  s.wire([480, 440], [480, 420])
  s.power(480, 420, 'GND', 4, 3)
  s.port(540, 500, 'VOUT', 2, 1)
  s.wire([400, 480], [440, 480], [440, 380])
  s.passive('R1', '100k', 'Resistor', 'R0603', 440, 340, { vertical: true, description: 'Resistor', params: { Tolerance: '1%' } })
  s.wire([440, 340], [440, 320])
  s.power(440, 320, 'VCC_3V3', 2, 3)
  s.wire([440, 380], [540, 380])
  s.port(540, 380, 'PGOOD', 2, 1)
  return cfb({ FileHeader: s.binary() })
}

// ---- Sensor.SchDoc: a multi-part op-amp, Korean text, a bus with entries, an alternate display mode
function sensorSheet() {
  const s = new Sheet()
  s.sheet({ SHEETSTYLE: 1 })
  titleParams(s, '데모 보드 – 센서', 'DB-003')
  s.port(80, 700, 'VDD', 1, 2)
  s.wire([140, 700], [260, 700])
  s.label(160, 700, 'VCC_3V3')
  // sensor IC
  const x = 260
  const y = 700
  const u = s.add({ RECORD: 1, LIBREFERENCE: 'Sensor IC', COMPONENTDESCRIPTION: '온도 센서 (I2C)', PARTCOUNT: 2, DISPLAYMODECOUNT: 1, CURRENTPARTID: 1, 'LOCATION.X': x, 'LOCATION.Y': y, SOURCELIBRARYNAME: 'Demo.SchLib', UNIQUEID: uid() })
  s.add({ RECORD: 14, OWNERINDEX: u, OWNERPARTID: 1, 'LOCATION.X': x + 20, 'LOCATION.Y': y - 100, 'CORNER.X': x + 120, 'CORNER.Y': y + 10, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 })
  const pins = [
    ['1', 'VDD', 7, 0],
    ['2', 'GND', 7, -20],
    ['3', 'R\\S\\T\\', 0, -40],
    ['4', 'ALERT', 6, -60]
  ]
  for (const [d, n, e, dy] of pins) s.pin(u, x + 20, y + dy, 20, 2, d, n, e, { dot: d === '3' })
  const rp = [
    ['5', 'SDA', 1, 0],
    ['6', 'SCL', 0, -20, true],
    ['7', 'D0', 2, -40],
    ['8', 'D1', 2, -50],
    ['9', 'D2', 2, -60],
    ['10', 'D3', 2, -70]
  ]
  for (const [d, n, e, dy, clk] of rp) s.pin(u, x + 120, y + dy, 20, 0, d, n, e, { clock: !!clk })
  s.pin(u, x + 70, y - 100, 20, 3, '11', 'NC', 4, { hidden: true })
  s.add({ RECORD: 34, OWNERINDEX: u, OWNERPARTID: -1, 'LOCATION.X': x + 20, 'LOCATION.Y': y + 14, FONTID: 1, TEXT: 'U2', NAME: 'Designator', COLOR: 8388608 })
  s.add({ RECORD: 41, OWNERINDEX: u, OWNERPARTID: -1, 'LOCATION.X': x + 70, 'LOCATION.Y': y + 14, FONTID: 1, TEXT: '온도 센서', NAME: 'Comment', COLOR: 8388608 })
  s.add({ RECORD: 41, OWNERINDEX: u, OWNERPARTID: -1, NAME: '공급 전압', TEXT: '1.8–3.6 V', ISHIDDEN: 'T', 'LOCATION.X': x, 'LOCATION.Y': y })
  s.models(u, 'QFN-11')
  s.wire([260, 680], [220, 680], [220, 640])
  s.power(220, 640, 'GND', 4, 3)
  s.wire([260, 660], [180, 660])
  s.port(120, 660, 'RESET', 1, 2)
  s.add({ RECORD: 22, OWNERPARTID: -1, 'LOCATION.X': 260, 'LOCATION.Y': 640, COLOR: 255, ISACTIVE: 'T', SYMBOL: 1 })
  s.wire([400, 700], [520, 700])
  s.port(520, 700, 'SDA', 3, 3)
  s.wire([400, 680], [520, 680])
  s.port(520, 680, 'SCL', 1, 2)
  // data lines into a bus through bus entries
  for (let i = 0; i < 4; i++) {
    const yy = 660 - i * 10
    s.wire([400, yy], [450, yy])
    s.label(410, yy, `D${i}`)
    s.add({ RECORD: 37, OWNERPARTID: -1, 'LOCATION.X': 450, 'LOCATION.Y': yy, 'CORNER.X': 460, 'CORNER.Y': yy - 10, COLOR: 8388608, LINEWIDTH: 1 })
  }
  s.bus([460, 660], [460, 560], [560, 560])
  s.label(480, 560, 'D[0..3]')
  s.port(560, 560, 'D[0..3]', 3, 3, 70)
  // dual op-amp: part A and part B on the sheet
  const opamp = (des, part, ox, oy) => {
    const c = s.add({ RECORD: 1, LIBREFERENCE: 'Dual OpAmp', COMPONENTDESCRIPTION: 'Dual operational amplifier', PARTCOUNT: 3, DISPLAYMODECOUNT: 2, CURRENTPARTID: part, 'LOCATION.X': ox, 'LOCATION.Y': oy, SOURCELIBRARYNAME: 'Demo.SchLib', UNIQUEID: uid() })
    s.add({ RECORD: 7, OWNERINDEX: c, OWNERPARTID: part, LOCATIONCOUNT: 4, X1: ox, Y1: oy + 20, X2: ox + 60, Y2: oy, X3: ox, Y3: oy - 20, X4: ox, Y4: oy + 20, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 })
    const base = part === 1 ? 0 : 4
    s.pin(c, ox, oy + 10, 20, 2, String(3 + base), '+', 0, { part })
    s.pin(c, ox, oy - 10, 20, 2, String(2 + base), '-', 0, { part })
    s.pin(c, ox + 60, oy, 20, 0, String(part === 1 ? 1 : 7), 'OUT', 2, { part })
    s.pin(c, ox + 30, oy + 15, 20, 1, '8', 'V+', 7, { part: 0, hideName: true })
    s.pin(c, ox + 30, oy - 15, 20, 3, '4', 'V-', 7, { part: 0, hideName: true })
    s.add({ RECORD: 34, OWNERINDEX: c, OWNERPARTID: -1, 'LOCATION.X': ox + 40, 'LOCATION.Y': oy + 20, FONTID: 1, TEXT: des, NAME: 'Designator', COLOR: 8388608 })
    s.add({ RECORD: 41, OWNERINDEX: c, OWNERPARTID: -1, 'LOCATION.X': ox + 40, 'LOCATION.Y': oy - 30, FONTID: 1, TEXT: 'OPA-2', NAME: 'Comment', COLOR: 8388608 })
    s.models(c, 'SOIC-8')
    return c
  }
  opamp('U3', 1, 200, 400)
  opamp('U3', 2, 420, 400)
  s.wire([280, 400], [340, 400], [340, 410], [400, 410])
  s.label(290, 400, '증폭_출력')
  s.wire([180, 410], [140, 410])
  s.port(80, 410, 'SENSE', 1, 2)
  s.passive('R2', '10k', 'Resistor', 'R0603', 140, 340, { vertical: true, params: { Tolerance: '1%' } })
  s.passive('R3', '10k', 'Resistor', 'R0603', 300, 330, {})
  s.wire([180, 390], [140, 390], [140, 380])
  s.wire([140, 340], [140, 320])
  s.power(140, 320, 'GND', 4, 3)
  // note (collapsible text frame) and arcs, ellipse, bezier, round rectangle as sheet graphics
  s.add({ RECORD: 209, OWNERPARTID: -1, 'LOCATION.X': 700, 'LOCATION.Y': 300, 'CORNER.X': 960, 'CORNER.Y': 380, COLOR: 0, AREACOLOR: 11206655, ISSOLID: 'T', FONTID: 1, WORDWRAP: 'T', TEXT: '참고: 이 시트는 합성 예제입니다.~1Note: this sheet is a synthetic example.', AUTHOR: 'Designer' })
  s.add({ RECORD: 10, OWNERPARTID: -1, 'LOCATION.X': 700, 'LOCATION.Y': 200, 'CORNER.X': 800, 'CORNER.Y': 260, CORNERXRADIUS: 10, CORNERYRADIUS: 10, COLOR: 32768, AREACOLOR: 13434828, ISSOLID: 'T', LINEWIDTH: 1 })
  s.add({ RECORD: 8, OWNERPARTID: -1, 'LOCATION.X': 860, 'LOCATION.Y': 230, RADIUS: 40, SECONDARYRADIUS: 25, COLOR: 16711680, AREACOLOR: 16777164, ISSOLID: 'T', LINEWIDTH: 1 })
  s.add({ RECORD: 12, OWNERPARTID: -1, 'LOCATION.X': 960, 'LOCATION.Y': 230, RADIUS: 30, STARTANGLE: 30, ENDANGLE: 300, COLOR: 255, LINEWIDTH: 2 })
  s.add({ RECORD: 5, OWNERPARTID: -1, LOCATIONCOUNT: 4, X1: 700, Y1: 120, X2: 760, Y2: 180, X3: 820, Y3: 60, X4: 880, Y4: 120, COLOR: 8388736, LINEWIDTH: 1 })
  s.add({ RECORD: 6, OWNERPARTID: -1, LOCATIONCOUNT: 3, X1: 900, Y1: 120, X2: 960, Y2: 160, X3: 1020, Y3: 120, COLOR: 0, LINEWIDTH: 1, LINESTYLE: 1, ENDLINESHAPE: 2, LINESHAPESIZE: 1 })
  s.text(60, 200, 'ПРИМЕР · 示例 · Beispiel', { FONTID: 3 })
  return cfb({ FileHeader: s.binary() })
}

// ---- Demo-Ascii.SchDoc: the ASCII save format (a small filter circuit)
function asciiSheet() {
  const s = new Sheet()
  s.sheet({ SHEETSTYLE: 10, TITLEBLOCKON: 'T' })
  titleParams(s, 'ASCII 예제 – RC 필터', 'DB-010')
  s.port(100, 500, 'IN', 1, 2)
  s.wire([160, 500], [220, 500])
  s.passive('R10', '1k', 'Resistor', 'R0603', 220, 500, { params: { Tolerance: '5%' } })
  s.wire([260, 500], [360, 500])
  s.junction(320, 500)
  s.passive('C10', '100nF', 'Capacitor', 'C0603', 320, 440, { vertical: true })
  s.wire([320, 480], [320, 500])
  s.wire([320, 440], [320, 420])
  s.power(320, 420, 'GND', 4, 3)
  s.port(360, 500, 'OUT', 2, 1)
  s.label(270, 500, '필터_출력')
  s.text(100, 380, 'fc ≈ 1.6 kHz')
  return s.ascii()
}

// ---- Demo.SchDot: a sheet template (border, title block graphics and special strings, no circuit)
function sheetTemplate() {
  const s = new Sheet()
  s.sheet({ SHEETSTYLE: 0, TITLEBLOCKON: 'F' })
  s.param('Title', 'Template title')
  s.param('Revision', 'A')
  const x0 = 750
  const y0 = 20
  s.add({ RECORD: 14, OWNERPARTID: -1, 'LOCATION.X': x0, 'LOCATION.Y': y0, 'CORNER.X': 1130, 'CORNER.Y': y0 + 100, COLOR: 0, LINEWIDTH: 1, ISSOLID: 'F', TRANSPARENT: 'T' })
  for (const yy of [40, 60, 80]) s.add({ RECORD: 13, OWNERPARTID: -1, 'LOCATION.X': x0, 'LOCATION.Y': y0 + yy, 'CORNER.X': 1130, 'CORNER.Y': y0 + yy, COLOR: 0, LINEWIDTH: 1 })
  s.add({ RECORD: 13, OWNERPARTID: -1, 'LOCATION.X': 950, 'LOCATION.Y': y0, 'CORNER.X': 950, 'CORNER.Y': y0 + 60, COLOR: 0, LINEWIDTH: 1 })
  const t = (x, y, text, f = 1) => s.text(x, y, text, { FONTID: f, COLOR: 0 })
  t(x0 + 5, y0 + 85, '=Title', 2)
  // special strings are whole texts: a caption, then the value
  for (const [x, y, cap, val] of [
    [x0 + 5, y0 + 65, 'Revision:', '=Revision'],
    [x0 + 5, y0 + 45, 'Sheet:', '=SheetNumber'],
    [x0 + 5, y0 + 25, 'File:', '=DocumentName'],
    [955, y0 + 45, 'Drawn:', '=DrawnBy'],
    [955, y0 + 25, 'Date:', '=CurrentDate']
  ]) {
    t(x, y, cap, 3)
    t(x + 55, y, val)
  }
  t(x0 + 5, y0 + 5, '템플릿 · Template', 3)
  return cfb({ FileHeader: s.binary() })
}

// ------------------------------------------------------------------------------------- SchLib
function binPin({ part = 1, mode = 0, x, y, len, orient, des, name, electrical = 4, hidden = false, dot = false, clock = false, showName = true }) {
  return cat(
    i32(2),
    u8(0),
    i16(part),
    u8(mode),
    u8(clock ? 3 : 0),
    u8(dot ? 1 : 0),
    u8(0),
    u8(0),
    pstr(''),
    u8(1),
    u8(electrical),
    u8((orient & 3) | (hidden ? 4 : 0) | (showName ? 8 : 0) | 16),
    i16(len),
    i16(x),
    i16(y),
    i32(0),
    pstr(name),
    pstr(des),
    pstr(''),
    pstr('|&|')
  )
}

function symbolData(def) {
  const recs = [schRec({ RECORD: 1, LIBREFERENCE: def.name, COMPONENTDESCRIPTION: def.description, PARTCOUNT: def.parts + 1, DISPLAYMODECOUNT: def.modes ?? 1, CURRENTPARTID: 1, 'LOCATION.X': 0, 'LOCATION.Y': 0, LIBRARYPATH: '*', SOURCELIBRARYNAME: '*', TARGETFILENAME: '*', AREACOLOR: 11599871, COLOR: 128, DESIGNITEMID: def.name })]
  for (const g of def.graphics) recs.push(schRec(g))
  for (const p of def.pins) recs.push(binRec(binPin(p)))
  recs.push(schRec({ RECORD: 34, OWNERPARTID: -1, 'LOCATION.X': def.desAt[0], 'LOCATION.Y': def.desAt[1], COLOR: 8388608, FONTID: 1, TEXT: def.prefix, NAME: 'Designator' }))
  recs.push(schRec({ RECORD: 41, OWNERPARTID: -1, 'LOCATION.X': def.desAt[0], 'LOCATION.Y': def.desAt[1] - 10, COLOR: 8388608, FONTID: 1, TEXT: def.comment ?? '*', NAME: 'Comment' }))
  for (const [k, v] of Object.entries(def.params ?? {})) recs.push(schRec({ RECORD: 41, OWNERPARTID: -1, NAME: k, TEXT: v, ISHIDDEN: 'T', 'LOCATION.X': 0, 'LOCATION.Y': 0 }))
  if (def.footprint) {
    recs.push(schRec({ RECORD: 44 }))
    recs.push(schRec({ RECORD: 45, OWNERINDEX: def.graphics.length + def.pins.length + 3 + Object.keys(def.params ?? {}).length, MODELNAME: def.footprint, MODELTYPE: 'PCBLIB', DATAFILECOUNT: 1, MODELDATAFILEENTITY0: def.footprint, MODELDATAFILEKIND0: 'PCBLib', ISCURRENT: 'T', DESCRIPTION: 'Footprint' }))
  }
  return cat(...recs)
}

const SYMBOLS = [
  {
    name: 'Resistor',
    description: 'Resistor',
    prefix: 'R?',
    comment: '=Value',
    parts: 1,
    footprint: 'R0603',
    params: { Value: '10k', Tolerance: '1%' },
    desAt: [-10, 18],
    graphics: [{ RECORD: 14, OWNERPARTID: 1, 'LOCATION.X': -10, 'LOCATION.Y': -4, 'CORNER.X': 10, 'CORNER.Y': 4, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 }],
    pins: [
      { x: -10, y: 0, len: 10, orient: 2, des: '1', name: '1', showName: false },
      { x: 10, y: 0, len: 10, orient: 0, des: '2', name: '2', showName: false }
    ]
  },
  {
    name: 'Capacitor',
    description: 'Ceramic capacitor',
    prefix: 'C?',
    comment: '=Value',
    parts: 1,
    footprint: 'C0805',
    params: { Value: '100nF', Voltage: '16V' },
    desAt: [8, 16],
    graphics: [
      { RECORD: 13, OWNERPARTID: 1, 'LOCATION.X': -8, 'LOCATION.Y': 2, 'CORNER.X': 8, 'CORNER.Y': 2, COLOR: 128, LINEWIDTH: 2 },
      { RECORD: 13, OWNERPARTID: 1, 'LOCATION.X': -8, 'LOCATION.Y': -2, 'CORNER.X': 8, 'CORNER.Y': -2, COLOR: 128, LINEWIDTH: 2 }
    ],
    pins: [
      { x: 0, y: 2, len: 10, orient: 1, des: '1', name: '1', showName: false },
      { x: 0, y: -2, len: 10, orient: 3, des: '2', name: '2', showName: false }
    ]
  },
  {
    name: 'Dual OpAmp',
    description: 'Dual operational amplifier (two parts, IEEE alternate view)',
    prefix: 'U?',
    comment: 'OPA-2',
    parts: 2,
    modes: 2,
    footprint: 'SOIC-8',
    params: { '공급 전압': '±15 V', Manufacturer: 'Generic' },
    desAt: [40, 25],
    graphics: [1, 2].flatMap((part) => [
      { RECORD: 7, OWNERPARTID: part, LOCATIONCOUNT: 4, X1: 0, Y1: 20, X2: 60, Y2: 0, X3: 0, Y3: -20, X4: 0, Y4: 20, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 },
      { RECORD: 4, OWNERPARTID: part, 'LOCATION.X': 20, 'LOCATION.Y': -3, TEXT: part === 1 ? 'A' : 'B', FONTID: 1, COLOR: 128 },
      // alternate display mode: a rectangle body
      { RECORD: 14, OWNERPARTID: part, OWNERPARTDISPLAYMODE: 1, 'LOCATION.X': 0, 'LOCATION.Y': -20, 'CORNER.X': 60, 'CORNER.Y': 20, COLOR: 32768, AREACOLOR: 13434828, ISSOLID: 'T', LINEWIDTH: 1 },
      { RECORD: 4, OWNERPARTID: part, OWNERPARTDISPLAYMODE: 1, 'LOCATION.X': 18, 'LOCATION.Y': -3, TEXT: '▷ ' + (part === 1 ? 'A' : 'B'), FONTID: 1, COLOR: 32768 }
    ]),
    pins: [1, 2].flatMap((part) =>
      [0, 1].flatMap((mode) => [
        { part, mode, x: 0, y: 10, len: 20, orient: 2, des: String(part === 1 ? 3 : 5), name: '+', electrical: 0 },
        { part, mode, x: 0, y: -10, len: 20, orient: 2, des: String(part === 1 ? 2 : 6), name: '-', electrical: 0, dot: mode === 1 },
        { part, mode, x: 60, y: 0, len: 20, orient: 0, des: String(part === 1 ? 1 : 7), name: 'OUT', electrical: 2 }
      ])
    ).concat([
      { part: 0, x: 30, y: 15, len: 20, orient: 1, des: '8', name: 'V+', electrical: 7, showName: false },
      { part: 0, x: 30, y: -15, len: 20, orient: 3, des: '4', name: 'V-', electrical: 7, showName: false }
    ])
  },
  {
    name: 'Sensor IC',
    description: '온도 센서 (I2C)',
    prefix: 'U?',
    comment: '온도 센서',
    parts: 1,
    footprint: 'QFN-11',
    params: { '공급 전압': '1.8–3.6 V' },
    desAt: [20, 15],
    graphics: [{ RECORD: 14, OWNERPARTID: 1, 'LOCATION.X': 20, 'LOCATION.Y': -100, 'CORNER.X': 120, 'CORNER.Y': 10, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 }],
    pins: [
      { x: 20, y: 0, len: 20, orient: 2, des: '1', name: 'VDD', electrical: 7 },
      { x: 20, y: -20, len: 20, orient: 2, des: '2', name: 'GND', electrical: 7 },
      { x: 20, y: -40, len: 20, orient: 2, des: '3', name: 'R\\S\\T\\', electrical: 0, dot: true },
      { x: 20, y: -60, len: 20, orient: 2, des: '4', name: 'ALERT', electrical: 6 },
      { x: 120, y: 0, len: 20, orient: 0, des: '5', name: 'SDA', electrical: 1 },
      { x: 120, y: -20, len: 20, orient: 0, des: '6', name: 'SCL', electrical: 0, clock: true },
      ...[0, 1, 2, 3].map((i) => ({ x: 120, y: -40 - i * 10, len: 20, orient: 0, des: String(7 + i), name: `D${i}`, electrical: 2 })),
      { x: 70, y: -100, len: 20, orient: 3, des: '11', name: 'NC', electrical: 4, hidden: true }
    ]
  },
  {
    name: 'LDO Regulator',
    description: 'Low-dropout regulator, 3.3 V',
    prefix: 'U?',
    comment: 'LDO 3V3',
    parts: 1,
    footprint: 'SOT23-5',
    desAt: [0, 15],
    graphics: [
      { RECORD: 14, OWNERPARTID: 1, 'LOCATION.X': 0, 'LOCATION.Y': -40, 'CORNER.X': 60, 'CORNER.Y': 10, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T', LINEWIDTH: 1 },
      { RECORD: 11, OWNERPARTID: 1, 'LOCATION.X': 30, 'LOCATION.Y': -15, RADIUS: 6, SECONDARYRADIUS: 6, STARTANGLE: 0, ENDANGLE: 360, COLOR: 128, LINEWIDTH: 1 }
    ],
    pins: [
      { x: 0, y: 0, len: 20, orient: 2, des: '1', name: 'IN', electrical: 4 },
      { x: 0, y: -20, len: 20, orient: 2, des: '3', name: 'EN', electrical: 0 },
      { x: 30, y: -40, len: 20, orient: 3, des: '2', name: 'GND', electrical: 7 },
      { x: 60, y: 0, len: 20, orient: 0, des: '5', name: 'OUT', electrical: 7 },
      { x: 60, y: -20, len: 20, orient: 0, des: '4', name: 'P\\G\\O\\O\\D\\', electrical: 6, dot: true }
    ]
  },
  {
    name: 'Header 2',
    description: 'Input connector, 2 pins',
    prefix: 'J?',
    parts: 1,
    footprint: 'HDR-2P',
    desAt: [0, 15],
    graphics: [{ RECORD: 14, OWNERPARTID: 1, 'LOCATION.X': 0, 'LOCATION.Y': -30, 'CORNER.X': 20, 'CORNER.Y': 10, COLOR: 128, AREACOLOR: 11599871, ISSOLID: 'T' }],
    pins: [
      { x: 20, y: 0, len: 20, orient: 0, des: '1', name: 'VIN', electrical: 7 },
      { x: 20, y: -20, len: 20, orient: 0, des: '2', name: 'GND', electrical: 7 }
    ]
  }
]

function schLib(symbols = SYMBOLS) {
  const head = {
    HEADER: 'Protel for Windows - Schematic Library Editor Binary File Version 5.0',
    WEIGHT: symbols.length,
    MINORVERSION: 9,
    ...FONTS,
    USEMBCS: 'T',
    ISBOC: 'T',
    SHEETSTYLE: 9,
    BORDERON: 'T',
    COMPCOUNT: symbols.length
  }
  symbols.forEach((s, i) => Object.assign(head, { [`LIBREF${i}`]: s.name, [`COMPDESCR${i}`]: s.description, [`PARTCOUNT${i}`]: s.parts + 1 }))
  const files = { FileHeader: schRec(head), Storage: schRec({ HEADER: 'Icon storage' }) }
  for (const s of symbols) files[`${s.name.replace(/\//g, '_').slice(0, 31)}/Data`] = symbolData(s)
  return cfb(files)
}

// --------------------------------------------------------------------------------------------- PCB
const MIL = 10000 // internal units per mil
const L = { TOP: 1, MID1: 2, MID2: 3, BOTTOM: 32, TOPOVERLAY: 33, BOTTOMOVERLAY: 34, TOPPASTE: 35, BOTTOMPASTE: 36, TOPSOLDER: 37, BOTTOMSOLDER: 38, KEEPOUT: 56, MECH1: 57, MULTI: 74 }

const common = (layer, net = -1, comp = -1, polygon = -1) => cat(u8(layer), u16(0x0c), u16(net < 0 ? 0xffff : net), u16(polygon < 0 ? 0xffff : polygon), u16(comp < 0 ? 0xffff : comp), Buffer.alloc(4, 0xff))
const sub = (b) => cat(u32(b.length), b)
const pad0 = (b, n) => (b.length >= n ? b : cat(b, Buffer.alloc(n - b.length)))

const track = (layer, x1, y1, x2, y2, w, net = -1, comp = -1) => cat(u8(4), sub(pad0(cat(common(layer, net, comp), i32(x1 * MIL), i32(y1 * MIL), i32(x2 * MIL), i32(y2 * MIL), i32(w * MIL)), 49)))
const arc = (layer, x, y, r, sa, ea, w, net = -1, comp = -1) => cat(u8(1), sub(pad0(cat(common(layer, net, comp), i32(x * MIL), i32(y * MIL), i32(r * MIL), f64(sa), f64(ea), i32(w * MIL)), 60)))
const via = (x, y, d, hole, net = -1) => cat(u8(3), sub(pad0(cat(common(L.MULTI, net), i32(x * MIL), i32(y * MIL), i32(d * MIL), i32(hole * MIL), u8(1), u8(32)), 74)))
const fill = (layer, x1, y1, x2, y2, rot = 0, net = -1, comp = -1) => cat(u8(6), sub(pad0(cat(common(layer, net, comp), i32(x1 * MIL), i32(y1 * MIL), i32(x2 * MIL), i32(y2 * MIL), f64(rot)), 46)))
function text(layer, x, y, h, value, { comp = -1, rot = 0, mirror = false, designator = false, comment = false, wide = -1 } = {}) {
  const b = Buffer.alloc(123)
  common(layer, -1, comp).copy(b, 0)
  b.writeInt32LE(Math.round(x * MIL), 13)
  b.writeInt32LE(Math.round(y * MIL), 17)
  b.writeInt32LE(Math.round(h * MIL), 21)
  b.writeDoubleLE(rot, 27)
  b[35] = mirror ? 1 : 0
  b.writeInt32LE(Math.round((h / 10) * MIL), 36)
  b[40] = comment ? 1 : 0
  b[41] = designator ? 1 : 0
  b[43] = 0
  utf16('Arial').copy(b, 46)
  b.writeUInt32LE(wide < 0 ? 0xffffffff : wide, 115)
  return cat(u8(5), sub(b), sub(pstr(value)))
}
/** Pad: shapes 1 round, 2 rect, 3 octagon, 9 rounded rectangle (via the size-and-shape block). */
function pad(name, layer, x, y, sx, sy, shape, hole, { net = -1, comp = -1, rot = 0, radius = 0, slot = 0, plated = true } = {}) {
  const m = Buffer.alloc(110)
  common(layer, net, comp).copy(m, 0)
  m.writeInt32LE(Math.round(x * MIL), 13)
  m.writeInt32LE(Math.round(y * MIL), 17)
  for (const o of [21, 29, 37]) {
    m.writeInt32LE(Math.round(sx * MIL), o)
    m.writeInt32LE(Math.round(sy * MIL), o + 4)
  }
  m.writeInt32LE(Math.round(hole * MIL), 45)
  const base = shape === 9 ? 2 : shape
  m[49] = base
  m[50] = base
  m[51] = base
  m.writeDoubleLE(rot, 52)
  m[60] = plated ? 1 : 0
  const parts = [sub(pstr(name)), sub(Buffer.from([0])), sub(Buffer.from([0])), sub(Buffer.from([0])), sub(m)]
  if (shape === 9 || slot) {
    const ss = Buffer.alloc(596)
    ss[262] = slot ? 2 : 0
    ss.writeInt32LE(Math.round(slot * MIL), 263)
    ss.writeDoubleLE(0, 267)
    if (shape === 9) {
      ss[531] = 1
      for (let i = 0; i < 32; i++) {
        ss[532 + i] = 9
        ss[564 + i] = radius
      }
    }
    parts.push(sub(ss))
  } else parts.push(sub(Buffer.alloc(0)))
  return cat(u8(2), ...parts)
}
/** Shape-based region: properties, then vertices (round flag, x, y, cx, cy, r, start and end angle). */
function region(layer, pts, { net = -1, comp = -1, kind = 0, cutout = false, polygon = -1 } = {}) {
  const props = propBytes({ V7_LAYER: Object.keys(L).find((k) => L[k] === layer) ?? 'TOP', NAME: ' ', KIND: kind, SUBPOLYINDEX: 0, UNIONINDEX: 0, ARCRESOLUTION: '0.5mil', ISSHAPEBASED: 'TRUE', ISBOARDCUTOUT: cutout ? 'TRUE' : undefined })
  const head = Buffer.alloc(18)
  common(layer, net, comp, polygon).copy(head, 0)
  head.writeUInt16LE(0, 14)
  const vs = pts.map(([x, y]) => cat(u8(0), i32(x * MIL), i32(y * MIL), i32(0), i32(0), i32(0), f64(0), f64(0)))
  return cat(u8(11), sub(cat(head, u32(props.length), props, u32(pts.length), ...vs)))
}

function header(count) {
  return u32(count)
}

/** Board: 60 × 40 mm, four copper layers, a regulator, a sensor, passives, a connector, a ground pour. */
function pcbDoc() {
  const mm = (v) => v / 0.0254 // mm → mil
  const W = mm(60)
  const H = mm(40)
  const nets = ['GND', 'VIN', 'VCC_3V3', 'SDA', 'SCL', 'PGOOD', 'NetR3_1']
  const N = Object.fromEntries(nets.map((n, i) => [n, i]))
  const comps = []
  const prims = { tracks: [], arcs: [], pads: [], vias: [], fills: [], texts: [], regions: [] }
  const addComp = (des, pattern, x, y, rot, layer, lib, comment, description) => {
    comps.push({ des, pattern, x, y, rot, layer, lib, comment, description })
    return comps.length - 1
  }
  const silkBox = (c, x, y, w, h, layer = L.TOPOVERLAY) => {
    prims.tracks.push(track(layer, x - w / 2, y - h / 2, x + w / 2, y - h / 2, 6, -1, c), track(layer, x + w / 2, y - h / 2, x + w / 2, y + h / 2, 6, -1, c), track(layer, x + w / 2, y + h / 2, x - w / 2, y + h / 2, 6, -1, c), track(layer, x - w / 2, y + h / 2, x - w / 2, y - h / 2, 6, -1, c))
  }
  const refText = (c, x, y, layer = L.TOPOVERLAY, mirror = false) => {
    prims.texts.push(text(layer, x, y, 40, comps[c].des, { comp: c, designator: true, mirror }))
    prims.texts.push(text(L.MECH1, x, y - 60, 30, comps[c].comment, { comp: c, comment: true, wide: /[^\x00-\xff]/.test(comps[c].comment) ? 1 : -1 }))
  }
  // two-pad chip parts (top side), net pairs
  const chip = (des, pattern, x, y, n1, n2, comment, layer = L.TOP) => {
    const c = addComp(des, pattern, x, y, 0, layer === L.TOP ? 'TOP' : 'BOTTOM', pattern === 'R0603' ? 'Resistor' : 'Capacitor', comment, '')
    const ov = layer === L.TOP ? L.TOPOVERLAY : L.BOTTOMOVERLAY
    prims.pads.push(pad('1', layer, x - 30, y, 35, 40, 9, 0, { net: N[n1], comp: c, radius: 25 }))
    prims.pads.push(pad('2', layer, x + 30, y, 35, 40, 9, 0, { net: N[n2], comp: c, radius: 25 }))
    silkBox(c, x, y, 110, 60, ov)
    refText(c, x - 40, y + 45, ov, layer !== L.TOP)
    return c
  }
  // connector J1 (through-hole)
  const j1 = addComp('J1', 'HDR-2P', mm(6), mm(20), 90, 'TOP', 'Header 2', 'Header 2', 'Input connector, 2 pins')
  prims.pads.push(pad('1', L.MULTI, mm(6), mm(20) + 50, 70, 70, 2, 40, { net: N.VIN, comp: j1 }))
  prims.pads.push(pad('2', L.MULTI, mm(6), mm(20) - 50, 70, 70, 1, 40, { net: N.GND, comp: j1 }))
  silkBox(j1, mm(6), mm(20), 120, 220)
  refText(j1, mm(6) - 60, mm(20) + 140)
  // regulator U1 (SOT23-5)
  const ux = mm(20)
  const uy = mm(26)
  const u1 = addComp('U1', 'SOT23-5', ux, uy, 0, 'TOP', 'LDO Regulator', 'LDO 3V3', 'Low-dropout regulator, 3.3 V')
  const sot = [
    ['1', -37, -45, 'VIN'],
    ['2', 0, -45, 'GND'],
    ['3', 37, -45, 'VIN'],
    ['4', 37, 45, 'PGOOD'],
    ['5', -37, 45, 'VCC_3V3']
  ]
  for (const [n, dx, dy, net] of sot) prims.pads.push(pad(n, L.TOP, ux + dx, uy + dy, 24, 40, 2, 0, { net: N[net], comp: u1 }))
  silkBox(u1, ux, uy, 130, 70)
  prims.arcs.push(arc(L.TOPOVERLAY, ux - 50, uy - 20, 5, 0, 360, 6, -1, u1))
  refText(u1, ux - 60, uy + 90)
  // sensor U2 (QFN-like, 11 pads + exposed pad)
  const sx = mm(42)
  const sy = mm(24)
  const u2 = addComp('U2', 'QFN-11', sx, sy, 0, 'TOP', 'Sensor IC', '온도 센서', '온도 센서 (I2C)')
  const qnets = ['VCC_3V3', 'GND', 'NetR3_1', '', 'SDA', 'SCL', '', '', '', '', '']
  for (let i = 0; i < 11; i++) {
    const side = Math.floor(i / 3)
    const k = (i % 3) - 1
    const [px, py] = side === 0 ? [-60, k * 25] : side === 1 ? [k * 25, -60] : side === 2 ? [60, -k * 25] : [-k * 25, 60]
    const vertical = side === 1 || side === 3
    prims.pads.push(pad(String(i + 1), L.TOP, sx + px, sy + py, vertical ? 12 : 30, vertical ? 30 : 12, 9, 0, { net: qnets[i] ? N[qnets[i]] : -1, comp: u2, radius: 40 }))
  }
  prims.pads.push(pad('EP', L.TOP, sx, sy, 60, 60, 2, 0, { net: N.GND, comp: u2 }))
  silkBox(u2, sx, sy, 150, 150)
  prims.arcs.push(arc(L.TOPOVERLAY, sx - 85, sy + 85, 6, 0, 360, 8, -1, u2))
  refText(u2, sx - 70, sy + 110)
  // passives
  chip('C1', 'C0805', mm(13), mm(31), 'VIN', 'GND', '10uF')
  chip('C2', 'C0805', mm(28), mm(31), 'VCC_3V3', 'GND', '22uF')
  chip('R1', 'R0603', mm(28), mm(19), 'PGOOD', 'VCC_3V3', '100k')
  chip('R3', 'R0603', mm(50), mm(12), 'NetR3_1', 'VCC_3V3', '10k', L.BOTTOM)
  // routing
  const t = (layer, net, w, ...pts) => {
    for (let i = 1; i < pts.length; i++) prims.tracks.push(track(layer, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], w, N[net]))
  }
  t(L.TOP, 'VIN', 20, [mm(6), mm(20) + 50], [mm(9), mm(20) + 50], [mm(13) - 30, mm(31)])
  t(L.TOP, 'VIN', 20, [mm(13) - 30, mm(31)], [ux - 37, uy - 45 - 80], [ux - 37, uy - 45])
  t(L.TOP, 'VCC_3V3', 20, [ux - 37, uy + 45], [ux - 37, uy + 120], [mm(28) - 30, mm(31)])
  t(L.TOP, 'PGOOD', 10, [ux + 37, uy + 45], [mm(28) - 30, mm(19)])
  t(L.TOP, 'VCC_3V3', 12, [mm(28) + 30, mm(31)], [mm(28) + 30, mm(19)])
  t(L.TOP, 'VCC_3V3', 12, [mm(28) + 30, mm(31)], [sx - 60, sy - 25])
  t(L.TOP, 'SDA', 8, [sx + 60, sy + 25], [sx + 200, sy + 25], [mm(56), sy + 25])
  t(L.TOP, 'SCL', 8, [sx + 60, sy], [sx + 180, sy], [sx + 180, sy - 140])
  prims.arcs.push(arc(L.TOP, sx + 140, sy + 25, 40, 0, 90, 8, N.SDA))
  prims.vias.push(via(sx + 180, sy - 140, 24, 12, N.SCL))
  t(L.BOTTOM, 'SCL', 8, [sx + 180, sy - 140], [mm(56), sy - 140])
  prims.vias.push(via(sx - 60, sy + 25 + 70, 24, 12, N.NetR3_1))
  t(L.TOP, 'NetR3_1', 8, [sx - 60, sy + 25], [sx - 60, sy + 25 + 70])
  t(L.BOTTOM, 'NetR3_1', 8, [sx - 60, sy + 95], [mm(50) - 30, mm(12)])
  // inner layers: a 3V3 trace on MID2, GND stitching vias
  t(L.MID2, 'VCC_3V3', 15, [ux - 37, uy + 120], [mm(40), uy + 120])
  for (const [x, y] of [[mm(4), mm(4)], [mm(56), mm(4)], [mm(56), mm(36)], [mm(4), mm(36)], [mm(30), mm(8)]]) prims.vias.push(via(x, y, 40, 20, N.GND))
  // ground pours: bottom (shape-based region) and MID1 (a fill), and a board cut-out
  const inset = 40
  prims.regions.push(region(L.BOTTOM, [[inset, inset], [W - inset, inset], [W - inset, H - inset], [inset, H - inset]], { net: N.GND, polygon: 0 }))
  prims.fills.push(fill(L.MID1, mm(36), mm(16), mm(50), mm(32), 0, N.GND))
  prims.regions.push(region(L.MULTI, [[mm(30), mm(36)], [mm(36), mm(36)], [mm(36), mm(39)], [mm(30), mm(39)]], { kind: 1, cutout: true }))
  // board texts, a top paste/solder example, keep-out and mechanical dimension
  prims.texts.push(text(L.TOPOVERLAY, mm(3), mm(36), 60, 'DEMO BOARD rev B'))
  prims.texts.push(text(L.BOTTOMOVERLAY, mm(56), mm(36), 50, '데모 보드', { mirror: true, wide: 0 }))
  prims.fills.push(fill(L.TOPSOLDER, mm(52), mm(30), mm(56), mm(34)))
  prims.fills.push(fill(L.TOPPASTE, mm(52.5), mm(30.5), mm(55.5), mm(33.5)))
  prims.tracks.push(track(L.KEEPOUT, mm(1), mm(1), mm(59), mm(1), 10), track(L.MECH1, 0, -mm(3), W, -mm(3), 5))
  prims.texts.push(text(L.MECH1, mm(28), -mm(5), 40, '60.00 mm'))
  // streams
  const board = {
    FILENAME: 'Demo.PcbDoc',
    KIND: 'Protel_Advanced_PCB',
    VERSION: '5.01',
    ORIGINX: '0mil',
    ORIGINY: '0mil',
    BIGVISIBLEGRIDSIZE: '10000000',
    LAYER1NAME: 'Top Layer',
    LAYER1NEXT: 2,
    LAYER1PREV: 0,
    LAYER2NAME: 'Inner 1 (GND)',
    LAYER2NEXT: 3,
    LAYER2PREV: 1,
    LAYER3NAME: 'Inner 2 (PWR)',
    LAYER3NEXT: 32,
    LAYER3PREV: 2,
    LAYER32NAME: 'Bottom Layer',
    LAYER32NEXT: 0,
    LAYER32PREV: 3,
    LAYER57NAME: 'Mechanical 1',
    LAYER57MECHENABLED: 'TRUE'
  }
  // outline: rectangle with one rounded corner (arc vertex)
  const r = 120
  const outline = [
    [0, [0, 0]],
    [0, [W, 0]],
    [0, [W, H - r]],
    [1, [W, H - r], [W - r, H - r], 0, 90],
    [0, [W - r, H]],
    [0, [0, H]]
  ]
  outline.forEach(([kind, [x, y], c, sa, ea], i) => {
    Object.assign(board, { [`KIND${i}`]: kind, [`VX${i}`]: `${x.toFixed(4)}mil`, [`VY${i}`]: `${y.toFixed(4)}mil` })
    if (kind === 1) Object.assign(board, { [`CX${i}`]: `${c[0].toFixed(4)}mil`, [`CY${i}`]: `${c[1].toFixed(4)}mil`, [`SA${i}`]: sa, [`EA${i}`]: ea, [`R${i}`]: `${r}mil` })
  })
  const files = {
    FileHeader: cat(u32(20), pstr('PCB 5.0 Binary File')),
    'Board6/Header': header(1),
    'Board6/Data': textRec(board),
    'Nets6/Header': header(nets.length),
    'Nets6/Data': cat(...nets.map((n) => textRec({ SELECTION: 'FALSE', LAYER: 'TOP', NAME: n, VISIBLE: 'TRUE', COLOR: 65280 }))),
    'Components6/Header': header(comps.length),
    'Components6/Data': cat(
      ...comps.map((c) =>
        textRec({ SELECTION: 'FALSE', LAYER: c.layer, PATTERN: c.pattern, NAMEON: 'TRUE', COMMENTON: 'FALSE', X: `${c.x.toFixed(4)}mil`, Y: `${c.y.toFixed(4)}mil`, ROTATION: c.rot.toFixed(3), SOURCEDESIGNATOR: c.des, SOURCELIBREFERENCE: c.lib, SOURCEDESCRIPTION: c.description, SOURCEFOOTPRINTLIBRARY: 'Demo.PcbLib', FOOTPRINTDESCRIPTION: '' })
      )
    ),
    'Classes6/Header': header(1),
    'Classes6/Data': textRec({ NAME: 'Power', KIND: 0, SUPERCLASS: 'FALSE', M0: 'VIN', M1: 'VCC_3V3', M2: 'GND' }),
    'Polygons6/Header': header(1),
    'Polygons6/Data': textRec({ LAYER: 'BOTTOM', NET: N.GND, NAME: 'GND pour', POLYGONTYPE: 'Polygon', POUROVER: 'TRUE' }),
    'WideStrings6/Header': header(1),
    'WideStrings6/Data': textRec({ ENCODEDTEXT0: [...'데모 보드'].map((ch) => ch.charCodeAt(0)).join(','), ENCODEDTEXT1: [...'온도 센서'].map((ch) => ch.charCodeAt(0)).join(',') })
  }
  const streams = { Tracks6: prims.tracks, Arcs6: prims.arcs, Pads6: prims.pads, Vias6: prims.vias, Fills6: prims.fills, Texts6: prims.texts, ShapeBasedRegions6: prims.regions }
  for (const [k, list] of Object.entries(streams)) {
    files[`${k}/Header`] = header(list.length)
    files[`${k}/Data`] = cat(...list)
  }
  return cfb(files)
}

/** Footprints: chip parts, SOT23-5, QFN-11, a through-hole header with a slot, SOIC-8. */
function footprints() {
  const out = []
  const ov = (x1, y1, x2, y2) => track(L.TOPOVERLAY, x1, y1, x2, y2, 6)
  const box = (w, h) => [ov(-w / 2, -h / 2, w / 2, -h / 2), ov(w / 2, -h / 2, w / 2, h / 2), ov(w / 2, h / 2, -w / 2, h / 2), ov(-w / 2, h / 2, -w / 2, -h / 2)]
  const courtyard = (w, h) => {
    const t = (x1, y1, x2, y2) => track(L.MECH1, x1, y1, x2, y2, 2)
    return [t(-w / 2, -h / 2, w / 2, -h / 2), t(w / 2, -h / 2, w / 2, h / 2), t(w / 2, h / 2, -w / 2, h / 2), t(-w / 2, h / 2, -w / 2, -h / 2)]
  }
  const chipFp = (name, pitch, sx, sy, descr) => ({ name, description: descr, height: '0.5mm', prims: [pad('1', L.TOP, -pitch / 2, 0, sx, sy, 9, 0, { radius: 25 }), pad('2', L.TOP, pitch / 2, 0, sx, sy, 9, 0, { radius: 25 }), ...box(pitch + sx + 20, sy + 20), ...courtyard(pitch + sx + 40, sy + 40)] })
  out.push(chipFp('R0603', 60, 35, 40, 'Chip resistor, 0603'))
  out.push(chipFp('C0603', 60, 35, 40, 'Chip capacitor, 0603'))
  out.push(chipFp('C0805', 75, 45, 55, 'Chip capacitor, 0805'))
  out.push({
    name: 'SOT23-5',
    description: 'Small-outline transistor package, 5 leads',
    height: '1.1mm',
    prims: [
      ...[
        ['1', -37, -45],
        ['2', 0, -45],
        ['3', 37, -45],
        ['4', 37, 45],
        ['5', -37, 45]
      ].map(([n, x, y]) => pad(n, L.TOP, x, y, 24, 40, 2, 0)),
      ...box(130, 70),
      arc(L.TOPOVERLAY, -50, -20, 5, 0, 360, 6),
      text(L.MECH1, -60, 60, 25, '.Designator', { designator: true })
    ]
  })
  out.push({
    name: 'QFN-11',
    description: 'Quad flat no-lead, 11 pads + exposed pad',
    height: '0.8mm',
    prims: [
      ...Array.from({ length: 11 }, (_, i) => {
        const side = Math.floor(i / 3)
        const k = (i % 3) - 1
        const [px, py] = side === 0 ? [-60, k * 25] : side === 1 ? [k * 25, -60] : side === 2 ? [60, -k * 25] : [-k * 25, 60]
        const v = side === 1 || side === 3
        return pad(String(i + 1), L.TOP, px, py, v ? 12 : 30, v ? 30 : 12, 9, 0, { radius: 40 })
      }),
      pad('EP', L.TOP, 0, 0, 60, 60, 2, 0),
      fill(L.TOPPASTE, -25, -25, 25, 25),
      ...box(150, 150),
      arc(L.TOPOVERLAY, -85, 85, 6, 0, 360, 8),
      region(L.MECH1, [[-90, -90], [90, -90], [90, 90], [-90, 90]], { kind: 0 })
    ]
  })
  out.push({
    name: 'HDR-2P',
    description: 'Pin header 2 × 1, 2.54 mm, slotted mounting hole',
    height: '8.5mm',
    prims: [pad('1', L.MULTI, 0, 50, 70, 70, 2, 40), pad('2', L.MULTI, 0, -50, 70, 70, 1, 40), pad('M', L.MULTI, 0, -200, 90, 60, 1, 30, { slot: 70, rot: 0 }), ...box(120, 220), arc(L.TOPOVERLAY, 0, 0, 140, 200, 340, 6)]
  })
  out.push({
    name: 'SOIC-8',
    description: '8-lead small-outline IC, 1.27 mm pitch',
    height: '1.75mm',
    prims: [...Array.from({ length: 8 }, (_, i) => pad(String(i + 1), L.TOP, i < 4 ? -105 : 105, i < 4 ? 75 - i * 50 : -75 + (i - 4) * 50, 60, 24, 8 === i + 1 ? 2 : 3, 0)), ...box(150, 200), arc(L.TOPOVERLAY, -60, 85, 6, 0, 360, 8)]
  })
  out.push({
    name: '테스트_패드',
    description: '시험용 패드 (한국어 이름)',
    height: '0mm',
    prims: [pad('TP', L.TOP, 0, 0, 60, 60, 1, 0), pad('TP', L.BOTTOM, 0, 0, 60, 60, 3, 0), text(L.TOPOVERLAY, -30, 50, 30, 'TP')]
  })
  return out
}

function pcbLib(fps = footprints()) {
  const files = {
    FileHeader: cat(u32(28), pstr('PCB 6.0 Binary Library File')),
    'Library/Header': header(1),
    'Library/Data': textRec({ KIND: 'Protel_Advanced_PCB_Library', VERSION: '3.00', LAYER1NAME: 'Top Layer', LAYER32NAME: 'Bottom Layer', LAYER57NAME: 'Mechanical 1', LAYER57MECHENABLED: 'TRUE', COMPCOUNT: fps.length })
  }
  for (const f of fps) {
    const st = f.name.replace(/\//g, '_').slice(0, 31)
    const nameRec = pstr(f.name)
    files[`${st}/Header`] = header(f.prims.length)
    files[`${st}/Data`] = cat(u32(nameRec.length), nameRec, ...f.prims)
    files[`${st}/Parameters`] = textRec({ PATTERN: f.name, HEIGHT: f.height, DESCRIPTION: f.description })
    files[`${st}/WideStrings`] = textRec({})
  }
  return cfb(files)
}

// ------------------------------------------------------------------------------------------ IntLib
function intLib() {
  const pack = (b) => cat(u8(2), zlib(b))
  const params = SYMBOLS.map((s) => {
    const rec = Buffer.from(
      [`Library Reference=${s.name}`, `Description=${s.description}`, `Footprint=${s.footprint ?? ''}`, ...Object.entries(s.params ?? {}).map(([k, v]) => `${k}=${v}`)]
        .map((x) => x.replace(/[^\x00-\xff]/g, '?'))
        .join('|'),
      'latin1'
    )
    return cat(u32(rec.length), rec)
  })
  return cfb({
    'Version.Txt': cat(u8(2), u32(1)),
    'Parameters.bin': pack(cat(...params)),
    'LibCrossRef.Txt': pack(Buffer.from(SYMBOLS.map((s) => `${s.name}=Demo.SchLib`).join('\r\n'), 'latin1')),
    'SchLib/0.schlib': pack(schLib()),
    'PCBLib/0.pcblib': pack(pcbLib())
  })
}

// ------------------------------------------------------------------------------------- text files
const crlf = (lines) => '\uFEFF' + lines.join('\r\n') + '\r\n'
function project() {
  const docs = ['Top.SchDoc', 'Power.SchDoc', 'Sensor.SchDoc', 'Demo.PcbDoc', 'Demo.SchLib', 'Demo.PcbLib', 'Demo.OutJob', 'Demo.Harness']
  const lines = ['[Design]', 'Version=1.0', 'HierarchyMode=0', 'ChannelRoomNamingStyle=0', 'ReleasesFolder=', 'OutputPath=Project Outputs for Demo', 'LogFolderPath=', 'ManagedProjectGUID=', '']
  docs.forEach((d, i) => lines.push(`[Document${i + 1}]`, `DocumentPath=${d}`, 'AnnotationEnabled=1', 'AnnotationStartValue=1', 'DesignatorManagerEnabled=1', ''))
  lines.push('[GeneratedDocument1]', 'DocumentPath=Project Outputs for Demo\\Demo.pdf', 'DClassGenerateClassCluster=0', '')
  lines.push('[GeneratedDocument2]', 'DocumentPath=Project Outputs for Demo\\Demo-BOM.xlsx', '')
  lines.push('[ProjectVariant1]', 'Description=Lite', 'AllowFabrication=0', 'ParameterCount=1', 'VariationCount=2', 'Variation1=Designator=U2|UniqueId=\\DEMO0004|Kind=1|AlternatePart=', 'Variation2=Designator=C2|UniqueId=\\DEMO0010|Kind=2|AlternatePart=Capacitor 10uF', 'ParamVariation1=ParameterName=Value|VariantValue=4.7uF', 'ParamDesignator1=C1', '')
  lines.push('[ProjectVariant2]', 'Description=Full', 'AllowFabrication=1', 'ParameterCount=0', 'VariationCount=0', '')
  lines.push('[Parameter1]', 'Name=Revision', 'Value=B', '', '[Parameter2]', 'Name=ProjectTitle', 'Value=Demo Board', '', '[Parameter3]', 'Name=제품명', 'Value=데모 보드', '')
  lines.push('[OutputGroup1]', 'Name=Fabrication Outputs', 'Description=', 'TargetPrinter=Virtual Printer', 'OutputType1=Gerber', 'OutputName1=Gerber Files', 'OutputDocumentPath1=Demo.PcbDoc', 'OutputDefault1=0', 'OutputType2=NC Drill', 'OutputName2=NC Drill Files', 'OutputDocumentPath2=Demo.PcbDoc', 'OutputDefault2=0', '')
  lines.push('[OutputGroup2]', 'Name=Documentation Outputs', 'OutputType1=Schematic Print', 'OutputName1=Schematic Prints', 'OutputDocumentPath1=', 'OutputDefault1=0', '')
  lines.push('[Configuration1]', 'Name=Default Configuration', 'ParameterCount=0', 'ConstraintFileCount=0', 'ReleaseItemId=', '')
  lines.push('[Generic_SmartPDF]', 'AutoOpenFile=-1', 'AutoOpenOutJob=-1', '')
  return crlf(lines)
}
function outJob() {
  return crlf([
    '[OutputJobFile]',
    'Version=1.0',
    'Caption=Demo outputs',
    'Description=',
    '',
    '[OutputGroup1]',
    'Name=Demo.OutJob',
    'Description=',
    'TargetOutputMedium=PDF',
    'VariantName=[No Variations]',
    'VariantScope=1',
    'CurrentConfigurationName=',
    'TargetPrinter=Virtual Printer',
    'OutputType1=Schematic Print',
    'OutputName1=Schematic Prints',
    'OutputCategory1=Documentation',
    'OutputDocumentPath1=',
    'OutputDefault1=0',
    'OutputType2=Gerber',
    'OutputName2=Gerber Files',
    'OutputCategory2=Fabrication',
    'OutputDocumentPath2=Demo.PcbDoc',
    'OutputDefault2=0',
    'OutputType3=BOM_PartType',
    'OutputName3=Bill of Materials',
    'OutputCategory3=Report',
    'OutputDocumentPath3=',
    'OutputDefault3=0',
    'OutputType4=Pick Place',
    'OutputName4=Generates pick and place files',
    'OutputCategory4=Assembly',
    'OutputDocumentPath4=Demo.PcbDoc',
    'OutputDefault4=0',
    '',
    '[PublishSettings]',
    'OutputFilePath1=Demo.pdf',
    'ReleaseManaged1=1',
    '',
    '[GeneratedFilesSettings]',
    'RelativeOutputPath1=',
    'OpenOutputs1=1'
  ])
}
function structure() {
  return ['Record=TopLevelDocument|FileName=Top.SchDoc', 'Record=SheetSymbol|SourceDocument=Top.SchDoc|Designator=U_Power|SchDesignator=U_Power|FileName=Power.SchDoc', 'Record=SheetSymbol|SourceDocument=Top.SchDoc|Designator=U_Sensor|SchDesignator=U_Sensor|FileName=Sensor.SchDoc', ''].join('\r\n')
}
function harness() {
  return ['I2C=SCL,SDA', 'Power=VIN,GND', 'SensorData=D0,D1,D2,D3,ALERT', ''].join('\r\n')
}

// ------------------------------------------------------------------------------------------- write
const files = {
  'Demo.PrjPcb': Buffer.from(project(), 'utf8'),
  'Top.SchDoc': topSheet(),
  'Power.SchDoc': powerSheet(),
  'Sensor.SchDoc': sensorSheet(),
  'Demo-Ascii.SchDoc': asciiSheet(),
  'Demo.SchDot': sheetTemplate(),
  'Demo.SchLib': schLib(),
  'Demo.PcbDoc': pcbDoc(),
  'Demo.PcbLib': pcbLib(),
  'Demo.IntLib': intLib(),
  'Demo.OutJob': Buffer.from(outJob(), 'utf8'),
  'Demo.PrjPcbStructure': Buffer.from(structure(), 'latin1'),
  'Demo.Harness': Buffer.from(harness(), 'latin1')
}
// damaged files: truncated compound files, a compound file that is not Altium, garbage
// cut inside the compound file: the readable part is drawn, with a note
files['truncated-file.SchDoc'] = files['Power.SchDoc'].subarray(0, Math.floor(files['Power.SchDoc'].length * 0.6))
files['broken.PcbDoc'] = files['Demo.PcbDoc'].subarray(0, 1536)
files['broken.SchLib'] = cfb({ FileHeader: Buffer.from('not an Altium library header') })
files['broken.IntLib'] = Buffer.concat([files['Demo.IntLib'].subarray(0, 512), Buffer.alloc(700, 0x5a)])
files['broken.PrjPcb'] = Buffer.from('\u0000\u0001garbage that is not a project\u0000', 'latin1')
// a schematic whose record stream ends mid-record (the readable part is still drawn)
const cut = files['Sensor.SchDoc']
files['truncated-records.SchDoc'] = (() => {
  const c = CFB.read(cut, { type: 'buffer' })
  const fh = CFB.find(c, 'FileHeader').content
  return cfb({ FileHeader: Buffer.from(fh).subarray(0, Math.floor(fh.length * 0.7)) })
})()

for (const [name, data] of Object.entries(files)) writeFileSync(join(OUT, name), data)
console.log(`samples/altium: ${Object.keys(files).length} files`)

// unit-test fixtures (base64)
const fx = {
  POWER_SCHDOC: files['Power.SchDoc'],
  ASCII_SCHDOC: files['Demo-Ascii.SchDoc'],
  DEMO_PCBDOC: files['Demo.PcbDoc'],
  DEMO_INTLIB: files['Demo.IntLib']
}
let ts = `/** Test fixtures: synthetic Altium Designer files written from scratch by tools/make-altium-samples.mjs (the same
 *  as some files in samples/altium; generic names only). Not Altium output. Used by the altium/*.test.ts files. */

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
`
for (const [k, v] of Object.entries(fx)) {
  const lines = v.toString('base64').match(/.{1,160}/g).map((l) => `  '${l}'`).join(' +\n')
  ts += `\nexport const ${k} = b64(\n${lines}\n)\n`
}
writeFileSync(join(ROOT, 'plugin', 'editor', 'renderers', 'altium', 'fixtures.ts'), ts)
console.log('fixtures.ts:', Math.round(ts.length / 1024), 'KiB')
