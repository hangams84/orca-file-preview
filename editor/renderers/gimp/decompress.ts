/** Unwraps compressed XCF files (.xcf.gz, .xcf.bz2, .xcf.xz), chosen by the data's signature rather
 *  than the suffix. gzip goes through the browser's DecompressionStream (streamed, so the size cap
 *  stops a bomb early), with fflate's inflate as a fallback; bzip2 and xz use the decoders here. */
import { inflateSync } from '../../../vendor/zip.js'
import { bunzip2 } from './bzip2.ts'
import { DecodeError, TooLargeError } from './sink.ts'
import { isXz, unxz } from './xz.ts'

/** Most bytes a compressed image may expand to. */
export const MAX_DECOMPRESSED = 1 << 30

export type Wrapper = 'gzip' | 'bzip2' | 'xz' | null

export function wrapperOf(b: Uint8Array): Wrapper {
  if (b[0] === 0x1f && b[1] === 0x8b) return 'gzip'
  if (b[0] === 0x42 && b[1] === 0x5a && b[2] === 0x68) return 'bzip2'
  if (isXz(b)) return 'xz'
  return null
}

export async function decompress(b: Uint8Array, kind: Exclude<Wrapper, null>, cap = MAX_DECOMPRESSED): Promise<Uint8Array> {
  if (kind === 'bzip2') return bunzip2(b, cap)
  if (kind === 'xz') return unxz(b, cap)
  return gunzip(b, cap)
}

export async function gunzip(b: Uint8Array, cap = MAX_DECOMPRESSED): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'function') return gunzipStream(b, cap)
  return gunzipSync(b, cap)
}

async function gunzipStream(b: Uint8Array, cap: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip')
  const writer = ds.writable.getWriter()
  // errors surface on the reading side
  writer.write(b as Uint8Array<ArrayBuffer>).catch(() => {})
  writer.close().catch(() => {})
  const reader = ds.readable.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > cap) {
        void reader.cancel().catch(() => {})
        throw new TooLargeError(cap)
      }
      chunks.push(value)
    }
  } catch (e) {
    if (e instanceof DecodeError) throw e
    throw new DecodeError('gzip-data', `damaged gzip data (${((e as Error)?.message || 'truncated or corrupt').replace(/\.$/, '')})`)
  }
  if (chunks.length === 1) return chunks[0]
  const out = new Uint8Array(total)
  let p = 0
  for (const c of chunks) {
    out.set(c, p)
    p += c.byteLength
  }
  return out
}

/** gzip without DecompressionStream: parse the member header, inflate the raw deflate data. */
export function gunzipSync(b: Uint8Array, cap: number): Uint8Array {
  if (b.length < 18 || b[0] !== 0x1f || b[1] !== 0x8b || b[2] !== 8) throw new DecodeError('gzip-header', 'not gzip data')
  const flags = b[3]
  let p = 10
  if (flags & 4) p += 2 + (b[p] | (b[p + 1] << 8))
  if (flags & 8) while (p < b.length && b[p++] !== 0);
  if (flags & 16) while (p < b.length && b[p++] !== 0);
  if (flags & 2) p += 2
  if (p >= b.length) throw new DecodeError('gzip-header', 'damaged gzip header')
  // ISIZE (the last four bytes) is the size modulo 2^32: check it against the cap before inflating
  const isize = (b[b.length - 4] | (b[b.length - 3] << 8) | (b[b.length - 2] << 16) | (b[b.length - 1] << 24)) >>> 0
  if (isize > cap) throw new TooLargeError(cap)
  try {
    return inflateSync(b.subarray(p, b.length - 8), { out: new Uint8Array(isize) })
  } catch (e) {
    throw new DecodeError('gzip-data', `damaged gzip data (${(e as Error)?.message || 'truncated or corrupt'})`)
  }
}
