// Writes the chemistry fixtures in samples/chem/ (and, with --perf, large files in samples/perf/, git-ignored).
// Everything is synthetic and deterministic: small molecules come from SMILES of common generic drugs (parsed
// and laid out by the plugin's own readers, then embedded in 3D by a small distance-constraint relaxation here),
// the protein is built residue by residue from ideal backbone geometry (NeRF) with designed helices, strands and
// loops, side chains from standard internal coordinates. No organisation or person names anywhere.
//
//   node tools/chem/make-chem-samples.mjs [--perf]
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSmiles } from '../../plugin/editor/renderers/chem/smiles.ts'
import { composition } from '../../plugin/editor/renderers/chem/graph.ts'
import { layout2d } from '../../plugin/editor/renderers/chem/layout2d.ts'
import { element } from '../../plugin/editor/renderers/chem/elements.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = join(ROOT, 'samples', 'chem')
const PERF = join(ROOT, 'samples', 'perf')
mkdirSync(OUT, { recursive: true })

let seed = 20261222
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const write = (name, text) => {
  writeFileSync(join(OUT, name), text)
  console.log(`samples/chem/${name}  ${text.length.toLocaleString()} B`)
}
const f = (v, w, d) => v.toFixed(d).padStart(w)
const pad = (s, w) => String(s).padEnd(w)
const lpad = (s, w) => String(s).padStart(w)

// ---------------------------------------------------------------------------------------------------
// Small molecules

/** Molecule from SMILES with explicit hydrogens (as atoms) and 2D coordinates (bond length 1.45 Å scale). */
function withHydrogens(smiles) {
  const mol = parseSmiles(smiles)
  const n0 = mol.atoms.length
  for (let i = 0; i < n0; i++) {
    const a = mol.atoms[i]
    for (let k = 0; k < a.hCount; k++) {
      const idx = mol.atoms.length
      mol.atoms.push({ ...a, element: 'H', name: 'H', charge: 0, isotope: 0, hCount: 0, hFixed: true, aromatic: false, chiral: '', serial: idx + 1 })
      mol.bonds.push({ a: i, b: idx, order: 1 })
    }
    a.hCount = 0
    a.hFixed = true
  }
  return mol
}

/** 3D coordinates by iterative distance constraints (bonds, angles, planarity of sp2 centres, repulsion). */
function embed(mol) {
  const n = mol.atoms.length
  const l = layout2d(n, mol.bonds)
  const p = []
  for (let i = 0; i < n; i++) p.push([l.x[i] * 1.45, l.y[i] * 1.45, (rand() - 0.5) * 0.8])
  const adj = Array.from({ length: n }, () => [])
  for (const b of mol.bonds) {
    adj[b.a].push([b.b, b.order])
    adj[b.b].push([b.a, b.order])
  }
  const cov = (i) => element(mol.atoms[i].element).covalent
  const cons = []
  const near = new Set()
  const key = (i, j) => (i < j ? i * n + j : j * n + i)
  for (const b of mol.bonds) {
    const k = b.order === 2 ? 0.87 : b.order === 3 ? 0.78 : b.order === 4 ? 0.92 : 1
    const hBond = mol.atoms[b.a].element === 'H' || mol.atoms[b.b].element === 'H'
    cons.push([b.a, b.b, (cov(b.a) + cov(b.b) - (hBond ? 0.0 : 0.04)) * k, 1])
    near.add(key(b.a, b.b))
  }
  // linear: a triple bond or a cumulated centre with two neighbours; trigonal: three neighbours with a double/aromatic bond
  const hyb = adj.map((nb) => (nb.length >= 4 ? 3 : nb.some(([, o]) => o === 3) || (nb.length === 2 && nb.filter(([, o]) => o === 2).length === 2) ? 1 : nb.some(([, o]) => o === 2 || o === 4) ? 2 : 3))
  for (let j = 0; j < n; j++) {
    const nb = adj[j]
    const theta = ((hyb[j] === 1 ? 180 : hyb[j] === 2 ? 120 : 109.5) * Math.PI) / 180
    for (let x = 0; x < nb.length; x++) for (let y = x + 1; y < nb.length; y++) {
      const [a] = nb[x]
      const [c] = nb[y]
      const la = cov(a) + cov(j)
      const lc = cov(c) + cov(j)
      cons.push([a, c, Math.sqrt(la * la + lc * lc - 2 * la * lc * Math.cos(theta)), 0.6])
      near.add(key(a, c))
    }
  }
  const dist = (i, j) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1], p[i][2] - p[j][2])
  const relax = (i, j, target, k) => {
    const d = dist(i, j) || 1e-6
    const s = ((d - target) / d) * 0.5 * k
    for (let q = 0; q < 3; q++) {
      const dq = (p[i][q] - p[j][q]) * s
      p[i][q] -= dq
      p[j][q] += dq
    }
  }
  for (let it = 0; it < 2500; it++) {
    for (const [i, j, t, k] of cons) relax(i, j, t, k)
    // planarity of sp2 centres with three neighbours
    for (let j = 0; j < n; j++) {
      if (hyb[j] !== 2 || adj[j].length !== 3) continue
      const [a, b, c] = adj[j].map(([v]) => p[v])
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
      const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const ln = Math.hypot(...nn) || 1
      const off = ((p[j][0] - a[0]) * nn[0] + (p[j][1] - a[1]) * nn[1] + (p[j][2] - a[2]) * nn[2]) / ln
      for (let q = 0; q < 3; q++) p[j][q] -= (off * nn[q]) / ln * 0.5
    }
    if (it % 5 === 0) {
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (near.has(key(i, j))) continue
        const hh = mol.atoms[i].element === 'H' || mol.atoms[j].element === 'H'
        const min = hh ? 2.1 : 2.75
        if (dist(i, j) < min) relax(i, j, min, 0.5)
      }
    }
  }
  let cx = 0, cy = 0, cz = 0
  for (const q of p) {
    cx += q[0]
    cy += q[1]
    cz += q[2]
  }
  cx /= n
  cy /= n
  cz /= n
  mol.atoms.forEach((a, i) => {
    a.x = p[i][0] - cx
    a.y = p[i][1] - cy
    a.z = p[i][2] - cz
  })
  mol.dim = 3
  return mol
}

/** Atom names like C1, O2, N1, H5 (per element). */
function nameAtoms(mol) {
  const count = new Map()
  for (const a of mol.atoms) {
    const k = (count.get(a.element) ?? 0) + 1
    count.set(a.element, k)
    a.name = `${a.element}${k}`
  }
}

const DRUGS = [
  ['aspirin', 'CC(=O)Oc1ccccc1C(=O)O'],
  ['paracetamol', 'CC(=O)Nc1ccc(O)cc1'],
  ['ibuprofen', 'CC(C)Cc1ccc(cc1)[C@@H](C)C(=O)O'],
  ['caffeine', 'Cn1cnc2c1c(=O)n(C)c(=O)n2C'],
  ['nicotine', 'CN1CCC[C@H]1c1cccnc1'],
  ['metformin', 'CN(C)C(=N)NC(=N)N'],
  ['naproxen', 'COc1ccc2cc([C@H](C)C(=O)O)ccc2c1'],
  ['diazepam', 'CN1C(=O)CN=C(c2ccccc2)c2cc(Cl)ccc21'],
  ['lidocaine', 'CCN(CC)CC(=O)Nc1c(C)cccc1C'],
  ['salbutamol', 'CC(C)(C)NCC(O)c1ccc(O)c(CO)c1'],
  ['warfarin', 'CC(=O)CC(c1ccccc1)c1c(O)c2ccccc2oc1=O'],
  ['fluoxetine', 'CNCCC(Oc1ccc(cc1)C(F)(F)F)c1ccccc1'],
  ['omeprazole', 'COc1ccc2[nH]c(nc2c1)S(=O)Cc1ncc(C)c(OC)c1C'],
  ['metoprolol', 'COCCc1ccc(OCC(O)CNC(C)C)cc1'],
  ['ciprofloxacin', 'OC(=O)c1cn(C2CC2)c2cc(N3CCNCC3)c(F)cc2c1=O'],
  ['atenolol', 'CC(C)NCC(O)COc1ccc(CC(N)=O)cc1'],
  ['theophylline', 'Cn1c2nc[nH]c2c(=O)n(C)c1=O'],
  ['benzocaine', 'CCOC(=O)c1ccc(N)cc1'],
  ['sodium benzoate', '[Na+].[O-]C(=O)c1ccccc1'],
  ['glycine zwitterion', '[NH3+]CC(=O)[O-]'],
  ['carbamazepine', 'NC(=O)N1c2ccccc2C=Cc2ccccc21'],
  ['phenytoin', 'O=C1NC(=O)C(N1)(c1ccccc1)c1ccccc1']
]

// ---------------------------------------------------------------------------------------------------
// MDL writers

function molV2000(mol, { title, comment = 'Generated for File Preview samples (MIT)', dim = '3D' }) {
  const lines = [title, `  FPrev   0101262200${dim}`, comment, `${lpad(mol.atoms.length, 3)}${lpad(mol.bonds.length, 3)}  0  0  0  0  0  0  0  0999 V2000`]
  for (const a of mol.atoms) lines.push(`${f(a.x, 10, 4)}${f(a.y, 10, 4)}${f(a.z, 10, 4)} ${pad(a.element, 3)} 0  0  0  0  0  0  0  0  0  0  0  0`)
  for (const b of mol.bonds) lines.push(`${lpad(b.a + 1, 3)}${lpad(b.b + 1, 3)}${lpad(b.order, 3)}${lpad(b.stereo ?? 0, 3)}`)
  const chg = mol.atoms.map((a, i) => [i + 1, a.charge]).filter(([, c]) => c)
  for (let k = 0; k < chg.length; k += 8) {
    const part = chg.slice(k, k + 8)
    lines.push(`M  CHG${lpad(part.length, 3)}${part.map(([i, c]) => `${lpad(i, 4)}${lpad(c, 4)}`).join('')}`)
  }
  const iso = mol.atoms.map((a, i) => [i + 1, a.isotope]).filter(([, c]) => c)
  if (iso.length) lines.push(`M  ISO${lpad(iso.length, 3)}${iso.map(([i, c]) => `${lpad(i, 4)}${lpad(c, 4)}`).join('')}`)
  const rad = mol.atoms.map((a, i) => [i + 1, a.radical ? 2 : 0]).filter(([, c]) => c)
  if (rad.length) lines.push(`M  RAD${lpad(rad.length, 3)}${rad.map(([i, c]) => `${lpad(i, 4)}${lpad(c, 4)}`).join('')}`)
  lines.push('M  END')
  return lines.join('\n')
}

function molV3000(mol, { title, comment = 'Generated for File Preview samples (MIT)', dim = '2D' }) {
  const L = [title, `  FPrev   0101262200${dim}`, comment, '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${mol.atoms.length} ${mol.bonds.length} 0 0 0`, 'M  V30 BEGIN ATOM']
  mol.atoms.forEach((a, i) => {
    let s = `M  V30 ${i + 1} ${a.element} ${a.x.toFixed(4)} ${a.y.toFixed(4)} ${a.z.toFixed(4)} 0`
    if (a.charge) s += ` CHG=${a.charge}`
    if (a.isotope) s += ` MASS=${a.isotope}`
    if (a.radical) s += ' RAD=2'
    // long lines continue with '-'
    if (s.length > 70) L.push(`${s.slice(0, 70)}-`, `M  V30 ${s.slice(70)}`)
    else L.push(s)
  })
  L.push('M  V30 END ATOM', 'M  V30 BEGIN BOND')
  mol.bonds.forEach((b, i) => L.push(`M  V30 ${i + 1} ${b.order} ${b.a + 1} ${b.b + 1}${b.stereo === 1 ? ' CFG=1' : b.stereo === 6 ? ' CFG=3' : ''}`))
  L.push('M  V30 END BOND', 'M  V30 END CTAB', 'M  END')
  return L.join('\n')
}

/** 2D coordinates in Å-like units from the plugin's layout (no hydrogens). */
function flat(smiles) {
  const mol = parseSmiles(smiles)
  const l = layout2d(mol.atoms.length, mol.bonds)
  mol.atoms.forEach((a, i) => {
    a.x = l.x[i] * 1.5
    a.y = -l.y[i] * 1.5
    a.z = 0
  })
  mol.dim = 2
  return mol
}

// ---------------------------------------------------------------------------------------------------
// SD file (20+ records, data items)

{
  const out = []
  DRUGS.forEach(([name, smi], i) => {
    const mol = i % 4 === 3 ? embed(withHydrogens(smi)) : flat(smi)
    const c = composition(parseSmiles(smi).atoms)
    const hbd = parseSmiles(smi).atoms.filter((a) => (a.element === 'N' || a.element === 'O') && a.hCount > 0).length
    const hba = parseSmiles(smi).atoms.filter((a) => a.element === 'N' || a.element === 'O').length
    const block = molV2000(mol, { title: name, dim: i % 4 === 3 ? '3D' : '2D' })
    const items = [
      ['ID', `FP-${String(i + 1).padStart(4, '0')}`],
      ['NAME', name],
      ['FORMULA', c.formula],
      ['MW', c.weight.toFixed(2)],
      ['HBD', String(hbd)],
      ['HBA', String(hba)],
      ['SMILES', smi],
      ['NOTE', i % 5 === 0 ? 'reference compound\nsecond line of a multi-line value' : 'synthetic sample record']
    ]
    out.push(`${block}\n${items.map(([k, v]) => `>  <${k}>\n${v}\n`).join('\n')}\n$$$$`)
  })
  // a radical record (nitroxide), M  RAD
  const tempo = flat('CC1(C)CCCC(C)(C)N1[O]')
  tempo.atoms[tempo.atoms.length - 1].radical = 1
  out.push(`${molV2000(tempo, { title: 'nitroxide radical', dim: '2D' })}\n>  <ID>\nFP-0099\n\n>  <NAME>\nnitroxide radical\n\n$$$$`)
  write('drugs.sdf', out.join('\n') + '\n')
}

// V2000 molfile: 3D with hydrogens, charges (nitro group) and a 13C label
{
  const mol = embed(withHydrogens('[O-][N+](=O)c1ccc(cc1)[13CH2]O'))
  write('nitrobenzyl-alcohol-v2000.mol', molV2000(mol, { title: '4-nitrobenzyl alcohol (13C)', dim: '3D' }) + '\n')
}
// V3000 molfile: 2D drawing with a wedge, a salt (charges) and an isotope
{
  const mol = flat('[Na+].CC(C)Cc1ccc(cc1)[C@@H](C)C(=O)[O-]')
  // wedge from the stereocentre to its methyl
  const sc = mol.atoms.findIndex((a) => a.chiral)
  const me = mol.bonds.find((b) => (b.a === sc || b.b === sc) && mol.atoms[b.a === sc ? b.b : b.a].element === 'C' && mol.bonds.filter((x) => x.a === (b.a === sc ? b.b : b.a) || x.b === (b.a === sc ? b.b : b.a)).length === 1)
  if (me) {
    if (me.a !== sc) [me.a, me.b] = [me.b, me.a]
    me.stereo = 1
  }
  mol.atoms[1].isotope = 13
  write('ibuprofen-sodium-v3000.mol', molV3000(mol, { title: 'ibuprofen sodium (2D, V3000)', dim: '2D' }) + '\n')
}

// ---------------------------------------------------------------------------------------------------
// SMILES list (header, names, aromatic, charged, stereo, isotopes, CXSMILES)

{
  const lines = ['SMILES Name']
  for (const [name, smi] of DRUGS) lines.push(`${smi} ${name}`)
  lines.push(
    'C/C=C/C(=O)O trans-crotonic acid',
    'N[C@@H](C)C(=O)O L-alanine',
    '[2H]C([2H])([2H])O methanol-d3',
    'C[N+](C)(C)CCO choline',
    'c1ccc2c(c1)[nH]c1ccccc12 carbazole',
    'O=C(O)c1ccccc1O |c:3,5,7| salicylic acid (CXSMILES)',
    'C1CC2CCC1C2 norbornane',
    'OCC1OC(O)C(O)C(O)C1O hexopyranose'
  )
  write('library.smi', lines.join('\n') + '\n')
  write('few.smiles', ['# a short list without a header', 'c1ccccc1 benzene', 'C1CCCCC1\tcyclohexane', 'CCO ethanol', 'O=C=O carbon dioxide'].join('\n') + '\n')
}

// ---------------------------------------------------------------------------------------------------
// MOL2 (three molecules, Sybyl types, charges, substructures)

function sybyl(mol, i) {
  const a = mol.atoms[i]
  const nb = mol.bonds.filter((b) => b.a === i || b.b === i)
  const orders = nb.map((b) => b.order)
  const other = (b) => mol.atoms[b.a === i ? b.b : b.a]
  switch (a.element) {
    case 'C':
      if (a.aromatic || orders.includes(4)) return 'C.ar'
      if (orders.includes(3) || orders.filter((o) => o === 2).length === 2) return 'C.1'
      if (orders.includes(2)) return nb.some((b) => b.order === 2 && other(b).element === 'O') && nb.filter((b) => other(b).element === 'O').length === 2 && nb.some((b) => other(b).charge < 0) ? 'C.2' : 'C.2'
      return 'C.3'
    case 'N':
      if (a.aromatic || orders.includes(4)) return 'N.ar'
      if (a.charge > 0 && nb.length === 4) return 'N.4'
      if (orders.includes(3)) return 'N.1'
      if (orders.includes(2)) return 'N.2'
      if (nb.some((b) => mol.bonds.some((c) => c !== b && (c.a === (b.a === i ? b.b : b.a) || c.b === (b.a === i ? b.b : b.a)) && c.order === 2 && mol.atoms[c.a === (b.a === i ? b.b : b.a) ? c.b : c.a].element === 'O'))) return 'N.am'
      return 'N.3'
    case 'O':
      if (a.charge < 0 || (orders.includes(2) && nb.length === 1 && mol.bonds.some((b) => (b.a === mol.atoms.indexOf(other(nb[0])) || b.b === mol.atoms.indexOf(other(nb[0]))) && mol.atoms[b.a === mol.atoms.indexOf(other(nb[0])) ? b.b : b.a].charge < 0))) return 'O.co2'
      if (orders.includes(2)) return 'O.2'
      return 'O.3'
    case 'S':
      return nb.filter((b) => other(b).element === 'O').length >= 2 ? 'S.O2' : nb.some((b) => other(b).element === 'O') ? 'S.O' : 'S.3'
    default:
      return a.element
  }
}
/** Crude partial charges: electronegativity differences along bonds, neutral overall. */
function charges(mol) {
  const en = { H: 2.2, C: 2.55, N: 3.04, O: 3.44, F: 3.98, S: 2.58, Cl: 3.16, Br: 2.96, P: 2.19, Na: 0.93 }
  const q = mol.atoms.map((a) => a.charge)
  for (const b of mol.bonds) {
    const d = ((en[mol.atoms[b.b].element] ?? 2.5) - (en[mol.atoms[b.a].element] ?? 2.5)) * 0.12
    q[b.a] += d
    q[b.b] -= d
  }
  return q
}
{
  const parts = []
  for (const [name, smi, res] of [['paracetamol', 'CC(=O)Nc1ccc(O)cc1', 'PAR'], ['benzocaine', 'CCOC(=O)c1ccc(N)cc1', 'BZC'], ['glycine zwitterion', '[NH3+]CC(=O)[O-]', 'GLY']]) {
    const mol = embed(withHydrogens(smi))
    nameAtoms(mol)
    const q = charges(mol)
    const types = mol.atoms.map((_, i) => sybyl(mol, i))
    const bondType = (b) => {
      if (b.order === 4) return 'ar'
      const A = types[b.a], B = types[b.b]
      if ((A === 'N.am' && B === 'C.2') || (B === 'N.am' && A === 'C.2')) return 'am'
      return String(b.order)
    }
    const L = ['@<TRIPOS>MOLECULE', name, `${lpad(mol.atoms.length, 5)}${lpad(mol.bonds.length, 6)}${lpad(1, 6)}${lpad(0, 6)}${lpad(0, 6)}`, 'SMALL', 'USER_CHARGES', '', '@<TRIPOS>ATOM']
    mol.atoms.forEach((a, i) => L.push(`${lpad(i + 1, 7)} ${pad(a.name, 8)}${f(a.x, 10, 4)}${f(a.y, 10, 4)}${f(a.z, 10, 4)} ${pad(types[i], 6)}${lpad(1, 5)}  ${pad(`${res}1`, 8)}${f(q[i], 10, 4)}`))
    L.push('@<TRIPOS>BOND')
    mol.bonds.forEach((b, i) => L.push(`${lpad(i + 1, 6)}${lpad(b.a + 1, 6)}${lpad(b.b + 1, 6)} ${bondType(b)}`))
    L.push('@<TRIPOS>SUBSTRUCTURE', `${lpad(1, 6)} ${pad(`${res}1`, 8)}${lpad(1, 6)} RESIDUE           4 A     ${res}     0 ROOT`)
    parts.push(L.join('\n'))
  }
  write('molecules.mol2', `# Generated for File Preview samples (MIT): three molecules\n\n${parts.join('\n\n')}\n`)
}

// ---------------------------------------------------------------------------------------------------
// PDB writers

function atomLine(rec, serial, name, alt, res, chain, seq, icode, x, y, z, occ, b, el, charge = '') {
  // atom names: 4-letter names start in column 13, others in column 14
  const nm = name.length >= 4 || el.length === 2 ? pad(name, 4) : ` ${pad(name, 3)}`
  return `${pad(rec, 6)}${lpad(serial % 100000, 5)} ${nm}${alt || ' '}${lpad(res, 3)} ${chain}${lpad(seq, 4)}${icode || ' '}   ${f(x, 8, 3)}${f(y, 8, 3)}${f(z, 8, 3)}${f(occ, 6, 2)}${f(b, 6, 2)}          ${lpad(el.toUpperCase(), 2)}${charge}`
}
function conect(mol, serialOf) {
  const out = []
  const nb = new Map()
  for (const b of mol.bonds) {
    for (const [x, y] of [[b.a, b.b], [b.b, b.a]]) {
      const list = nb.get(x) ?? []
      for (let k = 0; k < (b.order === 2 ? 2 : 1); k++) list.push(y)
      nb.set(x, list)
    }
  }
  for (const [x, list] of [...nb].sort((p, q) => p[0] - q[0])) {
    for (let k = 0; k < list.length; k += 4) out.push(`CONECT${lpad(serialOf(x), 5)}${list.slice(k, k + 4).map((y) => lpad(serialOf(y), 5)).join('')}`)
  }
  return out
}

// small ligand PDB
{
  const mol = embed(withHydrogens('CC(=O)Nc1ccc(O)cc1'))
  nameAtoms(mol)
  const L = ['HEADER    SMALL MOLECULE                          22-DEC-26   0LIG', 'TITLE     PARACETAMOL LIGAND, GENERATED SAMPLE COORDINATES', 'COMPND    MOL_ID: 1; MOLECULE: N-(4-HYDROXYPHENYL)ACETAMIDE', 'REMARK   1 GENERATED FOR FILE PREVIEW SAMPLES (MIT)']
  mol.atoms.forEach((a, i) => L.push(atomLine('HETATM', i + 1, a.name, '', 'LIG', 'A', 1, '', a.x, a.y, a.z, 1, 20 + i * 0.5, a.element)))
  L.push(...conect(mol, (i) => i + 1), 'END')
  write('ligand.pdb', L.join('\n') + '\n')
}

// ---------------------------------------------------------------------------------------------------
// Protein: NeRF backbone, designed secondary structure, side chains

const DEG = Math.PI / 180
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const vmul = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const vnorm = (a) => vmul(a, 1 / (Math.hypot(...a) || 1))
const vdist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
function place(a, b, c, bond, angle, torsion) {
  const bc = vnorm(vsub(c, b))
  const n = vnorm(vcross(vsub(b, a), bc))
  const m = vcross(n, bc)
  const d2 = [-bond * Math.cos(angle * DEG), bond * Math.sin(angle * DEG) * Math.cos(torsion * DEG), bond * Math.sin(angle * DEG) * Math.sin(torsion * DEG)]
  return vadd(c, vadd(vmul(bc, d2[0]), vadd(vmul(m, d2[1]), vmul(n, d2[2]))))
}

// side chains: [name, element, refs (3 atom names), bond, angle, torsion (number or 'chiN' + offset)]
const SIDE = {
  SER: [['OG', 'O', 'N CA CB', 1.417, 110.8, 'chi1']],
  CYS: [['SG', 'S', 'N CA CB', 1.81, 113.8, 'chi1']],
  VAL: [['CG1', 'C', 'N CA CB', 1.527, 110.7, 'chi1'], ['CG2', 'C', 'N CA CB', 1.527, 110.4, 'chi1+120']],
  THR: [['OG1', 'O', 'N CA CB', 1.43, 109.2, 'chi1'], ['CG2', 'C', 'N CA CB', 1.53, 111.1, 'chi1-120']],
  LEU: [['CG', 'C', 'N CA CB', 1.53, 116.1, 'chi1'], ['CD1', 'C', 'CA CB CG', 1.524, 110.3, 'chi2'], ['CD2', 'C', 'CA CB CG', 1.525, 110.6, 'chi2+120']],
  ILE: [['CG1', 'C', 'N CA CB', 1.527, 110.7, 'chi1'], ['CG2', 'C', 'N CA CB', 1.527, 110.4, 'chi1-120'], ['CD1', 'C', 'CA CB CG1', 1.52, 114, 'chi2']],
  ASP: [['CG', 'C', 'N CA CB', 1.52, 113, 'chi1'], ['OD1', 'O', 'CA CB CG', 1.25, 119.2, 'chi2'], ['OD2', 'O', 'CA CB CG', 1.25, 118.2, 'chi2+180']],
  ASN: [['CG', 'C', 'N CA CB', 1.52, 112.6, 'chi1'], ['OD1', 'O', 'CA CB CG', 1.23, 120.8, 'chi2'], ['ND2', 'N', 'CA CB CG', 1.33, 116.5, 'chi2+180']],
  GLU: [['CG', 'C', 'N CA CB', 1.52, 113.8, 'chi1'], ['CD', 'C', 'CA CB CG', 1.52, 113.3, 'chi2'], ['OE1', 'O', 'CB CG CD', 1.25, 119, 'chi3'], ['OE2', 'O', 'CB CG CD', 1.25, 118.1, 'chi3+180']],
  GLN: [['CG', 'C', 'N CA CB', 1.52, 113.8, 'chi1'], ['CD', 'C', 'CA CB CG', 1.52, 112.8, 'chi2'], ['OE1', 'O', 'CB CG CD', 1.23, 120.9, 'chi3'], ['NE2', 'N', 'CB CG CD', 1.33, 116.5, 'chi3+180']],
  LYS: [['CG', 'C', 'N CA CB', 1.52, 113.8, 'chi1'], ['CD', 'C', 'CA CB CG', 1.52, 111.8, 'chi2'], ['CE', 'C', 'CB CG CD', 1.52, 111.7, 'chi3'], ['NZ', 'N', 'CG CD CE', 1.49, 111.9, 'chi4']],
  ARG: [['CG', 'C', 'N CA CB', 1.52, 113.8, 'chi1'], ['CD', 'C', 'CA CB CG', 1.52, 111.8, 'chi2'], ['NE', 'N', 'CB CG CD', 1.46, 112, 'chi3'], ['CZ', 'C', 'CG CD NE', 1.33, 124.5, 180], ['NH1', 'N', 'CD NE CZ', 1.33, 120.3, 0], ['NH2', 'N', 'CD NE CZ', 1.33, 119.6, 180]],
  PHE: [['CG', 'C', 'N CA CB', 1.5, 113.9, 'chi1'], ['CD1', 'C', 'CA CB CG', 1.39, 120, 'chi2'], ['CD2', 'C', 'CA CB CG', 1.39, 120, 'chi2+180'], ['CE1', 'C', 'CB CG CD1', 1.39, 120, 180], ['CE2', 'C', 'CB CG CD2', 1.39, 120, 180], ['CZ', 'C', 'CG CD1 CE1', 1.39, 120, 0]],
  TYR: [['CG', 'C', 'N CA CB', 1.51, 113.8, 'chi1'], ['CD1', 'C', 'CA CB CG', 1.39, 120.9, 'chi2'], ['CD2', 'C', 'CA CB CG', 1.39, 120.8, 'chi2+180'], ['CE1', 'C', 'CB CG CD1', 1.39, 121.2, 180], ['CE2', 'C', 'CB CG CD2', 1.39, 121.2, 180], ['CZ', 'C', 'CG CD1 CE1', 1.39, 119.6, 0], ['OH', 'O', 'CD1 CE1 CZ', 1.36, 119.9, 180]],
  HIS: [['CG', 'C', 'N CA CB', 1.5, 113.7, 'chi1'], ['ND1', 'N', 'CA CB CG', 1.38, 122.9, 'chi2'], ['CD2', 'C', 'CA CB CG', 1.36, 130.6, 'chi2+180'], ['CE1', 'C', 'CB CG ND1', 1.32, 108.5, 180], ['NE2', 'N', 'CB CG CD2', 1.37, 108.5, 180]],
  MET: [['CG', 'C', 'N CA CB', 1.52, 113.7, 'chi1'], ['SD', 'S', 'CA CB CG', 1.81, 112.7, 'chi2'], ['CE', 'C', 'CB CG SD', 1.79, 100.6, 'chi3']],
  PRO: [['CG', 'C', 'N CA CB', 1.49, 104.2, 29.6], ['CD', 'C', 'CA CB CG', 1.5, 105, -34.8]]
}
const ROTAMERS = [[-65, 180, 180, 180], [180, 180, 180, 180], [-65, 65, 180, 180], [60, 180, 180, 180], [180, 65, 180, 180], [-65, -65, 180, 180], [180, -65, -65, 180]]

const SS_PHIPSI = { H: [-57, -47], E: [-120, 132], T1: [60, 30], T2: [90, 0] }
const LOOP_SET = [[-65, 145], [-120, 130], [-63, -42], [-90, 0], [-75, 155]]
const POOL = { H: 'AELKAELKRLAEELLKQAEALK', E: 'VKVTVYVEIRVTFTV', L: 'GDNGSPDGSNG', T: 'NG' }

/** Design: [kind, length]; kind H helix, E strand, T two-residue turn (I'), L searched loop. */
const DESIGN = [['L', 3], ['H', 16], ['L', 4], ['H', 16], ['L', 4], ['E', 7], ['L', 2], ['E', 7], ['L', 2], ['E', 7], ['L', 2], ['E', 7], ['L', 4], ['H', 18], ['L', 4], ['H', 15], ['L', 4], ['E', 6], ['L', 2], ['E', 6], ['L', 4], ['H', 14], ['L', 2]]

function buildBackbone(torsions, startFrame) {
  // residue 0 starts from a fixed frame
  const res = []
  let N = startFrame?.N ?? [0, 0, 0]
  let CA = startFrame?.CA ?? [1.458, 0, 0]
  let C = startFrame?.C ?? place([0, 1, 0], N, CA, 1.525, 111.2, -60)
  for (let i = 0; i < torsions.length; i++) {
    if (i > 0) {
      const [, psiPrev] = torsions[i - 1]
      const nN = place(N, CA, C, 1.329, 116.2, psiPrev)
      const nCA = place(CA, C, nN, 1.458, 121.7, 180)
      const nC = place(C, nN, nCA, 1.525, 111.2, torsions[i][0])
      N = nN
      CA = nCA
      C = nC
    }
    res.push({ N, CA, C })
  }
  return res
}

function buildProtein() {
  // sequence and torsions grow segment by segment; loops are searched for a compact, clash-free fold
  const residues = [] // { name, ss, phi, psi }
  let poolIdx = { H: 0, E: 0, L: 0, T: 0 }
  const nextRes = (k) => {
    const p = POOL[k === 'T' ? 'T' : k]
    const r = p[poolIdx[k] % p.length]
    poolIdx[k]++
    return r
  }
  const one = { A: 'ALA', E: 'GLU', L: 'LEU', K: 'LYS', R: 'ARG', Q: 'GLN', V: 'VAL', T: 'THR', Y: 'TYR', I: 'ILE', F: 'PHE', G: 'GLY', D: 'ASP', N: 'ASN', S: 'SER', P: 'PRO', M: 'MET', H: 'HIS', C: 'CYS' }
  const segs = []
  for (const [kind, len] of DESIGN) {
    const seg = []
    for (let i = 0; i < len; i++) {
      const code = kind === 'T' ? (i === 0 ? 'N' : 'G') : nextRes(kind)
      seg.push({ name: one[code], ss: kind === 'H' ? 'H' : kind === 'E' ? 'E' : 'L', phi: 0, psi: 0, kind, i })
    }
    segs.push(seg)
  }
  const tors = (r) => (r.kind === 'H' ? SS_PHIPSI.H : r.kind === 'E' ? SS_PHIPSI.E : r.kind === 'T' ? (r.i === 0 ? SS_PHIPSI.T1 : SS_PHIPSI.T2) : [r.phi, r.psi])
  // search loops one by one: each loop followed by the next non-loop segments up to the next loop
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s]
    if (seg[0].kind !== 'L') {
      residues.push(...seg)
      continue
    }
    // the block that this loop positions: following segments until the next loop
    const block = []
    for (let t = s + 1; t < segs.length && segs[t][0].kind !== 'L'; t++) block.push(...segs[t])
    let best = null
    for (let trial = 0; trial < (residues.length ? 8000 : 1) && !(best && best.clash === 0 && trial >= 600); trial++) {
      for (const r of seg) {
        const [phi, psi] = r.name === 'GLY' && rand() < 0.3 ? [80, 10] : LOOP_SET[Math.floor(rand() * LOOP_SET.length)]
        r.phi = phi + (rand() - 0.5) * 20
        r.psi = psi + (rand() - 0.5) * 20
      }
      const all = [...residues, ...seg, ...block]
      const bb = buildBackbone(all.map(tors))
      const old = residues.length
      const cas = bb.map((x) => x.CA)
      // clashes are a penalty (the least clashing fold wins when none is free): Cα 4.3 Å, backbone and CB 3 Å
      let clash = 0
      const pts = bb.map((x) => [x.N, x.CA, x.C, place(x.N, x.C, x.CA, 1.53, 110.1, 122.7)])
      for (let i = old; i < cas.length; i++) for (let j = 0; j < i - 1; j++) {
        const dca = vdist(cas[i], cas[j])
        if (dca > 9) continue
        if (j < i - 2 && dca < 4.3) clash += 4.3 - dca
        for (const p of pts[i]) for (const q of pts[j]) {
          const d = vdist(p, q)
          if (d < 3.0) clash += 3.0 - d
        }
      }
      if (best && clash * 100 > best.score + 1000) continue
      let cx = [0, 0, 0]
      for (let i = 0; i < old; i++) cx = vadd(cx, cas[i])
      cx = old ? vmul(cx, 1 / old) : cx
      let score = 0
      let contacts = 0
      for (let i = old; i < cas.length; i++) {
        score += vdist(cas[i], cx)
        for (let j = 0; j < old; j++) if (vdist(cas[i], cas[j]) < 8) contacts++
      }
      score = score / (cas.length - old) - contacts * 0.02 + clash * 100
      if (!best || score < best.score) best = { score, clash, t: seg.map((r) => [r.phi, r.psi]) }
    }
    if (best) seg.forEach((r, k) => ([r.phi, r.psi] = best.t[k]))
    residues.push(...seg)
  }
  return residues
}

function fullAtoms(residues) {
  const bb = buildBackbone(residues.map((r) => (r.kind === 'H' ? SS_PHIPSI.H : r.kind === 'E' ? SS_PHIPSI.E : r.kind === 'T' ? (r.i === 0 ? SS_PHIPSI.T1 : SS_PHIPSI.T2) : [r.phi, r.psi])))
  const atoms = [] // { res index, name, el, p }
  const out = residues.map(() => [])
  bb.forEach((b, i) => {
    const next = bb[i + 1]
    const O = next ? place(next.N, b.CA, b.C, 1.231, 120.5, 180) : place(b.N, b.CA, b.C, 1.231, 120.5, 0)
    out[i].push({ name: 'N', el: 'N', p: b.N }, { name: 'CA', el: 'C', p: b.CA }, { name: 'C', el: 'C', p: b.C }, { name: 'O', el: 'O', p: O })
    if (!next) out[i].push({ name: 'OXT', el: 'O', p: place(b.N, b.CA, b.C, 1.25, 117, 180) })
  })
  for (const list of out) for (const a of list) atoms.push(a)
  // side chains with rotamer search
  const all = () => out.flat()
  residues.forEach((r, i) => {
    if (r.name === 'GLY') return
    const b = bb[i]
    const CB = place(b.N, b.C, b.CA, 1.53, 110.1, 122.7)
    const spec = SIDE[r.name] ?? []
    let bestSet = null
    let bestScore = Infinity
    for (const rot of ROTAMERS) {
      const pos = { N: b.N, CA: b.CA, C: b.C, CB }
      const set = [{ name: 'CB', el: 'C', p: CB }]
      for (const [name, el, refs, len, ang, tor] of spec) {
        const [r1, r2, r3] = refs.split(' ')
        let t = tor
        if (typeof tor === 'string') {
          const m = /^chi(\d)([+-]\d+)?$/.exec(tor)
          t = rot[Number(m[1]) - 1] + Number(m[2] ?? 0)
        }
        const p = place(pos[r1], pos[r2], pos[r3], len, ang, t)
        pos[name] = p
        set.push({ name, el, p })
      }
      // clash score against every other residue's atoms
      let score = 0
      set.forEach((a, k) => {
        if (k >= 2) for (const o of out[i]) if (['N', 'C', 'O'].includes(o.name)) {
          const d = vdist(a.p, o.p)
          if (d < 2.9) score += (2.9 - d) * 3
        }
      })
      for (const a of set) for (let j = 0; j < out.length; j++) {
        if (j === i) continue
        for (const o of out[j]) {
          const d = vdist(a.p, o.p)
          if (d < 3.2) score += 3.2 - d
        }
      }
      if (score < bestScore) {
        bestScore = score
        bestSet = set
      }
      if (score === 0) break
    }
    out[i].push(...bestSet)
  })
  void all
  return out
}

function proteinPdb({ withLigand = true, perfCopies = 0 } = {}) {
  seed = 777
  const residues = buildProtein()
  const chainA = fullAtoms(residues)
  // chain B: chain A turned 180° about the y axis and moved beside it until nothing clashes
  const flatA = chainA.flat()
  let cx = [0, 0, 0]
  for (const a of flatA) cx = vadd(cx, a.p)
  cx = vmul(cx, 1 / flatA.length)
  const centred = chainA.map((list) => list.map((a) => ({ ...a, p: vsub(a.p, cx) })))
  const turnB = (p, dx) => [-p[0] + dx, p[1], -p[2] + 3]
  let dx = 20
  for (; dx < 80; dx += 1) {
    let ok = true
    const bs = centred.flat().map((a) => turnB(a.p, dx))
    for (const a of centred.flat()) {
      for (const p of bs) if (vdist(a.p, p) < 4.0) {
        ok = false
        break
      }
      if (!ok) break
    }
    if (ok) break
  }
  const chainB = centred.map((list) => list.map((a) => ({ ...a, p: turnB(a.p, dx) })))
  // chain C: a helical peptide above the dimer
  seed = 4242
  const pepRes = 'SPEELLKKAEELLKRG'.split('').map((c, i) => ({ name: { S: 'SER', P: 'PRO', E: 'GLU', L: 'LEU', K: 'LYS', A: 'ALA', R: 'ARG', G: 'GLY' }[c], kind: i < 2 || i > 13 ? 'L' : 'H', ss: 'H', phi: -70, psi: 145, i }))
  const pep = fullAtoms(pepRes)
  let px = [0, 0, 0]
  const flatPep = pep.flat()
  for (const a of flatPep) px = vadd(px, a.p)
  px = vmul(px, 1 / flatPep.length)
  const occupied = [...centred.flat(), ...chainB.flat()].map((a) => a.p)
  let maxY = -Infinity
  for (const p of occupied) maxY = Math.max(maxY, p[1])
  const chainC = pep.map((list) => list.map((a) => ({ ...a, p: vadd(vsub(a.p, px), [dx / 2, maxY + 9, 0]) })))
  const chains = [['A', centred, residues], ['B', chainB, residues], ['C', chainC, pepRes]]
  const occ = [...occupied, ...chainC.flat().map((a) => a.p)]
  // ligand near chain A's surface, zinc ion, waters
  const lig = embed(withHydrogens('O=C(Nc1ccc(cc1)S(=O)(=O)N)c1cccnc1'))
  nameAtoms(lig)
  let ligPos = null
  if (withLigand) {
    for (let trial = 0; trial < 4000 && !ligPos; trial++) {
      const dir = vnorm([rand() - 0.5, rand() - 0.5, rand() - 0.5])
      const at = vmul(dir, 10 + rand() * 14)
      const pts = lig.atoms.map((a) => vadd([a.x, a.y, a.z], at))
      let min = Infinity
      let contacts = 0
      for (const p of pts) for (const o of occ) {
        const d = vdist(p, o)
        if (d < min) min = d
        if (d < 4.5) contacts++
      }
      if (min > 3.1 && contacts > 25) ligPos = pts
    }
  }
  let zn = null
  for (let trial = 0; trial < 4000 && !zn; trial++) {
    const p = vmul(vnorm([rand() - 0.5, rand() - 0.5, rand() - 0.5]), 8 + rand() * 18)
    let min = Infinity
    for (const o of [...occ, ...(ligPos ?? [])]) min = Math.min(min, vdist(p, o))
    if (min > 2.6 && min < 3.2) zn = p
  }
  const waters = []
  const polar = [...centred.flat(), ...chainB.flat()].filter((a) => a.el === 'O' || a.el === 'N')
  for (let trial = 0; trial < 20000 && waters.length < 140; trial++) {
    const a = polar[Math.floor(rand() * polar.length)]
    const p = vadd(a.p, vmul(vnorm([rand() - 0.5, rand() - 0.5, rand() - 0.5]), 2.8 + rand() * 0.3))
    let ok = true
    for (const o of occ) if (vdist(p, o) < 2.6) {
      ok = false
      break
    }
    if (ok && ligPos) for (const o of ligPos) if (vdist(p, o) < 2.8) ok = false
    if (ok) for (const w of waters) if (vdist(p, w) < 2.8) ok = false
    if (ok && zn && vdist(p, zn) < 2.4) ok = false
    if (ok) waters.push(p)
  }

  // records
  const L = []
  L.push('HEADER    DE NOVO PROTEIN                         22-DEC-26   0SYN')
  L.push('TITLE     SYNTHETIC HOMODIMER WITH A HELICAL PEPTIDE, A LIGAND AND A ZINC ION')
  L.push('TITLE    2 (GENERATED SAMPLE FOR FILE PREVIEW, NOT AN EXPERIMENTAL STRUCTURE)')
  L.push('COMPND    MOL_ID: 1;', 'COMPND   2 MOLECULE: DESIGNED ALPHA/BETA DOMAIN;', 'COMPND   3 CHAIN: A, B;', 'COMPND   4 ENGINEERED: YES;', 'COMPND   5 MOL_ID: 2;', 'COMPND   6 MOLECULE: HELICAL PEPTIDE;', 'COMPND   7 CHAIN: C')
  L.push('SOURCE    MOL_ID: 1;', 'SOURCE   2 SYNTHETIC: YES;', 'SOURCE   3 ORGANISM_TAXID: 32630')
  L.push('KEYWDS    DE NOVO DESIGN, SAMPLE, ALPHA/BETA')
  L.push('EXPDTA    THEORETICAL MODEL')
  L.push('REMARK   2 RESOLUTION. NOT APPLICABLE.')
  L.push('REMARK 220 COORDINATES BUILT FROM IDEAL GEOMETRY BY tools/chem/make-chem-samples.mjs')
  // residue numbering: chain A/B 1.., with an insertion code 52A
  const numbering = (n) => {
    const out = []
    let k = 1
    for (let i = 0; i < n; i++) {
      if (k === 53 && !out.some((x) => x.i === 'A')) {
        out.push({ seq: 52, i: 'A' })
        continue
      }
      out.push({ seq: k++, i: '' })
    }
    return out
  }
  const numsAB = numbering(residues.length)
  const numsC = pepRes.map((_, i) => ({ seq: i + 1, i: '' }))
  for (const [ch, , res] of chains) {
    const names = res.map((r) => r.name)
    for (let k = 0; k < names.length; k += 13) L.push(`SEQRES ${lpad(Math.floor(k / 13) + 1, 3)} ${ch} ${lpad(names.length, 4)}  ${names.slice(k, k + 13).join(' ')}`)
  }
  // HELIX / SHEET from the design
  let hNo = 0
  let sNo = 0
  for (const [ch, , res] of chains) {
    const nums = ch === 'C' ? numsC : numsAB
    let i = 0
    while (i < res.length) {
      const kind = res[i].kind
      let j = i
      while (j + 1 < res.length && res[j + 1].kind === kind) j++
      if (kind === 'H' && j - i >= 3) {
        hNo++
        L.push(`HELIX  ${lpad(hNo, 3)} ${lpad(hNo, 3)} ${res[i].name} ${ch} ${lpad(nums[i].seq, 4)}${nums[i].i || ' '} ${res[j].name} ${ch} ${lpad(nums[j].seq, 4)}${nums[j].i || ' '} 1${lpad(j - i + 1, 36)}`)
      }
      if (kind === 'E') {
        sNo++
        L.push(`SHEET  ${lpad(sNo, 3)} ${ch}S1${lpad(6, 2)} ${res[i].name} ${ch}${lpad(nums[i].seq, 4)}${nums[i].i || ' '} ${res[j].name} ${ch}${lpad(nums[j].seq, 4)}${nums[j].i || ' '} ${sNo % 2 ? ' 0' : '-1'}`)
      }
      i = j + 1
    }
  }
  L.push('CRYST1  120.000  120.000  120.000  90.00  90.00  90.00 P 1           1')
  let serial = 0
  const atomRows = []
  const centre = [0, 0, 0]
  for (const [ch, list, res] of chains) {
    const nums = ch === 'C' ? numsC : numsAB
    list.forEach((atoms, i) => {
      for (const a of atoms) {
        const d = vdist(a.p, centre)
        const b = Math.min(80, 12 + d * 1.1 + (a.name.length > 1 && !['CA', 'C', 'N', 'O'].includes(a.name) ? 6 : 0))
        // one serine of chain A gets two side-chain locations
        if (ch === 'A' && res[i].name === 'SER' && i === 4 && a.name === 'OG') {
          atomRows.push(atomLine('ATOM', ++serial, a.name, 'A', res[i].name, ch, nums[i].seq, nums[i].i, a.p[0], a.p[1], a.p[2], 0.6, b, a.el))
          const alt = vadd(a.p, [0.9, -0.6, 0.5])
          atomRows.push(atomLine('ATOM', ++serial, a.name, 'B', res[i].name, ch, nums[i].seq, nums[i].i, alt[0], alt[1], alt[2], 0.4, b, a.el))
          continue
        }
        atomRows.push(atomLine('ATOM', ++serial, a.name, '', res[i].name, ch, nums[i].seq, nums[i].i, a.p[0], a.p[1], a.p[2], 1, b, a.el))
      }
    })
    atomRows.push(`TER   ${lpad(++serial, 5)}      ${res[res.length - 1].name} ${ch}${lpad(nums[res.length - 1].seq, 4)}`)
  }
  L.push(...atomRows)
  const ligStart = serial + 1
  if (ligPos) lig.atoms.forEach((a, k) => L.push(atomLine('HETATM', ++serial, a.name, '', 'LIG', 'A', 301, '', ligPos[k][0], ligPos[k][1], ligPos[k][2], 1, 25, a.element)))
  if (zn) L.push(atomLine('HETATM', ++serial, 'ZN', '', 'ZN', 'A', 302, '', zn[0], zn[1], zn[2], 1, 30, 'Zn', '2+'))
  waters.forEach((w, k) => L.push(atomLine('HETATM', ++serial, 'O', '', 'HOH', k % 2 ? 'B' : 'A', 401 + k, '', w[0], w[1], w[2], 1, 35, 'O')))
  if (ligPos) L.push(...conect(lig, (i) => ligStart + i))
  L.push('END')
  const text = L.join('\n') + '\n'
  if (!perfCopies) return { text, atoms: serial }
  // perf: tile the polymer chains (no ligands, no CONECT) to reach the requested copies
  const chainIds = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const rows = atomRows.filter((r) => r.startsWith('ATOM'))
  const P = ['HEADER    DE NOVO PROTEIN                         22-DEC-26   0BIG', `TITLE     ${perfCopies} TILED COPIES OF THE SYNTHETIC SAMPLE (PERFORMANCE TEST)`]
  let s = 0
  const side = Math.ceil(Math.cbrt(perfCopies))
  for (let c = 0; c < perfCopies; c++) {
    const off = [(c % side) * 90, (Math.floor(c / side) % side) * 90, Math.floor(c / side / side) * 90]
    for (const r of rows) {
      const ch = r[21]
      const k = ch === 'A' ? 0 : ch === 'B' ? 1 : 2
      const id = chainIds[(c * 3 + k) % chainIds.length]
      const x = Number(r.slice(30, 38)) + off[0]
      const y = Number(r.slice(38, 46)) + off[1]
      const z = Number(r.slice(46, 54)) + off[2]
      s++
      P.push(`${r.slice(0, 6)}${lpad(s % 100000, 5)}${r.slice(11, 21)}${id}${r.slice(22, 30)}${f(x, 8, 3)}${f(y, 8, 3)}${f(z, 8, 3)}${r.slice(54)}`)
    }
  }
  P.push('END')
  return { text: P.join('\n') + '\n', atoms: s }
}

{
  const { text, atoms } = proteinPdb()
  write('protein.pdb', text)
  console.log(`  protein atoms: ${atoms}`)
}

// multi-model peptide (NMR-like ensemble)
{
  seed = 99
  const base = 'GSHMKELLEKLAKEAG'.split('').map((c, i) => ({ name: { G: 'GLY', S: 'SER', H: 'HIS', M: 'MET', K: 'LYS', E: 'GLU', L: 'LEU', A: 'ALA' }[c], kind: i > 2 && i < 14 ? 'H' : 'L', phi: -70, psi: 140, i }))
  const L = ['HEADER    PEPTIDE                                 22-DEC-26   0NMR', 'TITLE     SYNTHETIC HELICAL PEPTIDE, ENSEMBLE OF 6 MODELS (GENERATED SAMPLE)', 'EXPDTA    SOLUTION NMR (SIMULATED)', 'REMARK   1 GENERATED FOR FILE PREVIEW SAMPLES (MIT)']
  for (let m = 1; m <= 6; m++) {
    const res = base.map((r) => ({ ...r, phi: r.kind === 'L' ? -70 + (rand() - 0.5) * 60 : -57 + (rand() - 0.5) * 12, psi: r.kind === 'L' ? 140 + (rand() - 0.5) * 60 : -47 + (rand() - 0.5) * 12, kind: 'L' }))
    const atoms = fullAtoms(res)
    L.push(`MODEL     ${lpad(m, 4)}`)
    let s = 0
    atoms.forEach((list, i) => list.forEach((a) => L.push(atomLine('ATOM', ++s, a.name, '', res[i].name, 'A', i + 1, '', a.p[0], a.p[1], a.p[2], 1, 0, a.el))))
    L.push(`TER   ${lpad(++s, 5)}      ${res[res.length - 1].name} A${lpad(res.length, 4)}`, 'ENDMDL')
  }
  L.push('END')
  write('peptide-models.pdb', L.join('\n') + '\n')
}

// ---------------------------------------------------------------------------------------------------
// PDBQT: ligand with torsion tree, and a Vina result with poses

function adType(mol, i) {
  const a = mol.atoms[i]
  const nb = mol.bonds.filter((b) => b.a === i || b.b === i).map((b) => mol.atoms[b.a === i ? b.b : b.a])
  if (a.element === 'C') return a.aromatic || mol.bonds.some((b) => (b.a === i || b.b === i) && b.order === 4) ? 'A' : 'C'
  if (a.element === 'O') return 'OA'
  if (a.element === 'N') return nb.some((x) => x.element === 'H') || a.charge > 0 ? 'N' : 'NA'
  if (a.element === 'S') return 'SA'
  if (a.element === 'H') return 'HD'
  return a.element
}

function pdbqtOf(smiles, name) {
  // united atom: polar hydrogens only
  const full = embed(withHydrogens(smiles))
  const keep = full.atoms.map((a, i) => a.element !== 'H' || full.bonds.some((b) => (b.a === i || b.b === i) && full.atoms[b.a === i ? b.b : b.a].element !== 'C'))
  const map = new Map()
  const atoms = []
  full.atoms.forEach((a, i) => {
    if (keep[i]) {
      map.set(i, atoms.length)
      atoms.push(a)
    }
  })
  const bonds = full.bonds.filter((b) => keep[b.a] && keep[b.b]).map((b) => ({ ...b, a: map.get(b.a), b: map.get(b.b) }))
  const mol = { atoms, bonds }
  nameAtoms(mol)
  const q = charges(mol)
  const qm = q.reduce((s, v) => s + v, 0) / q.length
  // rotatable: single, not in a ring, between atoms with another heavy neighbour, not an amide C–N
  const n = atoms.length
  const adj = Array.from({ length: n }, () => [])
  for (const b of bonds) {
    adj[b.a].push(b.b)
    adj[b.b].push(b.a)
  }
  const inRing = (b) => {
    const seen = new Set([b.a])
    const st = [b.a]
    while (st.length) {
      const u = st.pop()
      for (const v of adj[u]) {
        if (u === b.a && v === b.b) continue
        if (v === b.b) return true
        if (!seen.has(v)) {
          seen.add(v)
          st.push(v)
        }
      }
    }
    return false
  }
  const heavyDeg = (i) => adj[i].filter((j) => atoms[j].element !== 'H').length
  const amide = (b) => {
    const [c, nn] = atoms[b.a].element === 'C' ? [b.a, b.b] : [b.b, b.a]
    return atoms[nn].element === 'N' && atoms[c].element === 'C' && bonds.some((x) => (x.a === c || x.b === c) && x.order === 2 && atoms[x.a === c ? x.b : x.a].element === 'O')
  }
  const rot = bonds.filter((b) => b.order === 1 && heavyDeg(b.a) > 1 && heavyDeg(b.b) > 1 && !inRing(b) && !amide(b))
  const rotKey = new Set(rot.map((b) => `${Math.min(b.a, b.b)},${Math.max(b.a, b.b)}`))
  const isRot = (a, b) => rotKey.has(`${Math.min(a, b)},${Math.max(a, b)}`)
  // rigid fragments
  const frag = new Int32Array(n).fill(-1)
  let nf = 0
  for (let s = 0; s < n; s++) {
    if (frag[s] >= 0) continue
    const st = [s]
    frag[s] = nf
    while (st.length) {
      const u = st.pop()
      for (const v of adj[u]) if (frag[v] < 0 && !isRot(u, v)) {
        frag[v] = nf
        st.push(v)
      }
    }
    nf++
  }
  // root: the largest fragment
  const size = new Array(nf).fill(0)
  for (let i = 0; i < n; i++) size[frag[i]]++
  const root = size.indexOf(Math.max(...size))
  const lines = []
  const torsLines = []
  let serial = 0
  const serialOf = new Int32Array(n)
  const emit = (i) => {
    serialOf[i] = ++serial
    const a = atoms[i]
    lines.push(`${atomLine('ATOM', serial, a.name, '', 'LIG', 'A', 1, '', a.x, a.y, a.z, 0, 0, a.element).slice(0, 66)}    ${f(q[i] - qm, 6, 3)} ${pad(adType(mol, i), 2)}`)
  }
  const emitFrag = (fi) => {
    for (let i = 0; i < n; i++) if (frag[i] === fi) emit(i)
  }
  lines.push('ROOT')
  emitFrag(root)
  lines.push('ENDROOT')
  const visited = new Set([root])
  const walk = (fi) => {
    for (let i = 0; i < n; i++) {
      if (frag[i] !== fi) continue
      for (const j of adj[i]) {
        if (visited.has(frag[j]) || !isRot(i, j)) continue
        visited.add(frag[j])
        const at = lines.length
        lines.push('') // BRANCH placeholder (serials known after emitting)
        emitFrag(frag[j])
        lines[at] = `BRANCH ${lpad(serialOf[i], 3)} ${lpad(serialOf[j], 3)}`
        torsLines.push([serialOf[i], serialOf[j], atoms[i].name, atoms[j].name])
        walk(frag[j])
        lines.push(`ENDBRANCH ${lpad(serialOf[i], 3)} ${lpad(serialOf[j], 3)}`)
      }
    }
  }
  walk(root)
  lines.push(`TORSDOF ${torsLines.length}`)
  const head = [`REMARK  Name = ${name}`, `REMARK  ${torsLines.length} active torsions:`, 'REMARK  status: (\'A\' for Active; \'I\' for Inactive)', ...torsLines.map(([a, b, na, nb], k) => `REMARK  ${lpad(k + 1, 3)}  A    between atoms: ${na}_${a}  and  ${nb}_${b}`)]
  return { head, lines, mol, rot: torsLines.length }
}

{
  const { head, lines } = pdbqtOf('CC(C)Cc1ccc(cc1)C(C)C(=O)O', 'ibuprofen')
  write('ligand.pdbqt', [...head, ...lines].join('\n') + '\n')
}
{
  // Vina output: 9 poses of the same ligand, each moved and turned; affinities ascending
  const { head, lines } = pdbqtOf('O=C(Nc1ccc(cc1)S(=O)(=O)N)c1cccnc1', 'ligand')
  const parse = (l) => [Number(l.slice(30, 38)), Number(l.slice(38, 46)), Number(l.slice(46, 54))]
  const coords = lines.filter((l) => l.startsWith('ATOM')).map(parse)
  const out = []
  let e = -8.6
  let first = null
  for (let m = 1; m <= 9; m++) {
    const ang = m === 1 ? 0 : (rand() - 0.5) * 1.4
    const ax = vnorm([rand() - 0.5, rand() - 0.5, rand() - 0.5])
    const sh = m === 1 ? [0, 0, 0] : [(rand() - 0.5) * 3, (rand() - 0.5) * 3, (rand() - 0.5) * 3]
    const rotp = (p) => {
      // Rodrigues
      const c = Math.cos(ang), s = Math.sin(ang)
      const k = ax
      const kxp = vcross(k, p)
      const kdp = k[0] * p[0] + k[1] * p[1] + k[2] * p[2]
      return vadd(vadd(vadd(vmul(p, c), vmul(kxp, s)), vmul(k, kdp * (1 - c))), sh)
    }
    const moved = coords.map(rotp)
    if (!first) first = moved
    const rmsd = Math.sqrt(moved.reduce((s, p, i) => s + vdist(p, first[i]) ** 2, 0) / moved.length)
    out.push(`MODEL ${m}`, `REMARK VINA RESULT:    ${e.toFixed(1).padStart(5)}  ${f(m === 1 ? 0 : rmsd * 0.7, 9, 3)}  ${f(m === 1 ? 0 : rmsd, 9, 3)}`, ...head.slice(1))
    let k = 0
    for (const l of lines) {
      if (l.startsWith('ATOM')) {
        const p = moved[k++]
        out.push(`${l.slice(0, 30)}${f(p[0], 8, 3)}${f(p[1], 8, 3)}${f(p[2], 8, 3)}${l.slice(54)}`)
      } else out.push(l)
    }
    out.push('ENDMDL')
    e += 0.15 + rand() * 0.3
  }
  write('vina-out.pdbqt', out.join('\n') + '\n')
}

// ---------------------------------------------------------------------------------------------------
// Damaged files, the Microsoft debug database stub

write('broken.pdb', ['HEADER    DAMAGED SAMPLE                          22-DEC-26   0BAD', 'TITLE     COORDINATE COLUMNS OVERWRITTEN ON PURPOSE', 'ATOM      1  N   ALA A   1      ####### ####### #######  1.00 10.00           N', 'ATOM      2  CA  ALA A   1      xx.xxx  yy.yyy  zz.zzz  1.00 10.00           C', 'ATOM      3  C   ALA A   1      ??????? ??????? ???????  1.00 10.00           C', 'END'].join('\n') + '\n')
write('broken.mol2', ['@<TRIPOS>MOLECULE', 'damaged', '  3  2  1  0  0', 'SMALL', 'NO_CHARGES', '', '@<TRIPOS>ATOM', '      1 C1   one   two   three   C.3', '      2 C2   ##    ##    ##      C.3', '@<TRIPOS>BOND', '     1     1     2 1'].join('\n') + '\n')
{
  const page = 1024
  const buf = new Uint8Array(page * 3)
  const sig = 'Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0'
  for (let i = 0; i < sig.length; i++) buf[i] = sig.charCodeAt(i)
  const dv = new DataView(buf.buffer)
  dv.setUint32(0x20, page, true) // block size
  dv.setUint32(0x24, 1, true) // free block map
  dv.setUint32(0x28, 3, true) // number of blocks
  dv.setUint32(0x2c, 0, true) // directory bytes
  writeFileSync(join(OUT, 'debug-symbols.pdb'), buf)
  console.log(`samples/chem/debug-symbols.pdb  ${buf.length} B`)
}

// ---------------------------------------------------------------------------------------------------
// Performance files (git-ignored): a 100k-atom PDB, a 10k-record SD file, a 100k-line SMILES file

if (process.argv.includes('--perf')) {
  mkdirSync(PERF, { recursive: true })
  const big = proteinPdb({ perfCopies: 42 })
  writeFileSync(join(PERF, 'chem-100k-atoms.pdb'), big.text)
  console.log(`samples/perf/chem-100k-atoms.pdb  ${big.atoms.toLocaleString()} atoms, ${big.text.length.toLocaleString()} B`)
  const sd = (await import('node:fs')).readFileSync(join(OUT, 'drugs.sdf'), 'utf8').split(/^\$\$\$\$\n?/m).filter((r) => r.trim())
  const recs = []
  for (let i = 0; i < 10000; i++) {
    const r = sd[i % sd.length]
    recs.push(r.replace(/^[^\n]*/, (n) => `${n} #${i + 1}`))
  }
  writeFileSync(join(PERF, 'chem-10k.sdf'), recs.map((r) => `${r.trimEnd()}\n$$$$\n`).join(''))
  console.log('samples/perf/chem-10k.sdf  10,000 records')
  const smi = []
  for (let i = 0; i < 100000; i++) {
    const [name, s] = DRUGS[i % DRUGS.length]
    smi.push(`${s} ${name}-${i + 1}`)
  }
  writeFileSync(join(PERF, 'chem-100k.smi'), smi.join('\n') + '\n')
  console.log('samples/perf/chem-100k.smi  100,000 lines')
}
