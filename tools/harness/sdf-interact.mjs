// Interaction checks for the SDFormat preview (editor/renderers/sdf.ts on the robot scene), beyond run.mjs:
//  - a world with includes: listed as missing until the Gazebo folder is handed over with 📁, then the
//    included models, their meshes (STL, DAE, OBJ+MTL, GLB) and a heightmap load; the Fuel URI and the
//    model that is not supplied stay listed; nothing is requested outside the page (no network)
//  - joints: universal/ball/screw sliders move the model, a gearbox follower moves with its driver
//  - toggles (sensors, collision) change the picture; a tree row selects a link
//  - SDFormat 1.4; chemical .sdf (chemistry preview, then Robotics in the Field menu: record list); binary .sdf (file facts); model.config + its folder
//  - idle: no animation frames while nothing changes
// Screenshots and results.json go to --out (default .orca/sdf-interact).
//
//   node tools/harness/sdf-interact.mjs [--out docs/evidence/sdf/interact]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/sdf-interact')
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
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
})

async function open(rel, locale = 'en') {
  const page = await context.newPage()
  const errors = []
  const outside = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()))
  page.on('request', (r) => {
    const u = r.url()
    if (!u.startsWith(base) && !/^(blob|data):/.test(u)) outside.push(u)
  })
  const file = rel.startsWith('samples/') ? rel : `samples/${rel}`
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=dark&locale=${locale}${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
  await settled(page)
  await page.waitForTimeout(300)
  return { page, errors, outside }
}
const settled = (page, timeout = 60000) => page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout, polling: 100 })
const shot = async (page, name, selector = 'body') => {
  const buf = await page.locator(selector).first().screenshot()
  writeFileSync(join(OUT, `${name}.png`), buf)
  return buf
}
const differs = (a, b) => Buffer.compare(a, b) !== 0
const text = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent).join(' | '), sel)
const click = (page, title) => page.locator(`.fp-toolbar button[title^="${title}"]`).click()
const setSlider = (page, name, value) =>
  page.evaluate(
    ([n, v]) => {
      const el = document.querySelector(`.fp-urdf-joint input[aria-label="${n}"]`)
      el.value = String(v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    },
    [name, value]
  )
async function pickFolder(page, path) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.fp-toolbar button', { hasText: '📁' }).click()])
  await chooser.setFiles(path)
}
const waitMeshes = (page, want, timeout = 30000) =>
  page
    .waitForFunction((w) => document.querySelector('.fp-urdf-stage')?.dataset.meshes === w, want, { timeout, polling: 100 })
    .then(() => true)
    .catch(() => false)
const meshes = (page) => page.evaluate(() => document.querySelector('.fp-urdf-stage')?.dataset.meshes ?? '')
async function finish(name, page, errors, outside = []) {
  record(`${name}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' / '))
  if (outside) record(`${name}: no request leaves the page`, outside.length === 0, outside.slice(0, 3).join(' / '))
  await page.close()
}

// ---- world + Gazebo folder -------------------------------------------------------------------------
{
  const name = 'world-folder'
  const { page, errors, outside } = await open('gazebo/worlds/sample_world.world')
  const before = await shot(page, `${name}-before`)
  const info0 = await text(page, '.fp-toolbar .fp-info')
  const lists0 = await text(page, '.fp-urdf-panel h3')
  record(`${name}: without files, 5 includes are listed as not loaded`, /Includes not loaded 5/.test(lists0), lists0.slice(0, 200))
  const t0 = await page.evaluate(() => window.__raf)
  await page.waitForTimeout(800)
  const t1 = await page.evaluate(() => window.__raf)
  record(`${name}: idle draws nothing`, t1 - t0 <= 1, `${t1 - t0} frames in 0.8 s`)
  await pickFolder(page, join(ROOT, 'samples', 'gazebo'))
  const ok = await waitMeshes(page, '7/7')
  await page.waitForTimeout(800)
  const after = await shot(page, `${name}-after`)
  const info1 = await text(page, '.fp-toolbar .fp-info')
  const lists1 = await text(page, '.fp-urdf-panel h3')
  const inc = await text(page, '.fp-urdf-panel .fp-urdf-list li')
  record(`${name}: includes load, 7 meshes (STL, DAE, OBJ, GLB, heightmap) replace their placeholders`, ok, `${info0} → ${info1}; meshes ${await meshes(page)}`)
  record(`${name}: Fuel URI and the missing model stay listed`, /Includes not loaded 2/.test(lists1) && /fuel\.gazebosim\.org/.test(inc) && /not_supplied_model/.test(inc), lists1.slice(0, 160))
  record(`${name}: plugins and sensors listed`, /Plugins \d+ \(listed, not run\)/.test(lists1) && /Sensors [1-9]/.test(lists1), lists1.slice(0, 300))
  record(`${name}: picture changes`, differs(before, after))
  // Joints of the included robots move
  const arm = await shot(page, `${name}-home`, '.fp-urdf-stage')
  await setSlider(page, 'arm_bot::shoulder', 0.9)
  await setSlider(page, 'arm_bot::elbow', -1.3)
  await page.waitForTimeout(250)
  const posed = await shot(page, `${name}-posed`, '.fp-urdf-stage')
  record(`${name}: included arm joints move`, differs(arm, posed))
  await finish(name, page, errors, outside)
}

// ---- one model: joints, toggles, selection ------------------------------------------------------------
{
  const name = 'model'
  const { page, errors, outside } = await open('sample-model.sdf')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  await setSlider(page, 'u_joint', 0.6)
  await setSlider(page, 'u_joint::axis2', -0.6)
  await setSlider(page, 'ball_joint::pitch', 0.8)
  await setSlider(page, 'lead_screw', 5)
  await setSlider(page, 'tower_yaw', 1.2)
  await setSlider(page, 'gear_a_joint', 1)
  await page.waitForTimeout(250)
  const posed = await shot(page, `${name}-posed`, '.fp-urdf-stage')
  record(`${name}: universal, ball, screw, revolute sliders move the model`, differs(home, posed))
  const screw = await text(page, '.fp-urdf-joint:has(input[aria-label="lead_screw"]) .v')
  record(`${name}: screw shows angle and travel`, /28[56]\.\d° · 0\.04\d m/.test(screw), screw)
  const gear = await text(page, '.fp-urdf-joint:has(input[aria-label="gear_b_joint"]) .v')
  record(`${name}: gearbox follower turns −2× its driver`, /-11[45]\.\d°/.test(gear), gear)
  await click(page, 'Sensor, camera and light icons')
  await page.waitForTimeout(150)
  const noSensors = await shot(page, `${name}-no-sensors`, '.fp-urdf-stage')
  record(`${name}: Sensors toggle hides the camera, lidar and light icons`, differs(posed, noSensors))
  await click(page, 'Show collision geometry')
  await page.waitForTimeout(150)
  const coll = await shot(page, `${name}-collision`, '.fp-urdf-stage')
  record(`${name}: Collision toggle shows collision shapes`, differs(noSensors, coll))
  await page.locator('.fp-urdf-tree li', { hasText: /^head/ }).first().click()
  await page.waitForTimeout(150)
  const detail = await text(page, '.fp-urdf-detail')
  record(`${name}: tree row selects a link and shows its sensors`, /Parent joint head_spin \(continuous\)/.test(detail) && /head_camera \(rgbd_camera\)/.test(detail), detail.slice(0, 200))
  await click(page, 'Reset pose')
  await page.waitForTimeout(150)
  await shot(page, `${name}-panel`)
  await finish(name, page, errors, outside)
}

// ---- SDFormat 1.4 --------------------------------------------------------------------------------------
{
  const name = 'sdf14'
  const { page, errors } = await open('sample-sdf14.sdf')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  await setSlider(page, 'hinge', 1.2)
  await page.waitForTimeout(200)
  const posed = await shot(page, `${name}-posed`, '.fp-urdf-stage')
  const info = await text(page, '.fp-toolbar .fp-info')
  record(`${name}: 1.4 file draws and its hinge moves`, /SDF 1\.4/.test(info) && differs(home, posed), info)
  await finish(name, page, errors)
}

// ---- chemistry, binary, model.config ---------------------------------------------------------------
{
  const name = 'chemical'
  const { page, errors } = await open('sample-chemical.sdf')
  // a chemical SD file opens in the chemistry preview; the Field menu switches it to Robotics
  const chem = await page.evaluate(() => ({ field: document.body.dataset.field, format: document.body.dataset.chemFormat, records: document.body.dataset.chemRecords }))
  record(`${name}: opens in the chemistry preview (Field menu: chemistry)`, chem.field === 'chem' && chem.format === 'sdf' && chem.records === '4', JSON.stringify(chem))
  await page.selectOption('.fp-toolbar select.fp-field', 'robot')
  await page.waitForFunction(() => document.body.dataset.field === 'robot' && ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 30000, polling: 100 })
  await page.waitForTimeout(300)
  const note = await text(page, '.fp-sdf-note')
  const lines = await page.locator('.fp-text .ln').count()
  record(`${name}: labelled as chemical data with 4 records, shown as text`, /Chemical structure data/.test(note) && /4 records/.test(note) && lines > 20, `${note.slice(0, 120)}; ${lines} lines`)
  await shot(page, name)
  await finish(name, page, errors)
}
{
  const name = 'binary'
  const { page, errors } = await open('sample-binary.sdf')
  const h = await text(page, '.fp-sdf-page h2, .fp-sdf-page pre')
  record(`${name}: file facts and a hex dump, no crash`, /Binary \.sdf file/.test(h) && /000000 {2}01 00 00 00/.test(h), h.slice(0, 100))
  await shot(page, name)
  await finish(name, page, errors)
}
{
  const name = 'model-config'
  const { page, errors } = await open('gazebo/models/diff_bot/model.config')
  const h = await text(page, '.fp-sdf-page')
  record(`${name}: metadata shown`, /model\.config: diff_bot/.test(h) && /SDF 1\.9/.test(h), h.slice(0, 120))
  await shot(page, `${name}-before`)
  await pickFolder(page, join(ROOT, 'samples', 'gazebo', 'models', 'diff_bot'))
  const ok = await waitMeshes(page, '3/3')
  await page.waitForTimeout(600)
  await shot(page, `${name}-after`)
  const lists = await text(page, '.fp-urdf-panel h3')
  record(`${name}: its folder shows the model with meshes`, ok && /model\.config/.test(lists), `${await meshes(page)}; ${lists.slice(0, 120)}`)
  await finish(name, page, errors)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed → ${OUT}`)
await browser.close()
server.close()
process.exit(failed.length ? 1 : 0)
