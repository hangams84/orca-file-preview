/** Robot descriptions (.urdf, .xacro, .urdf.xacro): the kinematic tree drawn in 3D with three.js.
 *  xacro files are expanded by the preview's own processor (urdf/xacro.ts, no eval). Primitive
 *  geometry (box, cylinder, sphere, capsule) is drawn. Meshes and xacro includes are separate files:
 *  the user can hand them over (📁 or drop, core/companions.ts). Meshes then replace their
 *  translucent placeholders in place (the joint pose stays); a new include expands the file again.
 *  What is still missing is listed. A side panel lists links and
 *  joints, moves joints with sliders (mimic joints follow) and shows notes; toolbar toggles show
 *  visual/collision geometry, link frames and joint axes. */
import { formatBytes } from '../core/i18n.ts'
import { decodeText } from '../core/encoding.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { companionControls, companionFiles } from '../core/companions.ts'
import { CompanionUrls, locateSelf, readRef, resolveRef } from '../core/refs.ts'
import * as THREE from '../../vendor/three.js'
import { parseMeshFile, type MeshFile } from './meshfiles.ts'
import { BACKDROP_COLOR, type Backdrop, createRenderer, frameCamera, isDark, niceStep, samplePoints } from './model3d.ts'
import { fileLabel, LoadError, loadRobotWithIncludes, type Loaded } from './urdf/load.ts'
import { homePosition, isFileGeometry, isMovable, jointRange, resolvePositions, type FileGeometry, type Geometry, type Joint, type Material, type Robot, type Shape, type Vec3 } from './urdf/model.ts'
import { gizmoKit } from './urdf/gizmos.ts'
import { heightfield, pickSubmesh, planeGeometry, polylineGeometry } from './urdf/shapes.ts'
import type { Note } from './urdf/xacro.ts'

const MAX_BYTES = 30 * 1024 * 1024
const BACKDROP_KEY = 'file-preview.backdrop.urdf'
/** Above this many placeholders, labels show only for the selected link. */
const MAX_LABELS = 40
/** Joint values the user set, per robot name: kept when the file is expanded again (new includes). */
const POSES = new Map<string, Map<string, number>>()

const STYLE = `
.fp-urdf { position: absolute; inset: 0; display: flex; overflow: hidden; }
.fp-urdf-stage { position: relative; flex: 1 1 auto; min-width: 0; overflow: hidden; }
.fp-urdf-stage > canvas { display: block; touch-action: none; outline: none; cursor: grab; }
.fp-urdf-stage > canvas:active { cursor: grabbing; }
.fp-urdf-banner { position: absolute; left: 8px; bottom: 8px; max-width: calc(100% - 16px); box-sizing: border-box;
  padding: 4px 8px; border-radius: var(--orca-radius, 6px); font-size: 12px; pointer-events: none;
  background: color-mix(in srgb, var(--orca-card, #fafafa) 88%, transparent); color: var(--orca-muted-foreground, #666);
  border: 1px solid var(--orca-border, #ddd); }
.fp-urdf-label { position: absolute; left: 0; top: 0; transform: translate(-50%, -100%); pointer-events: none; white-space: nowrap;
  font-size: 11px; padding: 1px 5px; border-radius: 4px; background: rgba(20, 20, 24, .72); color: #fff; }
.fp-urdf-label.sel { background: #2f6bff; }
.fp-urdf-panel { flex: 0 0 300px; width: 300px; box-sizing: border-box; overflow: auto; border-left: 1px solid var(--orca-border, #ddd);
  background: var(--orca-card, #fafafa); color: var(--orca-card-foreground, inherit); font-size: 12px; padding: 0 0 12px; }
.fp-urdf-panel h3 { font-size: 12px; margin: 0; padding: 8px 10px 4px; position: sticky; top: 0; z-index: 1;
  background: var(--orca-card, #fafafa); color: var(--orca-muted-foreground, #666); font-weight: 600; text-transform: uppercase; letter-spacing: .03em;
  display: flex; align-items: center; gap: 6px; }
.fp-urdf-panel h3 button { margin-left: auto; text-transform: none; font: inherit; font-weight: 400; letter-spacing: 0; cursor: pointer;
  color: var(--orca-secondary-foreground, inherit); background: var(--orca-secondary, #eee); border: 1px solid var(--orca-border, #ccc);
  border-radius: var(--orca-radius, 6px); padding: 1px 8px; }
.fp-urdf-joint { display: grid; grid-template-columns: 1fr auto; gap: 0 6px; padding: 3px 10px; align-items: center; }
.fp-urdf-joint .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fp-urdf-joint .v { font-variant-numeric: tabular-nums; color: var(--orca-muted-foreground, #666); }
.fp-urdf-joint input { grid-column: 1 / 3; width: 100%; margin: 0; }
.fp-urdf-joint.mimic .n { color: var(--orca-muted-foreground, #666); }
.fp-urdf-joint.sel { background: color-mix(in srgb, #2f6bff 14%, transparent); }
.fp-urdf-tree { list-style: none; margin: 0; padding: 0 0 4px; }
.fp-urdf-tree li { padding: 2px 10px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.fp-urdf-tree li:hover { background: var(--orca-accent, #e4e4e4); }
.fp-urdf-tree li.joint { color: var(--orca-muted-foreground, #666); }
.fp-urdf-tree li.sel { background: #2f6bff; color: #fff; }
.fp-urdf-tree .t { font-size: 10px; opacity: .75; margin-left: 4px; }
.fp-urdf-list { margin: 0; padding: 0 10px 4px 26px; }
.fp-urdf-list li { margin: 2px 0; word-break: break-all; }
.fp-urdf-list li.error { color: var(--orca-destructive, #c62828); }
.fp-urdf-list li .k { color: var(--orca-muted-foreground, #666); }
.fp-urdf-detail { padding: 2px 10px 6px; color: var(--orca-muted-foreground, #666); word-break: break-word; }
.fp-urdf-detail b { color: var(--orca-foreground, inherit); font-weight: 600; }
@media (max-width: 600px) {
  .fp-urdf-panel { position: absolute; right: 0; top: 0; bottom: 0; width: min(320px, 88%); z-index: 2; box-shadow: -2px 0 8px rgba(0,0,0,.25); }
}
`

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  if (ctx.bytes.byteLength > MAX_BYTES) {
    throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  }
  const { text } = decodeText(ctx.bytes)
  // The opened file's own place in a picked folder, so its relative references resolve from there.
  const selfPath = companionFiles().length ? await locateSelf(ctx.bytes, /\.(urdf|xacro)$/i) : undefined
  const fetchInclude = async (filename: string, from: string | undefined) => {
    const got = await readRef(filename, from)
    return got ? { text: decodeText(got.bytes).text, path: got.path } : null
  }
  let loaded: Loaded
  try {
    loaded = await loadRobotWithIncludes(text, ctx.fileType, fetchInclude, selfPath)
  } catch (e) {
    if (e instanceof LoadError) {
      watchCompanions(ctx, null, selfPath)
      throw new PreviewError(e.code, errorHint(e, ctx))
    }
    throw e
  }
  if (ctx.signal.aborted) return () => {}
  if (!loaded.robot.links.length) {
    watchCompanions(ctx, loaded, selfPath)
    return showLibrary(ctx, loaded)
  }
  return mountRobot(ctx, loaded, selfPath)
}

/** The 📁 button and drop target. Files that complete a missing include (or show where the opened
 *  file lives) expand the file again; other files go to `live` (meshes replace their placeholders). */
export function watchCompanions(ctx: PreviewContext, loaded: Loaded | null, selfPath: string | undefined, live?: () => void, reload?: () => boolean): void {
  const off = companionControls(
    ctx,
    () => {
      const includes = loaded?.xacro?.includes ?? []
      if (!live || includes.some((i) => resolveRef(i.filename, selfPath)) || reload?.()) ctx.rerender?.()
      else live()
    },
    { what: { ko: '패키지(메시·include) 파일', en: 'package files (meshes, includes)' } }
  )
  ctx.signal.addEventListener('abort', off, { once: true })
}

/** Hint under every list of missing files. */
function pickHint(tr: PreviewContext['tr']): string {
  return tr(
    '📁 버튼으로 로봇 패키지(또는 워크스페이스 src) 폴더를 고르거나 여기에 끌어다 놓으면 메시와 include를 불러옵니다.',
    "Pick the robot package's (or the workspace's src) folder with 📁, or drop it here, to load the meshes and includes."
  )
}

/** A xacro file without links of its own (a macro library, or a top-level file whose robot comes
 *  from includes): list what it defines and what it would include, instead of an empty 3D view. */
function showLibrary(ctx: PreviewContext, loaded: Loaded): () => void {
  const { tr, root } = ctx
  const x = loaded.xacro!
  root.replaceChildren()
  const page = h('div', 'fp-urdf-lib')
  page.style.cssText = 'max-width:760px;margin:0 auto;padding:16px;box-sizing:border-box'
  const style = h(
    'style',
    undefined,
    `.fp-urdf-lib h2{font-size:15px;margin:0 0 6px}.fp-urdf-lib h3{font-size:12px;margin:16px 0 4px;text-transform:uppercase;letter-spacing:.03em;color:var(--orca-muted-foreground,#666)}
.fp-urdf-lib p{margin:0 0 8px;color:var(--orca-muted-foreground,#666)}.fp-urdf-lib ul{margin:0;padding-left:20px}.fp-urdf-lib li{margin:3px 0;word-break:break-word}
.fp-urdf-lib code{font-family:ui-monospace,Consolas,monospace;font-size:12px}.fp-urdf-lib .k{color:var(--orca-muted-foreground,#666)}.fp-urdf-lib li.error{color:var(--orca-destructive,#c62828)}`
  )
  page.append(style, h('h2', undefined, tr(`xacro: ${loaded.robot.name || '(이름 없음)'}`, `xacro: ${loaded.robot.name || '(unnamed)'}`)))
  page.append(
    h(
      'p',
      undefined,
      x.includes.length
        ? tr(
            '이 파일만으로는 그릴 링크가 없습니다. 로봇은 include하는 다른 파일의 매크로로 만들어지는데, 미리보기는 다른 파일을 건네받기 전에는 열린 파일만 읽을 수 있습니다.',
            'This file has no links of its own: the robot is built by macros from the files it includes, and the preview only receives the opened file until you hand it the others.'
          )
        : tr('이 파일은 링크 없이 매크로만 정의합니다 (다른 xacro 파일이 호출하는 라이브러리).', 'This file defines macros but no links: a library that other xacro files call.')
    )
  )
  const list = (title: string, items: { key?: string; text: string; cls?: string; code?: boolean }[]) => {
    if (!items.length) return
    page.append(h('h3', undefined, title))
    const ul = h('ul')
    for (const it of items) {
      const li = h('li', it.cls)
      if (it.key) li.append(h('span', 'k', it.key + ' '))
      li.append(it.code === false ? document.createTextNode(it.text) : h('code', undefined, it.text))
      ul.append(li)
    }
    page.append(ul)
  }
  list(tr(`정의된 매크로 ${x.macros.length}`, `Macros defined ${x.macros.length}`), x.macros.map((m) => ({ key: tr(`${m.line}행`, `line ${m.line}`), text: `xacro:${m.name}${m.params ? `  ${m.params}` : ''}` })))
  list(tr(`읽지 못한 include ${x.includes.length}`, `Includes not loaded ${x.includes.length}`), x.includes.map((i) => ({ key: tr(`${i.line}행`, `line ${i.line}`), text: i.filename })))
  if (x.includes.length) page.append(h('p', undefined, pickHint(tr)))
  list(tr(`읽은 include ${x.included.length}`, `Includes loaded ${x.included.length}`), x.included.map((i) => ({ text: `${i.filename} → ${i.path}` })))
  list(tr('해석하지 못한 매크로 호출', 'Unresolved macro calls'), x.unresolvedMacros.map((m) => ({ text: `xacro:${m}` })))
  list(tr('인자', 'Args'), Object.entries(x.args).map(([k, v]) => ({ text: `${k} = ${v}` })))
  const notes = [...x.notes, ...loaded.robot.notes].filter((n) => !/unresolved macro|<robot> has no name/.test(n.message))
  list(tr(`알림 ${notes.length}`, `Notes ${notes.length}`), notes.map((n) => ({ key: n.line ? tr(`${n.line}행`, `line ${n.line}`) : undefined, text: n.message, cls: n.level, code: false })))
  root.append(page)
  ctx.toolbar.info(['xacro', tr(`매크로 ${x.macros.length}`, `${x.macros.length} macros`), tr(`include ${x.includes.length}`, `${x.includes.length} includes`), tr('링크 없음', 'no links'), formatBytes(ctx.bytes.byteLength)].join(' · '))
  return () => {}
}

function errorHint(e: LoadError, ctx: PreviewContext): string {
  const { tr } = ctx
  const at = e.line ? tr(` (${e.line}행)`, ` (line ${e.line})`) : ''
  switch (e.code) {
    case 'urdf-xml':
    case 'xacro-xml': {
      // Orca sends text without its suffix: a text file of this family that is not XML at all is no URDF either
      const head = new TextDecoder().decode(ctx.bytes.subarray(0, 4096)).replace(/^\uFEFF/, '').trimStart()
      if (head && !head.startsWith('<'))
        return tr(
          '알아볼 수 있는 형식이 아닙니다: URDF·xacro·SDFormat·MJCF·Webots·Adams·분자 파일 어디에도 맞지 않는 텍스트입니다. 파일이 손상되었거나 다른 프로그램의 형식일 수 있습니다.',
          'Not a recognised format: this text matches none of URDF, xacro, SDFormat, MJCF, Webots, Adams or the molecule formats. The file may be damaged or belong to another program.'
        )
      return tr(`XML 형식이 올바르지 않습니다: ${e.message}`, `The XML is not well-formed: ${e.message}`)
    }
    case 'xacro-recursion': {
      const name = /xacro:[\w.-]+/.exec(e.message)?.[0] ?? 'xacro'
      return tr(
        `xacro 매크로 호출이 100단계보다 깊어져 멈췄습니다${at}: ${name} 매크로가 끝없이 자기 자신을 부르는 것 같습니다.`,
        `xacro macro calls nest deeper than 100 levels${at}: ${name} seems to call itself without end.`
      )
    }
    case 'xacro-too-large':
      return tr(`xacro를 펼친 결과가 너무 큽니다${at} (요소 20만 개 초과).`, `The expanded xacro is too large${at}: ${e.message}.`)
    case 'urdf-root':
      return tr(`로봇 설명(URDF)이 아닙니다: ${e.message}.`, `This is not a robot description (URDF): ${e.message}.`)
    case 'urdf-empty':
      return tr('로봇에 링크가 없습니다.', 'The robot has no links.')
  }
  return e.message
}

// ---------------------------------------------------------------------------------------------
// Scene

interface LinkView {
  name: string
  group: THREE.Group
  visual: THREE.Group
  collision: THREE.Group
  axes: THREE.AxesHelper
  /** Materials to tint when selected. */
  materials: Tintable[]
  labels: { el: HTMLElement; anchor: THREE.Object3D }[]
  treeRow?: HTMLElement
}
interface JointView {
  joint: Joint
  motion: THREE.Group
  axis?: THREE.Group
  slider?: HTMLInputElement
  value?: HTMLElement
  row?: HTMLElement
}

type Tintable = THREE.Material & { emissive: THREE.Color }
/** A mesh reference of a link and what currently stands for it in the scene. */
interface MeshSlot {
  link: number
  shape: Shape
  kind: 'visual' | 'collision'
  filename: string
  /** Holds the placeholder until the mesh loads, then the mesh. */
  holder: THREE.Group
  label?: { el: HTMLElement; anchor: THREE.Object3D }
  state: 'missing' | 'loading' | 'loaded' | 'failed'
}

const COLLISION_COLOR = 0xc04cff
const PLACEHOLDER_COLOR = 0x8a94a6

const BLACK = new THREE.Color(0)
/** Planes (an SDF ground plane) are drawn at most this large (metres per side), and at most a few
 *  times the size of what stands on them. */
const MAX_PLANE = 400
/** From this many copies of one shape in a link, the copies are drawn as one merged mesh. */
const INSTANCE_MIN = 24

/** What a format-specific extension (SDF: sdf/scene.ts) may use of the robot scene. Coordinates are
 *  the robot's own (Z up); `world` is the group they are drawn in. */
export interface RobotSceneApi {
  robot: Robot
  /** Where the extension's panel sections go (below the file lists, above the notes). */
  panelBox: HTMLElement
  stage: HTMLElement
  world: THREE.Group
  linkGroup(k: number): THREE.Group
  /** Helper size of the model that link `k` belongs to (metres). */
  scaleOf(k: number): number
  gizmo(id: string): THREE.Object3D | undefined
  /** Selects link `k` as a panel click does (-1 clears the selection). */
  select(k: number): void
  onSelect(cb: (k: number) => void): void
  /** Enlarges one sensor/light/frame icon (null: none). */
  focusGizmo(id: string | null): void
  list(title: string, items: { text: string; key?: string; cls?: string }[], into: HTMLElement): void
  toggle(label: string, title: string, initial: boolean, onChange: (on: boolean) => void, compactHide?: boolean): HTMLButtonElement
  requestDraw(): void
  /** The view the preview opens with (and returns to on resize until the user moves): a camera at
   *  `eye` looking along `dir`. ⤢ and F still frame the whole scene. */
  setHomeView(eye: Vec3, dir: Vec3): void
  /** Disposers run when the preview goes away. */
  onDispose(fn: () => void): void
}

/** Another format drawn by the robot scene (MJCF, Adams, Webots: renderers/sim): its label, counts and
 *  summary rows, and extra panel sections that may set the pose (keyframes). */
export interface RobotFormat {
  label: string
  kind?: string
  counts?: { links: number; joints: number }
  rows?: [string, string][]
  extend?(api: { panel: HTMLElement; setPose(values: Map<string, number>): void }): void
}

/** Draws a robot model (URDF, xacro, or SDFormat through renderers/sdf.ts). `opts.reload` tells
 *  whether newly handed files should read the source again (SDF includes); `opts.extend` adds
 *  format-specific drawing and panel sections; `opts.format` names another format drawn here. */
export function mountRobot(
  ctx: PreviewContext,
  loaded: Loaded,
  selfPath: string | undefined,
  opts: { reload?: () => boolean; extend?: (api: RobotSceneApi) => void; format?: RobotFormat } = {}
): () => void {
  const { root, tr, toolbar, signal } = ctx
  const { robot } = loaded
  const sdf = loaded.sdf
  const renderer = createRenderer(tr)
  const disposers: (() => void)[] = [
    () => {
      renderer.dispose()
      renderer.forceContextLoss()
    }
  ]
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    for (const d of disposers.reverse()) {
      try {
        d()
      } catch {
        // keep releasing the rest
      }
    }
  }
  signal.addEventListener('abort', dispose, { once: true })

  root.replaceChildren()
  root.style.overflow = 'hidden'
  const wrap = h('div', 'fp-urdf')
  wrap.style.cssText = 'position:absolute;inset:0;display:flex;overflow:hidden'
  const stage = h('div', 'fp-urdf-stage')
  stage.style.cssText = 'position:relative;flex:1 1 auto;min-width:0;overflow:hidden'
  const canvas = renderer.domElement
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none'
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', tr(`로봇 3D 미리보기: ${robot.name}`, `3D robot preview: ${robot.name}`))
  const labelLayer = h('div')
  labelLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden'
  stage.append(canvas, labelLayer)
  const panel = h('div', 'fp-urdf-panel')
  panel.setAttribute('role', 'complementary')
  panel.setAttribute('aria-label', tr('링크와 조인트', 'Links and joints'))
  wrap.append(h('style', undefined, STYLE), stage, panel)
  root.append(wrap)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1, 0.001, 1000)
  scene.add(camera)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new THREE.RoomEnvironment()
  const env = pmrem.fromScene(room, 0.04).texture
  room.dispose?.()
  pmrem.dispose()
  scene.environment = env
  scene.environmentIntensity = 0.45
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.1))
  const head = new THREE.DirectionalLight(0xffffff, 1.5)
  head.position.set(0.4, 0.6, 1)
  camera.add(head)
  disposers.push(() => env.dispose())

  // ROS is Z-up: turn the robot so its Z points up the screen.
  const world = new THREE.Group()
  world.rotation.x = -Math.PI / 2
  scene.add(world)

  // Sizes for frames, markers and axes come from the robot's own scale.
  const scale = robotScale(robot)
  const frameSize = Math.max(scale * 0.08, 0.01)
  const markerSize = Math.max(scale * 0.05, 0.01)
  // SDF worlds: frames, joint axes and sensor icons are sized by their own model, not by the world.
  const tops = new Map<number, number>()
  const localScale = (k: number): number => {
    if (!sdf || k === 0) return scale
    let top = k
    for (let guard = 0; guard < 4096; guard++) {
      const pj = robot.links[top].parentJoint
      if (pj < 0) break
      const parent = robot.linkIndex.get(robot.joints[pj].parent)!
      if (parent === 0) break
      top = parent
    }
    let v = tops.get(top)
    if (v == null) tops.set(top, (v = robotScale(robot, [top])))
    return v
  }
  const frameSizeOf = (k: number) => (sdf ? Math.max(localScale(k) * 0.08, 0.005) : frameSize)
  const markerSizeOf = (k: number) => (sdf ? Math.max(localScale(k) * 0.05, 0.005) : markerSize)

  const geomCache = new Map<string, THREE.BufferGeometry>()
  const geometryFor = (g: Exclude<Geometry, FileGeometry> | { type: 'heightbox'; size: [number, number, number]; pos: [number, number, number] }): THREE.BufferGeometry => {
    const key = JSON.stringify(g)
    let geo = geomCache.get(key)
    if (geo) return geo
    switch (g.type) {
      case 'ellipsoid':
        geo = new THREE.SphereGeometry(1, 32, 16)
        geo.scale(g.radii[0] || 1e-6, g.radii[1] || 1e-6, g.radii[2] || 1e-6)
        break
      case 'plane':
        {
          const cap = Math.min(MAX_PLANE, Math.max(scale * 4, 2))
          geo = planeGeometry(g.normal, [Math.min(g.size[0], cap), Math.min(g.size[1], cap)])
        }
        break
      case 'polyline':
        geo = polylineGeometry(g.lines)
        break
      case 'heightbox':
        // A heightmap without its image: a box of its size, standing on its position.
        geo = new THREE.BoxGeometry(g.size[0] || 1e-6, g.size[1] || 1e-6, g.size[2] || 1e-6)
        geo.translate(g.pos[0], g.pos[1], g.pos[2] + g.size[2] / 2)
        break
      case 'box':
        geo = new THREE.BoxGeometry(g.size[0] || 1e-6, g.size[1] || 1e-6, g.size[2] || 1e-6)
        break
      case 'sphere':
        geo = new THREE.SphereGeometry(g.radius || 1e-6, 32, 16)
        break
      case 'cylinder':
        geo = new THREE.CylinderGeometry(g.radius || 1e-6, g.radius || 1e-6, g.length || 1e-6, 32)
        geo.rotateX(Math.PI / 2)
        break
      case 'capsule':
        geo = new THREE.CapsuleGeometry(g.radius || 1e-6, g.length, 8, 24)
        geo.rotateX(Math.PI / 2)
        break
      case 'cone':
        geo = new THREE.ConeGeometry(g.radius || 1e-6, g.length || 1e-6, 32)
        geo.rotateX(Math.PI / 2)
        break
    }
    geomCache.set(key, geo)
    return geo
  }
  const markerGeo = new THREE.BoxGeometry(markerSize, markerSize, markerSize)
  disposers.push(() => {
    for (const g of geomCache.values()) g.dispose()
    markerGeo.dispose()
  })
  const allMaterials: THREE.Material[] = []
  disposers.push(() => {
    for (const m of allMaterials) m.dispose()
  })
  const surface = (mat: Material | undefined, opts: { placeholder?: boolean; collision?: boolean } = {}): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ roughness: mat?.roughness ?? 0.55, metalness: mat?.metalness ?? 0.1 })
    if (mat?.emissive && !opts.collision) {
      m.emissive.setRGB(mat.emissive[0], mat.emissive[1], mat.emissive[2], THREE.SRGBColorSpace)
      m.userData.baseEmissive = m.emissive.clone()
    }
    if (opts.collision) {
      m.color.setHex(COLLISION_COLOR)
      m.transparent = true
      m.opacity = 0.35
      m.depthWrite = false
    } else if (mat?.rgba) {
      m.color.setRGB(mat.rgba[0], mat.rgba[1], mat.rgba[2], THREE.SRGBColorSpace)
      if (mat.rgba[3] < 1) {
        m.transparent = true
        m.opacity = mat.rgba[3]
        m.depthWrite = mat.rgba[3] > 0.9
      }
    } else {
      m.color.setHex(opts.placeholder ? PLACEHOLDER_COLOR : 0xb8bcc4)
    }
    if (opts.placeholder) {
      m.transparent = true
      m.opacity = Math.min(m.opacity, 0.45)
      m.depthWrite = false
    }
    allMaterials.push(m)
    return m
  }
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x5b6474, transparent: true, opacity: 0.9 })
  allMaterials.push(edgeMat)
  const edgeCache = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()
  disposers.push(() => {
    for (const g of edgeCache.values()) g.dispose()
  })
  const edgesOf = (geo: THREE.BufferGeometry) => {
    let e = edgeCache.get(geo)
    if (!e) {
      e = new THREE.EdgesGeometry(geo, 30)
      edgeCache.set(geo, e)
    }
    return e
  }
  const place = (obj: THREE.Object3D, s: Shape) => {
    obj.position.set(s.origin.xyz[0], s.origin.xyz[1], s.origin.xyz[2])
    obj.rotation.set(s.origin.rpy[0], s.origin.rpy[1], s.origin.rpy[2], 'ZYX')
  }

  // Sensors, cameras, lights and frames (SDF): icons in the link frame (urdf/gizmos.ts).
  const kit = gizmoKit()
  disposers.push(() => kit.dispose())
  const sensorGroups: THREE.Group[] = []
  const lightGroups: THREE.Group[] = []
  const frameGroups: THREE.Group[] = []
  const gizmoById = new Map<string, THREE.Object3D>()
  const gizmoGroups: THREE.Group[] = []
  // Inertia boxes and centres of mass (SDF <inertial>), shown by the Inertia toggle.
  const inertiaGroups: THREE.Group[] = []
  const inertiaMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.18, depthWrite: false })
  const inertiaEdge = new THREE.LineBasicMaterial({ color: 0x0ea5e9 })
  const comMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false })
  allMaterials.push(inertiaMat, inertiaEdge, comMat)

  // Links
  let hasPlane = false
  const slots: MeshSlot[] = []
  const links: LinkView[] = robot.links.map((l, k) => {
    const group = new THREE.Group()
    group.name = l.name
    group.userData.link = k
    const visual = new THREE.Group()
    const collision = new THREE.Group()
    collision.visible = false
    const axes = new THREE.AxesHelper(frameSizeOf(k))
    axes.visible = false
    ;(axes.material as THREE.Material).depthTest = false
    axes.renderOrder = 2
    if (l.frameOffset) {
      axes.position.set(...l.frameOffset.xyz)
      axes.rotation.set(l.frameOffset.rpy[0], l.frameOffset.rpy[1], l.frameOffset.rpy[2], 'ZYX')
    }
    group.add(visual, collision, axes)
    const view: LinkView = { name: l.name, group, visual, collision, axes, materials: [], labels: [] }
    if (l.gizmos?.length) {
      const d = frameSizeOf(k) * 2.2
      const built = kit.build(l.gizmos, { d, marker: markerSizeOf(k), reach: Math.max(localScale(k), d * 1.5) })
      for (const [grp, list] of [
        [built.sensors, sensorGroups],
        [built.lights, lightGroups],
        [built.frames, frameGroups]
      ] as const) {
        if (!grp.children.length) continue
        group.add(grp)
        list.push(grp)
        gizmoGroups.push(grp)
      }
      for (const [id, o] of built.byId) gizmoById.set(id, o)
    }
    if (l.inertial && l.inertial.mass > 0) {
      const ig = new THREE.Group()
      ig.userData.gizmos = true
      ig.position.set(...l.inertial.origin.xyz)
      ig.rotation.set(l.inertial.origin.rpy[0], l.inertial.origin.rpy[1], l.inertial.origin.rpy[2], 'ZYX')
      const [bx, by, bz] = l.inertial.box
      if (bx > 0 && by > 0 && bz > 0) {
        const geo = new THREE.BoxGeometry(bx, by, bz)
        geomCache.set(`inertia:${k}`, geo)
        ig.add(new THREE.Mesh(geo, inertiaMat), new THREE.LineSegments(edgesOf(geo), inertiaEdge))
      }
      const com = new THREE.Mesh(markerGeo, comMat)
      com.scale.setScalar((markerSizeOf(k) / markerSize) * 0.7)
      com.renderOrder = 3
      ig.add(com)
      ig.visible = false
      group.add(ig)
      inertiaGroups.push(ig)
    }
    const primitiveCollisions = l.collisions.filter((c) => !isFileGeometry(c.geometry))
    // Many copies of one primitive with one material (an SDF population): one merged mesh (one draw call).
    const instanced = new Set<Shape>()
    const instance = (shapes: Shape[], into: THREE.Group, collision: boolean) => {
      const groups = new Map<string, Shape[]>()
      for (const s of shapes) {
        if (isFileGeometry(s.geometry) || s.geometry.type === 'plane') continue
        const key = JSON.stringify(s.geometry) + '|' + JSON.stringify(collision ? null : (s.material ?? null))
        let g = groups.get(key)
        if (!g) groups.set(key, (g = []))
        g.push(s)
      }
      for (const list of groups.values()) {
        if (list.length < INSTANCE_MIN) continue
        const mat = surface(collision ? undefined : list[0].material, { collision })
        view.materials.push(mat)
        const o = new THREE.Object3D()
        const merged = mergeCopies(
          geometryFor(list[0].geometry as Exclude<Geometry, FileGeometry>),
          list.map((s) => {
            place(o, s)
            o.updateMatrix()
            instanced.add(s)
            return o.matrix.clone()
          })
        )
        geomCache.set(`merged:${k}:${collision}:${geomCache.size}`, merged)
        const mesh = new THREE.Mesh(merged, mat)
        mesh.userData.link = k
        into.add(mesh)
      }
    }
    if (l.visuals.length >= INSTANCE_MIN) instance(l.visuals, visual, false)
    if (l.collisions.length >= INSTANCE_MIN) instance(l.collisions, collision, true)
    for (const s of l.visuals) {
      if (instanced.has(s)) continue
      if (isFileGeometry(s.geometry)) {
        // Placeholder: the link's primitive collision shapes when there are any, else a marker
        // (a heightmap: a box of its size).
        const holder = new THREE.Group()
        const mat = surface(s.material, { placeholder: true })
        view.materials.push(mat)
        const hm = s.geometry.type === 'heightmap' ? s.geometry : null
        const shapes = hm ? null : primitiveCollisions.length ? primitiveCollisions : null
        if (shapes) {
          for (const c of shapes) {
            const geo = geometryFor(c.geometry as Exclude<Geometry, FileGeometry>)
            const mesh = new THREE.Mesh(geo, mat)
            place(mesh, c)
            mesh.userData.link = k
            const edges = new THREE.LineSegments(edgesOf(geo), edgeMat)
            place(edges, c)
            holder.add(mesh, edges)
          }
        } else {
          const geo = hm ? geometryFor({ type: 'heightbox', size: hm.size, pos: hm.pos }) : markerGeo
          const mesh = new THREE.Mesh(geo, mat)
          place(mesh, s)
          mesh.userData.link = k
          const edges = new THREE.LineSegments(edgesOf(geo), edgeMat)
          place(edges, s)
          holder.add(mesh, edges)
        }
        holder.userData.placeholder = true
        visual.add(holder)
        if (!s.geometry.filename) continue
        const anchor = new THREE.Object3D()
        place(anchor, shapes ? shapes[0] : s)
        visual.add(anchor)
        const el = h('div', 'fp-urdf-label', meshLabel(s.geometry.filename, tr))
        el.title = s.geometry.filename
        labelLayer.append(el)
        const label = { el, anchor }
        view.labels.push(label)
        slots.push({ link: k, shape: s, kind: 'visual', filename: s.geometry.filename, holder, label, state: 'missing' })
        continue
      }
      const mat = surface(s.material)
      view.materials.push(mat)
      const mesh = new THREE.Mesh(geometryFor(s.geometry), mat)
      place(mesh, s)
      mesh.userData.link = k
      mesh.userData.shape = s
      if (s.geometry.type === 'plane') {
        // A ground plane: behind the grid, and left out of framing.
        mat.polygonOffset = true
        mat.polygonOffsetFactor = 2
        mat.polygonOffsetUnits = 4
        mat.side = THREE.DoubleSide
        mesh.userData.noFit = true
        hasPlane = true
      }
      visual.add(mesh)
    }
    for (const s of l.collisions) {
      if (instanced.has(s)) continue
      const mat = surface(undefined, { collision: true })
      view.materials.push(mat)
      const geo =
        s.geometry.type === 'heightmap' ? geometryFor({ type: 'heightbox', size: s.geometry.size, pos: s.geometry.pos }) : isFileGeometry(s.geometry) ? markerGeo : geometryFor(s.geometry)
      const mesh = new THREE.Mesh(geo, mat)
      place(mesh, s)
      mesh.userData.link = k
      if (s.geometry.type === 'plane') mesh.userData.noFit = true
      if (isFileGeometry(s.geometry) && s.geometry.filename) {
        const holder = new THREE.Group()
        holder.add(mesh)
        collision.add(holder)
        slots.push({ link: k, shape: s, kind: 'collision', filename: s.geometry.filename, holder, state: 'missing' })
      } else collision.add(mesh)
    }
    return view
  })

  let showGrid = true
  let showFrames = false
  let showLabels = true
  let selected = -1
  let labelCount = links.reduce((n, l) => n + l.labels.length, 0)

  // Joints: origin frame → motion → child link
  const jointViews: JointView[] = robot.joints.map((j) => ({ joint: j, motion: new THREE.Group() }))
  const axisMat = new THREE.MeshBasicMaterial({ color: 0xffc400, depthTest: false })
  const axisLineMat = new THREE.LineBasicMaterial({ color: 0xffc400, depthTest: false })
  allMaterials.push(axisMat, axisLineMat)
  const coneGeo = new THREE.ConeGeometry(frameSize * 0.12, frameSize * 0.35, 12)
  coneGeo.translate(0, frameSize * 1.5, 0)
  const shaftGeo = new THREE.BufferGeometry()
  shaftGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, -frameSize * 0.6, 0, 0, frameSize * 1.5, 0], 3))
  disposers.push(() => {
    coneGeo.dispose()
    shaftGeo.dispose()
  })
  const axisGroups: THREE.Group[] = []
  for (const jv of jointViews) {
    const j = jv.joint
    if (!j.inTree) continue
    const parent = links[robot.linkIndex.get(j.parent)!]
    const childView = links[robot.linkIndex.get(j.child)!]
    const frame = new THREE.Group()
    frame.name = j.name
    frame.position.set(j.origin.xyz[0], j.origin.xyz[1], j.origin.xyz[2])
    frame.rotation.set(j.origin.rpy[0], j.origin.rpy[1], j.origin.rpy[2], 'ZYX')
    parent.group.add(frame)
    frame.add(jv.motion)
    jv.motion.add(childView.group)
    if (isMovable(j)) {
      const ag = new THREE.Group()
      const shaft = new THREE.LineSegments(shaftGeo, axisLineMat)
      const cone = new THREE.Mesh(coneGeo, axisMat)
      ag.add(shaft, cone)
      // Arrow along +Y in its own frame → along the joint axis.
      ag.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...j.axis))
      ag.scale.setScalar(frameSizeOf(robot.linkIndex.get(j.child)!) / frameSize)
      ag.visible = false
      ag.renderOrder = 3
      shaft.renderOrder = 3
      cone.renderOrder = 3
      frame.add(ag)
      jv.axis = ag
      axisGroups.push(ag)
    }
  }
  for (const r of robot.roots) world.add(links[r].group)
  disposers.push(() => {
    world.traverse((o) => {
      if (o instanceof THREE.AxesHelper) {
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
    })
  })

  // Pose (kept per robot name, so expanding the file again after new includes keeps it)
  const values = POSES.get(robot.name) ?? new Map<string, number>()
  POSES.set(robot.name, values)
  const applyPose = () => {
    const pos = resolvePositions(robot, values)
    for (const jv of jointViews) {
      const j = jv.joint
      if (!j.inTree || !isMovable(j)) continue
      const q = pos.get(j.name) ?? 0
      if (j.type === 'prismatic') {
        jv.motion.position.set(j.axis[0] * q, j.axis[1] * q, j.axis[2] * q)
      } else {
        jv.motion.quaternion.setFromAxisAngle(new THREE.Vector3(j.axis[0], j.axis[1], j.axis[2]), q)
        if (j.type === 'screw') {
          const t = q * (j.pitch ?? 0)
          jv.motion.position.set(j.axis[0] * t, j.axis[1] * t, j.axis[2] * t)
        }
      }
      if (jv.slider && j.mimic) {
        jv.slider.value = String(q)
      }
      if (jv.value) jv.value.textContent = formatJointValue(j, q)
    }
  }
  applyPose()

  // Helpers: grid at the robot's lowest point
  const helpers = new THREE.Group()
  scene.add(helpers)
  let radius = 1
  let samples = new Float32Array(0)
  let extents = new THREE.Vector3()
  /** Objects left out of framing: ground planes and sensor/light icons (a sun 10 m up). */
  const unframed = () => {
    const out: THREE.Object3D[] = [...gizmoGroups]
    for (const l of links) for (const g of [l.visual, l.collision]) g.traverse((o) => void (o.userData.noFit && out.push(o)))
    return out
  }
  let sceneBox = new THREE.Box3()
  const measure = () => {
    scene.updateMatrixWorld(true)
    const box = new THREE.Box3()
    sceneBox = box
    const hidden = unframed().filter((o) => o.visible)
    for (const o of hidden) o.visible = false
    for (const l of links) {
      l.visual.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh || !m.geometry) return
        for (let p: THREE.Object3D | null = m; p && p !== l.visual; p = p.parent) if (p.userData.noFit) return
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
        if (m.geometry.boundingBox) box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld))
      })
    }
    if (box.isEmpty()) for (const l of links) box.expandByPoint(l.group.getWorldPosition(new THREE.Vector3()))
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5))
    const size = box.getSize(new THREE.Vector3())
    radius = Math.max(size.length() / 2, 0.05)
    // world Y-up: robot extents x (ROS x), z (ROS -y), y (ROS z)
    extents = new THREE.Vector3(size.x, size.z, size.y)
    const pts = samplePoints(world, 20000)
    for (const o of hidden) o.visible = true
    // Frames of empty links count for framing too.
    const extra: number[] = []
    const v = new THREE.Vector3()
    for (const l of links) {
      l.group.getWorldPosition(v)
      extra.push(v.x, v.y, v.z)
    }
    samples = new Float32Array(pts.length + extra.length)
    samples.set(pts)
    samples.set(extra, pts.length)
    return box
  }
  const rebuildGrid = () => {
    for (const c of [...helpers.children]) {
      helpers.remove(c)
      ;(c as THREE.LineSegments).geometry.dispose()
      ;((c as THREE.LineSegments).material as THREE.Material).dispose()
    }
    const box = measure()
    const size = box.getSize(new THREE.Vector3())
    const extent = Math.max(size.x, size.z, 0.2) * 2
    const step = niceStep(extent / 12)
    const divisions = Math.max(2, Math.min(200, Math.ceil(extent / step)))
    const dark = isDark(background())
    const grid = new THREE.GridHelper(divisions * step, divisions, dark ? 0x6b7280 : 0x9ca3af, dark ? 0x33373e : 0xd8dbe0)
    const c = box.getCenter(new THREE.Vector3())
    // Over a ground plane, the grid floats a hair above it so it stays visible from far away.
    grid.position.set(Math.round(c.x / step) * step, Math.min(box.min.y, 0) + (hasPlane ? radius * 2e-3 : 0), Math.round(c.z / step) * step)
    grid.visible = showGrid
    helpers.add(grid)
  }
  disposers.push(() =>
    helpers.traverse((o) => {
      ;(o as THREE.LineSegments).geometry?.dispose()
    })
  )

  // Drawing on demand
  let frame = 0
  let fallback = 0
  let drawing = false
  const v3 = new THREE.Vector3()
  const updateLabels = () => {
    const w = canvas.clientWidth
    const hgt = canvas.clientHeight
    for (const l of links) {
      for (const lab of l.labels) {
        const shown = showLabels && l.visual.visible && (labelCount <= MAX_LABELS || selected === links.indexOf(l))
        if (!shown) {
          lab.el.style.display = 'none'
          continue
        }
        lab.anchor.getWorldPosition(v3).project(camera)
        if (v3.z > 1 || v3.z < -1) {
          lab.el.style.display = 'none'
          continue
        }
        lab.el.style.display = ''
        lab.el.style.transform = `translate(${Math.round(((v3.x + 1) / 2) * w)}px, ${Math.round(((1 - v3.y) / 2) * hgt)}px) translate(-50%, -130%)`
      }
    }
  }
  const draw = () => {
    if (signal.aborted) return
    cancelAnimationFrame(frame)
    clearTimeout(fallback)
    frame = 0
    fallback = 0
    drawing = true
    controls.update()
    drawing = false
    renderer.render(scene, camera)
    updateLabels()
  }
  const requestDraw = () => {
    if (drawing || frame || fallback) return
    frame = requestAnimationFrame(draw)
    fallback = window.setTimeout(draw, 120)
  }
  disposers.push(() => {
    cancelAnimationFrame(frame)
    clearTimeout(fallback)
  })

  const controls = new THREE.OrbitControls(camera, canvas)
  controls.enableDamping = false
  controls.screenSpacePanning = true
  controls.zoomToCursor = true
  controls.addEventListener('change', requestDraw)
  let userMoved = false
  controls.addEventListener('start', () => (userMoved = true))
  disposers.push(() => controls.dispose())
  // Front-right, slightly above (ROS +X forward, +Z up).
  const fit = () => frameCamera(camera, controls, samples, radius, new THREE.Vector3(1.0, 0.75, 0.95))
  // A home view from the file (SDF <gui> camera), in the robot's frame; else framing.
  let homeView: { eye: Vec3; dir: Vec3 } | null = null
  const rosToScene = (v: Vec3) => new THREE.Vector3(v[0], v[2], -v[1])
  const autoFit = () => {
    if (!homeView) return fit()
    const eye = rosToScene(homeView.eye)
    const dir = rosToScene(homeView.dir).normalize()
    const center = sceneBox.isEmpty() ? new THREE.Vector3() : sceneBox.getCenter(new THREE.Vector3())
    let t = center.clone().sub(eye).dot(dir)
    if (!(t > radius * 0.2)) t = Math.max(radius, 1)
    camera.position.copy(eye)
    camera.near = Math.max(radius / 500, 1e-3)
    camera.far = (eye.distanceTo(center) + radius) * 25
    camera.updateProjectionMatrix()
    controls.target.copy(eye).addScaledVector(dir, t)
    controls.minDistance = radius * 0.02
    controls.maxDistance = Math.max(camera.far / 2, radius * 40)
    controls.update()
  }

  let width = 0
  let height = 0
  const resize = () => {
    const r = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(r.width) || stage.clientWidth || 300)
    const hgt = Math.max(1, Math.round(r.height) || stage.clientHeight || 300)
    const pr = Math.min(window.devicePixelRatio || 1, 2)
    if (w === width && hgt === height && pr === renderer.getPixelRatio()) return false
    width = w
    height = hgt
    renderer.setPixelRatio(pr)
    renderer.setSize(w, hgt, false)
    camera.aspect = w / hgt
    camera.updateProjectionMatrix()
    return true
  }
  const ro = new ResizeObserver(() => {
    if (!resize()) return
    if (!userMoved) autoFit()
    draw()
  })
  ro.observe(stage)
  ro.observe(canvas)
  disposers.push(() => ro.disconnect())

  // Background
  let picked: Backdrop = 'theme'
  try {
    const v = localStorage.getItem(BACKDROP_KEY)
    if (v === 'light' || v === 'dark' || v === 'theme') picked = v
  } catch {
    // storage unavailable
  }
  function background(): THREE.Color {
    if (picked !== 'theme') return new THREE.Color(BACKDROP_COLOR[picked])
    const css = getComputedStyle(document.body).backgroundColor
    const c = new THREE.Color()
    const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(css)
    if (m) c.setRGB(+m[1] / 255, +m[2] / 255, +m[3] / 255, THREE.SRGBColorSpace)
    else c.set(ctx.theme() === 'light' ? '#ffffff' : '#0a0a0a')
    return c
  }
  const applyBackground = () => {
    scene.background = background()
    rebuildGrid()
  }

  // Selection
  const selectListeners: ((k: number) => void)[] = []
  const highlight = new THREE.Color(0x2f6bff)
  const select = (k: number, from: 'scene' | 'panel') => {
    if (selected >= 0) {
      const old = links[selected]
      for (const m of old.materials) m.emissive.copy((m.userData.baseEmissive as THREE.Color | undefined) ?? BLACK)
      old.axes.visible = showFrames
      old.axes.scale.setScalar(1)
      old.treeRow?.classList.remove('sel')
      for (const l of old.labels) l.el.classList.remove('sel')
    }
    for (const jv of jointViews) jv.row?.classList.remove('sel')
    selected = selected === k && from === 'scene' ? -1 : k
    for (const cb of selectListeners) cb(selected)
    if (selected >= 0) {
      const v = links[selected]
      for (const m of v.materials) m.emissive.copy(highlight).multiplyScalar(0.45)
      v.axes.visible = true
      v.axes.scale.setScalar(1.6)
      v.treeRow?.classList.add('sel')
      for (const l of v.labels) l.el.classList.add('sel')
      if (from === 'scene') v.treeRow?.scrollIntoView({ block: 'nearest' })
      const pj = robot.links[selected].parentJoint
      if (pj >= 0) jointViews[pj].row?.classList.add('sel')
    }
    renderDetail()
    draw()
  }

  // Picking: a click (not a drag) on the canvas selects the link under the pointer.
  const raycaster = new THREE.Raycaster()
  let down: { x: number; y: number } | null = null
  canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }), { signal })
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || e.button !== 0) return
      down = null
      const r = canvas.getBoundingClientRect()
      raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
      const targets: THREE.Object3D[] = []
      for (const l of links) {
        if (l.visual.visible) targets.push(l.visual)
        if (l.collision.visible) targets.push(l.collision)
      }
      const hit = raycaster.intersectObjects(targets, true).find((x) => x.object instanceof THREE.Mesh && x.object.userData.link != null)
      if (hit) select(hit.object.userData.link as number, 'scene')
      else if (selected >= 0) select(selected, 'scene')
    },
    { signal }
  )

  // Toolbar
  const toggle = (label: string, title: string, initial: boolean, onChange: (on: boolean) => void, compactHide = false) => {
    let on = initial
    const b = toolbar.button({
      label,
      title,
      onClick: () => {
        on = !on
        b.setAttribute('aria-pressed', String(on))
        onChange(on)
        draw()
      }
    })
    b.setAttribute('aria-pressed', String(on))
    if (compactHide) b.classList.add('fp-hide-compact')
    return b
  }
  toolbar.button({ label: '⤢', title: tr('화면에 맞추기 (F)', 'Fit to view (F)'), onClick: () => (fit(), draw()) })
  toolbar.button({ label: '⟲', title: tr('자세 초기화 (모든 조인트를 0으로)', 'Reset pose (all joints to zero)'), onClick: () => resetPose() })
  toolbar.separator()
  toggle(tr('외형', 'Visual'), tr('외형(visual) 형상 표시', 'Show visual geometry'), true, (on) => {
    for (const l of links) l.visual.visible = on
  })
  toggle(tr('충돌', 'Collision'), tr('충돌(collision) 형상 표시', 'Show collision geometry'), false, (on) => {
    for (const l of links) l.collision.visible = on
  })
  toggle(tr('좌표계', 'Frames'), tr('링크마다 좌표축 표시 (X 빨강, Y 초록, Z 파랑)', 'Link frames (X red, Y green, Z blue)'), false, (on) => {
    showFrames = on
    links.forEach((l, k) => (l.axes.visible = on || k === selected))
    for (const g of frameGroups) g.visible = on
  })
  toggle(tr('축', 'Axes'), tr('조인트 회전·이동 축 표시', 'Joint axes'), false, (on) => {
    for (const a of axisGroups) a.visible = on
  })
  if (sensorGroups.length)
    toggle(tr('센서', 'Sensors'), tr('센서 표시: 카메라 시야, 라이다 스캔 범위, 소나 원뿔, IMU·GNSS 등 표식', 'Sensors: camera frustums, lidar scan ranges, sonar cones, IMU/GNSS/… markers'), true, (on) => {
      for (const g of sensorGroups) g.visible = on
    })
  if (lightGroups.length)
    toggle(tr('조명', 'Lights'), tr('조명 표시: 방향광 광선, 스폿 원뿔, 점광원 범위', 'Lights: directional rays, spot cones, point light ranges'), true, (on) => {
      for (const g of lightGroups) g.visible = on
    })
  if (inertiaGroups.length)
    toggle(tr('관성', 'Inertia'), tr('관성 표시: 질량 중심과 같은 관성 모멘트를 갖는 균일 상자', 'Inertia: centre of mass and the uniform box with the same moments of inertia'), false, (on) => {
      for (const g of inertiaGroups) g.visible = on
    }, true)
  const labelsBtn = labelCount ? toggle(tr('이름표', 'Labels'), tr('메시 자리표시에 파일 이름 표시', 'File names on mesh placeholders'), true, (on) => (showLabels = on), true) : null
  toggle('#', tr('바닥 격자', 'Ground grid'), true, (on) => {
    showGrid = on
    for (const c of helpers.children) c.visible = on
  }, true)
  const panelToggle = toggle('☰', tr('링크·조인트 패널', 'Links and joints panel'), !ctx.compact, (on) => {
    panel.style.display = on ? '' : 'none'
  })
  panelToggle.setAttribute('aria-controls', 'fp-urdf-panel')
  panel.id = 'fp-urdf-panel'
  if (ctx.compact) panel.style.display = 'none'
  const bg = toolbar.select(
    tr('배경', 'Background'),
    [
      { value: 'theme', label: tr('◐ 테마', '◐ Theme') },
      { value: 'light', label: tr('□ 밝게', '□ Light') },
      { value: 'dark', label: tr('■ 어둡게', '■ Dark') }
    ],
    (v) => {
      picked = v as Backdrop
      try {
        localStorage.setItem(BACKDROP_KEY, picked)
      } catch {
        // ignore
      }
      applyBackground()
      draw()
    }
  )
  bg.value = picked
  bg.classList.add('fp-hide-compact')
  ctx.onTheme(() => {
    if (picked !== 'theme') return
    applyBackground()
    draw()
  })

  // Panel
  const movable = jointViews.filter((jv) => jv.joint.inTree && isMovable(jv.joint))
  const resetPose = () => {
    values.clear()
    for (const jv of movable) if (jv.slider) jv.slider.value = String(homePosition(jv.joint))
    applyPose()
    draw()
  }
  const section = (title: string, extra?: HTMLElement) => {
    const hd = h('h3', undefined, title)
    if (extra) hd.append(extra)
    panel.append(hd)
  }
  const detail = h('div', 'fp-urdf-detail')
  const renderDetail = () => {
    detail.replaceChildren()
    if (selected < 0) {
      detail.textContent = tr('3D 화면이나 목록에서 링크를 누르면 선택됩니다.', 'Click a link in the view or in the list to select it.')
      return
    }
    const l = robot.links[selected]
    const pj = l.parentJoint >= 0 ? robot.joints[l.parentJoint] : null
    const add = (k: string, v: string) => {
      const row = h('div')
      row.append(h('b', undefined, k + ' '), document.createTextNode(v))
      detail.append(row)
    }
    add(tr('링크', 'Link'), l.name)
    add(tr('형상', 'Geometry'), `${l.visuals.length} ${tr('외형', 'visual')} · ${l.collisions.length} ${tr('충돌', 'collision')}${l.mass != null ? ` · ${l.mass} kg` : ''}`)
    if (l.info?.length) add(tr('속성', 'Properties'), l.info.join(' · '))
    if (l.gizmos?.length) add(tr('센서·조명', 'Sensors, lights'), l.gizmos.map((g) => `${g.name} (${g.type}${g.kind === 'lidar' && g.range ? `, ${fmt(g.range)} m` : ''})`).join(', '))
    if (pj) {
      add(tr('부모 조인트', 'Parent joint'), `${pj.name} (${pj.kind ?? pj.type}) ← ${pj.parent}`)
      add('xyz / rpy', `${pj.origin.xyz.map(fmt).join(' ')} / ${pj.origin.rpy.map(fmt).join(' ')}`)
      if (isMovable(pj)) add(tr('축', 'Axis'), `${pj.axis.map(fmt).join(' ')}${pj.limit ? ` · ${tr('범위', 'limits')} ${fmt(pj.limit.lower)} … ${fmt(pj.limit.upper)}` : ''}`)
    } else add(tr('부모 조인트', 'Parent joint'), tr('없음 (루트 링크)', 'none (root link)'))
    const kids = l.childJoints.map((jk) => robot.joints[jk].child)
    if (kids.length) add(tr('자식 링크', 'Child links'), kids.join(', '))
  }

  // Summary. SDF adds a `world` root link, hidden links inside multi-axis joints and a pose joint per
  // free body: those are not counted as the file's links and joints.
  const realLinks = opts.format?.counts?.links ?? (sdf ? robot.links.filter((l, k) => k > 0 && !l.virtual).length : robot.links.length)
  const realJoints = opts.format?.counts?.joints ?? (sdf ? robot.joints.filter((j) => j.kind !== 'free' && j.kind !== 'static' && !/::(axis2|pitch|yaw)$/.test(j.name)).length : robot.joints.length)
  const kindName = opts.format?.kind ?? (sdf ? (sdf.kind === 'world' ? tr('월드', 'World') : tr('모델', 'Model')) : tr('로봇', 'Robot'))
  {
    const s = h('div', 'fp-urdf-detail')
    const add = (k: string, v: string) => {
      const row = h('div')
      row.append(h('b', undefined, k + ' '), document.createTextNode(v))
      s.append(row)
    }
    add(kindName, robot.name || tr('(이름 없음)', '(unnamed)'))
    if (sdf) add('SDFormat', `${sdf.version} · ${tr(`모델 ${sdf.models.length} · 조명 ${sdf.lights.length} · 센서 ${sdf.sensors.length}`, `${sdf.models.length} models · ${sdf.lights.length} lights · ${sdf.sensors.length} sensors`)}`)
    add(tr('구성', 'Contents'), tr(`링크 ${realLinks} · 조인트 ${realJoints} · 자유도 ${loaded.dof}`, `${realLinks} links · ${realJoints} joints · ${loaded.dof} DOF`))
    for (const [k, v] of sdf?.world ?? []) add(k, v)
    for (const [k, v] of opts.format?.rows ?? []) add(k, v)
    if (loaded.xacro) {
      const args = Object.entries(loaded.xacro.args)
      add('xacro', args.length ? tr(`인자: ${args.map(([k, v]) => `${k}=${v}`).join(', ')}`, `args: ${args.map(([k, v]) => `${k}=${v}`).join(', ')}`) : tr('펼침', 'expanded'))
    }
    section(kindName)
    panel.append(s)
  }
  section(tr('선택', 'Selection'))
  panel.append(detail)
  renderDetail()

  if (movable.length) {
    const reset = h('button', undefined, tr('자세 초기화', 'Reset pose'))
    reset.addEventListener('click', resetPose, { signal })
    section(tr(`조인트 (${movable.length})`, `Joints (${movable.length})`), reset)
    const holder = h('div')
    for (const jv of movable) {
      const j = jv.joint
      const row = h('div', 'fp-urdf-joint' + (j.mimic ? ' mimic' : ''))
      const name = h('span', 'n', j.name)
      name.title = `${j.name} (${j.type})${j.mimic ? ` — ${tr('따라 움직임', 'mimics')} ${j.mimic.joint} × ${j.mimic.multiplier}${j.mimic.offset ? ` + ${j.mimic.offset}` : ''}` : ''}`
      const val = h('span', 'v')
      const [lo, hi] = jointRange(j)
      const input = h('input')
      input.type = 'range'
      input.min = String(lo)
      input.max = String(hi)
      input.step = String((hi - lo) / 1000 || 0.001)
      input.value = String(values.get(j.name) ?? homePosition(j))
      input.setAttribute('aria-label', j.name)
      if (j.mimic) {
        input.disabled = true
        name.textContent = `${j.name} ⇐ ${j.mimic.joint}`
      }
      input.addEventListener(
        'input',
        () => {
          values.set(j.name, Number(input.value))
          applyPose()
          requestDraw()
        },
        { signal }
      )
      row.addEventListener('click', (e) => {
        if (e.target === input) return
        select(robot.linkIndex.get(j.child)!, 'panel')
      }, { signal })
      row.append(name, val, input)
      jv.slider = input
      jv.value = val
      jv.row = row
      holder.append(row)
    }
    panel.append(holder)
    applyPose()
  }

  // Tree (iterative depth-first, joints between links)
  {
    section(tr(`링크와 조인트 (${realLinks} / ${realJoints})`, `Links and joints (${realLinks} / ${realJoints})`))
    const ul = h('ul', 'fp-urdf-tree')
    const stack: { link: number; depth: number; via?: Joint }[] = [...robot.roots].reverse().map((r) => ({ link: r, depth: 0 }))
    const pad = (d: number) => `${10 + Math.min(d, 14) * 12}px`
    while (stack.length) {
      const { link, depth, via } = stack.pop()!
      // SDF free bodies and static models hang from `world` by a pose joint: shown as a tag on the link.
      const poseJoint = via && (via.kind === 'free' || via.kind === 'static' || via.kind === 'weld') ? via.kind : undefined
      if (via && !poseJoint) {
        const jl = h('li', 'joint')
        jl.style.paddingLeft = pad(depth - 1)
        jl.append(document.createTextNode(`↳ ${via.name}`), h('span', 't', (via.kind ?? via.type) + (via.mimic ? ' · mimic' : '')))
        jl.title = `${via.name} (${via.kind ?? via.type})`
        jl.addEventListener('click', () => select(link, 'panel'), { signal })
        ul.append(jl)
      }
      const l = robot.links[link]
      if (l.virtual) {
        // Inside a multi-axis joint: its axes follow each other on the same level.
        const kids = l.childJoints.map((jk) => robot.joints[jk])
        for (let i = kids.length - 1; i >= 0; i--) stack.push({ link: robot.linkIndex.get(kids[i].child)!, depth, via: kids[i] })
        continue
      }
      const li = h('li')
      li.style.paddingLeft = pad(depth)
      const meshes = l.visuals.filter((v) => v.geometry.type === 'mesh').length
      li.append(document.createTextNode(l.name))
      if (poseJoint) li.append(h('span', 't', poseJoint))
      if (meshes) li.append(h('span', 't', tr(`메시 ${meshes}`, `${meshes} mesh`)))
      li.title = l.name
      li.addEventListener('click', () => select(link, 'panel'), { signal })
      links[link].treeRow = li
      ul.append(li)
      const kids = l.childJoints.map((jk) => robot.joints[jk])
      for (let i = kids.length - 1; i >= 0; i--) stack.push({ link: robot.linkIndex.get(kids[i].child)!, depth: depth + 1, via: kids[i] })
    }
    panel.append(ul)
  }

  // External files and notes
  const list = (title: string, items: { text: string; key?: string; cls?: string }[], into: HTMLElement = panel) => {
    if (!items.length) return
    const hd = h('h3', undefined, title)
    into.append(hd)
    const ul = h('ul', 'fp-urdf-list')
    for (const it of items.slice(0, 500)) {
      const li = h('li', it.cls)
      if (it.key) li.append(h('span', 'k', it.key + ' '))
      li.append(document.createTextNode(it.text))
      ul.append(li)
    }
    if (items.length > 500) ul.append(h('li', undefined, tr(`… 외 ${items.length - 500}개`, `… and ${items.length - 500} more`)))
    into.append(ul)
  }
  // Missing and loaded files: redrawn whenever companion files arrive.
  const filesBox = h('div')
  filesBox.className = 'fp-urdf-files'
  panel.append(filesBox)
  const textureSlots = loaded.textures.map((t) => ({ ...t, done: false }))
  const sideMissing: string[] = []
  const renderFiles = () => {
    filesBox.replaceChildren()
    const missingMeshes = slots.filter((m) => m.state !== 'loaded')
    const missingTextures = textureSlots.filter((t) => !t.done)
    const linkName = (k: number) => robot.links[k].name
    list(
      tr(`불러오지 않은 파일 ${missingMeshes.length + missingTextures.length}`, `Files not loaded ${missingMeshes.length + missingTextures.length}`),
      [
        ...missingMeshes.map((m) => ({
          key: `${linkName(m.link)}${m.kind === 'collision' ? ` (${tr('충돌', 'collision')})` : ''}:`,
          text: m.filename + (m.state === 'failed' ? tr(' — 읽을 수 없음', ' — cannot be read') : m.state === 'loading' ? ' …' : ''),
          cls: m.state === 'failed' ? 'error' : undefined
        })),
        ...missingTextures.map((t) => ({ key: `${t.link} (${tr('텍스처', 'texture')}):`, text: t.filename }))
      ],
      filesBox
    )
    list(tr(`메시가 참조하는 파일 중 없는 것 ${sideMissing.length}`, `Missing side files of meshes ${sideMissing.length}`), sideMissing.map((f) => ({ text: f })), filesBox)
    if (loaded.xacro) {
      list(
        tr(`읽지 못한 include ${loaded.xacro.includes.length}`, `Includes not loaded ${loaded.xacro.includes.length}`),
        loaded.xacro.includes.map((i) => ({ text: i.filename + (i.optional ? tr(' (선택)', ' (optional)') : ''), key: tr(`${i.line}행`, `line ${i.line}`) })),
        filesBox
      )
    }
    if (missingMeshes.length || missingTextures.length || sideMissing.length || loaded.xacro?.includes.length) filesBox.append(h('div', 'fp-urdf-detail', pickHint(tr)))
    const loadedMeshes = slots.filter((m) => m.state === 'loaded')
    list(
      tr(`불러온 메시 ${loadedMeshes.length}`, `Meshes loaded ${loadedMeshes.length}`),
      loadedMeshes.map((m) => ({ key: `${linkName(m.link)}${m.kind === 'collision' ? ` (${tr('충돌', 'collision')})` : ''}:`, text: meshLabel(m.filename, tr) })),
      filesBox
    )
    if (loaded.xacro?.included.length) list(tr(`읽은 include ${loaded.xacro.included.length}`, `Includes loaded ${loaded.xacro.included.length}`), loaded.xacro.included.map((i) => ({ text: i.path })), filesBox)
  }
  renderFiles()
  if (opts.extend) {
    const panelBox = h('div')
    panel.append(panelBox)
    let focused: THREE.Object3D | null = null
    opts.extend({
      robot,
      panelBox,
      stage,
      world,
      linkGroup: (k) => links[k].group,
      scaleOf: localScale,
      gizmo: (id) => gizmoById.get(id),
      select: (k) => select(k, 'panel'),
      onSelect: (cb) => selectListeners.push(cb),
      focusGizmo: (id) => {
        focused?.scale.setScalar(1)
        focused = id ? (gizmoById.get(id) ?? null) : null
        focused?.scale.setScalar(1.8)
        draw()
      },
      list: (title, items, into) => list(title, items, into),
      toggle,
      requestDraw,
      setHomeView: (eye, dir) => (homeView = { eye, dir }),
      onDispose: (fn) => disposers.push(fn)
    })
  }
  if (loaded.xacro) {
    list(
      tr('해석하지 못한 매크로', 'Unresolved macros'),
      loaded.xacro.unresolvedMacros.map((m) => ({ text: `xacro:${m}` }))
    )
  }
  const notes: Note[] = [...(loaded.xacro?.notes ?? []), ...robot.notes]
  list(
    tr(`알림 ${notes.length}`, `Notes ${notes.length}`),
    notes.map((n) => ({ text: n.message, key: n.line ? tr(`${n.line}행`, `line ${n.line}`) : undefined, cls: n.level }))
  )
  opts.format?.extend?.({
    panel,
    setPose: (v) => {
      values.clear()
      for (const [k, x] of v) values.set(k, x)
      for (const jv of movable) if (jv.slider) jv.slider.value = String(values.get(jv.joint.name) ?? homePosition(jv.joint))
      applyPose()
      draw()
    }
  })
  {
    const help = h('div', 'fp-urdf-detail', tr('끌기: 회전 · 오른쪽 끌기/Shift: 이동 · 휠: 확대 · F: 맞추기 · 클릭: 링크 선택', 'Drag: orbit · right-drag/Shift: pan · wheel: zoom · F: fit · click: select a link'))
    help.style.paddingTop = '10px'
    panel.append(help)
  }

  // Banner for meshes that are not drawn (updated as files arrive)
  const banner = h('div', 'fp-urdf-banner')
  const missingIncludes = (loaded.xacro?.includes.length ?? 0) + (sdf?.includes.filter((i) => i.state === 'missing').length ?? 0)
  const updateBanner = () => {
    const nMesh = slots.filter((m) => m.kind === 'visual' && m.state !== 'loaded').length
    const nLoaded = slots.filter((m) => m.kind === 'visual' && m.state === 'loaded').length
    const text = [
      nMesh
        ? tr(
            `메시 ${nMesh}개는 별도 파일이라 반투명 자리표시로 그렸습니다. 📁로 패키지 폴더를 고르거나 끌어다 놓으면 불러옵니다.`,
            `${nMesh} mesh${nMesh === 1 ? ' is a separate file' : 'es are separate files'}, drawn as translucent placeholders: pick the package folder with 📁 or drop it here to load ${nMesh === 1 ? 'it' : 'them'}.`
          )
        : '',
      !nMesh && nLoaded ? tr(`메시 ${nLoaded}개를 불러왔습니다.`, `${nLoaded} mesh${nLoaded === 1 ? '' : 'es'} loaded.`) : '',
      missingIncludes ? tr(`include ${missingIncludes}개를 읽지 못했습니다.`, `${missingIncludes} included file${missingIncludes === 1 ? '' : 's'} not loaded.`) : '',
      notes.some((n) => n.level === 'error') ? tr('문제가 있어 일부를 건너뛰었습니다 — 패널의 알림을 보세요.', 'Some parts were skipped because of problems: see Notes in the panel.') : ''
    ].filter(Boolean)
    banner.textContent = text.join(' ')
    if (text.length) stage.append(banner)
    else banner.remove()
    stage.dataset.meshes = `${nLoaded}/${nLoaded + nMesh}`
  }
  updateBanner()

  // Info
  scene.background = background()
  rebuildGrid()
  const updateInfo = () => {
    // With mesh placeholders the extents are only an estimate.
    const placeholders = slots.some((m) => m.kind === 'visual' && m.state !== 'loaded')
    const ext = `${placeholders ? '≈ ' : ''}${fmtLen(extents.x)} × ${fmtLen(extents.y)} × ${fmtLen(extents.z)} m`
    toolbar.info(
      [
        opts.format?.label ?? (sdf ? `SDF ${sdf.version}${sdf.kind === 'world' ? tr(' 월드', ' world') : ''}` : loaded.xacro ? 'xacro' : 'URDF'),
        robot.name || tr('(이름 없음)', '(unnamed)'),
        tr(`링크 ${realLinks}`, `${realLinks} links`),
        tr(`조인트 ${realJoints}`, `${realJoints} joints`),
        tr(`자유도 ${loaded.dof}`, `${loaded.dof} DOF`),
        ext,
        formatBytes(ctx.bytes.byteLength)
      ].join(' · ')
    )
  }
  updateInfo()

  // Mesh files from companions: each replaces its placeholder in place, so the pose stays.
  const urls = new CompanionUrls(selfPath)
  disposers.push(() => urls.dispose())
  const parsed = new Map<File, Promise<MeshFile | null>>()
  const originals: THREE.Object3D[] = []
  disposers.push(() => {
    for (const o of originals) disposeTree(o)
  })
  const linkMaterials = new Map<Shape, Tintable>()
  const attach = (slot: MeshSlot, mf: MeshFile) => {
    const view = links[slot.link]
    const inst = mf.object.clone(true)
    inst.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.userData.link = slot.link
      if (slot.kind === 'collision') {
        const m = surface(undefined, { collision: true })
        view.materials.push(m)
        mesh.material = m
      } else if (!mf.ownMaterials) {
        // No colours of its own: the URDF material (or the neutral grey), shared by the shape's parts.
        let m = linkMaterials.get(slot.shape)
        if (!m) {
          m = surface(slot.shape.material)
          applyTexture(m as THREE.MeshStandardMaterial, slot.shape.material?.texture)
          linkMaterials.set(slot.shape, m)
          view.materials.push(m)
        }
        mesh.material = m
      } else {
        // Its own materials, cloned so selecting this link tints only this link.
        const own = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((x) => {
          const c = x.clone()
          allMaterials.push(c)
          if ((c as Tintable).emissive) c.userData.baseEmissive = (c as Tintable).emissive.clone()
          if ((c as Tintable).emissive) view.materials.push(c as Tintable)
          return c
        })
        mesh.material = Array.isArray(mesh.material) ? own : own[0]
      }
    })
    const g = new THREE.Group()
    const geo = slot.shape.geometry as FileGeometry
    place(g, slot.shape)
    if (geo.type === 'mesh') g.scale.set(geo.scale[0] || 1, geo.scale[1] || 1, geo.scale[2] || 1)
    g.add(pickSubmesh(inst, geo, (m) => console.warn(m)))
    slot.holder.clear()
    slot.holder.add(g)
    slot.holder.userData.placeholder = false
    if (slot.label) {
      slot.label.el.remove()
      view.labels.splice(view.labels.indexOf(slot.label), 1)
      slot.label = undefined
    }
    slot.state = 'loaded'
  }
  const texLoader = new THREE.TextureLoader()
  const applyTexture = (m: THREE.MeshStandardMaterial, filename: string | undefined) => {
    if (!filename) return
    // data: URLs are textures the reader made itself (MJCF builtin checker and gradient textures)
    const url = /^data:image\//.test(filename) ? filename : urls.url(filename)
    if (!url) return
    const tex = texLoader.load(url, () => requestDraw())
    tex.colorSpace = THREE.SRGBColorSpace
    m.map = tex
    m.needsUpdate = true
    for (const t of textureSlots) if (t.filename === filename) t.done = true
  }
  // URDF <texture> on primitive shapes
  const primitiveTextures = () => {
    for (const l of links)
      for (const o of l.visual.children) {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) continue
        const k = mesh.userData.link as number
        const s = (mesh.userData.shape as Shape | undefined) ?? robot.links[k]?.visuals.find((v) => v.material?.texture && v.geometry.type !== 'mesh')
        const m = mesh.material as THREE.MeshStandardMaterial
        if (s?.material?.texture && !m.map) applyTexture(m, s.material.texture)
      }
  }
  let loading: Promise<void> | null = null
  let again = false
  const loadMeshes = async (): Promise<void> => {
    if (loading) {
      again = true
      return loading
    }
    loading = (async () => {
      do {
        again = false
        let changed = false
        primitiveTextures()
        for (const slot of slots) {
          if (slot.state === 'loaded' || slot.state === 'loading') continue
          // Web URIs (Gazebo Fuel) are never fetched, nor matched to local files.
          if (/^https?:\/\//i.test(slot.filename)) continue
          const c = slot.filename.startsWith('data:') ? inlineMesh(slot.filename) : resolveRef(slot.filename, selfPath)
          if (!c) continue
          if (slot.shape.geometry.type === 'heightmap') {
            const hm = slot.shape.geometry
            slot.state = 'loading'
            const mf = await heightfield(c.file, hm).catch((e: unknown) => {
              console.warn(`sdf: cannot read heightmap ${c.path}:`, (e as Error)?.message ?? e)
              return null
            })
            if (disposed) return
            if (mf) {
              originals.push(mf.object)
              attach(slot, mf)
            } else slot.state = 'failed'
            changed = true
            continue
          }
          let p = parsed.get(c.file)
          if (!p) {
            const before = urls.missing.length
            p = (async () => {
              try {
                const bytes = new Uint8Array(await c.file.arrayBuffer())
                const mf = await parseMeshFile(bytes, c.path, urls, { rosFrame: true, onTextures: () => requestDraw() })
                originals.push(mf.object)
                return mf
              } catch (e) {
                console.warn(`urdf: cannot read mesh ${c.path}:`, (e as Error)?.message ?? e)
                return null
              } finally {
                for (const f of urls.missing.slice(before)) if (!sideMissing.includes(f)) sideMissing.push(f)
              }
            })()
            parsed.set(c.file, p)
          }
          slot.state = 'loading'
          const mf = await p
          if (disposed) return
          if (mf) attach(slot, mf)
          else slot.state = 'failed'
          changed = true
        }
        if (changed) {
          labelCount = links.reduce((n, l) => n + l.labels.length, 0)
          if (!labelCount) labelsBtn?.remove()
          rebuildGrid()
          if (!userMoved) autoFit()
          updateBanner()
          updateInfo()
          renderFiles()
          draw()
        }
      } while (again && !disposed)
    })()
    try {
      await loading
    } finally {
      loading = null
    }
  }
  watchCompanions(ctx, loaded, selfPath, () => {
    // A side file (texture, .mtl) may complete a mesh that already loaded: render again (the pose stays).
    if (sideMissing.length) {
      ctx.rerender?.()
      return
    }
    for (const slot of slots) if (slot.state === 'failed') slot.state = 'missing'
    void loadMeshes()
  }, opts.reload)
  if (companionFiles().length || robot.links.some((l) => l.visuals.some((v) => v.material?.texture?.startsWith('data:') || (v.geometry.type === 'mesh' && v.geometry.filename.startsWith('data:'))))) void loadMeshes()

  controls.listenToKeyEvents(canvas)
  canvas.addEventListener(
    'keydown',
    (e) => {
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        fit()
        draw()
      }
    },
    { signal }
  )
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault(), { signal })

  resize()
  autoFit()
  draw()
  return dispose
}

/** A mesh's label: its file name, or "inline mesh" for geometry carried in the model (data: URLs). */
function meshLabel(filename: string, tr: (ko: string, en: string) => string): string {
  if (filename.startsWith('data:')) return tr('파일 안 메시', 'inline mesh')
  return fileLabel(filename) || tr('메시', 'mesh')
}
/** A mesh the reader built itself (Webots IndexedFaceSet): a `data:model/obj` URL, as a file the mesh
 *  loader reads like a companion. */
const INLINE = new Map<string, { path: string; file: File } | null>()
function inlineMesh(url: string): { path: string; file: File } | null {
  let got = INLINE.get(url)
  if (got !== undefined) return got
  got = null
  const m = /^data:model\/obj(;base64)?,([\s\S]*)$/.exec(url)
  if (m) {
    const text = m[1] ? atob(m[2]) : decodeURIComponent(m[2])
    got = { path: 'inline.obj', file: new File([text], 'inline.obj') }
  }
  if (INLINE.size > 2000) INLINE.clear()
  INLINE.set(url, got)
  return got
}

/** `geo` copied once per rigid transform into one geometry (positions and normals; indices kept). */
function mergeCopies(geo: THREE.BufferGeometry, matrices: THREE.Matrix4[]): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const nor = geo.getAttribute('normal') as THREE.BufferAttribute | undefined
  const idx = geo.getIndex()
  const n = pos.count
  const P = new Float32Array(n * 3 * matrices.length)
  const N = nor ? new Float32Array(n * 3 * matrices.length) : null
  const I = idx ? new Uint32Array(idx.count * matrices.length) : null
  const v = new THREE.Vector3()
  matrices.forEach((m, c) => {
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m)
      P.set([v.x, v.y, v.z], (c * n + i) * 3)
      if (N && nor) {
        v.fromBufferAttribute(nor, i).transformDirection(m)
        N.set([v.x, v.y, v.z], (c * n + i) * 3)
      }
    }
    if (I && idx) for (let i = 0; i < idx.count; i++) I[c * idx.count + i] = idx.getX(i) + c * n
  })
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(P, 3))
  if (N) out.setAttribute('normal', new THREE.BufferAttribute(N, 3))
  if (I) out.setIndex(new THREE.BufferAttribute(I, 1))
  out.computeBoundingBox()
  out.computeBoundingSphere()
  return out
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose?.()
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose()
      mat.dispose()
    }
  })
}

/** A length scale for helpers: the spread of link origins and primitive sizes at the home pose. */
function robotScale(robot: Robot, roots: number[] = robot.roots): number {
  // Links of the subtrees under `roots`.
  const within = new Set<number>()
  for (const todo = [...roots]; todo.length; ) {
    const k = todo.pop()!
    if (within.has(k)) continue
    within.add(k)
    for (const jk of robot.links[k].childJoints) todo.push(robot.linkIndex.get(robot.joints[jk].child)!)
  }
  let maxDim = 0
  for (const l of robot.links.filter((_, k) => within.has(k))) {
    for (const s of [...l.visuals, ...l.collisions]) {
      const g = s.geometry
      let d = 0
      if (g.type === 'box') d = Math.max(...g.size)
      else if (g.type === 'sphere') d = 2 * g.radius
      else if (g.type === 'cylinder' || g.type === 'capsule' || g.type === 'cone') d = Math.max(2 * g.radius, g.length)
      else if (g.type === 'ellipsoid') d = 2 * Math.max(...g.radii)
      else if (g.type === 'heightmap') d = Math.max(...g.size)
      else if (g.type === 'polyline') for (const l of g.lines) d = Math.max(d, l.height, ...l.points.map((p) => Math.hypot(p[0], p[1])))
      maxDim = Math.max(maxDim, d + Math.hypot(...s.origin.xyz))
    }
  }
  // Accumulate joint offsets along each chain.
  const reach = new Map<number, number>()
  let maxReach = 0
  const stack = roots.map((r) => [r, 0] as [number, number])
  while (stack.length) {
    const [k, d] = stack.pop()!
    reach.set(k, d)
    maxReach = Math.max(maxReach, d)
    for (const jk of robot.links[k].childJoints) {
      const j = robot.joints[jk]
      stack.push([robot.linkIndex.get(j.child)!, d + Math.hypot(...j.origin.xyz)])
    }
  }
  const s = Math.max(maxDim, maxReach)
  return s > 0 && Number.isFinite(s) ? s : 0.5
}

function fmt(x: number): string {
  if (Number.isInteger(x)) return String(x)
  return String(Number(x.toFixed(4)))
}
function fmtLen(x: number): string {
  return x >= 10 ? x.toFixed(1) : x >= 1 ? x.toFixed(2) : x.toFixed(3)
}
function formatJointValue(j: Joint, q: number): string {
  if (j.type === 'prismatic') return `${q.toFixed(3)} m`
  if (j.type === 'screw') return `${((q * 180) / Math.PI).toFixed(1)}° · ${(q * (j.pitch ?? 0)).toFixed(3)} m`
  return `${((q * 180) / Math.PI).toFixed(1)}°`
}
