/** MDL molfile and SD file reader: V2000 (atom block charges, isotopes and radicals, then M  CHG/ISO/RAD
 *  which replace them), V3000 (CTAB with CHG=, MASS=, RAD=, CFG=, continued lines), bond stereo flags,
 *  2D or 3D coordinates (header line 2, or all z = 0), and the data items (`> <NAME>`) of each SD
 *  record. Records are split lazily so a file of many thousand records can be read in slices. No DOM. */
import { isElement, normalSymbol } from './elements.ts'
import { ChemError, type Molecule, newAtom, newMolecule } from './model.ts'

const V2000_CHARGE: Record<number, number> = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 }

/** RAD value → unpaired electrons. */
const RAD_UNPAIRED: Record<number, number> = { 1: 2, 2: 1, 3: 2 }

/** Positions of the records of an SD file: each ends at a `$$$$` line (the last may not). */
export function* sdRecords(text: string): Generator<{ start: number; end: number }> {
  const re = /^\$\$\$\$[^\n]*(\n|$)/gm
  let start = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    yield { start, end: m.index }
    start = m.index + m[0].length
    if (m[0].length === 0) re.lastIndex++
  }
  if (text.slice(start).trim()) yield { start, end: text.length }
}

/** Number of `$$$$` separators, cheaply (for a total when the reader stops at its cap). */
export function countSdRecords(text: string): number {
  let n = 0
  for (let i = text.indexOf('$$$$'); i >= 0; i = text.indexOf('$$$$', i + 4)) if (i === 0 || text[i - 1] === '\n') n++
  if (text.slice(text.lastIndexOf('$$$$') + 4).trim()) n++
  return n
}

/** One molfile (or SD record): the molecule with its data items. Throws ChemError when unreadable. */
export function parseMolfile(record: string, index = 0): Molecule {
  const lines = record.split(/\r?\n/)
  // An SD record may start with blank lines left by a previous record's trailing newline; header is 3 lines.
  const name = (lines[0] ?? '').trim()
  const mol = newMolecule(name || `Record ${index + 1}`)
  const program = lines[1] ?? ''
  const comment = (lines[2] ?? '').trim()
  const counts = lines[3] ?? ''
  if (/V3000/i.test(counts)) readV3000(lines, mol)
  else readV2000(lines, mol)
  // 2D or 3D: header line 2 columns 21–22, or flat coordinates
  const dimCode = program.slice(20, 22).toUpperCase()
  const flat = mol.atoms.every((a) => Math.abs(a.z) < 1e-4)
  mol.dim = mol.atoms.length === 0 ? 0 : dimCode === '3D' && !flat ? 3 : dimCode === '2D' || flat ? 2 : 3
  if (mol.atoms.length > 1 && mol.atoms.every((a) => a.x === 0 && a.y === 0 && a.z === 0)) mol.dim = 0
  if (program.trim()) mol.props.push(['program', program.trim()])
  if (comment) mol.props.push(['comment', comment])
  readDataItems(record, mol)
  return mol
}

function bad(index: number, what: string): ChemError {
  return new ChemError('mdl-damaged', `molfile의 ${what}을(를) 읽을 수 없습니다 (줄 ${index + 1}). 파일이 손상되었습니다.`, `The molfile's ${what} cannot be read (line ${index + 1}). The file is damaged.`)
}

function readV2000(lines: string[], mol: Molecule): void {
  const counts = lines[3] ?? ''
  let na = parseInt(counts.slice(0, 3), 10)
  let nb = parseInt(counts.slice(3, 6), 10)
  if (!Number.isFinite(na) || !Number.isFinite(nb)) {
    const t = counts.trim().split(/\s+/)
    na = parseInt(t[0], 10)
    nb = parseInt(t[1], 10)
  }
  if (!Number.isFinite(na) || !Number.isFinite(nb) || na < 0 || nb < 0) throw bad(3, 'counts line')
  if (na > 100000 || nb > 200000) throw bad(3, 'counts line')
  for (let i = 0; i < na; i++) {
    const line = lines[4 + i]
    if (line === undefined || /^M {2}END/.test(line)) throw bad(4 + i, 'atom block')
    let x = Number(line.slice(0, 10))
    let y = Number(line.slice(10, 20))
    let z = Number(line.slice(20, 30))
    let sym = line.slice(31, 34).trim()
    let rest = line.slice(34)
    if (!Number.isFinite(x + y + z) || !line.slice(0, 30).trim()) {
      const t = line.trim().split(/\s+/)
      x = Number(t[0])
      y = Number(t[1])
      z = Number(t[2])
      sym = t[3] ?? ''
      rest = ' ' + t.slice(4).join('  ')
      if (!Number.isFinite(x + y + z)) throw bad(4 + i, 'atom block')
    }
    const massDiff = parseInt(rest.slice(0, 2), 10) || 0
    const chg = parseInt(rest.slice(2, 5), 10) || 0
    const parity = parseInt(rest.slice(5, 8), 10) || 0
    const hhh = parseInt(rest.slice(8, 11), 10) || 0
    const element = elementOf(sym)
    const atom = newAtom({ serial: i + 1, name: sym, element, x, y, z })
    if (chg === 4) atom.radical = 1
    else atom.charge = V2000_CHARGE[chg] ?? 0
    if (massDiff) atom.isotope = Math.round((elementMass(element) || 0) + massDiff)
    if (parity) atom.chiral = parity === 1 ? 'odd' : parity === 2 ? 'even' : 'either'
    // hhh: query H count + 1 (0 = not specified): "H0" means no implicit hydrogens
    if (hhh > 0) {
      atom.hCount = hhh - 1
      atom.hFixed = true
    }
    if (sym === 'L' || sym === 'A' || sym === 'Q' || sym === '*' || sym === 'LP') atom.element = '?'
    mol.atoms.push(atom)
  }
  for (let i = 0; i < nb; i++) {
    const line = lines[4 + na + i]
    if (line === undefined || /^M {2}END/.test(line)) throw bad(4 + na + i, 'bond block')
    let a = parseInt(line.slice(0, 3), 10)
    let b = parseInt(line.slice(3, 6), 10)
    let type = parseInt(line.slice(6, 9), 10)
    let stereo = parseInt(line.slice(9, 12), 10) || 0
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(type)) {
      const t = line.trim().split(/\s+/).map(Number)
      ;[a, b, type] = t
      stereo = t[3] || 0
    }
    if (!(a >= 1 && a <= na && b >= 1 && b <= na) || a === b) throw bad(4 + na + i, 'bond block')
    mol.bonds.push({ a: a - 1, b: b - 1, order: type >= 1 && type <= 4 ? type : type === 8 ? 0 : 1, stereo: stereo || undefined })
  }
  // Properties block: M  CHG / ISO / RAD replace every atom-block charge, isotope and radical.
  let resetDone = false
  for (let i = 4 + na + nb; i < lines.length; i++) {
    const line = lines[i]
    if (/^M {2}END/.test(line)) break
    const m = /^M {2}(CHG|ISO|RAD)\s*(\d+)(.*)$/.exec(line)
    if (!m) continue
    if (!resetDone && (m[1] === 'CHG' || m[1] === 'RAD')) {
      for (const at of mol.atoms) {
        at.charge = 0
        at.radical = 0
      }
      resetDone = true
    }
    const n = Number(m[2])
    const vals = m[3].trim().split(/\s+/).map(Number)
    for (let k = 0; k < n && 2 * k + 1 < vals.length; k++) {
      const at = mol.atoms[vals[2 * k] - 1]
      const v = vals[2 * k + 1]
      if (!at || !Number.isFinite(v)) continue
      if (m[1] === 'CHG') at.charge = v
      else if (m[1] === 'ISO') at.isotope = v
      else at.radical = RAD_UNPAIRED[v] ?? 0
    }
  }
}

function readV3000(lines: string[], mol: Molecule): void {
  // join continuation lines (ending in '-') and strip the "M  V30 " prefix
  const v30: string[] = []
  let pending = ''
  for (const raw of lines) {
    if (/^M {2}END/.test(raw)) break
    const m = /^M {2}V30 ?(.*)$/.exec(raw)
    if (!m) continue
    let body = m[1]
    if (body.endsWith('-')) {
      pending += body.slice(0, -1)
      continue
    }
    body = pending + body
    pending = ''
    v30.push(body.trim())
  }
  let block = ''
  const index = new Map<number, number>()
  let sawCtab = false
  for (const line of v30) {
    const be = /^(BEGIN|END)\s+(\w+)/i.exec(line)
    if (be) {
      const which = be[2].toUpperCase()
      if (be[1].toUpperCase() === 'BEGIN') {
        block = which
        if (which === 'CTAB') sawCtab = true
      } else block = which === 'CTAB' ? '' : 'CTAB'
      continue
    }
    if (block === 'ATOM') {
      const t = tokens(line)
      if (t.length < 6) throw bad(0, 'V3000 atom')
      const idx = Number(t[0])
      const x = Number(t[2])
      const y = Number(t[3])
      const z = Number(t[4])
      if (!Number.isFinite(x + y + z)) throw bad(0, 'V3000 atom')
      let sym = t[1].replace(/^"|"$/g, '')
      const atom = newAtom({ serial: idx, name: sym, element: elementOf(sym), x, y, z })
      if (/^\[|^NOT\[|^[AQL*]$|^LP$/.test(sym)) atom.element = '?'
      for (const kv of t.slice(6)) {
        const [k, v] = kv.split('=')
        const n = Number(v)
        switch (k?.toUpperCase()) {
          case 'CHG':
            atom.charge = n || 0
            break
          case 'MASS':
            atom.isotope = Math.round(n) || 0
            break
          case 'RAD':
            atom.radical = RAD_UNPAIRED[n] ?? 0
            break
          case 'CFG':
            atom.chiral = n === 1 ? 'odd' : n === 2 ? 'even' : n === 3 ? 'either' : ''
            break
          case 'HCOUNT':
            if (n > 0) {
              atom.hCount = n === -1 ? 0 : n
              atom.hFixed = true
            } else if (n === -1) {
              atom.hCount = 0
              atom.hFixed = true
            }
            break
        }
      }
      sym = ''
      index.set(idx, mol.atoms.length)
      mol.atoms.push(atom)
    } else if (block === 'BOND') {
      const t = tokens(line)
      if (t.length < 4) throw bad(0, 'V3000 bond')
      const type = Number(t[1])
      const a = index.get(Number(t[2]))
      const b = index.get(Number(t[3]))
      if (a === undefined || b === undefined || a === b) throw bad(0, 'V3000 bond')
      let stereo: number | undefined
      for (const kv of t.slice(4)) {
        const [k, v] = kv.split('=')
        if (k?.toUpperCase() === 'CFG') stereo = v === '1' ? 1 : v === '3' ? 6 : v === '2' ? 4 : undefined
      }
      mol.bonds.push({ a, b, order: type >= 1 && type <= 4 ? type : type === 8 ? 0 : 1, stereo })
    }
  }
  if (!sawCtab) throw bad(3, 'V3000 CTAB')
}

/** Splits a V3000 line on blanks, keeping quoted and parenthesised parts together. */
function tokens(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let depth = 0
  let quote = false
  for (const c of line) {
    if (c === '"') quote = !quote
    else if (!quote && c === '(') depth++
    else if (!quote && c === ')') depth--
    if (/\s/.test(c) && !quote && depth <= 0) {
      if (cur) out.push(cur)
      cur = ''
    } else cur += c
  }
  if (cur) out.push(cur)
  return out
}

function elementOf(sym: string): string {
  if (sym === 'D' || sym === 'T') return 'H'
  const s = normalSymbol(sym)
  return isElement(s) ? s : '?'
}

const MASS_NUMBERS: Record<string, number> = { H: 1, C: 12, N: 14, O: 16, F: 19, P: 31, S: 32, Cl: 35, Br: 79, I: 127, B: 11, Si: 28 }
function elementMass(el: string): number {
  return MASS_NUMBERS[el] ?? 0
}

/** Data items of an SD record: `> <NAME>` (or `> 25 <NAME>`, `>  <NAME> (ID)`), value until a blank line. */
function readDataItems(record: string, mol: Molecule): void {
  const end = record.search(/^M {2}END/m)
  if (end < 0) return
  const tail = record.slice(end).split(/\r?\n/).slice(1)
  for (let i = 0; i < tail.length; i++) {
    const m = /^>.*?<([^>]*)>/.exec(tail[i])
    if (!m) continue
    const value: string[] = []
    for (i++; i < tail.length && tail[i].trim() !== ''; i++) value.push(tail[i])
    mol.props.push([m[1], value.join('\n')])
  }
}

/** True when the text holds a molfile or SD file (a V2000/V3000 counts line, M  END, or $$$$). */
export function looksMdlText(text: string): boolean {
  const head = text.slice(0, 65536)
  if (/^\s*</.test(head)) return false
  return /^M {2}END\s*$/m.test(head) || /^.{30,39}V[23]000\s*$/m.test(head) || (/^\$\$\$\$\s*$/m.test(head) && /^\s*\d+\s+\d+/m.test(head))
}
