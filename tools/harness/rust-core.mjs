// The Rust core (fpcore.wasm) in the browser harness (Orca-like CSP, mock host):
//  - the core loads in the editor frame (document.body.dataset.core === 'rust'), no CSP violation
//  - each file below renders the same with the core and without it (globalThis.__fpNoWasm = true, the
//    TypeScript kernels): same state, same visible text, same canvas pixels (broken.* / damaged.* samples
//    may end in the error view)
//
//   node tools/harness/rust-core.mjs [--engine webkit] [--out dir]
// Files: FILES below plus every line of tools/harness/rust-core.files.txt (one sample path per line, # comments).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/rust-core${engine === 'webkit' ? '-webkit' : ''}`)
mkdirSync(OUT, { recursive: true })

const FILES = ['samples/ros/demo-ros1-lz4.bag', 'samples/ros/demo-ros1-lz4.mcap']
const listFile = join(ROOT, 'tools/harness/rust-core.files.txt')
if (existsSync(listFile))
  for (const line of readFileSync(listFile, 'utf8').split(/\r?\n/)) {
    const f = line.replace(/#.*/, '').trim()
    if (f && !FILES.includes(f)) FILES.push(f)
  }

const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = engine === 'webkit' ? await (await import('playwright-core')).webkit.launch({ headless: true }) : await launch(args)
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}

async function snapshot(file, noWasm) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' && !/Failed to load resource/.test(t)) errors.push(t)
    if (/Content Security Policy|Refused to/i.test(t)) errors.push(`CSP: ${t}`)
  })
  await page.addInitScript((off) => {
    if (off) globalThis.__fpNoWasm = true
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  }, noWasm)
  const t0 = Date.now()
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=dark&locale=en${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 90000, polling: 100 })
  const ms = Date.now() - t0
  await page.waitForTimeout(1200) // panels paint after the first frame
  // Pictures decode asynchronously (createImageBitmap, video frames): wait until two snapshots agree.
  const take = () => page.evaluate(() => {
    let hash = 2166136261
    const each = []
    const canvases = [...document.querySelectorAll('canvas')].filter((c) => c.width > 0 && c.height > 0)
    for (const c of canvases) {
      let h1 = 2166136261
      try {
        const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data
        if (d) for (let i = 0; i < d.length; i += 7) {
          hash = Math.imul(hash ^ d[i], 16777619)
          h1 = Math.imul(h1 ^ d[i], 16777619)
        }
      } catch {
        // a canvas of another context kind
      }
      each.push(`${c.width}x${c.height}:${(h1 >>> 0).toString(16)}${c.closest('[title]')?.getAttribute('title') ? ` (${c.closest('[title]').getAttribute('title').slice(0, 40)})` : ''}`)
    }
    const text = (document.querySelector('#root, main, body')?.innerText ?? '').replace(/\d+(\.\d+)?\s*ms\b/g, '# ms')
    return { state: document.body.dataset.state, core: document.body.dataset.core, text, canvases: canvases.length, hash: hash >>> 0, each, csp: window.__csp }
  })
  let snap = await take()
  for (let k = 0; k < 8; k++) {
    await page.waitForTimeout(400)
    const next = await take()
    const same = next.hash === snap.hash && next.text === snap.text
    snap = next
    if (same) break
  }
  if (!noWasm) writeFileSync(join(OUT, `${file.replace(/[\\/:]/g, '_')}.png`), await page.screenshot())
  await page.close()
  return { ...snap, errors, ms }
}

let first = true
for (const file of FILES.filter((f) => typeof args.only !== 'string' || f.includes(args.only))) {
  const rs = await snapshot(file, false)
  const ts = await snapshot(file, true)
  if (first) {
    record('the core loads in the editor frame', rs.core === 'rust', `data-core=${rs.core}`)
    record('turned off, the frame says so', ts.core === 'off', `data-core=${ts.core}`)
    first = false
  }
  // broken.* / damaged.* samples may end in the error view (then with the same text as TypeScript, below)
  const okState = rs.state === 'ready' || (/(^|\/)(broken|damaged)\./.test(file) && rs.state === 'error')
  record(`${file}: opens with the core`, okState && rs.errors.length === 0 && rs.csp.length === 0, [...rs.errors, ...rs.csp].slice(0, 2).join(' | ') || `${rs.ms} ms`)
  const sameText = rs.text === ts.text
  let diff = ''
  if (!sameText) {
    const a = rs.text.split('\n')
    const b = ts.text.split('\n')
    const i = a.findIndex((l, k) => l !== b[k])
    diff = `first differing line ${i}: "${a[i]?.slice(0, 80)}" vs "${b[i]?.slice(0, 80)}"`
  }
  record(`${file}: same as the TypeScript kernels`, rs.state === ts.state && sameText && rs.hash === ts.hash && rs.canvases === ts.canvases, diff || `${rs.canvases} canvases, pixels ${rs.hash === ts.hash ? 'identical' : `differ (canvas ${rs.each.map((e, k) => (e === ts.each[k] ? null : `#${k} ${e} vs ${ts.each[k]}`)).filter(Boolean).join('; ')})`} · Rust ${rs.ms} ms, TypeScript ${ts.ms} ms`)
}

await browser.close()
server.close()
const failed = results.filter((r) => !r.ok).length
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, results }, null, 1))
console.log(`\nrust-core (${engine}): ${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
