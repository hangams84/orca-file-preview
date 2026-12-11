/** AI model "skeletons": the structure of a model file without its tensor data, in a form File
 *  Preview's AI model renderer (plugin/editor/renderers/aimodel/) already reads:
 *
 *  - safetensors: the same header (names, dtypes, shapes, data_offsets) and no data. The renderer
 *    shows every tensor and notes that the data is missing.
 *  - GGUF: header, every key-value and every tensor info; the data section is cut. One string
 *    key-value `lfx.skeleton` is added so the renderer's metadata says what happened.
 *  - PyTorch zip checkpoints (.pt/.pth/.ckpt): every entry except the `data/<n>` storages, copied
 *    unchanged, so data.pkl still names every tensor.
 *  - ONNX with embedded weights: each initializer's data fields are dropped and it is marked as
 *    external data (location `lfx-skeleton-removed`), as the renderer already shows external data.
 *  - NumPy .npz: written as a safetensors skeleton (names, dtypes, shapes), since the renderer
 *    refuses truncated .npy members. */
import { open, writeFile, type FileHandle } from 'node:fs/promises'
import { ZipReader, ZipWriter } from './zip.ts'
import { CancelledError, tick, UserError } from './util.ts'

export interface SkeletonResult {
  bytes: number
  tensors: number
  /** Bytes of tensor data left out. */
  dropped: number
  format: string
  outExt: string
}

export const SKELETON_NOTE = 'File Preview Large File Extension: tensor data removed (structure only)'

// ---------------------------------------------------------------------------------------------
// safetensors

export async function safetensorsSkeleton(src: string, dst: string): Promise<SkeletonResult> {
  const fh = await open(src, 'r')
  try {
    const size = (await fh.stat()).size
    const lb = Buffer.alloc(8)
    await fh.read(lb, 0, 8, 0)
    const n = Number(lb.readBigUInt64LE(0))
    if (n < 2 || n > 100 * 1024 * 1024 || 8 + n > size) throw new UserError('The safetensors header length is invalid.')
    const hb = Buffer.alloc(n)
    await fh.read(hb, 0, n, 8)
    const header = JSON.parse(hb.toString('utf8')) as Record<string, unknown>
    const meta = { ...((header['__metadata__'] as Record<string, string>) ?? {}), 'lfx.skeleton': `${SKELETON_NOTE}; original ${size} bytes` }
    const out = { __metadata__: meta, ...Object.fromEntries(Object.entries(header).filter(([k]) => k !== '__metadata__')) }
    const tensors = Object.keys(out).length - 1
    const bytes = await writeSafetensorsHeader(dst, out)
    return { bytes, tensors, dropped: size - 8 - n, format: 'safetensors', outExt: 'safetensors' }
  } finally {
    await fh.close()
  }
}

async function writeSafetensorsHeader(dst: string, header: Record<string, unknown>): Promise<number> {
  let json = Buffer.from(JSON.stringify(header), 'utf8')
  if (json.length % 8) json = Buffer.concat([json, Buffer.alloc(8 - (json.length % 8), 0x20)])
  const len = Buffer.alloc(8)
  len.writeBigUInt64LE(BigInt(json.length))
  await writeFile(dst, Buffer.concat([len, json]))
  return 8 + json.length
}

// ---------------------------------------------------------------------------------------------
// positional reader

class Reader {
  private buf = Buffer.alloc(0)
  private at = 0
  constructor(readonly fh: FileHandle, readonly size: number, public pos = 0) {}
  async need(n: number): Promise<Buffer> {
    if (this.pos + n > this.size) throw new UserError(`The file ends early (offset ${this.pos}).`)
    if (this.pos < this.at || this.pos + n > this.at + this.buf.length) {
      const len = Math.max(n, 1 << 20)
      this.buf = Buffer.alloc(Math.min(len, this.size - this.pos))
      await this.fh.read(this.buf, 0, this.buf.length, this.pos)
      this.at = this.pos
    }
    const o = this.pos - this.at
    this.pos += n
    return this.buf.subarray(o, o + n)
  }
  async u32(): Promise<number> {
    return (await this.need(4)).readUInt32LE(0)
  }
  async u64(): Promise<number> {
    return Number((await this.need(8)).readBigUInt64LE(0))
  }
  async varint(): Promise<number> {
    let shift = 0
    let v = 0
    for (;;) {
      const b = (await this.need(1))[0]
      v += (b & 0x7f) * 2 ** shift
      if (!(b & 0x80)) return v
      shift += 7
      if (shift > 63) throw new UserError('Damaged varint.')
    }
  }
}

// ---------------------------------------------------------------------------------------------
// GGUF

const GGUF_FIXED: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 }

export async function ggufSkeleton(src: string, dst: string): Promise<SkeletonResult> {
  const fh = await open(src, 'r')
  try {
    const size = (await fh.stat()).size
    const r = new Reader(fh, size)
    const magic = (await r.need(4)).toString('latin1')
    if (magic !== 'GGUF') throw new UserError('This is not a GGUF file.')
    const version = await r.u32()
    if (version > 0xffff) throw new UserError('Big-endian GGUF is not supported.')
    const v1 = version === 1
    const count = async (): Promise<number> => (v1 ? r.u32() : r.u64())
    const nTensorsPos = r.pos
    const nTensors = await count()
    const nKvPos = r.pos
    const nKv = await count()
    const skipString = async (): Promise<string> => {
      const n = await count()
      return (await r.need(n)).toString('utf8')
    }
    const skipValue = async (t: number): Promise<number | null> => {
      if (t === 8) {
        await skipString()
        return null
      }
      if (t === 9) {
        const it = await r.u32()
        const n = await count()
        if (it === 8) for (let i = 0; i < n; i++) await skipString()
        else if (GGUF_FIXED[it]) await r.need(GGUF_FIXED[it] * n)
        else throw new UserError(`Unknown GGUF array type ${it}.`)
        return null
      }
      const s = GGUF_FIXED[t]
      if (!s) throw new UserError(`Unknown GGUF value type ${t}.`)
      const b = await r.need(s)
      return s === 4 ? b.readUInt32LE(0) : s === 8 ? Number(b.readBigUInt64LE(0)) : b[0]
    }
    let alignment = 32
    for (let i = 0; i < nKv; i++) {
      const key = await skipString()
      const t = await r.u32()
      const v = await skipValue(t)
      if (key === 'general.alignment' && typeof v === 'number' && v > 0) alignment = v
    }
    const kvEnd = r.pos
    let dataBytes = 0
    for (let i = 0; i < nTensors; i++) {
      await skipString()
      const nd = await r.u32()
      await r.need(nd * (v1 ? 4 : 8))
      await r.u32() // type
      await r.u64() // offset
      if (i % 4096 === 0) await tick()
    }
    const infoEnd = r.pos
    const dataStart = Math.ceil(infoEnd / alignment) * alignment
    dataBytes = size - dataStart
    // copy header, add one string key-value at the end of the key-value section
    const head = Buffer.alloc(kvEnd)
    await fh.read(head, 0, kvEnd, 0)
    const infos = Buffer.alloc(infoEnd - kvEnd)
    await fh.read(infos, 0, infos.length, kvEnd)
    const num = (n: number): Buffer => {
      const b = Buffer.alloc(v1 ? 4 : 8)
      if (v1) b.writeUInt32LE(n)
      else b.writeBigUInt64LE(BigInt(n))
      return b
    }
    const key = Buffer.from('lfx.skeleton', 'utf8')
    const val = Buffer.from(`${SKELETON_NOTE}; original ${size} bytes`, 'utf8')
    const t8 = Buffer.alloc(4)
    t8.writeUInt32LE(8)
    num(nKv + 1).copy(head, nKvPos)
    void nTensorsPos
    const out = Buffer.concat([head, num(key.length), key, t8, num(val.length), val, infos])
    await writeFile(dst, out)
    return { bytes: out.length, tensors: nTensors, dropped: dataBytes, format: 'gguf', outExt: 'gguf' }
  } finally {
    await fh.close()
  }
}

// ---------------------------------------------------------------------------------------------
// PyTorch zip

export async function torchZipSkeleton(src: string, dst: string, ext: string): Promise<SkeletonResult> {
  let zip: ZipReader
  try {
    zip = await ZipReader.open(src)
  } catch {
    throw new UserError('Only zip-format PyTorch checkpoints (torch.save since 1.6) can be reduced; this one is the legacy format.')
  }
  try {
    if (!zip.entries.some((e) => /(^|\/)data\.pkl$/.test(e.name))) throw new UserError('This archive has no data.pkl: it is not a PyTorch checkpoint.')
    const w = new ZipWriter(dst)
    let dropped = 0
    let tensors = 0
    for (const e of zip.entries) {
      if (/(^|\/)data\/\d+$/.test(e.name)) {
        dropped += e.size
        tensors++
        continue
      }
      await w.addRaw(e.name, await zip.raw(e), e.method, e.crc, e.size)
    }
    const bytes = await w.close()
    return { bytes, tensors, dropped, format: 'pytorch-zip', outExt: ext }
  } finally {
    await zip.close()
  }
}

// ---------------------------------------------------------------------------------------------
// ONNX

const varintBuf = (v: number): Buffer => {
  const out: number[] = []
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80)
    v = Math.floor(v / 0x80)
  }
  out.push(v)
  return Buffer.from(out)
}
const field = (no: number, wire: number): Buffer => varintBuf(no * 8 + wire)
const lenField = (no: number, payload: Buffer): Buffer => Buffer.concat([field(no, 2), varintBuf(payload.length), payload])

interface Field {
  no: number
  wire: number
  /** Start of the tag, start of the payload (after the length for LEN), end. */
  start: number
  body: number
  end: number
}

async function nextField(r: Reader): Promise<Field> {
  const start = r.pos
  const tag = await r.varint()
  const no = Math.floor(tag / 8)
  const wire = tag & 7
  if (wire === 0) {
    await r.varint()
    return { no, wire, start, body: start, end: r.pos }
  }
  if (wire === 1) {
    await r.need(8)
    return { no, wire, start, body: start, end: r.pos }
  }
  if (wire === 5) {
    await r.need(4)
    return { no, wire, start, body: start, end: r.pos }
  }
  if (wire === 2) {
    const len = await r.varint()
    const body = r.pos
    r.pos = body + len
    if (r.pos > r.size) throw new UserError('The ONNX file is truncated.')
    return { no, wire, start, body, end: r.pos }
  }
  throw new UserError(`Unsupported protobuf wire type ${wire}: this is not an ONNX model.`)
}

async function slice(fh: FileHandle, a: number, b: number): Promise<Buffer> {
  const buf = Buffer.alloc(b - a)
  if (buf.length) await fh.read(buf, 0, buf.length, a)
  return buf
}

const TENSOR_DATA = new Set([4, 5, 6, 7, 9, 10, 11, 13, 14])

export async function onnxSkeleton(src: string, dst: string, signal?: AbortSignal): Promise<SkeletonResult> {
  const fh = await open(src, 'r')
  try {
    const size = (await fh.stat()).size
    const r = new Reader(fh, size)
    const parts: Buffer[] = []
    let tensors = 0
    let dropped = 0
    let sawGraph = false
    while (r.pos < size) {
      const f = await nextField(r)
      if (f.no === 7 && f.wire === 2) {
        sawGraph = true
        const g = new Reader(fh, f.end, f.body)
        const gparts: Buffer[] = []
        while (g.pos < f.end) {
          if (signal?.aborted) throw new CancelledError()
          const gf = await nextField(g)
          if (gf.no === 5 && gf.wire === 2) {
            // TensorProto: keep its description, drop its data
            const t = new Reader(fh, gf.end, gf.body)
            const keep: Buffer[] = []
            let dataLen = 0
            while (t.pos < gf.end) {
              const tf = await nextField(t)
              if (TENSOR_DATA.has(tf.no)) {
                if (tf.no !== 13 && tf.no !== 14) dataLen += tf.end - tf.body
              } else keep.push(await slice(fh, tf.start, tf.end))
            }
            const entry = (k: string, v: string): Buffer => lenField(13, Buffer.concat([lenField(1, Buffer.from(k)), lenField(2, Buffer.from(v))]))
            keep.push(entry('location', 'lfx-skeleton-removed'), entry('offset', '0'), entry('length', String(dataLen)), Buffer.concat([field(14, 0), varintBuf(1)]))
            gparts.push(lenField(5, Buffer.concat(keep)))
            tensors++
            dropped += dataLen
            if (tensors % 256 === 0) await tick()
          } else gparts.push(await slice(fh, gf.start, gf.end))
        }
        parts.push(lenField(7, Buffer.concat(gparts)))
      } else parts.push(await slice(fh, f.start, f.end))
    }
    if (!sawGraph) throw new UserError('This ONNX file has no graph.')
    // a metadata_props entry (field 14) records what happened
    parts.push(lenField(14, Buffer.concat([lenField(1, Buffer.from('lfx.skeleton')), lenField(2, Buffer.from(`${SKELETON_NOTE}; original ${size} bytes`))])))
    const out = Buffer.concat(parts)
    await writeFile(dst, out)
    return { bytes: out.length, tensors, dropped, format: 'onnx', outExt: 'onnx' }
  } finally {
    await fh.close()
  }
}

// ---------------------------------------------------------------------------------------------
// NumPy .npz → safetensors skeleton

const NPY_TO_ST: Record<string, string> = {
  f8: 'F64', f4: 'F32', f2: 'F16', i8: 'I64', i4: 'I32', i2: 'I16', i1: 'I8', u8: 'U64', u4: 'U32', u2: 'U16', u1: 'U8', b1: 'BOOL', c8: 'C64'
}

/** Parses the start of a .npy member: dtype descr and shape. */
export function parseNpyHeader(b: Buffer): { descr: string; shape: number[]; fortran: boolean; headerLen: number } {
  if (b.length < 10 || b[0] !== 0x93 || b.toString('latin1', 1, 6) !== 'NUMPY') throw new UserError('not a .npy member')
  const major = b[6]
  const hlen = major >= 2 ? b.readUInt32LE(8) : b.readUInt16LE(8)
  const start = major >= 2 ? 12 : 10
  const text = b.toString('latin1', start, Math.min(b.length, start + hlen))
  const descr = /'descr'\s*:\s*'([^']*)'/.exec(text)?.[1] ?? '?'
  const shape = (/'shape'\s*:\s*\(([^)]*)\)/.exec(text)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(Number)
  const fortran = /'fortran_order'\s*:\s*True/.test(text)
  return { descr, shape, fortran, headerLen: start + hlen }
}

export async function npzSkeleton(src: string, dst: string): Promise<SkeletonResult> {
  const zip = await ZipReader.open(src)
  try {
    const header: Record<string, unknown> = {}
    let off = 0
    let dropped = 0
    let tensors = 0
    const notes: string[] = []
    for (const e of zip.entries) {
      if (!e.name.endsWith('.npy')) continue
      const s = await zip.stream(e)
      let head = Buffer.alloc(0)
      for await (const c of s as AsyncIterable<Buffer>) {
        head = Buffer.concat([head, c])
        if (head.length >= 65536 + 12) break
      }
      s.destroy()
      const h = parseNpyHeader(head)
      const code = h.descr.replace(/^[<>|=]/, '')
      const st = NPY_TO_ST[code] ?? code.toUpperCase()
      const item = Number(code.slice(1)) || 1
      const n = h.shape.reduce((a, b) => a * b, 1)
      const len = NPY_TO_ST[code] ? n * item : 0
      if (!NPY_TO_ST[code]) notes.push(`${e.name}: dtype ${h.descr}`)
      header[e.name.replace(/\.npy$/, '')] = { dtype: st, shape: h.shape, data_offsets: [off, off + len] }
      off += len
      dropped += e.size
      tensors++
    }
    const meta: Record<string, string> = { format: 'numpy', 'lfx.skeleton': `${SKELETON_NOTE}; converted from .npz (${zip.size} bytes)` }
    if (notes.length) meta['lfx.unmapped'] = notes.join('; ').slice(0, 2000)
    const bytes = await writeSafetensorsHeader(dst, { __metadata__: meta, ...header })
    return { bytes, tensors, dropped, format: 'npz', outExt: 'safetensors' }
  } finally {
    await zip.close()
  }
}

/** Picks the writer for an extension; `ext` is lower case without the dot. */
export async function writeSkeleton(src: string, dstNoExt: string, ext: string, signal?: AbortSignal): Promise<SkeletonResult & { path: string }> {
  const fh = await open(src, 'r')
  const magic = Buffer.alloc(4)
  await fh.read(magic, 0, 4, 0)
  await fh.close()
  const isZip = magic.readUInt32LE(0) === 0x04034b50
  let res: SkeletonResult
  let path: string
  if (ext === 'safetensors') res = await safetensorsSkeleton(src, (path = `${dstNoExt}.safetensors`))
  else if (ext === 'gguf') res = await ggufSkeleton(src, (path = `${dstNoExt}.gguf`))
  else if (ext === 'onnx') res = await onnxSkeleton(src, (path = `${dstNoExt}.onnx`), signal)
  else if (ext === 'npz') res = await npzSkeleton(src, (path = `${dstNoExt}.safetensors`))
  else if (['pt', 'pth', 'ckpt'].includes(ext)) {
    if (!isZip) throw new UserError('Only zip-format PyTorch checkpoints (torch.save since 1.6) can be reduced; this one is the legacy format.')
    res = await torchZipSkeleton(src, (path = `${dstNoExt}.${ext}`), ext)
  } else throw new UserError(`No skeleton writer for .${ext}.`)
  return { ...res, path }
}
