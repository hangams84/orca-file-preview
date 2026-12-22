/** Element data for the chemistry preview: standard atomic weights (IUPAC, abridged), Jmol CPK colours,
 *  covalent radii (Cordero et al. 2008) and van der Waals radii (Bondi, Alvarez for the rest). No DOM. */

export interface ElementInfo {
  symbol: string
  number: number
  mass: number
  color: number
  covalent: number
  vdw: number
}

// symbol mass colour covalent vdw (vdw 0 = unknown → 2.0)
const TABLE = `H 1.008 FFFFFF .31 1.2|He 4.0026 D9FFFF .28 1.4|Li 6.94 CC80FF 1.28 1.82|Be 9.0122 C2FF00 .96 1.53|B 10.81 FFB5B5 .84 1.92|C 12.011 909090 .76 1.7|N 14.007 3050F8 .71 1.55|O 15.999 FF0D0D .66 1.52|F 18.998 90E050 .57 1.47|Ne 20.18 B3E3F5 .58 1.54|Na 22.99 AB5CF2 1.66 2.27|Mg 24.305 8AFF00 1.41 1.73|Al 26.982 BFA6A6 1.21 1.84|Si 28.085 F0C8A0 1.11 2.1|P 30.974 FF8000 1.07 1.8|S 32.06 FFFF30 1.05 1.8|Cl 35.45 1FF01F 1.02 1.75|Ar 39.948 80D1E3 1.06 1.88|K 39.098 8F40D4 2.03 2.75|Ca 40.078 3DFF00 1.76 2.31|Sc 44.956 E6E6E6 1.7 2.11|Ti 47.867 BFC2C7 1.6 0|V 50.942 A6A6AB 1.53 0|Cr 51.996 8A99C7 1.39 0|Mn 54.938 9C7AC7 1.5 0|Fe 55.845 E06633 1.42 0|Co 58.933 F090A0 1.38 0|Ni 58.693 50D050 1.24 1.63|Cu 63.546 C88033 1.32 1.4|Zn 65.38 7D80B0 1.22 1.39|Ga 69.723 C28F8F 1.22 1.87|Ge 72.63 668F8F 1.2 2.11|As 74.922 BD80E3 1.19 1.85|Se 78.971 FFA100 1.2 1.9|Br 79.904 A62929 1.2 1.85|Kr 83.798 5CB8D1 1.16 2.02|Rb 85.468 702EB0 2.2 3.03|Sr 87.62 00FF00 1.95 2.49|Y 88.906 94FFFF 1.9 0|Zr 91.224 94E0E0 1.75 0|Nb 92.906 73C2C9 1.64 0|Mo 95.95 54B5B5 1.54 0|Tc 98 3B9E9E 1.47 0|Ru 101.07 248F8F 1.46 0|Rh 102.91 0A7D8C 1.42 0|Pd 106.42 006985 1.39 1.63|Ag 107.87 C0C0C0 1.45 1.72|Cd 112.41 FFD98F 1.44 1.58|In 114.82 A67573 1.42 1.93|Sn 118.71 668080 1.39 2.17|Sb 121.76 9E63B5 1.39 2.06|Te 127.6 D47A00 1.38 2.06|I 126.9 940094 1.39 1.98|Xe 131.29 429EB0 1.4 2.16|Cs 132.91 57178F 2.44 3.43|Ba 137.33 00C900 2.15 2.68|La 138.91 70D4FF 2.07 0|Ce 140.12 FFFFC7 2.04 0|Pr 140.91 D9FFC7 2.03 0|Nd 144.24 C7FFC7 2.01 0|Pm 145 A3FFC7 1.99 0|Sm 150.36 8FFFC7 1.98 0|Eu 151.96 61FFC7 1.98 0|Gd 157.25 45FFC7 1.96 0|Tb 158.93 30FFC7 1.94 0|Dy 162.5 1FFFC7 1.92 0|Ho 164.93 00FF9C 1.92 0|Er 167.26 00E675 1.89 0|Tm 168.93 00D452 1.9 0|Yb 173.05 00BF38 1.87 0|Lu 174.97 00AB24 1.87 0|Hf 178.49 4DC2FF 1.75 0|Ta 180.95 4DA6FF 1.7 0|W 183.84 2194D6 1.62 0|Re 186.21 267DAB 1.51 0|Os 190.23 266696 1.44 0|Ir 192.22 175487 1.41 0|Pt 195.08 D0D0E0 1.36 1.75|Au 196.97 FFD123 1.36 1.66|Hg 200.59 B8B8D0 1.32 1.55|Tl 204.38 A6544D 1.45 1.96|Pb 207.2 575961 1.46 2.02|Bi 208.98 9E4FB5 1.48 2.07|Po 209 AB5C00 1.4 1.97|At 210 754F45 1.5 2.02|Rn 222 428296 1.5 2.2|Fr 223 420066 2.6 3.48|Ra 226 007D00 2.21 2.83|Ac 227 70ABFA 2.15 0|Th 232.04 00BAFF 2.06 0|Pa 231.04 00A1FF 2 0|U 238.03 008FFF 1.96 1.86|Np 237 0080FF 1.9 0|Pu 244 006BFF 1.87 0|Am 243 545CF2 1.8 0`

export const ELEMENTS = new Map<string, ElementInfo>()
TABLE.split('|').forEach((row, i) => {
  const [symbol, mass, color, covalent, vdw] = row.split(' ')
  ELEMENTS.set(symbol, { symbol, number: i + 1, mass: Number(mass), color: parseInt(color, 16), covalent: Number(covalent), vdw: Number(vdw) || 2 })
})

/** Unknown elements, dummy atoms and lone pairs. */
export const UNKNOWN: ElementInfo = { symbol: '?', number: 0, mass: 0, color: 0xff1493, covalent: 0.75, vdw: 1.6 }

export function element(symbol: string): ElementInfo {
  return ELEMENTS.get(symbol) ?? UNKNOWN
}

/** Normalises a symbol's case (`CL` → `Cl`, `c` → `C`); unknown symbols come back as given. */
export function normalSymbol(s: string): string {
  if (!s) return s
  const t = s[0].toUpperCase() + s.slice(1).toLowerCase()
  if (ELEMENTS.has(t)) return t
  if (t === 'D' || t === 'T') return 'H'
  return t
}

export function isElement(s: string): boolean {
  return ELEMENTS.has(s)
}

/** Metals and other atoms that usually sit as ions in structures (not bonded by distance). */
const METALS = new Set(
  'Li Be Na Mg Al K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Fr Ra Ac Th Pa U Np Pu Am'.split(' ')
)
export function isMetal(symbol: string): boolean {
  return METALS.has(symbol)
}

/** Normal valences for implicit hydrogens (SMILES organic subset and MDL defaults). */
export const VALENCES: Record<string, number[]> = {
  H: [1],
  B: [3],
  C: [4],
  N: [3, 5],
  O: [2],
  P: [3, 5],
  S: [2, 4, 6],
  F: [1],
  Cl: [1, 3, 5, 7],
  Br: [1, 3, 5, 7],
  I: [1, 3, 5, 7],
  Si: [4],
  Se: [2, 4, 6],
  As: [3, 5],
  Te: [2, 4, 6]
}

/** Valences adjusted for a formal charge: N+ and O+ gain a bond, C± and B+ lose one, anions of
 *  group 15/16 lose one (isoelectronic rule, close to what MDL and SMILES readers do). */
export function chargedValences(symbol: string, charge: number): number[] {
  const base = VALENCES[symbol]
  if (!base) return []
  if (!charge) return base
  if (symbol === 'C' || symbol === 'Si') return [4 - Math.abs(charge)]
  if (symbol === 'B') return [3 - charge]
  if (symbol === 'N' || symbol === 'P' || symbol === 'As') return charge > 0 ? base.map((v) => v + charge) : [Math.max(0, 3 + charge)]
  if (symbol === 'O' || symbol === 'S' || symbol === 'Se' || symbol === 'Te') return charge > 0 ? [2 + charge] : [Math.max(0, 2 + charge)]
  if (symbol === 'H') return [Math.max(0, 1 - Math.abs(charge))]
  // halogens: X- and X+ carry no hydrogens normally
  return [Math.max(0, 1 - Math.abs(charge))]
}

/** Hydrogens needed to reach the smallest normal valence at or above `used` (bond order sum). */
export function implicitH(symbol: string, charge: number, used: number, radical = 0): number {
  const vals = chargedValences(symbol, charge)
  if (!vals.length) return 0
  const need = used + radical
  for (const v of vals) if (v >= need) return Math.max(0, Math.round(v - need))
  return 0
}
