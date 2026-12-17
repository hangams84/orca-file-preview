// GIMP and OpenRaster previews in the browser harness (Orca-like CSP, mock host):
//  - sample.xcf: the composite, the layer tree (group, text, hidden, masked), visibility toggles that change
//    the pixels where the layer is and nowhere else, Reset, the info tab (version, comment, channel, path)
//  - sample.xcf.gz / .bz2 / .xz: the same pixels as sample.xcf
//  - sample-16bit.xcf (half float, linear), sample-indexed.xcf, sample-gray.xcf (XCF v0): colours as stored
//  - sample.ora: the stored merged image first; toggling a layer recomposites; the composite of the saved
//    stack matches mergedimage.png
//  - brushes, pipe, pattern, parametric brush, gradient, palette: drawn, with their facts
//  - .ggr .gpl .vbr reach the preview as text documents (the web text editor), as Orca sends them
//  - broken files: a friendly error; phones: the layer panel opens over the image
//  - every page: no page errors, no CSP violations
// Screenshots and results.json go to --out (default .orca/gimp-interact).
//
//   node tools/harness/gimp-interact.mjs [--out dir] [--locale en|ko]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/gimp-interact')
mkdirSync(OUT, { recursive: true })
const locale = typeof args.locale === 'string' ? args.locale : 'en'
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const desktop = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })

async function open(file, { theme = 'dark', context = desktop } = {}) {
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
  const route = orcaRoute(ROOT, 'plugin', file)
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(route)}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 60000, polling: 100 })
  const state = await page.evaluate(() => document.body.dataset.state)
  return { page, errors, state, route }
}
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) })
const finish = async (name, page, errors) => {
  const csp = await page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await page.close()
}

/** The main canvas pixels: { w, h, hash, px(x, y) } (straight RGBA as drawn). */
async function canvasData(page, selector = '.gp-scroll canvas') {
  // give a scheduled recomposite its turn
  await page.waitForTimeout(150)
  return page.evaluate((sel) => {
    const c = [...document.querySelectorAll(sel)].find((x) => x.offsetParent !== null) ?? document.querySelector(sel)
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let h = 0
    for (let i = 0; i < d.length; i++) h = (Math.imul(h, 31) + d[i]) | 0
    return { w: c.width, h: c.height, hash: h, data: Array.from(d) }
  }, selector)
}
const px = (cd, x, y) => cd.data.slice((y * cd.w + x) * 4, (y * cd.w + x) * 4 + 4)
const near = (a, b, eps = 3) => a.every((v, i) => Math.abs(v - b[i]) <= eps)
/** Bounding box of the pixels that differ between two canvas reads. */
function diffBox(a, b) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -1
  let y1 = -1
  let n = 0
  for (let i = 0; i < a.data.length; i += 4) {
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) + Math.abs(a.data[i + 3] - b.data[i + 3]) > 4) {
      const p = i / 4
      const x = p % a.w
      const y = Math.floor(p / a.w)
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
      n++
    }
  }
  return { n, x0, y0, x1, y1 }
}
const toggle = (page, name) => page.locator('.gp-row', { has: page.locator('.gp-name', { hasText: name }) }).first().locator('input[type=checkbox]').click()
const infoText = async (page) => {
  await page.locator('.gp-tabs button', { hasText: /^(Info|정보)$/ }).click()
  const t = await page.locator('.gp-info').innerText()
  await page.locator('.gp-tabs button').first().click()
  return t
}

// ---- sample.xcf ---------------------------------------------------------------------------------------
let xcfHash = null
{
  const { page, errors, state } = await open('samples/sample.xcf')
  record('sample.xcf: renders', state === 'ready', state)
  const names = await page.locator('.gp-row .gp-name').allTextContents()
  record('sample.xcf: the layer tree lists the group, its children and the other layers', ['Shapes', 'Star', 'Circle (multiply)', 'Label', 'Hidden note', 'Rainbow (masked)', 'Background'].every((n) => names.some((x) => x.includes(n))), names.join(' | '))
  const depth = await page.evaluate(() => [...document.querySelectorAll('.gp-row')].map((r) => r.style.getPropertyValue('--depth')))
  record('sample.xcf: group children are nested one level down', depth[1] === '1' && depth[2] === '1' && depth[0] === '0' && depth[3] === '0', depth.join(','))
  const hiddenChecked = await page.locator('.gp-row', { has: page.locator('.gp-name', { hasText: 'Hidden note' }) }).locator('input').isChecked()
  record('sample.xcf: the hidden layer starts unticked', hiddenChecked === false)
  const masks = await page.locator('.gp-row canvas[title=mask]').count()
  record('sample.xcf: the masked layer shows its mask thumbnail', masks === 1, String(masks))
  const before = await canvasData(page)
  xcfHash = before.hash
  record('sample.xcf: canvas is the image size', before.w === 320 && before.h === 240, `${before.w}×${before.h}`)
  // the star (yellow) at its centre: layer at 30,40 size 100 → centre (80, 93)
  record('sample.xcf: the star is drawn in yellow', near(px(before, 80, 93), [255, 205, 0, 255], 6), String(px(before, 80, 93)))
  await shot(page, 'xcf-desktop')

  await toggle(page, 'Hidden note')
  const shown = await canvasData(page)
  const box = diffBox(before, shown)
  record('sample.xcf: showing the hidden layer changes pixels only inside it (60,180 200×40)', box.n > 1000 && box.x0 >= 60 && box.y0 >= 180 && box.x1 < 260 && box.y1 < 220, JSON.stringify(box))
  await shot(page, 'xcf-hidden-shown')
  await toggle(page, 'Star')
  const noStar = await canvasData(page)
  const sbox = diffBox(shown, noStar)
  record('sample.xcf: hiding the star changes pixels only inside it (30,40 100×100)', sbox.n > 500 && sbox.x0 >= 30 && sbox.y0 >= 40 && sbox.x1 < 130 && sbox.y1 < 140, JSON.stringify(sbox))
  await toggle(page, 'Shapes')
  const noGroup = await canvasData(page)
  const gbox = diffBox(noStar, noGroup)
  record('sample.xcf: hiding the group hides the multiply circle (150,70 120×120)', gbox.n > 500 && gbox.x0 >= 150 && gbox.y0 >= 70 && gbox.x1 < 270 && gbox.y1 < 190, JSON.stringify(gbox))
  const dimmed = await page.locator('.gp-row.gp-inherited').count()
  record('sample.xcf: children of a hidden group are dimmed', dimmed === 1, String(dimmed)) // Star is unticked itself, Circle inherits
  await page.locator('.gp-side header button', { hasText: /Reset|원래대로/ }).click()
  const reset = await canvasData(page)
  record('sample.xcf: Reset restores the saved visibility', reset.hash === before.hash)
  const info = await infoText(page)
  record('sample.xcf: info shows version, comment, channel, path, guides', /11 \(GIMP 2\.10\)/.test(info) && info.includes('Demo image for the File Preview plugin.') && info.includes('Demo channel') && /Paths\s+1/.test(info) && /Guides\s+2/.test(info) && /RLE/.test(info), info.replace(/\s+/g, ' ').slice(0, 300))
  const toolbar = await page.locator('.fp-info').innerText()
  record('sample.xcf: toolbar summary', /320 × 240 · RGB · 8-bit · 6 layers · XCF v11/.test(toolbar), toolbar)
  await finish('sample.xcf', page, errors)
}

// ---- compressed variants ------------------------------------------------------------------------------
for (const ext of ['gz', 'bz2', 'xz']) {
  const { page, errors, state, route } = await open(`samples/sample.xcf.${ext}`)
  record(`sample.xcf.${ext}: Orca's fileType is the compound suffix`, route?.suffix === `.xcf.${ext}`, route?.suffix)
  const badge = await page.locator('.fp-badge').innerText()
  record(`sample.xcf.${ext}: renders (badge ${badge})`, state === 'ready' && badge.toLowerCase() === `xcf.${ext}`, state)
  const cd = await canvasData(page)
  record(`sample.xcf.${ext}: pixels equal the plain XCF`, cd.hash === xcfHash, String(cd.hash))
  const info = await infoText(page)
  record(`sample.xcf.${ext}: info names the file compression`, new RegExp(`File compression\\s+${{ gz: 'gzip', bz2: 'bzip2', xz: 'xz' }[ext]}`).test(info), info.match(/File compression[^\n]*/)?.[0] ?? '')
  await finish(`sample.xcf.${ext}`, page, errors)
}

// ---- other XCF flavours -------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('samples/sample-16bit.xcf')
  record('sample-16bit.xcf: renders', state === 'ready', state)
  const cd = await canvasData(page)
  // the ramp's left edge is sRGB grey 128, stored as linear half floats
  record('sample-16bit.xcf: linear half floats come back as sRGB (128 grey at the left edge)', near(px(cd, 1, 1), [128, 128, 128, 255], 2), String(px(cd, 1, 1)))
  const info = await infoText(page)
  record('sample-16bit.xcf: info shows half float, linear, zlib', /16-bit floating point \(half\), linear/.test(info) && /zlib/.test(info), info.match(/Precision[^\n]*/)?.[0] ?? '')
  await shot(page, 'xcf-16bit')
  await finish('sample-16bit.xcf', page, errors)
}
{
  const { page, errors, state } = await open('samples/sample-indexed.xcf')
  record('sample-indexed.xcf: renders', state === 'ready', state)
  const cd = await canvasData(page)
  record('sample-indexed.xcf: colour map lookup (face yellow, checks)', near(px(cd, 80, 50), [250, 190, 40, 255], 0) && near(px(cd, 2, 2), [240, 236, 220, 255], 0), `${px(cd, 80, 50)} / ${px(cd, 2, 2)}`)
  const info = await infoText(page)
  record('sample-indexed.xcf: info shows indexed with 8 colours, XCF 3', /Indexed \(8 colours\)/.test(info) && /3 \(GIMP 2\.8\)/.test(info), info.match(/Base type[^\n]*/)?.[0] ?? '')
  await finish('sample-indexed.xcf', page, errors)
}
{
  const { page, errors, state } = await open('samples/sample-gray.xcf')
  record('sample-gray.xcf (XCF v0): renders', state === 'ready', state)
  const cd = await canvasData(page)
  const ring = px(cd, 64 - 22, 48)
  record('sample-gray.xcf: the dark ring over the grey paper', ring[0] < 60 && ring[0] === ring[1] && ring[1] === ring[2], String(ring))
  await finish('sample-gray.xcf', page, errors)
}

// ---- OpenRaster ---------------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('samples/sample.ora')
  record('sample.ora: renders', state === 'ready', state)
  const status = await page.locator('.gp-side .gp-status').innerText()
  record('sample.ora: the stored merged image shows first', /mergedimage\.png/.test(status), status)
  const merged = await canvasData(page)
  const names = await page.locator('.gp-row .gp-name').allTextContents()
  record('sample.ora: the stack lists nested layers', ['Hidden caption', 'Shapes', 'Star', 'Shade (multiply)', 'Sun', 'Sky', 'Background'].every((n) => names.includes(n)), names.join(' | '))
  await toggle(page, 'Hidden caption')
  const withCaption = await canvasData(page)
  const box = diffBox(merged, withCaption)
  record('sample.ora: showing the hidden layer recomposites (90,200 140×30)', box.n > 500 && box.x0 >= 90 && box.y0 >= 200 && box.x1 < 230 && box.y1 < 230, JSON.stringify(box))
  await toggle(page, 'Hidden caption')
  const composite = await canvasData(page)
  let sum = 0
  for (let i = 0; i < merged.data.length; i++) sum += Math.abs(merged.data[i] - composite.data[i])
  const mean = sum / merged.data.length
  record('sample.ora: the composite of the saved stack matches mergedimage.png', mean < 1.5, `mean abs diff ${mean.toFixed(3)}`)
  const info = await infoText(page)
  record('sample.ora: info shows version, layers, merged image and thumbnail', /0\.0\.5/.test(info) && /6 \(1 stacks\)/.test(info) && /Thumbnails\/thumbnail\.png/.test(info), info.replace(/\s+/g, ' ').slice(0, 200))
  await shot(page, 'ora-desktop')
  await finish('sample.ora', page, errors)
}

// ---- resources ----------------------------------------------------------------------------------------
async function resource(file, check) {
  const { page, errors, state, route } = await open(`samples/${file}`)
  record(`${file}: renders`, state === 'ready', state)
  await check(page, route)
  await shot(page, file.replace('.', '-'))
  await finish(file, page, errors)
}
await resource('sample.gbr', async (page) => {
  const cd = await canvasData(page)
  record('sample.gbr: the brush mask is drawn (64×64, ink in the middle)', cd.w === 64 && px(cd, 32, 34)[3] > 200 && px(cd, 0, 0)[3] === 0, `${cd.w}×${cd.h} centre ${px(cd, 32, 34)}`)
  const info = await infoText(page)
  record('sample.gbr: name, version and spacing', info.includes('Demo Star') && /GBR\) v2/.test(info) && /Spacing\s+25%/.test(info), info.replace(/\s+/g, ' ').slice(0, 160))
})
await resource('sample.gih', async (page) => {
  const cd = await canvasData(page)
  record('sample.gih: four cells on a 2 × 2 sheet', cd.w > 64 && cd.h > 64 && Math.abs(cd.w - cd.h) < 2, `${cd.w}×${cd.h}`)
  const info = await infoText(page)
  record('sample.gih: cells and pipe parameters', /Cells\s+4/.test(info) && /placement\s+constant/.test(info) && /rank 4 · selection incremental/.test(info), info.replace(/\s+/g, ' ').slice(0, 220))
})
await resource('sample.pat', async (page) => {
  const tiled = await canvasData(page)
  record('sample.pat: tiled preview repeats the 48 px tile', tiled.w % 48 === 0 && tiled.w >= 96 && near(px(tiled, 5, 5), px(tiled, 53, 53), 0), `${tiled.w}×${tiled.h}`)
  await page.locator('.gp-tabs button', { hasText: /Single tile|한 장/ }).click()
  const single = await canvasData(page)
  record('sample.pat: single tile tab', single.w === 48 && single.h === 48, `${single.w}×${single.h}`)
})
await resource('sample.vbr', async (page, route) => {
  record('sample.vbr: reaches the preview as a text document', route?.kind === 'text' && /web\.ts$/.test(route.entry), JSON.stringify(route))
  const cd = await canvasData(page)
  const c = px(cd, (cd.w - 1) / 2, (cd.h - 1) / 2)
  record('sample.vbr: the generated brush is solid in the middle and clear at the corner', c[3] === 255 && px(cd, 0, 0)[3] === 0, `${cd.w}×${cd.h} centre ${c}`)
  const tb = await page.locator('.fp-info').innerText()
  record('sample.vbr: toolbar lists shape, radius, spikes', /Demo Star 5/.test(tb) && /radius 40/.test(tb) && /5 spikes/.test(tb), tb)
})
await resource('sample.ggr', async (page, route) => {
  record('sample.ggr: reaches the preview as a text document', route?.kind === 'text', JSON.stringify(route))
  const left = await page.evaluate(() => {
    const c = document.querySelector('.gr-bar canvas')
    return Array.from(c.getContext('2d').getImageData(0, 10, 1, 1).data)
  })
  record('sample.ggr: the bar starts with the first colour (#0d0d33)', near(left, [13, 13, 51, 255], 2), String(left))
  const rows = await page.locator('.gr-table tr').count()
  record('sample.ggr: one table row per segment', rows === 5, String(rows - 1))
  const cells = await page.locator('.gr-table').innerText()
  record('sample.ggr: blending and colouring names', /Sinusoidal/.test(cells) && /Curved/.test(cells) && /Spherical \(increasing\)/.test(cells) && /HSV \(clockwise hue\)/.test(cells) && /Background \(transparent\)/.test(cells), cells.replace(/\s+/g, ' ').slice(0, 200))
})
await resource('sample.gpl', async (page, route) => {
  record('sample.gpl: reaches the preview as a text document', route?.kind === 'text', JSON.stringify(route))
  const chips = await page.locator('.gr-chip').count()
  const rows = await page.locator('.gr-table tr').count()
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.gr-chips')).gridTemplateColumns.split(' ').length)
  record('sample.gpl: 24 swatches in 8 columns and 24 table rows', chips === 24 && rows === 25 && cols === 8, `${chips} chips, ${cols} columns, ${rows - 1} rows`)
  const t = await page.locator('.gr-table').innerText()
  record('sample.gpl: names and hex values', /Tomato/.test(t) && /#e6463c/.test(t), '')
})

// ---- damaged files ------------------------------------------------------------------------------------
for (const [file, re] of [
  ['broken.xcf', /damaged|손상/],
  ['broken.xcf.gz', /compressed data is damaged|압축된 데이터/],
  ['broken.ora', /damaged|손상/],
  ['broken.gbr', /ends early|damaged|손상/]
]) {
  const { page, errors, state } = await open(`samples/${file}`)
  const msg = (await page.locator('.fp-content').innerText()).replace(/\s+/g, ' ')
  record(`${file}: a friendly error`, state === 'error' && re.test(msg) && /Cannot preview|미리보기를 표시할 수 없습니다/.test(msg), msg.slice(0, 160))
  await finish(file, page, errors)
}

// ---- phone layout -------------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('samples/sample.xcf', { theme: 'light', context: phone })
  record('phone: sample.xcf renders', state === 'ready', state)
  const hiddenAtStart = await page.locator('.gp-side').isHidden()
  await page.locator('.fp-toolbar button', { hasText: /^(Layers|레이어)$/ }).click()
  const box = await page.locator('.gp-side').boundingBox()
  record('phone: the layer panel starts closed and opens over the image', hiddenAtStart && !!box && box.width > 300 && box.width <= 390, JSON.stringify(box))
  await shot(page, 'xcf-phone-layers')
  await page.locator('.gp-side header button[aria-label]').click()
  record('phone: the panel closes', await page.locator('.gp-side').isHidden())
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  record('phone: no horizontal overflow', !overflow)
  await finish('phone sample.xcf', page, errors)
}

await browser.close()
server.close()
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed → ${OUT}`)
process.exitCode = failed.length ? 1 : 0
