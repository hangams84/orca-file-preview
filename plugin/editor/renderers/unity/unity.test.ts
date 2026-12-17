import { assert, test } from 'orca/testing'
import { clipInfo, controllerInfo, evaluate } from './anim.ts'
import { gunzip, readPackage, readTar } from './package.ts'
import { assetKind, buildHierarchy, instanceTrs, materialInfo, toRightHanded, transformTrs } from './scene.ts'
import { looksSerialized, readSerialized, unityGuid } from './serialized.ts'
import { isList, isMap, parseInline, parseUnityYaml, ref, str } from './yaml.ts'

const HEAD = '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n'

const SCENE =
  HEAD +
  `--- !u!29 &1
OcclusionCullingSettings:
  m_ObjectHideFlags: 0
--- !u!1 &100
GameObject:
  m_ObjectHideFlags: 0
  serializedVersion: 6
  m_Component:
  - component: {fileID: 101}
  - component: {fileID: 102}
  - component: {fileID: 103}
  m_Layer: 0
  m_Name: Red Cube
  m_TagString: Untagged
  m_IsActive: 1
--- !u!4 &101
Transform:
  m_GameObject: {fileID: 100}
  m_LocalRotation: {x: 0, y: 0.38268343, z: 0, w: 0.9238795}
  m_LocalPosition: {x: 1, y: 0.5, z: 2}
  m_LocalScale: {x: 1, y: 1, z: 1}
  m_Children:
  - {fileID: 201}
  m_Father: {fileID: 0}
--- !u!33 &102
MeshFilter:
  m_GameObject: {fileID: 100}
  m_Mesh: {fileID: 10202, guid: 0000000000000000e000000000000000, type: 0}
--- !u!23 &103
MeshRenderer:
  m_GameObject: {fileID: 100}
  m_Enabled: 1
  m_Materials:
  - {fileID: 2100000, guid: 11111111111111111111111111111111, type: 2}
--- !u!1 &200
GameObject:
  m_Component:
  - component: {fileID: 201}
  m_Name: 'Child: "quoted"'
  m_IsActive: 0
--- !u!4 &201
Transform:
  m_GameObject: {fileID: 200}
  m_LocalPosition: {x: 0, y: 1, z: 0}
  m_Children: []
  m_Father: {fileID: 101}
--- !u!1001 &300
PrefabInstance:
  m_ObjectHideFlags: 0
  serializedVersion: 2
  m_Modification:
    serializedVersion: 3
    m_TransformParent: {fileID: 0}
    m_Modifications:
    - target: {fileID: 400, guid: 22222222222222222222222222222222, type: 3}
      propertyPath: m_Name
      value: Lamp Post
      objectReference: {fileID: 0}
    - target: {fileID: 400, guid: 22222222222222222222222222222222, type: 3}
      propertyPath: m_LocalPosition.x
      value: -3
      objectReference: {fileID: 0}
    m_RemovedComponents: []
  m_SourcePrefab: {fileID: 100100000, guid: 22222222222222222222222222222222, type: 3}
--- !u!4 &301 stripped
Transform:
  m_CorrespondingSourceObject: {fileID: 400, guid: 22222222222222222222222222222222, type: 3}
  m_PrefabInstance: {fileID: 300}
--- !u!1660057539 &9999
SceneRoots:
  m_Roots:
  - {fileID: 301}
  - {fileID: 101}
`

test('unity yaml: documents, flow maps, quoted strings, indentless sequences', () => {
  const f = parseUnityYaml(SCENE)
  assert.equal(f.tagged, true)
  assert.equal(f.docs.length, 10)
  const go = f.byId.get('100')!
  assert.equal(go.type, 'GameObject')
  assert.equal(go.classId, 1)
  assert.equal(str(go.body.m_Name), 'Red Cube')
  const comps = go.body.m_Component
  assert.ok(isList(comps) && comps.length === 3)
  assert.deepEqual(ref((comps as never[])[1]['component']), { fileID: '102' })
  assert.equal(str(f.byId.get('200')!.body.m_Name), 'Child: "quoted"')
  assert.equal(f.byId.get('301')!.stripped, true)
  const mr = f.byId.get('103')!
  assert.deepEqual(ref((mr.body.m_Materials as never[])[0]), { fileID: '2100000', guid: '11111111111111111111111111111111', type: '2' })
  assert.deepEqual(parseInline("{a: 'x, y', b: [1, 2, {c: d}], e: \"q\\\"\"}"), Object.assign(Object.create(null), { a: 'x, y', b: ['1', '2', Object.assign(Object.create(null), { c: 'd' })], e: 'q"' }))
})

test('unity yaml: wrapped plain strings, block scalars, broken lines do not stall', () => {
  const t = HEAD + '--- !u!114 &1\nMonoBehaviour:\n  m_Text: first part\n    second part\n\n    third\n  m_Block: |\n    line one\n    line two\n  m_Next: 5\n      stray deeper\n  - orphan item\n  m_Last: {a: 1\n    , b: 2}\n'
  const f = parseUnityYaml(t)
  const b = f.docs[0].body
  assert.equal(str(b.m_Text), 'first part second part\nthird')
  assert.equal(str(b.m_Block), 'line one\nline two')
  assert.ok(isMap(b.m_Last) && b.m_Last.b === '2')
  // garbage
  const g = parseUnityYaml(HEAD + '--- !u!1 &5\nGameObject:\n  {{{{\n  ]]]: x\n  - - -\n  "unterminated\n')
  assert.equal(g.docs.length, 1)
})

test('unity scene: hierarchy from m_Father/m_Children, SceneRoots order, prefab instance', () => {
  const f = parseUnityYaml(SCENE)
  assert.equal(assetKind(f), 'scene')
  const hier = buildHierarchy(f, (g) => (g === '22222222222222222222222222222222' ? 'LampPost' : undefined))
  assert.equal(hier.roots.length, 2)
  assert.equal(hier.roots[0].kind, 'prefab')
  assert.equal(hier.roots[0].name, 'Lamp Post')
  assert.equal(hier.roots[1].name, 'Red Cube')
  assert.equal(hier.roots[1].children[0].name, 'Child: "quoted"')
  assert.equal(hier.roots[1].children[0].active, false)
  assert.deepEqual(hier.roots[1].components.map((c) => c.type), ['Transform', 'MeshFilter', 'MeshRenderer'])
  const p = hier.prefabs[0]
  assert.equal(p.source?.guid, '22222222222222222222222222222222')
  assert.equal(p.modifications.length, 2)
  assert.deepEqual(instanceTrs(p).position, [-3, 0, 0])
})

test('unity scene: cycles in m_Father do not hang', () => {
  const t = HEAD + '--- !u!1 &1\nGameObject:\n  m_Component:\n  - component: {fileID: 2}\n  m_Name: A\n--- !u!4 &2\nTransform:\n  m_GameObject: {fileID: 1}\n  m_Father: {fileID: 4}\n--- !u!1 &3\nGameObject:\n  m_Component:\n  - component: {fileID: 4}\n  m_Name: B\n--- !u!4 &4\nTransform:\n  m_GameObject: {fileID: 3}\n  m_Father: {fileID: 2}\n'
  const hier = buildHierarchy(parseUnityYaml(t))
  assert.ok(hier.roots.length >= 1)
})

test('unity transforms: left-handed to right-handed', () => {
  const f = parseUnityYaml(SCENE)
  const t = toRightHanded(transformTrs(f.byId.get('101')))
  assert.deepEqual(t.position, [1, 0.5, -2])
  assert.deepEqual(t.rotation, [-0, -0.38268343, 0, 0.9238795])
})

test('unity material: colours, floats, textures (serializedVersion 3 and 2)', () => {
  const t =
    HEAD +
    `--- !u!21 &2100000
Material:
  m_Name: Brick
  m_Shader: {fileID: 46, guid: 0000000000000000f000000000000000, type: 0}
  m_ShaderKeywords: _EMISSION _NORMALMAP
  m_SavedProperties:
    serializedVersion: 3
    m_TexEnvs:
    - _MainTex:
        m_Texture: {fileID: 2800000, guid: 33333333333333333333333333333333, type: 3}
        m_Scale: {x: 2, y: 2}
        m_Offset: {x: 0, y: 0.5}
    m_Floats:
    - _Glossiness: 0.25
    - _Metallic: 0.1
    m_Colors:
    - _Color: {r: 0.8, g: 0.2, b: 0.1, a: 1}
`
  const f = parseUnityYaml(t)
  assert.equal(assetKind(f), 'material')
  const m = materialInfo(f.docs[0])
  assert.equal(m.name, 'Brick')
  assert.deepEqual(m.main, [0.8, 0.2, 0.1, 1])
  assert.equal(m.smoothness, 0.25)
  assert.equal(m.textures[0].texture?.guid, '33333333333333333333333333333333')
  assert.deepEqual(m.textures[0].scale, [2, 2])
  assert.deepEqual(m.keywords, ['_EMISSION', '_NORMALMAP'])
  const old = parseUnityYaml(HEAD + '--- !u!21 &1\nMaterial:\n  m_Name: Old\n  m_SavedProperties:\n    serializedVersion: 2\n    m_Colors:\n    - first:\n        name: _Color\n      second: {r: 0, g: 1, b: 0, a: 0.5}\n')
  assert.deepEqual(materialInfo(old.docs[0]).main, [0, 1, 0, 0.5])
})

test('unity animation clip: curves, length, hermite evaluation', () => {
  const t =
    HEAD +
    `--- !u!74 &7400000
AnimationClip:
  m_Name: Bounce
  m_SampleRate: 30
  m_PositionCurves:
  - curve:
      serializedVersion: 2
      m_Curve:
      - serializedVersion: 3
        time: 0
        value: {x: 0, y: 0, z: 0}
        inSlope: {x: 0, y: 0, z: 0}
        outSlope: {x: 0, y: 0, z: 0}
      - serializedVersion: 3
        time: 1
        value: {x: 0, y: 2, z: 0}
        inSlope: {x: 0, y: 0, z: 0}
        outSlope: {x: 0, y: 0, z: 0}
    path: Ball
  m_FloatCurves:
  - curve:
      m_Curve:
      - time: 0
        value: 1
        inSlope: Infinity
        outSlope: Infinity
      - time: 0.5
        value: 0
        inSlope: 0
        outSlope: 0
    attribute: m_Enabled
    path: Ball
    classID: 23
  m_AnimationClipSettings:
    m_StartTime: 0
    m_StopTime: 1
    m_LoopTime: 1
`
  const f = parseUnityYaml(t)
  assert.equal(assetKind(f), 'anim')
  const c = clipInfo(f.docs[0])
  assert.equal(c.name, 'Bounce')
  assert.equal(c.length, 1)
  assert.equal(c.loop, true)
  assert.equal(c.curves.length, 2)
  assert.equal(c.curves[0].keys.length, 2)
  assert.equal(c.plot.length, 4)
  const y = c.plot[1].keys
  assert.ok(Math.abs(evaluate(y, 0.5) - 1) < 1e-9)
  assert.equal(evaluate(c.plot[3].keys, 0.25), 1) // infinite slope: step
})

test('unity animator controller: layers, states, transitions', () => {
  const t =
    HEAD +
    `--- !u!91 &9100000
AnimatorController:
  m_Name: Door
  m_AnimatorParameters:
  - m_Name: Open
    m_Type: 4
    m_DefaultBool: 0
  m_AnimatorLayers:
  - serializedVersion: 5
    m_Name: Base Layer
    m_StateMachine: {fileID: 1107000}
    m_DefaultWeight: 0
--- !u!1107 &1107000
AnimatorStateMachine:
  m_Name: Base Layer
  m_ChildStates:
  - serializedVersion: 1
    m_State: {fileID: 1102001}
    m_Position: {x: 200, y: 0, z: 0}
  - serializedVersion: 1
    m_State: {fileID: 1102002}
    m_Position: {x: 200, y: 120, z: 0}
  m_DefaultState: {fileID: 1102001}
  m_EntryPosition: {x: 0, y: 0, z: 0}
--- !u!1102 &1102001
AnimatorState:
  m_Name: Closed
  m_Speed: 1
  m_Transitions:
  - {fileID: 1101001}
--- !u!1102 &1102002
AnimatorState:
  m_Name: Opened
  m_Speed: 1
  m_Transitions: []
--- !u!1101 &1101001
AnimatorStateTransition:
  m_Conditions:
  - m_ConditionMode: 1
    m_ConditionEvent: Open
    m_EventTreshold: 0
  m_DstState: {fileID: 1102002}
  m_TransitionDuration: 0.25
`
  const f = parseUnityYaml(t)
  assert.equal(assetKind(f), 'controller')
  const info = controllerInfo(f, f.docs[0], () => '')
  assert.equal(info.parameters[0].type, 'Bool')
  assert.equal(info.layers[0].machine?.states.length, 2)
  assert.equal(info.layers[0].machine?.defaultState, '1102001')
  const tr0 = info.layers[0].machine!.states[0].transitions[0]
  assert.equal(tr0.to, '1102002')
  assert.equal(tr0.conditions[0].mode, 'is true')
})

/** A version-22 SerializedFile with one type and two objects (little-endian metadata). */
function serializedFile(version = 22): Uint8Array {
  const meta: number[] = []
  const push32 = (v: number) => meta.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255)
  const push64 = (v: number) => {
    push32(v)
    push32(0)
  }
  for (const c of '2022.3.1f1\0') meta.push(c.charCodeAt(0))
  push32(19) // platform
  meta.push(0) // no type trees
  push32(1) // types
  push32(21) // Material
  meta.push(0) // stripped
  meta.push(0xff, 0xff) // script index -1
  for (let i = 0; i < 16; i++) meta.push(0)
  push32(2) // objects
  const headerLen = 48
  const objs = [
    [1, 0, 20],
    [2, 32, 8]
  ]
  // align then entries
  const entries = (base: number) => {
    const out: number[] = []
    for (const [id, off, size] of objs) {
      while ((base + meta.length + out.length) % 4) out.push(0)
      const p = (v: number) => out.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255)
      p(id)
      p(0)
      p(off)
      p(0)
      p(size)
      p(0)
    }
    return out
  }
  meta.push(...entries(headerLen))
  push32(0) // script types
  push32(1) // externals
  meta.push(0)
  for (let i = 0; i < 16; i++) meta.push(0x21)
  push32(3)
  for (const c of 'Library/unity default resources\0') meta.push(c.charCodeAt(0))
  push32(0) // ref types
  meta.push(0) // user info
  void push64
  const dataOffset = Math.ceil((headerLen + meta.length) / 16) * 16
  const data = new Uint8Array(64)
  new DataView(data.buffer).setInt32(0, 5, true)
  data.set([...'Brick'].map((c) => c.charCodeAt(0)), 4)
  const total = dataOffset + data.length
  const out = new Uint8Array(total)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0, false)
  dv.setUint32(4, 0, false)
  dv.setUint32(8, version, false)
  dv.setUint32(12, 0, false)
  out[16] = 0
  dv.setUint32(20, meta.length, false)
  dv.setBigInt64(24, BigInt(total), false)
  dv.setBigInt64(32, BigInt(dataOffset), false)
  out.set(meta, headerLen)
  out.set(data, dataOffset)
  return out
}

test('unity binary SerializedFile: header, types, objects, externals, names', () => {
  const b = serializedFile()
  assert.equal(looksSerialized(b), true)
  const info = readSerialized(b)
  assert.equal(info.version, 22)
  assert.equal(info.unityVersion, '2022.3.1f1')
  assert.equal(info.platform, 19)
  assert.equal(info.types[0].classId, 21)
  assert.equal(info.objects.length, 2)
  assert.equal(info.objects[0].name, 'Brick')
  assert.equal(info.objects[1].pathId, 2n)
  assert.equal(info.externals[0].path, 'Library/unity default resources')
  assert.equal(info.externals[0].guid, '12'.repeat(16))
  assert.equal(info.partial, undefined)
  // cut off: header still read, the rest reported
  const cut = readSerialized(b.subarray(0, 90))
  assert.ok(cut.partial)
  assert.equal(unityGuid(new Uint8Array([0x10, 0x32])), '0123')
})

function tar(files: [string, Uint8Array][]): Uint8Array {
  const blocks: Uint8Array[] = []
  for (const [name, data] of files) {
    const hdr = new Uint8Array(512)
    hdr.set(new TextEncoder().encode(name))
    const oct = (v: number, len: number) => v.toString(8).padStart(len - 1, '0') + '\0'
    hdr.set(new TextEncoder().encode(oct(0o644, 8)), 100)
    hdr.set(new TextEncoder().encode(oct(data.length, 12)), 124)
    hdr.set(new TextEncoder().encode(oct(0, 12)), 136)
    hdr[156] = 48
    hdr.set(new TextEncoder().encode('ustar\0' + '00'), 257)
    for (let i = 148; i < 156; i++) hdr[i] = 32
    let sum = 0
    for (const x of hdr) sum += x
    hdr.set(new TextEncoder().encode(sum.toString(8).padStart(6, '0') + '\0 '), 148)
    blocks.push(hdr)
    const body = new Uint8Array(Math.ceil(data.length / 512) * 512)
    body.set(data)
    blocks.push(body)
  }
  blocks.push(new Uint8Array(1024))
  const out = new Uint8Array(blocks.reduce((s, b) => s + b.length, 0))
  let o = 0
  for (const b of blocks) {
    out.set(b, o)
    o += b.length
  }
  return out
}

test('unitypackage: gzip tar with GUID folders, pathnames, damaged tails', async () => {
  const enc = (s: string) => new TextEncoder().encode(s)
  const t = tar([
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/asset', enc(SCENE)],
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/pathname', enc('Assets/Scenes/Demo.unity\n00')],
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/asset.meta', enc('fileFormatVersion: 2\nguid: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n')],
    ['bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/pathname', enc('Assets/Scenes')]
  ])
  const gz = new Uint8Array(await new Response(new Blob([t as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
  const raw = await gunzip(gz, 1 << 24)
  const pkg = readPackage(raw)
  assert.equal(pkg.damaged, null)
  assert.equal(pkg.assets.length, 2)
  const scene = pkg.byGuid.get('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')!
  assert.equal(scene.path, 'Assets/Scenes/Demo.unity')
  assert.equal(scene.folder, false)
  assert.equal(pkg.byGuid.get('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')!.folder, true)
  // limit
  let threw = false
  try {
    await gunzip(gz, 100)
  } catch {
    threw = true
  }
  assert.ok(threw)
  // damaged: header checksum
  const bad = t.slice()
  bad[10] ^= 0xff
  assert.ok(readTar(bad).damaged)
  // cut off
  assert.ok(readTar(t.subarray(0, 700)).damaged)
})
