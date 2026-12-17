// Legacy-encoded text (EUC-KR …) in the browser harness. Orca hands a text file to the editor tab decoded as
// UTF-8, so non-UTF-8 bytes arrive as U+FFFD (the mock host does the same):
//  - the editor shows a notice; picking the same file re-reads it in its own encoding;
//  - "Save as UTF-8…" offers a UTF-8 copy through orca.files.saveAs (CSV with a BOM, HTML re-declared);
//  - picking another file says so, and "Back" returns to the tab content;
//  - UTF-8 files get no notice; a DXF recovers but offers no copy (its code page stays);
//  - the File Preview panel offers the copy for a file opened there.
// Screenshots and results.json go to --out (default .orca/encoding-interact).
//
//   node tools/harness/encoding-interact.mjs [--out dir]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/encoding-interact')
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const sample = (f) => join(ROOT, 'samples', f)

async function open(file, locale = 'ko', theme = 'dark') {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    const t = m.text()
    // The HTML samples' own inline handlers are blocked by the sandbox on purpose.
    if (m.type() === 'error' && !/Failed to load resource|inline event handler/.test(t)) errors.push(t)
  })
  const route = orcaRoute(ROOT, 'plugin', `samples/${file}`)
  await page.goto(`${base}/harness?file=${encodeURIComponent(`samples/${file}`)}&theme=${theme}&locale=${locale}${routeQuery(route)}`)
  await ready(page)
  return { page, errors, route }
}
const ready = (page) =>
  page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 60000, polling: 100 })
const state = (page) =>
  page.evaluate(() => ({
    notice: document.querySelector('.fp-notice')?.hidden ? '' : document.querySelector('.fp-notice')?.textContent ?? '',
    info: document.querySelector('.fp-toolbar .fp-info')?.textContent ?? '',
    body: document.querySelector('.fp-content')?.textContent?.slice(0, 4000) ?? '',
    frames: [...document.querySelectorAll('iframe')].map((f) => f.contentDocument?.body?.textContent ?? '').join(' ').slice(0, 4000),
    buttons: [...document.querySelectorAll('.fp-toolbar button, .fp-notice button')].map((b) => b.textContent)
  }))
const pick = async (page, file) => {
  await page.evaluate(() => {
    document.body.dataset.state = 'loading'
  })
  await page.setInputFiles('.fp-notice input[type=file]', sample(file))
  await page.waitForFunction(() => /다시 읽었습니다|다릅니다|again|differs/.test(document.querySelector('.fp-notice')?.textContent ?? ''), null, { timeout: 30000 })
  await ready(page)
}
const save = async (page) => {
  await page.locator('.fp-toolbar button', { hasText: /UTF-8로 저장|Save as UTF-8/ }).click()
  await page.waitForFunction(() => (window.__saved ?? []).length > 0, null, { timeout: 10000 })
  const s = (await page.evaluate(() => window.__saved))[0]
  return { ...s, bytes: Uint8Array.from(s.bytes) }
}
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const KO = /[가-힣]{2}/

for (const [file, type] of [['sample-euckr.txt', 'txt'], ['sample-euckr.csv', 'csv'], ['sample-euckr.html', 'html']]) {
  const { page, errors, route } = await open(file)
  record(`${file}: Orca routes it as text`, route?.kind === 'text', JSON.stringify(route))
  const before = await state(page)
  record(`${file}: notice about lost characters`, /깨진 문자/.test(before.notice) && /원본 파일 열기/.test(before.notice), before.notice.slice(0, 80))
  await shot(page, `${type}-notice`)
  await pick(page, file)
  const after = await state(page)
  record(`${file}: the same file re-reads as EUC-KR`, /EUC-KR/.test(after.notice) && /EUC-KR/.test(after.info), `${after.notice} | ${after.info}`)
  record(`${file}: Korean text is back`, KO.test(after.body + after.frames) && !/\uFFFD/.test(after.body), (after.body + after.frames).replace(/\s+/g, ' ').slice(0, 80))
  await shot(page, `${type}-recovered`)
  const saved = await save(page)
  const expected = new TextDecoder('euc-kr').decode(readFileSync(sample(file)))
  const text = new TextDecoder('utf-8', { fatal: true }).decode(saved.bytes)
  const bom = saved.bytes[0] === 0xef && saved.bytes[1] === 0xbb && saved.bytes[2] === 0xbf
  const body = type === 'html' ? expected.replace(/(<meta[^>]+charset\s*=\s*["']?\s*)[\w.:-]+/i, '$1utf-8') : expected
  record(
    `${file}: "Save as UTF-8" gives ${saved.name}, UTF-8${type === 'csv' ? ' with a BOM' : ''}`,
    saved.name === file.replace(/\.(\w+)$/, '.utf8.$1') && text === body && bom === (type === 'csv'),
    `${saved.name} ${saved.mimeType} ${saved.bytes.length} B bom=${bom}`
  )
  if (type === 'html') record(`${file}: the copy declares utf-8`, /<meta[^>]+charset\s*=\s*["']?utf-8/i.test(text))
  record(`${file}: no errors`, errors.length === 0, errors.slice(0, 2).join(' | '))
  await page.close()
}

{
  const { page, errors } = await open('sample-euckr.txt', 'en')
  await pick(page, 'sample.txt')
  const s = await state(page)
  record('another file: the notice says it differs (en)', /differs/.test(s.notice), s.notice.slice(0, 100))
  await page.getByRole('button', { name: 'Back to the tab content' }).click()
  await page.waitForFunction(() => /Open the original file/.test(document.querySelector('.fp-notice')?.textContent ?? ''))
  await ready(page)
  const back = await state(page)
  record('another file: "Back" returns to the tab content', /\uFFFD/.test(back.body), back.body.slice(0, 60))
  record('another file: no errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await page.close()
}

for (const file of ['sample.txt', 'sample.csv', 'sample.html']) {
  const { page, errors } = await open(file)
  const s = await state(page)
  record(`${file} (UTF-8): no notice, no UTF-8 button`, s.notice === '' && !s.buttons.some((b) => /UTF-8/.test(b)), s.notice.slice(0, 60))
  record(`${file}: no errors`, errors.length === 0, errors.slice(0, 2).join(' | '))
  await page.close()
}

{
  const { page, errors } = await open('sample-r12.dxf')
  const s = await state(page)
  record('sample-r12.dxf: notice', /깨진 문자/.test(s.notice), s.notice.slice(0, 60))
  await pick(page, 'sample-r12.dxf')
  const after = await state(page)
  record('sample-r12.dxf: recovers, no UTF-8 copy (the DXF code page stays)', /EUC-KR/.test(after.notice) && !after.buttons.some((b) => /UTF-8/.test(b)), after.notice)
  await shot(page, 'dxf-recovered')
  record('sample-r12.dxf: no errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await page.close()
}

{
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}/harness?panel=1&entry=${encodeURIComponent('panel/main.ts')}&theme=dark&locale=ko`)
  await page.waitForSelector('#fp-panel-open', { state: 'attached' })
  await page.setInputFiles('#fp-panel-open', sample('sample-euckr.csv'))
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && /EUC-KR/.test(document.querySelector('.fp-info')?.textContent ?? ''), null, { timeout: 30000 })
  const saved = await save(page)
  record('panel: an EUC-KR CSV offers a UTF-8 copy', saved.name === 'sample-euckr.utf8.csv' && saved.bytes[0] === 0xef, `${saved.name} ${saved.bytes.length} B`)
  await shot(page, 'panel-csv')
  record('panel: no errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await page.close()
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
