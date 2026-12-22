import { assert, test } from 'orca/testing'
import { composition, fillHydrogens, sssr, adjacency, ringCount } from './graph.ts'
import { layout2d, overlaps } from './layout2d.ts'
import { parseMolfile, countSdRecords } from './mdl.ts'
import { parseMol2 } from './mol2.ts'
import { ChemError } from './model.ts'
import { inferElement, parsePdb } from './pdb.ts'
import { perceiveBonds } from './perceive.ts'
import { detectFormat, msPdbInfo, readChem } from './read.ts'
import { parseSmiles, smilesLines, SmilesError } from './smiles.ts'

const formula = (s: string): string => {
  const m = parseSmiles(s)
  return composition(m.atoms, true).formula
}
const near = (a: number, b: number, eps = 0.02): boolean => Math.abs(a - b) <= eps

const pdbAtom = (serial: number, name: string, res: string, chain: string, seq: number, x: number, y: number, z: number, el: string, opts: { het?: boolean; alt?: string; icode?: string; occ?: number; b?: number; charge?: string } = {}): string =>
  `${(opts.het ? 'HETATM' : 'ATOM').padEnd(6)}${String(serial).padStart(5)} ${name.length < 4 ? ` ${name.padEnd(3)}` : name}${opts.alt ?? ' '}${res.padStart(3)} ${chain}${String(seq).padStart(4)}${opts.icode ?? ' '}   ${x.toFixed(3).padStart(8)}${y.toFixed(3).padStart(8)}${z.toFixed(3).padStart(8)}${(opts.occ ?? 1).toFixed(2).padStart(6)}${(opts.b ?? 10).toFixed(2).padStart(6)}          ${el.padStart(2)}${opts.charge ?? '  '}`

test('SMILES: formulas, implicit hydrogens, aromaticity, charges and isotopes', () => {
  assert.equal(formula('CCO'), 'C2H6O')
  assert.equal(formula('c1ccccc1'), 'C6H6')
  assert.equal(formula('c1ccc2ccccc2c1'), 'C10H8')
  assert.equal(formula('c1cc[nH]c1'), 'C4H5N')
  assert.equal(formula('CC(=O)Oc1ccccc1C(=O)O'), 'C9H8O4')
  assert.equal(formula('CN1C=NC2=C1C(=O)N(C(=O)N2C)C'), 'C8H10N4O2')
  assert.equal(formula('[NH4+].[Cl-]'), 'ClH4N')
  assert.equal(formula('C[N+](C)(C)C'), 'C4H12N')
  assert.equal(composition(parseSmiles('C[N+](C)(C)C').atoms, true).charge, 1)
  assert.equal(formula('[O-]C(=O)C'), 'C2H3O2')
  assert.equal(composition(parseSmiles('[O-]C(=O)C').atoms, true).charge, -1)
  assert.equal(formula('O=S(=O)(O)O'), 'H2O4S')
  assert.equal(formula('C1CC%10CC1CC%10'), 'C7H12')
  assert.equal(formula('C%(12)CC%(12)'), 'C3H6')
  const iso = parseSmiles('[13CH4]')
  assert.equal(iso.atoms[0].isotope, 13)
  assert.ok(near(composition(iso.atoms, true).weight, 17.035, 0.01), 'isotope mass')
  const chiral = parseSmiles('N[C@@H](C)C(=O)O')
  assert.equal(chiral.atoms[1].chiral, '@@')
  assert.equal(parseSmiles('c1ccccc1').bonds.filter((b) => b.order === 4).length, 6)
  assert.ok(near(composition(parseSmiles('CCO').atoms, true).weight, 46.07, 0.02))
})

test('SMILES: errors say where', () => {
  for (const bad of ['C(C', 'C1CC', 'C[Zz]', 'CC)', 'C=', '[C', 'C%1']) {
    let err: unknown = null
    try {
      parseSmiles(bad)
    } catch (e) {
      err = e
    }
    assert.ok(err instanceof SmilesError || err instanceof ChemError, `${bad} throws a friendly error`)
  }
})

test('SMILES files: header line, names, CXSMILES and separators', () => {
  const r = smilesLines('SMILES Name\nCCO ethanol\n# comment\n\nC[C@H](N)C(=O)O |&1:1| alanine\nc1ccccc1\tbenzene ring\n')
  assert.equal(r.total, 3)
  assert.deepEqual(r.lines.map((l) => l.smiles), ['CCO', 'C[C@H](N)C(=O)O', 'c1ccccc1'])
  assert.deepEqual(r.lines.map((l) => l.name), ['ethanol', 'alanine', 'benzene ring'])
  const csv = smilesLines('smiles,id\nCCO,1\nCCN,2\n')
  assert.deepEqual(csv.lines.map((l) => [l.smiles, l.name]), [['CCO', '1'], ['CCN', '2']])
})

test('rings: SSSR of fused, bridged and spiro systems', () => {
  const rings = (s: string): number[] => {
    const m = parseSmiles(s)
    return sssr(m.atoms.length, adjacency(m.atoms.length, m.bonds)).map((r) => r.length).sort()
  }
  assert.deepEqual(rings('c1ccccc1'), [6])
  assert.deepEqual(rings('c1ccc2ccccc2c1'), [6, 6])
  assert.deepEqual(rings('C1CCC2(CC1)CCCC2'), [5, 6])
  assert.deepEqual(rings('C1CC2CCC1C2'), [5, 5])
  assert.deepEqual(rings('C12C3C4C1C5C2C3C45'), [4, 4, 4, 4, 4])
  const m = parseSmiles('CC(C)Cc1ccc(cc1)C(C)C(=O)O')
  assert.equal(ringCount(m.atoms.length, m.bonds), 1)
})

test('2D layout: common drugs and ring systems lay out without overlapping atoms', () => {
  for (const s of [
    'c1ccccc1', 'CC(=O)Oc1ccccc1C(=O)O', 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C', 'CC(C)Cc1ccc(cc1)C(C)C(=O)O',
    'c1ccc2ccccc2c1', 'c1cc2ccc3cccc4ccc(c1)c2c34', 'C1CCC2(CC1)CCCC2',
    'CC12CCC3C(CCC4=CC(=O)CCC34C)C1CCC2O',
    'Cc1ccc(NC(=O)c2ccc(CN3CCN(C)CC3)cc2)cc1Nc1nccc(-c2cccnc2)n1',
    'C1CCCCCCCCCCC1', 'NCC(=O)O', '[Na+].[Cl-]'
  ]) {
    const m = parseSmiles(s)
    const l = layout2d(m.atoms.length, m.bonds)
    assert.equal(overlaps(l, m.atoms.length), 0, s)
    for (const b of m.bonds) {
      const d = Math.hypot(l.x[b.a] - l.x[b.b], l.y[b.a] - l.y[b.b])
      assert.ok(d > 0.6 && d < 1.6, `${s}: bond length ${d.toFixed(2)}`)
    }
  }
})

test('MDL V2000: atoms, bonds, charges, isotopes, stereo, data items and dimension', () => {
  const mol = [
    'nitro',
    '  TestProg  01012000003D',
    'a comment',
    '  4  3  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.4700    0.0000    0.1000 N   0  3  0  0  0  0  0  0  0  0  0  0',
    '    2.1000    1.0500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '    2.1000   -1.0500    0.0000 O   0  5  0  0  0  0  0  0  0  0  0  0',
    '  1  2  1  1',
    '  2  3  2  0',
    '  2  4  1  0',
    'M  ISO  1   1  13',
    'M  END',
    '> <ID>',
    'X-7',
    '',
    '> <NOTE>',
    'two',
    'lines',
    '',
  ].join('\n')
  const m = parseMolfile(mol)
  assert.equal(m.name, 'nitro')
  assert.equal(m.dim, 3)
  assert.equal(m.atoms.length, 4)
  assert.equal(m.bonds.length, 3)
  assert.equal(m.bonds[1].order, 2)
  assert.equal(m.bonds[0].stereo, 1, 'wedge')
  // M ISO resets the atom-block charges? No: only M CHG does. Atom-block charge codes 3 → +1, 5 → −1
  assert.equal(m.atoms[1].charge, 1)
  assert.equal(m.atoms[3].charge, -1)
  assert.equal(m.atoms[0].isotope, 13)
  assert.deepEqual(m.props.filter(([k]) => k === 'ID' || k === 'NOTE'), [['ID', 'X-7'], ['NOTE', 'two\nlines']])
  fillHydrogens(m)
  assert.equal(composition(m.atoms, true).formula, 'CH3NO2')

  const chg = mol.replace('M  ISO  1   1  13', 'M  CHG  1   3  -1')
  const c = parseMolfile(chg)
  assert.equal(c.atoms[1].charge, 0, 'M  CHG replaces atom-block charges')
  assert.equal(c.atoms[2].charge, -1)

  const flat = parseMolfile(mol.replace('01012000003D', '01012000002D').replace(/(\d\.\d{4}) {4}0\.1000/, '$1    0.0000'))
  assert.equal(flat.dim, 2)
})

test('MDL V3000 and SD files', () => {
  const v3 = [
    'acetate',
    '  TestProg  01012000002D',
    '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB',
    'M  V30 COUNTS 4 3 0 0 0',
    'M  V30 BEGIN ATOM',
    'M  V30 1 C 0 0 0 0',
    'M  V30 2 C 1.3 0.75 0 0',
    'M  V30 3 O 2.6 0 0 0 -',
    'M  V30 CHG=-1',
    'M  V30 4 O 1.3 2.25 0 0 MASS=18',
    'M  V30 END ATOM',
    'M  V30 BEGIN BOND',
    'M  V30 1 1 1 2 CFG=1',
    'M  V30 2 1 2 3',
    'M  V30 3 2 2 4',
    'M  V30 END BOND',
    'M  V30 END CTAB',
    'M  END',
  ].join('\n')
  const m = parseMolfile(v3)
  assert.equal(m.atoms.length, 4)
  assert.equal(m.atoms[2].charge, -1, 'continuation line')
  assert.equal(m.atoms[3].isotope, 18)
  assert.equal(m.bonds[0].stereo, 1)
  assert.equal(m.dim, 2)
  fillHydrogens(m)
  assert.equal(composition(m.atoms, true).formula, 'C2H3O2')
  assert.equal(composition(m.atoms, true).charge, -1)
  const sd = `${v3}\n$$$$\n${v3.replace('acetate', 'second')}\n> <K>\nv\n\n$$$$\n`
  assert.equal(countSdRecords(sd), 2)
  assert.equal(detectFormat(sd, ''), 'sdf')
  assert.equal(detectFormat(v3, ''), 'mol')
})

test('SD reading is lazy, and a damaged record is marked instead of failing the file', async () => {
  const good = 'ok\n  x\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n$$$$\n'
  const bad = 'bad\n  x\n\n  9  9  0  0  0  0  0  0  0  0999 V2000\nM  END\n$$$$\n'
  const r = await readChem(good + bad + good, 'sdf')
  assert.equal(r.records.length, 3)
  assert.ok(!r.records[0].error)
  assert.ok(r.records[1].error, 'second record marked')
  assert.equal(r.records[2].formula, 'CH4')
  assert.equal(r.load(2).atoms.length, 1)
  let threw = false
  try {
    await readChem(bad, 'sdf')
  } catch (e) {
    threw = e instanceof ChemError
  }
  assert.ok(threw, 'a file of damaged records only is a friendly error')
})

test('MOL2: Sybyl types, bonds, charges, substructures and several molecules', () => {
  const one = (name: string) => [
    '@<TRIPOS>MOLECULE', name, ' 4 3 1 0 0', 'SMALL', 'USER_CHARGES', '',
    '@<TRIPOS>ATOM',
    '      1 C1          0.0000    0.0000    0.0000 C.2     1  ACT1        0.7000',
    '      2 O1          1.2000    0.7000    0.0000 O.co2   1  ACT1       -0.8000',
    '      3 O2         -1.2000    0.7000    0.0000 O.co2   1  ACT1       -0.8000',
    '      4 CL1         0.0000   -1.7000    0.0000 Cl      1  ACT1       -0.1000',
    '@<TRIPOS>BOND',
    '     1     1     2   ar', '     2     1     3   ar', '     3     1     4    1',
    '@<TRIPOS>SUBSTRUCTURE', '     1 ACT1        1 RESIDUE           4 B     ACT     1 ROOT',
  ].join('\n')
  const f = parseMol2(`${one('first')}\n${one('second')}\n`)
  assert.equal(f.molecules.length, 2)
  const m = f.molecules[0]
  assert.equal(m.name, 'first')
  assert.deepEqual(m.atoms.map((a) => a.element), ['C', 'O', 'O', 'Cl'])
  assert.equal(m.bonds[0].order, 4)
  assert.ok(near(m.atoms[1].partial, -0.8))
  assert.equal(m.atoms[0].resName, 'ACT')
  assert.equal(m.dim, 2)
  let threw = false
  try {
    parseMol2('@<TRIPOS>MOLECULE\nx\n 2 0\n@<TRIPOS>ATOM\n 1 C 0 0\n')
  } catch (e) {
    threw = e instanceof ChemError
  }
  assert.ok(threw, 'broken MOL2 is a friendly error')
})

test('PDB: columns, altLoc, insertion codes, models, CONECT, secondary structure and cell', () => {
  const lines = [
    'HEADER    DE NOVO PROTEIN                         01-JAN-00   0SYN              ',
    'TITLE     SYNTHETIC TEST                                                        ',
    'CRYST1   50.000   60.000   70.000  90.00  90.00 120.00 P 1 21 1      2          ',
    'HELIX    1   1 ALA A    1  ALA A    2  1                                   2    ',
    'SEQRES   1 A    2  ALA ALA                                                      ',
    'MODEL        1',
    pdbAtom(1, 'N', 'ALA', 'A', 1, 0, 0, 0, 'N'),
    pdbAtom(2, 'CA', 'ALA', 'A', 1, 1.46, 0, 0, 'C', { b: 30 }),
    pdbAtom(3, 'C', 'ALA', 'A', 1, 2.0, 1.42, 0, 'C'),
    pdbAtom(4, 'O', 'ALA', 'A', 1, 1.25, 2.4, 0, 'O'),
    pdbAtom(5, 'CB', 'ALA', 'A', 1, 2.0, -0.8, -1.2, 'C', { alt: 'A', occ: 0.6 }),
    pdbAtom(6, 'CB', 'ALA', 'A', 1, 2.0, -0.8, 1.2, 'C', { alt: 'B', occ: 0.4 }),
    pdbAtom(7, 'N', 'ALA', 'A', 1, 3.3, 1.5, 0, 'N', { icode: 'A' }),
    pdbAtom(8, 'ZN', 'ZN', 'A', 301, 8, 8, 8, 'ZN', { het: true, charge: '2+' }),
    pdbAtom(9, 'O', 'HOH', 'A', 401, 12, 12, 12, 'O', { het: true }),
    'ENDMDL',
    'MODEL        2',
    pdbAtom(1, 'N', 'ALA', 'A', 1, 0, 0, 0.5, 'N'),
    pdbAtom(2, 'CA', 'ALA', 'A', 1, 1.46, 0, 0.5, 'C'),
    'ENDMDL',
    'CONECT    2    3',
    'END',
  ]
  const f = parsePdb(lines.join('\n'), false)
  assert.equal(f.molecules.length, 2, 'two models')
  const m = f.molecules[0]
  assert.equal(m.atoms.length, 8, 'altLoc B dropped')
  assert.equal(m.atoms[4].altLoc, 'A')
  assert.ok(near(m.atoms[4].occupancy, 0.6))
  assert.equal(m.atoms[5].iCode, 'A')
  assert.equal(m.atoms[6].element, 'Zn')
  assert.equal(m.atoms[6].charge, 2)
  assert.ok(m.atoms[6].hetero)
  assert.ok(near(m.atoms[1].bfactor, 30))
  assert.equal(f.header.idCode, '0SYN')
  assert.ok(f.cell && near(f.cell.gamma, 120) && f.cell.group === 'P 1 21 1')
  assert.equal(f.sec.length, 1)
  assert.deepEqual(f.seqres.get('A'), ['ALA', 'ALA'])
  const bonded = (a: string, b: string) => m.bonds.some((x) => {
    const n = [m.atoms[x.a].name, m.atoms[x.b].name].sort().join('-')
    return n === [a, b].sort().join('-')
  })
  assert.ok(bonded('N', 'CA') && bonded('CA', 'C') && bonded('C', 'O') && bonded('CA', 'CB'))
  assert.ok(!m.bonds.some((x) => m.atoms[x.a].element === 'Zn' || m.atoms[x.b].element === 'Zn'), 'metal not bonded by distance')
  assert.equal(f.molecules[1].atoms.length, 2)
})

test('PDB: element from the atom name when columns 77–78 are blank', () => {
  assert.equal(inferElement(' CA ', 'ALA', false), 'C')
  assert.equal(inferElement('CA  ', 'CA', true), 'Ca')
  assert.equal(inferElement(' OG1', 'THR', false), 'O')
  assert.equal(inferElement('1HG1', 'VAL', false), 'H')
  assert.equal(inferElement('FE  ', 'HEM', true), 'Fe')
  assert.equal(inferElement('CL1 ', 'LIG', true), 'Cl')
  assert.equal(inferElement(' CL1', 'LIG', true), 'C', 'column 13 blank: one-letter element')
})

test('PDBQT: charges, AutoDock types, torsion tree and Vina poses', () => {
  const pose = (n: number, e: string) => [
    `MODEL ${n}`,
    `REMARK VINA RESULT:    ${e}      0.000      0.000`,
    'REMARK  1 active torsions:',
    'ROOT',
    'ATOM      1  C1  LIG     1       0.000   0.000   0.000  0.00  0.00    +0.012 C ',
    'ATOM      2  C2  LIG     1       1.390   0.000   0.000  0.00  0.00    +0.010 A ',
    'ENDROOT',
    'BRANCH   2   3',
    'ATOM      3  O1  LIG     1       2.100   1.200   0.000  0.00  0.00    -0.390 OA',
    'ATOM      4  H1  LIG     1       2.900   1.000   0.000  0.00  0.00    +0.210 HD',
    'ENDBRANCH   2   3',
    'TORSDOF 1',
    'ENDMDL',
  ].join('\n')
  const f = parsePdb(`${pose(1, '-7.5')}\n${pose(2, '-6.9')}\n`, true)
  assert.equal(f.molecules.length, 2)
  const m = f.molecules[0]
  assert.equal(m.pose?.affinity, -7.5)
  assert.equal(f.molecules[1].pose?.affinity, -6.9)
  assert.deepEqual(m.atoms.map((a) => a.type), ['C', 'A', 'OA', 'HD'])
  assert.deepEqual(m.atoms.map((a) => a.element), ['C', 'C', 'O', 'H'])
  assert.ok(near(m.atoms[2].partial, -0.39))
  assert.equal(m.torsdof, 1)
  assert.ok((m.branches?.length ?? 0) >= 1)
  assert.equal(detectFormat(pose(1, '-7.5'), ''), 'pdbqt')
})

test('bond perception: covalent radii, no bond between far or metal atoms', () => {
  const f = parsePdb([
    pdbAtom(1, 'C1', 'LIG', 'A', 1, 0, 0, 0, 'C', { het: true }),
    pdbAtom(2, 'C2', 'LIG', 'A', 1, 1.54, 0, 0, 'C', { het: true }),
    pdbAtom(3, 'O1', 'LIG', 'A', 1, 2.1, 1.3, 0, 'O', { het: true }),
    pdbAtom(4, 'H1', 'LIG', 'A', 1, -0.6, 0.9, 0, 'H', { het: true }),
    pdbAtom(5, 'C3', 'LIG', 'A', 1, 6, 0, 0, 'C', { het: true }),
  ].join('\n'), false)
  const bonds = perceiveBonds(f.molecules[0].atoms)
  assert.equal(bonds.length, 3)
})

test('Microsoft debug-symbol .pdb is recognised as such', () => {
  const head = new TextEncoder().encode('Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0')
  const bytes = new Uint8Array(4096)
  bytes.set(head)
  new DataView(bytes.buffer).setUint32(0x20, 1024, true)
  new DataView(bytes.buffer).setUint32(0x28, 4, true)
  const info = msPdbInfo(bytes)
  assert.ok(info)
  assert.equal(info?.pageSize, 1024)
  assert.equal(info?.pages, 4)
  assert.equal(msPdbInfo(new TextEncoder().encode('HEADER    PROTEIN')), null)
})
