/** The chemistry preview's data model: every reader (PDB/PDBQT, MOL2, MDL molfile/SD file, SMILES) fills
 *  the same structures, and the views (3D, 2D, tables, info) read only these. No DOM here. */

export type ChemFormat = 'pdb' | 'pdbqt' | 'mol2' | 'mol' | 'sdf' | 'smi'

export interface Atom {
  /** Serial number as written in the file (or 1-based index). */
  serial: number
  /** Atom name (PDB/MOL2), or the element symbol. */
  name: string
  /** Element symbol, normal case (`C`, `Cl`); `?` when unknown (dummy atoms, lone pairs). */
  element: string
  x: number
  y: number
  z: number
  /** Formal charge. */
  charge: number
  /** Partial charge (MOL2, PDBQT, PDB charge column), NaN when not given. */
  partial: number
  /** Mass number when an isotope is given. */
  isotope: number
  /** Unpaired electrons (MDL RAD: 1 singlet → 2, 2 doublet → 1, 3 triplet → 2). */
  radical: number
  /** Hydrogens attached but not written as atoms (implicit or a SMILES/MDL H count); filled by fillHydrogens. */
  hCount: number
  /** SMILES bracket atoms and MDL `hhh`: a fixed H count; implicit H are not added. */
  hFixed: boolean
  aromatic: boolean
  /** Chirality tag as written (`@`, `@@`, MDL parity), kept as information. */
  chiral: string
  // Biomolecule fields (PDB, PDBQT, MOL2 substructures)
  resName: string
  resSeq: number
  iCode: string
  chain: string
  altLoc: string
  occupancy: number
  bfactor: number
  hetero: boolean
  /** Atom type: AutoDock type (PDBQT), Sybyl type (MOL2). */
  type: string
  /** Index of the PDBQT torsion tree branch (0 = ROOT), -1 when none. */
  branch: number
}

export interface Bond {
  a: number
  b: number
  /** 1, 2, 3; 4 = aromatic; 0 = other/unknown (dummy, MOL2 `un`/`nc`). */
  order: number
  /** Bond type label (MOL2 `am`, `ar`, `du`). */
  label?: string
  /** Stereo flag for 2D: 1 wedge, 6 hash, 4 either (MDL V2000 numbering; V3000 CFG mapped to these). */
  stereo?: number
}

export interface SecStruct {
  kind: 'helix' | 'sheet'
  chain: string
  start: number
  startICode: string
  end: number
  endICode: string
}

export interface Branch {
  /** Atom serials of the rotatable bond (BRANCH a b); the ROOT has none. */
  from: number
  to: number
  parent: number
  depth: number
  atoms: number
}

export interface Molecule {
  /** Record / model / molecule name. */
  name: string
  atoms: Atom[]
  bonds: Bond[]
  /** Bonds come from distances (no bond table in the file). */
  perceived: boolean
  /** Coordinates: 0 none (SMILES), 2 flat drawing (MDL 2D), 3 space. */
  dim: 0 | 2 | 3
  /** Data items (SD file `> <NAME>`), MOL2 molecule fields, and similar key/value facts. */
  props: [string, string][]
  /** Model number (PDB MODEL), 0 when the file has none. */
  model: number
  /** Vina/AutoDock result of a docked pose. */
  pose?: { affinity: number; rmsdLb: number; rmsdUb: number; remarks: string[] }
  /** PDBQT torsion tree. */
  branches?: Branch[]
  torsdof?: number
  /** The SMILES or other source text of the record (SMILES line, molfile header comment). */
  source?: string
  /** Problems met while reading this record (shown in Info). */
  warnings: string[]
}

export interface ChemFile {
  format: ChemFormat
  /** Records, models, poses or molecules (at least one). */
  molecules: Molecule[]
  /** How many records the file holds when more were found than read (caps). */
  totalRecords: number
  /** Header facts for the Info view: [label ko, label en, value]. */
  facts: [string, string, string][]
  /** Secondary structure records (PDB). */
  sec: SecStruct[]
  /** SEQRES per chain. */
  seqres: Map<string, string[]>
  /** Notes for the person (caps, recovered damage). */
  notes: [string, string][]
  /** Raw HEADER/TITLE/COMPND/SOURCE text (PDB). */
  header: { title: string; compound: string; source: string; classification: string; date: string; idCode: string; expdta: string; resolution: string; keywds: string }
  /** CRYST1 unit cell. */
  cell?: { a: number; b: number; c: number; alpha: number; beta: number; gamma: number; group: string; z: string }
}

export function newAtom(partial: Partial<Atom> = {}): Atom {
  return {
    serial: 0,
    name: '',
    element: 'C',
    x: 0,
    y: 0,
    z: 0,
    charge: 0,
    partial: NaN,
    isotope: 0,
    radical: 0,
    hCount: 0,
    hFixed: false,
    aromatic: false,
    chiral: '',
    resName: '',
    resSeq: 0,
    iCode: '',
    chain: '',
    altLoc: '',
    occupancy: NaN,
    bfactor: NaN,
    hetero: false,
    type: '',
    branch: -1,
    ...partial
  }
}

export function newMolecule(name = ''): Molecule {
  return { name, atoms: [], bonds: [], perceived: false, dim: 3, props: [], model: 0, warnings: [] }
}

export function newFile(format: ChemFormat): ChemFile {
  return {
    format,
    molecules: [],
    totalRecords: 0,
    facts: [],
    sec: [],
    seqres: new Map(),
    notes: [],
    header: { title: '', compound: '', source: '', classification: '', date: '', idCode: '', expdta: '', resolution: '', keywds: '' }
  }
}

/** A reader's refusal: `code` for the details line, Korean and English text for the person. */
export class ChemError extends Error {
  // fields declared (not constructor parameter properties) so Node can strip the types (tools/chem)
  readonly code: string
  readonly ko: string
  readonly en: string
  constructor(code: string, ko: string, en: string) {
    super(en)
    this.name = 'ChemError'
    this.code = code
    this.ko = ko
    this.en = en
  }
}

/** Amino acids (incl. common variants) and nucleotides: polymer residues, not ligands. */
export const AMINO = new Set('ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL SEC PYL MSE HID HIE HIP HSD HSE HSP CYX ASH GLH LYN ACE NME UNK'.split(' '))
export const NUCLEIC = new Set('A C G U T I DA DC DG DT DU DI RA RC RG RU'.split(' '))
export const WATER = new Set('HOH WAT H2O DOD SOL TIP TIP3 TIP4 SPC'.split(' '))

export function isWater(a: Atom): boolean {
  return WATER.has(a.resName)
}

export function isPolymer(a: Atom): boolean {
  return AMINO.has(a.resName) || NUCLEIC.has(a.resName)
}

/** A residue key for grouping atoms: chain, number, insertion code (and name, for files that reuse numbers). */
export function residueKey(a: Atom): string {
  return `${a.chain}|${a.resSeq}|${a.iCode}|${a.resName}`
}
