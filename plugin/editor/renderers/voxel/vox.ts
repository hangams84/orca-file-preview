/** MagicaVoxel .vox reader: RIFF-like chunks (MAIN, PACK, SIZE, XYZI, RGBA) and the scene graph of newer
 *  files (nTRN transforms, nGRP groups, nSHP shapes, LAYR layers, MATL materials). Bounds-checked; damaged
 *  files throw PreviewError-friendly VoxError codes. */

export class VoxError extends Error {
  constructor(
    readonly code: string,
    en: string,
    readonly ko: string
  ) {
    super(en)
  }
}

export interface VoxModel {
  size: [number, number, number]
  /** x, y, z, colour index per voxel */
  voxels: Uint8Array
  count: number
}

export interface VoxInstance {
  model: number
  name: string
  /** 3×3 rotation, row-major, entries -1, 0, 1 */
  rotation: number[]
  translation: [number, number, number]
  layer: number
  hidden: boolean
}

export interface VoxFile {
  version: number
  models: VoxModel[]
  /** RGBA by colour index (index 0 unused), 256 × 4 bytes, sRGB */
  palette: Uint8Array
  paletteFromFile: boolean
  instances: VoxInstance[]
  /** True when the file has a scene graph (nTRN …); otherwise models are placed side by side. */
  sceneGraph: boolean
  materials: { id: number; props: Record<string, string> }[]
  layers: { id: number; name: string; hidden: boolean }[]
  chunks: Record<string, number>
}

/** MagicaVoxel's default palette (as in three.js VOXLoader, MIT), 0xAABBGGRR by colour index. */
const DEFAULT_PALETTE = [
  0x00000000, 0xffffffff, 0xffccffff, 0xff99ffff, 0xff66ffff, 0xff33ffff, 0xff00ffff, 0xffffccff, 0xffccccff, 
  0xff99ccff, 0xff66ccff, 0xff33ccff, 0xff00ccff, 0xffff99ff, 0xffcc99ff, 0xff9999ff, 0xff6699ff, 0xff3399ff, 
  0xff0099ff, 0xffff66ff, 0xffcc66ff, 0xff9966ff, 0xff6666ff, 0xff3366ff, 0xff0066ff, 0xffff33ff, 0xffcc33ff, 
  0xff9933ff, 0xff6633ff, 0xff3333ff, 0xff0033ff, 0xffff00ff, 0xffcc00ff, 0xff9900ff, 0xff6600ff, 0xff3300ff, 
  0xff0000ff, 0xffffffcc, 0xffccffcc, 0xff99ffcc, 0xff66ffcc, 0xff33ffcc, 0xff00ffcc, 0xffffcccc, 0xffcccccc, 
  0xff99cccc, 0xff66cccc, 0xff33cccc, 0xff00cccc, 0xffff99cc, 0xffcc99cc, 0xff9999cc, 0xff6699cc, 0xff3399cc, 
  0xff0099cc, 0xffff66cc, 0xffcc66cc, 0xff9966cc, 0xff6666cc, 0xff3366cc, 0xff0066cc, 0xffff33cc, 0xffcc33cc, 
  0xff9933cc, 0xff6633cc, 0xff3333cc, 0xff0033cc, 0xffff00cc, 0xffcc00cc, 0xff9900cc, 0xff6600cc, 0xff3300cc, 
  0xff0000cc, 0xffffff99, 0xffccff99, 0xff99ff99, 0xff66ff99, 0xff33ff99, 0xff00ff99, 0xffffcc99, 0xffcccc99, 
  0xff99cc99, 0xff66cc99, 0xff33cc99, 0xff00cc99, 0xffff9999, 0xffcc9999, 0xff999999, 0xff669999, 0xff339999, 
  0xff009999, 0xffff6699, 0xffcc6699, 0xff996699, 0xff666699, 0xff336699, 0xff006699, 0xffff3399, 0xffcc3399, 
  0xff993399, 0xff663399, 0xff333399, 0xff003399, 0xffff0099, 0xffcc0099, 0xff990099, 0xff660099, 0xff330099, 
  0xff000099, 0xffffff66, 0xffccff66, 0xff99ff66, 0xff66ff66, 0xff33ff66, 0xff00ff66, 0xffffcc66, 0xffcccc66, 
  0xff99cc66, 0xff66cc66, 0xff33cc66, 0xff00cc66, 0xffff9966, 0xffcc9966, 0xff999966, 0xff669966, 0xff339966, 
  0xff009966, 0xffff6666, 0xffcc6666, 0xff996666, 0xff666666, 0xff336666, 0xff006666, 0xffff3366, 0xffcc3366, 
  0xff993366, 0xff663366, 0xff333366, 0xff003366, 0xffff0066, 0xffcc0066, 0xff990066, 0xff660066, 0xff330066, 
  0xff000066, 0xffffff33, 0xffccff33, 0xff99ff33, 0xff66ff33, 0xff33ff33, 0xff00ff33, 0xffffcc33, 0xffcccc33, 
  0xff99cc33, 0xff66cc33, 0xff33cc33, 0xff00cc33, 0xffff9933, 0xffcc9933, 0xff999933, 0xff669933, 0xff339933, 
  0xff009933, 0xffff6633, 0xffcc6633, 0xff996633, 0xff666633, 0xff336633, 0xff006633, 0xffff3333, 0xffcc3333, 
  0xff993333, 0xff663333, 0xff333333, 0xff003333, 0xffff0033, 0xffcc0033, 0xff990033, 0xff660033, 0xff330033, 
  0xff000033, 0xffffff00, 0xffccff00, 0xff99ff00, 0xff66ff00, 0xff33ff00, 0xff00ff00, 0xffffcc00, 0xffcccc00, 
  0xff99cc00, 0xff66cc00, 0xff33cc00, 0xff00cc00, 0xffff9900, 0xffcc9900, 0xff999900, 0xff669900, 0xff339900, 
  0xff009900, 0xffff6600, 0xffcc6600, 0xff996600, 0xff666600, 0xff336600, 0xff006600, 0xffff3300, 0xffcc3300, 
  0xff993300, 0xff663300, 0xff333300, 0xff003300, 0xffff0000, 0xffcc0000, 0xff990000, 0xff660000, 0xff330000, 
  0xff0000ee, 0xff0000dd, 0xff0000bb, 0xff0000aa, 0xff000088, 0xff000077, 0xff000055, 0xff000044, 0xff000022, 
  0xff000011, 0xff00ee00, 0xff00dd00, 0xff00bb00, 0xff00aa00, 0xff008800, 0xff007700, 0xff005500, 0xff004400, 
  0xff002200, 0xff001100, 0xffee0000, 0xffdd0000, 0xffbb0000, 0xffaa0000, 0xff880000, 0xff770000, 0xff550000, 
  0xff440000, 0xff220000, 0xff110000, 0xffeeeeee, 0xffdddddd, 0xffbbbbbb, 0xffaaaaaa, 0xff888888, 0xff777777, 
  0xff555555, 0xff444444, 0xff222222, 0xff111111
]

export function defaultPalette(): Uint8Array {
  const p = new Uint8Array(1024)
  for (let i = 0; i < 256; i++) {
    const v = DEFAULT_PALETTE[i] >>> 0
    p[i * 4] = v & 255
    p[i * 4 + 1] = (v >>> 8) & 255
    p[i * 4 + 2] = (v >>> 16) & 255
    p[i * 4 + 3] = (v >>> 24) & 255
  }
  return p
}

const bad = (code: string, en: string, ko: string): never => {
  throw new VoxError(code, en, ko)
}

/** Total voxels accepted (a full 256³ model is 16.7 M). */
export const MAX_VOXELS = 20_000_000

export function parseVox(bytes: Uint8Array): VoxFile {
  if (bytes.length < 8 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'VOX ') bad('vox-magic', 'This is not a MagicaVoxel file (no "VOX " signature).', 'MagicaVoxel 파일이 아닙니다 ("VOX " 서명이 없음).')
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const version = dv.getInt32(4, true)
  const out: VoxFile = { version, models: [], palette: defaultPalette(), paletteFromFile: false, instances: [], sceneGraph: false, materials: [], layers: [], chunks: {} }
  type Node = { type: 'T'; child: number; name: string; hidden: boolean; layer: number; rotation: number[]; translation: [number, number, number] } | { type: 'G'; children: number[] } | { type: 'S'; models: number[] }
  const nodes = new Map<number, Node>()
  let size: [number, number, number] | null = null
  let total = 0

  const readChunk = (pos: number, end: number): number => {
    if (pos + 12 > end) bad('vox-truncated', 'The .vox file is cut short.', '.vox 파일이 잘렸습니다.')
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3])
    const n = dv.getInt32(pos + 4, true)
    const m = dv.getInt32(pos + 8, true)
    const c0 = pos + 12
    if (n < 0 || m < 0 || c0 + n + m > end) bad('vox-truncated', `The .vox chunk ${JSON.stringify(id)} runs past the end of the file.`, `.vox 청크 ${JSON.stringify(id)}가 파일 끝을 넘어갑니다.`)
    out.chunks[id] = (out.chunks[id] ?? 0) + 1
    content(id, c0, c0 + n)
    let p = c0 + n
    const cend = p + m
    while (p < cend) p = readChunk(p, cend)
    return cend
  }

  const content = (id: string, s: number, e: number) => {
    let p = s
    const i32 = () => {
      if (p + 4 > e) bad('vox-truncated', `The .vox chunk ${id} is cut short.`, `.vox 청크 ${id}가 잘렸습니다.`)
      const v = dv.getInt32(p, true)
      p += 4
      return v
    }
    const str = () => {
      const n = i32()
      if (n < 0 || p + n > e) bad('vox-truncated', `A string in the .vox chunk ${id} is cut short.`, `.vox 청크 ${id}의 문자열이 잘렸습니다.`)
      const t = new TextDecoder().decode(bytes.subarray(p, p + n))
      p += n
      return t
    }
    const dict = () => {
      const n = i32()
      if (n < 0 || n > 4096) bad('vox-damaged', 'A .vox dictionary is damaged.', '.vox 사전이 손상되었습니다.')
      const d: Record<string, string> = {}
      for (let k = 0; k < n; k++) d[str()] = str()
      return d
    }
    switch (id) {
      case 'SIZE': {
        const x = i32(), y = i32(), z = i32()
        if (!(x > 0 && y > 0 && z > 0 && x <= 2048 && y <= 2048 && z <= 2048)) bad('vox-size', `The model size ${x} × ${y} × ${z} is invalid.`, `모델 크기 ${x} × ${y} × ${z}가 잘못되었습니다.`)
        size = [x, y, z]
        break
      }
      case 'XYZI': {
        const n = i32()
        if (!size) bad('vox-damaged', 'Voxel data comes before the model size.', '모델 크기보다 복셀 데이터가 먼저 나옵니다.')
        if (n < 0 || p + n * 4 > e) bad('vox-truncated', 'The voxel list is cut short.', '복셀 목록이 잘렸습니다.')
        total += n
        if (total > MAX_VOXELS) bad('vox-too-many', `This file has too many voxels (over ${MAX_VOXELS.toLocaleString('en-US')}).`, `복셀이 너무 많습니다 (${MAX_VOXELS.toLocaleString()}개 초과).`)
        out.models.push({ size: size!, voxels: bytes.slice(p, p + n * 4), count: n })
        size = null
        break
      }
      case 'RGBA': {
        if (e - s < 1024) bad('vox-truncated', 'The palette is cut short.', '팔레트가 잘렸습니다.')
        const pal = new Uint8Array(1024)
        // file colour i is colour index i + 1
        pal.set(bytes.subarray(s, s + 1020), 4)
        out.palette = pal
        out.paletteFromFile = true
        break
      }
      case 'nTRN': {
        const nid = i32()
        const attrs = dict()
        const child = i32()
        i32() // reserved
        const layer = i32()
        const frames = i32()
        let rotation = [1, 0, 0, 0, 1, 0, 0, 0, 1]
        let translation: [number, number, number] = [0, 0, 0]
        for (let f = 0; f < Math.max(0, Math.min(frames, 4096)); f++) {
          const fr = dict()
          if (f > 0) continue
          if (fr._r !== undefined) rotation = rotationOf(Number(fr._r))
          if (fr._t !== undefined) {
            const t = fr._t.trim().split(/\s+/).map(Number)
            if (t.length === 3 && t.every(Number.isFinite)) translation = [t[0], t[1], t[2]]
          }
        }
        nodes.set(nid, { type: 'T', child, name: attrs._name ?? '', hidden: attrs._hidden === '1', layer, rotation, translation })
        break
      }
      case 'nGRP': {
        const nid = i32()
        dict()
        const n = i32()
        if (n < 0 || p + n * 4 > e) bad('vox-truncated', 'A .vox group is cut short.', '.vox 그룹이 잘렸습니다.')
        const children: number[] = []
        for (let k = 0; k < n; k++) children.push(i32())
        nodes.set(nid, { type: 'G', children })
        break
      }
      case 'nSHP': {
        const nid = i32()
        dict()
        const n = i32()
        if (n < 0 || n > 4096) bad('vox-damaged', 'A .vox shape is damaged.', '.vox 모양 노드가 손상되었습니다.')
        const models: number[] = []
        for (let k = 0; k < n; k++) {
          models.push(i32())
          dict()
        }
        nodes.set(nid, { type: 'S', models })
        break
      }
      case 'MATL': {
        const mid = i32()
        out.materials.push({ id: mid, props: dict() })
        break
      }
      case 'LAYR': {
        const lid = i32()
        const d = dict()
        out.layers.push({ id: lid, name: d._name ?? '', hidden: d._hidden === '1' })
        break
      }
    }
  }

  let pos = 8
  while (pos < bytes.length) {
    if (bytes.length - pos < 12) break // trailing bytes
    pos = readChunk(pos, bytes.length)
  }
  if (!out.models.length) bad('vox-empty', 'The .vox file holds no models.', '.vox 파일에 모델이 없습니다.')

  // Scene graph: walk from node 0, composing transforms
  if (nodes.has(0)) {
    out.sceneGraph = true
    const seen = new Set<number>()
    const walk = (id: number, rot: number[], tr: number[], name: string, hidden: boolean, layer: number, depth: number) => {
      const node = nodes.get(id)
      if (!node || seen.has(id) || depth > 64) return
      seen.add(id)
      if (node.type === 'T') {
        const r = mul3(rot, node.rotation)
        const t = add3(tr, apply3(rot, node.translation))
        walk(node.child, r, t, node.name || name, hidden || node.hidden, node.layer >= 0 ? node.layer : layer, depth + 1)
      } else if (node.type === 'G') {
        for (const c of node.children) walk(c, rot, tr, name, hidden, layer, depth + 1)
      } else {
        for (const m of node.models) {
          if (m < 0 || m >= out.models.length) continue
          out.instances.push({ model: m, name, rotation: rot, translation: [tr[0], tr[1], tr[2]], layer, hidden })
        }
      }
    }
    walk(0, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 0], '', false, -1, 0)
    const hiddenLayers = new Set(out.layers.filter((l) => l.hidden).map((l) => l.id))
    for (const i of out.instances) if (hiddenLayers.has(i.layer)) i.hidden = true
  }
  if (!out.instances.length) {
    // no scene graph: models side by side along x
    let x = 0
    out.models.forEach((m, k) => {
      out.instances.push({ model: k, name: '', rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [x + Math.floor(m.size[0] / 2), Math.floor(m.size[1] / 2), Math.floor(m.size[2] / 2)], layer: -1, hidden: false })
      x += m.size[0] + 2
    })
  }
  return out
}

/** The rotation a MagicaVoxel _r byte encodes: bits 0–1 and 2–3 give the column of the non-zero entry in
 *  rows 0 and 1 (row 2 takes the remaining one), bits 4–6 the signs of rows 0–2. */
export function rotationOf(r: number): number[] {
  const i0 = r & 3
  const i1 = (r >> 2) & 3
  if (i0 > 2 || i1 > 2 || i0 === i1) return [1, 0, 0, 0, 1, 0, 0, 0, 1]
  const i2 = 3 - i0 - i1
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  m[i0] = r & 16 ? -1 : 1
  m[3 + i1] = r & 32 ? -1 : 1
  m[6 + i2] = r & 64 ? -1 : 1
  return m
}

function mul3(a: number[], b: number[]): number[] {
  const o = new Array(9).fill(0)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j]
  return o
}
function apply3(m: number[], v: number[]): number[] {
  return [0, 1, 2].map((i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2])
}
function add3(a: number[], b: number[]): number[] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
