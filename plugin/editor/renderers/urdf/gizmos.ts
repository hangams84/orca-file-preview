/** Icons for SDFormat sensors, lights and frames in the robot scene (three.js), in the link frame:
 *  camera frustums (field of view, image aspect, clip planes; colour by camera kind), lidar fans and
 *  3D scan cones (horizontal/vertical sweep, sample rays, min/max range), sonar cones, small glyphs for
 *  IMU, GNSS, altimeter, magnetometer, force-torque, contact and other sensors, lights (directional
 *  rays, spot cone with inner/outer angle, point range rings) and frame axes. Ranges longer than the
 *  model are shortened to `reach` (the real values are in the panel). */
import * as THREE from '../../../vendor/three.js'
import type { Gizmo } from './model.ts'

const CAMERA_COLORS: [RegExp, number][] = [
  [/^rgbd/, 0x14b8a6],
  [/^depth/, 0x3b82f6],
  [/^thermal/, 0xf97316],
  [/^(segmentation|boundingbox)/, 0xa855f7],
  [/^logical/, 0x84cc16],
  [/.*/, 0x22c55e]
]
const SENSOR_COLORS: Record<string, number> = {
  imu: 0xf59e0b,
  gps: 0x0ea5e9,
  navsat: 0x0ea5e9,
  altimeter: 0x06b6d4,
  magnetometer: 0xe11d48,
  force_torque: 0xd946ef,
  contact: 0xfb923c,
  air_pressure: 0x22d3ee,
  air_speed: 0x22d3ee
}

export interface GizmoKit {
  /** Builds the icons of one link: sensors, lights and frames in separate groups (each toggled on its own). */
  build(list: Gizmo[], size: { d: number; marker: number; reach: number }): { sensors: THREE.Group; lights: THREE.Group; frames: THREE.Group; byId: Map<string, THREE.Object3D> }
  dispose(): void
}

export function gizmoKit(): GizmoKit {
  const geos: THREE.BufferGeometry[] = []
  const mats = new Map<string, THREE.Material>()
  const lineMat = (color: number, opacity = 1): THREE.LineBasicMaterial => {
    const key = `l${color}/${opacity}`
    let m = mats.get(key) as THREE.LineBasicMaterial | undefined
    if (!m) {
      m = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity })
      mats.set(key, m)
    }
    return m
  }
  const meshMat = (color: number | THREE.Color, opacity = 1): THREE.MeshBasicMaterial => {
    const c = color instanceof THREE.Color ? color.getHex() : color
    const key = `m${c}/${opacity}`
    let m = mats.get(key) as THREE.MeshBasicMaterial | undefined
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: c, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: opacity >= 1 })
      mats.set(key, m)
    }
    return m
  }
  const lines = (pts: number[], mat: THREE.Material): THREE.LineSegments => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    geos.push(g)
    return new THREE.LineSegments(g, mat)
  }
  const keep = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g)
  /** Points of a circle of radius r in the plane spanned by u and v around c, as segments. */
  const circle = (pts: number[], c: number[], u: number[], v: number[], r: number, n = 32, from = 0, to = 2 * Math.PI) => {
    for (let i = 0; i < n; i++) {
      const a0 = from + ((to - from) * i) / n
      const a1 = from + ((to - from) * (i + 1)) / n
      for (const a of [a0, a1]) pts.push(c[0] + r * (Math.cos(a) * u[0] + Math.sin(a) * v[0]), c[1] + r * (Math.cos(a) * u[1] + Math.sin(a) * v[1]), c[2] + r * (Math.cos(a) * u[2] + Math.sin(a) * v[2]))
    }
  }
  /** Two unit vectors perpendicular to `dir` (and to each other). */
  const basis = (dir: number[]): [number[], number[]] => {
    const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize()
    const a = Math.abs(d.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
    const u = new THREE.Vector3().crossVectors(d, a).normalize()
    const v = new THREE.Vector3().crossVectors(d, u).normalize()
    return [u.toArray(), v.toArray()]
  }

  const camera = (gz: Gizmo, d: number, reach: number): THREE.Object3D => {
    const color = CAMERA_COLORS.find(([re]) => re.test(gz.type))![1]
    const far = gz.far && gz.far > 0 ? gz.far : Infinity
    const L = Math.min(far, Math.max(d * 1.6, reach * 0.35))
    const tanH = Math.tan(Math.min(gz.fov ?? 1.047, 3) / 2)
    const aspect = gz.aspect || 4 / 3
    const rect = (x: number): number[][] => {
      const hw = x * tanH
      const hh = hw / aspect
      return [
        [x, hw, hh],
        [x, -hw, hh],
        [x, -hw, -hh],
        [x, hw, -hh]
      ]
    }
    const c = rect(L)
    const pts: number[] = []
    for (let i = 0; i < 4; i++) pts.push(0, 0, 0, ...c[i], ...c[i], ...c[(i + 1) % 4])
    // "up" mark above the image
    const hw = L * tanH
    const hh = hw / aspect
    pts.push(L, hw * 0.4, hh * 1.15, L, 0, hh * 1.5, L, 0, hh * 1.5, L, -hw * 0.4, hh * 1.15)
    const near = gz.near ?? 0
    if (near > L * 0.03 && near < L * 0.9) {
      const n = rect(near)
      for (let i = 0; i < 4; i++) pts.push(...n[i], ...n[(i + 1) % 4])
    }
    const g = new THREE.Group()
    g.add(lines(pts, lineMat(color)))
    // A faint image plane so the frustum reads as solid from afar.
    const plane = keep(new THREE.BufferGeometry())
    plane.setAttribute('position', new THREE.Float32BufferAttribute([...c[0], ...c[1], ...c[2], ...c[0], ...c[2], ...c[3]], 3))
    g.add(new THREE.Mesh(plane, meshMat(color, 0.12)))
    if (gz.far && gz.far > L) g.userData.shortened = true
    return g
  }

  const lidar = (gz: Gizmo, d: number, reach: number): THREE.Object3D => {
    const r = Math.min(gz.range ?? 10, Math.max(reach, d * 1.5))
    let a0 = gz.minAngle ?? 0
    let a1 = gz.maxAngle ?? 0
    if (a1 < a0) [a0, a1] = [a1, a0]
    const sweep = Math.min(a1 - a0, 2 * Math.PI)
    const full = sweep >= 2 * Math.PI - 1e-3
    const n = Math.max(8, Math.min(96, Math.ceil((sweep / (2 * Math.PI)) * 96)))
    const vMin = gz.vMin ?? 0
    const vMax = gz.vMax ?? 0
    const layers = (gz.vSamples ?? 1) > 1 && vMax - vMin > 1e-6 ? [vMin, vMax] : [0]
    if (layers.length === 2 && vMin < 0 && vMax > 0) layers.push(0)
    const P = (az: number, el: number, rr: number) => [rr * Math.cos(el) * Math.cos(az), rr * Math.cos(el) * Math.sin(az), rr * Math.sin(el)]
    const pts: number[] = []
    const g = new THREE.Group()
    if (sweep < 1e-6) {
      for (const el of layers) pts.push(0, 0, 0, ...P(0, el, r))
    } else {
      for (const el of layers) {
        for (let i = 0; i < n; i++) pts.push(...P(a0 + (sweep * i) / n, el, r), ...P(a0 + (sweep * (i + 1)) / n, el, r))
        if (!full) pts.push(0, 0, 0, ...P(a0, el, r), 0, 0, 0, ...P(a0 + sweep, el, r))
      }
      // Vertical edges of a 3D scan at a few azimuths.
      if (layers.length > 1) {
        const m = full ? 8 : 4
        for (let i = 0; i <= m; i++) {
          if (full && i === m) break
          const az = a0 + (sweep * i) / m
          for (let k = 0; k < 8; k++) pts.push(...P(az, vMin + ((vMax - vMin) * k) / 8, r), ...P(az, vMin + ((vMax - vMin) * (k + 1)) / 8, r))
        }
      }
      // Minimum range
      const rMin = gz.minRange ?? 0
      if (rMin > r * 0.04 && rMin < r) for (let i = 0; i < n; i++) pts.push(...P(a0 + (sweep * i) / n, 0, rMin), ...P(a0 + (sweep * (i + 1)) / n, 0, rMin))
    }
    g.add(lines(pts, lineMat(0xef4444, 0.75)))
    // Sample rays (a few of them), fainter
    const samples = gz.samples ?? 0
    if (sweep > 1e-6 && samples > 1) {
      const rays: number[] = []
      const k = Math.min(samples, full ? 32 : 24)
      for (let i = 0; i < k; i++) {
        const az = a0 + (sweep * i) / (full ? k : k - 1)
        rays.push(0, 0, 0, ...P(az, 0, r))
      }
      g.add(lines(rays, lineMat(0xef4444, 0.25)))
    }
    return g
  }

  const sonar = (gz: Gizmo, d: number, reach: number): THREE.Object3D => {
    const L = Math.min(gz.range ?? 1, Math.max(reach * 0.6, d * 1.2))
    const R = (gz.radius ?? 0.2) * (L / (gz.range || L || 1))
    const pts: number[] = []
    circle(pts, [0, 0, L], [1, 0, 0], [0, 1, 0], R, 24)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      pts.push(0, 0, 0, R * Math.cos(a), R * Math.sin(a), L)
    }
    const g = new THREE.Group()
    g.add(lines(pts, lineMat(0x8b5cf6, 0.8)))
    return g
  }

  const light = (gz: Gizmo, d: number, marker: number, reach: number): THREE.Object3D => {
    const g = new THREE.Group()
    const col = new THREE.Color().setRGB(...(gz.color ?? [1, 1, 1]), THREE.SRGBColorSpace)
    g.add(new THREE.Mesh(keep(new THREE.SphereGeometry(Math.min(marker * 0.6, 0.35), 12, 8)), meshMat(col)))
    const dir = gz.direction ?? [0, 0, -1]
    const n = Math.hypot(...dir) || 1
    const u = dir.map((x) => x / n)
    const [b1, b2] = basis(u)
    const yellow = lineMat(0xfacc15)
    if (gz.type === 'directional') {
      // Parallel rays
      const len = d * 1.4
      const pts: number[] = []
      for (const [s1, s2] of [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ]) {
        const o = [0, 1, 2].map((i) => (s1 * b1[i] + s2 * b2[i]) * marker * 1.2)
        const e = o.map((x, i) => x + u[i] * len)
        pts.push(...o, ...e)
        // arrow head
        const back = e.map((x, i) => x - u[i] * marker * 0.8)
        pts.push(...e, ...back.map((x, i) => x + b1[i] * marker * 0.4), ...e, ...back.map((x, i) => x - b1[i] * marker * 0.4))
      }
      g.add(lines(pts, yellow))
    } else if (gz.type === 'spot') {
      const L = Math.min(gz.range ?? Infinity, Math.max(d * 1.4, reach * 0.4))
      const outer = Math.min(gz.outerAngle ?? 0.8, 1.5)
      const inner = Math.min(gz.innerAngle ?? 0, outer)
      const c = u.map((x) => x * L)
      const pts: number[] = []
      const R = L * Math.tan(outer)
      circle(pts, c, b1, b2, R, 32)
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        pts.push(0, 0, 0, ...c.map((x, k) => x + R * (Math.cos(a) * b1[k] + Math.sin(a) * b2[k])))
      }
      g.add(lines(pts, yellow))
      if (inner > 1e-3) {
        const p2: number[] = []
        circle(p2, c, b1, b2, L * Math.tan(inner), 32)
        g.add(lines(p2, lineMat(0xfacc15, 0.45)))
      }
    } else {
      // Point light: a star, and rings at its attenuation range (when it fits the scene).
      const r = marker
      g.add(lines([-r, 0, 0, r, 0, 0, 0, -r, 0, 0, r, 0, 0, 0, -r, 0, 0, r], yellow))
      if (gz.range && gz.range > 0) {
        const R = Math.min(gz.range, reach)
        const pts: number[] = []
        circle(pts, [0, 0, 0], [1, 0, 0], [0, 1, 0], R, 48)
        circle(pts, [0, 0, 0], [1, 0, 0], [0, 0, 1], R, 48)
        circle(pts, [0, 0, 0], [0, 1, 0], [0, 0, 1], R, 48)
        g.add(lines(pts, lineMat(0xfacc15, 0.22)))
      }
    }
    return g
  }

  const sensor = (gz: Gizmo, marker: number): THREE.Object3D => {
    const g = new THREE.Group()
    const color = SENSOR_COLORS[gz.type] ?? 0xf59e0b
    const m = marker
    const lm = lineMat(color)
    switch (gz.type) {
      case 'imu':
        g.add(lines([0, 0, 0, m * 1.4, 0, 0], lineMat(0xef4444)), lines([0, 0, 0, 0, m * 1.4, 0], lineMat(0x22c55e)), lines([0, 0, 0, 0, 0, m * 1.4], lineMat(0x3b82f6)))
        g.add(new THREE.Mesh(keep(new THREE.BoxGeometry(m * 0.5, m * 0.5, m * 0.3)), meshMat(color)))
        break
      case 'gps':
      case 'navsat': {
        g.add(lines([0, 0, 0, 0, 0, m * 1.6], lm))
        const s = new THREE.Mesh(keep(new THREE.SphereGeometry(m * 0.35, 12, 8)), meshMat(color))
        s.position.z = m * 1.8
        g.add(s)
        break
      }
      case 'altimeter':
        g.add(lines([0, 0, -m, 0, 0, m, 0, 0, m, m * 0.3, 0, m * 0.6, 0, 0, m, -m * 0.3, 0, m * 0.6, 0, 0, -m, m * 0.3, 0, -m * 0.6, 0, 0, -m, -m * 0.3, 0, -m * 0.6], lm))
        break
      case 'magnetometer':
        g.add(lines([0, 0, 0, m * 1.2, 0, 0, m * 1.2, 0, 0, m * 0.8, m * 0.25, 0, m * 1.2, 0, 0, m * 0.8, -m * 0.25, 0], lineMat(0xe11d48)), lines([0, 0, 0, -m * 1.2, 0, 0], lineMat(0x3b82f6)))
        break
      case 'force_torque': {
        const pts: number[] = []
        circle(pts, [0, 0, 0], [1, 0, 0], [0, 1, 0], m * 0.9, 20, 0, Math.PI * 1.6)
        pts.push(0, 0, -m * 0.6, 0, 0, m * 1.4)
        g.add(lines(pts, lm))
        break
      }
      case 'contact': {
        const s = m * 0.9
        g.add(lines([-s, -s, 0, s, -s, 0, s, -s, 0, s, s, 0, s, s, 0, -s, s, 0, -s, s, 0, -s, -s, 0, -s, -s, 0, s, s, 0, s, -s, 0, -s, s, 0], lm))
        break
      }
      default: {
        const mesh = new THREE.Mesh(keep(new THREE.SphereGeometry(m * 0.45, 4, 2)), meshMat(color))
        g.add(mesh)
      }
    }
    return g
  }

  const frame = (marker: number): THREE.Object3D => {
    const s = marker * 1.4
    const g = new THREE.Group()
    g.add(lines([0, 0, 0, s, 0, 0], lineMat(0xef4444)), lines([0, 0, 0, 0, s, 0], lineMat(0x22c55e)), lines([0, 0, 0, 0, 0, s], lineMat(0x3b82f6)))
    return g
  }

  return {
    build(list, { d, marker, reach }) {
      const sensors = new THREE.Group()
      const lights = new THREE.Group()
      const frames = new THREE.Group()
      for (const grp of [sensors, lights, frames]) grp.userData.gizmos = true
      const byId = new Map<string, THREE.Object3D>()
      for (const gz of list) {
        const g = new THREE.Group()
        g.name = gz.name
        g.position.set(...gz.origin.xyz)
        g.rotation.set(gz.origin.rpy[0], gz.origin.rpy[1], gz.origin.rpy[2], 'ZYX')
        const body =
          gz.kind === 'camera'
            ? camera(gz, d, reach)
            : gz.kind === 'lidar'
              ? lidar(gz, d, reach)
              : gz.kind === 'sonar'
                ? sonar(gz, d, reach)
                : gz.kind === 'light'
                  ? light(gz, d, marker, reach)
                  : gz.kind === 'frame'
                    ? frame(marker)
                    : sensor(gz, marker)
        g.add(body)
        g.userData.gizmo = gz
        if (gz.id) byId.set(gz.id, g)
        ;(gz.kind === 'light' ? lights : gz.kind === 'frame' ? frames : sensors).add(g)
      }
      frames.visible = false
      return { sensors, lights, frames, byId }
    },
    dispose() {
      for (const g of geos) g.dispose()
      for (const m of mats.values()) m.dispose()
    }
  }
}
