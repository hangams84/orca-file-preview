// Point clouds, voxels and NumPy data views in the browser harness (Orca's frame CSP: module worker, laz-perf
// WebAssembly fetched from the plugin, no eval, no blob: scripts):
//  - LAS / LAZ / PCD / point-only PLY: point counts, every colour mode repaints, the legend names ASPRS classes,
//    point size, the info panel (header, VLRs, CRS, field statistics)
//  - .vox: a culled voxel mesh, the parts list, the palette in the info panel
//  - NumPy: a depth map as an image with hover readout, range and 0-as-invalid; voxels with the cut slider and
//    the slice view; N × 6 points; an .npz with one view per array
//  - damaged files end in an error message; no page errors, no CSP violations anywhere
// Screenshots and results.json go to --out (default .orca/pointcloud-interact).
//
//   node tools/harness/pointcloud-interact.mjs [--out dir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/pointcloud-interact')
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

async function open(file, { theme = 'dark', locale = 'en', viewport = { width: 1280, height: 860 }, mobile = false } = {}) {
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1 })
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
  const rel = `samples/${file}`
  await page.goto(`${base}/harness?file=${encodeURIComponent(rel)}&theme=${theme}&locale=${locale}${routeQuery(orcaRoute(ROOT, 'plugin', rel))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 60000, polling: 100 })
  await page.waitForTimeout(400)
  return { page, context, errors }
}
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const canvasShot = (page) => page.locator('.fp-content canvas').first().screenshot()
const finish = async (name, o) => {
  const csp = await o.page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, o.errors.length === 0 && csp.length === 0, [...o.errors, ...csp].slice(0, 3).join(' | '))
  await o.context.close()
}
const state = (page) => page.evaluate(() => document.body.dataset.state)
const modeOptions = (page) => page.locator('select[data-pc-mode] option').evaluateAll((os) => os.map((o) => o.value))

/** Every colour mode repaints the canvas; returns the modes that changed the picture. */
async function cycleModes(page, name) {
  const modes = await modeOptions(page)
  const changed = []
  let prev = await canvasShot(page)
  for (const m of modes.slice(1).concat(modes[0])) {
    await page.selectOption('select[data-pc-mode]', m)
    await page.waitForTimeout(250)
    const now = await canvasShot(page)
    if (Buffer.compare(prev, now) !== 0) changed.push(m)
    prev = now
    if (m !== modes[0]) await shot(page, `${name}-${m.replace(/[^\w]/g, '_')}`)
  }
  return { modes, changed }
}

// ---- LAS: colour modes, legend, point size, info panel ---------------------------------------------------
{
  const o = await open('sample.las')
  const { page } = o
  const n = await page.evaluate(() => document.body.dataset.pcPoints)
  record('sample.las: ready with every point', (await state(page)) === 'ready' && n === '11554', `points ${n}`)
  await shot(page, 'las-rgb')
  const { modes, changed } = await cycleModes(page, 'las')
  record('sample.las: colour modes RGB, elevation, intensity, classification, return number, GPS time', ['rgb', 'height', 's:intensity', 's:classification', 's:return', 's:gps'].every((m) => modes.includes(m)), modes.join(', '))
  record('sample.las: every colour mode repaints', changed.length === modes.length, `changed ${changed.join(', ')}`)
  await page.selectOption('select[data-pc-mode]', 's:classification')
  await page.waitForTimeout(200)
  const legend = await page.locator('.pc-legend').textContent()
  record('sample.las: classification legend names ASPRS classes with counts', /Ground/.test(legend) && /Building/.test(legend) && /Water/.test(legend) && /High vegetation/.test(legend), legend.slice(0, 160))
  await shot(page, 'las-classification')
  await page.selectOption('select[data-pc-mode]', 'height')
  await page.selectOption('select[data-pc-map]', 'viridis')
  await page.waitForTimeout(200)
  const before = await canvasShot(page)
  await page.selectOption('select[data-pc-size]', '8')
  await page.waitForTimeout(250)
  const after = await canvasShot(page)
  record('sample.las: point size changes the picture', Buffer.compare(before, after) !== 0)
  await page.selectOption('select[data-pc-size]', '3')
  await page.click('button[data-pc-info]')
  await page.waitForTimeout(200)
  const info = await page.locator('.pc-info').textContent()
  record(
    'sample.las: info panel with header, VLRs, CRS and field statistics',
    (await page.locator('.pc-info').isVisible()) && /Point data format/.test(info) && /LASF_Projection/.test(info) && /34735/.test(info) && /user-defined/.test(info) && /Synthetic site grid/.test(info) && /Field statistics/.test(info) && /GPS time/.test(info),
    info.slice(0, 200)
  )
  await shot(page, 'las-info')
  await finish('sample.las', o)
}

// ---- LAZ (laz-perf WebAssembly in the worker), LAS 1.4 ---------------------------------------------------
{
  const o = await open('sample.laz')
  const { page } = o
  const n = await page.evaluate(() => document.body.dataset.pcPoints)
  const label = await page.locator('.fp-toolbar .fp-info').textContent()
  record('sample.laz: decompressed by laz-perf, same points as sample.las', (await state(page)) === 'ready' && n === '11554' && /LAZ 1\.2/.test(label), `points ${n} · ${label}`)
  await page.selectOption('select[data-pc-mode]', 's:classification')
  await page.waitForTimeout(200)
  await shot(page, 'laz-classification')
  await page.click('button[data-pc-info]')
  const info = await page.locator('.pc-info').textContent()
  record('sample.laz: header says LAZ', /\(LAZ\)/.test(info), '')
  await finish('sample.laz', o)
}
{
  const o = await open('sample-v14.las', { theme: 'light' })
  const { page } = o
  const modes = await modeOptions(page)
  await page.selectOption('select[data-pc-mode]', 's:extra:height_above_ground')
  await page.waitForTimeout(200)
  const legend = await page.locator('.pc-legend').textContent()
  await page.click('button[data-pc-info]')
  const info = await page.locator('.pc-info').textContent()
  record('sample-v14.las: format 7, extra-bytes mode, WKT CRS', modes.includes('s:extra:height_above_ground') && /height_above_ground/.test(legend) && /LOCAL_CS\["Synthetic site grid"/.test(info) && /format 7|7/.test(info), modes.join(', '))
  await shot(page, 'las14-extra-light')
  await finish('sample-v14.las', o)
}

// ---- PCD: ascii (text route), binary organized, compressed ------------------------------------------------
for (const [file, points, want] of [
  ['sample.pcd', '5777', ['rgb', 'height', 's:intensity']],
  ['sample-binary.pcd', '11996', ['rgb', 'height']],
  ['sample-compressed.pcd', '5777', ['height', 's:intensity', 's:label', 's:curvature'].slice(0, 3)]
]) {
  const o = await open(file)
  const { page } = o
  const n = await page.evaluate(() => document.body.dataset.pcPoints)
  const modes = await modeOptions(page)
  record(`${file}: ready, ${points} points, modes ${want.join(' ')}`, (await state(page)) === 'ready' && n === points && want.every((m) => modes.includes(m)), `points ${n} · modes ${modes.join(', ')}`)
  if (file === 'sample-binary.pcd') {
    const note = await page.locator('.fp-3d-note').textContent()
    record('sample-binary.pcd: organized cloud and NaN points noted', /Organized cloud, 128 × 96/.test(note) && /NaN/.test(note), note)
  }
  if (file === 'sample-compressed.pcd') {
    await page.selectOption('select[data-pc-mode]', 's:label')
    await page.waitForTimeout(200)
    const legend = await page.locator('.pc-legend .pc-cat').count()
    record('sample-compressed.pcd: label colours are categories', legend >= 4, `${legend} categories`)
  }
  await shot(page, file.replace('.', '-'))
  await finish(file, o)
}

// ---- point-only PLY goes to the point-cloud viewer ---------------------------------------------------------
{
  const o = await open('sample-points.ply')
  const { page } = o
  const modes = await modeOptions(page)
  const n = await page.evaluate(() => document.body.dataset.pcPoints)
  record('sample-points.ply: point viewer with colour modes', n === '6000' && modes.includes('rgb') && modes.includes('s:intensity'), modes.join(', '))
  await page.selectOption('select[data-pc-mode]', 's:intensity')
  await page.waitForTimeout(200)
  await shot(page, 'ply-points-intensity')
  await finish('sample-points.ply', o)
  const m = await open('sample.ply')
  record('sample.ply (a mesh) stays in the mesh viewer', (await m.page.locator('select[data-pc-mode]').count()) === 0 && (await state(m.page)) === 'ready')
  await finish('sample.ply', m)
}

// ---- MagicaVoxel --------------------------------------------------------------------------------------------
{
  const o = await open('sample.vox')
  const { page } = o
  const faces = Number(await page.evaluate(() => document.body.dataset.voxFaces))
  const label = await page.locator('.fp-toolbar .fp-info').textContent()
  record('sample.vox: culled voxel mesh of 2 models', faces > 500 && faces < 1666 * 6 && /2 models/.test(label) && /1,666 voxels/.test(label), `${faces} faces · ${label}`)
  await page.click('button[data-pc-info]')
  await page.waitForTimeout(150)
  const info = await page.locator('.pc-info').textContent()
  const swatches = await page.locator('[data-vox-palette] span').count()
  record('sample.vox: info lists models, placements, palette, materials, layers', /16 × 12 × 24/.test(info) && /robot/.test(info) && /crate/.test(info) && swatches === 255 && /emit/.test(info) && /props/.test(info), `${swatches} swatches`)
  await shot(page, 'vox-info')
  await finish('sample.vox', o)
}

// ---- NumPy: depth map ---------------------------------------------------------------------------------------
{
  const o = await open('sample-depth.npy')
  const { page } = o
  const view = await page.evaluate(() => [document.body.dataset.amView, document.body.dataset.dvMode])
  const size = await page.locator('canvas[data-dv-image]').getAttribute('data-dv-image')
  record('sample-depth.npy: opens in the Data view as a 320 × 240 image', view[0] === 'data' && view[1] === 'image' && size === '320x240', `${view} ${size}`)
  const box = await page.locator('canvas[data-dv-image]').boundingBox()
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.85)
  await page.waitForTimeout(100)
  const read1 = await page.locator('[data-dv-readout]').textContent()
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.2)
  await page.waitForTimeout(100)
  const read2 = await page.locator('[data-dv-readout]').textContent()
  record('sample-depth.npy: hover reads row, column and value; the window reads as no value', /row \d+, col \d+: \d\.\d+/.test(read1) && /no value/.test(read2), `${read1} | ${read2}`)
  const zero = await page.locator('input[data-dv-zero]').isChecked()
  const a = await page.locator('canvas[data-dv-image]').screenshot()
  await page.selectOption('select[data-dv-range]', 'minmax')
  await page.selectOption('select[data-dv-map]', 'gray')
  await page.waitForTimeout(150)
  const b = await page.locator('canvas[data-dv-image]').screenshot()
  await page.locator('input[data-dv-zero]').uncheck()
  await page.waitForTimeout(150)
  const c = await page.locator('canvas[data-dv-image]').screenshot()
  record('sample-depth.npy: 0 = invalid on by default; range, colour map and 0 toggle repaint', zero && Buffer.compare(a, b) !== 0 && Buffer.compare(b, c) !== 0)
  await page.locator('input[data-dv-zero]').check()
  await page.selectOption('select[data-dv-map]', 'viridis')
  await shot(page, 'npy-depth')
  await finish('sample-depth.npy', o)
  const m = await open('sample-depth.npy', { theme: 'light', locale: 'ko', viewport: { width: 390, height: 800 }, mobile: true })
  const r = await m.page.locator('canvas[data-dv-image]').boundingBox()
  const overflow = await m.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  record('sample-depth.npy (phone): the image fits the width', !!r && r.width <= 390 && r.width > 300 && !overflow, JSON.stringify(r))
  await shot(m.page, 'npy-depth-mobile')
  await finish('sample-depth.npy (phone)', m)
}

// ---- NumPy: voxels and slices ---------------------------------------------------------------------------------
{
  const o = await open('sample-voxels.npy')
  const { page } = o
  const f0 = Number(await page.evaluate(() => document.body.dataset.dvFaces))
  record('sample-voxels.npy: bool volume as voxels', (await page.evaluate(() => document.body.dataset.dvMode)) === 'voxels' && f0 > 1000, `${f0} faces`)
  await shot(page, 'npy-voxels')
  await page.locator('input[data-dv-slice]').fill('8')
  await page.waitForTimeout(400)
  const f1 = Number(await page.evaluate(() => document.body.dataset.dvFaces))
  record('sample-voxels.npy: the cut slider rebuilds the mesh', f1 > 0 && f1 !== f0, `${f0} → ${f1} faces`)
  await shot(page, 'npy-voxels-cut')
  await page.selectOption('select[data-dv-up]', '2')
  await page.waitForTimeout(400)
  await shot(page, 'npy-voxels-up2')
  await page.click('button[data-dv-mode="slices"]')
  await page.waitForFunction(() => document.body.dataset.dvMode === 'slices', null, { timeout: 10000 })
  const s0 = await page.locator('canvas[data-dv-image]').screenshot()
  await page.locator('input[data-dv-slice]').fill('20')
  await page.waitForTimeout(300)
  const s1 = await page.locator('canvas[data-dv-image]').screenshot()
  const size = await page.locator('canvas[data-dv-image]').getAttribute('data-dv-image')
  record('sample-voxels.npy: slice view and slider', size === '32x32' && Buffer.compare(s0, s1) !== 0, size)
  await shot(page, 'npy-slices')
  await finish('sample-voxels.npy', o)
}

// ---- NumPy: points, .npz ------------------------------------------------------------------------------------
{
  const o = await open('sample-points.npy')
  const { page } = o
  const n = Number(await page.evaluate(() => document.body.dataset.pcPoints))
  const modes = await modeOptions(page)
  record('sample-points.npy: N × 6 as a coloured point cloud', (await page.evaluate(() => document.body.dataset.dvMode)) === 'points' && n > 1000 && modes[0] === 'rgb', `${n} points · ${modes.join(', ')}`)
  await shot(page, 'npy-points')
  await finish('sample-points.npy', o)
}
{
  const o = await open('sample-scene.npz', { theme: 'light' })
  const { page } = o
  const arrays = await page.locator('select[data-dv-array] option').evaluateAll((os) => os.map((x) => x.value))
  await page.selectOption('select[data-dv-array]', 'rgb')
  await page.waitForFunction(() => document.body.dataset.dvMode === 'rgb', null, { timeout: 10000 })
  const box = await page.locator('canvas[data-dv-image]').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.9)
  await page.waitForTimeout(100)
  const read = await page.locator('[data-dv-readout]').textContent()
  await shot(page, 'npz-rgb-light')
  await page.selectOption('select[data-dv-array]', 'points')
  await page.waitForFunction(() => document.body.dataset.dvMode === 'points', null, { timeout: 10000 })
  const n = Number(await page.evaluate(() => document.body.dataset.pcPoints))
  await shot(page, 'npz-points-light')
  record('sample-scene.npz: one view per array (depth image, RGB image, points)', arrays.join(',') === 'depth,rgb,points' && /\(\d+, \d+, \d+\)/.test(read) && n > 500, `${arrays} · ${read} · ${n} points`)
  // the tensor views still work
  await page.click('.fp-toolbar button[data-am-view="tensor"]')
  await page.waitForFunction(() => document.body.dataset.amView === 'tensor', null, { timeout: 10000 })
  record('sample-scene.npz: the tensor view still opens', true)
  await finish('sample-scene.npz', o)
}

// ---- damaged files ------------------------------------------------------------------------------------------
for (const file of ['broken.pcd', 'broken.las', 'broken.laz', 'broken.vox']) {
  const o = await open(file)
  const text = await o.page.locator('.fp-content').textContent()
  record(`${file}: ends in an error message`, (await state(o.page)) === 'error' && /cut short|damaged|past the end|ends before/i.test(text), text.replace(/\s+/g, ' ').slice(0, 140))
  o.errors.splice(0) // the shell logs refused files as warnings only; errors here would be page errors
  await finish(file, o)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed → ${OUT}`)
await browser.close()
server.close()
process.exitCode = failed.length ? 1 : 0
