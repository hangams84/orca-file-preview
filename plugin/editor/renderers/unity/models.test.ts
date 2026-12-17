import { assert, test } from 'orca/testing'
import { importScale, isRootTarget, parseModelMeta, pickSubMesh, sameName, targetName } from './models.ts'

const NEW_META = `fileFormatVersion: 2
guid: 0123456789abcdef0123456789abcdef
ModelImporter:
  serializedVersion: 22200
  internalIDToNameTable:
  - first:
      1: 919132149155446097
    second: //RootNode
  - first:
      4: -8679921383154817045
    second: //RootNode
  - first:
      4: 3086914730417129866
    second: Arrow
  - first:
      43: -3271456108729154925
    second: Arrow
  - first:
      43: 5103562385461871342
    second: Ell Shape
  externalObjects: {}
  meshes:
    lODScreenPercentages: []
    globalScale: 2
    useFileScale: 1
  userData:
`

const OLD_META = `fileFormatVersion: 2
guid: fedcba9876543210fedcba9876543210
ModelImporter:
  serializedVersion: 19
  fileIDToRecycleName:
    100000: //RootNode
    100002: Wheel
    400000: //RootNode
    400002: Wheel
    2300000: //RootNode
    3300000: //RootNode
    4300000: Body
    4300002: Wheel
  meshes:
    globalScale: 1
    useFileScale: 0
`

test('model .meta: internalIDToNameTable maps fileIDs to classes and names', () => {
  const m = parseModelMeta(NEW_META)
  assert.ok(m)
  assert.deepEqual(m!.names.get('-3271456108729154925'), { classId: 43, name: 'Arrow' })
  assert.deepEqual(m!.names.get('5103562385461871342'), { classId: 43, name: 'Ell Shape' })
  assert.deepEqual(m!.names.get('-8679921383154817045'), { classId: 4, name: '//RootNode' })
  assert.equal(m!.globalScale, 2)
  assert.equal(m!.useFileScale, true)
})

test('model .meta: fileIDToRecycleName (older Unity) takes the class from the ID', () => {
  const m = parseModelMeta(OLD_META)
  assert.ok(m)
  assert.deepEqual(m!.names.get('4300002'), { classId: 43, name: 'Wheel' })
  assert.deepEqual(m!.names.get('400000'), { classId: 4, name: '//RootNode' })
  assert.deepEqual(m!.names.get('100002'), { classId: 1, name: 'Wheel' })
  assert.equal(m!.useFileScale, false)
})

test('model .meta: not a .meta, or no importer', () => {
  assert.equal(parseModelMeta('just text'), null)
  const m = parseModelMeta('fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\n')
  assert.ok(m)
  assert.equal(m!.names.size, 0)
})

test('sub-mesh: the .meta table names the mesh', () => {
  const meta = parseModelMeta(NEW_META)
  assert.deepEqual(pickSubMesh(['Ell_Shape', 'Arrow'], '-3271456108729154925', meta, 'Sign'), { index: 1, how: 'table' })
  // three.js stores "Ell Shape" as "Ell_Shape"
  assert.deepEqual(pickSubMesh(['Arrow', 'Ell_Shape'], '5103562385461871342', meta, 'Block'), { index: 1, how: 'table' })
  const old = parseModelMeta(OLD_META)
  assert.deepEqual(pickSubMesh(['Body', 'Wheel'], '4300002', old, 'Front wheel'), { index: 1, how: 'table' })
})

test('sub-mesh fallbacks: the only mesh, the GameObject name, the whole model', () => {
  const meta = parseModelMeta(NEW_META)
  // unknown fileID, one mesh in the file
  assert.deepEqual(pickSubMesh(['Anything'], '123', meta, 'Sign'), { index: 0, how: 'only' })
  // no .meta: the mesh named like the GameObject
  assert.deepEqual(pickSubMesh(['Body', 'Wheel'], '-2432090755550338912', null, 'Wheel'), { index: 1, how: 'object-name' })
  // the table names a mesh the file does not have; nothing else matches
  assert.deepEqual(pickSubMesh(['Body', 'Wheel'], '-3271456108729154925', meta, 'Sign'), { index: -1, how: 'whole', wanted: 'Arrow' })
  assert.deepEqual(pickSubMesh(['Body', 'Wheel'], '42', null, 'Sign'), { index: -1, how: 'whole', wanted: '' })
  // a non-mesh entry of the table is not taken as a mesh name
  assert.deepEqual(pickSubMesh(['Body', 'Arrow'], '3086914730417129866', meta, 'Sign'), { index: -1, how: 'whole', wanted: '' })
})

test('model root target and child Transform names', () => {
  const meta = parseModelMeta(NEW_META)
  assert.equal(isRootTarget('-8679921383154817045', meta), true)
  assert.equal(isRootTarget('3086914730417129866', meta), false)
  assert.equal(isRootTarget('919132149155446097', meta), false) // the root GameObject, not its Transform
  // without a table: Unity's fixed IDs
  assert.equal(isRootTarget('-8679921383154817045', null), true)
  assert.equal(isRootTarget('400000', null), true)
  assert.equal(isRootTarget('400002', null), false)
  assert.equal(targetName('3086914730417129866', meta), 'Arrow')
  assert.equal(targetName('-8679921383154817045', meta), '')
})

test('import scale: FBX unit (cm per unit), Scale Factor, Convert Units', () => {
  assert.equal(importScale('fbx-ascii', 1, null), 0.01)
  assert.equal(importScale('fbx-binary', 100, null), 1)
  assert.equal(importScale('fbx-binary', undefined, null), 0.01)
  const meta = parseModelMeta(NEW_META)
  assert.equal(importScale('fbx-ascii', 1, meta), 0.02)
  assert.equal(importScale('fbx-ascii', 1, parseModelMeta(OLD_META)), 1)
  assert.equal(importScale('obj', undefined, null), 1)
  assert.equal(importScale('glb', undefined, meta), 2)
})

test('names compare as three.js stores them', () => {
  assert.equal(sameName('Ell Shape', 'Ell_Shape'), true)
  assert.equal(sameName('arm.L', 'armL'), true)
  assert.equal(sameName('Arrow', 'Arrows'), false)
})
