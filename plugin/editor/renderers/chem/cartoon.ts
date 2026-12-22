/** Cartoon of polymers: a smooth tube through the Cα atoms of proteins (P atoms of nucleic acids), wide
 *  and flat over helices and strands, round over coils, coloured per residue. Catmull-Rom spline, frames
 *  that follow the peptide plane (the bend at each Cα), one indexed mesh per structure. Returns plain
 *  arrays (no three.js) so it can be tested; view3d turns them into a BufferGeometry. */
import { AMINO, NUCLEIC, type Molecule } from './model.ts'

export interface Trace {
  /** Atom index of each residue's guide atom (CA or P) along the chains, with breaks. */
  segments: number[][]
}

export function traceOf(mol: Molecule): Trace {
  const segments: number[][] = []
  let cur: number[] = []
  let lastChain: string | null = null
  let lastKey = ''
  const atoms = mol.atoms
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i]
    const amino = AMINO.has(a.resName)
    const nucleic = NUCLEIC.has(a.resName)
    if (!(amino && a.name === 'CA' && a.element === 'C') && !(nucleic && a.name === 'P')) continue
    const key = `${a.chain}|${a.resSeq}|${a.iCode}`
    if (key === lastKey) continue
    lastKey = key
    const prev = cur.length ? atoms[cur[cur.length - 1]] : null
    const gap = prev ? Math.hypot(a.x - prev.x, a.y - prev.y, a.z - prev.z) : 0
    const limit = nucleic ? 8.5 : 4.4
    if (a.chain !== lastChain || gap > limit || (prev && AMINO.has(prev.resName) !== amino)) {
      if (cur.length >= 2) segments.push(cur)
      cur = []
    }
    cur.push(i)
    lastChain = a.chain
  }
  if (cur.length >= 2) segments.push(cur)
  return { segments }
}

export interface TubeData {
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  index: Uint32Array
  /** Guide atom of every vertex ring (for picking and colours). */
  ringAtom: Int32Array
}

type V = [number, number, number]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** Tube geometry for the trace. `ss`: 0 coil, 1 helix, 2 sheet per atom; `colors`: sRGB per atom. */
export function buildTube(mol: Molecule, trace: Trace, ss: Uint8Array, colors: Float32Array, detail: { perResidue: number; profile: number }): TubeData {
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const ringAtom: number[] = []
  const S = detail.perResidue
  const P = detail.profile
  for (const seg of trace.segments) {
    const pts: V[] = seg.map((i) => [mol.atoms[i].x, mol.atoms[i].y, mol.atoms[i].z])
    const m = pts.length
    // guide vectors: away from the local bend, flipped to stay consistent along the chain
    const guides: V[] = []
    for (let i = 0; i < m; i++) {
      const p0 = pts[Math.max(0, i - 1)]
      const p2 = pts[Math.min(m - 1, i + 1)]
      let g = sub(pts[i], mul(add(p0, p2), 0.5))
      if (Math.hypot(...g) < 1e-3) g = guides[i - 1] ?? [0, 0, 1]
      g = norm(g)
      if (i > 0 && dot(g, guides[i - 1]) < 0) g = mul(g, -1)
      guides.push(g)
    }
    // spline samples
    const samples: { p: V; g: V; atom: number }[] = []
    const at = (i: number) => pts[Math.max(0, Math.min(m - 1, i))]
    for (let i = 0; i < m - 1; i++) {
      for (let s = 0; s < S; s++) {
        const t = s / S
        const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2)
        const t2 = t * t, t3 = t2 * t
        const p: V = [0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)) as V
        const g = norm(add(mul(guides[i], 1 - t), mul(guides[i + 1], t)))
        samples.push({ p, g, atom: seg[t < 0.5 ? i : i + 1] })
      }
    }
    samples.push({ p: pts[m - 1], g: guides[m - 1], atom: seg[m - 1] })
    const base = pos.length / 3
    let prevN: V | null = null
    for (let k = 0; k < samples.length; k++) {
      const s = samples[k]
      const a = samples[Math.max(0, k - 1)].p
      const b = samples[Math.min(samples.length - 1, k + 1)].p
      const T = norm(sub(b, a))
      let N = sub(s.g, mul(T, dot(s.g, T)))
      if (Math.hypot(...N) < 1e-4) N = prevN ?? norm(cross(T, [0, 0, 1]))
      N = norm(N)
      if (prevN && dot(N, prevN) < 0) N = mul(N, -1)
      prevN = N
      const B = norm(cross(T, N))
      const kind = ss[s.atom]
      // width along N (the bend direction), thickness along B
      const w = kind === 1 ? 1.25 : kind === 2 ? 1.45 : 0.28
      const h = kind === 0 ? 0.28 : 0.26
      const c = s.atom * 3
      for (let q = 0; q < P; q++) {
        const th = (q / P) * Math.PI * 2
        const cs = Math.cos(th)
        const sn = Math.sin(th)
        const v = add(s.p, add(mul(N, w * cs), mul(B, h * sn)))
        const nn = norm(add(mul(N, h * cs), mul(B, w * sn)))
        pos.push(v[0], v[1], v[2])
        nor.push(nn[0], nn[1], nn[2])
        col.push(colors[c], colors[c + 1], colors[c + 2])
      }
      ringAtom.push(s.atom)
      if (k > 0) {
        const r0 = base + (k - 1) * P
        const r1 = base + k * P
        for (let q = 0; q < P; q++) {
          const q1 = (q + 1) % P
          idx.push(r0 + q, r1 + q, r1 + q1, r0 + q, r1 + q1, r0 + q1)
        }
      }
    }
  }
  return { positions: Float32Array.from(pos), normals: Float32Array.from(nor), colors: Float32Array.from(col), index: Uint32Array.from(idx), ringAtom: Int32Array.from(ringAtom) }
}
