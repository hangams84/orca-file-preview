// Writes the Unity samples: synthetic content made here, not Unity output or Unity templates.
//   samples/sample.unity          a scene: ground plane, primitives with material colours, a nested stack,
//                                 a light, a camera, a script, a model-file mesh (placeholder), a PrefabInstance
//   samples/sample.prefab         the lamp post prefab the scene instantiates
//   samples/sample.mat (+ .meta)  a material with colours, floats and a texture slot
//   samples/sample.anim           an animation clip (position, rotation and float curves, an event)
//   samples/sample.controller     an animator controller (parameters, states, transitions, a sub-state machine)
//   samples/sample-binary.asset   a binary SerializedFile (format 22) with a few objects
//   samples/sample.unitypackage   all of the above as a package (GUID folders, pathnames, previews)
//   samples/broken.unity, samples/broken.unitypackage   damaged copies
//   samples/unity/Assets/…        the project files the scene refers to (materials, prefab, .meta files),
//                                 for the 📁 companion test
//
//   node tools/unity/make-samples.mjs
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync, gzipSync } from 'node:zlib'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SAMPLES = join(ROOT, 'samples')
const PROJECT = join(SAMPLES, 'unity')

const guidOf = (name) => createHash('md5').update(`file-preview-sample:${name}`).digest('hex')
const BUILTIN_MESH = '0000000000000000e000000000000000'
const BUILTIN_EXTRA = '0000000000000000f000000000000000'
const HEAD = '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n'
const MESH = { Cube: 10202, Cylinder: 10206, Sphere: 10207, Capsule: 10208, Plane: 10209, Quad: 10210 }

/** Unity's Quaternion.Euler (degrees; Z, then X, then Y). */
function euler(x, y, z) {
  const r = Math.PI / 360
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x * r), Math.sin(x * r), Math.cos(y * r), Math.sin(y * r), Math.cos(z * r), Math.sin(z * r)]
  // q = qy * qx * qz
  const qyx = { w: cy * cx, x: cy * sx, y: sy * cx, z: -sy * sx }
  return {
    w: qyx.w * cz - qyx.z * sz,
    x: qyx.x * cz + qyx.y * sz,
    y: qyx.y * cz - qyx.x * sz,
    z: qyx.z * cz + qyx.w * sz
  }
}
const f = (v) => {
  const n = Math.round(v * 1e7) / 1e7
  return Object.is(n, -0) ? '0' : String(n)
}
const v3 = (a) => `{x: ${f(a[0])}, y: ${f(a[1])}, z: ${f(a[2])}}`
const q4 = (q) => `{x: ${f(q.x)}, y: ${f(q.y)}, z: ${f(q.z)}, w: ${f(q.w)}}`

// ------------------------------------------------------------------------------------------ materials

const MATERIALS = {
  Ground: { color: [0.42, 0.56, 0.36, 1], gloss: 0.1 },
  Red: { color: [0.86, 0.2, 0.18, 1], gloss: 0.6 },
  Blue: { color: [0.2, 0.45, 0.9, 1], gloss: 0.8, metallic: 0.3 },
  Yellow: { color: [0.95, 0.78, 0.2, 1], gloss: 0.4 },
  Purple: { color: [0.55, 0.3, 0.75, 1], gloss: 0.5 },
  Wood: { color: [0.62, 0.44, 0.27, 1], gloss: 0.2, texture: 'Checker' },
  Lamp: { color: [1, 0.93, 0.7, 1], gloss: 0.9, emission: [1, 0.85, 0.5, 1] },
  Glass: { color: [0.7, 0.9, 1, 0.4], gloss: 0.95 }
}

function material(name) {
  const m = MATERIALS[name]
  const tex = (slot, t) =>
    `    - ${slot}:\n        m_Texture: ${t ? `{fileID: 2800000, guid: ${guidOf(`Textures/${t}.png`)}, type: 3}` : '{fileID: 0}'}\n        m_Scale: {x: ${t ? 2 : 1}, y: ${t ? 2 : 1}}\n        m_Offset: {x: 0, y: 0}`
  const kw = m.emission ? '_EMISSION' : ''
  return `${HEAD}--- !u!21 &2100000
Material:
  serializedVersion: 8
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: ${name}
  m_Shader: {fileID: 46, guid: ${BUILTIN_EXTRA}, type: 0}
  m_Parent: {fileID: 0}
  m_ModifiedSerializedProperties: 0
  m_ValidKeywords:${kw ? `\n  - ${kw}` : ' []'}
  m_InvalidKeywords: []
  m_LightmapFlags: 4
  m_EnableInstancingVariants: 0
  m_DoubleSidedGI: 0
  m_CustomRenderQueue: ${m.color[3] < 1 ? 3000 : -1}
  stringTagMap: {}
  disabledShaderPasses: []
  m_LockedProperties:
  m_SavedProperties:
    serializedVersion: 3
    m_TexEnvs:
${tex('_BumpMap')}
${tex('_EmissionMap')}
${tex('_MainTex', m.texture)}
    m_Ints: []
    m_Floats:
    - _BumpScale: 1
    - _Cutoff: 0.5
    - _Glossiness: ${m.gloss}
    - _Metallic: ${m.metallic ?? 0}
    - _Mode: ${m.color[3] < 1 ? 3 : 0}
    - _ZWrite: ${m.color[3] < 1 ? 0 : 1}
    m_Colors:
    - _Color: {r: ${m.color[0]}, g: ${m.color[1]}, b: ${m.color[2]}, a: ${m.color[3]}}
    - _EmissionColor: {r: ${(m.emission ?? [0, 0, 0])[0]}, g: ${(m.emission ?? [0, 0, 0])[1]}, b: ${(m.emission ?? [0, 0, 0])[2]}, a: 1}
  m_BuildTextureStacks: []
`
}

const meta = (guid, importer, extra = '') => `fileFormatVersion: 2
guid: ${guid}
${importer}:
${extra}  externalObjects: {}
  userData:
  assetBundleName:
  assetBundleVariant:
`
const nativeMeta = (guid) => meta(guid, 'NativeFormatImporter', '  mainObjectFileID: 2100000\n')

// --------------------------------------------------------------------------------------- scene writer

class SceneWriter {
  constructor() {
    this.docs = []
    this.next = 1000
  }
  id() {
    return String((this.next += 2))
  }
  doc(classId, id, text, stripped = false) {
    this.docs.push({ classId, id, text: `--- !u!${classId} &${id}${stripped ? ' stripped' : ''}\n${text}` })
  }
  /** A GameObject with a Transform and the given components; returns { go, tr }. */
  object(name, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], parent = null, mesh = null, mat = null, extra = [], active = true, tag = 'Untagged' } = {}) {
    const go = this.id()
    const tr = this.id()
    const comps = [tr]
    const later = []
    if (mesh) {
      const mf = this.id()
      const mr = this.id()
      comps.push(mf, mr)
      const meshRef = typeof mesh === 'string' ? `{fileID: ${MESH[mesh]}, guid: ${BUILTIN_MESH}, type: 0}` : mesh.ref
      later.push(() => {
        this.doc(33, mf, `MeshFilter:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_GameObject: {fileID: ${go}}\n  m_Mesh: ${meshRef}\n`)
        const matRef = mat ? `{fileID: 2100000, guid: ${guidOf(`Materials/${mat}.mat`)}, type: 2}` : `{fileID: 10303, guid: ${BUILTIN_EXTRA}, type: 0}`
        this.doc(
          23,
          mr,
          `MeshRenderer:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_GameObject: {fileID: ${go}}\n  m_Enabled: 1\n  m_CastShadows: 1\n  m_ReceiveShadows: 1\n  m_DynamicOccludee: 1\n  m_MotionVectors: 1\n  m_LightProbeUsage: 1\n  m_ReflectionProbeUsage: 1\n  m_RenderingLayerMask: 1\n  m_RendererPriority: 0\n  m_Materials:\n  - ${matRef}\n  m_StaticBatchInfo:\n    firstSubMesh: 0\n    subMeshCount: 0\n  m_StaticBatchRoot: {fileID: 0}\n  m_ProbeAnchor: {fileID: 0}\n  m_LightProbeVolumeOverride: {fileID: 0}\n  m_ScaleInLightmap: 1\n  m_SortingLayerID: 0\n  m_SortingOrder: 0\n`
        )
      })
    }
    for (const e of extra) {
      const cid = this.id()
      comps.push(cid)
      later.push(() => this.doc(e.classId, cid, e.text.replace(/\$GO/g, go)))
    }
    const node = { go, tr, name, children: [], parent, pos, rot, scale }
    if (parent) parent.children.push(node)
    this.doc(
      1,
      go,
      `GameObject:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  serializedVersion: 6\n  m_Component:\n${comps.map((c) => `  - component: {fileID: ${c}}`).join('\n')}\n  m_Layer: 0\n  m_Name: ${name}\n  m_TagString: ${tag}\n  m_Icon: {fileID: 0}\n  m_NavMeshLayer: 0\n  m_StaticEditorFlags: 0\n  m_IsActive: ${active ? 1 : 0}\n`
    )
    node.writeTransform = () => {
      const kids = node.children.map((c) => c.tr)
      this.doc(
        4,
        tr,
        `Transform:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_GameObject: {fileID: ${go}}\n  serializedVersion: 2\n  m_LocalRotation: ${q4(euler(...rot))}\n  m_LocalPosition: ${v3(pos)}\n  m_LocalScale: ${v3(scale)}\n  m_ConstrainProportionsScale: 0\n  m_Children:${kids.length ? '\n' + kids.map((k) => `  - {fileID: ${k}}`).join('\n') : ' []'}\n  m_Father: {fileID: ${parent ? parent.tr : 0}}\n  m_LocalEulerAnglesHint: ${v3(rot)}\n`
      )
      for (const l of later) l()
    }
    this.nodes = this.nodes ?? []
    this.nodes.push(node)
    return node
  }
  text(extraDocs = []) {
    for (const n of this.nodes ?? []) n.writeTransform()
    for (const d of extraDocs) this.docs.push(d)
    return HEAD + this.docs.map((d) => d.text).join('')
  }
}

const light = (type, color, intensity, extra = '') => ({
  classId: 108,
  text: `Light:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_GameObject: {fileID: $GO}\n  m_Enabled: 1\n  serializedVersion: 10\n  m_Type: ${type}\n  m_Shape: 0\n  m_Color: {r: ${color[0]}, g: ${color[1]}, b: ${color[2]}, a: 1}\n  m_Intensity: ${intensity}\n  m_Range: 10\n  m_SpotAngle: 30\n  m_InnerSpotAngle: 21.8\n  m_CookieSize: 10\n  m_Shadows:\n    m_Type: 2\n    m_Resolution: -1\n    m_Strength: 1\n    m_Bias: 0.05\n    m_NormalBias: 0.4\n    m_NearPlane: 0.2\n  m_RenderMode: 0\n  m_CullingMask:\n    serializedVersion: 2\n    m_Bits: 4294967295\n  m_Lightmapping: 4\n  m_BounceIntensity: 1\n${extra}`
})

// ------------------------------------------------------------------------------------------- prefab

function lampPrefab() {
  const w = new SceneWriter()
  w.next = 5000
  const root = w.object('LampPost')
  w.object('Pole', { parent: root, pos: [0, 1.5, 0], scale: [0.15, 1.5, 0.15], mesh: 'Cylinder', mat: 'Wood' })
  w.object('Lamp', { parent: root, pos: [0, 3.15, 0], scale: [0.5, 0.5, 0.5], mesh: 'Sphere', mat: 'Lamp', extra: [light(2, [1, 0.9, 0.6], 2)] })
  return { text: w.text(), rootTransform: root.tr, root }
}

// -------------------------------------------------------------------------------------------- scene

function scene(lamp) {
  const w = new SceneWriter()
  const settings = [
    { text: `--- !u!29 &1\nOcclusionCullingSettings:\n  m_ObjectHideFlags: 0\n  serializedVersion: 2\n  m_OcclusionBakeSettings:\n    smallestOccluder: 5\n    smallestHole: 0.25\n    backfaceThreshold: 100\n  m_SceneGUID: 00000000000000000000000000000000\n  m_OcclusionCullingData: {fileID: 0}\n` },
    { text: `--- !u!104 &2\nRenderSettings:\n  m_ObjectHideFlags: 0\n  serializedVersion: 9\n  m_Fog: 0\n  m_FogColor: {r: 0.5, g: 0.5, b: 0.5, a: 1}\n  m_AmbientMode: 0\n  m_AmbientSkyColor: {r: 0.212, g: 0.227, b: 0.259, a: 1}\n  m_SkyboxMaterial: {fileID: 10304, guid: ${BUILTIN_EXTRA}, type: 0}\n  m_Sun: {fileID: 0}\n` },
    { text: `--- !u!157 &3\nLightmapSettings:\n  m_ObjectHideFlags: 0\n  serializedVersion: 12\n  m_GIWorkflowMode: 1\n  m_LightingDataAsset: {fileID: 0}\n` },
    { text: `--- !u!196 &4\nNavMeshSettings:\n  serializedVersion: 2\n  m_ObjectHideFlags: 0\n  m_BuildSettings:\n    serializedVersion: 3\n    agentTypeID: 0\n    agentRadius: 0.5\n    agentHeight: 2\n  m_NavMeshData: {fileID: 0}\n` }
  ]
  for (const s of settings) w.docs.push(s)
  const cam = w.object('Main Camera', {
    pos: [0, 3, -9],
    rot: [14, 0, 0],
    tag: 'MainCamera',
    extra: [
      { classId: 20, text: `Camera:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_GameObject: {fileID: $GO}\n  m_Enabled: 1\n  serializedVersion: 2\n  m_ClearFlags: 1\n  m_BackGroundColor: {r: 0.19215687, g: 0.3019608, b: 0.4745098, a: 0}\n  m_projectionMatrixMode: 1\n  m_SensorSize: {x: 36, y: 24}\n  near clip plane: 0.3\n  far clip plane: 1000\n  field of view: 60\n  orthographic: 0\n  orthographic size: 5\n  m_Depth: -1\n` },
      { classId: 81, text: `AudioListener:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_GameObject: {fileID: $GO}\n  m_Enabled: 1\n` }
    ]
  })
  void cam
  w.object('Directional Light', { pos: [0, 4, 0], rot: [50, -30, 0], extra: [light(1, [1, 0.957, 0.839], 1)] })
  w.object('Ground', { scale: [1.6, 1, 1.2], mesh: 'Plane', mat: 'Ground' })
  w.object('Red Cube', {
    pos: [-2.5, 0.5, 1],
    rot: [0, 30, 0],
    mesh: 'Cube',
    mat: 'Red',
    extra: [
      {
        classId: 114,
        text: `MonoBehaviour:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_GameObject: {fileID: $GO}\n  m_Enabled: 1\n  m_EditorHideFlags: 0\n  m_Script: {fileID: 11500000, guid: ${guidOf('Scripts/Rotator.cs')}, type: 3}\n  m_Name: \n  m_EditorClassIdentifier: \n  degreesPerSecond: 45\n  axis: {x: 0, y: 1, z: 0}\n  label: "Spins \\"slowly\\""\n`
      }
    ]
  })
  w.object('Blue Sphere', { pos: [0, 0.75, 2], scale: [1.5, 1.5, 1.5], mesh: 'Sphere', mat: 'Blue' })
  w.object('Yellow Cylinder', { pos: [2.6, 1, 0.5], mesh: 'Cylinder', mat: 'Yellow' })
  const stack = w.object('Stack', { pos: [-2.5, 0, -2.2] })
  const crate = w.object('Crate', { parent: stack, pos: [0, 0.4, 0], rot: [0, 15, 0], scale: [0.8, 0.8, 0.8], mesh: 'Cube', mat: 'Wood' })
  w.object('Capsule Top', { parent: crate, pos: [0, 1.4, 0], scale: [0.6, 0.6, 0.6], mesh: 'Capsule', mat: 'Purple' })
  w.object('Window', { pos: [0.8, 1.2, -1.5], rot: [0, 180, 0], scale: [1.4, 1, 1], mesh: 'Quad', mat: 'Glass' })
  w.object('Bench', { pos: [1.5, 0.25, -3], scale: [2, 0.5, 0.6], mesh: { ref: `{fileID: -2432090755550338912, guid: ${guidOf('Models/Bench.fbx')}, type: 3}` } })
  w.object('Hidden Marker', { pos: [0, 3, 3], active: false, mesh: 'Cube' })
  // PrefabInstance of the lamp post, its stripped root transform
  const inst = String(w.next + 500)
  const stripped = String(w.next + 502)
  const pg = guidOf('Prefabs/LampPost.prefab')
  const mod = (prop, value) => `    - target: {fileID: ${lamp.rootTransform}, guid: ${pg}, type: 3}\n      propertyPath: ${prop}\n      value: ${value}\n      objectReference: {fileID: 0}\n`
  const q = euler(0, -20, 0)
  const prefabDocs = [
    {
      text:
        `--- !u!1001 &${inst}\nPrefabInstance:\n  m_ObjectHideFlags: 0\n  serializedVersion: 2\n  m_Modification:\n    serializedVersion: 3\n    m_TransformParent: {fileID: 0}\n    m_Modifications:\n` +
        `    - target: {fileID: ${lamp.root.go}, guid: ${pg}, type: 3}\n      propertyPath: m_Name\n      value: Lamp Post (east)\n      objectReference: {fileID: 0}\n` +
        mod('m_LocalPosition.x', 4.2) +
        mod('m_LocalPosition.y', 0) +
        mod('m_LocalPosition.z', -1.5) +
        mod('m_LocalRotation.w', f(q.w)) +
        mod('m_LocalRotation.x', 0) +
        mod('m_LocalRotation.y', f(q.y)) +
        mod('m_LocalRotation.z', 0) +
        `    m_RemovedComponents: []\n    m_RemovedGameObjects: []\n    m_AddedGameObjects: []\n    m_AddedComponents: []\n  m_SourcePrefab: {fileID: 100100000, guid: ${pg}, type: 3}\n`
    },
    { text: `--- !u!4 &${stripped} stripped\nTransform:\n  m_CorrespondingSourceObject: {fileID: ${lamp.rootTransform}, guid: ${pg}, type: 3}\n  m_PrefabInstance: {fileID: ${inst}}\n  m_PrefabAsset: {fileID: 0}\n` }
  ]
  const roots = (w.nodes ?? []).filter((n) => !n.parent).map((n) => n.tr)
  roots.push(stripped)
  prefabDocs.push({ text: `--- !u!1660057539 &9223372036854775807\nSceneRoots:\n  m_ObjectHideFlags: 0\n  m_Roots:\n${roots.map((r) => `  - {fileID: ${r}}`).join('\n')}\n` })
  return w.text(prefabDocs)
}

// ------------------------------------------------------------------------------------------ animation

function anim() {
  const keys3 = (pts) =>
    pts
      .map(
        ([t, x, y, z]) =>
          `      - serializedVersion: 3\n        time: ${t}\n        value: {x: ${x}, y: ${y}, z: ${z}}\n        inSlope: {x: 0, y: 0, z: 0}\n        outSlope: {x: 0, y: 0, z: 0}\n        tangentMode: 0\n        weightedMode: 0\n        inWeight: {x: 0.33333334, y: 0.33333334, z: 0.33333334}\n        outWeight: {x: 0.33333334, y: 0.33333334, z: 0.33333334}`
      )
      .join('\n')
  const keys1 = (pts) =>
    pts
      .map(([t, v, s = 0]) => `      - serializedVersion: 3\n        time: ${t}\n        value: ${v}\n        inSlope: ${s}\n        outSlope: ${s}\n        tangentMode: ${s === 'Infinity' ? 103 : 0}\n        weightedMode: 0\n        inWeight: 0.33333334\n        outWeight: 0.33333334`)
      .join('\n')
  const curve = (body, rest) => `  - curve:\n      serializedVersion: 2\n      m_Curve:\n${body}\n      m_PreInfinity: 2\n      m_PostInfinity: 2\n      m_RotationOrder: 4\n${rest}`
  const pos = [
    [0, 0, 0.5, 0],
    [0.5, 0, 1.6, 0],
    [1, 0, 0.5, 0],
    [1.5, 0, 1.2, 0],
    [2, 0, 0.5, 0]
  ]
  const rot = [
    [0, 0, 0, 0],
    [1, 0, 180, 0],
    [2, 0, 360, 0]
  ]
  const editor = (attr, pts) => curve(keys1(pts), `    attribute: ${attr}\n    path: Body\n    classID: 4\n    script: {fileID: 0}\n    flags: 0\n`)
  return `${HEAD}--- !u!74 &7400000
AnimationClip:
  m_ObjectHideFlags: 0
  m_CorrespondingSourceObject: {fileID: 0}
  m_PrefabInstance: {fileID: 0}
  m_PrefabAsset: {fileID: 0}
  m_Name: Bob
  serializedVersion: 7
  m_Legacy: 0
  m_Compressed: 0
  m_UseHighQualityCurve: 1
  m_RotationCurves: []
  m_CompressedRotationCurves: []
  m_EulerCurves:
${curve(keys3(rot), '    path: Body\n')}
  m_PositionCurves:
${curve(keys3(pos), '    path: Body\n')}
  m_ScaleCurves: []
  m_FloatCurves:
${curve(keys1([[0, 1, 'Infinity'], [1.2, 0, 'Infinity'], [1.6, 1, 'Infinity']]), '    attribute: m_Enabled\n    path: Body/Light\n    classID: 108\n    script: {fileID: 0}\n    flags: 0\n')}
  m_PPtrCurves: []
  m_SampleRate: 30
  m_WrapMode: 0
  m_Bounds:
    m_Center: {x: 0, y: 0, z: 0}
    m_Extent: {x: 0, y: 0, z: 0}
  m_ClipBindingConstant:
    genericBindings: []
    pptrCurveMapping: []
  m_AnimationClipSettings:
    serializedVersion: 2
    m_AdditiveReferencePoseClip: {fileID: 0}
    m_AdditiveReferencePoseTime: 0
    m_StartTime: 0
    m_StopTime: 2
    m_OrientationOffsetY: 0
    m_Level: 0
    m_CycleOffset: 0
    m_HasAdditiveReferencePose: 0
    m_LoopTime: 1
    m_LoopBlend: 0
  m_EditorCurves:
${editor('m_LocalPosition.y', pos.map(([t, , y]) => [t, y]))}
${editor('localEulerAnglesRaw.y', rot.map(([t, , y]) => [t, y, 180]))}
  m_EulerEditorCurves: []
  m_HasGenericRootTransform: 0
  m_HasMotionFloatCurves: 0
  m_Events:
  - time: 1
    functionName: OnLanded
    data: thud
    objectReferenceParameter: {fileID: 0}
    floatParameter: 0
    intParameter: 0
    messageOptions: 0
`
}

// ----------------------------------------------------------------------------------------- controller

function controller() {
  const docs = []
  const add = (classId, id, text) => docs.push(`--- !u!${classId} &${id}\n${text}`)
  const ids = { ctrl: '9100000', base: '110700001', closed: '110200001', opening: '110200002', open: '110200003', closing: '110200004', knock: '110200005', sub: '110700002', wiggle: '110200006' }
  let t = 110100000
  const trans = (to, conds, { exitTime = 0, hasExit = false, duration = 0.25, exit = false } = {}) => {
    const id = String(++t)
    add(
      1101,
      id,
      `AnimatorStateTransition:\n  m_ObjectHideFlags: 1\n  m_Name: \n  m_Conditions:${conds.length ? '\n' + conds.map(([mode, ev, th]) => `  - m_ConditionMode: ${mode}\n    m_ConditionEvent: ${ev}\n    m_EventTreshold: ${th}`).join('\n') : ' []'}\n  m_DstStateMachine: {fileID: 0}\n  m_DstState: {fileID: ${to ?? 0}}\n  m_Solo: 0\n  m_Mute: 0\n  m_IsExit: ${exit ? 1 : 0}\n  serializedVersion: 3\n  m_TransitionDuration: ${duration}\n  m_TransitionOffset: 0\n  m_ExitTime: ${exitTime}\n  m_HasExitTime: ${hasExit ? 1 : 0}\n  m_HasFixedDuration: 1\n  m_InterruptionSource: 0\n  m_OrderedInterruption: 1\n  m_CanTransitionToSelf: 1\n`
    )
    return id
  }
  const state = (id, name, transitions, motion = '{fileID: 0}', speed = 1) =>
    add(
      1102,
      id,
      `AnimatorState:\n  serializedVersion: 6\n  m_ObjectHideFlags: 1\n  m_Name: ${name}\n  m_Speed: ${speed}\n  m_CycleOffset: 0\n  m_Transitions:${transitions.length ? '\n' + transitions.map((x) => `  - {fileID: ${x}}`).join('\n') : ' []'}\n  m_StateMachineBehaviours: []\n  m_Position: {x: 50, y: 50, z: 0}\n  m_IKOnFeet: 0\n  m_WriteDefaultValues: 1\n  m_Mirror: 0\n  m_Motion: ${motion}\n  m_Tag: \n`
    )
  const clip = `{fileID: 7400000, guid: ${guidOf('Animations/Bob.anim')}, type: 2}`
  state(ids.closed, 'Closed', [trans(ids.opening, [[1, 'Open', 0]])])
  state(ids.opening, 'Opening', [trans(ids.open, [], { exitTime: 0.95, hasExit: true })], clip, 1.5)
  state(ids.open, 'Open', [trans(ids.closing, [[2, 'Open', 0]]), trans(ids.closing, [[4, 'Speed', 0.1]], { duration: 0.1 })], clip)
  state(ids.closing, 'Closing', [trans(ids.closed, [], { exitTime: 0.9, hasExit: true })], clip, -1)
  state(ids.knock, 'Knock', [trans(null, [], { exitTime: 1, hasExit: true, exit: true })], clip)
  state(ids.wiggle, 'Wiggle', [], clip)
  const any = trans(ids.knock, [[1, 'Knock', 0]], { duration: 0.05 })
  const child = (id, x, y) => `  - serializedVersion: 1\n    m_State: {fileID: ${id}}\n    m_Position: {x: ${x}, y: ${y}, z: 0}`
  add(
    1107,
    ids.base,
    `AnimatorStateMachine:\n  serializedVersion: 6\n  m_ObjectHideFlags: 1\n  m_Name: Base Layer\n  m_ChildStates:\n${[child(ids.closed, 290, 110), child(ids.opening, 560, 30), child(ids.open, 830, 110), child(ids.closing, 560, 200), child(ids.knock, 290, 300)].join('\n')}\n  m_ChildStateMachines:\n  - serializedVersion: 1\n    m_StateMachine: {fileID: ${ids.sub}}\n    m_Position: {x: 830, y: 300, z: 0}\n  m_AnyStateTransitions:\n  - {fileID: ${any}}\n  m_EntryTransitions: []\n  m_StateMachineTransitions: {}\n  m_StateMachineBehaviours: []\n  m_AnyStatePosition: {x: 40, y: 300, z: 0}\n  m_EntryPosition: {x: 40, y: 110, z: 0}\n  m_ExitPosition: {x: 40, y: 400, z: 0}\n  m_ParentStateMachinePosition: {x: 800, y: 20, z: 0}\n  m_DefaultState: {fileID: ${ids.closed}}\n`
  )
  add(
    1107,
    ids.sub,
    `AnimatorStateMachine:\n  serializedVersion: 6\n  m_ObjectHideFlags: 1\n  m_Name: Extras\n  m_ChildStates:\n${child(ids.wiggle, 300, 120)}\n  m_ChildStateMachines: []\n  m_AnyStateTransitions: []\n  m_EntryTransitions: []\n  m_AnyStatePosition: {x: 50, y: 20, z: 0}\n  m_EntryPosition: {x: 50, y: 120, z: 0}\n  m_ExitPosition: {x: 600, y: 120, z: 0}\n  m_DefaultState: {fileID: ${ids.wiggle}}\n`
  )
  const param = (name, type, def = '') => `  - m_Name: ${name}\n    m_Type: ${type}\n    m_DefaultFloat: ${type === 1 ? def || 0 : 0}\n    m_DefaultInt: 0\n    m_DefaultBool: ${type === 4 && def ? 1 : 0}\n    m_Controller: {fileID: 0}`
  const ctrl = `--- !u!91 &${ids.ctrl}\nAnimatorController:\n  m_ObjectHideFlags: 0\n  m_CorrespondingSourceObject: {fileID: 0}\n  m_PrefabInstance: {fileID: 0}\n  m_PrefabAsset: {fileID: 0}\n  m_Name: Door\n  serializedVersion: 5\n  m_AnimatorParameters:\n${[param('Open', 4), param('Speed', 1, 1), param('Knock', 9)].join('\n')}\n  m_AnimatorLayers:\n  - serializedVersion: 5\n    m_Name: Base Layer\n    m_StateMachine: {fileID: ${ids.base}}\n    m_Mask: {fileID: 0}\n    m_Motions: []\n    m_Behaviours: []\n    m_BlendingMode: 0\n    m_SyncedLayerIndex: -1\n    m_DefaultWeight: 0\n    m_IKPass: 0\n    m_SyncedLayerAffectsTiming: 0\n    m_Controller: {fileID: ${ids.ctrl}}\n`
  return HEAD + docs.join('') + ctrl
}

// ------------------------------------------------------------------------------------- binary asset

function serialized() {
  const le32 = (v) => {
    const b = Buffer.alloc(4)
    b.writeInt32LE(v)
    return b
  }
  const le64 = (v) => {
    const b = Buffer.alloc(8)
    b.writeBigInt64LE(BigInt(v))
    return b
  }
  const cstr = (s) => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.alloc(1)])
  const named = (name, rest) => {
    const n = Buffer.from(name, 'utf8')
    const pad = (4 - (n.length % 4)) % 4
    return Buffer.concat([le32(n.length), n, Buffer.alloc(pad), rest])
  }
  const objects = [
    { id: 1, cls: 21, data: named('Bronze', Buffer.alloc(48, 0x11)) },
    { id: 2, cls: 28, data: named('Noise', Buffer.alloc(96, 0x22)) },
    { id: 3, cls: 114, data: Buffer.alloc(40, 0x33) },
    { id: 4, cls: 43, data: named('Wedge', Buffer.alloc(200, 0x44)) }
  ]
  const types = [21, 28, 114, 43]
  const parts = [cstr('2022.3.1f1'), le32(19), Buffer.from([0]), le32(types.length)]
  for (const c of types) {
    parts.push(le32(c), Buffer.from([0]), Buffer.from([c === 114 ? 0 : 0xff, c === 114 ? 0 : 0xff]))
    if (c === 114) parts.push(Buffer.alloc(16, 0xab))
    parts.push(Buffer.alloc(16, c))
  }
  parts.push(le32(objects.length))
  let meta = Buffer.concat(parts)
  const headerLen = 48
  let dataOff = 0
  const entries = []
  objects.forEach((o, i) => {
    let pad = 0
    while ((headerLen + meta.length + Buffer.concat(entries).length + pad) % 4) pad++
    entries.push(Buffer.alloc(pad), le64(o.id), le64(dataOff), le32(o.data.length), le32(i))
    dataOff += Math.ceil(o.data.length / 8) * 8
  })
  meta = Buffer.concat([meta, ...entries, le32(1), le32(0), le64(4), le32(1), Buffer.from([0]), Buffer.alloc(16, 0x21), le32(3), cstr('Library/unity default resources'), le32(0), cstr('')])
  const dataOffset = Math.ceil((headerLen + meta.length) / 16) * 16
  const data = Buffer.alloc(dataOff)
  let p = 0
  for (const o of objects) {
    o.data.copy(data, p)
    p += Math.ceil(o.data.length / 8) * 8
  }
  const total = dataOffset + data.length
  const head = Buffer.alloc(headerLen)
  head.writeUInt32BE(22, 8)
  head[16] = 0
  head.writeUInt32BE(meta.length, 20)
  head.writeBigInt64BE(BigInt(total), 24)
  head.writeBigInt64BE(BigInt(dataOffset), 32)
  return Buffer.concat([head, meta, Buffer.alloc(dataOffset - headerLen - meta.length), data])
}

// ------------------------------------------------------------------------------------------------ PNG

function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x, y)
      raw.set([r, g, b, a], y * (w * 4 + 1) + 1 + x * 4)
    }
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

/** A shaded ball in a material's colour (the package preview Unity would store). */
function ballPreview(color) {
  const s = 64
  return png(s, s, (x, y) => {
    const dx = (x - s / 2 + 0.5) / (s / 2 - 3)
    const dy = (y - s / 2 + 0.5) / (s / 2 - 3)
    const d = dx * dx + dy * dy
    if (d > 1) return [0, 0, 0, 0]
    const nz = Math.sqrt(1 - d)
    const light = Math.max(0, -dx * 0.4 - dy * 0.5 + nz * 0.77)
    const spec = Math.pow(Math.max(0, light), 24) * 0.6
    return color.slice(0, 3).map((c) => Math.min(255, Math.round((c * (0.25 + 0.75 * light) + spec) * 255))).concat([255])
  })
}

const checker = () => png(32, 32, (x, y) => (((x >> 3) + (y >> 3)) % 2 ? [200, 160, 110, 255] : [120, 84, 52, 255]))

function scenePreview() {
  return png(64, 64, (x, y) => {
    if (y > 40) return [107, 143, 92, 255]
    if (Math.hypot(x - 32, y - 34) < 8) return [51, 115, 230, 255]
    if (x > 10 && x < 22 && y > 28 && y <= 40) return [219, 51, 46, 255]
    return [150 + y, 180 + y, 220, 255]
  })
}

// ---------------------------------------------------------------------------------------------- tar

function tar(files) {
  const blocks = []
  for (const [name, data] of files) {
    const hdr = Buffer.alloc(512)
    hdr.write(name, 0, 'utf8')
    const oct = (v, len) => v.toString(8).padStart(len - 1, '0') + '\0'
    const isDir = data == null
    hdr.write(oct(isDir ? 0o755 : 0o644, 8), 100)
    hdr.write(oct(0, 8), 108)
    hdr.write(oct(0, 8), 116)
    hdr.write(oct(isDir ? 0 : data.length, 12), 124)
    hdr.write(oct(1700000000, 12), 136)
    hdr[156] = isDir ? 53 : 48
    hdr.write('ustar\0', 257)
    hdr.write('00', 263)
    hdr.fill(32, 148, 156)
    let sum = 0
    for (const x of hdr) sum += x
    hdr.write(sum.toString(8).padStart(6, '0') + '\0 ', 148)
    blocks.push(hdr)
    if (!isDir) {
      blocks.push(data)
      const pad = (512 - (data.length % 512)) % 512
      if (pad) blocks.push(Buffer.alloc(pad))
    }
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

// ---------------------------------------------------------------------------------------------- write

mkdirSync(SAMPLES, { recursive: true })
const lamp = lampPrefab()
const sceneText = scene(lamp)
const animText = anim()
const ctrlText = controller()
const rotator = `using UnityEngine;\n\nnamespace Demo\n{\n    /// <summary>Spins the object around an axis.</summary>\n    public class Rotator : MonoBehaviour\n    {\n        public float degreesPerSecond = 45f;\n        public Vector3 axis = Vector3.up;\n        public string label = "";\n\n        void Update() => transform.Rotate(axis, degreesPerSecond * Time.deltaTime);\n    }\n}\n`
const write = (rel, data) => {
  const p = join(SAMPLES, rel)
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, data)
}

write('sample.unity', sceneText)
write('sample.prefab', lamp.text)
write('sample.mat', material('Wood'))
write('sample.mat.meta', nativeMeta(guidOf('Materials/Wood.mat')))
write('sample.anim', animText)
write('sample.controller', ctrlText)
write('sample-binary.asset', serialized())

// Project folder for the companion (📁) test: materials, prefab and .meta files the scene refers to.
const projectFiles = []
for (const name of Object.keys(MATERIALS)) {
  projectFiles.push([`Assets/Materials/${name}.mat`, material(name)])
  projectFiles.push([`Assets/Materials/${name}.mat.meta`, nativeMeta(guidOf(`Materials/${name}.mat`))])
}
projectFiles.push(['Assets/Prefabs/LampPost.prefab', lamp.text])
projectFiles.push(['Assets/Prefabs/LampPost.prefab.meta', meta(guidOf('Prefabs/LampPost.prefab'), 'PrefabImporter')])
projectFiles.push(['Assets/Scripts/Rotator.cs.meta', `fileFormatVersion: 2\nguid: ${guidOf('Scripts/Rotator.cs')}\nMonoImporter:\n  externalObjects: {}\n  serializedVersion: 2\n  defaultReferences: []\n  executionOrder: 0\n  icon: {instanceID: 0}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`])
projectFiles.push(['Assets/Scripts/Rotator.cs', rotator])
for (const [rel, data] of projectFiles) {
  const p = join(PROJECT, rel)
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, data)
}

// The package
const texMeta = `fileFormatVersion: 2\nguid: ${guidOf('Textures/Checker.png')}\nTextureImporter:\n  internalIDToNameTable: []\n  externalObjects: {}\n  serializedVersion: 12\n  mipmaps:\n    mipMapMode: 0\n    enableMipMap: 1\n    sRGBTexture: 1\n  isReadable: 0\n  maxTextureSize: 2048\n  textureSettings:\n    serializedVersion: 2\n    filterMode: 0\n    aniso: 1\n    wrapU: 0\n  textureType: 0\n  textureShape: 1\n  alphaUsage: 1\n  textureCompression: 1\n  spriteMode: 0\n  spritePixelsToUnits: 100\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n`
const assets = [
  { path: 'Assets/Demo', folder: true },
  { path: 'Assets/Demo/Scenes', folder: true },
  { path: 'Assets/Demo/Scenes/Demo.unity', key: 'Scenes/Demo.unity', data: sceneText, meta: meta(guidOf('Scenes/Demo.unity'), 'DefaultImporter'), preview: scenePreview() },
  { path: 'Assets/Demo/Prefabs/LampPost.prefab', key: 'Prefabs/LampPost.prefab', data: lamp.text, meta: meta(guidOf('Prefabs/LampPost.prefab'), 'PrefabImporter'), preview: ballPreview(MATERIALS.Lamp.color) },
  ...Object.keys(MATERIALS).map((name) => ({ path: `Assets/Demo/Materials/${name}.mat`, key: `Materials/${name}.mat`, data: material(name), meta: nativeMeta(guidOf(`Materials/${name}.mat`)), preview: ballPreview(MATERIALS[name].color) })),
  { path: 'Assets/Demo/Animations/Bob.anim', key: 'Animations/Bob.anim', data: animText, meta: nativeMeta(guidOf('Animations/Bob.anim')).replace('2100000', '7400000') },
  { path: 'Assets/Demo/Animations/Door.controller', key: 'Animations/Door.controller', data: ctrlText, meta: nativeMeta(guidOf('Animations/Door.controller')).replace('2100000', '9100000') },
  { path: 'Assets/Demo/Scripts/Rotator.cs', key: 'Scripts/Rotator.cs', data: rotator, meta: projectFiles.find(([p]) => p.endsWith('Rotator.cs.meta'))[1] },
  { path: 'Assets/Demo/Textures/Checker.png', key: 'Textures/Checker.png', data: checker(), meta: texMeta, preview: checker() },
  { path: 'Assets/Demo/Data/Bronze.asset', key: 'Data/Bronze.asset', data: serialized(), meta: nativeMeta(guidOf('Data/Bronze.asset')) }
]
const entries = []
for (const a of assets) {
  const guid = a.folder ? guidOf(`folder:${a.path}`) : guidOf(a.key)
  entries.push([`${guid}/`, null])
  if (!a.folder) entries.push([`${guid}/asset`, Buffer.from(a.data)])
  entries.push([`${guid}/asset.meta`, Buffer.from(a.meta ?? `fileFormatVersion: 2\nguid: ${guid}\nfolderAsset: yes\nDefaultImporter:\n  externalObjects: {}\n  userData: \n`)])
  entries.push([`${guid}/pathname`, Buffer.from(`${a.path}\n00`)])
  if (a.preview) entries.push([`${guid}/preview.png`, a.preview])
}
const pkg = gzipSync(tar(entries), { level: 9, mtime: 0 })
// gzip header: fixed mtime and OS byte so the bytes are reproducible
pkg.writeUInt32LE(0, 4)
pkg[9] = 255
write('sample.unitypackage', pkg)

// Damaged copies
write('broken.unity', `${HEAD}--- !u!`)
const broken = Buffer.from(pkg.subarray(0, Math.floor(pkg.length * 0.4)))
for (let i = 40; i < broken.length; i += 97) broken[i] ^= 0x5a
write('broken.unitypackage', broken)

console.log(`wrote Unity samples (package ${pkg.length} bytes, scene ${sceneText.length} bytes)`)
