/** Small helpers shared by the worker modules. Node only. */
import { basename, extname } from 'node:path'

export const MB = 1024 * 1024

/** Lower-case extension without the dot (`STEP` → `step`); `.tar.gz` style double suffixes are not needed here. */
export function extOf(path: string): string {
  return extname(path).slice(1).toLowerCase()
}

/** File name without its last extension. */
export function stemOf(path: string): string {
  const b = basename(path)
  const e = extname(b)
  return e ? b.slice(0, -e.length) : b
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '?'
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}

/** A name that is safe as one path segment on every OS (no separators, no device names, short). */
export function safeName(name: string): string {
  let s = name.replace(/[\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').trim()
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) s = `_${s}`
  if (s.length > 80) {
    const e = extname(s)
    s = s.slice(0, 80 - e.length) + e
  }
  return s || 'file'
}

/** Thrown when a job is cancelled; `code` reaches a panel's plugin.request as `cancelled`. */
export class CancelledError extends Error {
  code = 'cancelled'
  constructor() {
    super('cancelled')
  }
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new CancelledError()
}

/** An error with a host error code, shown to the person as is. */
export class UserError extends Error {
  code: string
  constructor(message: string, code = 'action_failed') {
    super(message)
    this.code = code
  }
}

/** Yields to the event loop so other requests (and cancellation) get a turn during long loops. */
export const tick = (): Promise<void> => new Promise((r) => setImmediate(r))

export type Progress = (fraction: number, message?: string) => void
export const noProgress: Progress = () => {}
