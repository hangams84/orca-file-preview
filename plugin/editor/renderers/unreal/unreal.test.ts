import { assert, test } from 'orca/testing'
import { engineLabel, readDescriptor } from './descriptor.ts'
import { exportClass, exportEntrySize, flagNames, objectPath, readPackage, readSummary, UnrealError, PKG_UNVERSIONED, PKG_COOKED, PKG_FILTER_EDITOR_ONLY } from './package.ts'
import { emptyObjectData, writePackage, type WriteSpec } from './writer.ts'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

function spec(legacy: number, ue4: number, ue5: number, savedBy: [number, number, number]): WriteSpec {
  return {
    legacy,
    ue4,
    ue5,
    packageName: '/Game/Props/SM_Crate',
    flags: 0x00000000,
    customVersions: [{ guid: 'E4B068EDF49442E9A231DA0B2E46BB41', version: 40 }],
    imports: [
      { classPackage: '/Script/CoreUObject', className: 'Package', outer: 0, objectName: '/Script/Engine' },
      { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'StaticMesh' },
      { classPackage: '/Script/CoreUObject', className: 'Package', outer: 0, objectName: '/Game/Materials/M_Wood' },
      { classPackage: '/Script/Engine', className: 'Material', outer: -3, objectName: 'M_Wood' }
    ],
    exports: [
      { classIndex: -2, outer: 0, objectName: 'SM_Crate', isAsset: true, serial: emptyObjectData() },
      { classIndex: -2, outer: 1, objectName: 'SM_Crate_Lod1', serial: new Uint8Array(40) }
    ],
    thumbnails: [{ className: 'StaticMesh', objectPath: 'SM_Crate', width: 64, height: 64, data: PNG }],
    registry: [{ path: 'SM_Crate', className: 'StaticMesh', tags: [['Triangles', '12'], ['Vertices', '24']] }],
    softPackageRefs: ['/Game/Props/SM_Lid'],
    softObjectPaths: ue5 >= 1008 ? [['/Game/Props/SM_Lid', 'SM_Lid', '']] : undefined,
    savedBy: { major: savedBy[0], minor: savedBy[1], patch: savedBy[2], changelist: 12345, branch: '++Demo+Branch' }
  }
}

function check(b: Uint8Array, ue4: number, ue5: number, major: number): void {
  const pkg = readPackage(b)
  assert.deepEqual(pkg.problems, [])
  const s = pkg.summary
  assert.equal(s.fileVersionUE4, ue4)
  assert.equal(s.fileVersionUE5, ue5)
  assert.equal(s.packageName, '/Game/Props/SM_Crate')
  assert.equal(s.savedBy?.major, major)
  assert.equal(s.savedBy?.branch, '++Demo+Branch')
  assert.equal(s.customVersions[0].name, 'FEditorObjectVersion')
  assert.equal(pkg.imports.length, 4)
  assert.equal(pkg.imports[1].objectName, 'StaticMesh')
  assert.equal(pkg.exports.length, 2)
  assert.equal(pkg.exports[0].objectName, 'SM_Crate')
  assert.equal(exportClass(pkg, pkg.exports[0]), 'StaticMesh')
  assert.equal(pkg.exports[0].isAsset, true)
  assert.equal(pkg.exports[1].serialSize, 40)
  assert.equal(objectPath(pkg, 2), 'SM_Crate.SM_Crate_Lod1')
  assert.equal(objectPath(pkg, -4), '/Game/Materials/M_Wood.M_Wood')
  assert.ok(pkg.exports[1].serialOffset + 40 <= b.length)
  assert.equal(pkg.thumbnails.length, 1)
  assert.equal(pkg.thumbnails[0].format, 'png')
  assert.equal(pkg.thumbnails[0].width, 64)
  assert.equal(pkg.softPackageRefs[0], '/Game/Props/SM_Lid')
  assert.equal(pkg.registry[0].tags[0][1], '12')
  assert.ok(s.totalHeaderSize > 0 && s.totalHeaderSize < b.length)
}

test('unreal: UE 4.27 package (legacy −7, object version 522)', () => {
  const b = writePackage(spec(-7, 522, 0, [4, 27, 2]))
  check(b, 522, 0, 4)
})

test('unreal: UE 4.20-era package (legacy −7, object version 510)', () => {
  const b = writePackage(spec(-7, 510, 0, [4, 20, 3]))
  check(b, 510, 0, 4)
})

test('unreal: UE 5.0 package (object version 1004)', () => {
  check(writePackage(spec(-8, 522, 1004, [5, 0, 3])), 522, 1004, 5)
})

test('unreal: UE 5.3/5.4 packages (soft object paths, script serialization offsets)', () => {
  const b = writePackage(spec(-8, 522, 1012, [5, 4, 1]))
  check(b, 522, 1012, 5)
  assert.equal(readPackage(b).softObjectPaths[0], '/Game/Props/SM_Lid.SM_Lid')
  check(writePackage(spec(-8, 522, 1009, [5, 2, 0])), 522, 1009, 5)
})

test('unreal: UE 5.5+ layouts (metadata offset, Verse cells, saved hash)', () => {
  check(writePackage(spec(-8, 522, 1014, [5, 5, 0])), 522, 1014, 5)
  const b = writePackage(spec(-9, 522, 1017, [5, 6, 0]))
  check(b, 522, 1017, 5)
  assert.ok(readSummary(b).savedHash?.startsWith('000102'))
})

test('unreal: export entry size matches the writer for every layout', () => {
  for (const [ue4, ue5] of [[510, 0], [522, 0], [522, 1004], [522, 1012]]) {
    const one = spec(ue5 ? -8 : -7, ue4, ue5, [5, 0, 0])
    one.exports = [one.exports[0]]
    const a = readPackage(writePackage(one)).summary
    const two = readPackage(writePackage(spec(ue5 ? -8 : -7, ue4, ue5, [5, 0, 0]))).summary
    assert.equal(two.dependsOffset - two.exportOffset, 2 * exportEntrySize(ue4, ue5))
    assert.equal(a.dependsOffset - a.exportOffset, exportEntrySize(ue4, ue5))
  }
})

test('unreal: unversioned cooked package is recognised, not parsed', () => {
  const s = spec(-8, 0, 0, [5, 3, 0])
  s.flags = PKG_COOKED | PKG_UNVERSIONED | PKG_FILTER_EDITOR_ONLY
  s.thumbnails = undefined
  const pkg = readPackage(writePackage(s))
  assert.equal(pkg.unversioned, true)
  assert.equal(pkg.exports.length, 0)
  assert.deepEqual(flagNames(pkg.summary.packageFlags), ['Cooked', 'UnversionedProperties', 'FilterEditorOnly'])
})

test('unreal: damaged packages fail cleanly or report the broken part', () => {
  const good = writePackage(spec(-8, 522, 1012, [5, 4, 0]))
  let code = ''
  try {
    readPackage(good.subarray(0, 60))
  } catch (e) {
    code = e instanceof UnrealError ? e.code : 'other'
  }
  assert.equal(code, 'truncated')
  const huge = spec(-8, 522, 1012, [5, 4, 0])
  huge.corrupt = { nameCount: 0x7fffffff }
  const p = readPackage(writePackage(huge))
  assert.ok(p.problems.some((x) => /name/.test(x)))
  const off = spec(-7, 522, 0, [4, 27, 0])
  off.corrupt = { exportOffset: 0x7ffffff0 }
  assert.ok(readPackage(writePackage(off)).problems.some((x) => /export/.test(x)))
  // random bytes after a valid tag
  const junk = new Uint8Array(4096)
  for (let i = 0; i < junk.length; i++) junk[i] = (i * 7919) & 255
  junk.set([0xc1, 0x83, 0x2a, 0x9e, 0xf8, 0xff, 0xff, 0xff])
  let threw = false
  try {
    readPackage(junk)
  } catch (e) {
    threw = e instanceof UnrealError
  }
  assert.ok(threw)
})

test('unreal descriptors: .uproject and .uplugin', () => {
  const p = readDescriptor(
    `{
\t"FileVersion": 3,
\t"EngineAssociation": "5.4",
\t"Category": "Samples",
\t"Description": "Demo project",
\t"Modules": [ { "Name": "Demo", "Type": "Runtime", "LoadingPhase": "Default" } ],
\t"Plugins": [ { "Name": "ModelingToolsEditorMode", "Enabled": true, "TargetAllowList": ["Editor"] }, { "Name": "Paper2D", "Enabled": false }, ],
\t"TargetPlatforms": [ "Windows", "Linux" ]
}`,
    null
  )
  assert.equal(p.kind, 'uproject')
  assert.equal(p.engine, '5.4')
  assert.equal(p.modules[0].type, 'Runtime')
  assert.equal(p.plugins[1].enabled, false)
  assert.deepEqual(p.targetPlatforms, ['Windows', 'Linux'])
  assert.equal(engineLabel('{12345678-1234-1234-1234-123456789ABC}'), 'guid')
  const g = readDescriptor('{"FileVersion":3,"Version":2,"VersionName":"1.1","FriendlyName":"Demo Tools","CanContainContent":true,"Modules":[{"Name":"DemoTools","Type":"Editor","LoadingPhase":"PostEngineInit"}],"Plugins":[{"Name":"EditorScriptingUtilities","Enabled":true}]}', null)
  assert.equal(g.kind, 'uplugin')
  assert.equal(g.friendlyName, 'Demo Tools')
  assert.equal(g.modules[0].loadingPhase, 'PostEngineInit')
  assert.equal(g.plugins[0].name, 'EditorScriptingUtilities')
})
