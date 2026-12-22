/** Tripos MOL2 reader: @<TRIPOS>MOLECULE (name, counts, molecule and charge type), ATOM (Sybyl types,
 *  partial charges, substructures), BOND (1, 2, 3, ar, am, du, un, nc), SUBSTRUCTURE, several molecules
 *  per file. No DOM. */
import { isElement, normalSymbol } from './elements.ts'
import { ChemError, type ChemFile, type Molecule, newAtom, newFile, newMolecule } from './model.ts'

export const MAX_MOL2_MOLECULES = 50_000

/** Element of a Sybyl atom type: `C.ar` → C, `N.pl3` → N, `Cl` → Cl, `Du`/`LP`/`Any` → `?`. */
export function sybylElement(type: string, name: string): string {
  const base = type.split('.')[0]
  if (/^(Du|LP|Any|Hal|Het|Hev)$/i.test(base)) {
    const fromName = normalSymbol(name.replace(/[^A-Za-z].*$/, '').slice(0, 2))
    if (isElement(fromName)) return fromName
    const one = normalSymbol(name[0] ?? '')
    return isElement(one) ? one : '?'
  }
  const sym = normalSymbol(base)
  if (isElement(sym)) return sym
  const one = normalSymbol(base[0] ?? '')
  return isElement(one) ? one : '?'
}

const BOND_TYPES: Record<string, number> = { '1': 1, '2': 2, '3': 3, ar: 4, am: 1, du: 0, un: 0, nc: 0 }

export function parseMol2(text: string): ChemFile {
  const file = newFile('mol2')
  const sections = text.split(/^@<TRIPOS>/m)
  let mol: Molecule | null = null
  let counted = 0
  let capped = false
  let badLines = 0
  const molecules: Molecule[] = []
  for (const sec of sections.slice(1)) {
    const nl = sec.indexOf('\n')
    const name = (nl < 0 ? sec : sec.slice(0, nl)).trim().toUpperCase()
    const body = nl < 0 ? '' : sec.slice(nl + 1)
    const lines = body.split(/\r?\n/)
    if (name === 'MOLECULE') {
      counted++
      if (molecules.length >= MAX_MOL2_MOLECULES) {
        capped = true
        mol = null
        continue
      }
      mol = newMolecule(lines[0]?.trim() || `Molecule ${molecules.length + 1}`)
      molecules.push(mol)
      const counts = (lines[1] ?? '').trim().split(/\s+/).map(Number)
      const molType = lines[2]?.trim() ?? ''
      const chargeType = lines[3]?.trim() ?? ''
      if (Number.isFinite(counts[0])) mol.props.push(['atoms (header)', String(counts[0])])
      if (Number.isFinite(counts[1])) mol.props.push(['bonds (header)', String(counts[1])])
      if (Number.isFinite(counts[2]) && counts[2]) mol.props.push(['substructures (header)', String(counts[2])])
      if (molType) mol.props.push(['mol_type', molType])
      if (chargeType) mol.props.push(['charge_type', chargeType])
      const comment = lines.slice(5).filter((l) => l.trim()).join(' ').trim()
      if (comment) mol.props.push(['comment', comment.slice(0, 500)])
      continue
    }
    if (!mol) continue
    if (name === 'ATOM') {
      for (const line of lines) {
        const t = line.trim().split(/\s+/)
        if (t.length < 6 || t[0] === '') continue
        const x = Number(t[2])
        const y = Number(t[3])
        const z = Number(t[4])
        if (!Number.isFinite(x + y + z)) {
          badLines++
          continue
        }
        const type = t[5]
        const charge = t[8] !== undefined ? Number(t[8]) : NaN
        const subst = t[7] ?? ''
        const m = /^([A-Za-z]{1,4}?)(\d+)$/.exec(subst)
        mol.atoms.push(
          newAtom({
            serial: Number(t[0]) || mol.atoms.length + 1,
            name: t[1],
            element: sybylElement(type, t[1]),
            x,
            y,
            z,
            type,
            partial: charge,
            resName: m ? m[1].toUpperCase() : subst,
            resSeq: m ? Number(m[2]) : Number(t[6]) || 0,
            aromatic: /\.ar$/.test(type)
          })
        )
      }
    } else if (name === 'BOND') {
      const index = new Map<number, number>()
      mol.atoms.forEach((a, i) => index.set(a.serial, i))
      for (const line of lines) {
        const t = line.trim().split(/\s+/)
        if (t.length < 4) continue
        const a = index.get(Number(t[1]))
        const b = index.get(Number(t[2]))
        if (a === undefined || b === undefined || a === b) {
          if (t[0]) badLines++
          continue
        }
        const label = t[3].toLowerCase()
        mol.bonds.push({ a, b, order: BOND_TYPES[label] ?? 1, label })
      }
    } else if (name === 'SUBSTRUCTURE') {
      const subs: string[] = []
      for (const line of lines) {
        const t = line.trim().split(/\s+/)
        if (t.length < 3) continue
        subs.push(`${t[1]} (${t[3] ?? 'RESIDUE'}${t[5] && t[5] !== '****' ? `, chain ${t[5]}` : ''})`)
        // chain of the substructure's atoms
        if (t[5] && t[5] !== '****') {
          const substId = Number(t[0])
          const subName = t[1]
          for (const a of mol.atoms) if (`${a.resName}${a.resSeq}` === subName.toUpperCase() || (a.resSeq === substId && !a.chain)) a.chain = t[5]
        }
      }
      if (subs.length) mol.props.push(['substructures', subs.slice(0, 50).join(', ') + (subs.length > 50 ? ` … (+${subs.length - 50})` : '')])
    }
  }
  if (!molecules.length) {
    throw new ChemError('mol2-no-molecule', 'MOL2 파일에 @<TRIPOS>MOLECULE 구역이 없습니다. 파일이 손상되었거나 MOL2가 아닙니다.', 'This MOL2 file has no @<TRIPOS>MOLECULE section. It is damaged or not MOL2.')
  }
  const withAtoms = molecules.filter((m) => m.atoms.length)
  if (!withAtoms.length) {
    throw new ChemError('mol2-no-atoms', 'MOL2 파일에서 원자(@<TRIPOS>ATOM)를 읽을 수 없습니다. 파일이 손상되었습니다.', 'No atoms (@<TRIPOS>ATOM) can be read from this MOL2 file. The file is damaged.')
  }
  for (const m of withAtoms) {
    const declared = Number(m.props.find((p) => p[0] === 'atoms (header)')?.[1])
    if (Number.isFinite(declared) && declared !== m.atoms.length) m.warnings.push(`header declares ${declared} atoms, ${m.atoms.length} read`)
    const z0 = m.atoms.every((a) => a.z === 0)
    m.dim = z0 ? 2 : 3
    // biopolymer substructures: residue names make the residue table meaningful
  }
  file.molecules = withAtoms
  file.totalRecords = counted
  if (capped) file.notes.push([`분자가 너무 많아 처음 ${MAX_MOL2_MOLECULES.toLocaleString()}개만 읽었습니다 (전체 ${counted.toLocaleString()}개).`, `Too many molecules: the first ${MAX_MOL2_MOLECULES.toLocaleString('en-US')} of ${counted.toLocaleString('en-US')} were read.`])
  if (badLines) file.notes.push([`읽을 수 없는 줄 ${badLines}개를 건너뛰었습니다.`, `${badLines} unreadable lines were skipped.`])
  return file
}
