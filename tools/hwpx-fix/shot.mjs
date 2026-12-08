// Screenshots of HWP / HWPX files in the preview (browser harness, light theme): the first pages of
// the page view (one PNG per page, at 100 %) and the top of the reading view.
//   node tools/hwpx-fix/shot.mjs --files samples/hangul-gen/a.hwpx,samples/hangul-gen/b.hwpx --out .orca/shots/after [--pages 3]
//   --plugin plugin-before   serve another top-level copy of the plugin (e.g. `git archive HEAD plugin`) for before shots
//   --files-glob samples/hangul-gen   every .hwp/.hwpx in a folder
import { mkdirSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from '../harness/lib.mjs'
import { orcaRoute, routeQuery } from '../harness/route.mjs'

const args = parseArgs()
const files = String(args.files ?? '').split(',').filter(Boolean)
if (typeof args['files-glob'] === 'string') for (const f of readdirSync(join(ROOT, args['files-glob'])).sort()) if (/\.hwpx?$/i.test(f)) files.push(`${args['files-glob']}/${f}`)
const PLUGIN = typeof args.plugin === 'string' ? args.plugin : 'plugin'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/shots')
const PAGES = Number(args.pages ?? 3)
mkdirSync(OUT, { recursive: true })
const server = await serve({ plugin: PLUGIN })
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const ctx = await browser.newContext({ viewport: { width: 900, height: 1200 } })
const errors = []
for (const file of files) {
  const name = basename(file).replace(/\.\w+$/, '')
  const page = await ctx.newPage()
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(`${name}: ${m.text()}`))
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  await page.goto(`${base}/harness?file=${encodeURIComponent(file).replace(/%2F/g, '/')}&theme=light&locale=ko${routeQuery(orcaRoute(ROOT, PLUGIN, file))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 30000, polling: 100 })
  const click = (re) => page.evaluate((src) => {
    const b = [...document.querySelectorAll('.fp-toolbar button')].find((x) => new RegExp(src).test(x.textContent.trim()))
    b?.click()
  }, re)
  await click('^(페이지|Page)$')
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(800)
  const n = await page.evaluate(() => document.querySelectorAll('[data-fp-page]').length)
  for (let i = 1; i <= Math.min(n, PAGES); i++) {
    const el = page.locator(`[data-fp-page="${i}"]`)
    await el.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await el.screenshot({ path: join(OUT, `${name}.page${i}.png`) })
  }
  await click('^(읽기|Reading)$')
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(OUT, `${name}.read.png`), fullPage: false })
  console.log(`${name}: ${n} pages`)
  await page.close()
}
await browser.close()
server.close()
if (errors.length) console.log('console:\n' + errors.join('\n'))
