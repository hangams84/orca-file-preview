/** Which files a ROS bag preview reads: one file, or a rosbag2 bag folder (metadata.yaml and its
 *  split files `name_0.db3`, `name_1.db3`, … or `.mcap`), and the whole-file zstd compression of
 *  rosbag2 (`.db3.zstd`, `.mcap.zstd`), decompressed as a stream into the preview cache. */
import { createReadStream, createWriteStream, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Decompress } from '../../../vendor/fzstd/fzstd.js'
import { cacheKey, type PreviewCache, type SourceStamp } from '../cache.ts'
import { CancelledError, UserError, type Progress } from '../util.ts'
import { nodeZstdApi } from './model.ts'
import { ZstdFallback, ZstdStream } from './zstd.ts'

/** A split file name: prefix, number, storage extension, optional .zstd. */
const SPLIT = /^(.*)_(\d+)\.(db3|mcap)(\.zstd)?$/i
const BAG_FILE = /\.(bag|mcap|db3)(\.zstd)?$/i

export const isRosFileName = (name: string): boolean => /\.(bag|mcap|db3)$/i.test(name) || /\.(db3|mcap)\.zstd$/i.test(name)
export const isRosMetadata = (name: string): boolean => /^metadata\.ya?ml$/i.test(basename(name))

/** The parts of a rosbag2 metadata.yaml the preview needs (a small line parser, no YAML library). */
export function parseMetadata(text: string): { files: string[]; storage: string; compressionMode: string; compressionFormat: string } {
  const files: string[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*relative_file_paths:\s*$/.test(lines[i])) {
      const inline = /^\s*relative_file_paths:\s*\[(.*)\]\s*$/.exec(lines[i])
      if (inline) for (const p of inline[1].split(',')) if (p.trim()) files.push(p.trim().replace(/^['"]|['"]$/g, ''))
      continue
    }
    for (let j = i + 1; j < lines.length; j++) {
      const m = /^\s*-\s*(.+?)\s*$/.exec(lines[j])
      if (!m) break
      files.push(m[1].replace(/^['"]|['"]$/g, ''))
    }
  }
  const field = (k: string): string => new RegExp(`^\\s*${k}:\\s*['"]?([\\w.-]*)['"]?\\s*$`, 'm').exec(text)?.[1] ?? ''
  return { files: [...new Set(files)], storage: field('storage_identifier'), compressionMode: field('compression_mode'), compressionFormat: field('compression_format') }
}

export interface RosInput {
  /** Bag files in time order (as stored, possibly .zstd). */
  files: string[]
  /** The bag folder when the preview reads all its splits. */
  folder?: string
  /** Name for the derivative. */
  label: string
}

/** The split files of the bag folder `dir`: from metadata.yaml, else every `prefix_N.ext` beside `like`. */
export function bagFolderFiles(dir: string, like?: string): string[] {
  const meta = ['metadata.yaml', 'metadata.yml'].map((n) => join(dir, n)).find((p) => existsSync(p))
  if (meta) {
    const md = parseMetadata(readFileSync(meta, 'utf8'))
    const out: string[] = []
    for (const rel of md.files) {
      const p = join(dir, rel)
      if (existsSync(p)) out.push(p)
      else if (existsSync(`${p}.zstd`)) out.push(`${p}.zstd`)
    }
    if (out.length) return out
  }
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const prefix = like ? SPLIT.exec(basename(like))?.[1] : undefined
  const splits = names
    .map((n) => ({ n, m: SPLIT.exec(n) }))
    .filter((x): x is { n: string; m: RegExpExecArray } => !!x.m && (prefix === undefined || x.m[1] === prefix))
    .sort((a, b) => Number(a.m[2]) - Number(b.m[2]))
  if (splits.length) return splits.map((x) => join(dir, x.n))
  return names.filter((n) => BAG_FILE.test(n)).sort().map((n) => join(dir, n))
}

/** True when `path` belongs to a bag folder with more than one file or a metadata.yaml. */
export function hasBagFolder(path: string): boolean {
  const dir = dirname(path)
  const meta = ['metadata.yaml', 'metadata.yml'].some((n) => existsSync(join(dir, n)))
  if (isRosMetadata(path) || meta) return bagFolderFiles(dir).length > 0
  return SPLIT.test(basename(path)) && bagFolderFiles(dir, path).length > 1
}

const stemOfBag = (p: string): string => basename(p).replace(/\.zstd$/i, '').replace(/\.(bag|mcap|db3)$/i, '')

export function resolveRosInput(path: string, folder: boolean): RosInput {
  if (!folder) {
    if (isRosMetadata(path)) throw new UserError('metadata.yaml describes a bag folder: open it as a bag folder.')
    return { files: [path], label: stemOfBag(path) }
  }
  const dir = statSync(path).isDirectory() ? path : dirname(path)
  const files = bagFolderFiles(dir, isRosMetadata(path) ? undefined : path)
  if (!files.length) throw new UserError('No bag files (.db3, .mcap, .bag) were found in this bag folder.')
  return { files, folder: dir, label: basename(dir) || stemOfBag(files[0]) }
}

export const stampOf = (p: string): SourceStamp => {
  const st = statSync(p)
  return { path: p, size: st.size, mtimeMs: st.mtimeMs }
}

/** Decompresses a whole-file zstd bag into the preview cache (once: later calls hit the cache).
 *  Node's streaming Zstandard is used when this Node has it, else the Rust core's streaming decoder (a port
 *  of fzstd's), or fzstd's own when the core gives up on damaged data. */
export async function unzstdToCache(path: string, cache: PreviewCache, progress: Progress, signal?: AbortSignal): Promise<string> {
  const src = stampOf(path)
  const key = cacheKey(src, 'ros-unzstd')
  const hit = cache.lookup(key)
  if (hit) return join(cache.dirFor(key), hit.primary)
  const dir = cache.prepare(key)
  const name = basename(path).replace(/\.zstd$/i, '')
  const tmp = join(dir, `${name}.part`)
  let read = 0
  let last = 0
  const counter = () =>
    new Transform({
      transform(chunk: Buffer, _e, cb) {
        read += chunk.length
        if (Date.now() - last > 250) {
          last = Date.now()
          progress(read / Math.max(1, src.size), `decompressing ${basename(path)}`)
        }
        cb(null, chunk)
      }
    })
  try {
    const run = (useCore: boolean) => {
      const decoder = nodeZstdApi?.createZstdDecompress ? nodeZstdApi.createZstdDecompress() : fzstdTransform(useCore)
      return pipeline(createReadStream(path, { highWaterMark: 1 << 20 }), counter(), decoder, createWriteStream(tmp), { signal })
    }
    try {
      await run(true)
    } catch (e) {
      if (!(e instanceof ZstdFallback)) throw e
      read = 0
      await run(false)
    }
    renameSync(tmp, join(dir, name))
  } catch (e) {
    rmSync(dir, { recursive: true, force: true })
    if (signal?.aborted) throw new CancelledError()
    throw new UserError(`${basename(path)} could not be decompressed: ${(e as Error).message}`)
  }
  cache.commit({ key, source: src, engine: 'ros-unzstd', files: [name], primary: name, info: { sourceBytes: src.size } })
  return join(dir, name)
}

/** fzstd's streaming decoder as a Transform; `useCore`: the Rust core's port of it (may fail with ZstdFallback). */
function fzstdTransform(useCore: boolean): Transform {
  let push: ((b: Uint8Array) => void) | null = null
  const ondata = (data: Uint8Array) => push?.(data)
  const d: { push(chunk: Uint8Array, final?: boolean): void; close?(): void } = useCore ? new ZstdStream(ondata) : new Decompress(ondata)
  return new Transform({
    destroy(err, cb) {
      d.close?.()
      cb(err)
    },
    transform(chunk: Buffer, _e, cb) {
      try {
        push = (b) => this.push(Buffer.from(b))
        d.push(chunk)
        cb()
      } catch (e) {
        cb(e as Error)
      }
    },
    flush(cb) {
      try {
        push = (b) => this.push(Buffer.from(b))
        d.push(new Uint8Array(0), true)
        cb()
      } catch (e) {
        cb(e as Error)
      }
    }
  })
}
