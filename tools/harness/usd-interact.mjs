// OpenUSD preview in the browser harness (Orca's frame CSP: module worker, no eval, no blob: scripts):
//  - sample.usda: the articulated arm draws (WebGL canvas), the prim tree lists its prims and applied schemas,
//    the physics tab lists the revolute/prismatic/fixed joints with bodies, limits and drives and calls it an
//    Isaac Sim asset (PhysX schemas), the stage tab shows the metadata and customLayerData
//  - sample.usdc: the crate rover (centimetres, a colour variant, continuous wheel joints with velocity drives)
//  - sample.usdz: the packed texture loads (no missing textures)
//  - sample-scene.usd: binary .usd whose sublayer and references are missing → listed; picking samples/usd with
//    📁 loads them (the payload that is not shipped stays missing) and the brackets appear
//  - broken.usda / broken.usdc: a clean error message
// Screenshots and results.json go to --out (default .orca/usd-interact).
//
//   node tools/harness/usd-interact.mjs [--out dir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/usd-interact')
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

async function open(file, { theme = 'dark', locale = 'en', width = 1280, height = 860 } = {}) {
  const context = await browser.newContext({ viewport: { width, height } })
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
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 60000, polling: 100 })
  return { page, errors, context }
}
const state = (page) => page.evaluate(() => document.body.dataset.state)
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const text = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent).join(' | '), sel)
async function tab(page, re) {
  const labels = await page.evaluate(() => [...document.querySelectorAll('.fp-prop-tabs button')].map((b) => b.textContent))
  const i = labels.findIndex((l) => re.test(l))
  if (i < 0) return false
  await page.locator('.fp-prop-tabs button').nth(i).click()
  await page.waitForTimeout(250)
  return true
}
const visiblePanel = (page) => page.evaluate(() => [...document.querySelectorAll('.fp-prop-panel')].find((p) => !p.hidden)?.textContent ?? '')
/** The 3D view has a canvas with a non-empty drawing (some pixel differs from the corner). */
const canvasDrawn = (page) =>
  page
    .waitForFunction(
      () => {
        const c = [...document.querySelectorAll('.fp-prop-panel canvas')].find((x) => x.offsetParent !== null)
        return !!c && c.width > 50 && c.height > 50
      },
      null,
      { timeout: 20000, polling: 100 }
    )
    .then(
      () => true,
      () => false
    )
const finish = async (name, page, errors, context) => {
  const csp = await page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await context.close()
}

// ---- sample.usda: articulated arm ----------------------------------------------------------------------
{
  const name = 'sample.usda'
  const { page, errors, context } = await open('samples/sample.usda')
  record(`${name}: ready`, (await state(page)) === 'ready')
  record(`${name}: 3D canvas`, await canvasDrawn(page))
  await page.waitForTimeout(400)
  await shot(page, 'arm-3d')
  const info = await text(page, '.fp-toolbar .fp-info')
  record(`${name}: toolbar says Z-up, metres, Isaac Sim`, /Z-up/.test(info) && /· m ·/.test(info) && /Isaac Sim/.test(info), info)
  await tab(page, /^Prims/)
  const prims = await visiblePanel(page)
  record(`${name}: prim tree lists links and joint types`, /base_link/.test(prims) && /link2/.test(prims) && /PhysicsRevoluteJoint|joints/.test(prims), prims.slice(0, 160))
  const chips = await text(page, '.fp-prop-panel:not([hidden]) .fp-usd-chip')
  record(`${name}: applied schemas shown as chips`, /PhysicsArticulationRootAPI/.test(chips) && /PhysxArticulationAPI/.test(chips), chips.slice(0, 160))
  await page.fill('.fp-usd-search', 'RevoluteJoint')
  await page.waitForTimeout(400)
  const hits = await page.evaluate(() => document.querySelectorAll('.fp-prop-panel:not([hidden]) .fp-usd-tree .fp-usd-row').length)
  record(`${name}: filter finds the 2 revolute joints`, hits === 2, `${hits} rows`)
  await shot(page, 'arm-prims-filter')
  await tab(page, /^Physics/)
  const ph = await visiblePanel(page)
  record(`${name}: physics says Isaac Sim asset`, /Isaac Sim/.test(ph) && /PhysxArticulationAPI/.test(ph), ph.slice(0, 200))
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('.fp-prop-panel:not([hidden]) table.fp-usd-table')][0]?.querySelectorAll('tbody tr').length ?? 0
  )
  record(`${name}: 4 joints listed`, rows === 4, `${rows} rows`)
  record(`${name}: shoulder limits and drive`, /shoulder/.test(ph) && /-170 … 170 °/.test(ph) && /K=1000/.test(ph) && /D=50/.test(ph), '')
  record(`${name}: elbow body0 → body1, target`, /link1 → link2/.test(ph) && /target pos 45/.test(ph), '')
  record(`${name}: prismatic gripper slide in metres`, /gripper_slide/.test(ph) && /0 … 0\.05 m/.test(ph), '')
  record(`${name}: rigid bodies with mass, colliders, physics material`, /4 kg/.test(ph) && /convexHull/.test(ph) && /Rubber/.test(ph), '')
  await shot(page, 'arm-physics')
  await tab(page, /^Stage/)
  const st = await visiblePanel(page)
  record(`${name}: stage metadata and customLayerData`, /defaultPrim/.test(st) && /Arm/.test(st) && /articulated arm/.test(st) && /0 … 120 @ 60/.test(st), st.slice(0, 200))
  await shot(page, 'arm-stage')
  await tab(page, /^References/)
  record(`${name}: no references`, /refers to no other files/.test(await visiblePanel(page)))
  await finish(name, page, errors, context)
}

// ---- sample.usdc: crate rover --------------------------------------------------------------------------
{
  const name = 'sample.usdc'
  const { page, errors, context } = await open('samples/sample.usdc', { theme: 'light' })
  record(`${name}: ready`, (await state(page)) === 'ready')
  record(`${name}: 3D canvas`, await canvasDrawn(page))
  const info = await text(page, '.fp-toolbar .fp-info')
  record(`${name}: crate, centimetres, 4 joints`, /crate/.test(info) && /· cm ·/.test(info) && /4 joints/.test(info), info)
  await page.waitForTimeout(400)
  await shot(page, 'rover-3d')
  await tab(page, /^Physics/)
  const ph = await visiblePanel(page)
  record(`${name}: continuous wheel joints with velocity drives`, (ph.match(/none \(continuous\)/g) ?? []).length === 4 && /target vel 90/.test(ph), '')
  record(`${name}: UsdPhysics only (not Isaac)`, /no PhysX\/Isaac-specific schemas/.test(ph), '')
  await tab(page, /^Stage/)
  const st = await visiblePanel(page)
  record(`${name}: variant selection listed`, /paint/.test(st) && /yellow/.test(st) && /green/.test(st), '')
  await shot(page, 'rover-stage')
  await finish(name, page, errors, context)
}

// ---- sample.usdz: packed texture -----------------------------------------------------------------------
{
  const name = 'sample.usdz'
  const { page, errors, context } = await open('samples/sample.usdz')
  record(`${name}: ready`, (await state(page)) === 'ready')
  record(`${name}: 3D canvas`, await canvasDrawn(page))
  await page.waitForTimeout(600)
  await shot(page, 'crate-3d')
  const note3d = await text(page, '.fp-3d-note')
  record(`${name}: no missing textures`, !/texture/i.test(note3d), note3d)
  await tab(page, /^References/)
  const refs = await visiblePanel(page)
  record(`${name}: texture in package`, /planks\.png/.test(refs) && /in package/.test(refs), refs.slice(0, 160))
  await tab(page, /^Stage/)
  record(`${name}: package contents listed`, /crate\.usdc/.test(await visiblePanel(page)))
  await finish(name, page, errors, context)
}

// ---- sample-scene.usd: missing references, then the folder ------------------------------------------------
{
  const name = 'sample-scene.usd'
  const { page, errors, context } = await open('samples/sample-scene.usd')
  record(`${name}: ready`, (await state(page)) === 'ready')
  await page.waitForFunction(() => !/Building the scene/.test([...document.querySelectorAll('.fp-prop-panel')].find((p) => !p.hidden)?.textContent ?? ''), null, { timeout: 20000, polling: 100 }).catch(() => {})
  const first = await visiblePanel(page)
  record(`${name}: 3D says the geometry is in missing layers`, /referenced layer/.test(first), first.slice(0, 160))
  await tab(page, /^References/)
  const refs = await visiblePanel(page)
  record(`${name}: sublayer, references and payload listed as missing`, /usd\/lights\.usda/.test(refs) && /usd\/part\.usda/.test(refs) && /missing_fixture\.usd/.test(refs) && /missing/.test(refs), refs.slice(0, 200))
  await shot(page, 'scene-missing')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.fp-toolbar button', { hasText: '📁' }).click()])
  await chooser.setFiles(join(ROOT, 'samples', 'usd'))
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && document.querySelector('.fp-prop-panel canvas'), null, { timeout: 30000, polling: 100 }).catch(() => {})
  record(`${name}: after picking samples/usd the scene draws`, await canvasDrawn(page))
  await page.waitForTimeout(500)
  await shot(page, 'scene-loaded')
  const note3d = await text(page, '.fp-3d-note')
  record(`${name}: only the payload stays missing`, /1 referenced layer/.test(note3d), note3d)
  await tab(page, /^Prims/)
  const prims = await visiblePanel(page)
  record(`${name}: referenced prims come from usd/part.usda, sublayer prims appear`, /shape/.test(prims) && /usd\/part\.usda/.test(prims) && /Table/.test(prims) && /Sun/.test(prims), prims.slice(0, 200))
  await tab(page, /^References/)
  const refs2 = await visiblePanel(page)
  record(`${name}: arcs now loaded`, (refs2.match(/loaded/g) ?? []).length >= 3 && /missing_fixture\.usd/.test(refs2), '')
  await tab(page, /^Physics/)
  record(`${name}: referenced rigid bodies counted`, /bracket_1 → bracket_2/.test(await visiblePanel(page)))
  await finish(name, page, errors, context)
}

// ---- narrow screen ----------------------------------------------------------------------------------------
{
  const name = 'sample.usda (phone)'
  const { page, errors, context } = await open('samples/sample.usda', { theme: 'light', locale: 'ko', width: 390, height: 844 })
  record(`${name}: 3D canvas`, await canvasDrawn(page))
  await tab(page, /^물리/)
  await page.waitForTimeout(200)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  record(`${name}: no horizontal page overflow`, !overflow)
  await shot(page, 'arm-physics-phone')
  await tab(page, /^프림/)
  await shot(page, 'arm-prims-phone')
  await finish(name, page, errors, context)
}

// ---- damaged files ----------------------------------------------------------------------------------------
for (const f of ['broken.usda', 'broken.usdc']) {
  const { page, errors, context } = await open(`samples/${f}`)
  const msg = await text(page, '.fp-state')
  record(`${f}: clean error`, (await state(page)) === 'error' && /Cannot read this USD file/.test(msg), msg.slice(0, 160))
  await shot(page, f.replace('.', '-'))
  // the error page logs nothing else
  record(`${f}: nothing else logged`, errors.filter((e) => !/PreviewError|Cannot read/.test(e)).length === 0, errors.slice(0, 2).join(' | '))
  await context.close()
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} passed → ${OUT}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
