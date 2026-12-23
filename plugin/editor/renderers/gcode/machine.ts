/** Runs a G-code program and records the toolpath (model.ts). One machine for every dialect:
 *  - 3D printers (Marlin, Klipper, RepRapFirmware; slicer comments for features and layers): G0/G1 with E,
 *    G2/G3 (I/J and R), G90/G91, M82/M83, G92, G20/G21, firmware retraction G10/G11, T tool changes,
 *    M104/M109 temperatures, M106/M107 fans;
 *  - Fanuc-style ISO (`O` programs, M98/M99 and G65 calls, `#` variables, IF/GOTO, WHILE/DO/END,
 *    canned cycles G73/G76/G81–G89 expanded with G98/G99), LinuxCNC RS274NGC (`O` subroutines and
 *    loops, numbered and named parameters), Siemens Sinumerik (R parameters, DEF variables,
 *    IF/WHILE/FOR/LOOP/REPEAT, labels and GOTOF/GOTOB, CR=/AR=/CIP/CT arcs, AC()/IC(), TRANS/ATRANS/ROT/
 *    AROT frames, drilling cycles CYCLE81–89 and HOLES1/2 expanded, other cycles as markers), and
 *    Heidenhain conversational (L, CC, C, CR, CT, TOOL CALL, LBL/CALL LBL);
 *  - lathes (G18, X as diameter, U/W): drawn in the XZ plane.
 *  Everything it cannot draw faithfully is listed as a warning, never silently drawn wrong. */
import { evaluate, type Scope } from './expr.ts'
import { canonFeature, K_MOVE, K_WORK, SegmentStore, type Dialect, type Layer, type Marker, type Stats, type Tool, type Toolpath, type Warning } from './model.ts'

export interface Program {
  readonly count: number
  line(i: number): string
}

/** Lines of a text, by offsets (no array of strings for large files). */
export class TextProgram implements Program {
  readonly count: number
  private starts: Uint32Array
  constructor(readonly text: string) {
    let n = 1
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++
    const starts = new Uint32Array(n + 1)
    let k = 1
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts[k++] = i + 1
    starts[n] = text.length + 1
    this.starts = starts
    // a trailing newline does not make an extra empty line
    this.count = n > 1 && starts[n - 1] === text.length + 0 && text.endsWith('\n') ? n - 1 : n
  }
  line(i: number): string {
    let e = this.starts[i + 1] - 1
    if (e > this.text.length) e = this.text.length
    if (e > 0 && this.text.charCodeAt(e - 1) === 13) e--
    return this.text.slice(this.starts[i], Math.max(this.starts[i], e))
  }
}

export interface RunOptions {
  dialect: Dialect
  lathe?: boolean
  /** Merge collinear (and, with minLength, short) neighbouring segments: large files. */
  decimate?: boolean
  minLength?: number
  /** CNC rapid traverse rate assumed for the time estimate (mm/min). */
  rapidRate?: number
  filamentDiameter?: number
  /** Printer files with slicer layer comments: layers follow them, else Z changes. */
  layerComments?: boolean
  /** Filament / extruder colours from the file's settings. */
  toolColors?: string[]
  /** Stop after this many executed blocks (loops). */
  maxBlocks?: number
  /** Stop after this many segments. */
  maxSegments?: number
}

const DEG = Math.PI / 180

/** Word letters A..Z as indices. */
const L = (c: string) => c.charCodeAt(0) - 65
const A_ = L('A'), B_ = L('B'), C_ = L('C'), D_ = L('D'), E_ = L('E'), F_ = L('F'), H_ = L('H'), I_ = L('I'), J_ = L('J'), K_ = L('K'), L_ = L('L'), P_ = L('P'), Q_ = L('Q'), R_ = L('R'), S_ = L('S'), T_ = L('T'), U_ = L('U'), V_ = L('V'), W_ = L('W'), X_ = L('X'), Y_ = L('Y'), Z_ = L('Z')
const AXES_MASK = (1 << X_) | (1 << Y_) | (1 << Z_)
const LATHE_INC_MASK = (1 << U_) | (1 << W_)

/** Fanuc G65 argument letters → local variable numbers. */
const G65_ARGS: Record<string, number> = { A: 1, B: 2, C: 3, I: 4, J: 5, K: 6, D: 7, E: 8, F: 9, H: 11, M: 13, Q: 17, R: 18, S: 19, T: 20, U: 21, V: 22, W: 23, X: 24, Y: 25, Z: 26 }

interface Frame {
  returnPc: number
  locals: Map<number | string, number>
  repeat: number
  start: number
  label: string
  loops: Loop[]
}
interface Loop {
  kind: 'while' | 'do' | 'repeat' | 'for' | 'loop' | 'fanuc' | 'swhile' | 'srepeat' | 'hlbl'
  label: string
  start: number
  left: number
  /** FOR: variable, end value */
  varKey?: number | string
  to?: number
}

class StopRun extends Error {}

export class Machine {
  readonly store = new SegmentStore(1 << 14)
  readonly layers: Layer[] = []
  readonly tools: Tool[] = []
  readonly markers: Marker[] = []
  private warnMap = new Map<string, Warning>()
  readonly featureLabels: string[][] = Array.from({ length: 17 }, () => [])
  private opts: Required<Omit<RunOptions, 'toolColors'>> & { toolColors: string[] }
  readonly dialect: Dialect
  readonly printer: boolean
  // position in program coordinates (after units), and the display position
  private px = 0
  private py = 0
  private pz = 0
  private dx = 0
  private dy = 0
  private dz = 0
  private e = 0
  private abs = true
  private eRelFlag = false
  private absIJK = false
  private unit = 1
  private unitsSeen = new Set<string>()
  private plane = 17
  private motion = 0
  private feed = 0
  private feedMode = 94
  private spindle = 0
  private spindleOn = false
  private css = false
  private maxRpm = 0
  private toolIndex = 0
  private toolNumber = -1
  private pendingTool = -1
  private usesM6 = false
  private fan = 0
  private temp = 0
  private feature = 16
  private time = 0
  private lineNo = 0
  private ended = false
  // frames (Sinumerik TRANS/ROT, G92/G52 offsets): display = rot(prog) + offset
  private ox = 0
  private oy = 0
  private oz = 0
  private rot = 0
  private diameter = false
  // printer layers
  private layerZ = NaN
  private pendingHeight = NaN
  private pendingZ = NaN
  private zMovedSinceWork = true
  private lastWorkSeg = -1
  private width = NaN
  private filamentArea: number
  // canned cycles
  private cycle = 0
  private cycleR = 0
  private cycleZ = 0
  private cycleQ = 0
  private cycleP = 0
  private cycleInitZ = NaN
  private retractToR = false
  private cycleRepeat = 1
  // Sinumerik
  private mcall: { name: string; args: number[] } | null = null
  private userVars = new Map<string, number>()
  // parameters
  private globals = new Map<number | string, number>()
  private frames: Frame[] = []
  private mainLoops: Loop[] = []
  private blocks = 0
  // Heidenhain circle centre
  private ccU = 0
  private ccV = 0
  // stats
  private workLength = 0
  private moveLength = 0
  private filament = 0
  private retractions = 0
  private toolChanges = 0
  private arcs = 0
  private cycles = 0
  private dwell = 0
  private workOffsets = new Set<string>()
  private planes = new Set<string>()
  private feedMin = Infinity
  private feedMax = 0
  private sMin = Infinity
  private sMax = 0
  private wb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  private ab = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  private lastDirU = 0
  private lastDirV = 0
  // label indexes for control flow
  private program: Program | null = null
  private index: { o: Map<string, number>; n: Map<number, number[]>; labels: Map<string, number> } | null = null
  // reusable word buffers
  private wv = new Float64Array(26)
  private wmask = 0
  private gs: number[] = []
  private ms: number[] = []
  private comment = ''
  private assigns: [number | string, number][] = []
  private extra: Record<string, number> = {}

  constructor(opts: RunOptions) {
    this.opts = {
      lathe: false,
      decimate: false,
      minLength: 0,
      rapidRate: 5000,
      filamentDiameter: 1.75,
      layerComments: false,
      maxBlocks: 20_000_000,
      maxSegments: 12_000_000,
      ...opts,
      toolColors: opts.toolColors ?? []
    }
    this.dialect = opts.dialect
    this.printer = opts.dialect === 'printer'
    this.filamentArea = Math.PI * (this.opts.filamentDiameter / 2) ** 2
    // Fanuc-style lathes program X as a diameter; LinuxCNC starts in radius mode (G8) until G7
    this.diameter = !!opts.lathe && opts.dialect !== 'linuxcnc'
    if (opts.lathe) this.plane = 18
    // lathes start in feed per revolution (Fanuc G99, Sinumerik G95); LinuxCNC in feed per minute
    if (opts.lathe && opts.dialect !== 'linuxcnc') this.feedMode = 95
    this.layers.push({ z: NaN, height: NaN, start: 0, line: 0 })
    this.feed = this.printer ? 1200 : 0
    this.toolSelect(this.printer ? 0 : -1, 0, '')
  }

  /** Large files: from here on, merge neighbouring segments shorter than this together (mm). */
  coarsen(minLength: number): void {
    this.opts.minLength = minLength
  }

  // ------------------------------------------------------------------------------------------ warnings

  warn(key: string, en: string, ko: string, line = this.lineNo): void {
    const w = this.warnMap.get(key)
    if (w) w.count++
    else this.warnMap.set(key, { line, text: en, ko, count: 1 })
  }

  // ------------------------------------------------------------------------------------------ running

  /** Runs a whole program (control flow, subprograms), yielding to the page every ~25 ms. */
  async run(program: Program, opts: { signal?: AbortSignal; onProgress?: (f: number) => void } = {}): Promise<void> {
    this.program = program
    if (!this.printer) this.buildIndex(program)
    let pc = 0
    let t0 = performance.now()
    // CNC programs jump (loops, subprograms): a loop that never ends (a variable that never changes) stops
    // after a few times the program's own length instead of running for minutes
    const max = this.printer ? this.opts.maxBlocks : Math.min(this.opts.maxBlocks, Math.max(1_000_000, program.count * 4))
    try {
      while (pc < program.count && !this.ended) {
        if (++this.blocks > max) {
          this.warn('loop-limit', `Stopped after ${max.toLocaleString()} executed blocks (an endless loop?): the rest is not drawn.`, `실행한 블록이 ${max.toLocaleString()}개를 넘어 멈췄습니다 (끝나지 않는 반복?). 나머지는 그리지 않았습니다.`, pc)
          break
        }
        if (this.store.count >= this.opts.maxSegments) {
          this.warn('seg-limit', `Stopped at ${this.opts.maxSegments.toLocaleString()} segments: the rest is not drawn.`, `선분 ${this.opts.maxSegments.toLocaleString()}개에서 멈췄습니다. 나머지는 그리지 않았습니다.`, pc)
          break
        }
        this.lineNo = pc
        const next = this.exec(program.line(pc), pc)
        pc = next
        if ((this.blocks & 0x3fff) === 0 && performance.now() - t0 > 25) {
          opts.onProgress?.(pc / program.count)
          await new Promise((r) => setTimeout(r, 0))
          if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError')
          t0 = performance.now()
        }
      }
    } catch (e) {
      if (!(e instanceof StopRun)) throw e
    }
  }

  /** Streaming: one line after another, no jumps (large files read in chunks). */
  feedLine(text: string, lineNo: number): void {
    if (this.ended || this.store.count >= this.opts.maxSegments) return
    this.lineNo = lineNo
    this.blocks++
    try {
      this.exec(text, lineNo)
    } catch (e) {
      if (!(e instanceof StopRun)) throw e
    }
  }

  private exec(text: string, pc: number): number {
    switch (this.dialect) {
      case 'sinumerik':
        return this.execSinumerik(text, pc)
      case 'heidenhain':
        return this.execHeidenhain(text, pc)
      default:
        return this.execWords(text, pc)
    }
  }

  // ------------------------------------------------------------------------------------------ indexes

  private buildIndex(p: Program): void {
    const o = new Map<string, number>()
    const n = new Map<number, number[]>()
    const labels = new Map<string, number>()
    const lim = Math.min(p.count, 2_000_000)
    for (let i = 0; i < lim; i++) {
      const l = p.line(i)
      const t = l.trimStart()
      if (!t) continue
      const c = t.charCodeAt(0) | 32
      if (this.dialect === 'sinumerik' || this.dialect === 'heidenhain') {
        const lab = /^(?:N\d+\s+)?([A-Za-z_]\w*):(?!=)/.exec(t)
        if (lab) labels.set(lab[1].toUpperCase(), i)
        const proc = /^(?:N\d+\s+)?PROC\s+(\w+)/i.exec(t)
        if (proc) labels.set(`PROC ${proc[1].toUpperCase()}`, i)
        const lbl = /^\d+\s+LBL\s+"?(\w+)"?/i.exec(t)
        if (lbl) labels.set(`LBL ${lbl[1].toUpperCase()}`, i)
        continue
      }
      if (c === 111 /* o */ || t.charCodeAt(0) === 58 /* : */) {
        const m = /^[oO:]\s*(<[^>]*>|\d+)\s*(sub\b)?/.exec(t)
        if (m) {
          const key = m[1].startsWith('<') ? m[1].slice(1, -1).replace(/\s+/g, '').toLowerCase() : String(Number(m[1]))
          if (this.dialect === 'linuxcnc') {
            if (m[2]) o.set(key, i)
          } else if (!o.has(key)) o.set(key, i)
        }
      }
      if (c === 110 /* n */) {
        const m = /^[nN](\d+)/.exec(t)
        if (m) {
          const k = Number(m[1])
          const arr = n.get(k)
          if (arr) arr.push(i)
          else n.set(k, [i])
        }
      }
    }
    this.index = { o, n, labels }
  }

  // ------------------------------------------------------------------------------------------ parameters

  private get frameLocals(): Map<number | string, number> | null {
    return this.frames.length ? this.frames[this.frames.length - 1].locals : null
  }
  private get loops(): Loop[] {
    return this.frames.length ? this.frames[this.frames.length - 1].loops : this.mainLoops
  }
  private isLocal(key: number | string): boolean {
    if (typeof key === 'number') return key >= 1 && key <= 33
    return this.dialect === 'linuxcnc' ? !key.startsWith('_') : false
  }
  private scope: Scope = {
    get: (key) => {
      if (typeof key === 'string' && this.dialect === 'sinumerik') {
        const k = key.toUpperCase()
        return this.globals.get(k) ?? this.userVars.get(k)
      }
      if (typeof key === 'string' && key.startsWith('_value')) return this.globals.get(key)
      if (this.isLocal(key)) {
        const loc = this.frameLocals
        if (loc) return loc.get(key)
        return this.globals.get(key)
      }
      if (typeof key === 'number') {
        // system parameters a program may read: modal states (LinuxCNC 5400+ tool, 5420+ position)
        if (key === 5420) return this.px / this.unit
        if (key === 5421) return this.py / this.unit
        if (key === 5422) return this.pz / this.unit
        if (key === 5400) return this.toolNumber
      }
      return this.globals.get(key)
    },
    onUndefined: (key) => {
      if (this.dialect === 'linuxcnc' && typeof key === 'string' && !key.startsWith('_')) {
        this.warn(`undef:${key}`, `Parameter #<${key}> is used before it is set (read as 0).`, `파라미터 #<${key}>를 설정하기 전에 썼습니다 (0으로 읽음).`)
      } else if (typeof key === 'number' && key > 0 && key < 5000) {
        this.warn(`undef:${key}`, `Parameter #${key} is used before it is set (read as 0).`, `파라미터 #${key}를 설정하기 전에 썼습니다 (0으로 읽음).`)
      } else if (typeof key === 'string') {
        this.warn(`undef:${key}`, `${this.dialect === 'sinumerik' ? 'Variable' : 'Parameter'} ${key} is used before it is set (read as 0).`, `변수 ${key}를 설정하기 전에 썼습니다 (0으로 읽음).`)
      }
    }
  }
  private setParam(key: number | string, v: number): void {
    if (this.dialect === 'sinumerik' && typeof key === 'string') {
      const k = key.toUpperCase()
      if (this.userVars.has(k) && !/^R\d+$/.test(k)) this.userVars.set(k, v)
      else this.globals.set(k, v)
      return
    }
    if (this.isLocal(key)) {
      const loc = this.frameLocals
      if (loc) {
        loc.set(key, v)
        return
      }
    }
    this.globals.set(key, v)
  }
  private eval(src: string): number {
    try {
      const v = evaluate(src, this.scope)
      if (!isFinite(v)) {
        this.warn(`nan:${this.lineNo}`, `An expression has no finite value: ${src.slice(0, 60)}`, `식의 값이 유한하지 않습니다: ${src.slice(0, 60)}`)
        return 0
      }
      return v
    } catch (e) {
      this.warn(`expr:${this.lineNo}`, `Cannot evaluate ${src.slice(0, 60)}: ${(e as Error).message}`, `식을 계산할 수 없습니다: ${src.slice(0, 60)}`)
      return 0
    }
  }

  // ------------------------------------------------------------------------------------------ tools

  private toolSelect(n: number, line: number, name: string): void {
    let i = this.tools.findIndex((t) => t.id === n)
    if (i < 0) {
      i = this.tools.length
      const color = this.printer && n >= 0 ? (this.opts.toolColors[n] ?? '') : ''
      this.tools.push({ id: n, name, line, segments: 0, workLength: 0, filament: 0, spindle: [Infinity, 0], feed: [Infinity, 0], color })
    } else if (name && !this.tools[i].name) this.tools[i].name = name
    if (i > 255) {
      this.warn('tools', 'More than 256 tools: the rest share the last colour.', '공구가 256개를 넘습니다. 나머지는 마지막 색을 씁니다.')
      i = 255
    }
    if (this.toolIndex !== i && this.store.count > 0) this.toolChanges++
    this.toolIndex = i
    this.toolNumber = n
  }
  /** The tool list without the placeholder for "no tool yet" when it was never used. */
  private finalTools(): Tool[] {
    return this.tools.map((t) => ({ ...t, spindle: [isFinite(t.spindle[0]) ? t.spindle[0] : 0, t.spindle[1]] as [number, number], feed: [isFinite(t.feed[0]) ? t.feed[0] : 0, t.feed[1]] as [number, number] }))
  }

  // ------------------------------------------------------------------------------------------ geometry

  /** Program coordinates → display coordinates (frames, lathe mapping). */
  private toDisplay(x: number, y: number, z: number, out: number[]): void {
    let rx = x
    let ry = y
    if (this.rot) {
      const c = Math.cos(this.rot)
      const s = Math.sin(this.rot)
      rx = x * c - y * s
      ry = x * s + y * c
    }
    rx += this.ox
    ry += this.oy
    const rz = z + this.oz
    if (this.opts.lathe) {
      // turning: Z (spindle axis) horizontal, X (radius) up
      out[0] = rz
      out[1] = ry
      out[2] = rx
    } else {
      out[0] = rx
      out[1] = ry
      out[2] = rz
    }
  }
  /** Sets the program position after a frame change so the tool stays where it is. */
  private reproject(): void {
    // display = rot(prog) + offset → prog = rot⁻¹(display - offset) (display before the lathe swap)
    const [x, y, z] = this.opts.lathe ? [this.dz, this.dy, this.dx] : [this.dx, this.dy, this.dz]
    const tx = x - this.ox
    const ty = y - this.oy
    const c = Math.cos(-this.rot)
    const s = Math.sin(-this.rot)
    this.px = tx * c - ty * s
    this.py = tx * s + ty * c
    this.pz = z - this.oz
  }

  private tmp = [0, 0, 0]
  /** A straight move to program position (x, y, z); `de`: filament for printers. */
  private moveTo(x: number, y: number, z: number, kind: number, feature: number, de = 0, rapid = false): void {
    const d = this.tmp
    this.toDisplay(x, y, z, d)
    this.segment(d[0], d[1], d[2], kind, feature, de, rapid)
    this.px = x
    this.py = y
    this.pz = z
  }

  /** Records a segment from the current display position to (x1, y1, z1). */
  private segment(x1: number, y1: number, z1: number, kind: number, feature: number, de: number, rapid: boolean): void {
    const x0 = this.dx
    const y0 = this.dy
    const z0 = this.dz
    const ddx = x1 - x0
    const ddy = y1 - y0
    const ddz = z1 - z0
    const len = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz)
    this.dx = x1
    this.dy = y1
    this.dz = z1
    // time
    if (!rapid && !this.printer && !(this.feed > 0) && kind === K_WORK) this.warn('nofeed', 'A cutting move has no feed rate (F): its time uses the rapid rate.', '절삭 이동에 이송 속도(F)가 없어 시간은 급속 이송 속도로 계산했습니다.')
    let rate = rapid && !this.printer ? this.opts.rapidRate : this.effectiveFeed()
    if (!(rate > 0)) rate = this.printer ? 1200 : this.opts.rapidRate
    let dt = this.feedMode === 93 && !rapid ? (this.feed > 0 ? 60 / this.feed : 0) : (len / rate) * 60
    if (len === 0 && de !== 0) dt = (Math.abs(de) / rate) * 60
    this.time += dt
    if (len === 0) return
    if (this.printer) {
      if (kind === K_WORK) {
        if (this.opts.layerComments) {
          const ly = this.layers[this.layers.length - 1]
          if (isNaN(ly.z)) {
            ly.z = isNaN(this.pendingZ) ? z1 : this.pendingZ
            const prev = this.layers.length > 1 ? this.layers[this.layers.length - 2].z : 0
            ly.height = !isNaN(this.pendingHeight) ? this.pendingHeight : this.layers.length > 1 ? ly.z - prev : ly.z
          }
        } else this.zLayer(Math.min(z0, z1), Math.max(z0, z1))
        this.zMovedSinceWork = false
      } else if (Math.abs(ddz) > 1e-6) this.zMovedSinceWork = true
    }
    // per-segment attributes
    const layerIdx = this.layers.length - 1
    let w = 0
    if (kind === K_WORK && this.printer) {
      if (!isNaN(this.width)) w = this.width
      else {
        const lh = this.layers[layerIdx].height
        const h = lh > 0 ? lh : 0.2
        w = (de * this.filamentArea) / (len * h)
        if (!isFinite(w) || w < 0) w = 0
      }
    }
    const feedNow = rapid && !this.printer ? this.opts.rapidRate : this.effectiveFeed()
    const tool = this.tools[this.toolIndex]
    if (tool) {
      tool.segments++
      if (kind === K_WORK) {
        tool.workLength += len
        if (de > 0) tool.filament += de
        if (feedNow > 0) {
          if (feedNow < tool.feed[0]) tool.feed[0] = feedNow
          if (feedNow > tool.feed[1]) tool.feed[1] = feedNow
        }
        if (this.spindle > 0) {
          if (this.spindle < tool.spindle[0]) tool.spindle[0] = this.spindle
          if (this.spindle > tool.spindle[1]) tool.spindle[1] = this.spindle
        }
      }
    }
    if (kind === K_WORK) {
      this.workLength += len
      this.box(this.wb, x0, y0, z0, x1, y1, z1)
      if (feedNow > 0) {
        if (feedNow < this.feedMin) this.feedMin = feedNow
        if (feedNow > this.feedMax) this.feedMax = feedNow
      }
    } else this.moveLength += len
    this.box(this.ab, x0, y0, z0, x1, y1, z1)
    const aux = this.printer ? this.temp : this.spindleOn ? this.spindle : 0
    const st = this.store
    // decimation: extend the previous segment when it continues in the same direction (or is short)
    if (this.opts.decimate && st.count > 0) {
      const i = st.count - 1
      const p = i * 6
      const pos = st.pos
      if (st.kind[i] === kind && st.feature[i] === feature && st.tool[i] === this.toolIndex && st.layer[i] === layerIdx && Math.abs(pos[p + 3] - x0) < 1e-3 && Math.abs(pos[p + 4] - y0) < 1e-3 && Math.abs(pos[p + 5] - z0) < 1e-3) {
        const ux = pos[p + 3] - pos[p]
        const uy = pos[p + 4] - pos[p + 1]
        const uz = pos[p + 5] - pos[p + 2]
        const ul = Math.sqrt(ux * ux + uy * uy + uz * uz)
        const cx = uy * ddz - uz * ddy
        const cy = uz * ddx - ux * ddz
        const cz = ux * ddy - uy * ddx
        const cross = Math.sqrt(cx * cx + cy * cy + cz * cz)
        const dot = ux * ddx + uy * ddy + uz * ddz
        if ((dot > 0 && cross <= 2e-3 * ul * len) || ul + len < this.opts.minLength || len < this.opts.minLength * 0.5) {
          pos[p + 3] = x1
          pos[p + 4] = y1
          pos[p + 5] = z1
          st.time[i] = this.time
          if (kind === K_WORK) this.lastWorkSeg = i
          return
        }
      }
    }
    if (kind === K_WORK) this.lastWorkSeg = st.count
    st.push(x0, y0, z0, x1, y1, z1, kind, feature, this.toolIndex, layerIdx, this.lineNo, feedNow, w, this.fan, Math.min(65535, Math.round(aux)), this.time)
  }

  private box(b: number[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    if (x0 < b[0]) b[0] = x0
    if (x1 < b[0]) b[0] = x1
    if (y0 < b[1]) b[1] = y0
    if (y1 < b[1]) b[1] = y1
    if (z0 < b[2]) b[2] = z0
    if (z1 < b[2]) b[2] = z1
    if (x0 > b[3]) b[3] = x0
    if (x1 > b[3]) b[3] = x1
    if (y0 > b[4]) b[4] = y0
    if (y1 > b[4]) b[4] = y1
    if (z0 > b[5]) b[5] = z0
    if (z1 > b[5]) b[5] = z1
  }

  private effectiveFeed(): number {
    if (this.feedMode === 95) {
      // feed per revolution: needs the spindle speed (constant surface speed: from the radius)
      let rpm = this.spindle
      if (this.css) {
        const r = Math.abs(this.opts.lathe ? this.dz : this.dx)
        rpm = r > 0.5 ? (this.spindle * 1000) / (2 * Math.PI * r) : this.maxRpm || this.spindle
        if (this.maxRpm > 0 && rpm > this.maxRpm) rpm = this.maxRpm
      }
      return this.feed * rpm
    }
    return this.feed
  }

  /** Printers without layer comments: a new layer when extrusion starts at a new height after a Z move
   *  (or a spiral climbs a full layer height). */
  private zLayer(zLo: number, zHi: number): void {
    const ly = this.layers[this.layers.length - 1]
    if (isNaN(ly.z)) {
      ly.z = zLo
      ly.height = zLo
      return
    }
    const step = ly.height > 0.01 ? ly.height * 0.99 : 0.05
    if ((this.zMovedSinceWork && Math.abs(zLo - ly.z) > 1e-4) || zHi - ly.z >= step + 1e-6) {
      const start = this.lastWorkSeg + 1
      const z = this.zMovedSinceWork ? zLo : zHi
      const h = z - ly.z
      this.layers.push({ z, height: h > 0 ? h : ly.height, start, line: start < this.store.count ? this.store.line[start] : this.lineNo })
      const idx = this.layers.length - 1
      for (let i = start; i < this.store.count; i++) this.store.layer[i] = idx
    }
  }

  /** A new layer at a slicer's layer comment. */
  private layerMark(): void {
    const ly = this.layers[this.layers.length - 1]
    this.pendingZ = NaN
    this.pendingHeight = NaN
    // the segments before the first marker (start code) belong to the first layer
    if (this.layers.length === 1 && !this.layerMarked) {
      this.layerMarked = true
      ly.z = NaN
      ly.height = NaN
      return
    }
    this.layerMarked = true
    if (isNaN(ly.z) && ly.start === this.store.count) return // an empty layer: reuse it
    this.layers.push({ z: NaN, height: NaN, start: this.store.count, line: this.lineNo })
  }
  private layerMarked = false

  /** Arc in the active plane from the current program position. Centre given as (cu, cv) in plane
   *  coordinates; `w1`: the end on the third (helix) axis; `turns`: extra full turns. */
  private arcTo(end: [number, number, number], cu: number, cv: number, cw: boolean, kind: number, feature: number, de: number, turns = 0, fullIfSame = true): void {
    const [iu, iv, iw] = this.plane === 17 ? [0, 1, 2] : this.plane === 18 ? [2, 0, 1] : [1, 2, 0]
    const start = [this.px, this.py, this.pz]
    const su = start[iu]
    const sv = start[iv]
    const sw = start[iw]
    const eu = end[iu]
    const ev = end[iv]
    const ew = end[iw]
    const r0 = Math.hypot(su - cu, sv - cv)
    const r1 = Math.hypot(eu - cu, ev - cv)
    if (!(r0 > 1e-9) || !(r1 > 1e-9)) {
      this.warn(`arc0:${this.lineNo}`, 'An arc has no radius: drawn as a straight line.', '반지름이 없는 원호를 직선으로 그렸습니다.')
      this.moveTo(end[0], end[1], end[2], kind, feature, de)
      return
    }
    if (Math.abs(r0 - r1) > Math.max(0.01 * this.unit, 0.002 * Math.max(r0, r1))) {
      this.warn('arc-radius', 'Arc start and end radii differ: drawn as a spiral between them.', '원호의 시작 반지름과 끝 반지름이 다릅니다. 둘 사이를 나선으로 그렸습니다.')
    }
    const a0 = Math.atan2(sv - cv, su - cu)
    const a1 = Math.atan2(ev - cv, eu - cu)
    let sweep = a1 - a0
    const same = Math.abs(eu - su) < 1e-7 && Math.abs(ev - sv) < 1e-7
    if (cw) {
      if (sweep >= -1e-9) sweep -= 2 * Math.PI
      if (same && !fullIfSame) sweep = 0
    } else {
      if (sweep <= 1e-9) sweep += 2 * Math.PI
      if (same && !fullIfSame) sweep = 0
    }
    if (turns > 0) sweep += (cw ? -2 : 2) * Math.PI * turns
    // the plane's handedness: G18 is viewed so that (Z, X) is counter-clockwise; atan2 on (u, v) already does that
    const r = Math.max(r0, r1)
    const tol = 0.005 * this.unit
    const maxStep = Math.min(10 * DEG, r > tol ? 2 * Math.acos(Math.max(-1, 1 - tol / r)) : 10 * DEG)
    let steps = Math.ceil(Math.abs(sweep) / Math.max(maxStep, 1e-3))
    if (steps < 1) steps = 1
    if (steps > 2000) steps = 2000
    this.arcs++
    const p = [0, 0, 0]
    for (let k = 1; k <= steps; k++) {
      const t = k / steps
      if (k === steps) {
        p[0] = end[0]
        p[1] = end[1]
        p[2] = end[2]
      } else {
        const a = a0 + sweep * t
        const rr = r0 + (r1 - r0) * t
        p[iu] = cu + rr * Math.cos(a)
        p[iv] = cv + rr * Math.sin(a)
        p[iw] = sw + (ew - sw) * t
      }
      this.moveTo(p[0], p[1], p[2], kind, feature, de / steps)
    }
    // tangent at the end, for Sinumerik CT
    const ae = a0 + sweep
    this.lastDirU = cw ? Math.sin(ae) : -Math.sin(ae)
    this.lastDirV = cw ? -Math.cos(ae) : Math.cos(ae)
  }

  /** Centre of an R-form arc (plane coordinates), or null when the radius is too small. */
  private radiusCentre(su: number, sv: number, eu: number, ev: number, r: number, cw: boolean): [number, number] | null {
    const dU = eu - su
    const dV = ev - sv
    const d = Math.hypot(dU, dV)
    if (d < 1e-12) return null
    let h2 = r * r - (d / 2) * (d / 2)
    if (h2 < 0) {
      if (h2 < -Math.max(1e-4, r * r * 1e-4)) this.warn(`rsmall:${this.lineNo}`, 'An arc radius is smaller than half the distance to its end point: drawn as a half circle.', '원호 반지름이 끝점 거리의 절반보다 작아 반원으로 그렸습니다.')
      h2 = 0
    }
    const h = Math.sqrt(h2) * (r < 0 ? -1 : 1) * (cw ? -1 : 1)
    const mu = (su + eu) / 2
    const mv = (sv + ev) / 2
    return [mu + (h * -dV) / d, mv + (h * dU) / d]
  }

  /** Plane coordinates (u, v) of a program point. */
  private uv(x: number, y: number, z: number): [number, number] {
    return this.plane === 17 ? [x, y] : this.plane === 18 ? [z, x] : [y, z]
  }

  private recordDir(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const [u0, v0] = this.uv(x0, y0, z0)
    const [u1, v1] = this.uv(x1, y1, z1)
    const l = Math.hypot(u1 - u0, v1 - v0)
    if (l > 1e-9) {
      this.lastDirU = (u1 - u0) / l
      this.lastDirV = (v1 - v0) / l
    }
  }

  // ------------------------------------------------------------------------------------------ word-address dialects

  /** Splits a word-address line into this.wv / wmask / gs / ms / comment / assigns. Returns a control
   *  statement when the line is one (LinuxCNC o-words, Fanuc IF/GOTO/WHILE/END), else ''. */
  private parseWords(text: string): string {
    const wv = this.wv
    let mask = 0
    this.gs.length = 0
    this.ms.length = 0
    this.comment = ''
    this.assigns.length = 0
    const n = text.length
    let i = 0
    const printer = this.printer
    if (printer) {
      // Klipper/RepRap macros and commands (SET_FAN_SPEED …, EXCLUDE_OBJECT_DEFINE …): no motion
      let k = 0
      while (k < n && (text.charCodeAt(k) === 32 || text.charCodeAt(k) === 9)) k++
      const a = text.charCodeAt(k) | 32
      const b = text.charCodeAt(k + 1) | 32
      if (a >= 97 && a <= 122 && ((b >= 97 && b <= 122) || b === 95 + 0)) {
        const sc = text.indexOf(';')
        if (sc >= 0) this.comment = text.slice(sc + 1)
        this.wmask = 0
        return ''
      }
    }
    while (i < n) {
      const c = text.charCodeAt(i)
      if (c === 32 || c === 9) {
        i++
        continue
      }
      if (c === 59 /* ; */) {
        if (!this.comment) this.comment = text.slice(i + 1)
        break
      }
      if (c === 40 /* ( */ && !printer) {
        const e = text.indexOf(')', i + 1)
        const body = text.slice(i + 1, e < 0 ? n : e)
        if (!this.comment) this.comment = body
        else this.comment += ' ' + body
        this.commentWord(body)
        i = e < 0 ? n : e + 1
        continue
      }
      if (c === 37 /* % */) {
        i++
        continue
      }
      let up = c & ~32
      if (up >= 65 && up <= 90) {
        if (!printer && (up === 79 /* O */) && i === this.firstWordAt(text)) {
          // program number or o-word: control
          return 'O'
        }
        // Fanuc ignores spaces: END 5 and DO 5 are END5 and DO5
        if (!printer && (up === 73 || up === 71 || up === 87 || up === 69 || up === 68) && /^(IF|GOTO|WHILE|END\s*\d|DO\s*\d|ELSE|THEN)/i.test(text.slice(i, i + 8))) {
          const w = text.slice(i, i + 8).toUpperCase()
          if (w.startsWith('IF') || w.startsWith('GOTO') || w.startsWith('WHILE') || /^(END|DO)\s*\d/.test(w)) return 'F'
        }
        i++
        while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
        let v: number
        const c2 = text.charCodeAt(i)
        const signed = (c2 === 45 || c2 === 43) && (text.charCodeAt(i + 1) === 35 || text.charCodeAt(i + 1) === 91)
        if (!printer && (c2 === 35 /* # */ || c2 === 91 /* [ */ || signed)) {
          // expression value (with an optional sign: X-#1, X-[#1*2])
          const sgn = signed && c2 === 45 ? -1 : 1
          if (signed) i++
          const c3 = text.charCodeAt(i)
          let j = i
          if (c3 === 91) j = this.matchBracket(text, i)
          else {
            j = i + 1
            if (text[j] === '<') j = text.indexOf('>', j) + 1 || n
            else if (text[j] === '[') j = this.matchBracket(text, j)
            else {
              while (j < n && text[j] === '#') j++
              while (j < n && /[\d.]/.test(text[j])) j++
            }
          }
          v = sgn * this.eval(text.slice(i, j))
          i = j
        } else {
          // a number: sign, digits, point, digits (exponent not allowed in G-code)
          let j = i
          let neg = false
          if (j < n && (text.charCodeAt(j) === 45 || text.charCodeAt(j) === 43)) {
            neg = text.charCodeAt(j) === 45
            j++
          }
          let ip = 0
          let fp = 0
          let fd = 1
          let digits = 0
          while (j < n) {
            const d = text.charCodeAt(j) - 48
            if (d < 0 || d > 9) break
            ip = ip * 10 + d
            digits++
            j++
          }
          if (j < n && text.charCodeAt(j) === 46) {
            j++
            while (j < n) {
              const d = text.charCodeAt(j) - 48
              if (d < 0 || d > 9) break
              fp = fp * 10 + d
              fd *= 10
              digits++
              j++
            }
          }
          if (!digits) {
            // a letter without a number (an unknown keyword): note it
            let k = i
            while (k < n && /[A-Za-z_]/.test(text[k])) k++
            const word = String.fromCharCode(up) + text.slice(i, k)
            if (!(printer && word.length > 1)) this.unknownWord(word)
            i = Math.max(k, i)
            if (i === j && k === i) i++
            continue
          }
          v = ip + fp / fd
          if (neg) v = -v
          i = j
        }
        if (up === 71 /* G */) this.gs.push(Math.round(v * 10) / 10)
        else if (up === 77 /* M */) {
          this.ms.push(Math.round(v * 10) / 10)
          if (printer && TEXT_M.has(v)) break
        }
        else {
          wv[up - 65] = v
          mask |= 1 << (up - 65)
        }
        continue
      }
      if (c === 35 /* # */ && !printer) {
        // parameter assignment: #1 = expr, #<name> = expr, #[expr] = expr
        const m = /^#\s*(<[^>]*>|\d+|\[[^\]]*\])\s*=\s*/.exec(text.slice(i))
        if (m) {
          const keyRaw = m[1]
          const key: number | string = keyRaw.startsWith('<') ? keyRaw.slice(1, -1).replace(/\s+/g, '').toLowerCase() : keyRaw.startsWith('[') ? Math.round(this.eval(keyRaw)) : Number(keyRaw)
          let j = i + m[0].length
          // the value runs to the next assignment, comment or end
          const start = j
          let depth = 0
          while (j < n) {
            const ch = text[j]
            if (ch === '[') depth++
            else if (ch === ']') depth--
            else if (depth === 0 && (ch === '(' || ch === ';')) break
            else if (depth === 0 && ch === '#' && /^#\s*(<[^>]*>|\d+)\s*=/.test(text.slice(j))) break
            j++
          }
          this.assigns.push([key, this.eval(text.slice(start, j))])
          i = j
          continue
        }
      }
      if (c === 47 /* / */ && i === this.firstWordAt(text)) {
        i++ // block delete (optional skip level /1–/9): run the block
        if (i < n && text.charCodeAt(i) >= 49 && text.charCodeAt(i) <= 57) i++
        continue
      }
      if (c === 123 /* { */ && printer) break // Klipper template text
      if (c === 42 /* * */ && printer) break // checksum
      // anything else
      this.unknownWord(text[i])
      i++
    }
    this.wmask = mask
    return ''
  }

  private firstWordAt(text: string): number {
    let i = 0
    while (i < text.length && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
    // skip a sequence number
    if ((text.charCodeAt(i) & ~32) === 78) {
      let j = i + 1
      while (j < text.length && text.charCodeAt(j) >= 48 && text.charCodeAt(j) <= 57) j++
      if (j > i + 1) {
        i = j
        while (i < text.length && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
      }
    }
    return i
  }

  private matchBracket(text: string, i: number): number {
    let depth = 0
    for (let j = i; j < text.length; j++) {
      if (text[j] === '[') depth++
      else if (text[j] === ']' && --depth === 0) return j + 1
    }
    this.warn(`bracket:${this.lineNo}`, 'An expression bracket is not closed.', '식의 괄호가 닫히지 않았습니다.')
    return text.length
  }

  private unknownWord(w: string): void {
    if (/^\s*$/.test(w) || this.printer) return
    this.warn(`word:${w.toUpperCase()}`, `Unknown word "${w}" ignored.`, `알 수 없는 단어 "${w}"를 무시했습니다.`)
  }

  /** Tool names and messages in CNC comments: `(T1 6MM ENDMILL)`, `(TOOL 2: DRILL 5)`. */
  private commentWord(body: string): void {
    const t = /^\s*T(?:OOL)?\s*[:#]?\s*(\d+)\b\s*[-:=]?\s*(.*)$/i.exec(body)
    if (t && this.dialect !== 'printer') this.toolNames.set(Number(t[1]), t[2].trim().slice(0, 80))
  }
  readonly toolNames = new Map<number, string>()
  readonly messages: { line: number; text: string }[] = []

  private execWords(text: string, pc: number): number {
    if (text.length === 0) return pc + 1
    const ctl = this.parseWords(text)
    if (ctl === 'O') return this.dialect === 'linuxcnc' ? this.oWord(text, pc) : this.programNumber(text, pc)
    if (ctl === 'F') return this.fanucControl(text, pc)
    if (this.printer && this.comment) this.printerComment(this.comment)
    if (this.comment && /^\s*(MSG|DEBUG|PRINT)\s*,/i.test(this.comment)) this.messages.push({ line: pc, text: this.comment.replace(/^\s*\w+\s*,\s*/, '').slice(0, 200) })
    let next = pc + 1
    const wv = this.wv
    let mask = this.wmask
    const has = (k: number) => (mask & (1 << k)) !== 0
    // modal settings first (units apply to this line's coordinates)
    let nonModal = -1
    let motionInLine = -1
    for (const g of this.gs) {
      switch (g) {
        case 0:
        case 1:
        case 2:
        case 3:
          motionInLine = g
          this.motion = g
          if (this.cycle) this.cycle = 0
          break
        case 4:
        case 10:
        case 11:
        case 28:
        case 30:
        case 52:
        case 53:
        case 92:
        case 65:
        case 29:
          nonModal = g
          break
        case 17:
        case 18:
        case 19:
          this.plane = g
          this.planes.add(`G${g}`)
          break
        case 20:
          this.unit = 25.4
          this.unitsSeen.add('inch')
          break
        case 21:
          this.unit = 1
          this.unitsSeen.add('mm')
          break
        case 70:
        case 71:
          if (this.printer) break
          if (this.opts.lathe) {
            this.marker(`G${g}`, pc)
            this.warn(`lathe-cycle:${g}`, `Lathe cycle G${g} is shown as a marker; its passes are not computed.`, `선반 사이클 G${g}은 표시점으로만 보여 줍니다 (가공 경로는 계산하지 않음).`)
          } else if (g === 70 || g === 71) {
            // some controls: G70 inch / G71 metric
            this.unit = g === 70 ? 25.4 : 1
            this.unitsSeen.add(g === 70 ? 'inch' : 'mm')
          }
          break
        case 90:
          this.abs = true
          break
        case 91:
          this.abs = false
          break
        case 90.1:
          this.absIJK = true
          break
        case 91.1:
          this.absIJK = false
          break
        case 93:
        case 94:
        case 95:
          this.feedMode = g
          break
        case 96:
          this.css = true
          break
        case 97:
          this.css = false
          break
        case 50:
          if (this.opts.lathe && has(S_)) this.maxRpm = wv[S_]
          break
        case 54:
        case 55:
        case 56:
        case 57:
        case 58:
        case 59:
        case 54.1:
          this.workOffsets.add(`G${g}`)
          break
        case 40:
          break
        case 41:
        case 42:
        case 41.1:
        case 42.1:
          if (!this.printer) this.warn('comp', 'Cutter radius compensation (G41/G42) is not applied: the programmed path is drawn.', '공구 반경 보정(G41/G42)은 적용하지 않고 프로그램 경로를 그렸습니다.')
          break
        case 43:
        case 43.1:
        case 44:
        case 49:
          break
        case 80:
          this.cycle = 0
          break
        case 98:
          // Fanuc lathes (G-code system A): G98 feed per minute, G99 feed per revolution
          if (this.opts.lathe && this.dialect !== 'linuxcnc') this.feedMode = 94
          else this.retractToR = false
          break
        case 99:
          if (this.opts.lathe && this.dialect !== 'linuxcnc') this.feedMode = 95
          else this.retractToR = true
          break
        case 73:
        case 76:
        case 81:
        case 82:
        case 83:
        case 84:
        case 85:
        case 86:
        case 87:
        case 88:
        case 89:
        case 74:
          if (this.printer) {
            this.warn(`g:${g}`, `G${g} ignored.`, `G${g}를 무시했습니다.`)
            break
          }
          if (this.opts.lathe && (g === 73 || g === 74 || g === 76)) {
            this.marker(`G${g}`, pc)
            this.warn(`lathe-cycle:${g}`, `Lathe cycle G${g} is shown as a marker; its passes are not computed.`, `선반 사이클 G${g}은 표시점으로만 보여 줍니다 (가공 경로는 계산하지 않음).`)
            break
          }
          if (!this.cycle) this.cycleInitZ = this.pz
          this.cycle = g
          motionInLine = -2
          break
        case 61:
        case 64:
        case 61.1:
        case 15:
        case 16:
        case 68:
        case 69:
        case 50.1:
        case 51.1:
        case 21.1:
        case 5:
        case 5.1:
        case 64.1:
        case 8:
        case 7:
          if (g === 68 || g === 16 || g === 51.1 || g === 5) this.warn(`g:${g}`, `G${g} (rotation, polar or mirror mode) is not applied.`, `G${g}(회전·극좌표·대칭)는 적용하지 않았습니다.`)
          if (g === 7 && this.opts.lathe) this.diameter = true
          if (g === 8 && this.opts.lathe) this.diameter = false
          break
        default:
          this.warn(`g:${g}`, `G${g} ignored.`, `G${g}를 무시했습니다.`)
      }
    }
    if (this.unit !== 1 && !this.unitsSeen.has('inch')) this.unitsSeen.add('inch')
    const u = this.unit
    // F, S, T
    if (has(F_) && !(this.printer && this.ms.length && !this.gs.length)) this.feed = this.feedMode === 93 ? wv[F_] : wv[F_] * u
    if (has(S_) && !(this.gs.includes(50) && this.opts.lathe)) {
      if (this.printer) {
        // S on G-lines of printers is laser power or ignored; M-codes read S below
      } else {
        this.spindle = wv[S_]
        if (this.spindle < this.sMin) this.sMin = this.spindle
        if (this.spindle > this.sMax) this.sMax = this.spindle
      }
    }
    if (has(T_) && !this.ms.some((m) => m === 104 || m === 109 || m === 106 || m === 107 || m === 141 || m === 190 || m === 140)) {
      let t = Math.round(wv[T_])
      if (this.opts.lathe && t >= 100) t = Math.floor(t / 100)
      if (this.printer) {
        if (t >= 0 && t < 64) this.toolSelect(t, pc, '')
      } else {
        this.pendingTool = t
        if (!this.usesM6) this.toolSelect(t, pc, this.toolNames.get(t) ?? this.comment.trim().slice(0, 80))
      }
    }
    // M codes
    for (const m of this.ms) {
      switch (m) {
        case 6:
          this.usesM6 = true
          if (this.pendingTool >= 0) this.toolSelect(this.pendingTool, pc, this.toolNames.get(this.pendingTool) ?? this.comment.trim().slice(0, 80))
          break
        case 3:
        case 4:
          if (this.printer) break
          this.spindleOn = true
          if (has(S_)) this.spindle = wv[S_]
          break
        case 5:
          if (!this.printer) this.spindleOn = false
          break
        case 2:
        case 30:
          if (!this.printer) {
            this.ended = true
            next = this.programCount()
          }
          break
        case 0:
        case 1:
        case 60:
          break
        case 82:
          if (this.printer) this.eRelFlag = false
          break
        case 83:
          if (this.printer) this.eRelFlag = true
          break
        case 104:
        case 109:
          if (this.printer && has(S_) && (!has(T_) || Math.round(wv[T_]) === this.tools[this.toolIndex]?.id)) this.temp = wv[S_]
          else if (this.printer && has(R_) && m === 109) this.temp = wv[R_]
          break
        case 106:
          if (this.printer && (!has(P_) || wv[P_] <= 1)) this.fan = has(S_) ? Math.max(0, Math.min(255, wv[S_] <= 1 && wv[S_] > 0 && !Number.isInteger(wv[S_]) ? wv[S_] * 255 : wv[S_])) : 255
          break
        case 107:
          if (this.printer && (!has(P_) || wv[P_] <= 1)) this.fan = 0
          break
        case 600:
          if (this.printer) this.marker('M600', pc)
          break
        case 98:
          if (!this.printer) return this.fanucCall(pc)
          break
        case 99:
          if (!this.printer) return this.fanucReturn(pc)
          break
        default:
          break
      }
    }
    // parameter assignments take effect after the line's words were read
    for (const [k, v] of this.assigns) this.setParam(k, v)
    // non-modal
    if (nonModal >= 0) {
      switch (nonModal) {
        case 4: {
          // dwell: printers P ms / S s; Fanuc X s or P ms; LinuxCNC P s
          let s = 0
          if (this.printer) s = has(S_) ? wv[S_] : has(P_) ? wv[P_] / 1000 : 0
          else if (this.dialect === 'linuxcnc') s = has(P_) ? wv[P_] : 0
          else s = has(X_) ? wv[X_] : has(U_) ? wv[U_] : has(P_) ? wv[P_] / 1000 : 0
          this.time += Math.max(0, s)
          this.dwell += Math.max(0, s)
          return next
        }
        case 10:
          if (this.printer) {
            this.retractions++
            return next
          }
          return next // data setting (offsets, tool tables): no motion
        case 11:
          return next
        case 92: {
          // set position: printers E (and XYZ: the drawing keeps the machine position)
          if (has(E_)) this.e = wv[E_] * u
          if (mask & AXES_MASK) {
            if (this.printer) {
              // logical position changes, the nozzle does not move: offset = display - new logical
              if (has(X_)) {
                this.ox += this.px - wv[X_] * u
                this.px = wv[X_] * u
              }
              if (has(Y_)) {
                this.oy += this.py - wv[Y_] * u
                this.py = wv[Y_] * u
              }
              if (has(Z_)) {
                this.oz += this.pz - wv[Z_] * u
                this.pz = wv[Z_] * u
              }
            } else {
              if (has(X_)) this.ox += this.px - wv[X_] * u * (this.diameter ? 0.5 : 1)
              if (has(Y_)) this.oy += this.py - wv[Y_] * u
              if (has(Z_)) this.oz += this.pz - wv[Z_] * u
              this.reproject()
            }
          }
          if (!this.printer && (mask & AXES_MASK) === 0 && !has(E_)) {
            this.ox = this.oy = this.oz = 0
            this.reproject()
          }
          return next
        }
        case 52: {
          // local coordinate system (Fanuc): offset from the work zero
          this.ox = has(X_) ? wv[X_] * u : 0
          this.oy = has(Y_) ? wv[Y_] * u : 0
          this.oz = has(Z_) ? wv[Z_] * u : 0
          this.reproject()
          return next
        }
        case 28:
        case 30: {
          if (this.printer) {
            // homing: the axes named (or all) go to 0
            const all = (mask & AXES_MASK) === 0
            const d = this.tmp
            const x = all || has(X_) ? 0 : this.px
            const y = all || has(Y_) ? 0 : this.py
            const z = all || has(Z_) ? 0 : this.pz
            this.ox = this.oy = this.oz = 0
            this.toDisplay(x, y, z, d)
            this.dx = d[0]
            this.dy = d[1]
            this.dz = d[2]
            this.px = x
            this.py = y
            this.pz = z
            this.zMovedSinceWork = true
            return next
          }
          // CNC: to the intermediate point; the reference point itself is a machine position not in the file
          if (mask & AXES_MASK) {
            const [x, y, z] = this.target(wv, mask)
            this.moveTo(x, y, z, K_MOVE, 0, 0, true)
          }
          this.warn('g28', `G${nonModal}: the move to the machine reference point is not drawn (its position is not in the program).`, `G${nonModal}: 기계 원점으로의 이동은 그리지 않았습니다 (위치가 프로그램에 없음).`)
          return next
        }
        case 53: {
          this.warn('g53', 'G53 machine-coordinate moves are drawn in program coordinates (the work offsets are not in the file).', 'G53 기계 좌표 이동은 프로그램 좌표로 그렸습니다 (공작물 좌표 값이 파일에 없음).')
          break
        }
        case 65:
          return this.fanucMacroCall(pc)
        case 29:
          return next
      }
    }
    // motion
    const hasAxes = (mask & (AXES_MASK | (this.opts.lathe ? LATHE_INC_MASK : 0))) !== 0
    if (mask & ((1 << A_) | (1 << B_) | (1 << C_)) && !this.printer) this.warn('rotary', 'Rotary axes (A/B/C) are not applied: positions are drawn without them.', '회전축(A/B/C)은 적용하지 않고 그렸습니다.')
    if (this.printer) {
      const relE = this.eRelFlag || !this.abs
      let de = 0
      if (has(E_)) {
        const ev = wv[E_] * u
        de = relE ? ev : ev - this.e
        this.e = relE ? this.e + ev : ev
      }
      if (this.gs.includes(10) || this.gs.includes(11)) return next
      // firmware settings carry axis letters (M201 X.. Y.. max acceleration, M92 steps, M203, M906 …): a printer
      // line with an M code and no G code never moves
      if (this.ms.length && motionInLine < 0) return next
      const m = motionInLine >= 0 ? motionInLine : this.motion
      // a full circle needs its G2/G3 on the line: firmware commands such as M73 P.. R.. carry an R too
      if (!hasAxes && !((motionInLine === 2 || motionInLine === 3) && (has(I_) || has(J_) || has(R_)))) {
        if (has(E_) && (m === 0 || m === 1)) {
          if (de < 0) this.retractions++
          if (de !== 0) {
            const rate = this.feed > 0 ? this.feed : 1200
            this.time += (Math.abs(de) / rate) * 60
          }
        }
        return next
      }
      const [x, y, z] = this.target(wv, mask)
      const extruding = de > 1e-9
      const kind = extruding ? K_WORK : K_MOVE
      const feature = extruding ? this.feature : 0
      if (extruding) this.filament += de
      if (m === 2 || m === 3) {
        this.arcWords(x, y, z, m === 2, kind, feature, extruding ? de : 0, wv, mask)
      } else this.moveTo(x, y, z, kind, feature, extruding ? de : 0, false)
      return next
    }
    // CNC
    if (this.cycle && (hasAxes || motionInLine === -2) && motionInLine !== 0 && motionInLine !== 1 && motionInLine !== 2 && motionInLine !== 3) {
      this.cannedCycle(wv, mask, pc)
      return next
    }
    if (!hasAxes && !(has(I_) || has(J_) || has(K_)) ) return next
    const m = motionInLine >= 0 ? motionInLine : this.motion
    const [x, y, z] = this.target(wv, mask)
    if (m === 0) {
      this.recordDir(this.px, this.py, this.pz, x, y, z)
      this.moveTo(x, y, z, K_MOVE, 0, 0, true)
    } else if (m === 1) {
      const plunge = Math.abs(x - this.px) < 1e-9 && Math.abs(y - this.py) < 1e-9 && (this.opts.lathe ? false : z < this.pz - 1e-9)
      this.recordDir(this.px, this.py, this.pz, x, y, z)
      this.moveTo(x, y, z, K_WORK, plunge ? 4 : 1)
    } else if (m === 2 || m === 3) {
      this.arcWords(x, y, z, m === 2, K_WORK, 2, 0, wv, mask)
    }
    return next
  }

  /** Target program position from X/Y/Z (and lathe U/W) words in the current distance mode. */
  private target(wv: Float64Array, mask: number): [number, number, number] {
    const u = this.unit
    const has = (k: number) => (mask & (1 << k)) !== 0
    const dia = this.diameter ? 0.5 : 1
    let x = this.px
    let y = this.py
    let z = this.pz
    if (has(X_)) x = this.abs ? wv[X_] * u * dia : this.px + wv[X_] * u * dia
    if (has(Y_)) y = this.abs ? wv[Y_] * u : this.py + wv[Y_] * u
    if (has(Z_)) z = this.abs ? wv[Z_] * u : this.pz + wv[Z_] * u
    if (this.opts.lathe) {
      if (has(U_)) x = this.px + wv[U_] * u * dia
      if (has(W_)) z = this.pz + wv[W_] * u
    }
    return [x, y, z]
  }

  /** G2/G3 from I/J/K or R words. */
  private arcWords(x: number, y: number, z: number, cw: boolean, kind: number, feature: number, de: number, wv: Float64Array, mask: number): void {
    const has = (k: number) => (mask & (1 << k)) !== 0
    const u = this.unit
    const end: [number, number, number] = [x, y, z]
    const [su, sv] = this.uv(this.px, this.py, this.pz)
    const [eu, ev] = this.uv(x, y, z)
    const turns = has(P_) && this.dialect !== 'fanuc' && !this.printer ? Math.max(0, Math.round(wv[P_]) - 1) : 0
    if (has(R_) && !(has(I_) || has(J_) || has(K_))) {
      const r = wv[R_] * u
      const c = this.radiusCentre(su, sv, eu, ev, r, cw)
      if (!c) {
        this.warn(`rfull:${this.lineNo}`, 'An R-form arc ends where it starts (a full circle needs I/J/K): skipped.', 'R 형식 원호의 끝점이 시작점과 같아 건너뛰었습니다 (전체 원은 I/J/K가 필요).')
        return
      }
      this.arcTo(end, c[0], c[1], cw, kind, feature, de, turns, false)
      return
    }
    // I/J/K: offsets from the start (or absolute centre with G90.1)
    let ci = has(I_) ? wv[I_] * u : 0
    const cj = has(J_) ? wv[J_] * u : 0
    const ck = has(K_) ? wv[K_] * u : 0
    if (!(has(I_) || has(J_) || has(K_))) {
      this.warn(`arc-noc:${this.lineNo}`, 'An arc has neither I/J/K nor R: drawn as a straight line.', '원호에 I/J/K도 R도 없어 직선으로 그렸습니다.')
      this.moveTo(x, y, z, kind, feature, de)
      return
    }
    if (this.diameter && this.absIJK) ci *= 0.5
    const [ou, ov] = this.plane === 17 ? [ci, cj] : this.plane === 18 ? [ck, ci] : [cj, ck]
    let cu: number
    let cv: number
    if (this.absIJK) {
      const [au, av] = this.plane === 17 ? [ci, cj] : this.plane === 18 ? [ck, ci] : [cj, ck]
      cu = au
      cv = av
    } else {
      cu = su + ou
      cv = sv + ov
    }
    this.arcTo(end, cu, cv, cw, kind, feature, de, turns, true)
  }

  private marker(label: string, pc: number): void {
    if (this.markers.length > 5000) return
    this.markers.push({ x: this.dx, y: this.dy, z: this.dz, line: pc, label })
  }

  /** Canned drilling cycles (Fanuc/LinuxCNC G73, G76, G81–G89): expanded at each position. */
  private cannedCycle(wv: Float64Array, mask: number, pc: number): void {
    const has = (k: number) => (mask & (1 << k)) !== 0
    const u = this.unit
    if (has(R_)) this.cycleR = wv[R_] * u
    if (has(Z_)) this.cycleZ = wv[Z_] * u
    if (has(Q_)) this.cycleQ = Math.abs(wv[Q_] * u)
    if (has(P_)) this.cycleP = this.dialect === 'linuxcnc' ? wv[P_] : wv[P_] / 1000
    const repeat = has(L_) ? Math.max(1, Math.round(wv[L_])) : has(K_) && this.dialect === 'fanuc' ? Math.max(0, Math.round(wv[K_])) : 1
    this.cycleRepeat = repeat
    if (isNaN(this.cycleInitZ)) this.cycleInitZ = this.pz
    // positions: X/Y absolute or incremental (G91: repeats step)
    for (let rep = 0; rep < repeat; rep++) {
      let x = this.px
      let y = this.py
      if (has(X_)) x = this.abs ? wv[X_] * u : this.px + wv[X_] * u
      if (has(Y_)) y = this.abs ? wv[Y_] * u : this.py + wv[Y_] * u
      // in G91, R is from the initial level and Z from R
      const initZ = this.retractToR ? this.cycleInitZ : this.pz
      const rZ = this.abs ? this.cycleR : this.cycleInitZ + this.cycleR
      const zBottom = this.abs ? this.cycleZ : rZ + this.cycleZ
      const clearZ = Math.max(this.pz, rZ)
      this.drill(x, y, clearZ, rZ, zBottom, this.cycle, this.cycleQ, this.cycleP)
      // retract level: G98 initial level, G99 R plane
      const back = this.retractToR ? rZ : Math.max(this.cycleInitZ, rZ, initZ)
      if (Math.abs(this.pz - back) > 1e-9) this.moveTo(x, y, back, K_MOVE, 0, 0, true)
      this.cycles++
    }
    void pc
  }

  /** One drilled hole: rapid over it, down to R, feed (pecking) to the bottom, out. */
  private drill(x: number, y: number, clearZ: number, rZ: number, zBottom: number, kind: number, peck: number, dwell: number): void {
    if (Math.abs(this.pz - clearZ) > 1e-9 && this.pz < clearZ) this.moveTo(this.px, this.py, clearZ, K_MOVE, 0, 0, true)
    this.moveTo(x, y, this.pz, K_MOVE, 0, 0, true)
    this.moveTo(x, y, rZ, K_MOVE, 0, 0, true)
    if ((kind === 83 || kind === 73) && peck > 1e-6) {
      // G83: back to R after each peck, then rapid down to just above the last depth; G73: a short chip-break retract
      let depth = rZ
      const clear = Math.min(peck * 0.25, 0.5 * this.unit)
      let n = 0
      while (depth > zBottom + 1e-9 && n++ < 1000) {
        const target = Math.max(zBottom, depth - peck)
        if (n > 1 && depth < this.pz - 1e-9) this.moveTo(x, y, Math.min(rZ, depth + clear), K_MOVE, 0, 0, true)
        this.moveTo(x, y, target, K_WORK, 3)
        depth = target
        if (depth > zBottom + 1e-9) this.moveTo(x, y, kind === 83 ? rZ : Math.min(rZ, depth + clear), K_MOVE, 0, 0, true)
      }
    } else this.moveTo(x, y, zBottom, K_WORK, 3)
    if (dwell > 0 && (kind === 82 || kind === 89 || kind === 88 || kind === 86)) {
      this.time += dwell
      this.dwell += dwell
    }
    // feed out for boring/reaming/tapping, rapid out otherwise
    const feedOut = kind === 85 || kind === 89 || kind === 84 || kind === 74 || kind === 86 || kind === 88 || kind === 87 || kind === 76
    this.moveTo(x, y, rZ, feedOut ? K_WORK : K_MOVE, feedOut ? 3 : 0, 0, !feedOut)
  }

  // ------------------------------------------------------------------------------------------ Fanuc control

  private programCount(): number {
    return this.program ? this.program.count : 0
  }

  /** An `O1234` line: the start of a (sub)program. Reaching another program's start ends the main program. */
  private programNumber(text: string, pc: number): number {
    const m = /^\s*(?:N\d+\s*)?[oO:]\s*(\d+)/.exec(text)
    if (!m) {
      this.unknownWord('O')
      return pc + 1
    }
    const c = /\(([^)]*)\)/.exec(text)
    if (c && !this.programName) this.programName = `O${m[1]} ${c[1]}`.trim()
    else if (!this.programName) this.programName = `O${m[1]}`
    if (this.frames.length === 0 && this.seenProgram && this.program) {
      // the main program ran into a subprogram stored after it: stop (it ends with M30 normally)
      this.ended = true
      return this.program.count
    }
    this.seenProgram = true
    return pc + 1
  }
  private seenProgram = false
  programName = ''

  private fanucCall(pc: number): number {
    const wv = this.wv
    const has = (k: number) => (this.wmask & (1 << k)) !== 0
    if (!has(P_)) {
      this.warn('m98p', 'M98 without P: ignored.', 'P 없는 M98을 무시했습니다.')
      return pc + 1
    }
    let p = Math.round(wv[P_])
    let times = has(L_) ? Math.round(wv[L_]) : has(K_) ? Math.round(wv[K_]) : 1
    const pStr = String(p)
    if (!has(L_) && !has(K_) && pStr.length > 4) {
      // P####nnnn: repetitions then program number
      times = Number(pStr.slice(0, pStr.length - 4))
      p = Number(pStr.slice(-4))
    }
    const target = this.index?.o.get(String(p))
    if (target === undefined) {
      this.marker(`M98 P${p}`, pc)
      this.warn(`nosub:${p}`, `Subprogram O${p} is not in this file: its moves are not drawn.`, `하위 프로그램 O${p}가 이 파일에 없어 그 경로는 그리지 않았습니다.`)
      return pc + 1
    }
    if (times < 1) return pc + 1
    if (this.frames.length > 50) {
      this.warn('depth', 'Subprogram calls nest more than 50 deep: stopped.', '하위 프로그램 호출이 50단계를 넘어 멈췄습니다.')
      throw new StopRun()
    }
    this.frames.push({ returnPc: pc + 1, locals: this.frameLocals ?? new Map(), repeat: times, start: target + 1, label: String(p), loops: [] })
    // M98 shares the caller's locals (only G65 gets new ones)
    return target + 1
  }

  private fanucMacroCall(pc: number): number {
    const text = this.program?.line(pc) ?? ''
    const has = (k: number) => (this.wmask & (1 << k)) !== 0
    if (!has(P_)) return pc + 1
    const p = Math.round(this.wv[P_])
    const target = this.index?.o.get(String(p))
    if (target === undefined) {
      this.marker(`G65 P${p}`, pc)
      this.warn(`nosub:${p}`, `Macro O${p} is not in this file: its moves are not drawn.`, `매크로 O${p}가 이 파일에 없어 그 경로는 그리지 않았습니다.`)
      return pc + 1
    }
    const locals = new Map<number | string, number>()
    for (const [letter, num] of Object.entries(G65_ARGS)) {
      const k = L(letter)
      if (this.wmask & (1 << k)) locals.set(num, this.wv[k])
    }
    void text
    const times = has(L_) ? Math.max(1, Math.round(this.wv[L_])) : 1
    if (this.frames.length > 50) throw new StopRun()
    this.frames.push({ returnPc: pc + 1, locals, repeat: times, start: target + 1, label: String(p), loops: [] })
    return target + 1
  }

  private fanucReturn(pc: number): number {
    const f = this.frames[this.frames.length - 1]
    if (!f) {
      this.warn('m99main', 'M99 in the main program: the machine would repeat the program; it is drawn once.', '주 프로그램의 M99: 기계에서는 프로그램을 반복하지만 한 번만 그렸습니다.')
      this.ended = true
      return this.programCount()
    }
    if (--f.repeat > 0) return f.start
    this.frames.pop()
    const has = (k: number) => (this.wmask & (1 << k)) !== 0
    if (has(P_) && this.index) {
      const ln = this.index.n.get(Math.round(this.wv[P_]))
      if (ln?.length) return ln.find((l) => l >= f.returnPc - 1) ?? ln[0]
    }
    return f.returnPc
  }

  /** Fanuc custom macro statements: IF [..] GOTO n, IF [..] THEN …, GOTO n, WHILE [..] DOm, ENDm. */
  private fanucControl(text: string, pc: number): number {
    const body = text.replace(/^\s*(?:\/\s*)?(?:N\d+\s*)?/i, '').replace(/\([^)]*\)/g, '').trim()
    let m = /^IF\s*(\[.*\])\s*GOTO\s*(\S+)/i.exec(body)
    if (m) return this.eval(m[1]) ? this.gotoN(m[2], pc) : pc + 1
    m = /^IF\s*(\[.*\])\s*THEN\s*(.*)$/i.exec(body)
    if (m) {
      if (this.eval(m[1])) {
        const a = /^#\s*(\d+|\[[^\]]*\]|<[^>]*>)\s*=\s*(.*)$/.exec(m[2])
        if (a) this.setParam(a[1].startsWith('<') ? a[1].slice(1, -1).toLowerCase() : a[1].startsWith('[') ? Math.round(this.eval(a[1])) : Number(a[1]), this.eval(a[2]))
      }
      return pc + 1
    }
    m = /^GOTO\s*(\S+)/i.exec(body)
    if (m) return this.gotoN(m[1], pc)
    m = /^WHILE\s*(\[.*\])\s*DO\s*(\d+)/i.exec(body)
    if (m) {
      const loops = this.loops
      const label = m[2]
      if (this.eval(m[1])) {
        const top = loops[loops.length - 1]
        if (!top || top.start !== pc) loops.push({ kind: 'fanuc', label, start: pc, left: 0 })
        return pc + 1
      }
      const top = loops[loops.length - 1]
      if (top && top.start === pc) loops.pop()
      return this.findForward(pc, (l) => new RegExp(`^\\s*(?:N\\d+\\s*)?END\\s*${label}\\b`, 'i').test(l), (l) => new RegExp(`\\bDO\\s*${label}\\b`, 'i').test(l)) + 1
    }
    m = /^END\s*(\d+)/i.exec(body)
    if (m) {
      const loops = this.loops
      const top = loops[loops.length - 1]
      if (top && top.label === m[1]) return top.start
      this.warn(`end:${pc}`, `END${m[1]} without a matching WHILE … DO${m[1]}.`, `짝이 맞는 WHILE … DO${m[1]} 없는 END${m[1]}.`)
      return pc + 1
    }
    m = /^DO\s*(\d+)/i.exec(body)
    if (m) {
      // DOm without WHILE: an endless loop on the machine; run it once
      this.warn('do-endless', 'DO without WHILE loops forever on the machine: drawn once.', 'WHILE 없는 DO는 기계에서 끝없이 반복합니다. 한 번만 그렸습니다.')
      return pc + 1
    }
    this.unknownWord(body.split(/\s/)[0] ?? '')
    return pc + 1
  }

  private gotoN(arg: string, pc: number): number {
    const n = Math.round(/^[\d.]+$/.test(arg) ? Number(arg) : this.eval(arg))
    const lines = this.index?.n.get(n)
    if (!lines?.length) {
      this.warn(`goto:${n}`, `GOTO ${n}: no block N${n} in this file; continuing.`, `GOTO ${n}: 이 파일에 N${n} 블록이 없어 다음 줄로 진행합니다.`)
      return pc + 1
    }
    // the nearest one after the jump, else the first (backward jump)
    return lines.find((l) => l > pc) ?? lines[0]
  }

  /** Finds the line matching `end` after `pc`, skipping nested pairs opened by `open`. Returns the line index, or count-1. */
  private findForward(pc: number, end: (l: string) => boolean, open?: (l: string) => boolean): number {
    const p = this.program
    if (!p) return pc
    let depth = 0
    const lim = Math.min(p.count, pc + 2_000_000)
    for (let i = pc + 1; i < lim; i++) {
      const l = p.line(i)
      if (open && open(l)) depth++
      else if (end(l)) {
        if (depth === 0) return i
        depth--
      }
    }
    this.warn(`noend:${pc}`, 'A block structure is never closed: the rest of the file is skipped.', '블록 구조가 닫히지 않아 나머지를 건너뛰었습니다.', pc)
    return p.count - 1
  }

  // ------------------------------------------------------------------------------------------ LinuxCNC o-words

  private oWord(text: string, pc: number): number {
    const m = /^\s*(?:\/\s*)?(?:N\d+\s*)?[oO]\s*(<[^>]*>|\d+)\s*([a-zA-Z]+)?\s*(.*)$/.exec(text)
    if (!m) return pc + 1
    const label = m[1].startsWith('<') ? m[1].slice(1, -1).replace(/\s+/g, '').toLowerCase() : String(Number(m[1]))
    const kw = (m[2] ?? '').toLowerCase()
    const rest = m[3].replace(/\([^)]*\)/g, '').replace(/;.*$/, '').trim()
    const same = (k: string) => (l: string) => new RegExp(`^\\s*(?:N\\d+\\s*)?[oO]\\s*${m[1].startsWith('<') ? `<\\s*${escapeRe(label)}\\s*>` : `0*${label}`}\\s*(${k})\\b`, 'i').test(l)
    const loops = this.loops
    switch (kw) {
      case 'sub': {
        // a definition met in passing: skip to its end
        return this.findForward(pc, same('endsub')) + 1
      }
      case 'endsub':
      case 'return': {
        if (rest) this.globals.set('_value', this.eval(rest))
        const f = this.frames.pop()
        if (!f) {
          this.warn(`endsub:${pc}`, `o${label} ${kw} outside a subroutine call.`, `서브루틴 호출 밖의 o${label} ${kw}.`)
          return pc + 1
        }
        return f.returnPc
      }
      case 'call': {
        const target = this.index?.o.get(label)
        const args: number[] = []
        for (const a of rest.matchAll(/\[[^\]]*(?:\[[^\]]*\][^\]]*)*\]/g)) args.push(this.eval(a[0]))
        if (target === undefined) {
          this.marker(`o<${label}> call`, pc)
          this.warn(`nosub:${label}`, `Subroutine o<${label}> is not in this file (an external ${label}.ngc?): its moves are not drawn.`, `서브루틴 o<${label}>가 이 파일에 없습니다 (외부 ${label}.ngc?). 그 경로는 그리지 않았습니다.`)
          return pc + 1
        }
        if (this.frames.length > 50) {
          this.warn('depth', 'Subroutine calls nest more than 50 deep: stopped.', '서브루틴 호출이 50단계를 넘어 멈췄습니다.')
          throw new StopRun()
        }
        const locals = new Map<number | string, number>()
        args.forEach((v, i) => locals.set(i + 1, v))
        this.frames.push({ returnPc: pc + 1, locals, repeat: 1, start: target + 1, label, loops: [] })
        return target + 1
      }
      case 'while': {
        const top = loops[loops.length - 1]
        // `do … while`: the while closes a do loop
        if (top && top.kind === 'do' && top.label === label) {
          if (this.eval(rest || '0')) return top.start + 1
          loops.pop()
          return pc + 1
        }
        if (this.eval(rest || '0')) {
          if (!top || top.start !== pc) loops.push({ kind: 'while', label, start: pc, left: 0 })
          return pc + 1
        }
        if (top && top.start === pc) loops.pop()
        return this.findForward(pc, same('endwhile')) + 1
      }
      case 'endwhile': {
        const top = loops[loops.length - 1]
        if (top && top.label === label) return top.start
        return pc + 1
      }
      case 'do':
        loops.push({ kind: 'do', label, start: pc, left: 0 })
        return pc + 1
      case 'repeat': {
        const n = Math.round(this.eval(rest || '0'))
        if (n <= 0) return this.findForward(pc, same('endrepeat')) + 1
        loops.push({ kind: 'repeat', label, start: pc, left: n })
        return pc + 1
      }
      case 'endrepeat': {
        const top = loops[loops.length - 1]
        if (top && top.label === label) {
          if (--top.left > 0) return top.start + 1
          loops.pop()
        }
        return pc + 1
      }
      case 'if': {
        if (this.eval(rest || '0')) {
          this.ifTaken.set(label, true)
          return pc + 1
        }
        this.ifTaken.set(label, false)
        return this.findForward(pc, same('elseif|else|endif')) + (this.program && /\belseif\b/i.test(this.program.line(this.findForward(pc, same('elseif|else|endif')))) ? 0 : 1)
      }
      case 'elseif': {
        if (this.ifTaken.get(label)) return this.findForward(pc, same('endif')) + 1
        if (this.eval(rest || '0')) {
          this.ifTaken.set(label, true)
          return pc + 1
        }
        const nx = this.findForward(pc, same('elseif|else|endif'))
        return this.program && /\belseif\b/i.test(this.program.line(nx)) ? nx : nx + 1
      }
      case 'else':
        if (this.ifTaken.get(label)) return this.findForward(pc, same('endif')) + 1
        return pc + 1
      case 'endif':
        this.ifTaken.delete(label)
        return pc + 1
      case 'break': {
        // leave the innermost loop with this label
        while (loops.length && loops[loops.length - 1].label !== label) loops.pop()
        const top = loops.pop()
        if (!top) return pc + 1
        const endKw = top.kind === 'repeat' ? 'endrepeat' : top.kind === 'do' ? 'while' : 'endwhile'
        return this.findForward(pc, same(endKw)) + 1
      }
      case 'continue': {
        const top = loops[loops.length - 1]
        if (top && top.label === label) return top.kind === 'while' ? top.start : top.start + 1
        return pc + 1
      }
      default:
        // `O1234` as a plain program number (Fanuc-style programs in .ngc)
        return this.programNumber(text, pc)
    }
  }
  private ifTaken = new Map<string, boolean>()

  // ------------------------------------------------------------------------------------------ printers

  private printerComment(c: string): void {
    const s = c.trim()
    if (!s) return
    const ch = s.charCodeAt(0)
    // features
    let m: RegExpExecArray | null
    if ((ch === 84 || ch === 70 || ch === 102) && (m = /^(?:TYPE|FEATURE|feature)\s*:?\s*(.+)$/.exec(s))) {
      const label = m[1].trim()
      const idx = canonFeature(label)
      this.feature = idx
      const labels = this.featureLabels[idx]
      if (labels.length < 6 && !labels.includes(label)) labels.push(label)
      return
    }
    if (!this.opts.layerComments) return
    if (s === 'LAYER_CHANGE' || s === 'CHANGE_LAYER' || /^LAYER\s*:\s*-?\d+/.test(s) || /^layer\s+\d+\s*,\s*Z\s*=/i.test(s) || /^BEGIN_LAYER_OBJECT\b/.test(s) || /^LAYER_CHANGE\b/.test(s)) {
      this.layerMark()
      const z = /Z\s*=\s*([\d.]+)/i.exec(s)
      if (z) this.pendingZ = Number(z[1]) * this.unit
      return
    }
    if ((m = /^(?:Z|Z_HEIGHT)\s*:\s*(-?[\d.]+)/.exec(s))) {
      this.pendingZ = Number(m[1]) * this.unit
      const ly = this.layers[this.layers.length - 1]
      if (!isNaN(ly.z)) return
      return
    }
    if ((m = /^(?:HEIGHT|LAYER_HEIGHT)\s*:\s*([\d.]+)/.exec(s))) {
      this.pendingHeight = Number(m[1]) * this.unit
      const ly = this.layers[this.layers.length - 1]
      if (!isNaN(ly.z)) ly.height = this.pendingHeight
      return
    }
    if ((m = /^(?:WIDTH|LINE_WIDTH)\s*:\s*([\d.]+)/.exec(s))) {
      this.width = Number(m[1]) * this.unit
      return
    }
  }

  // ------------------------------------------------------------------------------------------ Sinumerik

  private execSinumerik(raw: string, pc: number): number {
    // comments, block number, label
    let text = raw
    const sc = indexOutsideQuotes(text, ';')
    const comment = sc >= 0 ? text.slice(sc + 1) : ''
    if (sc >= 0) text = text.slice(0, sc)
    text = text.trim()
    if (comment) this.commentWord(comment)
    if (!text) return pc + 1
    text = text.replace(/^\/\d?\s*/, '').replace(/^N\d+\s*/i, '').replace(/^:\d+\s*/, '')
    const lab = /^([A-Za-z_]\w*):(?!=)\s*/.exec(text)
    if (lab) text = text.slice(lab[0].length)
    if (!text) return pc + 1
    const upper = text.toUpperCase()
    const first = /^[A-Z_]\w*/.exec(upper)?.[0] ?? ''
    const loops = this.loops
    // control structures
    switch (first) {
      case 'PROC':
        if (this.frames.length === 0 && pc > 0 && this.seenProgram) {
          // a subprogram stored after the main program
          return this.findForward(pc, (l) => /^\s*(?:N\d+\s*)?(M17|RET|M2|M30)\b/i.test(l)) + 1
        }
        this.seenProgram = true
        return pc + 1
      case 'DEF': {
        const body = text.slice(3).trim().replace(/^(REAL|INT|BOOL|STRING\s*\[\d+\]|STRING|CHAR|AXIS|FRAME)\s+/i, '')
        for (const part of splitTopLevel(body, ',')) {
          const a = /^\s*([A-Za-z_]\w*)(?:\[[^\]]*\])?\s*(?:=\s*(.*))?$/.exec(part)
          if (a) this.userVars.set(a[1].toUpperCase(), a[2] !== undefined && !/^"/.test(a[2].trim()) ? this.eval(a[2]) : 0)
        }
        return pc + 1
      }
      case 'IF': {
        const g = /^IF\s+(.*?)\s+(GOTOF|GOTOB|GOTO|GOTOC)\s+(\w+)\s*$/i.exec(text)
        if (g) return this.eval(g[1]) ? this.sGoto(g[2].toUpperCase(), g[3], pc) : pc + 1
        const cond = text.slice(2).trim()
        if (this.eval(cond)) return pc + 1
        // to ELSE or ENDIF on the same nesting level
        const nx = this.findForward(pc, (l) => /^\s*(?:N\d+\s*)?(ELSE|ENDIF)\b/i.test(stripS(l)), (l) => /^\s*(?:N\d+\s*)?IF\b(?!.*\bGOTO[FBC]?\b)/i.test(stripS(l)))
        return nx + 1
      }
      case 'ELSE':
        return this.findForward(pc, (l) => /^\s*(?:N\d+\s*)?ENDIF\b/i.test(stripS(l)), (l) => /^\s*(?:N\d+\s*)?IF\b(?!.*\bGOTO[FBC]?\b)/i.test(stripS(l))) + 1
      case 'ENDIF':
        return pc + 1
      case 'WHILE': {
        const top = loops[loops.length - 1]
        if (this.eval(text.slice(5))) {
          if (!top || top.start !== pc) loops.push({ kind: 'swhile', label: '', start: pc, left: 0 })
          return pc + 1
        }
        if (top && top.start === pc) loops.pop()
        return this.findForward(pc, (l) => /^\s*(?:N\d+\s*)?ENDWHILE\b/i.test(stripS(l)), (l) => /^\s*(?:N\d+\s*)?WHILE\b/i.test(stripS(l))) + 1
      }
      case 'ENDWHILE': {
        const top = loops[loops.length - 1]
        return top && top.kind === 'swhile' ? top.start : pc + 1
      }
      case 'FOR': {
        const f = /^FOR\s+([A-Za-z_]\w*(?:\[\d+\])?)\s*=\s*(.+?)\s+TO\s+(.+)$/i.exec(text)
        if (!f) {
          this.warn(`for:${pc}`, 'A FOR statement could not be read.', 'FOR 문을 읽을 수 없습니다.')
          return pc + 1
        }
        const key = f[1].toUpperCase().replace(/\[(\d+)\]/, '$1')
        const from = this.eval(f[2])
        const to = this.eval(f[3])
        this.setParam(key, from)
        if (from > to) return this.findForward(pc, (l) => /^\s*(?:N\d+\s*)?ENDFOR\b/i.test(stripS(l)), (l) => /^\s*(?:N\d+\s*)?FOR\b/i.test(stripS(l))) + 1
        loops.push({ kind: 'for', label: '', start: pc, left: 0, varKey: key, to })
        return pc + 1
      }
      case 'ENDFOR': {
        const top = loops[loops.length - 1]
        if (!top || top.kind !== 'for' || top.varKey === undefined) return pc + 1
        const v = (this.scope.get(top.varKey) ?? 0) + 1
        this.setParam(top.varKey, v)
        if (v <= (top.to ?? 0)) return top.start + 1
        loops.pop()
        return pc + 1
      }
      case 'LOOP':
        loops.push({ kind: 'loop', label: '', start: pc, left: 0 })
        this.warn(`loop:${pc}`, 'LOOP … ENDLOOP repeats forever on the machine: its body is drawn once.', 'LOOP … ENDLOOP은 기계에서 끝없이 반복합니다. 한 번만 그렸습니다.', pc)
        return pc + 1
      case 'ENDLOOP': {
        const top = loops[loops.length - 1]
        if (top && top.kind === 'loop') loops.pop()
        return pc + 1
      }
      case 'REPEAT': {
        const rp = /^REPEAT\s+(\w+)(?:\s+(\w+))?(?:\s+P\s*=\s*(\S+))?/i.exec(text)
        if (rp) {
          // REPEAT a section between labels P times: executed once here, with a warning
          this.warn(`repeat:${pc}`, 'REPEAT of a labelled section is not expanded: the section is drawn where it stands.', '레이블 구간의 REPEAT는 펼치지 않았습니다.', pc)
          return pc + 1
        }
        loops.push({ kind: 'srepeat', label: '', start: pc, left: 0 })
        return pc + 1
      }
      case 'UNTIL': {
        const top = loops[loops.length - 1]
        if (top && top.kind === 'srepeat') {
          if (this.eval(text.slice(5))) {
            loops.pop()
            return pc + 1
          }
          return top.start + 1
        }
        return pc + 1
      }
      case 'GOTOF':
      case 'GOTOB':
      case 'GOTO':
      case 'GOTOC': {
        const t = /^\w+\s+(\w+)/.exec(text)
        return t ? this.sGoto(first, t[1], pc) : pc + 1
      }
      case 'MSG': {
        const s = /MSG\s*\(\s*"([^"]*)"?/i.exec(text)
        if (s && s[1]) this.messages.push({ line: pc, text: s[1].slice(0, 200) })
        return pc + 1
      }
      case 'M17':
      case 'RET': {
        const f = this.frames.pop()
        if (!f) {
          this.ended = true
          return this.programCount()
        }
        if (--f.repeat > 0) {
          this.frames.push(f)
          return f.start
        }
        return f.returnPc
      }
      case 'MCALL': {
        const call = text.slice(5).trim()
        if (!call) {
          this.mcall = null
          return pc + 1
        }
        const c = /^(\w+)\s*(?:\((.*)\))?/.exec(call)
        if (c) this.mcall = { name: c[1].toUpperCase(), args: this.args(c[2] ?? '') }
        return pc + 1
      }
      case 'TRANS':
      case 'ATRANS':
      case 'ROT':
      case 'AROT':
      case 'SCALE':
      case 'ASCALE':
      case 'MIRROR':
      case 'AMIRROR':
        this.sFrame(first, text)
        return pc + 1
      case 'STOPRE':
      case 'SUPA':
      case 'G500':
      case 'CFTCP':
      case 'SOFT':
      case 'BRISK':
      case 'FFWON':
      case 'FFWOF':
      case 'TRAFOOF':
      case 'SAVE':
      case 'DISPLOF':
      case 'DISPLON':
      case 'EXTERN':
      case 'SETMS':
      case 'G64':
      case 'G60':
      case 'G601':
      case 'CYCLE832':
      case 'WORKPIECE':
        if (first === 'SUPA') break
        if (first === 'WORKPIECE') this.marker('WORKPIECE', pc)
        return pc + 1
      case 'TRAORI':
      case 'TRACYL':
      case 'TRANSMIT':
        this.warn(`trafo:${first}`, `${first} (kinematic transformation) is not applied.`, `${first}(기구 변환)은 적용하지 않았습니다.`)
        return pc + 1
    }
    // a cycle or subprogram call: NAME(args) or L123 [P n] or a bare name
    const call = /^([A-Z_]\w*)\s*\((.*)\)\s*$/i.exec(text)
    if (call && !/^(G|M|X|Y|Z|T|D|S|F)\d*$/i.test(call[1])) {
      this.sCall(call[1].toUpperCase(), this.args(call[2]), pc)
      return this.afterCall ?? pc + 1
    }
    const sub = /^(L\d+)(?:\s+P\s*=?\s*(\d+))?\s*$/i.exec(text)
    if (sub) return this.sSub(sub[1].toUpperCase(), sub[2] ? Number(sub[2]) : 1, pc)
    if (/^[A-Z_]\w*$/i.test(text) && !/^(G|M|T|D|S|F|H)\d+$/i.test(text) && !/^(CIP|CT|G\d+)$/i.test(text) && !this.userVars.has(upper) && !SIN_KEYWORDS.has(upper)) {
      return this.sSub(upper, 1, pc)
    }
    // words
    return this.sWords(text, pc)
  }
  private afterCall: number | null = null

  private args(s: string): number[] {
    return splitTopLevel(s, ',').map((a) => (a.trim() === '' ? NaN : /^\s*"/.test(a) ? NaN : this.eval(a)))
  }

  private sGoto(kind: string, label: string, pc: number): number {
    const target = this.index?.labels.get(label.toUpperCase())
    if (target === undefined) {
      // GOTOF/GOTOB also accept block numbers (N10)
      const n = /^N?(\d+)$/i.exec(label)
      if (n && this.program) {
        const re = new RegExp(`^\\s*N${n[1]}\\b`, 'i')
        if (kind !== 'GOTOB') for (let i = pc + 1; i < this.program.count; i++) if (re.test(this.program.line(i))) return i
        if (kind !== 'GOTOF') for (let i = pc - 1; i >= 0; i--) if (re.test(this.program.line(i))) return i
      }
      this.warn(`label:${label}`, `${kind} ${label}: the label is not in this file; continuing.`, `${kind} ${label}: 레이블이 이 파일에 없어 다음 줄로 진행합니다.`)
      return pc + 1
    }
    if (kind === 'GOTOF' && target < pc) this.warn(`gotof:${label}`, `GOTOF ${label} points backwards.`, `GOTOF ${label}가 뒤쪽을 가리킵니다.`)
    return target
  }

  private sSub(name: string, times: number, pc: number): number {
    const target = this.index?.labels.get(`PROC ${name}`)
    if (target === undefined) {
      this.marker(name, pc)
      this.warn(`nosub:${name}`, `Subprogram ${name} is not in this file (its own .spf): its moves are not drawn.`, `하위 프로그램 ${name}이 이 파일에 없습니다 (별도 .spf). 그 경로는 그리지 않았습니다.`)
      return pc + 1
    }
    if (this.frames.length > 50) throw new StopRun()
    this.frames.push({ returnPc: pc + 1, locals: new Map(), repeat: Math.max(1, times), start: target + 1, label: name, loops: [] })
    return target + 1
  }

  /** A Sinumerik cycle call: drilling cycles (and HOLES patterns of a modal drilling cycle) are drawn;
   *  others are markers. */
  private sCall(name: string, a: number[], pc: number): void {
    this.afterCall = null
    const v = (i: number, d = 0) => (isFinite(a[i]) ? a[i] : d)
    const u = this.unit
    if (/^CYCLE8[1-9]$|^CYCLE840$/.test(name)) {
      this.sDrill(name, a)
      return
    }
    if (name === 'HOLES1' || name === 'HOLES2') {
      // HOLES1(SPCA, SPCO, STA1, FDIS, DBH, NUM), HOLES2(CPA, CPO, RAD, STA1, INDA, NUM)
      const pts: [number, number][] = []
      if (name === 'HOLES1') {
        const ang = v(2) * DEG
        const n = Math.max(0, Math.min(1000, Math.round(v(5))))
        for (let i = 0; i < n; i++) {
          const d = (v(3) + i * v(4)) * u
          pts.push([v(0) * u + d * Math.cos(ang), v(1) * u + d * Math.sin(ang)])
        }
      } else {
        const n = Math.max(0, Math.min(1000, Math.round(v(5))))
        const inda = isFinite(a[4]) && a[4] !== 0 ? a[4] : n > 0 ? 360 / n : 0
        for (let i = 0; i < n; i++) {
          const ang = (v(3) + i * inda) * DEG
          pts.push([v(0) * u + v(2) * u * Math.cos(ang), v(1) * u + v(2) * u * Math.sin(ang)])
        }
      }
      if (!this.mcall) {
        // positions only: rapid to each
        for (const [x, y] of pts) this.moveTo(x, y, this.pz, K_MOVE, 0, 0, true)
        this.marker(name, pc)
        return
      }
      for (const [x, y] of pts) {
        this.moveTo(x, y, this.pz, K_MOVE, 0, 0, true)
        this.sDrill(this.mcall.name, this.mcall.args)
      }
      return
    }
    this.marker(name, pc)
    this.cycles++
    this.warn(`cycle:${name}`, `Cycle ${name} is shown as a marker; its toolpath is not computed.`, `사이클 ${name}은 표시점으로만 보여 줍니다 (경로는 계산하지 않음).`)
  }

  /** CYCLE81(RTP, RFP, SDIS, DP, DPR, …), CYCLE82 (+DTB), CYCLE83 (FDEP, FDPR, DAM, …), CYCLE84/840/85–89. */
  private sDrill(name: string, a: number[]): void {
    const u = this.unit
    const v = (i: number) => (isFinite(a[i]) ? a[i] * u : NaN)
    if (!/^CYCLE8[1-9]$|^CYCLE840$/.test(name)) {
      this.marker(name, this.lineNo)
      this.warn(`cycle:${name}`, `Cycle ${name} is shown as a marker; its toolpath is not computed.`, `사이클 ${name}은 표시점으로만 보여 줍니다 (경로는 계산하지 않음).`)
      return
    }
    const rtp = isFinite(v(0)) ? v(0) : this.pz
    const rfp = isFinite(v(1)) ? v(1) : 0
    const sdis = isFinite(v(2)) ? v(2) : 0
    const dp = isFinite(v(3)) ? v(3) : isFinite(v(4)) ? rfp - Math.abs(v(4)) : rfp
    const rZ = rfp + Math.abs(sdis)
    let peck = 0
    let kind = 81
    if (name === 'CYCLE83') {
      kind = 83
      const fdep = v(5)
      const fdpr = v(6)
      const first = isFinite(fdep) ? rfp - fdep : isFinite(fdpr) ? Math.abs(fdpr) : 0
      peck = Math.abs(first) || Math.abs(isFinite(v(7)) ? v(7) : 0)
    } else if (name === 'CYCLE82') kind = 82
    else if (name === 'CYCLE85' || name === 'CYCLE89' || name === 'CYCLE84' || name === 'CYCLE840') kind = 85
    this.drill(this.px, this.py, Math.max(this.pz, rZ), rZ, dp, kind, peck, name === 'CYCLE82' && isFinite(a[5]) ? a[5] : 0)
    if (Math.abs(this.pz - rtp) > 1e-9) this.moveTo(this.px, this.py, rtp, K_MOVE, 0, 0, true)
    this.cycles++
  }

  private sFrame(kind: string, text: string): void {
    const u = this.unit
    const val = (ax: string) => {
      const m = new RegExp(`\\b${ax}\\s*=?\\s*(${EXPR_TOKEN})`, 'i').exec(text.slice(kind.length))
      return m ? this.eval(m[1]) : NaN
    }
    if (kind === 'TRANS' || kind === 'ATRANS') {
      const x = val('X')
      const y = val('Y')
      const z = val('Z')
      if (kind === 'TRANS') {
        this.ox = isFinite(x) ? x * u : 0
        this.oy = isFinite(y) ? y * u : 0
        this.oz = isFinite(z) ? z * u : 0
        this.rot = 0
      } else {
        // additive, in the rotated frame
        const dx = (isFinite(x) ? x : 0) * u
        const dy = (isFinite(y) ? y : 0) * u
        const c = Math.cos(this.rot)
        const s = Math.sin(this.rot)
        this.ox += dx * c - dy * s
        this.oy += dx * s + dy * c
        this.oz += (isFinite(z) ? z : 0) * u
      }
    } else if (kind === 'ROT' || kind === 'AROT') {
      const rpl = /\bRPL\s*=\s*(\S+)/i.exec(text)
      const zr = val('Z')
      const ang = rpl ? this.eval(rpl[1]) : isFinite(zr) ? zr : 0
      if (/\b[XY]\s*=?\s*-?[\d.(R]/i.test(text.slice(kind.length)) && !rpl) this.warn('rot-xy', 'Rotations about X or Y are not applied.', 'X·Y축 회전은 적용하지 않았습니다.')
      if (kind === 'ROT') {
        if (!rpl && !isFinite(zr)) {
          // ROT alone: clears the whole frame
          this.ox = this.oy = this.oz = 0
        }
        this.rot = ang * DEG
      } else this.rot += ang * DEG
    } else {
      this.warn(`frame:${kind}`, `${kind} is not applied.`, `${kind}는 적용하지 않았습니다.`)
    }
    this.reproject()
  }

  /** Address words of a Sinumerik block. */
  private sWords(text: string, pc: number): number {
    const toks = sTokens(text)
    const u0 = this.unit
    let motion = -1
    let cip = false
    let ct = false
    const w: Record<string, number> = {}
    const absAx: Record<string, 'AC' | 'IC' | undefined> = {}
    const ms: number[] = []
    let next = pc + 1
    let dwell = false
    for (const tok of toks) {
      // assignments to R parameters and variables: R1=…, NAME=…, R[1]=…
      const asg = /^(R\d+|R\[[^\]]+\]|[A-Z_]\w*)\s*=\s*(.*)$/i.exec(tok)
      if (asg) {
        let key = asg[1].toUpperCase()
        const valSrc = asg[2]
        if (/^R\[/.test(key)) key = `R${Math.round(this.eval(key.slice(2, -1)))}`
        if (/^R\d+$/.test(key) || this.userVars.has(key)) {
          this.setParam(key, this.eval(valSrc))
          continue
        }
        // address with an expression: X=…, CR=…, I=AC(…), F=…, T="name"
        if (key === 'T' && /^"/.test(valSrc)) {
          const name = valSrc.replace(/"/g, '')
          let id = this.sToolIds.get(name)
          if (id === undefined) {
            id = this.sToolIds.size + 1
            this.sToolIds.set(name, id)
          }
          this.pendingTool = id
          if (!this.usesM6Global) this.toolSelect(id, pc, name)
          else this.toolNames.set(id, name)
          continue
        }
        const ac = /^(AC|IC|DC|ACP|ACN)\s*\((.*)\)$/i.exec(valSrc)
        if (ac) {
          absAx[key] = ac[1].toUpperCase() === 'IC' ? 'IC' : 'AC'
          w[key] = this.eval(ac[2])
        } else w[key] = this.eval(valSrc)
        continue
      }
      const m = /^([A-Z]+)(-?[\d.]+)?$/i.exec(tok)
      if (!m) {
        this.unknownWord(tok)
        continue
      }
      const L0 = m[1].toUpperCase()
      const num = m[2] !== undefined ? Number(m[2]) : NaN
      if (L0 === 'G' && isFinite(num)) {
        const g = num
        if (g === 0 || g === 1 || g === 2 || g === 3) motion = g
        else if (g === 17 || g === 18 || g === 19) {
          this.plane = g
          this.planes.add(`G${g}`)
        } else if (g === 90) this.abs = true
        else if (g === 91) this.abs = false
        else if (g === 70 || g === 700) {
          this.unit = 25.4
          this.unitsSeen.add('inch')
        } else if (g === 71 || g === 710) {
          this.unit = 1
          this.unitsSeen.add('mm')
        } else if (g === 94 || g === 95 || g === 93) this.feedMode = g
        else if (g === 96) this.css = true
        else if (g === 97) this.css = false
        else if (g === 4) dwell = true
        else if ((g >= 54 && g <= 57) || (g >= 505 && g <= 599)) this.workOffsets.add(`G${g}`)
        else if (g === 500 || g === 53 || g === 153 || g === 40 || g === 60 || g === 64 || g === 641 || g === 642 || g === 645 || g === 9 || g === 601 || g === 602 || g === 603 || g === 450 || g === 451 || g === 25 || g === 26) {
          if (g === 53 || g === 153) this.warn('g53', 'G53/G153/SUPA moves are drawn in program coordinates (the machine offsets are not in the file).', 'G53/G153/SUPA 이동은 프로그램 좌표로 그렸습니다.')
        } else if (g === 41 || g === 42) this.warn('comp', 'Cutter radius compensation (G41/G42) is not applied: the programmed path is drawn.', '공구 반경 보정(G41/G42)은 적용하지 않고 프로그램 경로를 그렸습니다.')
        else if (g === 74 || g === 75) this.warn('g74', `G${g} (reference/fixed point approach) is not drawn.`, `G${g}(원점·고정점 복귀)는 그리지 않았습니다.`)
        else this.warn(`g:${g}`, `G${g} ignored.`, `G${g}를 무시했습니다.`)
        continue
      }
      if (L0 === 'M' && isFinite(num)) {
        ms.push(num)
        continue
      }
      if (L0 === 'CIP') {
        cip = true
        continue
      }
      if (L0 === 'CT') {
        ct = true
        continue
      }
      if (L0 === 'DIAMON' || L0 === 'DIAM90') {
        this.diameter = true
        continue
      }
      if (L0 === 'DIAMOF') {
        this.diameter = false
        continue
      }
      if (SIN_KEYWORDS.has(L0)) continue
      if (isFinite(num)) {
        w[L0] = num
        continue
      }
      this.unknownWord(tok)
    }
    const u = this.unit
    void u0
    if ('F' in w) this.feed = this.feedMode === 94 ? w.F * u : w.F * (this.feedMode === 95 ? u : 1)
    if ('S' in w && !dwell) {
      this.spindle = w.S
      if (this.spindle < this.sMin) this.sMin = this.spindle
      if (this.spindle > this.sMax) this.sMax = this.spindle
    }
    if ('T' in w) {
      this.pendingTool = Math.round(w.T)
      if (!this.usesM6Global) this.toolSelect(this.pendingTool, pc, this.toolNames.get(this.pendingTool) ?? '')
    }
    for (const m of ms) {
      if (m === 6) {
        if (this.pendingTool >= 0) this.toolSelect(this.pendingTool, pc, this.toolNames.get(this.pendingTool) ?? [...this.sToolIds].find(([, id]) => id === this.pendingTool)?.[0] ?? '')
      } else if (m === 3 || m === 4) this.spindleOn = true
      else if (m === 5) this.spindleOn = false
      else if (m === 2 || m === 30) {
        this.ended = true
        next = this.programCount()
      } else if (m === 17) {
        const f = this.frames.pop()
        if (!f) {
          this.ended = true
          return this.programCount()
        }
        if (--f.repeat > 0) {
          this.frames.push(f)
          next = f.start
        } else next = f.returnPc
      }
    }
    if (dwell) {
      const s = 'F' in w ? w.F : 'S' in w && this.spindle > 0 ? (w.S / this.spindle) * 60 : 0
      this.time += s
      this.dwell += s
      return next
    }
    if (motion >= 0) this.motion = motion
    const hasAx = 'X' in w || 'Y' in w || 'Z' in w
    if (!hasAx && !cip && !ct && !('I' in w || 'J' in w || 'K' in w)) return next
    if ('A' in w || 'B' in w || 'C' in w) this.warn('rotary', 'Rotary axes (A/B/C) are not applied: positions are drawn without them.', '회전축(A/B/C)은 적용하지 않고 그렸습니다.')
    const dia = this.diameter ? 0.5 : 1
    const coord = (ax: 'X' | 'Y' | 'Z', cur: number) => {
      if (!(ax in w)) return cur
      const val = w[ax] * u * (ax === 'X' ? dia : 1)
      const mode = absAx[ax]
      const isAbs = mode ? mode === 'AC' : this.abs
      return isAbs ? val : cur + val
    }
    const x = coord('X', this.px)
    const y = coord('Y', this.py)
    const z = coord('Z', this.pz)
    const m = this.motion
    if (m === 0) {
      this.recordDir(this.px, this.py, this.pz, x, y, z)
      this.moveTo(x, y, z, K_MOVE, 0, 0, true)
    } else if (cip) {
      const i1 = 'I1' in w ? w.I1 * u * (this.diameter ? 0.5 : 1) : this.px
      const j1 = 'J1' in w ? w.J1 * u : this.py
      const k1 = 'K1' in w ? w.K1 * u : this.pz
      const [mu, mv] = this.uv(i1, j1, k1)
      const [su, sv] = this.uv(this.px, this.py, this.pz)
      const [eu, ev] = this.uv(x, y, z)
      const c = circumcentre(su, sv, mu, mv, eu, ev)
      if (!c) this.moveTo(x, y, z, K_WORK, 1)
      else {
        // direction: the middle point lies on the arc
        const cross = (mu - su) * (ev - sv) - (mv - sv) * (eu - su)
        this.arcTo([x, y, z], c[0], c[1], cross < 0, K_WORK, 2, 0, 0, false)
      }
    } else if (ct) {
      const [su, sv] = this.uv(this.px, this.py, this.pz)
      const [eu, ev] = this.uv(x, y, z)
      const du = eu - su
      const dv = ev - sv
      const nu = -this.lastDirV
      const nv = this.lastDirU
      const nd = nu * du + nv * dv
      if (Math.abs(nd) < 1e-9) this.moveTo(x, y, z, K_WORK, 1)
      else {
        const r = (du * du + dv * dv) / (2 * nd)
        this.arcTo([x, y, z], su + nu * r, sv + nv * r, r < 0, K_WORK, 2, 0, 0, false)
      }
    } else if (m === 1) {
      const plunge = Math.abs(x - this.px) < 1e-9 && Math.abs(y - this.py) < 1e-9 && z < this.pz - 1e-9 && !this.opts.lathe
      this.recordDir(this.px, this.py, this.pz, x, y, z)
      this.moveTo(x, y, z, K_WORK, plunge ? 4 : 1)
    } else if (m === 2 || m === 3) {
      const cw = m === 2
      const [su, sv] = this.uv(this.px, this.py, this.pz)
      const [eu, ev] = this.uv(x, y, z)
      const turns = 'TURN' in w ? Math.max(0, Math.round(w.TURN)) : 0
      if ('CR' in w) {
        const c = this.radiusCentre(su, sv, eu, ev, w.CR * u, cw)
        if (c) this.arcTo([x, y, z], c[0], c[1], cw, K_WORK, 2, 0, turns, false)
        else this.warn(`rfull:${pc}`, 'A CR= arc ends where it starts: skipped.', 'CR= 원호의 끝점이 시작점과 같아 건너뛰었습니다.')
      } else if ('AR' in w && !('I' in w || 'J' in w || 'K' in w)) {
        // opening angle with the end point: radius from the chord
        const ar = w.AR * DEG
        const d = Math.hypot(eu - su, ev - sv)
        const r = d / (2 * Math.sin(Math.min(ar, 2 * Math.PI - 1e-9) / 2))
        const c = this.radiusCentre(su, sv, eu, ev, ar > Math.PI ? -Math.abs(r) : Math.abs(r), cw)
        if (c) this.arcTo([x, y, z], c[0], c[1], cw, K_WORK, 2, 0, 0, false)
      } else {
        const ijk = (k: 'I' | 'J' | 'K', start: number) => {
          if (!(k in w)) return start
          const val = w[k] * u * (k === 'I' ? (this.diameter && absAx[k] === 'AC' ? 0.5 : 1) : 1)
          return absAx[k] === 'AC' ? val : start + val
        }
        const ci = ijk('I', this.px)
        const cj = ijk('J', this.py)
        const ck = ijk('K', this.pz)
        const [cu, cv] = this.uv(ci, cj, ck)
        if ('AR' in w && !hasAx) {
          // centre and opening angle: the end point follows
          const a0 = Math.atan2(sv - cv, su - cu)
          const a1 = a0 + (cw ? -1 : 1) * w.AR * DEG
          const rr = Math.hypot(su - cu, sv - cv)
          const e = [this.px, this.py, this.pz]
          const [iu, iv] = this.plane === 17 ? [0, 1] : this.plane === 18 ? [2, 0] : [1, 2]
          e[iu] = cu + rr * Math.cos(a1)
          e[iv] = cv + rr * Math.sin(a1)
          this.arcTo([e[0], e[1], e[2]], cu, cv, cw, K_WORK, 2, 0, 0, false)
        } else if (!('I' in w || 'J' in w || 'K' in w)) {
          this.warn(`arc-noc:${pc}`, 'An arc has neither I/J/K, CR= nor AR=: drawn as a straight line.', '원호에 I/J/K, CR=, AR=이 없어 직선으로 그렸습니다.')
          this.moveTo(x, y, z, K_WORK, 1)
        } else this.arcTo([x, y, z], cu, cv, cw, K_WORK, 2, 0, turns, true)
      }
    }
    // a modal cycle call runs at the end of each positioning block
    if (this.mcall && hasAx) this.sDrill(this.mcall.name, this.mcall.args)
    return next
  }
  private sToolIds = new Map<string, number>()
  /** Set before running when the program changes tools with M6 (Sinumerik T= then M6). */
  usesM6Global = false

  // ------------------------------------------------------------------------------------------ Heidenhain

  private execHeidenhain(raw: string, pc: number): number {
    let text = raw
    const sc = text.indexOf(';')
    if (sc >= 0) text = text.slice(0, sc)
    text = text.replace(/^\s*\d+\s*/, '').trim()
    if (!text) return pc + 1
    const up = text.toUpperCase()
    let m: RegExpExecArray | null
    if ((m = /^BEGIN PGM\s+(\S+)\s+(MM|INCH)/.exec(up))) {
      this.unit = m[2] === 'INCH' ? 25.4 : 1
      this.unitsSeen.add(m[2] === 'INCH' ? 'inch' : 'mm')
      this.programName = m[1]
      return pc + 1
    }
    if (/^END PGM/.test(up)) {
      if (this.frames.length) {
        const f = this.frames.pop()!
        return f.returnPc
      }
      this.ended = true
      return this.programCount()
    }
    if ((m = /^TOOL CALL\s+"?([\w.]+)"?\s*([XYZ])?(.*)$/.exec(up))) {
      const id = Number(m[1])
      const n = isFinite(id) ? id : (this.sToolIds.get(m[1]) ?? this.sToolIds.size + 1)
      if (!isFinite(id)) this.sToolIds.set(m[1], n)
      this.toolSelect(n, pc, isFinite(id) ? '' : m[1])
      const s = /\bS\s*([\d.]+)/.exec(m[3])
      if (s) {
        this.spindle = Number(s[1])
        if (this.spindle < this.sMin) this.sMin = this.spindle
        if (this.spindle > this.sMax) this.sMax = this.spindle
      }
      if (m[2]) this.plane = m[2] === 'Z' ? 17 : m[2] === 'Y' ? 18 : 19
      return pc + 1
    }
    if (/^CYCL DEF/.test(up) || /^CYCL CALL/.test(up) || /^TCH PROBE/.test(up)) {
      this.marker(text.slice(0, 32), pc)
      this.warn(`hcycle:${up.slice(0, 14)}`, `${text.slice(0, 24)}: cycles are shown as markers.`, `${text.slice(0, 24)}: 사이클은 표시점으로만 보여 줍니다.`)
      return pc + 1
    }
    if ((m = /^LBL\s+/.exec(up))) {
      // a label met in passing: LBL 0 ends a subprogram
      if (/^LBL\s+0\b/.test(up)) {
        const f = this.frames.pop()
        if (f) {
          if (--f.repeat > 0) {
            this.frames.push(f)
            return f.start
          }
          return f.returnPc
        }
      }
      return pc + 1
    }
    if ((m = /^CALL LBL\s+"?(\w+)"?(?:\s+REP\s*(\d+))?/.exec(up))) {
      const target = this.index?.labels.get(`LBL ${m[1]}`)
      if (target === undefined) {
        this.warn(`lbl:${m[1]}`, `CALL LBL ${m[1]}: label not found.`, `CALL LBL ${m[1]}: 레이블이 없습니다.`)
        return pc + 1
      }
      if (this.frames.length > 50) throw new StopRun()
      this.frames.push({ returnPc: pc + 1, locals: new Map(), repeat: 1 + (m[2] ? Number(m[2]) : 0), start: target + 1, label: m[1], loops: [] })
      return target + 1
    }
    if (/^CALL PGM/.test(up)) {
      this.marker(text.slice(0, 32), pc)
      this.warn(`pgm:${up}`, `${text.slice(0, 40)}: other programs are not loaded.`, `${text.slice(0, 40)}: 다른 프로그램은 불러오지 않습니다.`)
      return pc + 1
    }
    // path functions: L, C, CC, CR, CT, CP
    const fn = /^(L|CC|CR|CT|CP|C)\b(.*)$/.exec(up)
    if (!fn) return pc + 1
    const body = fn[2]
    const coords: Record<string, { v: number; inc: boolean }> = {}
    for (const c of body.matchAll(/\b(I?)([XYZ]|PA|PR)\s*([+-]?[\d.]+)/g)) coords[c[2]] = { v: Number(c[3]), inc: c[1] === 'I' }
    const u = this.unit
    const pos = (ax: 'X' | 'Y' | 'Z', cur: number) => (coords[ax] ? (coords[ax].inc ? cur + coords[ax].v * u : coords[ax].v * u) : cur)
    const fmax = /\bFMAX\b/.test(body)
    const f = /\bF\s*([\d.]+)/.exec(body)
    if (f && !fmax) this.feed = Number(f[1]) * u
    const mm = [...body.matchAll(/\bM(\d+)/g)].map((x) => Number(x[1]))
    for (const mc of mm) {
      if (mc === 3 || mc === 4) this.spindleOn = true
      if (mc === 5) this.spindleOn = false
    }
    const x = pos('X', this.px)
    const y = pos('Y', this.py)
    const z = pos('Z', this.pz)
    if (fn[1] === 'CC') {
      const [cu, cv] = this.uv(coords.X ? x : this.px, coords.Y ? y : this.py, coords.Z ? z : this.pz)
      this.ccU = cu
      this.ccV = cv
      return pc + 1
    }
    if (/\bR[LR]\b/.test(body)) this.warn('comp', 'Cutter radius compensation (RL/RR) is not applied: the programmed path is drawn.', '공구 반경 보정(RL/RR)은 적용하지 않고 프로그램 경로를 그렸습니다.')
    if (fn[1] === 'L') {
      if (fmax) this.moveTo(x, y, z, K_MOVE, 0, 0, true)
      else {
        const plunge = Math.abs(x - this.px) < 1e-9 && Math.abs(y - this.py) < 1e-9 && z < this.pz - 1e-9
        this.recordDir(this.px, this.py, this.pz, x, y, z)
        this.moveTo(x, y, z, K_WORK, plunge ? 4 : 1)
      }
      return pc + 1
    }
    const cw = /\bDR\s*-/.test(body)
    if (fn[1] === 'C') {
      this.arcTo([x, y, z], this.ccU, this.ccV, cw, K_WORK, 2, 0, 0, true)
      return pc + 1
    }
    if (fn[1] === 'CR') {
      const r = /\bR\s*([+-]?[\d.]+)/.exec(body)
      const [su, sv] = this.uv(this.px, this.py, this.pz)
      const [eu, ev] = this.uv(x, y, z)
      const c = r ? this.radiusCentre(su, sv, eu, ev, Number(r[1]) * u, cw) : null
      if (c) this.arcTo([x, y, z], c[0], c[1], cw, K_WORK, 2, 0, 0, false)
      else this.moveTo(x, y, z, K_WORK, 1)
      return pc + 1
    }
    if (fn[1] === 'CT') {
      const [su, sv] = this.uv(this.px, this.py, this.pz)
      const [eu, ev] = this.uv(x, y, z)
      const du = eu - su
      const dv = ev - sv
      const nu = -this.lastDirV
      const nv = this.lastDirU
      const nd = nu * du + nv * dv
      if (Math.abs(nd) < 1e-9) this.moveTo(x, y, z, K_WORK, 1)
      else {
        const r = (du * du + dv * dv) / (2 * nd)
        this.arcTo([x, y, z], su + nu * r, sv + nv * r, r < 0, K_WORK, 2, 0, 0, false)
      }
      return pc + 1
    }
    // CP: polar arc around CC (IPA angle, optional helix IZ)
    const pa = /\bI?PA\s*([+-]?[\d.]+)/.exec(body)
    if (pa) {
      const [su, sv] = this.uv(this.px, this.py, this.pz)
      const a0 = Math.atan2(sv - this.ccV, su - this.ccU)
      const r0 = Math.hypot(su - this.ccU, sv - this.ccV)
      const sweep = Number(pa[1]) * DEG
      const e = [this.px, this.py, this.pz]
      const [iu, iv] = this.plane === 17 ? [0, 1] : this.plane === 18 ? [2, 0] : [1, 2]
      e[iu] = this.ccU + r0 * Math.cos(a0 + sweep)
      e[iv] = this.ccV + r0 * Math.sin(a0 + sweep)
      if (coords.Z) e[2] = z
      const turns = Math.floor(Math.abs(sweep) / (2 * Math.PI) - 1e-9)
      this.arcTo([e[0], e[1], e[2]], this.ccU, this.ccV, sweep < 0, K_WORK, 2, 0, Math.max(0, turns), false)
    }
    return pc + 1
  }

  // ------------------------------------------------------------------------------------------ result

  finish(decimated = false): Toolpath {
    // drop empty trailing layers
    while (this.layers.length > 1 && this.layers[this.layers.length - 1].start >= this.store.count) this.layers.pop()
    for (let i = 0; i < this.layers.length; i++) {
      const ly = this.layers[i]
      if (isNaN(ly.z)) ly.z = i > 0 ? this.layers[i - 1].z : 0
      if (isNaN(ly.height)) ly.height = i > 0 ? ly.z - this.layers[i - 1].z : ly.z
    }
    const v = this.store.views()
    const fin = (b: number[]): Stats['workBox'] => (isFinite(b[0]) ? (b.slice() as [number, number, number, number, number, number]) : null)
    const units = this.unitsSeen.size > 1 ? 'mixed' : this.unitsSeen.has('inch') ? 'inch' : 'mm'
    for (const [n, name] of this.toolNames) {
      const t = this.tools.find((x) => x.id === n)
      if (t && !t.name) t.name = name
    }
    let tools = this.finalTools()
    // the "no tool yet" placeholder of CNC programs, when nothing was cut with it
    if (!this.printer && tools.length > 1 && tools[0].id === -1 && tools[0].workLength === 0 && tools[0].segments === 0) {
      tools = tools.slice(1)
      for (let i = 0; i < v.count; i++) v.tool[i] = Math.max(0, v.tool[i] - 1)
    }
    return {
      dialect: this.dialect,
      lathe: !!this.opts.lathe,
      ...v,
      layers: this.layers,
      tools,
      markers: this.markers,
      warnings: [...this.warnMap.values()].sort((a, b) => a.line - b.line),
      featureLabels: this.featureLabels,
      stats: {
        units,
        workLength: this.workLength,
        moveLength: this.moveLength,
        filament: this.filament,
        retractions: this.retractions,
        toolChanges: this.toolChanges,
        time: this.time,
        rapidRate: this.opts.rapidRate,
        workBox: fin(this.wb),
        allBox: fin(this.ab),
        workOffsets: [...this.workOffsets],
        feedRange: [isFinite(this.feedMin) ? this.feedMin : 0, this.feedMax],
        spindleRange: [isFinite(this.sMin) ? this.sMin : 0, this.sMax],
        arcs: this.arcs,
        cycles: this.cycles,
        dwell: this.dwell,
        planes: [...this.planes]
      },
      linesRun: this.blocks,
      decimated
    }
  }
}

/** Printer M codes whose argument is free text (messages, file names): the rest of the line is not words. */
const TEXT_M = new Set([23, 28, 29, 30, 32, 33, 36, 117, 118, 550, 551, 552, 587, 589, 701, 702, 1001])
const SIN_KEYWORDS = new Set(['G', 'D', 'H', 'CFC', 'CFIN', 'CFTCP', 'SOFT', 'BRISK', 'G64', 'G60', 'STOPRE', 'SUPA', 'FFWON', 'FFWOF', 'CPRECON', 'CPRECOF', 'ORIWKS', 'ORIMKS', 'ORIAXES', 'ORIVECT', 'TRAFOOF', 'COMPON', 'COMPOF', 'COMPCURV', 'COMPCAD', 'UPATH', 'SPATH', 'FNORM', 'FLIN', 'FCUB', 'DIAMON', 'DIAMOF', 'DIAM90', 'CIP', 'CT', 'OFFN', 'DISC', 'G40', 'G41', 'G42', 'KONT', 'NORM', 'SPOS', 'SPOSA', 'M', 'MSG', 'BTSS', 'WAITM', 'SETMS', 'LIMS', 'SBLON', 'SBLOF', 'D0'])
const EXPR_TOKEN = String.raw`[-+]?(?:[\d.]+|R\d+|[A-Z_]\w*(?:\([^)]*\))?|\([^)]*\))(?:[-+*/](?:[\d.]+|R\d+|[A-Z_]\w*|\([^)]*\)))*`

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
function stripS(l: string): string {
  const i = l.indexOf(';')
  return (i >= 0 ? l.slice(0, i) : l).replace(/^\s*\/\d?\s*/, '').replace(/^\s*[A-Za-z_]\w*:(?!=)\s*/, '')
}
function indexOutsideQuotes(s: string, ch: string): number {
  let q = false
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '"') q = !q
    else if (!q && s[i] === ch) return i
  }
  return -1
}
/** Splits at `sep` outside brackets and quotes. */
export function splitTopLevel(s: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0
  let q = false
  let cur = ''
  for (const c of s) {
    if (c === '"') q = !q
    if (!q) {
      if (c === '(' || c === '[') depth++
      else if (c === ')' || c === ']') depth--
      else if (c === sep && depth === 0) {
        out.push(cur)
        cur = ''
        continue
      }
    }
    cur += c
  }
  out.push(cur)
  return out
}
/** Sinumerik block tokens: words separated by spaces outside brackets and quotes; an expression may continue
 *  after a space when the next token starts with an operator. */
export function sTokens(s: string): string[] {
  const raw = splitTopLevel(s.replace(/\t/g, ' '), ' ').map((t) => t.trim()).filter(Boolean)
  const out: string[] = []
  for (const t of raw) {
    const prev = out[out.length - 1]
    if (prev !== undefined && (/^[-+*/=<>]/.test(t) && !/^-?\d/.test(t) ? true : /[-+*/=<>(]$/.test(prev))) out[out.length - 1] = prev + t
    else out.push(t)
  }
  return out
}
function circumcentre(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): [number, number] | null {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
  if (Math.abs(d) < 1e-12) return null
  const a2 = ax * ax + ay * ay
  const b2 = bx * bx + by * by
  const c2 = cx * cx + cy * cy
  return [(a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d]
}
