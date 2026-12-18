/** Protobuf messages of MCAP protobuf channels: the schema is a FileDescriptorSet (google.protobuf
 *  descriptor.proto); messages decode into objects with the field names it gives. Without a usable
 *  descriptor the wire format is shown by field number. No reflection, no code generation. */

export type PbMsg = Record<string, unknown>

class Wire {
  pos = 0
  readonly dv: DataView
  constructor(readonly b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  get done(): boolean {
    return this.pos >= this.b.length
  }
  varint(): number {
    let v = 0
    let mul = 1
    for (let k = 0; k < 10; k++) {
      if (this.pos >= this.b.length) throw new RangeError('protobuf varint cut short')
      const c = this.b[this.pos++]
      v += (c & 0x7f) * mul
      if (c < 0x80) return v
      mul *= 128
    }
    throw new RangeError('protobuf varint too long')
  }
  bytes(): Uint8Array {
    const n = this.varint()
    if (this.pos + n > this.b.length) throw new RangeError('protobuf field cut short')
    const v = this.b.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  fixed32(): number {
    if (this.pos + 4 > this.b.length) throw new RangeError('protobuf field cut short')
    const v = this.dv.getUint32(this.pos, true)
    this.pos += 4
    return v
  }
  fixed64(): [number, number] {
    if (this.pos + 8 > this.b.length) throw new RangeError('protobuf field cut short')
    const lo = this.dv.getUint32(this.pos, true)
    const hi = this.dv.getUint32(this.pos + 4, true)
    this.pos += 8
    return [lo, hi]
  }
  /** Calls `fn(field, wireType)` for each field; `fn` must consume the value. */
  each(fn: (field: number, wt: number) => void): void {
    while (!this.done) {
      const key = this.varint()
      fn(Math.floor(key / 8), key & 7)
    }
  }
  skip(wt: number): void {
    if (wt === 0) this.varint()
    else if (wt === 1) this.pos += 8
    else if (wt === 2) this.bytes()
    else if (wt === 5) this.pos += 4
    else throw new RangeError(`protobuf wire type ${wt} not supported`)
  }
}

const utf8 = new TextDecoder()

interface PbField {
  name: string
  number: number
  repeated: boolean
  type: number
  typeName: string
}
interface PbType {
  name: string
  fields: Map<number, PbField>
}

/** Message types of a FileDescriptorSet by full name (".pkg.Name" without the dot). */
export function parseDescriptorSet(b: Uint8Array): Map<string, PbType> {
  const out = new Map<string, PbType>()
  const message = (bytes: Uint8Array, prefix: string) => {
    const r = new Wire(bytes)
    let name = ''
    const fields: PbField[] = []
    const nested: Uint8Array[] = []
    r.each((f, wt) => {
      if (f === 1 && wt === 2) name = utf8.decode(r.bytes())
      else if (f === 2 && wt === 2) {
        const fr = new Wire(r.bytes())
        const fd: PbField = { name: '', number: 0, repeated: false, type: 0, typeName: '' }
        fr.each((g, w) => {
          if (g === 1 && w === 2) fd.name = utf8.decode(fr.bytes())
          else if (g === 3 && w === 0) fd.number = fr.varint()
          else if (g === 4 && w === 0) fd.repeated = fr.varint() === 3
          else if (g === 5 && w === 0) fd.type = fr.varint()
          else if (g === 6 && w === 2) fd.typeName = utf8.decode(fr.bytes()).replace(/^\./, '')
          else fr.skip(w)
        })
        fields.push(fd)
      } else if (f === 3 && wt === 2) nested.push(r.bytes())
      else r.skip(wt)
    })
    const full = prefix ? `${prefix}.${name}` : name
    out.set(full, { name: full, fields: new Map(fields.map((x) => [x.number, x])) })
    for (const n of nested) message(n, full)
  }
  const set = new Wire(b)
  set.each((f, wt) => {
    if (f !== 1 || wt !== 2) return set.skip(wt)
    const file = new Wire(set.bytes())
    let pkg = ''
    const msgs: Uint8Array[] = []
    file.each((g, w) => {
      if (g === 2 && w === 2) pkg = utf8.decode(file.bytes())
      else if (g === 4 && w === 2) msgs.push(file.bytes())
      else file.skip(w)
    })
    for (const m of msgs) message(m, pkg)
  })
  return out
}

const zigzag = (v: number) => (v % 2 ? -(v + 1) / 2 : v / 2)

function scalar(type: number, r: Wire, wt: number): unknown {
  switch (type) {
    case 1: {
      const v = r.dv.getFloat64(r.pos, true)
      r.pos += 8
      return v
    }
    case 2: {
      const v = r.dv.getFloat32(r.pos, true)
      r.pos += 4
      return v
    }
    case 6:
    case 16: {
      const [lo, hi] = r.fixed64()
      return type === 16 && hi & 0x80000000 ? -((~hi >>> 0) * 4294967296 + (~lo >>> 0) + 1) : hi * 4294967296 + lo
    }
    case 7:
      return r.fixed32()
    case 15:
      return r.fixed32() | 0
    case 8:
      return r.varint() !== 0
    case 17:
    case 18:
      return zigzag(r.varint())
    case 5: {
      const v = r.varint()
      return v >= 2 ** 63 ? v - 2 ** 64 : v > 2 ** 31 - 1 && v < 2 ** 32 ? v | 0 : v
    }
    case 3: {
      const v = r.varint()
      return v >= 2 ** 63 ? v - 2 ** 64 : v
    }
    default:
      if (wt === 0) return r.varint()
      r.skip(wt)
      return null
  }
}

/** Decodes `bytes` as message `typeName` of `types`; unknown fields keep their number as key. */
export function decodeProto(types: Map<string, PbType>, typeName: string, bytes: Uint8Array, depth = 0): PbMsg {
  const t = types.get(typeName)
  const r = new Wire(bytes)
  const o: PbMsg = {}
  if (depth > 64) return o
  const put = (f: PbField | undefined, key: string, v: unknown) => {
    if (f?.repeated) ((o[key] ??= []) as unknown[]).push(v)
    else o[key] = v
  }
  r.each((num, wt) => {
    const f = t?.fields.get(num)
    const key = f?.name || String(num)
    if (!f) {
      put(undefined, key, wt === 2 ? r.bytes() : wt === 0 ? r.varint() : wt === 5 ? r.fixed32() : wt === 1 ? r.fixed64()[0] : (r.skip(wt), null))
      return
    }
    if (f.type === 11) put(f, key, decodeProto(types, f.typeName, r.bytes(), depth + 1))
    else if (f.type === 9) put(f, key, utf8.decode(r.bytes()))
    else if (f.type === 12) put(f, key, r.bytes())
    else if (wt === 2 && f.type !== 9) {
      // packed repeated scalars
      const sub = new Wire(r.bytes())
      const arr: unknown[] = []
      const w = f.type === 1 || f.type === 6 || f.type === 16 ? 1 : f.type === 2 || f.type === 7 || f.type === 15 ? 5 : 0
      while (!sub.done) arr.push(scalar(f.type, sub, w))
      o[key] = [...((o[key] as unknown[]) ?? []), ...arr]
    } else put(f, key, scalar(f.type, r, wt))
  })
  return o
}
