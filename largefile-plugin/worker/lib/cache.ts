/** The derivative cache: `<workspace>/.orca-preview-cache/`. Each derivative lives in its own folder
 *  named by a key of the source path, size and mtime, the engine and its options, so a changed file
 *  gets a new derivative. The folder holds its own `.gitignore` (`*`), so Git ignores it without
 *  touching the person's .gitignore. A size cap evicts the least recently used entries. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const CACHE_DIR = '.orca-preview-cache'
const INDEX = 'index.json'

export interface SourceStamp {
  path: string
  size: number
  mtimeMs: number
}

export interface CacheEntry {
  key: string
  source: SourceStamp
  engine: string
  /** Files of the entry, relative to its folder; `primary` is the one opened. */
  files: string[]
  primary: string
  bytes: number
  created: number
  lastUsed: number
  /** Extra facts the engine reported (triangles kept, pages, ...). */
  info?: Record<string, unknown>
}

interface IndexFile {
  version: 1
  entries: CacheEntry[]
}

export function cacheKey(src: SourceStamp, engine: string, variant = ''): string {
  return createHash('sha1').update(JSON.stringify([src.path, src.size, Math.round(src.mtimeMs), engine, variant])).digest('hex').slice(0, 16)
}

export class PreviewCache {
  readonly root: string
  constructor(readonly workspaceRoot: string, public maxBytes: number, private now: () => number = Date.now) {
    this.root = join(workspaceRoot, CACHE_DIR)
  }

  /** Creates the folder and its `.gitignore` (only ever inside the cache folder). */
  ensure(): void {
    mkdirSync(this.root, { recursive: true })
    const gi = join(this.root, '.gitignore')
    if (!existsSync(gi)) writeFileSync(gi, '# Written by File Preview Large File Extension: everything here is a disposable preview.\n*\n')
  }

  private read(): IndexFile {
    try {
      const j = JSON.parse(readFileSync(join(this.root, INDEX), 'utf8')) as IndexFile
      if (j && j.version === 1 && Array.isArray(j.entries)) return j
    } catch {
      // missing or damaged: start over (the folders are found again by evict's sweep)
    }
    return { version: 1, entries: [] }
  }

  private write(idx: IndexFile): void {
    this.ensure()
    const tmp = join(this.root, `${INDEX}.tmp`)
    writeFileSync(tmp, JSON.stringify(idx, null, 1))
    renameSync(tmp, join(this.root, INDEX))
  }

  dirFor(key: string): string {
    return join(this.root, key)
  }

  /** A fresh, empty folder for a key (an older partial run is removed first). */
  prepare(key: string): string {
    this.ensure()
    const d = this.dirFor(key)
    rmSync(d, { recursive: true, force: true })
    mkdirSync(d, { recursive: true })
    return d
  }

  /** Path of a cache file relative to the workspace, with forward slashes, as editor.open wants it. */
  relPath(abs: string): string {
    return relative(this.workspaceRoot, abs).split(sep).join('/')
  }

  /** The entry when every file of it is still there; it is marked used. */
  lookup(key: string): CacheEntry | null {
    const idx = this.read()
    const e = idx.entries.find((x) => x.key === key)
    if (!e) return null
    if (!e.files.every((f) => existsSync(join(this.dirFor(key), f)))) {
      this.remove(key)
      return null
    }
    e.lastUsed = this.now()
    this.write(idx)
    return e
  }

  /** Records a finished derivative, measuring its files, then evicts down to the cap. */
  commit(entry: Omit<CacheEntry, 'bytes' | 'created' | 'lastUsed'>): CacheEntry {
    const dir = this.dirFor(entry.key)
    const bytes = entry.files.reduce((a, f) => a + statSync(join(dir, f)).size, 0)
    const full: CacheEntry = { ...entry, bytes, created: this.now(), lastUsed: this.now() }
    const idx = this.read()
    idx.entries = idx.entries.filter((x) => x.key !== entry.key)
    idx.entries.push(full)
    this.write(idx)
    this.evict(entry.key)
    return full
  }

  remove(key: string): void {
    rmSync(this.dirFor(key), { recursive: true, force: true })
    const idx = this.read()
    idx.entries = idx.entries.filter((x) => x.key !== key)
    this.write(idx)
  }

  /** Removes least recently used entries until the cache fits the cap; `keep` is never removed.
   *  Folders the index does not know (a crashed run) are removed too. */
  evict(keep?: string): string[] {
    const idx = this.read()
    const known = new Set(idx.entries.map((e) => e.key))
    if (existsSync(this.root))
      for (const d of readdirSync(this.root, { withFileTypes: true }))
        if (d.isDirectory() && !known.has(d.name) && d.name !== keep) rmSync(join(this.root, d.name), { recursive: true, force: true })
    const removed: string[] = []
    let total = idx.entries.reduce((a, e) => a + e.bytes, 0)
    const lru = [...idx.entries].sort((a, b) => a.lastUsed - b.lastUsed)
    for (const e of lru) {
      if (total <= this.maxBytes) break
      if (e.key === keep) continue
      rmSync(this.dirFor(e.key), { recursive: true, force: true })
      total -= e.bytes
      removed.push(e.key)
    }
    if (removed.length) {
      idx.entries = idx.entries.filter((e) => !removed.includes(e.key))
      this.write(idx)
    }
    return removed
  }

  /** Removes every derivative; the folder and its `.gitignore` stay. */
  clear(): { removed: number; bytes: number } {
    const idx = this.read()
    const bytes = idx.entries.reduce((a, e) => a + e.bytes, 0)
    if (existsSync(this.root))
      for (const d of readdirSync(this.root, { withFileTypes: true })) if (d.name !== '.gitignore') rmSync(join(this.root, d.name), { recursive: true, force: true })
    this.write({ version: 1, entries: [] })
    return { removed: idx.entries.length, bytes }
  }

  stats(): { entries: number; bytes: number; maxBytes: number } {
    const idx = this.read()
    return { entries: idx.entries.length, bytes: idx.entries.reduce((a, e) => a + e.bytes, 0), maxBytes: this.maxBytes }
  }

  entries(): CacheEntry[] {
    return this.read().entries
  }
}
