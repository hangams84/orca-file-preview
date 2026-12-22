/** Picture panel: sensor_msgs/Image (rgb8, bgr8, rgba8, bgra8, mono8, mono16, 8UC1/3/4, 16UC1, 32FC1 depth
 *  with a colour map, Bayer patterns, YUV 4:2:2), sensor_msgs/CompressedImage (JPEG, PNG, WebP through
 *  the browser's decoder), nav_msgs/OccupancyGrid (a map image), foxglove RawImage / CompressedImage, and
 *  compressed video (foxglove CompressedVideo: H.264/H.265/VP9/AV1 through WebCodecs when the browser has
 *  it). Played back, a sequence of pictures is the video view. */
import { core } from '../../../core/fpcore.ts'
import type { Msg } from '../deserialize.ts'
import { isRaw } from '../decode.ts'
import type { Topic, Tr } from '../model.ts'
import { el, fmtNum, Follower } from './common.ts'
import type { PanelEnv, PanelImpl } from './panels.ts'

export const IMAGE_KEYS = new Set([
  'sensor_msgs/Image',
  'sensor_msgs/CompressedImage',
  'nav_msgs/OccupancyGrid',
  'foxglove_msgs/CompressedVideo',
  'foxglove.CompressedVideo',
  'foxglove.CompressedImage',
  'foxglove.RawImage',
  'foxglove_msgs/CompressedImage',
  'foxglove_msgs/RawImage'
])

const isVideo = (key: string) => /CompressedVideo$/.test(key)

/** Turbo-like colour map (polynomial fit), t in 0…1 → [r, g, b]. */
export function turbo(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t))
  const r = 34.61 + x * (1172.33 - x * (10793.56 - x * (33300.12 - x * (38394.49 - x * 14825.05))))
  const g = 23.31 + x * (557.33 + x * (1225.33 - x * (3574.96 - x * (1073.77 + x * 707.56))))
  const b = 27.2 + x * (3211.1 - x * (15327.97 - x * (27814 - x * (22569.18 - x * 6838.66))))
  return [Math.max(0, Math.min(255, r)), Math.max(0, Math.min(255, g)), Math.max(0, Math.min(255, b))]
}

export interface Picture {
  image: ImageData | ImageBitmap | VideoFrame
  w: number
  h: number
  label: string
  /** Draw upside down (occupancy grids: row 0 is the map's bottom). */
  flip?: boolean
  smooth?: boolean
}

// Encoding ids of the Rust kernel (rust/fpcore/src/rosview.rs): [id, bytes per pixel, scalar unit or null]
const CORE_ENC: Record<string, [number, number, string | null]> = {
  rgb8: [1, 3, null],
  bgr8: [2, 3, null],
  '8uc3': [2, 3, null],
  rgba8: [3, 4, null],
  bgra8: [4, 4, null],
  '8uc4': [4, 4, null],
  mono8: [5, 1, null],
  '8uc1': [5, 1, null],
  mono16: [6, 2, ''],
  '16uc1': [7, 2, ' mm'],
  '16sc1': [8, 2, ''],
  '32fc1': [9, 4, ' m'],
  '32sc1': [10, 4, ''],
  '64fc1': [11, 8, ''],
  yuv422: [12, 2, null],
  uyvy: [12, 2, null],
  yuv422_yuy2: [13, 2, null],
  yuyv: [13, 2, null]
}
;['rggb', 'bggr', 'gbrg', 'grbg'].forEach((p, i) => {
  CORE_ENC[`bayer_${p}8`] = [14 + i, 1, null]
  CORE_ENC[`bayer_${p}16`] = [18 + i, 2, null]
})

/** `rawImage` through the Rust kernel (fpcore.wasm) when it is loaded; null: use the TypeScript code.
 *  The size check (`need`) runs first, so a short image fails with the same message either way. */
function rawViaCore(data: Uint8Array, enc: string, w: number, h: number, big: boolean, need: (bpp: number) => number): { px: Uint8ClampedArray<ArrayBuffer>; lo: number; hi: number; unit: string | null } | null {
  const c = core()
  const e = Object.hasOwn(CORE_ENC, enc) ? CORE_ENC[enc] : undefined
  if (!c || !e || !Number.isInteger(w) || !Number.isInteger(h)) return null
  const s = need(e[1])
  if (!Number.isInteger(s) || s < 0 || s > 0xffffffff) return null
  try {
    const r = c.rosImage(data, e[0], w, h, s, big)
    return { px: new Uint8ClampedArray(r.px.buffer as ArrayBuffer, r.px.byteOffset, r.px.byteLength), lo: r.lo, hi: r.hi, unit: e[2] }
  } catch {
    return null // a WebAssembly failure (memory): the TypeScript code takes over
  }
}

/** Converts a raw image message (sensor_msgs/Image or foxglove RawImage) into RGBA pixels. */
export function rawImage(m: Msg, tr: Tr): Picture {
  const w = Number(m.width)
  const h = Number(m.height)
  const enc = String(m.encoding ?? '').toLowerCase()
  const data = m.data as Uint8Array
  if (!(data instanceof Uint8Array)) throw new Error('image data missing')
  if (!(w > 0 && h > 0) || w * h > 64e6) throw new Error(`invalid image size ${w}×${h}`)
  const big = Number(m.is_bigendian) === 1
  const step = Number(m.step) || 0
  const need = (bpp: number) => {
    const s = step || w * bpp
    if (s * (h - 1) + w * bpp > data.length) throw new Error(tr(`이미지 데이터가 짧습니다 (${data.length} B)`, `image data too short (${data.length} B)`))
    return s
  }
  let label = `${w}×${h} ${enc}`
  const fast = rawViaCore(data, enc, w, h, big, need)
  if (fast) {
    if (fast.unit !== null) label += ` · ${fmtNum(fast.lo)}–${fmtNum(fast.hi)}${fast.unit}`
    return { image: new ImageData(fast.px, w, h), w, h, label, smooth: false }
  }
  const out = new ImageData(w, h)
  const px = out.data
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const rgb = (order: [number, number, number], bpp: number, alpha: number) => {
    const s = need(bpp)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * s + x * bpp
        const o = (y * w + x) * 4
        px[o] = data[i + order[0]]
        px[o + 1] = data[i + order[1]]
        px[o + 2] = data[i + order[2]]
        px[o + 3] = alpha >= 0 ? data[i + alpha] : 255
      }
  }
  const scalar = (bpp: number, get: (i: number) => number, depth: boolean, unit: string) => {
    const s = need(bpp)
    const vals = new Float32Array(w * h)
    let lo = Infinity
    let hi = -Infinity
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = get(y * s + x * bpp)
        vals[y * w + x] = v
        if (Number.isFinite(v) && (!depth || v > 0)) {
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
      }
    if (!Number.isFinite(lo)) {
      lo = 0
      hi = 1
    }
    const span = hi - lo || 1
    for (let k = 0; k < vals.length; k++) {
      const v = vals[k]
      const o = k * 4
      if (!Number.isFinite(v) || (depth && v <= 0)) {
        px[o] = px[o + 1] = px[o + 2] = 0
        px[o + 3] = depth ? 0 : 255
        continue
      }
      const f = (v - lo) / span
      if (depth) {
        const [r, g, b] = turbo(1 - f)
        px[o] = r
        px[o + 1] = g
        px[o + 2] = b
      } else px[o] = px[o + 1] = px[o + 2] = Math.round(f * 255)
      px[o + 3] = 255
    }
    label += ` · ${fmtNum(lo)}–${fmtNum(hi)}${unit}`
  }
  switch (enc) {
    case 'rgb8':
      rgb([0, 1, 2], 3, -1)
      break
    case 'bgr8':
    case '8uc3':
      rgb([2, 1, 0], 3, -1)
      break
    case 'rgba8':
      rgb([0, 1, 2], 4, 3)
      break
    case 'bgra8':
    case '8uc4':
      rgb([2, 1, 0], 4, 3)
      break
    case 'mono8':
    case '8uc1': {
      const s = need(1)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const v = data[y * s + x]
          const o = (y * w + x) * 4
          px[o] = px[o + 1] = px[o + 2] = v
          px[o + 3] = 255
        }
      break
    }
    case 'mono16':
      scalar(2, (i) => dv.getUint16(i, !big), false, '')
      break
    case '16uc1':
      scalar(2, (i) => dv.getUint16(i, !big), true, ' mm')
      break
    case '16sc1':
      scalar(2, (i) => dv.getInt16(i, !big), false, '')
      break
    case '32fc1':
      scalar(4, (i) => dv.getFloat32(i, !big), true, ' m')
      break
    case '32sc1':
      scalar(4, (i) => dv.getInt32(i, !big), false, '')
      break
    case '64fc1':
      scalar(8, (i) => dv.getFloat64(i, !big), false, '')
      break
    case 'yuv422':
    case 'uyvy':
    case 'yuv422_yuy2':
    case 'yuyv': {
      const s = need(2)
      const yuy2 = enc === 'yuv422_yuy2' || enc === 'yuyv'
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x += 2) {
          const i = y * s + x * 2
          const [u, y0, v, y1] = yuy2 ? [data[i + 1], data[i], data[i + 3], data[i + 2]] : [data[i], data[i + 1], data[i + 2], data[i + 3]]
          for (const [k, yy] of [
            [0, y0],
            [1, y1]
          ]) {
            if (x + k >= w) continue
            const o = (y * w + x + k) * 4
            const c = yy - 16
            px[o] = 1.164 * c + 1.596 * (v - 128)
            px[o + 1] = 1.164 * c - 0.392 * (u - 128) - 0.813 * (v - 128)
            px[o + 2] = 1.164 * c + 2.017 * (u - 128)
            px[o + 3] = 255
          }
        }
      break
    }
    default: {
      const bayer = /^bayer_(rggb|bggr|gbrg|grbg)(8|16)$/.exec(enc)
      if (!bayer) throw new Error(tr(`지원하지 않는 이미지 인코딩: ${enc}`, `unsupported image encoding: ${enc}`))
      const b16 = bayer[2] === '16'
      const s = need(b16 ? 2 : 1)
      const at = (x: number, y: number) => (b16 ? dv.getUint16(y * s + x * 2, !big) >> 8 : data[y * s + x])
      const pat = bayer[1]
      // colour of the sample at (x, y) within the 2×2 pattern: 0 r, 1 g, 2 b
      const ch = (x: number, y: number) => 'rgb'.indexOf(pat[(y & 1) * 2 + (x & 1)])
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          // nearest-neighbour demosaic over the 2×2 cell
          const bx = x & ~1
          const by = y & ~1
          const acc = [0, 0, 0]
          const cnt = [0, 0, 0]
          for (let dy = 0; dy < 2; dy++)
            for (let dx = 0; dx < 2; dx++) {
              if (bx + dx >= w || by + dy >= h) continue
              const c = ch(bx + dx, by + dy)
              acc[c] += at(bx + dx, by + dy)
              cnt[c]++
            }
          const o = (y * w + x) * 4
          px[o] = acc[0] / (cnt[0] || 1)
          px[o + 1] = acc[1] / (cnt[1] || 1)
          px[o + 2] = acc[2] / (cnt[2] || 1)
          px[o + 3] = 255
        }
    }
  }
  return { image: out, w, h, label, smooth: false }
}

/** nav_msgs/OccupancyGrid → grey map (free white, occupied black, unknown mid grey). */
export function occupancy(m: Msg): Picture {
  const info = m.info as Msg
  const w = Number(info?.width)
  const h = Number(info?.height)
  const data = m.data as ArrayLike<number>
  if (!(w > 0 && h > 0) || !data || data.length < w * h) throw new Error('occupancy grid data does not match its size')
  const c = core()
  if (c && data instanceof Int8Array && Number.isInteger(w) && Number.isInteger(h)) {
    try {
      const px = c.rosOccupancy(new Uint8Array(data.buffer, data.byteOffset, w * h), w * h)
      return { image: new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer, px.byteOffset, px.byteLength), w, h), w, h, label: `${w}×${h} · ${fmtNum(Number(info.resolution))} m/cell`, flip: true, smooth: false }
    } catch {
      // a WebAssembly failure: the TypeScript code below
    }
  }
  const out = new ImageData(w, h)
  const px = out.data
  for (let k = 0; k < w * h; k++) {
    const v = data[k]
    const g = v < 0 || v > 100 ? 160 : Math.round(255 - (v / 100) * 255)
    px[k * 4] = px[k * 4 + 1] = g
    px[k * 4 + 2] = v < 0 || v > 100 ? 175 : g
    px[k * 4 + 3] = 255
  }
  return { image: out, w, h, label: `${w}×${h} · ${fmtNum(Number(info.resolution))} m/cell`, flip: true, smooth: false }
}

const mimeOf = (b: Uint8Array, fmt: string) => {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp'
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif'
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp'
  return /png/i.test(fmt) ? 'image/png' : 'image/jpeg'
}

/** sensor_msgs/CompressedImage and foxglove CompressedImage through the browser's decoder. */
export async function compressedImage(m: Msg, tr: Tr): Promise<Picture> {
  let data = m.data as Uint8Array
  const fmt = String(m.format ?? '')
  if (!(data instanceof Uint8Array) || !data.length) throw new Error(tr('압축 이미지 데이터가 없습니다', 'no compressed image data'))
  // compressedDepth: a 12-byte header (format, depth quantization) before the PNG
  if (/compressedDepth/i.test(fmt) && data[0] !== 0x89 && data[12] === 0x89) data = data.subarray(12)
  const blob = new Blob([data.slice().buffer as ArrayBuffer], { type: mimeOf(data, fmt) })
  const bmp = await createImageBitmap(blob)
  return { image: bmp, w: bmp.width, h: bmp.height, label: `${bmp.width}×${bmp.height} ${fmt || mimeOf(data, fmt).slice(6)} · ${(data.length / 1024).toFixed(1)} KB`, smooth: true }
}

// ---- video (WebCodecs) ---------------------------------------------------------------------------

/** NAL unit types in Annex-B H.264 / H.265 data. */
function nalTypes(b: Uint8Array, hevc: boolean): number[] {
  const out: number[] = []
  for (let i = 0; i + 3 < b.length; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) {
      out.push(hevc ? (b[i + 3] >> 1) & 0x3f : b[i + 3] & 0x1f)
      i += 3
    }
  }
  return out
}

function isKey(data: Uint8Array, format: string): boolean {
  if (/h265|hevc/i.test(format)) return nalTypes(data, true).some((t) => t >= 16 && t <= 23)
  if (/h264|avc/i.test(format)) return nalTypes(data, false).some((t) => t === 5)
  if (/vp9/i.test(format)) return (data[0] & 0x30) === 0x00 || ((data[0] >> 2) & 1) === 0
  return true
}

/** The codec string WebCodecs needs, from the stream itself (H.264: profile and level from the SPS). */
function codecOf(data: Uint8Array, format: string): string | null {
  if (/h264|avc/i.test(format)) {
    for (let i = 0; i + 7 < data.length; i++)
      if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1 && (data[i + 3] & 0x1f) === 7) {
        const hx = (v: number) => v.toString(16).padStart(2, '0')
        return `avc1.${hx(data[i + 4])}${hx(data[i + 5])}${hx(data[i + 6])}`
      }
    return null
  }
  if (/h265|hevc/i.test(format)) return 'hev1.1.6.L93.B0'
  if (/vp9/i.test(format)) return 'vp09.00.10.08'
  if (/av1/i.test(format)) return 'av01.0.04M.08'
  return null
}

class VideoTrack {
  private decoder: VideoDecoder | null = null
  private at = -1 // last message index fed
  private frame: VideoFrame | null = null
  private codec = ''
  constructor(
    private readonly env: PanelEnv,
    private readonly topic: Topic
  ) {}
  /** Decodes up to message i (from the previous key frame when needed) and returns the last frame. */
  async show(i: number): Promise<Picture> {
    const { ctx } = this.env
    const tr = ctx.tr
    if (typeof VideoDecoder === 'undefined')
      throw new Error(tr('이 브라우저에는 WebCodecs(VideoDecoder)가 없어 압축 영상을 보여 줄 수 없습니다.', 'This browser has no WebCodecs (VideoDecoder): compressed video cannot be shown.'))
    const msgAt = async (k: number) => {
      const m = await ctx.decode(this.topic, k)
      return { data: m.data as Uint8Array, format: String(m.format ?? '') }
    }
    let from = this.at >= 0 && this.at < i && i - this.at <= 30 ? this.at + 1 : -1
    if (from < 0) {
      // back to the previous key frame (at most 600 messages)
      let k = i
      for (; k >= 0 && i - k < 600; k--) {
        const m = await msgAt(k)
        if (m.data instanceof Uint8Array && isKey(m.data, m.format)) break
      }
      if (k < 0 || i - k >= 600) throw new Error(tr('앞쪽에 키 프레임이 없어 이 영상 프레임을 풀 수 없습니다.', 'No key frame before this video frame: it cannot be decoded.'))
      const first = await msgAt(k)
      const codec = codecOf(first.data, first.format)
      if (!codec) throw new Error(tr(`지원하지 않는 영상 형식: ${first.format}`, `unsupported video format: ${first.format}`))
      if (!this.decoder || this.codec !== codec || this.decoder.state === 'closed') {
        this.decoder?.close()
        const support = await VideoDecoder.isConfigSupported({ codec, optimizeForLatency: true }).catch(() => ({ supported: false }))
        if (!support.supported) throw new Error(tr(`이 브라우저가 ${codec} 영상을 풀지 못합니다.`, `This browser cannot decode ${codec} video.`))
        this.decoder = new VideoDecoder({
          output: (f) => {
            this.frame?.close()
            this.frame = f
          },
          error: () => {}
        })
        this.codec = codec
      } else this.decoder.reset()
      this.decoder.configure({ codec, optimizeForLatency: true })
      from = k
    }
    const dec = this.decoder!
    for (let k = from; k <= i; k++) {
      const m = await msgAt(k)
      dec.decode(new EncodedVideoChunk({ type: k === from && from !== this.at + 1 ? 'key' : isKey(m.data, m.format) ? 'key' : 'delta', timestamp: k * 1000, data: m.data }))
    }
    await dec.flush()
    this.at = i
    const f = this.frame
    if (!f) throw new Error(tr('영상 프레임이 나오지 않았습니다.', 'The decoder produced no frame.'))
    return { image: f, w: f.displayWidth, h: f.displayHeight, label: `${f.displayWidth}×${f.displayHeight} ${this.codec}`, smooth: true }
  }
  dispose(): void {
    try {
      this.decoder?.close()
    } catch {
      // closed already
    }
    this.frame?.close()
  }
}

export function imagePanel(env: PanelEnv): PanelImpl {
  const { ctx, body, foot } = env
  const { tr } = ctx
  const canvas = el('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block'
  const meta = el('div', 'ros-img-meta')
  meta.hidden = true
  const empty = el('div', 'ros-empty', tr('이 시각 이전의 이미지가 없습니다', 'No image at or before this time'))
  body.append(canvas, meta, empty)
  let video: VideoTrack | null = isVideo(env.topic.key) ? new VideoTrack(env, env.topic) : null
  let lastBitmap: ImageBitmap | null = null
  const paint = (p: Picture, i: number) => {
    canvas.width = p.w
    canvas.height = p.h
    canvas.style.imageRendering = p.smooth ? 'auto' : 'pixelated'
    const g = canvas.getContext('2d')!
    if (p.image instanceof ImageData) {
      if (p.flip) {
        const tmp = new OffscreenCanvas(p.w, p.h)
        tmp.getContext('2d')!.putImageData(p.image, 0, 0)
        g.save()
        g.translate(0, p.h)
        g.scale(1, -1)
        g.drawImage(tmp, 0, 0)
        g.restore()
      } else g.putImageData(p.image, 0, 0)
    } else g.drawImage(p.image as CanvasImageSource, 0, 0)
    if (p.image instanceof ImageBitmap) {
      lastBitmap?.close()
      lastBitmap = p.image
    }
    meta.textContent = `${p.label} · #${i + 1}/${follower.topic.count}`
    meta.hidden = false
    empty.hidden = true
    body.dataset.index = String(i)
    foot.textContent = `${follower.topic.name} · ${follower.topic.type}`
  }
  const follower = new Follower(
    ctx,
    env.topic,
    async (m, i) => {
      if (!m) {
        empty.textContent = tr('이 시각 이전의 이미지가 없습니다', 'No image at or before this time')
        empty.hidden = false
        meta.hidden = true
        canvas.width = canvas.height = 0
        body.dataset.index = '-1'
        return
      }
      if (isRaw(m)) throw new Error(tr('메시지 정의가 없어 이미지를 풀 수 없습니다', 'no message definition: the image cannot be decoded'))
      const key = follower.topic.key
      let p: Picture
      if (key === 'nav_msgs/OccupancyGrid') p = occupancy(m)
      else if (isVideo(key)) p = await video!.show(i)
      else if (/CompressedImage$/.test(key)) p = await compressedImage(m, tr)
      else p = rawImage(m, tr)
      paint(p, i)
    },
    (e) => {
      empty.textContent = String((e as Error)?.message ?? e)
      empty.hidden = false
      meta.hidden = true
      body.dataset.index = 'error'
    }
  )
  return {
    update: (t) => follower.update(t),
    dispose: () => {
      video?.dispose()
      video = null
      lastBitmap?.close()
    }
  }
}
