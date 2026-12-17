// Writes the Unreal samples: synthetic packages laid out per the UE5 / UE4 package summary (by
// plugin/editor/renderers/unreal/writer.ts), not Unreal output, with thumbnails drawn here.
//   samples/sample.uasset     UE 5.4 layout: a static mesh asset with sub-objects, imports, a thumbnail,
//                             asset registry tags and soft references
//   samples/sample.umap       UE 4.27 layout: a small level (World, Level, actors and components)
//   samples/sample.uproject   a project descriptor;  samples/sample.uplugin   a plugin descriptor
//   samples/broken.uasset     a package cut off inside its summary
//
//   node tools/unreal/make-samples.mjs        (Node 22.6+: imports the TypeScript writer directly)
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import { emptyObjectData, writePackage } from '../../plugin/editor/renderers/unreal/writer.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SAMPLES = join(ROOT, 'samples')

function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4)
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

/** A shaded isometric crate on a soft background (the editor's asset thumbnail look). */
function crateThumb(size) {
  const c = size / 2
  const s = size * 0.3
  // isometric cube corners
  const top = (x, y) => {
    const u = (x - c) / s
    const v = (y - (c - s * 0.55)) / (s * 0.55)
    return Math.abs(u) + Math.abs(v) <= 1
  }
  const left = (x, y) => x <= c && x >= c - s && y >= c - s * 0.55 + (c - x) * 0.55 && y <= c + s * 0.9 + (x - (c - s)) * 0.55 - s * 0.55 + s * 0.0
  const right = (x, y) => x >= c && x <= c + s && y >= c - s * 0.55 + (x - c) * 0.55 && y <= c + s * 0.9 - (x - c) * 0.55 + s * 0.0
  return png(size, size, (x, y) => {
    const bg = [40 + y / 6, 44 + y / 6, 52 + y / 5, 255].map((v) => Math.round(v))
    const plank = (v) => (Math.floor(v / (size / 14)) % 2 ? 0.9 : 1)
    if (top(x, y)) return [214, 168, 104, 255].map((v, i) => (i < 3 ? Math.round(v * plank(x + y)) : v))
    if (left(x, y)) return [168, 120, 70, 255].map((v, i) => (i < 3 ? Math.round(v * plank(y)) : v))
    if (right(x, y)) return [128, 88, 50, 255].map((v, i) => (i < 3 ? Math.round(v * plank(y)) : v))
    // ground shadow
    const d = Math.hypot((x - c) / (s * 1.4), (y - (c + s * 0.95)) / (s * 0.35))
    if (d < 1) return bg.map((v, i) => (i < 3 ? Math.round(v * (0.55 + 0.45 * d)) : 255))
    return bg
  })
}

function courtyardThumb(size) {
  return png(size, size, (x, y) => {
    if (y < size * 0.45) return [120 + y, 160 + y / 2, 220, 255].map((v) => Math.min(255, Math.round(v)))
    const tile = (Math.floor(x / (size / 8)) + Math.floor(y / (size / 8))) % 2
    if (Math.hypot(x - size * 0.6, y - size * 0.62) < size * 0.08) return [230, 90, 70, 255]
    return tile ? [150, 150, 140, 255] : [128, 128, 120, 255]
  })
}

mkdirSync(SAMPLES, { recursive: true })
const write = (name, data) => writeFileSync(join(SAMPLES, name), data)

const CUSTOM = [
  { guid: 'E4B068EDF49442E9A231DA0B2E46BB41', version: 40 },
  { guid: '9C54D522A8264FBE9421074661B482D0', version: 43 },
  { guid: 'CFFC743F43B04480939114DF171D2073', version: 37 },
  { guid: '375EC13C06E448FBB50084F0262A717E', version: 4 },
  { guid: '0A1B2C3D4E5F60718293A4B5C6D7E8F9', version: 7 }
]

// ---- sample.uasset: UE 5.4 layout, a static mesh
const meshThumb = crateThumb(128)
const uasset = writePackage({
  legacy: -8,
  ue4: 522,
  ue5: 1012,
  packageName: '/Game/Props/SM_DemoCrate',
  flags: 0x00000000,
  customVersions: CUSTOM,
  imports: [
    { classPackage: '/Script/CoreUObject', className: 'Package', outer: 0, objectName: '/Script/Engine' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'StaticMesh' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'BodySetup' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'NavCollision' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'AssetImportData' },
    { classPackage: '/Script/CoreUObject', className: 'Package', outer: 0, objectName: '/Game/Materials/M_DemoWood' },
    { classPackage: '/Script/Engine', className: 'Material', outer: -6, objectName: 'M_DemoWood' },
    { classPackage: '/Script/CoreUObject', className: 'Package', outer: 0, objectName: '/Script/CoreUObject' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -8, objectName: 'MetaData' }
  ],
  exports: [
    { classIndex: -2, outer: 0, objectName: 'SM_DemoCrate', isAsset: true, objectFlags: 0x1 | 0x8, serial: new Uint8Array(1536).map((_, i) => (i * 31) & 255) },
    { classIndex: -3, outer: 1, objectName: 'BodySetup', serial: new Uint8Array(212).fill(7) },
    { classIndex: -4, outer: 1, objectName: 'NavCollision', serial: new Uint8Array(96).fill(9) },
    { classIndex: -5, outer: 1, objectName: 'AssetImportData', serial: emptyObjectData() },
    { classIndex: -9, outer: 0, objectName: 'PackageMetaData', serial: emptyObjectData() }
  ],
  thumbnails: [{ className: 'StaticMesh', objectPath: 'SM_DemoCrate', width: 128, height: 128, data: meshThumb }],
  registry: [
    {
      path: 'SM_DemoCrate',
      className: 'StaticMesh',
      tags: [
        ['Triangles', '12'],
        ['Vertices', '24'],
        ['Materials', '1'],
        ['LODs', '1'],
        ['ApproxSize', '100x100x100'],
        ['CollisionPrims', '1']
      ]
    }
  ],
  softPackageRefs: ['/Game/Props/SM_DemoCrateLid'],
  softObjectPaths: [['/Game/Props/SM_DemoCrateLid', 'SM_DemoCrateLid', '']],
  savedBy: { major: 5, minor: 4, patch: 4, changelist: 1234567, branch: '++Demo+Release-5.4' },
  extraNames: ['ObjectGuid', 'StructProperty', 'Guid', 'StaticMaterials', 'ArrayProperty', 'BodySetupGuid']
})
write('sample.uasset', uasset)

// ---- sample.umap: UE 4.27 layout, a small level
const actor = (cls, name) => ({ cls, name })
const actors = [actor(-4, 'StaticMeshActor_Floor'), actor(-4, 'StaticMeshActor_Crate'), actor(-4, 'StaticMeshActor_Crate2'), actor(-5, 'DirectionalLight_Sun'), actor(-6, 'SkyLight_1'), actor(-7, 'PlayerStart_0')]
const mapExports = [
  { classIndex: -2, outer: 0, objectName: 'Courtyard', isAsset: true, serial: new Uint8Array(420).fill(1) },
  { classIndex: -3, outer: 1, objectName: 'PersistentLevel', serial: new Uint8Array(900).fill(2) }
]
for (const a of actors) mapExports.push({ classIndex: a.cls, outer: 2, objectName: a.name, serial: new Uint8Array(260).fill(3) })
// components owned by actors
actors.forEach((a, i) => {
  const comp = a.cls === -4 ? -8 : a.cls === -5 ? -9 : a.cls === -6 ? -10 : -11
  mapExports.push({ classIndex: comp, outer: 3 + i, objectName: a.cls === -4 ? 'StaticMeshComponent0' : a.cls === -7 ? 'CollisionCapsule' : 'LightComponent0', serial: new Uint8Array(180).fill(4) })
})
const umap = writePackage({
  legacy: -7,
  ue4: 522,
  ue5: 0,
  packageName: '/Game/Maps/Courtyard',
  flags: 0x00020000,
  customVersions: CUSTOM.slice(0, 4),
  imports: [
    { classPackage: '/Script/CoreUObject', className: 'Package', outer: 0, objectName: '/Script/Engine' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'World' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'Level' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'StaticMeshActor' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'DirectionalLight' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'SkyLight' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'PlayerStart' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'StaticMeshComponent' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'DirectionalLightComponent' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'SkyLightComponent' },
    { classPackage: '/Script/CoreUObject', className: 'Class', outer: -1, objectName: 'CapsuleComponent' },
    { classPackage: '/Script/CoreUObject', className: 'Package', outer: 0, objectName: '/Game/Props/SM_DemoCrate' },
    { classPackage: '/Script/Engine', className: 'StaticMesh', outer: -12, objectName: 'SM_DemoCrate' }
  ],
  exports: mapExports,
  thumbnails: [{ className: 'World', objectPath: 'Courtyard', width: 96, height: 96, data: courtyardThumb(96) }],
  registry: [{ path: 'Courtyard', className: 'World', tags: [['NumActors', String(actors.length)], ['LevelBounds', '-1000,-1000,0 / 1000,1000,400']] }],
  savedBy: { major: 4, minor: 27, patch: 2, changelist: 7654321, branch: '++Demo+Release-4.27' }
})
write('sample.umap', umap)

// ---- descriptors
write(
  'sample.uproject',
  JSON.stringify(
    {
      FileVersion: 3,
      EngineAssociation: '5.4',
      Category: 'Samples',
      Description: 'A small demo project for the File Preview plugin.',
      Modules: [
        { Name: 'DemoGame', Type: 'Runtime', LoadingPhase: 'Default', AdditionalDependencies: ['Engine', 'CoreUObject'] },
        { Name: 'DemoGameEditor', Type: 'Editor', LoadingPhase: 'PostEngineInit' }
      ],
      Plugins: [
        { Name: 'ModelingToolsEditorMode', Enabled: true, TargetAllowList: ['Editor'] },
        { Name: 'EnhancedInput', Enabled: true },
        { Name: 'Paper2D', Enabled: false },
        { Name: 'DemoTools', Enabled: true },
        { Name: 'OnlineSubsystemSteam', Enabled: false, PlatformAllowList: ['Win64'] }
      ],
      TargetPlatforms: ['Windows', 'Linux', 'Android']
    },
    null,
    '\t'
  ) + '\n'
)
write(
  'sample.uplugin',
  JSON.stringify(
    {
      FileVersion: 3,
      Version: 4,
      VersionName: '1.3.0',
      FriendlyName: 'Demo Tools',
      Description: 'Editor helpers for laying out demo levels.',
      Category: 'Editor',
      CreatedBy: 'Demo Team',
      CreatedByURL: '',
      DocsURL: '',
      MarketplaceURL: '',
      SupportURL: '',
      EngineVersion: '5.4.0',
      CanContainContent: true,
      IsBetaVersion: true,
      IsExperimentalVersion: false,
      Installed: false,
      Modules: [
        { Name: 'DemoTools', Type: 'Runtime', LoadingPhase: 'Default', PlatformAllowList: ['Win64', 'Linux', 'Mac'] },
        { Name: 'DemoToolsEditor', Type: 'Editor', LoadingPhase: 'PostEngineInit' }
      ],
      Plugins: [
        { Name: 'EditorScriptingUtilities', Enabled: true },
        { Name: 'GeometryScripting', Enabled: true, Optional: true }
      ]
    },
    null,
    '\t'
  ) + '\n'
)

// ---- damaged: cut inside the summary (after the package name)
write('broken.uasset', uasset.subarray(0, 140))

console.log(`wrote Unreal samples (uasset ${uasset.length} bytes, umap ${umap.length} bytes)`)
