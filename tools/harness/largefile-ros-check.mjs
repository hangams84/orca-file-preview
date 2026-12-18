// MCAP files written by the Large File extension's ROS bag engine (largefile-plugin/), opened with File
// Preview's ROS log viewer in the browser harness (Orca-like CSP, mock host): for each file
//  - it opens, with a panel per topic kind;
//  - every image panel paints (raw or PNG CompressedImage), the point cloud, trajectory and charts draw;
//  - the overview lists every topic with a definition (from the file or built-in), none as bytes;
//  - no page errors, no CSP violations.
// Screenshots (panels and overview per file) and results.json go to --out.
//
//   node tools/harness/largefile-ros-check.mjs --dir .orca/derived [--out .orca/largefile-ros-check]
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
if (typeof args.dir !== 'string') throw new Error('--dir <repo-relative folder of .mcap files> is required')
const DIR = args.dir.replace(/\\/g, '/').replace(/\/$/, '')
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/largefile-ros-check')
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

function pixels(page, sel) {
  return page.evaluate((sel) => {
    const c = [...document.querySelectorAll(`${sel} .ros-panel-body canvas`)].find((x) => x.width > 0)
    if (!c) return { w: 0, h: 0, colours: 0, ink: 0 }
    const tmp = document.createElement('canvas')
    tmp.width = c.width
    tmp.height = c.height
    const g = tmp.getContext('2d')
    g.drawImage(c, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    const colours = new Set()
    let ink = 0
    for (let i = 0; i < d.length; i += 4) {
      if (colours.size < 4000) colours.add((d[i] >> 3) | ((d[i + 1] >> 3) << 5) | ((d[i + 2] >> 3) << 10))
      if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 30) ink++
    }
    return { w: c.width, h: c.height, colours: colours.size, ink: ink / (c.width * c.height) }
  }, sel)
}
const waitAttr = (page, sel, attr, want) =>
  page.waitForFunction(([sel, attr, want]) => document.querySelector(sel)?.dataset[attr] === want, [sel, attr, want], { timeout: 30000, polling: 100 }).catch(() => {})

for (const f of readdirSync(join(ROOT, DIR)).filter((n) => n.endsWith('.mcap')).sort()) {
  const file = `${DIR}/${f}`
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text())
  })
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
  const t0 = Date.now()
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=dark&locale=en${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 120000, polling: 100 })
  const state = await page.evaluate(() => document.body.dataset.state)
  const ms = Date.now() - t0
  const kinds = await page.$$eval('.ros-panel', (ps) => ps.map((p) => `${p.dataset.kind}:${p.dataset.topic}`))
  for (const k of kinds.filter((k) => k.startsWith('plot:') || k.startsWith('traj:'))) await waitAttr(page, `.ros-panel[data-kind="${k.split(':')[0]}"][data-topic="${k.slice(k.indexOf(':') + 1)}"] .ros-panel-body`, 'ready', '1')
  for (const k of kinds.filter((k) => k.startsWith('image:') || k.startsWith('cloud:'))) await waitAttr(page, `.ros-panel[data-kind="${k.split(':')[0]}"][data-topic="${k.slice(k.indexOf(':') + 1)}"] .ros-panel-body`, 'index', '0')
  await page.waitForTimeout(500)
  const info = (await page.locator('.fp-toolbar .fp-info').textContent().catch(() => '')) ?? ''
  record(`${f}: opens (${ms} ms) with panels`, state === 'ready' && kinds.length > 0, `${info} · ${kinds.join(' ')}`)
  const paints = []
  for (const k of kinds) {
    const [kind, topic] = [k.split(':')[0], k.slice(k.indexOf(':') + 1)]
    if (!['image', 'cloud', 'plot', 'traj'].includes(kind)) continue
    const p = await pixels(page, `.ros-panel[data-kind="${kind}"][data-topic="${topic}"]`)
    const meta = kind === 'image' ? ((await page.locator(`.ros-panel[data-kind="image"][data-topic="${topic}"] .ros-img-meta`).first().textContent().catch(() => '')) ?? '') : ''
    const ok = kind === 'image' ? p.colours >= 3 && p.ink > 0.05 : p.ink > 0.003
    paints.push(ok)
    record(`${f}: ${kind} ${topic} paints`, ok, `${p.w}×${p.h} colours ${p.colours} ink ${(p.ink * 100).toFixed(1)}%${meta ? ` · ${meta}` : ''}`)
  }
  writeFileSync(join(OUT, `${f}.panels.png`), await page.screenshot())
  // play for a second: the clock moves and the image follows
  const before = await page.evaluate(() => Number(document.body.dataset.rosTime))
  await page.keyboard.press('Space')
  await page.waitForTimeout(1200)
  await page.keyboard.press('Space')
  const after = await page.evaluate(() => Number(document.body.dataset.rosTime))
  record(`${f}: playback advances the clock`, after > before, `${before} → ${after}`)
  await page.locator('.fp-toolbar button', { hasText: 'Overview' }).click()
  await page.waitForTimeout(300)
  const defs = await page.locator('.ros-topics td:nth-child(6)').allTextContents()
  const rows = await page.locator('.ros-topics tbody tr').count()
  record(`${f}: every topic has a definition (file or built-in)`, rows > 0 && defs.length === rows && defs.every((d) => /^(file|built-in)$/.test(d.trim())), `${rows} topics: ${defs.join(', ')}`)
  writeFileSync(join(OUT, `${f}.overview.png`), await page.screenshot())
  const csp = await page.evaluate(() => window.__csp)
  record(`${f}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await page.close()
}
await browser.close()
server.close()
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1))
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} passed → ${OUT}`)
process.exitCode = failed ? 1 : 0
