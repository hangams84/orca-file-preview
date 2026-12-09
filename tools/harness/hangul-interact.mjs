// Switches the HWP / HWPX toolbar toggles on the Hangul-built corpus (samples/hangul-truth): memo
// balloons on (the default with memos) and off, formatting marks (조판 부호) on and off, in the page
// and reading views. Checks what each state shows and saves screenshots plus results.json in --out
// (default .orca/hangul-interact).
//
//   node tools/harness/hangul-interact.mjs [--out dir] [--files a,b] [--locale ko|en] [--no-shots]
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/hangul-interact')
mkdirSync(OUT, { recursive: true })
const DIR = 'samples/hangul-truth'
const files =
  typeof args.files === 'string'
    ? args.files.split(',')
    : readdirSync(join(ROOT, DIR))
        .filter((f) => /\.(hwp|hwpx)$/i.test(f) && !f.includes('.noseg.'))
        .map((f) => `${DIR}/${f}`)
const locale = typeof args.locale === 'string' ? args.locale : 'ko'
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 })
const results = []
const safe = (s) => s.replace(/[^\w.-]+/g, '_').slice(-80)

async function shot(page, name) {
  if (args['no-shots']) return null
  const file = `${name}.png`
  await page.screenshot({ path: join(OUT, file), fullPage: false })
  return file
}

/** What the view shows now (visible elements only). */
const state = (page) =>
  page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((el) => el.getClientRects().length && getComputedStyle(el).display !== 'none').length
    const wrap = document.querySelector('.fp-hwp')
    const mm = document.querySelector('.mm')
    return {
      pages: document.querySelectorAll('.fp-page').length,
      balloons: vis('.hm-b'),
      leaders: vis('svg.hm-l polyline'),
      pane: vis('.hm-pane'),
      anchors: document.querySelectorAll('.mm[data-n]').length,
      highlight: mm ? getComputedStyle(mm).backgroundColor : null,
      marks: vis('.fm') + vis('.fm-s') + vis('.tb.fm-t'),
      breaks: vis('.fm-br') + vis('.hr-pb > span'),
      notes: vis('.hr-memo'),
      boxes: [...document.querySelectorAll('.hm-b')].map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.memo, Math.round(r.top), Math.round(r.bottom), b.style.top] }),
      wrap: wrap?.className ?? '',
      font: wrap?.style.fontSize,
      overlaps: (() => {
        // Balloons on the same page must not overlap.
        let n = 0
        for (const pg of document.querySelectorAll('.hm-pane')) {
          const r = [...pg.querySelectorAll(':scope > .hm-b')].map((b) => b.getBoundingClientRect())
          for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (r[i].bottom > r[j].top + 0.5 && r[j].bottom > r[i].top + 0.5) n++
        }
        return n
      })()
    }
  })

const button = (page, prefix) => page.locator(`.fp-toolbar button[title^="${prefix}"]`)

for (const file of files) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`)
  })
  const name = safe(file.split('/').pop())
  const r = { file, steps: [], errors, checks: [], pass: false }
  const step = async (label) => {
    await page.waitForTimeout(250)
    const s = await state(page)
    r.steps.push({ label, ...s, shot: await shot(page, `${name}.${label}`) })
    return s
  }
  const check = (ok, what) => r.checks.push({ ok: !!ok, what })
  try {
    await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=light&locale=${locale}`)
    await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 120000, polling: 100 })
    // Paint every page so balloons on later pages exist.
    await page.evaluate(async () => {
      const root = document.querySelector('.fp-hwp')?.parentElement
      if (!root) return
      for (let y = 0; y <= root.scrollHeight; y += root.clientHeight / 2) {
        root.scrollTop = y
        await new Promise((res) => setTimeout(res, 60))
      }
      root.scrollTop = 0
    })
    const hasMemos = (await button(page, '메모 보기').count()) > 0
    const s0 = await step('page')
    check(!s0.wrap.includes('marks') && s0.marks === 0, 'marks are off by default')
    if (hasMemos) {
      check(s0.wrap.includes('memos') && s0.balloons > 0 && s0.balloons === s0.leaders, 'memos shown by default with a leader per balloon')
      check(s0.overlaps === 0, 'balloons do not overlap')
      await button(page, '메모 보기').click()
      const s1 = await step('memos-off')
      check(s1.balloons === 0 && s1.leaders === 0 && s1.pane === 0 && /rgba\(0, 0, 0, 0\)|transparent/.test(s1.highlight ?? ''), 'hiding memos removes balloons, leaders, pane and highlights')
      await button(page, '메모 보기').click()
      const s2 = await step('memos-on')
      check(s2.balloons === s0.balloons, 'showing memos again restores the balloons')
    }
    await button(page, '조판 부호').click()
    const s3 = await step('marks')
    check(s3.marks > 0, 'marks drawn after switching them on')
    if (/breaks-page/.test(file)) check(s3.breaks > 0, 'page / column / section breaks drawn as labelled lines')
    await page.locator('.fp-toolbar button', { hasText: /^(읽기|Reading)$/ }).click()
    const s4 = await step('reading-marks')
    check(s4.marks > 0, 'marks in the reading view')
    if (hasMemos) check(s4.notes > 0, 'memos as side notes in the reading view')
    await button(page, '조판 부호').click()
    const s5 = await step('reading')
    check(s5.marks === 0, 'marks off again')
    if (hasMemos) {
      await page.locator('.mm').first().click()
      check((await page.locator('.hr-memo.on').count()) === 1, 'a click on an anchor marks its note')
      await button(page, '메모 보기').click()
      const s6 = await step('reading-memos-off')
      check(s6.notes === 0, 'hiding memos removes the side notes')
    }
  } catch (e) {
    errors.push(String(e?.message ?? e))
  }
  r.pass = !errors.length && r.checks.every((c) => c.ok)
  results.push(r)
  console.log(`${r.pass ? 'ok  ' : 'FAIL'} ${file} ${r.checks.filter((c) => !c.ok).map((c) => c.what).join('; ')} ${errors.join('; ')}`)
  await page.close()
}
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
await browser.close()
server.close()
const failed = results.filter((r) => !r.pass).length
console.log(`${results.length - failed}/${results.length} passed → ${relative(ROOT, OUT)}`)
process.exit(failed ? 1 : 0)
