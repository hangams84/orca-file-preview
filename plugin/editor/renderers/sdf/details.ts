/** SDFormat details that the preview lists rather than draws, and small pure helpers of the reader:
 *  plugin parameter trees, sensor facts (update rate, topic, noise), world facts (physics, scene,
 *  atmosphere, wind, spherical coordinates, GUI camera), population placements (Gazebo's
 *  distributions, made deterministic), principal axes of an inertia tensor, and Gazebo's stock
 *  script material colours. No DOM, no three.js: the unit tests run in Node. */
import { attr, child, elements, type XElement } from '../urdf/xml.ts'
import type { Vec3 } from '../urdf/model.ts'
import { fromRpy, normalize, rotate, type Pose, type Quat } from './pose.ts'

export const textOf = (el: XElement | undefined): string | undefined => {
  if (!el) return undefined
  let s = ''
  for (const c of el.children) if (c.type === 'text') s += c.text
  return s.trim()
}
const numOf = (el: XElement | undefined): number | undefined => {
  const s = textOf(el)
  if (s == null || s === '') return undefined
  const x = Number(s)
  return Number.isFinite(x) ? x : undefined
}

/** A plugin's (or any element's) parameters as a tree: name, attributes, text. */
export interface Param {
  name: string
  attrs?: string
  value?: string
  children?: Param[]
}

/** The children of `el` as parameters (at most `max` nodes, `depth` levels). */
export function paramTree(el: XElement, max = 200, depth = 5): Param[] {
  let left = max
  const walk = (e: XElement, d: number): Param[] => {
    const out: Param[] = []
    for (const c of elements(e)) {
      if (left-- <= 0) break
      const p: Param = { name: c.name }
      if (c.attrs.length) p.attrs = c.attrs.map(([k, v]) => `${k}="${v}"`).join(' ')
      const kids = elements(c)
      if (kids.length && d > 1) p.children = walk(c, d - 1)
      else if (kids.length) p.value = `(${kids.length} element${kids.length === 1 ? '' : 's'})`
      const t = textOf(c)
      if (t) p.value = t.length > 200 ? `${t.slice(0, 200)}…` : t
      out.push(p)
    }
    return out
  }
  return walk(el, depth)
}

/** Flattens a parameter tree to `a/b/c` → value pairs (for search and compact tables). */
export function flatParams(ps: Param[], prefix = ''): [string, string][] {
  const out: [string, string][] = []
  for (const p of ps) {
    const k = prefix ? `${prefix}/${p.name}` : p.name
    if (p.value != null || p.attrs) out.push([k, [p.attrs ? `[${p.attrs}]` : '', p.value ?? ''].filter(Boolean).join(' ')])
    if (p.children) out.push(...flatParams(p.children, k))
  }
  return out
}

/** All descendants of `el` named `name` (depth first, at most `max`). */
export function descendants(el: XElement, name: string, max = 64): XElement[] {
  const out: XElement[] = []
  const walk = (e: XElement) => {
    for (const c of elements(e)) {
      if (out.length >= max) return
      if (c.name === name) out.push(c)
      walk(c)
    }
  }
  walk(el)
  return out
}

export interface SensorFacts {
  updateRate?: number
  topic?: string
  alwaysOn?: boolean
  visualize?: boolean
  noise?: string
  /** Type-specific facts (image size, fov, clip, samples, range …). */
  facts: [string, string][]
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : Math.abs(x) < 1e-3 ? String(Number(x.toPrecision(3))) : String(Number(x.toFixed(4))))
const deg = (rad: number) => `${fmt((rad * 180) / Math.PI)}°`

/** Noise summary of a sensor: the first noise model and how many there are. */
export function noiseSummary(s: XElement): string | undefined {
  const all = descendants(s, 'noise')
  if (!all.length) return undefined
  const n = all[0]
  const type = attr(n, 'type') ?? textOf(child(n, 'type')) ?? '?'
  const sd = numOf(child(n, 'stddev'))
  const mean = numOf(child(n, 'mean'))
  const parts = [type]
  if (mean) parts.push(`μ ${fmt(mean)}`)
  if (sd != null) parts.push(`σ ${fmt(sd)}`)
  return parts.join(' ') + (all.length > 1 ? ` (+${all.length - 1} more)` : '')
}

/** Update rate, topic, noise and the type-specific facts of a <sensor>. */
export function sensorFacts(s: XElement): SensorFacts {
  const type = attr(s, 'type') ?? ''
  const facts: [string, string][] = []
  const f: SensorFacts = { facts }
  f.updateRate = numOf(child(s, 'update_rate'))
  const ao = textOf(child(s, 'always_on'))
  if (ao) f.alwaysOn = ao === 'true' || ao === '1'
  const vis = textOf(child(s, 'visualize'))
  if (vis) f.visualize = vis === 'true' || vis === '1'
  // Topic: <topic> (Gazebo Sim, 1.6+), else a plugin parameter (Gazebo Classic ROS plugins).
  f.topic = textOf(child(s, 'topic')) || undefined
  if (!f.topic) {
    // Gazebo Classic ROS plugins: cameraName + imageTopicName, topicName …, or ros namespace + remapping.
    for (const p of elements(s, 'plugin')) {
      const flat = new Map(flatParams(paramTree(p, 80, 3)).map(([k, v]) => [k.toLowerCase(), v]))
      const get = (...keys: string[]) => keys.map((k) => flat.get(k)).find(Boolean)
      const join = (a: string | undefined, b: string) => (a ? `${a.replace(/\/$/, '')}/${b.replace(/^\//, '')}` : b)
      const topic = get('topicname', 'topic_name', 'topic', 'bumpertopicname', 'imagetopicname')
      const ns = get('ros/namespace', 'robotnamespace')
      const remap = get('ros/remapping')
      if (topic) f.topic = join(get('cameraname') ?? ns, topic)
      else if (remap) f.topic = join(ns, remap.split(':=').pop() ?? remap)
      if (f.topic) break
    }
  }
  f.noise = noiseSummary(s)
  const cam = child(s, 'camera')
  if (cam) {
    const img = child(cam, 'image')
    const w = numOf(img && child(img, 'width'))
    const hgt = numOf(img && child(img, 'height'))
    const fov = numOf(child(cam, 'horizontal_fov'))
    if (w && hgt) facts.push(['image', `${w} × ${hgt}${textOf(img && child(img, 'format')) ? ` ${textOf(child(img!, 'format'))}` : ''}`])
    if (fov != null) facts.push(['horizontal fov', deg(fov)])
    const clip = child(cam, 'clip')
    if (clip) facts.push(['clip', `${fmt(numOf(child(clip, 'near')) ?? 0.1)} … ${fmt(numOf(child(clip, 'far')) ?? 100)} m`])
    if (child(cam, 'distortion')) facts.push(['distortion', 'yes'])
    if (child(cam, 'lens')) facts.push(['lens', textOf(child(child(cam, 'lens')!, 'type')) ?? 'yes'])
  }
  const lc = child(s, 'logical_camera')
  if (lc) facts.push(['logical camera', `${fmt(numOf(child(lc, 'near')) ?? 0)} … ${fmt(numOf(child(lc, 'far')) ?? 1)} m · fov ${deg(numOf(child(lc, 'horizontal_fov')) ?? 1)}`])
  const ray = child(s, 'ray') ?? child(s, 'lidar')
  if (ray) {
    const scan = child(ray, 'scan') ?? ray
    for (const dir of ['horizontal', 'vertical'] as const) {
      const d = child(scan, dir)
      if (!d) continue
      const n = numOf(child(d, 'samples')) ?? 1
      const a0 = numOf(child(d, 'min_angle')) ?? 0
      const a1 = numOf(child(d, 'max_angle')) ?? 0
      facts.push([dir, `${n} samples · ${deg(a0)} … ${deg(a1)}`])
    }
    const r = child(ray, 'range')
    if (r) facts.push(['range', `${fmt(numOf(child(r, 'min')) ?? 0)} … ${fmt(numOf(child(r, 'max')) ?? 0)} m${numOf(child(r, 'resolution')) ? ` · resolution ${fmt(numOf(child(r, 'resolution'))!)} m` : ''}`])
  }
  const sonar = child(s, 'sonar')
  if (sonar) facts.push(['sonar', `${fmt(numOf(child(sonar, 'min')) ?? 0)} … ${fmt(numOf(child(sonar, 'max')) ?? 1)} m · radius ${fmt(numOf(child(sonar, 'radius')) ?? 0.5)} m`])
  const contact = child(s, 'contact')
  if (contact) {
    const cols = elements(contact, 'collision').map((c) => textOf(c)).filter(Boolean)
    if (cols.length) facts.push(['collisions', cols.join(', ')])
  }
  const ft = child(s, 'force_torque')
  if (ft) facts.push(['frame', `${textOf(child(ft, 'frame')) ?? 'child'} · ${textOf(child(ft, 'measure_direction')) ?? 'child_to_parent'}`])
  const imu = child(s, 'imu')
  if (imu) {
    const ref = child(imu, 'orientation_reference_frame')
    if (ref) facts.push(['orientation reference', textOf(child(ref, 'localization')) ?? '?'])
  }
  for (const k of ['navsat', 'gps', 'altimeter', 'magnetometer', 'air_pressure']) {
    const e = child(s, k)
    if (e && k === 'air_pressure' && child(e, 'reference_altitude')) facts.push(['reference altitude', `${textOf(child(e, 'reference_altitude'))} m`])
  }
  if (type === 'multicamera') facts.push(['cameras', String(elements(s, 'camera').length)])
  return f
}

/** Physics, gravity, scene, atmosphere, wind, spherical coordinates and GUI facts of a <world>. */
export function worldFacts(w: XElement): { title: string; rows: [string, string][] }[] {
  const groups: { title: string; rows: [string, string][] }[] = []
  const add = (title: string, rows: [string, string | undefined][]) => {
    const r = rows.filter((x): x is [string, string] => x[1] != null && x[1] !== '')
    if (r.length) groups.push({ title, rows: r })
  }
  const physics = elements(w, 'physics')
  const ph = physics.find((p) => attr(p, 'default') === 'true') ?? physics[0]
  if (ph) {
    const type = attr(ph, 'type') ?? 'ode'
    const engine = child(ph, type) ?? child(ph, 'ode') ?? child(ph, 'bullet') ?? child(ph, 'dart') ?? child(ph, 'simbody')
    const solver = engine && child(engine, 'solver')
    add('physics', [
      ['engine', `${type}${attr(ph, 'name') ? ` (“${attr(ph, 'name')}”)` : ''}${physics.length > 1 ? ` · ${physics.length} profiles` : ''}`],
      ['max step size', textOf(child(ph, 'max_step_size')) && `${textOf(child(ph, 'max_step_size'))} s`],
      ['real time factor', textOf(child(ph, 'real_time_factor'))],
      ['real time update rate', textOf(child(ph, 'real_time_update_rate')) && `${textOf(child(ph, 'real_time_update_rate'))} Hz`],
      ['max contacts', textOf(child(ph, 'max_contacts'))],
      ['solver', solver && [textOf(child(solver, 'type')), textOf(child(solver, 'iters')) && `${textOf(child(solver, 'iters'))} iterations`].filter(Boolean).join(' · ')],
      ['dart collision', textOf(child(child(ph, 'dart') ?? ph, 'collision_detector'))]
    ])
  }
  const gravity = textOf(child(w, 'gravity')) ?? (ph ? textOf(child(ph, 'gravity')) : undefined)
  const mag = textOf(child(w, 'magnetic_field'))
  const atm = child(w, 'atmosphere')
  const wind = child(w, 'wind')
  add('environment', [
    ['gravity', gravity && `${gravity} m/s²`],
    ['magnetic field', mag && `${mag} T`],
    ['atmosphere', atm && [attr(atm, 'type') ?? 'adiabatic', textOf(child(atm, 'temperature')) && `${textOf(child(atm, 'temperature'))} K`, textOf(child(atm, 'pressure')) && `${textOf(child(atm, 'pressure'))} Pa`, textOf(child(atm, 'temperature_gradient')) && `${textOf(child(atm, 'temperature_gradient'))} K/m`].filter(Boolean).join(' · ')],
    ['wind', wind && `${textOf(child(wind, 'linear_velocity')) ?? '0 0 0'} m/s`]
  ])
  const scene = child(w, 'scene')
  if (scene) {
    const sky = child(scene, 'sky')
    const fog = child(scene, 'fog')
    add('scene', [
      ['ambient', textOf(child(scene, 'ambient'))],
      ['background', textOf(child(scene, 'background'))],
      ['shadows', textOf(child(scene, 'shadows'))],
      ['grid', textOf(child(scene, 'grid'))],
      ['origin visual', textOf(child(scene, 'origin_visual'))],
      ['sky', sky && ['yes', textOf(child(sky, 'time')) && `time ${textOf(child(sky, 'time'))} h`, child(sky, 'clouds') && 'clouds', textOf(child(sky, 'cubemap_uri')) && 'cubemap'].filter(Boolean).join(' · ')],
      ['fog', fog && [textOf(child(fog, 'type')) ?? 'none', textOf(child(fog, 'color')), textOf(child(fog, 'start')) && `${textOf(child(fog, 'start'))} … ${textOf(child(fog, 'end')) ?? '?'} m`, textOf(child(fog, 'density')) && `density ${textOf(child(fog, 'density'))}`].filter(Boolean).join(' · ')]
    ])
  }
  const sc = child(w, 'spherical_coordinates')
  if (sc) {
    const lat = numOf(child(sc, 'latitude_deg')) ?? 0
    const lon = numOf(child(sc, 'longitude_deg')) ?? 0
    const el = numOf(child(sc, 'elevation')) ?? 0
    add('spherical coordinates', [
      ['geodetic origin', `${Math.abs(lat).toFixed(6)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(6)}° ${lon >= 0 ? 'E' : 'W'}, ${fmt(el)} m`],
      ['heading', textOf(child(sc, 'heading_deg')) && `${textOf(child(sc, 'heading_deg'))}°`],
      ['surface model', textOf(child(sc, 'surface_model')) ?? 'EARTH_WGS84'],
      ['world frame', textOf(child(sc, 'world_frame_orientation')) ?? 'ENU']
    ])
  }
  const gui = child(w, 'gui')
  if (gui) {
    const cam = child(gui, 'camera')
    const simPose = descendants(gui, 'camera_pose', 1)[0]
    add('gui', [
      ['camera pose', textOf(cam && child(cam, 'pose')) ?? textOf(simPose)],
      ['view controller', textOf(cam && child(cam, 'view_controller'))],
      ['projection', textOf(cam && child(cam, 'projection_type'))],
      ['gui plugins', elements(gui, 'plugin').length ? elements(gui, 'plugin').map((p) => attr(p, 'name') || attr(p, 'filename') || '?').join(', ') : undefined],
      ['fullscreen', attr(gui, 'fullscreen')]
    ])
  }
  return groups
}

/** The GUI camera of a world (Gazebo Classic <gui><camera><pose>, Gazebo Sim <camera_pose> of the 3D
 *  scene plugin): where it stands and where it looks (+X of its pose). */
export function guiView(w: XElement): { eye: Vec3; dir: Vec3 } | undefined {
  const gui = child(w, 'gui')
  if (!gui) return undefined
  const cam = child(gui, 'camera')
  const s = textOf(cam && child(cam, 'pose')) ?? textOf(descendants(gui, 'camera_pose', 1)[0])
  if (!s) return undefined
  const v = s.split(/\s+/).map(Number)
  if (v.length !== 6 || v.some((x) => !Number.isFinite(x))) return undefined
  const p = fromRpy([v[0], v[1], v[2]], [v[3], v[4], v[5]])
  return { eye: p.p, dir: rotate(p.q, [1, 0, 0]) }
}

// ---------------------------------------------------------------------------------------------
// Populations

/** A small seeded generator (mulberry32), so a random population is the same every time. */
export function seeded(seed: string): () => number {
  let a = 2166136261
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const halton = (i: number, b: number) => {
  let f = 1
  let r = 0
  for (let k = i; k > 0; k = Math.floor(k / b)) {
    f /= b
    r += f * (k % b)
  }
  return r
}

export interface PopulationSpec {
  distribution: string
  count: number
  rows: number
  cols: number
  step: Vec3
  region: { box?: Vec3; cylinder?: { radius: number; length: number } }
}

/** Offsets of the clones from the population pose (Gazebo Classic's Population rules): random in the
 *  region (seeded), uniform (low-discrepancy points: Gazebo spreads them with k-means), grid of rows ×
 *  cols centred on the pose, linear-x/y/z evenly along one axis of the box. */
export function populationOffsets(spec: PopulationSpec, seed: string, max = 5000): Vec3[] {
  const out: Vec3[] = []
  const rnd = seeded(seed)
  const box = spec.region.box ?? [1, 1, 1]
  const cyl = spec.region.cylinder
  const n = Math.min(spec.count, max)
  switch (spec.distribution) {
    case 'grid': {
      const [sx, sy] = spec.step
      const ox = -((spec.cols - 1) * sx) / 2
      const oy = -((spec.rows - 1) * sy) / 2
      for (let r = 0; r < spec.rows && out.length < max; r++) for (let c = 0; c < spec.cols && out.length < max; c++) out.push([ox + c * sx, oy + r * sy, 0])
      return out
    }
    case 'linear-x':
    case 'linear-y':
    case 'linear-z': {
      const ax = spec.distribution === 'linear-x' ? 0 : spec.distribution === 'linear-y' ? 1 : 2
      for (let i = 0; i < n; i++) {
        const p: Vec3 = [0, 0, 0]
        p[ax] = (box[ax] * i) / Math.max(1, spec.count) - box[ax] / 2
        out.push(p)
      }
      return out
    }
    case 'uniform':
      for (let i = 0; i < n; i++) {
        if (cyl) {
          const r = cyl.radius * Math.sqrt(halton(i + 1, 2))
          const a = 2 * Math.PI * halton(i + 1, 3)
          out.push([r * Math.cos(a), r * Math.sin(a), cyl.length * halton(i + 1, 5)])
        } else out.push([box[0] * (halton(i + 1, 2) - 0.5), box[1] * (halton(i + 1, 3) - 0.5), box[2] * (halton(i + 1, 5) - 0.5)])
      }
      return out
    default:
      // random (and anything unknown)
      for (let i = 0; i < n; i++) {
        if (cyl) {
          const a = 2 * Math.PI * rnd()
          const r = cyl.radius * rnd()
          out.push([r * Math.cos(a), r * Math.sin(a), cyl.length * rnd()])
        } else out.push([box[0] * (rnd() - 0.5), box[1] * (rnd() - 0.5), box[2] * (rnd() - 0.5)])
      }
      return out
  }
}

/** Reads <population> settings (distribution, count, grid, region). */
export function populationSpec(p: XElement): PopulationSpec {
  const dist = child(p, 'distribution')
  const v3 = (e: XElement | undefined, d: Vec3): Vec3 => {
    const s = textOf(e)?.split(/\s+/).map(Number)
    return s && s.length === 3 && s.every(Number.isFinite) ? (s as Vec3) : d
  }
  const bx = child(p, 'box')
  const cy = child(p, 'cylinder')
  const type = textOf(dist && child(dist, 'type')) || 'random'
  const rows = Math.max(1, Math.floor(numOf(dist && child(dist, 'rows')) ?? 1))
  const cols = Math.max(1, Math.floor(numOf(dist && child(dist, 'cols')) ?? 1))
  return {
    distribution: type,
    count: type === 'grid' ? rows * cols : Math.max(0, Math.floor(numOf(child(p, 'model_count')) ?? 1)),
    rows,
    cols,
    step: v3(dist && child(dist, 'step'), [0.5, 0.5, 0]),
    region: cy ? { cylinder: { radius: numOf(child(cy, 'radius')) ?? 1, length: numOf(child(cy, 'length')) ?? 1 } } : { box: v3(bx && child(bx, 'size'), [1, 1, 1]) }
  }
}

// ---------------------------------------------------------------------------------------------
// Inertia

/** Principal moments of a symmetric 3 × 3 tensor (Jacobi) and the rotation to its principal axes. */
export function principalAxes(I: [number, number, number, number, number, number]): { moments: Vec3; q: Quat } {
  const [ixx, iyy, izz, ixy, ixz, iyz] = I
  const a = [
    [ixx, ixy, ixz],
    [ixy, iyy, iyz],
    [ixz, iyz, izz]
  ]
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ]
  for (let sweep = 0; sweep < 32; sweep++) {
    const off = Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2])
    if (off < 1e-15) break
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2]
    ]) {
      if (Math.abs(a[p][q]) < 1e-18) continue
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const c = 1 / Math.sqrt(t * t + 1)
      const s = t * c
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p]
        const akq = a[k][q]
        a[k][p] = c * akp - s * akq
        a[k][q] = s * akp + c * akq
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k]
        const aqk = a[q][k]
        a[p][k] = c * apk - s * aqk
        a[q][k] = s * apk + c * aqk
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p]
        const vkq = v[k][q]
        v[k][p] = c * vkp - s * vkq
        v[k][q] = s * vkp + c * vkq
      }
    }
  }
  // Columns of v are the axes; make it a proper rotation.
  const det = v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0])
  if (det < 0) for (let k = 0; k < 3; k++) v[k][2] = -v[k][2]
  return { moments: [a[0][0], a[1][1], a[2][2]], q: matToQuat(v) }
}

function matToQuat(m: number[][]): Quat {
  const tr = m[0][0] + m[1][1] + m[2][2]
  let q: Quat
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    q = [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, 0.25 * s]
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2
    q = [0.25 * s, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s, (m[2][1] - m[1][2]) / s]
  } else if (m[1][1] > m[2][2]) {
    const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2
    q = [(m[0][1] + m[1][0]) / s, 0.25 * s, (m[1][2] + m[2][1]) / s, (m[0][2] - m[2][0]) / s]
  } else {
    const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2
    q = [(m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, 0.25 * s, (m[1][0] - m[0][1]) / s]
  }
  return normalize(q)
}

/** The box of uniform density with the given mass and principal moments (sides in metres). */
export function inertiaBox(mass: number, m: Vec3): Vec3 {
  if (!(mass > 0)) return [0, 0, 0]
  const [a, b, c] = m
  const side = (x: number) => Math.sqrt(Math.max(0, (6 / mass) * x))
  return [side(b + c - a), side(a + c - b), side(a + b - c)]
}

/** Pose helper: a pose rotated by `q` in its own frame. */
export const turned = (p: Pose, q: Quat): Pose => ({ p: p.p, q: normalize(mulQ(p.q, q)) })
function mulQ(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
}

// ---------------------------------------------------------------------------------------------
// Materials

/** Gazebo's stock script materials (gazebo.material) as colours, for files that name one. Glowing
 *  ones are drawn emissive, transparent ones with their alpha. */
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
  'gazebo/indigo': [0.29, 0.0, 0.51, 1],
  'gazebo/gold': [0.85, 0.68, 0.2, 1],
  'gazebo/wood': [0.6, 0.42, 0.25, 1],
  'gazebo/woodfloor': [0.62, 0.45, 0.28, 1],
  'gazebo/woodpallet': [0.7, 0.55, 0.35, 1],
  'gazebo/bricks': [0.6, 0.3, 0.2, 1],
  'gazebo/residential': [0.75, 0.72, 0.68, 1],
  'gazebo/paintedwall': [0.88, 0.86, 0.8, 1],
  'gazebo/ceilingtiled': [0.85, 0.85, 0.82, 1],
  'gazebo/asphalt': [0.25, 0.25, 0.27, 1],
  'gazebo/road': [0.3, 0.3, 0.32, 1],
  'gazebo/motorway': [0.28, 0.28, 0.3, 1],
  'gazebo/lanes': [0.35, 0.35, 0.37, 1],
  'gazebo/footway': [0.6, 0.58, 0.55, 1],
  'gazebo/grass': [0.3, 0.55, 0.2, 1],
  'gazebo/trunk': [0.4, 0.28, 0.17, 1],
  'gazebo/leaf': [0.25, 0.5, 0.15, 1],
  'gazebo/metal': [0.6, 0.62, 0.65, 1],
  'gazebo/pioneer2body': [0.6, 0.1, 0.1, 1],
  'gazebo/lighton': [1, 1, 0.6, 1],
  'gazebo/lightoff': [0.4, 0.4, 0.3, 1],
  'gazebo/greytransparent': [0.7, 0.7, 0.7, 0.5],
  'gazebo/redtransparent': [0.9, 0.1, 0.1, 0.5],
  'gazebo/greentransparent': [0.1, 0.8, 0.1, 0.5],
  'gazebo/bluetransparent': [0.1, 0.1, 0.9, 0.5],
  'gazebo/yellowtransparent': [0.95, 0.9, 0.1, 0.5],
  'gazebo/orangetransparent': [1, 0.55, 0.1, 0.5],
  'gazebo/blacktransparent': [0.05, 0.05, 0.05, 0.5],
  'gazebo/darkmagentatransparent': [0.55, 0, 0.55, 0.5],
  'gazebo/redtransparentoverlay': [0.9, 0.1, 0.1, 0.4],
  'gazebo/greentransparentoverlay': [0.1, 0.8, 0.1, 0.4],
  'gazebo/bluetransparentoverlay': [0.1, 0.1, 0.9, 0.4],
  'gazebo/orangetransparentoverlay': [1, 0.55, 0.1, 0.4],
  'gazebo/darkorangetransparentoverlay': [0.8, 0.35, 0.05, 0.4],
  'gazebo/whiteglow': [1, 1, 1, 1],
  'gazebo/redglow': [1, 0.15, 0.15, 1],
  'gazebo/greenglow': [0.2, 1, 0.2, 1],
  'gazebo/blueglow': [0.2, 0.3, 1, 1],
  'gazebo/yellowglow': [1, 0.95, 0.2, 1],
  'gazebo/purpleglow': [0.7, 0.2, 1, 1],
  'gazebo/turquoiseglow': [0.25, 0.95, 0.9, 1],
  'gazebo/bluelaser': [0.1, 0.3, 1, 0.6],
  'gazebo/lightbluelaser': [0.4, 0.7, 1, 0.6],
  'gazebo/jointanchor': [1, 1, 1, 1],
  'gazebo/com': [0.9, 0.9, 0.1, 1]
}
