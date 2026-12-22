/** Reading a chemistry file: the format from content (then suffix), the reader, and per-record summaries
 *  (name, formula, weight, counts, data items). Files with many records (SD files, SMILES lists) keep
 *  only the summaries and re-read a record when it is shown, so 100k records stay light; the reading
 *  loop yields to the page between slices. Also recognises Microsoft's binary debug database (.pdb).
 *  No DOM. */
import { composition, fillHydrogens, ringCount } from './graph.ts'
import { countSdRecords, looksMdlText, parseMolfile, sdRecords } from './mdl.ts'
import { ChemError, type ChemFile, type ChemFormat, type Molecule, newFile, newMolecule } from './model.ts'
import { parseMol2 } from './mol2.ts'
import { parsePdb } from './pdb.ts'
import { parseSmiles, smilesLines } from './smiles.ts'
import { chemTextType, smilesText } from './sniff.ts'

export const MAX_SD_RECORDS = 50_000
export const MAX_SMILES = 100_000

export interface RecordInfo {
  name: string
  formula: string
  weight: number
  atoms: number
  bonds: number
  heavy: number
  charge: number
  rings: number
  /** Data items (SD file) and other per-record values. */
  props: [string, string][]
  /** Why the record could not be read: [ko, en]. */
  error?: [string, string]
  /** SMILES text of the record. */
  smiles?: string
  /** Vina pose. */
  affinity?: number
  rmsdLb?: number
  rmsdUb?: number
}

export interface Loaded {
  file: ChemFile
  records: RecordInfo[]
  /** The molecule of record `i` (parsed again for lazy formats; cached by the caller). */
  load(i: number): Molecule
}

/** Microsoft's program database (debug symbols), which shares the .pdb suffix. */
export function msPdbInfo(bytes: Uint8Array): { version: string; pageSize: number; pages: number } | null {
  const head = String.fromCharCode(...bytes.subarray(0, 64))
  if (head.startsWith('Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0')) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const pageSize = bytes.byteLength >= 0x24 ? dv.getUint32(0x20, true) : 0
    const pages = bytes.byteLength >= 0x30 ? dv.getUint32(0x28, true) : 0
    return { version: 'MSF 7.00 (PDB 7)', pageSize, pages }
  }
  if (head.startsWith('Microsoft C/C++ program database 2.00\r\n\x1aJG')) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const pageSize = bytes.byteLength >= 0x30 ? dv.getUint32(0x2c, true) : 0
    return { version: 'program database 2.00 (PDB 2)', pageSize, pages: 0 }
  }
  return null
}

/** The chemistry format of a text: content first (sniff.ts), then the suffix. Null when nothing fits. */
export function detectFormat(text: string, fileType: string): ChemFormat | null {
  const head = text.slice(0, 65536)
  const start = head.trimStart()
  const byContent = chemTextType(start, head) as ChemFormat | null
  if (byContent) {
    // an SD file whose first 64 KB hold one record
    if (byContent === 'mol' && /^\$\$\$\$\s*$/m.test(text.slice(0, 4_000_000))) return 'sdf'
    return byContent
  }
  if (start.startsWith('<')) return null
  if (looksMdlText(head)) return /^\$\$\$\$\s*$/m.test(text.slice(0, 4_000_000)) ? 'sdf' : 'mol'
  if (/^@<TRIPOS>/m.test(head)) return 'mol2'
  const ft = fileType.toLowerCase()
  if (ft === 'smi' || ft === 'smiles') return 'smi'
  if (ft === 'pdbqt' || ft === 'pdb' || ft === 'mol2' || ft === 'mol' || ft === 'sdf') return ft
  return null
}

/** Every non-comment line starts with a SMILES (see sniff.ts). */
export function looksSmiles(head: string): boolean {
  return smilesText(head)
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0))

export function summarize(mol: Molecule, implicitH: boolean): RecordInfo {
  const c = composition(mol.atoms, implicitH)
  return {
    name: mol.name,
    formula: c.formula,
    weight: c.weight,
    atoms: mol.atoms.length,
    bonds: mol.bonds.length,
    heavy: c.heavy,
    charge: c.charge,
    rings: ringCount(mol.atoms.length, mol.bonds),
    props: mol.props,
    affinity: mol.pose?.affinity,
    rmsdLb: mol.pose?.rmsdLb,
    rmsdUb: mol.pose?.rmsdUb,
    smiles: mol.source
  }
}

/** Reads the text as `format`. `progress(done, total)` is called between slices; `signal` stops it. */
export async function readChem(text: string, format: ChemFormat, opts: { signal?: AbortSignal; progress?: (done: number, total: number) => void } = {}): Promise<Loaded> {
  if (format === 'pdb' || format === 'pdbqt') {
    const file = parsePdb(text, format === 'pdbqt')
    return eager(file, false)
  }
  if (format === 'mol2') return eager(parseMol2(text), false)
  if (format === 'mol' || format === 'sdf') return readSd(text, format, opts)
  return readSmiles(text, opts)
}

function eager(file: ChemFile, implicitH: boolean): Loaded {
  return { file, records: file.molecules.map((m) => summarize(m, implicitH)), load: (i) => file.molecules[i] }
}

async function readSd(text: string, format: ChemFormat, opts: { signal?: AbortSignal; progress?: (done: number, total: number) => void }): Promise<Loaded> {
  const file = newFile(format)
  const spans: { start: number; end: number }[] = []
  const records: RecordInfo[] = []
  const total = countSdRecords(text)
  let errors = 0
  let firstError: ChemError | null = null
  let last = performance.now()
  for (const span of sdRecords(text)) {
    if (records.length >= MAX_SD_RECORDS) break
    const body = text.slice(span.start, span.end)
    // a record made of blank lines only (trailing newline after the last $$$$) is not a record
    if (!body.trim()) continue
    spans.push(span)
    try {
      const mol = parseMolfile(body, records.length)
      fillHydrogens(mol)
      records.push(summarize(mol, true))
    } catch (e) {
      errors++
      if (!(e instanceof ChemError)) throw e
      firstError ??= e
      records.push({ name: (body.split(/\r?\n/, 1)[0] ?? '').trim() || `Record ${records.length + 1}`, formula: '', weight: NaN, atoms: 0, bonds: 0, heavy: 0, charge: 0, rings: 0, props: [], error: [e.ko, e.en] })
    }
    if (performance.now() - last > 30) {
      opts.progress?.(records.length, total)
      await tick()
      opts.signal?.throwIfAborted?.()
      last = performance.now()
    }
  }
  if (!records.length) throw new ChemError('mdl-empty', 'molfile 레코드가 없습니다. 파일이 비어 있거나 MDL 형식이 아닙니다.', 'There is no molfile record. The file is empty or not in MDL format.')
  if (errors === records.length) throw firstError!
  file.totalRecords = Math.max(total, records.length)
  if (records.length < total) file.notes.push([`레코드가 너무 많아 처음 ${records.length.toLocaleString()}개만 읽었습니다 (전체 ${total.toLocaleString()}개).`, `Too many records: the first ${records.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} were read.`])
  if (errors) file.notes.push([`읽을 수 없는 레코드 ${errors}개가 있습니다 (표에 표시).`, `${errors} records could not be read (marked in the table).`])
  return {
    file,
    records,
    load(i) {
      const r = records[i]
      if (r.error) {
        const m = newMolecule(r.name)
        m.dim = 0
        m.warnings.push(r.error[1])
        return m
      }
      const mol = parseMolfile(text.slice(spans[i].start, spans[i].end), i)
      fillHydrogens(mol)
      return mol
    }
  }
}

async function readSmiles(text: string, opts: { signal?: AbortSignal; progress?: (done: number, total: number) => void }): Promise<Loaded> {
  const file = newFile('smi')
  const { lines, total, header } = smilesLines(text, MAX_SMILES)
  if (!lines.length) throw new ChemError('smiles-empty', 'SMILES가 한 줄도 없습니다. 파일이 비어 있습니다.', 'There is no SMILES line. The file is empty.')
  const records: RecordInfo[] = []
  let errors = 0
  let firstError: ChemError | null = null
  let last = performance.now()
  for (const l of lines) {
    try {
      const mol = parseSmiles(l.smiles)
      mol.name = l.name || `#${records.length + 1}`
      records.push({ ...summarize(mol, true), smiles: l.smiles })
    } catch (e) {
      if (!(e instanceof ChemError)) throw e
      errors++
      firstError ??= e
      records.push({ name: l.name || `#${records.length + 1}`, formula: '', weight: NaN, atoms: 0, bonds: 0, heavy: 0, charge: 0, rings: 0, props: [], smiles: l.smiles, error: [`${l.line}번째 줄 — ${e.ko}`, `line ${l.line} — ${e.en}`] })
    }
    if (performance.now() - last > 30) {
      opts.progress?.(records.length, lines.length)
      await tick()
      opts.signal?.throwIfAborted?.()
      last = performance.now()
    }
  }
  if (errors === records.length) {
    const e = firstError!
    throw new ChemError(e.code, `SMILES를 읽을 수 없습니다: ${records[0].error![0]}`, `The SMILES cannot be read: ${records[0].error![1]}`)
  }
  file.totalRecords = total
  if (header) file.facts.push(['머리줄', 'Header line', header])
  if (lines.length < total) file.notes.push([`줄이 너무 많아 처음 ${lines.length.toLocaleString()}개만 읽었습니다 (전체 ${total.toLocaleString()}개).`, `Too many lines: the first ${lines.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} were read.`])
  if (errors) file.notes.push([`읽을 수 없는 SMILES ${errors}개가 있습니다 (표에 표시).`, `${errors} SMILES could not be read (marked in the table).`])
  return {
    file,
    records,
    load(i) {
      const r = records[i]
      if (r.error) {
        const m = newMolecule(r.name)
        m.dim = 0
        m.source = r.smiles
        m.warnings.push(r.error[1])
        return m
      }
      const mol = parseSmiles(r.smiles!)
      mol.name = r.name
      return mol
    }
  }
}
