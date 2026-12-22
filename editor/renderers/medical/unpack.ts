/** Compressed voxel data: gzip (NRRD, .nii.gz), zlib (MetaImage .zraw, CompressedData), bzip2 (NRRD), through
 *  the browser's DecompressionStream where it exists, with the plugin's own decoders as the fallback. */
import { inflateSync, unzlibSync } from '../../../vendor/zip.js'
import { bunzip2 } from '../gimp/bzip2.ts'
import { gunzip } from '../gimp/decompress.ts'
import { MedError } from './volume.ts'

/** Most bytes compressed voxel data may expand to. */
export const MAX_UNPACKED = 1 << 30

export type Packing = 'gzip' | 'zlib' | 'bzip2'

export async function unpack(b: Uint8Array, kind: Packing, cap = MAX_UNPACKED): Promise<Uint8Array> {
  try {
    if (kind === 'gzip') return await gunzip(b, cap)
    if (kind === 'bzip2') return bunzip2(b, cap)
    if (typeof DecompressionStream === 'function') {
      const stream = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
      const reader = stream.getReader()
      const chunks: Uint8Array[] = []
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > cap) {
          void reader.cancel().catch(() => {})
          throw new MedError('unpack-too-large', '압축을 푼 데이터가 너무 큽니다.', 'The decompressed data is too large.')
        }
        chunks.push(value)
      }
      const out = new Uint8Array(total)
      let p = 0
      for (const c of chunks) {
        out.set(c, p)
        p += c.byteLength
      }
      return out
    }
    // zlib without DecompressionStream; raw deflate when the zlib header is missing
    return (b[0] & 0x0f) === 8 && ((b[0] << 8) | b[1]) % 31 === 0 ? unzlibSync(b) : inflateSync(b)
  } catch (e) {
    if (e instanceof MedError) throw e
    const name = kind === 'zlib' ? 'zlib' : kind
    throw new MedError('unpack-damaged', `${name} 압축 데이터가 손상되었거나 잘렸습니다.`, `The ${name} compressed data is damaged or cut short.`)
  }
}
