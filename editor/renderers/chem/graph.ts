/** Molecular graph helpers: adjacency, connected components, the smallest set of smallest rings (SSSR,
 *  from the shortest cycle through each ring bond, kept when independent over GF(2)), implicit
 *  hydrogens, Hill formula, molecular weight and charges. No DOM. */
import { element, implicitH, chargedValences } from './elements.ts'
import type { Atom, Bond, Molecule } from './model.ts'

export function adjacency(n: number, bonds: Bond[]): number[][] {
  const adj: number[][] = Array.from({ length: n }, () => [])
  for (const b of bonds) {
    if (b.a < n && b.b < n) {
      adj[b.a].push(b.b)
      adj[b.b].push(b.a)
    }
  }
  return adj
}

/** Component index of every atom and the number of components. */
export function components(n: number, adj: number[][]): { comp: Int32Array; count: number } {
  const comp = new Int32Array(n).fill(-1)
  let count = 0
  const stack: number[] = []
  for (let s = 0; s < n; s++) {
    if (comp[s] >= 0) continue
    comp[s] = count
    stack.push(s)
    while (stack.length) {
      const u = stack.pop()!
      for (const v of adj[u]) {
        if (comp[v] < 0) {
          comp[v] = count
          stack.push(v)
        }
      }
    }
    count++
  }
  return { comp, count }
}

/** Number of independent rings (cyclomatic number) — cheap, for any size. */
export function ringCount(n: number, bonds: Bond[]): number {
  const adj = adjacency(n, bonds)
  const { count } = components(n, adj)
  const unique = new Set<number>()
  for (const b of bonds) unique.add(b.a < b.b ? b.a * n + b.b : b.b * n + b.a)
  return Math.max(0, unique.size - n + count)
}

/** Smallest set of smallest rings as atom cycles (each in ring order). For small molecules (it is
 *  quadratic in the ring bonds); `limit` stops early on large ring systems. */
export function sssr(n: number, adj: number[][], limit = 400): number[][] {
  // prune chains: atoms of degree ≤ 1 are in no ring
  const deg = adj.map((a) => a.length)
  const alive = new Uint8Array(n).fill(1)
  const queue: number[] = []
  for (let i = 0; i < n; i++) if (deg[i] <= 1) queue.push(i)
  while (queue.length) {
    const u = queue.pop()!
    if (!alive[u]) continue
    alive[u] = 0
    for (const v of adj[u]) if (alive[v] && --deg[v] <= 1) queue.push(v)
  }
  const edges: [number, number][] = []
  const edgeIndex = new Map<number, number>()
  for (let u = 0; u < n; u++) {
    if (!alive[u]) continue
    for (const v of adj[u]) {
      if (v > u && alive[v]) {
        edgeIndex.set(u * n + v, edges.length)
        edges.push([u, v])
      }
    }
  }
  if (!edges.length) return []
  const ringAtoms = [...alive].reduce((s, v) => s + v, 0)
  const { count: comps } = components(n, adj.map((l, u) => (alive[u] ? l.filter((v) => alive[v]) : [])))
  const need = Math.min(limit, edges.length - ringAtoms + (comps - (n - ringAtoms)))
  if (need <= 0) return []
  // candidate cycles: shortest path u→v avoiding the edge (u,v)
  const candidates: number[][] = []
  const seen = new Set<string>()
  const prev = new Int32Array(n)
  for (const [u, v] of edges) {
    prev.fill(-2)
    prev[u] = -1
    const q = [u]
    let found = false
    for (let qi = 0; qi < q.length && !found; qi++) {
      const x = q[qi]
      for (const y of adj[x]) {
        if (!alive[y] || prev[y] !== -2) continue
        if (x === u && y === v) continue
        prev[y] = x
        if (y === v) {
          found = true
          break
        }
        q.push(y)
      }
    }
    if (!found) continue
    const path: number[] = []
    for (let x = v; x !== -1; x = prev[x]) path.push(x)
    const key = [...path].sort((a, b) => a - b).join(',')
    if (seen.has(key)) continue
    seen.add(key)
    candidates.push(path)
  }
  candidates.sort((a, b) => a.length - b.length)
  // keep independent cycles (Gaussian elimination over GF(2) on edge vectors)
  const words = Math.ceil(edges.length / 32)
  const basis: { pivot: number; bits: Uint32Array }[] = []
  const out: number[][] = []
  for (const ring of candidates) {
    const bits = new Uint32Array(words)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      const k = edgeIndex.get(a < b ? a * n + b : b * n + a)
      if (k !== undefined) bits[k >> 5] ^= 1 << (k & 31)
    }
    for (const bv of basis) if (bits[bv.pivot >> 5] & (1 << (bv.pivot & 31))) for (let w = 0; w < words; w++) bits[w] ^= bv.bits[w]
    let pivot = -1
    for (let w = 0; w < words && pivot < 0; w++) if (bits[w]) pivot = w * 32 + (31 - Math.clz32(bits[w] & -bits[w]))
    if (pivot < 0) continue
    basis.push({ pivot, bits })
    out.push(ring)
    if (out.length >= need) break
  }
  return out
}

/** Bond order sum of an atom counting aromatic bonds as 1, and whether it has aromatic bonds. */
function bondSum(i: number, mol: Molecule, adjB: number[][]): { sum: number; arom: number } {
  let sum = 0
  let arom = 0
  for (const k of adjB[i]) {
    const o = mol.bonds[k].order
    if (o === 4) {
      sum += 1
      arom++
    } else sum += o
  }
  return { sum, arom }
}

export function bondsOf(n: number, bonds: Bond[]): number[][] {
  const out: number[][] = Array.from({ length: n }, () => [])
  bonds.forEach((b, k) => {
    if (b.a < n && b.b < n) {
      out[b.a].push(k)
      out[b.b].push(k)
    }
  })
  return out
}

/** Implicit hydrogens for atoms without a fixed count (SMILES organic subset, MDL atoms). Aromatic
 *  atoms take one extra bond for the ring's π system and never a higher valence. */
export function fillHydrogens(mol: Molecule): void {
  const adjB = bondsOf(mol.atoms.length, mol.bonds)
  mol.atoms.forEach((a, i) => {
    if (a.hFixed) return
    if (a.element === '?' || a.element === 'H' && adjB[i].length) {
      a.hCount = 0
      return
    }
    const { sum, arom } = bondSum(i, mol, adjB)
    if (a.aromatic || arom >= 2) {
      const v0 = chargedValences(a.element, a.charge)[0]
      a.hCount = v0 === undefined ? 0 : Math.max(0, v0 - sum - 1 - a.radical)
      return
    }
    a.hCount = implicitH(a.element, a.charge, sum, a.radical)
  })
}

export interface Composition {
  counts: Map<string, number>
  formula: string
  weight: number
  /** Sum of formal charges. */
  charge: number
  /** Sum of partial charges when the file gives them, else NaN. */
  partial: number
  heavy: number
  hydrogens: number
}

/** Hill-order formula, average molecular weight, charges. `withImplicit`: add hCount hydrogens. */
export function composition(atoms: Atom[], withImplicit = true): Composition {
  const counts = new Map<string, number>()
  let weight = 0
  let charge = 0
  let partial = 0
  let partialN = 0
  let heavy = 0
  let hydrogens = 0
  const add = (el: string, k: number, mass: number) => {
    counts.set(el, (counts.get(el) ?? 0) + k)
    weight += mass * k
  }
  for (const a of atoms) {
    const el = a.element
    if (el === '?') continue
    const info = element(el)
    add(el, 1, a.isotope ? a.isotope : info.mass)
    if (el === 'H') hydrogens++
    else heavy++
    if (withImplicit && a.hCount) {
      add('H', a.hCount, element('H').mass)
      hydrogens += a.hCount
    }
    charge += a.charge
    if (Number.isFinite(a.partial)) {
      partial += a.partial
      partialN++
    }
  }
  return { counts, formula: hill(counts), weight, charge, partial: partialN ? partial : NaN, heavy, hydrogens }
}

export function hill(counts: Map<string, number>): string {
  const keys = [...counts.keys()].filter((k) => counts.get(k)! > 0)
  const hasC = keys.includes('C')
  const order = hasC
    ? ['C', ...(keys.includes('H') ? ['H'] : []), ...keys.filter((k) => k !== 'C' && k !== 'H').sort()]
    : [...keys].sort()
  return order.map((k) => (counts.get(k)! === 1 ? k : `${k}${counts.get(k)}`)).join('')
}

/** Formula with subscripts for display (C₆H₆). */
export function prettyFormula(f: string): string {
  const sub = '₀₁₂₃₄₅₆₇₈₉'
  return f.replace(/\d/g, (d) => sub[Number(d)])
}
