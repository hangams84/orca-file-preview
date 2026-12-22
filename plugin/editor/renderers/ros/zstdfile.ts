/** rosbag2 "file" compression (`ros2 bag record --compression-mode file --compression-format zstd`): the
 *  whole storage file zstd-compressed (.db3.zstd, also .mcap.zstd). A compressed file cannot be read by
 *  range, so it is decompressed once, streaming (the Rust core, or fzstd), into a list of growing slabs — never one buffer
 *  copied over and over — and the readers then read those slabs by range like any other source. Several
 *  frames and skippable frames are accepted. Memory: the decompressed size (plus at most one slab), capped
 *  at MAX_FILE. */
import { Decompress } from '../../../vendor/zstd.js'
import { formatBytes } from '../../core/i18n.ts'
import { PreviewError } from '../../core/types.ts'
import { breathe, type ByteSource, type Progress, type Tr } from './model.ts'
import { ZstdFallback, ZstdStream } from './zstd.ts'

/** Largest decompressed size accepted (2 GiB). */
export const MAX_FILE = 2 * 1024 * 1024 * 1024
/** Compressed bytes read and pushed at a time. */
const READ = 4 * 1024 * 1024
const FIRST_SLAB = 1024 * 1024
const MAX_SLAB = 32 * 1024 * 1024

/** A zstd frame or a skippable frame starts here. */
export function isZstdStart(b: Uint8Array): boolean {
  if (b.length < 4) return false
  if (b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd) return true
  return (b[0] & 0xf0) === 0x50 && b[1] === 0x2a && b[2] === 0x4d && b[3] === 0x18
}

/** Bytes kept in slabs (each full but the last), read by range; a read inside one slab is a view. */
export class SlabSource implements ByteSource {
  private readonly starts: number[] = []
  constructor(
    private readonly slabs: Uint8Array[],
    readonly size: number,
    readonly name?: string
  ) {
    let at = 0
    for (const s of slabs) {
      this.starts.push(at)
      at += s.byteLength
    }
  }
  private slabAt(offset: number): number {
    let lo = 0
    let hi = this.starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1
      if (this.starts[mid] <= offset) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  async read(offset: number, length: number): Promise<Uint8Array> {
    const from = Math.max(0, offset)
    const end = Math.min(this.size, from + Math.max(0, length))
    if (end <= from) return new Uint8Array(0)
    let k = this.slabAt(from)
    const local = from - this.starts[k]
    if (local + (end - from) <= this.slabs[k].byteLength) return this.slabs[k].subarray(local, local + (end - from))
    const out = new Uint8Array(end - from)
    let pos = from
    while (pos < end) {
      const s = this.slabs[k]
      const a = pos - this.starts[k]
      const n = Math.min(s.byteLength - a, end - pos)
      out.set(s.subarray(a, a + n), pos - from)
      pos += n
      k++
    }
    return out
  }
}

/** Decompresses a whole zstd file read from `src`. Fails with PreviewError when the data is not zstd, is
 *  damaged or cut short, or grows past `cap`. */
export async function inflateZstdFile(src: ByteSource, tr: Tr, progress: Progress, signal: AbortSignal, opts: { cap?: number; chunk?: number } = {}): Promise<ByteSource> {
  const cap = opts.cap ?? MAX_FILE
  const step = Math.max(1, opts.chunk ?? READ)
  const head = await src.read(0, 4)
  if (!isZstdStart(head)) throw new PreviewError('zstd-not-zstd', tr('zstd 압축 파일이 아닙니다 (.zstd 파일은 28 B5 2F FD로 시작합니다).', 'This is not a zstd-compressed file (.zstd files start with 28 B5 2F FD).'))
  const once = async (useCore: boolean): Promise<ByteSource | null> => {
    const slabs: Uint8Array[] = []
    let slab = new Uint8Array(0)
    let used = 0 // bytes used in `slab`
    let total = 0
    let tooLarge = false
    const sink = (data: Uint8Array) => {
      if (total + data.byteLength > cap) {
        tooLarge = true
        throw new RangeError('too large')
      }
      let at = 0
      while (at < data.byteLength) {
        if (used === slab.byteLength) {
          if (slab.byteLength) slabs.push(slab)
          // slabs grow (1, 2, 4 … 32 MiB): small files stay small, large ones need few slabs
          slab = new Uint8Array(Math.min(MAX_SLAB, Math.max(FIRST_SLAB, slab.byteLength * 2), cap - total + 1))
          used = 0
        }
        const n = Math.min(slab.byteLength - used, data.byteLength - at)
        slab.set(data.subarray(at, at + n), used)
        used += n
        at += n
        total += n
      }
    }
    const ondata = (data: Uint8Array) => {
      if (data.byteLength) sink(data)
    }
    // the Rust core first; when it gives up on damaged data (ZstdFallback), fzstd decodes the file again
    const z: { push(chunk: Uint8Array, final?: boolean): void; close?(): void } = useCore ? new ZstdStream(ondata) : new Decompress(ondata)
    const damaged = (e: unknown, cut: boolean) =>
      new PreviewError(
        'zstd-damaged',
        cut
          ? tr('zstd 압축 파일이 중간에 잘렸습니다.', 'The zstd-compressed file is cut short.')
          : tr(`zstd 압축 데이터가 손상되었습니다: ${(e as Error)?.message ?? e}`, `The zstd-compressed data is damaged: ${(e as Error)?.message ?? e}`)
      )
    let last = 0
    try {
      for (let pos = 0; ; pos += step) {
        signal.throwIfAborted?.()
        const chunk = await src.read(pos, Math.min(step, src.size - pos))
        const final = pos + step >= src.size
        z.push(chunk, final)
        if (Date.now() - last > 80 || final) {
          progress(Math.min(1, (pos + chunk.byteLength) / src.size), tr(`zstd 압축 푸는 중 (${formatBytes(total)})`, `Decompressing zstd (${formatBytes(total)})`))
          last = Date.now()
          await breathe()
        }
        if (final) break
      }
    } catch (e) {
      if (e instanceof ZstdFallback) return null
      if ((e as Error)?.name === 'AbortError') throw e
      if (tooLarge)
        throw new PreviewError(
          'zstd-too-large',
          tr(
            `압축을 풀면 ${formatBytes(cap)}보다 큽니다. \`zstd -d\`로 풀어 .db3/.mcap 파일을 File Preview 패널에서 여세요 (패널은 크기 제한 없이 범위로 읽습니다).`,
            `Decompressed, this file is larger than ${formatBytes(cap)}. Decompress it with \`zstd -d\` and open the .db3/.mcap in the File Preview panel (it reads files of any size by range).`
          )
        )
      const code = (e as { code?: number })?.code
      throw damaged(e, code === 5)
    } finally {
      z.close?.()
    }
    if (used) slabs.push(slab.subarray(0, used))
    if (!total) throw damaged(new Error('no data'), false)
    return new SlabSource(slabs, total, src.name?.replace(/\.zstd$/i, ''))
  }
  return (await once(true)) ?? (await once(false))!
}
