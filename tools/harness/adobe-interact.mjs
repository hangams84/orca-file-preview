// Photoshop and Illustrator previews in the browser harness (Orca-like CSP, mock host):
//  - sample.psd: stored composite, layers panel (groups, text, blend mode), a visibility toggle recomposites
//    (the sun disappears, the hidden layer appears), Reset returns to the stored composite; Info shows ICC/XMP
//  - sample-no-composite.psd: composited from the layers, close to sample.psd's stored composite
//  - sample.psb, sample-16bit.psd, sample-cmyk.psd, sample-lab.psd: open, colour mode and depth in Info
//  - sample.ai: two artboards drawn by pdf.js; Info lists fonts, swatches and the XMP thumbnail
//  - sample-textroute.ai (Orca's text route): metadata survives; "Open the original file…" with the same
//    file draws the artboards; a different file is shown with a note
//  - sample-ps.ai: the %AI7_Thumbnail preview and the layers/fonts from the PostScript comments
//  - broken.psd / broken.ai: friendly errors; phone width: the layers panel is a drawer
//  - every page: no page errors, no CSP violations
// Screenshots and results.json go to --out (default .orca/adobe-interact).
//
//   node tools/harness/adobe-interact.mjs [--out dir] [--locale en|ko]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/adobe-interact')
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
  const path = `samples/${file}`
  const route = orcaRoute(ROOT, 'plugin', path)
  await page.goto(`${base}/harness?file=${encodeURIComponent(path)}&theme=${theme}&locale=${locale}${routeQuery(route)}`)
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
const tab = (page, text) => page.locator('.adb-tabs button', { hasText: text }).first().click()
/** RGBA at document pixel (x, y) of the displayed Photoshop canvas. */
const px = (page, x, y) =>
  page.evaluate(([x, y]) => Array.from(document.querySelector('canvas[data-source]').getContext('2d').getImageData(x, y, 1, 1).data), [x, y])
const source = (page) => page.evaluate(() => document.querySelector('canvas[data-source]')?.dataset.source ?? null)
const near = (a, b, tol = 24) => a.every((v, i) => Math.abs(v - b[i]) <= tol)
const waitSource = (page, s) => page.waitForFunction((s) => document.querySelector('canvas[data-source]')?.dataset.source === s, s, { timeout: 10000, polling: 50 })
const eye = (page, layer) => page.locator(`.psd-row[data-layer="${layer}"] .psd-eye`).click()

// ---- sample.psd ------------------------------------------------------------------------------------------
let storedPixels = null
{
  const { page, errors, state } = await open('sample.psd')
  record('sample.psd: ready', state === 'ready', state)
  record('sample.psd: stored composite shown', (await source(page)) === 'stored')
  const names = await page.$$eval('.psd-row', (rows) => rows.map((r) => r.dataset.layer))
  record('sample.psd: layers panel lists 8 layers top first', names.length === 8 && names[0] === 'Title' && names.at(-1) === 'Background', names.join(', '))
  const sub = await page.$$eval('.psd-row', (rows) => rows.map((r) => r.textContent))
  record('sample.psd: text layer shows its text, multiply layer its blend mode and opacity', sub.some((t) => t.includes('DEMO 2026')) && sub.some((t) => /multiply · 60%/.test(t)))
  record('sample.psd: hidden layer marked hidden', (await page.locator('.psd-row[data-layer="Hidden note"] .psd-eye').getAttribute('aria-pressed')) === 'false')
  storedPixels = await page.evaluate(() => {
    const c = document.querySelector('canvas[data-source]')
    return { w: c.width, h: c.height, d: Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data) }
  })
  const sunBefore = await px(page, 386, 86)
  record('sample.psd: sun is yellow', near(sunBefore, [255, 209, 38, 255]), sunBefore.join(','))
  await shot(page, 'psd-stored')
  await eye(page, 'Sun')
  await waitSource(page, 'layers')
  const sunAfter = await px(page, 386, 86)
  record('sample.psd: hiding the sun recomposites (sky shows through)', !near(sunAfter, sunBefore) && sunAfter[2] > 200, sunAfter.join(','))
  await eye(page, 'Hidden note')
  await page.waitForTimeout(200)
  const red = await px(page, 60, 60)
  record('sample.psd: showing the hidden layer paints it', near(red, [230, 26, 26, 255], 30), red.join(','))
  const noteText = await page.locator('.adb-note').textContent()
  record('sample.psd: note explains the recomposite with a Reset button', /Recomposited/.test(noteText) && (await page.locator('.adb-note button', { hasText: 'Reset' }).count()) === 1, noteText)
  await shot(page, 'psd-toggled')
  await page.locator('.adb-note button', { hasText: 'Reset' }).click()
  await waitSource(page, 'stored')
  record('sample.psd: Reset returns to the stored composite', near(await px(page, 386, 86), sunBefore, 2))
  // collapse the group
  await page.locator('.psd-row[data-layer="Scenery"] .psd-caret').click()
  record('sample.psd: group collapses', !(await page.locator('.psd-row[data-layer="Sun"]').isVisible()))
  await tab(page, 'Info')
  const info = await page.locator('.adb-info').textContent()
  record('sample.psd: Info shows mode, depth, resolution, ICC profile, layers, XMP creator', /RGB/.test(info) && /8 bits\/channel/.test(info) && /144 ppi/.test(info) && /Demo sRGB/.test(info) && /Demo Image Tool 1\.0/.test(info) && /Text layers/.test(info), info.slice(0, 300))
  await shot(page, 'psd-info')
  await finish('sample.psd', page, errors)
}

// ---- sample-no-composite.psd ----------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('sample-no-composite.psd', { theme: 'light' })
  record('sample-no-composite.psd: ready', state === 'ready', state)
  record('sample-no-composite.psd: composited from layers', (await source(page)) === 'layers')
  const note = await page.locator('.adb-note').textContent()
  record('sample-no-composite.psd: note names "Maximize Compatibility"', /Maximize Compatibility/.test(note), note)
  const mine = await page.evaluate(() => {
    const c = document.querySelector('canvas[data-source]')
    return Array.from(c.getContext('2d').getImageData(0, 0, c.width, c.height).data)
  })
  let diff = 0
  for (let i = 0; i < mine.length; i++) diff += Math.abs(mine[i] - storedPixels.d[i])
  const mean = diff / mine.length
  record('sample-no-composite.psd: own composite matches the stored one of sample.psd', mean < 3, `mean abs diff ${mean.toFixed(2)}`)
  await shot(page, 'psd-no-composite')
  await finish('sample-no-composite.psd', page, errors)
}

// ---- other Photoshop variants --------------------------------------------------------------------------------
for (const [file, expect] of [
  ['sample.psb', /Photoshop Large Document \(PSB\)/],
  ['sample-16bit.psd', /16 bits\/channel/],
  ['sample-cmyk.psd', /CMYK/],
  ['sample-lab.psd', /Lab/]
]) {
  const { page, errors, state } = await open(file)
  record(`${file}: ready`, state === 'ready', state)
  const c = await px(page, 5, 5)
  record(`${file}: picture painted`, c[3] === 255, c.join(','))
  await shot(page, file.replace(/\W/g, '_'))
  await tab(page, 'Info')
  const info = await page.locator('.adb-info').textContent()
  record(`${file}: Info names the variant`, expect.test(info), info.slice(0, 200))
  await finish(file, page, errors)
}

// ---- sample.ai -----------------------------------------------------------------------------------------------
{
  const { page, errors, state, route } = await open('sample.ai')
  record('sample.ai: bytes route, ready', route.kind === 'bytes' && state === 'ready', `${route.kind} ${state}`)
  await page.waitForFunction(() => document.querySelectorAll('.fp-pdf-page.drawn').length >= 1, null, { timeout: 20000 })
  const pages = await page.$$eval('.fp-pdf-page', (p) => p.map((e) => e.getAttribute('aria-label')))
  record('sample.ai: two artboards', pages.length === 2 && pages[0] === 'Artboard 1', pages.join(', '))
  const ink = await page.evaluate(() => {
    const c = document.querySelector('.fp-pdf-page canvas')
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 28) if (d[i] < 200 && d[i + 2] > 150) n++
    return n
  })
  record('sample.ai: first artboard painted (blue band)', ink > 100, `${ink} blue samples`)
  record('sample.ai: toolbar counts artboards', /2 artboards/.test(await page.locator('.fp-info').textContent()))
  await shot(page, 'ai-artboards')
  await tab(page, 'Info')
  const info = await page.locator('.adb-info').textContent()
  record('sample.ai: Info lists creator, fonts, swatches', /Demo Illustrator-compatible Writer/.test(info) && /Helvetica/.test(info) && /Demo Red/.test(info) && /Demo Leaf/.test(info), info.slice(0, 200))
  const thumb = await page.$eval('.adb-info img.adb-thumb', (i) => i.decode().then(() => i.naturalWidth).catch(() => 0))
  record('sample.ai: XMP thumbnail decodes', thumb === 256, String(thumb))
  await shot(page, 'ai-info')
  await finish('sample.ai', page, errors)
}

// ---- sample-textroute.ai --------------------------------------------------------------------------------------
for (const pick of ['sample-textroute.ai', 'sample.ai']) {
  const { page, errors, state, route } = await open('sample-textroute.ai', { theme: 'light' })
  record(`text route (${pick}): text route, ready`, route.kind === 'text' && state === 'ready', `${route.kind} ${state}`)
  record(`text route (${pick}): generic encoding notice not shown`, await page.locator('.fp-notice').isHidden())
  const note = await page.locator('.adb-note').textContent()
  record(`text route (${pick}): lossy note with the original-file button`, /handed this file over as text/.test(note) && (await page.locator('.adb-note button', { hasText: 'Open the original file' }).count()) === 1, note.slice(0, 120))
  const info = await page.locator('.adb-info').textContent()
  record(`text route (${pick}): XMP survives (creator, artboards, swatches)`, /Demo Illustrator-compatible Writer/.test(info) && /Demo Red/.test(info), info.slice(0, 160))
  const thumb = await page.$eval('.adb-info img.adb-thumb', (i) => i.decode().then(() => i.naturalWidth).catch(() => 0))
  record(`text route (${pick}): XMP thumbnail decodes`, thumb === 256, String(thumb))
  if (pick === 'sample-textroute.ai') await shot(page, 'ai-textroute')
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.adb-note button', { hasText: 'Open the original file' }).click()
  await (await chooser).setFiles(join(ROOT, 'samples', pick))
  await page.waitForFunction(() => document.querySelectorAll('.fp-pdf-page.drawn').length >= 1, null, { timeout: 20000 })
  const n = await page.locator('.fp-pdf-page').count()
  record(`text route (${pick}): the original's artboards are drawn`, n === 2, String(n))
  await page.waitForFunction(() => /file/.test(document.querySelector('.adb-note:not([hidden])')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => {})
  const after = await page.locator('.adb-note').textContent()
  record(
    `text route (${pick}): note says ${pick === 'sample.ai' ? 'the file differs' : 'read again from the original'}`,
    pick === 'sample.ai' ? /differs/.test(after) : /Read again from the original file/.test(after),
    after
  )
  await shot(page, pick === 'sample.ai' ? 'ai-textroute-other' : 'ai-textroute-recovered')
  await finish(`text route (${pick})`, page, errors)
}

// ---- sample-ps.ai ---------------------------------------------------------------------------------------------
{
  const { page, errors, state, route } = await open('sample-ps.ai', { theme: 'light' })
  record('sample-ps.ai: ready', state === 'ready', `${route.kind} ${state}`)
  const note = await page.locator('.adb-note').textContent()
  record('sample-ps.ai: says PostScript rendering is not supported', /not supported/.test(note), note)
  const c = await page.evaluate(() => {
    const cv = document.querySelector('.adb-scroll canvas')
    const g = cv.getContext('2d')
    return [Array.from(g.getImageData(87, 25, 1, 1).data), Array.from(g.getImageData(60, 70, 1, 1).data), cv.width, cv.height]
  })
  record('sample-ps.ai: thumbnail decoded (yellow sun, blue band, 120×90)', near(c[0], [255, 204, 0, 255], 30) && near(c[1], [0, 102, 204, 255], 30) && c[2] === 120 && c[3] === 90, JSON.stringify(c))
  await shot(page, 'ai-ps')
  await tab(page, 'Info')
  const info = await page.locator('.adb-info').textContent()
  record('sample-ps.ai: Info lists layers, fonts and the bounding box', /Background/.test(info) && /Artwork/.test(info) && /Helvetica-Bold/.test(info) && /0 0 400 300/.test(info), info.slice(0, 200))
  await shot(page, 'ai-ps-info')
  await finish('sample-ps.ai', page, errors)
}

// ---- broken files -----------------------------------------------------------------------------------------------
for (const file of ['broken.psd', 'broken.ai']) {
  const { page, errors, state } = await open(file)
  const text = await page.locator('.fp-state').textContent()
  record(`${file}: friendly error`, state === 'error' && /Cannot preview this file/.test(text) && !/at \w+ \(/.test(text), text.slice(0, 160))
  await shot(page, file.replace(/\W/g, '_'))
  // a refusal is logged as a warning, not an error
  await finish(file, page, errors)
}

// ---- phone width -----------------------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('sample.psd', { theme: 'light', context: phone })
  record('phone: ready', state === 'ready', state)
  record('phone: layers drawer closed at first', await page.locator('.psd-side').isHidden())
  await page.locator('.fp-toolbar button', { hasText: 'Layers' }).click()
  record('phone: Layers opens the drawer', await page.locator('.psd-side').isVisible())
  await shot(page, 'psd-phone-layers')
  const box = await page.locator('.psd-side').boundingBox()
  record('phone: drawer fits the screen', box && box.x >= 0 && box.x + box.width <= 391, JSON.stringify(box))
  await finish('phone', page, errors)
}

await browser.close()
server.close()
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed → ${OUT}`)
process.exitCode = failed.length ? 1 : 0
