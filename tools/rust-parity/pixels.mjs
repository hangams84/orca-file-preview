// Parity of the pixel and point kernels (rust/fpcore/src/bc.rs, rosview.rs, rosmsg.rs) with their TypeScript
// code: BCn textures, the ROS viewer's raw images, occupancy grids and point clouds, the Large File
// extension's ROS overview (downscale, PNG scanlines, point subsampling). Registered by tools/rust-parity.mjs.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Deterministic bytes (xorshift32). */
function rand(n, seed = 1) {
  const b = new Uint8Array(n)
  let x = seed >>> 0 || 1
  for (let i = 0; i < n; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    b[i] = x & 255
  }
  return b
}

// the viewer code builds ImageData; Node has none
if (typeof globalThis.ImageData === 'undefined') {
  globalThis.ImageData = class ImageData {
    constructor(a, b, c) {
      if (typeof a === 'number') {
        this.width = a
        this.height = b
        this.data = new Uint8ClampedArray(a * b * 4)
      } else {
        if (a.length !== b * (c ?? a.length / 4 / b) * 4) throw new RangeError('ImageData: bad size')
        this.data = a
        this.width = b
        this.height = c ?? a.length / 4 / b
      }
    }
  }
}

export default ({ register, imp, ROOT }) => {
  register('bc', async () => {
    const bc = await imp('plugin/editor/renderers/raster/bc.ts')
    const dds = await imp('plugin/editor/renderers/raster/dds.ts')
    const cases = []
    const formats = ['bc1', 'bc2', 'bc3', 'bc4', 'bc4s', 'bc5', 'bc5s', 'bc6h', 'bc6hs', 'bc7']
    // random blocks hit every mode (BC7 and BC6H reserved modes included), odd sizes, truncation
    formats.forEach((f, i) => {
      for (const [w, h] of [
        [4, 4],
        [64, 64],
        [61, 37],
        [1, 1],
        [0, 5],
        [130, 2]
      ]) {
        const blocks = rand(Math.max(1, Math.ceil(w / 4)) * Math.max(1, Math.ceil(h / 4)) * bc.BLOCK_BYTES[f] + 7, 100 + i * 13 + w)
        cases.push({ name: `${f} ${w}×${h} random`, bytes: blocks.length, time: false, run: () => bc.decodeSurface(f, blocks, 7, w, h) })
        cases.push({ name: `${f} ${w}×${h} truncated`, bytes: 0, time: false, run: () => bc.decodeSurface(f, blocks.subarray(0, blocks.length >> 1), 7, w, h) })
      }
      cases.push({ name: `${f} offset past the end`, bytes: 0, time: false, run: () => bc.decodeSurface(f, rand(64, 3), 100, 8, 8) })
    })
    // every BC7 mode and BC6H mode byte explicitly
    for (let m = 0; m < 256; m++) {
      const blocks = rand(16 * 64, 7000 + m)
      for (let k = 0; k < 64; k++) blocks[k * 16] = m
      cases.push({ name: `bc7 first byte ${m}`, bytes: 0, time: false, run: () => bc.decodeSurface('bc7', blocks, 0, 32, 32) })
      if (m < 32) {
        cases.push({ name: `bc6h mode bits ${m}`, bytes: 0, time: false, run: () => bc.decodeSurface('bc6h', blocks, 0, 32, 32) })
        cases.push({ name: `bc6hs mode bits ${m}`, bytes: 0, time: false, run: () => bc.decodeSurface('bc6hs', blocks, 0, 32, 32) })
      }
    }
    // the sample DDS files, every surface
    for (const f of readdirSync(join(ROOT, 'samples')).filter((f) => f.endsWith('.dds'))) {
      const b = new Uint8Array(readFileSync(join(ROOT, 'samples', f)))
      let info
      try {
        info = dds.parseDds(b)
      } catch {
        continue
      }
      info.surfaces.forEach((s, k) => cases.push({ name: `samples/${f} surface ${k}`, bytes: 0, time: false, run: () => dds.decodeDdsSurface(b, info, s) }))
    }
    // timing: realistic texture sizes
    for (const [f, n] of [
      ['bc7', 2048],
      ['bc1', 2048],
      ['bc3', 2048],
      ['bc5', 2048],
      ['bc6h', 1024]
    ]) {
      const blocks = rand((n / 4) * (n / 4) * bc.BLOCK_BYTES[f], 99)
      cases.push({ name: `${f} ${n}×${n}`, bytes: n * n * 4, run: () => bc.decodeSurface(f, blocks, 0, n, n) })
    }
    return cases
  })

  register('rosview', async () => {
    const img = await imp('plugin/editor/renderers/ros/view/image.ts')
    const cloud = await imp('plugin/editor/renderers/ros/view/cloud.ts')
    const tr = (_ko, en) => en
    const cases = []
    const raw = (enc, w, h, bpp, opts = {}) => {
      const step = opts.step ?? w * bpp + (opts.pad ?? 0)
      const data = opts.data ?? rand(step * h + (opts.extra ?? 0), opts.seed ?? w * 31 + h)
      return { width: w, height: h, encoding: enc, is_bigendian: opts.big ? 1 : 0, step: opts.noStep ? 0 : step, data }
    }
    const bpps = { rgb8: 3, bgr8: 3, '8UC3': 3, rgba8: 4, bgra8: 4, '8UC4': 4, mono8: 1, '8UC1': 1, mono16: 2, '16UC1': 2, '16SC1': 2, '32FC1': 4, '32SC1': 4, '64FC1': 8, yuv422: 2, uyvy: 2, yuv422_yuy2: 2, yuyv: 2 }
    for (const p of ['rggb', 'bggr', 'gbrg', 'grbg']) {
      bpps[`bayer_${p}8`] = 1
      bpps[`bayer_${p}16`] = 2
    }
    for (const [enc, bpp] of Object.entries(bpps)) {
      for (const [w, h] of [
        [16, 9],
        [33, 17],
        [1, 1],
        [3, 2]
      ]) {
        cases.push({ name: `${enc} ${w}×${h}`, bytes: 0, time: false, run: () => img.rawImage(raw(enc, w, h, bpp), tr) })
        cases.push({ name: `${enc} ${w}×${h} padded big-endian`, bytes: 0, time: false, run: () => img.rawImage(raw(enc, w, h, bpp, { pad: 5, big: true }), tr) })
        cases.push({ name: `${enc} ${w}×${h} no step`, bytes: 0, time: false, run: () => img.rawImage(raw(enc, w, h, bpp, { noStep: true }), tr) })
      }
      cases.push({ name: `${enc} short data`, bytes: 0, time: false, run: () => img.rawImage({ ...raw(enc, 8, 8, bpp), data: rand(10, 1) }, tr) })
    }
    // scalar images with zeros, NaN, infinities and values beyond float32
    const special = (bytes, put, n) => {
      const d = new Uint8Array(n * bytes)
      const dv = new DataView(d.buffer)
      for (let i = 0; i < n; i++) put(dv, i * bytes, i)
      return d
    }
    const odd = [0, NaN, Infinity, -Infinity, 1e300, -1e300, 0.5, -0, 3.4e38, 1e-45]
    cases.push({ name: '32FC1 specials', bytes: 0, time: false, run: () => img.rawImage(raw('32FC1', 8, 4, 4, { data: special(4, (dv, o, i) => dv.setFloat32(o, odd[i % odd.length] * (i + 1), true), 32) }), tr) })
    cases.push({ name: '64FC1 specials', bytes: 0, time: false, run: () => img.rawImage(raw('64FC1', 8, 4, 8, { data: special(8, (dv, o, i) => dv.setFloat64(o, odd[i % odd.length] * (i + 1), true), 32) }), tr) })
    cases.push({ name: '64FC1 extremes', bytes: 0, time: false, run: () => img.rawImage(raw('64FC1', 4, 1, 8, { data: special(8, (dv, o, i) => dv.setFloat64(o, [-1.7e308, 1.7e308, 1e38, 2][i], true), 4) }), tr) })
    cases.push({ name: '32FC1 all NaN', bytes: 0, time: false, run: () => img.rawImage(raw('32FC1', 4, 4, 4, { data: special(4, (dv, o) => dv.setFloat32(o, NaN, true), 16) }), tr) })
    cases.push({ name: '16UC1 constant', bytes: 0, time: false, run: () => img.rawImage(raw('16UC1', 4, 4, 2, { data: special(2, (dv, o) => dv.setUint16(o, 1000, true), 16) }), tr) })
    cases.push({ name: 'yuyv odd width, exact data', bytes: 0, time: false, run: () => img.rawImage(raw('yuyv', 3, 2, 2, { step: 6, data: rand(12, 5) }), tr) })
    cases.push({ name: 'unsupported encoding', bytes: 0, time: false, run: () => img.rawImage(raw('nv12', 4, 4, 1), tr) })
    // occupancy grids
    const grid = (w, h, seed) => ({ info: { width: w, height: h, resolution: 0.05 }, data: new Int8Array(rand(w * h, seed).buffer) })
    for (const [w, h] of [
      [7, 5],
      [256, 1]
    ])
      cases.push({ name: `occupancy ${w}×${h}`, bytes: 0, time: false, run: () => img.occupancy(grid(w, h, w + h)) })
    // timing: a camera frame of each kind
    const W = 1920
    const H = 1080
    for (const [enc, bpp] of [
      ['bayer_rggb8', 1],
      ['bayer_grbg16', 2],
      ['yuv422', 2],
      ['rgb8', 3],
      ['bgra8', 4],
      ['mono8', 1],
      ['16UC1', 2],
      ['32FC1', 4],
      ['mono16', 2]
    ]) {
      const m = raw(enc, W, H, bpp, { seed: 77 })
      cases.push({ name: `${enc} ${W}×${H}`, bytes: m.data.length, run: () => img.rawImage(m, tr) })
    }
    const g = grid(4000, 4000, 5)
    cases.push({ name: 'occupancy 4000×4000', bytes: 16e6, run: () => img.occupancy(g) })

    // point clouds
    const pc = (n, fields, step, opts = {}) => {
      const data = opts.data ?? new Uint8Array(n * step)
      const dv = new DataView(data.buffer)
      const little = !opts.big
      if (!opts.data)
        for (let i = 0; i < n; i++) {
          const o = i * step
          for (const f of fields) {
            const v = f.gen(i)
            if (f.datatype === 7) dv.setFloat32(o + f.offset, v, little)
            else if (f.datatype === 8) dv.setFloat64(o + f.offset, v, little)
            else if (f.datatype === 2) dv.setUint8(o + f.offset, v)
            else if (f.datatype === 4) dv.setUint16(o + f.offset, v, little)
            else if (f.datatype === 1) dv.setInt8(o + f.offset, v)
            else if (f.datatype === 3) dv.setInt16(o + f.offset, v, little)
            else if (f.datatype === 5) dv.setInt32(o + f.offset, v, little)
            else if (f.datatype === 6) dv.setUint32(o + f.offset, v, little)
          }
        }
      const width = opts.width ?? n
      return { width, height: opts.height ?? n / width, point_step: step, row_step: opts.row ?? width * step, is_bigendian: opts.big ? 1 : 0, fields, data }
    }
    const xyz = (t = 7, s = 1) => [
      { name: 'x', offset: 0, datatype: t, count: 1, gen: (i) => Math.sin(i) * 10 * s },
      { name: 'y', offset: t === 8 ? 8 : 4, datatype: t, count: 1, gen: (i) => Math.cos(i * 0.7) * 5 * s },
      { name: 'z', offset: t === 8 ? 16 : 8, datatype: t, count: 1, gen: (i) => ((i % 97) - 40) * 0.1 * s }
    ]
    const withNaN = (f) => ({ ...f, gen: (i) => (i % 13 === 0 ? NaN : f.gen(i)) })
    const rgbF = { name: 'rgb', offset: 12, datatype: 7, count: 1, gen: (i) => i * 1.1 }
    const rgbU = { name: 'rgba', offset: 12, datatype: 6, count: 1, gen: (i) => (i * 2654435761) >>> 0 }
    const intF = (off, t = 7) => ({ name: 'intensity', offset: off, datatype: t, count: 1, gen: (i) => (i * 7) % 255 })
    const clouds = {
      'xyz float32': pc(1000, xyz(), 16),
      'xyz float64': pc(1000, xyz(8, 1e3), 24),
      'xyz int16': pc(1000, xyz(3, 100).map((f, k) => ({ ...f, offset: k * 2, gen: (i) => Math.round(f.gen(i)) })), 6),
      'xyz + rgb (float)': pc(1000, [...xyz(), rgbF], 16),
      'xyz + rgba (uint32) big-endian': pc(1000, [...xyz(), rgbU], 16, { big: true }),
      'xyz + intensity': pc(1000, [...xyz(), intF(12)], 16),
      'xyz + i (uint8)': pc(1000, [...xyz(), { name: 'i', offset: 12, datatype: 2, count: 1, gen: (i) => i & 255 }], 13),
      'NaN points': pc(1000, [withNaN(xyz()[0]), ...xyz().slice(1), intF(12)], 16),
      'organized 40×25 with padded rows': pc(1000, xyz(), 16, { width: 40, height: 25, row: 40 * 16 }),
      'short data': pc(1000, xyz(), 16, { data: rand(1000 * 16 - 100, 3).fill(0, 0, 4000) }),
      'NaN intensity (TypeScript)': pc(100, [...xyz(), { ...intF(12), gen: (i) => (i === 50 ? NaN : i) }], 16),
      'field past the point (TypeScript)': pc(100, [...xyz(), intF(14)], 16, { data: new Uint8Array(1600) }),
      'empty': pc(0, xyz(), 16, { width: 0, height: 1 })
    }
    for (const [name, m] of Object.entries(clouds)) cases.push({ name: `cloud ${name}`, bytes: 0, time: false, run: () => cloud.readCloud(m) })
    // timing: a 1M-point lidar sweep (subsampled to 300,000)
    const big = pc(1_000_000, [...xyz(), intF(12)], 16)
    cases.push({ name: 'cloud 1M points, intensity', bytes: big.data.length, run: () => cloud.readCloud(big) })
    const bigRgb = pc(1_000_000, [...xyz(), rgbF], 16)
    cases.push({ name: 'cloud 1M points, rgb', bytes: bigRgb.data.length, run: () => cloud.readCloud(bigRgb) })
    const small = pc(250_000, xyz(), 16)
    cases.push({ name: 'cloud 250k points, z colour', bytes: small.data.length, run: () => cloud.readCloud(small) })
    return cases
  })

  register('rosmsg', async () => {
    const M = await imp('largefile-plugin/worker/lib/ros/msgs.ts')
    const cases = []
    const header = { seq: 1, sec: 2, nsec: 3, frameId: 'cam' }
    const image = (encoding, w, h, bpp, opts = {}) => {
      const step = w * bpp + (opts.pad ?? 0)
      let data = rand(step * h, opts.seed ?? w + h)
      if (opts.float) {
        const dv = new DataView(data.buffer)
        const odd = [NaN, Infinity, 0, -1.5, 3.25]
        for (let i = 0; i + 4 <= data.length; i += 4) if ((i >> 2) % 11 === 0) dv.setFloat32(i, odd[(i >> 2) % 5], !opts.big)
          else dv.setFloat32(i, ((i >> 2) % 1000) * 0.01, !opts.big)
      }
      if (opts.cut) data = data.subarray(0, data.length - opts.cut)
      return { header, height: h, width: w, encoding, isBigendian: opts.big ? 1 : 0, step, data }
    }
    const fmts = { mono8: 1, '8UC1': 1, rgb8: 3, bgr8: 3, '8UC3': 3, rgba8: 4, bgra8: 4, '8UC4': 4, mono16: 2, '16UC1': 2, '16SC1': 2, '32FC1': 4 }
    for (const [enc, bpp] of Object.entries(fmts)) {
      const float = enc === '32FC1'
      for (const [w, h, f] of [
        [16, 16, 2],
        [37, 23, 3],
        [5, 3, 4],
        [2, 2, 8]
      ]) {
        cases.push({ name: `downscale ${enc} ${w}×${h} /${f}`, bytes: 0, time: false, run: () => M.downscaleImage(image(enc, w, h, bpp, { float }), f) })
        cases.push({ name: `downscale ${enc} ${w}×${h} /${f} padded big-endian, cut`, bytes: 0, time: false, run: () => M.downscaleImage(image(enc, w, h, bpp, { float, pad: 3, big: true, cut: 9 }), f) })
        cases.push({ name: `png ${enc} ${w}×${h}`, bytes: 0, time: false, run: () => M.imageToPng(image(enc, w, h, bpp, { pad: 2, big: f === 3 })) })
        cases.push({ name: `png ${enc} ${w}×${h} cut`, bytes: 0, time: false, run: () => M.imageToPng(image(enc, w, h, bpp, { cut: w * bpp + 1 })) })
      }
    }
    const cloud = (w, h, ps, rowPad = 0, cut = 0) => {
      const rowStep = w * ps + rowPad
      return { header, height: h, width: w, fields: [{ name: 'x', offset: 0, datatype: 7, count: 1 }], isBigendian: false, pointStep: ps, rowStep, data: rand(rowStep * h - cut, w * h + ps), isDense: true }
    }
    for (const [w, h, ps, k, pad, cut] of [
      [100, 1, 16, 2, 0, 0],
      [101, 1, 16, 3, 0, 0],
      [40, 25, 32, 7, 8, 0],
      [40, 25, 32, 7, 8, 500],
      [10, 1, 0, 2, 0, 0]
    ])
      cases.push({ name: `subsample ${w}×${h} step ${ps} k ${k}${cut ? ' cut' : ''}`, bytes: 0, time: false, run: () => M.subsampleCloud(cloud(w, h, ps, pad, cut), k) })
    // timing
    for (const [enc, bpp, f] of [
      ['rgb8', 3, 2],
      ['bgr8', 3, 4],
      ['16UC1', 2, 2],
      ['32FC1', 4, 2],
      ['mono8', 1, 3]
    ]) {
      const m = image(enc, 1920, 1080, bpp, { float: enc === '32FC1', seed: 9 })
      cases.push({ name: `downscale ${enc} 1920×1080 /${f}`, bytes: m.data.length, run: () => M.downscaleImage(m, f) })
    }
    for (const [enc, bpp] of [
      ['bgr8', 3],
      ['mono8', 1]
    ]) {
      const m = image(enc, 960, 540, bpp, { seed: 4 })
      cases.push({ name: `png ${enc} 960×540 (with zlib)`, bytes: m.data.length, run: () => M.imageToPng(m, 1) })
    }
    const c1 = cloud(1_000_000, 1, 16)
    cases.push({ name: 'subsample 1M points (16 B) /4', bytes: c1.data.length, run: () => M.subsampleCloud(c1, 4) })
    const c2 = cloud(1_000_000, 1, 48)
    cases.push({ name: 'subsample 1M points (48 B) /2', bytes: c2.data.length, run: () => M.subsampleCloud(c2, 2) })
    return cases
  })
}
