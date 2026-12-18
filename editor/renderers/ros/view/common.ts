/** Shared pieces of the ROS log viewer: styles, element helpers, time formatting, the categorical palette,
 *  HiDPI canvases, message summaries and the expandable message tree. */
import type { ThemeName } from '../../../core/types.ts'
import { isRaw } from '../decode.ts'
import type { Msg } from '../deserialize.ts'
import type { Bag, Topic, Tr } from '../model.ts'
import type { Player } from './player.ts'

export interface ViewCtx {
  bag: Bag
  tr: Tr
  player: Player
  theme(): ThemeName
  signal: AbortSignal
  compact: boolean
  /** Decoded message `i` of `topic` (small cache). */
  decode(topic: Topic, i: number): Promise<Msg>
  /** Numeric columns of a topic (decimated), shared by charts and trajectories. */
  columns(topic: Topic, onProgress?: (f: number) => void): Promise<Columns>
}

/** Numeric leaves of a topic's messages, sampled evenly up to a cap. */
export interface Columns {
  /** Message index of each sample. */
  index: Uint32Array
  times: Float64Array
  paths: string[]
  data: Map<string, Float64Array>
  /** Every message was read (false: decimated). */
  complete: boolean
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

export function button(label: string, title: string, onClick: () => void, cls = 'ros-btn'): HTMLButtonElement {
  const b = el('button', cls, label)
  b.type = 'button'
  b.title = title
  b.setAttribute('aria-label', title)
  b.addEventListener('click', onClick)
  return b
}

/** The fixed-order categorical palette (dataviz reference palette), light and dark steps. */
const SERIES = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
}
export const seriesColor = (theme: ThemeName, i: number) => SERIES[theme][i % 8]

/** Chart inks resolved from the theme (canvas cannot read CSS variables per stroke cheaply). */
export function inks(theme: ThemeName): { text: string; muted: string; grid: string; axis: string; cursor: string; surface: string } {
  const cs = getComputedStyle(document.body)
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback
  return theme === 'dark'
    ? { text: v('--orca-foreground', '#efefef'), muted: v('--orca-muted-foreground', '#9c9c9c'), grid: 'rgba(255,255,255,0.08)', axis: 'rgba(255,255,255,0.25)', cursor: v('--orca-foreground', '#efefef'), surface: v('--orca-background', '#191919') }
    : { text: v('--orca-foreground', '#191919'), muted: v('--orca-muted-foreground', '#666666'), grid: 'rgba(0,0,0,0.07)', axis: 'rgba(0,0,0,0.25)', cursor: v('--orca-foreground', '#191919'), surface: v('--orca-background', '#ffffff') }
}

/** Any CSS colour (oklch, hsl, a variable's value …) as 0…255 sRGB channels, through a 1×1 canvas. */
export function rgbOf(css: string): [number, number, number] {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) return [0, 0, 0]
  g.fillStyle = '#000'
  g.fillStyle = css
  g.fillRect(0, 0, 1, 1)
  const d = g.getImageData(0, 0, 1, 1).data
  return [d[0], d[1], d[2]]
}

/** A canvas that fills its box at the device pixel ratio; `draw` gets CSS-pixel coordinates. */
export class FitCanvas {
  readonly canvas = el('canvas')
  w = 0
  h = 0
  private ro: ResizeObserver | null = null
  constructor(
    box: HTMLElement,
    private readonly draw: (g: CanvasRenderingContext2D, w: number, h: number) => void
  ) {
    box.append(this.canvas)
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.paint())
      this.ro.observe(box)
    }
  }
  paint(): void {
    const box = this.canvas.parentElement
    if (!box) return
    const r = box.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(1, Math.floor(r.width))
    const h = Math.max(1, Math.floor(r.height))
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr)
      this.canvas.height = Math.round(h * dpr)
      this.canvas.style.width = `${w}px`
      this.canvas.style.height = `${h}px`
    }
    this.w = w
    this.h = h
    const g = this.canvas.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    this.draw(g, w, h)
  }
  dispose(): void {
    this.ro?.disconnect()
  }
}

/** "12.345 s" relative to the bag start. */
export function fmtRel(t: number, start: number, digits = 3): string {
  return `${(t - start).toFixed(digits)} s`
}

/** Absolute time: an ISO date for Unix times, else seconds (simulation clocks). */
export function fmtAbs(t: number): string {
  if (t > 1e8 && t < 4e9) return new Date(t * 1000).toISOString().replace('T', ' ').replace('Z', ' UTC')
  return `${t.toFixed(6)} s`
}

export function fmtDuration(s: number): string {
  if (s < 60) return `${s.toFixed(s < 10 ? 2 : 1)} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')} min`
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')} h`
}

export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return String(v)
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(3)
  return Number(v.toPrecision(6)).toString()
}

const isTyped = (v: unknown): v is ArrayLike<number> & { constructor: { name: string } } => ArrayBuffer.isView(v) && !(v instanceof DataView)

function hex(b: Uint8Array, n = 48): string {
  let s = ''
  for (let i = 0; i < Math.min(n, b.length); i++) s += b[i].toString(16).padStart(2, '0') + (i % 2 ? ' ' : '')
  return s.trim() + (b.length > n ? ' …' : '')
}

/** A one-line description of a value (for rows and collapsed tree nodes). */
export function preview(v: unknown, max = 120): string {
  if (v == null) return String(v)
  if (typeof v === 'string') return JSON.stringify(v.length > max ? v.slice(0, max) + '…' : v)
  if (typeof v === 'number') return fmtNum(v)
  if (typeof v === 'boolean') return String(v)
  if (isTyped(v)) return `${v.constructor.name.replace(/Array$/, '').toLowerCase()}[${v.length}]${v.length && v.length <= 8 ? ` [${Array.from(v as ArrayLike<number>, (x) => fmtNum(x)).join(', ')}]` : ''}`
  if (Array.isArray(v)) return `[${v.length}]${v.length && v.length <= 4 && v.every((x) => typeof x !== 'object') ? ` ${JSON.stringify(v)}` : ''}`
  if (isRaw(v)) return `bytes[${v.__raw.length}] ${hex(v.__raw, 16)}`
  const o = v as Record<string, unknown>
  const parts: string[] = []
  let len = 2
  for (const [k, x] of Object.entries(o)) {
    const p = `${k}: ${typeof x === 'object' && x !== null && !isTyped(x) && !Array.isArray(x) ? '{…}' : preview(x, 40)}`
    len += p.length + 2
    parts.push(p)
    if (len > max) {
      parts.push('…')
      break
    }
  }
  return `{${parts.join(', ')}}`
}

/** Log levels of rosgraph_msgs/Log (1,2,4,8,16) and rcl_interfaces/Log (10…50). */
export function logLevel(level: number): { name: string; rank: number } {
  const map: Record<number, [string, number]> = { 1: ['DEBUG', 0], 2: ['INFO', 1], 4: ['WARN', 2], 8: ['ERROR', 3], 16: ['FATAL', 4], 10: ['DEBUG', 0], 20: ['INFO', 1], 30: ['WARN', 2], 40: ['ERROR', 3], 50: ['FATAL', 4] }
  const m = map[level]
  return m ? { name: m[0], rank: m[1] } : { name: String(level), rank: 1 }
}

export const isLogType = (key: string) => key === 'rosgraph_msgs/Log' || key === 'rcl_interfaces/Log' || key === 'foxglove.Log'

/** A short summary of a message for table rows. */
export function summary(topic: Topic, m: Msg): string {
  if (isRaw(m)) return `bytes[${m.__raw.length}] ${hex(m.__raw, 24)}`
  const k = topic.key
  if (isLogType(k)) {
    const lv = logLevel(Number(m.level))
    return `[${lv.name}] ${m.name ? `${String(m.name)}: ` : ''}${String(m.msg ?? m.message ?? '')}`
  }
  if (k === 'std_msgs/String') return String(m.data)
  if (k === 'diagnostic_msgs/DiagnosticArray' && Array.isArray(m.status)) {
    const names = ['OK', 'WARN', 'ERROR', 'STALE']
    return (m.status as Msg[]).map((s) => `${String(s.name)}: ${names[Number(s.level)] ?? s.level} ${s.message ? `(${String(s.message)})` : ''}`).join(' · ')
  }
  const o = { ...m }
  delete o.header
  return preview(o, 160)
}

/** An expandable tree of a decoded message (children built on first open). */
export function messageTree(value: unknown, tr: Tr, label = ''): HTMLElement {
  const root = el('div', 'ros-tree')
  root.append(node(label, value, tr, 0, true))
  return root
}

function node(key: string, v: unknown, tr: Tr, depth: number, open = false): HTMLElement {
  const leaf = (text: string, cls = '') => {
    const d = el('div', 'ros-tree-leaf')
    if (key) d.append(el('span', 'ros-tree-key', `${key}: `))
    d.append(el('span', `ros-tree-val ${cls}`, text))
    return d
  }
  if (v == null || typeof v !== 'object') return leaf(preview(v, 400), typeof v === 'number' ? 'num' : typeof v === 'string' ? 'str' : '')
  if (isRaw(v)) {
    const d = leaf(`bytes[${v.__raw.length}]`, '')
    const why = v.__why.startsWith('missing:') ? tr(`정의 없음: ${v.__why.slice(8)}`, `no definition: ${v.__why.slice(8)}`) : v.__why.startsWith('idl:') ? tr(`지원하지 않는 IDL 구조: ${v.__why.slice(4)}`, `unsupported IDL construct: ${v.__why.slice(4)}`) : v.__why.startsWith('encoding:') ? tr(`지원하지 않는 인코딩 ${v.__why.slice(9)}`, `unsupported encoding ${v.__why.slice(9)}`) : tr('메시지 정의가 없습니다', 'no message definition')
    d.append(el('div', 'ros-tree-note', `${why} — ${tr('바이트로 표시', 'shown as bytes')}`))
    d.append(el('pre', 'ros-hex', hexDump(v.__raw, 512)))
    return d
  }
  if (isTyped(v) && (v.length === 0 || v instanceof Uint8Array)) {
    const d = leaf(preview(v))
    if (v instanceof Uint8Array && v.length > 8) d.append(el('pre', 'ros-hex', hexDump(v, 256)))
    return d
  }
  const entries: [string, unknown][] = isTyped(v) ? Array.from(v as ArrayLike<number>, (x, i) => [`[${i}]`, x] as [string, unknown]) : Array.isArray(v) ? v.map((x, i) => [`[${i}]`, x] as [string, unknown]) : Object.entries(v as Record<string, unknown>)
  const det = el('details', 'ros-tree-node')
  const sum = el('summary')
  if (key) sum.append(el('span', 'ros-tree-key', `${key}: `))
  sum.append(el('span', 'ros-tree-val', preview(v, 80)))
  det.append(sum)
  let built = false
  const build = () => {
    if (built) return
    built = true
    const LIMIT = 200
    for (const [k, x] of entries.slice(0, LIMIT)) det.append(node(k, x, tr, depth + 1))
    if (entries.length > LIMIT) det.append(el('div', 'ros-tree-note', tr(`… 외 ${entries.length - LIMIT}개`, `… and ${entries.length - LIMIT} more`)))
  }
  det.addEventListener('toggle', () => det.open && build())
  if (open) {
    det.open = true
    build()
  }
  return det
}

export function hexDump(b: Uint8Array, max: number): string {
  const lines: string[] = []
  for (let i = 0; i < Math.min(b.length, max); i += 16) {
    const row = b.subarray(i, Math.min(i + 16, b.length))
    const hx = Array.from(row, (x) => x.toString(16).padStart(2, '0')).join(' ')
    const asc = Array.from(row, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')
    lines.push(`${i.toString(16).padStart(6, '0')}  ${hx.padEnd(48)}  ${asc}`)
  }
  if (b.length > max) lines.push(`… ${(b.length - max).toLocaleString()} more bytes`)
  return lines.join('\n')
}

/** Shows the latest message at or before the player time, decoding at most one at a time
 *  (the newest request wins; stale ones are skipped). */
export class Follower {
  private shown = -2
  private want = -1
  private busy = false
  constructor(
    private readonly ctx: ViewCtx,
    public topic: Topic,
    private readonly show: (msg: Msg | null, i: number) => void | Promise<void>,
    private readonly fail: (e: unknown, i: number) => void
  ) {}
  get index(): number {
    return this.shown
  }
  reset(topic?: Topic): void {
    if (topic) this.topic = topic
    this.shown = -2
  }
  update(t: number): void {
    const times = this.topic.times
    let lo = 0
    let hi = this.topic.count
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (times[mid] <= t) lo = mid + 1
      else hi = mid
    }
    this.want = lo - 1
    void this.pump()
  }
  private async pump(): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      while (this.want !== this.shown && !this.ctx.signal.aborted) {
        const i = this.want
        try {
          if (i < 0) await this.show(null, i)
          else await this.show(await this.ctx.decode(this.topic, i), i)
        } catch (e) {
          this.fail(e, i)
        }
        this.shown = i
      }
    } finally {
      this.busy = false
    }
  }
}

export const CSS = `
.ros-app [hidden] { display: none !important; }
.ros-app { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.ros-main { flex: 1 1 auto; min-height: 0; overflow: auto; }
.ros-btn { font: inherit; font-size: 12px; color: var(--orca-secondary-foreground, inherit); background: var(--orca-secondary, #eee);
  border: 1px solid var(--orca-input, var(--orca-border, #ccc)); border-radius: var(--orca-radius, 6px); min-height: 24px; min-width: 26px; padding: 0 6px; cursor: pointer; }
.ros-btn:hover { background: var(--orca-accent, #e4e4e4); }
.ros-btn:focus-visible, .ros-app select:focus-visible, .ros-app input:focus-visible { outline: 2px solid var(--orca-ring, #48f); outline-offset: 1px; }
.ros-btn[aria-pressed="true"] { background: var(--orca-primary, #333); color: var(--orca-primary-foreground, #fff); }
.ros-app select, .ros-app input[type="search"] { font: inherit; font-size: 12px; color: inherit; background: var(--orca-background, #fff);
  border: 1px solid var(--orca-input, var(--orca-border, #ccc)); border-radius: var(--orca-radius, 6px); min-height: 24px; padding: 0 4px; max-width: 100%; }
.ros-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(420px, 100%), 1fr)); gap: 8px; padding: 8px; box-sizing: border-box; }
.ros-panel { display: flex; flex-direction: column; min-width: 0; height: 320px; border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 8px);
  background: var(--orca-card, transparent); overflow: hidden; }
.ros-panel.wide { grid-column: 1 / -1; height: 360px; }
.ros-panel-head { flex: none; display: flex; align-items: center; gap: 4px; padding: 3px 4px 3px 8px; border-bottom: 1px solid var(--orca-border, #ddd); min-width: 0; }
.ros-panel-kind { font-size: 11px; font-weight: 600; color: var(--orca-muted-foreground, #666); white-space: nowrap; }
.ros-panel-head select { min-width: 0; flex: 0 1 auto; }
.ros-panel-head .ros-fill { flex: 1 1 auto; }
.ros-panel-head .ros-btn { min-width: 22px; min-height: 22px; padding: 0 4px; }
.ros-panel-body { position: relative; flex: 1 1 auto; min-height: 0; }
.ros-panel-body > canvas { position: absolute; inset: 0; display: block; }
.ros-panel-foot { flex: none; font-size: 11px; color: var(--orca-muted-foreground, #666); padding: 2px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-top: 1px solid var(--orca-border, #ddd); font-variant-numeric: tabular-nums; }
.ros-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 12px; color: var(--orca-muted-foreground, #666); font-size: 12px; pointer-events: none; }
.ros-legend { position: absolute; left: 52px; right: 8px; top: 4px; display: flex; flex-wrap: wrap; gap: 2px 10px; font-size: 11px; pointer-events: none; }
.ros-legend span { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.ros-legend i { width: 10px; height: 2px; border-radius: 1px; display: inline-block; }
.ros-tip { position: absolute; pointer-events: none; z-index: 2; background: var(--orca-popover, var(--orca-card, #fff)); color: var(--orca-popover-foreground, inherit);
  border: 1px solid var(--orca-border, #ccc); border-radius: 6px; padding: 4px 6px; font-size: 11px; line-height: 1.4; white-space: nowrap; box-shadow: 0 2px 8px rgba(0,0,0,.2); font-variant-numeric: tabular-nums; }
.ros-tip i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; margin-right: 4px; }
.ros-fields { position: relative; }
.ros-fields > summary { list-style: none; cursor: pointer; font-size: 12px; padding: 1px 6px; border: 1px solid var(--orca-input, var(--orca-border, #ccc)); border-radius: var(--orca-radius, 6px); white-space: nowrap; }
.ros-fields > summary::-webkit-details-marker { display: none; }
.ros-fields-list { position: absolute; z-index: 5; right: 0; top: 100%; margin-top: 2px; max-height: 260px; overflow: auto; min-width: 240px; padding: 4px;
  background: var(--orca-popover, var(--orca-card, #fff)); color: var(--orca-popover-foreground, inherit); border: 1px solid var(--orca-border, #ccc); border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,.25); }
.ros-fields-list label { display: flex; gap: 6px; align-items: center; font-size: 12px; padding: 1px 2px; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.ros-timeline { flex: none; display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-top: 1px solid var(--orca-border, #ddd); background: var(--orca-card, #fafafa); flex-wrap: wrap; }
.ros-timeline .ros-time { font-variant-numeric: tabular-nums; font-size: 12px; white-space: nowrap; min-width: 150px; }
.ros-scrub { position: relative; flex: 1 1 240px; height: 28px; min-width: 160px; cursor: pointer; touch-action: none; }
.ros-scrub canvas { position: absolute; inset: 0; }
.ros-overview { padding: 12px; display: flex; flex-direction: column; gap: 12px; }
.ros-overview h3 { margin: 0 0 6px; font-size: 13px; }
.ros-kv { display: grid; grid-template-columns: max-content 1fr; gap: 2px 16px; font-size: 12px; }
.ros-kv dt { color: var(--orca-muted-foreground, #666); }
.ros-kv dd { margin: 0; font-variant-numeric: tabular-nums; word-break: break-word; }
.ros-notes { margin: 0; padding-left: 18px; font-size: 12px; color: var(--orca-muted-foreground, #666); }
.ros-table { border-collapse: collapse; font-size: 12px; width: 100%; }
.ros-table th, .ros-table td { text-align: left; padding: 3px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); vertical-align: top; }
.ros-table th { position: sticky; top: 0; background: var(--orca-card, #fafafa); font-weight: 600; z-index: 1; }
.ros-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
.ros-table code { font-size: 11px; }
.ros-def-none { color: var(--orca-destructive, #c33); }
.ros-msgs { position: absolute; inset: 0; display: flex; flex-direction: column; }
.ros-msgs-bar { flex: none; display: flex; gap: 4px; padding: 4px; align-items: center; }
.ros-msgs-bar input { flex: 1 1 auto; min-width: 0; }
.ros-msgs-split { flex: 1 1 auto; min-height: 0; display: flex; }
.ros-msgs-list { flex: 1 1 50%; overflow: auto; min-width: 0; border-right: 1px solid var(--orca-border, #ddd); }
.ros-msgs-detail { flex: 1 1 50%; overflow: auto; min-width: 0; padding: 4px 6px; }
.ros-row { display: flex; gap: 8px; padding: 1px 6px; font-size: 12px; cursor: pointer; white-space: nowrap; }
.ros-row:hover { background: var(--orca-accent, rgba(127,127,127,.12)); }
.ros-row[aria-current="true"] { background: var(--orca-primary, #333); color: var(--orca-primary-foreground, #fff); }
.ros-row .t { flex: none; font-variant-numeric: tabular-nums; opacity: .75; }
.ros-row .s { overflow: hidden; text-overflow: ellipsis; }
.ros-row.lv2 .s::before { content: "⚠ "; } .ros-row.lv3 .s::before, .ros-row.lv4 .s::before { content: "⛔ "; }
.ros-row.lv3 .s, .ros-row.lv4 .s { font-weight: 600; }
.ros-tree { font: 12px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace; }
.ros-tree details > :not(summary) { margin-left: 14px; }
.ros-tree summary { cursor: pointer; white-space: nowrap; }
.ros-tree-leaf { white-space: nowrap; padding-left: 12px; }
.ros-tree-key { color: var(--orca-muted-foreground, #666); }
.ros-tree-val.num { color: #257de0; } .ros-tree-val.str { color: #008a17; }
:root:not(.light) .ros-tree-val.num { color: #6fb0f5; } :root:not(.light) .ros-tree-val.str { color: #4cc864; }
.ros-tree-note { font-size: 11px; color: var(--orca-muted-foreground, #666); white-space: normal; padding-left: 12px; }
.ros-hex { margin: 2px 0 4px 12px; font-size: 11px; opacity: .85; white-space: pre; }
.ros-img-meta { position: absolute; left: 6px; bottom: 4px; font-size: 11px; padding: 1px 5px; border-radius: 4px; background: rgba(0,0,0,.55); color: #fff; pointer-events: none; font-variant-numeric: tabular-nums; }
.ros-tf { position: absolute; inset: 0; overflow: auto; padding: 6px 8px; font: 12px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: pre; }
.ros-progress { position: absolute; left: 8px; right: 8px; bottom: 6px; height: 3px; border-radius: 2px; background: var(--orca-border, #ddd); overflow: hidden; pointer-events: none; }
.ros-progress > i { display: block; height: 100%; background: var(--orca-primary, #333); width: 0; }
@media (max-width: 600px) {
  .ros-panel { height: 260px; }
  .ros-timeline .ros-time { min-width: 0; }
  .ros-msgs-split { flex-direction: column; }
  .ros-msgs-list { border-right: 0; border-bottom: 1px solid var(--orca-border, #ddd); }
}
`
