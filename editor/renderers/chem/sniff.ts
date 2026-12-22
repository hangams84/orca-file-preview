/** Recognising chemistry text by content (Orca sends text documents without their suffix): PDB/PDBQT,
 *  Tripos MOL2, MDL molfile / SD file, SMILES lists. Loaded by app.ts for every text document of the robot
 *  family, so it has no imports and stays small. It must never claim URDF/xacro/SDFormat (XML), Unity YAML
 *  or Unreal JSON files. No DOM. */

/** A cheap check that a token is SMILES: only SMILES characters, balanced brackets and parentheses, and
 *  outside brackets only organic-subset element letters. */
export function smilesLike(token: string): boolean {
  if (!token || token.length > 4000) return false
  if (!/^[A-Za-z0-9@+\-[\]()=#$%/\\.:*~]+$/.test(token)) return false
  let depth = 0
  let bracket = false
  for (const c of token) {
    if (c === '[') {
      if (bracket) return false
      bracket = true
    } else if (c === ']') {
      if (!bracket) return false
      bracket = false
    } else if (c === '(' && !bracket) depth++
    else if (c === ')' && !bracket && --depth < 0) return false
  }
  if (bracket || depth) return false
  const outside = token.replace(/\[[^\]]*\]/g, '').replace(/Cl|Br/g, '')
  if (/[AD-EG-HJ-MQ-RT-Z]/.test(outside)) return false
  if (/[ad-mq-rt-z]/.test(outside)) return false
  // a ring bond or branch must follow an atom
  if (/^[0-9%()=#$/\\.:]/.test(token)) return false
  return /[BCNOPSFIbcnops*]|\[/.test(token)
}

const HEADER_WORDS = /^(smiles|canonical_smiles|isomeric_smiles|smi|structure|molecule)$/i

/** Each non-comment line is "SMILES [name…]" (an optional header line first), and the SMILES look chemical:
 *  rings, branches, bonds, aromatic atoms, brackets, or a carbon chain. */
export function smilesText(head: string): boolean {
  const lines = head.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  // the last line of a 64 KB head may be cut: ignore it when there are others
  const sample = lines.slice(0, 80)
  if (lines.length > 80 && head.length >= 65536) sample.pop()
  if (!sample.length) return false
  let chemical = 0
  let n = 0
  for (let i = 0; i < sample.length; i++) {
    const tok = sample[i].split(/[\s,;]/)[0]
    if (i === 0 && HEADER_WORDS.test(tok)) continue
    if (!smilesLike(tok)) return false
    n++
    if (/[\d()=#[\]@/\\]|[cnosp]|C{2,}|^[A-Z][a-z]?[A-Z]/.test(tok)) chemical++
  }
  return chemical > 0 && chemical >= Math.ceil(n * 0.3)
}

/** PDB-style record names in columns 1–6. */
const PDB_RECORDS = /^(HEADER|OBSLTE|TITLE |SPLIT |CAVEAT|COMPND|SOURCE|KEYWDS|EXPDTA|NUMMDL|MDLTYP|AUTHOR|REVDAT|SPRSDE|JRNL  |REMARK|DBREF |DBREF1|DBREF2|SEQADV|SEQRES|MODRES|HET   |HETNAM|HETSYN|FORMUL|HELIX |SHEET |SSBOND|LINK  |CISPEP|SITE  |CRYST1|ORIGX[123]|SCALE[123]|MTRIX[123]|MODEL |ATOM  |ANISOU|TER   |TER$|HETATM|ENDMDL|CONECT|MASTER|END   |END$|ROOT|ENDROOT|BRANCH|ENDBRANCH|TORSDOF|USER  )/

/** An ATOM/HETATM line with coordinates (fixed columns or blank-separated). */
function atomLine(l: string): boolean {
  if (!/^(ATOM {2}|HETATM)/.test(l)) return false
  const fixed = l.slice(30, 54)
  if (/^\s*-?\d+\.\d+\s*-?\d+\.\d+\s*-?\d+\.\d+\s*$/.test(fixed)) return true
  return /\s-?\d+\.\d{2,}\s+-?\d+\.\d{2,}\s+-?\d+\.\d{2,}/.test(l)
}

export function pdbqtText(head: string): boolean {
  if (/^(ROOT|ENDROOT|BRANCH|ENDBRANCH|TORSDOF)\b/m.test(head) || /^REMARK\s+VINA RESULT/m.test(head) || /^REMARK\s+\d+\s+active torsions/m.test(head)) return true
  return /^(ATOM {2}|HETATM).{60,}\s[+-]?\d+\.\d{3}\s+(A|C|N|NA|NS|OA|OS|SA|S|HD|HS|H|P|F|Cl|CL|Br|BR|I|Fe|Zn|Mg|Mn|Ca)\s*$/m.test(head)
}

/** A SMILES bracket atom: isotope, element (or aromatic), chirality, hydrogens, charge, atom class. */
const BRACKET_ATOM = /^\[\d*(?:[A-Z][a-z]?|[cnosp]|se|as|\*)(?:@{1,2}|@(?:TH|AL|SP|TB|OH)\d+)?(?:H\d?)?(?:[+-]{1,2}\d?)?(?::\d+)?\]/

/** Chemistry text formats by content: 'pdb', 'pdbqt', 'mol2', 'mol' (one MDL record), 'sdf' (several, with
 *  `$$$$`), 'smi'. Null when it is none of these. `start` is the head without leading blanks. */
export function chemTextType(start: string, head: string): string | null {
  // MDL: the counts line is line 4 of the first record (a title line may hold anything, even "<…>")
  const lines4 = head.split(/\r?\n/, 6)
  const counts = lines4[3] ?? ''
  const mdlCounts = /^[ \d]{6}.{0,30}V[23]000\s*$/.test(counts) || (/^[ \d]{3}[ \d]{3}([ \d]{3}){0,9}/.test(counts) && /^\s*-?\d+\.\d{4}\s+-?\d+\.\d{4}\s+-?\d+\.\d{4}\s+[A-Z*][a-z]?\b/.test(lines4[4] ?? ''))
  if (mdlCounts && /^M {2}END\s*$/m.test(head)) return /^\$\$\$\$\s*$/m.test(head) ? 'sdf' : 'mol'
  if (mdlCounts && /^.{30,39}V3000\s*$/m.test(counts)) return /^\$\$\$\$\s*$/m.test(head) ? 'sdf' : 'mol'
  // XML (URDF, xacro, SDFormat), JSON (Unreal), YAML (Unity) are never chemistry
  // ("[" also opens JSON/YAML lists: a SMILES may start with a bracket atom such as [NH4+] or [13CH4])
  if (/^[<{]/.test(start) || (start.startsWith('[') && !BRACKET_ATOM.test(start)) || /^%YAML\b|^---(\s|$)/.test(start) || /^fileFormatVersion:/.test(start)) return null
  if (/^@<TRIPOS>(MOLECULE|ATOM)\b/m.test(head)) return 'mol2'
  // PDB/PDBQT: atom lines with coordinates, and most lines are PDB records
  const all = head.split(/\r?\n/)
  if (head.length >= 65536 && all.length > 1) all.pop()
  const ls = all.filter((l) => l.trim()).slice(0, 400)
  // (a damaged file whose coordinates cannot be read still opens as PDB, to say what is wrong with it)
  if (ls.length && (ls.some(atomLine) || /^(HEADER|ATOM  |HETATM|CRYST1|MODEL |COMPND|TITLE )/.test(ls[0]))) {
    const pdbLike = ls.filter((l) => PDB_RECORDS.test(l)).length
    if (pdbLike >= ls.length * 0.8) return pdbqtText(head) ? 'pdbqt' : 'pdb'
  }
  if (/^\$\$\$\$\s*$/m.test(head) && /^M {2}END\s*$/m.test(head)) return 'sdf'
  if (smilesText(head)) return 'smi'
  return null
}
