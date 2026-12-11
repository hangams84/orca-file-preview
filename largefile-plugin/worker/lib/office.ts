/** Built-in Office engine: rewrites an OOXML/ODF/HWPX package with its large images downscaled and
 *  its audio and video emptied, keeping the format, so File Preview (or Orca) opens the result
 *  under the size limit. Everything else is copied byte for byte (compressed data is not
 *  recompressed). Images keep their names and formats, so no relationship has to change. */
import { downscaleImageBytes } from './image.ts'
import { ZipReader, ZipWriter } from './zip.ts'
import { CancelledError, tick, type Progress } from './util.ts'

const MEDIA_DIR = /^(word|ppt|xl)\/(media|embeddings)\/|^BinData\/|^Pictures\/|^media\//i
const VIDEO_AUDIO = /\.(mp4|m4v|mov|avi|wmv|mpg|mpeg|mkv|webm|asf|mp3|wav|wma|m4a|aac|ogg|flac|aiff?)$/i
const PNG = /\.png$/i
const JPEG = /\.(jpe?g)$/i

export interface OfficeResult {
  bytes: number
  imagesScaled: number
  mediaStripped: number
  /** Images replaced by a 1×1 placeholder in the last, most aggressive round. */
  imagesDropped: number
  maxSide: number
}

/** 1×1 grey PNG and JPEG used when an image must go entirely. */
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4c+cOAATmAm/l6W48AAAAAElFTkSuQmCC', 'base64')

/** Rewrites `src` into `dst`. Rounds shrink images harder (2048, 1024, 512 px) until the result
 *  fits `budget`; the last round replaces images with a 1×1 placeholder. */
export async function slimOffice(src: string, dst: string, budget: number, progress: Progress, signal?: AbortSignal): Promise<OfficeResult> {
  const zip = await ZipReader.open(src)
  try {
    const sides = [2048, 1024, 512, 0]
    let last: OfficeResult | null = null
    for (let round = 0; round < sides.length; round++) {
      const maxSide = sides[round]
      const res: OfficeResult = { bytes: 0, imagesScaled: 0, mediaStripped: 0, imagesDropped: 0, maxSide }
      const w = new ZipWriter(dst)
      try {
        let k = 0
        for (const e of zip.entries) {
          if (signal?.aborted) throw new CancelledError()
          progress((round + k++ / zip.entries.length) / sides.length, e.name)
          if (e.name.endsWith('/')) continue
          const media = MEDIA_DIR.test(e.name)
          if (media && VIDEO_AUDIO.test(e.name)) {
            await w.add(e.name, Buffer.alloc(0), false)
            res.mediaStripped++
            continue
          }
          const isPng = PNG.test(e.name)
          const isJpeg = JPEG.test(e.name)
          if (media && (isPng || isJpeg) && e.size > 256 * 1024) {
            if (maxSide === 0) {
              await w.add(e.name, isPng ? TINY_PNG : await tinyJpeg(), false)
              res.imagesDropped++
              continue
            }
            try {
              const scaled = await downscaleImageBytes(await zip.read(e), isPng ? 'png' : 'jpeg', maxSide)
              if (scaled && scaled.bytes.length < e.size) {
                await w.add(e.name, scaled.bytes, isPng ? false : false)
                res.imagesScaled++
                continue
              }
            } catch {
              // an image the engine cannot decode is copied unchanged
            }
          }
          // unchanged: copy the stored bytes as they are
          await w.addRaw(e.name, await zip.raw(e), e.method, e.crc, e.size)
          await tick()
        }
        res.bytes = await w.close()
      } catch (err) {
        w.abort()
        throw err
      }
      last = res
      if (res.bytes <= budget) break
    }
    progress(1)
    return last!
  } finally {
    await zip.close()
  }
}

let tinyJ: Buffer | null = null
async function tinyJpeg(): Promise<Buffer> {
  if (tinyJ) return tinyJ
  const { createRequire } = await import('node:module')
  const enc = createRequire(import.meta.url)('../../vendor/jpeg-js/encoder.cjs') as (i: { width: number; height: number; data: Uint8Array }, q: number) => { data: Buffer }
  tinyJ = Buffer.from(enc({ width: 1, height: 1, data: new Uint8Array([200, 200, 200, 255]) }, 50).data)
  return tinyJ
}
