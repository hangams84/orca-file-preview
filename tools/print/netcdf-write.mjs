// NetCDF classic (CDF-1) writer for synthetic samples, after the published NetCDF file format specification
// (big-endian header "CDF\x01", numrecs, dimension / attribute / variable lists, then the
// non-record variables one after another and the records interleaved, every item padded to 4 bytes
// except a lone record variable's records).
//
//   import { writeNetcdfClassic } from './print/netcdf-write.mjs'
//   writeNetcdfClassic({
//     dims:  [{ name: 'time', length: 0 }, { name: 'x', length: 4 }],     // length 0 or null: the unlimited dimension
//     attrs: [{ name: 'title', type: 'char', value: 'Grid' }, { name: 'scale', type: 'float', value: [0.5] }],
//     vars:  [{ name: 'x', dims: ['x'], type: 'double', attrs: [], data: [0, 1, 2, 3] },
//             { name: 'v', dims: ['time', 'x'], type: 'short', attrs: [], data: [/* numrecs × 4 values */] }],
//   }) → Uint8Array
// Types: byte char short int float double. Record count = the longest record variable's data / slab.
const TYPES = { byte: [1, 1], char: [2, 1], short: [3, 2], int: [4, 4], float: [5, 4], double: [6, 8] }

export function writeNetcdfClassic({ dims = [], attrs = [], vars = [] }) {
  const bytes = []
  const u32 = (v) => bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255)
  const pad = () => { while (bytes.length % 4) bytes.push(0) }
  const text = (s) => [...Buffer.from(s, 'utf8')]
  const name = (s) => { const b = text(s); u32(b.length); bytes.push(...b); pad() }
  const typeOf = (t) => { const x = TYPES[t]; if (!x) throw new Error('unknown NetCDF type ' + t); return x }
  const dv = new DataView(new ArrayBuffer(8))
  const value = (code, x) => {
    switch (code) {
      case 1: dv.setInt8(0, x); bytes.push(dv.getUint8(0)); break
      case 2: bytes.push(x & 255); break
      case 3: dv.setInt16(0, x); bytes.push(dv.getUint8(0), dv.getUint8(1)); break
      case 4: dv.setInt32(0, x); for (let k = 0; k < 4; k++) bytes.push(dv.getUint8(k)); break
      case 5: dv.setFloat32(0, x); for (let k = 0; k < 4; k++) bytes.push(dv.getUint8(k)); break
      default: dv.setFloat64(0, x); for (let k = 0; k < 8; k++) bytes.push(dv.getUint8(k))
    }
  }
  const values = (code, v) => (typeof v === 'string' ? text(v) : Array.isArray(v) ? v : [v])
  const attList = (list) => {
    if (!list.length) { u32(0); u32(0); return }
    u32(0x0c); u32(list.length)
    for (const a of list) {
      name(a.name)
      const [code] = typeOf(a.type)
      const vals = values(code, a.value)
      u32(code); u32(vals.length)
      for (const x of vals) value(code, x)
      pad()
    }
  }

  const dimIndex = new Map(dims.map((d, i) => [d.name, i]))
  const unlimited = dims.findIndex((d) => !d.length)
  const isRec = (v) => v.dims.length > 0 && dimIndex.get(v.dims[0]) === unlimited
  const slabCount = (v) => (isRec(v) ? v.dims.slice(1) : v.dims).reduce((n, d) => {
    const i = dimIndex.get(d)
    if (i === undefined) throw new Error(`variable ${v.name}: unknown dimension ${d}`)
    return n * (dims[i].length || 1)
  }, 1)
  const dataOf = (v) => values(typeOf(v.type)[0], v.data ?? [])
  const recVars = vars.filter(isRec)
  const numrecs = recVars.reduce((n, v) => Math.max(n, Math.ceil(dataOf(v).length / slabCount(v))), 0)

  bytes.push(0x43, 0x44, 0x46, 1)
  u32(numrecs)
  if (dims.length) { u32(0x0a); u32(dims.length); for (const d of dims) { name(d.name); u32(d.length || 0) } } else { u32(0); u32(0) }
  attList(attrs)
  const beginAt = []
  if (vars.length) {
    u32(0x0b); u32(vars.length)
    for (const v of vars) {
      name(v.name)
      u32(v.dims.length)
      for (const d of v.dims) u32(dimIndex.get(d))
      attList(v.attrs ?? [])
      const [code, size] = typeOf(v.type)
      u32(code)
      u32((slabCount(v) * size + 3) & ~3)
      beginAt.push(bytes.length)
      u32(0)
    }
  } else { u32(0); u32(0) }

  const setBegin = (i, off) => { bytes[beginAt[i]] = (off >>> 24) & 255; bytes[beginAt[i] + 1] = (off >>> 16) & 255; bytes[beginAt[i] + 2] = (off >>> 8) & 255; bytes[beginAt[i] + 3] = off & 255 }
  vars.forEach((v, i) => {
    if (isRec(v)) return
    setBegin(i, bytes.length)
    const [code] = typeOf(v.type)
    const data = dataOf(v)
    const n = slabCount(v)
    for (let k = 0; k < n; k++) value(code, data[k] ?? 0)
    pad()
  })
  const recStart = bytes.length
  let off = 0
  const slabBytes = (v) => slabCount(v) * typeOf(v.type)[1]
  vars.forEach((v, i) => {
    if (!isRec(v)) return
    setBegin(i, recStart + off)
    off += recVars.length === 1 ? slabBytes(v) : (slabBytes(v) + 3) & ~3
  })
  for (let r = 0; r < numrecs; r++) {
    for (const v of recVars) {
      const [code] = typeOf(v.type)
      const data = dataOf(v)
      const n = slabCount(v)
      for (let k = 0; k < n; k++) value(code, data[r * n + k] ?? 0)
      if (recVars.length > 1) pad()
    }
  }
  return Uint8Array.from(bytes)
}
