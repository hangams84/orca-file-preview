// DNG raw development off the main thread (module worker): reads the TIFF structure and the raw
// samples, then develops them (dng.js). The samples stay cached, so another exposure re-develops
// without reading the file again. Plain JavaScript, no transpile step.
//
// in:  { bytes?: ArrayBuffer (first message only), exposure: number, half?: boolean }
// out: { progress: 0..1 } messages, then { result: { width, height, data: ArrayBuffer (RGBA), notes,
//      colour, wb, baseline, half, missing } } | { error: { code, message, ko } }
import { readTiff } from './tiff.js'
import { develop, DngError, locateImages, readRawSamples } from './dng.js'

let cached = null

self.onmessage = async (e) => {
  const { bytes, exposure, half } = e.data
  try {
    if (bytes) {
      const b = new Uint8Array(bytes)
      const tiff = readTiff(b)
      const { raw } = locateImages(b, tiff)
      if (!raw) throw new DngError('dng-no-raw', 'This file has no raw image (only previews).', '이 파일에는 raw 이미지가 없습니다 (미리보기만 있음).')
      let last = 0
      const samples = await readRawSamples(b, tiff, raw, (f) => {
        if (f - last > 0.05) self.postMessage({ progress: 0.4 * (last = f) })
      })
      cached = { tiff, raw, samples }
    }
    if (!cached) throw new Error('no file was given')
    let last = 0
    const res = develop(cached.samples, cached.tiff.ifds[0], cached.raw, { exposure, half }, (f) => {
      if (f - last > 0.05) self.postMessage({ progress: 0.4 + 0.6 * (last = f) })
    })
    self.postMessage(
      {
        result: {
          width: res.width,
          height: res.height,
          data: res.data.buffer,
          notes: res.notes,
          colour: res.colour,
          wb: res.wb,
          baseline: res.baseline,
          half: res.half,
          missing: cached.samples.missing
        }
      },
      [res.data.buffer]
    )
  } catch (err) {
    const message = String((err && err.message) || err)
    self.postMessage({ error: { code: (err && err.code) || 'dng-develop', message, ko: (err && err.ko) || message } })
  }
}
