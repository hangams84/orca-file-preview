/** MuJoCo MJCF (.mjcf, .xml with a <mujoco> root) → the robot model the URDF preview draws
 *  (urdf/model.ts). The world body becomes the root link `world`; each <body> a link; its joints a chain
 *  of single-axis joints (hinge → revolute/continuous, slide → prismatic, ball → three hinges through
 *  hidden links, free → a floating joint); a body without joints is welded to its parent.
 *  Orientations follow the MJCF reference: quat (w x y z), axisangle, euler with compiler eulerseq
 *  (lower case: rotating axes, upper case: fixed axes), xyaxes, zaxis, and fromto for geoms; angles in
 *  degrees unless <compiler angle="radian">. <default> classes (nested, class/childclass), <include>
 *  (read through `fetch`: files the user handed over), <frame>, assets (meshes, textures, materials,
 *  height fields), and the tables of actuators, sensors, tendons, equality constraints, contact pairs
 *  and keyframes (with the qpos address of each joint). No DOM, no three.js: unit tests run in Node. */
import { attr, elements, parseXml, XmlError, type XElement } from '../urdf/xml.ts'
import { checkMimics, linkTree, type Geometry, type Gizmo, type Joint, type Link, type Material, type Robot, type Shape, type Vec3 } from '../urdf/model.ts'
import type { Note } from '../urdf/xacro.ts'
import { axisAngle, cross, fromAxes, identity, mul, qmul, qnorm, toOrigin, unit, zTo, type Pose, type Quat } from './math.ts'

export interface MjFile {
  text: string
  path?: string
}
export type MjFetch = (file: string, from: string | undefined) => Promise<MjFile | null>

export interface MjTexture {
  name: string
  type: string
  builtin: string
  rgb1: [number, number, number]
  rgb2: [number, number, number]
  mark: string
  markrgb: [number, number, number]
  width: number
  height: number
  file?: string
}
export interface MjRow {
  [key: string]: string
}
export interface MjJointRef {
  name: string
  type: 'hinge' | 'slide' | 'ball' | 'free'
  body: string
  /** qpos address and width (free 7, ball 4, hinge/slide 1). */
  adr: number
  /** Names of the model joints that stand for it (a ball: three). */
  parts: string[]
}
export interface MjInfo {
  model: string
  angle: 'degree' | 'radian'
  rows: [string, string][]
  bodies: number
  joints: number
  geoms: number
  nq: number
  nv: number
  actuators: MjRow[]
  sensors: MjRow[]
  tendons: MjRow[]
  equality: MjRow[]
  contact: MjRow[]
  keyframes: { name: string; time: number; qpos: number[]; ctrl: number[]; line: number }[]
  jointRefs: MjJointRef[]
  meshes: { name: string; file: string }[]
  textures: MjTexture[]
  materials: { name: string; rgba: string; texture: string }[]
  hfields: { name: string; file: string; size: string }[]
  includes: { file: string; line: number; state: 'loaded' | 'missing'; path?: string }[]
}
export interface MjLoaded {
  robot: Robot
  meshes: { link: string; filename: string; kind: 'visual' | 'collision' }[]
  textures: { link: string; filename: string }[]
  dof: number
  mj: MjInfo
}

export class MjcfError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly line?: number
  ) {
    super(message)
    this.name = 'MjcfError'
  }
}

const MAX_INCLUDE_DEPTH = 16

/** Replaces each <include file="…"/> by the children of the included file's root, recursively. */
async function expandIncludes(root: XElement, fetch: MjFetch | undefined, path: string | undefined, info: MjInfo['includes'], notes: Note[], depth = 0): Promise<void> {
  for (let i = 0; i < root.children.length; i++) {
    const c = root.children[i]
    if (c.type !== 'element') continue
    if (c.name !== 'include') {
      await expandIncludes(c, fetch, path, info, notes, depth)
      continue
    }
    const file = attr(c, 'file') ?? ''
    if (depth >= MAX_INCLUDE_DEPTH) {
      notes.push({ level: 'error', message: `include "${file}": nested more than ${MAX_INCLUDE_DEPTH} levels; skipped`, line: c.line })
      continue
    }
    const got = file && fetch ? await fetch(file, path) : null
    if (!got) {
      info.push({ file, line: c.line, state: 'missing' })
      root.children.splice(i, 1)
      i--
      continue
    }
    let sub: XElement
    try {
      sub = parseXml(got.text)
    } catch (e) {
      notes.push({ level: 'error', message: `include "${file}": ${(e as Error).message}`, line: c.line })
      info.push({ file, line: c.line, state: 'missing', path: got.path })
      root.children.splice(i, 1)
      i--
      continue
    }
    info.push({ file, line: c.line, state: 'loaded', path: got.path })
    // MuJoCo resolves nested include paths against the main model file's directory.
    await expandIncludes(sub, fetch, path, info, notes, depth + 1)
    // the included root (<mujoco>, or <mujocoinclude> in older models) is dropped, its children stay
    const kids = sub.name === 'mujoco' || sub.name === 'mujocoinclude' ? sub.children : [sub]
    root.children.splice(i, 1, ...kids)
    i += kids.length - 1
  }
}

export async function loadMjcf(text: string, opts: { fetch?: MjFetch; path?: string } = {}): Promise<MjLoaded> {
  let root: XElement
  try {
    root = parseXml(text)
  } catch (e) {
    if (e instanceof XmlError) throw new MjcfError('mjcf-xml', e.message, e.line)
    throw e
  }
  if (root.name !== 'mujoco') throw new MjcfError('mjcf-root', `the root element is <${root.name}>, not <mujoco>`)
  const includes: MjInfo['includes'] = []
  const early: Note[] = []
  await expandIncludes(root, opts.fetch, opts.path, includes, early)
  const out = buildMjcf(root)
  out.mj.includes = includes
  out.robot.notes.unshift(...early)
  for (const i of includes.filter((x) => x.state === 'missing')) out.robot.notes.push({ level: 'warning', message: `include "${i.file}" not loaded: hand over its folder with 📁`, line: i.line })
  return out
}

type Defaults = Map<string, Record<string, string>>

const nums = (s: string | undefined): number[] | null => {
  if (s == null || !s.trim()) return null
  const v = s.trim().split(/[\s,]+/).map(Number)
  return v.every(Number.isFinite) ? v : null
}
const triple = (v: number[] | null, d: Vec3): Vec3 => (v && v.length >= 3 ? [v[0], v[1], v[2]] : [...d] as Vec3)
const rgbOf = (s: string | undefined, d: [number, number, number]): [number, number, number] => {
  const v = nums(s)
  return v && v.length >= 3 ? [v[0], v[1], v[2]] : d
}

/** Builds the model from an expanded <mujoco> tree. */
export function buildMjcf(root: XElement): MjLoaded {
  const notes: Note[] = []
  const seenNote = new Set<string>()
  const note = (level: Note['level'], message: string, line?: number) => {
    if (seenNote.has(level + message) || notes.length >= 300) return
    seenNote.add(level + message)
    notes.push({ level, message, line })
  }
  const model = attr(root, 'model') ?? 'MuJoCo Model'

  // compiler (the last one wins for each attribute)
  const comp: Record<string, string> = {}
  for (const c of elements(root, 'compiler')) for (const [k, v] of c.attrs) comp[k] = v
  const angle: 'degree' | 'radian' = comp.angle === 'radian' ? 'radian' : 'degree'
  const deg = angle === 'degree' ? Math.PI / 180 : 1
  const eulerseq = /^[xyzXYZ]{3}$/.test(comp.eulerseq ?? '') ? comp.eulerseq : 'xyz'
  const autolimits = comp.autolimits !== 'false'
  const dirOf = (d: string | undefined) => (d ? d.replace(/\\/g, '/').replace(/\/?$/, '/') : '')
  const meshdir = dirOf(comp.meshdir ?? comp.assetdir)
  const texturedir = dirOf(comp.texturedir ?? comp.assetdir)
  if (comp.coordinate === 'global') note('error', 'compiler coordinate="global" was removed from MuJoCo (2.3.3): positions are read as local')

  // defaults
  const classes = new Map<string, Defaults>()
  const readDefault = (el: XElement, parent: Defaults | null, name: string) => {
    const d: Defaults = classes.get(name) ?? new Map(parent ? [...parent].map(([k, v]) => [k, { ...v }]) : [])
    for (const c of elements(el)) {
      if (c.name === 'default') continue
      const cur = d.get(c.name) ?? {}
      for (const [k, v] of c.attrs) cur[k] = v
      d.set(c.name, cur)
    }
    classes.set(name, d)
    for (const c of elements(el, 'default')) {
      const cls = attr(c, 'class')
      if (!cls) note('warning', 'a nested <default> has no class; skipped', c.line)
      else readDefault(c, d, cls)
    }
  }
  for (const d of elements(root, 'default')) readDefault(d, null, attr(d, 'class') ?? 'main')
  if (!classes.has('main')) classes.set('main', new Map())
  const get = (el: XElement, name: string, cls: string): string | undefined => {
    const own = attr(el, name)
    if (own != null) return own
    const c = classes.get(cls)
    if (!c) return undefined
    const tag = el.name === 'freejoint' ? 'joint' : el.name
    return c.get(tag)?.[name]
  }
  const classOf = (el: XElement, inherited: string) => {
    const c = attr(el, 'class')
    if (c && !classes.has(c)) note('warning', `class "${c}" is not defined; defaults of "main" used`, el.line)
    return c && classes.has(c) ? c : inherited
  }

  // orientation of an element (own attributes, then its class defaults)
  const orient = (el: XElement, cls: string): Quat => {
    const g = (n: string) => get(el, n, cls)
    const q = nums(g('quat'))
    if (q && q.length >= 4) return qnorm([q[1], q[2], q[3], q[0]])
    const aa = nums(g('axisangle'))
    if (aa && aa.length >= 4) return axisAngle([aa[0], aa[1], aa[2]], aa[3] * deg)
    const eu = nums(g('euler'))
    if (eu && eu.length >= 3) {
      let r: Quat = [0, 0, 0, 1]
      for (let i = 0; i < 3; i++) {
        const ch = eulerseq[i]
        const ax: Vec3 = ch.toLowerCase() === 'x' ? [1, 0, 0] : ch.toLowerCase() === 'y' ? [0, 1, 0] : [0, 0, 1]
        const step = axisAngle(ax, eu[i] * deg)
        r = ch === ch.toLowerCase() ? qmul(r, step) : qmul(step, r)
      }
      return qnorm(r)
    }
    const xy = nums(g('xyaxes'))
    if (xy && xy.length >= 6) {
      const x = unit([xy[0], xy[1], xy[2]])
      let y: Vec3 | null = [xy[3], xy[4], xy[5]]
      if (x) {
        const d = x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
        y = unit([y[0] - d * x[0], y[1] - d * x[1], y[2] - d * x[2]])
        if (y) return fromAxes(x, y, cross(x, y))
      }
      note('error', `xyaxes "${g('xyaxes')}" are degenerate; ignored`, el.line)
      return [0, 0, 0, 1]
    }
    const z = nums(g('zaxis'))
    if (z && z.length >= 3) return zTo([z[0], z[1], z[2]])
    return [0, 0, 0, 1]
  }
  const poseOf = (el: XElement, cls: string): Pose => ({ p: triple(nums(get(el, 'pos', cls)), [0, 0, 0]), q: orient(el, cls) })

  // assets
  const asset = elements(root, 'asset').flatMap((a) => elements(a))
  const info: MjInfo = {
    model,
    angle,
    rows: [],
    bodies: 0,
    joints: 0,
    geoms: 0,
    nq: 0,
    nv: 0,
    actuators: [],
    sensors: [],
    tendons: [],
    equality: [],
    contact: [],
    keyframes: [],
    jointRefs: [],
    meshes: [],
    textures: [],
    materials: [],
    hfields: [],
    includes: []
  }
  const baseName = (f: string) => (f.replace(/\\/g, '/').split('/').pop() ?? f).replace(/\.[^.]*$/, '')
  const meshAssets = new Map<string, { file: string; scale: Vec3; line: number }>()
  const texAssets = new Map<string, MjTexture>()
  const matAssets = new Map<string, { rgba?: [number, number, number, number]; texture?: string; texrepeat: [number, number]; texuniform: boolean; emission: number }>()
  const hfAssets = new Map<string, { file?: string; size: number[] }>()
  for (const a of asset) {
    const cls = classOf(a, 'main')
    if (a.name === 'mesh') {
      const file = get(a, 'file', cls) ?? ''
      const name = attr(a, 'name') ?? (file ? baseName(file) : '')
      const sc = nums(get(a, 'scale', cls))
      if (!file) note('warning', `mesh "${name}" has no file (inline vertices are not drawn)`, a.line)
      meshAssets.set(name, { file: file ? meshdir + file.replace(/\\/g, '/') : '', scale: triple(sc, [1, 1, 1]), line: a.line })
      info.meshes.push({ name, file: file ? meshdir + file : '(inline)' })
    } else if (a.name === 'texture') {
      const file = get(a, 'file', cls)
      const name = attr(a, 'name') ?? (file ? baseName(file) : '')
      const t: MjTexture = {
        name,
        type: get(a, 'type', cls) ?? 'cube',
        builtin: get(a, 'builtin', cls) ?? 'none',
        rgb1: rgbOf(get(a, 'rgb1', cls), [0.8, 0.8, 0.8]),
        rgb2: rgbOf(get(a, 'rgb2', cls), [0.5, 0.5, 0.5]),
        mark: get(a, 'mark', cls) ?? 'none',
        markrgb: rgbOf(get(a, 'markrgb', cls), [0, 0, 0]),
        width: Number(get(a, 'width', cls) ?? 0) || 0,
        height: Number(get(a, 'height', cls) ?? 0) || 0,
        file: file ? texturedir + file.replace(/\\/g, '/') : undefined
      }
      texAssets.set(name, t)
      info.textures.push(t)
    } else if (a.name === 'material') {
      const name = attr(a, 'name') ?? ''
      const rgba = nums(get(a, 'rgba', cls))
      const tr = nums(get(a, 'texrepeat', cls))
      const m = {
        rgba: rgba && rgba.length >= 4 ? (rgba.slice(0, 4) as [number, number, number, number]) : undefined,
        texture: get(a, 'texture', cls),
        texrepeat: (tr && tr.length >= 2 ? [tr[0], tr[1]] : [1, 1]) as [number, number],
        texuniform: get(a, 'texuniform', cls) === 'true',
        emission: Number(get(a, 'emission', cls) ?? 0) || 0
      }
      matAssets.set(name, m)
      info.materials.push({ name, rgba: get(a, 'rgba', cls) ?? '1 1 1 1', texture: m.texture ?? '' })
    } else if (a.name === 'hfield') {
      const name = attr(a, 'name') ?? ''
      const size = nums(get(a, 'size', cls)) ?? [1, 1, 0.1, 0.05]
      hfAssets.set(name, { file: get(a, 'file', cls), size })
      info.hfields.push({ name, file: get(a, 'file', cls) ? meshdir + get(a, 'file', cls) : '(inline)', size: size.join(' ') })
    }
  }

  // option / size / statistic summary
  for (const o of elements(root, 'option')) {
    const ts = attr(o, 'timestep')
    info.rows.push(['timestep', `${ts ?? '0.002'} s`])
    info.rows.push(['gravity', attr(o, 'gravity') ?? '0 0 -9.81'])
    info.rows.push(['integrator', attr(o, 'integrator') ?? 'Euler'])
    if (attr(o, 'solver')) info.rows.push(['solver', attr(o, 'solver')!])
    if (attr(o, 'cone')) info.rows.push(['cone', attr(o, 'cone')!])
    break
  }
  info.rows.push(['angle', angle === 'degree' ? 'degree' : 'radian'])
  if (comp.eulerseq) info.rows.push(['eulerseq', eulerseq])
  if (meshdir) info.rows.push(['meshdir', meshdir])

  // robot
  const robot: Robot = { name: model, links: [], joints: [], linkIndex: new Map(), jointIndex: new Map(), roots: [], materials: new Map(), notes }
  const usedLinks = new Set<string>()
  const usedJoints = new Set<string>()
  const unique = (used: Set<string>, base: string) => {
    let n = base
    for (let k = 2; used.has(n); k++) n = `${base}~${k}`
    used.add(n)
    return n
  }
  const addLink = (name: string, virtual = false): Link => {
    const l: Link = { name: unique(usedLinks, name), visuals: [], collisions: [], parentJoint: -1, childJoints: [], virtual: virtual || undefined }
    robot.linkIndex.set(l.name, robot.links.length)
    robot.links.push(l)
    return l
  }
  const addJoint = (j: Omit<Joint, 'inTree'>): Joint => {
    const joint: Joint = { ...j, name: unique(usedJoints, j.name), inTree: false }
    robot.jointIndex.set(joint.name, robot.joints.length)
    robot.joints.push(joint)
    return joint
  }
  const world = addLink('world')
  const meshes: MjLoaded['meshes'] = []
  const textures: MjLoaded['textures'] = []

  const material = (el: XElement, cls: string, geomSize: number[], type: string): Material | undefined => {
    const own = nums(get(el, 'rgba', cls))
    const matName = get(el, 'material', cls)
    const mat = matName ? matAssets.get(matName) : undefined
    if (matName && !mat) note('warning', `material "${matName}" is not defined`, el.line)
    const isDefault = !own || (own[0] === 0.5 && own[1] === 0.5 && own[2] === 0.5 && (own[3] ?? 1) === 1)
    const rgba = !isDefault ? (own!.slice(0, 4) as [number, number, number, number]) : mat ? (mat.rgba ?? [1, 1, 1, 1]) : [0.5, 0.5, 0.5, 1]
    if (rgba.length < 4) rgba.push(1)
    const m: Material = { name: matName, rgba: rgba.map((x) => Math.min(1, Math.max(0, x))) as Material['rgba'] }
    if (mat?.emission) m.emissive = [rgba[0] * mat.emission, rgba[1] * mat.emission, rgba[2] * mat.emission]
    if (mat?.texture) {
      const t = texAssets.get(mat.texture)
      if (!t) note('warning', `texture "${mat.texture}" is not defined`, el.line)
      else if (t.builtin !== 'none' && t.type !== 'skybox') {
        // Repeats per face: texuniform repeats per unit length (planes: their full size).
        let [rx, ry] = mat.texrepeat
        if (mat.texuniform && type === 'plane') {
          rx *= 2 * (geomSize[0] || 10)
          ry *= 2 * (geomSize[1] || 10)
        }
        m.texture = `mjtex:${t.name}:${Math.max(1, Math.min(64, Math.round(rx)))}:${Math.max(1, Math.min(64, Math.round(ry)))}`
      } else if (t.file && t.type === '2d') m.texture = t.file
    }
    return m
  }

  const geomShape = (el: XElement, cls: string, frame: Pose, link: Link): void => {
    info.geoms++
    const g = (n: string) => get(el, n, cls)
    const meshName = g('mesh')
    let type = g('type') ?? (meshName ? 'mesh' : 'sphere')
    const size = nums(g('size')) ?? []
    let pose = poseOf(el, cls)
    const ft = nums(g('fromto'))
    let half = size[1] ?? 0
    if (ft && ft.length >= 6 && /^(capsule|cylinder|box|ellipsoid)$/.test(type)) {
      const a: Vec3 = [ft[0], ft[1], ft[2]]
      const b: Vec3 = [ft[3], ft[4], ft[5]]
      const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      pose = { p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], q: zTo(d) }
      half = Math.hypot(...d) / 2
    }
    const s0 = size[0] ?? 0.005
    let geo: Geometry | null = null
    switch (type) {
      case 'plane':
        geo = { type: 'plane', normal: [0, 0, 1], size: [size[0] > 0 ? 2 * size[0] : 1000, size[1] > 0 ? 2 * size[1] : 1000] }
        break
      case 'sphere':
        geo = { type: 'sphere', radius: s0 }
        break
      case 'capsule':
        geo = { type: 'capsule', radius: s0, length: 2 * half }
        break
      case 'cylinder':
        geo = { type: 'cylinder', radius: s0, length: 2 * half }
        break
      case 'ellipsoid':
        geo = { type: 'ellipsoid', radii: [s0, size[1] ?? s0, ft ? half : (size[2] ?? s0)] }
        break
      case 'box':
        geo = { type: 'box', size: [2 * s0, 2 * (size[1] ?? s0), ft ? 2 * half : 2 * (size[2] ?? s0)] }
        break
      case 'mesh': {
        const m = meshName ? meshAssets.get(meshName) : undefined
        if (!m) {
          note('warning', `geom mesh "${meshName ?? ''}" is not defined; a marker is drawn`, el.line)
          geo = { type: 'sphere', radius: 0.01 }
        } else geo = { type: 'mesh', filename: m.file, scale: m.scale }
        break
      }
      case 'hfield': {
        const hf = hfAssets.get(g('hfield') ?? '')
        const sz = hf?.size ?? [1, 1, 0.1, 0.05]
        geo = hf?.file
          ? { type: 'heightmap', filename: meshdir + hf.file, size: [2 * sz[0], 2 * sz[1], sz[2]], pos: [0, 0, 0] }
          : { type: 'box', size: [2 * sz[0], 2 * sz[1], Math.max(sz[2], 1e-3)] }
        break
      }
      default:
        note('info', `geom type "${type}" is not drawn`, el.line)
        type = ''
    }
    if (!geo) return
    const full = mul(frame, pose)
    const shape: Shape = { name: attr(el, 'name'), origin: toOrigin(full), geometry: geo, material: material(el, cls, size, type) }
    const group = Number(g('group') ?? 0)
    const contype = Number(g('contype') ?? 1)
    const conaffinity = Number(g('conaffinity') ?? 1)
    const collides = contype !== 0 || conaffinity !== 0
    if (group < 3) link.visuals.push(shape)
    if (collides || group >= 3) link.collisions.push({ ...shape, material: undefined })
    if (geo.type === 'mesh' && geo.filename) {
      if (group < 3) meshes.push({ link: link.name, filename: geo.filename, kind: 'visual' })
      if (collides || group >= 3) meshes.push({ link: link.name, filename: geo.filename, kind: 'collision' })
    }
    if (shape.material?.texture && !shape.material.texture.startsWith('mjtex:') && group < 3) textures.push({ link: link.name, filename: shape.material.texture })
  }

  // camera frame (-Z forward, +Y up) → gizmo frame (+X forward, +Z up)
  const CAM: Quat = fromAxes([0, 0, -1], [-1, 0, 0], [0, 1, 0])
  const gizmo = (el: XElement, cls: string, frame: Pose, link: Link) => {
    const full = mul(frame, poseOf(el, cls))
    const name = attr(el, 'name') ?? `${el.name} ${(link.gizmos?.length ?? 0) + 1}`
    let gz: Gizmo
    if (el.name === 'camera') {
      const fovy = Number(get(el, 'fovy', cls) ?? 45) || 45
      gz = { kind: 'camera', name, type: 'camera', origin: toOrigin({ p: full.p, q: qmul(full.q, CAM) }), fov: (fovy * Math.PI) / 180, aspect: 4 / 3 }
    } else if (el.name === 'light') {
      const dir = triple(nums(get(el, 'dir', cls)), [0, 0, -1])
      const directional = get(el, 'directional', cls) === 'true' || get(el, 'type', cls) === 'directional'
      gz = { kind: 'light', name, type: directional ? 'directional' : (get(el, 'type', cls) ?? 'spot'), origin: toOrigin(full), color: rgbOf(get(el, 'diffuse', cls), [0.7, 0.7, 0.7]), direction: dir }
    } else {
      gz = { kind: 'sensor', name, type: `site${get(el, 'type', cls) ? ` · ${get(el, 'type', cls)}` : ''}`, origin: toOrigin(full) }
    }
    ;(link.gizmos ??= []).push(gz)
  }

  let qadr = 0
  const visitChildren = (el: XElement, cls: string, frame: Pose, link: Link) => {
    for (const c of elements(el)) {
      switch (c.name) {
        case 'geom':
          geomShape(c, classOf(c, cls), frame, link)
          break
        case 'site':
        case 'camera':
        case 'light':
          gizmo(c, classOf(c, cls), frame, link)
          break
        case 'frame': {
          const fcls = attr(c, 'childclass') && classes.has(attr(c, 'childclass')!) ? attr(c, 'childclass')! : cls
          visitChildren(c, fcls, mul(frame, poseOf(c, 'main')), link)
          break
        }
        case 'body':
          body(c, cls, frame, link)
          break
        case 'inertial': {
          const m = Number(attr(c, 'mass'))
          if (Number.isFinite(m)) link.mass = (link.mass ?? 0) + m
          break
        }
        case 'joint':
        case 'freejoint':
          break
        case 'replicate':
        case 'attach':
          note('info', `<${c.name}> is not expanded`, c.line)
          break
      }
    }
  }

  const body = (el: XElement, inherited: string, frame: Pose, parent: Link) => {
    info.bodies++
    const cls = attr(el, 'childclass') && classes.has(attr(el, 'childclass')!) ? attr(el, 'childclass')! : inherited
    if (attr(el, 'childclass') && !classes.has(attr(el, 'childclass')!)) note('warning', `childclass "${attr(el, 'childclass')}" is not defined`, el.line)
    const name = attr(el, 'name') ?? `body ${info.bodies}`
    const bodyPose = mul(frame, poseOf(el, 'main'))
    const joints = elements(el).filter((c) => c.name === 'joint' || c.name === 'freejoint')
    let at: Link = parent
    let origin = bodyPose
    let lastPos: Vec3 = [0, 0, 0]
    const link = addLink(name)
    if (!joints.length) {
      addJoint({ name: `${name} (weld)`, type: 'fixed', parent: parent.name, child: link.name, origin: toOrigin(bodyPose), axis: [1, 0, 0], kind: 'weld' })
    } else {
      for (let k = 0; k < joints.length; k++) {
        const jel = joints[k]
        const jcls = classOf(jel, cls)
        const jtype = jel.name === 'freejoint' ? 'free' : (get(jel, 'type', jcls) ?? 'hinge')
        const jname = attr(jel, 'name') ?? `${name} joint ${k + 1}`
        info.joints++
        const pos = triple(nums(get(jel, 'pos', jcls)), [0, 0, 0])
        const last = k === joints.length - 1
        const range = nums(get(jel, 'range', jcls))
        const limAttr = get(jel, 'limited', jcls)
        const limited = limAttr === 'true' || ((limAttr == null || limAttr === 'auto') && autolimits && !!range && range.length >= 2 && range[0] < range[1])
        if (jtype === 'free') {
          if (parent !== world || joints.length > 1) note('warning', `free joint "${jname}" must be the only joint of a top-level body`, jel.line)
          info.jointRefs.push({ name: jname, type: 'free', body: name, adr: qadr, parts: [] })
          qadr += 7
          info.nv += 6
          addJoint({ name: jname, type: 'floating', parent: at.name, child: last ? link.name : addLink(`${name}::${k}`, true).name, origin: toOrigin(origin), axis: [1, 0, 0], kind: 'free' })
          if (!last) at = robot.links[robot.links.length - 1]
          origin = identity()
          continue
        }
        // Translate to the joint position; the next joint (or the body) is expressed from there.
        const jointFrame = mul(origin, { p: [pos[0] - lastPos[0], pos[1] - lastPos[1], pos[2] - lastPos[2]], q: [0, 0, 0, 1] })
        lastPos = pos
        if (jtype === 'ball') {
          const parts: string[] = []
          const axes: [Vec3, string][] = [
            [[1, 0, 0], 'x'],
            [[0, 1, 0], 'y'],
            [[0, 0, 1], 'z']
          ]
          let o = jointFrame
          axes.forEach(([ax, tag], i) => {
            const endsBody = last && i === 2
            const child = endsBody ? link : addLink(`${name}::${jname}:${tag}`, true)
            const lim = limited && range ? { lower: -range[1] * deg, upper: range[1] * deg } : undefined
            const j = addJoint({ name: i === 0 ? jname : `${jname}:${tag}`, type: lim ? 'revolute' : 'continuous', parent: at.name, child: child.name, origin: toOrigin(o), axis: ax, limit: lim, kind: `ball · ${tag}` })
            parts.push(j.name)
            at = child
            o = identity()
          })
          info.jointRefs.push({ name: jname, type: 'ball', body: name, adr: qadr, parts })
          qadr += 4
          info.nv += 3
          origin = identity()
          if (last) {
            // the body frame sits at the body origin, not at the joint position
            if (Math.hypot(...pos) > 0) relinkBody(link, pos)
          }
          continue
        }
        const axis = unit(triple(nums(get(jel, 'axis', jcls)), [0, 0, 1])) ?? [0, 0, 1]
        const slide = jtype === 'slide'
        if (jtype !== 'hinge' && jtype !== 'slide') note('warning', `joint type "${jtype}" is not known; treated as hinge`, jel.line)
        const conv = slide ? 1 : deg
        const lim = limited && range && range.length >= 2 ? { lower: range[0] * conv, upper: range[1] * conv } : undefined
        const child = last ? link : addLink(`${name}::${jname}`, true)
        const j = addJoint({ name: jname, type: slide ? 'prismatic' : lim ? 'revolute' : 'continuous', parent: at.name, child: child.name, origin: toOrigin(jointFrame), axis, limit: lim, kind: slide ? 'slide' : 'hinge' })
        info.jointRefs.push({ name: jname, type: slide ? 'slide' : 'hinge', body: name, adr: qadr, parts: [j.name] })
        qadr += 1
        info.nv += 1
        at = child
        origin = identity()
        if (last && Math.hypot(...pos) > 0) relinkBody(link, pos)
      }
    }
    visitChildren(el, cls, identity(), link)
  }
  /** The last joint sits at `pos` in the body frame: the body's own frame is `-pos` from the joint. Its
   *  contents are shifted when they are added, through a frame offset applied by visitChildren. */
  const shifted = new Map<Link, Vec3>()
  const relinkBody = (link: Link, pos: Vec3) => shifted.set(link, pos)

  for (const wb of elements(root, 'worldbody')) visitChildren(wb, 'main', identity(), world)
  // Bodies whose last joint is off the body origin: shift their contents and child-joint origins by -pos.
  for (const [link, pos] of shifted) {
    const off: Pose = { p: [-pos[0], -pos[1], -pos[2]], q: [0, 0, 0, 1] }
    const fix = (s: { origin: Shape['origin'] }) => {
      const p = mul(off, fromOrigin(s.origin))
      s.origin = toOrigin(p)
    }
    for (const s of link.visuals) fix(s)
    for (const s of link.collisions) fix(s)
    for (const g of link.gizmos ?? []) fix(g)
    for (const j of robot.joints) if (j.parent === link.name) fix(j)
  }
  info.nq = qadr

  // tables
  const rowOf = (el: XElement, keys: string[]): MjRow => {
    const r: MjRow = { type: el.name, name: attr(el, 'name') ?? '' }
    const cls = classOf(el, 'main')
    for (const k of keys) {
      const v = get(el, k, cls)
      if (v != null) r[k] = v
    }
    return r
  }
  for (const a of elements(root, 'actuator').flatMap((x) => elements(x))) info.actuators.push(rowOf(a, ['joint', 'tendon', 'site', 'body', 'jointinparent', 'gear', 'ctrlrange', 'forcerange', 'kp', 'kv', 'gainprm', 'biasprm']))
  for (const s of elements(root, 'sensor').flatMap((x) => elements(x))) info.sensors.push(rowOf(s, ['joint', 'site', 'body', 'actuator', 'tendon', 'objtype', 'objname', 'noise', 'cutoff']))
  for (const t of elements(root, 'tendon').flatMap((x) => elements(x))) {
    const r = rowOf(t, ['range', 'stiffness', 'damping', 'width'])
    r.path = elements(t)
      .map((c) => `${c.name}:${attr(c, 'joint') ?? attr(c, 'site') ?? attr(c, 'geom') ?? attr(c, 'divisor') ?? ''}${attr(c, 'coef') ? `×${attr(c, 'coef')}` : ''}`)
      .join(' ')
    info.tendons.push(r)
  }
  for (const e of elements(root, 'equality').flatMap((x) => elements(x))) info.equality.push(rowOf(e, ['body1', 'body2', 'site1', 'site2', 'joint1', 'joint2', 'tendon1', 'tendon2', 'anchor', 'polycoef']))
  for (const c of elements(root, 'contact').flatMap((x) => elements(x))) info.contact.push(rowOf(c, ['geom1', 'geom2', 'body1', 'body2', 'condim', 'friction']))
  for (const k of elements(root, 'keyframe').flatMap((x) => elements(x, 'key'))) {
    const qpos = nums(attr(k, 'qpos')) ?? []
    if (qpos.length && qpos.length !== info.nq) note('warning', `keyframe "${attr(k, 'name') ?? ''}": qpos has ${qpos.length} values, the model has nq = ${info.nq}`, k.line)
    info.keyframes.push({ name: attr(k, 'name') ?? `key ${info.keyframes.length + 1}`, time: Number(attr(k, 'time') ?? 0) || 0, qpos, ctrl: nums(attr(k, 'ctrl')) ?? [], line: k.line })
  }

  const known = new Set(['compiler', 'option', 'size', 'visual', 'statistic', 'default', 'extension', 'custom', 'asset', 'worldbody', 'contact', 'deformable', 'equality', 'tendon', 'actuator', 'sensor', 'keyframe', 'include'])
  const unknown = elements(root).filter((e) => !known.has(e.name))
  if (unknown.length) note('info', `ignored elements: ${[...new Set(unknown.map((e) => `<${e.name}>`))].join(', ')}`)
  if (!elements(root, 'worldbody').length) note('warning', 'the model has no <worldbody>')

  linkTree(robot, note, false)
  checkMimics(robot, note)
  return { robot, meshes, textures, dof: info.nv, mj: info }
}

function fromOrigin(o: Shape['origin']): Pose {
  const [r, p, y] = o.rpy
  const qx = axisAngle([1, 0, 0], r)
  const qy = axisAngle([0, 1, 0], p)
  const qz = axisAngle([0, 0, 1], y)
  return { p: [...o.xyz] as Vec3, q: qnorm(qmul(qz, qmul(qy, qx))) }
}

/** Joint values (the preview's slider names → radians or metres) for a keyframe's qpos. Free joints are
 *  reported in `skipped`; ball joints are split into the three hinge angles of their chain. */
export function keyframePose(info: MjInfo, qpos: number[]): { values: Map<string, number>; skipped: string[] } {
  const values = new Map<string, number>()
  const skipped: string[] = []
  for (const j of info.jointRefs) {
    if (j.adr >= qpos.length) break
    if (j.type === 'free') {
      skipped.push(j.name)
      continue
    }
    if (j.type === 'ball') {
      const w = qpos[j.adr]
      const q: Quat = qnorm([qpos[j.adr + 1] ?? 0, qpos[j.adr + 2] ?? 0, qpos[j.adr + 3] ?? 0, w ?? 1])
      const [a, b, c] = intrinsicXyz(q)
      j.parts.forEach((p, i) => values.set(p, [a, b, c][i]))
      continue
    }
    values.set(j.parts[0], qpos[j.adr])
  }
  return { values, skipped }
}

function intrinsicXyz(q: Quat): [number, number, number] {
  const [x, y, z, w] = q
  const r00 = 1 - 2 * (y * y + z * z)
  const r01 = 2 * (x * y - z * w)
  const r02 = 2 * (x * z + y * w)
  const r12 = 2 * (y * z - x * w)
  const r22 = 1 - 2 * (x * x + y * y)
  return [Math.atan2(-r12, r22), Math.asin(Math.max(-1, Math.min(1, r02))), Math.atan2(-r01, r00)]
}
