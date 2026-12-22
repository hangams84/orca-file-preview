// Medical and research imaging in the browser harness (Orca's frame CSP), on samples/medical:
//  - every sample opens without page errors or CSP violations; the visible planes paint; damaged files and
//    unsupported codecs end in a message (the header table for J2K)
//  - three-plane view: a slice change, a window/level drag (right button), a colour map and a time frame each
//    change the pixels; the hover readout names voxel, value and LPS/RAS position; orientation letters
//  - the marker sphere (patient left-anterior-superior) shows top right in the axial plane of a CT slice
//  - 2×2 layout with 3D: slices (WebGL) or MIP; the MIP turns when dragged
//  - DICOM series from the 📁 companion folder (40 slices, sorted by position); the tag search
//  - DICOMDIR through the File Preview panel's folder picker: the record list, then a series
//  - .mhd/.nhdr without their data file: the header with a hint; with it (📁 or drop): the image
//  - text-mode routing: .nhdr, .mhd and an ASCII .nrrd open through the text editor
//  - the phone layout (390 px) and the Korean/light variant
// Screenshots and results.json go to --out (default .orca/medical-interact[-webkit]).
//
//   node tools/harness/medical-interact.mjs [--out dir] [--engine webkit]
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/medical-interact${engine === 'webkit' ? '-webkit' : ''}`)
mkdirSync(OUT, { recursive: true })
const SAMPLES = 'samples/medical'
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = engine === 'webkit' ? await (await import('playwright-core')).webkit.launch({ headless: true }) : await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

async function newPage({ viewport = { width: 1280, height: 800 }, mobile = false } = {}) {
  const context = await browser.newContext({ viewport, isMobile: mobile && engine === 'chromium', hasTouch: mobile, deviceScaleFactor: 1 })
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
  return { page, context, errors }
}
const settled = (page, timeout = 60000) => page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout, polling: 100 })
async function open(rel, { theme = 'dark', locale = 'en', viewport, mobile } = {}) {
  const o = await newPage({ viewport, mobile })
  const file = `${SAMPLES}/${rel}`
  o.route = orcaRoute(ROOT, 'plugin', file)
  await o.page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(o.route)}`)
  await settled(o.page)
  await o.page.waitForTimeout(250)
  return o
}
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const finish = async (name, o) => {
  const csp = await o.page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, o.errors.length === 0 && csp.length === 0, [...o.errors, ...csp].slice(0, 3).join(' | '))
  await o.context.close()
}
const state = (page) => page.evaluate(() => document.body.dataset.state)
const med = (page) => page.evaluate(() => window.__med?.state() ?? null)
const hash = (page, plane) => page.evaluate((p) => window.__med.canvasHash(p), plane)
const settle = (page, ms = 150) => page.waitForTimeout(ms)
const text = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent).join(' | '), sel)
/** Distinct colours and share of non-black pixels in a pane's canvas. */
const paint = (page, plane) =>
  page.evaluate((p) => {
    const c = document.querySelector(`.med-pane[data-plane="${p}"] canvas`)
    if (!c || !c.width) return { colours: 0, ink: 0 }
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    const seen = new Set()
    let ink = 0
    for (let i = 0; i < d.length; i += 4 * 7) {
      const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]
      seen.add(v)
      if (d[i] + d[i + 1] + d[i + 2] > 30) ink++
    }
    return { colours: seen.size, ink: ink / (d.length / 28) }
  }, plane)
/** Pixel colour at an image pixel (x, y) of a pane, through the page's own mapping. */
const colourAt = (page, plane, x, y) =>
  page.evaluate(
    ([p, x0, y0]) => {
      const pt = window.__med.pixelPoint(p, x0, y0)
      const c = document.querySelector(`.med-pane[data-plane="${p}"] canvas`)
      const r = c.getBoundingClientRect()
      const s = c.width / r.width
      const d = c.getContext('2d').getImageData(Math.floor((pt[0] - r.left) * s), Math.floor((pt[1] - r.top) * s), 1, 1).data
      return [d[0], d[1], d[2]]
    },
    [plane, x, y]
  )
async function pickFolder(page, path) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.fp-toolbar button', { hasText: '📁' }).first().click()])
  await chooser.setFiles(path)
}
async function dropFiles(page, rels, selector = '.fp-content') {
  await page.evaluate(
    async ([list, sel]) => {
      const dt = new DataTransfer()
      for (const rel of list) dt.items.add(new File([await (await fetch('/' + rel)).blob()], rel.split('/').pop()))
      const target = document.querySelector(sel) ?? document.body
      target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
    },
    [rels, selector]
  )
}
const waitVolume = (page, timeout = 30000) =>
  page.waitForFunction(() => !!window.__med && document.body.dataset.state === 'ready', null, { timeout, polling: 100 }).then(
    () => true,
    () => false
  )

// ---- every sample: opens, paints, no errors -----------------------------------------------------------------
const tops = readdirSync(join(ROOT, SAMPLES))
  .filter((f) => statSync(join(ROOT, SAMPLES, f)).isFile() && !/\.(raw|zraw|img|md)$/i.test(f) && f !== 'DICOMDIR')
  .sort()
// two slices of the series (ct-0001 is above the head: blank by design)
const series = ['ct-series/ct-0011.dcm', 'ct-series/ct-0020.dcm']
for (const f of [...tops, ...series]) {
  const o = await open(f)
  const { page } = o
  const st = await state(page)
  const m = await med(page)
  const headerOnly = await page.locator('[data-med-header-only]').count()
  const name = f.replace(/[\\/]/g, '_')
  if (/^broken\./.test(f)) {
    const msg = await text(page, '.fp-content')
    record(`${f}: a damaged file ends in a message`, st === 'error' || headerOnly > 0 || (m && /cut short|truncat/i.test(msg)), `${st} · ${msg.slice(0, 100)}`)
  } else if (/ct-j2k|missing\.mhd|detached\.nhdr|phantom\.mhd|phantom-z\.mhd|analyze\.hdr/.test(f)) {
    // no image without its codec or data file: the header table
    const rows = await page.locator('.med-tags tr').count()
    const msg = await text(page, '[data-med-header-only]')
    record(`${f}: the header with a reason`, st === 'ready' && headerOnly === 1 && rows > 3, `${rows} rows · ${msg.slice(0, 120)}`)
  } else {
    const visible = m ? Object.keys(m.slices).filter((p) => m.layout === 'tri' || m.layout === 'quad' || m.layout === p) : []
    const paints = []
    for (const p of visible) paints.push(await paint(page, p))
    record(
      `${f}: ready, every visible plane paints`,
      st === 'ready' && !!m && visible.length > 0 && paints.every((x) => x.colours >= 2 && x.ink > 0.01),
      `${m ? `${m.dims.join('×')}×${m.frames} ${m.layout}` : 'no volume'} · ${paints.map((x) => `${x.colours}c ${(x.ink * 100).toFixed(0)}%`).join(', ')}`
    )
  }
  await shot(page, name)
  await finish(f, o)
}

// ---- three planes: slice, W/L drag, colour map, readout, orientation ------------------------------------------
{
  const o = await open('phantom.nii')
  const { page } = o
  const m0 = await med(page)
  record('phantom.nii: three planes with orientation letters', m0.layout === 'tri' && m0.labels.axial.join('') === 'RLAP' && m0.labels.coronal.join('') === 'RLSI' && m0.labels.sagittal.join('') === 'APSI', JSON.stringify(m0.labels))
  const h0 = await hash(page, 'axial')
  await page.evaluate(() => window.__med.setSlice('axial', 50))
  await settle(page)
  const m1 = await med(page)
  const h1 = await hash(page, 'axial')
  record('phantom.nii: a slice change repaints the plane and moves the crosshair', h0 !== h1 && m1.slices.axial === 50 && m1.cursor.join() !== m0.cursor.join(), `slice ${m0.slices.axial} → ${m1.slices.axial}`)
  // the wheel steps the slice too
  const box = await page.locator('.med-pane[data-plane="coronal"] canvas').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const c0 = (await med(page)).slices.coronal
  await page.mouse.wheel(0, 120)
  await settle(page)
  record('phantom.nii: the wheel steps the slice', (await med(page)).slices.coronal !== c0)
  // window/level: right-button drag on the axial pane
  const ab = await page.locator('.med-pane[data-plane="axial"] canvas').boundingBox()
  const w0 = (await med(page)).window
  const hw0 = await hash(page, 'axial')
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(ab.x + ab.width / 2 + 80, ab.y + ab.height / 2 + 40, { steps: 6 })
  await page.mouse.up({ button: 'right' })
  await settle(page)
  const w1 = (await med(page)).window
  const hw1 = await hash(page, 'axial')
  record('phantom.nii: a right-button drag changes window/level and the pixels', (w1.width !== w0.width || w1.center !== w0.center) && hw0 !== hw1, `W ${w0.width.toFixed(1)}/L ${w0.center.toFixed(1)} → W ${w1.width.toFixed(1)}/L ${w1.center.toFixed(1)}`)
  // a window preset from the select
  const opts = await page.locator('select[data-med-window] option').evaluateAll((os) => os.map((x) => x.value))
  await page.selectOption('select[data-med-window]', 'full')
  await settle(page)
  record('phantom.nii: window presets (Auto, Full) apply', opts.includes('auto') && opts.includes('full') && (await hash(page, 'axial')) !== hw1, opts.join(', '))
  // colour maps
  const hc = []
  for (const c of ['hot', 'viridis', 'inverted', 'grey']) {
    await page.selectOption('select[data-med-cmap]', c)
    await settle(page, 100)
    hc.push(await hash(page, 'axial'))
  }
  record('phantom.nii: every colour map repaints', new Set(hc).size === 4)
  await page.selectOption('select[data-med-cmap]', 'hot')
  await settle(page, 100)
  await shot(page, 'phantom-nii-hot')
  await page.selectOption('select[data-med-cmap]', 'grey')
  // hover readout
  const pt = await page.evaluate(() => window.__med.pixelPoint('axial', 40, 48))
  await page.mouse.move(pt[0], pt[1])
  await settle(page, 100)
  const ro = await page.evaluate(() => window.__med.readout())
  record('phantom.nii: the hover readout names voxel, value and RAS position', /^\[\d+, \d+, \d+\] = -?[\d.,]+/.test(ro) && /RAS -?[\d.]+, -?[\d.]+, -?[\d.]+ mm/.test(ro), ro)
  // click moves the crosshair (cursor tool)
  const pt2 = await page.evaluate(() => window.__med.pixelPoint('axial', 20, 30))
  await page.mouse.click(pt2[0], pt2[1])
  await settle(page)
  const m2 = await med(page)
  record('phantom.nii: a click moves the linked crosshair', m2.cursor.join() !== m1.cursor.join(), m2.cursor.join(', '))
  // keyboard: PageDown on the focused pane
  await page.locator('.med-pane[data-plane="axial"]').focus()
  const k0 = (await med(page)).slices.axial
  await page.keyboard.press('ArrowUp')
  await settle(page, 100)
  record('phantom.nii: arrow keys step the slice', (await med(page)).slices.axial !== k0)
  // single plane layout and back
  await page.selectOption('select[data-med-layout]', 'sagittal')
  await settle(page)
  const single = await page.evaluate(() => [...document.querySelectorAll('.med-pane')].filter((p) => !p.hidden && p.offsetWidth > 0).map((p) => p.dataset.plane))
  record('phantom.nii: single-plane layout', single.join() === 'sagittal', single.join())
  await shot(page, 'phantom-nii-sagittal')
  // info panel
  await page.click('button[data-med-info]')
  await settle(page)
  const info = await text(page, '.med-side')
  record('phantom.nii: info panel with dimensions, spacing, data type, orientation and histogram', /80 × 96 × 64|80×96×64/.test(info) && /1\.5/.test(info) && /int16/i.test(info) && /Orientation \(RAS\)/.test(info) && (await page.locator('.med-side canvas').count()) > 0, info.slice(0, 160))
  await shot(page, 'phantom-nii-info')
  await finish('phantom.nii three planes', o)
}

// ---- orientation: the marker (left anterior superior) is top right in the axial plane ----------------------
for (const f of ['ct-rle.dcm', 'phantom-raw.nrrd', 'phantom.mha']) {
  const o = await open(f)
  const { page } = o
  // CT 1000 HU marker: brightest; find the brightest pixel quadrant in the axial plane at the marker's slice
  const res = await page.evaluate(async () => {
    const m = window.__med
    const st = m.state()
    // the marker plane: z = +28 mm; step through axial slices and keep the one with the brightest top-right
    let best = { s: -1, q: '', v: -1 }
    const n = st.dims[2] === 1 ? 1 : null
    const slices = n ?? Number(document.querySelector('.med-pane[data-plane="axial"] input').max) + 1
    for (let s = 0; s < slices; s++) {
      if (slices > 1) m.setSlice('axial', s)
      await new Promise((r) => setTimeout(r, 20))
      const c = document.querySelector('.med-pane[data-plane="axial"] canvas')
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      // quadrant sums of pure white pixels
      const q = { tl: 0, tr: 0, bl: 0, br: 0 }
      for (let y = 0; y < c.height; y += 2)
        for (let x = 0; x < c.width; x += 2) {
          const i = (y * c.width + x) * 4
          if (d[i] > 250 && d[i + 1] > 250) q[(y < c.height / 2 ? 't' : 'b') + (x < c.width / 2 ? 'l' : 'r')]++
        }
      const top = Object.entries(q).sort((a, b) => b[1] - a[1])[0]
      if (top[1] > best.v) best = { s, q: top[0], v: top[1], all: q }
    }
    return best
  })
  record(`${f}: the left-anterior-superior marker shows top right in the axial plane`, res.q === 'tr', JSON.stringify(res))
  await finish(`${f} orientation`, o)
}

// ---- 2×2 with 3D: slices or MIP, MIP rotation --------------------------------------------------------------
{
  const o = await open('phantom-raw.nrrd')
  const { page } = o
  await page.selectOption('select[data-med-layout]', 'quad')
  await page.waitForFunction(() => window.__med.state().three, null, { timeout: 20000 }).catch(() => {})
  await settle(page, 600)
  const mode = await page.evaluate(() => document.querySelector('.med-pane[data-plane="3d"]')?.dataset.mode)
  const canvas3d = await page.evaluate(() => {
    const cs = [...document.querySelectorAll('.med-pane[data-plane="3d"] canvas')].filter((c) => c.width > 0 && c.offsetWidth > 0)
    return cs.length
  })
  record('phantom-raw.nrrd: 2×2 layout shows a 3D pane', (await med(page)).layout === 'quad' && canvas3d > 0, `mode ${mode}`)
  await shot(page, 'quad-3d')
  await page.click('[data-med-mip]')
  await settle(page, 800)
  const p3 = await page.locator('.med-pane[data-plane="3d"]').boundingBox()
  const yaw0 = await page.evaluate(() => document.querySelector('.med-pane[data-plane="3d"]').dataset.mipYaw)
  const img0 = await page.locator('.med-pane[data-plane="3d"]').screenshot()
  await page.mouse.move(p3.x + p3.width / 2, p3.y + p3.height / 2)
  await page.mouse.down()
  await page.mouse.move(p3.x + p3.width / 2 + 90, p3.y + p3.height / 2 + 10, { steps: 6 })
  await page.mouse.up()
  await settle(page, 800)
  const yaw1 = await page.evaluate(() => document.querySelector('.med-pane[data-plane="3d"]').dataset.mipYaw)
  const img1 = await page.locator('.med-pane[data-plane="3d"]').screenshot()
  record('phantom-raw.nrrd: the MIP draws and turns when dragged', yaw0 !== yaw1 && Buffer.compare(img0, img1) !== 0, `yaw ${yaw0} → ${yaw1}`)
  await shot(page, 'quad-mip')
  await finish('phantom-raw.nrrd 3D', o)
}

// ---- time: 4-D NIfTI, multi-frame DICOM, cine ---------------------------------------------------------------
for (const [f, frames] of [['fmri-4d.nii.gz', 6], ['mr-multiframe.dcm', 2], ['us-cine-rgb.dcm', 8]]) {
  const o = await open(f)
  const { page } = o
  const m = await med(page)
  const all = async () => (await Promise.all(['axial', 'coronal', 'sagittal'].map((p) => hash(page, p)))).join()
  const h0 = await all()
  await page.evaluate(() => window.__med.setFrame(1))
  await settle(page, 300)
  const h1 = await all()
  record(`${f}: ${frames} frames, the time slider changes the pixels`, m.frames === frames && (await med(page)).frame === 1 && h0 !== h1, `${m.dims.join('×')}×${m.frames}`)
  if (f === 'mr-multiframe.dcm') record('mr-multiframe.dcm: 12 positions × 2 temporal positions', m.dims[2] === 12, m.dims.join('×'))
  await finish(`${f} frames`, o)
}

// ---- DICOM series from the 📁 folder; the tag search --------------------------------------------------------
{
  const o = await open('ct-series/ct-0020.dcm')
  const { page } = o
  const m0 = await med(page)
  const hint = await text(page, '.fp-toolbar .fp-info')
  await pickFolder(page, join(ROOT, SAMPLES, 'ct-series'))
  await page.waitForFunction(() => window.__med?.state().dims[2] > 1, null, { timeout: 30000 }).catch(() => {})
  await settled(page)
  await settle(page, 300)
  const m1 = await med(page)
  const info = await text(page, '.fp-toolbar .fp-info')
  record('ct-series: 📁 loads the 40 slices as one volume', m0.dims[2] === 1 && m1?.dims.join() === '128,128,40' && /40 files/.test(info), `${hint} → ${info}`)
  // sorted by position: the marker (z = +28) sits in the upper slices, the sagittal/coronal planes show a head
  const p = await paint(page, 'coronal')
  record('ct-series: coronal plane shows the stack', p.ink > 0.05 && p.colours > 3, `${p.colours}c ${(p.ink * 100).toFixed(0)}%`)
  // CT presets
  const opts = await page.locator('select[data-med-window] option').evaluateAll((os) => os.map((x) => x.textContent))
  record('ct-series: file windows and CT presets (brain, lung, bone, abdomen)', ['SOFT TISSUE', 'LUNG', 'Brain', 'Lung', 'Bone', 'Abdomen'].every((n) => opts.some((t) => t.includes(n))), opts.join(' | '))
  await page.selectOption('select[data-med-window]', { index: opts.findIndex((t) => t.startsWith('Bone')) })
  await settle(page)
  await shot(page, 'ct-series-bone')
  // tags
  await page.click('button[data-med-info]')
  await page.click('button[data-med-tags]')
  await settle(page)
  const all = await page.locator('.med-side .med-tags tr').count()
  await page.fill('.med-side input[data-med-search]', 'window')
  await settle(page)
  const hits = await page.locator('.med-side .med-tags tr').count()
  const rows = await text(page, '.med-side .med-tags')
  record('ct-series: the tag search filters the table', all > 40 && hits < all && hits >= 3 && /WindowCenter/.test(rows) && /WindowWidth/.test(rows), `${all - 1} → ${hits - 1} rows`)
  await page.fill('.med-side input[data-med-search]', 'FP PHANTOM')
  await settle(page)
  record('ct-series: private tags and sequences are listed', /FP PHANTOM/.test(await text(page, '.med-side .med-tags')))
  await shot(page, 'ct-series-tags')
  await finish('ct-series companions', o)
}

// ---- DICOMDIR through the panel ----------------------------------------------------------------------------
{
  const o = await newPage({ viewport: { width: 1100, height: 800 } })
  const { page } = o
  await page.goto(`${base}/harness?panel=1&entry=${encodeURIComponent('panel/main.ts')}&theme=dark&locale=en`)
  await settled(page)
  await page.setInputFiles('#fp-panel-folder', join(ROOT, SAMPLES))
  await page.waitForSelector('.fp-panel-list button')
  const listed = await text(page, '.fp-panel-list .p')
  record('panel: the medical folder lists DICOMDIR, .dcm, .nii.gz, .nrrd, .mhd', /DICOMDIR/.test(listed) && /\.nii\.gz/.test(listed) && /ct-rle\.dcm/.test(listed) && /\.mhd/.test(listed), listed.slice(0, 160))
  await page.locator('.fp-panel-list button', { hasText: 'DICOMDIR' }).first().click()
  await settled(page)
  await page.waitForSelector('[data-med-dir-open]', { timeout: 20000 }).catch(() => {})
  const entries = await text(page, '.med-dir')
  const n = await page.locator('[data-med-dir-open]').count()
  record('panel: DICOMDIR lists patient, study, series and images', /PATIENT/.test(entries) && /STUDY/.test(entries) && /SERIES/.test(entries) && n >= 2, `${n} openable · ${entries.slice(0, 120)}`)
  await shot(page, 'dicomdir-list')
  await page.locator('[data-med-dir-open]').first().click()
  const ok = await waitVolume(page)
  const m = await med(page)
  record('panel: a DICOMDIR series opens from the folder (10 slices)', ok && m?.dims.join() === '64,64,10', m ? m.dims.join('×') : 'no volume')
  await shot(page, 'dicomdir-series')
  await page.click('[data-med-back]')
  await settled(page)
  record('panel: back to the DICOMDIR list', (await page.locator('[data-med-dir-open]').count()) === n)
  await finish('panel DICOMDIR', o)
}

// ---- side data files: missing, then given -------------------------------------------------------------------
{
  const o = await open('missing.mhd')
  const miss = await o.page.locator('[data-med-missing]').getAttribute('data-med-missing')
  const msg = await text(o.page, '[data-med-header-only]')
  record('missing.mhd: the header and a hint naming missing.raw', miss === 'missing.raw' && /📁/.test(msg), msg.slice(0, 120))
  record('missing.mhd: one 📁 button', (await o.page.locator('.fp-toolbar button', { hasText: '📁' }).count()) === 1)
  await shot(o.page, 'missing-mhd')
  await finish('missing.mhd', o)
}
for (const [f, how, data] of [['detached.nhdr', 'folder', null], ['phantom.mhd', 'drop', 'phantom.raw'], ['phantom-z.mhd', 'drop', 'phantom-z.zraw'], ['analyze.hdr', 'drop', 'analyze.img']]) {
  const o = await open(f)
  const { page } = o
  const before = await page.locator('[data-med-header-only]').count()
  if (how === 'folder') await pickFolder(page, join(ROOT, SAMPLES))
  // WebKit's synthetic DragEvent carries no files: there the data file comes from the 📁 folder
  else if (engine === 'webkit') await pickFolder(page, join(ROOT, SAMPLES))
  else await dropFiles(page, [`${SAMPLES}/${data}`])
  const ok = await waitVolume(page)
  const m = await med(page)
  const p = ok ? await paint(page, 'axial') : { colours: 0, ink: 0 }
  record(`${f}: header only, then the image once its data file is given (${how === 'drop' && engine === 'webkit' ? 'folder' : how})`, before === 1 && ok && p.colours > 2, m ? `${m.dims.join('×')} ${p.colours}c` : 'no volume')
  await shot(page, `${f.replace('.', '-')}-with-data`)
  await finish(`${f} with data`, o)
}

// ---- text-mode routing -------------------------------------------------------------------------------------
for (const [f, want] of [['detached.nhdr', 'nhdr'], ['phantom.mhd', 'mhd'], ['phantom-ascii.nrrd', 'nrrd'], ['missing.mhd', 'mhd']]) {
  const o = await open(f)
  const badge = (await text(o.page, '.fp-badge')).trim().toLowerCase()
  record(`${f}: opened through the text editor as .${want}`, o.route?.kind === 'text' && badge === want && (await state(o.page)) === 'ready', `${o.route?.kind} · badge ${badge}`)
  await finish(`${f} text route`, o)
}
{
  const o = await open('phantom-raw.nrrd')
  record('phantom-raw.nrrd: binary NRRD goes to the bytes editor', o.route?.kind === 'bytes' && o.route?.suffix === '.nrrd', JSON.stringify(o.route))
  await finish('phantom-raw.nrrd route', o)
}

// ---- unsupported codec ------------------------------------------------------------------------------------
{
  const o = await open('ct-j2k.dcm')
  const msg = await text(o.page, '[data-med-header-only]')
  record('ct-j2k.dcm: JPEG 2000 named as unsupported, tags shown', /JPEG 2000/.test(msg) && (await o.page.locator('.med-tags tr').count()) > 10, msg.slice(0, 120))
  await finish('ct-j2k.dcm message', o)
}

// ---- phone layout, Korean and light ---------------------------------------------------------------------
{
  const o = await open('phantom.nii.gz', { viewport: { width: 390, height: 800 }, mobile: true })
  const { page } = o
  const m = await med(page)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  record('phantom.nii.gz (390 px): one plane, no sideways scrolling', m && m.layout !== 'tri' && overflow <= 1, `layout ${m?.layout} · overflow ${overflow}`)
  await shot(page, 'phone')
  await finish('phone layout', o)
}
{
  const o = await open('phantom.mha', { theme: 'light', locale: 'ko' })
  const { page } = o
  const title = await text(page, '.med-pane[data-plane="axial"] .med-title')
  const tb = await text(page, '.fp-toolbar')
  record('phantom.mha (ko, light): Korean labels', /축상면/.test(title) && /정보/.test(tb), title)
  await shot(page, 'ko-light')
  await finish('ko light', o)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, results }, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed (${engine})`)
await browser.close()
server.close()
process.exit(failed.length ? 1 : 0)
