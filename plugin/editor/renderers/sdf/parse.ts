/** SDFormat 1.4–1.11 (Gazebo Classic and Gazebo Sim worlds and models) → the robot model the URDF
 *  preview draws (urdf/model.ts). A world becomes one tree under a `world` root link: each model's
 *  links hang from it (free bodies, or static), SDF joints connect links (multi-axis joints become a
 *  chain of single-axis joints through hidden links), and every pose is resolved through the frame
 *  graph (relative_to, <frame> attached_to, nested models, `::` scoped names, degrees, quaternions,
 *  version rules for the joint axis frame). Includes (model://, relative and file:// URIs) are read
 *  through `fetch` (files the user handed over); web URIs (Fuel) are listed, never fetched.
 *  Actors become a figure on their scripted trajectory, populations their clones (one link, so the
 *  scene merges them), roads a ribbon; a saved <state> moves models to their saved poses. Everything
 *  is also described as a browsable tree (SdfInfo.tree) with sensor, light and plugin details.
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
import { flatParams, guiView, inertiaBox, paramTree, populationOffsets, populationSpec, principalAxes, SCRIPT_COLORS, sensorFacts, textOf, turned, worldFacts, type Param } from './details.ts'

export { SCRIPT_COLORS } from './details.ts'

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
  /** self_collide, enable_wind, allow_auto_disable, merged, population … */
  flags?: string[]
}
export interface PluginInfo {
  name: string
  filename: string
  owner: string
  /** The robot link to highlight for it (sensor and visual plugins: their link). */
  link?: string
  params: Param[]
  line?: number
}
export interface SensorInfo {
  id: string
  name: string
  type: string
  owner: string
  link?: string
  line?: number
  updateRate?: number
  topic?: string
  noise?: string
  alwaysOn?: boolean
  visualize?: boolean
  facts: [string, string][]
}
export interface LightInfo {
  id: string
  name: string
  type: string
  owner: string
  link?: string
  line?: number
  castShadows?: boolean
  range?: number
  intensity?: number
  diffuse?: string
  spot?: string
}
export interface ActorInfo {
  name: string
  /** The robot link that stands for it. */
  link: string
  skin?: string
  animations: { name: string; filename: string }[]
  loop: boolean
  delayStart: number
  autoStart: boolean
  /** Scripted trajectories one after another, waypoint poses in the world frame. */
  trajectories: { id: string; type: string; waypoints: { time: number; pose: Pose }[] }[]
  line?: number
}
export interface PopulationInfo {
  name: string
  model: string
  count: number
  distribution: string
  link: string
  line?: number
}
/** A row of the info tree: what the file holds, from the world down to visuals and plugins. */
export interface TreeNode {
  label: string
  kind: 'world' | 'group' | 'physics' | 'scene' | 'light' | 'model' | 'link' | 'visual' | 'collision' | 'sensor' | 'joint' | 'frame' | 'plugin' | 'actor' | 'population' | 'road' | 'include' | 'inertial'
  /** Short tag after the label (a type). */
  tag?: string
  /** Robot link to highlight on click. */
  link?: string
  /** Gizmo to enlarge on click. */
  gizmo?: string
  facts?: [string, string][]
  children?: TreeNode[]
  line?: number
}
export interface SdfInfo {
  version: string
  /** What the file holds: a world, a model, an actor or a light. */
  kind: 'world' | 'model' | 'actor' | 'light'
  name: string
  models: ModelInfo[]
  lights: LightInfo[]
  sensors: SensorInfo[]
  plugins: PluginInfo[]
  actors: ActorInfo[]
  populations: PopulationInfo[]
  includes: IncludeInfo[]
  /** Web URIs (Fuel, http): never fetched. */
  web: string[]
  /** World settings worth showing in the summary (physics, gravity …), as label/value pairs. */
  world: [string, string][]
  /** All world facts by group (physics, environment, scene, spherical coordinates, gui). */
  facts: { title: string; rows: [string, string][] }[]
  /** The file as a tree (world → physics, scene, lights, models → links → …, actors, plugins). */
  tree: TreeNode[]
  /** Elements the preview does not draw or does not know, with counts. */
  notDrawn: { tag: string; count: number; reason: string }[]
  /** The GUI camera (Gazebo Classic <gui><camera>, Gazebo Sim <camera_pose>) in the world frame. */
  view?: { eye: Vec3; dir: Vec3 }
  /** Which simulator the plugins are written for (Gazebo Classic, Gazebo Sim), when they tell. */
  dialect?: string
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

/** Above this many includes (nested ones counted) the rest are listed, not read. */
const MAX_INCLUDES = 200
const MAX_DEPTH = 16
/** SDFormat writes ±1e16 for "no limit". */
const UNBOUNDED = 1e15
/** Clones drawn per population, and in all populations together. */
const MAX_CLONES = 5000

/** Child elements the reader knows, by parent (others are counted as not drawn). Elements listed in
 *  NOT_DRAWN are known but not drawn. */
const KNOWN: Record<string, Set<string>> = {
  world: new Set(['physics', 'gravity', 'magnetic_field', 'atmosphere', 'wind', 'scene', 'gui', 'spherical_coordinates', 'light', 'model', 'include', 'actor', 'population', 'road', 'frame', 'plugin', 'state', 'audio', 'joint', 'enable_wind']),
  model: new Set(['static', 'self_collide', 'allow_auto_disable', 'enable_wind', 'pose', 'link', 'joint', 'frame', 'model', 'include', 'plugin', 'light', 'gripper', 'canonical_link', 'placement_frame']),
  link: new Set(['gravity', 'enable_wind', 'self_collide', 'kinematic', 'must_be_base_link', 'velocity_decay', 'pose', 'inertial', 'collision', 'visual', 'sensor', 'projector', 'audio_sink', 'audio_source', 'battery', 'light', 'particle_emitter']),
  visual: new Set(['cast_shadows', 'laser_retro', 'transparency', 'visibility_flags', 'meta', 'pose', 'material', 'geometry', 'plugin']),
  collision: new Set(['laser_retro', 'max_contacts', 'pose', 'geometry', 'surface'])
}
/** Known elements that are not drawn, by parent. */
const NOT_DRAWN_IN: Record<string, Set<string>> = {
  world: new Set(['audio', 'joint']),
  model: new Set(['gripper']),
  link: new Set(['projector', 'audio_sink', 'audio_source', 'battery', 'particle_emitter'])
}
const NOT_DRAWN: Record<string, string> = {
  audio: 'audio settings',
  joint: 'world-level joint',
  gripper: 'gripper (a physics helper)',
  projector: 'texture projector',
  audio_sink: 'audio sink',
  audio_source: 'audio source',
  battery: 'battery',
  particle_emitter: 'particle emitter',
  image: '<image> geometry (an extruded picture)'
}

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
  /** For model nodes: the frame (inside the model) that the model pose places (placement_frame). */
  placement?: string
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

  const info: SdfInfo = {
    version: version || '?',
    kind: 'model',
    name: '',
    models: [],
    lights: [],
    sensors: [],
    plugins: [],
    actors: [],
    populations: [],
    includes: [],
    web: [],
    world: [],
    facts: [],
    tree: [],
    notDrawn: []
  }
  // Elements not drawn: counted by tag.
  const notDrawn = new Map<string, { count: number; reason: string }>()
  const skip = (tag: string, reason: string) => {
    const r = notDrawn.get(tag)
    if (r) r.count++
    else notDrawn.set(tag, { count: 1, reason })
  }
  const checkKnown = (el: XElement, kind: keyof typeof KNOWN) => {
    for (const c of elements(el)) {
      if (KNOWN[kind].has(c.name)) {
        if (NOT_DRAWN_IN[kind]?.has(c.name)) skip(c.name, NOT_DRAWN[c.name])
      } else if (c.name.includes(':')) skip(c.name, 'custom element (namespaced)')
      else skip(c.name, `unknown element in <${kind}>`)
    }
  }
  /** Children lists of the tree, by scope (the world's: the top of the tree). */
  const treeOf = new Map<Scope, TreeNode[]>()
  let gizmoSeq = 0
  const gizmoId = (kind: string, name: string) => `${kind}:${++gizmoSeq}:${name}`

  // --- the world scope
  const worldNode: FNode = { id: 'world', kind: 'world', raw: identity(), world: identity(), scope: undefined as unknown as Scope }
  const worldScope: Scope = { prefix: '', name: 'world', node: worldNode, names: new Map(), nested: new Map(), linkOrder: [], isStatic: true, v, srcPath: opts.path }
  worldNode.scope = worldScope
  treeOf.set(worldScope, info.tree)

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
    tree: TreeNode
    /** Inertial frame in the link frame (rotated to the principal axes), mass and equivalent box. */
    inertial?: { pose: Pose; mass: number; box: Vec3 }
  }
  /** Links that are not SDF links: actors, populations, roads (world-frame pose and shapes). */
  interface ExtraLink {
    name: string
    pose: Pose
    shapes: { kind: 'visual' | 'collision'; shape: Shape; pose: Pose }[]
    info: string[]
    isStatic: boolean
  }
  const extraLinks: ExtraLink[] = []
  /** Explicit <frame>s, drawn as small axes on the link they are attached to. */
  const frameGizmos: { node: FNode; g: Gizmo }[] = []
  interface JointRec {
    node: FNode
    el: XElement
    scope: Scope
    name: string
    type: string
    tree: TreeNode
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
    let raw = n.raw
    if (n.placement && n.inner) {
      // The pose places the placement frame: model = pose ∘ (placement frame in the model)⁻¹.
      const pf = lookup(n.inner, n.placement)
      const rel = pf ? relTo(pf, n) : null
      if (rel) raw = mul(raw, inv(rel))
      else note('error', `model "${n.id}": placement_frame "${n.placement}" not found in the model; the model frame is placed`, n.line)
    }
    n.world = mul(b, raw)
    n.visiting = false
    return n.world
  }
  /** The pose of `n` relative to `stop` (a model node it lies in), without the model's own pose. */
  const relTo = (n: FNode, stop: FNode, depth = 0): Pose | null => {
    if (n === stop) return identity()
    if (depth > 64 || n.kind === 'world') return null
    let base: FNode | undefined
    if (n.relName) base = lookup(n.relScope ?? n.scope, n.relName)
    if (!base) base = n.dflt?.()
    if (!base) return null
    const b = relTo(base, stop, depth + 1)
    return b ? mul(b, n.raw) : null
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
      case 'cone':
        return { type: 'cone', radius: pos(num(child(g, 'radius'), 0.5, `${where} cone radius`)), length: pos(num(child(g, 'length'), 1, `${where} cone length`)) }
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
        else if (/\.(tiff?|dem|asc|hgt|dt[0-2])$/i.test(uri)) {
          skip('heightmap (DEM)', 'elevation model heightmap: drawn as a box of its size')
          note('info', `${where}: "${uri}" is a digital elevation model; drawn as a box of its size (image heightmaps are read)`, g.line)
        }
        return { type: 'heightmap', filename: uri ? fileRef(uri, scope) : '', size, pos: p }
      }
      case 'empty':
        return null
      case 'image':
        skip('image', NOT_DRAWN.image)
        note('info', `${where}: <image> geometry (an extruded picture) is not drawn`, g.line)
        return null
    }
    skip(g.name, 'unknown geometry')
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
      const key = name.toLowerCase()
      const c = SCRIPT_COLORS[key]
      if (!m.rgba) {
        if (c) m.rgba = [...c]
        else if (name) note('info', `${where}: script material "${name}" is drawn in a neutral colour`, script.line)
      }
      if (c && /glow$|^gazebo\/lighton$/.test(key) && !m.emissive) m.emissive = [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8]
    }
    const pbr = child(el, 'pbr')
    const metal = pbr && child(pbr, 'metal')
    const spec = pbr && child(pbr, 'specular')
    const wf = metal ?? spec
    if (wf) {
      const albedo = textOf(child(wf, 'albedo_map'))
      if (albedo) m.texture = fileRef(albedo, scope)
      const r = child(wf, 'roughness')
      const mt = child(wf, 'metalness')
      const gl = child(wf, 'glossiness')
      if (r) m.roughness = Math.min(1, Math.max(0, num(r, 0.5, `${where} roughness`)))
      else if (gl) m.roughness = Math.min(1, Math.max(0, 1 - num(gl, 0.5, `${where} glossiness`)))
      if (mt) m.metalness = Math.min(1, Math.max(0, num(mt, 0, `${where} metalness`)))
      else if (!metal) m.metalness = 0
    }
    return m.rgba || m.texture || m.emissive || m.name || m.roughness != null || m.metalness != null ? m : undefined
  }
  /** Lists the plugins of `el` and returns their tree rows. */
  const plugins = (el: XElement, owner: string, link?: string): TreeNode[] => {
    const rows: TreeNode[] = []
    for (const p of elements(el, 'plugin')) {
      const pi: PluginInfo = { name: attr(p, 'name') ?? '', filename: attr(p, 'filename') ?? '', owner, link, params: paramTree(p), line: p.line }
      info.plugins.push(pi)
      rows.push({ label: pi.name || pi.filename || '?', kind: 'plugin', tag: pi.filename, link, facts: [['filename', pi.filename || '?'], ...flatParams(pi.params).slice(0, 60)], line: p.line })
    }
    return rows
  }
  const geomText = (g: Geometry): string => {
    switch (g.type) {
      case 'box':
        return `box ${g.size.map(fmt).join(' × ')} m`
      case 'cylinder':
      case 'capsule':
      case 'cone':
        return `${g.type} r ${fmt(g.radius)} · l ${fmt(g.length)} m`
      case 'sphere':
        return `sphere r ${fmt(g.radius)} m`
      case 'ellipsoid':
        return `ellipsoid ${g.radii.map(fmt).join(' × ')} m`
      case 'plane':
        return `plane ${g.size.map(fmt).join(' × ')} m`
      case 'polyline':
        return `polyline ${g.lines.length} outline${g.lines.length === 1 ? '' : 's'}`
      case 'mesh':
        return `mesh ${g.filename}${g.submesh ? ` (submesh ${g.submesh.name})` : ''}`
      case 'heightmap':
        return `heightmap ${g.filename || '(no uri)'} · ${g.size.map(fmt).join(' × ')} m`
    }
  }
  const matText = (m: Material | undefined): string | undefined => {
    if (!m) return undefined
    const parts: string[] = []
    if (m.name) parts.push(m.name)
    if (m.rgba) parts.push(`rgba ${m.rgba.map(fmt).join(' ')}`)
    if (m.emissive) parts.push('emissive')
    if (m.texture) parts.push(`texture ${m.texture}`)
    if (m.metalness != null || m.roughness != null) parts.push(`PBR metal ${fmt(m.metalness ?? 0)} · rough ${fmt(m.roughness ?? 0.5)}`)
    return parts.join(' · ')
  }

  // --- sensors and lights
  const CAMERAS = new Set(['camera', 'depth', 'depth_camera', 'rgbd', 'rgbd_camera', 'multicamera', 'wideanglecamera', 'wide_angle_camera', 'thermal', 'thermal_camera', 'segmentation', 'segmentation_camera', 'boundingbox_camera', 'logical_camera', 'triggered_camera'])
  const LIDARS = new Set(['ray', 'gpu_ray', 'lidar', 'gpu_lidar'])
  /** Sensors of a link (or joint): gizmos, info rows and tree rows. `link`: the robot link they move with. */
  const sensorGizmos = (el: XElement, scope: Scope, base: () => Pose, owner: string, link?: () => string | undefined): { g: Gizmo; pose: () => Pose; tree: TreeNode }[] => {
    const out: { g: Gizmo; pose: () => Pose; tree: TreeNode }[] = []
    for (const s of elements(el, 'sensor')) {
      const name = attr(s, 'name') ?? ''
      let type = attr(s, 'type') ?? ''
      // SDFormat 1.8+: custom sensors name their real type in gz:type.
      if (type === 'custom') type = attr(s, 'gz:type') ?? attr(s, 'ignition:type') ?? 'custom'
      const id = gizmoId('sensor', name)
      const sf = sensorFacts(s)
      const si: SensorInfo = { id, name, type, owner, line: s.line, ...sf }
      info.sensors.push(si)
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
      const facts: [string, string][] = [['type', type]]
      if (sf.updateRate != null) facts.push(['update rate', `${fmt(sf.updateRate)} Hz`])
      if (sf.topic) facts.push(['topic', sf.topic])
      if (sf.noise) facts.push(['noise', sf.noise])
      if (sf.alwaysOn != null) facts.push(['always on', String(sf.alwaysOn)])
      if (sf.visualize != null) facts.push(['visualize', String(sf.visualize)])
      facts.push(...sf.facts)
      const tree: TreeNode = { label: name, kind: 'sensor', tag: type, gizmo: id, facts, line: s.line, children: plugins(s, `${owner} › ${name}`) }
      if (!tree.children!.length) delete tree.children
      const g0 = { name, type, origin: toOrigin(identity()), id }
      if (CAMERAS.has(type)) {
        const cams = type === 'multicamera' ? elements(s, 'camera') : [child(s, 'camera') ?? s]
        for (const [i, c] of cams.entries()) {
          const lc = type === 'logical_camera' ? child(s, 'logical_camera') : undefined
          const fov = num(child(lc ?? c, 'horizontal_fov'), 1.047, `camera "${name}" horizontal_fov`)
          const img = child(c, 'image')
          const w = num(img && child(img, 'width'), 320, `camera "${name}" width`)
          const hgt = num(img && child(img, 'height'), 240, `camera "${name}" height`)
          const clip = child(child(c, 'depth_camera') ?? c, 'clip') ?? child(c, 'clip')
          const near = lc ? num(child(lc, 'near'), 0, 'near') : num(clip && child(clip, 'near'), 0.1, `camera "${name}" near`)
          const far = lc ? num(child(lc, 'far'), 1, 'far') : clip ? num(child(clip, 'far'), 100, `camera "${name}" far`) : undefined
          const aspect = lc ? num(child(lc, 'aspect_ratio'), 4 / 3, 'aspect') : hgt > 0 ? w / hgt : 4 / 3
          const cp = c === s ? identity() : poseOf(c, `camera "${name}"`).pose
          const sub = attr(c, 'name') && c !== s ? `${name}/${attr(c, 'name')}` : name
          out.push({ g: { ...g0, kind: 'camera', name: sub, id: i ? `${id}/${i}` : id, fov, aspect, near, far }, pose: () => mul(sensorWorld(), cp), tree })
        }
      } else if (LIDARS.has(type)) {
        const r = child(s, 'ray') ?? child(s, 'lidar')
        const scan = r && (child(r, 'scan') ?? r)
        const hz = scan && child(scan, 'horizontal')
        const vt = scan && child(scan, 'vertical')
        const range = r && child(r, 'range')
        out.push({
          g: {
            ...g0,
            kind: 'lidar',
            minAngle: num(hz && child(hz, 'min_angle'), 0, `lidar "${name}" min_angle`),
            maxAngle: num(hz && child(hz, 'max_angle'), 0, `lidar "${name}" max_angle`),
            samples: num(hz && child(hz, 'samples'), 1, `lidar "${name}" samples`),
            range: num(range && child(range, 'max'), 10, `lidar "${name}" range`),
            minRange: num(range && child(range, 'min'), 0, `lidar "${name}" min range`),
            vMin: num(vt && child(vt, 'min_angle'), 0, `lidar "${name}" vertical min_angle`),
            vMax: num(vt && child(vt, 'max_angle'), 0, `lidar "${name}" vertical max_angle`),
            vSamples: num(vt && child(vt, 'samples'), 1, `lidar "${name}" vertical samples`)
          },
          pose: sensorWorld,
          tree
        })
      } else if (type === 'sonar') {
        const so = child(s, 'sonar')
        out.push({ g: { ...g0, kind: 'sonar', range: num(so && child(so, 'max'), 1, `sonar "${name}" max`), minRange: num(so && child(so, 'min'), 0, 'min'), radius: num(so && child(so, 'radius'), 0.5, `sonar "${name}" radius`) }, pose: sensorWorld, tree })
      } else {
        out.push({ g: { ...g0, kind: 'sensor' }, pose: sensorWorld, tree })
      }
      if (link) {
        const l = link()
        si.link = l
        tree.link = l
        for (const c of tree.children ?? []) c.link = l
      }
    }
    return out
  }
  const lightGizmo = (l: XElement, scope: Scope, base: () => Pose, owner: string, link?: string): { g: Gizmo; pose: () => Pose; tree: TreeNode } => {
    const name = attr(l, 'name') ?? ''
    const type = attr(l, 'type') ?? 'point'
    const id = gizmoId('light', name)
    const { pose, rel, line } = poseOf(l, `light "${name}"`)
    const dir = vec3(child(l, 'direction'), [0, 0, -1], `light "${name}" direction`)
    const c = color(child(l, 'diffuse'), `light "${name}" diffuse`)
    const att = child(l, 'attenuation')
    const range = att && child(att, 'range') ? num(child(att, 'range'), 10, `light "${name}" range`) : undefined
    const spot = child(l, 'spot')
    const inner = spot ? num(child(spot, 'inner_angle'), 0, `light "${name}" inner_angle`) : undefined
    const outer = spot ? num(child(spot, 'outer_angle'), 0, `light "${name}" outer_angle`) : undefined
    const cs = child(l, 'cast_shadows')
    const li: LightInfo = {
      id,
      name,
      type,
      owner,
      link,
      line: l.line,
      castShadows: cs ? bool(cs) : undefined,
      range,
      intensity: child(l, 'intensity') ? num(child(l, 'intensity'), 1, `light "${name}" intensity`) : undefined,
      diffuse: textOf(child(l, 'diffuse')),
      spot: spot ? `inner ${fmt(inner ?? 0)} · outer ${fmt(outer ?? 0)} rad · falloff ${textOf(child(spot, 'falloff')) ?? '0'}` : undefined
    }
    info.lights.push(li)
    const facts: [string, string][] = [['type', type]]
    if (li.castShadows != null) facts.push(['cast shadows', String(li.castShadows)])
    if (li.intensity != null) facts.push(['intensity', fmt(li.intensity)])
    if (li.diffuse) facts.push(['diffuse', li.diffuse])
    if (textOf(child(l, 'specular'))) facts.push(['specular', textOf(child(l, 'specular'))!])
    if (type !== 'point') facts.push(['direction', dir.map(fmt).join(' ')])
    if (att) facts.push(['attenuation', ['range', 'constant', 'linear', 'quadratic'].map((k) => (child(att, k) ? `${k} ${textOf(child(att, k))}` : '')).filter(Boolean).join(' · ')])
    if (li.spot) facts.push(['spot', li.spot])
    return {
      g: {
        kind: 'light',
        name,
        type,
        id,
        origin: toOrigin(identity()),
        direction: Math.hypot(...dir) > 1e-9 ? dir : [0, 0, -1],
        color: c ? [c[0], c[1], c[2]] : [1, 1, 1],
        range,
        innerAngle: inner,
        outerAngle: outer,
        castShadows: li.castShadows
      },
      pose: () => {
        let b = base()
        if (rel && scope.v >= 107) {
          const r = lookup(scope, rel)
          if (r) b = worldPose(r)
          else note('error', `light "${name}": relative_to "${rel}" not found`, line)
        }
        return mul(b, pose)
      },
      tree: { label: name, kind: 'light', tag: type, gizmo: id, link, facts, line: l.line }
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
  type Over = {
    name?: string
    pose?: { pose: Pose; rel?: string; line?: number }
    isStatic?: boolean
    v?: number
    srcPath?: string
    uri?: string
    topLevelPrefix?: boolean
    placement?: string
    /** merge="true" includes (1.9+): links, joints and frames join the parent model. */
    merge?: boolean
  }
  /** Reads a <model> into a new scope under `parent`. `over` carries an <include>'s overrides. */
  const readModel = async (el: XElement, parent: Scope, depth: number, over: Over = {}): Promise<void> => {
    const local = over.name || attr(el, 'name') || 'model'
    const v2 = over.v ?? parent.v
    const merge = !!over.merge && parent !== worldScope
    if (!merge && (parent.names.has(local) || parent.nested.has(local))) note('error', `model name "${local}" is used twice in the same scope`, el.line)
    const prefix = merge ? parent.prefix : over.topLevelPrefix === false ? '' : `${parent.prefix}${local}::`
    const pose = over.pose ?? poseOf(el, `model "${local}"`)
    const node: FNode = {
      id: merge ? `${parent.prefix}_merged__${local}__model__` : prefix.replace(/::$/, '') || local,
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
      isStatic: over.isStatic ?? (bool(child(el, 'static')) || (parent.isStatic && parent !== worldScope)),
      v: v2,
      srcPath: over.srcPath ?? parent.srcPath
    }
    node.inner = scope
    parent.nested.set(local, scope)
    if (merge) parent.names.set(`_merged__${local}__model__`, node)
    const where = `model "${node.id}"`
    const placement = over.placement ?? textOf(child(el, 'placement_frame')) ?? attr(el, 'placement_frame')
    if (placement) node.placement = placement
    checkKnown(el, 'model')
    const flags: string[] = []
    for (const k of ['self_collide', 'enable_wind', 'allow_auto_disable'] as const) {
      const e = child(el, k)
      if (e) flags.push(`${k} ${bool(e, k === 'allow_auto_disable')}`)
    }
    if (merge) flags.push('merged into parent')
    if (placement) flags.push(`placement_frame ${placement}`)
    const mi: ModelInfo = { name: node.id, static: scope.isStatic, links: 0, joints: 0, parent: parent === worldScope ? undefined : parent.node.id, uri: over.uri, flags: flags.length ? flags : undefined }
    info.models.push(mi)
    const mtree: TreeNode = {
      label: merge ? `${local} (merged)` : prefix.replace(/::$/, '').split('::').pop() || local,
      kind: 'model',
      tag: [scope.isStatic ? 'static' : '', over.uri ?? ''].filter(Boolean).join(' · ') || undefined,
      facts: [['name', node.id], ['static', String(scope.isStatic)], ...flags.map((f) => f.split(' ', 2) as [string, string]), ...(over.uri ? [['uri', over.uri] as [string, string]] : []), ['pose', poseText(pose.pose)], ...(pose.rel ? [['relative to', pose.rel] as [string, string]] : [])],
      children: [],
      line: el.line
    }
    ;(treeOf.get(parent) ?? info.tree).push(mtree)
    treeOf.set(scope, mtree.children!)
    const pluginRows = plugins(el, where)
    const selfCollide = child(el, 'self_collide')

    // Links
    for (const l of elements(el, 'link')) {
      const name = attr(l, 'name')
      if (!name) {
        note('error', `${where}: a <link> has no name; skipped`, l.line)
        continue
      }
      if (scope.names.has(name) || (merge && parent.names.has(name))) {
        note('error', `${where}: "${name}" is defined twice; the second one is skipped`, l.line)
        continue
      }
      checkKnown(l, 'link')
      const lp = poseOf(l, `link "${prefix}${name}"`)
      const ln: FNode = { id: `${prefix}${name}`, kind: 'link', raw: lp.pose, relName: v2 >= 107 ? lp.rel : undefined, scope, dflt: () => node, line: l.line }
      scope.names.set(name, ln)
      scope.linkOrder.push(ln)
      const lt: TreeNode = { label: name, kind: 'link', link: ln.id, facts: [['pose', poseText(lp.pose)], ...(lp.rel ? [['relative to', lp.rel] as [string, string]] : [])], children: [], line: l.line }
      mtree.children!.push(lt)
      const rec: LinkRec = { node: ln, el: l, scope, shapes: [], gizmos: [], info: [], tree: lt }
      linkRecs.push(rec)
      mi.links++
      if (scope.isStatic) rec.info.push('static')
      const sc = child(l, 'self_collide') ?? selfCollide
      if (sc && bool(sc)) rec.info.push('self_collide')
      if (child(l, 'gravity') && !bool(child(l, 'gravity'), true)) rec.info.push('gravity off')
      if (child(l, 'kinematic') && bool(child(l, 'kinematic'))) rec.info.push('kinematic')
      if (child(l, 'enable_wind') && bool(child(l, 'enable_wind'))) rec.info.push('wind')
      const inertial = child(l, 'inertial')
      const mass = inertial && child(inertial, 'mass')
      if (inertial) {
        const m = mass ? num(mass, 0, `link "${ln.id}" mass`) : 1
        const ip = poseOf(inertial, `link "${ln.id}" inertial`).pose
        const it = child(inertial, 'inertia')
        const I = (['ixx', 'iyy', 'izz', 'ixy', 'ixz', 'iyz'] as const).map((k, i) => num(it && child(it, k), i < 3 ? 1 : 0, `link "${ln.id}" ${k}`)) as [number, number, number, number, number, number]
        const pa = principalAxes(I)
        rec.inertial = { pose: turned(ip, pa.q), mass: m, box: inertiaBox(m, pa.moments) }
        lt.children!.push({
          label: 'inertial',
          kind: 'inertial',
          link: ln.id,
          tag: `${fmt(m)} kg`,
          facts: [['mass', `${fmt(m)} kg`], ['centre of mass', poseText(ip)], ['inertia', `ixx ${fmt(I[0])} · iyy ${fmt(I[1])} · izz ${fmt(I[2])} · ixy ${fmt(I[3])} · ixz ${fmt(I[4])} · iyz ${fmt(I[5])}`], ['principal moments', pa.moments.map(fmt).join(' · ')]],
          line: inertial.line
        })
      }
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
      const id = gizmoId('frame', name)
      frameGizmos.push({ node: fnode, g: { kind: 'frame', name, type: 'frame', id, origin: toOrigin(identity()) } })
      mtree.children!.push({ label: name, kind: 'frame', gizmo: id, tag: attached ? `→ ${attached}` : undefined, facts: [['attached to', attached ?? '__model__'], ['pose', poseText(fp.pose)], ...(fp.rel ? [['relative to', fp.rel] as [string, string]] : [])], line: f.line })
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
      const type = attr(j, 'type') ?? ''
      const jt: TreeNode = { label: name, kind: 'joint', tag: type, facts: [['type', type], ['parent', textOf(child(j, 'parent')) ?? '?'], ['child', childName]], line: j.line }
      mtree.children!.push(jt)
      jointRecs.push({ node: jn, el: j, scope, name: `${prefix}${name}`, type, tree: jt })
      mi.joints++
    }
    // Merged models: their names belong to the parent model.
    if (merge) {
      for (const [k, n] of scope.names) if (!parent.names.has(k)) parent.names.set(k, n)
      if (!parent.canonicalName && !parent.linkOrder.length) parent.linkOrder.push(...scope.linkOrder)
    }
    // Nested models and includes (after this scope's names exist, so relative_to can refer to them)
    for (const m of elements(el, 'model')) await readModel(m, scope, depth + 1)
    for (const inc of elements(el, 'include')) await includeInto(inc, scope, depth + 1)
    // Lights in a model (1.7+)
    for (const l of elements(el, 'light')) {
      const lg = lightGizmo(l, scope, () => worldPose(node), where)
      worldGizmos.push(lg)
      mtree.children!.push(lg.tree)
    }
    mtree.children!.push(...pluginRows)
    // Shapes, sensors and lights of this model's links.
    for (const rec of linkRecs.filter((r) => r.scope === scope)) {
      const l = rec.el
      const lname = rec.node.id
      const shapes = (tag: 'visual' | 'collision') => {
        for (const vEl of elements(l, tag)) {
          const vname = attr(vEl, 'name') ?? ''
          const vw = `link "${lname}" ${tag}${vname ? ` "${vname}"` : ''}`
          checkKnown(vEl, tag)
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
          const facts: [string, string][] = [['geometry', geomText(g)]]
          const mt = matText(mat2)
          if (mt) facts.push(['material', mt])
          if (tr) facts.push(['transparency', tr])
          if (!isIdentity(vp.pose)) facts.push(['pose', poseText(vp.pose)])
          if (child(vEl, 'laser_retro')) facts.push(['laser_retro', textOf(child(vEl, 'laser_retro')) ?? ''])
          if (child(vEl, 'cast_shadows')) facts.push(['cast shadows', textOf(child(vEl, 'cast_shadows')) ?? ''])
          const vt: TreeNode = { label: vname || tag, kind: tag, tag: g.type, link: lname, facts, line: vEl.line }
          if (tag === 'visual') {
            const pr = plugins(vEl, vw, lname)
            if (pr.length) vt.children = pr
          }
          rec.tree.children!.push(vt)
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
      for (const sg of sensorGizmos(l, scope, () => worldPose(rec.node), `link "${lname}"`, () => lname)) {
        rec.gizmos.push({ g: sg.g, pose: lazyPose(sg.pose) })
        if (!rec.tree.children!.includes(sg.tree)) rec.tree.children!.push(sg.tree)
      }
      for (const lt of elements(l, 'light')) {
        const lg = lightGizmo(lt, scope, () => worldPose(rec.node), `link "${lname}"`, lname)
        rec.gizmos.push({ g: lg.g, pose: lazyPose(lg.pose) })
        rec.tree.children!.push(lg.tree)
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
    const uri = textOf(child(inc, 'uri')) ?? ''
    const nameOver = textOf(child(inc, 'name'))
    const pose = child(inc, 'pose') ? poseOf(inc, `include "${nameOver ?? uri}"`) : undefined
    const staticOver = child(inc, 'static') ? bool(child(inc, 'static')) : undefined
    const placement = textOf(child(inc, 'placement_frame')) || undefined
    const merge = attr(inc, 'merge') === 'true'
    if (merge && scope === worldScope) note('warning', `include "${uri}": merge="true" only works inside a model; included as a model`, inc.line)
    if (!got) {
      ;(treeOf.get(scope) ?? info.tree).push({ label: nameOver ?? uri, kind: 'include', tag: info.includes[info.includes.length - 1]?.state, facts: [['uri', uri], ['state', info.includes[info.includes.length - 1]?.state ?? '?']], line: inc.line })
      return
    }
    if (got.el.name === 'light') {
      const lg = lightGizmo(got.el, scope, () => worldPose(scope.node), scope === worldScope ? 'world' : `model "${scope.node.id}"`)
      if (pose) lg.pose = () => mul(worldPose(scope.node), pose.pose)
      worldGizmos.push(lg)
      ;(treeOf.get(scope) ?? info.tree).push(lg.tree)
      return
    }
    if (got.el.name === 'actor') {
      if (scope === worldScope) readActor(got.el, { name: nameOver, pose: pose?.pose, srcPath: got.file.path })
      else note('info', `actor "${attr(got.el, 'name') ?? ''}" included inside a model is listed, not drawn`)
      return
    }
    const incPlugins = plugins(inc, `include "${nameOver ?? uri}"`)
    await readModel(got.el, scope, depth, {
      name: nameOver,
      pose: pose ?? poseOf(got.el, `model "${nameOver ?? attr(got.el, 'name')}"`),
      isStatic: staticOver ?? (bool(child(got.el, 'static')) || undefined),
      v: got.v,
      srcPath: got.file.path,
      uri,
      topLevelPrefix,
      placement,
      merge
    })
    if (incPlugins.length) (treeOf.get(scope) ?? info.tree).push(...incPlugins)
  }

  // --- actors, populations, roads
  /** An actor: a figure (its skin mesh, else a placeholder) on its scripted trajectory. */
  const readActor = (a: XElement, over: { name?: string; pose?: Pose; srcPath?: string } = {}) => {
    const name = over.name || attr(a, 'name') || 'actor'
    const scope: Scope = { ...worldScope, srcPath: over.srcPath ?? worldScope.srcPath }
    const pose = over.pose ?? poseOf(a, `actor "${name}"`).pose
    const linkName = `actor:${name}`
    const skinEl = child(a, 'skin')
    const skinUri = textOf(skinEl && child(skinEl, 'filename'))
    const skinScale = num(skinEl && child(skinEl, 'scale'), 1, `actor "${name}" skin scale`)
    const shapes: ExtraLink['shapes'] = []
    // A person-sized capsule stands in until (or instead of) the skin mesh.
    const figure: Shape = { name: 'figure', origin: toOrigin(identity()), geometry: { type: 'capsule', radius: 0.22, length: 1.1 }, material: { rgba: [0.95, 0.55, 0.2, 1] } }
    if (skinUri) {
      shapes.push({ kind: 'visual', shape: { name: 'skin', origin: toOrigin(identity()), geometry: { type: 'mesh', filename: fileRef(skinUri, scope), scale: [skinScale, skinScale, skinScale] } }, pose: identity() })
      shapes.push({ kind: 'collision', shape: figure, pose: identity() })
    } else shapes.push({ kind: 'visual', shape: figure, pose: identity() })
    const script = child(a, 'script')
    const trajectories: ActorInfo['trajectories'] = []
    for (const t of script ? elements(script, 'trajectory') : []) {
      const wps = elements(t, 'waypoint')
        .map((w) => ({ time: num(child(w, 'time'), 0, `actor "${name}" waypoint time`), pose: poseOf(w, `actor "${name}" waypoint`).pose }))
        .sort((x, y) => x.time - y.time)
      if (wps.length) trajectories.push({ id: attr(t, 'id') ?? String(trajectories.length), type: attr(t, 'type') ?? '', waypoints: wps })
    }
    const ai: ActorInfo = {
      name,
      link: linkName,
      skin: skinUri ? fileRef(skinUri, scope) : undefined,
      animations: elements(a, 'animation').map((an) => ({ name: attr(an, 'name') ?? '', filename: textOf(child(an, 'filename')) ?? '' })),
      loop: bool(script && child(script, 'loop'), true),
      delayStart: num(script && child(script, 'delay_start'), 0, `actor "${name}" delay_start`),
      autoStart: bool(script && child(script, 'auto_start'), true),
      trajectories,
      line: a.line
    }
    info.actors.push(ai)
    // The figure starts where its first trajectory starts (Gazebo moves it there), else at its pose.
    const start = trajectories[0]?.waypoints[0]?.pose ?? pose
    extraLinks.push({ name: linkName, pose: start, shapes, info: ['actor'], isStatic: false })
    const total = trajectories.reduce((s, t) => s + (t.waypoints[t.waypoints.length - 1].time - t.waypoints[0].time), 0)
    const pluginRows = plugins(a, `actor "${name}"`, linkName)
    if (elements(a, 'link').length) note('info', `actor "${name}": its own <link>s are not drawn`, a.line)
    info.tree.push({
      label: name,
      kind: 'actor',
      tag: trajectories.length ? `${trajectories.length} trajector${trajectories.length === 1 ? 'y' : 'ies'}` : 'no script',
      link: linkName,
      facts: [
        ['skin', skinUri ?? '(none)'],
        ...ai.animations.map((x) => ['animation', `${x.name} — ${x.filename}`] as [string, string]),
        ['script', trajectories.length ? `${trajectories.reduce((s, t) => s + t.waypoints.length, 0)} waypoints · ${fmt(total)} s · loop ${ai.loop} · delay ${fmt(ai.delayStart)} s · auto start ${ai.autoStart}` : 'none (driven by a plugin, or still)'],
        ...trajectories.map((t) => [`trajectory ${t.id}`, `${t.type || '?'} · ${t.waypoints.length} waypoints`] as [string, string])
      ],
      children: pluginRows.length ? pluginRows : undefined,
      line: a.line
    })
  }

  /** Shapes of a model in its own frame (links at their poses; nested models and includes too),
   *  for population clones. Joints are not followed: clones are drawn at their home pose. */
  const flatten = async (el: XElement, scope: Scope, depth: number, out: { kind: 'visual' | 'collision'; shape: Shape; pose: Pose }[], base: Pose) => {
    if (depth > 8) return
    const names = new Map<string, Pose>()
    for (const l of elements(el, 'link')) {
      const lp = poseOf(l, 'population link')
      const lb = lp.rel && names.has(lp.rel) ? mul(names.get(lp.rel)!, lp.pose) : lp.pose
      names.set(attr(l, 'name') ?? '', lb)
      for (const tag of ['visual', 'collision'] as const) {
        for (const vEl of elements(l, tag)) {
          const g = geometry(child(vEl, 'geometry'), `population ${tag}`, scope)
          if (!g) continue
          const vp = poseOf(vEl, `population ${tag}`).pose
          out.push({ kind: tag, shape: { name: attr(vEl, 'name') ?? undefined, origin: toOrigin(identity()), geometry: g, material: tag === 'visual' ? material(child(vEl, 'material'), 'population visual', scope) : undefined }, pose: mul(base, mul(lb, vp)) })
        }
      }
    }
    for (const m of elements(el, 'model')) await flatten(m, scope, depth + 1, out, mul(base, poseOf(m, 'population model').pose))
    for (const inc of elements(el, 'include')) {
      const got = await readInclude(inc, scope, depth + 1)
      if (got && got.el.name === 'model') {
        const p = child(inc, 'pose') ? poseOf(inc, 'population include').pose : poseOf(got.el, 'population model').pose
        await flatten(got.el, { ...scope, srcPath: got.file.path, v: got.v }, depth + 1, out, mul(base, p))
      }
    }
  }
  let clonesLeft = MAX_CLONES
  /** A population: its model cloned by Gazebo's distribution rules, all clones as one link. */
  const readPopulation = async (p: XElement) => {
    const name = attr(p, 'name') ?? 'population'
    const spec = populationSpec(p)
    const pose = poseOf(p, `population "${name}"`).pose
    const template = child(p, 'model') ?? child(p, 'include')
    const shapes: { kind: 'visual' | 'collision'; shape: Shape; pose: Pose }[] = []
    let modelName = ''
    if (template?.name === 'model') {
      modelName = attr(template, 'name') ?? ''
      await flatten(template, worldScope, 0, shapes, identity())
    } else if (template) {
      const got = await readInclude(template, worldScope, 0)
      modelName = textOf(child(template, 'name')) ?? textOf(child(template, 'uri')) ?? ''
      if (got?.el.name === 'model') await flatten(got.el, { ...worldScope, srcPath: got.file.path, v: got.v }, 0, shapes, identity())
    }
    const offsets = populationOffsets(spec, name, Math.max(0, clonesLeft))
    if (offsets.length < spec.count) note('warning', `population "${name}": ${spec.count} clones, ${offsets.length} drawn (at most ${MAX_CLONES} in all)`, p.line)
    clonesLeft -= offsets.length
    const linkName = `population:${name}`
    const link: ExtraLink = { name: linkName, pose: identity(), shapes: [], info: ['population', `${offsets.length} clones`], isStatic: true }
    // Gazebo keeps only the position of each clone (pose position + offset), not the rotation.
    for (const o of offsets) {
      const at: Pose = { p: [pose.p[0] + o[0], pose.p[1] + o[1], pose.p[2] + o[2]], q: [0, 0, 0, 1] }
      for (const s of shapes) link.shapes.push({ kind: s.kind, shape: { ...s.shape, origin: toOrigin(identity()) }, pose: mul(at, s.pose) })
    }
    if (!shapes.length) note('warning', `population "${name}": its model has nothing to draw${template ? '' : ' (no <model> or <include>)'}`, p.line)
    if (link.shapes.length) extraLinks.push(link)
    info.populations.push({ name, model: modelName, count: offsets.length, distribution: spec.distribution, link: linkName, line: p.line })
    info.models.push({ name: `${name} (population)`, static: true, links: 1, joints: 0, flags: [`${offsets.length} × ${modelName || '?'}`, spec.distribution] })
    const region = spec.region.cylinder ? `cylinder r ${fmt(spec.region.cylinder.radius)} · l ${fmt(spec.region.cylinder.length)} m` : `box ${spec.region.box!.map(fmt).join(' × ')} m`
    info.tree.push({
      label: name,
      kind: 'population',
      tag: `${offsets.length} × ${modelName || '?'}`,
      link: link.shapes.length ? linkName : undefined,
      facts: [
        ['model', modelName || '?'],
        ['count', String(spec.count)],
        ['distribution', spec.distribution === 'grid' ? `grid ${spec.rows} × ${spec.cols} · step ${spec.step.map(fmt).join(' ')}` : spec.distribution],
        ['region', spec.distribution === 'grid' ? '(grid)' : region],
        ['pose', poseText(pose)],
        ['placement', 'deterministic (random: seeded by the name; uniform: evenly spread points)']
      ],
      line: p.line
    })
  }
  /** A road: a flat ribbon of its width along its points. */
  const readRoad = (r: XElement) => {
    const name = attr(r, 'name') ?? 'road'
    const width = num(child(r, 'width'), 1, `road "${name}" width`)
    const pts = elements(r, 'point').map((pt) => vec3(pt, [0, 0, 0], `road "${name}" point`))
    const mat = material(child(r, 'material'), `road "${name}"`, worldScope) ?? { rgba: SCRIPT_COLORS['gazebo/road'] }
    const link: ExtraLink = { name: `road:${name}`, pose: identity(), shapes: [], info: ['road', `width ${fmt(width)} m`], isStatic: true }
    let length = 0
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]]
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const len = Math.hypot(...d)
      if (len < 1e-9) continue
      length += len
      const yaw = Math.atan2(d[1], d[0])
      const pitch = -Math.atan2(d[2], Math.hypot(d[0], d[1]))
      const mid: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 + 0.005]
      // Segments overlap by half the width so bends have no gaps.
      link.shapes.push({ kind: 'visual', shape: { origin: toOrigin(identity()), geometry: { type: 'box', size: [len + width * 0.5, width, 0.01] }, material: mat }, pose: fromRpy(mid, [0, pitch, yaw]) })
    }
    if (link.shapes.length) extraLinks.push(link)
    else note('warning', `road "${name}": fewer than two points`, r.line)
    info.tree.push({ label: name, kind: 'road', tag: `${pts.length} points`, link: link.shapes.length ? link.name : undefined, facts: [['width', `${fmt(width)} m`], ['points', String(pts.length)], ['length', `${fmt(length)} m`], ['material', matText(mat) ?? '']], line: r.line })
  }

  // --- read the file
  const singleModel = !worlds.length && models.length === 1 && !lightsTop.length && !actors.length
  if (worlds.length) {
    const w = worlds[0]
    info.kind = 'world'
    info.name = attr(w, 'name') ?? ''
    checkKnown(w, 'world')
    info.facts = worldFacts(w)
    info.view = guiView(w)
    const physics = elements(w, 'physics').find((p) => attr(p, 'default') === 'true') ?? child(w, 'physics')
    if (physics) {
      const step = textOf(child(physics, 'max_step_size'))
      const rtf = textOf(child(physics, 'real_time_factor'))
      info.world.push(['physics', `${attr(physics, 'type') ?? 'ode'}${step ? ` · step ${step} s` : ''}${rtf ? ` · RTF ${rtf}` : ''}`])
    }
    const gravity = textOf(child(w, 'gravity')) ?? (physics ? textOf(child(physics, 'gravity')) : undefined)
    if (gravity) info.world.push(['gravity', gravity])
    const sc = child(w, 'spherical_coordinates')
    if (sc) info.world.push(['spherical coordinates', ['latitude_deg', 'longitude_deg', 'elevation'].map((k) => textOf(child(sc, k)) ?? '0').join(' · ')])
    const worldTree: TreeNode = { label: info.name || 'world', kind: 'world', tag: `SDFormat ${info.version}`, children: [] }
    info.tree.push(worldTree)
    for (const g of info.facts) worldTree.children!.push({ label: g.title, kind: g.title === 'physics' ? 'physics' : 'scene', facts: g.rows })
    // World-level frames (1.7+)
    for (const f of elements(w, 'frame')) {
      const name = attr(f, 'name')
      if (!name) continue
      const fp = poseOf(f, `frame "${name}"`)
      const attached = attr(f, 'attached_to') || undefined
      const fnode: FNode = { id: name, kind: 'frame', raw: fp.pose, relName: fp.rel, scope: worldScope, attachedTo: attached, line: f.line }
      fnode.dflt = () => (attached ? lookup(worldScope, attached) : worldNode) ?? worldNode
      worldScope.names.set(name, fnode)
      const id = gizmoId('frame', name)
      frameGizmos.push({ node: fnode, g: { kind: 'frame', name, type: 'frame', id, origin: toOrigin(identity()) } })
      worldTree.children!.push({ label: name, kind: 'frame', gizmo: id, tag: attached ? `→ ${attached}` : undefined, facts: [['attached to', attached ?? 'world'], ['pose', poseText(fp.pose)]], line: f.line })
    }
    for (const l of elements(w, 'light')) {
      const lg = lightGizmo(l, worldScope, () => identity(), 'world')
      worldGizmos.push(lg)
      worldTree.children!.push(lg.tree)
    }
    worldTree.children!.push(...plugins(w, 'world'))
    for (const m of elements(w, 'model')) await readModel(m, worldScope, 0)
    for (const inc of elements(w, 'include')) await includeInto(inc, worldScope, 0)
    for (const a of elements(w, 'actor')) readActor(a)
    for (const p of elements(w, 'population')) await readPopulation(p)
    for (const r of elements(w, 'road')) readRoad(r)
    // A saved state (Gazebo Classic "save world"): models inserted at save time are read, and top-level
    // models move to their saved poses (world frame), as Gazebo does when it loads the world.
    for (const st of elements(w, 'state')) {
      const ins = child(st, 'insertions')
      for (const m of ins ? elements(ins, 'model') : []) if (!worldScope.nested.has(attr(m, 'name') ?? '')) await readModel(m, worldScope, 0)
      const moved: string[] = []
      for (const ms of elements(st, 'model')) {
        const sc2 = worldScope.nested.get(attr(ms, 'name') ?? '')
        const pe = child(ms, 'pose')
        if (!sc2 || !pe) continue
        const sp = poseOf(ms, `state of model "${attr(ms, 'name')}"`)
        sc2.node.raw = sp.pose
        sc2.node.relName = undefined
        sc2.node.placement = undefined
        moved.push(attr(ms, 'name') ?? '')
      }
      const del = child(st, 'deletions')
      const deleted = del ? elements(del, 'name').map((n) => textOf(n) ?? '') : []
      if (moved.length) note('info', `saved state${attr(st, 'world_name') ? ` of "${attr(st, 'world_name')}"` : ''}${textOf(child(st, 'sim_time')) ? ` at sim time ${textOf(child(st, 'sim_time'))}` : ''}: ${moved.length} model${moved.length === 1 ? '' : 's'} drawn at their saved poses`, st.line)
      if (deleted.length) note('info', `saved state lists ${deleted.length} deleted model${deleted.length === 1 ? '' : 's'}: ${deleted.slice(0, 5).join(', ')}`, st.line)
      worldTree.children!.push({ label: 'state', kind: 'scene', tag: textOf(child(st, 'sim_time')) ?? undefined, facts: [['sim time', textOf(child(st, 'sim_time')) ?? '?'], ['models moved', moved.join(', ') || '—'], ['inserted', ins ? String(elements(ins, 'model').length) : '0'], ['deleted', deleted.join(', ') || '—']], line: st.line })
    }
  } else {
    info.kind = models.length ? 'model' : actors.length ? 'actor' : 'light'
    for (const l of lightsTop) {
      const lg = lightGizmo(l, worldScope, () => identity(), 'world')
      worldGizmos.push(lg)
      info.tree.push(lg.tree)
    }
    for (const m of models) await readModel(m, worldScope, 0, { topLevelPrefix: !singleModel })
    for (const a of actors) readActor(a)
    info.name = models.length ? (attr(models[0], 'name') ?? '') : (attr(actors[0] ?? lightsTop[0] ?? root, 'name') ?? '')
  }
  if (!linkRecs.length && !worldGizmos.length && !info.includes.length && !extraLinks.length) {
    throw new SdfError('sdf-empty', info.kind === 'world' ? 'the world has no models or lights' : 'the file has no links')
  }
  info.notDrawn = [...notDrawn].map(([tag, r]) => ({ tag, ...r })).sort((a, b) => b.count - a.count)
  // Which simulator the plugins (and sensor types) are written for.
  const classic = info.plugins.some((p) => /^lib(gazebo_|gazebo_ros)|gazebo_ros|^libgazebo/i.test(p.filename))
  const sim = info.plugins.some((p) => /gz-sim|ignition-gazebo|gz::sim|ignition::gazebo|^gz-|^ignition-/i.test(p.filename + ' ' + p.name)) || info.sensors.some((s) => /^(gpu_lidar|rgbd_camera|depth_camera|thermal_camera|segmentation_camera|boundingbox_camera|navsat)$/.test(s.type))
  info.dialect = classic && sim ? 'Gazebo Classic and Gazebo Sim plugins' : classic ? 'Gazebo Classic' : sim ? 'Gazebo Sim' : undefined
  if (info.dialect) info.world.push(['simulator', info.dialect])

  // --- the robot model
  const robot: Robot = { name: info.name, links: [], joints: [], linkIndex: new Map(), jointIndex: new Map(), roots: [], materials: new Map(), notes }
  const rootLink: Link = { name: 'world', visuals: [], collisions: [], parentJoint: -1, childJoints: [] }
  robot.links.push(rootLink)
  robot.linkIndex.set('world', 0)
  const linkWorld = new Map<number, Pose>([[0, identity()]])
  const pending: { link: number; shape: Shape; pose: Pose; kind: 'visual' | 'collision' }[] = []
  const pendingGizmos: { link: number; g: Gizmo; pose: Pose }[] = []
  const pendingInertia: { link: number; pose: Pose; mass: number; box: Vec3 }[] = []
  for (const rec of linkRecs) {
    const k = robot.links.length
    const link: Link = { name: rec.node.id, visuals: [], collisions: [], parentJoint: -1, childJoints: [], info: rec.info.length ? rec.info : undefined }
    robot.links.push(link)
    robot.linkIndex.set(link.name, k)
    const lw = worldPose(rec.node)
    linkWorld.set(k, lw)
    for (const s of rec.shapes) {
      ;(s.kind === 'visual' ? link.visuals : link.collisions).push(s.shape)
      pending.push({ link: k, shape: s.shape, pose: s.pose, kind: s.kind })
    }
    for (const g of rec.gizmos) pendingGizmos.push({ link: k, g: g.g, pose: g.pose })
    if (rec.inertial) {
      link.mass = rec.inertial.mass
      pendingInertia.push({ link: k, pose: mul(lw, rec.inertial.pose), mass: rec.inertial.mass, box: rec.inertial.box })
    }
  }
  const extraStatic = new Set<string>()
  for (const x of extraLinks) {
    const k = robot.links.length
    const link: Link = { name: x.name, visuals: [], collisions: [], parentJoint: -1, childJoints: [], info: x.info }
    robot.links.push(link)
    robot.linkIndex.set(x.name, k)
    linkWorld.set(k, x.pose)
    if (x.isStatic) extraStatic.add(x.name)
    for (const s of x.shapes) {
      ;(s.kind === 'visual' ? link.visuals : link.collisions).push(s.shape)
      pending.push({ link: k, shape: s.shape, pose: mul(x.pose, s.pose), kind: s.kind })
    }
  }
  for (const g of worldGizmos) pendingGizmos.push({ link: 0, g: g.g, pose: lazyPose(g.pose) })
  for (const f of frameGizmos) {
    const at = attachedLink(f.node)
    const k = at && at.kind !== 'world' ? robot.linkIndex.get(at.id) : 0
    pendingGizmos.push({ link: k ?? 0, g: f.g, pose: lazyPose(() => worldPose(f.node)) })
  }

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
    rec.tree.link = childL ?? undefined
    const jp = plugins(el, where, childL ?? undefined)
    for (const sg of sensorGizmos(el, scope, () => worldPose(rec.node), where, () => childL ?? undefined)) {
      const ck = childL ? robot.linkIndex.get(childL) : undefined
      if (ck != null) pendingGizmos.push({ link: ck, g: sg.g, pose: lazyPose(sg.pose) })
      ;(rec.tree.children ??= []).includes(sg.tree) || rec.tree.children.push(sg.tree)
    }
    if (jp.length) (rec.tree.children ??= []).push(...jp)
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
    const isStatic = extraStatic.has(l.name) || staticModels.has(modelOfLink(l.name)) || (singleModel && info.models[0]?.static)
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
  for (const p of pendingInertia) robot.links[p.link].inertial = { origin: toOrigin(mul(inv(drawFrame.get(p.link) ?? identity()), p.pose)), mass: p.mass, box: p.box }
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
/** A pose as "x y z · roll pitch yaw". */
function poseText(p: Pose): string {
  const o = toOrigin(p)
  return `${o.xyz.map(fmt).join(' ')} · ${o.rpy.map(fmt).join(' ')}`
}
