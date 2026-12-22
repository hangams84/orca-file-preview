import { assert, test } from 'orca/testing'
import { textType } from '../../app.ts'
import { chemTextType, smilesLike } from './sniff.ts'

// Text documents reach the plugin without their file name: the robot family is shared by URDF, xacro,
// SDFormat, Unity YAML, Unreal descriptors and the chemistry formats, told apart by content alone.
const robot = (text: string): string => textType('robot', new TextEncoder().encode(text))
const chem = (text: string): string | null => chemTextType(text.trimStart(), text)

const PDB = [
  'HEADER    DE NOVO PROTEIN                         01-JAN-00   0SYN              ',
  'TITLE     SYNTHETIC TEST PEPTIDE                                                ',
  'REMARK   2 RESOLUTION. NOT APPLICABLE.                                          ',
  'CRYST1   40.000   40.000   40.000  90.00  90.00  90.00 P 1           1          ',
  'ATOM      1  N   GLY A   1      -1.207   0.879   0.000  1.00 10.00           N  ',
  'ATOM      2  CA  GLY A   1       0.000   0.000   0.000  1.00 10.00           C  ',
  'ATOM      3  C   GLY A   1       1.400   0.600   0.000  1.00 10.00           C  ',
  'ATOM      4  O   GLY A   1       1.600   1.800   0.000  1.00 10.00           O  ',
  'HETATM    5  O   HOH A 101       5.000   5.000   5.000  1.00 20.00           O  ',
  'TER       6      GLY A   1                                                      ',
  'END                                                                             ',
].join('\n')

const PDBQT = [
  'REMARK  Name = ligand',
  'REMARK  2 active torsions:',
  'ROOT',
  'ATOM      1  C1  LIG     1       0.000   0.000   0.000  0.00  0.00    +0.012 C ',
  'ATOM      2  C2  LIG     1       1.390   0.000   0.000  0.00  0.00    +0.010 A ',
  'ENDROOT',
  'BRANCH   2   3',
  'ATOM      3  O1  LIG     1       2.100   1.200   0.000  0.00  0.00    -0.390 OA',
  'ENDBRANCH   2   3',
  'TORSDOF 1',
].join('\n')

const MOL2 = [
  '@<TRIPOS>MOLECULE',
  'water',
  ' 3 2 1 0 0',
  'SMALL',
  'USER_CHARGES',
  '',
  '@<TRIPOS>ATOM',
  '      1 O1          0.0000    0.0000    0.0000 O.3     1  HOH1       -0.8340',
  '      2 H1          0.9572    0.0000    0.0000 H       1  HOH1        0.4170',
  '      3 H2         -0.2400    0.9266    0.0000 H       1  HOH1        0.4170',
  '@<TRIPOS>BOND',
  '     1     1     2    1',
  '     2     1     3    1',
].join('\n')

const MOLFILE = [
  'ethanol',
  '  TestProg  01012000003D',
  '',
  '  3  2  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.5200    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.0000    1.3500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0',
  '  2  3  1  0',
  'M  END',
].join('\n')

const V3000 = [
  '',
  '  TestProg  01012000002D',
  '',
  '  0  0  0     0  0            999 V3000',
  'M  V30 BEGIN CTAB',
  'M  V30 COUNTS 2 1 0 0 0',
  'M  V30 BEGIN ATOM',
  'M  V30 1 C 0 0 0 0',
  'M  V30 2 O 1.3 0 0 0 CHG=-1',
  'M  V30 END ATOM',
  'M  V30 BEGIN BOND',
  'M  V30 1 1 1 2',
  'M  V30 END BOND',
  'M  V30 END CTAB',
  'M  END',
].join('\n')

const SD = `${MOLFILE}\n> <ID>\nX-1\n\n$$$$\n${MOLFILE.replace('ethanol', 'second')}\n$$$$\n`

test('chemistry text: realistic files of every format are recognised', () => {
  assert.equal(robot(PDB), 'pdb')
  assert.equal(robot(PDB.split('\n').filter((l) => /^(ATOM|HETATM|END)/.test(l)).join('\n')), 'pdb', 'bare ATOM records')
  assert.equal(robot('HEADER    DAMAGED\nATOM      1  N   ALA A   1      ####### #######\nEND\n'), 'pdb', 'damaged PDB still goes to the chemistry preview')
  assert.equal(robot(PDBQT), 'pdbqt')
  assert.equal(robot(MOL2), 'mol2')
  assert.equal(robot(`# made by a script\n\n${MOL2}`), 'mol2', 'comment before the first section')
  assert.equal(robot(MOLFILE), 'mol')
  assert.equal(robot(V3000), 'mol', 'V3000 molfile with an empty name line')
  assert.equal(robot(SD), 'sdf')
  assert.equal(robot('CCO ethanol\nc1ccccc1 benzene\nCC(=O)Oc1ccccc1C(=O)O aspirin\n'), 'smi')
  assert.equal(robot('SMILES Name\nCCO ethanol\nCC(=O)O acetic acid\n'), 'smi', 'header line')
  assert.equal(robot('smiles,id\nCCO,1\nCCN,2\n'), 'smi', 'comma separated with header')
  assert.equal(robot('C[C@H](N)C(=O)O |&1:1| alanine\nOC[C@@H](O)CO glycerol\n'), 'smi', 'CXSMILES extension')
  assert.equal(robot('[13CH4] methane-13C\n[NH4+].[Cl-] ammonium chloride\n[O-][N+](=O)c1ccccc1\n'), 'smi', 'isotopes and charges')
  assert.equal(robot('c1ccc2ccccc2c1\n'), 'smi', 'one aromatic SMILES')
  assert.equal(robot('CN1C=NC2=C1C(=O)N(C(=O)N2C)C'), 'smi', 'one SMILES without newline')
})

test('chemistry text: other robot-family files are not taken for chemistry', () => {
  assert.equal(robot('<?xml version="1.0"?>\n<robot name="arm">\n  <link name="base"/>\n</robot>\n'), 'urdf')
  assert.equal(robot('<robot xmlns:xacro="http://www.ros.org/wiki/xacro" name="r">\n<xacro:macro name="m"/></robot>'), 'xacro')
  assert.equal(robot('<?xml version="1.0"?>\n<sdf version="1.9">\n  <model name="box">\n    <link name="l"/>\n  </model>\n</sdf>\n'), 'sdf')
  assert.equal(robot('<?xml version="1.0"?>\n<sdf version="1.9">\n  <world name="default">\n  </world>\n</sdf>\n'), 'world')
  assert.equal(robot('<!-- comment -->\n<sdf version="1.6"><model name="m"/></sdf>'), 'sdf')
  assert.equal(robot('%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!1 &100\nGameObject:\n  m_Name: Cube\n'), 'unity')
  assert.equal(robot('fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\nNativeFormatImporter:\n'), 'meta')
  assert.equal(robot('{\n\t"FileVersion": 3,\n\t"EngineAssociation": "5.4",\n\t"Modules": []\n}'), 'uproject')
  assert.equal(robot('{\n\t"FileVersion": 3,\n\t"VersionName": "1.0",\n\t"FriendlyName": "Demo"\n}'), 'uplugin')
  // chemTextType itself says "not chemistry" for these and for other text
  for (const text of [
    '<?xml version="1.0"?>\n<robot name="CCO"/>',
    '<sdf version="1.9"/>',
    '%YAML 1.1\n---\nCCO: 1\n',
    '---\nname: C\n',
    '{"C": "O"}',
    '[CCO]',
    '["C", "O"]',
    '[1, 2, 3]',
    '[C, O]\n',
    'fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\n',
    'Hello world, this is plain text.\nIt has sentences.\n',
    'TITLE of a report\nwritten in prose\nover several lines\n',
    'The quick brown fox jumps over the lazy dog\n',
    'name: base\nvalue: 1\n',
    '',
  ]) assert.equal(chem(text), null, JSON.stringify(text.slice(0, 40)))
})

test('chemistry text: SMILES tokens', () => {
  for (const s of ['C', 'CCO', 'c1ccccc1', 'C[C@@H](O)C(=O)O', '[2H]C([2H])([2H])O', 'F/C=C/F', 'C%10CCCCC%10', '[Na+].[Cl-]', 'N#N'])
    assert.ok(smilesLike(s), s)
  for (const s of ['Hello', 'name:', 'value=1', 'http://x', '{a}', '<robot>', '12345', 'CCO)', '(C'])
    assert.ok(!smilesLike(s), s)
})
