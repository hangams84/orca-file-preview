/** Atom colour schemes for the 3D view (sRGB 0–1 triples) and secondary structure per atom. No DOM. */
import { element } from './elements.ts'
import { type Atom, type Molecule, type SecStruct, AMINO, NUCLEIC } from './model.ts'

export type ColorScheme = 'element' | 'chain' | 'residue' | 'ss' | 'bfactor' | 'charge' | 'branch'

export const CHAIN_PALETTE = [0x4e79a7, 0xf28e2b, 0x59a14f, 0xe15759, 0x76b7b2, 0xedc948, 0xb07aa1, 0xff9da7, 0x9c755f, 0x86bcb6, 0x8cd17d, 0xd37295, 0xa0cbe8, 0xffbe7d, 0xbab0ac, 0x499894]

/** Residue colours (amino acids by property, close to the "shapely" scheme; nucleotides by base). */
const RESIDUE: Record<string, number> = {
  ALA: 0x8cff8c, GLY: 0xd8d8d8, LEU: 0x455e45, ILE: 0x004c00, VAL: 0x5aa05a, MET: 0xb8a042, PHE: 0x534c52, TRP: 0x4f4600, PRO: 0x525252,
  SER: 0xff7042, THR: 0xb84c00, CYS: 0xffff70, TYR: 0x8c704c, ASN: 0xff7c70, GLN: 0xff4c4c, ASP: 0xa00042, GLU: 0x660000,
  LYS: 0x4747b8, ARG: 0x00007c, HIS: 0x7070ff, MSE: 0xb8a042,
  A: 0xa0a0ff, DA: 0xa0a0ff, G: 0xff7070, DG: 0xff7070, C: 0xff8c4b, DC: 0xff8c4b, T: 0xa0ffa0, DT: 0xa0ffa0, U: 0xff8080, DU: 0xff8080
}

export const SS_COLOR = { helix: 0xe0447c, sheet: 0xf2c12e, coil: 0xb8bcc4 }

export function hex(c: number): [number, number, number] {
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]
}

/** 0 coil, 1 helix, 2 sheet for every atom, from HELIX/SHEET records. */
export function secondaryStructure(mol: Molecule, sec: SecStruct[]): Uint8Array {
  const out = new Uint8Array(mol.atoms.length)
  if (!sec.length) return out
  const byChain = new Map<string, SecStruct[]>()
  for (const s of sec) {
    const list = byChain.get(s.chain) ?? []
    list.push(s)
    byChain.set(s.chain, list)
  }
  mol.atoms.forEach((a, i) => {
    const list = byChain.get(a.chain || ' ') ?? byChain.get(a.chain)
    if (!list) return
    for (const s of list) {
      if (a.resSeq >= s.start && a.resSeq <= s.end) {
        out[i] = s.kind === 'helix' ? 1 : 2
        break
      }
    }
  })
  return out
}

/** Blue → white → red over [lo, hi]. */
function ramp(t: number): [number, number, number] {
  const u = Math.max(0, Math.min(1, t))
  if (u < 0.5) {
    const k = u / 0.5
    return [0.2 + 0.8 * k, 0.35 + 0.65 * k, 1]
  }
  const k = (u - 0.5) / 0.5
  return [1, 1 - 0.75 * k, 1 - 0.8 * k]
}

export interface SchemeInfo {
  /** Legend rows: [label, rgb]. */
  legend: [string, [number, number, number]][]
  /** Range legend for continuous schemes. */
  range?: [number, number]
}

/** Colours for every atom (3 floats each, sRGB) and a legend. */
export function atomColors(mol: Molecule, scheme: ColorScheme, ss: Uint8Array): { colors: Float32Array; info: SchemeInfo } {
  const n = mol.atoms.length
  const colors = new Float32Array(n * 3)
  const set = (i: number, c: [number, number, number]) => {
    colors[i * 3] = c[0]
    colors[i * 3 + 1] = c[1]
    colors[i * 3 + 2] = c[2]
  }
  const info: SchemeInfo = { legend: [] }
  const elementColor = (a: Atom) => hex(a.element === 'C' && scheme !== 'element' ? 0x909090 : element(a.element).color)
  switch (scheme) {
    case 'element': {
      const seen = new Set<string>()
      mol.atoms.forEach((a, i) => {
        set(i, hex(element(a.element).color))
        seen.add(a.element)
      })
      for (const e of [...seen].sort((p, q) => (p === 'C' ? -1 : q === 'C' ? 1 : p.localeCompare(q))).slice(0, 16)) info.legend.push([e === '?' ? '?' : e, hex(element(e).color)])
      break
    }
    case 'chain': {
      const chains = new Map<string, number>()
      mol.atoms.forEach((a, i) => {
        if (!chains.has(a.chain)) chains.set(a.chain, chains.size)
        set(i, hex(CHAIN_PALETTE[chains.get(a.chain)! % CHAIN_PALETTE.length]))
      })
      for (const [c, k] of [...chains].slice(0, 16)) info.legend.push([c || '—', hex(CHAIN_PALETTE[k % CHAIN_PALETTE.length])])
      break
    }
    case 'residue': {
      const seen = new Set<string>()
      mol.atoms.forEach((a, i) => {
        const c = RESIDUE[a.resName]
        if (c !== undefined) {
          set(i, hex(c))
          seen.add(a.resName)
        } else set(i, elementColor(a))
      })
      for (const r of [...seen].sort().slice(0, 24)) info.legend.push([r, hex(RESIDUE[r])])
      break
    }
    case 'ss':
      mol.atoms.forEach((a, i) => {
        const polymer = AMINO.has(a.resName) || NUCLEIC.has(a.resName)
        set(i, !polymer ? elementColor(a) : hex(ss[i] === 1 ? SS_COLOR.helix : ss[i] === 2 ? SS_COLOR.sheet : SS_COLOR.coil))
      })
      info.legend.push(['α', hex(SS_COLOR.helix)], ['β', hex(SS_COLOR.sheet)], ['coil', hex(SS_COLOR.coil)])
      break
    case 'bfactor': {
      let lo = Infinity, hi = -Infinity
      for (const a of mol.atoms) if (Number.isFinite(a.bfactor)) {
        lo = Math.min(lo, a.bfactor)
        hi = Math.max(hi, a.bfactor)
      }
      if (!(hi >= lo)) {
        lo = 0
        hi = 1
      }
      const span = hi - lo || 1
      mol.atoms.forEach((a, i) => set(i, Number.isFinite(a.bfactor) ? ramp((a.bfactor - lo) / span) : [0.6, 0.6, 0.6]))
      info.range = [lo, hi]
      break
    }
    case 'charge': {
      let m = 0
      for (const a of mol.atoms) {
        const q = Number.isFinite(a.partial) ? a.partial : a.charge
        m = Math.max(m, Math.abs(q))
      }
      m = m || 1
      // negative red, positive blue
      mol.atoms.forEach((a, i) => {
        const q = Number.isFinite(a.partial) ? a.partial : a.charge
        set(i, ramp(0.5 - (q / m) * 0.5))
      })
      info.range = [m, -m]
      break
    }
    case 'branch': {
      const seen = new Set<number>()
      mol.atoms.forEach((a, i) => {
        seen.add(a.branch)
        set(i, a.branch < 0 ? [0.6, 0.6, 0.6] : a.branch === 0 ? hex(0xb8bcc4) : hex(CHAIN_PALETTE[(a.branch - 1) % CHAIN_PALETTE.length]))
      })
      for (const b of [...seen].sort((p, q) => p - q).slice(0, 16)) info.legend.push([b === 0 ? 'ROOT' : b < 0 ? '—' : `BRANCH ${b}`, b === 0 ? hex(0xb8bcc4) : b < 0 ? [0.6, 0.6, 0.6] : hex(CHAIN_PALETTE[(b - 1) % CHAIN_PALETTE.length])])
      break
    }
  }
  return { colors, info }
}

export function rampCss(): string {
  const stops = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const [r, g, b] = ramp(t)
    return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`
  })
  return `linear-gradient(90deg, ${stops.join(', ')})`
}
