/** sensor_msgs/PointCloud2 in 3D (three.js, orbit with the mouse): x, y, z of every point (at most
 *  300,000, evenly chosen), coloured by the rgb/rgba field when present, else by intensity, else by
 *  height (turbo colour map). ROS is z-up; the view turns it to three.js y-up. Without WebGL the cloud is
 *  drawn from above on a 2D canvas. */
import * as THREE from '../../../../vendor/three.js'
import { core } from '../../../core/fpcore.ts'
import { isRaw } from '../decode.ts'
import type { Msg } from '../deserialize.ts'
import { el, FitCanvas, fmtNum, Follower, rgbOf } from './common.ts'
import { turbo } from './image.ts'
import type { PanelEnv, PanelImpl } from './panels.ts'

const MAX_POINTS = 300_000

interface CloudData {
  n: number
  pos: Float32Array
  col: Float32Array
  colorBy: string
  bounds: [number, number, number, number, number, number]
}

const FIELD_SIZE = [0, 1, 1, 2, 2, 4, 4, 4, 8]

/** `readCloud` through the Rust kernel (fpcore.wasm) when it is loaded; null: use the TypeScript code (also
 *  for fields that do not fit in a point, whose reads would fail half way, and for non-finite intensities). */
function cloudViaCore(fields: Msg[], data: Uint8Array, width: number, height: number, step: number, row: number, little: boolean, rgbOff: number, hasInten: boolean): CloudData | null {
  const c = core()
  if (!c || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || !Number.isInteger(step) || step > 0xffffffff || !Number.isInteger(row) || row < 0) return null
  const field = (name: string): [number, number] | null => {
    const f = fields.find((x) => x.name === name)
    if (!f) return [0, 0]
    const off = Number(f.offset)
    const t = Number(f.datatype)
    if (!(t >= 1 && t <= 8) || !Number.isInteger(off) || off < 0 || off + FIELD_SIZE[t] > step) return null
    return [off, t]
  }
  const x = field('x')
  const y = field('y')
  const z = field('z')
  let inten: [number, number] | null = [0, 0]
  if (hasInten) {
    const fi = fields.find((f) => f.name === 'intensity')
    inten = field(fi && FIELD_SIZE[Number(fi.datatype)] ? 'intensity' : 'i')
  }
  if (!x || !y || !z || !inten || !Number.isInteger(rgbOff) || (rgbOff >= 0 && rgbOff + 4 > step)) return null
  try {
    const r = c.rosCloud(data, width, height, step, row, little, x, y, z, rgbOff, inten)
    if (r.fallback) return null
    const cap = r.bytes.byteLength / 24
    const b = r.bytes.buffer as ArrayBuffer
    return { n: r.n, pos: new Float32Array(b, r.bytes.byteOffset, cap * 3), col: new Float32Array(b, r.bytes.byteOffset + cap * 12, cap * 3), colorBy: rgbOff >= 0 ? 'rgb' : hasInten ? 'intensity' : 'z', bounds: r.bounds }
  } catch {
    return null // a WebAssembly failure (memory): the TypeScript code takes over
  }
}

/** Points of a PointCloud2 message. */
export function readCloud(m: Msg): CloudData {
  const fields = (m.fields as Msg[]) ?? []
  const data = m.data as Uint8Array
  const width = Number(m.width)
  const height = Number(m.height) || 1
  const step = Number(m.point_step)
  const row = Number(m.row_step) || width * step
  const little = !Number(m.is_bigendian)
  if (!(data instanceof Uint8Array) || !(step > 0)) throw new Error('point cloud data missing')
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const reader = (name: string): ((o: number) => number) | null => {
    const f = fields.find((x) => x.name === name)
    if (!f) return null
    const off = Number(f.offset)
    switch (Number(f.datatype)) {
      case 1:
        return (o) => dv.getInt8(o + off)
      case 2:
        return (o) => dv.getUint8(o + off)
      case 3:
        return (o) => dv.getInt16(o + off, little)
      case 4:
        return (o) => dv.getUint16(o + off, little)
      case 5:
        return (o) => dv.getInt32(o + off, little)
      case 6:
        return (o) => dv.getUint32(o + off, little)
      case 7:
        return (o) => dv.getFloat32(o + off, little)
      case 8:
        return (o) => dv.getFloat64(o + off, little)
    }
    return null
  }
  const rx = reader('x')
  const ry = reader('y')
  const rz = reader('z')
  if (!rx || !ry || !rz) throw new Error('the cloud has no x, y, z fields')
  const rgbF = fields.find((x) => x.name === 'rgb' || x.name === 'rgba')
  const rgbOff = rgbF ? Number(rgbF.offset) : -1
  const inten = reader('intensity') ?? reader('i')
  const fast = cloudViaCore(fields, data, width, height, step, row, little, rgbOff, !!inten)
  if (fast) return fast
  const total = width * height
  const stride = Math.max(1, Math.ceil(total / MAX_POINTS))
  const cap = Math.ceil(total / stride)
  const pos = new Float32Array(cap * 3)
  const col = new Float32Array(cap * 3)
  const scal = new Float32Array(cap)
  let n = 0
  const b: [number, number, number, number, number, number] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let k = 0; k < total; k += stride) {
    const o = Math.floor(k / width) * row + (k % width) * step
    if (o + step > data.length) break
    const x = rx(o)
    const y = ry(o)
    const z = rz(o)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    pos[n * 3] = x
    pos[n * 3 + 1] = y
    pos[n * 3 + 2] = z
    if (x < b[0]) b[0] = x
    if (y < b[1]) b[1] = y
    if (z < b[2]) b[2] = z
    if (x > b[3]) b[3] = x
    if (y > b[4]) b[4] = y
    if (z > b[5]) b[5] = z
    if (rgbOff >= 0) {
      // packed as 0x00RRGGBB in a float32 / uint32, little-endian bytes b, g, r
      col[n * 3] = data[o + rgbOff + (little ? 2 : 1)] / 255
      col[n * 3 + 1] = data[o + rgbOff + (little ? 1 : 2)] / 255
      col[n * 3 + 2] = data[o + rgbOff + (little ? 0 : 3)] / 255
    } else scal[n] = inten ? inten(o) : z
    n++
  }
  let colorBy = 'rgb'
  if (rgbOff < 0) {
    colorBy = inten ? 'intensity' : 'z'
    let lo = Infinity
    let hi = -Infinity
    for (let k = 0; k < n; k++) {
      if (scal[k] < lo) lo = scal[k]
      if (scal[k] > hi) hi = scal[k]
    }
    const span = hi - lo || 1
    for (let k = 0; k < n; k++) {
      const [r, g, bl] = turbo((scal[k] - lo) / span)
      col[k * 3] = r / 255
      col[k * 3 + 1] = g / 255
      col[k * 3 + 2] = bl / 255
    }
  }
  return { n, pos, col, colorBy, bounds: b }
}

export function cloudPanel(env: PanelEnv): PanelImpl {
  const { ctx, body, foot } = env
  const { tr } = ctx
  const empty = el('div', 'ros-empty', tr('이 시각 이전의 점군이 없습니다', 'No point cloud at or before this time'))
  let renderer: THREE.WebGLRenderer | null = null
  let flat: FitCanvas | null = null
  let last: CloudData | null = null
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 10000)
  const root = new THREE.Group()
  root.rotation.x = -Math.PI / 2 // ROS z-up → three.js y-up
  scene.add(root)
  const geom = new THREE.BufferGeometry()
  const mat = new THREE.PointsMaterial({ size: 3, vertexColors: true, sizeAttenuation: false })
  const points = new THREE.Points(geom, mat)
  root.add(points)
  const axes = new THREE.AxesHelper(1)
  root.add(axes)
  let controls: InstanceType<typeof THREE.OrbitControls> | null = null
  let fitted = false
  let raf = 0
  const render = () => {
    raf = 0
    if (!renderer) return
    const r = body.getBoundingClientRect()
    const w = Math.max(1, Math.floor(r.width))
    const h = Math.max(1, Math.floor(r.height))
    const c = renderer.domElement
    if (c.width !== Math.round(w * renderer.getPixelRatio()) || c.height !== Math.round(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const [r0, g0, b0] = rgbOf(getComputedStyle(document.body).backgroundColor)
    renderer.setClearColor(new THREE.Color().setRGB(r0 / 255, g0 / 255, b0 / 255, THREE.SRGBColorSpace), 1)
    renderer.render(scene, camera)
  }
  const schedule = () => {
    if (raf) return
    // a timer as well as a frame: hidden windows get no animation frames
    raf = window.setTimeout(render, 16)
  }
  try {
    const canvas = el('canvas')
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    body.append(canvas)
    controls = new THREE.OrbitControls(camera, canvas)
    controls.addEventListener('change', schedule)
    body.dataset.renderer = 'webgl'
  } catch {
    renderer = null
    body.dataset.renderer = '2d'
    flat = new FitCanvas(body, (g, w, h) => {
      if (!last) return
      const [x0, y0, , x1, y1] = last.bounds
      const s = (Math.min(w, h) - 20) / Math.max(x1 - x0, y1 - y0, 1e-6)
      for (let k = 0; k < last.n; k++) {
        g.fillStyle = `rgb(${last.col[k * 3] * 255},${last.col[k * 3 + 1] * 255},${last.col[k * 3 + 2] * 255})`
        g.fillRect(w / 2 + (last.pos[k * 3] - (x0 + x1) / 2) * s, h / 2 - (last.pos[k * 3 + 1] - (y0 + y1) / 2) * s, 2, 2)
      }
    })
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
  ro?.observe(body)
  body.append(empty)

  const show = (c: CloudData) => {
    last = c
    geom.setAttribute('position', new THREE.BufferAttribute(c.pos.subarray(0, c.n * 3), 3))
    // vertex colours are linear in three.js: convert from sRGB
    const lin = new Float32Array(c.n * 3)
    for (let k = 0; k < lin.length; k++) {
      const v = c.col[k]
      lin[k] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
    }
    geom.setAttribute('color', new THREE.BufferAttribute(lin, 3))
    geom.computeBoundingSphere()
    if (!fitted && c.n) {
      fitted = true
      const [x0, y0, z0, x1, y1, z1] = c.bounds
      const size = Math.max(x1 - x0, y1 - y0, z1 - z0, 0.1)
      axes.scale.setScalar(size * 0.15)
      // centre in ROS coordinates → three.js (x, z, −y)
      const cx = (x0 + x1) / 2
      const cy = (y0 + y1) / 2
      const cz = (z0 + z1) / 2
      const target = new THREE.Vector3(cx, cz, -cy)
      camera.position.set(cx - size * 0.9, cz + size * 0.8, -cy + size * 0.9)
      camera.near = size / 1000
      camera.far = size * 100
      camera.updateProjectionMatrix()
      controls?.target.copy(target)
      controls?.update()
      if (!controls) camera.lookAt(target)
    }
    if (renderer) schedule()
    else flat?.paint()
  }
  const follower = new Follower(
    ctx,
    env.topic,
    (m, i) => {
      if (!m) {
        empty.hidden = false
        geom.deleteAttribute('position')
        geom.deleteAttribute('color')
        last = null
        if (renderer) schedule()
        else flat?.paint()
        body.dataset.index = '-1'
        return
      }
      if (isRaw(m)) throw new Error(tr('메시지 정의가 없습니다', 'no message definition'))
      const c = readCloud(m)
      empty.hidden = true
      show(c)
      const total = Number(m.width) * (Number(m.height) || 1)
      foot.textContent = `#${i + 1}/${env.topic.count} · ${c.n.toLocaleString()}${c.n < total ? ` / ${total.toLocaleString()}` : ''} ${tr('점', 'points')} · ${tr('색', 'colour')}: ${c.colorBy} · ${fmtNum(c.bounds[3] - c.bounds[0])} × ${fmtNum(c.bounds[4] - c.bounds[1])} × ${fmtNum(c.bounds[5] - c.bounds[2])} m`
      body.dataset.index = String(i)
      body.dataset.points = String(c.n)
    },
    (e) => {
      empty.textContent = String((e as Error)?.message ?? e)
      empty.hidden = false
    }
  )
  return {
    update: (t) => follower.update(t),
    theme: () => (renderer ? schedule() : flat?.paint()),
    dispose: () => {
      if (raf) clearTimeout(raf)
      ro?.disconnect()
      controls?.dispose()
      geom.dispose()
      mat.dispose()
      renderer?.dispose()
      flat?.dispose()
    }
  }
}
