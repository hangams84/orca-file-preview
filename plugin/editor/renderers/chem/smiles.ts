/** SMILES reader (OpenSMILES): the organic subset, bracket atoms (isotope, element or aromatic symbol,
 *  chirality @/@@/@TH1…, H count, charge, atom class), bonds - = # $ : / \, branches, ring closures
 *  (digits and %nn), dot-disconnected parts, and SMILES files: one SMILES per line, an optional name
 *  after whitespace, CXSMILES extensions (`|…|`) skipped, a header line recognised. No DOM. */
import { isElement } from './elements.ts'
import { fillHydrogens } from './graph.ts'
import { ChemError, type Molecule, newAtom, newMolecule } from './model.ts'
export { smilesLike } from './sniff.ts'

const ORGANIC = ['Cl', 'Br', 'B', 'C', 'N', 'O', 'P', 'S', 'F', 'I']
const AROMATIC_ORGANIC = ['b', 'c', 'n', 'o', 'p', 's']
const AROMATIC_BRACKET = ['se', 'as', 'te', 'b', 'c', 'n', 'o', 'p', 's', 'si']
const BOND_ORDER: Record<string, number> = { '-': 1, '=': 2, '#': 3, $: 4, ':': 4, '/': 1, '\\': 1 }

export class SmilesError extends ChemError {
  readonly position: number
  constructor(position: number, ko: string, en: string) {
    super('smiles-syntax', ko, en)
    this.position = position
  }
}

/** Parses one SMILES string (no name) into a molecule with implicit hydrogens filled. */
export function parseSmiles(smiles: string): Molecule {
  const mol = newMolecule()
  mol.dim = 0
  mol.source = smiles
  const atoms = mol.atoms
  let prev = -1
  let bond: string | null = null
  const branch: number[] = []
  const rings = new Map<number, { atom: number; bond: string | null; pos: number }>()
  const s = smiles
  let i = 0
  const fail = (pos: number, ko: string, en: string): never => {
    throw new SmilesError(pos, `SMILES ${pos + 1}번째 글자: ${ko}`, `SMILES character ${pos + 1}: ${en}`)
  }
  const addAtom = (partial: Parameters<typeof newAtom>[0], pos: number) => {
    const idx = atoms.length
    atoms.push(newAtom({ serial: idx + 1, ...partial }))
    if (prev >= 0) {
      const a = atoms[prev]
      const b = atoms[idx]
      const order = bond ? BOND_ORDER[bond] : a.aromatic && b.aromatic ? 4 : 1
      mol.bonds.push({ a: prev, b: idx, order, label: bond === '/' || bond === '\\' ? bond : undefined })
    } else if (bond && bond !== '.') fail(pos, '결합 기호 뒤에 원자가 없습니다', 'a bond symbol without an atom before it')
    bond = null
    prev = idx
  }
  while (i < s.length) {
    const c = s[i]
    if (c === '(') {
      if (prev < 0) fail(i, '가지가 원자 앞에 있습니다', 'a branch before any atom')
      branch.push(prev)
      i++
      continue
    }
    if (c === ')') {
      if (!branch.length) fail(i, '닫는 괄호가 짝이 없습니다', 'an unmatched closing parenthesis')
      if (bond) fail(i, '결합 기호 뒤에 원자가 없습니다', 'a bond symbol without an atom after it')
      prev = branch.pop()!
      i++
      continue
    }
    if (c in BOND_ORDER) {
      if (bond) fail(i, '결합 기호가 두 번 연달아 있습니다', 'two bond symbols in a row')
      bond = c
      i++
      continue
    }
    if (c === '.') {
      if (bond) fail(i, '결합 기호 뒤에 점이 있습니다', 'a dot after a bond symbol')
      prev = -1
      i++
      continue
    }
    if (c >= '0' && c <= '9' || c === '%') {
      let num: number
      const pos = i
      if (c === '%') {
        if (s[i + 1] === '(') {
          const close = s.indexOf(')', i)
          num = Number(s.slice(i + 2, close))
          i = close + 1
        } else {
          num = Number(s.slice(i + 1, i + 3))
          i += 3
        }
        if (!Number.isFinite(num)) fail(pos, '고리 번호(%nn)가 잘못되었습니다', 'a bad ring number (%nn)')
      } else {
        num = c.charCodeAt(0) - 48
        i++
      }
      if (prev < 0) fail(pos, '고리 번호가 원자 앞에 있습니다', 'a ring number before any atom')
      const open = rings.get(num)
      if (open) {
        if (open.atom === prev) fail(pos, '원자가 자기 자신과 고리를 닫습니다', 'an atom closes a ring with itself')
        if (bond && open.bond && bond !== open.bond && !(/[/\\]/.test(bond) && /[/\\]/.test(open.bond))) fail(pos, '고리 결합 기호가 서로 다릅니다', 'the two ends of a ring bond disagree')
        const sym = bond ?? open.bond
        const a = atoms[open.atom]
        const b = atoms[prev]
        if (mol.bonds.some((x) => (x.a === open.atom && x.b === prev) || (x.a === prev && x.b === open.atom))) fail(pos, '두 원자 사이에 결합이 두 번 있습니다', 'a second bond between the same two atoms')
        mol.bonds.push({ a: open.atom, b: prev, order: sym ? BOND_ORDER[sym] : a.aromatic && b.aromatic ? 4 : 1 })
        rings.delete(num)
      } else rings.set(num, { atom: prev, bond, pos })
      bond = null
      continue
    }
    if (c === '[') {
      const close = s.indexOf(']', i)
      if (close < 0) fail(i, '대괄호가 닫히지 않았습니다', 'an unclosed bracket atom')
      addAtom(bracketAtom(s.slice(i + 1, close), i, fail), i)
      i = close + 1
      continue
    }
    if (c === '*') {
      addAtom({ element: '?', name: '*' }, i)
      i++
      continue
    }
    const two = s.slice(i, i + 2)
    const organic = ORGANIC.find((o) => o === two) ?? ORGANIC.find((o) => o === c)
    if (organic) {
      addAtom({ element: organic, name: organic }, i)
      i += organic.length
      continue
    }
    if (AROMATIC_ORGANIC.includes(c)) {
      addAtom({ element: c.toUpperCase(), name: c, aromatic: true }, i)
      i++
      continue
    }
    if (/\s/.test(c)) fail(i, '공백이 있습니다', 'a blank inside the SMILES')
    fail(i, `알 수 없는 글자 '${c}'`, `unexpected character '${c}'`)
  }
  if (bond) fail(s.length - 1, '마지막 결합 기호 뒤에 원자가 없습니다', 'the last bond symbol has no atom after it')
  if (branch.length) fail(s.length - 1, '여는 괄호가 닫히지 않았습니다', 'an unclosed branch parenthesis')
  if (rings.size) {
    const first = [...rings.entries()][0]
    fail(first[1].pos, `고리 번호 ${first[0]}이(가) 닫히지 않았습니다`, `ring bond ${first[0]} is never closed`)
  }
  if (!atoms.length) fail(0, '원자가 없습니다', 'there are no atoms')
  fillHydrogens(mol)
  return mol
}

function bracketAtom(body: string, at: number, fail: (pos: number, ko: string, en: string) => never): Parameters<typeof newAtom>[0] {
  const m = /^(\d*)(\*|[A-Z][a-z]?|se|as|te|si|[bcnops])(@(?:@|TH[12]|AL[12]|SP[1-3]|TB\d{1,2}|OH\d{1,2})?)?(H\d*)?((?:[+-]\d+|\++|-+)?)(?::(\d+))?$/.exec(body)
  if (!m) fail(at, `대괄호 원자 [${body}]를 읽을 수 없습니다`, `cannot read the bracket atom [${body}]`)
  const [, iso, sym, chiral, h, charge] = m!
  const aromatic = AROMATIC_BRACKET.includes(sym) && sym === sym.toLowerCase()
  const element = sym === '*' ? '?' : aromatic ? sym[0].toUpperCase() + sym.slice(1) : sym
  if (element !== '?' && !isElement(element)) fail(at, `알 수 없는 원소 ${sym}`, `unknown element ${sym}`)
  let q = 0
  if (charge) {
    if (/^[+-]\d+$/.test(charge)) q = Number(charge)
    else q = (charge[0] === '+' ? 1 : -1) * charge.length
  }
  return {
    element,
    name: sym,
    isotope: iso ? Number(iso) : 0,
    chiral: chiral ?? '',
    hCount: h ? (h.length > 1 ? Number(h.slice(1)) : 1) : 0,
    hFixed: true,
    charge: q,
    aromatic
  }
}

export interface SmilesLine {
  line: number
  smiles: string
  name: string
}

/** The SMILES lines of a file: blank and `#` lines skipped, a header line ("SMILES Name", "smiles,id")
 *  dropped, the name is the rest of the line after whitespace (CXSMILES `|…|` removed). `max` caps it. */
export function smilesLines(text: string, max = Infinity): { lines: SmilesLine[]; total: number; header: string } {
  const out: SmilesLine[] = []
  let total = 0
  let header = ''
  const raw = text.split(/\r?\n/)
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i].trim()
    if (!line || line.startsWith('#')) continue
    const sep = /[\s,;]/.exec(line)
    let smiles = sep ? line.slice(0, sep.index) : line
    let name = sep ? line.slice(sep.index + 1).trim() : ''
    if (!out.length && !header && total === 0 && /^(smiles|canonical_smiles|isomeric_smiles|smi|structure|molecule)$/i.test(smiles)) {
      header = line
      continue
    }
    if (sep && line[sep.index] === ',' && !/^[^,]*$/.test(name)) name = name.split(',')[0].trim()
    // CXSMILES: "SMILES |extension| name"
    if (name.startsWith('|')) {
      const end = name.indexOf('|', 1)
      name = end > 0 ? name.slice(end + 1).trim() : ''
    }
    smiles = smiles.trim()
    total++
    if (out.length < max) out.push({ line: i + 1, smiles, name })
  }
  return { lines: out, total, header }
}
