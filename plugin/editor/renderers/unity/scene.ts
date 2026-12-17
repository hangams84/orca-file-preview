/** What a Unity scene or prefab holds: the GameObject hierarchy (from Transform/RectTransform
 *  m_Father/m_Children), each object's components, PrefabInstances with their source prefab and
 *  modifications, and material properties. Pure data, no DOM. */
import { className, SCENE_SETTINGS } from './classes.ts'
import { get, isList, isMap, num, ref, str, type Ref, type UnityDoc, type UnityFile, type YMap, type YValue } from './yaml.ts'

export type AssetKind = 'scene' | 'prefab' | 'material' | 'anim' | 'controller' | 'asset'

/** The main kind of a Unity YAML file, from the classes it holds (the suffix is not known for text documents). */
export function assetKind(file: UnityFile): AssetKind {
  let go = 0
  let settings = false
  let mat = 0
  let clip = 0
  let ctrl = 0
  for (const d of file.docs) {
    const t = d.type
    if (d.classId === 1 || t === 'GameObject') go++
    else if (SCENE_SETTINGS.has(d.classId) || t === 'RenderSettings' || t === 'OcclusionCullingSettings') settings = true
    else if (d.classId === 21 || t === 'Material') mat++
    else if (d.classId === 74 || t === 'AnimationClip') clip++
    else if (d.classId === 91 || t === 'AnimatorController') ctrl++
  }
  if (settings) return 'scene'
  if (go) return 'prefab'
  if (ctrl) return 'controller'
  if (clip) return 'anim'
  if (mat) return 'material'
  // a scene that holds only prefab instances
  if (file.docs.some((d) => d.classId === 1001 && isMap(d.body.m_Modification))) return 'prefab'
  return 'asset'
}

export function docClass(d: UnityDoc): string {
  return d.type || className(d.classId)
}

/** A readable label for any document: its m_Name (or its GameObject's), class and file id. */
export function docLabel(d: UnityDoc, file: UnityFile): string {
  const name = str(d.body.m_Name) || ownerName(d, file)
  return name ? `${name} (${docClass(d)})` : docClass(d)
}

function ownerName(d: UnityDoc, file: UnityFile): string {
  const go = ref(d.body.m_GameObject)
  if (!go) return ''
  const g = file.byId.get(go.fileID)
  return g ? str(g.body.m_Name) : ''
}

export interface Modification {
  target: Ref | null
  propertyPath: string
  value: string
  objectReference: Ref | null
}

export interface PrefabInstanceInfo {
  doc: UnityDoc
  source: Ref | null
  /** The transform it is parented to (fileID in this file; '0' for a root). */
  parentTransform: string
  name: string
  modifications: Modification[]
  removedComponents: number
  addedGameObjects: number
  addedComponents: number
}

export interface SceneNode {
  /** GameObject fileID, or the PrefabInstance's for prefab nodes. */
  id: string
  name: string
  kind: 'object' | 'prefab'
  active: boolean
  go?: UnityDoc
  transform?: UnityDoc
  components: UnityDoc[]
  children: SceneNode[]
  prefab?: PrefabInstanceInfo
}

export interface Hierarchy {
  roots: SceneNode[]
  nodes: Map<string, SceneNode>
  prefabs: PrefabInstanceInfo[]
  /** Transform fileID (also stripped ones) → node. */
  byTransform: Map<string, SceneNode>
  objectCount: number
}

const isTransform = (d: UnityDoc) => d.classId === 4 || d.classId === 224 || d.type === 'Transform' || d.type === 'RectTransform'

export function prefabInfo(d: UnityDoc): PrefabInstanceInfo | null {
  const mod = d.body.m_Modification
  if (!isMap(mod)) return null
  const source = ref(d.body.m_SourcePrefab) ?? ref(d.body.m_ParentPrefab)
  if (d.body.m_IsPrefabAsset === '1' || d.body.m_IsPrefabParent === '1') return null
  const mods: Modification[] = []
  const list = mod.m_Modifications
  if (isList(list)) {
    for (const m of list) {
      if (!isMap(m)) continue
      mods.push({ target: ref(m.target), propertyPath: str(m.propertyPath), value: str(m.value), objectReference: ref(m.objectReference) })
    }
  }
  const count = (v: YValue | undefined) => (isList(v) ? v.length : 0)
  const nameMod = mods.find((m) => m.propertyPath === 'm_Name')
  return {
    doc: d,
    source,
    parentTransform: ref(mod.m_TransformParent)?.fileID ?? '0',
    name: nameMod?.value ?? '',
    modifications: mods,
    removedComponents: count(mod.m_RemovedComponents),
    addedGameObjects: count(mod.m_AddedGameObjects),
    addedComponents: count(mod.m_AddedComponents)
  }
}

/** Components of a GameObject: `m_Component: - component: {fileID: …}` (old files: `- 4: {fileID: …}`). */
export function componentRefs(go: UnityDoc): string[] {
  const list = go.body.m_Component
  if (!isList(list)) return []
  const out: string[] = []
  for (const item of list) {
    if (!isMap(item)) continue
    const r = ref(item.component) ?? Object.values(item).map(ref).find((x) => x) ?? null
    if (r && r.fileID !== '0') out.push(r.fileID)
  }
  return out
}

export function buildHierarchy(file: UnityFile, prefabName?: (guid: string) => string | undefined): Hierarchy {
  const nodes = new Map<string, SceneNode>()
  const byTransform = new Map<string, SceneNode>()
  const transformOf = new Map<string, UnityDoc>()
  const strippedToInstance = new Map<string, string>()
  for (const d of file.docs) {
    if (!isTransform(d)) continue
    if (d.stripped) {
      const inst = ref(d.body.m_PrefabInstance) ?? ref(d.body.m_PrefabInternal)
      if (inst) strippedToInstance.set(d.fileId, inst.fileID)
      continue
    }
    const go = ref(d.body.m_GameObject)
    if (go && !transformOf.has(go.fileID)) transformOf.set(go.fileID, d)
  }
  const prefabs: PrefabInstanceInfo[] = []
  let objectCount = 0
  for (const d of file.docs) {
    if ((d.classId === 1 || d.type === 'GameObject') && !d.stripped) {
      objectCount++
      const t = transformOf.get(d.fileId)
      const components = componentRefs(d)
        .map((id) => file.byId.get(id))
        .filter((c): c is UnityDoc => !!c)
      const node: SceneNode = {
        id: d.fileId,
        name: str(d.body.m_Name) || '(GameObject)',
        kind: 'object',
        active: d.body.m_IsActive !== '0',
        go: d,
        transform: t,
        components,
        children: []
      }
      nodes.set(d.fileId, node)
      if (t) byTransform.set(t.fileId, node)
    } else if (d.classId === 1001 || d.type === 'PrefabInstance' || d.type === 'Prefab') {
      const info = prefabInfo(d)
      if (!info) continue
      prefabs.push(info)
      const name = info.name || (info.source?.guid ? prefabName?.(info.source.guid) : undefined) || 'Prefab'
      info.name = name
      const node: SceneNode = { id: d.fileId, name, kind: 'prefab', active: true, components: [], children: [], prefab: info }
      nodes.set(d.fileId, node)
    }
  }
  for (const [stripped, inst] of strippedToInstance) {
    const n = nodes.get(inst)
    if (n) byTransform.set(stripped, n)
  }
  // Parents
  const parentOf = new Map<SceneNode, SceneNode | null>()
  for (const n of nodes.values()) {
    let parentT = '0'
    if (n.kind === 'object') parentT = ref(n.transform?.body.m_Father)?.fileID ?? '0'
    else parentT = n.prefab!.parentTransform
    const p = parentT !== '0' ? byTransform.get(parentT) : undefined
    parentOf.set(n, p && p !== n ? p : null)
  }
  // Break cycles: walk up from each node; a node that reaches itself becomes a root.
  for (const n of nodes.values()) {
    const seen = new Set<SceneNode>([n])
    let p = parentOf.get(n) ?? null
    let steps = 0
    while (p && steps++ < 10000) {
      if (seen.has(p)) {
        parentOf.set(n, null)
        break
      }
      seen.add(p)
      p = parentOf.get(p) ?? null
    }
  }
  // Children in m_Children order, then the rest in file order.
  const childOrder = (n: SceneNode): SceneNode[] => {
    const out: SceneNode[] = []
    const seen = new Set<SceneNode>()
    const list = n.transform?.body.m_Children
    if (isList(list)) {
      for (const c of list) {
        const r = ref(c)
        const child = r ? byTransform.get(r.fileID) : undefined
        if (child && parentOf.get(child) === n && !seen.has(child)) {
          seen.add(child)
          out.push(child)
        }
      }
    }
    return out
  }
  const roots: SceneNode[] = []
  const kids = new Map<SceneNode, SceneNode[]>()
  for (const n of nodes.values()) {
    const p = parentOf.get(n)
    if (!p) roots.push(n)
    else {
      const l = kids.get(p)
      if (l) l.push(n)
      else kids.set(p, [n])
    }
  }
  for (const n of nodes.values()) {
    const all = kids.get(n)
    if (!all) continue
    const ordered = childOrder(n)
    const inOrder = new Set(ordered)
    n.children = [...ordered, ...all.filter((c) => !inOrder.has(c))]
  }
  // Root order: SceneRoots (Unity 2022+), else m_RootOrder, else file order.
  const sceneRoots = file.docs.find((d) => d.classId === 1660057539 || d.type === 'SceneRoots')
  let ordered = roots
  if (sceneRoots && isList(sceneRoots.body.m_Roots)) {
    const order = new Map<SceneNode, number>()
    sceneRoots.body.m_Roots.forEach((r, i) => {
      const id = ref(r)?.fileID
      if (!id) return
      const n = byTransform.get(id) ?? nodes.get(id)
      if (n && !order.has(n)) order.set(n, i)
    })
    ordered = [...roots].sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9))
  } else {
    const rootOrder = (n: SceneNode) => {
      if (n.kind === 'prefab') {
        const m = n.prefab!.modifications.find((x) => x.propertyPath === 'm_RootOrder')
        return m ? Number(m.value) : 1e9
      }
      const v = num(n.transform?.body.m_RootOrder)
      return Number.isFinite(v) ? v : 1e9
    }
    ordered = [...roots].sort((a, b) => rootOrder(a) - rootOrder(b))
  }
  return { roots: ordered, nodes, prefabs, byTransform, objectCount }
}

// ------------------------------------------------------------------------------------------- transforms

export interface Trs {
  position: [number, number, number]
  rotation: [number, number, number, number]
  scale: [number, number, number]
}

const n0 = (v: YValue | undefined, d: number) => {
  const x = num(v)
  return Number.isFinite(x) ? x : d
}

export function vec3(v: YValue | undefined, d = 0): [number, number, number] {
  if (!isMap(v)) return [d, d, d]
  return [n0(v.x, d), n0(v.y, d), n0(v.z, d)]
}

export function transformTrs(t: UnityDoc | undefined): Trs {
  if (!t) return { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }
  const r = t.body.m_LocalRotation
  const rot: [number, number, number, number] = isMap(r) ? [n0(r.x, 0), n0(r.y, 0), n0(r.z, 0), n0(r.w, 1)] : [0, 0, 0, 1]
  return { position: vec3(t.body.m_LocalPosition, 0), rotation: rot, scale: vec3(t.body.m_LocalScale, 1) }
}

/** The local transform of a prefab instance's root from its modifications (m_LocalPosition.x …). */
export function instanceTrs(info: PrefabInstanceInfo, base?: Trs): Trs {
  const t: Trs = base ? { position: [...base.position], rotation: [...base.rotation], scale: [...base.scale] } : { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }
  const axis: Record<string, number> = { x: 0, y: 1, z: 2, w: 3 }
  for (const m of info.modifications) {
    const mm = /^m_Local(Position|Rotation|Scale)\.([xyzw])$/.exec(m.propertyPath)
    if (!mm) continue
    const v = Number(m.value)
    if (!Number.isFinite(v)) continue
    const i = axis[mm[2]]
    if (mm[1] === 'Position' && i < 3) t.position[i] = v
    else if (mm[1] === 'Scale' && i < 3) t.scale[i] = v
    else if (mm[1] === 'Rotation') t.rotation[i] = v
  }
  return t
}

/** Unity is left-handed (X right, Y up, Z forward); three.js is right-handed with Z towards the viewer.
 *  Mirroring Z: position (x, y, −z), rotation quaternion (−x, −y, z, w). */
export function toRightHanded(t: Trs): Trs {
  const [x, y, z] = t.position
  const [qx, qy, qz, qw] = t.rotation
  return { position: [x, y, -z], rotation: [-qx, -qy, qz, qw], scale: [...t.scale] }
}

// --------------------------------------------------------------------------------------------- materials

export interface TexSlot {
  name: string
  texture: Ref | null
  scale: [number, number]
  offset: [number, number]
}

export interface MaterialInfo {
  name: string
  shader: Ref | null
  keywords: string[]
  renderQueue: number
  colors: { name: string; rgba: [number, number, number, number] }[]
  floats: { name: string; value: number }[]
  ints: { name: string; value: number }[]
  textures: TexSlot[]
  /** The colour to draw it with: _BaseColor (URP/HDRP) or _Color (built-in pipeline). */
  main?: [number, number, number, number]
  metallic?: number
  smoothness?: number
}

/** Property lists are `- _Color: {r: …}` (serializedVersion 3) or `- first: {name: _Color}` / `second: …` (older). */
function props(v: YValue | undefined): [string, YValue][] {
  if (!isList(v)) return []
  const out: [string, YValue][] = []
  for (const item of v) {
    if (!isMap(item)) continue
    if ('first' in item && 'second' in item) {
      const f = item.first
      const name = isMap(f) ? str(f.name) : str(f)
      out.push([name, item.second])
    } else {
      const k = Object.keys(item)[0]
      if (k != null) out.push([k, item[k]])
    }
  }
  return out
}

export function materialInfo(d: UnityDoc): MaterialInfo {
  const b = d.body
  const sp = isMap(b.m_SavedProperties) ? b.m_SavedProperties : ({} as YMap)
  const colors = props(sp.m_Colors).map(([name, v]) => {
    const c = isMap(v) ? v : ({} as YMap)
    return { name, rgba: [n0(c.r, 0), n0(c.g, 0), n0(c.b, 0), n0(c.a, 1)] as [number, number, number, number] }
  })
  const floats = props(sp.m_Floats).map(([name, v]) => ({ name, value: num(v) }))
  const ints = props(sp.m_Ints).map(([name, v]) => ({ name, value: num(v) }))
  const textures = props(sp.m_TexEnvs).map(([name, v]) => {
    const t = isMap(v) ? v : ({} as YMap)
    const s = isMap(t.m_Scale) ? t.m_Scale : undefined
    const o = isMap(t.m_Offset) ? t.m_Offset : undefined
    return { name, texture: ref(t.m_Texture), scale: [n0(s?.x, 1), n0(s?.y, 1)] as [number, number], offset: [n0(o?.x, 0), n0(o?.y, 0)] as [number, number] }
  })
  const kw = new Set<string>()
  for (const k of str(b.m_ShaderKeywords).split(/\s+/)) if (k) kw.add(k)
  for (const key of ['m_ValidKeywords', 'm_InvalidKeywords'] as const) {
    const l = b[key]
    if (isList(l)) for (const k of l) if (typeof k === 'string' && k) kw.add(k)
  }
  const pick = (names: string[]) => colors.find((c) => names.includes(c.name))?.rgba
  const float = (names: string[]) => floats.find((f) => names.includes(f.name) && Number.isFinite(f.value))?.value
  return {
    name: str(b.m_Name),
    shader: ref(b.m_Shader),
    keywords: [...kw],
    renderQueue: num(b.m_CustomRenderQueue),
    colors,
    floats,
    ints,
    textures,
    main: pick(['_BaseColor', '_Color', '_MainColor', '_TintColor', '_UnlitColor']),
    metallic: float(['_Metallic']),
    smoothness: float(['_Smoothness', '_Glossiness'])
  }
}

/** The first Material document of a file (a .mat holds one, its main object fileID 2100000). */
export function firstMaterial(file: UnityFile, fileID?: string): UnityDoc | null {
  const mats = file.docs.filter((d) => d.classId === 21 || d.type === 'Material')
  return (fileID ? mats.find((d) => d.fileId === fileID) : undefined) ?? mats[0] ?? null
}

/** Component summary line for the hierarchy (e.g. `MeshFilter · Cube`). */
export function componentSummary(d: UnityDoc): string {
  const b = d.body
  switch (d.classId) {
    case 108: {
      const types = ['Spot', 'Directional', 'Point', 'Area', 'Disc']
      return types[num(b.m_Type)] ?? ''
    }
    case 20:
      return b.orthographic === '1' ? 'orthographic' : `FOV ${n0(b['field of view'] ?? b.m_FieldOfView, 60)}°`
    default:
      return ''
  }
}

export function fieldOfView(d: UnityDoc): number {
  return n0(d.body['field of view'] ?? d.body.m_FieldOfView, 60)
}

export { get }
