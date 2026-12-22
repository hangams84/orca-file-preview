/** PDB and PDBQT reader (fixed columns, with a whitespace fallback for sloppy writers): ATOM/HETATM
 *  (alternate locations, insertion codes, element column or inferred from the atom name, formal
 *  charge), MODEL/ENDMDL, CONECT, HELIX/SHEET, SEQRES, CRYST1 and the HEADER/TITLE/COMPND/SOURCE/
 *  KEYWDS/EXPDTA text. AUTHOR and JRNL records are skipped (not kept). PDBQT adds partial charges,
 *  AutoDock atom types, the ROOT/BRANCH torsion tree, TORSDOF and Vina results per MODEL (poses).
 *  No DOM. */
import { isElement, normalSymbol } from './elements.ts'
import { type Atom, type Branch, ChemError, type ChemFile, type Molecule, newAtom, newFile, newMolecule, AMINO, NUCLEIC } from './model.ts'
import { mergeConect, perceiveBonds } from './perceive.ts'

/** At most this many atoms are read (all models together); the rest is reported. */
export const MAX_PDB_ATOMS = 1_500_000

/** AutoDock atom types → element. */
const AD_TYPES: Record<string, string> = {
  A: 'C', C: 'C', CG0: 'C', CG1: 'C', CG2: 'C', CG3: 'C', G0: 'C', G1: 'C', G2: 'C', G3: 'C', N: 'N', NA: 'N', NS: 'N', OA: 'O', OS: 'O', O: 'O',
  SA: 'S', S: 'S', H: 'H', HD: 'H', HS: 'H', P: 'P', F: 'F', Cl: 'Cl', CL: 'Cl', Br: 'Br', BR: 'Br', I: 'I', Mg: 'Mg', MG: 'Mg', Ca: 'Ca', CA: 'Ca',
  Mn: 'Mn', MN: 'Mn', Fe: 'Fe', FE: 'Fe', Zn: 'Zn', ZN: 'Zn', Cu: 'Cu', Co: 'Co', Ni: 'Ni', Na: 'Na', K: 'K', Si: 'Si', B: 'B', Se: 'Se', W: 'O', Z: '?', X: '?'
}

const num = (s: string): number => {
  const t = s.trim()
  return t ? Number(t) : NaN
}

/** Element from an atom name (columns 13–16) when the element column is empty. */
export function inferElement(rawName: string, resName: string, hetero: boolean): string {
  const name = rawName.padEnd(4)
  const trimmed = name.trim()
  if (!trimmed) return '?'
  // Two-letter element in columns 13–14 (ions, metals: "FE  ", "ZN  ", "CL1 " in HETATM)
  const two = normalSymbol(name.slice(0, 2).trim())
  if (/^[A-Za-z]{2}/.test(name) && isElement(two) && (hetero || !(AMINO.has(resName) || NUCLEIC.has(resName))) && two.length === 2) {
    // single-atom HETATM residues named after the element (ZN, MG, CL…), or names starting with a metal
    if (resName.trim().toUpperCase() === two.toUpperCase() || !/^[CNOSPH]/.test(two) || /^(CL|BR)/i.test(name)) return two
  }
  // Hydrogen names such as "1HB ", "HD21", "2HG1"
  const letters = trimmed.replace(/^\d+/, '')
  const first = letters[0]?.toUpperCase() ?? '?'
  if (first === 'D' && !isElement(normalSymbol(letters.slice(0, 2)))) return 'H'
  const one = normalSymbol(first)
  return isElement(one) ? one : '?'
}

interface Pending {
  mol: Molecule
  conect: [number, number][]
}

export function parsePdb(text: string, asPdbqt: boolean): ChemFile {
  const file = newFile(asPdbqt ? 'pdbqt' : 'pdb')
  const lines = text.split(/\r?\n/)
  const models: Molecule[] = []
  let cur: Molecule | null = null
  let sawModel = false
  let total = 0
  let capped = false
  let badCoords = 0
  let altSkipped = 0
  const conect: [number, number][] = []
  const titleParts: Record<string, string[]> = { TITLE: [], COMPND: [], SOURCE: [], KEYWDS: [], EXPDTA: [] }
  // altLoc kept per residue: the first one seen
  const altKept = new Map<string, string>()
  // PDBQT torsion tree (per model)
  let branchStack: number[] = []
  let branches: Branch[] = []
  let poseRemarks: string[] = []
  let pose: Molecule['pose'] | undefined
  let torsdof: number | undefined
  let recordLines = 0

  const start = (modelNo: number) => {
    cur = newMolecule(modelNo ? `Model ${modelNo}` : '')
    cur.model = modelNo
    branchStack = []
    branches = []
    altKept.clear()
    models.push(cur)
    return cur
  }
  const finishModel = () => {
    if (!cur) return
    if (branches.length) cur.branches = branches
    if (torsdof !== undefined) cur.torsdof = torsdof
    if (pose) cur.pose = { ...pose, remarks: poseRemarks }
    else if (poseRemarks.length) cur.props.push(...poseRemarks.map((r, i) => [`REMARK ${i + 1}`, r] as [string, string]))
    pose = undefined
    poseRemarks = []
    torsdof = undefined
  }

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li]
    if (line.length < 3) continue
    const rec = line.slice(0, 6).trimEnd().toUpperCase()
    if (rec === 'ATOM' || rec === 'HETATM') {
      recordLines++
      if (total >= MAX_PDB_ATOMS) {
        capped = true
        continue
      }
      const mol: Molecule = cur ?? start(0)
      const atom = readAtom(line, rec === 'HETATM', asPdbqt)
      if (!atom) {
        badCoords++
        continue
      }
      if (atom.altLoc) {
        const key = `${atom.chain}|${atom.resSeq}|${atom.iCode}`
        const kept = altKept.get(key)
        if (kept === undefined) altKept.set(key, atom.altLoc)
        else if (kept !== atom.altLoc) {
          altSkipped++
          continue
        }
      }
      if (branchStack.length) {
        atom.branch = branchStack[branchStack.length - 1]
        branches[atom.branch].atoms++
      }
      if (!atom.serial) atom.serial = mol.atoms.length + 1
      mol.atoms.push(atom)
      total++
      continue
    }
    switch (rec) {
      case 'MODEL': {
        finishModel()
        sawModel = true
        const n = parseInt(line.slice(6).trim(), 10)
        start(Number.isFinite(n) ? n : models.length + 1)
        break
      }
      case 'ENDMDL':
        finishModel()
        cur = null
        break
      case 'CONECT': {
        const from = num(line.slice(6, 11))
        let ids: number[] = []
        for (const [s, e] of [[11, 16], [16, 21], [21, 26], [26, 31]]) {
          const v = num(line.slice(s, e))
          if (Number.isFinite(v)) ids.push(v)
        }
        if (!Number.isFinite(from)) {
          // whitespace-separated fallback
          const t = line.slice(6).trim().split(/\s+/).map(Number).filter(Number.isFinite)
          if (t.length < 2) break
          ids = t.slice(1)
          for (const id of ids) conect.push([t[0], id])
          break
        }
        for (const id of ids) conect.push([from, id])
        break
      }
      case 'HELIX':
        file.sec.push({ kind: 'helix', chain: line[19] ?? ' ', start: num(line.slice(21, 25)), startICode: (line[25] ?? ' ').trim(), end: num(line.slice(33, 37)), endICode: (line[37] ?? ' ').trim() })
        break
      case 'SHEET':
        file.sec.push({ kind: 'sheet', chain: line[21] ?? ' ', start: num(line.slice(22, 26)), startICode: (line[26] ?? ' ').trim(), end: num(line.slice(33, 37)), endICode: (line[37] ?? ' ').trim() })
        break
      case 'SEQRES': {
        const chain = (line[11] ?? ' ').trim()
        const list = file.seqres.get(chain) ?? []
        list.push(...line.slice(19).trim().split(/\s+/).filter(Boolean))
        file.seqres.set(chain, list)
        break
      }
      case 'CRYST1': {
        const a = num(line.slice(6, 15))
        if (Number.isFinite(a) && a > 1.0001) file.cell = { a, b: num(line.slice(15, 24)), c: num(line.slice(24, 33)), alpha: num(line.slice(33, 40)), beta: num(line.slice(40, 47)), gamma: num(line.slice(47, 54)), group: line.slice(55, 66).trim(), z: line.slice(66, 70).trim() }
        break
      }
      case 'HEADER':
        file.header.classification = line.slice(10, 50).trim()
        file.header.date = line.slice(50, 59).trim()
        file.header.idCode = line.slice(62, 66).trim()
        break
      case 'TITLE':
      case 'COMPND':
      case 'SOURCE':
      case 'KEYWDS':
      case 'EXPDTA':
        titleParts[rec].push(line.slice(10).trim())
        break
      case 'REMARK': {
        const body = line.slice(6).trim()
        if (/^2\s+RESOLUTION\./.test(body)) {
          const m = /RESOLUTION\.\s*([\d.]+)\s*ANGSTROM/i.exec(body)
          if (m) file.header.resolution = `${m[1]} Å`
        }
        const vina = /^VINA RESULT:\s*([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/.exec(body)
        if (vina) pose = { affinity: Number(vina[1]), rmsdLb: Number(vina[2]), rmsdUb: Number(vina[3]), remarks: [] }
        else if (asPdbqt && body && poseRemarks.length < 200) poseRemarks.push(body)
        break
      }
      case 'ROOT': {
        if (!cur) start(0)
        branches.push({ from: 0, to: 0, parent: -1, depth: 0, atoms: 0 })
        branchStack.push(branches.length - 1)
        break
      }
      case 'ENDROO':
      case 'ENDROOT':
        branchStack.pop()
        break
      case 'BRANCH': {
        if (!cur) start(0)
        const t = line.slice(6).trim().split(/\s+/).map(Number)
        const parent = branchStack.length ? branchStack[branchStack.length - 1] : 0
        if (!branches.length) branches.push({ from: 0, to: 0, parent: -1, depth: 0, atoms: 0 })
        branches.push({ from: t[0] || 0, to: t[1] || 0, parent, depth: (branches[parent]?.depth ?? 0) + 1, atoms: 0 })
        branchStack.push(branches.length - 1)
        break
      }
      case 'ENDBRA':
      case 'ENDBRANCH':
        branchStack.pop()
        break
      case 'TORSDO':
      case 'TORSDOF':
        torsdof = parseInt(line.replace(/^TORSDOF/i, '').trim(), 10)
        break
      default:
        if (rec.startsWith('ENDBRA')) branchStack.pop()
        else if (rec.startsWith('TORSDO')) torsdof = parseInt(line.replace(/^TORSDOF/i, '').trim(), 10)
    }
  }
  finishModel()

  const ms = models.filter((m) => m.atoms.length)
  if (!ms.length) {
    if (recordLines) throw new ChemError('pdb-coordinates', 'ATOM/HETATM 레코드의 좌표를 읽을 수 없습니다. 파일이 손상되었습니다.', 'The coordinates of the ATOM/HETATM records cannot be read. The file is damaged.')
    throw new ChemError('pdb-no-atoms', '원자 레코드(ATOM/HETATM)가 없습니다. PDB 구조 파일이 아니거나 비어 있습니다.', 'There are no atom records (ATOM/HETATM). This is not a PDB structure file, or it is empty.')
  }
  const h = file.header
  h.title = titleParts.TITLE.join(' ').replace(/\s+/g, ' ')
  h.compound = titleParts.COMPND.join(' ').replace(/\s+/g, ' ')
  h.source = titleParts.SOURCE.join(' ').replace(/\s+/g, ' ')
  h.keywds = titleParts.KEYWDS.join(' ').replace(/\s+/g, ' ')
  h.expdta = titleParts.EXPDTA.join(' ').replace(/\s+/g, ' ')
  for (const m of ms) {
    m.bonds = mergeConect(m.atoms, perceiveBonds(m.atoms), conect)
    m.perceived = true
    if (!m.name) m.name = h.idCode || h.title.slice(0, 60) || (asPdbqt ? 'Ligand' : 'Structure')
  }
  file.molecules = ms
  file.totalRecords = ms.length
  if (capped) file.notes.push([`원자가 너무 많아 처음 ${MAX_PDB_ATOMS.toLocaleString()}개만 읽었습니다.`, `Too many atoms: the first ${MAX_PDB_ATOMS.toLocaleString('en-US')} were read.`])
  if (badCoords) file.notes.push([`좌표를 읽을 수 없는 원자 레코드 ${badCoords}개를 건너뛰었습니다.`, `${badCoords} atom records with unreadable coordinates were skipped.`])
  if (altSkipped) file.notes.push([`대체 위치(altLoc) 원자 ${altSkipped}개는 첫 위치만 보여 줍니다.`, `${altSkipped} alternate-location atoms hidden (the first location of each residue is shown).`])
  if (sawModel && ms.length > 1) file.notes.push([`모델 ${ms.length}개`, `${ms.length} models`])
  return file
}

/** One ATOM/HETATM line; null when its coordinates cannot be read. */
export function readAtom(line: string, hetero: boolean, pdbqt: boolean): Atom | null {
  let x = num(line.slice(30, 38))
  let y = num(line.slice(38, 46))
  let z = num(line.slice(46, 54))
  const rawName = line.slice(12, 16)
  let resName = line.slice(17, 20).trim()
  if (line[20] && line[20] !== ' ' && /[A-Z0-9]/i.test(line[20]) && line[21] === ' ') resName += line[20]
  let chain = (line[21] ?? ' ').trim()
  let resSeq = num(line.slice(22, 26))
  let iCode = (line[26] ?? ' ').trim()
  let name = rawName.trim()
  if (!Number.isFinite(x + y + z)) {
    // whitespace-separated: ATOM serial name resName [chain] resSeq x y z ...
    const t = line.trim().split(/\s+/)
    const floats: number[] = []
    let k = 2
    for (; k < t.length && floats.length < 3; k++) {
      if (/^[-+]?\d*\.\d+$/.test(t[k])) floats.push(Number(t[k]))
      else floats.length = 0
    }
    if (floats.length < 3) return null
    ;[x, y, z] = floats
    name = t[2] ?? name
    resName = t[3] ?? resName
    chain = t[4] && /^[A-Za-z]$/.test(t[4]) ? t[4] : chain
    resSeq = Number(t[chain === t[4] ? 5 : 4]) || resSeq
    iCode = ''
  }
  const occupancy = num(line.slice(54, 60))
  const bfactor = num(line.slice(60, 66))
  const atom = newAtom({
    serial: num(line.slice(6, 11)) || parseHybrid36(line.slice(6, 11)) || 0,
    name,
    altLoc: (line[16] ?? ' ').trim(),
    resName,
    chain,
    resSeq: Number.isFinite(resSeq) ? resSeq : 0,
    iCode,
    x,
    y,
    z,
    occupancy,
    bfactor,
    hetero
  })
  if (pdbqt) {
    const rest = line.slice(66).trim().split(/\s+/)
    const charge = Number(rest[0])
    const type = rest[1] ?? ''
    if (Number.isFinite(charge) && rest[0] !== '') atom.partial = charge
    atom.type = type
    atom.element = AD_TYPES[type] ?? (isElement(normalSymbol(type)) ? normalSymbol(type) : inferElement(rawName, resName, hetero))
  } else {
    const el = line.slice(76, 78).trim()
    atom.element = el && /^[A-Za-z]{1,2}$/.test(el) ? normalSymbol(el) : inferElement(rawName, resName, hetero)
    if (!isElement(atom.element)) atom.element = inferElement(rawName, resName, hetero)
    const ch = /^\s*(\d)([+-])\s*$/.exec(line.slice(78, 80)) ?? /^\s*([+-])(\d)\s*$/.exec(line.slice(78, 80))
    if (ch) atom.charge = ch[1] === '+' || ch[1] === '-' ? (ch[1] === '-' ? -1 : 1) * Number(ch[2]) : (ch[2] === '-' ? -1 : 1) * Number(ch[1])
  }
  return atom
}

/** Hybrid-36 serials ("A0000" = 100000) used by some writers above 99,999 atoms. */
function parseHybrid36(s: string): number {
  const t = s.trim()
  if (!/^[A-Za-z][A-Za-z0-9]{4}$/.test(t)) return 0
  const upper = t[0] >= 'A' && t[0] <= 'Z'
  const digits = upper ? '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ' : '0123456789abcdefghijklmnopqrstuvwxyz'
  let v = 0
  for (const c of t) {
    const d = digits.indexOf(c)
    if (d < 0) return 0
    v = v * 36 + d
  }
  return v - 10 * 36 ** 4 + 100000 + (upper ? 0 : 26 * 36 ** 4)
}
