/** Adams/Solver datasets (.adm, text) → statements, and the robot model the URDF scene draws.
 *  Syntax: the first line is a title; `!` starts a comment (Adams View writes `!  adams_view_name='…'`
 *  before each statement, used as its name); a statement is `NAME/id` followed by `, ARG` items, and
 *  continuation lines start with a comma; `END` ends the dataset. Angles take a `D` suffix for degrees
 *  (radians otherwise). PART QG/REULER place the part frame (LPRF) in ground; MARKER QP/REULER (or
 *  ZP/XP points) place a marker in its part's LPRF; REULER are body 3-1-3 Euler angles.
 *  Parts become links, joints a kinematic tree from ground (revolute, translational, cylindrical,
 *  spherical, universal/Hooke, planar, screw, fixed; joints that close a loop are listed, not
 *  enforced; parts no joint reaches float in their stored place), GRAPHICS (cylinder, box, frustum,
 *  ellipsoid, circle, outline) the shapes, markers small icons. Lengths are converted to metres from
 *  UNITS. No DOM, no three.js: unit tests run in Node. */
import { linkTree, type Geometry, type Gizmo, type Joint, type JointType, type Link, type Robot, type Shape, type Vec3 } from '../urdf/model.ts'
import type { Note } from '../urdf/xacro.ts'
import { cross, dot, fromAxes, fromBody313, identity, inv, mul, rotate, sub, toOrigin, unit, zTo, type Pose, type Quat } from './math.ts'

export interface AdmStatement {
  kind: string
  id: string
  /** The adams_view_name comment before it, when present. */
  name?: string
  flags: string[]
  args: Map<string, string[]>
  line: number
}
export interface AdmModel {
  title: string
  statements: AdmStatement[]
  notes: Note[]
}

export class AdmError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'AdmError'
  }
}

/** Splits at commas outside parentheses and quotes. */
function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let q = ''
  let cur = ''
  for (const c of s) {
    if (q) {
      cur += c
      if (c === q) q = ''
      continue
    }
    if (c === '"' || c === "'") q = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1)
    else if (c === ',' && depth === 0) {
      out.push(cur)
      cur = ''
      continue
    }
    cur += c
  }
  out.push(cur)
  return out.map((x) => x.trim()).filter((x) => x.length)
}

const VALUE = /^[-+]?(\d|\.\d)[\d.]*([eE][-+]?\d+)?\s*[dD]?$/

export function parseAdm(text: string): AdmModel {
  const lines = text.split(/\r?\n/)
  const notes: Note[] = []
  const statements: AdmStatement[] = []
  const title = (lines[0] ?? '').trim()
  let pendingName: string | undefined
  let cur: { head: string; body: string; line: number; name?: string } | null = null
  const flush = () => {
    if (!cur) return
    const m = /^([A-Za-z_][\w]*)\s*\/\s*([\w]*)\s*(.*)$/s.exec(cur.head)
    if (!m) {
      if (cur.head.trim().toUpperCase() !== 'END') notes.push({ level: 'warning', message: `not a statement: "${cur.head.slice(0, 60)}"`, line: cur.line })
      cur = null
      return
    }
    const st: AdmStatement = { kind: m[1].toUpperCase(), id: m[2], name: cur.name, flags: [], args: new Map(), line: cur.line }
    let key: string | null = null
    for (const tok of splitTop(`${m[3]},${cur.body}`)) {
      const kv = /^([A-Za-z_][\w]*)\s*=\s*([\s\S]*)$/.exec(tok)
      if (kv) {
        key = kv[1].toUpperCase()
        st.args.set(key, [kv[2].trim()])
      } else if (key && (VALUE.test(tok) || key === 'FUNCTION' || key === 'ROUTINE')) {
        st.args.get(key)!.push(tok)
      } else {
        st.flags.push(tok.toUpperCase())
        key = null
      }
    }
    statements.push(st)
    cur = null
  }
  for (let i = 1; i < lines.length; i++) {
    let raw = lines[i]
    const bang = raw.indexOf('!')
    if (bang >= 0) {
      const cm = /adams_view_name\s*=\s*'([^']*)'/.exec(raw.slice(bang))
      if (cm) pendingName = cm[1]
      raw = raw.slice(0, bang)
    }
    const t = raw.trim()
    if (!t) continue
    if (t.startsWith(',')) {
      if (cur) cur.body += t
      continue
    }
    flush()
    if (/^END\b/i.test(t)) break
    cur = { head: t, body: '', line: i + 1, name: pendingName }
    pendingName = undefined
  }
  flush()
  return { title, statements, notes }
}

/** A number, with a trailing D meaning degrees (converted to radians). NaN when unreadable. */
export function admNumber(s: string | undefined, angle = false): number {
  if (s == null) return NaN
  const t = s.trim()
  const deg = /[dD]$/.test(t) && !/[eE]$/.test(t.slice(0, -1))
  const v = Number(deg ? t.slice(0, -1) : t)
  if (!Number.isFinite(v)) return NaN
  return deg ? (v * Math.PI) / 180 : angle ? v : v
}

const LENGTH_UNITS: Record<string, number> = { METER: 1, METERS: 1, M: 1, MILLIMETER: 0.001, MILLIMETERS: 0.001, MM: 0.001, CENTIMETER: 0.01, CENTIMETERS: 0.01, CM: 0.01, KILOMETER: 1000, KM: 1000, INCH: 0.0254, INCHES: 0.0254, IN: 0.0254, FOOT: 0.3048, FEET: 0.3048, FT: 0.3048 }
const SYSTEMS: Record<string, number> = { MKS: 1, MMKS: 0.001, CGS: 0.01, IPS: 0.0254, FPS: 0.3048 }

export interface AdmInfo {
  title: string
  units: [string, string][]
  /** Length unit → metres. */
  lengthScale: number
  gravity?: string
  parts: { id: string; name: string; mass: string; cm: string; ip: string; ground: boolean }[]
  markers: { id: string; name: string; part: string; qp: string; reuler: string }[]
  joints: { id: string; name: string; type: string; i: string; j: string; inTree: boolean }[]
  jprims: { id: string; name: string; type: string; i: string; j: string }[]
  motions: { id: string; name: string; joint: string; type: string; fn: string }[]
  forces: { kind: string; id: string; name: string; type: string; i: string; j: string; detail: string }[]
  graphics: { id: string; type: string; ref: string; drawn: boolean }[]
  requests: { kind: string; id: string; name: string; detail: string }[]
  other: Map<string, number>
}
export interface AdmLoaded {
  robot: Robot
  meshes: { link: string; filename: string; kind: 'visual' | 'collision' }[]
  textures: { link: string; filename: string }[]
  dof: number
  adm: AdmInfo
}

const PALETTE: [number, number, number, number][] = [
  [0.27, 0.51, 0.85, 1],
  [0.89, 0.47, 0.2, 1],
  [0.3, 0.69, 0.42, 1],
  [0.8, 0.33, 0.55, 1],
  [0.55, 0.45, 0.82, 1],
  [0.85, 0.72, 0.25, 1],
  [0.3, 0.7, 0.75, 1]
]

export function loadAdm(text: string): AdmLoaded {
  const model = parseAdm(text)
  const st = model.statements
  if (!st.some((s) => s.kind === 'PART')) throw new AdmError('adm-empty', 'no PART statements: this is not an Adams/Solver dataset')
  const notes: Note[] = [...model.notes]
  const seen = new Set<string>()
  const note = (level: Note['level'], message: string, line?: number) => {
    if (seen.has(level + message) || notes.length >= 300) return
    seen.add(level + message)
    notes.push({ level, message, line })
  }
  const first = (s: AdmStatement, k: string) => s.args.get(k)?.[0]
  const list = (s: AdmStatement, k: string) => s.args.get(k) ?? []

  // units
  const info: AdmInfo = { title: model.title, units: [], lengthScale: 1, parts: [], markers: [], joints: [], jprims: [], motions: [], forces: [], graphics: [], requests: [], other: new Map() }
  for (const u of st.filter((s) => s.kind === 'UNITS')) {
    for (const [k, v] of u.args) info.units.push([k, v.join(', ')])
    const sys = first(u, 'SYSTEM')?.toUpperCase()
    if (sys && SYSTEMS[sys]) info.lengthScale = SYSTEMS[sys]
    const len = first(u, 'LENGTH')?.toUpperCase()
    if (len) {
      if (LENGTH_UNITS[len]) info.lengthScale = LENGTH_UNITS[len]
      else note('warning', `length unit "${len}" is not known; lengths are drawn as written`, u.line)
    }
  }
  const L = info.lengthScale
  const acc = st.find((s) => s.kind === 'ACCGRAV')
  if (acc) info.gravity = ['IGRAV', 'JGRAV', 'KGRAV'].map((k) => first(acc, k) ?? '0').join(', ')

  const vec = (s: AdmStatement, k: string, scale = 1): Vec3 | null => {
    const v = list(s, k)
    if (!v.length) return null
    const n = v.slice(0, 3).map((x) => admNumber(x) * scale)
    while (n.length < 3) n.push(0)
    if (n.some((x) => !Number.isFinite(x))) {
      note('error', `${s.kind}/${s.id}: ${k} = ${v.join(', ')} is not three numbers`, s.line)
      return null
    }
    return n as Vec3
  }
  const reuler = (s: AdmStatement): Quat => {
    const v = list(s, 'REULER')
    if (!v.length) return [0, 0, 0, 1]
    const a = v.slice(0, 3).map((x) => admNumber(x, true))
    if (a.some((x) => !Number.isFinite(x))) {
      note('error', `${s.kind}/${s.id}: REULER = ${v.join(', ')} is not three angles`, s.line)
      return [0, 0, 0, 1]
    }
    return fromBody313(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0)
  }

  // parts
  const parts = new Map<string, { st: AdmStatement; pose: Pose; ground: boolean }>()
  for (const p of st.filter((s) => s.kind === 'PART')) {
    const ground = p.flags.includes('GROUND')
    const pose: Pose = { p: vec(p, 'QG', L) ?? [0, 0, 0], q: reuler(p) }
    parts.set(p.id, { st: p, pose, ground })
    info.parts.push({ id: p.id, name: p.name ?? `PART/${p.id}`, mass: first(p, 'MASS') ?? '', cm: first(p, 'CM') ?? '', ip: list(p, 'IP').join(', '), ground })
  }
  // markers (pose in the part's LPRF)
  const markers = new Map<string, { st: AdmStatement; part: string; pose: Pose }>()
  for (const m of st.filter((s) => s.kind === 'MARKER')) {
    const part = first(m, 'PART') ?? first(m, 'FLEX_BODY') ?? first(m, 'POINT_MASS') ?? ''
    const p = vec(m, 'QP', L) ?? [0, 0, 0]
    let q = reuler(m)
    const zp = vec(m, 'ZP', L)
    if (zp && !m.args.has('REULER')) {
      const z = unit(sub(zp, p))
      if (z) {
        const xp = vec(m, 'XP', L)
        let x = xp ? unit(sub(xp, p)) : null
        if (x) x = unit(sub(x, [z[0] * dot(x, z), z[1] * dot(x, z), z[2] * dot(x, z)]))
        q = x ? fromAxes(x, cross(z, x), z) : zTo(z)
      }
    }
    if (!parts.has(part)) note('warning', `MARKER/${m.id}: part ${part || '?'} is not defined`, m.line)
    markers.set(m.id, { st: m, part, pose: { p, q } })
    info.markers.push({ id: m.id, name: m.name ?? `MARKER/${m.id}`, part, qp: list(m, 'QP').join(', '), reuler: list(m, 'REULER').join(', ') })
  }

  // tree from ground through joints
  const JOINT_TYPES = ['REVOLUTE', 'TRANSLATIONAL', 'CYLINDRICAL', 'SPHERICAL', 'UNIVERSAL', 'HOOKE', 'PLANAR', 'FIXED', 'SCREW', 'RACKPIN', 'CONVEL']
  const jointSt = st.filter((s) => s.kind === 'JOINT')
  const groundId = [...parts.values()].find((p) => p.ground)?.st.id
  if (!groundId) note('warning', 'no PART is marked GROUND: every part floats in its stored place')
  const robot: Robot = { name: model.title || 'Adams model', links: [], joints: [], linkIndex: new Map(), jointIndex: new Map(), roots: [], materials: new Map(), notes }
  const linkName = (id: string) => {
    const p = parts.get(id)!
    return p.st.name ? `${p.st.name}` : `PART/${id}`
  }
  const usedJ = new Set<string>()
  /** Pose that maps a point in the part's LPRF to its link frame. */
  const offset = new Map<string, Pose>()
  const addLink = (name: string, virtual = false): Link => {
    let n = name
    for (let k = 2; robot.linkIndex.has(n); k++) n = `${name}~${k}`
    const l: Link = { name: n, visuals: [], collisions: [], parentJoint: -1, childJoints: [], virtual: virtual || undefined }
    robot.linkIndex.set(n, robot.links.length)
    robot.links.push(l)
    return l
  }
  const addJoint = (j: Omit<Joint, 'inTree'>): Joint => {
    let n = j.name
    for (let k = 2; usedJ.has(n); k++) n = `${j.name}~${k}`
    usedJ.add(n)
    const joint: Joint = { ...j, name: n, inTree: false }
    robot.jointIndex.set(n, robot.joints.length)
    robot.joints.push(joint)
    return joint
  }
  const partLink = new Map<string, Link>()
  for (const id of parts.keys()) {
    const l = addLink(linkName(id))
    const p = parts.get(id)!.st
    const mass = admNumber(first(p, 'MASS'))
    if (Number.isFinite(mass)) l.mass = mass
    l.info = [`PART/${id}`, ...(parts.get(id)!.ground ? ['ground'] : []), ...(first(p, 'CM') ? [`CM marker ${first(p, 'CM')}`] : []), ...(list(p, 'IP').length ? [`IP ${list(p, 'IP').join(', ')}`] : [])]
    partLink.set(id, l)
  }
  const reached = new Set<string>()
  if (groundId) {
    reached.add(groundId)
    offset.set(groundId, identity())
  }
  const linkSlider = (v: number) => Math.max(v, 0.05)
  let span = 0
  for (const p of parts.values()) span = Math.max(span, Math.hypot(...p.pose.p))
  for (const m of markers.values()) span = Math.max(span, Math.hypot(...m.pose.p))
  const travel = linkSlider(span * 0.5)
  let dofCount = 0
  const used = new Set<AdmStatement>()
  for (let pass = 0; pass < jointSt.length + 1; pass++) {
    let grew = false
    for (const j of jointSt) {
      if (used.has(j)) continue
      const mi = markers.get(first(j, 'I') ?? '')
      const mj = markers.get(first(j, 'J') ?? '')
      if (!mi || !mj) {
        if (pass === 0) note('error', `JOINT/${j.id}: marker ${!mi ? `I=${first(j, 'I')}` : `J=${first(j, 'J')}`} is not defined`, j.line)
        used.add(j)
        continue
      }
      const type = j.flags.find((f) => JOINT_TYPES.includes(f)) ?? 'FIXED'
      let parentM = mj
      let childM = mi
      if (reached.has(mi.part) && !reached.has(mj.part)) {
        parentM = mi
        childM = mj
      } else if (!(reached.has(mj.part) && !reached.has(mi.part))) continue
      used.add(j)
      grew = true
      const parentOff = offset.get(parentM.part)!
      const jointFrame = mul(parentOff, parentM.pose)
      const name = j.name ?? `JOINT/${j.id}`
      const childLink = partLink.get(childM.part)!
      let at = partLink.get(parentM.part)!
      let origin = jointFrame
      const chain = (axis: Vec3, jt: JointType, kind: string, last: boolean, suffix: string) => {
        const target = last ? childLink : addLink(`${childLink.name}::${suffix}`, true)
        addJoint({ name: suffix ? `${name}:${suffix}` : name, type: jt, parent: at.name, child: target.name, origin: toOrigin(origin), axis, kind, limit: jt === 'prismatic' ? { lower: -travel, upper: travel } : undefined })
        at = target
        origin = identity()
      }
      switch (type) {
        case 'REVOLUTE':
          chain([0, 0, 1], 'continuous', 'revolute', true, '')
          dofCount += 1
          break
        case 'TRANSLATIONAL':
          chain([0, 0, 1], 'prismatic', 'translational', true, '')
          dofCount += 1
          break
        case 'CYLINDRICAL':
          chain([0, 0, 1], 'prismatic', 'cylindrical · slide', false, 'slide')
          chain([0, 0, 1], 'continuous', 'cylindrical · turn', true, '')
          dofCount += 2
          break
        case 'SPHERICAL':
          chain([1, 0, 0], 'continuous', 'spherical · x', false, 'x')
          chain([0, 1, 0], 'continuous', 'spherical · y', false, 'y')
          chain([0, 0, 1], 'continuous', 'spherical · z', true, '')
          dofCount += 3
          break
        case 'UNIVERSAL':
        case 'HOOKE':
        case 'CONVEL': {
          // spin axes: z of J, then z of I (expressed in the J frame at assembly)
          const zi = unit(rotate(qInvMul(parentM.pose.q, childM.pose.q, parts.get(parentM.part)!.pose.q, parts.get(childM.part)!.pose.q), [0, 0, 1])) ?? [0, 1, 0]
          chain([0, 0, 1], 'continuous', `${type.toLowerCase()} · 1`, false, 'a')
          chain(zi, 'continuous', `${type.toLowerCase()} · 2`, true, '')
          dofCount += 2
          break
        }
        case 'PLANAR':
          chain([1, 0, 0], 'prismatic', 'planar · x', false, 'x')
          chain([0, 1, 0], 'prismatic', 'planar · y', false, 'y')
          chain([0, 0, 1], 'continuous', 'planar · turn', true, '')
          dofCount += 3
          break
        case 'SCREW': {
          const pd = admNumber(first(j, 'PD')) * L
          const target = childLink
          const jj = addJoint({ name, type: 'screw', parent: at.name, child: target.name, origin: toOrigin(origin), axis: [0, 0, 1], kind: 'screw' })
          jj.pitch = Number.isFinite(pd) ? pd / (2 * Math.PI) : 0
          dofCount += 1
          break
        }
        default:
          if (type === 'RACKPIN') note('info', `JOINT/${j.id}: RACKPIN is drawn as fixed`, j.line)
          chain([1, 0, 0], 'fixed', type.toLowerCase(), true, '')
      }
      // the child part's LPRF in its link frame (= the joint frame at zero): from the stored assembly
      // (part QG/REULER), so a sliding joint keeps its I–J offset and the rest pose is the file's pose
      offset.set(childM.part, mul(inv(mul(parts.get(parentM.part)!.pose, parentM.pose)), parts.get(childM.part)!.pose))
      reached.add(childM.part)
      info.joints.push({ id: j.id, name, type: type.toLowerCase(), i: first(j, 'I') ?? '', j: first(j, 'J') ?? '', inTree: true })
    }
    if (!grew) break
  }
  for (const j of jointSt.filter((x) => !used.has(x))) {
    const type = (j.flags.find((f) => JOINT_TYPES.includes(f)) ?? '?').toLowerCase()
    info.joints.push({ id: j.id, name: j.name ?? `JOINT/${j.id}`, type, i: first(j, 'I') ?? '', j: first(j, 'J') ?? '', inTree: false })
    const mi = markers.get(first(j, 'I') ?? '')
    const mj = markers.get(first(j, 'J') ?? '')
    if (mi && mj && reached.has(mi.part) && reached.has(mj.part)) note('info', `JOINT/${j.id} (${type}) closes a kinematic loop: listed, not enforced when joints move`, j.line)
    else if (mi && mj) note('info', `JOINT/${j.id} (${type}) connects parts that ground does not reach`, j.line)
  }
  // parts no joint reaches: free bodies at their stored place
  const groundLink = groundId ? partLink.get(groundId)! : null
  let worldLink: Link | null = groundLink
  for (const id of parts.keys()) {
    if (reached.has(id)) continue
    if (!worldLink) worldLink = addLink('ground')
    const l = partLink.get(id)!
    addJoint({ name: `${l.name} (free)`, type: 'floating', parent: worldLink.name, child: l.name, origin: toOrigin(parts.get(id)!.pose), axis: [1, 0, 0], kind: 'free' })
    offset.set(id, identity())
    reached.add(id)
    dofCount += 6
  }
  // Ground's link frame is ground itself; other parts' link frames come from their joints. Parts
  // connected to ground through a joint chain keep their LPRF relation through `offset`.
  // markers → icons; graphics → shapes
  for (const [id, m] of markers) {
    const l = partLink.get(m.part)
    if (!l) continue
    const off = offset.get(m.part) ?? identity()
    const gz: Gizmo = { kind: 'sensor', name: `${m.st.name ?? `MARKER/${id}`}`, type: `marker ${id}`, origin: toOrigin(mul(off, m.pose)) }
    ;(l.gizmos ??= []).push(gz)
  }
  const color = new Map<string, [number, number, number, number]>()
  let ci = 0
  for (const id of parts.keys()) color.set(id, id === groundId ? [0.62, 0.64, 0.68, 1] : PALETTE[ci++ % PALETTE.length])
  const addShape = (partId: string, pose: Pose, geometry: Geometry, name: string) => {
    const l = partLink.get(partId)
    if (!l) return false
    const off = offset.get(partId) ?? identity()
    const s: Shape = { name, origin: toOrigin(mul(off, pose)), geometry, material: { rgba: color.get(partId) } }
    l.visuals.push(s)
    l.collisions.push({ ...s, material: undefined })
    return true
  }
  const markerOf = (s: AdmStatement, k: string) => markers.get(first(s, k) ?? '')
  const thin = Math.max(span * 0.004, 1e-4)
  for (const g of st.filter((s) => s.kind === 'GRAPHICS')) {
    const type = g.flags.find((f) => /^(CYLINDER|BOX|FRUSTUM|ELLIPSOID|CIRCLE|OUTLINE|ARC|SPDP|FORCE|POINT|CURVE|EXTERNAL|TORUS|PLANE)$/.test(f)) ?? (g.args.has('OUTLINE') ? 'OUTLINE' : '?')
    let drawn = false
    let ref = ''
    const n = (k: string, d = 0) => {
      const v = admNumber(first(g, k))
      return Number.isFinite(v) ? v : d
    }
    if (type === 'CYLINDER' || type === 'FRUSTUM') {
      const m = markerOf(g, 'CM')
      ref = `CM=${first(g, 'CM') ?? '?'}`
      if (m) {
        const len = n('LENGTH') * L
        const r = type === 'CYLINDER' ? n('RADIUS') * L : ((n('TOP') + n('BOTTOM')) / 2) * L
        drawn = addShape(m.part, mul(m.pose, { p: [0, 0, len / 2], q: [0, 0, 0, 1] }), { type: 'cylinder', radius: Math.abs(r), length: Math.abs(len) }, `GRAPHICS/${g.id}`)
      }
    } else if (type === 'BOX') {
      const m = markerOf(g, 'CORNER')
      ref = `CORNER=${first(g, 'CORNER') ?? '?'}`
      if (m) {
        const x = n('X') * L
        const y = n('Y') * L
        const z = n('Z') * L
        drawn = addShape(m.part, mul(m.pose, { p: [x / 2, y / 2, z / 2], q: [0, 0, 0, 1] }), { type: 'box', size: [Math.abs(x), Math.abs(y), Math.abs(z)] }, `GRAPHICS/${g.id}`)
      }
    } else if (type === 'ELLIPSOID') {
      const m = markerOf(g, 'CM')
      ref = `CM=${first(g, 'CM') ?? '?'}`
      if (m) drawn = addShape(m.part, m.pose, { type: 'ellipsoid', radii: [(n('XSCALE', 1) * L) / 2, (n('YSCALE', 1) * L) / 2, (n('ZSCALE', 1) * L) / 2] }, `GRAPHICS/${g.id}`)
    } else if (type === 'CIRCLE' || type === 'ARC') {
      const m = markerOf(g, 'CM')
      ref = `CM=${first(g, 'CM') ?? '?'}`
      if (m) {
        const r = Math.abs(n('RADIUS') * L)
        drawn = addShape(m.part, m.pose, { type: 'cylinder', radius: r, length: Math.max(r * 0.02, thin / 4) }, `GRAPHICS/${g.id}`)
      }
    } else if (type === 'OUTLINE') {
      const ids = list(g, 'OUTLINE')
      ref = `OUTLINE=${ids.join(',')}`
      const ms = ids.map((x) => markers.get(x.trim())).filter((x): x is NonNullable<typeof x> => !!x)
      if (ms.length >= 2) {
        const part = ms[0].part
        // points in the first marker's part frame (at the stored assembly)
        const partPose = parts.get(part)?.pose ?? identity()
        const local = ms.map((m) => mul(inv(partPose), mul(parts.get(m.part)?.pose ?? identity(), m.pose)).p)
        for (let k = 0; k + 1 < local.length; k++) {
          const a = local[k]
          const b = local[k + 1]
          const d = sub(b, a)
          const len = Math.hypot(...d)
          if (len < 1e-12) continue
          drawn = addShape(part, { p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], q: zTo(d) }, { type: 'cylinder', radius: thin, length: len }, `GRAPHICS/${g.id}`) || drawn
        }
      }
    }
    info.graphics.push({ id: g.id, type: type.toLowerCase(), ref: ref || [...g.args].map(([k, v]) => `${k}=${v.join(',')}`).join(' ').slice(0, 80), drawn })
  }
  // tables
  for (const s of st) {
    const nm = s.name ?? `${s.kind}/${s.id}`
    switch (s.kind) {
      case 'JPRIM':
        info.jprims.push({ id: s.id, name: nm, type: (s.flags[0] ?? '?').toLowerCase(), i: first(s, 'I') ?? '', j: first(s, 'J') ?? '' })
        break
      case 'MOTION':
        info.motions.push({
          id: s.id,
          name: nm,
          joint: first(s, 'JOINT') ?? (first(s, 'I') ? `I=${first(s, 'I')} J=${first(s, 'J') ?? ''}` : ''),
          type: s.flags.filter((f) => /^(ROTATIONAL|TRANSLATIONAL|ACCELERATION|VELOCITY|DISPLACEMENT|B[123]|X|Y|Z)$/.test(f)).join(' ').toLowerCase() || '?',
          fn: list(s, 'FUNCTION').join(', ')
        })
        break
      case 'SFORCE':
      case 'VFORCE':
      case 'VTORQUE':
      case 'GFORCE':
      case 'BUSHING':
      case 'SPRINGDAMPER':
      case 'BEAM':
      case 'FIELD':
      case 'CONTACT':
        info.forces.push({
          kind: s.kind,
          id: s.id,
          name: nm,
          type: s.flags.join(' ').toLowerCase(),
          i: first(s, 'I') ?? first(s, 'IGEOM') ?? '',
          j: first(s, 'J') ?? first(s, 'JFLOAT') ?? first(s, 'JGEOM') ?? '',
          detail: ['K', 'C', 'KT', 'CT', 'LENGTH', 'FUNCTION', 'FX', 'FY', 'FZ', 'TX', 'TY', 'TZ', 'STIFFNESS', 'DAMPING']
            .filter((k) => s.args.has(k))
            .map((k) => `${k}=${list(s, k).join(',')}`)
            .join(' ')
            .slice(0, 200)
        })
        break
      case 'REQUEST':
      case 'OUTPUT':
      case 'RESULTS':
        info.requests.push({ kind: s.kind, id: s.id, name: nm, detail: [...s.flags, ...[...s.args].map(([k, v]) => `${k}=${v.join(',')}`)].join(' ').slice(0, 200) })
        break
      case 'PART':
      case 'MARKER':
      case 'JOINT':
      case 'GRAPHICS':
      case 'UNITS':
      case 'ACCGRAV':
        break
      default:
        info.other.set(s.kind, (info.other.get(s.kind) ?? 0) + 1)
    }
  }
  linkTree(robot, note, false)
  return { robot, meshes: [], textures: [], dof: dofCount, adm: info }
}

/** Rotation of the child marker's z axis seen from the parent marker frame, at the stored assembly. */
function qInvMul(parentMarkerQ: Quat, childMarkerQ: Quat, parentPartQ: Quat, childPartQ: Quat): Quat {
  const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]
  const m = (a: Quat, b: Quat): Quat => {
    const [ax, ay, az, aw] = a
    const [bx, by, bz, bw] = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
  }
  // ground orientation of each marker, then the child's relative to the parent's
  const pg = m(parentPartQ, parentMarkerQ)
  const cg = m(childPartQ, childMarkerQ)
  return m(conj(pg), cg)
}
