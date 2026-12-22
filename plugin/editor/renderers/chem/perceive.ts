/** Bond perception from distances for files without a bond table (PDB without CONECT, PDBQT): two atoms
 *  are bonded when they are closer than the sum of their covalent radii plus a tolerance. A uniform
 *  spatial grid keeps this linear in the atom count (a 100k-atom protein in tens of milliseconds).
 *  Metal ions are left unbonded, waters bond only inside themselves, alternate locations never bond to
 *  each other, and a hydrogen keeps only its nearest partner. No DOM. */
import { element, isMetal } from './elements.ts'
import { type Atom, type Bond, WATER } from './model.ts'

export const BOND_TOLERANCE = 0.45
const MIN_DIST = 0.4

export function perceiveBonds(atoms: Atom[]): Bond[] {
  const n = atoms.length
  if (n < 2) return []
  const rad = new Float32Array(n)
  const skip = new Uint8Array(n)
  const water = new Uint8Array(n)
  let maxR = 0
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < n; i++) {
    const a = atoms[i]
    rad[i] = element(a.element).covalent
    if (isMetal(a.element) || a.element === '?' || !Number.isFinite(a.x + a.y + a.z)) skip[i] = 1
    if (WATER.has(a.resName)) water[i] = 1
    if (!skip[i]) {
      if (rad[i] > maxR) maxR = rad[i]
      if (a.x < x0) x0 = a.x
      if (a.y < y0) y0 = a.y
      if (a.z < z0) z0 = a.z
      if (a.x > x1) x1 = a.x
      if (a.y > y1) y1 = a.y
      if (a.z > z1) z1 = a.z
    }
  }
  if (!(x1 >= x0)) return []
  let cell = Math.min(3.4, 2 * maxR + BOND_TOLERANCE)
  // keep the grid at most a few cells per atom (sparse structures, stray far-away atoms)
  const cells = () => (Math.floor((x1 - x0) / cell) + 1) * (Math.floor((y1 - y0) / cell) + 1) * (Math.floor((z1 - z0) / cell) + 1)
  while (cells() > Math.max(4096, 8 * n)) cell *= 1.5
  const nx = Math.floor((x1 - x0) / cell) + 1
  const ny = Math.floor((y1 - y0) / cell) + 1
  const nz = Math.floor((z1 - z0) / cell) + 1
  const head = new Int32Array(nx * ny * nz).fill(-1)
  const next = new Int32Array(n).fill(-1)
  const cx = new Int32Array(n)
  const cy = new Int32Array(n)
  const cz = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    if (skip[i]) continue
    const a = atoms[i]
    cx[i] = Math.floor((a.x - x0) / cell)
    cy[i] = Math.floor((a.y - y0) / cell)
    cz[i] = Math.floor((a.z - z0) / cell)
    const c = (cz[i] * ny + cy[i]) * nx + cx[i]
    next[i] = head[c]
    head[c] = i
  }
  const bonds: Bond[] = []
  for (let i = 0; i < n; i++) {
    if (skip[i]) continue
    const a = atoms[i]
    const ri = rad[i] + BOND_TOLERANCE
    const hI = a.element === 'H'
    for (let dz = -1; dz <= 1; dz++) {
      const zz = cz[i] + dz
      if (zz < 0 || zz >= nz) continue
      for (let dy = -1; dy <= 1; dy++) {
        const yy = cy[i] + dy
        if (yy < 0 || yy >= ny) continue
        for (let dx = -1; dx <= 1; dx++) {
          const xx = cx[i] + dx
          if (xx < 0 || xx >= nx) continue
          for (let j = head[(zz * ny + yy) * nx + xx]; j !== -1; j = next[j]) {
            if (j <= i) continue
            const b = atoms[j]
            if (hI && b.element === 'H') continue
            if ((water[i] || water[j]) && !(water[i] && water[j] && a.resSeq === b.resSeq && a.chain === b.chain && a.resName === b.resName)) continue
            if (a.altLoc && b.altLoc && a.altLoc !== b.altLoc) continue
            const ddx = a.x - b.x
            const ddy = a.y - b.y
            const ddz = a.z - b.z
            const d2 = ddx * ddx + ddy * ddy + ddz * ddz
            const lim = ri + rad[j]
            if (d2 < lim * lim && d2 > MIN_DIST * MIN_DIST) bonds.push({ a: i, b: j, order: 1 })
          }
        }
      }
    }
  }
  return pruneHydrogens(atoms, bonds)
}

/** A hydrogen bonds to one atom: keep its shortest bond. */
function pruneHydrogens(atoms: Atom[], bonds: Bond[]): Bond[] {
  const best = new Map<number, { k: number; d: number }>()
  let multi = false
  bonds.forEach((bd, k) => {
    for (const h of [bd.a, bd.b]) {
      if (atoms[h].element !== 'H') continue
      const o = atoms[h === bd.a ? bd.b : bd.a]
      const d = (atoms[h].x - o.x) ** 2 + (atoms[h].y - o.y) ** 2 + (atoms[h].z - o.z) ** 2
      const cur = best.get(h)
      if (!cur) best.set(h, { k, d })
      else {
        multi = true
        if (d < cur.d) best.set(h, { k, d })
      }
    }
  })
  if (!multi) return bonds
  return bonds.filter((bd, k) => {
    for (const h of [bd.a, bd.b]) if (atoms[h].element === 'H' && best.get(h)!.k !== k) return false
    return true
  })
}

/** Adds bonds listed by serial (PDB CONECT) to perceived ones: a pair listed twice is a double bond
 *  (the convention some writers use), three times a triple bond. */
export function mergeConect(atoms: Atom[], bonds: Bond[], conect: [number, number][]): Bond[] {
  if (!conect.length) return bonds
  const index = new Map<number, number>()
  atoms.forEach((a, i) => {
    if (!index.has(a.serial)) index.set(a.serial, i)
  })
  const n = atoms.length
  const key = (i: number, j: number) => (i < j ? i * n + j : j * n + i)
  // CONECT lists a bond from both ends: count each direction, the order is the larger count
  const dir = new Map<number, number>()
  for (const [s, t] of conect) {
    const i = index.get(s)
    const j = index.get(t)
    if (i === undefined || j === undefined || i === j) continue
    const k = i * n + j
    dir.set(k, (dir.get(k) ?? 0) + 1)
  }
  const count = new Map<number, number>()
  for (const [k, c] of dir) {
    const i = Math.floor(k / n)
    const j = k % n
    const u = key(i, j)
    count.set(u, Math.max(count.get(u) ?? 0, c))
  }
  const byKey = new Map<number, Bond>()
  for (const b of bonds) byKey.set(key(b.a, b.b), b)
  for (const [k, c] of count) {
    const i = Math.floor(k / n)
    const j = k % n
    const order = Math.min(3, Math.max(1, c))
    const existing = byKey.get(k)
    if (existing) existing.order = Math.max(existing.order, order)
    else {
      const b: Bond = { a: i, b: j, order }
      byKey.set(k, b)
      bonds.push(b)
    }
  }
  return bonds
}
