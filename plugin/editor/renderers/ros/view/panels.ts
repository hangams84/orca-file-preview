/** Panel kinds, which topics each one can show, the automatic first layout, and the panel frame (header
 *  with the kind, a topic picker, move / widen / close buttons; body; footer). */
import type { Topic } from '../model.ts'
import { decodable } from '../decode.ts'
import { PRIMITIVES } from '../msgdef.ts'
import { button, el, isLogType, type ViewCtx } from './common.ts'
import { IMAGE_KEYS } from './image.ts'
import { TF_KEYS } from './tf.ts'
import { TRAJ_KEYS } from './traj.ts'

export type PanelKind = 'image' | 'plot' | 'scan' | 'cloud' | 'traj' | 'tf' | 'table'

export interface PanelEnv {
  ctx: ViewCtx
  topic: Topic
  body: HTMLElement
  /** Header slot for the panel's own controls (the chart's field picker). */
  tools: HTMLElement
  foot: HTMLElement
  fields?: string[]
}

export interface PanelImpl {
  update(t: number): void
  dispose(): void
  theme?(): void
  fields?(): string[]
}

export interface PanelSpec {
  id: number
  kind: PanelKind
  topic: number
  fields?: string[]
  wide?: boolean
}

export const KIND_LABEL: Record<PanelKind, [string, string]> = {
  image: ['이미지', 'Image'],
  plot: ['차트', 'Chart'],
  scan: ['레이저 스캔', 'Laser scan'],
  cloud: ['점군 3D', 'Point cloud 3D'],
  traj: ['궤적', 'Trajectory'],
  tf: ['TF 트리', 'TF tree'],
  table: ['메시지 표', 'Messages']
}

const NUMERIC = new Set([...PRIMITIVES].filter((p) => !['string', 'wstring', 'wchar', 'bool'].includes(p)))

/** True when the type has a numeric field outside byte arrays (charts make sense). */
export function hasNumeric(topic: Topic): boolean {
  if (!decodable(topic)) return false
  if (topic.encoding === 'json' || topic.encoding === 'protobuf') return true
  const reg = topic.registry
  if (!reg) return false
  const seen = new Set<string>()
  const walk = (name: string, depth: number): boolean => {
    if (seen.has(name) || depth > 6) return false
    seen.add(name)
    const def = reg.get(name)
    if (!def) return false
    for (const f of def.fields) {
      if (name === reg.root && f.name === 'header') continue
      if (f.complex) {
        if (walk(f.type, depth + 1)) return true
      } else if (NUMERIC.has(f.type) && !(f.array !== 'none' && ['uint8', 'byte', 'char', 'int8'].includes(f.type))) return true
    }
    return false
  }
  return walk(reg.root, 0)
}

/** The panel kinds a topic can be shown in, the best first. */
export function kindsFor(topic: Topic): PanelKind[] {
  const out: PanelKind[] = []
  const k = topic.key
  if (decodable(topic)) {
    if (IMAGE_KEYS.has(k)) out.push('image')
    if (k === 'sensor_msgs/LaserScan') out.push('scan')
    if (k === 'sensor_msgs/PointCloud2') out.push('cloud')
    if (TRAJ_KEYS.has(k)) out.push('traj')
    if (TF_KEYS.has(k)) out.push('tf')
    const special = out.length > 0 && k !== 'nav_msgs/Odometry' && k !== 'geometry_msgs/PoseStamped'
    if (!special && !isLogType(k) && hasNumeric(topic)) out.push('plot')
  }
  out.push('table')
  return out
}

/** A first layout: pictures, the cloud, a scan, a trajectory, charts of the main sensors, the log. */
export function autoLayout(topics: Topic[], compact: boolean): PanelSpec[] {
  const used = new Set<string>()
  const out: PanelSpec[] = []
  const add = (t: Topic | undefined, kind: PanelKind) => {
    if (!t || !t.count || used.has(`${kind}:${t.id}`) || !kindsFor(t).includes(kind)) return
    used.add(`${kind}:${t.id}`)
    out.push({ id: out.length + 1, kind, topic: t.id })
  }
  const by = (pred: (t: Topic) => boolean) => topics.filter((t) => t.count && pred(t))
  for (const t of by((t) => /Image$|CompressedVideo$|RawImage$/.test(t.key) && t.key !== 'nav_msgs/OccupancyGrid').slice(0, 3)) add(t, 'image')
  add(by((t) => t.key === 'sensor_msgs/PointCloud2')[0], 'cloud')
  add(by((t) => t.key === 'sensor_msgs/LaserScan')[0], 'scan')
  add(by((t) => t.key === 'nav_msgs/Odometry')[0] ?? by((t) => /PoseStamped$|PoseWithCovarianceStamped$/.test(t.key))[0] ?? by((t) => t.key === 'nav_msgs/Path')[0], 'traj')
  const charts = [...by((t) => t.key === 'sensor_msgs/Imu'), ...by((t) => t.key === 'sensor_msgs/JointState'), ...by((t) => t.key === 'nav_msgs/Odometry'), ...by((t) => kindsFor(t)[0] === 'plot')]
  let n = 0
  for (const t of charts) {
    if (n >= 2) break
    const before = out.length
    add(t, 'plot')
    if (out.length > before) n++
  }
  add(by((t) => isLogType(t.key))[0], 'table')
  add(by((t) => t.key === 'nav_msgs/OccupancyGrid')[0], 'image')
  add(by((t) => TF_KEYS.has(t.key))[0], 'tf')
  if (!out.length) add(topics.find((t) => t.count), 'table')
  // anything else still unseen: messages table of the first remaining topic
  if (out.length < 3) for (const t of topics) if (out.length < 4) add(t, kindsFor(t)[0])
  return out.slice(0, compact ? 6 : 12)
}

export async function createPanel(kind: PanelKind, env: PanelEnv): Promise<PanelImpl> {
  switch (kind) {
    case 'image':
      return (await import('./image.ts')).imagePanel(env)
    case 'plot':
      return (await import('./plot.ts')).plotPanel(env)
    case 'scan':
      return (await import('./scan.ts')).scanPanel(env)
    case 'cloud':
      return (await import('./cloud.ts')).cloudPanel(env)
    case 'traj':
      return (await import('./traj.ts')).trajPanel(env)
    case 'tf':
      return (await import('./tf.ts')).tfPanel(env)
    case 'table':
      return (await import('./table.ts')).tablePanel(env)
  }
}

export interface PanelFrame {
  el: HTMLElement
  spec: PanelSpec
  impl: PanelImpl | null
  dispose(): void
}

/** Builds a panel frame and its content. `actions` move / close / widen / change topic. */
export function panelFrame(
  ctx: ViewCtx,
  spec: PanelSpec,
  actions: { move(dir: -1 | 1): void; close(): void; widen(): void; retopic(topic: number): void }
): PanelFrame {
  const { tr, bag } = ctx
  const topic = bag.topics[spec.topic]
  const box = el('section', `ros-panel${spec.wide ? ' wide' : ''}`)
  box.dataset.kind = spec.kind
  box.dataset.topic = topic.name
  const head = el('div', 'ros-panel-head')
  const kind = el('span', 'ros-panel-kind', tr(...KIND_LABEL[spec.kind]))
  const pick = el('select')
  pick.title = tr('토픽', 'Topic')
  pick.setAttribute('aria-label', `${tr(...KIND_LABEL[spec.kind])}: ${tr('토픽', 'Topic')}`)
  for (const t of bag.topics) {
    if (!t.count || !kindsFor(t).includes(spec.kind)) continue
    const o = el('option', undefined, `${t.name}`)
    o.value = String(t.id)
    o.title = t.type
    pick.append(o)
  }
  pick.value = String(spec.topic)
  pick.addEventListener('change', () => actions.retopic(Number(pick.value)))
  const tools = el('span')
  const fill = el('span', 'ros-fill')
  const name = (ko: string, en: string) => `${tr(ko, en)} — ${tr(...KIND_LABEL[spec.kind])} ${topic.name}`
  head.append(
    kind,
    pick,
    fill,
    tools,
    button('◀', name('앞으로 옮기기', 'Move earlier'), () => actions.move(-1)),
    button('▶', name('뒤로 옮기기', 'Move later'), () => actions.move(1)),
    button(spec.wide ? '⇥' : '⇔', name(spec.wide ? '보통 너비' : '넓게', spec.wide ? 'Normal width' : 'Full width'), () => actions.widen()),
    button('✕', name('패널 닫기', 'Close panel'), () => actions.close())
  )
  const body = el('div', 'ros-panel-body')
  const foot = el('div', 'ros-panel-foot')
  box.append(head, body, foot)
  const frame: PanelFrame = {
    el: box,
    spec,
    impl: null,
    dispose: () => {
      try {
        frame.impl?.dispose()
      } catch {
        // ignore
      }
      frame.impl = null
    }
  }
  void createPanel(spec.kind, { ctx, topic, body, tools, foot, fields: spec.fields })
    .then((impl) => {
      if (ctx.signal.aborted || !box.isConnected) return impl.dispose()
      frame.impl = impl
      box.dataset.state = 'ready'
      impl.update(ctx.player.t)
    })
    .catch((e: unknown) => {
      body.append(el('div', 'ros-empty', String((e as Error)?.message ?? e)))
      box.dataset.state = 'error'
    })
  return frame
}
