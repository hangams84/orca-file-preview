// OpenUSD binary layers ("crate", .usdc and binary .usd): three.js's USDCParser (vendor/usd-crate.js, MIT),
// extended with the value types it skips and a preview needs (applied API schemas, references, payloads,
// sublayers, list operations, variant set names, string vectors, dictionaries with their real keys, more
// array element types), and with size checks so damaged files fail quickly instead of allocating wildly.
// Same output shape as usda.js. Plain JavaScript: the parse worker (usd/worker.js) imports it.
import { USDCParser } from '../../../vendor/usd-crate.js'

const T = {
  Bool: 1, UChar: 2, Int: 3, UInt: 4, Int64: 5, UInt64: 6, Half: 7, Float: 8, Double: 9, String: 10, Token: 11, AssetPath: 12,
  Matrix2d: 13, Matrix3d: 14, Matrix4d: 15, Quatd: 16, Quatf: 17, Quath: 18, Vec2d: 19, Vec2f: 20, Vec2h: 21, Vec2i: 22,
  Vec3d: 23, Vec3f: 24, Vec3h: 25, Vec3i: 26, Vec4d: 27, Vec4f: 28, Vec4h: 29, Vec4i: 30, Dictionary: 31, TokenListOp: 32,
  StringListOp: 33, PathListOp: 34, ReferenceListOp: 35, IntListOp: 36, Int64ListOp: 37, UIntListOp: 38, UInt64ListOp: 39,
  PathVector: 40, TokenVector: 41, Specifier: 42, Permission: 43, Variability: 44, VariantSelectionMap: 45, TimeSamples: 46,
  Payload: 47, DoubleVector: 48, LayerOffsetVector: 49, StringVector: 50, ValueBlock: 51, Value: 52, UnregisteredValue: 53,
  UnregisteredValueListOp: 54, PayloadListOp: 55, TimeCode: 56, PathExpression: 57
}

/** Components per element of fixed-size array element types, and their byte size. */
const ELEMENT = {
  [T.Vec2d]: [2, 8], [T.Vec3d]: [3, 8], [T.Vec4d]: [4, 8], [T.Quatd]: [4, 8], [T.Matrix2d]: [4, 8], [T.Matrix3d]: [9, 8],
  [T.Vec2i]: [2, 4], [T.Vec3i]: [3, 4], [T.Vec4i]: [4, 4], [T.Vec2h]: [2, 2], [T.Vec4h]: [4, 2]
}
const MAX_ELEMENTS = 200_000_000

class ValueRepLike {
  constructor(lo, hi) {
    this.lo = lo
    this.hi = hi
  }
  get isArray() {
    return (this.hi & 0x80000000) !== 0
  }
  get isInlined() {
    return (this.hi & 0x40000000) !== 0
  }
  get isCompressed() {
    return (this.hi & 0x20000000) !== 0
  }
  get typeEnum() {
    return (this.hi >> 16) & 0xff
  }
  get payload() {
    return this.lo + (this.hi & 0xffff) * 0x100000000
  }
  getInlinedValue() {
    return this.lo
  }
}

export class CrateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CrateError'
  }
}

/** True for a crate file (`PXR-USDC` magic). */
export function isCrate(bytes) {
  return bytes.length >= 8 && String.fromCharCode(...bytes.subarray(0, 8)) === 'PXR-USDC'
}

class Crate extends USDCParser {
  _str(i) {
    const t = this.strings?.[i]
    return t === undefined ? '' : (this.tokens[t] ?? '')
  }
  _vector(read) {
    const r = this.reader
    const n = r.readUint64()
    this._checkCount(n, 4)
    const out = []
    for (let k = 0; k < n; k++) out.push(read())
    return out
  }
  _checkCount(n, bytesEach) {
    if (!Number.isSafeInteger(n) || n < 0 || n > MAX_ELEMENTS || this.reader.offset + n * bytesEach > this.buffer.byteLength) {
      throw new CrateError(`invalid element count ${n} at offset ${this.reader.offset}`)
    }
  }
  _listOp(read) {
    const r = this.reader
    const h = r.readUint8()
    const op = { listOp: true }
    if (h & 1) op.isExplicit = true
    if (h & 2) op.explicit = this._vector(read)
    if (h & 4) op.added = this._vector(read)
    if (h & 32) op.prepended = this._vector(read)
    if (h & 64) op.appended = this._vector(read)
    if (h & 8) op.deleted = this._vector(read)
    if (h & 16) op.ordered = this._vector(read)
    if (op.isExplicit && !op.explicit) op.explicit = []
    return op
  }
  _layerOffset() {
    const offset = this.reader.readFloat64()
    const scale = this.reader.readFloat64()
    return offset === 0 && scale === 1 ? undefined : { offset, scale }
  }
  _reference() {
    const r = this.reader
    const assetPath = this._str(r.readUint32())
    const primPath = this.paths[r.readUint32()] ?? ''
    const layerOffset = this._layerOffset()
    const customData = this._dictionary()
    const ref = { assetPath }
    if (primPath) ref.primPath = primPath
    if (layerOffset) ref.layerOffset = layerOffset
    if (customData && Object.keys(customData).length) ref.customData = customData
    return ref
  }
  _payload() {
    const r = this.reader
    const assetPath = this._str(r.readUint32())
    const primPath = this.paths[r.readUint32()] ?? ''
    // crate 0.8.0 and later store a layer offset with payloads
    const v = this.version
    const layerOffset = v.major > 0 || v.minor >= 8 ? this._layerOffset() : undefined
    const p = { assetPath }
    if (primPath) p.primPath = primPath
    if (layerOffset) p.layerOffset = layerOffset
    return p
  }
  /** VtDictionary: count, then per entry a string-index key and the value: an int64 offset (from where it
   *  is stored) to the value's ValueRep, written after any out-of-line data; the next entry follows that rep. */
  _dictionary() {
    const r = this.reader
    const n = r.readUint64()
    this._checkCount(n, 20)
    const dict = {}
    for (let k = 0; k < n; k++) {
      const key = this._str(r.readUint32())
      const at = r.offset
      const rel = r.readInt64()
      if (rel < 8 || at + rel + 8 > this.buffer.byteLength) throw new CrateError('damaged dictionary entry')
      r.offset = at + rel
      const rep = new ValueRepLike(r.readUint32(), r.readUint32())
      const value = this._readValue(rep)
      r.offset = at + rel + 8
      if (value !== null && value !== undefined) dict[key] = value
    }
    return dict
  }
  _readScalarValue(type) {
    const r = this.reader
    switch (type) {
      case T.String:
      case T.PathExpression:
        return this._str(r.readUint32())
      case T.Dictionary:
        return this._dictionary()
      case T.TokenListOp:
        return this._listOp(() => this.tokens[r.readUint32()] ?? '')
      case T.StringListOp:
        return this._listOp(() => this._str(r.readUint32()))
      case T.ReferenceListOp:
        return this._listOp(() => this._reference())
      case T.PayloadListOp:
        return this._listOp(() => this._payload())
      case T.Payload:
        return this._payload()
      case T.IntListOp:
      case T.UIntListOp:
        return this._listOp(() => (type === T.IntListOp ? r.readInt32() : r.readUint32()))
      case T.Int64ListOp:
      case T.UInt64ListOp:
        return this._listOp(() => r.readInt64())
      case T.StringVector:
        return this._vector(() => this._str(r.readUint32()))
      case T.LayerOffsetVector: {
        const n = r.readUint64()
        this._checkCount(n, 16)
        const out = []
        for (let k = 0; k < n; k++) out.push({ offset: r.readFloat64(), scale: r.readFloat64() })
        return out
      }
      case T.TimeCode:
        return r.readFloat64()
      case T.ValueBlock:
      case T.Value:
      case T.UnregisteredValue:
      case T.UnregisteredValueListOp:
        return null
      case T.Vec2h:
        return [this._readHalf(), this._readHalf()]
      case T.Vec3h:
        return [this._readHalf(), this._readHalf(), this._readHalf()]
      case T.Vec4h:
      case T.Quath:
        return [this._readHalf(), this._readHalf(), this._readHalf(), this._readHalf()]
      case T.Vec4i:
        return [r.readInt32(), r.readInt32(), r.readInt32(), r.readInt32()]
      case T.Matrix2d:
      case T.Matrix3d: {
        const n = type === T.Matrix2d ? 4 : 9
        const out = []
        for (let k = 0; k < n; k++) out.push(r.readFloat64())
        return out
      }
      case T.Half:
        return this._readHalf()
      default:
        return super._readScalarValue(type)
    }
  }
  _readInlinedValue(rep) {
    const type = rep.typeEnum
    if (type === T.Vec3h || type === T.Vec4h || type === T.Quath) {
      // inlined vectors are stored as signed 8-bit integers per component
      const v = new DataView(new ArrayBuffer(4))
      v.setUint32(0, rep.getInlinedValue(), true)
      return type === T.Vec3h ? [v.getInt8(0), v.getInt8(1), v.getInt8(2)] : [v.getInt8(0), v.getInt8(1), v.getInt8(2), v.getInt8(3)]
    }
    if (type === T.Vec2d || type === T.Vec3d || type === T.Vec4d) {
      const v = new DataView(new ArrayBuffer(4))
      v.setUint32(0, rep.getInlinedValue(), true)
      const n = type === T.Vec2d ? 2 : type === T.Vec3d ? 3 : 4
      const out = []
      for (let k = 0; k < n; k++) out.push(v.getInt8(k))
      return out
    }
    if (type === T.Half) return this._halfToFloat(rep.getInlinedValue() & 0xffff)
    if (type === T.Dictionary) return {}
    return super._readInlinedValue(rep)
  }
  _readArrayValue(rep) {
    const r = this.reader
    const type = rep.typeEnum
    const start = r.offset
    const v = this.version
    const size = v.major === 0 && v.minor < 7 ? r.readUint32() : r.readUint64()
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_ELEMENTS) throw new CrateError(`invalid array size ${size}`)
    if (size === 0) return []
    if (rep.isCompressed) {
      if (type === T.Double || type === T.Half) return this._compressedReal(type, size)
      if (type === T.Int64 || type === T.UInt64) throw new CrateError('compressed 64-bit integer arrays are not supported')
      // Int, UInt and Float: three.js's reader (it re-reads the size)
      r.offset = start
      return super._readArrayValue(rep)
    }
    const el = ELEMENT[type]
    if (el) {
      this._checkCount(size, el[0] * el[1])
      const n = size * el[0]
      if (el[1] === 8) {
        const out = new Float64Array(n)
        for (let k = 0; k < n; k++) out[k] = r.readFloat64()
        return out
      }
      if (el[1] === 2) {
        const out = new Float32Array(n)
        for (let k = 0; k < n; k++) out[k] = this._readHalf()
        return out
      }
      const out = new Int32Array(n)
      for (let k = 0; k < n; k++) out[k] = r.readInt32()
      return out
    }
    switch (type) {
      case T.String:
      case T.AssetPath: {
        this._checkCount(size, 4)
        const out = []
        for (let k = 0; k < size; k++) {
          const i = r.readUint32()
          out.push(type === T.String ? this._str(i) : (this.tokens[i] ?? ''))
        }
        return out
      }
      case T.Bool:
      case T.UChar: {
        this._checkCount(size, 1)
        const out = []
        for (let k = 0; k < size; k++) out.push(type === T.Bool ? r.readUint8() !== 0 : r.readUint8())
        return out
      }
      case T.Int64:
      case T.UInt64: {
        this._checkCount(size, 8)
        const out = []
        for (let k = 0; k < size; k++) out.push(r.readInt64())
        return out
      }
      case T.Vec2h:
      case T.Vec4h: {
        break
      }
      default: {
        const each = { [T.Int]: 4, [T.UInt]: 4, [T.Float]: 4, [T.Double]: 8, [T.Vec2f]: 8, [T.Vec3f]: 12, [T.Vec4f]: 16, [T.Vec3h]: 6, [T.Quatf]: 16, [T.Quath]: 8, [T.Matrix4d]: 128, [T.Token]: 4, [T.Half]: 2 }[type]
        if (each) this._checkCount(size, each)
        r.offset = start
        return super._readArrayValue(rep)
      }
    }
    return []
  }
  /** Compressed double/half arrays: integer-coded ('i') or a lookup table ('t') of values. */
  _compressedReal(type, size) {
    const r = this.reader
    const code = r.readInt8()
    const ints = () => super._readCompressedArray(T.Int, size)
    const out = type === T.Double ? new Float64Array(size) : new Float32Array(size)
    if (code === 0x69) {
      const v = ints()
      for (let k = 0; k < size; k++) out[k] = v[k]
      return out
    }
    if (code === 0x74) {
      const n = r.readUint32()
      this._checkCount(n, type === T.Double ? 8 : 2)
      const lut = []
      for (let k = 0; k < n; k++) lut.push(type === T.Double ? r.readFloat64() : this._readHalf())
      const idx = ints()
      for (let k = 0; k < size; k++) out[k] = lut[idx[k]] ?? 0
      return out
    }
    throw new CrateError(`unknown array compression code ${code}`)
  }
}

/** Parses a crate layer. Throws CrateError (or a RangeError from the reader) for damaged files. */
export function parseCrate(bytes) {
  if (!isCrate(bytes)) throw new CrateError('not a crate file (PXR-USDC)')
  if (bytes.byteLength < 88) throw new CrateError('the file is too short for a crate header')
  const buf = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer
  const view = new DataView(buf)
  const toc = view.getUint32(16, true) + view.getUint32(20, true) * 0x100000000
  if (toc < 24 || toc + 8 > buf.byteLength) throw new CrateError('the table of contents lies outside the file (truncated?)')
  const sections = view.getUint32(toc, true) + view.getUint32(toc + 4, true) * 0x100000000
  if (sections > 64 || toc + 8 + sections * 32 > buf.byteLength) throw new CrateError('damaged table of contents')
  for (let k = 0; k < sections; k++) {
    const at = toc + 8 + k * 32
    const start = view.getUint32(at + 16, true) + view.getUint32(at + 20, true) * 0x100000000
    const size = view.getUint32(at + 24, true) + view.getUint32(at + 28, true) * 0x100000000
    if (start + size > buf.byteLength) throw new CrateError('a section lies outside the file (truncated?)')
  }
  const p = new Crate()
  const warn = console.warn
  const skipped = new Set()
  // three.js's reader warns once per value it cannot decode; collect them instead
  console.warn = (...a) => skipped.add(a.join(' '))
  let data
  try {
    data = p.parseData(buf)
  } finally {
    console.warn = warn
  }
  const v = p.version
  return { specsByPath: data.specsByPath, version: `${v.major}.${v.minor}.${v.patch}`, skipped: [...skipped].slice(0, 20) }
}
