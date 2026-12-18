/** Message decoding driven by parsed definitions (msgdef.ts): ROS1 serialization (little-endian, packed)
 *  and ROS 2 CDR (XCDR1 little/big endian with alignment, plus plain XCDR2). Numeric arrays become typed
 *  arrays (uint8 data is a view, never copied), 64-bit integers become numbers (exact up to 2^53).
 *  Decoders are built from closures once per type (no eval: the plugin frame's CSP forbids it). */
import type { FieldDef, MsgRegistry } from './msgdef.ts'

export type Msg = Record<string, unknown>
export type Decoder = (bytes: Uint8Array) => Msg

export class DecodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DecodeError'
  }
}

const utf8 = new TextDecoder('utf-8')

class Reader {
  pos: number
  readonly view: DataView
  /** Alignment origin (CDR: after the 4-byte encapsulation header). */
  origin: number
  /** Largest alignment (8 for XCDR1, 4 for XCDR2, 0 for ROS1: no alignment). */
  maxAlign: number
  little: boolean
  constructor(
    readonly bytes: Uint8Array,
    pos: number,
    little: boolean,
    maxAlign: number
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.pos = pos
    this.origin = pos
    this.little = little
    this.maxAlign = maxAlign
  }
  align(n: number): void {
    if (!this.maxAlign) return
    const a = Math.min(n, this.maxAlign)
    const r = (this.pos - this.origin) % a
    if (r) this.pos += a - r
  }
  need(n: number): void {
    if (n < 0 || this.pos + n > this.bytes.byteLength) throw new DecodeError(`message truncated at byte ${this.pos} (needs ${n} more of ${this.bytes.byteLength})`)
  }
  u8(): number {
    this.need(1)
    return this.bytes[this.pos++]
  }
  i8(): number {
    this.need(1)
    return this.view.getInt8(this.pos++)
  }
  u16(): number {
    this.align(2)
    this.need(2)
    const v = this.view.getUint16(this.pos, this.little)
    this.pos += 2
    return v
  }
  i16(): number {
    this.align(2)
    this.need(2)
    const v = this.view.getInt16(this.pos, this.little)
    this.pos += 2
    return v
  }
  u32(): number {
    this.align(4)
    this.need(4)
    const v = this.view.getUint32(this.pos, this.little)
    this.pos += 4
    return v
  }
  i32(): number {
    this.align(4)
    this.need(4)
    const v = this.view.getInt32(this.pos, this.little)
    this.pos += 4
    return v
  }
  u64(): number {
    this.align(8)
    this.need(8)
    const v = Number(this.view.getBigUint64(this.pos, this.little))
    this.pos += 8
    return v
  }
  i64(): number {
    this.align(8)
    this.need(8)
    const v = Number(this.view.getBigInt64(this.pos, this.little))
    this.pos += 8
    return v
  }
  f32(): number {
    this.align(4)
    this.need(4)
    const v = this.view.getFloat32(this.pos, this.little)
    this.pos += 4
    return v
  }
  f64(): number {
    this.align(8)
    this.need(8)
    const v = this.view.getFloat64(this.pos, this.little)
    this.pos += 8
    return v
  }
  string(cdr: boolean): string {
    const n = this.u32()
    this.need(n)
    // CDR counts the terminating NUL
    const end = cdr && n > 0 && this.bytes[this.pos + n - 1] === 0 ? this.pos + n - 1 : this.pos + n
    const s = utf8.decode(this.bytes.subarray(this.pos, end))
    this.pos += n
    return s
  }
  wstring(cdr: boolean): string {
    const n = this.u32()
    // Fast-CDR writes wide characters as 4 bytes (UTF-32); ROS1 has no wstring
    let s = ''
    for (let i = 0; i < n; i++) {
      const c = this.u32()
      if (c === 0 && cdr && i === n - 1) break
      s += String.fromCodePoint(Math.min(c, 0x10ffff))
    }
    return s
  }
}

type Read = (r: Reader) => unknown

/** Element size and typed-array constructor of numeric primitives. */
const NUMERIC: Record<string, [number, 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'u64' | 'i64' | 'f32' | 'f64']> = {
  byte: [1, 'u8'],
  char: [1, 'u8'],
  uint8: [1, 'u8'],
  int8: [1, 'i8'],
  uint16: [2, 'u16'],
  int16: [2, 'i16'],
  uint32: [4, 'u32'],
  int32: [4, 'i32'],
  uint64: [8, 'u64'],
  int64: [8, 'i64'],
  float32: [4, 'f32'],
  float64: [8, 'f64']
}

function primitive(type: string, cdr: boolean): Read {
  switch (type) {
    case 'bool':
      return (r) => r.u8() !== 0
    case 'string':
      return (r) => r.string(cdr)
    case 'wstring':
      return (r) => r.wstring(cdr)
    case 'wchar':
      // IDL wchar: one 4-byte code unit, like the characters of a wstring (Fast-CDR)
      return (r) => {
        const c = r.u32()
        return c ? String.fromCodePoint(Math.min(c, 0x10ffff)) : ''
      }
    case 'time':
      return (r) => ({ sec: r.u32(), nsec: r.u32() })
    case 'duration':
      return (r) => ({ sec: r.i32(), nsec: r.i32() })
  }
  const n = NUMERIC[type]
  if (!n) throw new DecodeError(`unknown primitive type ${type}`)
  const m = n[1]
  return (r) => r[m]()
}

const LITTLE_HOST = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

/** A numeric array of `count` elements as a typed array (uint8: a view into the message bytes). */
function numericArray(r: Reader, type: string, count: number): ArrayLike<number> {
  const [size, m] = NUMERIC[type]
  if (count === 0) {
    r.align(size)
    return size === 1 ? new Uint8Array(0) : new Float64Array(0)
  }
  r.align(size)
  r.need(count * size)
  const at = r.pos
  if (size === 1) {
    r.pos += count
    const view = r.bytes.subarray(at, at + count)
    return m === 'i8' ? new Int8Array(view.buffer, view.byteOffset, count) : view
  }
  if (r.little === LITTLE_HOST) {
    const copy = r.bytes.slice(at, at + count * size).buffer
    r.pos += count * size
    switch (m) {
      case 'u16':
        return new Uint16Array(copy)
      case 'i16':
        return new Int16Array(copy)
      case 'u32':
        return new Uint32Array(copy)
      case 'i32':
        return new Int32Array(copy)
      case 'f32':
        return new Float32Array(copy)
      case 'f64':
        return new Float64Array(copy)
      case 'u64':
        return Float64Array.from(new BigUint64Array(copy), Number)
      case 'i64':
        return Float64Array.from(new BigInt64Array(copy), Number)
    }
  }
  const out = m === 'f32' ? new Float32Array(count) : new Float64Array(count)
  const align = r.maxAlign
  r.maxAlign = 0 // elements are packed after the first one is aligned
  for (let i = 0; i < count; i++) out[i] = r[m]()
  r.maxAlign = align
  return out
}

/** Builds decoders for every type in a registry (memoized). */
export class DecoderFactory {
  private readonly cache = new Map<string, (r: Reader) => Msg>()
  constructor(
    private readonly reg: MsgRegistry,
    private readonly cdr: boolean
  ) {}

  struct(name: string): (r: Reader) => Msg {
    const hit = this.cache.get(name)
    if (hit) return hit
    const def = this.reg.get(name)
    if (!def) throw new DecodeError(`no definition for ${name}`)
    let readers: [string, Read][] | null = null
    const fn = (r: Reader): Msg => {
      readers ??= def.fields.map((f) => [f.name, this.field(f)] as [string, Read])
      const o: Msg = {}
      for (const [k, read] of readers) o[k] = read(r)
      return o
    }
    this.cache.set(name, fn)
    return fn
  }

  private field(f: FieldDef): Read {
    const one: Read = f.complex ? this.struct(f.type) : primitive(f.type, this.cdr)
    if (f.array === 'none') return one
    const numeric = !f.complex && f.type in NUMERIC
    const fixed = f.array === 'fixed' ? f.length : -1
    return (r) => {
      const count = fixed >= 0 ? fixed : r.u32()
      if (count > r.bytes.byteLength - r.pos + 8 && count > 0) {
        // even one byte per element would not fit (empty structs aside)
        if (!f.complex || this.reg.get(f.type)?.fields.length) throw new DecodeError(`array ${f.name}: ${count} elements cannot fit in the message`)
      }
      if (numeric) return numericArray(r, f.type, count)
      const out: unknown[] = new Array(count)
      for (let i = 0; i < count; i++) out[i] = one(r)
      return out
    }
  }
}

/** A decoder for the registry's root type. `encoding`: 'ros1' or 'cdr'. */
export function makeDecoder(reg: MsgRegistry, encoding: 'ros1' | 'cdr'): Decoder {
  const cdr = encoding === 'cdr'
  const root = new DecoderFactory(reg, cdr).struct(reg.root)
  if (!cdr) return (bytes) => root(new Reader(bytes, 0, true, 0))
  return (bytes) => {
    if (bytes.byteLength < 4) throw new DecodeError('CDR message shorter than its 4-byte header')
    const kind = bytes[1]
    // 0/1: CDR (XCDR1) big/little endian; 6/7: plain XCDR2 (max alignment 4)
    if (bytes[0] !== 0 || (kind > 1 && kind !== 6 && kind !== 7)) throw new DecodeError(`unsupported CDR representation 0x${bytes[0].toString(16)}${kind.toString(16).padStart(2, '0')}`)
    return root(new Reader(bytes, 4, (kind & 1) === 1, kind >= 6 ? 4 : 8))
  }
}

/** JSON messages (MCAP json encoding). */
export function decodeJson(bytes: Uint8Array): Msg {
  const v = JSON.parse(utf8.decode(bytes)) as unknown
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Msg) : { value: v }
}

/** Seconds of a ROS time ({sec, nsec} / {sec, nanosec}), or NaN. */
export function timeOf(t: unknown): number {
  if (!t || typeof t !== 'object') return NaN
  const o = t as { sec?: number; nsec?: number; nanosec?: number; secs?: number; nsecs?: number }
  const s = o.sec ?? o.secs
  const n = o.nanosec ?? o.nsec ?? o.nsecs ?? 0
  return typeof s === 'number' ? s + n * 1e-9 : NaN
}
