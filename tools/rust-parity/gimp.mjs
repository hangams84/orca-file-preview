// Parity of GIMP / OpenRaster layer blending on the Rust core (rust/fpcore/src/blend.rs) with
// plugin/editor/renderers/gimp/composite.ts: every layer mode 0–63 with every composite mode, opacity,
// masks, offsets past the canvas, groups (isolated and pass-through). Registered by tools/rust-parity.mjs.

function rand(n, seed = 1) {
  const b = new Uint8ClampedArray(n)
  let x = seed >>> 0 || 1
  for (let i = 0; i < n; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    b[i] = x & 255
  }
  return b
}

export default ({ register, imp }) => {
  register('gimp', async () => {
    const C = await imp('plugin/editor/renderers/gimp/composite.ts')
    const cases = []
    const layer = (w, h, seed, o = {}) => {
      const px = rand(w * h * 4, seed)
      // some opaque and fully transparent pixels
      for (let i = 3; i < px.length; i += 4 * 5) px[i] = 255
      for (let i = 7; i < px.length; i += 4 * 9) px[i] = 0
      return { visible: true, opacity: 1, mode: 28, composite: 0, x: 0, y: 0, w, h, pixels: () => px, ...o }
    }
    const W = 23
    const H = 17
    for (let mode = 0; mode <= 63; mode++)
      for (let comp = 0; comp <= 4; comp++) {
        const nodes = [layer(19, 13, mode * 7 + comp, { mode, composite: comp, x: 3, y: 2, opacity: 0.8 }), layer(W, H, 999)]
        cases.push({ name: `mode ${mode} composite ${comp}`, bytes: 0, time: false, run: () => C.compositeNodes(W, H, nodes) })
      }
    // opaque backdrops, masks, offsets, odd opacities
    for (const mode of [0, 1, 2, 22, 23, 28, 29, 37, 39, 40, 54, 56, 58, 62, 63]) {
      const mask = rand(30 * 20, mode + 5)
      const m = new Uint8Array(mask.buffer)
      const nodes = [layer(30, 20, mode + 1, { mode, x: -7, y: 4, opacity: 0.37, mask: () => m }), layer(W, H, 5, { opacity: 1 })]
      cases.push({ name: `mode ${mode} masked, offset`, bytes: 0, time: false, run: () => C.compositeNodes(W, H, nodes) })
      const opaque = layer(W, H, 6)
      const op = opaque.pixels()
      for (let i = 3; i < op.length; i += 4) op[i] = 255
      cases.push({ name: `mode ${mode} on opaque`, bytes: 0, time: false, run: () => C.compositeNodes(W, H, [layer(W, H, mode + 50, { mode, opacity: 0.5 }), opaque]) })
    }
    cases.push({ name: 'layer outside the canvas', bytes: 0, time: false, run: () => C.compositeNodes(W, H, [layer(5, 5, 1, { x: 40, y: -20 }), layer(W, H, 2)]) })
    cases.push({ name: 'fractional opacity extremes', bytes: 0, time: false, run: () => C.compositeNodes(W, H, [layer(W, H, 3, { opacity: 1e-9 }), layer(W, H, 4, { opacity: 0.999999 })]) })
    const group = (mode, opacity, children, mask) => ({ visible: true, opacity, mode, composite: 0, x: 0, y: 0, w: W, h: H, children, mask })
    const gm = new Uint8Array(rand(W * H, 77).buffer)
    cases.push({ name: 'isolated group', bytes: 0, time: false, run: () => C.compositeNodes(W, H, [group(31, 0.7, [layer(W, H, 8, { mode: 30 }), layer(W, H, 9)]), layer(W, H, 10)]) })
    cases.push({ name: 'pass-through group, mask', bytes: 0, time: false, run: () => C.compositeNodes(W, H, [group(61, 0.6, [layer(W, H, 11, { mode: 44 })], () => gm), layer(W, H, 12)]) })
    // timing: a 3000×2000 document of five layers
    const BW = 3000
    const BH = 2000
    const doc = [layer(BW, BH, 21, { mode: 45, opacity: 0.9 }), layer(2000, 1500, 22, { mode: 37, x: 500, y: 300 }), layer(BW, BH, 23, { mode: 30 }), layer(BW, BH, 24, { mode: 28, opacity: 0.5 }), layer(BW, BH, 25)]
    cases.push({ name: `${BW}×${BH}, five layers (soft light, hue, multiply, normal)`, bytes: BW * BH * 4 * 5, run: () => C.compositeNodes(BW, BH, doc) })
    // one 2000×1500 layer over a backdrop, per mode (normal and the legacy clip-to-backdrop modes stay on TypeScript)
    for (const mode of [28, 3, 30, 23, 45, 37, 39]) {
      const nodes = [layer(2000, 1500, 40 + mode, { mode, opacity: 0.8 }), layer(2000, 1500, 41)]
      cases.push({ name: `2000×1500, mode ${mode} over normal`, bytes: 2000 * 1500 * 4 * 2, run: () => C.compositeNodes(2000, 1500, nodes) })
    }
    return cases
  })
}
