// Interaction checks for the chemistry preview (editor/renderers/chem.ts), beyond run.mjs:
//  - every sample in samples/chem opens the way Orca routes it (text documents without a suffix, the
//    Microsoft debug-symbol .pdb as bytes), with the expected format, no page errors, no CSP violations
//    and no request leaving the page; damaged files end in a friendly error
//  - 3D: the canvas paints; style and colour switches change the picture; water toggle changes the atom
//    count; clicking an atom shows its facts; measuring two atoms gives a distance; labels; idle draws nothing
//  - models: the record buttons and menu step through MODEL records
//  - SD file table: filter, sort, a row click opens that record
//  - SMILES: the 2D drawing has the expected atom and bond counts
//  - Field menu: a chemical .sdf and a Gazebo .sdf open in their own field, switch both ways, and the
//    choice is remembered when the file is opened again
// Screenshots and results.json go to --out (default .orca/chem-interact[-webkit]).
//
//   node tools/harness/chem-interact.mjs [--out dir] [--engine webkit]
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/chem-interact${engine === 'webkit' ? '-webkit' : ''}`)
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

// A page outside the harness origin (no CSP) to count the painted pixels of a screenshot.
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

async function open(rel, { theme = 'dark', locale = 'en', page: reuse } = {}) {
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
  const file = rel.startsWith('samples/') ? rel : `samples/chem/${rel}`
  const route = orcaRoute(ROOT, 'plugin', file)
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(route)}`)
  await settled(page)
  await page.waitForTimeout(400)
  return { page, errors, outside, route }
}
const settled = (page, timeout = 60000) => page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout, polling: 100 })
const ds = (page) => page.evaluate(() => ({ ...document.body.dataset }))
const text = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.innerText ?? e.textContent).join(' | '), sel)
const stageShot = async (page, name) => {
  const buf = await page.locator('.chem-stage').first().screenshot()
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
/** Clicks a grid of points over the 3D stage until `done()` holds; returns the number of clicks. */
async function clickAtoms(page, done, { step = 24, from = 0 } = {}) {
  const box = await page.locator('.chem-stage canvas').boundingBox()
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const pts = []
  for (let r = 0; r <= 12; r++)
    for (let a = 0; a < Math.max(1, r * 6); a++) {
      const t = (a / Math.max(1, r * 6)) * Math.PI * 2
      pts.push([cx + Math.cos(t) * r * step, cy + Math.sin(t) * r * step])
    }
  for (let i = from; i < pts.length; i++) {
    await page.mouse.click(pts[i][0], pts[i][1])
    if (await done()) return i + 1
  }
  return 0
}

// ---- every sample opens as Orca would route it -----------------------------------------------------
const EXPECT = {
  'drugs.sdf': 'sdf',
  'few.smiles': 'smi',
  'library.smi': 'smi',
  'ibuprofen-sodium-v3000.mol': 'mol',
  'nitrobenzyl-alcohol-v2000.mol': 'mol',
  'molecules.mol2': 'mol2',
  'ligand.pdb': 'pdb',
  'protein.pdb': 'pdb',
  'peptide-models.pdb': 'pdb',
  'ligand.pdbqt': 'pdbqt',
  'vina-out.pdbqt': 'pdbqt'
}
const samples = readdirSync(join(ROOT, 'samples', 'chem')).filter((f) => statSync(join(ROOT, 'samples', 'chem', f)).isFile()).sort()
for (const f of samples) {
  const name = `open ${f}`
  const { page, errors, outside, route } = await open(f)
  const d = await ds(page)
  if (f.startsWith('broken.')) {
    const msg = await text(page, '.fp-state')
    record(`${name}: friendly error`, d.state === 'error' && msg.length > 10 && !/undefined|TypeError|\bat \w+ \(/.test(msg), msg.slice(0, 140))
  } else if (f === 'debug-symbols.pdb') {
    const facts = await text(page, '.chem-facts')
    record(`${name}: routed as bytes, file facts of Microsoft debug symbols`, route.kind === 'bytes' && d.state === 'ready' && /MSF 7\.00/.test(facts), `${route.kind}; ${facts.slice(0, 120)}`)
  } else {
    const fmt = EXPECT[f]
    record(`${name}: text document (no suffix) read as ${fmt}`, route.kind === 'text' && d.state === 'ready' && d.chemFormat === fmt, `${route.kind} ${d.state} ${d.chemFormat} in ${d.chemReadMs} ms`)
  }
  await page.screenshot({ path: join(OUT, `open-${f}.png`) })
  await finish(name, page, errors, outside)
}

// ---- protein: 3D styles, colours, toggles, picking, measuring --------------------------------------
{
  const name = 'protein'
  const { page, errors, outside } = await open('protein.pdb')
  const d0 = await ds(page)
  record(`${name}: opens in 3D as a cartoon`, d0.chemView === '3d' && d0.chemStyle === 'cartoon', `${d0.chemView} ${d0.chemStyle} ${d0.chemScheme}`)
  const s0 = await stageShot(page, `${name}-cartoon`)
  const p0 = await paint(s0)
  record(`${name}: canvas paints`, p0.share > 0.02 && p0.colours > 20, `${(p0.share * 100).toFixed(1)}% painted, ${p0.colours} colours`)
  const t0 = await page.evaluate(() => window.__raf)
  await page.waitForTimeout(800)
  const t1 = await page.evaluate(() => window.__raf)
  record(`${name}: idle draws nothing`, t1 - t0 <= 1, `${t1 - t0} frames in 0.8 s`)
  let prev = s0
  for (const style of ['ballstick', 'sticks', 'spacefill', 'wire']) {
    await page.selectOption('.fp-toolbar select[data-chem-style]', style)
    await afterDraw(page)
    const s = await stageShot(page, `${name}-${style}`)
    const st = await page.evaluate(() => document.querySelector('.chem-stage')?.dataset.style)
    record(`${name}: style ${style} changes the picture`, st === style && differs(prev, s))
    prev = s
  }
  await page.selectOption('.fp-toolbar select[data-chem-style]', 'cartoon')
  await afterDraw(page)
  prev = await stageShot(page)
  for (const scheme of ['chain', 'residue', 'bfactor', 'element', 'ss']) {
    await page.selectOption('.fp-toolbar select[data-chem-scheme]', scheme)
    await afterDraw(page)
    const s = await stageShot(page, `${name}-colour-${scheme}`)
    const legend = await text(page, '.chem-legend')
    record(`${name}: colour by ${scheme} changes the picture and the legend`, differs(prev, s) && legend.length > 0, legend.slice(0, 60))
    prev = s
  }
  const shown0 = await page.evaluate(() => Number(document.querySelector('.chem-stage')?.dataset.shown))
  await page.click('.fp-toolbar button[data-chem-toggle="water"]')
  await afterDraw(page)
  const shown1 = await page.evaluate(() => Number(document.querySelector('.chem-stage')?.dataset.shown))
  record(`${name}: water toggle changes the atoms shown`, shown0 !== shown1, `${shown0} → ${shown1}`)
  // picking in ball-and-stick
  await page.selectOption('.fp-toolbar select[data-chem-style]', 'ballstick')
  await afterDraw(page)
  const clicks = await clickAtoms(page, () => page.evaluate(() => !!document.body.dataset.chemPicked))
  const pick = await text(page, '.chem-pick')
  record(`${name}: clicking an atom shows its facts`, clicks > 0 && /Element|Residue/i.test(pick), `${clicks} clicks; ${pick.slice(0, 120)}`)
  await stageShot(page, `${name}-picked`)
  // hover tip
  const box = await page.locator('.chem-stage canvas').boundingBox()
  const picked = await page.evaluate(() => document.body.dataset.chemPicked)
  void picked
  await page.mouse.move(box.x + 5, box.y + 5)
  // measuring
  await page.click('.fp-toolbar button[data-chem-toggle="measure"]')
  let n = 0
  let dist = ''
  n = await clickAtoms(page, async () => {
    dist = await page.evaluate(() => document.querySelector('.chem-pick')?.dataset.distance ?? '')
    return Number(dist) > 0
  }, { step: 18 })
  record(`${name}: measure mode gives the distance of two atoms`, n > 0 && Number(dist) > 0.5 && Number(dist) < 200, `${dist} Å after ${n} clicks; ${(await text(page, '.chem-pick .chem-dist')).slice(0, 60)}`)
  await stageShot(page, `${name}-measure`)
  await page.click('.fp-toolbar button[data-chem-toggle="measure"]')
  await page.click('.fp-toolbar button[data-chem-toggle="labels"]')
  await afterDraw(page)
  const labels = await page.locator('.chem-labels span').count()
  record(`${name}: labels shown`, labels > 0, `${labels} labels`)
  await stageShot(page, `${name}-labels`)
  // table: atoms filtered by residue, a row selects the atom
  await page.click('.fp-toolbar button[data-chem-view="table"]')
  await page.selectOption('.chem-table-bar select', 'residues')
  await page.fill('.chem-table-bar input', 'ZN')
  await page.waitForTimeout(150)
  const rows = await page.locator('.chem-table tbody tr').count()
  record(`${name}: residue table filters`, rows >= 1 && rows <= 2, `${rows} rows for "ZN"`)
  await page.click('.fp-toolbar button[data-chem-view="info"]')
  const info = await text(page, '.chem-info')
  record(`${name}: Info lists formula, chains and the unit cell`, /Formula/.test(info) && /Chains/.test(info) && /Unit cell|CRYST1/i.test(info), info.slice(0, 140).replace(/\s+/g, ' '))
  await page.screenshot({ path: join(OUT, `${name}-info.png`) })
  await finish(name, page, errors, outside)
}

// ---- models: record buttons and menu ------------------------------------------------------------
{
  const name = 'models'
  const { page, errors, outside } = await open('peptide-models.pdb')
  const a = await stageShot(page)
  await page.click('.fp-toolbar button[title="Next record"]')
  await afterDraw(page)
  const b = await stageShot(page)
  const r1 = (await ds(page)).chemRecord
  await page.selectOption('.fp-toolbar select[data-chem-record]', '5')
  await afterDraw(page)
  const r5 = (await ds(page)).chemRecord
  record(`${name}: ▶ and the menu step through MODEL records, the picture changes`, r1 === '1' && r5 === '5' && differs(a, b), `${r1}, ${r5}`)
  await finish(name, page, errors, outside)
}

// ---- SD file: table filter, sort and row click ----------------------------------------------------
{
  const name = 'sd-table'
  const { page, errors, outside } = await open('drugs.sdf')
  const d = await ds(page)
  record(`${name}: 23 records, first opens in 2D`, d.chemRecords === '23' && d.chemView === '2d', `${d.chemRecords} ${d.chemView}`)
  await page.click('.fp-toolbar button[data-chem-view="table"]')
  const all = await page.locator('.chem-table tbody tr').count()
  await page.click('.chem-table th[data-key="mw"]')
  const firstAsc = await text(page, '.chem-table tbody tr:first-child td:nth-child(2)')
  await page.click('.chem-table th[data-key="mw"]')
  const firstDesc = await text(page, '.chem-table tbody tr:first-child td:nth-child(2)')
  record(`${name}: sorting by weight reverses the order`, all === 23 && firstAsc !== firstDesc, `${all} rows; ${firstAsc} / ${firstDesc}`)
  await page.fill('.chem-table-bar input', 'ibuprofen')
  await page.waitForTimeout(150)
  const rows = await page.locator('.chem-table tbody tr').count()
  const idx = await page.getAttribute('.chem-table tbody tr:first-child', 'data-index')
  await page.click('.chem-table tbody tr:first-child')
  await page.waitForTimeout(300)
  const after = await ds(page)
  const svg = await page.locator('.chem-2d svg.chem-svg').count()
  record(`${name}: filter finds one record, its row opens it`, rows === 1 && after.chemRecord === idx && after.chemView !== 'table' && (after.chemView !== '2d' || svg === 1), `${rows} rows; record ${after.chemRecord} (row ${idx}) in ${after.chemView}`)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  await finish(name, page, errors, outside)
}

// ---- SMILES: 2D drawing ------------------------------------------------------------------------------
{
  const name = 'smiles-2d'
  const { page, errors, outside } = await open('library.smi')
  const c = await page.evaluate(() => {
    const s = document.querySelector('.chem-2d svg.chem-svg')
    return { atoms: s?.dataset.atoms, bonds: s?.dataset.bonds, rings: s?.dataset.rings, view: document.body.dataset.chemView }
  })
  // aspirin: 13 heavy atoms, 13 bonds, one aromatic ring
  record(`${name}: aspirin drawn with 13 atoms, 13 bonds, 1 ring`, c.view === '2d' && c.atoms === '13' && c.bonds === '13' && c.rings === '1', JSON.stringify(c))
  await page.click('.fp-toolbar button[title="Next record"]')
  await page.waitForTimeout(200)
  const c2 = await page.evaluate(() => ({ atoms: document.querySelector('.chem-2d svg.chem-svg')?.dataset.atoms, rec: document.body.dataset.chemRecord }))
  record(`${name}: next record draws another molecule`, c2.rec === '1' && c2.atoms && c2.atoms !== '0', JSON.stringify(c2))
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  await finish(name, page, errors, outside)
}

// ---- Field menu: chemical .sdf and Gazebo .sdf, both ways, remembered --------------------------------
for (const [file, first, other] of [
  ['samples/sample-chemical.sdf', 'chem', 'robot'],
  ['samples/sample-model.sdf', 'robot', 'chem']
]) {
  const name = `field ${file.split('/').pop()}`
  const { page, errors, outside } = await open(file)
  const f0 = (await ds(page)).field
  await page.selectOption('.fp-toolbar select.fp-field', other)
  await page.waitForFunction((o) => document.body.dataset.field === o && ['ready', 'error'].includes(document.body.dataset.state ?? ''), other, { timeout: 30000, polling: 100 })
  await page.waitForTimeout(300)
  const d1 = await ds(page)
  const msg = await text(page, '.fp-state')
  // opened again: the choice is remembered
  await open(file, { page })
  const f2 = (await ds(page)).field
  const menu = await page.locator('.fp-toolbar select.fp-field').count()
  record(
    `${name}: opens as ${first}, switches to ${other}, remembered when opened again`,
    f0 === first && d1.field === other && f2 === other && menu === 1,
    `${f0} → ${d1.field} (${d1.state}${d1.chemFormat ? ' ' + d1.chemFormat : ''}${d1.state === 'error' ? ': ' + msg.slice(0, 80) : ''}) → reopened ${f2}`
  )
  if (other === 'chem') record(`${name}: XML in the chemistry field says to choose Robotics`, d1.state === 'error' && /Robotics/.test(msg), msg.slice(0, 120))
  await page.selectOption('.fp-toolbar select.fp-field', first)
  await page.waitForFunction((o) => document.body.dataset.field === o && document.body.dataset.state === 'ready', first, { timeout: 30000, polling: 100 })
  record(`${name}: switches back to ${first}`, true)
  await finish(name, page, errors, outside)
}

// ---- Korean, light theme ------------------------------------------------------------------------------
{
  const name = 'ko-light'
  const { page, errors, outside } = await open('vina-out.pdbqt', { theme: 'light', locale: 'ko' })
  // innerText of a <select> holds its option text in Chromium but not in WebKit: add the chosen labels explicitly
  const tb = `${await text(page, '.fp-toolbar')} ${await page.evaluate(() => [...document.querySelectorAll('.fp-toolbar select')].map((x) => x.selectedOptions[0]?.textContent ?? '').join(' '))}`
  record(`${name}: Korean toolbar, poses with affinity`, /공-막대|원소 색/.test(tb) && /kcal\/mol/.test(tb), tb.slice(0, 120))
  await page.click('.fp-toolbar button[data-chem-view="table"]')
  const kinds = await page.evaluate(() => [...document.querySelectorAll('.chem-table-bar select option')].map((o) => o.value))
  const rows = await page.locator('.chem-table tbody tr').count()
  record(`${name}: poses table lists 9 poses`, rows === 9 && kinds.length >= 2, `${rows} rows; tables ${kinds.join(', ')}`)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  await finish(name, page, errors, outside)
}

const failed = results.filter((r) => !r.ok)
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, results }, null, 2))
console.log(`\n${results.length - failed.length}/${results.length} passed (${engine}) → ${OUT}`)
await browser.close()
server.close()
void readFileSync
process.exit(failed.length ? 1 : 0)
