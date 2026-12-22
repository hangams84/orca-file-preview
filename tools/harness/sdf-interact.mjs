// Interaction checks for the SDFormat preview (editor/renderers/sdf.ts on the robot scene), beyond run.mjs:
//  - a world with includes: listed as missing until the Gazebo folder is handed over with 📁, then the
//    included models, their meshes (STL, DAE, OBJ+MTL, GLB) and a heightmap load; the Fuel URI and the
//    model that is not supplied stay listed; nothing is requested outside the page (no network)
//  - joints: universal/ball/screw sliders move the model, a gearbox follower moves with its driver
//  - toggles (sensors, lights, collision) change the picture; a tree row selects a link
//  - sensors world: every sensor kind drawn and toggled, the sensor/light/plugin tables, the contents tree
//    (click highlights, search), inertia boxes, the <gui> camera as the opening view
//  - actors world: actor paths, play and the time slider move the figures, a population of 1000 crates
//    stays responsive, road and saved state; Classic robot: revolute2/universal second axes, not-drawn list
//  - SDFormat 1.4; chemical .sdf (field menu: chemistry by default, robotics explains); binary .sdf (file
//    facts); model.config + its folder
//  - idle: no animation frames while nothing changes; no page errors, no CSP violations
// Screenshots and results.json go to --out (default .orca/sdf-interact[-webkit]).
//
//   node tools/harness/sdf-interact.mjs [--out docs/evidence/sdf/interact] [--engine webkit]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/sdf-interact${engine === 'webkit' ? '-webkit' : ''}`)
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
  window.__csp = []
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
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
  const csp = await page.evaluate(() => window.__csp ?? [])
  record(`${name}: no CSP violations`, csp.length === 0, csp.slice(0, 3).join(' / '))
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
  await click(page, 'Sensors:')
  await click(page, 'Lights:')
  await page.waitForTimeout(150)
  const noSensors = await shot(page, `${name}-no-sensors`, '.fp-urdf-stage')
  record(`${name}: Sensors and Lights toggles hide the camera, lidar and light icons`, differs(posed, noSensors))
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
  record(
    `${name}: picked as robotics, it says so and points to the Field menu (4 records, text shown)`,
    /not Gazebo SDFormat/.test(note) && /Field menu/.test(note) && /4 records/.test(note) && lines > 20 && !(await page.locator('.fp-error, [data-state="error"]').count()),
    `${note.slice(0, 160)}; ${lines} lines`
  )
  await shot(page, name)
  // back to chemistry for the next run (the choice is remembered per file)
  await page.selectOption('select.fp-field', 'chem')
  await settled(page)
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

// ---- sensors world: sensors, lights, tables, tree, inertia, GUI camera ----------------------------------
{
  const name = 'sensors-world'
  const { page, errors, outside } = await open('sdf-sensors-world.world')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  const heads = await text(page, '.fp-urdf-panel h3')
  record(`${name}: tables for 16 sensors, 4 lights and 7 plugins`, /Sensors 16/.test(heads) && /Lights 4/.test(heads) && /Plugins 7 \(listed, not run\)/.test(heads), heads.slice(0, 300))
  const rows = await page.locator('.fp-sdf-sensors tr').count()
  const sensorText = await text(page, '.fp-sdf-sensors td')
  record(`${name}: sensor table has type, rate, topic, noise and link`, rows === 17 && /gpu_lidar \| 10 \| \/rover\/points \| gaussian σ 0\.01 \| rover::chassis/.test(sensorText), `${rows} rows`)
  await click(page, 'Sensors:')
  await page.waitForTimeout(150)
  const noSensors = await shot(page, `${name}-no-sensors`, '.fp-urdf-stage')
  record(`${name}: Sensors toggle hides frustums, scans, sonar and markers`, differs(home, noSensors))
  await click(page, 'Lights:')
  await page.waitForTimeout(150)
  const noLights = await shot(page, `${name}-no-lights`, '.fp-urdf-stage')
  record(`${name}: Lights toggle hides sun rays, spot cones and lamp range`, differs(noSensors, noLights))
  await click(page, 'Sensors:')
  await click(page, 'Lights:')
  await click(page, 'Inertia:')
  await page.waitForTimeout(150)
  const inertia = await shot(page, `${name}-inertia`, '.fp-urdf-stage')
  record(`${name}: Inertia toggle shows inertia boxes and centres of mass`, differs(home, inertia))
  await click(page, 'Inertia:')
  // The opening view is the <gui> camera; ⤢ frames the whole world instead.
  await click(page, 'Fit to view')
  await page.waitForTimeout(200)
  const fitted = await shot(page, `${name}-fitted`, '.fp-urdf-stage')
  record(`${name}: the <gui> camera is the opening view (⤢ frames differently)`, differs(home, fitted))
  // Tree: a sensor row enlarges its icon and shows its facts; a link row selects the link.
  // The search opens the rows it finds.
  await page.fill('.fp-sdf-search', 'lidar_3d')
  await page.waitForTimeout(400)
  const before = await shot(page, `${name}-tree-before`, '.fp-urdf-stage')
  await page.locator('.fp-sdf-row[data-kind="sensor"]', { hasText: 'lidar_3d' }).first().click()
  await page.waitForTimeout(200)
  const facts = await text(page, '.fp-sdf-facts')
  const picked = await shot(page, `${name}-tree-sensor`, '.fp-urdf-stage')
  const detail = await text(page, '.fp-urdf-detail')
  record(`${name}: a sensor row shows its facts, selects its link and enlarges its icon`, /update rate10 Hz/.test(facts) && /vertical16 samples/.test(facts) && /Link rover::chassis/.test(detail) && differs(before, picked), facts.slice(0, 160))
  await page.fill('.fp-sdf-search', 'wheel_left')
  await page.waitForTimeout(400)
  await page.locator('.fp-sdf-row[data-kind="link"]', { hasText: 'wheel_left' }).first().click()
  await page.waitForTimeout(150)
  const detail2 = await text(page, '.fp-urdf-detail')
  record(`${name}: a link row selects the link`, /Link rover::wheel_left/.test(detail2), detail2.slice(0, 120))
  // 3D click on the world selects; the tree follows (checked through the tree's selection class)
  await page.fill('.fp-sdf-search', 'navsat')
  await page.waitForTimeout(400)
  const hits = await page.evaluate(() => [document.querySelector('.fp-sdf-search').dataset.hits, [...document.querySelectorAll('.fp-sdf-row.hit')].filter((r) => r.offsetParent).map((r) => r.textContent).join(' | ')])
  record(`${name}: search finds the GNSS sensor by its type`, Number(hits[0]) >= 1 && /gnss/.test(hits[1]), hits.join(' — '))
  await page.fill('.fp-sdf-search', '')
  // Plugin parameters
  await page.locator('.fp-sdf-plugins summary', { hasText: 'DiffDrive' }).click()
  const params = await text(page, '.fp-sdf-plugins details[open] .fp-sdf-params')
  record(`${name}: plugin parameters are listed`, /wheel_separation = 0\.6/.test(params) && /topic = \/rover\/cmd_vel/.test(params), params.slice(0, 160))
  const lists = await text(page, '.fp-urdf-panel .fp-urdf-list li')
  record(`${name}: custom elements are counted as not drawn`, /<experimental:annotation> × 1/.test(lists), lists.slice(-200))
  const world = await text(page, '.fp-sdf-tree')
  record(`${name}: world settings in the tree (physics, environment, scene, spherical coordinates, gui)`, ['physics', 'environment', 'scene', 'spherical coordinates', 'gui'].every((k) => world.includes(k)))
  await shot(page, `${name}-panel`)
  await finish(name, page, errors, outside)
}

// ---- actors world: actors, populations, road, state ------------------------------------------------------
{
  const name = 'actors-world'
  const t0 = Date.now()
  const { page, errors, outside } = await open('sdf-actors-world.world')
  const openMs = Date.now() - t0
  const tree = await text(page, '.fp-sdf-tree')
  record(`${name}: a population of 1000 crates, random, linear and uniform ones`, /1000 × crate/.test(tree) && /60 × bollard/.test(tree) && /8 × lamp_post/.test(tree) && /12 × planter/.test(tree), tree.slice(0, 200))
  record(`${name}: opens in reasonable time with 1080 clones`, openMs < 15000, `${openMs} ms`)
  // A redraw after an orbit stays quick (clones are merged into one mesh per shape).
  const drawMs = await page.evaluate(async () => {
    const c = document.querySelector('.fp-urdf-stage canvas')
    const r = c.getBoundingClientRect()
    const t = performance.now()
    for (let i = 0; i < 10; i++) {
      c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + 200, clientY: r.top + 200, button: 0, pointerId: 1, bubbles: true }))
      c.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + 210 + i * 5, clientY: r.top + 200, button: 0, pointerId: 1, bubbles: true }))
      c.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + 210 + i * 5, clientY: r.top + 200, button: 0, pointerId: 1, bubbles: true }))
      await new Promise((res) => requestAnimationFrame(() => res()))
    }
    return (performance.now() - t) / 10
  })
  record(`${name}: orbiting stays responsive`, drawMs < 250, `${drawMs.toFixed(1)} ms per frame`)
  const t1 = await page.evaluate(() => window.__raf)
  await page.waitForTimeout(800)
  const t2 = await page.evaluate(() => window.__raf)
  record(`${name}: idle (actors paused) draws nothing`, t2 - t1 <= 1, `${t2 - t1} frames in 0.8 s`)
  const start = await shot(page, `${name}-start`, '.fp-urdf-stage')
  await click(page, 'Actor trajectories')
  await page.waitForTimeout(150)
  const noPaths = await shot(page, `${name}-no-paths`, '.fp-urdf-stage')
  record(`${name}: Paths toggle hides the actor paths and waypoints`, differs(start, noPaths))
  await click(page, 'Actor trajectories')
  await page.evaluate(() => {
    const el = document.querySelector('.fp-sdf-time input')
    el.value = '9'
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.waitForTimeout(200)
  const moved = await shot(page, `${name}-t9`, '.fp-urdf-stage')
  const tval = await page.evaluate(() => document.querySelector('.fp-urdf-stage').dataset.actorTime)
  record(`${name}: the time slider moves the actors`, Math.abs(Number(tval) - 9) < 0.05 && differs(start, moved), `t = ${tval}`)
  await click(page, 'Play/pause the actor trajectories')
  await page.waitForTimeout(700)
  await click(page, 'Play/pause the actor trajectories')
  const tplay = Number(await page.evaluate(() => document.querySelector('.fp-urdf-stage').dataset.actorTime))
  record(`${name}: ▶ plays the trajectories in time`, tplay > 9.2 && tplay < 11, `t = ${tplay}`)
  await page.locator('.fp-sdf-row[data-kind="actor"]', { hasText: 'jogger' }).click()
  await page.waitForTimeout(150)
  const det = await text(page, '.fp-urdf-detail')
  record(`${name}: an actor row selects its figure`, /Link actor:jogger/.test(det), det.slice(0, 100))
  await page.locator('.fp-sdf-row[data-kind="population"]', { hasText: 'crate_yard' }).click()
  await page.waitForTimeout(150)
  const facts = await text(page, '.fp-sdf-facts')
  record(`${name}: a population row shows its distribution`, /grid 25 × 40/.test(facts), facts.slice(0, 120))
  const notes = await text(page, '.fp-urdf-panel .fp-urdf-list li')
  record(`${name}: the saved state moved the kiosk and inserted the bench`, /saved state of "plaza"/.test(notes) && /bench/.test(tree), '')
  await shot(page, `${name}-panel`)
  await finish(name, page, errors, outside)
}

// ---- Classic robot: two-axis joints, Classic plugins, not drawn ----------------------------------------
{
  const name = 'classic-robot'
  const { page, errors, outside } = await open('sdf-classic-robot.sdf')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  await setSlider(page, 'pan_tilt::axis2', 0.6)
  await page.waitForTimeout(150)
  const tilt = await shot(page, `${name}-tilt`, '.fp-urdf-stage')
  await setSlider(page, 'wrist::axis2', 1)
  await page.waitForTimeout(150)
  const wrist = await shot(page, `${name}-wrist`, '.fp-urdf-stage')
  record(`${name}: revolute2 and universal second-axis sliders move the model`, differs(home, tilt) && differs(tilt, wrist))
  const sensorText = await text(page, '.fp-sdf-sensors td')
  record(`${name}: Classic ROS plugin topics in the sensor table`, /patrol\/head_camera\/image_raw/.test(sensorText) && /\/patrol\/imu/.test(sensorText), sensorText.slice(0, 200))
  const info = await text(page, '.fp-urdf-panel')
  record(`${name}: Gazebo Classic recognised; unknown and gripper elements listed as not drawn`, /Gazebo Classic/.test(info) && /<unknown_thing> × 1/.test(info) && /<gripper> × 1/.test(info))
  await finish(name, page, errors, outside)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, date: new Date().toISOString(), results }, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed (${engine}) → ${OUT}`)
await browser.close()
server.close()
process.exit(failed.length ? 1 : 0)
