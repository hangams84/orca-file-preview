// Map / GIS previews in the browser harness (Orca's frame CSP: module worker for SQLite, WebAssembly fetched
// from the plugin, no eval, no blob: scripts):
//  - sample.geojson: click a point → attribute popup; hover tooltip; attribute table (sort, filter, row → map)
//  - sample.shp: alone (geometry only, a note naming the missing side files), then with samples/gis picked
//    through 📁: CP949 attributes, EPSG:5186 projected to longitude/latitude at the expected place
//  - sample.qgs / sample.qgz with samples/gis: layers resolved from companions (shapefiles, GeoPackage
//    layers, GeoJSON, GPX), the rest listed as missing; 5186 data next to lon/lat data; categorized colours
//  - sample.gpkg: feature tables in 4326 and 5186, an attribute table, tiles; sample.gpx: elevation profile
//  - sample.kmz: icons and a ground overlay from the archive; the HTML description shown as text
// Screenshots and results.json go to --out (default .orca/gis-interact).
//
//   node tools/harness/gis-interact.mjs [--out dir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/gis-interact')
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
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })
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
  await page.waitForTimeout(250)
  return { page, errors, context }
}
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const finish = async (name, { page, errors, context }) => {
  const csp = await page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await context.close()
}
/** Clicks 📁 and answers the folder picker with `dir` (repo-relative). */
async function pickFolder(page, dir) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.fp-toolbar button', { hasText: '📁' }).first().click()])
  await chooser.setFiles(join(ROOT, dir))
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__gis, null, { timeout: 60000, polling: 100 })
  await page.waitForTimeout(400)
}
const stageBox = (page) => page.locator('.gis-stage').boundingBox()
/** Clicks the map at a WGS 84 position. */
async function clickLonLat(page, lon, lat) {
  const [x, y] = await page.evaluate(([lo, la]) => window.__gis.toScreen(lo, la), [lon, lat])
  const b = await stageBox(page)
  await page.mouse.move(b.x + x, b.y + y)
  await page.waitForTimeout(120)
  await page.mouse.click(b.x + x, b.y + y)
  await page.waitForTimeout(150)
}
const popupText = (page) => page.evaluate(() => document.querySelector('.gis-pop')?.textContent ?? '')
const layerNames = (page) => page.evaluate(() => [...document.querySelectorAll('.gis-side li:not(.gis-grp) .gis-name')].map((n) => n.textContent))
const inBox = (b, lo0, la0, lo1, la1, eps = 0.0005) => b[0] >= lo0 - eps && b[1] >= la0 - eps && b[2] <= lo1 + eps && b[3] <= la1 + eps

// ---- GeoJSON: popup, tooltip, attribute table --------------------------------------------------------------
{
  const s = await open('samples/sample.geojson')
  const { page } = s
  record('sample.geojson: map tab with one layer', (await page.evaluate(() => window.__gis.tab())) === 'map')
  const [x, y] = await page.evaluate(() => window.__gis.toScreen(127.0092, 37.0121))
  const b = await stageBox(page)
  await page.mouse.move(b.x + x, b.y + y)
  await page.waitForTimeout(200)
  const tip = await page.evaluate(() => document.querySelector('.gis-tip:not([hidden])')?.textContent ?? '')
  record('sample.geojson: hover shows the feature name', /정문 입구/.test(tip), tip)
  await page.mouse.click(b.x + x, b.y + y)
  await page.waitForTimeout(200)
  const pop = await popupText(page)
  record('sample.geojson: click opens the attribute popup', /정문 입구/.test(pop) && /open_hours/.test(pop) && /06:00/.test(pop), pop.slice(0, 120))
  await shot(page, 'geojson-popup')
  // polygon with a hole: inside the pond there is nothing of the park
  await clickLonLat(page, 127.0155, 37.0138)
  const inHole = await popupText(page)
  record('sample.geojson: a click in the pond (polygon hole) does not pick the park', !/Sample Park/.test(inHole), inHole.slice(0, 60))
  await clickLonLat(page, 127.0115, 37.0165)
  record('sample.geojson: a click inside the park picks it', /Sample Park/.test(await popupText(page)))
  // attribute table
  await page.locator('.gis-tabs button', { hasText: 'Attributes' }).click()
  await page.waitForTimeout(150)
  const rows = await page.locator('.gis-tr').count()
  record('sample.geojson: attribute table lists 8 rows', rows === 8, String(rows))
  await page.locator('.gis-th', { hasText: 'name' }).first().click()
  await page.waitForTimeout(100)
  const first = await page.evaluate(() => document.querySelector('.gis-tr .gis-tc:nth-child(2)')?.textContent)
  await page.fill('.gis-tbar input', 'trail')
  await page.waitForTimeout(250)
  const filtered = await page.locator('.gis-tr').count()
  record('sample.geojson: sorting and filtering', filtered === 1 && !!first, `first sorted id ${first}, filter "trail" → ${filtered}`)
  await shot(page, 'geojson-table')
  await page.locator('.gis-tr').first().click()
  await page.waitForTimeout(300)
  const back = await page.evaluate(() => window.__gis.tab())
  record('sample.geojson: a table row shows the feature on the map', back === 'map' && /Sample Trail/.test(await popupText(page)))
  await shot(page, 'geojson-row-to-map')
  // zoom buttons and fit
  const z0 = await page.locator('.fp-zoom-label').textContent()
  await page.locator('.fp-toolbar button[title^="Zoom in"]').click()
  await page.waitForTimeout(100)
  const z1 = await page.locator('.fp-zoom-label').textContent()
  record('sample.geojson: zoom buttons', z0 !== z1, `${z0} → ${z1}`)
  await page.evaluate(() => window.__setTheme('light'))
  await page.waitForTimeout(200)
  await shot(page, 'geojson-light')
  await finish('sample.geojson', s)
}

// ---- Shapefile alone, then with its folder -----------------------------------------------------------------
{
  const s = await open('samples/gis/sample.shp', { theme: 'light' })
  const { page } = s
  const note = await page.evaluate(() => document.querySelector('.gis-notice')?.textContent ?? '')
  record('sample.shp alone: geometry with a note naming .dbf and .prj', /\.dbf/.test(note) && /\.prj/.test(note) && (await page.evaluate(() => window.__gis.mode)) === 'native', note.slice(0, 100))
  await shot(page, 'shp-alone')
  await pickFolder(page, 'samples/gis')
  const mode = await page.evaluate(() => window.__gis.mode)
  const box = await page.evaluate(() => window.__gis.layerBox(0))
  record('sample.shp + folder: EPSG:5186 projected to the expected longitude/latitude', mode === 'lonlat' && inBox(box, 127.024, 37.008, 127.0405, 37.0204), `${mode} ${box.map((v) => v.toFixed(4)).join(', ')}`)
  const facts = await page.evaluate(() => document.querySelector('.gis-facts')?.textContent ?? '')
  record('sample.shp + folder: CRS named in the status bar', /5186/.test(facts), facts)
  await clickLonLat(page, 127.0265, 37.0115)
  const pop = await popupText(page)
  record('sample.shp + folder: CP949 attributes in the popup', /샘플 녹지 1/.test(pop) && /공원/.test(pop), pop.slice(0, 100))
  await shot(page, 'shp-with-sidecars')
  const encSel = await page.locator('.fp-toolbar select').count()
  record('sample.shp + folder: an encoding picker is offered', encSel === 1)
  await finish('sample.shp', s)
}

// ---- QGIS projects with their data -------------------------------------------------------------------------
for (const file of ['samples/sample.qgs', 'samples/sample.qgz']) {
  const s = await open(file)
  const { page } = s
  const tab0 = await page.evaluate(() => window.__gis?.tab())
  record(`${file}: without data the info tab lists the project`, tab0 === 'info' && /Layer tree/.test(await page.evaluate(() => document.querySelector('.gis-info')?.textContent ?? '')), tab0)
  await pickFolder(page, 'samples/gis')
  const doc = await page.evaluate(() =>
    window.__gis.doc.layers.map((l) => ({ name: l.name, kind: l.kind, n: l.features.length, visible: l.visible, reason: l.reason ?? '', legend: (l.legend ?? []).length, crs: l.crs?.label ?? '' }))
  )
  const loaded = doc.filter((l) => l.kind !== 'missing')
  const missing = doc.filter((l) => l.kind === 'missing')
  record(`${file}: six layers load from companions`, loaded.length === 6 && loaded.every((l) => l.n > 0), loaded.map((l) => `${l.name}:${l.n}`).join(', '))
  record(`${file}: rivers, DEM and WMS listed as missing`, missing.length === 3 && missing.some((m) => /rivers\.shp/.test(m.reason)), missing.map((m) => `${m.name}: ${m.reason}`).join(' | '))
  const parcels = doc.findIndex((l) => /Parcels/.test(l.name))
  const park = doc.findIndex((l) => /Park/.test(l.name))
  const pb = await page.evaluate((i) => window.__gis.layerBox(i), parcels)
  const kb = await page.evaluate((i) => window.__gis.layerBox(i), park)
  record(`${file}: EPSG:5186 parcels sit east of the lon/lat park`, inBox(pb, 127.024, 37.008, 127.0405, 37.0204) && kb[2] < pb[0] && Math.abs(kb[1] - pb[1]) < 0.01, `parcels ${pb.map((v) => v.toFixed(4))} park ${kb.map((v) => v.toFixed(4))}`)
  record(`${file}: categorized and graduated legends`, doc[parcels].legend === 3 && doc.some((l) => /POI/.test(l.name) && l.legend === 3))
  record(`${file}: the walk layer follows the unchecked tree node`, doc.some((l) => /Walk/.test(l.name) && !l.visible))
  // the parcel fill colour follows the category (공원 → green)
  await clickLonLat(page, 127.0265, 37.0115)
  const pop = await popupText(page)
  record(`${file}: parcels popup`, /CLASS/.test(pop) && /공원/.test(pop), pop.slice(0, 80))
  await shot(page, file.endsWith('qgz') ? 'qgz-with-data' : 'qgs-with-data')
  await page.locator('.gis-tabs button', { hasText: 'Info' }).click()
  await page.waitForTimeout(150)
  await shot(page, file.endsWith('qgz') ? 'qgz-info' : 'qgs-info')
  await finish(file, s)
}

// ---- GeoPackage ------------------------------------------------------------------------------------------
{
  const s = await open('samples/sample.gpkg')
  const { page } = s
  const doc = await page.evaluate(() => window.__gis.doc.layers.map((l) => ({ name: l.name, kind: l.kind, n: l.features.length, ov: l.overlays?.length ?? 0, crs: l.crs?.epsg })))
  record('sample.gpkg: POI (4326), zones (5186), paths, an attribute table and tiles', doc.length === 5 && doc.some((l) => l.crs === 5186 && l.n === 2) && doc.some((l) => l.kind === 'table' && l.n === 10) && doc.some((l) => l.ov === 4), JSON.stringify(doc))
  const zb = await page.evaluate(() => window.__gis.layerBox(1))
  record('sample.gpkg: EPSG:5186 zones at their longitude/latitude', inBox(zb, 127.024, 37.031, 127.0398, 37.036), zb.map((v) => v.toFixed(4)).join(', '))
  await clickLonLat(page, 127.031, 37.026)
  record('sample.gpkg: POI popup', /샘플 미술관/.test(await popupText(page)))
  await shot(page, 'gpkg-map')
  await page.locator('.gis-tabs button', { hasText: 'Attributes' }).click()
  await page.locator('.gis-tbar select').selectOption(String(doc.findIndex((l) => l.kind === 'table')))
  await page.waitForTimeout(150)
  const n = await page.locator('.gis-tr').count()
  record('sample.gpkg: the attribute-only table opens in the table tab', n === 10, String(n))
  await shot(page, 'gpkg-table')
  await finish('sample.gpkg', s)
}

// ---- GPX profile -------------------------------------------------------------------------------------------
{
  const s = await open('samples/sample.gpx', { theme: 'light', locale: 'ko' })
  const { page } = s
  await page.locator('.gis-tabs button', { hasText: '고도 프로파일' }).click()
  await page.waitForTimeout(250)
  const c = await page.locator('.gis-pbox canvas').boundingBox()
  await page.mouse.move(c.x + c.width * 0.5, c.y + c.height * 0.5)
  await page.waitForTimeout(150)
  const tip = await page.evaluate(() => document.querySelector('.gis-ptip:not([hidden])')?.textContent ?? '')
  const facts = await page.evaluate(() => document.querySelector('.gis-profile .gis-tcount')?.textContent ?? '')
  record('sample.gpx: elevation profile with figures and a hover readout', /km/.test(facts) && /오르막/.test(facts) && / m/.test(tip) && /UTC/.test(tip), `${facts} | ${tip}`)
  await shot(page, 'gpx-profile')
  await finish('sample.gpx', s)
}

// ---- KMZ ------------------------------------------------------------------------------------------------
{
  const s = await open('samples/sample.kmz')
  const { page } = s
  const icons = await page.evaluate(() => (window.__gis.doc.icons ?? []).length)
  const ov = await page.evaluate(() => window.__gis.doc.layers.reduce((a, l) => a + (l.overlays?.length ?? 0), 0))
  record('sample.kmz: icon and ground overlay from the archive', icons === 1 && ov === 1, `icons ${icons}, overlays ${ov}`)
  await clickLonLat(page, 127.045, 37.03)
  const pop = await popupText(page)
  record('sample.kmz: HTML description shown as text, script dropped', /Sample Library/.test(pop) && !/alert|<b>/.test(pop) && /floors/.test(pop), pop.slice(0, 120))
  const hidden = await page.evaluate(() => window.__gis.doc.layers.find((l) => /Hidden/.test(l.name))?.visible)
  record('sample.kmz: a folder with visibility 0 starts hidden', hidden === false)
  await shot(page, 'kmz-popup')
  await finish('sample.kmz', s)
}

// ---- phone layout ----------------------------------------------------------------------------------------
{
  const s = await open('samples/sample.kml', { theme: 'light', width: 390, height: 760, locale: 'ko' })
  const { page } = s
  await clickLonLat(page, 127.049, 37.032)
  const pop = await page.locator('.gis-pop').boundingBox()
  record('sample.kml (phone): the popup is a bottom sheet inside the screen', !!pop && pop.x >= 0 && pop.x + pop.width <= 390 && pop.y + pop.height <= 760, JSON.stringify(pop))
  await shot(page, 'kml-phone')
  await finish('sample.kml (phone)', s)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2))
await browser.close()
server.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
