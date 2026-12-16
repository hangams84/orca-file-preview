/** SolidCraft's saved model: `cache/model.json` says which bodies the timeline ends with, and
 *  `cache/bodies.bin` holds each body as a native B-rep file: the eight bytes `SCBREP05`, then one
 *  tagged binary value (tags 0 null, 1/2 false/true, 3 i64, 4 u64, 5 f64, 6 string, 7 array,
 *  8 map; lengths u32, little-endian) whose shape is the B-rep record of docs/native-brep.md
 *  (schema 4/5). Bounded: depth, value and item budgets as SolidCraft's own reader. Pure. */

export type Vec3 = [number, number, number]

export type Curve2 =
  | { kind: 'spline'; knots: number[]; points: number[][] }
  | { kind: 'rational_spline'; knots: number[]; homogeneous: number[][] }
  | { kind: string; [k: string]: unknown }

export interface OrientedEdge {
  edge: number
  forward: boolean
  pcurve?: Curve2
}

export interface Loop {
  edges?: OrientedEdge[]
  vertex?: number
}

export interface Face {
  surface: { kind: string; [k: string]: unknown }
  nurbs?: { kind: string; [k: string]: unknown }
  domain?: [[number, number], [number, number]]
  loops: Loop[]
}

export interface Edge {
  curve: { kind: string; [k: string]: unknown }
  nurbs?: { kind: string; [k: string]: unknown }
  interval: [number, number]
  vertices: [number, number]
}

export interface Shell {
  kind: string
  faces: { face: number; forward: boolean }[]
}

export interface Brep {
  version: number
  faces: Face[]
  edges: Edge[]
  vertices: { point: Vec3 }[]
  shells: Shell[]
  regions: { shells: number[]; void: boolean }[]
}

export interface SavedBody {
  /** The B-rep, for a modelled body. */
  solid?: Brep
  /** The triangles, for a mesh body (an imported STL or 3MF): millimetres, three per vertex. */
  mesh?: { positions: Float64Array; index: Uint32Array }
  /** Linear 0-1 colour the body carries, if any. */
  color: Vec3 | null
  /** Per-face colours (face index → sRGB 0-1), from the body's paint. */
  paint: Map<number, Vec3>
}

const MAX_DEPTH = 48
const MAX_VALUES = 20_000_000

export class BrepError extends Error {}

/** One tagged value at `pos`; returns it and the position after it. */
export function readValue(b: Uint8Array, start = 0, budget = { left: MAX_VALUES }): { value: unknown; end: number } {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const dec = new TextDecoder('utf-8', { fatal: true })
  let p = start
  const need = (n: number) => {
    if (p + n > b.length) throw new BrepError('truncated value')
  }
  const u32 = () => {
    need(4)
    const v = dv.getUint32(p, true)
    p += 4
    return v
  }
  const str = () => {
    const n = u32()
    if (n > 1 << 20) throw new BrepError('string budget')
    need(n)
    const s = dec.decode(b.subarray(p, p + n))
    p += n
    return s
  }
  const read = (depth: number): unknown => {
    if (depth > MAX_DEPTH || budget.left <= 0) throw new BrepError('value budget/depth')
    budget.left--
    need(1)
    const tag = b[p++]
    switch (tag) {
      case 0:
        return null
      case 1:
        return false
      case 2:
        return true
      case 3: {
        need(8)
        const v = Number(dv.getBigInt64(p, true))
        p += 8
        return v
      }
      case 4: {
        need(8)
        const v = Number(dv.getBigUint64(p, true))
        p += 8
        return v
      }
      case 5: {
        need(8)
        const v = dv.getFloat64(p, true)
        p += 8
        if (!Number.isFinite(v)) throw new BrepError('non-finite number')
        return v
      }
      case 6:
        return str()
      case 7:
      case 8: {
        const n = u32()
        if (n > b.length - p || n > budget.left) throw new BrepError('collection budget')
        if (tag === 7) {
          const a: unknown[] = new Array(n)
          for (let i = 0; i < n; i++) a[i] = read(depth + 1)
          return a
        }
        const o: Record<string, unknown> = {}
        for (let i = 0; i < n; i++) {
          const k = str()
          if (Object.prototype.hasOwnProperty.call(o, k)) throw new BrepError('duplicate key')
          o[k] = read(depth + 1)
        }
        return o
      }
      default:
        throw new BrepError(`unknown binary tag ${tag}`)
    }
  }
  const value = read(0)
  return { value, end: p }
}

const MAGIC = 'SCBREP05'

function magicAt(b: Uint8Array, at: number): string {
  return String.fromCharCode(...b.subarray(at, at + 8))
}

/** One slice as a body: an `SCBREP05` B-rep record, or an `SCMESH01` mesh body (the tag, a u32
 *  header length, a JSON header with the counts and colour, then f64 vertices and u32 triangles).
 *  Older B-rep encodings (`SCBREP04`, a different schema) are refused. */
export function decodeBody(slice: Uint8Array): SavedBody {
  const magic = magicAt(slice, 0)
  if (magic === 'SCMESH01') return decodeMeshBody(slice)
  if (magic !== MAGIC) throw new BrepError(`unsupported body encoding ${JSON.stringify(magic)}`)
  const { value, end } = readValue(slice, 8)
  if (end !== slice.length) throw new BrepError('trailing data')
  const v = value as { solid?: unknown; metadata?: { color?: unknown; paint?: unknown } }
  const s = v?.solid as Partial<Brep> | undefined
  if (!s || !Array.isArray(s.faces) || !Array.isArray(s.edges) || !Array.isArray(s.shells)) throw new BrepError('not a B-rep record')
  const color = toVec3(v.metadata?.color)
  const paint = new Map<number, Vec3>()
  const p = v.metadata?.paint as { faces?: { face?: unknown; color?: unknown }[] } | null | undefined
  for (const f of p?.faces ?? []) {
    const c = toVec3(f?.color)
    if (c && typeof f.face === 'number') paint.set(f.face, c)
  }
  return { solid: s as Brep, color, paint }
}

function decodeMeshBody(slice: Uint8Array): SavedBody {
  const dv = new DataView(slice.buffer, slice.byteOffset, slice.byteLength)
  if (slice.length < 12) throw new BrepError('truncated mesh body')
  const hl = dv.getUint32(8, true)
  if (12 + hl > slice.length) throw new BrepError('truncated mesh header')
  const head = JSON.parse(new TextDecoder().decode(slice.subarray(12, 12 + hl))) as { positions?: number; triangles?: number; color?: unknown }
  const nv = Number(head.positions)
  const nt = Number(head.triangles)
  if (!Number.isInteger(nv) || !Number.isInteger(nt) || nv < 0 || nt < 0) throw new BrepError('mesh counts')
  const p0 = 12 + hl
  const t0 = p0 + nv * 24
  if (t0 + nt * 12 > slice.length) throw new BrepError('truncated mesh')
  const positions = new Float64Array(nv * 3)
  for (let i = 0; i < nv * 3; i++) positions[i] = dv.getFloat64(p0 + i * 8, true)
  const index = new Uint32Array(nt * 3)
  for (let i = 0; i < nt * 3; i++) {
    const k = dv.getUint32(t0 + i * 4, true)
    if (k >= nv) throw new BrepError('mesh index out of range')
    index[i] = k
  }
  return { mesh: { positions, index }, color: toVec3(head.color), paint: new Map() }
}

function toVec3(c: unknown): Vec3 | null {
  return Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every((x) => typeof x === 'number' && x >= 0 && x <= 1) ? [c[0], c[1], c[2]] : null
}

export interface CachedBody {
  name: string
  /** Index of the body's component (0: the design's own). */
  component: number
  body: SavedBody | null
  /** Why the body could not be read, when it could not. */
  error?: string
}

/** The bodies the design's timeline ends with, from the model cache. */
export function readModelCache(modelJson: Uint8Array, bodiesBin: Uint8Array): { bodies: CachedBody[]; app: string; format: string } {
  const m = JSON.parse(new TextDecoder().decode(modelJson)) as {
    app?: string
    format?: string
    bodies?: number[][]
    slices?: [number, number][]
    model?: {
      features?: { state?: number; skipped?: boolean }[]
      states?: { bodies?: [number, number][] }[]
      model_bodies?: { body?: number; name?: string; component?: number }[]
    }
  }
  const format = String(m.format ?? '')
  if (!/^solidcraft-model-cache\//.test(format)) throw new BrepError(`unknown model cache ${format}`)
  const model = m.model ?? {}
  const states = model.states ?? []
  // The model's final state: the last feature's (a skipped feature keeps the state before it).
  let last = -1
  for (const f of model.features ?? []) if (typeof f.state === 'number') last = Math.max(last, f.state)
  if (last < 0) last = states.length - 1
  const ranges = states[last]?.bodies ?? []
  const mb = model.model_bodies ?? []
  const slices = m.slices ?? []
  const byBody = m.bodies ?? []
  const out: CachedBody[] = []
  for (const [start, count] of ranges) {
    for (let i = start; i < start + count && i < mb.length; i++) {
      const entry = mb[i]
      const name = String(entry?.name ?? `Body${i + 1}`)
      const parts = byBody[entry?.body ?? -1] ?? []
      try {
        if (parts.length !== 1) throw new BrepError(parts.length ? 'a body in several slices' : 'no slice')
        const [off, len] = slices[parts[0]] ?? []
        if (typeof off !== 'number' || typeof len !== 'number' || off < 0 || off + len > bodiesBin.length) throw new BrepError('slice out of range')
        out.push({ name, component: entry?.component ?? 0, body: decodeBody(bodiesBin.subarray(off, off + len)) })
      } catch (e) {
        out.push({ name, component: entry?.component ?? 0, body: null, error: (e as Error).message })
      }
    }
  }
  return { bodies: out, app: String(m.app ?? ''), format }
}
