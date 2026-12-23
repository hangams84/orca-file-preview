/** The toolpath a G-code program describes, in typed arrays: one entry per straight segment (arcs are
 *  split into segments), in program order. Shared by the 3D-printing and the CNC dialects. */

export type Dialect = 'printer' | 'fanuc' | 'linuxcnc' | 'sinumerik' | 'heidenhain' | 'generic'

/** Segment kinds. A printer travel and a CNC rapid share 0; extrusion and cutting share 1. */
export const K_MOVE = 0
export const K_WORK = 1

/** Canonical printer features (slicer labels map onto these, see canonFeature). Index = colour slot. */
export const PRINT_FEATURES = [
  'Travel',
  'Outer wall',
  'Inner wall',
  'Overhang wall',
  'Sparse infill',
  'Solid infill',
  'Top surface',
  'Bottom surface',
  'Bridge',
  'Gap fill',
  'Ironing',
  'Skirt / brim',
  'Support',
  'Support interface',
  'Prime tower',
  'Custom',
  'Other'
] as const
export const PRINT_FEATURES_KO: Record<string, string> = {
  Travel: '이동',
  'Outer wall': '외벽',
  'Inner wall': '내벽',
  'Overhang wall': '오버행 벽',
  'Sparse infill': '내부 채움',
  'Solid infill': '솔리드 채움',
  'Top surface': '윗면',
  'Bottom surface': '아랫면',
  Bridge: '브리지',
  'Gap fill': '틈 채움',
  Ironing: '다림질',
  'Skirt / brim': '스커트 / 브림',
  Support: '서포트',
  'Support interface': '서포트 접촉면',
  'Prime tower': '프라임 타워',
  Custom: '사용자 코드',
  Other: '기타'
}
export const FEATURE_COLORS = [
  '#3f7fbf', // travel
  '#f28c28', // outer wall
  '#ffd23f', // inner wall
  '#2f6fdf', // overhang
  '#b03a2e', // sparse infill
  '#9b59b6', // solid infill
  '#e74c3c', // top surface
  '#7d3c98', // bottom surface
  '#5dade2', // bridge
  '#ffffff', // gap fill
  '#ff9bd2', // ironing
  '#1abc9c', // skirt
  '#27ae60', // support
  '#82e0aa', // support interface
  '#c39bd3', // prime tower
  '#5d6d7e', // custom
  '#aab7b8' // other
]

/** CNC motion classes (feature slot for CNC programs). */
export const CNC_FEATURES = ['Rapid', 'Linear', 'Arc', 'Drill cycle', 'Plunge'] as const
export const CNC_FEATURES_KO: Record<string, string> = { Rapid: '급속 이송', Linear: '직선 절삭', Arc: '원호 절삭', 'Drill cycle': '드릴 사이클', Plunge: '플런지' }
export const CNC_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#e67e22']

/** Tool / extruder palette (CNC tools and printer extruders without a known filament colour). */
export const TOOL_COLORS = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#fabed4', '#469990', '#dcbeff', '#9a6324', '#fffac8', '#800000', '#aaffc3', '#808000']

/** Maps a slicer's feature label (`;TYPE:`, `; FEATURE:`, `; feature …`) onto PRINT_FEATURES. */
export function canonFeature(label: string): number {
  const s = label.trim().toLowerCase().replace(/[_-]+/g, ' ')
  if (!s) return 16
  if (/overhang/.test(s)) return 3
  if (/support/.test(s)) return /interface|transition|roof|floor/.test(s) ? 13 : 12
  if (/^(external perimeter|wall outer|outer wall|outer perimeter|perimeter outer|external wall)$/.test(s) || /outer|external/.test(s) && /wall|perimeter/.test(s)) return 1
  if (/^(perimeter|wall inner|inner wall|inner perimeter|wall)$/.test(s) || /wall|perimeter|shell/.test(s)) return 2
  if (/bridge/.test(s)) return 8
  if (/top/.test(s)) return 6
  if (/bottom/.test(s)) return 7
  if (/gap/.test(s)) return 9
  if (/ironing/.test(s)) return 10
  if (/skirt|brim|draft shield/.test(s)) return 11
  if (/prime|wipe tower|purge|tower/.test(s)) return 14
  if (/^skin$|solid/.test(s)) return 5
  if (/infill|^fill$|sparse/.test(s)) return 4
  if (/custom|start|end|gcode/.test(s)) return 15
  return 16
}

export interface Layer {
  /** Z of the layer's first extrusion (mm). */
  z: number
  /** Layer height (mm): from a slicer comment, else the step from the previous layer. */
  height: number
  /** First segment of the layer. */
  start: number
  /** The source line where the layer starts. */
  line: number
}

export interface Tool {
  /** T number as written (CNC: 1 for T1/T0101; printers: extruder index). */
  id: number
  /** Comment or name (`(T1 6mm endmill)`, Sinumerik `T="NAME"`). */
  name: string
  /** First line that selects it. */
  line: number
  segments: number
  /** Cutting/extrusion path length (mm). */
  workLength: number
  /** Filament length extruded (mm), printers. */
  filament: number
  spindle: [number, number]
  feed: [number, number]
  /** Colour (#rrggbb) when the file names one (filament colours), else empty. */
  color: string
}

export interface Marker {
  x: number
  y: number
  z: number
  line: number
  label: string
}

export interface Warning {
  line: number
  text: string
  ko: string
  count: number
}

export interface Toolpath {
  dialect: Dialect
  lathe: boolean
  /** Segments: positions (6 floats each: x0 y0 z0 x1 y1 z1, mm). */
  count: number
  pos: Float32Array
  kind: Uint8Array
  feature: Uint8Array
  tool: Uint8Array
  layer: Uint32Array
  line: Uint32Array
  feed: Float32Array
  width: Float32Array
  fan: Uint8Array
  temp: Uint16Array
  /** Cumulative time (s) at the end of each segment. */
  time: Float32Array
  layers: Layer[]
  tools: Tool[]
  markers: Marker[]
  warnings: Warning[]
  /** Raw feature labels seen per canonical slot (printers), for the legend. */
  featureLabels: string[][]
  stats: Stats
  /** Lines executed and lines in the program. */
  linesRun: number
  /** True when segments were merged to fit the budget (large files). */
  decimated: boolean
}

export interface Stats {
  units: 'mm' | 'inch' | 'mixed'
  workLength: number
  moveLength: number
  filament: number
  retractions: number
  toolChanges: number
  /** Computed time (s) from feeds (and the rapid-rate assumption for CNC). */
  time: number
  rapidRate: number
  workBox: [number, number, number, number, number, number] | null
  allBox: [number, number, number, number, number, number] | null
  workOffsets: string[]
  feedRange: [number, number]
  spindleRange: [number, number]
  arcs: number
  cycles: number
  dwell: number
  planes: string[]
}

/** A growable segment store. */
export class SegmentStore {
  count = 0
  cap: number
  pos: Float32Array
  kind: Uint8Array
  feature: Uint8Array
  tool: Uint8Array
  layer: Uint32Array
  line: Uint32Array
  feed: Float32Array
  width: Float32Array
  fan: Uint8Array
  temp: Uint16Array
  time: Float32Array
  constructor(cap = 4096) {
    this.cap = cap
    this.pos = new Float32Array(cap * 6)
    this.kind = new Uint8Array(cap)
    this.feature = new Uint8Array(cap)
    this.tool = new Uint8Array(cap)
    this.layer = new Uint32Array(cap)
    this.line = new Uint32Array(cap)
    this.feed = new Float32Array(cap)
    this.width = new Float32Array(cap)
    this.fan = new Uint8Array(cap)
    this.temp = new Uint16Array(cap)
    this.time = new Float32Array(cap)
  }
  private grow(): void {
    const cap = Math.ceil(this.cap * 1.5)
    const g = <T extends Float32Array | Uint8Array | Uint32Array | Uint16Array>(a: T, n: number): T => {
      const b = new (a.constructor as new (n: number) => T)(n)
      b.set(a)
      return b
    }
    this.pos = g(this.pos, cap * 6)
    this.kind = g(this.kind, cap)
    this.feature = g(this.feature, cap)
    this.tool = g(this.tool, cap)
    this.layer = g(this.layer, cap)
    this.line = g(this.line, cap)
    this.feed = g(this.feed, cap)
    this.width = g(this.width, cap)
    this.fan = g(this.fan, cap)
    this.temp = g(this.temp, cap)
    this.time = g(this.time, cap)
    this.cap = cap
  }
  push(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, kind: number, feature: number, tool: number, layer: number, line: number, feed: number, width: number, fan: number, temp: number, time: number): void {
    if (this.count === this.cap) this.grow()
    const i = this.count++
    const p = i * 6
    const pos = this.pos
    pos[p] = x0
    pos[p + 1] = y0
    pos[p + 2] = z0
    pos[p + 3] = x1
    pos[p + 4] = y1
    pos[p + 5] = z1
    this.kind[i] = kind
    this.feature[i] = feature
    this.tool[i] = tool
    this.layer[i] = layer
    this.line[i] = line
    this.feed[i] = feed
    this.width[i] = width
    this.fan[i] = fan
    this.temp[i] = temp
    this.time[i] = time
  }
  /** Trimmed views (no copy). */
  views(): Pick<Toolpath, 'count' | 'pos' | 'kind' | 'feature' | 'tool' | 'layer' | 'line' | 'feed' | 'width' | 'fan' | 'temp' | 'time'> {
    const n = this.count
    return {
      count: n,
      pos: this.pos.subarray(0, n * 6),
      kind: this.kind.subarray(0, n),
      feature: this.feature.subarray(0, n),
      tool: this.tool.subarray(0, n),
      layer: this.layer.subarray(0, n),
      line: this.line.subarray(0, n),
      feed: this.feed.subarray(0, n),
      width: this.width.subarray(0, n),
      fan: this.fan.subarray(0, n),
      temp: this.temp.subarray(0, n),
      time: this.time.subarray(0, n)
    }
  }
}

/** Seconds as `1 h 02 m 03 s`. */
export function formatDuration(s: number): string {
  if (!isFinite(s) || s < 0) return '—'
  s = Math.round(s)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (d) return `${d} d ${h} h ${String(m).padStart(2, '0')} m`
  if (h) return `${h} h ${String(m).padStart(2, '0')} m ${String(sec).padStart(2, '0')} s`
  if (m) return `${m} m ${String(sec).padStart(2, '0')} s`
  return `${sec} s`
}

/** Slicer time strings: `1h 2m 3s`, `1d 2h 3m 4s`, `01:02:03`, plain seconds. */
export function parseDuration(text: string): number | null {
  const t = text.trim()
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  const hms = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(t)
  if (hms) return +hms[1] * 3600 + +hms[2] * 60 + +hms[3]
  let total = 0
  let any = false
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(d|h|m|s)\b/gi)) {
    any = true
    const v = Number(m[1])
    const u = m[2].toLowerCase()
    total += u === 'd' ? v * 86400 : u === 'h' ? v * 3600 : u === 'm' ? v * 60 : v
  }
  return any ? total : null
}
