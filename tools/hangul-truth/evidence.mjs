// Evidence for the Hangul-built corpus (samples/hangul-truth): our page view of every document at
// Hangul's page image scale (memos hidden, as Hangul's page images have none), the memo documents
// again with their balloons, and the layout comparison of compare.mjs. evidence.py then measures the
// visual difference against Hangul's page images and the memo placement against Hangul's PDF, and
// writes the report.
//
//   node tools/hangul-truth/evidence.mjs [--out docs/evidence/hangul-format]
//   python tools/hangul-truth/evidence.py [--out docs/evidence/hangul-format]
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { launch, parseArgs, ROOT, serve } from '../harness/lib.mjs'
import { compareDoc } from './compare.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : 'docs/evidence/hangul-format')
const IMG = join(OUT, 'img')
mkdirSync(IMG, { recursive: true })
const DIR = 'samples/hangul-truth'
const names = readdirSync(join(ROOT, DIR, 'truth'))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -5))
const VARIANTS = ['.hwpx', '.hwp', '.noseg.hwpx']

const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 })
const rows = []

for (const name of names) {
  for (const v of VARIANTS) {
    const file = `${DIR}/${name}${v}`
    if (!existsSync(join(ROOT, file))) continue
    const cmp = compareDoc(name, v)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=light&locale=ko`)
    await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 120000, polling: 100 })
    const memoBtn = page.locator('.fp-toolbar button[title^="메모 보기"]')
    const hasMemos = (await memoBtn.count()) > 0
    // 1 em = 10 px: the A4 page is 595 px wide, as Hangul's page images.
    const paintAll = () =>
      page.evaluate(async () => {
        const wrap = document.querySelector('.fp-hwp')
        wrap.style.fontSize = '10px'
        const root = wrap.parentElement
        for (let y = 0; y <= root.scrollHeight; y += root.clientHeight / 2) {
          root.scrollTop = y
          await new Promise((r) => setTimeout(r, 80))
        }
        root.scrollTop = 0
        await document.fonts?.ready
        await new Promise((r) => setTimeout(r, 300))
      })
    const shots = []
    const memoShots = []
    let balloons = []
    if (hasMemos) {
      await paintAll()
      // Balloons, anchors and body lines in HWPUNIT of each page (1 em = 1000).
      balloons = await page.evaluate(() =>
        [...document.querySelectorAll('.hp-row')].map((row) => {
          const pg = row.querySelector('.fp-page')
          const pr = pg.getBoundingClientRect()
          const fs = parseFloat(getComputedStyle(pg).fontSize)
          const u = (px) => Math.round((px * 1000) / fs)
          return {
            // Tops of the balloon header text and of the text spans (as Hangul's PDF text boxes).
            balloons: [...row.querySelectorAll('.hm-b')].map((b) => ({ memo: Number(b.dataset.memo), top: u(b.querySelector('.hm-h .a').getBoundingClientRect().top - pr.top), box: u(b.getBoundingClientRect().top - pr.top), height: u(b.offsetHeight) })),
            anchors: [...pg.querySelectorAll('.mm[data-n]')].map((a) => ({ memo: Number(a.dataset.n), top: u(a.getBoundingClientRect().top - pr.top) })),
            lines: [...pg.querySelectorAll('.hl > .ht')].slice(0, 3).map((l) => ({ text: l.textContent, top: u(l.getBoundingClientRect().top - pr.top) }))
          }
        })
      )
      const rowEls = await page.locator('.hp-row').all()
      for (let i = 0; i < rowEls.length; i++) {
        const f = `${name}${v}.memo.p${i + 1}.png`
        await rowEls[i].screenshot({ path: join(IMG, f) })
        memoShots.push(f)
      }
      await memoBtn.click()
    }
    await paintAll()
    const pages = await page.locator('.fp-page').all()
    for (let i = 0; i < pages.length; i++) {
      const f = `${name}${v}.p${i + 1}.png`
      await pages[i].screenshot({ path: join(IMG, f) })
      shots.push(f)
    }
    rows.push({ name, variant: v, file, ...cmp, perPage: cmp.perPage, shots, memoShots, balloons, errors })
    console.log(`${name}${v}: ${shots.length} pages${memoShots.length ? `, ${memoShots.length} memo shots` : ''}${errors.length ? ' ERRORS ' + errors.join('; ') : ''}`)
    await page.close()
  }
}
writeFileSync(join(OUT, 'ours.json'), JSON.stringify(rows, null, 1))
await browser.close()
server.close()
console.log(`→ ${relative(ROOT, OUT)}`)
