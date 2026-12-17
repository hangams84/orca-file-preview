/** ESRI Shapefile: the .shp geometry (every shape type, Z and M variants, MultiPatch drawn as its rings
 *  and triangles), the .shx index (record offsets), the .dbf attribute table (dBase III/IV, FoxPro types;
 *  code page from the .cpg file, the dBase language driver id, or a UTF-8/CP949 guess) and the .prj WKT. */
import { crsFromWkt } from './crs.ts'
import { emptyGeom, GisError, layerKind, LIMITS, nameOf, paletteColor, type Crs, type Feature, type Field, type Geom, type GisDoc, type Layer } from './model.ts'

type Tr = (ko: string, en: string) => string

export const SHAPE_TYPES: Record<number, string> = {
  0: 'Null',
  1: 'Point',
  3: 'PolyLine',
  5: 'Polygon',
  8: 'MultiPoint',
  11: 'PointZ',
  13: 'PolyLineZ',
  15: 'PolygonZ',
  18: 'MultiPointZ',
  21: 'PointM',
  23: 'PolyLineM',
  25: 'PolygonM',
  28: 'MultiPointM',
  31: 'MultiPatch'
}

export interface ShpHeader {
  type: number
  length: number
  box: [number, number, number, number]
  z?: [number, number]
  m?: [number, number]
}

export function readShpHeader(b: Uint8Array, tr: Tr): ShpHeader {
  if (b.byteLength < 100) throw new GisError('shp-short', tr('.shp 파일이 너무 짧습니다 (헤더 100바이트 미만).', 'The .shp file is too short (no 100-byte header).'))
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (v.getInt32(0, false) !== 9994) throw new GisError('shp-magic', tr('셰이프파일(.shp) 서명(9994)이 없습니다.', 'Not a shapefile: the file code 9994 is missing.'))
  const type = v.getInt32(32, true)
  if (!(type in SHAPE_TYPES)) throw new GisError('shp-type', tr(`알 수 없는 도형 유형 ${type}`, `Unknown shape type ${type}`))
  const box: ShpHeader['box'] = [v.getFloat64(36, true), v.getFloat64(44, true), v.getFloat64(52, true), v.getFloat64(60, true)]
  const h: ShpHeader = { type, length: v.getInt32(24, false) * 2, box }
  if (type === 31 || (type >= 11 && type <= 18)) h.z = [v.getFloat64(68, true), v.getFloat64(76, true)]
  if (type >= 11) h.m = [v.getFloat64(84, true), v.getFloat64(92, true)]
  return h
}

/** Record offsets from the .shx (byte offsets into the .shp), or null when it does not fit. */
export function readShx(b: Uint8Array, shpLength: number): number[] | null {
  if (b.byteLength < 100) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (v.getInt32(0, false) !== 9994) return null
  const n = Math.floor((b.byteLength - 100) / 8)
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const off = v.getInt32(100 + i * 8, false) * 2
    if (off < 100 || off + 8 > shpLength) return null
    out.push(off)
  }
  return out
}

/** One record's content (after the 8-byte record header) → geometry. */
export function readShape(v: DataView, o: number, len: number): { geom: Geom | null; type: number } {
  const end = o + len
  if (len < 4) return { geom: null, type: 0 }
  const type = v.getInt32(o, true)
  const g = emptyGeom()
  const need = (n: number) => {
    if (n > end) throw new RangeError('record overruns its length')
  }
  switch (type) {
    case 0:
      return { geom: null, type }
    case 1:
    case 11:
    case 21: {
      need(o + 20)
      const x = v.getFloat64(o + 4, true)
      const y = v.getFloat64(o + 12, true)
      // shapefile "no data" is any value below -1e38
      if (x > -1e38 && y > -1e38) g.pts.push(x, y)
      return { geom: g, type }
    }
    case 8:
    case 18:
    case 28: {
      need(o + 40)
      const n = v.getInt32(o + 36, true)
      if (n < 0 || n > (end - o - 40) / 16) throw new RangeError('bad point count')
      for (let i = 0; i < n; i++) g.pts.push(v.getFloat64(o + 40 + i * 16, true), v.getFloat64(o + 48 + i * 16, true))
      return { geom: g, type }
    }
    case 3:
    case 13:
    case 23:
    case 5:
    case 15:
    case 25:
    case 31: {
      need(o + 44)
      const np = v.getInt32(o + 36, true)
      const n = v.getInt32(o + 40, true)
      const patch = type === 31
      const ptsAt = o + 44 + np * 4 * (patch ? 2 : 1)
      if (np < 0 || n < 0 || np > n + 1 || ptsAt + n * 16 > end) throw new RangeError('bad part/point count')
      const parts: number[] = []
      for (let i = 0; i < np; i++) parts.push(v.getInt32(o + 44 + i * 4, true))
      const kinds: number[] = []
      if (patch) for (let i = 0; i < np; i++) kinds.push(v.getInt32(o + 44 + np * 4 + i * 4, true))
      const rings: number[][] = []
      for (let i = 0; i < np; i++) {
        const a = Math.max(0, parts[i])
        const b = Math.min(n, i + 1 < np ? parts[i + 1] : n)
        const flat: number[] = []
        for (let k = a; k < b; k++) flat.push(v.getFloat64(ptsAt + k * 16, true), v.getFloat64(ptsAt + k * 16 + 8, true))
        if (!patch) {
          if (type % 10 === 3) {
            if (flat.length >= 4) g.lines.push(flat)
          } else if (flat.length >= 6) rings.push(flat)
          continue
        }
        const kind = kinds[i]
        if (kind === 0 || kind === 1) {
          // triangle strip / fan → triangles
          for (let t = 2; t < flat.length / 2; t++) {
            const p = kind === 0 ? [t - 2, t - 1, t] : [0, t - 1, t]
            g.polys.push([p.flatMap((q) => [flat[q * 2], flat[q * 2 + 1]])])
          }
        } else if (flat.length >= 6) {
          // outer/inner/first/other ring: rings of one surface go together
          if (kind === 3 || kind === 5) rings.push(flat)
          else {
            if (rings.length) g.polys.push(rings.splice(0))
            rings.push(flat)
          }
        }
      }
      // Holes are drawn with the even-odd rule, so all rings of one record form one polygon.
      if (rings.length) g.polys.push(rings)
      return { geom: g, type }
    }
    default:
      throw new RangeError(`shape type ${type}`)
  }
}

export interface ShpResult {
  header: ShpHeader
  geoms: (Geom | null)[]
  /** Records that could not be read. */
  bad: number
  total: number
}

export function readShp(b: Uint8Array, shx: Uint8Array | null, tr: Tr): ShpResult & { shxUsed: boolean } {
  const header = readShpHeader(b, tr)
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const geoms: (Geom | null)[] = []
  let bad = 0
  let total = 0
  const offsets = shx ? readShx(shx, b.byteLength) : null
  const one = (off: number): number => {
    // returns the next offset
    const len = v.getInt32(off + 4, false) * 2
    if (len < 0 || off + 8 + len > b.byteLength) throw new RangeError('record beyond end of file')
    total++
    if (geoms.length < LIMITS.features) {
      try {
        geoms.push(readShape(v, off + 8, len).geom)
      } catch {
        bad++
        geoms.push(null)
      }
    }
    return off + 8 + len
  }
  if (offsets) {
    for (const off of offsets) {
      try {
        one(off)
      } catch {
        bad++
        geoms.push(null)
      }
    }
  } else {
    let off = 100
    const end = Math.min(b.byteLength, header.length >= 100 ? header.length : b.byteLength)
    while (off + 8 <= end) {
      try {
        off = one(off)
      } catch {
        bad++
        break
      }
    }
  }
  if (bad && bad >= total) throw new GisError('shp-records', tr('.shp 레코드를 읽을 수 없습니다 (손상됨).', 'The .shp records cannot be read (damaged).'))
  return { header, geoms, bad, total, shxUsed: !!offsets }
}

// ---------------------------------------------------------------------------------------------
// dBase

const LDID: Record<number, string> = {
  0x01: 'ibm437', 0x02: 'ibm850', 0x03: 'windows-1252', 0x08: 'ibm865', 0x13: 'shift_jis', 0x4d: 'gbk', 0x4e: 'euc-kr', 0x4f: 'big5',
  0x58: 'windows-1252', 0x59: 'windows-1252', 0x64: 'ibm852', 0x65: 'ibm866', 0x78: 'big5', 0x79: 'euc-kr', 0x7a: 'gbk', 0x7b: 'shift_jis',
  0x7c: 'windows-874', 0x7d: 'windows-1255', 0x7e: 'windows-1256', 0xc8: 'windows-1250', 0xc9: 'windows-1251', 0xca: 'windows-1254',
  0xcb: 'windows-1253', 0xcc: 'windows-1257'
}

/** A .cpg file's content (`UTF-8`, `CP949`, `ANSI 949`, `65001`, `EUC-KR` …) → a TextDecoder label. */
export function cpgEncoding(s: string): string | undefined {
  const t = s.trim().toUpperCase().replace(/^ANSI\s*/, '').replace(/[\s_]/g, '')
  if (!t) return undefined
  if (/^(UTF-?8|65001)$/.test(t)) return 'utf-8'
  if (/^(CP|MS|WINDOWS-?)?949$|^EUC-?KR$|^KSC?5601|^UHC$|^KOREAN$/.test(t)) return 'euc-kr'
  if (/^(CP|WINDOWS-?)?936$|^GBK$|^GB2312$/.test(t)) return 'gbk'
  if (/^GB18030$/.test(t)) return 'gb18030'
  if (/^(CP|WINDOWS-?)?932$|^SHIFT[-_]?JIS$|^SJIS$/.test(t)) return 'shift_jis'
  if (/^(CP)?950$|^BIG5$/.test(t)) return 'big5'
  const w = /^(?:CP|WINDOWS-?)?(125\d|874)$/.exec(t)
  if (w) return `windows-${w[1]}`
  const iso = /^(?:ISO-?)?8859-?(\d+)$/.exec(t)
  if (iso) return `iso-8859-${iso[1]}`
  if (/^(CP)?(437|850|852|866)$/.test(t)) return `ibm${t.replace(/^CP/, '')}`
  return undefined
}

function decoderFor(label: string): TextDecoder {
  try {
    return new TextDecoder(label)
  } catch {
    // ibm437/ibm850 are not in the Encoding Standard: the closest Western code page
    return new TextDecoder('windows-1252')
  }
}

export interface DbfTable {
  version: number
  fields: (Field & { length: number; decimals: number })[]
  rows: Record<string, unknown>[]
  encoding: string
  /** How the encoding was chosen. */
  encodingFrom: 'cpg' | 'ldid' | 'guess' | 'forced'
  deleted: number
  total: number
  updated?: string
}

export function readDbf(b: Uint8Array, tr: Tr, opts: { cpg?: string; forced?: string } = {}): DbfTable {
  if (b.byteLength < 33) throw new GisError('dbf-short', tr('.dbf 파일이 너무 짧습니다.', 'The .dbf file is too short.'))
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const version = b[0]
  if (![0x02, 0x03, 0x04, 0x05, 0x30, 0x31, 0x32, 0x43, 0x63, 0x83, 0x8b, 0x8e, 0xcb, 0xf5, 0xfb].includes(version))
    throw new GisError('dbf-version', tr(`dBase 파일이 아닙니다 (버전 바이트 0x${version.toString(16)}).`, `Not a dBase file (version byte 0x${version.toString(16)}).`))
  const count = v.getUint32(4, true)
  const headerLen = v.getUint16(8, true)
  const recLen = v.getUint16(10, true)
  if (headerLen < 33 || headerLen > b.byteLength || recLen < 1) throw new GisError('dbf-header', tr('.dbf 헤더가 손상되었습니다.', 'The .dbf header is damaged.'))
  const ldid = b[29]
  // Field descriptors: 32 bytes each, up to the 0x0D terminator.
  const rawFields: { name: Uint8Array; type: string; length: number; decimals: number; offset: number }[] = []
  let off = 1
  for (let p = 32; p + 32 <= headerLen && b[p] !== 0x0d; p += 32) {
    let n = 0
    while (n < 11 && b[p + n] !== 0) n++
    const type = String.fromCharCode(b[p + 11])
    // Character fields longer than 255 keep the high byte in the decimal count (Clipper, FoxPro, GDAL).
    const length = type === 'C' ? b[p + 16] + b[p + 17] * 256 : b[p + 16]
    rawFields.push({ name: b.subarray(p, p + n), type, length, decimals: type === 'C' ? 0 : b[p + 17], offset: off })
    off += length
    if (rawFields.length > 2048) break
  }
  if (!rawFields.length) throw new GisError('dbf-fields', tr('.dbf에 필드 정의가 없습니다.', 'The .dbf defines no fields.'))

  // Encoding: forced > .cpg > language driver id > guess (UTF-8 when valid, else CP949, else Windows-1252).
  let encoding: string | undefined
  let from: DbfTable['encodingFrom'] = 'guess'
  if (opts.forced) {
    encoding = opts.forced
    from = 'forced'
  } else if (opts.cpg && cpgEncoding(opts.cpg)) {
    encoding = cpgEncoding(opts.cpg)
    from = 'cpg'
  } else if (LDID[ldid]) {
    encoding = LDID[ldid]
    from = 'ldid'
  }
  const n = Math.max(0, Math.min(count, Math.floor((b.byteLength - headerLen) / recLen)))
  if (!encoding) encoding = guessEncoding(b, headerLen, recLen, n, rawFields)
  const dec = decoderFor(encoding)
  const fields = rawFields.map((f) => ({ name: dec.decode(f.name).trim() || `F${f.offset}`, type: f.type, length: f.length, decimals: f.decimals }))
  // unique names
  const seen = new Set<string>()
  for (const f of fields) {
    let nm = f.name
    for (let k = 2; seen.has(nm); k++) nm = `${f.name}_${k}`
    seen.add(nm)
    f.name = nm
  }

  const rows: Record<string, unknown>[] = []
  let deleted = 0
  const lim = Math.min(n, LIMITS.features)
  for (let r = 0; r < lim; r++) {
    const base = headerLen + r * recLen
    if (b[base] === 0x2a) deleted++
    const row: Record<string, unknown> = {}
    for (let i = 0; i < rawFields.length; i++) {
      const f = rawFields[i]
      const s = base + f.offset
      if (s + f.length > b.byteLength) break
      row[fields[i].name] = cell(b, v, s, f.length, f.type, f.decimals, dec)
    }
    rows.push(row)
  }
  const yy = b[1]
  const updated = b[2] >= 1 && b[2] <= 12 && b[3] >= 1 && b[3] <= 31 ? `${yy < 100 ? 1900 + yy : yy}-${String(b[2]).padStart(2, '0')}-${String(b[3]).padStart(2, '0')}` : undefined
  return { version, fields, rows, encoding, encodingFrom: from, deleted, total: n, updated }
}

function ascii(b: Uint8Array, s: number, len: number): string {
  let out = ''
  for (let i = 0; i < len; i++) out += String.fromCharCode(b[s + i])
  return out
}

function cell(b: Uint8Array, v: DataView, s: number, len: number, type: string, dec: number, d: TextDecoder): unknown {
  switch (type) {
    case 'N':
    case 'F': {
      const t = ascii(b, s, len).trim()
      if (!t || /^\*+$/.test(t)) return null
      const x = Number(t)
      return Number.isFinite(x) ? x : t
    }
    case 'L': {
      const c = String.fromCharCode(b[s]).toUpperCase()
      return 'TY'.includes(c) ? true : 'FN'.includes(c) ? false : null
    }
    case 'D': {
      const t = ascii(b, s, len).trim()
      return /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : t || null
    }
    case 'I':
    case '+':
      return len >= 4 ? v.getInt32(s, true) : null
    case 'O':
      return len >= 8 ? v.getFloat64(s, true) : null
    case 'Y':
      return len >= 8 ? Number(v.getBigInt64(s, true)) / 10000 : null
    case 'T':
    case '@': {
      if (len < 8) return null
      const day = v.getInt32(s, true)
      const ms = v.getInt32(s + 4, true)
      if (!day) return null
      const t = (day - 2440588) * 86400000 + ms
      return Number.isFinite(t) ? new Date(t).toISOString().replace('.000Z', 'Z') : null
    }
    case 'M':
    case 'B':
    case 'G': {
      const t = len === 4 ? String(v.getInt32(s, true)) : ascii(b, s, len).trim()
      return t && t !== '0' ? `(memo ${t})` : null
    }
    default: {
      // C and anything else: text in the table's code page, padded with spaces or NULs
      let e = s + len
      while (e > s && (b[e - 1] === 0x20 || b[e - 1] === 0)) e--
      let st = s
      while (st < e && b[st] === 0x20) st++
      let hi = false
      for (let i = st; i < e; i++) if (b[i] >= 0x80) {
        hi = true
        break
      }
      return hi ? d.decode(b.subarray(st, e)) : ascii(b, st, e - st)
    }
  }
}

/** UTF-8 when all text cells decode as UTF-8, else CP949 when it decodes without errors, else Windows-1252. */
function guessEncoding(b: Uint8Array, headerLen: number, recLen: number, n: number, fields: { type: string; length: number; offset: number; name: Uint8Array }[]): string {
  const parts: Uint8Array[] = fields.map((f) => f.name)
  const lim = Math.min(n, 2000)
  for (let r = 0; r < lim; r++) {
    for (const f of fields) {
      if (f.type !== 'C') continue
      const s = headerLen + r * recLen + f.offset
      parts.push(b.subarray(s, Math.min(b.byteLength, s + f.length)))
    }
  }
  let anyHigh = false
  for (const p of parts) for (const x of p) if (x >= 0x80) anyHigh = true
  if (!anyHigh) return 'utf-8'
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  // Cells are cut at byte widths, so a trailing partial sequence is tolerated.
  const okUtf8 = parts.every((p) => {
    try {
      utf8.decode(p, { stream: true })
      utf8.decode()
      return true
    } catch {
      return false
    }
  })
  if (okUtf8) return 'utf-8'
  const kr = new TextDecoder('euc-kr')
  const bad = parts.reduce((a, p) => a + (kr.decode(p).match(/\uFFFD/g)?.length ?? 0), 0)
  return bad === 0 ? 'euc-kr' : 'windows-1252'
}

// ---------------------------------------------------------------------------------------------
// The whole set

export interface ShapefileParts {
  shp?: Uint8Array | null
  shx?: Uint8Array | null
  dbf?: Uint8Array | null
  prj?: Uint8Array | null
  cpg?: Uint8Array | null
  /** Layer name (the file's base name). */
  name: string
  /** Forced .dbf encoding. */
  encoding?: string
}

export function readShapefile(p: ShapefileParts, tr: Tr): { layer: Layer; info: [string, string][]; notes: string[]; dbf?: DbfTable } {
  const notes: string[] = []
  const info: [string, string][] = []
  const shp = p.shp ? readShp(p.shp, p.shx ?? null, tr) : null
  let dbf: DbfTable | undefined
  if (p.dbf) {
    try {
      dbf = readDbf(p.dbf, tr, { cpg: p.cpg ? new TextDecoder().decode(p.cpg) : undefined, forced: p.encoding })
    } catch (e) {
      if (!shp) throw e
      notes.push(tr(`.dbf를 읽을 수 없어 속성 없이 표시합니다 (${(e as Error).message}).`, `The .dbf cannot be read; showing geometry without attributes (${(e as Error).message}).`))
    }
  }
  let crs: Crs | null = null
  if (p.prj) {
    const wkt = new TextDecoder().decode(p.prj).trim()
    crs = crsFromWkt(wkt)
    if (crs) info.push([tr('좌표계 (.prj)', 'CRS (.prj)'), crs.label])
  }
  const features: Feature[] = []
  if (shp) {
    for (let i = 0; i < shp.geoms.length; i++) {
      const props = dbf?.rows[i] ?? {}
      features.push({ geom: shp.geoms[i], props, name: nameOf(props) })
    }
    if (dbf && dbf.total !== shp.total) notes.push(tr(`.shp 도형 ${shp.total}개와 .dbf 레코드 ${dbf.total}개의 수가 다릅니다.`, `The .shp has ${shp.total} shapes but the .dbf has ${dbf.total} records.`))
    if (shp.bad) notes.push(tr(`손상된 레코드 ${shp.bad}개를 건너뛰었습니다.`, `${shp.bad} damaged record(s) skipped.`))
    const h = shp.header
    info.unshift(
      [tr('도형 유형', 'Shape type'), SHAPE_TYPES[h.type] + (h.type === 31 ? tr(' (면과 삼각형을 평면으로 표시)', ' (faces and triangles drawn flat)') : '')],
      [tr('레코드', 'Records'), shp.total.toLocaleString()],
      [tr('범위', 'Extent'), h.box.map((x) => (Number.isFinite(x) ? +x.toFixed(6) : x)).join(', ')]
    )
    if (h.z) info.push(['Z', `${fmtR(h.z[0])} … ${fmtR(h.z[1])}`])
    if (h.m && h.m[0] > -1e38) info.push(['M', `${fmtR(h.m[0])} … ${fmtR(h.m[1])}`])
    info.push(['.shx', p.shx ? (shp.shxUsed ? tr('사용', 'used') : tr('맞지 않아 무시', 'does not match, ignored')) : tr('없음', 'not supplied')])
  } else if (dbf) {
    for (const r of dbf.rows) features.push({ geom: null, props: r, name: nameOf(r) })
  }
  if (dbf) {
    const from = { cpg: '.cpg', ldid: tr('언어 드라이버 ID', 'language driver id'), guess: tr('자동 판별', 'detected'), forced: tr('사용자 선택', 'chosen') }[dbf.encodingFrom]
    info.push(['dBase', `0x${dbf.version.toString(16).padStart(2, '0')} · ${tr('필드', 'fields')} ${dbf.fields.length} · ${tr('레코드', 'records')} ${dbf.total.toLocaleString()}${dbf.deleted ? ` · ${tr('삭제 표시', 'deleted')} ${dbf.deleted}` : ''}`])
    info.push([tr('인코딩', 'Encoding'), `${dbf.encoding.toUpperCase()} (${from})`])
    if (dbf.updated) info.push([tr('수정일 (.dbf)', 'Updated (.dbf)'), dbf.updated])
  }
  const layer: Layer = {
    name: p.name,
    features,
    fields: dbf ? dbf.fields.map((f) => ({ name: f.name, type: `${f.type}(${f.length}${f.decimals ? ',' + f.decimals : ''})` })) : [],
    crs,
    visible: true,
    color: paletteColor(0),
    notes: [],
    kind: shp ? 'vector' : 'table',
    total: shp ? shp.total : dbf?.total
  }
  layer.geomType = shp ? SHAPE_TYPES[shp.header.type] : undefined
  if (shp && !layer.geomType) layer.geomType = layerKind(features)
  return { layer, info, notes, dbf }
}

const fmtR = (x: number) => (Number.isFinite(x) ? String(+x.toFixed(3)) : '—')
