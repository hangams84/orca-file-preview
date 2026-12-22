/** Webots worlds (.wbt) and PROTO files (.proto): the VRML-like node syntax (`#VRML_SIM R2023b utf8`,
 *  `Type { field value … }`, DEF/USE, `[ … ]` lists, EXTERNPROTO lines, `PROTO Name [ field … ] { … }`
 *  with IS links and %< >% template sections) → nodes, then the robot model the URDF scene draws:
 *  Solids (and Robots) become links, HingeJoint / SliderJoint / Hinge2Joint / BallJoint their joints
 *  (endPoint poses are stored at the joint position: the link offsets undo that so a slider at the stored
 *  position shows the stored pose), Shapes with Appearance/PBRAppearance and Box, Cylinder, Sphere,
 *  Capsule, Cone, Plane, ElevationGrid, IndexedFaceSet (as an inline OBJ mesh) and Mesh (a companion
 *  file) their visuals, boundingObject their collision shapes, devices (cameras, lidars, sensors) and
 *  lights icons. PROTO instances are expanded when the PROTO is available (a local file the user
 *  handed over: field values substituted, template code not run); otherwise a labelled placeholder box
 *  stands at the instance pose. Worlds older than R2022a (NUE, Y up) are turned to Z up.
 *  No DOM, no three.js: unit tests run in Node. */
import { linkTree, type Geometry, type Gizmo, type Joint, type JointType, type Link, type Material, type Robot, type Shape, type Vec3 } from '../urdf/model.ts'
import type { Note } from '../urdf/xacro.ts'
import { axisAngle, identity, inv, mul, qmul, toOrigin, unit, type Pose, type Quat } from './math.ts'

export type WValue =
  | { kind: 'node'; node: WNode | null }
  | { kind: 'nodes'; list: WNode[] }
  | { kind: 'values'; v: (number | string | boolean)[] }
  | { kind: 'is'; name: string }
export interface WNode {
  type: string
  def?: string
  use?: string
  fields: Map<string, WValue>
  line: number
}
export interface ProtoField {
  keyword: string
  type: string
  name: string
  value: WValue
  line: number
}
export interface ProtoDef {
  name: string
  fields: ProtoField[]
  body: WNode[]
  templated: boolean
  templateBlocks: number
  language: string
}
export interface WDoc {
  version: string
  externs: { url: string; importable: boolean; line: number }[]
  nodes: WNode[]
  protos: ProtoDef[]
  templateBlocks: number
}

export class WebotsError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly line?: number
  ) {
    super(message)
    this.name = 'WebotsError'
  }
}

interface Tok {
  t: 'id' | 'num' | 'str' | 'sym' | 'tpl'
  v: string
  line: number
}

/** Template code (%< … >%, %{ … }%) is removed; inline expressions (%<= … >%, %{= … }%) become a
 *  placeholder value token. Returns the cleaned text and the number of template sections. */
export function stripTemplates(src: string): { text: string; blocks: number } {
  let blocks = 0
  const text = src.replace(/%<=([\s\S]*?)>%|%\{=([\s\S]*?)\}%|%<([\s\S]*?)>%|%\{([\s\S]*?)\}%/g, (m, a, b) => {
    blocks++
    const nl = m.replace(/[^\n]/g, '')
    return a != null || b != null ? ` __TPL__ ${nl}` : ` ${nl}`
  })
  return { text, blocks }
}

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  let line = 1
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '\n') {
      line++
      i++
      continue
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === ',') {
      i++
      continue
    }
    if (c === '#') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (c === '"') {
      let j = i + 1
      let s = ''
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < n) {
          s += src[j + 1]
          j += 2
          continue
        }
        if (src[j] === '\n') line++
        s += src[j++]
      }
      out.push({ t: 'str', v: s, line })
      i = j + 1
      continue
    }
    if ('{}[]'.includes(c)) {
      out.push({ t: 'sym', v: c, line })
      i++
      continue
    }
    let j = i
    while (j < n && !/[\s,{}[\]"#]/.test(src[j])) j++
    const w = src.slice(i, j)
    if (!w) {
      i++
      continue
    }
    if (w === '__TPL__') out.push({ t: 'tpl', v: w, line })
    else if (/^[-+]?(\d|\.\d)/.test(w) && Number.isFinite(Number(w))) out.push({ t: 'num', v: w, line })
    else out.push({ t: 'id', v: w, line })
    i = j
  }
  return out
}

const MAX_NODES = 200000

class Parser {
  i = 0
  count = 0
  constructor(
    readonly toks: Tok[],
    readonly defs: Map<string, WNode>
  ) {}
  peek(o = 0): Tok | undefined {
    return this.toks[this.i + o]
  }
  next(): Tok | undefined {
    return this.toks[this.i++]
  }
  fail(msg: string): never {
    throw new WebotsError('wbt-syntax', msg, this.peek()?.line ?? this.toks[this.toks.length - 1]?.line)
  }
  expect(v: string): void {
    const t = this.next()
    if (!t || t.v !== v) this.fail(`expected "${v}"${t ? `, found "${t.v}"` : ' at the end'}`)
  }
  /** A node: `Type { … }`, `DEF name Type { … }`, `USE name`; null for NULL. */
  node(): WNode | null {
    const t = this.next()
    if (!t) this.fail('a node was expected')
    if (t.t === 'id' && t.v === 'NULL') return null
    if (t.t === 'id' && t.v === 'USE') {
      const name = this.next()?.v ?? ''
      const def = this.defs.get(name)
      return { type: def?.type ?? '?', use: name, fields: def?.fields ?? new Map(), line: t.line }
    }
    let def: string | undefined
    let type = t
    if (t.t === 'id' && t.v === 'DEF') {
      def = this.next()?.v
      type = this.next()!
      if (!type) this.fail('a node type was expected after DEF')
    }
    if (type.t !== 'id') this.fail(`"${type.v}" is not a node type`)
    if (++this.count > MAX_NODES) throw new WebotsError('wbt-too-large', `more than ${MAX_NODES} nodes`)
    const node: WNode = { type: type.v, def, fields: new Map(), line: type.line }
    if (def) this.defs.set(def, node)
    this.expect('{')
    for (;;) {
      const f = this.peek()
      if (!f) this.fail(`"${node.type}" (line ${node.line}) is not closed`)
      if (f.v === '}' && f.t === 'sym') {
        this.i++
        break
      }
      if (f.t !== 'id') {
        // stray values (from a removed template block): skip
        this.i++
        continue
      }
      this.i++
      node.fields.set(f.v, this.value())
    }
    return node
  }
  value(): WValue {
    const t = this.peek()
    if (!t) this.fail('a value was expected')
    if (t.t === 'id' && t.v === 'IS') {
      this.i++
      return { kind: 'is', name: this.next()?.v ?? '' }
    }
    if (t.t === 'sym' && t.v === '[') {
      this.i++
      const nodes: WNode[] = []
      const v: (number | string | boolean)[] = []
      while (this.peek() && !(this.peek()!.t === 'sym' && this.peek()!.v === ']')) {
        const p = this.peek()!
        if (p.t === 'id' && (p.v === 'DEF' || p.v === 'USE' || (this.peek(1)?.v === '{' && this.peek(1)?.t === 'sym'))) {
          const n = this.node()
          if (n) nodes.push(n)
        } else if (p.t === 'num') v.push(Number(this.next()!.v))
        else if (p.t === 'str') v.push(this.next()!.v)
        else if (p.t === 'id' && (p.v === 'TRUE' || p.v === 'FALSE')) v.push(this.next()!.v === 'TRUE')
        else if (p.t === 'tpl') {
          this.i++
          v.push(0)
        } else this.i++
      }
      this.expect(']')
      return nodes.length ? { kind: 'nodes', list: nodes } : { kind: 'values', v }
    }
    if (t.t === 'id' && (t.v === 'DEF' || t.v === 'USE' || t.v === 'NULL' || (this.peek(1)?.v === '{' && this.peek(1)?.t === 'sym'))) return { kind: 'node', node: this.node() }
    const v: (number | string | boolean)[] = []
    for (;;) {
      const p = this.peek()
      if (!p) break
      if (p.t === 'num') v.push(Number(p.v))
      else if (p.t === 'str') v.push(p.v)
      else if (p.t === 'tpl') v.push(0)
      else if (p.t === 'id' && (p.v === 'TRUE' || p.v === 'FALSE')) v.push(p.v === 'TRUE')
      else break
      this.i++
      // strings and booleans are single values
      if (p.t === 'str' || p.t === 'id') break
    }
    return { kind: 'values', v }
  }
}

const FIELD_KEYWORDS = new Set(['field', 'vrmlField', 'hiddenField', 'unconnectedField', 'deprecatedField'])

export function parseWebots(src: string): WDoc {
  const first = src.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? ''
  const version = /^#VRML_SIM\s+(\S+)/.exec(first)?.[1] ?? (/^#VRML V2\.0/.test(first) ? 'VRML 2.0' : '')
  const language = /^#\s*template language:\s*(\w+)/m.exec(src)?.[1] ?? 'lua'
  const { text, blocks } = stripTemplates(src)
  const toks = tokenize(text)
  const defs = new Map<string, WNode>()
  const p = new Parser(toks, defs)
  const doc: WDoc = { version, externs: [], nodes: [], protos: [], templateBlocks: blocks }
  while (p.peek()) {
    const t = p.peek()!
    if (t.t === 'id' && (t.v === 'EXTERNPROTO' || (t.v === 'IMPORTABLE' && p.peek(1)?.v === 'EXTERNPROTO'))) {
      const importable = t.v === 'IMPORTABLE'
      p.i += importable ? 2 : 1
      const url = p.next()
      doc.externs.push({ url: url?.v ?? '', importable, line: t.line })
      continue
    }
    if (t.t === 'id' && t.v === 'PROTO') {
      p.i++
      const name = p.next()?.v ?? '?'
      p.expect('[')
      const fields: ProtoField[] = []
      while (p.peek() && !(p.peek()!.t === 'sym' && p.peek()!.v === ']')) {
        const k = p.next()!
        if (k.t !== 'id' || !FIELD_KEYWORDS.has(k.v)) continue
        let type = p.next()?.v ?? '?'
        // a value restriction: SFString{"a", "b"} name "a"
        if (p.peek()?.v === '{' && p.peek()?.t === 'sym') {
          let depth = 0
          do {
            const x = p.next()
            if (x?.v === '{') depth++
            else if (x?.v === '}') depth--
          } while (depth > 0 && p.peek())
          type += '{…}'
        }
        const fname = p.next()?.v ?? '?'
        fields.push({ keyword: k.v, type, name: fname, value: p.value(), line: k.line })
      }
      p.expect(']')
      p.expect('{')
      const body: WNode[] = []
      while (p.peek() && !(p.peek()!.t === 'sym' && p.peek()!.v === '}')) {
        const q = p.peek()!
        if (q.t === 'id' && (q.v === 'DEF' || q.v === 'USE' || p.peek(1)?.v === '{')) {
          const n = p.node()
          if (n) body.push(n)
        } else p.i++
      }
      p.expect('}')
      doc.protos.push({ name, fields, body, templated: blocks > 0, templateBlocks: blocks, language })
      continue
    }
    if (t.t === 'id' && (t.v === 'DEF' || t.v === 'USE' || (p.peek(1)?.v === '{' && p.peek(1)?.t === 'sym'))) {
      const n = p.node()
      if (n) doc.nodes.push(n)
      continue
    }
    p.i++
  }
  return doc
}

// ---------------------------------------------------------------------------------------------
// scene

const BASE_NODES = new Set(
  'Transform Pose Group Solid Robot Shape Appearance PBRAppearance Material ImageTexture TextureTransform Box Cylinder Sphere Capsule Cone Plane ElevationGrid IndexedFaceSet IndexedLineSet PointSet Mesh Coordinate TextureCoordinate Normal Color HingeJoint HingeJointParameters Hinge2Joint BallJoint BallJointParameters SliderJoint JointParameters RotationalMotor LinearMotor PositionSensor Brake Physics ImmersionProperties Damping ContactProperties WorldInfo Viewpoint Background DirectionalLight PointLight SpotLight Fog Camera Lidar DistanceSensor GPS Gyro Accelerometer InertialUnit Compass LightSensor TouchSensor RangeFinder Radar Receiver Emitter Display LED Speaker Pen Connector Charger Propeller Track TrackWheel Fluid Muscle Skin Billboard CadShape Slot Zoom Focus Recognition Lens LensFlare Altimeter VacuumGripper Microphone Radio Fog Joint Capsule'.split(
    ' '
  )
)
const SENSORS = new Set(['DistanceSensor', 'GPS', 'Gyro', 'Accelerometer', 'InertialUnit', 'Compass', 'LightSensor', 'TouchSensor', 'Receiver', 'Emitter', 'Display', 'LED', 'Speaker', 'Pen', 'Connector', 'Radar', 'Altimeter', 'VacuumGripper', 'Microphone', 'Radio', 'Charger'])

export interface WbtInfo {
  version: string
  kind: 'world' | 'proto'
  yUp: boolean
  rows: [string, string][]
  externs: { url: string; name: string; state: 'expanded' | 'local' | 'web' | 'missing' }[]
  instances: { name: string; type: string; state: 'expanded' | 'placeholder'; line: number }[]
  devices: { name: string; type: string; owner: string }[]
  joints: { name: string; type: string; position: number; motor?: string; sensor?: string }[]
  protoFields: { keyword: string; type: string; name: string; value: string }[]
  templateBlocks: number
  /** Initial joint values (the stored joint positions), by model joint name. */
  pose: Map<string, number>
}
export interface WbtLoaded {
  robot: Robot
  meshes: { link: string; filename: string; kind: 'visual' | 'collision' }[]
  textures: { link: string; filename: string }[]
  dof: number
  wbt: WbtInfo
}

/** Reads a PROTO by name (EXTERNPROTO URL or the type name): the files the user handed over. */
export type ProtoFetch = (name: string, url: string | undefined, from: string | undefined) => Promise<{ text: string; path?: string } | null>

const vals = (v: WValue | undefined): (number | string | boolean)[] => (v?.kind === 'values' ? v.v : [])
const nodeOf = (v: WValue | undefined): WNode | null => (v?.kind === 'node' ? v.node : null)
const nodesOf = (v: WValue | undefined): WNode[] => (v?.kind === 'nodes' ? v.list : v?.kind === 'node' && v.node ? [v.node] : [])
const numsOf = (v: WValue | undefined, d: number[]): number[] => {
  const x = vals(v).filter((e): e is number => typeof e === 'number')
  return x.length >= d.length ? x : d
}
const str = (v: WValue | undefined, d = ''): string => {
  const x = vals(v)[0]
  return typeof x === 'string' ? x : d
}
const num = (v: WValue | undefined, d: number): number => {
  const x = vals(v)[0]
  return typeof x === 'number' && Number.isFinite(x) ? x : d
}
const bool = (v: WValue | undefined, d: boolean): boolean => {
  const x = vals(v)[0]
  return typeof x === 'boolean' ? x : d
}

/** The year of a `R2023b` version (0 when unknown). */
const releaseYear = (v: string) => Number(/^R(\d{4})/.exec(v)?.[1] ?? 0)

export async function loadWebots(text: string, opts: { fetch?: ProtoFetch; path?: string; kind?: 'world' | 'proto' } = {}): Promise<WbtLoaded> {
  const doc = parseWebots(text)
  const notes: Note[] = []
  const seenNote = new Set<string>()
  const note = (level: Note['level'], message: string, line?: number) => {
    if (seenNote.has(level + message) || notes.length >= 300) return
    seenNote.add(level + message)
    notes.push({ level, message, line })
  }
  const kind = opts.kind ?? (doc.protos.length && !doc.nodes.length ? 'proto' : 'world')
  if (kind === 'world' && !doc.nodes.length) throw new WebotsError('wbt-empty', 'the world has no nodes')
  if (kind === 'proto' && !doc.protos.length) throw new WebotsError('proto-empty', 'no PROTO definition')
  const worldInfo = doc.nodes.find((n) => n.type === 'WorldInfo')
  const cs = str(worldInfo?.fields.get('coordinateSystem'), '')
  const year = releaseYear(doc.version)
  const yUp = cs === 'NUE' || (!cs && year > 0 && year < 2022)
  const info: WbtInfo = { version: doc.version, kind, yUp, rows: [], externs: [], instances: [], devices: [], joints: [], protoFields: [], templateBlocks: doc.templateBlocks, pose: new Map() }
  if (doc.version) info.rows.push(['Webots', doc.version])
  if (worldInfo) {
    const t = str(worldInfo.fields.get('title'))
    if (t) info.rows.push([kind === 'world' ? 'title' : 'WorldInfo', t])
    if (worldInfo.fields.has('basicTimeStep')) info.rows.push(['basicTimeStep', `${num(worldInfo.fields.get('basicTimeStep'), 32)} ms`])
    if (worldInfo.fields.has('gravity')) info.rows.push(['gravity', numsOf(worldInfo.fields.get('gravity'), [9.81]).join(' ')])
  }
  info.rows.push(['coordinateSystem', yUp ? `${cs || 'NUE'} (Y up, turned to Z up)` : cs || 'ENU'])
  const vp = doc.nodes.find((n) => n.type === 'Viewpoint')
  if (vp) info.rows.push(['Viewpoint', `${numsOf(vp.fields.get('position'), [0, 0, 0]).map(fmt).join(' ')}`])
  const bg = doc.nodes.find((n) => n.type === 'Background')
  if (bg) info.rows.push(['Background', vals(bg.fields.get('skyColor')).filter((x) => typeof x === 'number').map((x) => fmt(x as number)).join(' ') || '—'])

  // PROTO definitions: in this file, and the ones the user handed over (read once per name)
  const protos = new Map<string, ProtoDef>()
  for (const p of doc.protos) protos.set(p.name, p)
  const externByName = new Map<string, string>()
  for (const e of doc.externs) {
    const name = (e.url.split(/[\\/]/).pop() ?? e.url).replace(/\.proto$/i, '')
    externByName.set(name, e.url)
  }
  const fetched = new Map<string, ProtoDef | null>()
  const fetchProto = async (name: string): Promise<ProtoDef | null> => {
    if (protos.has(name)) return protos.get(name)!
    if (fetched.has(name)) return fetched.get(name)!
    let def: ProtoDef | null = null
    const got = opts.fetch ? await opts.fetch(name, externByName.get(name), opts.path) : null
    if (got) {
      try {
        const d = parseWebots(got.text)
        def = d.protos.find((p) => p.name === name) ?? d.protos[0] ?? null
        for (const e of d.externs) {
          const n = (e.url.split(/[\\/]/).pop() ?? e.url).replace(/\.proto$/i, '')
          if (!externByName.has(n)) externByName.set(n, e.url)
        }
      } catch (e) {
        note('error', `PROTO ${name}: ${(e as Error).message}`)
      }
    }
    fetched.set(name, def)
    return def
  }
  // pre-fetch every PROTO type that is used (nested PROTOs too), so building stays synchronous
  const pending = new Set<string>()
  const scan = (n: WNode | null) => {
    if (!n) return
    if (!BASE_NODES.has(n.type) && !protos.has(n.type) && !fetched.has(n.type)) pending.add(n.type)
    for (const v of n.fields.values()) for (const c of nodesOf(v)) scan(c)
  }
  for (const n of doc.nodes) scan(n)
  for (const p of doc.protos) {
    for (const n of p.body) scan(n)
    for (const f of p.fields) for (const c of nodesOf(f.value)) scan(c)
  }
  for (let round = 0; pending.size && round < 16; round++) {
    const names = [...pending]
    pending.clear()
    for (const name of names) {
      const def = await fetchProto(name)
      if (def) {
        for (const n of def.body) scan(n)
        for (const f of def.fields) for (const c of nodesOf(f.value)) scan(c)
      }
    }
  }

  // robot
  const robot: Robot = { name: '', links: [], joints: [], linkIndex: new Map(), jointIndex: new Map(), roots: [], materials: new Map(), notes }
  const usedJ = new Set<string>()
  const addLink = (name: string, virtual = false): Link => {
    let n = name || 'solid'
    for (let k = 2; robot.linkIndex.has(n); k++) n = `${name || 'solid'}(${k})`
    const l: Link = { name: n, visuals: [], collisions: [], parentJoint: -1, childJoints: [], virtual: virtual || undefined }
    robot.linkIndex.set(n, robot.links.length)
    robot.links.push(l)
    return l
  }
  const addJoint = (j: Omit<Joint, 'inTree'>): Joint => {
    let n = j.name
    for (let k = 2; usedJ.has(n); k++) n = `${j.name}(${k})`
    usedJ.add(n)
    const joint: Joint = { ...j, name: n, inTree: false }
    robot.jointIndex.set(n, robot.joints.length)
    robot.joints.push(joint)
    return joint
  }
  const world = addLink(kind === 'world' ? 'world' : 'proto')
  let root = world
  if (yUp) {
    root = addLink('world (Z up)', true)
    addJoint({ name: 'NUE → ENU', type: 'fixed', parent: world.name, child: root.name, origin: toOrigin({ p: [0, 0, 0], q: axisAngle([1, 0, 0], Math.PI / 2) }), axis: [1, 0, 0], kind: 'weld' })
  }
  const Y_AXIS: Quat = yUp ? axisAngle([1, 0, 0], -Math.PI / 2) : [0, 0, 0, 1]
  const meshes: WbtLoaded['meshes'] = []
  let dofCount = 0

  /** IS links resolved against the current PROTO instance's field values. */
  type Scope = Map<string, WValue> | null
  const resolve = (v: WValue | undefined, scope: Scope): WValue | undefined => {
    let cur = v
    for (let k = 0; cur?.kind === 'is' && k < 32; k++) cur = scope?.get(cur.name)
    return cur?.kind === 'is' ? undefined : cur
  }
  const field = (n: WNode, name: string, scope: Scope) => resolve(n.fields.get(name), scope)
  const poseOf = (n: WNode, scope: Scope): Pose => {
    const t = numsOf(field(n, 'translation', scope), [0, 0, 0])
    const r = numsOf(field(n, 'rotation', scope), [0, 0, 1, 0])
    return { p: [t[0], t[1], t[2]], q: axisAngle([r[0], r[1], r[2]], r[3]) }
  }
  const material = (app: WNode | null, scope: Scope): Material => {
    if (!app) return { rgba: [0.9, 0.9, 0.9, 1] }
    if (app.type === 'PBRAppearance') {
      const c = numsOf(field(app, 'baseColor', scope), [1, 1, 1])
      const tr = num(field(app, 'transparency', scope), 0)
      return { rgba: [c[0], c[1], c[2], 1 - tr], roughness: num(field(app, 'roughness', scope), 0), metalness: num(field(app, 'metalness', scope), 1), emissive: numsOf(field(app, 'emissiveColor', scope), [0, 0, 0]).slice(0, 3) as Vec3 }
    }
    const m = nodeOf(field(app, 'material', scope))
    if (!m) return { rgba: [1, 1, 1, 1] }
    const c = numsOf(field(m, 'diffuseColor', scope), [0.8, 0.8, 0.8])
    const tr = num(field(m, 'transparency', scope), 0)
    return { rgba: [c[0], c[1], c[2], 1 - tr], emissive: numsOf(field(m, 'emissiveColor', scope), [0, 0, 0]).slice(0, 3) as Vec3 }
  }
  const geometry = (g: WNode, scope: Scope, line: number): { geo: Geometry; pre?: Quat } | null => {
    const f = (k: string) => field(g, k, scope)
    switch (g.type) {
      case 'Box': {
        const s = numsOf(f('size'), [2, 2, 2])
        return { geo: { type: 'box', size: [s[0], s[1], s[2]] } }
      }
      case 'Sphere':
        return { geo: { type: 'sphere', radius: num(f('radius'), 1) } }
      case 'Cylinder':
        return { geo: { type: 'cylinder', radius: num(f('radius'), 1), length: num(f('height'), 2) }, pre: Y_AXIS }
      case 'Capsule':
        return { geo: { type: 'capsule', radius: num(f('radius'), 1), length: num(f('height'), 2) }, pre: Y_AXIS }
      case 'Cone':
        return { geo: { type: 'cylinder', radius: num(f('bottomRadius'), 1) / 2, length: num(f('height'), 2) }, pre: Y_AXIS }
      case 'Plane': {
        const s = numsOf(f('size'), [1, 1])
        return { geo: { type: 'plane', normal: yUp ? [0, 1, 0] : [0, 0, 1], size: [s[0], s[1]] } }
      }
      case 'ElevationGrid': {
        const xd = num(f('xDimension'), 2)
        const yd = num(f(yUp ? 'zDimension' : 'yDimension'), 2)
        const xs = num(f('xSpacing'), 1)
        const ys = num(f(yUp ? 'zSpacing' : 'ySpacing'), 1)
        const hs = vals(f('height')).filter((x): x is number => typeof x === 'number')
        const obj = elevationObj(xd, yd, xs, ys, hs, yUp)
        if (obj) return { geo: { type: 'mesh', filename: obj, scale: [1, 1, 1] } }
        return { geo: { type: 'box', size: [(xd - 1) * xs, (yd - 1) * ys, 0.01] } }
      }
      case 'IndexedFaceSet': {
        const coord = nodeOf(f('coord'))
        const pts = coord ? vals(field(coord, 'point', scope)).filter((x): x is number => typeof x === 'number') : []
        const idx = vals(f('coordIndex')).filter((x): x is number => typeof x === 'number')
        const obj = faceSetObj(pts, idx)
        if (!obj) {
          note('warning', 'an IndexedFaceSet has no usable faces', line)
          return null
        }
        return { geo: { type: 'mesh', filename: obj, scale: [1, 1, 1] } }
      }
      case 'Mesh': {
        const url = str(f('url'))
        if (!url) return null
        if (/^https?:/i.test(url)) note('info', `mesh ${url}: web address, not fetched`, line)
        return { geo: { type: 'mesh', filename: url, scale: [1, 1, 1] } }
      }
      case 'IndexedLineSet':
      case 'PointSet':
        note('info', `${g.type} is not drawn`, line)
        return null
    }
    note('info', `geometry ${g.type} is not drawn`, line)
    return null
  }
  const addShape = (link: Link, n: WNode, frame: Pose, scope: Scope, collision: boolean) => {
    const geoNode = n.type === 'Shape' ? nodeOf(field(n, 'geometry', scope)) : n
    if (!geoNode) return
    const g = geometry(geoNode, scope, n.line)
    if (!g) return
    const pose = g.pre ? mul(frame, { p: [0, 0, 0], q: g.pre }) : frame
    const shape: Shape = { origin: toOrigin(pose), geometry: g.geo, material: collision ? undefined : material(n.type === 'Shape' ? nodeOf(field(n, 'appearance', scope)) : null, scope) }
    if (collision) link.collisions.push(shape)
    else link.visuals.push(shape)
    if (g.geo.type === 'mesh' && !g.geo.filename.startsWith('data:')) meshes.push({ link: link.name, filename: g.geo.filename, kind: collision ? 'collision' : 'visual' })
  }
  /** Collision shapes: a geometry, a Shape, or Transform/Pose/Group of them. */
  const bounding = (link: Link, n: WNode | null, frame: Pose, scope: Scope, depth = 0) => {
    if (!n || depth > 16) return
    if (n.type === 'Transform' || n.type === 'Pose') {
      const f = mul(frame, poseOf(n, scope))
      for (const c of nodesOf(field(n, 'children', scope))) bounding(link, c, f, scope, depth + 1)
    } else if (n.type === 'Group') for (const c of nodesOf(field(n, 'children', scope))) bounding(link, c, frame, scope, depth + 1)
    else addShape(link, n, frame, scope, true)
  }
  const gizmo = (link: Link, n: WNode, frame: Pose, scope: Scope) => {
    const name = str(field(n, 'name', scope), n.type)
    const pose = mul(frame, poseOf(n, scope))
    let gz: Gizmo
    if (n.type === 'Camera' || n.type === 'RangeFinder') {
      gz = { kind: 'camera', name, type: n.type, origin: toOrigin(pose), fov: num(field(n, 'fieldOfView', scope), 0.7854), aspect: num(field(n, 'width', scope), 64) / Math.max(1, num(field(n, 'height', scope), 64)) }
    } else if (n.type === 'Lidar') {
      const fov = num(field(n, 'fieldOfView', scope), 1.5708)
      gz = { kind: 'lidar', name, type: n.type, origin: toOrigin(pose), minAngle: -fov / 2, maxAngle: fov / 2, range: num(field(n, 'maxRange', scope), 1) }
    } else gz = { kind: 'sensor', name, type: n.type, origin: toOrigin(pose) }
    ;(link.gizmos ??= []).push(gz)
    info.devices.push({ name, type: n.type, owner: link.name })
  }

  /** Children of a grouping node (Transform/Pose/Group/Solid): shapes, solids, joints, devices. */
  const children = (list: WNode[], link: Link, frame: Pose, scope: Scope, depth: number) => {
    for (const c of list) visit(c, link, frame, scope, depth + 1)
  }
  const visit = (n: WNode, link: Link, frame: Pose, scope: Scope, depth: number): void => {
    if (depth > 64) {
      note('error', 'nodes nest deeper than 64 levels: the rest is skipped', n.line)
      return
    }
    const t = n.type
    if (t === 'Transform' || t === 'Pose') {
      if (t === 'Transform' && numsOf(field(n, 'scale', scope), [1, 1, 1]).some((x) => Math.abs(x - 1) > 1e-9)) note('info', 'Transform scale is not applied', n.line)
      children(nodesOf(field(n, 'children', scope)), link, mul(frame, poseOf(n, scope)), scope, depth)
    } else if (t === 'Group' || t === 'Slot' || t === 'Billboard') {
      children(nodesOf(field(n, 'children', scope)), link, frame, scope, depth)
    } else if (t === 'Shape' || t === 'CadShape') {
      if (t === 'CadShape') {
        const url = str(field(n, 'url', scope))
        if (url) {
          link.visuals.push({ origin: toOrigin(frame), geometry: { type: 'mesh', filename: url, scale: [1, 1, 1] } })
          meshes.push({ link: link.name, filename: url, kind: 'visual' })
        }
      } else addShape(link, n, frame, scope, false)
    } else if (t === 'Solid' || t === 'Robot' || t === 'Charger' || t === 'Connector' || t === 'Track') {
      const child = solid(n, scope, depth)
      addJoint({ name: `${child.name} (weld)`, type: 'fixed', parent: link.name, child: child.name, origin: toOrigin(mul(frame, poseOf(n, scope))), axis: [1, 0, 0], kind: 'weld' })
      if (SENSORS.has(t)) info.devices.push({ name: child.name, type: t, owner: link.name })
    } else if (t === 'HingeJoint' || t === 'SliderJoint' || t === 'Hinge2Joint' || t === 'BallJoint') {
      joint(n, link, frame, scope, depth)
    } else if (t === 'Camera' || t === 'Lidar' || t === 'RangeFinder' || SENSORS.has(t)) {
      gizmo(link, n, frame, scope)
      // devices are Solids too: their shapes belong to the parent link here
      children(nodesOf(field(n, 'children', scope)), link, mul(frame, poseOf(n, scope)), scope, depth)
    } else if (t === 'DirectionalLight' || t === 'PointLight' || t === 'SpotLight') {
      const loc = numsOf(field(n, 'location', scope), [0, 0, 0])
      const dir = numsOf(field(n, 'direction', scope), yUp ? [0, -1, 0] : [0, 0, -1])
      const col = numsOf(field(n, 'color', scope), [1, 1, 1])
      ;(link.gizmos ??= []).push({ kind: 'light', name: str(field(n, 'name', scope), t), type: t === 'DirectionalLight' ? 'directional' : t === 'SpotLight' ? 'spot' : 'point', origin: toOrigin(mul(frame, { p: t === 'DirectionalLight' ? [0, 0, 0] : [loc[0], loc[1], loc[2]], q: [0, 0, 0, 1] })), color: [col[0], col[1], col[2]], direction: [dir[0], dir[1], dir[2]] })
    } else if (BASE_NODES.has(t)) {
      // WorldInfo, Viewpoint, Background, Fog, physics … are summarised, not drawn
    } else instance(n, link, frame, scope, depth)
  }
  const solid = (n: WNode, scope: Scope, depth: number): Link => {
    const l = addLink(str(field(n, 'name', scope), n.type === 'Robot' ? 'robot' : 'solid'))
    if (!robot.name && n.type === 'Robot') robot.name = l.name
    const phys = nodeOf(field(n, 'physics', scope))
    if (phys) {
      const m = num(field(phys, 'mass', scope), -1)
      if (m > 0) l.mass = m
    }
    l.info = [n.type, ...(n.type === 'Robot' && str(field(n, 'controller', scope)) ? [`controller ${str(field(n, 'controller', scope))}`] : [])]
    children(nodesOf(field(n, 'children', scope)), l, identity(), scope, depth)
    bounding(l, nodeOf(field(n, 'boundingObject', scope)), identity(), scope)
    return l
  }
  /** Shifts everything of `l` already placed (shapes, icons, child joints) by `off`. */
  const shift = (l: Link, off: Pose) => {
    const fix = (o: { origin: Shape['origin'] }) => (o.origin = toOrigin(mul(off, fromOrigin(o.origin))))
    for (const s of l.visuals) fix(s)
    for (const s of l.collisions) fix(s)
    for (const g of l.gizmos ?? []) fix(g)
    for (const j of robot.joints) if (j.parent === l.name) fix(j)
  }
  const joint = (n: WNode, parent: Link, frame: Pose, scope: Scope, depth: number) => {
    const t = n.type
    const end = nodeOf(field(n, 'endPoint', scope))
    const params = [nodeOf(field(n, 'jointParameters', scope)), nodeOf(field(n, 'jointParameters2', scope)), nodeOf(field(n, 'jointParameters3', scope))]
    const devices = [nodesOf(field(n, 'device', scope)), nodesOf(field(n, 'device2', scope)), nodesOf(field(n, 'device3', scope))]
    const defaultsAxis: Vec3[] = t === 'SliderJoint' ? [[0, 0, 1]] : t === 'BallJoint' ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : t === 'Hinge2Joint' ? [[1, 0, 0], [0, 0, 1]] : [[1, 0, 0]]
    if (yUp && t === 'SliderJoint') defaultsAxis[0] = [0, 1, 0]
    const anchorArr = params[0] ? numsOf(field(params[0], 'anchor', scope), [0, 0, 0]) : [0, 0, 0]
    const anchor: Vec3 = t === 'SliderJoint' ? [0, 0, 0] : [anchorArr[0], anchorArr[1], anchorArr[2]]
    const axes = defaultsAxis.map((d, k) => {
      const a = params[k] ? numsOf(field(params[k]!, 'axis', scope), d) : d
      return unit([a[0], a[1], a[2]]) ?? d
    })
    const positions = defaultsAxis.map((_, k) => (params[k] ? num(field(params[k]!, 'position', scope), 0) : 0))
    const base = mul(frame, { p: anchor, q: [0, 0, 0, 1] })
    const child = end && end.type !== 'NULL' ? (end.type === 'Solid' || end.type === 'Robot' || BASE_NODES.has(end.type) ? solid(end, scope, depth) : protoSolid(end, scope, depth)) : addLink(`${t} end`)
    const endPose = end ? poseOf(end, scope) : identity()
    let at = parent
    let origin = base
    const kindName = t.replace('Joint', '').toLowerCase()
    axes.forEach((axis, k) => {
      const dev = devices[k]
      const motor = dev.find((d) => d.type === 'RotationalMotor' || d.type === 'LinearMotor')
      const sensor = dev.find((d) => d.type === 'PositionSensor')
      const name = (motor && str(field(motor, 'name', scope))) || (sensor && str(field(sensor, 'name', scope))) || `${child.name}:${kindName}${axes.length > 1 ? k + 1 : ''}`
      const last = k === axes.length - 1
      const target = last ? child : addLink(`${child.name}::${k}`, true)
      const lo = motor ? num(field(motor, 'minPosition', scope), 0) : 0
      const hi = motor ? num(field(motor, 'maxPosition', scope), 0) : 0
      const slide = t === 'SliderJoint'
      const type: JointType = slide ? 'prismatic' : lo < hi ? 'revolute' : 'continuous'
      const j = addJoint({ name, type, parent: at.name, child: target.name, origin: toOrigin(origin), axis: axis, limit: lo < hi ? { lower: lo, upper: hi } : slide ? { lower: -1, upper: 1 } : undefined, kind: axes.length > 1 ? `${kindName} · ${k + 1}` : kindName })
      if (positions[k]) info.pose.set(j.name, positions[k])
      info.joints.push({ name: j.name, type: kindName, position: positions[k], motor: motor ? str(field(motor, 'name', scope)) || motor.type : undefined, sensor: sensor ? str(field(sensor, 'name', scope)) || 'PositionSensor' : undefined })
      for (const d of dev) info.devices.push({ name: str(field(d, 'name', scope), d.type), type: d.type, owner: name })
      at = target
      origin = identity()
      dofCount++
    })
    // the endPoint pose is stored at the joint positions: undo them so the slider's stored value gives it
    let off: Pose = mul(inv(base), mul(frame, endPose))
    for (let k = axes.length - 1; k >= 0; k--) {
      const q = t === 'SliderJoint' ? null : axisAngle(axes[k], -positions[k])
      off = q ? mul({ p: [0, 0, 0], q }, off) : mul({ p: [-axes[k][0] * positions[k], -axes[k][1] * positions[k], -axes[k][2] * positions[k]], q: [0, 0, 0, 1] }, off)
    }
    shift(child, off)
  }
  /** A PROTO instance as the endPoint of a joint: a link of its own. */
  const protoSolid = (n: WNode, scope: Scope, depth: number): Link => {
    const l = addLink(str(field(n, 'name', scope), n.type))
    instance(n, l, { p: [0, 0, 0], q: [0, 0, 0, 1] }, scope, depth, true)
    return l
  }
  const instance = (n: WNode, link: Link, frame: Pose, scope: Scope, depth: number, inPlace = false) => {
    const def = protos.get(n.type) ?? fetched.get(n.type) ?? null
    const name = str(field(n, 'name', scope), n.type)
    if (def && depth < 48) {
      const inner = new Map<string, WValue>()
      for (const f of def.fields) {
        const own = n.fields.get(f.name)
        const v = own ? resolve(own, scope) : undefined
        inner.set(f.name, v ?? f.value)
      }
      info.instances.push({ name, type: n.type, state: 'expanded', line: n.line })
      for (const b of def.body) {
        if (inPlace && (b.type === 'Solid' || b.type === 'Robot')) {
          // the PROTO is the endPoint: its Solid body is this link
          children(nodesOf(resolve(b.fields.get('children'), inner)), link, frame, inner, depth)
          bounding(link, nodeOf(resolve(b.fields.get('boundingObject'), inner)), frame, inner)
        } else visit(b, link, frame, inner, depth + 1)
      }
      return
    }
    // not available: a labelled placeholder box at the instance pose
    info.instances.push({ name, type: n.type, state: 'placeholder', line: n.line })
    const pose = inPlace ? frame : mul(frame, poseOf(n, scope))
    const sz = numsOf(field(n, 'size', scope) ?? field(n, 'floorSize', scope), [])
    const size: Vec3 = sz.length >= 3 ? [sz[0], sz[1], sz[2]] : sz.length === 2 ? [sz[0], sz[1], 0.05] : [0.2, 0.2, 0.2]
    const holder = inPlace ? link : addLink(name)
    holder.collisions.push({ origin: toOrigin({ p: [0, 0, size[2] / 2], q: [0, 0, 0, 1] }), geometry: { type: 'box', size } })
    holder.visuals.push({ origin: toOrigin({ p: [0, 0, size[2] / 2], q: [0, 0, 0, 1] }), geometry: { type: 'mesh', filename: `proto://${n.type}`, scale: [1, 1, 1] } })
    holder.info = [`PROTO ${n.type}`, 'not available']
    if (!inPlace) addJoint({ name: `${holder.name} (weld)`, type: 'fixed', parent: link.name, child: holder.name, origin: toOrigin(pose), axis: [1, 0, 0], kind: 'weld' })
  }

  if (kind === 'world') {
    for (const n of doc.nodes) visit(n, root, identity(), null, 0)
  } else {
    const p = doc.protos[0]
    robot.name = p.name
    const scope = new Map<string, WValue>()
    for (const f of p.fields) {
      scope.set(f.name, f.value)
      info.protoFields.push({ keyword: f.keyword, type: f.type, name: f.name, value: valueText(f.value) })
    }
    for (const b of p.body) visit(b, root, identity(), scope, 0)
    if (p.templateBlocks) note('info', `${p.templateBlocks} template section(s) (${p.language}) are not evaluated: the body is drawn with the field defaults where they are linked by IS`)
  }
  if (!robot.name) robot.name = kind === 'world' ? (str(worldInfo?.fields.get('title')) || 'Webots world') : 'PROTO'
  for (const e of doc.externs) {
    const name = (e.url.split(/[\\/]/).pop() ?? e.url).replace(/\.proto$/i, '')
    const used = info.instances.find((i) => i.type === name)
    const web = /^(https?|webots):\/\//i.test(e.url)
    info.externs.push({ url: e.url, name, state: used?.state === 'expanded' ? 'expanded' : fetched.get(name) ? 'local' : web ? 'web' : 'missing' })
  }
  if (doc.templateBlocks && kind === 'world') note('info', `${doc.templateBlocks} template section(s) are not evaluated`)
  const placeholders = info.instances.filter((i) => i.state === 'placeholder')
  if (placeholders.length) note('info', `${placeholders.length} PROTO instance(s) are not available here and are drawn as labelled boxes: hand over their .proto files with 📁 to expand them (web PROTOs are never fetched)`)
  linkTree(robot, note, false)
  return { robot, meshes, textures: [], dof: dofCount, wbt: info }
}

function fromOrigin(o: Shape['origin']): Pose {
  const [r, p, y] = o.rpy
  return { p: [...o.xyz] as Vec3, q: qmul(axisAngle([0, 0, 1], y), qmul(axisAngle([0, 1, 0], p), axisAngle([1, 0, 0], r))) }
}

function fmt(x: number): string {
  return Number.isInteger(x) ? String(x) : String(Number(x.toFixed(4)))
}

export function valueText(v: WValue): string {
  switch (v.kind) {
    case 'node':
      return v.node ? `${v.node.def ? `DEF ${v.node.def} ` : ''}${v.node.type} { … }` : 'NULL'
    case 'nodes':
      return `[ ${v.list.map((n) => n.type).join(', ')} ]`
    case 'is':
      return `IS ${v.name}`
    case 'values':
      return v.v.map((x) => (typeof x === 'string' ? `"${x}"` : typeof x === 'boolean' ? (x ? 'TRUE' : 'FALSE') : fmt(x))).join(' ')
  }
}

/** An inline OBJ (data: URL) for an IndexedFaceSet: polygons (−1 separated) fanned into triangles. */
export function faceSetObj(points: number[], index: number[]): string | null {
  const nv = Math.floor(points.length / 3)
  if (nv < 3 || index.length < 3 || nv > 2_000_000) return null
  const lines: string[] = []
  for (let i = 0; i < nv; i++) lines.push(`v ${points[3 * i]} ${points[3 * i + 1]} ${points[3 * i + 2]}`)
  let face: number[] = []
  let faces = 0
  const flush = () => {
    for (let k = 1; k + 1 < face.length; k++) {
      lines.push(`f ${face[0] + 1} ${face[k] + 1} ${face[k + 1] + 1}`)
      faces++
    }
    face = []
  }
  for (const x of index) {
    if (x < 0) flush()
    else if (x < nv) face.push(x)
  }
  flush()
  if (!faces) return null
  return `data:model/obj,${encodeURIComponent(lines.join('\n'))}`
}

/** An inline OBJ for an ElevationGrid (heights on a regular grid; Z up, or Y up for NUE worlds). */
export function elevationObj(xd: number, yd: number, xs: number, ys: number, h: number[], yUp: boolean): string | null {
  if (xd < 2 || yd < 2 || xd * yd > 1_000_000) return null
  const lines: string[] = []
  for (let j = 0; j < yd; j++)
    for (let i = 0; i < xd; i++) {
      const z = h[j * xd + i] ?? 0
      lines.push(yUp ? `v ${i * xs} ${z} ${j * ys}` : `v ${i * xs} ${j * ys} ${z}`)
    }
  for (let j = 0; j + 1 < yd; j++)
    for (let i = 0; i + 1 < xd; i++) {
      const a = j * xd + i + 1
      const b = a + 1
      const c = a + xd
      const d = c + 1
      lines.push(yUp ? `f ${a} ${c} ${b}` : `f ${a} ${b} ${c}`, yUp ? `f ${b} ${c} ${d}` : `f ${b} ${d} ${c}`)
    }
  return `data:model/obj,${encodeURIComponent(lines.join('\n'))}`
}
