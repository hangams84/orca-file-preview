/** The 3D pane of the 2×2 layout: the three current slices placed in patient space (three.js, orbit with
 *  the mouse or a finger), or a maximum intensity projection (MIP) ray cast on the CPU (kernels.ts, the Rust
 *  core when loaded) that turns with a drag. */
import * as THREE from '../../../vendor/three.js'
import { h } from '../../core/ui.ts'
import { LAYOUT, type Orientation, type PlaneGeometry, type PlaneName } from './geometry.ts'
import { downsampleMax, mipRender, renderSlice, type Mapping } from './kernels.ts'
import type { Volume, VoxelArray } from './volume.ts'

type Tr = (ko: string, en: string) => string

export interface View3dOptions {
  vol: Volume
  orientation: Orientation
  geos: Record<PlaneName, PlaneGeometry>
  tr: Tr
  /** the 2-D panes' native slice canvases and slice numbers */
  slices(): { plane: PlaneName; canvas: HTMLCanvasElement; s: number }[]
  mipVolume(): { data: Float32Array; dims: [number, number, number]; factor: [number, number, number] } | null
  setMipVolume(v: { data: Float32Array; dims: [number, number, number]; factor: [number, number, number] }): void
  data(): VoxelArray
  mapping(): Mapping
}

/** Most voxels per axis of the volume the MIP casts through, and most output pixels per side. */
const MIP_CAP = 160
const MIP_PIXELS = 256

/** three.js's Texture (exported by vendor/three.js; its typings list it as a type only). */
const TextureClass = (THREE as unknown as { Texture: new () => TextureLike }).Texture
interface TextureLike {
  image: unknown
  needsUpdate: boolean
  colorSpace: string
  dispose(): void
}

export function create3d(pane: HTMLElement, opt: View3dOptions): { update(): void; resize(): void; reset(): void; dispose(): void } {
  const { vol, orientation: o, tr } = opt
  const ac = new AbortController()
  // extent along world x (L), y (P), z (S) in mm
  const E = [0, 1, 2].map((w) => vol.dims[o.axisOf[w]] * vol.spacing[o.axisOf[w]])
  const diag = Math.hypot(E[0], E[1], E[2]) || 1
  let mode: 'slices' | 'mip' = 'slices'
  const modeBox = h('div', 'med-3dmode')
  const bSlices = h('button', undefined, tr('단면', 'Slices'))
  const bMip = h('button', undefined, 'MIP')
  bSlices.type = bMip.type = 'button'
  bSlices.title = tr('세 단면을 3D로 (드래그로 회전)', 'The three slices in 3D (drag to orbit)')
  bMip.title = tr('최대 강도 투영 (드래그로 회전)', 'Maximum intensity projection (drag to rotate)')
  bMip.dataset.medMip = '1'
  modeBox.append(bSlices, bMip)
  const hint = h('div', 'med-hint')
  hint.hidden = true

  // ---- slices (three.js)
  let renderer: InstanceType<typeof THREE.WebGLRenderer> | null = null
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, 1, diag / 100, diag * 20)
  camera.up.set(0, 0, 1)
  let controls: InstanceType<typeof THREE.OrbitControls> | null = null
  const quads: Record<string, { mesh: InstanceType<typeof THREE.Mesh>; tex: TextureLike; geo: InstanceType<typeof THREE.BufferGeometry> }> = {}
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(window.devicePixelRatio || 1)
    renderer.setClearColor(0x000000, 1)
    renderer.domElement.className = 'med-cv'
    renderer.domElement.style.cursor = 'grab'
    pane.append(renderer.domElement)
    controls = new THREE.OrbitControls(camera, renderer.domElement)
    controls.addEventListener('change', () => draw())
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(E[0], E[1], E[2])), new THREE.LineBasicMaterial({ color: 0x888888 }))
    scene.add(box)
    for (const p of ['axial', 'coronal', 'sagittal'] as PlaneName[]) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3))
      // flipY: v = 1 is the image's top row
      geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2))
      geo.setIndex([0, 1, 2, 0, 2, 3])
      const tex = new TextureClass()
      tex.colorSpace = THREE.SRGBColorSpace
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex as unknown as THREE.Texture, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }))
      scene.add(mesh)
      quads[p] = { mesh, tex, geo }
    }
  } catch {
    renderer = null
    mode = 'mip'
  }

  // ---- MIP (2-D canvas)
  const mipCanvas = h('canvas', 'med-cv')
  mipCanvas.style.cursor = 'grab'
  const mipSrc = document.createElement('canvas')
  let yaw = 0.5
  let pitch = 0.25
  pane.append(mipCanvas, hint, modeBox)

  const setMode = (m: 'slices' | 'mip') => {
    if (m === 'slices' && !renderer) {
      hint.hidden = false
      hint.textContent = tr('WebGL을 쓸 수 없어 3D 단면을 표시할 수 없습니다.', 'WebGL is not available: the 3D slices cannot be shown.')
      m = 'mip'
    }
    mode = m
    bSlices.setAttribute('aria-pressed', String(m === 'slices'))
    bMip.setAttribute('aria-pressed', String(m === 'mip'))
    if (renderer) renderer.domElement.hidden = m !== 'slices'
    mipCanvas.hidden = m !== 'mip'
    pane.dataset.mode = m
    update()
  }
  bSlices.addEventListener('click', () => setMode('slices'), { signal: ac.signal })
  bMip.addEventListener('click', () => setMode('mip'), { signal: ac.signal })

  let drag: { x: number; y: number; yaw: number; pitch: number } | null = null
  mipCanvas.addEventListener(
    'pointerdown',
    (e) => {
      drag = { x: e.clientX, y: e.clientY, yaw, pitch }
      mipCanvas.setPointerCapture(e.pointerId)
    },
    { signal: ac.signal }
  )
  mipCanvas.addEventListener(
    'pointermove',
    (e) => {
      if (!drag) return
      yaw = drag.yaw + (e.clientX - drag.x) * 0.01
      pitch = Math.max(-1.5, Math.min(1.5, drag.pitch + (e.clientY - drag.y) * 0.01))
      scheduleMip()
    },
    { signal: ac.signal }
  )
  mipCanvas.addEventListener('pointerup', () => (drag = null), { signal: ac.signal })
  mipCanvas.addEventListener('pointercancel', () => (drag = null), { signal: ac.signal })

  function placeQuads(): void {
    for (const sl of opt.slices()) {
      const q = quads[sl.plane]
      if (!q) continue
      const g = opt.geos[sl.plane]
      const L = LAYOUT[sl.plane]
      const wu = L.u[0]
      const wv = L.v[0]
      const ws = L.s
      // position of the slice along its normal (voxel centre)
      // slice numbers grow towards +x/+y/+z
      const along = (sl.s + 0.5) * vol.spacing[g.as] - E[ws] / 2
      const u0 = -E[wu] / 2
      const u1 = E[wu] / 2
      const v0 = L.v[1] > 0 ? -E[wv] / 2 : E[wv] / 2
      const v1 = -v0
      const corner = (u: number, v: number) => {
        const p = [0, 0, 0]
        p[wu] = u
        p[wv] = v
        p[ws] = along
        return p
      }
      // top-left, top-right, bottom-right, bottom-left of the image
      const pts = [corner(u0, v0), corner(u1, v0), corner(u1, v1), corner(u0, v1)]
      const pos = q.geo.getAttribute('position') as InstanceType<typeof THREE.BufferAttribute>
      pts.forEach((p, i) => pos.setXYZ(i, p[0], p[1], p[2]))
      pos.needsUpdate = true
      q.geo.computeBoundingSphere()
      q.tex.image = sl.canvas
      q.tex.needsUpdate = true
    }
  }

  function draw(): void {
    if (!renderer || mode !== 'slices') return
    renderer.render(scene, camera)
  }

  function resetCamera(): void {
    camera.position.set(-diag * 0.9, -diag * 1.6, diag * 0.8)
    camera.lookAt(0, 0, 0)
    controls?.target.set(0, 0, 0)
    controls?.update()
    yaw = 0.5
    pitch = 0.25
  }
  resetCamera()

  // ---- MIP rendering
  let mipPending = false
  function scheduleMip(): void {
    if (mipPending) return
    mipPending = true
    setTimeout(() => {
      mipPending = false
      if (!ac.signal.aborted) renderMip()
    }, 0)
  }
  function renderMip(): void {
    if (mode !== 'mip') return
    let mv = opt.mipVolume()
    if (!mv) {
      const d = downsampleMax(opt.data(), vol.components, vol.dims, vol.components === 3 ? 1 : vol.slope, vol.components === 3 ? 0 : vol.intercept, MIP_CAP)
      opt.setMipVolume(d)
      mv = d
    }
    const r = pane.getBoundingClientRect()
    const aspect = r.width / Math.max(1, r.height)
    const W = Math.max(16, Math.round(aspect >= 1 ? MIP_PIXELS : MIP_PIXELS * aspect))
    const H = Math.max(16, Math.round(aspect >= 1 ? MIP_PIXELS / aspect : MIP_PIXELS))
    // view axes in world (x L, y P, z S): screen right, screen down, into the screen (a frontal view, turned)
    const rot = (v: number[]) => {
      // pitch about the screen's x axis, then yaw about S
      const cp = Math.cos(pitch)
      const sp = Math.sin(pitch)
      const y1 = v[1] * cp - v[2] * sp
      const z1 = v[1] * sp + v[2] * cp
      const cy = Math.cos(yaw)
      const sy = Math.sin(yaw)
      return [v[0] * cy - y1 * sy, v[0] * sy + y1 * cy, z1]
    }
    const ex = rot([1, 0, 0])
    const ey = rot([0, 0, -1])
    const ez = rot([0, 1, 0])
    const mmPerPx = (diag * 1.02) / Math.min(W, H)
    const step = Math.min(...[0, 1, 2].map((a) => vol.spacing[a] * mv!.factor[a]))
    // world mm → downsampled voxel units
    const toVox = (v: number[], s: number) => {
      const out = [0, 0, 0]
      for (let w = 0; w < 3; w++) {
        const a = o.axisOf[w]
        out[a] = (o.sign[w] * v[w] * s) / (vol.spacing[a] * mv!.factor[a])
      }
      return out
    }
    const m = [...toVox(ex, mmPerPx), ...toVox(ey, mmPerPx), ...toVox(ez, step)]
    // the centre of the full volume in downsampled voxel units
    const c = [0, 1, 2].map((a) => (vol.dims[a] - 1) / 2 / mv!.factor[a])
    const out = mipRender(mv.data, mv.dims, m, c, W, H)
    mipSrc.width = W
    mipSrc.height = H
    const img = new ImageData(W, H)
    const map = opt.mapping()
    renderSlice(out, 1, 0, 1, W, W, H, vol.components === 3 ? { ...map, slope: 1, intercept: 0, lo: 0, hi: 255 } : { ...map, slope: 1, intercept: 0 }, new Uint32Array(img.data.buffer))
    mipSrc.getContext('2d')!.putImageData(img, 0, 0)
    const g = mipCanvas.getContext('2d')!
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#000'
    g.fillRect(0, 0, mipCanvas.width, mipCanvas.height)
    const s = Math.min(mipCanvas.width / W, mipCanvas.height / H)
    g.imageSmoothingEnabled = true
    g.drawImage(mipSrc, (mipCanvas.width - W * s) / 2, (mipCanvas.height - H * s) / 2, W * s, H * s)
    pane.dataset.mipYaw = yaw.toFixed(3)
  }

  function update(): void {
    if (mode === 'slices') {
      placeQuads()
      draw()
    } else scheduleMip()
  }

  function resize(): void {
    const r = pane.getBoundingClientRect()
    const w = Math.max(1, Math.round(r.width))
    const hh = Math.max(1, Math.round(r.height))
    if (renderer) {
      renderer.setSize(w, hh, false)
      camera.aspect = w / hh
      camera.updateProjectionMatrix()
    }
    const dpr = window.devicePixelRatio || 1
    mipCanvas.width = Math.round(w * dpr)
    mipCanvas.height = Math.round(hh * dpr)
    update()
  }

  setMode(mode)
  return {
    update,
    resize,
    reset: () => {
      resetCamera()
      update()
    },
    dispose: () => {
      ac.abort()
      controls?.dispose()
      for (const q of Object.values(quads)) {
        q.geo.dispose()
        q.tex.dispose()
        ;(q.mesh.material as InstanceType<typeof THREE.MeshBasicMaterial>).dispose()
      }
      renderer?.dispose()
      renderer?.forceContextLoss?.()
    }
  }
}
