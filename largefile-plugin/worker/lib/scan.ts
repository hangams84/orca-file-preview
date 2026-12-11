/** Finds files over a size threshold in a workspace: bounded (files visited, time), cancellable,
 *  never following links, and skipping .git, node_modules and the preview cache. */
import { opendir, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { CACHE_DIR } from './cache.ts'
import { CancelledError, tick } from './util.ts'

export const SKIP_DIRS = new Set(['.git', 'node_modules', CACHE_DIR, '.hg', '.svn', '__pycache__', '.venv', '.tox', '.gradle', '.idea'])

export interface FoundFile {
  /** Relative to the workspace, forward slashes. */
  rel: string
  size: number
  mtimeMs: number
}

export interface ScanResult {
  files: FoundFile[]
  visited: number
  /** True when a limit stopped the scan early. */
  partial: boolean
  ms: number
}

export interface ScanOptions {
  threshold: number
  maxFiles: number
  maxMs: number
  signal?: AbortSignal
  onProgress?: (visited: number, found: number) => void
}

export async function scanLarge(root: string, o: ScanOptions): Promise<ScanResult> {
  const t0 = Date.now()
  const files: FoundFile[] = []
  let visited = 0
  let partial = false
  const stack = [root]
  while (stack.length) {
    if (o.signal?.aborted) throw new CancelledError()
    if (visited >= o.maxFiles || Date.now() - t0 > o.maxMs) {
      partial = true
      break
    }
    const dir = stack.pop()!
    let handle
    try {
      handle = await opendir(dir)
    } catch {
      continue // unreadable folder
    }
    for await (const d of handle) {
      if (d.isSymbolicLink()) continue
      const p = join(dir, d.name)
      if (d.isDirectory()) {
        if (!SKIP_DIRS.has(d.name)) stack.push(p)
        continue
      }
      if (!d.isFile()) continue
      visited++
      try {
        const s = await stat(p)
        if (s.size >= o.threshold) files.push({ rel: relative(root, p).split(sep).join('/'), size: s.size, mtimeMs: s.mtimeMs })
      } catch {
        // vanished or unreadable
      }
      if ((visited & 1023) === 0) {
        o.onProgress?.(visited, files.length)
        await tick()
        if (o.signal?.aborted) throw new CancelledError()
        if (visited >= o.maxFiles || Date.now() - t0 > o.maxMs) {
          partial = true
          break
        }
      }
    }
  }
  files.sort((a, b) => b.size - a.size)
  return { files, visited, partial, ms: Date.now() - t0 }
}
