/** The built-in ROS bag engine: reads ROS 1 bags, MCAP files and rosbag2 SQLite bags (also split bag
 *  folders, merged into one timeline) and writes one MCAP file under the size budget, which File
 *  Preview opens with its ROS log viewer.
 *
 *  - Overview (whole duration): every topic keeps its time coverage. The budget is shared out in
 *    proportion to each topic's bytes, with a floor so that small topics survive; a topic that fits
 *    is copied whole. Others are thinned evenly in time by a per-topic byte allowance that grows with
 *    time; raw images are also downscaled (box filter) and/or stored as PNG CompressedImage, point
 *    clouds lose points. Everything else is copied byte for byte.
 *  - Time window: every message of the chosen topics between two times, byte for byte; when that does
 *    not fit, the job stops and says which window would.
 *  Original encodings and schemas are kept (ros1 + ros1msg, cdr + ros2msg/ros2idl). */
import { basename, join } from 'node:path'
import { rmSync } from 'node:fs'
import { MB, UserError, type Progress } from '../util.ts'
import { openBag1 } from './bag1.ts'
import { openDb3 } from './db3.ts'
import { MCAP_MAGIC, openMcap } from './mcap.ts'
import { bestCompression, McapWriter, type ChunkCompression } from './mcapwrite.ts'
import { FileSource, isZstd, ReaderError, typeKey, type ReadProgress, type RosMessage, type RosReader, type RosTopic, type TopicStats, type Want } from './model.ts'
import * as M from './msgs.ts'

export type TopicKind = 'image' | 'compressed' | 'cloud' | 'other'

export function kindOf(type: string): TopicKind {
  switch (typeKey(type)) {
    case 'sensor_msgs/Image':
      return 'image'
    case 'sensor_msgs/CompressedImage':
      return 'compressed'
    case 'sensor_msgs/PointCloud2':
      return 'cloud'
  }
  return 'other'
}

export interface RosTopicFacts {
  name: string
  type: string
  kind: TopicKind
  encoding: string
  count: number
  bytes: number
  /** Messages per second over the topic's own span. */
  hz: number
  /** Seconds from the bag start. */
  start: number
  end: number
}

export interface RosFacts {
  format: string
  files: number
  size: number
  compression: string
  indexed: boolean
  /** Unix seconds of the first and last message. */
  start: number
  end: number
  duration: number
  messages: number
  bytes: number
  notes: string[]
  topics: RosTopicFacts[]
}

export interface RosOptions {
  mode: 'overview' | 'window'
  /** Topic names to include; absent: all. */
  topics?: string[]
  /** Window, seconds from the bag start. */
  start?: number
  end?: number
}

// ---------------------------------------------------------------------------------------------
// Opening files and folders

export async function openRosFile(path: string, progress?: ReadProgress, signal?: AbortSignal): Promise<RosReader> {
  const src = await FileSource.open(path)
  try {
    const head = await src.read(0, 16)
    const latin = Buffer.from(head).toString('latin1')
    let r: RosReader
    if (latin.startsWith('#ROSBAG')) r = await openBag1(src, progress, signal)
    else if (MCAP_MAGIC.every((v, i) => head[i] === v)) r = await openMcap(src, progress, signal)
    else if (latin.startsWith('SQLite format 3')) r = await openDb3(src, progress, signal)
    else if (isZstd(head)) throw new ReaderError('This file is zstd-compressed as a whole.')
    else throw new ReaderError('Not a ROS bag: no ROS 1 bag, MCAP or SQLite header.')
    return { ...r, close: () => src.close() }
  } catch (e) {
    await src.close()
    if (e instanceof ReaderError) throw new UserError(`${basename(path)}: ${e.message}`)
    throw e
  }
}

/** Several bag files (the splits of a bag folder) read as one: topics with the same name and type
 *  are one topic, files are read in time order. */
export class MergedBag {
  readonly topics: RosTopic[] = []
  readonly stats: TopicStats[] = []
  private readonly maps: number[][] = []
  constructor(readonly readers: RosReader[]) {
    const order = readers.map((r, i) => ({ i, start: Math.min(...r.stats.filter((s) => s.count).map((s) => s.start), Infinity) })).sort((a, b) => a.start - b.start)
    this.readers = order.map((o) => readers[o.i])
    for (const r of this.readers) {
      const map: number[] = []
      r.topics.forEach((t, li) => {
        let g = this.topics.findIndex((x) => x.name === t.name && x.type === t.type)
        if (g < 0) {
          g = this.topics.length
          this.topics.push(t)
          this.stats.push({ count: 0, bytes: 0, start: Infinity, end: -Infinity })
        }
        const s = r.stats[li]
        const m = this.stats[g]
        if (s.count) {
          m.count += s.count
          m.bytes += s.bytes
          m.start = Math.min(m.start, s.start)
          m.end = Math.max(m.end, s.end)
        }
        map.push(g)
      })
      this.maps.push(map)
    }
    for (const s of this.stats) if (!s.count) s.start = s.end = 0
  }
  get profile(): 'ros1' | 'ros2' {
    return this.topics.every((t) => t.encoding === 'ros1') ? 'ros1' : 'ros2'
  }
  get start(): number {
    return Math.min(...this.stats.filter((s) => s.count).map((s) => s.start))
  }
  get end(): number {
    return Math.max(...this.stats.filter((s) => s.count).map((s) => s.end))
  }
  async *messages(want: Want, progress: ReadProgress = () => {}, signal?: AbortSignal): AsyncGenerator<RosMessage> {
    const total = this.readers.reduce((a, r) => a + r.size, 0) || 1
    let before = 0
    for (let k = 0; k < this.readers.length; k++) {
      const r = this.readers[k]
      const map = this.maps[k]
      for await (const m of r.messages((t, time) => want(map[t], time), (f) => progress((before + f * r.size) / total), signal)) yield { ...m, topic: map[m.topic] }
      before += r.size
    }
  }
  async close(): Promise<void> {
    for (const r of this.readers) await r.close().catch(() => {})
  }
}

export async function openBag(files: string[], progress: Progress = () => {}, signal?: AbortSignal): Promise<MergedBag> {
  const readers: RosReader[] = []
  const total = files.length
  try {
    for (let i = 0; i < files.length; i++) readers.push(await openRosFile(files[i], (f, m) => progress((i + f) / total, m ?? `reading ${basename(files[i])}`), signal))
  } catch (e) {
    for (const r of readers) await r.close().catch(() => {})
    throw e
  }
  const bag = new MergedBag(readers)
  if (!bag.stats.some((s) => s.count)) {
    await bag.close()
    throw new UserError('The bag holds no messages.')
  }
  return bag
}

export function factsOf(bag: MergedBag): RosFacts {
  const start = bag.start
  const end = bag.end
  const topics = bag.topics.map((t, i): RosTopicFacts => {
    const s = bag.stats[i]
    const span = (s.end - s.start) / 1e9
    return { name: t.name, type: t.type, kind: kindOf(t.type), encoding: t.encoding, count: s.count, bytes: s.bytes, hz: s.count > 1 && span > 0 ? (s.count - 1) / span : 0, start: s.count ? (s.start - start) / 1e9 : 0, end: s.count ? (s.end - start) / 1e9 : 0 }
  })
  return {
    format: [...new Set(bag.readers.map((r) => r.format))].join(' + '),
    files: bag.readers.length,
    size: bag.readers.reduce((a, r) => a + r.size, 0),
    compression: [...new Set(bag.readers.map((r) => r.compression))].join(', '),
    indexed: bag.readers.every((r) => r.indexed),
    start: start / 1e9,
    end: end / 1e9,
    duration: (end - start) / 1e9,
    messages: topics.reduce((a, t) => a + t.count, 0),
    bytes: topics.reduce((a, t) => a + t.bytes, 0),
    notes: [...new Set(bag.readers.flatMap((r) => r.notes))].slice(0, 8),
    topics
  }
}

// ---------------------------------------------------------------------------------------------
// Planning the overview (pure; tests call it directly)

/** Output bytes per message besides its data: the record framing and its message index entry. */
export const OVERHEAD = 64
/** Most messages kept per non-image topic (charts and tables stay quick). */
export const OTHER_CAP = 100_000
/** Topics of other types with messages under this size count as small: they go first, up to
 *  SMALL_SHARE of the budget, so numeric and text topics stay whole whenever they can. */
const SMALL_MESSAGE = 16 * 1024
const SMALL_SHARE = 0.4

export interface PlanTopic {
  kind: TopicKind
  count: number
  bytes: number
  /** Topic span in nanoseconds. */
  span: number
  /** ros1 or cdr: its messages can be rewritten. */
  rewritable: boolean
  cdr: boolean
  /** The topic's first message, for image and point cloud topics that may need rewriting. */
  probe?: Uint8Array
}

export interface TopicPlan {
  include: boolean
  /** Copy every message. */
  all: boolean
  /** Bytes the topic may use in the output. */
  alloc: number
  /** At least this long between kept messages (ns); 0: no limit. */
  minInterval: number
  /** Images: box filter factor, PNG. */
  scale: number
  png: boolean
  /** Point clouds: keep every `stride`-th point. */
  stride: number
  /** Expected output bytes per kept message (with OVERHEAD). */
  est: number
  /** Facts for the report. */
  from?: string
  to?: string
}

function waterfill(weights: number[], caps: number[], budget: number): number[] {
  const out = weights.map(() => 0)
  const active = new Set(weights.map((_, i) => i).filter((i) => caps[i] > 0 && weights[i] > 0))
  let left = budget
  while (active.size && left > 0) {
    const sum = [...active].reduce((a, i) => a + weights[i], 0)
    const full = [...active].filter((i) => (left * weights[i]) / sum >= caps[i] - out[i])
    if (!full.length) {
      for (const i of active) out[i] += (left * weights[i]) / sum
      break
    }
    for (const i of full) {
      left -= caps[i] - out[i]
      out[i] = caps[i]
      active.delete(i)
    }
  }
  return out
}

/** Frames the overview tries to keep of a topic: about one a second, at least `lo`, at most `hi`. */
const targetFrames = (count: number, span: number, lo: number, hi: number): number => Math.max(1, Math.min(count, Math.max(lo, Math.min(hi, Math.round(span / 1e9)))))

const dims = (m: M.Image): string => `${m.width}×${m.height} ${m.encoding}`

/** Picks the smallest change to an image topic so that its frames fit `per` bytes: a box-filter
 *  factor, raw or PNG, measured on the probe frame. */
function chooseImage(probe: M.Image, per: number, cdr: boolean): { scale: number; png: boolean; est: number; to: string } {
  const pngOk = M.canPng(probe.encoding)
  const scaleOk = M.canDownscale(probe.encoding)
  let best: { scale: number; png: boolean; est: number; to: string } | null = null
  const maxF = scaleOk ? Math.max(1, Math.min(16, Math.floor(Math.min(probe.width, probe.height) / 24))) : 1
  for (let f = 1; f <= maxF; f++) {
    const img = M.downscaleImage(probe, f)
    if (f > 1) {
      const raw = M.writeImage(img, cdr).length + OVERHEAD
      const c = { scale: f, png: false, est: raw, to: `${img.width}×${img.height} ${img.encoding}` }
      if (raw <= per) return c
      best = c
    }
    if (pngOk) {
      const png = M.imageToPng(img)
      if (png) {
        const size = M.writeCompressedImage({ header: img.header, format: 'png', data: png }, cdr).length + OVERHEAD
        const c = { scale: f, png: true, est: size, to: `${img.width}×${img.height} PNG` }
        if (size <= per) return c
        if (!best || size < best.est) best = c
      }
    }
  }
  return best ?? { scale: 1, png: false, est: M.writeImage(probe, cdr).length + OVERHEAD, to: dims(probe) }
}

export function planOverview(ts: PlanTopic[], include: boolean[], usable: number): TopicPlan[] {
  const plans: TopicPlan[] = ts.map((t, i) => ({ include: include[i] && t.count > 0, all: false, alloc: 0, minInterval: 0, scale: 1, png: false, stride: 1, est: (t.count ? t.bytes / t.count : 0) + OVERHEAD }))
  const sel = plans.map((p, i) => (p.include ? i : -1)).filter((i) => i >= 0)
  if (!sel.length) return plans
  const need = ts.map((t) => t.bytes + t.count * OVERHEAD)
  const cap = ts.map((t, i) => ((t.kind === 'other' || t.kind === 'compressed') && t.count > OTHER_CAP ? OTHER_CAP * plans[i].est : need[i]))
  const alloc = ts.map(() => 0)
  // small-message topics (numbers, text, poses) go first: whole, or evenly thinned within SMALL_SHARE
  const small = sel.filter((i) => ts[i].kind === 'other' && ts[i].bytes / ts[i].count < SMALL_MESSAGE)
  const large = sel.filter((i) => !small.includes(i))
  if (sel.reduce((a, i) => a + cap[i], 0) <= usable) for (const i of sel) alloc[i] = cap[i]
  else {
    const fill = (idx: number[], budget: number, floorShare: number): void => {
      if (!idx.length || budget <= 0) return
      const floorEach = (floorShare * budget) / idx.length
      for (const i of idx) alloc[i] = Math.min(cap[i], floorEach)
      const extra = waterfill(
        ts.map((_, i) => (idx.includes(i) ? need[i] : 0)),
        ts.map((_, i) => (idx.includes(i) ? cap[i] - alloc[i] : 0)),
        budget - idx.reduce((a, i) => a + alloc[i], 0)
      )
      for (const i of idx) alloc[i] += extra[i]
    }
    fill(small, Math.min(small.reduce((a, i) => a + cap[i], 0), large.length ? SMALL_SHARE * usable : usable), 0.25)
    fill(large, usable - small.reduce((a, i) => a + alloc[i], 0), 0.25)
  }
  for (const i of sel) {
    const t = ts[i]
    const p = plans[i]
    p.alloc = alloc[i]
    if (t.count > OTHER_CAP && (t.kind === 'other' || t.kind === 'compressed')) p.minInterval = t.span / OTHER_CAP
    if (alloc[i] >= need[i] - 1) {
      p.all = !p.minInterval
      continue
    }
    const s = t.bytes / t.count
    if (t.kind === 'image' && t.rewritable && t.probe) {
      const per = alloc[i] / targetFrames(t.count, t.span, 100, 600)
      if (s + OVERHEAD > per) {
        let img: M.Image | null = null
        try {
          img = M.readImage(t.probe, t.cdr)
        } catch {
          img = null
        }
        if (img) {
          const c = chooseImage(img, per, t.cdr)
          Object.assign(p, { scale: c.scale, png: c.png, est: c.est, from: dims(img), to: c.to })
        }
      }
    } else if (t.kind === 'cloud' && t.rewritable && t.probe) {
      const per = alloc[i] / targetFrames(t.count, t.span, 50, 300)
      if (s + OVERHEAD > per) {
        try {
          const c = M.readPointCloud2(t.probe, t.cdr)
          const n = c.width * c.height
          const k = Math.max(1, Math.min(Math.ceil(s / Math.max(1, per - OVERHEAD)), Math.max(1, Math.floor(n / 1000))))
          if (k > 1) Object.assign(p, { stride: k, est: s / k + OVERHEAD, from: `${n.toLocaleString('en')} points`, to: `${Math.ceil(n / k).toLocaleString('en')} points` })
        } catch {
          // not a readable cloud: thinned only
        }
      }
    }
  }
  // a rewritten image or cloud topic may need less than its share (PNG of a simple scene is small):
  // it keeps its frames with a margin, and the rest goes to small topics that were thinned
  let surplus = 0
  for (const i of large) {
    const p = plans[i]
    if (p.all || !(p.png || p.scale > 1 || p.stride > 1)) continue
    const out = p.est * ts[i].count * 1.15
    if (out < p.alloc) {
      surplus += p.alloc - out
      p.alloc = out
    }
  }
  const short = small.filter((i) => !plans[i].all && alloc[i] < cap[i])
  if (surplus > 0 && short.length) {
    const extra = waterfill(
      ts.map((_, i) => (short.includes(i) ? need[i] : 0)),
      ts.map((_, i) => (short.includes(i) ? cap[i] - alloc[i] : 0)),
      surplus
    )
    for (const i of short) {
      alloc[i] += extra[i]
      plans[i].alloc = alloc[i]
      if (alloc[i] >= need[i] - 1) plans[i].all = !plans[i].minInterval
    }
  }
  return plans
}

// ---------------------------------------------------------------------------------------------
// Writing

export interface TopicReport {
  name: string
  type: string
  outType?: string
  kept: number
  of: number
  bytes: number
  srcHz: number
  outHz: number
  all: boolean
  from?: string
  to?: string
  failed?: number
}

export interface RosReport {
  mode: 'overview' | 'window'
  format: string
  files: number
  duration: number
  window?: [number, number]
  compression: ChunkCompression
  messages: number
  topics: TopicReport[]
  notes: string[]
}

export interface RosDeriveResult {
  name: string
  bytes: number
  report: RosReport
  facts: RosFacts
}

class WindowTooLarge extends Error {
  constructor(readonly reached: number) {
    super('window too large')
  }
}

const fmtSec = (x: number): string => {
  const r = Math.round(x * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

export function derivativeName(label: string, opts: RosOptions, topics: number, of: number, window?: [number, number]): string {
  const sub = topics < of ? `.${topics}of${of}` : ''
  if (opts.mode === 'window' && window) return `${label}.t${fmtSec(window[0])}-${fmtSec(window[1])}${sub}.mcap`
  return `${label}.overview${sub}.mcap`
}

/** Reads the first message of each topic in `want`, stopping as soon as all are found. */
async function probe(bag: MergedBag, topics: number[], signal?: AbortSignal): Promise<Map<number, Uint8Array>> {
  const need = new Set(topics)
  const got = new Map<number, Uint8Array>()
  if (!need.size) return got
  for await (const m of bag.messages((t) => need.has(t) && !got.has(t), undefined, signal)) {
    if (!got.has(m.topic)) got.set(m.topic, m.data.slice())
    if (got.size === need.size) break
  }
  return got
}

export async function deriveRosBag(files: string[], label: string, opts: RosOptions, outDir: string, budget: number, progress: Progress, signal?: AbortSignal): Promise<RosDeriveResult> {
  progress(0.01, 'reading the bag index')
  const bag = await openBag(files, (f, m) => progress(0.12 * f, m), signal)
  try {
    const facts = factsOf(bag)
    const wantNames = opts.topics ? new Set(opts.topics) : null
    const include = bag.topics.map((t, i) => (!wantNames || wantNames.has(t.name)) && bag.stats[i].count > 0)
    if (!include.some(Boolean)) throw new UserError('No topic with messages is selected.')
    const t0 = bag.start
    const nTopics = bag.topics.filter((_, i) => bag.stats[i].count > 0).length
    const nInc = include.filter(Boolean).length
    let window: [number, number] | undefined
    if (opts.mode === 'window') {
      const a = Math.max(0, Math.min(facts.duration, Number(opts.start ?? 0)))
      const b = Math.max(0, Math.min(facts.duration, Number(opts.end ?? facts.duration)))
      if (!(b > a) && facts.duration > 0) throw new UserError('The window must end after it starts.')
      window = [a, b]
      // estimate from each topic's average rate: far over the budget is refused before reading
      const [ws, we] = [t0 + a * 1e9, t0 + b * 1e9]
      let est = 0
      bag.stats.forEach((s, i) => {
        if (!include[i]) return
        const span = s.end - s.start
        const overlap = Math.max(0, Math.min(we, s.end) - Math.max(ws, s.start))
        est += span > 0 ? (s.bytes * overlap) / span : s.start >= ws && s.start <= we ? s.bytes : 0
      })
      if (est > budget * 4) throw tooLarge(facts, include, a, b, a + ((b - a) * budget) / est, est, budget)
    }
    const name = derivativeName(label, opts, nInc, nTopics, window)
    const out = join(outDir, name)
    const plain = bag.topics.map((t) => t.encoding === 'ros1' || t.encoding === 'cdr')
    let plans: TopicPlan[]
    let probes = new Map<number, Uint8Array>()
    if (opts.mode === 'overview') {
      progress(0.13, 'looking at the first image and point cloud')
      const kinds = bag.topics.map((t) => kindOf(t.type))
      probes = await probe(
        bag,
        bag.topics.map((_, i) => i).filter((i) => include[i] && plain[i] && (kinds[i] === 'image' || kinds[i] === 'cloud')),
        signal
      )
    }
    const planFor = (usable: number): TopicPlan[] =>
      opts.mode === 'overview'
        ? planOverview(
            bag.topics.map((t, i) => ({ kind: kindOf(t.type), count: bag.stats[i].count, bytes: bag.stats[i].bytes, span: bag.stats[i].end - bag.stats[i].start, rewritable: plain[i], cdr: t.encoding === 'cdr', probe: probes.get(i) })),
            include,
            usable
          )
        : bag.topics.map((_, i) => ({ include: include[i], all: true, alloc: Infinity, minInterval: 0, scale: 1, png: false, stride: 1, est: 0 }))
    let usable = budget * 0.9 - 64 * 1024
    for (let attempt = 0; ; attempt++) {
      plans = planFor(usable)
      const r = await writeMcap(bag, plans, out, opts, window, budget, (f) => progress(0.15 + 0.85 * f, attempt ? `writing ${name} (again, smaller)` : `writing ${name}`), signal).catch((e) => {
        rmSync(out, { force: true })
        if (e instanceof WindowTooLarge) throw tooLarge(facts, include, window![0], window![1], Math.max(window![0], (e.reached - t0) / 1e9), 0, budget)
        throw e
      })
      if (r.bytes <= budget || opts.mode === 'window' || attempt >= 3) {
        if (r.bytes > budget) rmSync(out, { force: true })
        if (r.bytes > budget) throw new UserError(`The preview came out at ${(r.bytes / MB).toFixed(1)} MB, over the ${(budget / MB).toFixed(0)} MB budget. Leave out some topics.`)
        const report: RosReport = {
          mode: opts.mode,
          format: facts.format,
          files: facts.files,
          duration: facts.duration,
          window,
          compression: r.compression,
          messages: r.messages,
          topics: r.topics,
          notes: facts.notes
        }
        return { name, bytes: r.bytes, report, facts }
      }
      usable = usable * (budget / r.bytes) * 0.9
    }
  } finally {
    await bag.close()
  }
}

function tooLarge(facts: RosFacts, include: boolean[], a: number, b: number, fits: number, est: number, budget: number): UserError {
  const big = facts.topics
    .map((t, i) => ({ t, i }))
    .filter(({ i }) => include[i])
    .sort((x, y) => y.t.bytes - x.t.bytes)
    .slice(0, 3)
    .map(({ t }) => `${t.name} (${(t.bytes / Math.max(1e-9, facts.duration) / MB).toFixed(1)} MB/s)`)
  const span = Math.max(0, fits - a)
  return new UserError(
    `The window ${fmtSec(a)}–${fmtSec(b)} s ${est ? `holds about ${(est / MB).toFixed(0)} MB` : 'does not fit'}: only about ${span.toFixed(1)} s fit the ${(budget / MB).toFixed(0)} MB budget at full fidelity. ` +
      `Pick a shorter window (for example ${fmtSec(a)}–${(a + Math.max(0.1, Math.floor(span * 0.9 * 10) / 10)).toFixed(1)} s) or leave out large topics: ${big.join(', ')}. The overview mode keeps the whole duration instead.`,
    'action_failed'
  )
}

interface Runtime {
  committed: number
  next: number
  kept: number
  bytes: number
  failed: number
}

async function writeMcap(
  bag: MergedBag,
  plans: TopicPlan[],
  out: string,
  opts: RosOptions,
  window: [number, number] | undefined,
  budget: number,
  progress: Progress,
  signal?: AbortSignal
): Promise<{ bytes: number; messages: number; topics: TopicReport[]; compression: ChunkCompression }> {
  const profile = bag.profile
  // lz4 decodes fastest in File Preview; a window is limited by the file size, where zstd fits more
  const compression: ChunkCompression = opts.mode === 'window' ? bestCompression() : 'lz4'
  const w = await McapWriter.create(out, { profile, compression })
  const schemaIds = new Map<string, number>()
  const channel: number[] = []
  const outType: (string | undefined)[] = []
  bag.topics.forEach((t, i) => {
    const p = plans[i]
    if (!p.include) return
    let name = t.type
    let encoding = t.schemaEncoding
    let data = t.schemaData
    let metadata = t.metadata
    if (p.png) {
      const s = M.compressedImageSchema(profile)
      name = s.type
      encoding = s.encoding
      data = new TextEncoder().encode(s.text)
      metadata = { ...t.metadata, ...s.metadata }
      outType[i] = s.type
    }
    let sid = 0
    if (encoding || data.length) {
      const key = `${name}\u0000${encoding}\u0000${Buffer.from(data).toString('base64')}`
      sid = schemaIds.get(key) ?? 0
      if (!sid) schemaIds.set(key, (sid = w.addSchema({ name, encoding, data })))
    }
    channel[i] = w.addChannel({ topic: t.name, messageEncoding: t.encoding, schemaId: sid, metadata })
  })
  const t0 = bag.start
  const [ws, we] = window ? [t0 + window[0] * 1e9, t0 + window[1] * 1e9] : [-Infinity, Infinity]
  const rt: Runtime[] = plans.map(() => ({ committed: 0, next: -Infinity, kept: 0, bytes: 0, failed: 0 }))
  const want: Want = (t, time) => {
    const p = plans[t]
    if (!p?.include) return false
    if (window) return time >= ws && time <= we
    const r = rt[t]
    if (p.minInterval && time < r.next) return false
    if (!p.all) {
      const s = bag.stats[t]
      const span = s.end - s.start
      const allowance = p.alloc * (span > 0 ? Math.min(1, Math.max(0, (time - s.start) / span)) : 1) + p.est
      if (r.committed + p.est > allowance) return false
      r.committed += p.est
    }
    if (p.minInterval) r.next = time + p.minInterval
    return true
  }
  let lastTime = 0n
  try {
    for await (const m of bag.messages(want, progress, signal)) {
      const p = plans[m.topic]
      const r = rt[m.topic]
      const t = bag.topics[m.topic]
      let data = m.data
      if (p.scale > 1 || p.png || p.stride > 1) {
        try {
          const cdr = t.encoding === 'cdr'
          if (p.stride > 1) data = M.writePointCloud2(M.subsampleCloud(M.readPointCloud2(data, cdr), p.stride), cdr)
          else {
            const img = M.downscaleImage(M.readImage(data, cdr), p.scale)
            if (p.png) {
              const png = M.imageToPng(img)
              if (!png) throw new Error('no PNG form')
              data = M.writeCompressedImage({ header: img.header, format: 'png', data: png }, cdr)
            } else data = M.writeImage(img, cdr)
          }
        } catch {
          r.failed++
          continue
        }
      }
      if (!p.all) {
        const real = data.length + OVERHEAD
        r.committed += real - p.est
        p.est = p.est * 0.7 + real * 0.3
      }
      await w.add(channel[m.topic], m.logTime, m.publishTime, data)
      r.kept++
      r.bytes += data.length
      if (m.logTime > lastTime) lastTime = m.logTime
      if (window && w.size > budget) throw new WindowTooLarge(Number(lastTime))
    }
    const bytes = await w.finish()
    const topics: TopicReport[] = []
    bag.topics.forEach((t, i) => {
      const p = plans[i]
      if (!p.include) return
      const s = bag.stats[i]
      const span = (s.end - s.start) / 1e9
      const r = rt[i]
      topics.push({
        name: t.name,
        type: t.type,
        outType: outType[i],
        kept: r.kept,
        of: window ? r.kept : s.count,
        bytes: r.bytes,
        srcHz: s.count > 1 && span > 0 ? (s.count - 1) / span : 0,
        outHz: r.kept > 1 && span > 0 ? (r.kept - 1) / (window ? Math.max(1e-9, window[1] - window[0]) : span) : 0,
        all: r.kept >= s.count || !!window,
        from: p.from,
        to: p.png || p.scale > 1 || p.stride > 1 ? p.to : undefined,
        failed: r.failed || undefined
      })
    })
    return { bytes, messages: w.messageCount, topics, compression }
  } catch (e) {
    await w.abort()
    throw e
  }
}
