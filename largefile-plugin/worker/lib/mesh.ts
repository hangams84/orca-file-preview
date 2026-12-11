/** Built-in mesh engine: streaming readers for STL (binary and ASCII), OBJ, PLY (ASCII and binary)
 *  and 3MF, vertex-clustering decimation (Rossignac-Borrel) to a triangle budget, and a GLB writer.
 *  Clustering streams the triangles twice or more (bounds, then one pass per grid size), so memory
 *  grows with the output, not the input; OBJ/PLY/3MF keep only their vertex positions. */
import { createReadStream } from 'node:fs'
import { open, writeFile } from 'node:fs/promises'
import { ZipReader } from './zip.ts'
import { CancelledError, tick, UserError, type Progress } from './util.ts'

/** Calls `cb` once per triangle with its 9 coordinates (the array is reused). */
export type TriangleVisitor = (t: Float64Array) => void

export interface TriangleSource {
  /** Streams every triangle; `onFraction` reports progress through the file. */
  forEach(cb: TriangleVisitor, signal?: AbortSignal, onFraction?: (f: number) => void): Promise<void>
  /** Number of triangles when known before streaming. */
  count?: number
}

const yieldEvery = async (i: number, signal?: AbortSignal): Promise<void> => {
  if ((i & 0x3ffff) === 0) {
    if (signal?.aborted) throw new CancelledError()
    await tick()
  }
}

// ---------------------------------------------------------------------------------------------
// line streaming (ASCII STL, OBJ, ASCII PLY)

async function forEachLine(path: string, start: number, onLine: (line: string) => void, signal?: AbortSignal, onFraction?: (f: number) => void, size = 0): Promise<void> {
  const rs = createReadStream(path, { start, highWaterMark: 1 << 20 })
  let rest = ''
  let done = start
  let k = 0
  for await (const chunk of rs as AsyncIterable<Buffer>) {
    if (signal?.aborted) {
      rs.destroy()
      throw new CancelledError()
    }
    done += chunk.length
    const s = rest + chunk.toString('latin1')
    let from = 0
    let i = s.indexOf('\n')
    while (i !== -1) {
      onLine(s.slice(from, i))
      from = i + 1
      i = s.indexOf('\n', from)
    }
    rest = s.slice(from)
    if (size && onFraction && (++k & 15) === 0) onFraction(done / size)
    await tick()
  }
  if (rest) onLine(rest)
}

// ---------------------------------------------------------------------------------------------
// STL

export async function stlSource(path: string): Promise<TriangleSource> {
  const fh = await open(path, 'r')
  const size = (await fh.stat()).size
  const head = Buffer.alloc(Math.min(size, 84))
  await fh.read(head, 0, head.length, 0)
  await fh.close()
  const n = head.length >= 84 ? head.readUInt32LE(80) : -1
  if (n >= 0 && 84 + n * 50 === size) {
    return {
      count: n,
      async forEach(cb, signal, onFraction) {
        const t = new Float64Array(9)
        const rs = createReadStream(path, { start: 84, highWaterMark: 50 * 20000 })
        let carry: Buffer = Buffer.alloc(0)
        let i = 0
        for await (const chunk of rs as AsyncIterable<Buffer>) {
          const b = carry.length ? Buffer.concat([carry, chunk]) : chunk
          let p = 0
          for (; p + 50 <= b.length; p += 50) {
            for (let k = 0; k < 9; k++) t[k] = b.readFloatLE(p + 12 + k * 4)
            cb(t)
            i++
          }
          carry = b.subarray(p)
          if (signal?.aborted) {
            rs.destroy()
            throw new CancelledError()
          }
          onFraction?.(i / n)
          await tick()
        }
      }
    }
  }
  // ASCII: "vertex x y z" three at a time
  return {
    async forEach(cb, signal, onFraction) {
      const t = new Float64Array(9)
      let k = 0
      await forEachLine(
        path,
        0,
        (line) => {
          const s = line.trim()
          if (!s.startsWith('vertex')) return
          const p = s.split(/\s+/)
          t[k++] = +p[1]
          t[k++] = +p[2]
          t[k++] = +p[3]
          if (k === 9) {
            cb(t)
            k = 0
          }
        },
        signal,
        onFraction,
        size
      )
    }
  }
}

// ---------------------------------------------------------------------------------------------
// indexed meshes (OBJ, PLY, 3MF): positions in memory, faces streamed

class Floats {
  a = new Float32Array(1 << 16)
  n = 0
  push3(x: number, y: number, z: number): void {
    if (this.n + 3 > this.a.length) {
      const b = new Float32Array(this.a.length * 2)
      b.set(this.a)
      this.a = b
    }
    this.a[this.n++] = x
    this.a[this.n++] = y
    this.a[this.n++] = z
  }
  get count(): number {
    return this.n / 3
  }
}

export async function objSource(path: string, signal?: AbortSignal): Promise<TriangleSource> {
  const size = (await open(path, 'r').then(async (f) => (await f.stat().finally(() => f.close())).size))
  const v = new Floats()
  await forEachLine(
    path,
    0,
    (line) => {
      if (line.charCodeAt(0) === 118 && line.charCodeAt(1) === 32) {
        // "v x y z"
        const p = line.trim().split(/\s+/)
        v.push3(+p[1], +p[2], +p[3])
      }
    },
    signal
  )
  return {
    async forEach(cb, sig, onFraction) {
      const t = new Float64Array(9)
      let seen = 0
      const vs = v.a
      const nv = v.count
      const at = (tok: string): number => {
        const i = parseInt(tok, 10) // "7/2/5" → 7
        return i < 0 ? nv + i : i - 1
      }
      await forEachLine(
        path,
        0,
        (line) => {
          if (line.charCodeAt(0) === 118) {
            if (line.charCodeAt(1) === 32) seen++
            return
          }
          if (line.charCodeAt(0) !== 102 || line.charCodeAt(1) !== 32) return // "f "
          const p = line.trim().split(/\s+/)
          const nvNow = seen // relative indices count from the vertices read so far
          const idx = (tok: string): number => {
            const i = parseInt(tok, 10)
            return i < 0 ? nvNow + i : i - 1
          }
          const a = idx(p[1])
          for (let k = 2; k + 1 < p.length; k++) {
            const b = idx(p[k])
            const c = idx(p[k + 1])
            if (a < 0 || b < 0 || c < 0 || a >= nv || b >= nv || c >= nv) continue
            t[0] = vs[a * 3]; t[1] = vs[a * 3 + 1]; t[2] = vs[a * 3 + 2]
            t[3] = vs[b * 3]; t[4] = vs[b * 3 + 1]; t[5] = vs[b * 3 + 2]
            t[6] = vs[c * 3]; t[7] = vs[c * 3 + 1]; t[8] = vs[c * 3 + 2]
            cb(t)
          }
          void at
        },
        sig,
        onFraction,
        size
      )
    }
  }
}

type PlyType = 'char' | 'uchar' | 'short' | 'ushort' | 'int' | 'uint' | 'float' | 'double'
const PLY_TYPES: Record<string, [PlyType, number]> = {
  char: ['char', 1], int8: ['char', 1], uchar: ['uchar', 1], uint8: ['uchar', 1],
  short: ['short', 2], int16: ['short', 2], ushort: ['ushort', 2], uint16: ['ushort', 2],
  int: ['int', 4], int32: ['int', 4], uint: ['uint', 4], uint32: ['uint', 4],
  float: ['float', 4], float32: ['float', 4], double: ['double', 8], float64: ['double', 8]
}

interface PlyProp {
  name: string
  type: PlyType
  size: number
  list?: { count: PlyType; countSize: number }
}
interface PlyElement {
  name: string
  count: number
  props: PlyProp[]
}

export async function plySource(path: string, signal?: AbortSignal): Promise<TriangleSource> {
  const fh = await open(path, 'r')
  const size = (await fh.stat()).size
  const head = Buffer.alloc(Math.min(size, 65536))
  await fh.read(head, 0, head.length, 0)
  const text = head.toString('latin1')
  const endTok = text.indexOf('end_header')
  if (!text.startsWith('ply') || endTok < 0) {
    await fh.close()
    throw new UserError('This is not a PLY file (no header).')
  }
  const dataStart = text.indexOf('\n', endTok) + 1
  let format = 'ascii'
  const elements: PlyElement[] = []
  for (const raw of text.slice(0, endTok).split(/\r?\n/)) {
    const p = raw.trim().split(/\s+/)
    if (p[0] === 'format') format = p[1]
    else if (p[0] === 'element') elements.push({ name: p[1], count: +p[2], props: [] })
    else if (p[0] === 'property' && elements.length) {
      const el = elements[elements.length - 1]
      if (p[1] === 'list') {
        const [ct, cs] = PLY_TYPES[p[2]] ?? ['uchar', 1]
        const [t, s] = PLY_TYPES[p[3]] ?? ['int', 4]
        el.props.push({ name: p[4], type: t, size: s, list: { count: ct, countSize: cs } })
      } else {
        const [t, s] = PLY_TYPES[p[1]] ?? ['float', 4]
        el.props.push({ name: p[2], type: t, size: s })
      }
    }
  }
  await fh.close()
  const vEl = elements.find((e) => e.name === 'vertex')
  const fEl = elements.find((e) => e.name === 'face')
  if (!vEl || !fEl) throw new UserError('The PLY file has no vertex or face element (point clouds are shown in the text viewer).')
  const ix = vEl.props.findIndex((p) => p.name === 'x')
  const iy = vEl.props.findIndex((p) => p.name === 'y')
  const iz = vEl.props.findIndex((p) => p.name === 'z')
  const fi = fEl.props.findIndex((p) => !!p.list && /vertex_ind(ex|ices)/.test(p.name))
  if (ix < 0 || iy < 0 || iz < 0 || fi < 0) throw new UserError('The PLY file has no x/y/z or vertex_indices property.')
  const le = format === 'binary_little_endian'
  const binary = format !== 'ascii'
  const v = new Floats()
  const faces: number[][] = []
  let faceTris = new Uint32Array(1 << 16)
  let ft = 0
  const pushTri = (a: number, b: number, c: number): void => {
    if (ft + 3 > faceTris.length) {
      const n = new Uint32Array(faceTris.length * 2)
      n.set(faceTris)
      faceTris = n
    }
    faceTris[ft++] = a
    faceTris[ft++] = b
    faceTris[ft++] = c
  }
  void faces
  if (!binary) {
    let el = 0
    let left = elements[0]?.count ?? 0
    let lineNo = 0
    await forEachLine(
      path,
      dataStart,
      (line) => {
        while (left === 0 && el < elements.length - 1) left = elements[++el].count
        if (left === 0) return
        left--
        lineNo++
        const e = elements[el]
        const p = line.trim().split(/\s+/)
        if (e === vEl) v.push3(+p[ix], +p[iy], +p[iz])
        else if (e === fEl) {
          // the list is the face's first list property; scalar props before it are skipped
          let q = 0
          for (let k = 0; k < fi; k++) q += e.props[k].list ? 1 + +p[q] : 1
          const n = +p[q]
          const a = +p[q + 1]
          for (let k = 2; k < n; k++) pushTri(a, +p[q + k], +p[q + k + 1])
        }
      },
      signal
    )
  } else {
    const rs = createReadStream(path, { start: dataStart, highWaterMark: 1 << 20 })
    let buf: Buffer = Buffer.alloc(0)
    let el = 0
    let left = elements[0]?.count ?? 0
    const rd = (b: Buffer, o: number, t: PlyType): number => {
      switch (t) {
        case 'char': return b.readInt8(o)
        case 'uchar': return b.readUInt8(o)
        case 'short': return le ? b.readInt16LE(o) : b.readInt16BE(o)
        case 'ushort': return le ? b.readUInt16LE(o) : b.readUInt16BE(o)
        case 'int': return le ? b.readInt32LE(o) : b.readInt32BE(o)
        case 'uint': return le ? b.readUInt32LE(o) : b.readUInt32BE(o)
        case 'float': return le ? b.readFloatLE(o) : b.readFloatBE(o)
        default: return le ? b.readDoubleLE(o) : b.readDoubleBE(o)
      }
    }
    const vals = new Float64Array(vEl.props.length)
    for await (const chunk of rs as AsyncIterable<Buffer>) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
      let p = 0
      outer: while (true) {
        while (left === 0 && el < elements.length - 1) left = elements[++el].count
        if (left === 0) break
        const e = elements[el]
        let q = p
        for (let k = 0; k < e.props.length; k++) {
          const pr = e.props[k]
          if (pr.list) {
            if (q + pr.list.countSize > buf.length) break outer
            const n = rd(buf, q, pr.list.count)
            if (q + pr.list.countSize + n * pr.size > buf.length) break outer
            if (e === fEl && k === fi) {
              const base = q + pr.list.countSize
              const a = rd(buf, base, pr.type)
              for (let j = 2; j < n; j++) pushTri(a, rd(buf, base + (j - 1) * pr.size, pr.type), rd(buf, base + j * pr.size, pr.type))
            }
            q += pr.list.countSize + n * pr.size
          } else {
            if (q + pr.size > buf.length) break outer
            if (e === vEl) vals[k] = rd(buf, q, pr.type)
            q += pr.size
          }
        }
        if (e === vEl) v.push3(vals[ix], vals[iy], vals[iz])
        p = q
        left--
      }
      buf = buf.subarray(p)
      if (signal?.aborted) {
        rs.destroy()
        throw new CancelledError()
      }
      await tick()
    }
  }
  return indexedSource(v.a, faceTris.subarray(0, ft))
}

/** Triangles of an in-memory indexed mesh. */
export function indexedSource(pos: Float32Array, idx: Uint32Array): TriangleSource {
  const nv = pos.length / 3
  return {
    count: idx.length / 3,
    async forEach(cb, signal, onFraction) {
      const t = new Float64Array(9)
      for (let i = 0; i + 2 < idx.length; i += 3) {
        const a = idx[i], b = idx[i + 1], c = idx[i + 2]
        if (a >= nv || b >= nv || c >= nv) continue
        t[0] = pos[a * 3]; t[1] = pos[a * 3 + 1]; t[2] = pos[a * 3 + 2]
        t[3] = pos[b * 3]; t[4] = pos[b * 3 + 1]; t[5] = pos[b * 3 + 2]
        t[6] = pos[c * 3]; t[7] = pos[c * 3 + 1]; t[8] = pos[c * 3 + 2]
        cb(t)
        if ((i & 0xfffff) === 0) {
          onFraction?.(i / idx.length)
          await yieldEvery(0, signal)
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// 3MF: a ZIP with 3D/3dmodel.model; objects hold meshes or components, build items place them

type Mat = number[] // 12 numbers, 3MF row order: m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32

const IDENT: Mat = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]
const parseMat = (s: string | undefined): Mat => {
  const n = (s ?? '').trim().split(/\s+/).map(Number)
  return n.length === 12 && n.every(Number.isFinite) ? n : IDENT
}
const mul = (a: Mat, b: Mat): Mat => {
  // apply a then b (3MF: point' = point * a * b)
  const r = new Array(12).fill(0)
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++) {
      let s = i === 3 ? b[9 + j] : 0
      for (let k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j]
      r[i * 3 + j] = s
    }
  return r
}

export async function threeMfSource(path: string, signal?: AbortSignal): Promise<TriangleSource> {
  const zip = await ZipReader.open(path)
  try {
    const model = zip.entries.find((e) => /^3D\/[^/]+\.model$/i.test(e.name)) ?? zip.entries.find((e) => /\.model$/i.test(e.name))
    if (!model) throw new UserError('This 3MF archive has no 3D model part.')
    const objects = new Map<string, { pos: Floats; tri: number[]; triArr?: Uint32Array; comps: { id: string; m: Mat }[] }>()
    const build: { id: string; m: Mat }[] = []
    let cur: { pos: Floats; tri: number[]; comps: { id: string; m: Mat }[] } | null = null
    let triBuf: number[] = []
    const attr = (tag: string, name: string): string | undefined => {
      const m = new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag)
      return m?.[1]
    }
    const stream = await zip.stream(model)
    let rest = ''
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      if (signal?.aborted) {
        stream.destroy()
        throw new CancelledError()
      }
      const s = rest + chunk.toString('utf8')
      const re = /<(\/?)([\w:]+)([^>]*)>/g
      let m: RegExpExecArray | null
      let last = 0
      while ((m = re.exec(s))) {
        last = re.lastIndex
        const close = m[1] === '/'
        const tag = m[2].replace(/^.*:/, '')
        const body = m[3]
        if (tag === 'object' && !close) {
          const id = attr(body, 'id') ?? String(objects.size)
          cur = { pos: new Floats(), tri: [], comps: [] }
          triBuf = cur.tri
          objects.set(id, cur)
          if (body.trimEnd().endsWith('/')) cur = null
        } else if (tag === 'object' && close) cur = null
        else if (tag === 'vertex' && cur) cur.pos.push3(+(attr(body, 'x') ?? 0), +(attr(body, 'y') ?? 0), +(attr(body, 'z') ?? 0))
        else if (tag === 'triangle' && cur) triBuf.push(+(attr(body, 'v1') ?? 0), +(attr(body, 'v2') ?? 0), +(attr(body, 'v3') ?? 0))
        else if (tag === 'component' && cur) cur.comps.push({ id: attr(body, 'objectid') ?? '', m: parseMat(attr(body, 'transform')) })
        else if (tag === 'item' && !close) build.push({ id: attr(body, 'objectid') ?? '', m: parseMat(attr(body, 'transform')) })
      }
      rest = s.slice(last)
      if (rest.length > 1 << 20) rest = rest.slice(-4096)
      await tick()
    }
    for (const o of objects.values()) (o as { triArr?: Uint32Array }).triArr = Uint32Array.from(o.tri)
    for (const o of objects.values()) o.tri = []
    const items = build.length ? build : [...objects.keys()].map((id) => ({ id, m: IDENT }))
    return {
      async forEach(cb, sig, onFraction) {
        const t = new Float64Array(9)
        let n = 0
        const emit = async (id: string, m: Mat, depth: number): Promise<void> => {
          const o = objects.get(id)
          if (!o || depth > 16) return
          const p = o.pos.a
          const tri = (o as { triArr?: Uint32Array }).triArr!
          const nv = o.pos.count
          for (let i = 0; i + 2 < tri.length; i += 3) {
            for (let k = 0; k < 3; k++) {
              const v = tri[i + k]
              if (v >= nv) continue
              const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2]
              t[k * 3] = x * m[0] + y * m[3] + z * m[6] + m[9]
              t[k * 3 + 1] = x * m[1] + y * m[4] + z * m[7] + m[10]
              t[k * 3 + 2] = x * m[2] + y * m[5] + z * m[8] + m[11]
            }
            cb(t)
            await yieldEvery(++n, sig)
          }
          for (const c of o.comps) await emit(c.id, mul(c.m, m), depth + 1)
        }
        for (let i = 0; i < items.length; i++) {
          await emit(items[i].id, items[i].m, 0)
          onFraction?.((i + 1) / items.length)
        }
      }
    }
  } finally {
    await zip.close()
  }
}

// ---------------------------------------------------------------------------------------------
// vertex clustering

export interface Decimated {
  positions: Float32Array
  indices: Uint32Array
  inputTriangles: number
  outputTriangles: number
  /** Grid cells per axis of the last pass; 0 when the mesh was only welded. */
  grid: number
  passes: number
}

export interface DecimateOptions {
  maxTriangles: number
  signal?: AbortSignal
  progress?: Progress
}

const WELD = 1 << 17

/** Clusters vertices on a grid until at most `maxTriangles` remain. A mesh already under the budget
 *  is only welded (a 131072³ grid: vertices closer than 1/131072 of the box merge). */
export async function decimate(src: TriangleSource, opts: DecimateOptions): Promise<Decimated> {
  const { signal } = opts
  const progress = opts.progress ?? (() => {})
  // pass 1: bounds and count
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let count = 0
  await src.forEach(
    (t) => {
      count++
      for (let k = 0; k < 9; k++) {
        const v = t[k]
        const a = k % 3
        if (v < min[a]) min[a] = v
        if (v > max[a]) max[a] = v
      }
    },
    signal,
    (f) => progress(f * 0.3, 'bounds')
  )
  if (!count || !Number.isFinite(min[0])) throw new UserError('The mesh has no triangles.')
  const extent = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1
  let grid = count <= opts.maxTriangles ? WELD : Math.max(8, Math.min(WELD, Math.round(Math.sqrt(opts.maxTriangles / 2) * 1.4)))
  let passes = 0
  for (;;) {
    passes++
    const res = await clusterPass(src, min, extent, grid, grid !== WELD, signal, (f) => progress(0.3 + 0.7 * Math.min(1, f) * (passes === 1 ? 1 : 0.5), `grid ${grid}`))
    const tris = res.indices.length / 3
    if (tris <= opts.maxTriangles || grid <= 8 || passes >= 6) {
      progress(1)
      return { ...res, inputTriangles: count, outputTriangles: tris, grid: grid === WELD ? 0 : grid, passes }
    }
    // triangles grow with the square of the grid: shrink it with margin
    const next = Math.floor(grid * Math.sqrt(opts.maxTriangles / tris) * 0.92)
    grid = Math.max(8, Math.min(next, grid - 1))
  }
}

async function clusterPass(src: TriangleSource, min: number[], extent: number, grid: number, dedupe: boolean, signal: AbortSignal | undefined, onFraction: (f: number) => void): Promise<{ positions: Float32Array; indices: Uint32Array }> {
  const cell = new Map<number, number>()
  let sums = new Float64Array(3 << 16)
  let counts = new Uint32Array(1 << 16)
  let idx = new Uint32Array(3 << 16)
  let ni = 0
  let nv = 0
  const seen = dedupe ? new Set<string>() : null
  const scale = (grid - 1) / extent
  const g = grid
  const vertex = (x: number, y: number, z: number): number => {
    const ix = Math.min(g - 1, Math.max(0, Math.floor((x - min[0]) * scale)))
    const iy = Math.min(g - 1, Math.max(0, Math.floor((y - min[1]) * scale)))
    const iz = Math.min(g - 1, Math.max(0, Math.floor((z - min[2]) * scale)))
    const key = (iz * g + iy) * g + ix
    let v = cell.get(key)
    if (v === undefined) {
      v = nv++
      cell.set(key, v)
      if (nv > counts.length) {
        const c = new Uint32Array(counts.length * 2)
        c.set(counts)
        counts = c
        const s = new Float64Array(sums.length * 2)
        s.set(sums)
        sums = s
      }
    }
    sums[v * 3] += x
    sums[v * 3 + 1] += y
    sums[v * 3 + 2] += z
    counts[v]++
    return v
  }
  await src.forEach(
    (t) => {
      const a = vertex(t[0], t[1], t[2])
      const b = vertex(t[3], t[4], t[5])
      const c = vertex(t[6], t[7], t[8])
      if (a === b || b === c || a === c) return
      if (seen) {
        // the same three cells in any rotation are one triangle (winding kept from the first)
        const r = a < b ? (a < c ? [a, b, c] : [c, a, b]) : b < c ? [b, c, a] : [c, a, b]
        const k = `${r[0]},${r[1]},${r[2]}`
        if (seen.has(k)) return
        seen.add(k)
      }
      if (ni + 3 > idx.length) {
        const n = new Uint32Array(idx.length * 2)
        n.set(idx)
        idx = n
      }
      idx[ni++] = a
      idx[ni++] = b
      idx[ni++] = c
    },
    signal,
    onFraction
  )
  const positions = new Float32Array(nv * 3)
  for (let v = 0; v < nv; v++) {
    const c = counts[v] || 1
    positions[v * 3] = sums[v * 3] / c
    positions[v * 3 + 1] = sums[v * 3 + 1] / c
    positions[v * 3 + 2] = sums[v * 3 + 2] / c
  }
  return { positions, indices: idx.slice(0, ni) }
}

// ---------------------------------------------------------------------------------------------
// GLB

/** Size in bytes a GLB of `tris` triangles and `verts` vertices takes (positions + uint32 indices). */
export const glbBytes = (verts: number, tris: number): number => verts * 12 + tris * 12 + 1200

/** Most triangles that fit `budget` bytes (about half as many vertices as triangles). */
export const trianglesFor = (budget: number): number => Math.max(1000, Math.floor((budget - 4096) / 18))

/** Writes a binary glTF 2.0 file: one mesh, positions and uint32 indices; the viewer computes
 *  normals. `extras` lands in asset.extras (source, engine, triangle counts). */
export async function writeGlb(path: string, positions: Float32Array, indices: Uint32Array, extras: Record<string, unknown> = {}, upAxisZ = true): Promise<number> {
  const nv = positions.length / 3
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3
    if (positions[i] < min[a]) min[a] = positions[i]
    if (positions[i] > max[a]) max[a] = positions[i]
  }
  const posBytes = positions.byteLength
  const idxBytes = indices.byteLength
  const binLen = posBytes + idxBytes
  const json = {
    asset: { version: '2.0', generator: 'File Preview Large File Extension', extras },
    scene: 0,
    scenes: [{ nodes: [0] }],
    // CAD and print formats are Z-up; glTF is Y-up: turn -90° about X
    nodes: [upAxisZ ? { mesh: 0, rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] } : { mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 4 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.72, 0.74, 0.78, 1], metallicFactor: 0.1, roughnessFactor: 0.7 }, doubleSided: true }],
    buffers: [{ byteLength: binLen }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes, target: 34962 },
      { buffer: 0, byteOffset: posBytes, byteLength: idxBytes, target: 34963 }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: nv, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' }
    ]
  }
  let js = Buffer.from(JSON.stringify(json), 'utf8')
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)])
  const total = 12 + 8 + js.length + 8 + binLen
  const head = Buffer.alloc(12 + 8)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(total, 8)
  head.writeUInt32LE(js.length, 12)
  head.writeUInt32LE(0x4e4f534a, 16)
  const binHead = Buffer.alloc(8)
  binHead.writeUInt32LE(binLen, 0)
  binHead.writeUInt32LE(0x004e4942, 4)
  await writeFile(path, Buffer.concat([head, js, binHead, Buffer.from(positions.buffer, positions.byteOffset, posBytes), Buffer.from(indices.buffer, indices.byteOffset, idxBytes)]))
  return total
}

/** Opens the right reader for an extension. */
export async function meshSource(path: string, ext: string, signal?: AbortSignal): Promise<TriangleSource> {
  if (ext === 'stl') return stlSource(path)
  if (ext === 'obj') return objSource(path, signal)
  if (ext === 'ply') return plySource(path, signal)
  if (ext === '3mf') return threeMfSource(path, signal)
  throw new UserError(`The built-in mesh engine does not read .${ext}.`)
}
