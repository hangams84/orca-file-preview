// Interaction checks for 3D printing and CNC (editor/renderers/gcode.ts, print3mf.ts), beyond run.mjs:
//  - every sample in samples/print and samples/cnc opens the way Orca routes it (G-code and CNC programs as
//    text documents without a suffix, .bgcode/.gcode.3mf/.3mf and NetCDF .nc as bytes), settles without page
//    errors, CSP violations or requests leaving the page; damaged files end in a friendly error
//  - G-code: the canvas paints; the layer slider hides layers; colour modes change the picture; the travel
//    toggle; the scrubber moves the tool head and the code listing follows; a listing line selects its segment;
//    a click on the toolpath selects a line; the tool list dims other tools; idle draws nothing
//  - sliced 3MF: the plate picker switches plates; project 3MF: the plate picker, "all plates", the info panel
//  - CNC: dialect per sample, warnings tab, tools
//  - with --large: parse/draw time of the large G-code made by `node tools/make-print-samples.mjs --large`
// Screenshots and results.json go to --out (default .orca/print-interact[-webkit]).
//
//   node tools/harness/print-interact.mjs [--out dir] [--engine webkit] [--large]
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/print-interact${engine === 'webkit' ? '-webkit' : ''}`)
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = engine === 'webkit' ? await (await import('playwright-core')).webkit.launch({ headless: true }) : await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await context.addInitScript(() => {
  const raf = window.requestAnimationFrame.bind(window)
  window.__raf = 0
  window.requestAnimationFrame = (cb) => {
    window.__raf++
    return raf(cb)
  }
  window.__csp = []
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
})

const pixelPage = await context.newPage()
await pixelPage.setContent('<canvas></canvas>')
/** Share of pixels that differ from the corner colour, and the number of distinct colours (coarse). */
async function paint(buf) {
  return pixelPage.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.querySelector('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    const bg = [d[0], d[1], d[2]]
    let differ = 0
    const colours = new Set()
    for (let i = 0; i < d.length; i += 4) {
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 24) differ++
      colours.add(((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4))
    }
    return { share: differ / (d.length / 4), colours: colours.size }
  }, buf.toString('base64'))
}

const settled = (page, timeout = 120000) => page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout, polling: 100 })
async function open(file, { theme = 'dark', locale = 'en', page: reuse, timeout } = {}) {
  const page = reuse ?? (await context.newPage())
  const errors = []
  const outside = []
  if (!reuse) {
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
  }
  const route = orcaRoute(ROOT, 'plugin', file)
  const t0 = Date.now()
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(route)}`)
  await settled(page, timeout)
  const ms = Date.now() - t0
  await page.waitForTimeout(300)
  return { page, errors, outside, route, ms }
}
const ds = (page) => page.evaluate(() => ({ ...document.body.dataset }))
const text = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.innerText ?? e.textContent).join(' | '), sel)
const stageShot = async (page, name) => {
  const buf = await page.locator('.gc-stage, .fp-content').first().screenshot()
  if (name) writeFileSync(join(OUT, `${name}.png`), buf)
  return buf
}
const differs = (a, b) => Buffer.compare(a, b) !== 0
const afterDraw = (page) => page.waitForTimeout(350)
async function finish(name, page, errors, outside) {
  const csp = await page.evaluate(() => window.__csp ?? [])
  record(`${name}: no page errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' / '))
  record(`${name}: no request leaves the page`, outside.length === 0, outside.slice(0, 3).join(' / '))
  await page.close()
}
/** Sets a range input and fires its input event. */
const setRange = (page, sel, value) =>
  page.evaluate(
    ([s, v]) => {
      const r = document.querySelector(s)
      r.value = String(v)
      r.dispatchEvent(new Event('input', { bubbles: true }))
    },
    [sel, value]
  )

// ---- every sample opens as Orca would route it ----------------------------------------------------------
const DIALECT = {
  'calibration-cube.gcode': 'printer',
  'spiral-vase.gcode': 'printer',
  'two-colour-part.gcode': 'printer',
  'arcs-retract.g': 'printer',
  'bracket-inch.gco': 'printer',
  'damaged.gcode': 'printer',
  'sample.bgcode': 'printer',
  'sliced-plates.gcode.3mf': 'printer',
  'pocket-subs.ngc': 'linuxcnc',
  'drill-plate.nc': 'fanuc',
  'lathe-shaft.nc': 'fanuc',
  'adapter.mpt': 'fanuc',
  'inch-bracket.tap': 'fanuc',
  'engrave-loops.cnc': 'fanuc',
  'face-contour.mpf': 'sinumerik',
  'sub-l100.spf': 'sinumerik',
  'damaged.mpf': 'sinumerik'
}
for (const dir of ['print', 'cnc']) {
  const files = readdirSync(join(ROOT, 'samples', dir)).filter((f) => statSync(join(ROOT, 'samples', dir, f)).isFile() && !f.endsWith('.md')).sort()
  for (const f of files) {
    const name = `open ${dir}/${f}`
    const { page, errors, outside, route } = await open(`samples/${dir}/${f}`)
    const d = await ds(page)
    if (f.startsWith('broken.')) {
      const msg = await text(page, '.fp-state')
      record(`${name}: friendly error`, d.state === 'error' && msg.length > 10 && !/undefined|TypeError|\bat \w+ \(/.test(msg), msg.slice(0, 140))
    } else if (f.endsWith('.3mf') && !f.endsWith('.gcode.3mf')) {
      record(`${name}: project shows its objects`, d.state === 'ready' && Number(d.p3Objects) > 0, `${route.kind} ${d.state} objects ${d.p3Objects} plates ${d.p3Plates}`)
    } else if (f === 'climate-grid.nc') {
      const t = await text(page, '.fp-content')
      record(`${name}: NetCDF (bytes) shows its dimensions and variables`, route.kind === 'bytes' && d.state === 'ready' && /temperature/.test(t) && /lat/.test(t), `${route.kind} ${d.state}`)
    } else {
      const want = DIALECT[f]
      const textRoute = !/\.(bgcode|gcode\.3mf)$/.test(f)
      record(
        `${name}: ${textRoute ? 'text document (no suffix)' : 'bytes'} drawn as ${want}`,
        d.state === 'ready' && d.gcDialect === want && Number(d.gcSegments) > 0 && (route.kind === 'text') === textRoute,
        `${route.kind} ${d.state} ${d.gcDialect} ${d.gcSegments} segments`
      )
    }
    await page.screenshot({ path: join(OUT, `open-${dir}-${f}.png`) })
    await finish(name, page, errors, outside)
  }
}

// ---- printer G-code: layers, colour modes, travel, scrubber, listing, picking, tools ------------------------
{
  const name = 'two-colour-part'
  const { page, errors, outside } = await open('samples/print/two-colour-part.gcode')
  const d0 = await ds(page)
  record(`${name}: 40 layers, 2 extruders, colour by feature`, d0.gcLayers === '40' && d0.gcTools === '2' && d0.gcMode === 'feature', `${d0.gcLayers} layers, ${d0.gcTools} tools, ${d0.gcMode}`)
  const s0 = await stageShot(page, `${name}-feature`)
  const p0 = await paint(s0)
  record(`${name}: canvas paints`, p0.share > 0.02 && p0.colours > 8, `${(p0.share * 100).toFixed(1)}% painted, ${p0.colours} colours`)
  const r0 = await page.evaluate(() => window.__raf)
  await page.waitForTimeout(800)
  const r1 = await page.evaluate(() => window.__raf)
  record(`${name}: idle draws nothing`, r1 - r0 <= 1, `${r1 - r0} frames in 0.8 s`)
  // layer slider
  const shown0 = Number(d0.gcShown)
  await setRange(page, '.gc-layer-hi', 4)
  await afterDraw(page)
  const d1 = await ds(page)
  const s1 = await stageShot(page, `${name}-layers-1-5`)
  record(`${name}: top-layer slider hides upper layers`, Number(d1.gcShown) < shown0 && differs(s0, s1), `${shown0} → ${d1.gcShown} segments`)
  await setRange(page, '.gc-layer-lo', 4)
  await afterDraw(page)
  const d2 = await ds(page)
  record(`${name}: bottom-layer slider shows a single layer`, Number(d2.gcShown) < Number(d1.gcShown) && /Layer 5 \/ 40/.test(await text(page, '.gc-bottom')), `${d2.gcShown} segments`)
  await setRange(page, '.gc-layer-lo', 0)
  await setRange(page, '.gc-layer-hi', 39)
  await afterDraw(page)
  // colour modes
  let prev = await stageShot(page)
  const modes = await page.evaluate(() => [...document.querySelectorAll('.gc-mode option')].map((o) => o.value))
  const changed = []
  for (const m of modes.filter((m) => m !== 'feature')) {
    await page.selectOption('.gc-mode', m)
    await afterDraw(page)
    const s = await stageShot(page, `${name}-mode-${m}`)
    if ((await ds(page)).gcMode === m && differs(prev, s)) changed.push(m)
    prev = s
  }
  record(`${name}: colour modes change the picture`, changed.length >= modes.length - 2, `${changed.join(', ')} of ${modes.join(', ')}`)
  await page.selectOption('.gc-mode', 'feature')
  // travel toggle
  const t0 = await ds(page)
  await page.click('.gc-travel')
  await afterDraw(page)
  const t1 = await ds(page)
  record(`${name}: travel toggle`, t0.gcMoves !== t1.gcMoves && Number(t1.gcShown) !== Number(t0.gcShown), `${t0.gcMoves}/${t0.gcShown} → ${t1.gcMoves}/${t1.gcShown}`)
  await page.click('.gc-travel')
  // scrubber: the head moves and the listing follows
  const max = Number(await page.getAttribute('.gc-scrub', 'max'))
  await setRange(page, '.gc-scrub', Math.floor(max / 2))
  await afterDraw(page)
  const sc = await ds(page)
  const cur = await page.evaluate(() => document.querySelector('.gc-code-row.gc-cur')?.dataset.line)
  record(`${name}: scrubber selects a segment, the listing highlights its line`, Number(sc.gcCurrent) > 0 && cur != null && Number(cur) + 1 === Number(sc.gcLine), `segment ${sc.gcCurrent}, line ${sc.gcLine}, row ${cur}`)
  // play
  await page.click('.gc-play')
  await page.waitForTimeout(700)
  await page.click('.gc-play')
  const pl = await ds(page)
  record(`${name}: play advances the simulation`, Number(pl.gcCurrent) > Number(sc.gcCurrent), `${sc.gcCurrent} → ${pl.gcCurrent}`)
  await setRange(page, '.gc-scrub', max)
  // listing → segment
  const rows = page.locator('.gc-code-row')
  let picked = null
  for (let k = 0; k < 40 && picked == null; k++) {
    const row = rows.nth(15 + k)
    const ln = await row.getAttribute('data-line')
    await row.click()
    const d = await ds(page)
    if (d.gcLine && Number(d.gcLine) >= Number(ln) + 1 - 0) picked = { ln: Number(ln) + 1, seg: d.gcCurrent, line: d.gcLine }
  }
  record(`${name}: clicking a code line selects its segment`, picked != null, JSON.stringify(picked))
  // canvas click → line
  const box = await page.locator('.gc-stage canvas').boundingBox()
  const before = (await ds(page)).gcCurrent
  let hit = null
  for (let r = 0; r <= 8 && !hit; r++)
    for (let a = 0; a < Math.max(1, r * 6) && !hit; a++) {
      const t = (a / Math.max(1, r * 6)) * Math.PI * 2
      await page.mouse.click(box.x + box.width / 2 + Math.cos(t) * r * 18, box.y + box.height / 2 + Math.sin(t) * r * 18)
      const d = await ds(page)
      if (d.gcCurrent !== before) hit = d
    }
  record(`${name}: clicking the toolpath selects a segment and its line`, !!hit, hit ? `segment ${hit.gcCurrent}, line ${hit.gcLine}` : 'no hit')
  // tools tab: a row dims the other tool
  await page.click('.gc-tabs button[data-tab="tools"]')
  await page.locator('.gc-pane-tools tr.gc-row-click').first().click()
  await afterDraw(page)
  const tl = await ds(page)
  record(`${name}: a tool row shows only that tool`, tl.gcMode === 'tool' && tl.gcHidden === '1', `${tl.gcMode}, ${tl.gcHidden} hidden`)
  // other tabs render
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.gc-tabs button')].map((b) => b.dataset.tab))
  const empty = []
  for (const t of tabs) {
    await page.click(`.gc-tabs button[data-tab="${t}"]`)
    const len = (await text(page, `.gc-pane-${t}`)).length
    if (len < 10 && t !== 'thumbs') empty.push(t)
  }
  record(`${name}: every side tab has content`, empty.length === 0, `${tabs.join(', ')}${empty.length ? '; empty ' + empty.join(', ') : ''}`)
  const thumbs = await page.locator('.gc-pane-thumbs img, .gc-pane-thumbs canvas').count()
  record(`${name}: thumbnails`, thumbs >= 1, `${thumbs}`)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  await finish(name, page, errors, outside)
}

// ---- sliced 3MF: plate picker --------------------------------------------------------------------------
{
  const name = 'sliced-plates'
  const { page, errors, outside } = await open('samples/print/sliced-plates.gcode.3mf')
  const a = await ds(page)
  const sa = await stageShot(page)
  await page.selectOption('.gc-plate', '2')
  await settled(page)
  await page.waitForFunction((n) => document.body.dataset.gcSegments && document.body.dataset.gcSegments !== n, a.gcSegments, { timeout: 30000 }).catch(() => {})
  await afterDraw(page)
  const b = await ds(page)
  const sb = await stageShot(page, `${name}-plate2`)
  record(`${name}: the plate picker shows plate 2`, b.state === 'ready' && b.gcSegments !== a.gcSegments && differs(sa, sb), `${a.gcSegments} → ${b.gcSegments} segments`)
  await page.selectOption('.gc-plate', '1')
  await settled(page)
  await finish(name, page, errors, outside)
}

// ---- project 3MF: plates, all plates, info panel ------------------------------------------------------------
{
  const name = 'multi-plate-project'
  const { page, errors, outside } = await open('samples/print/multi-plate-project.3mf')
  const info = await text(page, '.p3-panel')
  record(`${name}: info panel lists objects, parts, filaments`, /cube/.test(info) && /modifier/.test(info) && /negative part/.test(info) && /#D2302C/i.test(info), info.replace(/\s+/g, ' ').slice(0, 160))
  const s1 = await stageShot(page)
  const opts = await page.evaluate(() => [...document.querySelectorAll('.p3-plate option')].map((o) => o.value))
  await page.selectOption('.p3-plate', '2')
  await settled(page)
  await afterDraw(page)
  const s2 = await stageShot(page, `${name}-plate2`)
  await page.selectOption('.p3-plate', 'all')
  await settled(page)
  await afterDraw(page)
  const s3 = await stageShot(page, `${name}-all`)
  record(`${name}: plate picker (plates and all plates) changes the view`, opts.includes('all') && differs(s1, s2) && differs(s2, s3), opts.join(', '))
  await page.click('.p3-info-btn')
  const hidden = await page.evaluate(() => getComputedStyle(document.querySelector('.p3-panel')).display === 'none')
  record(`${name}: the info button hides the panel`, hidden)
  await page.selectOption('.p3-plate', '1')
  await settled(page)
  await finish(name, page, errors, outside)
}

// ---- CNC: tools, warnings, Korean light theme -----------------------------------------------------------------
{
  const name = 'face-contour-ko'
  const { page, errors, outside } = await open('samples/cnc/face-contour.mpf', { theme: 'light', locale: 'ko' })
  const d = await ds(page)
  const tb = await text(page, '.fp-toolbar')
  record(`${name}: Sinumerik, Korean toolbar`, d.gcDialect === 'sinumerik' && /공구|급속|동작/.test(tb), tb.slice(0, 120))
  await page.click('.gc-tabs button[data-tab="warn"]')
  const w = await text(page, '.gc-pane-warn')
  record(`${name}: warnings name the unexpanded cycle`, /POCKET4/.test(w), w.replace(/\s+/g, ' ').slice(0, 140))
  await page.click('.gc-tabs button[data-tab="tools"]')
  const tools = await page.locator('.gc-pane-tools tr.gc-row-click').count()
  record(`${name}: tool list`, tools >= 2, `${tools} tools`)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  await finish(name, page, errors, outside)
}
{
  const name = 'lathe'
  const { page, errors, outside } = await open('samples/cnc/lathe-shaft.nc')
  const s = await paint(await stageShot(page, name))
  record(`${name}: lathe program paints`, s.share > 0.01, `${(s.share * 100).toFixed(1)}%`)
  await finish(name, page, errors, outside)
}

// ---- phone width -----------------------------------------------------------------------------------------------
{
  const name = 'phone'
  const page = await context.newPage()
  await page.setViewportSize({ width: 390, height: 780 })
  const { errors, outside } = await open('samples/print/calibration-cube.gcode', { page, theme: 'light' })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  const p = await paint(await page.screenshot())
  record(`${name}: no horizontal overflow, paints`, !overflow && p.share > 0.05, `${(p.share * 100).toFixed(1)}%`)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  await finish(name, page, errors, outside)
}

// ---- large G-code timings -------------------------------------------------------------------------------------
if (args.large) {
  for (const f of ['large-50mb.gcode', 'large.bgcode']) {
    const rel = `.orca/print-large/${f}`
    if (!existsSync(join(ROOT, rel))) {
      record(`large ${f}`, false, 'missing: run node tools/make-print-samples.mjs --large')
      continue
    }
    const { page, errors, outside, ms } = await open(rel, { timeout: 300000 })
    const d = await ds(page)
    const mb = statSync(join(ROOT, rel)).size / 1048576
    record(`large ${f}: ${mb.toFixed(1)} MB opens`, d.state === 'ready' && Number(d.gcSegments) > 0, `${ms} ms to ready, ${d.gcSegments} segments, ${d.gcLayers} layers`)
    const t0 = Date.now()
    await page.selectOption('.gc-mode', 'speed')
    await page.waitForFunction(() => document.body.dataset.gcMode === 'speed', null, { timeout: 60000 })
    record(`large ${f}: recolour`, true, `${Date.now() - t0} ms`)
    await page.screenshot({ path: join(OUT, `large-${f}.png`) })
    await finish(`large ${f}`, page, errors, outside)
  }
  // the File Preview panel reads big G-code in ranges (streamed, decimated, head and tail listing)
  const big = join(ROOT, '.orca/print-large/large-300mb.gcode')
  if (existsSync(big)) {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${base}/harness?panel=1&entry=${encodeURIComponent('panel/main.ts')}&theme=dark&locale=en`)
    await page.waitForFunction(() => document.body.dataset.state === 'ready', null, { timeout: 30000 })
    const t0 = Date.now()
    await page.setInputFiles('#fp-panel-open', big)
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && Number(document.body.dataset.gcSegments) > 0, null, { timeout: 600000, polling: 100 })
    const ms = Date.now() - t0
    const d = await ds(page)
    const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0)
    const note = await text(page, '.gc-note')
    record(`panel: ${(statSync(big).size / 1048576).toFixed(0)} MB G-code opens by ranged reads`, d.state === 'ready', `${ms} ms to ready, ${d.gcSegments} segments, ${d.gcLayers} layers, JS heap ${(heap / 1048576).toFixed(0)} MB; ${note.slice(0, 120)}`)
    record('panel: no errors', errors.length === 0, errors.join(' | '))
    await page.screenshot({ path: join(OUT, 'panel-large-300mb.png') })
    await page.close()
  }
}

const failed = results.filter((r) => !r.ok)
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, results }, null, 2))
console.log(`\n${results.length - failed.length}/${results.length} passed (${engine}) → ${OUT}`)
await browser.close()
server.close()
process.exit(failed.length ? 1 : 0)
