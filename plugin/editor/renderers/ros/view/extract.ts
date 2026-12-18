/** Numeric leaves of decoded messages ("linear_acceleration.x", "position[2]"), the chart defaults per
 *  type, and the sampled column loader shared by charts and trajectories. */
import { isRaw } from '../decode.ts'
import type { Msg } from '../deserialize.ts'
import { breathe, type Topic } from '../model.ts'
import type { Columns, ViewCtx } from './common.ts'

/** Most leaves kept per topic, and most samples read per topic. */
export const MAX_PATHS = 96
export const MAX_SAMPLES = 8000

const isTyped = (v: unknown): v is ArrayLike<number> => ArrayBuffer.isView(v) && !(v instanceof DataView)

/** Numeric leaf paths of a message. Large arrays (pixels, ranges, covariances) are skipped. */
export function numericPaths(m: Msg, max = MAX_PATHS): string[] {
  const out: string[] = []
  if (isRaw(m)) return out
  const walk = (v: unknown, path: string, depth: number) => {
    if (out.length >= max || depth > 8) return
    if (typeof v === 'number') {
      out.push(path)
      return
    }
    if (typeof v === 'boolean') {
      out.push(path)
      return
    }
    if (!v || typeof v !== 'object') return
    if (isTyped(v)) {
      if (v instanceof Uint8Array && v.length > 8) return
      if (v.length <= 16) for (let i = 0; i < v.length; i++) out.push(`${path}[${i}]`)
      return
    }
    if (Array.isArray(v)) {
      const n = v.length <= 16 && v.every((x) => typeof x === 'number') ? v.length : Math.min(v.length, 4)
      for (let i = 0; i < n; i++) walk(v[i], `${path}[${i}]`, depth + 1)
      return
    }
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (depth === 0 && k === 'header') continue
      walk(x, path ? `${path}.${k}` : k, depth + 1)
    }
  }
  walk(m, '', 0)
  return out
}

type Getter = (m: Msg) => number

const getterCache = new Map<string, Getter>()

/** A fast getter for a path such as "pose.pose.position.x" or "position[1]". */
export function getter(path: string): Getter {
  const hit = getterCache.get(path)
  if (hit) return hit
  const keys: (string | number)[] = []
  for (const part of path.split('.')) {
    const m = /^([^[]*)((\[\d+\])*)$/.exec(part)
    if (!m) continue
    if (m[1]) keys.push(m[1])
    for (const ix of m[2].matchAll(/\[(\d+)\]/g)) keys.push(Number(ix[1]))
  }
  const g: Getter = (msg) => {
    let v: unknown = msg
    for (const k of keys) {
      if (v == null) return NaN
      v = (v as Record<string | number, unknown>)[k]
    }
    return typeof v === 'number' ? v : typeof v === 'boolean' ? Number(v) : NaN
  }
  getterCache.set(path, g)
  return g
}

/** Fields a chart shows first, by message type (one unit per chart: a single y axis). */
export function defaultFields(key: string, paths: string[]): string[] {
  const pick = (want: string[]) => want.filter((p) => paths.includes(p))
  const by: Record<string, string[]> = {
    'sensor_msgs/Imu': ['linear_acceleration.x', 'linear_acceleration.y', 'linear_acceleration.z'],
    'nav_msgs/Odometry': ['twist.twist.linear.x', 'twist.twist.angular.z'],
    'geometry_msgs/Twist': ['linear.x', 'angular.z'],
    'geometry_msgs/TwistStamped': ['twist.linear.x', 'twist.angular.z'],
    'sensor_msgs/JointState': paths.filter((p) => /^position\[\d+\]$/.test(p)).slice(0, 6),
    'sensor_msgs/BatteryState': ['voltage'],
    'sensor_msgs/Temperature': ['temperature'],
    'sensor_msgs/Range': ['range'],
    'geometry_msgs/PoseStamped': ['pose.position.x', 'pose.position.y'],
    'geometry_msgs/WrenchStamped': ['wrench.force.x', 'wrench.force.y', 'wrench.force.z'],
    'sensor_msgs/NavSatFix': ['altitude'],
    'sensor_msgs/MagneticField': ['magnetic_field.x', 'magnetic_field.y', 'magnetic_field.z']
  }
  const want = by[key]
  if (want) {
    const got = pick(want)
    if (got.length) return got
  }
  if (paths.includes('data')) return ['data']
  return paths.filter((p) => !/(^|\.)(seq|sec|nsec|nanosec|stamp)\b/.test(p)).slice(0, 3)
}

/** Reads the numeric leaves of a topic's messages, evenly sampled to at most MAX_SAMPLES. */
export async function loadColumns(ctx: ViewCtx, topic: Topic, onProgress?: (f: number) => void): Promise<Columns> {
  const n = topic.count
  const step = Math.max(1, n / MAX_SAMPLES)
  const picks: number[] = []
  for (let k = 0; Math.floor(k * step) < n; k++) picks.push(Math.floor(k * step))
  if (picks[picks.length - 1] !== n - 1) picks.push(n - 1)
  const first = await ctx.decode(topic, picks[0])
  const paths = numericPaths(first)
  const getters = paths.map(getter)
  const data = new Map(paths.map((p) => [p, new Float64Array(picks.length).fill(NaN)]))
  const cols = paths.map((p) => data.get(p)!)
  const times = new Float64Array(picks.length)
  const index = new Uint32Array(picks.length)
  let last = performance.now()
  for (let k = 0; k < picks.length; k++) {
    if (ctx.signal.aborted) throw new DOMException('aborted', 'AbortError')
    const i = picks[k]
    times[k] = topic.times[i]
    index[k] = i
    try {
      const m = k === 0 ? first : await ctx.decode(topic, i)
      for (let c = 0; c < getters.length; c++) cols[c][k] = getters[c](m)
    } catch {
      // a damaged message stays NaN (a gap in the line)
    }
    if (performance.now() - last > 40) {
      onProgress?.(k / picks.length)
      await breathe()
      last = performance.now()
    }
  }
  onProgress?.(1)
  return { index, times, paths, data, complete: step === 1 }
}
