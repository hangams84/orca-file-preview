// Interaction checks for the Altium Designer preview (editor/renderers/altium.ts), beyond run.mjs:
//  - every sample in samples/altium opens the way Orca routes it (binary documents as bytes, projects and the
//    ASCII schematic as text), settles, shows no page errors, no CSP violations and sends no request out;
//    damaged files end in a friendly error
//  - schematic: components and nets tables, a row click selects and focuses, a click on the drawing inspects
//    the component under the pointer, zoom buttons; Korean UI; a phone-width layout without overflow
//  - hierarchy: with the project folder given (📁), a sheet symbol click offers its sheet, which opens over
//    the view and goes back
//  - libraries: symbol list, part and display-mode switches change the drawing, pins table; the integrated
//    library opens a linked footprint
//  - board: layer panel toggles change the picture, flip, components and nets tables, net highlight
//  - footprint library: list, pads table; project page: documents, hierarchy from the structure file, opening a
//    sheet from the folder; output job, structure and harness pages
// Screenshots and results.json go to --out (default .orca/altium-interact[-webkit]).
//
//   node tools/harness/altium-interact.mjs [--out dir] [--engine webkit]
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/altium-interact${engine === 'webkit' ? '-webkit' : ''}`)
mkdirSync(OUT, { recursive: true })
const SAMPLES = 'samples/altium'
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = engine === 'webkit' ? await (await import('playwright-core')).webkit.launch({ headless: true }) : await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: engine === 'chromium', hasTouch: true })
for (const c of [context, phone])
  await c.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  })

const settled = (page, timeout = 60000) => page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout, polling: 100 })
async function open(name, { theme = 'dark', locale = 'en', ctx = context } = {}) {
  const page = await ctx.newPage()
  const errors = []
  const outside = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    const t = m.text()
    if (/Content Security Policy|Refused to/i.test(t)) errors.push(`CSP: ${t}`)
    else if (m.type() === 'error' && !/Failed to load resource/.test(t)) errors.push(t)
  })
  page.on('request', (r) => {
    const u = r.url()
    if (!u.startsWith(base) && !/^(blob|data|about):/.test(u)) outside.push(u)
  })
  const file = `${SAMPLES}/${name}`
  const route = orcaRoute(ROOT, 'plugin', file)
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(route)}`)
  await settled(page)
  await page.waitForTimeout(300)
  return { page, errors, outside, route }
}
async function finish(name, { page, errors, outside }) {
  const csp = await page.evaluate(() => window.__csp ?? [])
  record(`${name}: no page errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' / '))
  record(`${name}: no request leaves the page`, outside.length === 0, outside.slice(0, 3).join(' / '))
  await page.close()
}
const state = (page) => page.evaluate(() => document.body.dataset.state)
const text = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent ?? '').join(' | '), sel)
const info = (page) => text(page, '.fp-toolbar .fp-info')
const shot = async (page, name, sel = '.kc-stage') => {
  const loc = page.locator(sel).last()
  const buf = await loc.screenshot()
  if (name) writeFileSync(join(OUT, `${name}.png`), buf)
  return buf
}
const differs = (a, b) => Buffer.compare(a, b) !== 0
const tbButton = (page, label) => page.locator('.fp-toolbar button', { hasText: label }).first()
const drawerTab = (page, id) => page.locator(`.al-drawer [data-tab="${id}"]`).last()
const inspectorTitle = (page) => text(page, '.al-drawer:not([hidden]) .al-body h4')
async function openDrawer(page, tab) {
  if (await page.locator('.al-drawer[hidden]').count()) await page.locator('.fp-toolbar button', { hasText: /Panel|패널/ }).first().click()
  await drawerTab(page, tab).click()
  await page.waitForTimeout(150)
}
async function clickRow(page, cell) {
  await page.locator('.al-drawer .al-tbl tr.al-click', { has: page.locator('td', { hasText: new RegExp(`^${cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).first().click()
  await page.waitForTimeout(300)
}
async function clickStageCentre(page) {
  const b = await page.locator('.kc-stage').last().boundingBox()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForTimeout(200)
}
async function pickFolder(page) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tbButton(page, '📁').click()])
  await chooser.setFiles(join(ROOT, SAMPLES))
  await page.waitForTimeout(400)
}

// ---- every sample opens as Orca routes it ----------------------------------------------------------
const EXPECT_KIND = { prjpcb: 'text', outjob: 'text', prjpcbstructure: 'text', harness: 'text' }
for (const f of readdirSync(join(ROOT, SAMPLES)).sort()) {
  if (f.endsWith('.md')) continue
  const o = await open(f)
  const s = await state(o.page)
  const ext = f.split('.').pop().toLowerCase()
  const want = f.startsWith('broken.') ? 'error' : 'ready'
  // broken.PrjPcb holds NUL bytes: Orca keeps it in its Source view (no bytes editor takes .PrjPcb); the
  // preview still refuses it when it gets it
  const kind = f === 'broken.PrjPcb' ? undefined : f === 'Demo-Ascii.SchDoc' ? 'text' : EXPECT_KIND[ext] ?? 'bytes'
  record(`${f}: routed as ${kind ?? 'Source view'}, ${want}`, s === want && o.route?.kind === kind, `${o.route?.kind} → ${s}${s === 'error' ? ': ' + (await text(o.page, '.fp-state, .fp-error')).slice(0, 120) : ''}`)
  if (want === 'ready') await shot(o.page, `open-${f}`, 'body')
  await finish(f, o)
}

// ---- the File Preview panel opens Altium files too (by suffix, any size) ------------------------------
for (const f of ['Demo.PrjPcb', 'Demo.PcbDoc', 'Demo-Ascii.SchDoc']) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/harness?panel=1&entry=${encodeURIComponent('panel/main.ts')}&theme=dark&locale=en`)
  await settled(page)
  await page.setInputFiles('#fp-panel-open', join(ROOT, SAMPLES, f))
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? '') && !!document.querySelector('.kc-stage, .fp-prop-tabs, [role=tablist]'), null, { timeout: 30000, polling: 100 }).catch(() => null)
  await page.waitForTimeout(300)
  record(`panel: ${f} opens`, (await state(page)) === 'ready' && errors.length === 0, `${await state(page)} ${errors.slice(0, 2).join(' / ')}`)
  await page.close()
}

// ---- schematic: tables, selection, click on the drawing, zoom ---------------------------------------
{
  const o = await open('Power.SchDoc', { theme: 'light' })
  const { page } = o
  record('Power.SchDoc: toolbar summary', /Schematic · Altium · A4 · 4 components · \d+ nets/.test(await info(page)), await info(page))
  await openDrawer(page, 'parts')
  const rows = await page.locator('.al-drawer .al-tbl tbody tr').count()
  record('components table: BOM rows grouped by value and footprint', rows === 4, `${rows} rows`)
  await clickRow(page, '10uF')
  record('BOM row click → inspector of that component', /C1/.test(await inspectorTitle(page)), await inspectorTitle(page))
  record('selected component is outlined', (await page.locator('.kc-stage path.al-sel').count()) === 1)
  await openDrawer(page, 'parts')
  await clickRow(page, 'LDO 3V3')
  const before = await shot(page)
  await clickStageCentre(page)
  const title = await inspectorTitle(page)
  record('click on the drawing at a component → inspector', /U1/.test(title), title)
  const kv = await text(page, '.al-drawer .al-kv')
  record('inspector: library ref, footprint, parameters, pins with nets', /LDO Regulator/.test(kv) && /SOT23-5/.test(kv) && /GEN-LDO-33/.test(kv) && (await page.locator('.al-drawer .al-tbl tbody tr').count()) === 5, kv.slice(0, 160))
  await openDrawer(page, 'nets')
  await clickRow(page, 'GND')
  record('net row click → net inspector and highlight', /GND/.test(await inspectorTitle(page)) && (await page.locator('.kc-stage path.al-sel').count()) === 1, await inspectorTitle(page))
  const z0 = await text(page, '.fp-toolbar .fp-zoom, .fp-toolbar [data-zoom]')
  await tbButton(page, '+').click()
  await page.waitForTimeout(200)
  const after = await shot(page, 'power-zoomed')
  record('zoom in changes the view', differs(before, after), `${z0} → ${await text(page, '.fp-toolbar .fp-zoom, .fp-toolbar [data-zoom]')}`)
  await finish('Power.SchDoc interaction', o)
}
{
  const o = await open('Sensor.SchDoc', { locale: 'ko' })
  const i = await info(o.page)
  record('Korean UI: toolbar in Korean, Korean comment on the sheet', /회로도/.test(i) && /부품 5개/.test(i), i)
  await openDrawer(o.page, 'parts')
  const bomText = await text(o.page, '.al-drawer .al-tbl')
  record('multi-part component: parts A and B are one BOM entry (U3)', /1U3OPA-2/.test(bomText.replace(/\s+/g, '')) && /온도 센서/.test(bomText), bomText.slice(0, 200))
  await shot(o.page, 'sensor-ko', 'body')
  await finish('Sensor.SchDoc (ko)', o)
}
{
  const o = await open('Power.SchDoc', { ctx: phone, theme: 'light' })
  const over = await o.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  record('phone width: no horizontal overflow', over <= 1, `${over}px`)
  await openDrawer(o.page, 'nets')
  const dr = await o.page.locator('.al-drawer').last().boundingBox()
  record('phone width: the panel fits the screen', dr && dr.width <= 391, JSON.stringify(dr))
  await shot(o.page, 'phone-power-nets', 'body')
  await finish('Power.SchDoc (phone)', o)
}

// ---- hierarchy: sheet symbol → sub-sheet from the folder --------------------------------------------
{
  const o = await open('Top.SchDoc')
  const { page } = o
  await pickFolder(page)
  const label = page.locator('.kc-stage svg text', { hasText: 'U_Power' }).first()
  const b = await label.boundingBox()
  await page.mouse.click(b.x + 20, b.y + b.height + 40)
  await page.waitForTimeout(300)
  const btn = page.locator('.al-drawer button.al-btn', { hasText: 'Power.SchDoc' })
  record('sheet symbol click → inspector offers its sheet', (await btn.count()) === 1 && (await btn.isEnabled()), await inspectorTitle(page))
  await btn.click()
  await page.waitForSelector('.fp-prop-embed .kc-stage svg', { timeout: 20000 }).catch(() => null)
  await page.waitForTimeout(400)
  const sub = await text(page, '.fp-prop-embed .fp-prop-embed-bar .info')
  record('sub-sheet opens over the view', /Power\.SchDoc/.test(sub) && (await page.locator('.fp-prop-embed .kc-stage svg text').count()) > 10, sub.slice(0, 120))
  await shot(page, 'top-subsheet', 'body')
  await page.locator('.fp-prop-embed button', { hasText: 'Back' }).first().click()
  await page.waitForTimeout(200)
  record('Back closes the sub-sheet', (await page.locator('.fp-prop-embed').count()) === 0)
  await finish('Top.SchDoc hierarchy', o)
}

// ---- libraries ------------------------------------------------------------------------------------
{
  const o = await open('Demo.SchLib')
  const { page } = o
  const items = await page.locator('.al-side .al-list li').count()
  record('SchLib: component list', items === 6, `${items} items`)
  await page.locator('.al-side .al-list li', { hasText: 'Dual OpAmp' }).click()
  await page.waitForTimeout(200)
  const a = await shot(page)
  const partSel = page.locator('.fp-toolbar select').filter({ has: page.locator('option', { hasText: 'Part B' }) }).first()
  await partSel.selectOption('2')
  await page.waitForTimeout(200)
  const b = await shot(page)
  record('part switch changes the drawing', differs(a, b) && /part 2 of 2/.test(await info(page)), await info(page))
  const modeSel = page.locator('.fp-toolbar select').filter({ has: page.locator('option', { hasText: 'Alternate 1' }) }).first()
  await modeSel.selectOption('1')
  await page.waitForTimeout(200)
  const c = await shot(page, 'schlib-opamp-b-alt')
  record('display mode switch changes the drawing', differs(b, c))
  await openDrawer(page, 'pins')
  const pins = await page.locator('.al-drawer .al-tbl tbody tr').count()
  record('pins table lists every pin of the component', pins === 14, `${pins} rows`)
  await page.locator('.al-side input[type=search]').fill('sens')
  const visible = await page.locator('.al-side .al-list li:not([hidden])').count()
  record('filter narrows the list', visible === 1, `${visible}`)
  await finish('Demo.SchLib interaction', o)
}
{
  const o = await open('Demo.IntLib')
  const { page } = o
  record('IntLib: symbols listed, footprints tab present', (await page.locator('.al-side .al-list li').count()) === 6 && (await drawerTab(page, 'fps').count()) === 1)
  await page.locator('.al-side .al-list li', { hasText: 'Sensor IC' }).click()
  await openDrawer(page, 'inspect')
  const insp = await text(page, '.al-drawer .al-body')
  record('IntLib inspector: parameters from Parameters.bin and the model link', /QFN-11/.test(insp) && /Integrated library parameters/.test(insp), insp.slice(0, 160))
  await page.locator('.al-drawer button.al-btn', { hasText: 'Show footprint' }).first().click()
  await page.waitForSelector('.fp-prop-embed .kc-stage svg', { timeout: 20000 }).catch(() => null)
  await page.waitForTimeout(300)
  record('linked footprint opens over the symbol', /QFN-11/.test(await text(page, '.fp-prop-embed')), (await text(page, '.fp-prop-embed .fp-prop-embed-bar')).slice(0, 100))
  await shot(page, 'intlib-footprint', 'body')
  await finish('Demo.IntLib interaction', o)
}

// ---- board -------------------------------------------------------------------------------------------
{
  const o = await open('Demo.PcbDoc')
  const { page } = o
  record('PcbDoc: toolbar summary', /PCB · Altium · 4 copper layers · 7 components/.test(await info(page)), await info(page))
  const a = await shot(page)
  await tbButton(page, 'Layers').click()
  const rows = await page.locator('.al-layers label').count()
  record('layer panel lists the layers in use', rows >= 10, `${rows} rows`)
  await page.locator('.al-layers label', { hasText: 'Top Overlay' }).locator('input').uncheck()
  await page.waitForTimeout(200)
  const b = await shot(page)
  record('hiding a layer changes the picture', differs(a, b))
  await page.locator('.al-layers button', { hasText: 'Bottom' }).click()
  await page.waitForTimeout(200)
  const c = await shot(page, 'pcb-bottom-only')
  record('quick view: bottom side only', differs(b, c) && !(await page.locator('.al-layers label', { hasText: 'Top Layer' }).locator('input').isChecked()))
  await page.locator('.al-layers button', { hasText: 'All' }).click()
  await tbButton(page, 'Layers').click()
  await tbButton(page, 'Flip').click()
  await page.waitForTimeout(200)
  const d = await shot(page, 'pcb-flipped')
  record('flip mirrors the board', differs(a, d) && (await tbButton(page, 'Flip').getAttribute('aria-pressed')) === 'true')
  await tbButton(page, 'Flip').click()
  await openDrawer(page, 'parts')
  await clickRow(page, 'U2')
  record('component row → inspector', /U2/.test(await inspectorTitle(page)) && /QFN-11/.test(await text(page, '.al-drawer .al-kv')), await inspectorTitle(page))
  await clickStageCentre(page)
  const t2 = await inspectorTitle(page)
  record('click on the board inspects what is under the pointer', t2.length > 0, t2)
  await openDrawer(page, 'nets')
  await clickRow(page, 'SDA')
  const css = await page.evaluate(() => [...document.querySelectorAll('.kc-stage style')].map((s) => s.textContent).join('\n'))
  record('net row → net inspector and highlight', /SDA/.test(await inspectorTitle(page)) && /data-n/.test(css), await inspectorTitle(page))
  await shot(page, 'pcb-net-sda', 'body')
  await finish('Demo.PcbDoc interaction', o)
}
{
  const o = await open('Demo.PcbLib', { theme: 'light' })
  const { page } = o
  record('PcbLib: footprint list', (await page.locator('.al-side .al-list li').count()) === 8)
  await page.locator('.al-side .al-list li', { hasText: 'QFN-11' }).click()
  await page.waitForTimeout(200)
  await openDrawer(page, 'pads')
  const pads = await page.locator('.al-drawer .al-tbl tbody tr').count()
  record('footprint pads table', pads === 12 && /QFN-11/.test(await info(page)), `${pads} pads · ${await info(page)}`)
  await shot(page, 'pcblib-qfn', 'body')
  await finish('Demo.PcbLib interaction', o)
}

// ---- project, output job, structure, harness ------------------------------------------------------
{
  const o = await open('Demo.PrjPcb')
  const { page } = o
  const body = await text(page, 'body')
  record('project page: documents grouped by kind', /Schematics \(3\)/.test(body) && /PCB documents \(1\)/.test(body) && /Libraries \(2\)/.test(body), body.slice(0, 200))
  await pickFolder(page)
  await page.waitForTimeout(300)
  const open1 = page.locator('button', { hasText: /^Open$/ }).first()
  record('with the folder, documents can be opened', (await open1.count()) > 0 && (await open1.isEnabled()))
  await open1.click()
  await page.waitForSelector('.fp-prop-embed .kc-stage svg', { timeout: 20000 }).catch(() => null)
  await page.waitForTimeout(300)
  record('a schematic opens from the project', /Top\.SchDoc/.test(await text(page, '.fp-prop-embed .fp-prop-embed-bar')))
  await page.locator('.fp-prop-embed button', { hasText: 'Back' }).first().click()
  await page.waitForTimeout(200)
  await page.locator('[role=tab]', { hasText: 'Hierarchy' }).first().click()
  await page.waitForTimeout(800)
  const tree = await text(page, 'body')
  record('hierarchy from the structure file', /U_Power — Power\.SchDoc/.test(tree) && /U_Sensor — Sensor\.SchDoc/.test(tree), tree.slice(0, 200))
  await page.locator('[role=tab]', { hasText: 'Variants' }).first().click()
  await page.waitForTimeout(200)
  record('variants tab', /Not fitted/.test(await text(page, 'body')))
  await shot(page, 'project-variants', 'body')
  await finish('Demo.PrjPcb interaction', o)
}
for (const [f, re] of [
  ['Demo.OutJob', /Gerber Files/],
  ['Demo.PrjPcbStructure', /Top\.SchDoc → Power\.SchDoc/],
  ['Demo.Harness', /SensorData \(5\)/]
]) {
  const o = await open(f)
  record(`${f}: content shown`, re.test(await text(o.page, 'body')), (await info(o.page)).slice(0, 100))
  await finish(f, o)
}

await browser.close()
server.close()
const failed = results.filter((r) => !r.ok)
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, passed: results.length - failed.length, failed: failed.length, results }, null, 2))
console.log(`\n${results.length - failed.length}/${results.length} passed (${engine}) → ${OUT}`)
process.exit(failed.length ? 1 : 0)
