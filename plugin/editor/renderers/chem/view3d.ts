/** The chemistry 3D view (three.js, WebGL): ball-and-stick, sticks, spacefill (van der Waals radii), wire,
 *  and a cartoon for proteins and nucleic acids; atoms and bond halves are instanced meshes, so 100k-atom
 *  structures stay interactive. Orbit, zoom and pan with mouse or touch; draws only when something
 *  changes. Picking is a ray–sphere test over the shown atoms (no per-triangle raycast): hover shows a
 *  tooltip, a click selects an atom, measure mode shows the distance between two picked atoms. */
import * as THREE from '../../../vendor/three.js'
import { PreviewError, type PreviewContext } from '../../core/types.ts'
import { h } from '../../core/ui.ts'
import { element } from './elements.ts'
import { type ColorScheme } from './colors.ts'
import { buildTube, traceOf } from './cartoon.ts'
import { type Atom, type Molecule, isPolymer, isWater } from './model.ts'

export type Style = 'ballstick' | 'sticks' | 'spacefill' | 'wire' | 'cartoon'

export interface Settings {
  style: Style
  scheme: ColorScheme
  water: boolean
  hydrogens: boolean
  labels: boolean
}

export interface View3D {
  stage: HTMLElement
  canvas: HTMLCanvasElement
  /** Shows a molecule; `colors` are sRGB per atom. */
  show(mol: Molecule, ss: Uint8Array, colors: Float32Array, settings: Settings, keepCamera: boolean): void
  setMeasure(on: boolean): void
  fit(): void
  redraw(): void
  /** Projects an atom to canvas pixels (harness and tests). */
  project(atom: number): [number, number] | null
  dispose(): void
}

export const VIEW3D_CSS = `
.chem-stage { position: absolute; inset: 0; overflow: hidden; }
.chem-stage > canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; cursor: grab; }
.chem-stage > canvas:active { cursor: grabbing; }
.chem-stage.measuring > canvas { cursor: crosshair; }
.chem-tip { position: absolute; z-index: 4; pointer-events: none; padding: 2px 6px; border-radius: 4px; font-size: 12px; white-space: nowrap;
  background: var(--orca-popover, #222); color: var(--orca-popover-foreground, #fff); border: 1px solid var(--orca-border, #444); box-shadow: 0 1px 4px rgba(0,0,0,.3); }
.chem-tip[hidden], .chem-pick[hidden] { display: none; }
.chem-pick { position: absolute; left: 8px; bottom: 8px; z-index: 3; max-width: min(360px, calc(100% - 16px)); box-sizing: border-box; padding: 6px 8px;
  border-radius: var(--orca-radius, 6px); font-size: 12px; line-height: 1.45; background: color-mix(in srgb, var(--orca-card, #fff) 92%, transparent);
  color: var(--orca-foreground, #111); border: 1px solid var(--orca-border, #ddd); }
.chem-pick table { border-collapse: collapse; }
.chem-pick td { padding: 0 6px 0 0; vertical-align: top; }
.chem-pick td:first-child { color: var(--orca-muted-foreground, #666); }
.chem-pick .chem-dist { font-weight: 600; }
.chem-labels { position: absolute; inset: 0; pointer-events: none; overflow: hidden; z-index: 2; }
.chem-labels span { position: absolute; transform: translate(-50%, -50%); font: 11px/1 ui-monospace, Consolas, monospace; padding: 1px 2px; border-radius: 3px;
  color: var(--orca-foreground, #111); background: color-mix(in srgb, var(--orca-background, #fff) 70%, transparent); white-space: nowrap; }
.chem-labels .chem-dlabel { font-weight: 600; color: #000; background: #ffd84a; }
.chem-legend { position: absolute; right: 8px; top: 8px; z-index: 2; max-width: 46%; max-height: calc(100% - 60px); overflow: auto; box-sizing: border-box;
  padding: 4px 8px; border-radius: var(--orca-radius, 6px); font-size: 11px; line-height: 1.5;
  background: color-mix(in srgb, var(--orca-card, #fff) 88%, transparent); color: var(--orca-foreground, #111); border: 1px solid var(--orca-border, #ddd); }
.chem-legend .row { display: flex; align-items: center; gap: 5px; white-space: nowrap; }
.chem-legend .sw { width: 10px; height: 10px; border-radius: 50%; border: 1px solid rgba(127,127,127,.5); flex: none; }
.chem-legend .ramp { height: 8px; width: 120px; border-radius: 3px; margin: 2px 0; }
.chem-legend .ends { display: flex; justify-content: space-between; gap: 8px; font-variant-numeric: tabular-nums; color: var(--orca-muted-foreground, #666); }
@media (max-width: 600px) { .chem-legend { display: none; } }
`

interface Pickable {
  atoms: Int32Array
  pos: Float32Array
  rad: Float32Array
}

function webglRenderer(tr: PreviewContext['tr']): THREE.WebGLRenderer {
  const fail = () =>
    new PreviewError(
      'webgl',
      tr('이 환경에서는 WebGL을 사용할 수 없어 3D 보기를 표시할 수 없습니다. 2D·표·정보 보기는 사용할 수 있습니다.', 'WebGL is not available here, so the 3D view cannot be shown. The 2D, table and info views still work.')
    )
  const probe = document.createElement('canvas')
  if (!probe.getContext('webgl2') && !probe.getContext('webgl')) throw fail()
  try {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    r.outputColorSpace = THREE.SRGBColorSpace
    return r
  } catch {
    throw fail()
  }
}

export function createView3D(
  ctx: PreviewContext,
  host: HTMLElement,
  hooks: { onPick(atom: number | null, mol: Molecule): void; describe(a: Atom): string; info(a: Atom, mol: Molecule): [string, string][] }
): View3D {
  const { tr, signal } = ctx
  const renderer = webglRenderer(tr)
  const stage = h('div', 'chem-stage')
  const canvas = renderer.domElement
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', tr('분자 3D 보기', '3D molecule view'))
  const labelsLayer = h('div', 'chem-labels')
  const tip = h('div', 'chem-tip')
  tip.hidden = true
  const pickBox = h('div', 'chem-pick')
  pickBox.hidden = true
  stage.append(canvas, labelsLayer, tip, pickBox)
  host.append(stage)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000)
  scene.add(camera)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x50525a, 1.35))
  scene.add(new THREE.AmbientLight(0xffffff, 0.25))
  const head = new THREE.DirectionalLight(0xffffff, 1.7)
  head.position.set(0.35, 0.55, 1)
  camera.add(head)
  const content = new THREE.Group()
  scene.add(content)
  const overlay = new THREE.Group()
  scene.add(overlay)

  const controls = new THREE.OrbitControls(camera, canvas)
  controls.enableDamping = false
  controls.screenSpacePanning = true
  controls.zoomToCursor = true

  let mol: Molecule | null = null
  let settings: Settings | null = null
  let pickable: Pickable = { atoms: new Int32Array(0), pos: new Float32Array(0), rad: new Float32Array(0) }
  let labelAtoms: number[] = []
  let selected: number | null = null
  let measuring = false
  let picks: number[] = []
  let centre = new THREE.Vector3()
  let radius = 10
  let fitted = false
  let userMoved = false

  const background = () => {
    const css = getComputedStyle(document.body).backgroundColor
    const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(css)
    const c = new THREE.Color()
    if (m) c.setRGB(+m[1] / 255, +m[2] / 255, +m[3] / 255, THREE.SRGBColorSpace)
    else c.set(ctx.theme() === 'light' ? '#ffffff' : '#141414')
    return c
  }
  scene.background = background()
  ctx.onTheme(() => {
    scene.background = background()
    redraw()
  })

  // ---- drawing on demand
  let frame = 0
  let fallback = 0
  let disposed = false
  const draw = () => {
    if (disposed) return
    cancelAnimationFrame(frame)
    clearTimeout(fallback)
    frame = 0
    fallback = 0
    renderer.render(scene, camera)
    placeLabels()
  }
  const redraw = () => {
    if (frame || fallback || disposed) return
    frame = requestAnimationFrame(draw)
    fallback = window.setTimeout(draw, 120)
  }
  controls.addEventListener('change', redraw)
  controls.addEventListener('start', () => (userMoved = true))

  let width = 0
  let height = 0
  const resize = () => {
    const r = stage.getBoundingClientRect()
    const w = Math.max(1, Math.round(r.width) || 300)
    const hh = Math.max(1, Math.round(r.height) || 300)
    const pr = Math.min(window.devicePixelRatio || 1, pickable.atoms.length > 50000 ? 1.5 : 2)
    if (w === width && hh === height && pr === renderer.getPixelRatio()) return false
    width = w
    height = hh
    renderer.setPixelRatio(pr)
    renderer.setSize(w, hh, false)
    camera.aspect = w / hh
    camera.updateProjectionMatrix()
    return true
  }
  const ro = new ResizeObserver(() => {
    if (!resize()) return
    if (!userMoved) fit()
    draw()
  })
  ro.observe(stage)

  const fit = () => {
    const fov = THREE.MathUtils.degToRad(camera.fov) / 2
    const aspect = Math.max(0.2, camera.aspect)
    const dist = (radius / Math.sin(Math.min(fov, Math.atan(Math.tan(fov) * aspect)))) * 1.02
    const dir = new THREE.Vector3(0, 0, 1)
    camera.position.copy(centre).addScaledVector(dir, dist)
    camera.near = Math.max(0.01, dist / 200)
    camera.far = dist * 20 + radius * 4
    camera.up.set(0, 1, 0)
    camera.lookAt(centre)
    camera.updateProjectionMatrix()
    controls.target.copy(centre)
    controls.minDistance = radius * 0.05
    controls.maxDistance = dist * 15
    controls.update()
    // for tests: what the fitted view frames
    stage.dataset.fit = `${centre.x.toFixed(2)},${centre.y.toFixed(2)},${centre.z.toFixed(2)} r=${radius.toFixed(2)} d=${camera.position.distanceTo(centre).toFixed(2)} aspect=${camera.aspect.toFixed(3)}`
  }

  // ---- building the representation
  const disposeContent = () => {
    for (const o of [...content.children]) {
      content.remove(o)
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      const mat = m.material as THREE.Material | THREE.Material[] | undefined
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) x.dispose()
      ;(o as THREE.InstancedMesh).dispose?.()
    }
  }
  const disposeOverlay = () => {
    for (const o of [...overlay.children]) {
      overlay.remove(o)
      ;(o as THREE.Mesh).geometry?.dispose()
      ;((o as THREE.Mesh).material as THREE.Material)?.dispose()
    }
  }

  const material = () => new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.05 })
  const col = new THREE.Color()

  function build(m: Molecule, ss: Uint8Array, colors: Float32Array, s: Settings): void {
    disposeContent()
    const n = m.atoms.length
    const show = new Uint8Array(n)
    const cartoon = s.style === 'cartoon'
    for (let i = 0; i < n; i++) {
      const a = m.atoms[i]
      if (!s.water && isWater(a)) continue
      if (!s.hydrogens && a.element === 'H') continue
      if (cartoon && isPolymer(a)) continue
      show[i] = 1
    }
    // atoms with a shown bond
    const bonded = new Uint8Array(n)
    const bonds = m.bonds.filter((b) => show[b.a] && show[b.b])
    for (const b of bonds) bonded[b.a] = bonded[b.b] = 1
    const count = show.reduce((p, v) => p + v, 0)
    const style = cartoon ? 'ballstick' : s.style
    const sphereDetail = count < 3000 ? [28, 18] : count < 30000 ? [14, 10] : [8, 6]
    const cylSeg = count < 3000 ? 14 : count < 30000 ? 8 : 6
    const atomR = (a: Atom, i: number) => {
      const e = element(a.element)
      if (style === 'spacefill') return e.vdw
      if (style === 'sticks') return 0.16
      if (style === 'wire') return bonded[i] ? 0 : 0.18
      return Math.max(0.16, e.vdw * 0.23)
    }
    const pickAtoms: number[] = []
    const pickRad: number[] = []
    // spheres
    const sphereIdx: number[] = []
    for (let i = 0; i < n; i++) if (show[i] && atomR(m.atoms[i], i) > 0) sphereIdx.push(i)
    if (sphereIdx.length) {
      const geo = new THREE.SphereGeometry(1, sphereDetail[0], sphereDetail[1])
      const mesh = new THREE.InstancedMesh(geo, material(), sphereIdx.length)
      const mat = new THREE.Matrix4()
      sphereIdx.forEach((i, k) => {
        const a = m.atoms[i]
        const r = atomR(a, i)
        mat.makeScale(r, r, r).setPosition(a.x, a.y, a.z)
        mesh.setMatrixAt(k, mat)
        col.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2], THREE.SRGBColorSpace)
        mesh.setColorAt(k, col)
        pickAtoms.push(i)
        pickRad.push(Math.max(r, 0.35))
      })
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.computeBoundingSphere()
      content.add(mesh)
    }
    // bonds
    if (style !== 'spacefill' && bonds.length) {
      if (style === 'wire') {
        const pos = new Float32Array(bonds.length * 12)
        const cl = new Float32Array(bonds.length * 12)
        bonds.forEach((b, k) => {
          const A = m.atoms[b.a]
          const B = m.atoms[b.b]
          const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, mz = (A.z + B.z) / 2
          pos.set([A.x, A.y, A.z, mx, my, mz, mx, my, mz, B.x, B.y, B.z], k * 12)
          for (const [o, i] of [[0, b.a], [3, b.a], [6, b.b], [9, b.b]] as const) {
            col.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2], THREE.SRGBColorSpace)
            cl[k * 12 + o] = col.r
            cl[k * 12 + o + 1] = col.g
            cl[k * 12 + o + 2] = col.b
          }
        })
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
        g.setAttribute('color', new THREE.BufferAttribute(cl, 3))
        const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }))
        content.add(lines)
        for (let i = 0; i < n; i++) if (show[i] && bonded[i]) {
          pickAtoms.push(i)
          pickRad.push(0.45)
        }
      } else {
        const multi = count <= 4000
        const baseR = style === 'sticks' ? 0.16 : 0.1
        const halves: { a: number; b: number; i: number; r: number; off: THREE.Vector3 }[] = []
        const adj: number[][] = multi ? Array.from({ length: n }, () => []) : []
        if (multi) for (const b of bonds) {
          adj[b.a].push(b.b)
          adj[b.b].push(b.a)
        }
        const P = (i: number) => new THREE.Vector3(m.atoms[i].x, m.atoms[i].y, m.atoms[i].z)
        for (const b of bonds) {
          const lines = multi ? (b.order === 2 ? 2 : b.order === 3 ? 3 : b.order === 4 ? 2 : 1) : 1
          if (lines === 1) {
            halves.push({ a: b.a, b: b.b, i: b.a, r: baseR, off: new THREE.Vector3() }, { a: b.b, b: b.a, i: b.b, r: baseR, off: new THREE.Vector3() })
            continue
          }
          // offset direction: in the plane of a neighbour
          const pa = P(b.a)
          const pb = P(b.b)
          const axis = pb.clone().sub(pa).normalize()
          const third = adj[b.a].find((x) => x !== b.b) ?? adj[b.b].find((x) => x !== b.a)
          let off = new THREE.Vector3()
          if (third !== undefined) {
            const pc = P(third)
            const nrm = new THREE.Vector3().crossVectors(axis, pc.clone().sub(pa))
            off.crossVectors(nrm, axis)
          }
          if (off.lengthSq() < 1e-8) off = new THREE.Vector3(axis.y, -axis.x, 0).lengthSq() > 1e-8 ? new THREE.Vector3(axis.y, -axis.x, 0) : new THREE.Vector3(0, axis.z, -axis.y)
          off.normalize()
          const r = baseR * (style === 'sticks' ? 0.55 : 0.75)
          const d = style === 'sticks' ? 0.13 : 0.12
          const offsets = lines === 2 ? (b.order === 4 ? [0, 1] : [-0.5, 0.5]) : [-1, 0, 1]
          offsets.forEach((k, q) => {
            const v = off.clone().multiplyScalar(k * d * (lines === 3 ? 1.25 : 1.6))
            const rr = b.order === 4 && q === 1 ? r * 0.6 : b.order === 4 ? baseR : r
            halves.push({ a: b.a, b: b.b, i: b.a, r: rr, off: v }, { a: b.b, b: b.a, i: b.b, r: rr, off: v })
          })
        }
        const geo = new THREE.CylinderGeometry(1, 1, 1, cylSeg, 1, true)
        const mesh = new THREE.InstancedMesh(geo, material(), halves.length)
        const mat = new THREE.Matrix4()
        const q = new THREE.Quaternion()
        const up = new THREE.Vector3(0, 1, 0)
        const pa = new THREE.Vector3()
        const pb = new THREE.Vector3()
        const dir = new THREE.Vector3()
        const mid = new THREE.Vector3()
        const scl = new THREE.Vector3()
        halves.forEach((hb, k) => {
          const A = m.atoms[hb.a]
          const B = m.atoms[hb.b]
          pa.set(A.x, A.y, A.z).add(hb.off)
          pb.set((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2).add(hb.off)
          dir.subVectors(pb, pa)
          const len = dir.length()
          q.setFromUnitVectors(up, len > 1e-9 ? dir.divideScalar(len) : up)
          mid.addVectors(pa, pb).multiplyScalar(0.5)
          mat.compose(mid, q, scl.set(hb.r, len, hb.r))
          mesh.setMatrixAt(k, mat)
          col.setRGB(colors[hb.i * 3], colors[hb.i * 3 + 1], colors[hb.i * 3 + 2], THREE.SRGBColorSpace)
          mesh.setColorAt(k, col)
        })
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
        mesh.computeBoundingSphere()
        content.add(mesh)
      }
    }
    // cartoon
    if (cartoon) {
      const trace = traceOf(m)
      const residues = trace.segments.reduce((p, sgm) => p + sgm.length, 0)
      const tube = buildTube(m, trace, ss, colors, residues > 6000 ? { perResidue: 3, profile: 6 } : residues > 1500 ? { perResidue: 5, profile: 8 } : { perResidue: 7, profile: 10 })
      if (tube.index.length) {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(tube.positions, 3))
        g.setAttribute('normal', new THREE.BufferAttribute(tube.normals, 3))
        const lin = new Float32Array(tube.colors.length)
        for (let i = 0; i < lin.length; i += 3) {
          col.setRGB(tube.colors[i], tube.colors[i + 1], tube.colors[i + 2], THREE.SRGBColorSpace)
          lin[i] = col.r
          lin[i + 1] = col.g
          lin[i + 2] = col.b
        }
        g.setAttribute('color', new THREE.BufferAttribute(lin, 3))
        g.setIndex(new THREE.BufferAttribute(tube.index, 1))
        const matl = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.0, vertexColors: true })
        content.add(new THREE.Mesh(g, matl))
      }
      for (const sgm of trace.segments) for (const i of sgm) {
        if (!s.hydrogens && m.atoms[i].element === 'H') continue
        pickAtoms.push(i)
        pickRad.push(1.1)
      }
    }
    pickable = { atoms: Int32Array.from(pickAtoms), pos: new Float32Array(pickAtoms.length * 3), rad: Float32Array.from(pickRad) }
    pickAtoms.forEach((i, k) => {
      const a = m.atoms[i]
      pickable.pos[k * 3] = a.x
      pickable.pos[k * 3 + 1] = a.y
      pickable.pos[k * 3 + 2] = a.z
    })
    // labels: heavy atoms of small molecules, residues of polymers
    labelAtoms = []
    if (s.labels) {
      const heavy = pickAtoms.filter((i) => m.atoms[i].element !== 'H')
      if (heavy.length <= 300) labelAtoms = heavy
      else {
        const ca = m.atoms.map((a, i) => (a.name === 'CA' && isPolymer(a) ? i : -1)).filter((i) => i >= 0)
        labelAtoms = ca.length <= 600 ? ca : []
      }
    }
    stage.dataset.shown = String(count)
    stage.dataset.style = s.style
    stage.dataset.scheme = s.scheme
  }

  function measureBounds(m: Molecule): void {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (const a of m.atoms) {
      if (!Number.isFinite(a.x + a.y + a.z)) continue
      x0 = Math.min(x0, a.x)
      y0 = Math.min(y0, a.y)
      z0 = Math.min(z0, a.z)
      x1 = Math.max(x1, a.x)
      y1 = Math.max(y1, a.y)
      z1 = Math.max(z1, a.z)
    }
    if (!(x1 >= x0)) {
      centre = new THREE.Vector3()
      radius = 5
      return
    }
    centre = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    let r2 = 0
    for (const a of m.atoms) {
      const d = (a.x - centre.x) ** 2 + (a.y - centre.y) ** 2 + (a.z - centre.z) ** 2
      if (d > r2) r2 = d
    }
    radius = Math.max(2, Math.sqrt(r2) + 1.8)
  }

  // ---- labels and overlays
  const v = new THREE.Vector3()
  const toScreen = (x: number, y: number, z: number): [number, number] | null => {
    v.set(x, y, z).project(camera)
    if (v.z > 1 || v.z < -1) return null
    return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height]
  }
  function placeLabels(): void {
    if (!mol) return
    const spans: HTMLElement[] = []
    for (const i of labelAtoms) {
      const a = mol.atoms[i]
      const p = toScreen(a.x, a.y, a.z)
      if (!p) continue
      const sp = h('span', undefined, a.name === 'CA' && isPolymer(a) ? `${a.resName}${a.resSeq}` : a.name && a.name !== a.element ? a.name : `${a.element}${i + 1}`)
      sp.style.left = `${p[0].toFixed(0)}px`
      sp.style.top = `${p[1].toFixed(0)}px`
      spans.push(sp)
    }
    if (picks.length === 2) {
      const A = mol.atoms[picks[0]]
      const B = mol.atoms[picks[1]]
      const p = toScreen((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2)
      if (p) {
        const sp = h('span', 'chem-dlabel', `${dist(A, B).toFixed(2)} Å`)
        sp.style.left = `${p[0].toFixed(0)}px`
        sp.style.top = `${p[1].toFixed(0)}px`
        spans.push(sp)
      }
    }
    labelsLayer.replaceChildren(...spans)
  }

  function updateOverlay(): void {
    disposeOverlay()
    if (!mol) return
    const marks = measuring ? picks : selected !== null ? [selected] : []
    for (const i of marks) {
      const a = mol.atoms[i]
      const k = pickable.atoms.indexOf(i)
      const r = (k >= 0 ? pickable.rad[k] : 0.5) * 1.45 + 0.15
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.38, depthWrite: false }))
      m.position.set(a.x, a.y, a.z)
      overlay.add(m)
    }
    if (picks.length === 2) {
      const A = mol.atoms[picks[0]]
      const B = mol.atoms[picks[1]]
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([A.x, A.y, A.z, B.x, B.y, B.z]), 3))
      const line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffd84a, depthTest: false }))
      line.renderOrder = 10
      overlay.add(line)
    }
  }

  function showPickBox(): void {
    if (!mol) return
    if (measuring && picks.length) {
      const rows: string[] = picks.map((i) => hooks.describe(mol!.atoms[i]))
      pickBox.replaceChildren()
      for (const r of rows) pickBox.append(h('div', undefined, r))
      if (picks.length === 2) pickBox.append(h('div', 'chem-dist', tr(`거리 ${dist(mol.atoms[picks[0]], mol.atoms[picks[1]]).toFixed(3)} Å`, `Distance ${dist(mol.atoms[picks[0]], mol.atoms[picks[1]]).toFixed(3)} Å`)))
      else pickBox.append(h('div', undefined, tr('두 번째 원자를 고르세요', 'Pick a second atom')))
      pickBox.hidden = false
      pickBox.dataset.distance = picks.length === 2 ? dist(mol.atoms[picks[0]], mol.atoms[picks[1]]).toFixed(3) : ''
      return
    }
    if (selected === null) {
      pickBox.hidden = true
      return
    }
    const t = h('table')
    for (const [k, val] of hooks.info(mol.atoms[selected], mol)) {
      const row = h('tr')
      row.append(h('td', undefined, k), h('td', undefined, val))
      t.append(row)
    }
    pickBox.replaceChildren(t)
    pickBox.hidden = false
    pickBox.dataset.atom = String(selected)
  }

  // ---- picking
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  function pickAt(clientX: number, clientY: number): number | null {
    const r = canvas.getBoundingClientRect()
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    const o = ray.ray.origin
    const d = ray.ray.direction
    let best = -1
    let bestT = Infinity
    const { pos, rad, atoms } = pickable
    for (let k = 0; k < atoms.length; k++) {
      const px = pos[k * 3] - o.x
      const py = pos[k * 3 + 1] - o.y
      const pz = pos[k * 3 + 2] - o.z
      const t = px * d.x + py * d.y + pz * d.z
      if (t <= 0) continue
      const d2 = px * px + py * py + pz * pz - t * t
      const rr = rad[k] * rad[k]
      if (d2 > rr) continue
      const hit = t - Math.sqrt(rr - d2)
      if (hit < bestT) {
        bestT = hit
        best = atoms[k]
      }
    }
    return best >= 0 ? best : null
  }

  let down: { x: number; y: number } | null = null
  canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }), { signal })
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (!down || !mol) return
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
      down = null
      if (moved > 5) return
      const atom = pickAt(e.clientX, e.clientY)
      if (measuring) {
        if (atom === null) return
        if (picks.length >= 2) picks = []
        if (!picks.includes(atom)) picks.push(atom)
      } else {
        selected = atom
        hooks.onPick(atom, mol)
      }
      updateOverlay()
      showPickBox()
      draw()
    },
    { signal }
  )
  let hoverPending = false
  let lastMove: PointerEvent | null = null
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (e.buttons || e.pointerType === 'touch') {
        tip.hidden = true
        return
      }
      lastMove = e
      if (hoverPending) return
      hoverPending = true
      requestAnimationFrame(() => {
        hoverPending = false
        if (!lastMove || !mol) return
        const atom = pickAt(lastMove.clientX, lastMove.clientY)
        if (atom === null) {
          tip.hidden = true
          return
        }
        const r = stage.getBoundingClientRect()
        tip.textContent = hooks.describe(mol.atoms[atom])
        tip.style.left = `${Math.min(lastMove.clientX - r.left + 12, r.width - 160)}px`
        tip.style.top = `${Math.max(0, lastMove.clientY - r.top - 26)}px`
        tip.hidden = false
      })
    },
    { signal }
  )
  canvas.addEventListener('pointerleave', () => (tip.hidden = true), { signal })
  canvas.addEventListener('keydown', (e) => {
    if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) {
      fit()
      draw()
    }
  }, { signal })
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault(), { signal })

  const view: View3D = {
    stage,
    canvas,
    show(m, ss, colors, s, keepCamera) {
      const sameMol = mol === m
      mol = m
      settings = s
      build(m, ss, colors, s)
      if (!sameMol) {
        selected = null
        picks = []
        pickBox.hidden = true
        tip.hidden = true
      }
      if (!sameMol || !keepCamera) {
        measureBounds(m)
        resize()
        // the first molecule is always fitted; later ones when the caller asks for it
        if (!keepCamera || !fitted) {
          userMoved = false
          fitted = true
          fit()
        }
      }
      updateOverlay()
      showPickBox()
      draw()
      void settings
    },
    setMeasure(on) {
      measuring = on
      picks = []
      stage.classList.toggle('measuring', on)
      if (!on) pickBox.hidden = selected === null
      updateOverlay()
      showPickBox()
      draw()
    },
    fit() {
      fit()
      draw()
    },
    redraw: () => {
      resize()
      draw()
    },
    project(atom) {
      if (!mol) return null
      const a = mol.atoms[atom]
      return toScreen(a.x, a.y, a.z)
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      clearTimeout(fallback)
      ro.disconnect()
      controls.dispose()
      disposeContent()
      disposeOverlay()
      renderer.dispose()
      renderer.forceContextLoss()
      stage.remove()
    }
  }
  return view
}

export function dist(a: Atom, b: Atom): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}
