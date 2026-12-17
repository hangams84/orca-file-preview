// DDS, HEIC and DNG previews in the browser harness (Orca-like CSP, mock host):
//  - DDS: mip, cube face and channel switching change the pixels; the cross layout; BC7 alpha; HDR display
//    modes; the information view; a damaged file gives a clear error
//  - DNG: the embedded preview and the raw development agree in colour; the raw view honours the crop,
//    exposure and Orientation (the arrow of the test picture points up); lossless JPEG tiles
//  - HEIC: decodes in Chromium through libheif (WebAssembly in a worker; WebKit may use its own decoder):
//    non-trivial pixels, rotation (irot) and alpha, the thumbnail, the second image and the depth map,
//    the grid image, EXIF in the information view
//  - every page: no page errors, no CSP violations
// Screenshots and results.json go to --out (default .orca/raster-interact).
//
//   node tools/harness/raster-interact.mjs [--out dir] [--engine webkit]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/raster-interact${engine === 'webkit' ? '-webkit' : ''}`)
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = engine === 'webkit' ? await (await import('playwright-core')).webkit.launch({ headless: true }) : await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })

async function open(file, theme = 'dark') {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' && !/Failed to load resource/.test(t)) errors.push(t)
    if (/Content Security Policy|Refused to/i.test(t)) errors.push(`CSP: ${t}`)
  })
  page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('/favicon.ico') && errors.push(`${r.status()} ${r.url()}`))
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=en${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 60000, polling: 100 })
  const state = await page.evaluate(() => document.body.dataset.state)
  return { page, errors, state }
}
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const finish = async (name, page, errors) => {
  const csp = await page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await page.close()
}
const pick = async (page, title, value) => {
  await page.selectOption(`.fp-toolbar select[title="${title}"]`, value)
  await page.waitForTimeout(150)
}
const info = (page) => page.evaluate(() => document.querySelector('.fp-toolbar .fp-info')?.textContent ?? '')

/** The picture shown (canvas or img): size, a hash, colour statistics and sampled points (fractions). */
function picture(page, points = []) {
  return page.evaluate((pts) => {
    const el = document.querySelector('.fp-img-box canvas, .fp-img-box img')
    if (!el) return { w: 0, h: 0, hash: 0, colours: 0, alphaMin: 255, greyShare: 0, at: pts.map(() => [-1, -1, -1, -1]), tag: 'none' }
    const w = el.width || el.naturalWidth
    const h = el.height || el.naturalHeight
    let d
    if (el instanceof HTMLCanvasElement) d = el.getContext('2d').getImageData(0, 0, w, h).data
    else {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d')
      g.drawImage(el, 0, 0)
      d = g.getImageData(0, 0, w, h).data
    }
    let hash = 2166136261
    const colours = new Set()
    let alphaMin = 255
    let grey = 0
    for (let i = 0; i < d.length; i += 4) {
      hash = Math.imul(hash ^ d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16) ^ (d[i + 3] << 24), 16777619)
      if (colours.size < 5000) colours.add((d[i] >> 3) | ((d[i + 1] >> 3) << 5) | ((d[i + 2] >> 3) << 10))
      alphaMin = Math.min(alphaMin, d[i + 3])
      if (Math.abs(d[i] - d[i + 1]) < 4 && Math.abs(d[i + 1] - d[i + 2]) < 4) grey++
    }
    const at = pts.map(([fx, fy]) => {
      const x = Math.min(w - 1, Math.round(fx * (w - 1)))
      const y = Math.min(h - 1, Math.round(fy * (h - 1)))
      const i = (y * w + x) * 4
      return [d[i], d[i + 1], d[i + 2], d[i + 3]]
    })
    return { w, h, hash: hash >>> 0, colours: colours.size, alphaMin, greyShare: grey / (w * h), at, tag: el.tagName }
  }, points)
}
// The test picture: colour bars across the top third (white … black), grey ramp, gradient with an up-arrow.
const BARS = [
  [0.06, 0.12],
  [0.94, 0.12],
  [0.69, 0.12],
  [0.81, 0.12]
] // white, black, red, blue
const near = (c, want, tol = 40) => want.every((v, i) => Math.abs(c[i] - v) <= tol)
const barsUpright = (p) => p && near(p.at[0], [255, 255, 255]) && near(p.at[1], [0, 0, 0]) && near(p.at[2], [255, 0, 0], 60) && near(p.at[3], [0, 0, 255], 60)
const fmt = (p) => (p ? `${p.w}×${p.h} ${p.tag} colours ${p.colours} at ${JSON.stringify(p.at)}` : 'no picture')

// ---- DDS -------------------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('samples/sample.dds')
  const p0 = await picture(page, BARS)
  record('sample.dds: renders mip 0 (BC1, colour bars upright)', state === 'ready' && barsUpright(p0) && p0.w === 256, fmt(p0))
  await shot(page, 'dds-mip0')
  await pick(page, 'Mip level', '3')
  const p3 = await picture(page, BARS)
  const t3 = await info(page)
  record('sample.dds: mip 3 is a 32×32 picture with other pixels', p3.w === 32 && p3.hash !== p0.hash && /mip 3: 32 × 32/.test(t3), `${fmt(p3)} · ${t3}`)
  await shot(page, 'dds-mip3')
  await pick(page, 'Mip level', '0')
  await pick(page, 'Channel', 'r')
  const pr = await picture(page, BARS)
  record('sample.dds: red channel view is grey and differs', pr.greyShare > 0.99 && pr.hash !== p0.hash && near(pr.at[2], [255, 255, 255]) && near(pr.at[3], [0, 0, 0]), fmt(pr))
  await pick(page, 'Channel', 'a')
  const pa = await picture(page)
  record('sample.dds: alpha view of an opaque BC1 texture is white', pa.colours === 1 && pa.greyShare === 1, fmt(pa))
  await pick(page, 'Channel', 'rgba')
  await pick(page, 'View', 'info')
  const tab = await page.evaluate(() => document.querySelector('.fp-raster-panel')?.textContent ?? '')
  record('sample.dds: info lists format, mips and size', /DXT1 \(BC1\)/.test(tab) && /Mip levels9/.test(tab) && /256 × 256/.test(tab), tab.slice(0, 160))
  await shot(page, 'dds-info')
  await finish('sample.dds', page, errors)
}
{
  const { page, errors } = await open('samples/sample-cube.dds', 'light')
  const cross = await picture(page, [
    // inside the first grid cell of each face (grid lines every 16 px, labels lower down)
    [136 / 511, 8 / 383], // +Y (top middle)
    [264 / 511, 136 / 383], // +X
    [392 / 511, 136 / 383], // −Z
    [0.1, 0.1] // empty corner
  ])
  record('sample-cube.dds: cross layout 4×3 faces with empty corners', cross.w === 512 && cross.h === 384 && cross.at[3][3] === 0 && cross.at[1][0] > 200 && cross.at[2][2] > 90 && cross.at[2][0] < 40, fmt(cross))
  await shot(page, 'dds-cube-cross')
  await pick(page, 'Cube face', '0')
  const px = await picture(page, [[8 / 127, 8 / 127]])
  await pick(page, 'Cube face', '5')
  const nz = await picture(page, [[8 / 127, 8 / 127]])
  record('sample-cube.dds: face +X is red, face −Z dark blue', px.w === 128 && px.at[0][0] > 200 && px.at[0][2] < 120 && nz.at[0][2] > 90 && nz.at[0][0] < 40, `${fmt(px)} | ${fmt(nz)}`)
  await shot(page, 'dds-cube-face')
  await finish('sample-cube.dds', page, errors)
}
{
  const { page, errors, state } = await open('samples/sample-bc7.dds')
  const p = await picture(page, [...BARS, [0.95, 0.9]])
  record('sample-bc7.dds: BC7 sRGB decodes with an alpha gradient', state === 'ready' && barsUpright(p) && p.alphaMin < 40 && p.at[4][3] < 60, fmt(p))
  await pick(page, 'Channel', 'rgb')
  const q = await picture(page)
  record('sample-bc7.dds: alpha off makes every pixel opaque', q.alphaMin === 255 && q.hash !== p.hash, fmt(q))
  await pick(page, 'Mip level', '2')
  const m = await picture(page)
  record('sample-bc7.dds: mip 2 (64×64) decodes', m.w === 64 && m.colours > 50, fmt(m))
  await shot(page, 'dds-bc7')
  await finish('sample-bc7.dds', page, errors)
}
{
  const { page, errors } = await open('samples/sample-hdr.dds', 'light')
  const a = await picture(page, [[0.5, 0.25]])
  await pick(page, 'HDR display', 'clamp:-4')
  const b = await picture(page, [[0.5, 0.25]])
  const t = await info(page)
  record('sample-hdr.dds: tone-mapped HDR; clipping at EV −4 shows another picture', a.hash !== b.hash && a.colours > 20 && /values 0\.00…16\.0/.test(t), `${fmt(a)} | ${fmt(b)} | ${t}`)
  await shot(page, 'dds-hdr')
  await finish('sample-hdr.dds', page, errors)
}
{
  const { page, errors } = await open('samples/sample-rgba.dds')
  const p = await picture(page, BARS)
  const t = await info(page)
  record('sample-rgba.dds: DX10 R8G8B8A8_UNORM uncompressed', barsUpright(p) && /R8G8B8A8_UNORM/.test(t), `${fmt(p)} · ${t}`)
  await finish('sample-rgba.dds', page, errors)
}

// ---- DNG -------------------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('samples/sample.dng', 'light')
  const view = await page.evaluate(() => document.body.dataset.dngView)
  const pv = await picture(page, BARS)
  record('sample.dng: opens on the embedded JPEG preview', state === 'ready' && view === 'preview' && barsUpright(pv) && pv.w === 320, fmt(pv))
  await shot(page, 'dng-preview')
  await pick(page, 'View', 'raw')
  await page.waitForFunction(() => document.body.dataset.dngRaw === 'ready', null, { timeout: 30000 })
  // the raw image is the active area cropped by 8 px on each side: compare the same scene points
  // gradient samples at grid-cell centres (scene 90,300 and 390,300), away from the 1 px grid lines that
  // JPEG chroma subsampling smears in the small preview
  const pts = [...BARS, [0.5, 0.42], [82 / 463, 292 / 303], [382 / 463, 292 / 303]]
  const raw = await picture(page, pts)
  const pv2 = await (async () => {
    await pick(page, 'View', 'preview')
    return picture(page, pts.map(([x, y]) => [(8 + x * 463) / 479, (8 + y * 303) / 319]))
  })()
  const diffs = raw.at.map((c, i) => Math.max(...[0, 1, 2].map((k) => Math.abs(c[k] - pv2.at[i][k]))))
  record('sample.dng: raw development (464×304 after the default crop) matches the preview colours', raw.w === 464 && raw.h === 304 && barsUpright(raw) && Math.max(...diffs) <= 30, `${fmt(raw)} · differences ${diffs.join(',')}`)
  await pick(page, 'View', 'raw')
  await page.waitForFunction(() => document.body.dataset.dngRaw === 'ready', null, { timeout: 30000 })
  await shot(page, 'dng-raw')
  await pick(page, 'Raw exposure', '1')
  await page.waitForFunction(() => document.body.dataset.dngRaw === 'ready', null, { timeout: 30000 })
  await page.waitForTimeout(300)
  const bright = await picture(page, [[0.5, 0.42]])
  record('sample.dng: +1 EV brightens the raw development', bright.at[0][1] > raw.at[4][1] + 15, `${JSON.stringify(raw.at[4])} → ${JSON.stringify(bright.at[0])}`)
  await pick(page, 'View', 'info')
  const tab = await page.evaluate(() => document.querySelector('.fp-raster-panel')?.textContent ?? '')
  record('sample.dng: info shows DNG version, CFA, levels, EXIF and GPS', /DNG 1\.4\.0\.0/.test(tab) && /RGGB/.test(tab) && /White level15000/.test(tab) && /Demo Camera/.test(tab) && /1\/125 s/.test(tab) && /48\.8584/.test(tab) && /ColorMatrix2/.test(tab), tab.slice(0, 200))
  await shot(page, 'dng-info')
  await finish('sample.dng', page, errors)
}
{
  const { page, errors, state } = await open('samples/sample-ljpeg.dng')
  await page.waitForFunction(() => document.body.dataset.dngRaw === 'ready' || document.body.dataset.dngRaw === 'error', null, { timeout: 30000 }).catch(() => {})
  const view = await page.evaluate(() => document.body.dataset.dngView)
  const raw = await picture(page, [...BARS, [0.76, 0.6]])
  record('sample-ljpeg.dng: lossless JPEG tiles develop, upright after Orientation 6 (476×316)', state === 'ready' && view === 'raw' && raw.w === 476 && raw.h === 316 && barsUpright(raw), fmt(raw))
  await shot(page, 'dng-ljpeg-raw')
  await pick(page, 'View', 'preview')
  const th = await picture(page, BARS)
  record('sample-ljpeg.dng: the RGB thumbnail is turned upright too', th.w === 120 && th.h === 80 && barsUpright(th), fmt(th))
  await pick(page, 'View', 'info')
  const tab = await page.evaluate(() => document.querySelector('.fp-raster-panel')?.textContent ?? '')
  record('sample-ljpeg.dng: info names lossless JPEG tiles, GRBG, the linearization table and ForwardMatrix', /lossless JPEG · tiles/.test(tab) && /GRBG/.test(tab) && /4096 entries/.test(tab) && /ForwardMatrix2/.test(tab), tab.slice(0, 200))
  await finish('sample-ljpeg.dng', page, errors)
}

// ---- HEIC ------------------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('samples/sample.heic')
  const decoder = await page.evaluate(() => document.body.dataset.heifDecoder)
  const p = await picture(page, [...BARS, [0.01, 0.99]])
  record(
    `sample.heic: decodes (${decoder}) with non-trivial pixels, upright (irot) and with alpha`,
    state === 'ready' && (decoder === 'libheif' || (engine === 'webkit' && decoder === 'native')) && p.w === 640 && p.h === 480 && p.colours > 500 && barsUpright(p) && (p.tag === 'IMG' || p.at[4][3] === 0),
    fmt(p)
  )
  if (engine === 'chromium') record('sample.heic: Chromium has no HEIC decoder, so libheif (WebAssembly) decoded it', decoder === 'libheif', decoder)
  await shot(page, 'heic-primary')
  const options = await page.$$eval('.fp-toolbar select[title="Image"] option', (os) => os.map((o) => o.textContent))
  record('sample.heic: picker lists primary, second image, thumbnail and depth map', options.length === 4 && /Primary image 640×480/.test(options[0]) && /Image 2 320×240/.test(options[1]) && /Thumbnail 160×120/.test(options[2]) && /Depth map 160×120/.test(options[3]), options.join(' | '))
  await pick(page, 'Image', '2')
  await page.waitForFunction(() => document.querySelector('.fp-img-box canvas')?.width === 160, null, { timeout: 30000 }).catch(() => {})
  const th = await picture(page, BARS)
  record('sample.heic: the thumbnail decodes, rotated like its image', th.w === 160 && th.h === 120 && barsUpright(th), fmt(th))
  await pick(page, 'Image', '1')
  await page.waitForFunction(() => document.querySelector('.fp-img-box canvas')?.width === 320, null, { timeout: 30000 }).catch(() => {})
  const second = await picture(page, BARS)
  record('sample.heic: the second top-level image decodes', second.w === 320 && second.h === 240 && barsUpright(second), fmt(second))
  await pick(page, 'Image', '3')
  await page.waitForFunction(() => document.querySelector('.fp-img-box canvas')?.height === 120, null, { timeout: 30000 }).catch(() => {})
  const depth = await picture(page, [[0.5, 0.02], [0.5, 0.98]])
  record('sample.heic: the depth map is a grey gradient', depth.w === 160 && depth.greyShare > 0.95 && Math.abs(depth.at[0][0] - depth.at[1][0]) > 80, fmt(depth))
  await shot(page, 'heic-depth')
  await pick(page, 'View', 'info')
  const tab = await page.evaluate(() => document.querySelector('.fp-raster-panel')?.textContent ?? '')
  record('sample.heic: info shows the codec, rotation, alpha, EXIF camera and GPS', /HEVC Main/.test(tab) && /90° counter-clockwise/.test(tab) && /Alphayes/.test(tab) && /Demo Phone/.test(tab) && /48\.858400, 2\.294500/.test(tab) && /f\/1\.8/.test(tab), tab.slice(0, 240))
  await shot(page, 'heic-info')
  await finish('sample.heic', page, errors)
}
{
  const { page, errors, state } = await open('samples/sample-grid.heic', 'light')
  const p = await picture(page, BARS)
  await pick(page, 'View', 'info')
  const tab = await page.evaluate(() => document.querySelector('.fp-raster-panel')?.textContent ?? '')
  record('sample-grid.heic: the 2×2 tile grid joins into 480×400', state === 'ready' && p.w === 480 && p.h === 400 && barsUpright(p) && /2 × 2 tiles → 480 × 400/.test(tab), `${fmt(p)} · ${tab.slice(0, 120)}`)
  await pick(page, 'View', 'image')
  await shot(page, 'heic-grid')
  await finish('sample-grid.heic', page, errors)
}

// ---- damaged files ---------------------------------------------------------------------------------
for (const f of ['broken.dds', 'broken.heic', 'broken.dng']) {
  const { page, errors, state } = await open(`samples/${f}`)
  const msg = await page.evaluate(() => document.querySelector('.fp-state')?.textContent ?? '')
  record(`${f}: a clear error`, state === 'error' && msg.length > 30 && !/undefined|TypeError/.test(msg), msg.slice(0, 160))
  await shot(page, f.replace('.', '-'))
  await finish(f, page, errors)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, date: new Date().toISOString(), results }, null, 2))
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed (${engine}) → ${OUT}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
