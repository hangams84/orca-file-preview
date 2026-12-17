/** .unitypackage: a gzip-compressed tar whose folders are asset GUIDs, each holding `asset` (the file),
 *  `asset.meta`, `pathname` (its path in the project, `Assets/…`) and optionally `preview.png`.
 *  Folders without `asset` are folders of the project. */
import { inflateSync } from '../../../vendor/zip.js'

export class PackageError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

export interface PackageAsset {
  guid: string
  /** Project path (`Assets/Scenes/Main.unity`), or the GUID when the pathname entry is missing. */
  path: string
  asset?: Uint8Array
  meta?: Uint8Array
  preview?: Uint8Array
  /** True when the GUID folder has no `asset` entry (a project folder). */
  folder: boolean
}

export interface UnityPackage {
  assets: PackageAsset[]
  byGuid: Map<string, PackageAsset>
  /** Bytes of the unpacked tar. */
  tarSize: number
  /** Entries that are not part of the GUID layout. */
  other: string[]
}

export function isGzip(b: Uint8Array): boolean {
  return b.length > 18 && b[0] === 0x1f && b[1] === 0x8b && b[2] === 8
}

/** Inflates gzip (with the browser's DecompressionStream when present), refusing output above `limit`. */
export async function gunzip(src: Uint8Array, limit: number, signal?: AbortSignal): Promise<Uint8Array> {
  if (!isGzip(src)) throw new PackageError('format', 'not gzip-compressed')
  if (typeof DecompressionStream === 'undefined') return gunzipSync(src, limit)
  const chunks: Uint8Array[] = []
  let total = 0
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  try {
    reader = new Blob([src as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => {})
        throw new PackageError('too-large', `unpacks to more than ${limit} bytes`)
      }
      chunks.push(value)
      if (signal?.aborted) {
        await reader.cancel().catch(() => {})
        throw new DOMException('aborted', 'AbortError')
      }
    }
  } catch (e) {
    if (e instanceof PackageError || (e as Error)?.name === 'AbortError') throw e
    // A cut-off gzip stream: keep what came out (the tar reader stops at the damage).
    if (!total) throw new PackageError('damaged', 'the gzip stream is damaged')
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const c of chunks) {
    out.set(c, o)
    o += c.byteLength
  }
  return out
}

function gunzipSync(src: Uint8Array, limit: number): Uint8Array {
  const flags = src[3]
  let p = 10
  if (flags & 4) p += 2 + (src[p] | (src[p + 1] << 8))
  if (flags & 8) while (p < src.length && src[p++] !== 0);
  if (flags & 16) while (p < src.length && src[p++] !== 0);
  if (flags & 2) p += 2
  if (p >= src.length) throw new PackageError('damaged', 'the gzip header is cut off')
  let out: Uint8Array
  try {
    out = inflateSync(src.subarray(p))
  } catch {
    throw new PackageError('damaged', 'the gzip stream is damaged')
  }
  if (out.length > limit) throw new PackageError('too-large', `unpacks to more than ${limit} bytes`)
  return out
}

export interface TarEntry {
  name: string
  type: string
  data: Uint8Array
}

function octal(b: Uint8Array, off: number, len: number): number {
  // GNU base-256 for large sizes
  if (b[off] & 0x80) {
    let v = 0
    for (let i = off + 1; i < off + len; i++) v = v * 256 + b[i]
    return v
  }
  let s = ''
  for (let i = off; i < off + len; i++) {
    const c = b[i]
    if (c === 0 || c === 32) {
      if (s) break
      continue
    }
    s += String.fromCharCode(c)
  }
  if (!s) return 0
  if (!/^[0-7]+$/.test(s)) return -1
  return parseInt(s, 8)
}

function cstr(b: Uint8Array, off: number, len: number): string {
  let e = off
  while (e < off + len && b[e] !== 0) e++
  return new TextDecoder().decode(b.subarray(off, e))
}

/** Reads tar entries (ustar, GNU long names, pax paths). Stops at the end marker or at damage;
 *  `damaged` tells whether the archive ended early. */
export function readTar(b: Uint8Array, maxEntries = 200_000): { entries: TarEntry[]; damaged: string | null } {
  const entries: TarEntry[] = []
  let p = 0
  let longName: string | null = null
  let paxPath: string | null = null
  while (p + 512 <= b.length) {
    if (b[p] === 0) {
      // end-of-archive (two zero blocks) or padding
      let zero = true
      for (let i = p; i < p + 512; i++) if (b[i]) zero = false
      if (zero) return { entries, damaged: null }
    }
    // checksum: the header bytes with the checksum field counted as spaces
    let sum = 0
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : b[p + i]
    const stored = octal(b, p + 148, 8)
    if (stored !== sum) return { entries, damaged: `bad header checksum at byte ${p}` }
    const size = octal(b, p + 124, 12)
    if (size < 0) return { entries, damaged: `bad size field at byte ${p}` }
    const type = String.fromCharCode(b[p + 156] || 48)
    let name = cstr(b, p, 100)
    const magic = cstr(b, p + 257, 6)
    if (magic.startsWith('ustar')) {
      const prefix = cstr(b, p + 345, 155)
      if (prefix) name = `${prefix}/${name}`
    }
    const start = p + 512
    if (start + size > b.length) return { entries, damaged: `entry ${name} is cut off` }
    const data = b.subarray(start, start + size)
    p = start + Math.ceil(size / 512) * 512
    if (type === 'L') {
      longName = cstr(data, 0, data.length)
      continue
    }
    if (type === 'x') {
      const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(new TextDecoder().decode(data))
      paxPath = m ? m[1] : null
      continue
    }
    if (type === 'g') continue
    entries.push({ name: paxPath ?? longName ?? name, type, data })
    longName = null
    paxPath = null
    if (entries.length >= maxEntries) return { entries, damaged: `more than ${maxEntries} entries: the rest is not read` }
  }
  return { entries, damaged: p < b.length ? 'the archive ends inside a header' : null }
}

export function readPackage(tar: Uint8Array): UnityPackage & { damaged: string | null } {
  const { entries, damaged } = readTar(tar)
  const byGuid = new Map<string, PackageAsset>()
  const other: string[] = []
  const pathnames = new Map<string, string>()
  for (const e of entries) {
    const parts = e.name.replace(/^\.\//, '').split('/').filter(Boolean)
    if (parts.length === 1 && (e.type === '5' || e.name.endsWith('/'))) {
      if (/^[0-9a-f]{32}$/i.test(parts[0]) && !byGuid.has(parts[0])) byGuid.set(parts[0], { guid: parts[0], path: parts[0], folder: true })
      continue
    }
    if (parts.length !== 2 || e.type === '5') {
      other.push(e.name)
      continue
    }
    const [guid, file] = parts
    let a = byGuid.get(guid)
    if (!a) byGuid.set(guid, (a = { guid, path: guid, folder: true }))
    if (file === 'asset') {
      a.asset = e.data
      a.folder = false
    } else if (file === 'asset.meta') a.meta = e.data
    else if (file === 'preview.png') a.preview = e.data
    else if (file === 'pathname') {
      // the first line is the path; some exporters add a second line ("00")
      const p = new TextDecoder().decode(e.data).split(/\r?\n/)[0].trim()
      if (p) pathnames.set(guid, p)
    } else other.push(e.name)
  }
  for (const [guid, p] of pathnames) {
    const a = byGuid.get(guid)
    if (a) a.path = p
  }
  const assets = [...byGuid.values()].sort((x, y) => x.path.localeCompare(y.path))
  return { assets, byGuid, tarSize: tar.length, other, damaged }
}
