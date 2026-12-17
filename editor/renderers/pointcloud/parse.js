// Point-cloud readers: PCD (Point Cloud Library; ascii, binary, binary_compressed with LZF), LAS 1.0–1.4
// (point data formats 0–10, extra bytes, VLRs and EVLRs, GeoTIFF keys and WKT), point-only PLY, and the
// record decoding for LAZ (decompressed by laz-perf in worker.js). Plain JavaScript so it runs in a module
// worker without a transpile step (types in parse.d.ts). Everything is read defensively: damaged files
// throw a CloudError with a short code; nothing is evaluated.
//
// Every reader returns a Cloud: positions relative to `origin` (float64 offsets keep projected coordinates
// precise in float32), optional 8-bit RGB, scalar fields for the colour modes, per-field statistics over
// all points in the file, header rows and notes (Korean and English). At most `maxPoints` points are
// kept, chosen uniformly over the file.

export class CloudError extends Error {
  constructor(code, en, ko) {
    super(en)
    this.name = 'CloudError'
    this.code = code
    this.ko = ko ?? en
  }
}

const fail = (code, en, ko) => {
  throw new CloudError(code, en, ko)
}

/** ASPRS standard point classes (LAS 1.4 R15), Korean and English, with display colours. */
export const ASPRS_CLASSES = {
  0: ['생성됨, 분류 안 됨', 'Created, never classified', '#9e9e9e'],
  1: ['미분류', 'Unclassified', '#bdbdbd'],
  2: ['지면', 'Ground', '#a0703c'],
  3: ['낮은 식생', 'Low vegetation', '#9ccc65'],
  4: ['중간 식생', 'Medium vegetation', '#4caf50'],
  5: ['높은 식생', 'High vegetation', '#1b7a2e'],
  6: ['건물', 'Building', '#e4572e'],
  7: ['낮은 점 (노이즈)', 'Low point (noise)', '#e040fb'],
  8: ['모델 키포인트 (1.0–1.3)', 'Model key-point (1.0–1.3)', '#ffd54f'],
  9: ['물', 'Water', '#2e86de'],
  10: ['철도', 'Rail', '#795548'],
  11: ['도로 면', 'Road surface', '#616161'],
  12: ['겹침 (1.0–1.3)', 'Overlap (1.0–1.3)', '#ffb74d'],
  13: ['전선 – 보호선', 'Wire – guard (shield)', '#ffee58'],
  14: ['전선 – 도체', 'Wire – conductor (phase)', '#fdd835'],
  15: ['송전탑', 'Transmission tower', '#8d6e63'],
  16: ['전선 연결부 (애자)', 'Wire-structure connector', '#ff7043'],
  17: ['교량 상판', 'Bridge deck', '#90a4ae'],
  18: ['높은 노이즈', 'High noise', '#ab47bc']
}

// ---------------------------------------------------------------------------------------------------
// Shared helpers

/** Picks `cap` of `total` indices evenly: keep(i) is true for exactly min(cap, total) indices. */
export function sampler(total, cap) {
  if (total <= cap) return () => true
  const ratio = cap / total
  return (i) => Math.floor((i + 1) * ratio) > Math.floor(i * ratio)
}

class Stat {
  constructor(name, unit) {
    this.name = name
    this.unit = unit
    this.min = Infinity
    this.max = -Infinity
    this.n = 0
  }
  add(v) {
    if (v !== v || v === Infinity || v === -Infinity) return
    if (v < this.min) this.min = v
    if (v > this.max) this.max = v
    this.n++
  }
  out() {
    return { name: this.name, min: this.n ? this.min : null, max: this.n ? this.max : null, unit: this.unit }
  }
}

/** Collects kept points: positions relative to the origin, colours, scalar fields. */
class Builder {
  constructor(cap, origin, scalarDefs, hasRgb) {
    this.cap = cap
    this.origin = origin
    this.n = 0
    this.position = new Float32Array(cap * 3)
    this.rgb = hasRgb ? new Uint8Array(cap * 3) : null
    this.scalars = scalarDefs.map((d) => ({ ...d, values: new Float32Array(cap) }))
  }
  push(x, y, z) {
    const i = this.n++
    this.position[i * 3] = x - this.origin[0]
    this.position[i * 3 + 1] = y - this.origin[1]
    this.position[i * 3 + 2] = z - this.origin[2]
    return i
  }
  finish() {
    const n = this.n
    return {
      position: this.position.subarray(0, n * 3).slice(),
      rgb: this.rgb ? this.rgb.subarray(0, n * 3).slice() : null,
      scalars: this.scalars.map((s) => ({ ...s, values: s.values.subarray(0, n).slice() })),
      count: n
    }
  }
}

function bounds(position, origin, n) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const v = position[i * 3 + k]
      if (v < min[k]) min[k] = v
      if (v > max[k]) max[k] = v
    }
  }
  if (!n) return { min: [0, 0, 0], max: [0, 0, 0] }
  return { min: min.map((v, k) => v + origin[k]), max: max.map((v, k) => v + origin[k]) }
}

const latin1 = (b) => {
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 8192)))
  return s
}
/** A NUL-terminated ASCII field. */
const cstr = (b) => {
  const z = b.indexOf(0)
  return latin1(z < 0 ? b : b.subarray(0, z)).replace(/[\x00-\x08\x0e-\x1f]/g, '').trim()
}
const fmt = (v, d = 3) => (Number.isFinite(v) ? (Math.abs(v) >= 1e6 || Number.isInteger(v) ? String(v) : v.toFixed(d)) : String(v))

/** Splits a file into a ready Cloud for the viewer. */
function finishCloud(format, label, b, info) {
  const out = b.finish()
  const cloud = {
    format,
    label,
    total: info.total,
    count: out.count,
    invalid: info.invalid ?? 0,
    origin: b.origin,
    position: out.position,
    rgb: out.rgb,
    scalars: out.scalars,
    stats: info.stats,
    header: info.header,
    vlrs: info.vlrs ?? [],
    crs: info.crs ?? null,
    notes: info.notes ?? [],
    bounds: bounds(out.position, b.origin, out.count),
    zUp: info.zUp ?? true,
    cameraFrame: !!info.cameraFrame,
    units: info.units
  }
  return cloud
}

/** The ArrayBuffers a cloud holds, for postMessage transfer. */
export function transferables(cloud) {
  const out = [cloud.position.buffer]
  if (cloud.rgb) out.push(cloud.rgb.buffer)
  for (const s of cloud.scalars) out.push(s.values.buffer)
  return out
}

// ---------------------------------------------------------------------------------------------------
// LZF (liblzf), used by PCD binary_compressed

/** Decompresses LZF into exactly `size` bytes; throws on corrupt input. */
export function lzfDecompress(src, size) {
  const out = new Uint8Array(size)
  let ip = 0
  let op = 0
  const n = src.length
  while (ip < n) {
    const ctrl = src[ip++]
    if (ctrl < 32) {
      const len = ctrl + 1
      if (op + len > size || ip + len > n) fail('pcd-lzf', 'The compressed PCD data is damaged.', '압축된 PCD 데이터가 손상되었습니다.')
      out.set(src.subarray(ip, ip + len), op)
      ip += len
      op += len
    } else {
      let len = ctrl >> 5
      if (len === 7) {
        if (ip >= n) fail('pcd-lzf', 'The compressed PCD data is damaged.', '압축된 PCD 데이터가 손상되었습니다.')
        len += src[ip++]
      }
      if (ip >= n) fail('pcd-lzf', 'The compressed PCD data is damaged.', '압축된 PCD 데이터가 손상되었습니다.')
      let ref = op - ((ctrl & 0x1f) << 8) - 1 - src[ip++]
      len += 2
      if (ref < 0 || op + len > size) fail('pcd-lzf', 'The compressed PCD data is damaged.', '압축된 PCD 데이터가 손상되었습니다.')
      while (len--) out[op++] = out[ref++]
    }
  }
  if (op !== size) fail('pcd-lzf', 'The compressed PCD data is cut short.', '압축된 PCD 데이터가 잘렸습니다.')
  return out
}

// ---------------------------------------------------------------------------------------------------
// PCD

const PCD_SKIP_MODES = /^(x|y|z|rgb|rgba|normal_[xyz]|_)$/

/** Reads the PCD header; returns its fields and where the data starts. */
export function parsePcdHeader(bytes) {
  const head = latin1(bytes.subarray(0, Math.min(bytes.length, 65536)))
  const h = { version: '', fields: [], sizes: [], types: [], counts: [], width: 0, height: 1, viewpoint: null, points: -1, data: '', dataOffset: 0 }
  let pos = 0
  for (;;) {
    const nl = head.indexOf('\n', pos)
    if (nl < 0) fail('pcd-header', 'The PCD header has no DATA line.', 'PCD 헤더에 DATA 줄이 없습니다.')
    const line = head.slice(pos, nl).replace(/\r$/, '').trim()
    pos = nl + 1
    if (!line || line.startsWith('#')) continue
    const [key, ...rest] = line.split(/\s+/)
    const k = key.toUpperCase()
    if (k === 'VERSION') h.version = rest.join(' ')
    else if (k === 'FIELDS' || k === 'COLUMNS') h.fields = rest
    else if (k === 'SIZE') h.sizes = rest.map(Number)
    else if (k === 'TYPE') h.types = rest.map((t) => t.toUpperCase())
    else if (k === 'COUNT') h.counts = rest.map(Number)
    else if (k === 'WIDTH') h.width = Number(rest[0])
    else if (k === 'HEIGHT') h.height = Number(rest[0])
    else if (k === 'VIEWPOINT') h.viewpoint = rest.map(Number)
    else if (k === 'POINTS') h.points = Number(rest[0])
    else if (k === 'DATA') {
      h.data = (rest[0] ?? '').toLowerCase()
      h.dataOffset = pos
      break
    } else fail('pcd-header', `Unknown PCD header line "${key}".`, `알 수 없는 PCD 헤더 줄 "${key}"`)
  }
  const nf = h.fields.length
  if (!nf) fail('pcd-header', 'The PCD header lists no FIELDS.', 'PCD 헤더에 FIELDS가 없습니다.')
  if (!h.counts.length) h.counts = h.fields.map(() => 1)
  if (!h.types.length && h.data === 'ascii') h.types = h.fields.map(() => 'F')
  if (!h.sizes.length && h.data === 'ascii') h.sizes = h.fields.map(() => 4)
  if (h.sizes.length !== nf || h.types.length !== nf || h.counts.length !== nf)
    fail('pcd-header', 'The PCD header’s FIELDS, SIZE, TYPE and COUNT do not match.', 'PCD 헤더의 FIELDS, SIZE, TYPE, COUNT 개수가 맞지 않습니다.')
  for (let i = 0; i < nf; i++) {
    const t = h.types[i]
    const s = h.sizes[i]
    const ok = (t === 'F' && (s === 4 || s === 8)) || ((t === 'I' || t === 'U') && (s === 1 || s === 2 || s === 4 || s === 8))
    if (!ok || !(h.counts[i] >= 1 && h.counts[i] <= 4096))
      fail('pcd-header', `Unsupported PCD field ${h.fields[i]} (TYPE ${t}, SIZE ${s}).`, `지원하지 않는 PCD 필드 ${h.fields[i]} (TYPE ${t}, SIZE ${s})`)
  }
  if (!(h.width >= 0) || !(h.height >= 1)) fail('pcd-header', 'The PCD WIDTH/HEIGHT are invalid.', 'PCD WIDTH/HEIGHT 값이 잘못되었습니다.')
  if (h.points < 0) h.points = h.width * h.height
  if (!Number.isSafeInteger(h.points)) fail('pcd-header', 'The PCD POINTS count is invalid.', 'PCD POINTS 값이 잘못되었습니다.')
  if (!['ascii', 'binary', 'binary_compressed'].includes(h.data)) fail('pcd-data', `Unsupported PCD DATA type "${h.data}".`, `지원하지 않는 PCD DATA 형식 "${h.data}"`)
  for (const a of ['x', 'y', 'z']) if (!h.fields.includes(a)) fail('pcd-xyz', 'This PCD file has no x, y, z fields.', '이 PCD 파일에는 x, y, z 필드가 없습니다.')
  return h
}

function pcdReader(type, size) {
  if (type === 'F') return size === 4 ? (dv, o) => dv.getFloat32(o, true) : (dv, o) => dv.getFloat64(o, true)
  if (type === 'U') return size === 1 ? (dv, o) => dv.getUint8(o) : size === 2 ? (dv, o) => dv.getUint16(o, true) : size === 4 ? (dv, o) => dv.getUint32(o, true) : (dv, o) => Number(dv.getBigUint64(o, true))
  return size === 1 ? (dv, o) => dv.getInt8(o) : size === 2 ? (dv, o) => dv.getInt16(o, true) : size === 4 ? (dv, o) => dv.getInt32(o, true) : (dv, o) => Number(dv.getBigInt64(o, true))
}

export function parsePCD(bytes, maxPoints = 3_000_000) {
  const h = parsePcdHeader(bytes)
  const nf = h.fields.length
  const idx = (name) => h.fields.indexOf(name)
  const ix = idx('x'), iy = idx('y'), iz = idx('z')
  const irgb = idx('rgb') >= 0 ? idx('rgb') : idx('rgba')
  const hasRgb = irgb >= 0 && h.sizes[irgb] === 4
  const total = h.points
  // scalar colour modes: single-valued fields other than coordinates, colour and normals
  const scalarFields = []
  for (let f = 0; f < nf; f++) {
    if (h.counts[f] !== 1 || PCD_SKIP_MODES.test(h.fields[f]) || f === irgb) continue
    const name = h.fields[f]
    const categorical = /^(label|class|classification|segment|instance|object|ring|id)$/i.test(name) && h.types[f] !== 'F'
    if (scalarFields.length < 8) scalarFields.push({ f, def: { key: name, name, categorical } })
  }
  const stats = []
  const statOf = []
  for (let f = 0; f < nf; f++) {
    if (f === irgb && hasRgb) continue
    for (let c = 0; c < Math.min(h.counts[f], 4); c++) {
      const s = new Stat(h.counts[f] > 1 ? `${h.fields[f]}[${c}]` : h.fields[f])
      stats.push(s)
      statOf.push([f, c, s])
    }
  }
  const keep = sampler(total, maxPoints)
  // origin: the first finite point, rounded, keeps float32 positions precise
  let origin = null
  let b = null
  let invalid = 0
  let rgbBits = 0
  const onPoint = (i, get, getRgb) => {
    for (const [f, c, s] of statOf) s.add(get(f, c))
    const x = get(ix, 0), y = get(iy, 0), z = get(iz, 0)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      invalid++
      return
    }
    if (!keep(i)) return
    if (!origin) {
      origin = [roundOrigin(x), roundOrigin(y), roundOrigin(z)]
      b = new Builder(Math.min(maxPoints, total), origin, scalarFields.map((s) => s.def), hasRgb)
    }
    if (b.n >= b.cap) return
    const k = b.push(x, y, z)
    if (hasRgb) {
      rgbBits = getRgb()
      b.rgb[k * 3] = (rgbBits >>> 16) & 255
      b.rgb[k * 3 + 1] = (rgbBits >>> 8) & 255
      b.rgb[k * 3 + 2] = rgbBits & 255
    }
    for (let s = 0; s < scalarFields.length; s++) b.scalars[s].values[k] = get(scalarFields[s].f, 0)
  }
  const notes = []
  if (h.data === 'ascii') {
    const text = new TextDecoder().decode(bytes.subarray(h.dataOffset))
    const offsets = []
    let o = 0
    for (let f = 0; f < nf; f++) offsets.push(o), (o += h.counts[f])
    const row = new Float64Array(o)
    const tok = new Array(o)
    const f32 = new Float32Array(1)
    const u32 = new Uint32Array(f32.buffer)
    let i = 0
    let p = 0
    const L = text.length
    while (p < L && i < total) {
      let e = text.indexOf('\n', p)
      if (e < 0) e = L
      const line = text.slice(p, e).trim()
      p = e + 1
      if (!line || line.startsWith('#')) continue
      const parts = line.split(/\s+/)
      if (parts.length < o) fail('pcd-ascii', `Line ${i + 1} of the PCD data has ${parts.length} values, ${o} expected.`, `PCD 데이터 ${i + 1}번째 줄의 값이 ${parts.length}개입니다 (${o}개 필요).`)
      for (let k = 0; k < o; k++) tok[k] = parts[k], (row[k] = parts[k].toLowerCase() === 'nan' ? NaN : Number(parts[k]))
      onPoint(
        i,
        (f, c) => row[offsets[f] + c],
        () => {
          const t = tok[offsets[irgb]]
          if (h.types[irgb] === 'F') {
            f32[0] = Number(t)
            return u32[0]
          }
          return Number(t) >>> 0
        }
      )
      i++
    }
    if (i < total) notes.push(['PCD 데이터가 헤더보다 짧습니다: 점 ' + i + '개만 읽었습니다.', `The PCD data is shorter than its header says: read ${i} of ${total} points.`])
  } else {
    const rec = []
    let size = 0
    for (let f = 0; f < nf; f++) rec.push(size), (size += h.sizes[f] * h.counts[f])
    const readers = h.fields.map((_, f) => pcdReader(h.types[f], h.sizes[f]))
    let dv
    let get
    let getRgb
    let base = 0
    if (h.data === 'binary') {
      const need = total * size
      const avail = bytes.length - h.dataOffset
      if (avail < need) fail('pcd-truncated', `The PCD data is cut short (${avail} of ${need} bytes).`, `PCD 데이터가 잘렸습니다 (${need}바이트 중 ${avail}바이트).`)
      dv = new DataView(bytes.buffer, bytes.byteOffset + h.dataOffset, need)
      get = (f, c) => readers[f](dv, base + rec[f] + c * h.sizes[f])
      getRgb = () => dv.getUint32(base + rec[irgb], true)
      for (let i = 0; i < total; i++) {
        base = i * size
        onPoint(i, get, getRgb)
      }
    } else {
      if (bytes.length < h.dataOffset + 8) fail('pcd-truncated', 'The compressed PCD data is cut short.', '압축된 PCD 데이터가 잘렸습니다.')
      const hd = new DataView(bytes.buffer, bytes.byteOffset + h.dataOffset, 8)
      const csize = hd.getUint32(0, true)
      const usize = hd.getUint32(4, true)
      if (usize !== total * size) fail('pcd-lzf', 'The compressed PCD data does not match its header.', '압축된 PCD 데이터 크기가 헤더와 맞지 않습니다.')
      if (h.dataOffset + 8 + csize > bytes.length) fail('pcd-truncated', 'The compressed PCD data is cut short.', '압축된 PCD 데이터가 잘렸습니다.')
      const raw = lzfDecompress(bytes.subarray(h.dataOffset + 8, h.dataOffset + 8 + csize), usize)
      dv = new DataView(raw.buffer)
      // column-major: every field's values for all points, field after field
      const colStart = []
      let o = 0
      for (let f = 0; f < nf; f++) colStart.push(o), (o += h.sizes[f] * h.counts[f] * total)
      let i = 0
      get = (f, c) => readers[f](dv, colStart[f] + (i * h.counts[f] + c) * h.sizes[f])
      getRgb = () => dv.getUint32(colStart[irgb] + i * h.counts[irgb] * 4, true)
      for (; i < total; i++) onPoint(i, get, getRgb)
    }
  }
  if (!b) b = new Builder(0, [0, 0, 0], scalarFields.map((s) => s.def), hasRgb)
  const header = [
    ['VERSION', h.version || '—'],
    ['FIELDS', h.fields.map((f, i) => `${f}${h.counts[i] > 1 ? `[${h.counts[i]}]` : ''}:${h.types[i]}${h.sizes[i] * 8}`).join(' ')],
    ['WIDTH × HEIGHT', `${h.width} × ${h.height}${h.height > 1 ? ' (organized)' : ''}`],
    ['POINTS', String(total)],
    ['DATA', h.data],
    ['VIEWPOINT', h.viewpoint ? h.viewpoint.join(' ') : '—']
  ]
  if (h.height > 1) notes.push([`정렬된(organized) 점군 ${h.width} × ${h.height}`, `Organized cloud, ${h.width} × ${h.height}`])
  if (invalid) notes.push([`좌표가 NaN인 점 ${invalid.toLocaleString()}개는 표시하지 않습니다.`, `${invalid.toLocaleString()} points with NaN coordinates are not shown.`])
  return finishCloud('PCD', `PCD ${h.version ? 'v' + h.version.replace(/^\./, '') : ''} · ${h.data}`.replace('  ', ' '), b, {
    total,
    invalid,
    stats: stats.map((s) => s.out()),
    header,
    notes,
    // organized clouds come from depth cameras: x right, y down, z forward
    zUp: h.height <= 1,
    cameraFrame: h.height > 1
  })
}

function roundOrigin(v) {
  const a = Math.abs(v)
  if (a < 1000) return 0
  const step = 10 ** Math.floor(Math.log10(a) - 1)
  return Math.round(v / step) * step
}

// ---------------------------------------------------------------------------------------------------
// LAS

/** Standard record sizes of point data formats 0–10. */
const LAS_BASE = [20, 28, 26, 34, 57, 63, 30, 36, 38, 59, 67]

export function parseLasHeader(bytes) {
  if (bytes.length < 227) fail('las-truncated', 'The LAS header is cut short.', 'LAS 헤더가 잘렸습니다.')
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  if (latin1(bytes.subarray(0, 4)) !== 'LASF') fail('las-magic', 'This is not a LAS file (no LASF signature).', 'LAS 파일이 아닙니다 (LASF 서명이 없음).')
  const h = {
    fileSourceId: dv.getUint16(4, true),
    globalEncoding: dv.getUint16(6, true),
    guid: [...bytes.subarray(8, 24)].map((x) => x.toString(16).padStart(2, '0')).join(''),
    major: bytes[24],
    minor: bytes[25],
    system: cstr(bytes.subarray(26, 58)),
    software: cstr(bytes.subarray(58, 90)),
    day: dv.getUint16(90, true),
    year: dv.getUint16(92, true),
    headerSize: dv.getUint16(94, true),
    pointOffset: dv.getUint32(96, true),
    numVlrs: dv.getUint32(100, true),
    formatByte: bytes[104],
    recordLength: dv.getUint16(105, true),
    count: dv.getUint32(107, true),
    byReturn: [0, 1, 2, 3, 4].map((k) => dv.getUint32(111 + k * 4, true)),
    scale: [dv.getFloat64(131, true), dv.getFloat64(139, true), dv.getFloat64(147, true)],
    offset: [dv.getFloat64(155, true), dv.getFloat64(163, true), dv.getFloat64(171, true)],
    max: [dv.getFloat64(179, true), dv.getFloat64(195, true), dv.getFloat64(211, true)],
    min: [dv.getFloat64(187, true), dv.getFloat64(203, true), dv.getFloat64(219, true)],
    waveformStart: 0,
    evlrStart: 0,
    numEvlrs: 0
  }
  if (h.major !== 1 || h.minor > 4) fail('las-version', `LAS version ${h.major}.${h.minor} is not supported.`, `LAS ${h.major}.${h.minor} 버전은 지원하지 않습니다.`)
  h.compressed = (h.formatByte & 0x80) !== 0
  h.format = h.formatByte & 0x3f
  if (h.format > 10) fail('las-format', `Point data format ${h.format} is not supported.`, `점 데이터 형식 ${h.format}은 지원하지 않습니다.`)
  if (h.headerSize < 227 || h.headerSize > bytes.length) fail('las-truncated', 'The LAS header is cut short.', 'LAS 헤더가 잘렸습니다.')
  if (h.minor >= 3 && h.headerSize >= 235) h.waveformStart = Number(dv.getBigUint64(227, true))
  if (h.minor >= 4 && h.headerSize >= 375) {
    h.evlrStart = Number(dv.getBigUint64(235, true))
    h.numEvlrs = dv.getUint32(243, true)
    const c64 = Number(dv.getBigUint64(247, true))
    if (c64 > 0 || h.count === 0) h.count = c64
    h.byReturn = Array.from({ length: 15 }, (_, k) => Number(dv.getBigUint64(255 + k * 8, true)))
  }
  if (h.recordLength < LAS_BASE[h.format]) fail('las-format', `The point record length (${h.recordLength}) is too short for format ${h.format}.`, `점 레코드 길이(${h.recordLength})가 형식 ${h.format}에 비해 짧습니다.`)
  if (!h.scale.every((s) => Number.isFinite(s) && s !== 0) || !h.offset.every(Number.isFinite)) fail('las-scale', 'The LAS scale or offset is invalid.', 'LAS 축척 또는 오프셋이 잘못되었습니다.')
  return h
}

const GEOKEY_NAMES = {
  1024: 'GTModelType', 1025: 'GTRasterType', 1026: 'GTCitation', 2048: 'GeographicType', 2049: 'GeogCitation', 2050: 'GeogGeodeticDatum',
  2051: 'GeogPrimeMeridian', 2052: 'GeogLinearUnits', 2054: 'GeogAngularUnits', 2056: 'GeogEllipsoid', 3072: 'ProjectedCSType',
  3073: 'PCSCitation', 3074: 'Projection', 3075: 'ProjCoordTrans', 3076: 'ProjLinearUnits', 4096: 'VerticalCSType', 4097: 'VerticalCitation',
  4098: 'VerticalDatum', 4099: 'VerticalUnits'
}
const UNIT_NAMES = { 9001: 'metre', 9002: 'foot', 9003: 'US survey foot', 9102: 'degree' }

/** Describes a GeoKeyDirectory (with its double and ASCII parameters) as lines. */
export function describeGeoKeys(dir, doubles, ascii) {
  const lines = []
  if (dir.length < 4) return lines
  const n = Math.min(dir[3], (dir.length - 4) >> 2)
  for (let k = 0; k < n; k++) {
    const [id, loc, count, off] = dir.slice(4 + k * 4, 8 + k * 4)
    const name = GEOKEY_NAMES[id] ?? `Key ${id}`
    let value
    if (loc === 0) {
      value = String(off)
      if (id === 1024) value += off === 1 ? ' (projected)' : off === 2 ? ' (geographic)' : off === 3 ? ' (geocentric)' : ''
      else if (id === 3072 || id === 2048 || id === 4096) value = off === 32767 ? '32767 (user-defined)' : `EPSG:${off}`
      else if (UNIT_NAMES[off]) value += ` (${UNIT_NAMES[off]})`
    } else if (loc === 34737 && ascii) value = ascii.slice(off, off + count).replace(/\|$/, '').replace(/\|/g, '; ')
    else if (loc === 34736 && doubles) value = Array.from(doubles.slice(off, off + count)).join(', ')
    else value = `(tag ${loc}, ${count} @ ${off})`
    lines.push(`${name} = ${value}`)
  }
  return lines
}

/** Reads the VLRs and EVLRs: a list for the table, the extra-bytes layout, the CRS text, the LASzip VLR. */
export function parseLasVlrs(bytes, h) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const vlrs = []
  const read = (pos, extended) => {
    const hs = extended ? 60 : 54
    if (pos + hs > bytes.length) return null
    const user = cstr(bytes.subarray(pos + 2, pos + 18))
    const id = dv.getUint16(pos + 18, true)
    const length = extended ? Number(dv.getBigUint64(pos + 20, true)) : dv.getUint16(pos + 20, true)
    const description = cstr(bytes.subarray(pos + (extended ? 28 : 22), pos + (extended ? 60 : 54)))
    const start = pos + hs
    const avail = Math.max(0, Math.min(length, bytes.length - start))
    return { user, id, description, length, extended, data: bytes.subarray(start, start + avail), next: start + length }
  }
  let pos = h.headerSize
  for (let k = 0; k < h.numVlrs && k < 10000; k++) {
    const v = read(pos, false)
    if (!v) {
      vlrs.truncated = true
      break
    }
    vlrs.push(v)
    pos = v.next
  }
  if (h.evlrStart > 0 && h.numEvlrs > 0) {
    pos = h.evlrStart
    for (let k = 0; k < h.numEvlrs && k < 10000; k++) {
      const v = read(pos, true)
      if (!v) break
      vlrs.push(v)
      pos = v.next
    }
  }
  let geoDir = null, geoDoubles = null, geoAscii = null, wkt = null, extra = [], laszip = null, classNames = null
  for (const v of vlrs) {
    if (v.user === 'LASF_Projection') {
      if (v.id === 34735 && v.data.length >= 8) geoDir = Array.from({ length: v.data.length >> 1 }, (_, i) => v.data[i * 2] | (v.data[i * 2 + 1] << 8))
      else if (v.id === 34736) geoDoubles = new Float64Array(v.data.slice(0, v.data.length & ~7).buffer)
      else if (v.id === 34737) geoAscii = cstr(v.data) || latin1(v.data).replace(/\0+$/, '')
      else if (v.id === 2112 || v.id === 2111) wkt = cstr(v.data)
      v.text = v.id === 34737 ? geoAscii : v.id === 2112 || v.id === 2111 ? cstr(v.data) : undefined
    } else if (v.user === 'LASF_Spec') {
      if (v.id === 4) extra = parseExtraBytes(v.data)
      else if (v.id === 3) v.text = cstr(v.data)
      else if (v.id === 0) {
        classNames = {}
        for (let i = 0; i + 16 <= v.data.length; i += 16) {
          const name = cstr(v.data.subarray(i + 1, i + 16))
          if (name) classNames[v.data[i]] = name
        }
      }
    } else if (v.user === 'laszip encoded' && v.id === 22204) laszip = v
  }
  const geo = geoDir ? describeGeoKeys(geoDir, geoDoubles, geoAscii) : []
  const crs = wkt || (geo.length ? geo.join('\n') : null)
  return { vlrs: vlrs.map(({ data, next, ...rest }) => ({ ...rest, text: rest.text ?? undefined, size: data.length })), truncated: !!vlrs.truncated, extra, crs, laszip, classNames }
}

const EB_TYPES = [
  null,
  [1, 'u8'], [1, 'i8'], [2, 'u16'], [2, 'i16'], [4, 'u32'], [4, 'i32'], [8, 'u64'], [8, 'i64'], [4, 'f32'], [8, 'f64']
]

/** Extra-bytes descriptors (LAS 1.4, LASF_Spec record 4): name, type, byte size, scale and offset. */
export function parseExtraBytes(data) {
  const dv = new DataView(data.buffer, data.byteOffset, data.length)
  const out = []
  let pos = 0
  for (let i = 0; i + 192 <= data.length; i += 192) {
    const type = data[i + 2]
    const options = data[i + 3]
    const name = cstr(data.subarray(i + 4, i + 36)) || `extra_${out.length}`
    const description = cstr(data.subarray(i + 160, i + 192))
    let size, kind, dims = 1
    if (type === 0) {
      size = options
      kind = null
    } else if (type <= 10) {
      ;[size, kind] = EB_TYPES[type]
    } else if (type <= 30) {
      // deprecated 2- and 3-element arrays
      const base = ((type - 11) % 10) + 1
      dims = type <= 20 ? 2 : 3
      ;[size, kind] = EB_TYPES[base]
      size *= dims
    } else break
    const scale = options & 8 ? dv.getFloat64(i + 112, true) : 1
    const offset = options & 16 ? dv.getFloat64(i + 136, true) : 0
    out.push({ name, description, type, kind, size, dims, scale, offset, at: pos })
    pos += size
  }
  return out
}

function ebReader(kind) {
  switch (kind) {
    case 'u8': return (dv, o) => dv.getUint8(o)
    case 'i8': return (dv, o) => dv.getInt8(o)
    case 'u16': return (dv, o) => dv.getUint16(o, true)
    case 'i16': return (dv, o) => dv.getInt16(o, true)
    case 'u32': return (dv, o) => dv.getUint32(o, true)
    case 'i32': return (dv, o) => dv.getInt32(o, true)
    case 'u64': return (dv, o) => Number(dv.getBigUint64(o, true))
    case 'i64': return (dv, o) => Number(dv.getBigInt64(o, true))
    case 'f32': return (dv, o) => dv.getFloat32(o, true)
    case 'f64': return (dv, o) => dv.getFloat64(o, true)
  }
  return null
}

/** Offsets of the fields of a LAS point record. */
function lasLayout(format) {
  const legacy = format < 6
  const L = { legacy, gps: -1, rgb: -1, nir: -1 }
  if (legacy) {
    if (format === 1 || format === 3 || format === 4 || format === 5) L.gps = 20
    if (format === 2) L.rgb = 20
    if (format === 3 || format === 5) L.rgb = 28
  } else {
    L.gps = 22
    if (format === 7 || format === 8 || format === 10) L.rgb = 30
    if (format === 8 || format === 10) L.nir = 36
  }
  return L
}

/** Decodes LAS point records. `record(i)` returns [DataView, byteOffset] of point i's record (an
 *  uncompressed file, or laz-perf's output buffer). Two passes are not needed: colours are scaled from
 *  16 to 8 bits afterwards when any value exceeds 255. */
export function decodeLasPoints(h, info, count, record, maxPoints, label, onProgress) {
  const L = lasLayout(h.format)
  const extraBase = LAS_BASE[h.format]
  const extra = info.extra.filter((e) => e.at + e.size <= h.recordLength - extraBase)
  const keep = sampler(count, maxPoints)
  const origin = h.min.every(Number.isFinite) && h.max.every(Number.isFinite)
    ? [roundOrigin((h.min[0] + h.max[0]) / 2), roundOrigin((h.min[1] + h.max[1]) / 2), roundOrigin((h.min[2] + h.max[2]) / 2)]
    : [0, 0, 0]
  const classLabels = {}
  for (const [k, v] of Object.entries(ASPRS_CLASSES)) classLabels[k] = [v[0], v[1]]
  if (info.classNames) for (const [k, v] of Object.entries(info.classNames)) classLabels[k] = [v, v]
  const defs = [
    { key: 'intensity', name: 'Intensity', ko: '반사 강도' },
    { key: 'classification', name: 'Classification', ko: '분류', categorical: true, labels: classLabels, colors: Object.fromEntries(Object.entries(ASPRS_CLASSES).map(([k, v]) => [k, v[2]])) },
    { key: 'return', name: 'Return number', ko: '반사 순번', categorical: true },
    ...(L.gps >= 0 ? [{ key: 'gps', name: 'GPS time', ko: 'GPS 시각' }] : []),
    ...extra.filter((e) => e.kind && e.dims === 1).slice(0, 6).map((e) => ({ key: `extra:${e.name}`, name: e.name, ko: e.name, extra: true }))
  ]
  const b = new Builder(Math.min(maxPoints, count), origin, defs, L.rgb >= 0)
  const S = {
    x: new Stat('X'), y: new Stat('Y'), z: new Stat('Z'), intensity: new Stat('Intensity'), ret: new Stat('Return number'), nret: new Stat('Number of returns'),
    cls: new Stat('Classification'), angle: new Stat(L.legacy ? 'Scan angle rank' : 'Scan angle', '°'), user: new Stat('User data'), src: new Stat('Point source ID'),
    gps: L.gps >= 0 ? new Stat('GPS time') : null, r: L.rgb >= 0 ? new Stat('Red') : null, g: L.rgb >= 0 ? new Stat('Green') : null, bl: L.rgb >= 0 ? new Stat('Blue') : null,
    nir: L.nir >= 0 ? new Stat('NIR') : null
  }
  const exStats = extra.map((e) => new Stat(e.name))
  const exReaders = extra.map((e) => ebReader(e.kind))
  const classCounts = new Float64Array(256)
  const returnCounts = new Float64Array(16)
  const rgb16 = L.rgb >= 0 ? new Uint16Array(b.cap * 3) : null
  let rgbMax = 0
  const [sx, sy, sz] = h.scale
  const [ox, oy, oz] = h.offset
  const iInt = 0, iCls = 1, iRet = 2, iGps = L.gps >= 0 ? 3 : -1
  const exStart = defs.findIndex((d) => d.extra)
  // extra-bytes fields shown as colour modes → their index in `extra`
  const exMap = extra.map((e, k) => (e.kind && e.dims === 1 ? k : -1)).filter((k) => k >= 0).slice(0, 6)
  for (let i = 0; i < count; i++) {
    const [dv, o] = record(i)
    const x = dv.getInt32(o, true) * sx + ox
    const y = dv.getInt32(o + 4, true) * sy + oy
    const z = dv.getInt32(o + 8, true) * sz + oz
    const intensity = dv.getUint16(o + 12, true)
    let ret, nret, cls, angle, user, src
    if (L.legacy) {
      const bits = dv.getUint8(o + 14)
      ret = bits & 7
      nret = (bits >> 3) & 7
      cls = dv.getUint8(o + 15) & 31
      angle = dv.getInt8(o + 16)
      user = dv.getUint8(o + 17)
      src = dv.getUint16(o + 18, true)
    } else {
      const bits = dv.getUint8(o + 14)
      ret = bits & 15
      nret = bits >> 4
      cls = dv.getUint8(o + 16)
      user = dv.getUint8(o + 17)
      angle = dv.getInt16(o + 18, true) * 0.006
      src = dv.getUint16(o + 20, true)
    }
    S.x.add(x), S.y.add(y), S.z.add(z), S.intensity.add(intensity), S.ret.add(ret), S.nret.add(nret), S.cls.add(cls), S.angle.add(angle), S.user.add(user), S.src.add(src)
    classCounts[cls]++
    returnCounts[ret & 15]++
    const gps = L.gps >= 0 ? dv.getFloat64(o + L.gps, true) : 0
    if (S.gps) S.gps.add(gps)
    let r = 0, g = 0, bl = 0
    if (L.rgb >= 0) {
      r = dv.getUint16(o + L.rgb, true)
      g = dv.getUint16(o + L.rgb + 2, true)
      bl = dv.getUint16(o + L.rgb + 4, true)
      S.r.add(r), S.g.add(g), S.bl.add(bl)
      if (r > rgbMax) rgbMax = r
      if (g > rgbMax) rgbMax = g
      if (bl > rgbMax) rgbMax = bl
    }
    if (S.nir) S.nir.add(dv.getUint16(o + L.nir, true))
    const exVals = extra.map((e, k) => {
      const rd = exReaders[k]
      const v = rd ? rd(dv, o + extraBase + e.at) * e.scale + e.offset : NaN
      exStats[k].add(v)
      return v
    })
    if (onProgress && (i & 0x3ffff) === 0 && i) onProgress(i / count)
    if (!keep(i) || b.n >= b.cap) continue
    const k = b.push(x, y, z)
    b.scalars[iInt].values[k] = intensity
    b.scalars[iCls].values[k] = cls
    b.scalars[iRet].values[k] = ret
    if (iGps >= 0) b.scalars[iGps].values[k] = gps
    if (exStart >= 0) for (let e = 0; e < exMap.length; e++) b.scalars[exStart + e].values[k] = exVals[exMap[e]]
    if (rgb16) {
      rgb16[k * 3] = r
      rgb16[k * 3 + 1] = g
      rgb16[k * 3 + 2] = bl
    }
  }
  if (rgb16) {
    // 16-bit colour (the specification) or 8-bit values written as they are
    const shift = rgbMax > 255 ? 8 : 0
    for (let k = 0; k < b.n * 3; k++) b.rgb[k] = rgb16[k] >> shift
  }
  // drop colour modes with nothing in them
  const used = new Set()
  for (let c = 0; c < 256; c++) if (classCounts[c]) used.add(c)
  const stats = [S.x, S.y, S.z, S.intensity, S.ret, S.nret, S.cls, S.angle, S.user, S.src, S.gps, S.r, S.g, S.bl, S.nir, ...exStats].filter(Boolean).map((s) => s.out())
  const classes = [...used].sort((a, b) => a - b).map((c) => ({ code: c, count: classCounts[c], ko: classLabels[c]?.[0] ?? (c >= 64 ? '사용자 정의' : '예약됨'), en: classLabels[c]?.[1] ?? (c >= 64 ? 'User definable' : 'Reserved'), color: ASPRS_CLASSES[c]?.[2] }))
  const notes = []
  if (rgb16 && rgbMax <= 255 && rgbMax > 0) notes.push(['RGB 값이 8비트(0–255)로 저장되어 있습니다.', 'RGB is stored as 8-bit values (0–255).'])
  if (info.truncated) notes.push(['VLR 목록이 잘렸습니다.', 'The VLR list is cut short.'])
  const fmtDate = h.year ? `${h.year}, day ${h.day}` : '—'
  const header = [
    ['Version', `${h.major}.${h.minor}`],
    ['Point data format', `${h.format}${h.compressed ? ' (LAZ)' : ''}`],
    ['Point record length', `${h.recordLength} bytes${h.recordLength > LAS_BASE[h.format] ? ` (+${h.recordLength - LAS_BASE[h.format]} extra)` : ''}`],
    ['Points', count.toLocaleString('en-US')],
    ['Points by return', h.byReturn.filter((v, k) => v || k < 5).join(', ')],
    ['Scale', h.scale.map((v) => String(v)).join(', ')],
    ['Offset', h.offset.map((v) => String(v)).join(', ')],
    ['Min (header)', h.min.map((v) => fmt(v)).join(', ')],
    ['Max (header)', h.max.map((v) => fmt(v)).join(', ')],
    ['System identifier', h.system || '—'],
    ['Generating software', h.software || '—'],
    ['Creation date', fmtDate],
    ['File source ID', String(h.fileSourceId)],
    ['Global encoding', `0x${h.globalEncoding.toString(16).padStart(4, '0')}${h.globalEncoding & 1 ? ' · GPS standard time' : ''}${h.globalEncoding & 16 ? ' · WKT CRS' : ''}`],
    ['GUID', /^0+$/.test(h.guid) ? '—' : h.guid],
    ['Header size', `${h.headerSize} bytes`],
    ['Offset to point data', String(h.pointOffset)],
    ['VLRs', `${h.numVlrs}${h.numEvlrs ? ` + ${h.numEvlrs} EVLRs` : ''}`]
  ]
  if (extra.length) header.push(['Extra bytes', extra.map((e) => `${e.name} (${e.kind ?? `${e.size} bytes`}${e.scale !== 1 ? ` ×${e.scale}` : ''})`).join(', ')])
  const cloud = finishCloud(h.compressed ? 'LAZ' : 'LAS', label, b, {
    total: count,
    stats,
    header,
    vlrs: info.vlrs,
    crs: info.crs,
    notes,
    zUp: true
  })
  cloud.classes = classes
  cloud.returns = [...returnCounts].map((n, r) => ({ code: r, count: n })).filter((x) => x.count)
  // modes that carry no information
  cloud.scalars = cloud.scalars.filter((s) => {
    if (s.key === 'classification') return used.size > 1 || !used.has(0)
    if (s.key === 'return') return S.ret.max > 1
    if (s.key === 'gps') return S.gps && S.gps.max > S.gps.min
    if (s.key === 'intensity') return S.intensity.max > S.intensity.min
    return true
  })
  return cloud
}

/** A whole uncompressed LAS file. LAZ goes through worker.js, which decompresses with laz-perf. */
export function parseLAS(bytes, maxPoints = 3_000_000, onProgress) {
  const h = parseLasHeader(bytes)
  const info = parseLasVlrs(bytes, h)
  if (h.compressed || info.laszip) fail('laz-needs-decoder', 'This LAS file is compressed (LAZ).', '이 LAS 파일은 압축(LAZ)되어 있습니다.')
  const avail = Math.floor(Math.max(0, bytes.length - h.pointOffset) / h.recordLength)
  if (h.pointOffset > bytes.length || h.pointOffset < h.headerSize) fail('las-truncated', 'The LAS file ends before its point data.', 'LAS 파일이 점 데이터 앞에서 끝납니다.')
  const notes = []
  let count = h.count
  if (avail < count) {
    if (avail === 0) fail('las-truncated', `The LAS file holds none of its ${count.toLocaleString('en-US')} points (cut short).`, `LAS 파일이 잘려 점 ${count.toLocaleString()}개가 하나도 없습니다.`)
    notes.push([`파일이 잘렸습니다: 점 ${count.toLocaleString()}개 중 ${avail.toLocaleString()}개만 있습니다.`, `The file is cut short: ${avail.toLocaleString('en-US')} of ${count.toLocaleString('en-US')} points are present.`])
    count = avail
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const pair = [dv, 0]
  const record = (i) => ((pair[1] = h.pointOffset + i * h.recordLength), pair)
  const cloud = decodeLasPoints(h, info, count, record, maxPoints, `LAS ${h.major}.${h.minor} · format ${h.format}`, onProgress)
  cloud.notes.unshift(...notes)
  return cloud
}

// ---------------------------------------------------------------------------------------------------
// PLY (vertices only)

const PLY_TYPES = {
  char: [1, 'i8'], int8: [1, 'i8'], uchar: [1, 'u8'], uint8: [1, 'u8'], short: [2, 'i16'], int16: [2, 'i16'], ushort: [2, 'u16'], uint16: [2, 'u16'],
  int: [4, 'i32'], int32: [4, 'i32'], uint: [4, 'u32'], uint32: [4, 'u32'], float: [4, 'f32'], float32: [4, 'f32'], double: [8, 'f64'], float64: [8, 'f64']
}

/** The PLY header: format, elements with their properties, where the body starts. Null when not PLY. */
export function parsePlyHeader(bytes) {
  const head = latin1(bytes.subarray(0, Math.min(bytes.length, 65536)))
  if (!/^ply\r?\n/.test(head)) return null
  const end = head.search(/end_header\r?\n/)
  if (end < 0) return null
  const bodyOffset = end + head.slice(end).indexOf('\n') + 1
  const lines = head.slice(0, end).split(/\r?\n/)
  let format = ''
  const elements = []
  const comments = []
  for (const raw of lines) {
    const p = raw.trim().split(/\s+/)
    if (p[0] === 'format') format = p[1]
    else if (p[0] === 'comment' || p[0] === 'obj_info') comments.push(raw.trim().slice(p[0].length + 1))
    else if (p[0] === 'element') elements.push({ name: p[1], count: Number(p[2]), props: [] })
    else if (p[0] === 'property' && elements.length) {
      const el = elements[elements.length - 1]
      if (p[1] === 'list') el.props.push({ name: p[4], list: true, countType: p[2], type: p[3] })
      else el.props.push({ name: p[2], type: p[1] })
    }
  }
  return { format, elements, comments, bodyOffset }
}

/** True when a PLY file holds points only (vertices, no faces): the point-cloud preview shows it. */
export function plyPointsOnly(bytes) {
  const h = parsePlyHeader(bytes)
  if (!h) return false
  const v = h.elements.find((e) => e.name === 'vertex')
  if (!v || !(v.count > 0) || v.props.some((p) => p.list)) return false
  if (h.elements.some((e) => e !== v && e.count > 0 && /^(face|tristrips|edge)$/.test(e.name))) return false
  if (!['x', 'y', 'z'].every((a) => v.props.some((p) => p.name === a))) return false
  return true
}

export function parsePLY(bytes, maxPoints = 3_000_000) {
  const h = parsePlyHeader(bytes)
  if (!h) fail('ply-header', 'This is not a PLY file.', 'PLY 파일이 아닙니다.')
  if (!plyPointsOnly(bytes)) fail('ply-not-points', 'This PLY file is not a point cloud.', '이 PLY 파일은 점군이 아닙니다.')
  const ascii = h.format === 'ascii'
  const le = h.format === 'binary_little_endian'
  if (!ascii && !le && h.format !== 'binary_big_endian') fail('ply-format', `Unsupported PLY format ${h.format}.`, `지원하지 않는 PLY 형식 ${h.format}`)
  const vi = h.elements.findIndex((e) => e.name === 'vertex')
  const v = h.elements[vi]
  for (const p of v.props) if (!PLY_TYPES[p.type]) fail('ply-format', `Unsupported PLY property type ${p.type}.`, `지원하지 않는 PLY 속성 형식 ${p.type}`)
  const names = v.props.map((p) => p.name)
  const pi = (...ns) => ns.map((n) => names.indexOf(n)).find((i) => i >= 0) ?? -1
  const ix = pi('x'), iy = pi('y'), iz = pi('z')
  const ir = pi('red', 'r', 'diffuse_red'), ig = pi('green', 'g', 'diffuse_green'), ib = pi('blue', 'b', 'diffuse_blue')
  const hasRgb = ir >= 0 && ig >= 0 && ib >= 0
  const rgbFloat = hasRgb && /^f/.test(PLY_TYPES[v.props[ir].type][1])
  const skip = new Set([ix, iy, iz, ir, ig, ib, pi('alpha', 'a'), pi('nx'), pi('ny'), pi('nz')])
  const scalarIdx = v.props.map((_, i) => i).filter((i) => !skip.has(i)).slice(0, 8)
  const defs = scalarIdx.map((i) => {
    const name = names[i]
    const categorical = /^(label|class|classification|segment|instance|scalar_label|scalar_classification)$/i.test(name) && !/^f/.test(PLY_TYPES[v.props[i].type][1])
    return { key: name, name, categorical }
  })
  const total = v.count
  const keep = sampler(total, maxPoints)
  const stats = v.props.map((p) => new Stat(p.name))
  const row = new Float64Array(v.props.length)
  let b = null
  let invalid = 0
  const take = (i) => {
    for (let k = 0; k < row.length; k++) stats[k].add(row[k])
    const x = row[ix], y = row[iy], z = row[iz]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return void invalid++
    if (!keep(i)) return
    if (!b) b = new Builder(Math.min(maxPoints, total), [roundOrigin(x), roundOrigin(y), roundOrigin(z)], defs, hasRgb)
    if (b.n >= b.cap) return
    const k = b.push(x, y, z)
    if (hasRgb) {
      const s = rgbFloat ? 255 : 1
      b.rgb[k * 3] = Math.max(0, Math.min(255, row[ir] * s))
      b.rgb[k * 3 + 1] = Math.max(0, Math.min(255, row[ig] * s))
      b.rgb[k * 3 + 2] = Math.max(0, Math.min(255, row[ib] * s))
    }
    for (let s = 0; s < scalarIdx.length; s++) b.scalars[s].values[k] = row[scalarIdx[s]]
  }
  if (ascii) {
    const text = new TextDecoder().decode(bytes.subarray(h.bodyOffset))
    const lines = text.split(/\r?\n/)
    let li = 0
    // elements before the vertices (rare): skip their lines
    for (let e = 0; e < vi; e++) li += h.elements[e].count
    let i = 0
    for (; i < total && li < lines.length; li++) {
      const t = lines[li].trim()
      if (!t) continue
      const parts = t.split(/\s+/)
      if (parts.length < row.length) fail('ply-truncated', `PLY vertex ${i + 1} has too few values.`, `PLY 꼭짓점 ${i + 1}의 값이 모자랍니다.`)
      for (let k = 0; k < row.length; k++) row[k] = Number(parts[k])
      take(i++)
    }
    if (i < total) fail('ply-truncated', `The PLY data is cut short (${i} of ${total} vertices).`, `PLY 데이터가 잘렸습니다 (꼭짓점 ${total}개 중 ${i}개).`)
  } else {
    // elements before the vertices must have fixed-size records
    let off = h.bodyOffset
    for (let e = 0; e < vi; e++) {
      const el = h.elements[e]
      if (el.props.some((p) => p.list || !PLY_TYPES[p.type])) fail('ply-format', 'This PLY layout is not supported.', '이 PLY 구성은 지원하지 않습니다.')
      off += el.count * el.props.reduce((s, p) => s + PLY_TYPES[p.type][0], 0)
    }
    const offs = []
    let size = 0
    for (const p of v.props) offs.push(size), (size += PLY_TYPES[p.type][0])
    if (off + total * size > bytes.length) fail('ply-truncated', 'The PLY data is cut short.', 'PLY 데이터가 잘렸습니다.')
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const readers = v.props.map((p) => {
      const t = PLY_TYPES[p.type][1]
      switch (t) {
        case 'i8': return (o) => dv.getInt8(o)
        case 'u8': return (o) => dv.getUint8(o)
        case 'i16': return (o) => dv.getInt16(o, le)
        case 'u16': return (o) => dv.getUint16(o, le)
        case 'i32': return (o) => dv.getInt32(o, le)
        case 'u32': return (o) => dv.getUint32(o, le)
        case 'f32': return (o) => dv.getFloat32(o, le)
        default: return (o) => dv.getFloat64(o, le)
      }
    })
    for (let i = 0; i < total; i++) {
      const base = off + i * size
      for (let k = 0; k < row.length; k++) row[k] = readers[k](base + offs[k])
      take(i)
    }
  }
  if (!b) b = new Builder(0, [0, 0, 0], defs, hasRgb)
  const notes = []
  if (invalid) notes.push([`좌표가 NaN인 점 ${invalid.toLocaleString()}개는 표시하지 않습니다.`, `${invalid.toLocaleString()} points with NaN coordinates are not shown.`])
  const header = [
    ['Format', h.format],
    ['Vertices', total.toLocaleString('en-US')],
    ['Properties', v.props.map((p) => `${p.name}:${p.type}`).join(' ')],
    ...h.comments.slice(0, 8).map((c) => ['Comment', c])
  ]
  // PLY has no up axis: scans are usually Z-up; take Z up when the cloud is flattest along Z
  const ext = [0, 1, 2].map((k) => (stats[[ix, iy, iz][k]].n ? stats[[ix, iy, iz][k]].max - stats[[ix, iy, iz][k]].min : 0))
  return finishCloud('PLY', `PLY · ${ascii ? 'ascii' : le ? 'binary LE' : 'binary BE'}`, b, {
    total,
    invalid,
    stats: stats.map((s) => s.out()),
    header,
    notes,
    zUp: ext[2] <= Math.min(ext[0], ext[1])
  })
}

// ---------------------------------------------------------------------------------------------------
// Arrays (NumPy N × C): columns 0–2 are x y z; 3–5 RGB when they look like colours; the rest scalars.

export function cloudFromColumns(values, n, c, opts = {}) {
  const maxPoints = opts.maxPoints ?? 3_000_000
  if (c < 3) fail('array-columns', 'A point array needs at least 3 columns (x, y, z).', '점 배열에는 열이 3개(x, y, z) 이상 있어야 합니다.')
  const stats = []
  const colStat = Array.from({ length: c }, (_, k) => new Stat(k < 3 ? 'xyz'[k] : `col ${k}`))
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) colStat[k].add(values[i * c + k])
  let rgbScale = 0
  if (c >= 6) {
    const lo = Math.min(colStat[3].min, colStat[4].min, colStat[5].min)
    const hi = Math.max(colStat[3].max, colStat[4].max, colStat[5].max)
    if (lo >= 0 && hi <= 1) rgbScale = 255
    else if (lo >= 0 && hi <= 255) rgbScale = 1
  }
  if (rgbScale) for (let k = 3; k < 6; k++) colStat[k].name = ['red', 'green', 'blue'][k - 3]
  const first = rgbScale ? 6 : 3
  const defs = []
  for (let k = first; k < c && defs.length < 8; k++) defs.push({ key: `col${k}`, name: `col ${k}`, col: k })
  const keep = sampler(n, maxPoints)
  let b = null
  let invalid = 0
  for (let i = 0; i < n; i++) {
    const x = values[i * c], y = values[i * c + 1], z = values[i * c + 2]
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      invalid++
      continue
    }
    if (!keep(i)) continue
    if (!b) b = new Builder(Math.min(maxPoints, n), [roundOrigin(colStat[0].min), roundOrigin(colStat[1].min), roundOrigin(colStat[2].min)], defs, !!rgbScale)
    if (b.n >= b.cap) continue
    const k = b.push(x, y, z)
    if (rgbScale) for (let j = 0; j < 3; j++) b.rgb[k * 3 + j] = Math.max(0, Math.min(255, Math.round(values[i * c + 3 + j] * rgbScale)))
    for (let s = 0; s < defs.length; s++) b.scalars[s].values[k] = values[i * c + defs[s].col]
  }
  if (!b) b = new Builder(0, [0, 0, 0], defs, !!rgbScale)
  for (const s of colStat) stats.push(s.out())
  const notes = []
  if (invalid) notes.push([`좌표가 NaN인 점 ${invalid.toLocaleString()}개는 표시하지 않습니다.`, `${invalid.toLocaleString()} points with NaN coordinates are not shown.`])
  if (rgbScale) notes.push([`열 3–5를 RGB 색으로 봅니다 (${rgbScale === 255 ? '0–1' : '0–255'}).`, `Columns 3–5 are shown as RGB colour (${rgbScale === 255 ? '0–1' : '0–255'}).`])
  return finishCloud('NumPy', opts.label ?? `NumPy ${n} × ${c}`, b, { total: n, invalid, stats, header: opts.header ?? [], notes, zUp: opts.zUp ?? true })
}
