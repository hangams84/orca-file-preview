/** SDFormat 1.4–1.11 (Gazebo Classic and Gazebo Sim worlds and models) → the robot model the URDF
 *  preview draws (urdf/model.ts). A world becomes one tree under a `world` root link: each model's
 *  links hang from it (free bodies, or static), SDF joints connect links (multi-axis joints become a
 *  chain of single-axis joints through hidden links), and every pose is resolved through the frame
 *  graph (relative_to, <frame> attached_to, nested models, `::` scoped names, degrees, quaternions,
 *  version rules for the joint axis frame). Includes (model://, relative and file:// URIs) are read
 *  through `fetch` (files the user handed over); web URIs (Fuel) are listed, never fetched.
 *  No DOM, no three.js: the unit tests run in Node. */
import { attr, child, elements, parseXml, XmlError, type XElement } from '../urdf/xml.ts'
import {
  checkMimics,
  dof,
  isFileGeometry,
  linkTree,
  type Geometry,
  type Gizmo,
  type Joint,
  type JointType,
  type Link,
  type Material,
  type Robot,
  type Shape,
  type Vec3
} from '../urdf/model.ts'
import type { Note } from '../urdf/xacro.ts'
import { fromRpy, identity, inv, isIdentity, mul, normalize, rotate, conj, toOrigin, type Pose, type Quat } from './pose.ts'

export interface SdfFile {
  text: string
  /** Where the file came from (a companion path): relative URIs inside it resolve from here. */
  path?: string
}
/** Reads an included model: `uri` as written (model://name, a relative path, file://…), `from` the
 *  including file's path. Returns null when the files are not available. */
export type FetchInclude = (uri: string, from: string | undefined) => Promise<SdfFile | null>

export interface IncludeInfo {
  uri: string
  line: number
  state: 'loaded' | 'missing' | 'web' | 'error'
  path?: string
  detail?: string
}
export interface ModelInfo {
  name: string
  static: boolean
  links: number
  joints: number
  /** Scoped name of the parent model, for nested models. */
  parent?: string
  uri?: string
}
export interface PluginInfo {
  name: string
  filename: string
  owner: string
}
export interface SdfInfo {
  version: string
  /** What the file holds: a world, a model, an actor or a light. */
  kind: 'world' | 'model' | 'actor' | 'light'
  name: string
  models: ModelInfo[]
  lights: { name: string; type: string; owner: string }[]
  sensors: { name: string; type: string; owner: string }[]
  plugins: PluginInfo[]
  includes: IncludeInfo[]
  /** Web URIs (Fuel, http): never fetched. */
  web: string[]
  /** World settings worth showing (physics, gravity, scene …), as label/value pairs. */
  world: [string, string][]
  /** The model.config beside the file, when the user's folder holds one (set by the renderer). */
  config?: ModelConfig & { path: string }
}
export interface ModelConfig {
  name: string
  version?: string
  description?: string
  /** SDF files it lists, highest version first. */
  sdf: { version: string; file: string }[]
  authors: string[]
}
export interface SdfLoaded {
  robot: Robot
  meshes: { link: string; filename: string; kind: 'visual' | 'collision' }[]
  textures: { link: string; filename: string }[]
  dof: number
  sdf: SdfInfo
}

export class SdfError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly line?: number
  ) {
    super(message)
    this.name = 'SdfError'
  }
}

/** Gazebo's stock script materials (gazebo.material) as colours, for files that name one. */
export const SCRIPT_COLORS: Record<string, [number, number, number, number]> = {
  'gazebo/grey': [0.7, 0.7, 0.7, 1],
  'gazebo/gray': [0.7, 0.7, 0.7, 1],
  'gazebo/darkgrey': [0.35, 0.35, 0.35, 1],
  'gazebo/darkgray': [0.35, 0.35, 0.35, 1],
  'gazebo/lightgrey': [0.85, 0.85, 0.85, 1],
  'gazebo/white': [1, 1, 1, 1],
  'gazebo/flatblack': [0.1, 0.1, 0.1, 1],
  'gazebo/black': [0.05, 0.05, 0.05, 1],
  'gazebo/red': [0.9, 0.1, 0.1, 1],
  'gazebo/redbright': [1, 0.2, 0.2, 1],
  'gazebo/green': [0.1, 0.8, 0.1, 1],
  'gazebo/blue': [0.1, 0.1, 0.9, 1],
  'gazebo/skyblue': [0.53, 0.81, 0.92, 1],
  'gazebo/yellow': [0.95, 0.9, 0.1, 1],
  'gazebo/zincyellow': [0.9, 0.85, 0.2, 1],
  'gazebo/darkyellow': [0.7, 0.65, 0.1, 1],
  'gazebo/orange': [1, 0.55, 0.1, 1],
  'gazebo/purple': [0.55, 0.15, 0.7, 1],
  'gazebo/turquoise': [0.25, 0.85, 0.8, 1],
  'gazebo/wood': [0.6, 0.42, 0.25, 1],
  'gazebo/woodfloor': [0.62, 0.45, 0.28, 1],
  'gazebo/woodpallet': [0.7, 0.55, 0.35, 1],
  'gazebo/bricks': [0.6, 0.3, 0.2, 1],
  'gazebo/residential': [0.75, 0.72, 0.68, 1],
  'gazebo/asphalt': [0.25, 0.25, 0.27, 1],
  'gazebo/road': [0.3, 0.3, 0.32, 1],
  'gazebo/grass': [0.3, 0.55, 0.2, 1],
  'gazebo/greytransparent': [0.7, 0.7, 0.7, 0.5],
  'gazebo/redtransparent': [0.9, 0.1, 0.1, 0.5],
  'gazebo/greentransparent': [0.1, 0.8, 0.1, 0.5],
  'gazebo/bluetransparent': [0.1, 0.1, 0.9, 0.5],
  'gazebo/redglow': [1, 0.15, 0.15, 1],
  'gazebo/greenglow': [0.2, 1, 0.2, 1],
  'gazebo/blueglow': [0.2, 0.3, 1, 1],
  'gazebo/metal': [0.6, 0.62, 0.65, 1],
  'gazebo/ceilingtiled': [0.85, 0.85, 0.82, 1]
}

/** Above this many includes (nested ones counted) the rest are listed, not read. */
const MAX_INCLUDES = 200
const MAX_DEPTH = 16
/** SDFormat writes ±1e16 for "no limit". */
const UNBOUNDED = 1e15

// ---------------------------------------------------------------------------------------------
// Frame graph

interface FNode {
  id: string
  kind: 'world' | 'model' | 'link' | 'joint' | 'frame'
  raw: Pose
  /** The frame the raw pose is relative to, by name in `relScope` (resolved lazily). */
  relName?: string
  relScope?: Scope
  /** Default parent frame when there is no relative_to. */
  dflt?: () => FNode | undefined
  world?: Pose
  visiting?: boolean
  scope: Scope
  /** Frames: what they are attached to (a name in scope). Joints: the child name. */
  attachedTo?: string
  line?: number
  /** For model nodes: the model's own scope. */
  inner?: Scope
}

interface Scope {
  /** Prefix for scoped names ('' at the top of a single-model file, else 'a::b::'). */
  prefix: string
  name: string
  node: FNode
  parent?: Scope
  names: Map<string, FNode>
  nested: Map<string, Scope>
  canonicalName?: string
  linkOrder: FNode[]
  isStatic: boolean
  v: number
  srcPath?: string
}

/** "1.9" → 109; unknown → 0. */
export function versionNumber(v: string | undefined): number {
  const m = /^\s*(\d+)\.(\d+)/.exec(v ?? '')
  return m ? Number(m[1]) * 100 + Number(m[2]) : 0
}

const textOf = (el: XElement | undefined): string | undefined => {
  if (!el) return undefined
  let s = ''
  for (const c of el.children) if (c.type === 'text') s += c.text
  return s.trim()
}

/** Reads a model.config: its name and the SDF files it lists (highest version first). */
export function parseModelConfig(text: string): ModelConfig | null {
  let root: XElement
  try {
    root = parseXml(text)
  } catch {
    return null
  }
  if (root.name !== 'model') return null
  const sdf = elements(root, 'sdf')
    .map((e) => ({ version: attr(e, 'version') ?? '', file: textOf(e) ?? '' }))
    .filter((x) => x.file)
    .sort((a, b) => versionNumber(b.version) - versionNumber(a.version))
  return {
    name: textOf(child(root, 'name')) ?? '',
    version: textOf(child(root, 'version')),
    description: textOf(child(root, 'description'))?.replace(/\s+/g, ' '),
    sdf,
    authors: elements(root, 'author').map((a) => textOf(child(a, 'name')) ?? '').filter(Boolean)
  }
}

/** Parses SDFormat text into the robot model. Throws SdfError for files that are not SDFormat. */
export async function loadSdf(text: string, opts: { fetch?: FetchInclude; path?: string } = {}): Promise<SdfLoaded> {
  let root: XElement
  try {
    root = parseXml(text)
  } catch (e) {
    if (e instanceof XmlError) throw new SdfError('sdf-xml', e.message, e.line)
    throw e
  }
  const notes: Note[] = []
  const seen = new Set<string>()
  const note = (level: Note['level'], message: string, line?: number) => {
    const key = level + message
    if (seen.has(key) || notes.length >= 300) return
    seen.add(key)
    notes.push({ level, message, line })
  }
  let version = '1.0'
  let top: XElement[]
  if (root.name === 'sdf') {
    version = attr(root, 'version') ?? ''
    if (!version) note('warning', '<sdf> has no version attribute; read as 1.11')
    top = elements(root)
  } else if (root.name === 'gazebo') {
    // Gazebo 1.x worlds before SDFormat had its own name.
    version = attr(root, 'version') ?? '1.0'
    note('info', `the root element is <gazebo version="${version}">, the format before SDFormat 1.4; read with 1.4 rules`)
    top = elements(root)
  } else if (['world', 'model', 'actor', 'light'].includes(root.name)) {
    note('warning', `the file has no <sdf> root; its <${root.name}> is read with SDFormat 1.11 rules`)
    version = ''
    top = [root]
  } else {
    throw new SdfError('sdf-root', `the root element is <${root.name}>, not <sdf>`)
  }
  let v = versionNumber(version) || 111
  if (v < 104) v = 104
  if (versionNumber(version) && (versionNumber(version) < 104 || versionNumber(version) > 111)) {
    note('info', `SDFormat ${version}: the preview reads versions 1.4 to 1.11; read with the nearest rules`)
  }

  const info: SdfInfo = { version: version || '?', kind: 'model', name: '', models: [], lights: [], sensors: [], plugins: [], includes: [], web: [], world: [] }

  // --- the world scope
  const worldNode: FNode = { id: 'world', kind: 'world', raw: identity(), world: identity(), scope: undefined as unknown as Scope }
  const worldScope: Scope = { prefix: '', name: 'world', node: worldNode, names: new Map(), nested: new Map(), linkOrder: [], isStatic: true, v, srcPath: opts.path }
  worldNode.scope = worldScope

  const worlds = top.filter((e) => e.name === 'world')
  const models = top.filter((e) => e.name === 'model')
  const actors = top.filter((e) => e.name === 'actor')
  const lightsTop = top.filter((e) => e.name === 'light')
  if (worlds.length > 1) note('warning', `${worlds.length} <world> elements: only the first ("${attr(worlds[0], 'name') ?? ''}") is drawn`)

  // Collected entities
  interface LinkRec {
    node: FNode
    el: XElement
    scope: Scope
    shapes: { kind: 'visual' | 'collision'; shape: Shape; pose: Pose }[]
    gizmos: { g: Gizmo; pose: Pose }[]
    info: string[]
  }
  interface JointRec {
    node: FNode
    el: XElement
    scope: Scope
    name: string
    type: string
  }
  const linkRecs: LinkRec[] = []
  const jointRecs: JointRec[] = []
  const worldGizmos: { g: Gizmo; pose: () => Pose }[] = []
  let includeCount = 0

  // --- helpers: numbers, vectors, poses
  const nums = (s: string | undefined, n: number, dflt: number[], where: string, line?: number): number[] => {
    if (s == null || s.trim() === '') return [...dflt]
    const parts = s.trim().split(/\s+/).map(Number)
    if (parts.length !== n || parts.some((x) => !Number.isFinite(x))) {
      note('error', `${where}: "${s}" is not ${n} numbers`, line)
      return [...dflt]
    }
    return parts
  }
  const num = (el: XElement | undefined, dflt: number, where: string): number => {
    const s = textOf(el)
    if (s == null || s === '') return dflt
    const x = Number(s)
    if (!Number.isFinite(x)) {
      note('error', `${where}: "${s}" is not a number`, el?.line)
      return dflt
    }
    return x
  }
  const vec3 = (el: XElement | undefined, dflt: Vec3, where: string): Vec3 => nums(textOf(el), 3, dflt, where, el?.line) as Vec3
  const bool = (el: XElement | undefined, dflt = false): boolean => {
    const s = textOf(el)
    return s == null || s === '' ? dflt : s === 'true' || s === '1'
  }
  /** The <pose> of `el` as written (relative frame name separate). */
  const poseOf = (el: XElement, where: string): { pose: Pose; rel?: string; line?: number } => {
    const p = child(el, 'pose')
    if (!p) return { pose: identity() }
    const s = textOf(p) ?? ''
    const rel = attr(p, 'relative_to') ?? attr(p, 'frame') ?? undefined
    const fmt = attr(p, 'rotation_format') ?? 'euler_rpy'
    const deg = (attr(p, 'degrees') ?? 'false') === 'true'
    if (!s) return { pose: identity(), rel: rel || undefined, line: p.line }
    const parts = s.split(/\s+/).map(Number)
    if (parts.some((x) => !Number.isFinite(x))) {
      note('error', `${where} pose: "${s}" is not a list of numbers`, p.line)
      return { pose: identity(), rel: rel || undefined, line: p.line }
    }
    if (fmt === 'quat_xyzw') {
      if (parts.length !== 7) note('error', `${where} pose: quat_xyzw needs 7 numbers, found ${parts.length}`, p.line)
      const [x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 1] = parts
      return { pose: { p: [x, y, z], q: normalize([qx, qy, qz, qw] as Quat) }, rel: rel || undefined, line: p.line }
    }
    if (parts.length !== 6) note('error', `${where} pose: expected 6 numbers (x y z roll pitch yaw), found ${parts.length}`, p.line)
    const [x = 0, y = 0, z = 0, r = 0, pi = 0, yw = 0] = parts
    const k = deg ? Math.PI / 180 : 1
    return { pose: fromRpy([x, y, z], [r * k, pi * k, yw * k]), rel: rel || undefined, line: p.line }
  }

  // --- name resolution
  const lookup = (scope: Scope, name: string): FNode | undefined => {
    if (name === 'world') return worldNode
    if (name === '__model__') return scope.node
    const direct = scope.names.get(name)
    if (direct) return direct
    const i = name.indexOf('::')
    if (i > 0) {
      const sub = scope.nested.get(name.slice(0, i))
      if (sub) return lookup(sub, name.slice(i + 2))
      // Old files write the full scoped name from the top model.
      if (name.slice(0, i) === scope.name) return lookup(scope, name.slice(i + 2))
    }
    return undefined
  }
  const worldPose = (n: FNode): Pose => {
    if (n.world) return n.world
    if (n.visiting) {
      note('error', `frame "${n.id}": its pose refers back to itself (a relative_to loop); drawn at the origin`, n.line)
      return identity()
    }
    n.visiting = true
    let base: FNode | undefined
    if (n.relName) {
      base = lookup(n.relScope ?? n.scope, n.relName)
      if (!base) note('error', `"${n.id}": relative_to frame "${n.relName}" not found; ${n.kind === 'model' ? 'the parent frame' : 'the model frame'} used`, n.line)
    }
    if (!base) base = n.dflt?.()
    const b = base && base !== n ? worldPose(base) : identity()
    n.world = mul(b, n.raw)
    n.visiting = false
    return n.world
  }
  /** The link a frame is rigidly attached to (models: their canonical link). */
  const attachedLink = (n: FNode | undefined, depth = 0): FNode | undefined => {
    if (!n || depth > 64) return undefined
    switch (n.kind) {
      case 'world':
      case 'link':
        return n
      case 'model':
        return n.inner ? canonical(n.inner, depth + 1) : undefined
      case 'joint':
        return attachedLink(n.attachedTo ? lookup(n.scope, n.attachedTo) : undefined, depth + 1)
      case 'frame':
        return attachedLink(n.attachedTo ? lookup(n.scope, n.attachedTo) : n.scope.node, depth + 1)
    }
  }
  const canonical = (s: Scope, depth = 0): FNode | undefined => {
    if (s.canonicalName) {
      const c = lookup(s, s.canonicalName)
      if (c) return attachedLink(c, depth + 1)
      note('error', `model "${s.prefix.replace(/::$/, '') || s.name}": canonical_link "${s.canonicalName}" not found`)
    }
    if (s.linkOrder.length) return s.linkOrder[0]
    for (const n of s.nested.values()) {
      const c = canonical(n, depth + 1)
      if (c) return c
    }
    return undefined
  }

  // --- geometry and materials
  const joinPath = (uri: string, src: string | undefined): string => {
    const u = uri.trim()
    if (!src || /^[a-z][a-z0-9+.-]*:\/\//i.test(u) || /^[\\/]/.test(u) || /^[a-z]:[\\/]/i.test(u)) return u
    const parts = src.replace(/\\/g, '/').split('/').filter(Boolean)
    parts.pop()
    for (const seg of u.replace(/\\/g, '/').split('/')) {
      if (seg === '..') parts.pop()
      else if (seg && seg !== '.') parts.push(seg)
    }
    return parts.join('/')
  }
  const fileRef = (uri: string, scope: Scope): string => {
    if (/^https?:\/\//i.test(uri)) {
      if (!info.web.includes(uri)) info.web.push(uri)
      return uri
    }
    return joinPath(uri, scope.srcPath)
  }
  const geometry = (el: XElement | undefined, where: string, scope: Scope): Geometry | null => {
    if (!el) {
      note('error', `${where}: no <geometry>`)
      return null
    }
    const kids = elements(el)
    const g = kids[0]
    if (!g) {
      note('warning', `${where}: empty <geometry>`, el.line)
      return null
    }
    const pos = (x: number) => (x > 0 ? x : 0)
    switch (g.name) {
      case 'box':
        return { type: 'box', size: vec3(child(g, 'size'), [1, 1, 1], `${where} box size`).map(pos) as Vec3 }
      case 'cylinder':
        return { type: 'cylinder', radius: pos(num(child(g, 'radius'), 0.5, `${where} cylinder radius`)), length: pos(num(child(g, 'length'), 1, `${where} cylinder length`)) }
      case 'sphere':
        return { type: 'sphere', radius: pos(num(child(g, 'radius'), 1, `${where} sphere radius`)) }
      case 'capsule':
        return { type: 'capsule', radius: pos(num(child(g, 'radius'), 0.5, `${where} capsule radius`)), length: pos(num(child(g, 'length'), 1, `${where} capsule length`)) }
      case 'ellipsoid':
        return { type: 'ellipsoid', radii: vec3(child(g, 'radii'), [1, 1, 1], `${where} ellipsoid radii`).map(pos) as Vec3 }
      case 'plane': {
        const n = vec3(child(g, 'normal'), [0, 0, 1], `${where} plane normal`)
        const size = nums(textOf(child(g, 'size')), 2, [1, 1], `${where} plane size`, g.line).map(pos) as [number, number]
        return { type: 'plane', normal: Math.hypot(...n) > 1e-9 ? n : [0, 0, 1], size }
      }
      case 'mesh': {
        const uri = textOf(child(g, 'uri')) ?? attr(g, 'filename') ?? ''
        if (!uri) note('error', `${where}: mesh without a <uri>`, g.line)
        const sc = child(g, 'scale')
        const scale = vec3(sc, [1, 1, 1], `${where} mesh scale`)
        const sm = child(g, 'submesh')
        const submesh = sm ? { name: textOf(child(sm, 'name')) ?? '', center: bool(child(sm, 'center')) } : undefined
        return { type: 'mesh', filename: fileRef(uri, scope), scale, submesh: submesh?.name ? submesh : undefined }
      }
      case 'polyline': {
        const lines = kids
          .filter((k) => k.name === 'polyline')
          .map((pl) => ({
            points: elements(pl, 'point').map((pt) => nums(textOf(pt), 2, [0, 0], `${where} polyline point`, pt.line) as [number, number]),
            height: pos(num(child(pl, 'height'), 1, `${where} polyline height`))
          }))
          .filter((l) => l.points.length >= 3)
        if (!lines.length) {
          note('warning', `${where}: polyline with fewer than 3 points skipped`, g.line)
          return null
        }
        return { type: 'polyline', lines }
      }
      case 'heightmap': {
        const uri = textOf(child(g, 'uri')) ?? ''
        const size = vec3(child(g, 'size'), [1, 1, 1], `${where} heightmap size`).map(pos) as Vec3
        const p = vec3(child(g, 'pos'), [0, 0, 0], `${where} heightmap pos`)
        if (!uri) note('warning', `${where}: heightmap without a <uri>; drawn as a box of its size`, g.line)
        return { type: 'heightmap', filename: uri ? fileRef(uri, scope) : '', size, pos: p }
      }
      case 'empty':
        return null
      case 'image':
        note('info', `${where}: <image> geometry (an extruded picture) is not drawn`, g.line)
        return null
    }
    note('warning', `${where}: unknown geometry <${g.name}> skipped`, g.line)
    return null
  }
  const color = (el: XElement | undefined, where: string): [number, number, number, number] | undefined => {
    const s = textOf(el)
    if (!s) return undefined
    const parts = s.split(/\s+/).map(Number)
    if ((parts.length !== 3 && parts.length !== 4) || parts.some((x) => !Number.isFinite(x))) {
      note('error', `${where}: colour "${s}" is not 3 or 4 numbers`, el?.line)
      return undefined
    }
    const c = parts.map((x) => Math.min(1, Math.max(0, x)))
    return (c.length === 3 ? [...c, 1] : c) as [number, number, number, number]
  }
  const material = (el: XElement | undefined, where: string, scope: Scope): Material | undefined => {
    if (!el) return undefined
    const m: Material = {}
    const diffuse = color(child(el, 'diffuse'), `${where} diffuse`)
    const ambient = color(child(el, 'ambient'), `${where} ambient`)
    const emissive = color(child(el, 'emissive'), `${where} emissive`)
    m.rgba = diffuse ?? ambient
    if (emissive && emissive.slice(0, 3).some((x) => x > 0)) m.emissive = [emissive[0], emissive[1], emissive[2]]
    const script = child(el, 'script')
    if (script) {
      const name = textOf(child(script, 'name')) ?? ''
      m.name = name || undefined
      if (!m.rgba) {
        const c = SCRIPT_COLORS[name.toLowerCase()]
        if (c) m.rgba = [...c]
        else if (name) note('info', `${where}: script material "${name}" is drawn in a neutral colour`, script.line)
      }
    }
    const pbr = child(el, 'pbr')
    const wf = pbr && (child(pbr, 'metal') ?? child(pbr, 'specular'))
    if (wf) {
      const albedo = textOf(child(wf, 'albedo_map'))
      if (albedo) m.texture = fileRef(albedo, scope)
      const r = child(wf, 'roughness')
      const mt = child(wf, 'metalness')
      if (r) m.roughness = Math.min(1, Math.max(0, num(r, 0.5, `${where} roughness`)))
      if (mt) m.metalness = Math.min(1, Math.max(0, num(mt, 0, `${where} metalness`)))
    }
    return m.rgba || m.texture || m.emissive || m.name ? m : undefined
  }
  const plugins = (el: XElement, owner: string) => {
    for (const p of elements(el, 'plugin')) info.plugins.push({ name: attr(p, 'name') ?? '', filename: attr(p, 'filename') ?? '', owner })
  }

  // --- sensors and lights
  const CAMERAS = new Set(['camera', 'depth', 'depth_camera', 'rgbd', 'rgbd_camera', 'multicamera', 'wideanglecamera', 'wide_angle_camera', 'thermal', 'thermal_camera', 'segmentation', 'segmentation_camera', 'boundingbox_camera', 'logical_camera', 'triggered_camera'])
  const LIDARS = new Set(['ray', 'gpu_ray', 'lidar', 'gpu_lidar'])
  const sensorGizmos = (el: XElement, scope: Scope, base: () => Pose, owner: string): { g: Gizmo; pose: () => Pose }[] => {
    const out: { g: Gizmo; pose: () => Pose }[] = []
    for (const s of elements(el, 'sensor')) {
      const name = attr(s, 'name') ?? ''
      const type = attr(s, 'type') ?? ''
      info.sensors.push({ name, type, owner })
      plugins(s, `${owner} › ${name}`)
      const { pose, rel, line } = poseOf(s, `sensor "${name}"`)
      const sensorWorld = () => {
        let b = base()
        if (rel && scope.v >= 107) {
          const r = lookup(scope, rel)
          if (r) b = worldPose(r)
          else note('error', `sensor "${name}": relative_to "${rel}" not found`, line)
        }
        return mul(b, pose)
      }
      if (CAMERAS.has(type)) {
        const cams = type === 'multicamera' ? elements(s, 'camera') : [child(s, 'camera') ?? s]
        for (const c of cams) {
          const fov = num(child(c, 'horizontal_fov'), type === 'logical_camera' ? num(child(child(s, 'logical_camera') ?? s, 'horizontal_fov'), 1.047, 'fov') : 1.047, `camera "${name}" horizontal_fov`)
          const img = child(c, 'image')
          const w = num(img && child(img, 'width'), 320, `camera "${name}" width`)
          const hgt = num(img && child(img, 'height'), 240, `camera "${name}" height`)
          const cp = c === s ? identity() : poseOf(c, `camera "${name}"`).pose
          out.push({ g: { kind: 'camera', name: attr(c, 'name') && c !== s ? `${name}/${attr(c, 'name')}` : name, type, origin: toOrigin(identity()), fov, aspect: hgt > 0 ? w / hgt : 4 / 3 }, pose: () => mul(sensorWorld(), cp) })
        }
      } else if (LIDARS.has(type)) {
        const r = child(s, 'ray') ?? child(s, 'lidar')
        const hz = r && child(child(r, 'scan') ?? r, 'horizontal')
        const range = r && child(r, 'range')
        out.push({
          g: {
            kind: 'lidar',
            name,
            type,
            origin: toOrigin(identity()),
            minAngle: num(hz && child(hz, 'min_angle'), 0, `lidar "${name}" min_angle`),
            maxAngle: num(hz && child(hz, 'max_angle'), 0, `lidar "${name}" max_angle`),
            range: num(range && child(range, 'max'), 10, `lidar "${name}" range`)
          },
          pose: sensorWorld
        })
      } else {
        out.push({ g: { kind: 'sensor', name, type, origin: toOrigin(identity()) }, pose: sensorWorld })
      }
    }
    return out
  }
  const lightGizmo = (l: XElement, scope: Scope, base: () => Pose, owner: string): { g: Gizmo; pose: () => Pose } => {
    const name = attr(l, 'name') ?? ''
    const type = attr(l, 'type') ?? 'point'
    info.lights.push({ name, type, owner })
    const { pose, rel, line } = poseOf(l, `light "${name}"`)
    const dir = vec3(child(l, 'direction'), [0, 0, -1], `light "${name}" direction`)
    const c = color(child(l, 'diffuse'), `light "${name}" diffuse`)
    return {
      g: { kind: 'light', name, type, origin: toOrigin(identity()), direction: Math.hypot(...dir) > 1e-9 ? dir : [0, 0, -1], color: c ? [c[0], c[1], c[2]] : [1, 1, 1] },
      pose: () => {
        let b = base()
        if (rel && scope.v >= 107) {
          const r = lookup(scope, rel)
          if (r) b = worldPose(r)
          else note('error', `light "${name}": relative_to "${rel}" not found`, line)
        }
        return mul(b, pose)
      }
    }
  }

  // --- includes
  const readInclude = async (inc: XElement, scope: Scope, depth: number): Promise<{ el: XElement; file: SdfFile; v: number } | null> => {
    const uri = textOf(child(inc, 'uri')) ?? ''
    const rec: IncludeInfo = { uri, line: inc.line, state: 'missing' }
    info.includes.push(rec)
    if (!uri) {
      rec.state = 'error'
      rec.detail = 'no <uri>'
      return null
    }
    if (/^https?:\/\//i.test(uri)) {
      rec.state = 'web'
      if (!info.web.includes(uri)) info.web.push(uri)
      return null
    }
    if (depth >= MAX_DEPTH || ++includeCount > MAX_INCLUDES) {
      rec.state = 'error'
      rec.detail = depth >= MAX_DEPTH ? `nested deeper than ${MAX_DEPTH} includes` : `more than ${MAX_INCLUDES} includes`
      return null
    }
    const file = opts.fetch ? await opts.fetch(uri, scope.srcPath) : null
    if (!file) return null
    rec.path = file.path
    let r: XElement
    try {
      r = parseXml(file.text)
    } catch (e) {
      rec.state = 'error'
      rec.detail = e instanceof Error ? e.message : String(e)
      return null
    }
    if (r.name === 'robot') {
      rec.state = 'error'
      rec.detail = 'a URDF file: open it on its own to preview it'
      return null
    }
    const iv = r.name === 'sdf' ? versionNumber(attr(r, 'version')) || 111 : 111
    const m = r.name === 'sdf' ? (child(r, 'model') ?? child(r, 'actor') ?? child(r, 'light')) : ['model', 'actor', 'light'].includes(r.name) ? r : undefined
    if (!m) {
      rec.state = 'error'
      rec.detail = `no <model> in <${r.name}>`
      return null
    }
    rec.state = 'loaded'
    return { el: m, file, v: Math.max(104, iv) }
  }

  // --- models
  /** Reads a <model> into a new scope under `parent`. `over` carries an <include>'s overrides. */
  const readModel = async (
    el: XElement,
    parent: Scope,
    depth: number,
    over: { name?: string; pose?: { pose: Pose; rel?: string; line?: number }; isStatic?: boolean; v?: number; srcPath?: string; uri?: string; topLevelPrefix?: boolean } = {}
  ): Promise<void> => {
    const local = over.name || attr(el, 'name') || 'model'
    const v2 = over.v ?? parent.v
    if (parent.names.has(local) || parent.nested.has(local)) note('error', `model name "${local}" is used twice in the same scope`, el.line)
    const prefix = over.topLevelPrefix === false ? '' : `${parent.prefix}${local}::`
    const pose = over.pose ?? poseOf(el, `model "${local}"`)
    const node: FNode = {
      id: prefix.replace(/::$/, '') || local,
      kind: 'model',
      raw: pose.pose,
      relName: pose.rel,
      relScope: parent,
      dflt: () => parent.node,
      scope: parent,
      line: el.line
    }
    const scope: Scope = {
      prefix,
      name: local,
      node,
      parent,
      names: new Map(),
      nested: new Map(),
      linkOrder: [],
      canonicalName: attr(el, 'canonical_link') || undefined,
      isStatic: over.isStatic ?? (bool(child(el, 'static')) || parent.isStatic && parent !== worldScope),
      v: v2,
      srcPath: over.srcPath ?? parent.srcPath
    }
    node.inner = scope
    parent.nested.set(local, scope)
    const where = `model "${node.id}"`
    if (child(el, 'placement_frame') || attr(el, 'placement_frame')) note('info', `${where}: placement_frame is ignored; the model pose is used as written`, el.line)
    const mi: ModelInfo = { name: node.id, static: scope.isStatic, links: 0, joints: 0, parent: parent === worldScope ? undefined : parent.node.id, uri: over.uri }
    info.models.push(mi)
    plugins(el, where)
    const selfCollide = child(el, 'self_collide')

    // Links
    for (const l of elements(el, 'link')) {
      const name = attr(l, 'name')
      if (!name) {
        note('error', `${where}: a <link> has no name; skipped`, l.line)
        continue
      }
      if (scope.names.has(name)) {
        note('error', `${where}: "${name}" is defined twice; the second one is skipped`, l.line)
        continue
      }
      const lp = poseOf(l, `link "${prefix}${name}"`)
      const ln: FNode = { id: `${prefix}${name}`, kind: 'link', raw: lp.pose, relName: v2 >= 107 ? lp.rel : undefined, scope, dflt: () => node, line: l.line }
      scope.names.set(name, ln)
      scope.linkOrder.push(ln)
      const rec: LinkRec = { node: ln, el: l, scope, shapes: [], gizmos: [], info: [] }
      linkRecs.push(rec)
      mi.links++
      if (scope.isStatic) rec.info.push('static')
      const sc = child(l, 'self_collide') ?? selfCollide
      if (sc && bool(sc)) rec.info.push('self_collide')
      if (child(l, 'gravity') && !bool(child(l, 'gravity'), true)) rec.info.push('gravity off')
      if (child(l, 'kinematic') && bool(child(l, 'kinematic'))) rec.info.push('kinematic')
      const inertial = child(l, 'inertial')
      const mass = inertial && child(inertial, 'mass')
      if (mass) rec.info.push(`mass ${num(mass, 0, `link "${ln.id}" mass`)} kg`)
    }
    // Frames
    for (const f of elements(el, 'frame')) {
      const name = attr(f, 'name')
      if (!name) {
        note('error', `${where}: a <frame> has no name; skipped`, f.line)
        continue
      }
      if (scope.names.has(name)) {
        note('error', `${where}: frame "${name}" clashes with another name; skipped`, f.line)
        continue
      }
      const fp = poseOf(f, `frame "${prefix}${name}"`)
      const attached = attr(f, 'attached_to') || undefined
      const fnode: FNode = { id: `${prefix}${name}`, kind: 'frame', raw: fp.pose, relName: fp.rel, scope, attachedTo: attached, line: f.line }
      fnode.dflt = () => (attached ? lookup(scope, attached) : node) ?? node
      scope.names.set(name, fnode)
    }
    // Joints
    for (const j of elements(el, 'joint')) {
      const name = attr(j, 'name')
      if (!name) {
        note('error', `${where}: a <joint> has no name; skipped`, j.line)
        continue
      }
      if (scope.names.has(name)) {
        note('error', `${where}: joint "${name}" clashes with another name; skipped`, j.line)
        continue
      }
      const childName = textOf(child(j, 'child')) ?? attr(child(j, 'child') ?? j, 'link') ?? ''
      const jp = poseOf(j, `joint "${prefix}${name}"`)
      const jn: FNode = { id: `${prefix}${name}`, kind: 'joint', raw: jp.pose, relName: v2 >= 107 ? jp.rel : undefined, scope, attachedTo: childName, line: j.line }
      jn.dflt = () => lookup(scope, childName) ?? node
      scope.names.set(name, jn)
      jointRecs.push({ node: jn, el: j, scope, name: `${prefix}${name}`, type: attr(j, 'type') ?? '' })
      mi.joints++
    }
    // Nested models and includes (after this scope's names exist, so relative_to can refer to them)
    for (const m of elements(el, 'model')) await readModel(m, scope, depth + 1)
    for (const inc of elements(el, 'include')) await includeInto(inc, scope, depth + 1)
    // Lights in a model (1.7+)
    for (const l of elements(el, 'light')) worldGizmos.push(lightGizmo(l, scope, () => worldPose(node), where))
    // Model-level gizmos that sit on links are attached below (sensors live in links).
    for (const rec of linkRecs.filter((r) => r.scope === scope)) {
      const l = rec.el
      const lname = rec.node.id
      const shapes = (tag: 'visual' | 'collision') => {
        for (const vEl of elements(l, tag)) {
          const vname = attr(vEl, 'name') ?? ''
          const vw = `link "${lname}" ${tag}${vname ? ` "${vname}"` : ''}`
          const g = geometry(child(vEl, 'geometry'), vw, scope)
          if (!g) continue
          const vp = poseOf(vEl, vw)
          const mat = tag === 'visual' ? material(child(vEl, 'material'), vw, scope) : undefined
          const tr = tag === 'visual' ? textOf(child(vEl, 'transparency')) : undefined
          let mat2 = mat
          if (tr && Number(tr) > 0) {
            const a = Math.max(0, Math.min(1, 1 - Number(tr)))
            mat2 = { ...(mat ?? {}), rgba: [...(mat?.rgba ?? [0.72, 0.74, 0.77, 1]).slice(0, 3), a * (mat?.rgba?.[3] ?? 1)] as [number, number, number, number] }
          }
          if (tag === 'visual') plugins(vEl, vw)
          const shape: Shape = { name: vname || undefined, origin: toOrigin(identity()), geometry: g, material: mat2 }
          const relName = scope.v >= 107 ? vp.rel : undefined
          rec.shapes.push({
            kind: tag,
            shape,
            pose: lazyPose(() => {
              let b = worldPose(rec.node)
              if (relName) {
                const r = lookup(scope, relName)
                if (r) b = worldPose(r)
                else note('error', `${vw}: relative_to "${relName}" not found`, vp.line)
              }
              return mul(b, vp.pose)
            })
          })
        }
      }
      shapes('visual')
      shapes('collision')
      for (const sg of sensorGizmos(l, scope, () => worldPose(rec.node), `link "${lname}"`)) rec.gizmos.push({ g: sg.g, pose: lazyPose(sg.pose) })
      for (const lt of elements(l, 'light')) {
        const lg = lightGizmo(lt, scope, () => worldPose(rec.node), `link "${lname}"`)
        rec.gizmos.push({ g: lg.g, pose: lazyPose(lg.pose) })
      }
      if (elements(l, 'projector').length) note('info', `link "${lname}": <projector> is not drawn`)
      if (elements(l, 'particle_emitter').length) note('info', `link "${lname}": particle emitters are not drawn`)
    }
  }
  const lazyPose = (f: () => Pose): Pose => {
    let cached: Pose | undefined
    return {
      get p() {
        return (cached ??= f()).p
      },
      get q() {
        return (cached ??= f()).q
      }
    } as Pose
  }

  const includeInto = async (inc: XElement, scope: Scope, depth: number, topLevelPrefix = true): Promise<void> => {
    const got = await readInclude(inc, scope, depth)
    const nameOver = textOf(child(inc, 'name'))
    const pose = child(inc, 'pose') ? poseOf(inc, `include "${nameOver ?? textOf(child(inc, 'uri'))}"`) : undefined
    const staticOver = child(inc, 'static') ? bool(child(inc, 'static')) : undefined
    if (attr(inc, 'merge') === 'true') note('info', `include "${textOf(child(inc, 'uri'))}": merge="true" is drawn as a nested model`, inc.line)
    if (!got) return
    if (got.el.name === 'light') {
      const lg = lightGizmo(got.el, scope, () => worldPose(scope.node), scope === worldScope ? 'world' : `model "${scope.node.id}"`)
      if (pose) lg.pose = () => mul(worldPose(scope.node), pose.pose)
      worldGizmos.push(lg)
      return
    }
    if (got.el.name === 'actor') {
      note('info', `actor "${attr(got.el, 'name') ?? ''}" (animated person) is listed, not drawn`)
      return
    }
    plugins(inc, `include "${nameOver ?? textOf(child(inc, 'uri'))}"`)
    await readModel(got.el, scope, depth, {
      name: nameOver,
      pose: pose ?? poseOf(got.el, `model "${nameOver ?? attr(got.el, 'name')}"`),
      isStatic: staticOver ?? (bool(child(got.el, 'static')) || undefined),
      v: got.v,
      srcPath: got.file.path,
      uri: textOf(child(inc, 'uri')),
      topLevelPrefix
    })
  }

  // --- read the file
  const singleModel = !worlds.length && models.length === 1 && !lightsTop.length && !actors.length
  if (worlds.length) {
    const w = worlds[0]
    info.kind = 'world'
    info.name = attr(w, 'name') ?? ''
    plugins(w, 'world')
    const physics = child(w, 'physics')
    if (physics) {
      const step = textOf(child(physics, 'max_step_size'))
      info.world.push(['physics', `${attr(physics, 'type') ?? 'ode'}${step ? ` · step ${step} s` : ''}`])
    }
    const gravity = textOf(child(w, 'gravity')) ?? (physics ? textOf(child(physics, 'gravity')) : undefined)
    if (gravity) info.world.push(['gravity', gravity])
    const scene = child(w, 'scene')
    if (scene) {
      const amb = textOf(child(scene, 'ambient'))
      const bg = textOf(child(scene, 'background'))
      if (amb) info.world.push(['ambient', amb])
      if (bg) info.world.push(['background', bg])
      if (child(scene, 'sky')) info.world.push(['sky', 'yes'])
    }
    const sc = child(w, 'spherical_coordinates')
    if (sc) info.world.push(['spherical coordinates', ['latitude_deg', 'longitude_deg', 'elevation'].map((k) => textOf(child(sc, k)) ?? '0').join(' · ')])
    // World-level frames (1.7+)
    for (const f of elements(w, 'frame')) {
      const name = attr(f, 'name')
      if (!name) continue
      const fp = poseOf(f, `frame "${name}"`)
      const attached = attr(f, 'attached_to') || undefined
      const fnode: FNode = { id: name, kind: 'frame', raw: fp.pose, relName: fp.rel, scope: worldScope, attachedTo: attached, line: f.line }
      fnode.dflt = () => (attached ? lookup(worldScope, attached) : worldNode) ?? worldNode
      worldScope.names.set(name, fnode)
    }
    for (const l of elements(w, 'light')) worldGizmos.push(lightGizmo(l, worldScope, () => identity(), 'world'))
    for (const m of elements(w, 'model')) await readModel(m, worldScope, 0)
    for (const inc of elements(w, 'include')) await includeInto(inc, worldScope, 0)
    for (const a of elements(w, 'actor')) note('info', `actor "${attr(a, 'name') ?? ''}" (animated person) is listed, not drawn`, a.line)
    for (const p of elements(w, 'population')) note('info', `population "${attr(p, 'name') ?? ''}" is not drawn`, p.line)
    for (const r of elements(w, 'road')) note('info', `road "${attr(r, 'name') ?? ''}" is not drawn`, r.line)
    if (elements(w, 'state').length) note('info', 'the saved <state> (model poses at save time) is ignored; the poses as written are drawn')
  } else {
    info.kind = models.length ? 'model' : actors.length ? 'actor' : 'light'
    for (const l of lightsTop) worldGizmos.push(lightGizmo(l, worldScope, () => identity(), 'world'))
    for (const m of models) await readModel(m, worldScope, 0, { topLevelPrefix: !singleModel })
    for (const a of actors) note('info', `actor "${attr(a, 'name') ?? ''}" (animated person) is listed, not drawn`, a.line)
    info.name = models.length ? (attr(models[0], 'name') ?? '') : (attr(actors[0] ?? lightsTop[0] ?? root, 'name') ?? '')
  }
  if (!linkRecs.length && !worldGizmos.length && !info.includes.length) {
    throw new SdfError('sdf-empty', info.kind === 'world' ? 'the world has no models or lights' : 'the file has no links')
  }

  // --- the robot model
  const robot: Robot = { name: info.name, links: [], joints: [], linkIndex: new Map(), jointIndex: new Map(), roots: [], materials: new Map(), notes }
  const rootLink: Link = { name: 'world', visuals: [], collisions: [], parentJoint: -1, childJoints: [] }
  robot.links.push(rootLink)
  robot.linkIndex.set('world', 0)
  const linkWorld = new Map<number, Pose>([[0, identity()]])
  const pending: { link: number; shape: Shape; pose: Pose; kind: 'visual' | 'collision' }[] = []
  const pendingGizmos: { link: number; g: Gizmo; pose: Pose }[] = []
  for (const rec of linkRecs) {
    const k = robot.links.length
    const link: Link = { name: rec.node.id, visuals: [], collisions: [], parentJoint: -1, childJoints: [], info: rec.info.length ? rec.info : undefined }
    robot.links.push(link)
    robot.linkIndex.set(link.name, k)
    linkWorld.set(k, worldPose(rec.node))
    for (const s of rec.shapes) {
      ;(s.kind === 'visual' ? link.visuals : link.collisions).push(s.shape)
      pending.push({ link: k, shape: s.shape, pose: s.pose, kind: s.kind })
    }
    for (const g of rec.gizmos) pendingGizmos.push({ link: k, g: g.g, pose: g.pose })
  }
  for (const g of worldGizmos) pendingGizmos.push({ link: 0, g: g.g, pose: lazyPose(g.pose) })

  // Joints
  const jointWorld = new Map<number, Pose>()
  const gearboxes: { rec: JointRec; ratio: number; ref: string }[] = []
  const linkOf = (scope: Scope, name: string, where: string, line?: number): string | null => {
    const n = lookup(scope, name)
    if (!n) {
      note('error', `${where}: "${name}" not found`, line)
      return null
    }
    const l = attachedLink(n)
    if (!l) {
      note('error', `${where}: "${name}" is not attached to a link`, line)
      return null
    }
    return l.id
  }
  const addJoint = (j: Joint, X: Pose) => {
    robot.jointIndex.set(j.name, robot.joints.length)
    jointWorld.set(robot.joints.length, X)
    robot.joints.push(j)
  }
  for (const rec of jointRecs) {
    const { el, scope, name } = rec
    const where = `joint "${name}"`
    const parentName = textOf(child(el, 'parent')) ?? attr(child(el, 'parent') ?? el, 'link') ?? ''
    const childName = rec.node.attachedTo ?? ''
    const parent = linkOf(scope, parentName, `${where} parent`, el.line)
    const childL = linkOf(scope, childName, `${where} child`, el.line)
    plugins(el, where)
    for (const sg of sensorGizmos(el, scope, () => worldPose(rec.node), where)) {
      const ck = childL ? robot.linkIndex.get(childL) : undefined
      if (ck != null) pendingGizmos.push({ link: ck, g: sg.g, pose: lazyPose(sg.pose) })
    }
    if (rec.type === 'gearbox') {
      gearboxes.push({ rec, ratio: num(child(el, 'gearbox_ratio'), 1, `${where} gearbox_ratio`), ref: textOf(child(el, 'gearbox_reference_body')) ?? '' })
      continue
    }
    if (!parent || !childL) continue
    const XJ = worldPose(rec.node)
    const axisOf = (tag: 'axis' | 'axis2'): { axis: Vec3; limit?: Joint['limit']; mimic?: Joint['mimic'] } => {
      const a = child(el, tag)
      if (!a) return { axis: tag === 'axis' ? [0, 0, 1] : [0, 1, 0] }
      const xyzEl = child(a, 'xyz')
      let xyz = vec3(xyzEl, [0, 0, 1], `${where} ${tag} xyz`)
      // The frame the axis is written in: joint frame by default; 1.4 and use_parent_model_frame: the model frame.
      let frame: Pose | null = null
      if (scope.v >= 107) {
        const ex = xyzEl && attr(xyzEl, 'expressed_in')
        if (ex) {
          const n = lookup(scope, ex)
          if (n) frame = worldPose(n)
          else note('error', `${where} ${tag}: expressed_in frame "${ex}" not found; joint frame used`, xyzEl?.line)
        }
      } else if (scope.v <= 104 || bool(child(a, 'use_parent_model_frame'))) {
        frame = worldPose(scope.node)
      }
      if (frame) xyz = rotate(conj(XJ.q), rotate(frame.q, xyz))
      const len = Math.hypot(...xyz)
      if (len < 1e-12) {
        note('error', `${where} ${tag}: zero axis, using 0 0 1`, a.line)
        xyz = [0, 0, 1]
      } else xyz = xyz.map((x) => x / len) as Vec3
      const lim = child(a, 'limit')
      let limit: Joint['limit']
      if (lim) {
        const lo = num(child(lim, 'lower'), -1e16, `${where} limit lower`)
        const hi = num(child(lim, 'upper'), 1e16, `${where} limit upper`)
        if (Math.abs(lo) < UNBOUNDED && Math.abs(hi) < UNBOUNDED) {
          limit = { lower: Math.min(lo, hi), upper: Math.max(lo, hi) }
          if (lo > hi) note('warning', `${where}: lower limit ${lo} is above upper limit ${hi}`, lim.line)
          const eff = child(lim, 'effort')
          const vel = child(lim, 'velocity')
          if (eff) limit.effort = num(eff, 0, `${where} effort`)
          if (vel) limit.velocity = num(vel, 0, `${where} velocity`)
        }
      }
      const mm = child(a, 'mimic')
      let mimic: Joint['mimic']
      if (mm) {
        const leader = attr(mm, 'joint') ?? ''
        const ln = lookup(scope, leader)
        mimic = { joint: ln ? ln.id : leader, multiplier: num(child(mm, 'multiplier'), 1, `${where} mimic multiplier`), offset: num(child(mm, 'offset'), 0, `${where} mimic offset`) }
      }
      return { axis: xyz, limit, mimic }
    }
    const base: Omit<Joint, 'type' | 'axis'> = { name, parent, child: childL, origin: toOrigin(identity()), inTree: false }
    const virtual = (suffix: string): string => {
      const vname = `${name}::${suffix}`
      const k = robot.links.length
      robot.links.push({ name: vname, visuals: [], collisions: [], parentJoint: -1, childJoints: [], virtual: true })
      robot.linkIndex.set(vname, k)
      linkWorld.set(k, XJ)
      return vname
    }
    switch (rec.type) {
      case 'revolute':
      case 'continuous':
      case 'prismatic': {
        const a = axisOf('axis')
        addJoint({ ...base, type: rec.type as JointType, axis: a.axis, limit: rec.type === 'continuous' ? undefined : a.limit, mimic: a.mimic }, XJ)
        break
      }
      case 'fixed':
        addJoint({ ...base, type: 'fixed', axis: [0, 0, 1] }, XJ)
        break
      case 'screw': {
        const a = axisOf('axis')
        const stp = child(el, 'screw_thread_pitch')
        const tp = child(el, 'thread_pitch')
        // screw_thread_pitch: metres per revolution; thread_pitch (deprecated): radians per metre, opposite sign.
        const pitch = stp ? num(stp, 1, `${where} screw_thread_pitch`) / (2 * Math.PI) : -1 / (num(tp, 1, `${where} thread_pitch`) || 1)
        addJoint({ ...base, type: 'screw', axis: a.axis, limit: a.limit, pitch, kind: `screw · ${(pitch * 2 * Math.PI).toFixed(4)} m/rev` }, XJ)
        break
      }
      case 'universal':
      case 'revolute2': {
        const a1 = axisOf('axis')
        const a2 = axisOf('axis2')
        const mid = virtual('axis1')
        addJoint({ ...base, child: mid, type: a1.limit ? 'revolute' : 'continuous', axis: a1.axis, limit: a1.limit, kind: `${rec.type} · axis 1` }, XJ)
        addJoint({ ...base, name: `${name}::axis2`, parent: mid, type: a2.limit ? 'revolute' : 'continuous', axis: a2.axis, limit: a2.limit, kind: `${rec.type} · axis 2` }, XJ)
        break
      }
      case 'ball': {
        const r = virtual('roll')
        const p = virtual('pitch')
        addJoint({ ...base, child: r, type: 'continuous', axis: [1, 0, 0], kind: 'ball · roll' }, XJ)
        addJoint({ ...base, name: `${name}::pitch`, parent: r, child: p, type: 'continuous', axis: [0, 1, 0], kind: 'ball · pitch' }, XJ)
        addJoint({ ...base, name: `${name}::yaw`, parent: p, type: 'continuous', axis: [0, 0, 1], kind: 'ball · yaw' }, XJ)
        break
      }
      default:
        note('error', `${where}: unknown type "${rec.type}", treated as fixed`, el.line)
        addJoint({ ...base, type: 'fixed', axis: [0, 0, 1], kind: rec.type || '?' }, XJ)
    }
  }

  linkTree(robot, note, false)

  // Gearboxes couple two revolute joints: θ_child = −ratio · θ_parent (Gazebo's definition).
  for (const gb of gearboxes) {
    const where = `gearbox joint "${gb.rec.name}"`
    const pl = linkOf(gb.rec.scope, textOf(child(gb.rec.el, 'parent')) ?? '', where)
    const cl = linkOf(gb.rec.scope, textOf(child(gb.rec.el, 'child')) ?? '', where)
    const jOf = (l: string | null) => {
      const k = l != null ? robot.linkIndex.get(l) : undefined
      const pj = k != null ? robot.links[k].parentJoint : -1
      return pj >= 0 ? robot.joints[pj] : undefined
    }
    const j1 = jOf(pl)
    const j2 = jOf(cl)
    if (j1 && j2 && j1 !== j2 && (j1.type === 'revolute' || j1.type === 'continuous') && (j2.type === 'revolute' || j2.type === 'continuous') && !j2.mimic) {
      j2.mimic = { joint: j1.name, multiplier: -gb.ratio, offset: 0 }
      j2.kind = `${j2.kind ?? j2.type} · gearbox ×${fmt(-gb.ratio)}`
      note('info', `${where}: "${j2.name}" follows "${j1.name}" × ${fmt(-gb.ratio)} (reference body ${gb.ref || '?'})`)
    } else {
      note('warning', `${where}: the two links it couples are not both moved by revolute joints; not applied`, gb.rec.el.line)
    }
  }

  // Free bodies and static models hang from the world root.
  const modelOfLink = (name: string) => {
    const i = name.lastIndexOf('::')
    return i > 0 ? name.slice(0, i) : ''
  }
  const staticModels = new Set(info.models.filter((m) => m.static).map((m) => m.name))
  for (let k = 1; k < robot.links.length; k++) {
    const l = robot.links[k]
    if (l.parentJoint >= 0 || l.virtual) continue
    const isStatic = staticModels.has(modelOfLink(l.name)) || (singleModel && info.models[0]?.static)
    const j: Joint = { name: `${l.name}::pose`, type: 'fixed', parent: 'world', child: l.name, origin: toOrigin(identity()), axis: [0, 0, 1], inTree: true, kind: isStatic ? 'static' : 'free' }
    const jk = robot.joints.length
    addJoint(j, linkWorld.get(k)!)
    l.parentJoint = jk
    rootLink.childJoints.push(jk)
  }
  robot.roots = robot.links.map((l, k) => (l.parentJoint < 0 ? k : -1)).filter((k) => k >= 0)

  // URDF-style origins: each joint relative to its parent link's drawing frame (= its own parent
  // joint frame); each link's shapes and gizmos relative to its drawing frame.
  const drawFrame = new Map<number, Pose>()
  const stack = [...robot.roots]
  for (const r of robot.roots) drawFrame.set(r, linkWorld.get(r) ?? identity())
  while (stack.length) {
    const k = stack.pop()!
    const F = drawFrame.get(k)!
    for (const jk of robot.links[k].childJoints) {
      const j = robot.joints[jk]
      const XJ = jointWorld.get(jk) ?? identity()
      j.origin = toOrigin(mul(inv(F), XJ))
      const c = robot.linkIndex.get(j.child)!
      drawFrame.set(c, XJ)
      stack.push(c)
    }
  }
  for (let k = 0; k < robot.links.length; k++) {
    const F = drawFrame.get(k) ?? linkWorld.get(k) ?? identity()
    const off = mul(inv(F), linkWorld.get(k) ?? F)
    if (!isIdentity(off)) robot.links[k].frameOffset = toOrigin(off)
  }
  for (const p of pending) p.shape.origin = toOrigin(mul(inv(drawFrame.get(p.link) ?? identity()), p.pose))
  for (const p of pendingGizmos) {
    const l = robot.links[p.link]
    p.g.origin = toOrigin(mul(inv(drawFrame.get(p.link) ?? identity()), p.pose))
    ;(l.gizmos ??= []).push(p.g)
  }
  checkMimics(robot, note)

  const meshes: SdfLoaded['meshes'] = []
  const textures: SdfLoaded['textures'] = []
  for (const l of robot.links) {
    for (const s of l.visuals) {
      if (isFileGeometry(s.geometry) && s.geometry.filename) meshes.push({ link: l.name, filename: s.geometry.filename, kind: 'visual' })
      if (s.material?.texture) textures.push({ link: l.name, filename: s.material.texture })
    }
    for (const s of l.collisions) if (isFileGeometry(s.geometry) && s.geometry.filename) meshes.push({ link: l.name, filename: s.geometry.filename, kind: 'collision' })
  }
  const missing = info.includes.filter((i) => i.state === 'missing').length
  if (missing) note('info', `${missing} included model${missing === 1 ? '' : 's'} not loaded: pick the folder that holds them with 📁`)
  return { robot, meshes, textures, dof: dof(robot), sdf: info }
}

function fmt(x: number): string {
  return Number.isInteger(x) ? String(x) : String(Number(x.toFixed(4)))
}
