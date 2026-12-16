// SPICE / PSpice preview in the browser harness (Orca's frame CSP: module worker, WebAssembly fetched from
// the plugin, no eval, no blob: scripts):
//  - sample.cir: the stepped PSpice filter simulates (3 runs); the AC plot (dB + phase) and the crosshair tooltip
//  - sample-rectifier.cir: its model library is missing → a note; dropping sample-models.lib runs it again
//  - sample-ngspice.sp: an ngspice .control script runs and writes its results
//  - sample-models.lib: a model library shows its models and subcircuits without a simulation tab
// Screenshots and results.json go to --out (default .orca/spice-interact).
//
//   node tools/harness/spice-interact.mjs [--out dir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/spice-interact')
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })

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
  return { page, errors }
}
/** Waits until the simulation status says it finished (or failed); returns the status text. */
const simDone = (page, timeout = 60000) =>
  page
    .waitForFunction(() => /Done|failed|error|Stopped|could not/i.test(document.querySelector('.sp-status')?.textContent ?? ''), null, { timeout, polling: 100 })
    .then(() => page.evaluate(() => document.querySelector('.sp-status')?.textContent ?? ''))
    .catch(() => 'timeout')
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const finish = async (name, page, errors) => {
  const csp = await page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await page.close()
}

// ---- stepped PSpice filter: transient, then AC with the tooltip -------------------------------------------
{
  const { page, errors } = await open('samples/sample.cir')
  const status = await simDone(page)
  record('sample.cir: 3 stepped runs simulate', /Done · 3 runs/.test(status), status)
  const legend = await page.evaluate(() => [...document.querySelectorAll('.sp-legend > span')].map((s) => s.textContent))
  record('sample.cir: legend names each run', legend.length === 3 && legend.every((l) => /GAIN=/.test(l)), legend.join(', '))
  await shot(page, 'filter-transient')
  const sel = page.locator('.sp-bar select').first()
  const options = await sel.locator('option').allTextContents()
  await sel.selectOption({ label: options.find((o) => /^AC/.test(o)) })
  await page.waitForTimeout(200)
  const box = await page.locator('.sp-plot canvas').boundingBox()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.25)
  await page.waitForTimeout(150)
  const tip = await page.evaluate(() => document.querySelector('.sp-tip')?.textContent ?? '')
  record('sample.cir: AC plot hover shows frequency and dB/phase values', /Frequency = .*Hz/.test(tip) && /dB/.test(tip) && /°/.test(tip), tip.slice(0, 160))
  await shot(page, 'filter-ac-hover')
  // drag-zoom then double-click restores
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.3, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(100)
  await shot(page, 'filter-ac-zoomed')
  await page.mouse.dblclick(box.x + box.width * 0.5, box.y + box.height * 0.3)
  await finish('sample.cir', page, errors)
}

// ---- rectifier: missing library, then dropped ------------------------------------------------------------
{
  const { page, errors } = await open('samples/sample-rectifier.cir', 'light')
  const first = await simDone(page)
  const warn = await page.evaluate(() => [...document.querySelectorAll('.fp-prop-note.warn')].map((n) => n.textContent).join(' '))
  record('sample-rectifier.cir: missing model library is named', /sample-models\.lib/.test(warn) && /failed/.test(first), warn.slice(0, 120))
  await shot(page, 'rectifier-missing')
  await page.evaluate(async () => {
    const r = await fetch('/samples/sample-models.lib')
    const dt = new DataTransfer()
    dt.items.add(new File([await r.blob()], 'sample-models.lib'))
    const target = document.querySelector('.fp-content') ?? document.body
    target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }))
    target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => /Done/.test(document.querySelector('.sp-status')?.textContent ?? ''), null, { timeout: 60000, polling: 100 }).catch(() => {})
  const status = await page.evaluate(() => document.querySelector('.sp-status')?.textContent ?? '')
  const notes = await page.evaluate(() => document.querySelectorAll('.fp-prop-note.warn').length)
  record('sample-rectifier.cir: after dropping the library it simulates', /Done/.test(status) && notes === 0, status)
  // the output settles near the Zener voltage: check the last value of v(vz) through the data table
  await page.evaluate(() => {
    for (const l of document.querySelectorAll('.sp-signals label')) {
      const name = l.textContent
      const c = l.querySelector('input')
      if (c && c.checked !== (name === 'v(vz)' || name === 'v(vp)')) c.click()
    }
  })
  await page.waitForTimeout(150)
  const lastRow = await page.evaluate(() => {
    const rows = document.querySelectorAll('.sp-table tbody tr')
    return rows.length ? rows[rows.length - 1].textContent : ''
  })
  record('sample-rectifier.cir: data table lists the selected signals', /\d/.test(lastRow), lastRow)
  await shot(page, 'rectifier-simulated')
  await finish('sample-rectifier.cir', page, errors)
}

// ---- ngspice .control script ------------------------------------------------------------------------------
{
  const { page, errors } = await open('samples/sample-ngspice.sp')
  const status = await simDone(page)
  const options = await page.locator('.sp-bar select').first().locator('option').allTextContents()
  record('sample-ngspice.sp: the .control script yields OP, AC and transient', /Done/.test(status) && options.length === 3, `${status} · ${options.join(', ')}`)
  await page.locator('.sp-bar select').first().selectOption({ label: options.find((o) => /Operating/.test(o)) })
  await page.waitForTimeout(100)
  const op = await page.evaluate(() => document.querySelector('.sp-table')?.textContent ?? '')
  record('sample-ngspice.sp: operating point table', /v\(c\)/.test(op) && /5\.5\d* V/.test(op), op.slice(0, 120))
  await shot(page, 'ngspice-op')
  await finish('sample-ngspice.sp', page, errors)
}

// ---- model library ----------------------------------------------------------------------------------------
{
  const { page, errors } = await open('samples/sample-models.lib')
  const tabs = await page.locator('.fp-prop-tabs button').allTextContents()
  record('sample-models.lib: models and subcircuits, no simulation', !tabs.some((t) => /Simulation/.test(t)) && tabs.some((t) => /Models & subcircuits \(5\)/.test(t)), tabs.join(', '))
  await shot(page, 'library')
  await finish('sample-models.lib', page, errors)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2))
await browser.close()
server.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
