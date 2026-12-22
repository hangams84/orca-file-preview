/** CoppeliaSim (V-REP) scenes (.ttt) and models (.ttm), read after the open-source coppeliaSimLib
 *  (sourceCode/serialization/ser.cpp, huffman.c; sceneObjects/*.cpp):
 *  - a 1021-byte header: "VREP", int32 serialization version, int32 minimum reader version, u8
 *    compression (0 none, 1 Huffman), int32 body size, int32 flavor, u16 program version, u32 licence,
 *    u8 revision, u8 file type (1 .ttt, 2 .ttm), then reserved bytes (all little-endian);
 *  - the body, raw or compressed with the Basic Compression Library's Huffman coder (a canonical
 *    depth-first tree, then MSB-first codes);
 *  - records: a 3-letter tag and an int32 byte count (EOF, EOO and NXT have no count). Scene objects
 *    (SHP shape, JNT joint, CMA camera, LGT light, DMY dummy, SNR/RSN sensors, FSE force sensor …)
 *    hold sub-records: `Ids` (int32 handle, int32 parent handle), `Ali`/`Nme` (names), `_fq` (local
 *    pose: 4 + 3 doubles, quaternion w x y z then position). `MTC`/`Tm2` hold the 128×128 thumbnail;
 *    `VIN` the shared mesh buffers (`Ver` float32 xyz, `Ind` int32 triangles).
 *  What this reader does not know (shape-to-buffer links in every version, joint types and ranges,
 *  scripts) is reported, never guessed. No DOM: unit tests run in Node. */

export interface TttHeader {
  version: number
  minVersion: number
  compression: number
  bodySize: number
  flavor: number
  programVersion: number
  licence: number
  revision: number
  fileType: number
  headerSize: number
}
export interface TttObject {
  tag: string
  type: string
  handle: number
  parent: number
  name: string
  /** Local pose: position and quaternion [x, y, z, w]. */
  pos?: [number, number, number]
  quat?: [number, number, number, number]
  /** Indices of the shared mesh buffers this shape names (when found). */
  vertexBuffer?: number
  indexBuffer?: number
  subTags: string[]
}
export interface TttFile {
  header: TttHeader
  objects: TttObject[]
  tags: Map<string, number>
  thumbnail?: { width: number; height: number; rgba: Uint8Array }
  vertexBuffers: Float32Array[]
  indexBuffers: Int32Array[]
  notes: string[]
  bodyBytes: number
}

export class TttError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'TttError'
  }
}

export const OBJECT_TAGS: Record<string, string> = {
  SHP: 'shape',
  JNT: 'joint',
  CMA: 'camera',
  LGT: 'light',
  MIR: 'mirror',
  DMY: 'dummy',
  MKR: 'marker',
  CSO: 'custom object',
  SCT: 'script',
  GRH: 'graph',
  SNR: 'proximity sensor',
  RSN: 'vision sensor',
  OCT: 'octree',
  PTC: 'point cloud',
  PAT: 'path',
  MIL: 'mill',
  FSE: 'force sensor'
}

export const isTtt = (b: Uint8Array): boolean => b.length >= 17 && b[0] === 0x56 && b[1] === 0x52 && b[2] === 0x45 && b[3] === 0x50

export function readHeader(b: Uint8Array): TttHeader {
  if (!isTtt(b)) throw new TttError('ttt-magic', 'the file does not start with "VREP"')
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const version = dv.getInt32(4, true)
  const h: TttHeader = {
    version,
    minVersion: dv.getInt32(8, true),
    compression: b[12],
    bodySize: dv.getInt32(13, true),
    flavor: b.length >= 21 ? dv.getInt32(17, true) : 0,
    programVersion: b.length >= 23 ? dv.getUint16(21, true) : 0,
    licence: b.length >= 27 ? dv.getUint32(23, true) : 0,
    revision: b.length > 27 ? b[27] : 0,
    fileType: b.length > 28 ? b[28] : 0,
    headerSize: version >= 13 ? 1021 : 17
  }
  if (version < 1 || version > 1000) throw new TttError('ttt-version', `serialization version ${version} is not plausible`)
  return h
}

/** Basic Compression Library Huffman decoder: the tree (1 = leaf + 8 symbol bits, 0 = node, child A,
 *  child B), then the codes, MSB first. Decodes exactly `outSize` bytes. */
export function huffmanDecode(input: Uint8Array, outSize: number): Uint8Array {
  if (outSize < 0 || outSize > 1 << 30) throw new TttError('ttt-size', `body size ${outSize} is not plausible`)
  let byte = 0
  let bit = 0
  const read = (): number => {
    if (byte >= input.length) throw new TttError('ttt-truncated', 'the compressed body ends early')
    const v = (input[byte] >> (7 - bit)) & 1
    bit = (bit + 1) & 7
    if (!bit) byte++
    return v
  }
  // nodes: symbol (−1 internal), a, b
  const sym = new Int16Array(511)
  const ca = new Int16Array(511)
  const cb = new Int16Array(511)
  let count = 0
  const recover = (depth: number): number => {
    if (count >= 511 || depth > 300) throw new TttError('ttt-tree', 'the Huffman tree is damaged')
    const k = count++
    sym[k] = -1
    if (read()) {
      let s = 0
      for (let i = 0; i < 8; i++) s = (s << 1) | read()
      sym[k] = s
      return k
    }
    ca[k] = recover(depth + 1)
    cb[k] = recover(depth + 1)
    return k
  }
  const root = recover(0)
  const out = new Uint8Array(outSize)
  if (sym[root] >= 0) {
    out.fill(sym[root])
    return out
  }
  for (let i = 0; i < outSize; i++) {
    let n = root
    while (sym[n] < 0) n = read() ? cb[n] : ca[n]
    out[i] = sym[n]
  }
  return out
}

interface Rec {
  tag: string
  start: number
  end: number
}

const MARKERS = new Set(['EOF', 'EOO', 'NXT'])

/** Records in [from, to): tag + int32 count, markers without a count. Stops at EOF or at bytes that do
 *  not look like a record (returns what was read and whether the range was consumed cleanly). */
function records(b: Uint8Array, from: number, to: number, max = 1_000_000): { recs: Rec[]; clean: boolean } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const recs: Rec[] = []
  let p = from
  while (p + 3 <= to && recs.length < max) {
    const tag = String.fromCharCode(b[p], b[p + 1], b[p + 2])
    if (!/^[\x21-\x7e]{3}$/.test(tag)) return { recs, clean: false }
    if (MARKERS.has(tag)) {
      recs.push({ tag, start: p + 3, end: p + 3 })
      p += 3
      if (tag === 'EOF') return { recs, clean: true }
      continue
    }
    if (p + 7 > to) return { recs, clean: false }
    const n = dv.getInt32(p + 3, true)
    if (n < 0 || p + 7 + n > to) return { recs, clean: false }
    recs.push({ tag, start: p + 7, end: p + 7 + n })
    p += 7 + n
  }
  return { recs, clean: p === to }
}

const latin = new TextDecoder('latin1')
const utf8 = new TextDecoder()

function stringOf(b: Uint8Array, r: Rec): string {
  let s = r.start
  if (r.end - r.start >= 4) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const n = dv.getInt32(s, true)
    if (n === r.end - r.start - 4) s += 4
  }
  const raw = b.subarray(s, r.end)
  try {
    return utf8.decode(raw).replace(/\0+$/, '')
  } catch {
    return latin.decode(raw).replace(/\0+$/, '')
  }
}

export function readTtt(b: Uint8Array): TttFile {
  const header = readHeader(b)
  const notes: string[] = []
  let body: Uint8Array
  const raw = b.subarray(Math.min(header.headerSize, b.length))
  if (header.compression === 1) body = huffmanDecode(raw, header.bodySize)
  else if (header.compression === 0) body = raw
  else throw new TttError('ttt-compression', `compression method ${header.compression} is not known`)
  const top = records(body, 0, body.length)
  if (!top.clean && !top.recs.some((r) => r.tag === 'EOF')) notes.push(`the records end early after ${top.recs.length} record(s)`)
  const tags = new Map<string, number>()
  const objects: TttObject[] = []
  let thumbnail: TttFile['thumbnail']
  const vertexBuffers: Float32Array[] = []
  const indexBuffers: Int32Array[] = []
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength)
  for (const r of top.recs) {
    tags.set(r.tag, (tags.get(r.tag) ?? 0) + 1)
    if (r.tag === 'MTC' || r.tag === 'Tmb') {
      const subs = records(body, r.start, r.end).recs
      const tm = subs.find((s) => s.tag === 'Tm2') ?? (r.tag === 'Tmb' ? r : undefined)
      if (tm && tm.end - tm.start >= 2 && body[tm.start] === 1) {
        const compressed = body[tm.start + 1] === 1
        const data = body.subarray(tm.start + 2, tm.end)
        const rgba = new Uint8Array(128 * 128 * 4)
        if (compressed && data.length >= 128 * 64 * 3) {
          for (let i = 0, o = 0; i < 128 * 64; i++) {
            const b1 = data[3 * i]
            const b2 = data[3 * i + 1]
            const b3 = data[3 * i + 2]
            const px = [b1 & 15, b1 >> 4, b2 & 15, b2 >> 4, b3 & 15, b3 >> 4]
            for (let k = 0; k < 2; k++) {
              const [rr, gg, bb] = [px[3 * k] * 16, px[3 * k + 1] * 16, px[3 * k + 2] * 16]
              rgba[o++] = rr
              rgba[o++] = gg
              rgba[o++] = bb
              rgba[o++] = rr === 0 && gg === 240 && bb === 0 ? 0 : 255
            }
          }
          thumbnail = { width: 128, height: 128, rgba }
        } else if (!compressed && data.length >= 128 * 128 * 4) {
          rgba.set(data.subarray(0, 128 * 128 * 4))
          thumbnail = { width: 128, height: 128, rgba }
        }
      }
      continue
    }
    if (r.tag === 'VIN') {
      for (const s of records(body, r.start, r.end).recs) {
        const n = s.end - s.start
        if (s.tag === 'Ver' && n % 12 === 0) {
          const f = new Float32Array(n / 4)
          for (let i = 0; i < f.length; i++) f[i] = dv.getFloat32(s.start + 4 * i, true)
          vertexBuffers.push(f)
        } else if (s.tag === 'Ind' && n % 12 === 0) {
          const f = new Int32Array(n / 4)
          for (let i = 0; i < f.length; i++) f[i] = dv.getInt32(s.start + 4 * i, true)
          indexBuffers.push(f)
        }
      }
      continue
    }
    const type = OBJECT_TAGS[r.tag]
    if (!type) continue
    const obj: TttObject = { tag: r.tag, type, handle: -1, parent: -1, name: '', subTags: [] }
    // sub-records, and one level further for nested geometry records (Ge2 → Gst …)
    const walk = (from: number, to: number, depth: number) => {
      const { recs } = records(body, from, to)
      for (const s of recs) {
        if (depth === 0 && !MARKERS.has(s.tag)) obj.subTags.push(s.tag)
        const n = s.end - s.start
        if (s.tag === 'Ids' && n >= 8 && obj.handle < 0) {
          obj.handle = dv.getInt32(s.start, true)
          obj.parent = dv.getInt32(s.start + 4, true)
        } else if ((s.tag === 'Ali' || s.tag === 'Nme' || s.tag === 'Anm') && (s.tag === 'Ali' || !obj.name)) obj.name = stringOf(body, s)
        else if (s.tag === '_fq' && n >= 56) {
          const q = [0, 1, 2, 3].map((k) => dv.getFloat64(s.start + 8 * k, true))
          obj.quat = [q[1], q[2], q[3], q[0]]
          obj.pos = [dv.getFloat64(s.start + 32, true), dv.getFloat64(s.start + 40, true), dv.getFloat64(s.start + 48, true)]
        } else if (s.tag === 'Cfq' && n >= 28 && !obj.pos) {
          const q = [0, 1, 2, 3].map((k) => dv.getFloat32(s.start + 4 * k, true))
          obj.quat = [q[1], q[2], q[3], q[0]]
          obj.pos = [dv.getFloat32(s.start + 16, true), dv.getFloat32(s.start + 20, true), dv.getFloat32(s.start + 24, true)]
        } else if (s.tag === 'Vev' && n >= 4 && obj.vertexBuffer == null) obj.vertexBuffer = dv.getInt32(s.start, true)
        else if (s.tag === 'Inv' && n >= 4 && obj.indexBuffer == null) obj.indexBuffer = dv.getInt32(s.start, true)
        else if (depth < 4 && n >= 7 && (s.tag === 'Ge2' || s.tag === 'Gst' || s.tag === 'Gsg' || s.tag === 'Gs2' || s.tag === 'Mes')) {
          const inner = records(body, s.start, s.end)
          if (inner.clean || inner.recs.length) walk(s.start, s.end, depth + 1)
        }
      }
    }
    walk(r.start, r.end, 0)
    if (!obj.name) obj.name = `${type} ${obj.handle >= 0 ? obj.handle : objects.length + 1}`
    objects.push(obj)
  }
  if (!objects.length) notes.push('no scene objects were found in the records')
  return { header, objects, tags, thumbnail, vertexBuffers, indexBuffers, notes, bodyBytes: body.length }
}
