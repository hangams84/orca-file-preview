/** A three.js layout of a Unity scene or prefab: one group per Transform (converted from Unity's
 *  left-handed Y-up frame), Unity's built-in primitive meshes where MeshFilter refers to them, material
 *  colours when the material can be read (same file, the package, or a .mat found by its .meta GUID),
 *  small helpers for lights and cameras, and placeholder boxes for meshes stored in model files. */
import * as THREE from '../../../vendor/three.js'
import { BUILTIN_EXTRA_GUID, BUILTIN_MESHES, DEFAULT_RESOURCES_GUID, type Primitive } from './classes.ts'
import { buildHierarchy, fieldOfView, instanceTrs, materialInfo, toRightHanded, transformTrs, type Hierarchy, type MaterialInfo, type SceneNode, type Trs } from './scene.ts'
import { isList, num, ref, type Ref, type UnityDoc, type UnityFile } from './yaml.ts'

export interface Resolved {
  /** Materials by GUID (a .mat holds one). */
  materials: Map<string, MaterialInfo>
  /** Parsed prefab assets by GUID. */
  prefabs: Map<string, UnityFile>
}

export interface SceneStats {
  primitives: number
  placeholders: number
  lights: number
  cameras: number
  prefabsDrawn: number
  prefabsMissing: number
  inactive: number
  materialsMissing: number
}

export interface Built {
  object: THREE.Group
  parts: { name: string; object: THREE.Object3D }[]
  stats: SceneStats
}

const MAX_NODES = 20000

/** Every material GUID and prefab GUID a file refers to (to fetch before building). */
export function referencedGuids(file: UnityFile): { materials: Set<string>; prefabs: Set<string> } {
  const materials = new Set<string>()
  const prefabs = new Set<string>()
  for (const d of file.docs) {
    const list = d.body.m_Materials
    if (isList(list)) for (const m of list) {
      const r = ref(m)
      if (r?.guid && r.guid !== BUILTIN_EXTRA_GUID) materials.add(r.guid)
    }
    if (d.classId === 1001) {
      const r = ref(d.body.m_SourcePrefab) ?? ref(d.body.m_ParentPrefab)
      if (r?.guid) prefabs.add(r.guid)
    }
  }
  return { materials, prefabs }
}

export function buildScene(file: UnityFile, hierarchy: Hierarchy, res: Resolved): Built {
  const stats: SceneStats = { primitives: 0, placeholders: 0, lights: 0, cameras: 0, prefabsDrawn: 0, prefabsMissing: 0, inactive: 0, materialsMissing: 0 }
  const geometries = new Map<string, THREE.BufferGeometry>()
  const materials = new Map<string, THREE.Material>()
  let budget = MAX_NODES
  const root = new THREE.Group()
  root.name = 'Unity scene'
  const parts: Built['parts'] = []

  const geometry = (p: Primitive): THREE.BufferGeometry => {
    let g = geometries.get(p)
    if (!g) geometries.set(p, (g = primitiveGeometry(p)))
    return g
  }
  const material = (key: string, info: MaterialInfo | null, doubleSide: boolean): THREE.Material => {
    const k = `${key}|${doubleSide}`
    let m = materials.get(k)
    if (m) return m
    const std = new THREE.MeshStandardMaterial({ color: 0xc8c8c8, roughness: 0.6, metalness: 0 })
    if (info?.main) {
      const [r, g, b, a] = info.main
      std.color.setRGB(clamp01(r), clamp01(g), clamp01(b), THREE.SRGBColorSpace)
      if (a < 0.999) {
        std.transparent = true
        std.opacity = Math.max(0.15, clamp01(a))
      }
    }
    if (info?.metallic != null) std.metalness = clamp01(info.metallic)
    if (info?.smoothness != null) std.roughness = clamp01(1 - info.smoothness) * 0.9 + 0.05
    if (doubleSide) std.side = THREE.DoubleSide
    std.name = info?.name ?? key
    materials.set(k, std)
    return std
  }

  const build = (src: UnityFile, h: Hierarchy, n: SceneNode, parent: THREE.Object3D, depth: number, override?: Trs): void => {
    if (budget-- <= 0) return
    const group = new THREE.Group()
    group.name = n.name
    parent.add(group)
    if (n.kind === 'prefab') {
      const info = n.prefab!
      const guid = info.source?.guid
      const prefab = guid ? res.prefabs.get(guid) : undefined
      if (prefab && depth < 6) {
        const ph = buildHierarchy(prefab)
        const prefabRoot = ph.roots.find((r) => r.kind === 'object') ?? ph.roots[0]
        if (prefabRoot) {
          // modifications that target the prefab root's transform (or any transform when the target is unknown)
          const rootT = prefabRoot.transform?.fileId
          const own = { ...info, modifications: info.modifications.filter((m) => !m.target || !rootT || m.target.fileID === rootT) }
          const trs = instanceTrs(own, transformTrs(prefabRoot.transform))
          const name = info.name || prefabRoot.name
          group.name = name
          stats.prefabsDrawn++
          build(prefab, ph, prefabRoot, group, depth + 1, trs)
          for (const extra of n.children) build(src, h, extra, group, depth + 1)
          return
        }
      }
      stats.prefabsMissing++
      applyTrs(group, toRightHanded(instanceTrs(info)))
      group.add(marker())
      for (const c of n.children) build(src, h, c, group, depth + 1)
      return
    }
    applyTrs(group, toRightHanded(override ?? transformTrs(n.transform)))
    if (!n.active) {
      group.visible = false
      stats.inactive++
    }
    for (const c of n.components) addComponent(src, c, n, group)
    for (const c of n.children) build(src, h, c, group, depth + 1)
  }

  const addComponent = (src: UnityFile, c: UnityDoc, n: SceneNode, group: THREE.Group): void => {
    const t = c.type
    if (c.classId === 33 || t === 'MeshFilter' || c.classId === 137 || t === 'SkinnedMeshRenderer') {
      const mesh = ref(c.body.m_Mesh)
      if (!mesh || (mesh.fileID === '0' && !mesh.guid)) return
      const renderer = c.classId === 137 ? c : n.components.find((x) => x.classId === 23 || x.type === 'MeshRenderer')
      const prim = mesh.guid === DEFAULT_RESOURCES_GUID ? BUILTIN_MESHES[mesh.fileID] : undefined
      const mat = renderer ? rendererMaterial(src, renderer) : null
      if (renderer && renderer.body.m_Enabled === '0') return
      if (prim) {
        const m = new THREE.Mesh(geometry(prim), material(mat?.key ?? 'default', mat?.info ?? null, prim === 'Plane' || prim === 'Quad'))
        m.name = `${n.name} (${prim})`
        group.add(m)
        stats.primitives++
      } else {
        const box = placeholder(material(mat?.key ?? 'default', mat?.info ?? null, false))
        box.name = `${n.name} (mesh)`
        group.add(box)
        stats.placeholders++
      }
    } else if (c.classId === 108 || t === 'Light') {
      group.add(lightHelper(c))
      stats.lights++
    } else if (c.classId === 20 || t === 'Camera') {
      group.add(cameraHelper(c))
      stats.cameras++
    }
  }

  const rendererMaterial = (src: UnityFile, r: UnityDoc): { key: string; info: MaterialInfo | null } | null => {
    const list = r.body.m_Materials
    if (!isList(list) || !list.length) return null
    const m = ref(list[0])
    if (!m || (m.fileID === '0' && !m.guid)) return null
    if (m.guid === BUILTIN_EXTRA_GUID) return { key: `builtin:${m.fileID}`, info: null }
    if (m.guid) {
      const info = res.materials.get(m.guid) ?? null
      if (!info) stats.materialsMissing++
      return { key: m.guid, info }
    }
    const d = src.byId.get(m.fileID)
    return d ? { key: `local:${m.fileID}`, info: materialInfo(d) } : null
  }

  for (const r of hierarchy.roots) {
    const before = root.children.length
    build(file, hierarchy, r, root, 0)
    const obj = root.children[before]
    if (obj) parts.push({ name: r.name, object: obj })
  }
  return { object: root, parts, stats }
}

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0
}

function applyTrs(o: THREE.Object3D, t: Trs): void {
  o.position.set(...t.position)
  const q = new THREE.Quaternion(...t.rotation)
  if (q.lengthSq() < 1e-12) q.set(0, 0, 0, 1)
  o.quaternion.copy(q.normalize())
  const s = t.scale.map((v) => (Math.abs(v) < 1e-9 ? 1e-9 : v)) as [number, number, number]
  o.scale.set(...s)
}

/** Unity's primitives: Cube 1 m, Sphere ⌀1 m, Cylinder ⌀1 × 2 m, Capsule ⌀1 × 2 m, Plane 10 × 10 m (XZ),
 *  Quad 1 × 1 m (XY, facing Unity's −Z, which is three.js +Z after the mirror). */
export function primitiveGeometry(p: Primitive): THREE.BufferGeometry {
  switch (p) {
    case 'Cube':
      return new THREE.BoxGeometry(1, 1, 1)
    case 'Sphere':
      return new THREE.SphereGeometry(0.5, 32, 16)
    case 'Cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 2, 32)
    case 'Capsule':
      return new THREE.CapsuleGeometry(0.5, 1, 8, 24)
    case 'Plane':
      return quad(10, 'y')
    case 'Quad':
      return quad(1, 'z')
  }
}

function quad(size: number, normal: 'y' | 'z'): THREE.BufferGeometry {
  const s = size / 2
  const pos = normal === 'y' ? [-s, 0, s, s, 0, s, s, 0, -s, -s, 0, -s] : [-s, -s, 0, s, -s, 0, s, s, 0, -s, s, 0]
  const nrm = normal === 'y' ? [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0] : [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

function placeholder(mat: THREE.Material): THREE.Object3D {
  const g = new THREE.Group()
  const box = new THREE.BoxGeometry(1, 1, 1)
  const m = new THREE.Mesh(box, mat)
  const std = mat as THREE.MeshStandardMaterial
  // translucent so it reads as a stand-in
  const ghost = std.clone()
  ghost.transparent = true
  ghost.opacity = 0.35
  m.material = ghost
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0x8a8f99 }))
  g.add(m, edges)
  return g
}

function marker(): THREE.Object3D {
  const box = new THREE.BoxGeometry(1, 1, 1)
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0x3d8bfd }))
  box.dispose()
  edges.name = 'Prefab instance (source not available)'
  return edges
}

function lineSet(points: number[], color: THREE.Color | number): THREE.LineSegments {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }))
}

function lightHelper(c: UnityDoc): THREE.Object3D {
  const g = new THREE.Group()
  g.name = 'Light'
  const col = c.body.m_Color
  const color = new THREE.Color(0xffd54a)
  if (col && typeof col === 'object' && !Array.isArray(col)) {
    const r = num(col.r)
    const gg = num(col.g)
    const b = num(col.b)
    if ([r, gg, b].every(Number.isFinite)) color.setRGB(clamp01(r), clamp01(gg), clamp01(b), THREE.SRGBColorSpace)
  }
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color }))
  g.add(bulb)
  const type = num(c.body.m_Type)
  // Unity lights shine along their local +Z (three.js −Z after the mirror).
  if (type === 1) {
    const pts: number[] = []
    for (const [x, y] of [[0, 0], [0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]]) pts.push(x, y, 0, x, y, -1)
    g.add(lineSet(pts, color))
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 12), new THREE.MeshBasicMaterial({ color }))
    cone.rotation.x = -Math.PI / 2
    cone.position.z = -1.05
    g.add(cone)
  } else if (type === 0) {
    const angle = (Number.isFinite(num(c.body.m_SpotAngle)) ? num(c.body.m_SpotAngle) : 30) * (Math.PI / 180)
    const len = 1
    const r = Math.tan(angle / 2) * len
    const pts: number[] = []
    const seg = 16
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2
      const a1 = ((i + 1) / seg) * Math.PI * 2
      pts.push(Math.cos(a0) * r, Math.sin(a0) * r, -len, Math.cos(a1) * r, Math.sin(a1) * r, -len)
      if (i % 4 === 0) pts.push(0, 0, 0, Math.cos(a0) * r, Math.sin(a0) * r, -len)
    }
    g.add(lineSet(pts, color))
  } else {
    const pts: number[] = []
    const s = 0.3
    for (const [x, y, z] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.7, 0.7, 0], [0.7, -0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]]) pts.push(-x * s, -y * s, -z * s, x * s, y * s, z * s)
    g.add(lineSet(pts, color))
  }
  return g
}

function cameraHelper(c: UnityDoc): THREE.Object3D {
  const fov = (fieldOfView(c) * Math.PI) / 180
  const d = 0.6
  const hh = Math.tan(fov / 2) * d
  const hw = hh * (16 / 9)
  const corners = [
    [-hw, -hh, -d],
    [hw, -hh, -d],
    [hw, hh, -d],
    [-hw, hh, -d]
  ]
  const pts: number[] = []
  for (let i = 0; i < 4; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % 4]
    pts.push(0, 0, 0, a[0], a[1], a[2], a[0], a[1], a[2], b[0], b[1], b[2])
  }
  // "up" triangle
  pts.push(-hw * 0.4, hh * 1.1, -d, hw * 0.4, hh * 1.1, -d, hw * 0.4, hh * 1.1, -d, 0, hh * 1.5, -d, 0, hh * 1.5, -d, -hw * 0.4, hh * 1.1, -d)
  const g = new THREE.Group()
  g.name = 'Camera'
  g.add(lineSet(pts, 0x9aa4b2))
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.25), new THREE.MeshStandardMaterial({ color: 0x5b6573 }))
  body.position.z = 0.12
  g.add(body)
  return g
}

export type { Ref }
