/** NetCDF header reader after the published NetCDF file format specification (classic, 64-bit offset and
 *  CDF-5; all big-endian):
 *    header   = "CDF" version(1|2|5) numrecs dim_list gatt_list var_list
 *    numrecs  = NON_NEG | STREAMING (all bits set)
 *    list     = tag (0x0A dims, 0x0B vars, 0x0C atts; 0 = absent) nelems [items]
 *    name     = nelems bytes padded to 4;  dim = name length (0 = the unlimited dimension)
 *    attr     = name nc_type nelems values padded to 4
 *    var      = name nelems [dimid…] vatt_list nc_type vsize begin
 *  NON_NEG, nelems and dimids are 32-bit except in CDF-5 (64-bit); begin is 32-bit in classic
 *  files and 64-bit otherwise; vsize is 64-bit in CDF-5. Types 1–6 (byte char short int float
 *  double), CDF-5 adds 7–11 (ubyte ushort uint int64 uint64). netCDF-4 files are HDF5 containers
 *  (signature at 0, 512, 1024, 2048 …) and are only recognised. No DOM: unit tests run in Node. */

export type NcKind = 'classic' | '64bit-offset' | 'cdf5' | 'netcdf4-hdf5'
export interface NcVar { name: string; dims: string[]; shape: number[]; type: string; attrs: { name: string; type: string; value: string }[]; begin: number; size: number }
export interface NcHeader {
  kind: NcKind
  /** Records in the file; for a streaming file (numrecs not written) counted from the file size. */
  numrecs: number
  dims: { name: string; length: number; unlimited: boolean }[]
  attrs: { name: string; type: string; value: string }[]
  vars: NcVar[]
  /** True when the file says STREAMING instead of a record count. */
  streaming?: boolean
}

const TYPES = ['', 'byte', 'char', 'short', 'int', 'float', 'double', 'ubyte', 'ushort', 'uint', 'int64', 'uint64']
const SIZES = [0, 1, 1, 2, 4, 4, 8, 1, 2, 4, 8, 8]
const MAX_ATTR_VALUES = 64
const MAX_ATTR_TEXT = 4096
const MAX_ITEMS = 100_000

const fail = (reason: string): never => { throw new Error('netcdf: ' + reason) }
const HDF5 = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]

function hdf5At(b: Uint8Array, p: number): boolean {
  if (p + 8 > b.length) return false
  for (let i = 0; i < 8; i++) if (b[p + i] !== HDF5[i]) return false
  return true
}

export function netcdfKind(head: Uint8Array): NcKind | null {
  if (head.length >= 4 && head[0] === 0x43 && head[1] === 0x44 && head[2] === 0x46) {
    if (head[3] === 1) return 'classic'
    if (head[3] === 2) return '64bit-offset'
    if (head[3] === 5) return 'cdf5'
  }
  if (hdf5At(head, 0)) return 'netcdf4-hdf5'
  for (let p = 512; p + 8 <= head.length; p *= 2) if (hdf5At(head, p)) return 'netcdf4-hdf5'
  return null
}

const utf8 = new TextDecoder('utf-8')

/** Formats a number of type `t` for display. */
function fmt(t: number, x: number | bigint): string {
  if (typeof x === 'bigint') return x.toString()
  if (t === 5) return String(Number(x.toPrecision(7)))
  return String(x)
}

function readValue(dv: DataView, p: number, t: number): number | bigint {
  switch (t) {
    case 1: return dv.getInt8(p)
    case 2: case 7: return dv.getUint8(p)
    case 3: return dv.getInt16(p)
    case 4: return dv.getInt32(p)
    case 5: return dv.getFloat32(p)
    case 6: return dv.getFloat64(p)
    case 8: return dv.getUint16(p)
    case 9: return dv.getUint32(p)
    case 10: return dv.getBigInt64(p)
    default: return dv.getBigUint64(p)
  }
}

export function readNetcdfHeader(bytes: Uint8Array): NcHeader {
  const kind = netcdfKind(bytes) ?? fail('not a NetCDF file')
  if (kind === 'netcdf4-hdf5') return { kind: 'netcdf4-hdf5', numrecs: 0, dims: [], attrs: [], vars: [] }
  const cdf5 = kind === 'cdf5'
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  let p = 4
  const need = (n: number): void => { if (p + n > bytes.length || n < 0) fail('header truncated') }
  const u32 = (): number => { need(4); const v = dv.getUint32(p); p += 4; return v }
  const u64 = (): number => {
    need(8)
    const hi = dv.getUint32(p), lo = dv.getUint32(p + 4)
    p += 8
    if (hi === 0xffffffff && lo === 0xffffffff) return -1
    if (hi > 0x1fffff) fail('64-bit value out of range')
    return hi * 0x100000000 + lo
  }
  const nonNeg = (): number => (cdf5 ? u64() : u32())
  const count = (what: string): number => {
    const n = nonNeg()
    if (n < 0 || n > MAX_ITEMS) fail(`implausible ${what} count ${n}`)
    return n
  }
  const name = (): string => {
    const n = nonNeg()
    if (n < 0 || n > 65536) fail('implausible name length')
    need(n)
    // names shortened by a rename keep their old length, padded with NULs
    let e = p + n
    while (e > p && bytes[e - 1] === 0) e--
    const s = utf8.decode(bytes.subarray(p, e))
    p += (n + 3) & ~3
    return s
  }
  const list = (tag: number, what: string): number => {
    const t = u32()
    const n = count(what)
    if (t === 0) { if (n !== 0) fail(`absent ${what} list with ${n} entries`); return 0 }
    if (t !== tag) fail(`expected the ${what} list, found tag ${t}`)
    return n
  }
  const attrs = (): { name: string; type: string; value: string }[] => {
    const n = list(0x0c, 'attribute')
    const out: { name: string; type: string; value: string }[] = []
    for (let i = 0; i < n; i++) {
      const an = name()
      const t = u32()
      if (t < 1 || t > (cdf5 ? 11 : 6)) fail(`attribute ${an}: unknown type ${t}`)
      const ne = nonNeg()
      if (ne < 0) fail('implausible attribute length')
      const len = ne * SIZES[t]
      need(len)
      let value: string
      if (t === 2) {
        let e = p + Math.min(len, MAX_ATTR_TEXT)
        const full = len <= MAX_ATTR_TEXT
        while (full && e > p && bytes[e - 1] === 0) e--
        value = utf8.decode(bytes.subarray(p, e)) + (full ? '' : `… (${len} characters)`)
      } else {
        const shown = Math.min(ne, MAX_ATTR_VALUES)
        const vals: string[] = []
        for (let k = 0; k < shown; k++) vals.push(fmt(t, readValue(dv, p + k * SIZES[t], t)))
        value = vals.join(', ') + (ne > shown ? `, … (${ne} values)` : '')
      }
      p += (len + 3) & ~3
      need(0)
      out.push({ name: an, type: TYPES[t], value })
    }
    return out
  }

  let numrecs = nonNeg()
  const streaming = numrecs < 0 || (!cdf5 && numrecs === 0xffffffff)
  const nd = list(0x0a, 'dimension')
  const dims: NcHeader['dims'] = []
  for (let i = 0; i < nd; i++) {
    const dn = name()
    const len = nonNeg()
    dims.push({ name: dn, length: len, unlimited: len === 0 })
  }
  const gatts = attrs()
  const nv = list(0x0b, 'variable')
  const vars: (NcVar & { dimIds: number[]; typeNum: number })[] = []
  for (let i = 0; i < nv; i++) {
    const vn = name()
    const ndims = count('dimension id')
    const dimIds: number[] = []
    for (let k = 0; k < ndims; k++) {
      const id = nonNeg()
      if (id < 0 || id >= dims.length) fail(`variable ${vn}: bad dimension id ${id}`)
      dimIds.push(id)
    }
    const va = attrs()
    const t = u32()
    if (t < 1 || t > (cdf5 ? 11 : 6)) fail(`variable ${vn}: unknown type ${t}`)
    const vsize = cdf5 ? u64() : u32()
    const begin = kind === 'classic' ? u32() : u64()
    if (begin < 0) fail(`variable ${vn}: bad offset`)
    vars.push({ name: vn, dims: dimIds.map((d) => dims[d].name), shape: [], type: TYPES[t], attrs: va, begin, size: vsize, dimIds, typeNum: t })
  }

  // record size: the record variables' vsizes, unpadded when there is just one
  const rec = vars.filter((v) => v.dimIds.length > 0 && dims[v.dimIds[0]].unlimited)
  const slab = (v: (typeof vars)[number]): number => v.dimIds.slice(1).reduce((n, d) => n * dims[d].length, 1) * SIZES[v.typeNum]
  const recSize = rec.length === 1 ? slab(rec[0]) : rec.reduce((n, v) => n + ((slab(v) + 3) & ~3), 0)
  if (streaming) {
    const first = rec.length ? Math.min(...rec.map((v) => v.begin)) : bytes.length
    numrecs = recSize > 0 && bytes.length > first ? Math.floor((bytes.length - first) / recSize) : 0
  }
  for (const d of dims) if (d.unlimited) d.length = numrecs
  const out: NcVar[] = vars.map(({ dimIds, typeNum, ...v }) => {
    v.shape = dimIds.map((d) => dims[d].length)
    // vsize saturates at 2^32 - 1 in classic files: report the real size
    if (!cdf5 && v.size === 0xffffffff) v.size = (dimIds.length && dims[dimIds[0]].unlimited ? dimIds.slice(1) : dimIds).reduce((n, d) => n * dims[d].length, 1) * SIZES[typeNum]
    return v
  })
  const h: NcHeader = { kind, numrecs, dims, attrs: gatts, vars: out }
  if (streaming) h.streaming = true
  return h
}

/** First values of a numeric variable (classic formats only, non-record and record vars), as
 *  numbers, at most `max`. 64-bit integers are converted to (possibly rounded) numbers; char
 *  variables and netCDF-4 files give []. Values past the end of `bytes` are not returned. */
export function readNetcdfValues(bytes: Uint8Array, h: NcHeader, v: NcVar, max: number): number[] {
  const t = TYPES.indexOf(v.type)
  if (h.kind === 'netcdf4-hdf5' || t < 1 || t === 2 || max <= 0) return []
  const size = SIZES[t]
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const out: number[] = []
  const take = (start: number, n: number): void => {
    for (let k = 0; k < n && out.length < max; k++) {
      const p = start + k * size
      if (p < 0 || p + size > bytes.length) { max = out.length; return }
      const x = readValue(dv, p, t)
      out.push(typeof x === 'bigint' ? Number(x) : x)
    }
  }
  const dims = v.dims.map((d) => h.dims.find((x) => x.name === d))
  const isRecord = dims.length > 0 && !!dims[0]?.unlimited
  if (!isRecord) {
    take(v.begin, v.shape.reduce((n, s) => n * s, 1))
    return out
  }
  const slab = v.shape.slice(1).reduce((n, s) => n * s, 1)
  // record size: the record variables' slabs, each padded to 4 bytes unless there is just one
  const rec = h.vars.filter((x) => x.dims.length && h.dims.find((d) => d.name === x.dims[0])?.unlimited)
  const bytesOf = (x: NcVar): number => x.shape.slice(1).reduce((n, s) => n * s, 1) * SIZES[TYPES.indexOf(x.type)]
  const recSize = rec.length === 1 ? bytesOf(rec[0]) : rec.reduce((n, x) => n + ((bytesOf(x) + 3) & ~3), 0)
  if (slab === 0 || recSize === 0) return out
  for (let r = 0; r < h.numrecs && out.length < max; r++) take(v.begin + r * recSize, slab)
  return out
}
