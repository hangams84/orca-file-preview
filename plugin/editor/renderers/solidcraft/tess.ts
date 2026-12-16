/** Triangles from a SolidCraft B-rep record (brep.ts), for looking at only.
 *
 *  Each face is meshed in its own parameter plane: every oriented edge of its loops carries a pcurve
 *  (the edge in the face's (u, v)), so the loops are sampled there, triangulated with the outer loop
 *  and its holes, refined uniformly until the surface between the corners is within tolerance, and
 *  mapped through the surface: the face's NURBS form when it has one (SolidCraft keeps faces and
 *  edges as SMLib holds them, the trims then in the NURBS's parameters), otherwise its analytic
 *  surface (plane, cylinder, cone, sphere, torus, as in docs/native-brep.md). A face whose surface
 *  cannot be evaluated here is left out and counted. */
import { Delaunator } from '../../../vendor/delaunator.js'
import * as THREE from '../../../vendor/three.js'
import type { Brep, Curve2, Face, Vec3 } from './brep.ts'

type Surf = (u: number, v: number) => Vec3

export interface TessResult {
  positions: Float32Array
  normals: Float32Array
  index: Uint32Array
  /** Face index of each triangle. */
  faceOf: Uint32Array
  skipped: number
  faces: number
}

export interface TessOptions {
  /** Largest distance between a triangle and the surface, in mm. */
  tolerance: number
  /** Triangle budget for the whole body. */
  maxTriangles?: number
}

// ---------------------------------------------------------------- B-splines

/** de Boor on control points of any dimension, `t` clamped to the curve's range. */
export function deBoor(knots: number[], pts: number[][], t: number): number[] {
  const n = pts.length
  const p = knots.length - n - 1
  if (p < 0 || n === 0) throw new Error('bad B-spline')
  const lo = knots[p]
  const hi = knots[n]
  if (t < lo) t = lo
  if (t > hi) t = hi
  let k = p
  while (k < n - 1 && t >= knots[k + 1]) k++
  const d: number[][] = []
  for (let j = 0; j <= p; j++) d.push(pts[k - p + j].slice())
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = k - p + j
      const den = knots[i + p - r + 1] - knots[i]
      const a = den === 0 ? 0 : (t - knots[i]) / den
      const dj = d[j]
      const dj1 = d[j - 1]
      for (let c = 0; c < dj.length; c++) dj[c] = (1 - a) * dj1[c] + a * dj[c]
    }
  }
  return d[p]
}

function curve2(c: Curve2 | undefined): ((t: number) => [number, number]) | null {
  if (!c) return null
  if (c.kind === 'spline' && Array.isArray(c.knots) && Array.isArray(c.points)) {
    const k = c.knots as number[]
    const pts = c.points as number[][]
    return (t) => {
      const q = deBoor(k, pts, t)
      return [q[0], q[1]]
    }
  }
  if (c.kind === 'rational_spline' && Array.isArray(c.knots) && Array.isArray(c.homogeneous)) {
    const k = c.knots as number[]
    const pts = c.homogeneous as number[][]
    return (t) => {
      const q = deBoor(k, pts, t)
      const w = q[2] || 1
      return [q[0] / w, q[1] / w]
    }
  }
  return null
}

function nurbsSurface(s: { kind: string; [k: string]: unknown }): Surf | null {
  const uk = s.u_knots as number[] | undefined
  const vk = s.v_knots as number[] | undefined
  if (!Array.isArray(uk) || !Array.isArray(vk)) return null
  const rational = s.kind === 'rational_spline'
  const net = (rational ? s.homogeneous : s.points) as number[][][] | undefined
  if (!Array.isArray(net) || !net.length || !Array.isArray(net[0])) return null
  return (u, v) => {
    const col = net.map((row) => deBoor(vk, row, v))
    const q = deBoor(uk, col, u)
    if (!rational) return [q[0], q[1], q[2]]
    const w = q[3] || 1
    return [q[0] / w, q[1] / w, q[2] / w]
  }
}

// ---------------------------------------------------------------- analytic surfaces

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2])

function frame(f: unknown): { o: Vec3; x: Vec3; y: Vec3; z: Vec3 } | null {
  const fr = f as { origin?: Vec3; x_axis?: Vec3; y_axis?: Vec3 } | undefined
  if (!fr?.origin || !fr.x_axis || !fr.y_axis) return null
  return { o: fr.origin, x: fr.x_axis, y: fr.y_axis, z: cross(fr.x_axis, fr.y_axis) }
}

function analyticSurface(s: { kind: string; [k: string]: unknown }): Surf | null {
  switch (s.kind) {
    case 'plane': {
      const o = s.origin as Vec3
      const ua = s.u_axis as Vec3
      const va = s.v_axis as Vec3
      if (!o || !ua || !va) return null
      return (u, v) => add(o, add(mul(ua, u), mul(va, v)))
    }
    case 'plane_through': {
      const o = s.origin as Vec3
      const pu = s.u_point as Vec3
      const pv = s.v_point as Vec3
      if (!o || !pu || !pv) return null
      const ua = sub(pu, o)
      const va = sub(pv, o)
      return (u, v) => add(o, add(mul(ua, u), mul(va, v)))
    }
    case 'cylinder': {
      const f = frame(s.frame)
      const r = Number(s.radius)
      if (!f || !Number.isFinite(r)) return null
      return (u, v) => add(f.o, add(mul(f.z, v), mul(add(mul(f.x, Math.cos(u)), mul(f.y, Math.sin(u))), r)))
    }
    case 'cone': {
      const f = frame(s.frame)
      const r0 = Number(s.radius_at_origin)
      const ha = Number(s.half_angle)
      if (!f || !Number.isFinite(r0) || !Number.isFinite(ha)) return null
      const tn = Math.tan(ha)
      return (u, v) => add(f.o, add(mul(f.z, v), mul(add(mul(f.x, Math.cos(u)), mul(f.y, Math.sin(u))), r0 + v * tn)))
    }
    case 'sphere': {
      const f = frame(s.frame)
      const r = Number(s.radius)
      if (!f || !Number.isFinite(r)) return null
      return (u, v) => add(f.o, mul(add(mul(add(mul(f.x, Math.cos(u)), mul(f.y, Math.sin(u))), Math.cos(v)), mul(f.z, Math.sin(v))), r))
    }
    case 'torus': {
      const f = frame(s.frame)
      const R = Number(s.major_radius)
      const r = Number(s.minor_radius)
      if (!f || !Number.isFinite(R) || !Number.isFinite(r)) return null
      return (u, v) => add(f.o, add(mul(add(mul(f.x, Math.cos(u)), mul(f.y, Math.sin(u))), R + r * Math.cos(v)), mul(f.z, r * Math.sin(v))))
    }
    case 'spline':
    case 'rational_spline':
      return nurbsSurface(s)
    default:
      return null
  }
}

/** The surface a face's parameters live on: its NURBS form when it has one. */
export function faceSurface(face: Face): Surf | null {
  if (face.nurbs) {
    const n = nurbsSurface(face.nurbs)
    if (n) return n
  }
  return analyticSurface(face.surface)
}

// ---------------------------------------------------------------- loops in (u, v)

type UV = [number, number]

function area(poly: UV[]): number {
  let a = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] - poly[i][0]) * (poly[j][1] + poly[i][1])
  return a / 2
}

/** One loop as a polygon in (u, v): each edge's pcurve sampled until the surface between samples
 *  is within `tol` of the chord. */
function loopPolygon(brep: Brep, face: Face, loopIndex: number, S: Surf, tol: number): UV[] | null {
  const loop = face.loops[loopIndex]
  if (!loop?.edges?.length) return null
  const out: UV[] = []
  for (const oe of loop.edges) {
    const edge = brep.edges[oe.edge]
    const pc = curve2(oe.pcurve)
    if (!edge || !pc) return null
    const [t0, t1] = edge.interval ?? [0, 1]
    const a = oe.forward ? t0 : t1
    const b = oe.forward ? t1 : t0
    const pts: UV[] = [pc(a)]
    const rec = (ta: number, pa: UV, tb: number, pb: UV, depth: number) => {
      const tm = (ta + tb) / 2
      const pm = pc(tm)
      const sa = S(pa[0], pa[1])
      const sb = S(pb[0], pb[1])
      const sm = S(pm[0], pm[1])
      const mid = mul(add(sa, sb), 0.5)
      // A degree-1 pcurve on a plane is exact; anything else is checked against the chord, and is
      // split at least twice so a curve that comes back to its chord at the middle is not missed.
      if (depth < 10 && (depth < 2 || len(sub(sm, mid)) > tol)) {
        rec(ta, pa, tm, pm, depth + 1)
        rec(tm, pm, tb, pb, depth + 1)
      } else pts.push(pb)
    }
    const straight = (oe.pcurve as { kind?: string; knots?: number[]; points?: unknown[] })?.kind === 'spline' && (oe.pcurve as { points: unknown[]; knots: number[] }).knots.length - (oe.pcurve as { points: unknown[] }).points.length - 1 === 1 && face.surface.kind.startsWith('plane') && !face.nurbs
    if (straight) {
      const kn = (oe.pcurve as { knots: number[] }).knots
      // a polyline pcurve: its knots are its corners
      const inner = kn.slice(1, -1).filter((k) => k > Math.min(a, b) && k < Math.max(a, b))
      if (a > b) inner.reverse()
      for (const k of inner) pts.push(pc(k))
      pts.push(pc(b))
    } else rec(a, pts[0], b, pc(b), 0)
    // the next edge starts where this one ends
    for (let i = 0; i < pts.length - 1; i++) out.push(pts[i])
  }
  return out.length >= 3 ? out : null
}

// ---------------------------------------------------------------- faces

/** Triangles of one face in (u, v). A plane is ear-clipped from its loops (exact: its straight
 *  lines are straight on the part). A curved face is meshed by a conforming Delaunay triangulation
 *  in (u, v) scaled to lengths on the part: the loops' samples plus a grid of interior points spaced
 *  so the surface stays within `tol` of each triangle; a loop segment missing from the
 *  triangulation is split until it appears, and the triangles inside the loops are kept. */
function faceTriangles(brep: Brep, face: Face, S: Surf, tol: number, budget: number): { uv: UV[]; tri: number[] } | null {
  const loops: UV[][] = []
  for (let i = 0; i < face.loops.length; i++) {
    const p = loopPolygon(brep, face, i, S, tol)
    if (p) loops.push(p)
  }
  if (!loops.length) return null
  // Seen from the natural normal the outer loop runs counter-clockwise and holes clockwise.
  const outers = loops.filter((l) => area(l) > 0)
  const holes = loops.filter((l) => area(l) <= 0)
  if (!outers.length) return null
  const curved = !(face.surface.kind === 'plane' || face.surface.kind === 'plane_through') || !!face.nurbs
  if (curved) return curvedTriangles(loops, S, tol, budget)
  const uv: UV[] = []
  const tri: number[] = []
  for (const outer of outers) {
    // each hole goes with the outer loop that holds its first point
    const mine = outers.length === 1 ? holes : holes.filter((h) => inside(h[0], outer))
    const contour = outer.map((p) => new THREE.Vector2(p[0], p[1]))
    const hv = mine.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])))
    const faces = THREE.ShapeUtils.triangulateShape(contour, hv)
    const base = uv.length
    uv.push(...outer, ...mine.flat())
    for (const f of faces) tri.push(base + f[0], base + f[1], base + f[2])
  }
  return { uv, tri }
}

function curvedTriangles(loopsIn: UV[][], S: Surf, tol: number, budget: number): { uv: UV[]; tri: number[] } | null {
  let u0 = Infinity
  let u1 = -Infinity
  let v0 = Infinity
  let v1 = -Infinity
  for (const l of loopsIn)
    for (const [u, v] of l) {
      u0 = Math.min(u0, u)
      u1 = Math.max(u1, u)
      v0 = Math.min(v0, v)
      v1 = Math.max(v1, v)
    }
  if (!(u1 > u0) || !(v1 > v0)) return null
  // How finely each direction must be divided for the surface to stay within tol of its chords,
  // and its length on the part (the longest of a few lines across the face).
  const need = (alongU: boolean): { n: number; length: number } => {
    let n = 1
    let length = 0
    for (; n < 512; n *= 2) {
      let worst = 0
      length = 0
      for (const f of [0.1, 0.5, 0.9]) {
        const fixed = alongU ? v0 + (v1 - v0) * f : u0 + (u1 - u0) * f
        const at = (x: number) => (alongU ? S(u0 + (u1 - u0) * x, fixed) : S(fixed, v0 + (v1 - v0) * x))
        let prev = at(0)
        let sum = 0
        for (let i = 1; i <= n; i++) {
          const cur = at(i / n)
          worst = Math.max(worst, len(sub(at((i - 0.5) / n), mul(add(prev, cur), 0.5))))
          sum += len(sub(cur, prev))
          prev = cur
        }
        length = Math.max(length, sum)
      }
      if (worst <= tol) break
    }
    return { n, length: Math.max(length, 1e-9) }
  }
  const nu0 = need(true)
  const nv0 = need(false)
  // Work in (u, v) scaled to lengths on the part, so triangles are well shaped where they are seen.
  const su = nu0.length / (u1 - u0)
  const sv = nv0.length / (v1 - v0)
  // cell size: what the finer direction needs, made no larger than a quarter of the shorter side,
  // then grown until the loops' points and the grid together stay within the point budget
  let h = Math.min(nu0.length / nu0.n, nv0.length / nv0.n, Math.max(nu0.length, nv0.length) / 4)
  let perimeter = 0
  for (const l of loopsIn) for (let i = 0; i < l.length; i++) perimeter += Math.hypot((l[(i + 1) % l.length][0] - l[i][0]) * su, (l[(i + 1) % l.length][1] - l[i][1]) * sv)
  const cap = Math.max(64, Math.min(budget / 2, 30_000))
  const points = (c: number) => perimeter / c + (nu0.length / c) * (nv0.length / c)
  while (points(h) > cap) h *= 1.25
  // loop points, each segment no longer than a cell on the part
  const loops: UV[][] = loopsIn.map((l) => {
    const out: UV[] = []
    for (let i = 0; i < l.length; i++) {
      const a = l[i]
      const b = l[(i + 1) % l.length]
      const d = Math.hypot((b[0] - a[0]) * su, (b[1] - a[1]) * sv)
      const k = Math.max(1, Math.ceil(d / h))
      for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k])
    }
    return out
  })
  // interior grid points, half a cell clear of the loops
  const pts: UV[] = loops.flat()
  const du = h / su
  const dv = h / sv
  const nu = Math.floor((u1 - u0) / du)
  const nv = Math.floor((v1 - v0) / dv)
  const offU = (u1 - u0 - nu * du) / 2
  const offV = (v1 - v0 - nv * dv) / 2
  {
    const index = new LoopIndex(loops, du, dv)
    for (let i = 0; i <= nu; i++) {
      for (let j = 0; j <= nv; j++) {
        const q: UV = [u0 + offU + du * i, v0 + offV + dv * j]
        if (index.inside(q) && !index.near(q, 0.5)) pts.push(q)
      }
    }
  }
  // Boundary segments (indices into pts), for the conformity check.
  const segs: [number, number][] = []
  {
    let base = 0
    for (const l of loops) {
      for (let i = 0; i < l.length; i++) segs.push([base + i, base + ((i + 1) % l.length)])
      base += l.length
    }
  }
  for (let round = 0; ; round++) {
    const coords = new Float64Array(pts.length * 2)
    pts.forEach((p, i) => {
      coords[i * 2] = p[0] * su
      coords[i * 2 + 1] = p[1] * sv
    })
    const d = new Delaunator(coords)
    const edges = new Set<number>()
    const key = (a: number, b: number) => (a < b ? a * pts.length + b : b * pts.length + a)
    for (let t = 0; t < d.triangles.length; t += 3) {
      edges.add(key(d.triangles[t], d.triangles[t + 1]))
      edges.add(key(d.triangles[t + 1], d.triangles[t + 2]))
      edges.add(key(d.triangles[t + 2], d.triangles[t]))
    }
    const missing = segs.filter(([a, b]) => !edges.has(key(a, b)))
    if (missing.length && round < 8) {
      // split each missing segment at its middle and try again
      const next: [number, number][] = []
      const gone = new Set(missing.map(([a, b]) => key(a, b)))
      for (const [a, b] of segs) {
        if (!gone.has(key(a, b))) {
          next.push([a, b])
          continue
        }
        const m = pts.length
        pts.push([(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2])
        next.push([a, m], [m, b])
      }
      segs.length = 0
      segs.push(...next)
      continue
    }
    // Keep the triangles inside the loops; each counter-clockwise in (u, v).
    const ring = new LoopIndex(segsToLoops(pts, segs), du, dv)
    const tri: number[] = []
    for (let t = 0; t < d.triangles.length; t += 3) {
      let [a, b, c] = [d.triangles[t], d.triangles[t + 1], d.triangles[t + 2]]
      const cx = (pts[a][0] + pts[b][0] + pts[c][0]) / 3
      const cy = (pts[a][1] + pts[b][1] + pts[c][1]) / 3
      if (!ring.inside([cx, cy])) continue
      const ar = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0])
      if (ar === 0) continue
      if (ar < 0) [b, c] = [c, b]
      tri.push(a, b, c)
    }
    return { uv: pts, tri }
  }
}

/** The loops as polygons again, after their segments were split. */
function segsToLoops(pts: UV[], segs: [number, number][]): UV[][] {
  const next = new Map<number, number>()
  for (const [a, b] of segs) next.set(a, b)
  const seen = new Set<number>()
  const out: UV[][] = []
  for (const [start] of segs) {
    if (seen.has(start)) continue
    const l: UV[] = []
    let p: number | undefined = start
    while (p !== undefined && !seen.has(p)) {
      seen.add(p)
      l.push(pts[p])
      p = next.get(p)
    }
    if (l.length >= 3) out.push(l)
  }
  return out
}

function inside(p: UV, poly: UV[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (poly[i][1] > p[1] !== poly[j][1] > p[1] && p[0] < ((poly[j][0] - poly[i][0]) * (p[1] - poly[i][1])) / (poly[j][1] - poly[i][1] || 1e-300) + poly[i][0]) c = !c
  }
  return c
}

/** Loop segments indexed for the two questions meshing asks many times: is a point inside the
 *  loops (even-odd, a ray along +u through the segments of the point's horizontal strip), and is it
 *  near a segment (in units of a cell, `du` by `dv`, through a hash of cells). */
class LoopIndex {
  private strips: number[][] = []
  /** Segments too long for the cell hash, by strip. */
  private longs: number[][] = []
  private cells = new Map<number, number[]>()
  private ax: Float64Array
  private ay: Float64Array
  private bx: Float64Array
  private by: Float64Array
  private v0 = Infinity
  private stripH: number

  constructor(
    loops: UV[][],
    private du: number,
    private dv: number
  ) {
    const n = loops.reduce((a, l) => a + l.length, 0)
    this.ax = new Float64Array(n)
    this.ay = new Float64Array(n)
    this.bx = new Float64Array(n)
    this.by = new Float64Array(n)
    let k = 0
    let v1 = -Infinity
    for (const l of loops)
      for (let i = 0; i < l.length; i++, k++) {
        const a = l[i]
        const b = l[(i + 1) % l.length]
        this.ax[k] = a[0]
        this.ay[k] = a[1]
        this.bx[k] = b[0]
        this.by[k] = b[1]
        this.v0 = Math.min(this.v0, a[1])
        v1 = Math.max(v1, a[1])
      }
    const count = Math.max(1, Math.min(4096, Math.ceil(Math.sqrt(n))))
    this.stripH = Math.max((v1 - this.v0) / count, 1e-300)
    for (let i = 0; i < count; i++) {
      this.strips.push([])
      this.longs.push([])
    }
    for (let s = 0; s < n; s++) {
      const lo = Math.min(this.ay[s], this.by[s])
      const hi = Math.max(this.ay[s], this.by[s])
      const s0 = Math.max(0, Math.floor((lo - this.v0) / this.stripH))
      const s1 = Math.min(count - 1, Math.floor((hi - this.v0) / this.stripH))
      for (let t = s0; t <= s1; t++) this.strips[t].push(s)
      // cells of the near-hash, a cell per (du, dv)
      const c0 = Math.floor(Math.min(this.ax[s], this.bx[s]) / du)
      const c1 = Math.floor(Math.max(this.ax[s], this.bx[s]) / du)
      const r0 = Math.floor(lo / dv)
      const r1 = Math.floor(hi / dv)
      if ((c1 - c0 + 1) * (r1 - r0 + 1) > 64) {
        // a long segment: found through its strips instead
        for (let t = s0; t <= s1; t++) this.longs[t].push(s)
        continue
      }
      for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) this.cellOf(c, r).push(s)
    }
  }

  private key(c: number, r: number): number {
    return (c + 0x100000) * 0x200000 + (r + 0x100000)
  }

  private cellOf(c: number, r: number): number[] {
    const k = this.key(c, r)
    let a = this.cells.get(k)
    if (!a) this.cells.set(k, (a = []))
    return a
  }

  inside(q: UV): boolean {
    const t = Math.min(this.strips.length - 1, Math.max(0, Math.floor((q[1] - this.v0) / this.stripH)))
    let c = false
    for (const s of this.strips[t]) {
      const ay = this.ay[s]
      const by = this.by[s]
      if (ay > q[1] !== by > q[1] && q[0] < ((this.bx[s] - this.ax[s]) * (q[1] - ay)) / (by - ay) + this.ax[s]) c = !c
    }
    return c
  }

  /** Within `r` cells of a segment. */
  near(q: UV, r: number): boolean {
    const c = Math.floor(q[0] / this.du)
    const w = Math.floor(q[1] / this.dv)
    const seen = new Set<number>()
    const check = (s: number) => {
      if (seen.has(s)) return false
      seen.add(s)
      const ax = (this.ax[s] - q[0]) / this.du
      const ay = (this.ay[s] - q[1]) / this.dv
      const dx = (this.bx[s] - this.ax[s]) / this.du
      const dy = (this.by[s] - this.ay[s]) / this.dv
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
      return Math.hypot(ax + dx * t, ay + dy * t) < r
    }
    for (let i = c - 1; i <= c + 1; i++) for (let j = w - 1; j <= w + 1; j++) for (const s of this.cells.get(this.key(i, j)) ?? []) if (check(s)) return true
    // long segments live only in the strips
    const t = Math.min(this.strips.length - 1, Math.max(0, Math.floor((q[1] - this.v0) / this.stripH)))
    for (let k = Math.max(0, t - 1); k <= Math.min(this.longs.length - 1, t + 1); k++) for (const s of this.longs[k]) if (check(s)) return true
    return false
  }
}

/** The whole body. `tolerance` in mm; faces that cannot be evaluated are counted in `skipped`. */
export function tessellate(brep: Brep, opts: TessOptions): TessResult {
  const forward = new Map<number, boolean>()
  for (const sh of brep.shells ?? []) for (const of of sh.faces ?? []) if (!forward.has(of.face)) forward.set(of.face, of.forward !== false)
  const pos: number[] = []
  const nor: number[] = []
  const idx: number[] = []
  const faceOf: number[] = []
  let skipped = 0
  let budget = opts.maxTriangles ?? 400_000
  brep.faces.forEach((face, fi) => {
    try {
      const S = faceSurface(face)
      if (!S) {
        skipped++
        return
      }
      const m = faceTriangles(brep, face, S, opts.tolerance, Math.max(1000, budget))
      if (!m || !m.tri.length) {
        skipped++
        return
      }
      const flip = forward.get(fi) === false
      const base = pos.length / 3
      const h = 1e-6
      for (const [u, v] of m.uv) {
        const p = S(u, v)
        pos.push(p[0], p[1], p[2])
        // the natural normal Su x Sv, from central differences (zero at a pole: the triangle's own is used)
        const su = sub(S(u + h, v), S(u - h, v))
        const sv = sub(S(u, v + h), S(u, v - h))
        let n = cross(su, sv)
        const l = len(n)
        n = l > 1e-18 ? mul(n, (flip ? -1 : 1) / l) : [0, 0, 0]
        nor.push(n[0], n[1], n[2])
      }
      for (let t = 0; t < m.tri.length; t += 3) {
        if (flip) idx.push(base + m.tri[t], base + m.tri[t + 2], base + m.tri[t + 1])
        else idx.push(base + m.tri[t], base + m.tri[t + 1], base + m.tri[t + 2])
        faceOf.push(fi)
      }
      budget -= m.tri.length / 3
    } catch {
      skipped++
    }
  })
  // Pole corners (zero normal) take the normal of a triangle that uses them.
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]]
    for (const k of [a, b, c]) {
      if (nor[k * 3] === 0 && nor[k * 3 + 1] === 0 && nor[k * 3 + 2] === 0) {
        const pa: Vec3 = [pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2]]
        const pb: Vec3 = [pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]]
        const pc: Vec3 = [pos[c * 3], pos[c * 3 + 1], pos[c * 3 + 2]]
        const n = cross(sub(pb, pa), sub(pc, pa))
        const l = len(n) || 1
        nor[k * 3] = n[0] / l
        nor[k * 3 + 1] = n[1] / l
        nor[k * 3 + 2] = n[2] / l
      }
    }
  }
  return {
    positions: Float32Array.from(pos),
    normals: Float32Array.from(nor),
    index: Uint32Array.from(idx),
    faceOf: Uint32Array.from(faceOf),
    skipped,
    faces: brep.faces.length
  }
}

/** Bounding-box diagonal of a record's vertices (mm), for a tolerance relative to the part's size. */
export function brepSize(brep: Brep): number {
  const lo: Vec3 = [Infinity, Infinity, Infinity]
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const v of brep.vertices ?? []) {
    for (let i = 0; i < 3; i++) {
      lo[i] = Math.min(lo[i], v.point[i])
      hi[i] = Math.max(hi[i], v.point[i])
    }
  }
  const d = len(sub(hi, lo))
  return Number.isFinite(d) && d > 0 ? d : 1
}
