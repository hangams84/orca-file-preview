// Synthetic Photoshop samples for the File Preview harness, written with ag-psd (MIT):
//   samples/sample.psd             RGB 8-bit: groups, a hidden layer, a text layer, a multiply layer, a clipping
//                                  mask, a layer mask, composite stored
//   samples/sample-no-composite.psd  the same layers, "Maximize Compatibility" off (white placeholder composite)
//   samples/sample-16bit.psd       RGB 16-bit with layers and composite
//   samples/sample-cmyk.psd        CMYK 8-bit with layers and composite
//   samples/sample-lab.psd         Lab 8-bit (written as RGB channel data, header mode patched to Lab)
//   samples/sample.psb             large document format (version 2) with layers
//   samples/broken.psd             a valid header followed by a truncated body
// No real names: creator metadata says "Demo".
//
//   node tools/adobe/make-psd-samples.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { writePsdUint8Array, initializeCanvas } = require('ag-psd')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = (name, bytes) => {
  writeFileSync(join(ROOT, 'samples', name), bytes)
  console.log(`${name.padEnd(26)} ${(bytes.byteLength / 1024).toFixed(1)} KB`)
}
// No canvas in Node: ag-psd only needs ImageData-like objects here.
initializeCanvas(
  () => {
    throw new Error('no canvas')
  },
  (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) })
)

// ---- tiny raster helpers (RGBA float layers, 0..1) ---------------------------------------------

function layerBuf(w, h) {
  return { w, h, d: new Float32Array(w * h * 4) }
}
function fill(buf, fn) {
  for (let y = 0; y < buf.h; y++)
    for (let x = 0; x < buf.w; x++) {
      const c = fn(x, y)
      if (!c) continue
      const i = (y * buf.w + x) * 4
      buf.d.set(c, i)
    }
  return buf
}
/** Anti-aliased disc/ellipse coverage. */
function ellipse(cx, cy, rx, ry, rgb, a = 1) {
  return (x, y) => {
    const dx = (x + 0.5 - cx) / rx
    const dy = (y + 0.5 - cy) / ry
    const r = Math.sqrt(dx * dx + dy * dy)
    const cov = Math.min(1, Math.max(0, (1 - r) * Math.min(rx, ry) + 0.5))
    return cov > 0 ? [...rgb, a * cov] : null
  }
}
const FONT = {
  D: ['1110', '1001', '1001', '1001', '1001', '1001', '1110'],
  E: ['1111', '1000', '1000', '1110', '1000', '1000', '1111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  O: ['0110', '1001', '1001', '1001', '1001', '1001', '0110'],
  2: ['0110', '1001', '0001', '0010', '0100', '1000', '1111'],
  0: ['0110', '1001', '1011', '1101', '1001', '1001', '0110'],
  6: ['0110', '1000', '1000', '1110', '1001', '1001', '0110'],
  ' ': ['00', '00', '00', '00', '00', '00', '00']
}
/** Block-letter text bitmap (scale px per cell); returns { w, h, on(x, y) }. */
function textMask(text, scale) {
  const cols = []
  for (const ch of text) {
    const g = FONT[ch]
    for (let c = 0; c < g[0].length; c++) cols.push(g.map((row) => row[c] === '1'))
    cols.push(Array(7).fill(false))
  }
  return { w: cols.length * scale, h: 7 * scale, on: (x, y) => cols[Math.floor(x / scale)]?.[Math.floor(y / scale)] ?? false }
}

// ---- compositing (for the stored composite) -----------------------------------------------------

function over(dst, src, ox, oy, opacity, mode = 'normal', clipTo = null) {
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++) {
      const X = x + ox
      const Y = y + oy
      if (X < 0 || Y < 0 || X >= dst.w || Y >= dst.h) continue
      const s = (y * src.w + x) * 4
      const d = (Y * dst.w + X) * 4
      let a = src.d[s + 3] * opacity
      if (clipTo) {
        const cx = X - clipTo.x
        const cy = Y - clipTo.y
        const ca = cx >= 0 && cy >= 0 && cx < clipTo.buf.w && cy < clipTo.buf.h ? clipTo.buf.d[(cy * clipTo.buf.w + cx) * 4 + 3] : 0
        a *= ca
      }
      if (a <= 0) continue
      for (let c = 0; c < 3; c++) {
        const cs = src.d[s + c]
        const cb = dst.d[d + c]
        const blended = mode === 'multiply' ? cs * cb : cs
        // backdrop alpha taken as 1 here (the samples have an opaque background)
        dst.d[d + c] = cb * (1 - a) + blended * a
      }
      dst.d[d + 3] = a + dst.d[d + 3] * (1 - a)
    }
}

// ---- encoders --------------------------------------------------------------------------------

function toPixels(buf, depth) {
  const n = buf.w * buf.h * 4
  if (depth === 16) {
    const d = new Uint16Array(n)
    for (let i = 0; i < n; i++) d[i] = Math.round(Math.min(1, Math.max(0, buf.d[i])) * 65535)
    return { width: buf.w, height: buf.h, data: d }
  }
  const d = new Uint8ClampedArray(n)
  for (let i = 0; i < n; i++) d[i] = Math.round(Math.min(1, Math.max(0, buf.d[i])) * 255)
  return { width: buf.w, height: buf.h, data: d }
}

/** A minimal ICC v2 profile carrying only a 'desc' tag (enough for the preview's profile name). */
function iccProfile(name) {
  const text = new TextEncoder().encode(name + '\0')
  const tagLen = 12 + text.length + 4 + 4 + 2 + 1 + 67
  const size = 128 + 4 + 12 + tagLen
  const b = new Uint8Array(size)
  const dv = new DataView(b.buffer)
  dv.setUint32(0, size)
  b.set(new TextEncoder().encode('none'), 4)
  dv.setUint32(8, 0x02100000)
  b.set(new TextEncoder().encode('mntrRGB XYZ '), 12)
  b.set(new TextEncoder().encode('acsp'), 36)
  dv.setUint32(128, 1)
  b.set(new TextEncoder().encode('desc'), 132)
  dv.setUint32(136, 144)
  dv.setUint32(140, tagLen)
  b.set(new TextEncoder().encode('desc'), 144)
  dv.setUint32(152, text.length)
  b.set(text, 156)
  return b
}

const XMP = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"
 xmp:CreatorTool="Demo Image Tool 1.0" xmp:CreateDate="2026-12-17T10:00:00+09:00" xmp:ModifyDate="2026-12-17T10:30:00+09:00">
<dc:format>application/vnd.adobe.photoshop</dc:format>
<dc:creator><rdf:Seq><rdf:li>Demo</rdf:li></rdf:Seq></dc:creator>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`

const resources = (merged) => ({
  resolutionInfo: { horizontalResolution: 144, horizontalResolutionUnit: 'PPI', widthUnit: 'Inches', verticalResolution: 144, verticalResolutionUnit: 'PPI', heightUnit: 'Inches' },
  versionInfo: { hasRealMergedData: merged, writerName: 'Demo Writer', readerName: 'Demo Reader', fileVersion: 1 },
  iccProfile: iccProfile('Demo sRGB'),
  xmpMetadata: XMP
})

// ---- the main document -----------------------------------------------------------------------------

function scene(W, H, depth = 8) {
  const bg = fill(layerBuf(W, H), (x, y) => {
    const t = y / H
    return [0.25 + 0.5 * t, 0.55 + 0.35 * t, 0.95, 1]
  })
  const sun = fill(layerBuf(120, 120), ellipse(60, 60, 55, 55, [1, 0.82, 0.15]))
  const sunAt = [Math.round(W * 0.68), Math.round(H * 0.08)]
  const hill = fill(layerBuf(W, Math.round(H * 0.45)), ellipse(W * 0.4, H * 0.45, W * 0.75, H * 0.4, [0.22, 0.62, 0.3]))
  const hillAt = [0, H - hill.h]
  const stripes = fill(layerBuf(W, hill.h), (x, y) => (Math.floor((x + y) / 14) % 2 === 0 ? [0.95, 0.95, 0.55, 0.55] : null))
  const shadow = fill(layerBuf(Math.round(W * 0.5), Math.round(H * 0.25)), () => [0.45, 0.35, 0.6, 1])
  const shadowAt = [Math.round(W * 0.08), Math.round(H * 0.18)]
  const hidden = fill(layerBuf(90, 90), () => [0.9, 0.1, 0.1, 1])
  const hiddenAt = [20, 20]
  const tm = textMask('DEMO 2026', Math.max(3, Math.round(W / 120)))
  const title = fill(layerBuf(tm.w, tm.h), (x, y) => (tm.on(x, y) ? [1, 1, 1, 1] : null))
  const titleAt = [Math.round((W - tm.w) / 2), Math.round(H * 0.5)]

  // composite: bottom to top (hidden layer skipped)
  const comp = layerBuf(W, H)
  over(comp, bg, 0, 0, 1)
  over(comp, shadow, ...shadowAt, 0.6, 'multiply')
  over(comp, sun, ...sunAt, 1)
  over(comp, hill, ...hillAt, 1)
  over(comp, stripes, ...hillAt, 1, 'normal', { buf: hill, x: hillAt[0], y: hillAt[1] })
  over(comp, title, ...titleAt, 1)

  const L = (name, buf, [left, top], extra = {}) => ({ name, left, top, imageData: toPixels(buf, depth), ...extra })
  const children = [
    L('Background', bg, [0, 0]),
    {
      name: 'Scenery',
      opened: true,
      children: [
        L('Shadow (multiply)', shadow, shadowAt, { blendMode: 'multiply', opacity: 0.6 }),
        L('Sun', sun, sunAt),
        L('Hill', hill, hillAt),
        L('Stripes (clipped)', stripes, hillAt, { clipping: true })
      ]
    },
    L('Hidden note', hidden, hiddenAt, { hidden: true }),
    L('Title', title, titleAt, {
      text: {
        text: 'DEMO 2026',
        transform: [1, 0, 0, 1, titleAt[0], titleAt[1] + tm.h],
        style: { font: { name: 'ArialMT' }, fontSize: tm.h, fillColor: { r: 255, g: 255, b: 255 } }
      }
    })
  ]
  return { comp, children }
}

const W = 480
const H = 320
{
  const { comp, children } = scene(W, H)
  out('sample.psd', writePsdUint8Array({ width: W, height: H, imageData: toPixels(comp, 8), children, imageResources: resources(true) }, { noBackground: true }))
  const white = fill(layerBuf(W, H), () => [1, 1, 1, 1])
  out('sample-no-composite.psd', writePsdUint8Array({ width: W, height: H, imageData: toPixels(white, 8), children, imageResources: resources(false) }, { noBackground: true }))
  const bytes = writePsdUint8Array({ width: W, height: H, imageData: toPixels(comp, 8), children, imageResources: resources(true) }, { noBackground: true })
  out('broken.psd', bytes.slice(0, Math.min(bytes.length, 3000)))
}
{
  const w = 240
  const h = 150
  const { comp, children } = scene(w, h, 16)
  out('sample-16bit.psd', writePsdUint8Array({ width: w, height: h, bitsPerChannel: 16, imageData: toPixels(comp, 16), children, imageResources: resources(true) }, { noBackground: true, compress: true }))
}
{
  const w = 320
  const h = 200
  const { comp, children } = scene(w, h)
  out('sample-cmyk.psd', writePsdUint8Array({ width: w, height: h, colorMode: 4, imageData: toPixels(comp, 8), children, imageResources: resources(true) }, { noBackground: true }))
}
{
  // Lab: channel data L (0..255 = 0..100), a and b (128 = 0); written as RGB, header mode patched to 9.
  const w = 256
  const h = 160
  const lab = fill(layerBuf(w, h), (x, y) => [0.35 + 0.6 * (1 - y / h), (128 + (x / w - 0.5) * 160) / 255, (128 + (y / h - 0.5) * 160) / 255, 1])
  const disc = fill(layerBuf(80, 80), ellipse(40, 40, 38, 38, [0.6, (128 + 70) / 255, (128 + 60) / 255]))
  const comp = layerBuf(w, h)
  over(comp, lab, 0, 0, 1)
  over(comp, disc, 150, 40, 1)
  const bytes = writePsdUint8Array(
    { width: w, height: h, imageData: toPixels(comp, 8), children: [{ name: 'Lab ramp', left: 0, top: 0, imageData: toPixels(lab, 8) }, { name: 'Red disc', left: 150, top: 40, imageData: toPixels(disc, 8) }], imageResources: { ...resources(true), iccProfile: undefined } },
    { noBackground: true }
  )
  bytes[24] = 0
  bytes[25] = 9
  out('sample-lab.psd', bytes)
}
{
  const w = 640
  const h = 400
  const { comp, children } = scene(w, h)
  out('sample.psb', writePsdUint8Array({ width: w, height: h, imageData: toPixels(comp, 8), children, imageResources: resources(true) }, { psb: true, noBackground: true }))
}
