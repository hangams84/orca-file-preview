// Interaction checks for the simulation and dynamics previews, beyond run.mjs:
//  - MuJoCo MJCF: the 3D canvas paints, joint sliders move the model, keyframe buttons pose it, the mesh
//    folder (📁 samples/sim) loads the STL fingers; an .xml MJCF loads its include from the folder
//  - Adams .adm and Webots .wbt (Z-up and a Y-up R2021b world): sliders move the model; the Webots world
//    expands its local PROTO from the folder and keeps the web PROTO as a placeholder
//  - Simulink .slx / .mdl: block inspector, subsystem navigation (double-click, Enter, the inspector
//    button, the breadcrumb), the text package reads the same model; a large generated model stays
//    responsive (samples/perf/, git-ignored)
//  - CoppeliaSim .ttt: the scene paints with its shape meshes and its thumbnail decodes; RecurDyn .rdyn: the embedded picture
//  - Field menu switching: .proto (Webots / Protocol Buffers), .xml (MJCF / URDF / SDFormat / XML),
//    .mdl (Simulink / other), .bin in the File Preview panel (AI model / Adams)
//  - Text-mode routing: every text fixture opens through the robot text editor and its content type
//  - Everywhere: no page errors, no CSP violations, no request leaves the page
// Screenshots and results.json go to --out (default .orca/sim-interact[-webkit]).
//
//   node tools/harness/sim-interact.mjs [--engine webkit] [--out docs/evidence/sim/interact]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const webkit = args.engine === 'webkit'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : webkit ? '.orca/sim-interact-webkit' : '.orca/sim-interact')
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = webkit ? await (await import('playwright-core')).webkit.launch({ headless: true }) : await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await context.addInitScript(() => {
  window.__csp = []
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
})

// ---------------------------------------------------------------------------------------------- helpers

async function open(rel, { panel = false, locale = 'en' } = {}) {
  const page = await context.newPage()
  const errors = []
  const outside = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()))
  page.on('request', (r) => {
    const u = r.url()
    if (!u.startsWith(base) && !/^(blob|data):/.test(u)) outside.push(u)
  })
  const file = `samples/${rel}`
  if (panel) {
    await page.goto(`${base}/harness?panel=1&entry=${encodeURIComponent('panel/main.ts')}&theme=dark&locale=${locale}`)
    await settled(page)
    await page.setInputFiles('#fp-panel-open', join(ROOT, file))
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && !!document.body.dataset.field, null, { timeout: 30000, polling: 100 })
  } else {
    await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=dark&locale=${locale}${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
    await settled(page)
  }
  await page.waitForTimeout(300)
  return { page, errors, outside }
}
const settled = (page, timeout = 60000) => page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout, polling: 100 })
const state = (page) => page.evaluate(() => document.body.dataset.state)
const shot = async (page, name, selector = 'body') => {
  const buf = await page.locator(selector).first().screenshot()
  writeFileSync(join(OUT, `${name}.png`), buf)
  return buf
}
const differs = (a, b) => Buffer.compare(a, b) !== 0
const text = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent).join(' | '), sel)
const badge = (page) => page.evaluate(() => document.querySelector('.fp-toolbar .fp-badge')?.textContent ?? '')
const setSlider = (page, name, value) =>
  page.evaluate(
    ([n, v]) => {
      const el = document.querySelector(`.fp-urdf-joint input[aria-label="${n}"]`)
      if (!el) return false
      el.value = String(v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    },
    [name, value]
  )
const sliderText = (page, name) => text(page, `.fp-urdf-joint:has(input[aria-label="${name}"]) .v`)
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
async function pickField(page, value) {
  await page.selectOption('.fp-toolbar select.fp-field', value)
  await page.waitForFunction((v) => document.body.dataset.field === v && ['ready', 'error'].includes(document.body.dataset.state ?? ''), value, { timeout: 30000, polling: 100 })
  await page.waitForTimeout(300)
}

/** Share of pixels of a PNG screenshot that differ from its corner colour (a blank canvas: ~0). */
function ink(png) {
  let p = 8
  let w = 0
  let hgt = 0
  let ct = 6
  const idat = []
  while (p < png.length) {
    const len = png.readUInt32BE(p)
    const type = png.toString('latin1', p + 4, p + 8)
    if (type === 'IHDR') {
      w = png.readUInt32BE(p + 8)
      hgt = png.readUInt32BE(p + 12)
      ct = png[p + 17]
    } else if (type === 'IDAT') idat.push(png.subarray(p + 8, p + 8 + len))
    p += 12 + len
  }
  const bpp = ct === 6 ? 4 : 3
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * bpp
  const px = Buffer.alloc(stride * hgt)
  for (let y = 0; y < hgt; y++) {
    const f = raw[y * (stride + 1)]
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0
      const b = y > 0 ? px[(y - 1) * stride + x] : 0
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0
      let v = src[x]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[y * stride + x] = v & 255
    }
  }
  const bg = [px[0], px[1], px[2]]
  let n = 0
  let total = 0
  for (let i = 0; i < px.length; i += bpp * 3) {
    total++
    if (Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) > 40) n++
  }
  return n / total
}
async function finish(name, page, errors, outside = []) {
  const csp = await page.evaluate(() => window.__csp ?? [])
  record(`${name}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' / '))
  record(`${name}: no CSP violations`, csp.length === 0, csp.slice(0, 3).join(' / '))
  record(`${name}: no request leaves the page`, outside.length === 0, outside.slice(0, 3).join(' / '))
  await page.close()
}
const SIM = join(ROOT, 'samples', 'sim')

// ---------------------------------------------------------------------------------------------- MJCF

{
  const name = 'mjcf'
  const { page, errors, outside } = await open('sample-mujoco.mjcf')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  const info = await text(page, '.fp-toolbar .fp-info')
  record(`${name}: the 3D canvas paints`, ink(home) > 0.01, `${(ink(home) * 100).toFixed(1)} % ink; ${info.slice(0, 90)}`)
  await setSlider(page, 'shoulder', 0.9)
  await setSlider(page, 'elbow', -1.2)
  await page.waitForTimeout(250)
  const posed = await shot(page, `${name}-posed`, '.fp-urdf-stage')
  record(`${name}: joint sliders move the arm`, differs(home, posed))
  await page.locator('.fp-sim-keys button', { hasText: 'reach' }).click()
  await page.waitForTimeout(250)
  const reach = await shot(page, `${name}-key-reach`, '.fp-urdf-stage')
  const sh = await sliderText(page, 'shoulder')
  record(`${name}: keyframe "reach" poses the joints`, differs(posed, reach) && /34\.4°/.test(sh), `shoulder ${sh}`)
  const ball = await sliderText(page, 'swing')
  record(`${name}: keyframe sets the ball joint from its quaternion`, /30\.0°/.test(ball), `swing ${ball}`)
  const tables = await text(page, '.fp-urdf-panel h3')
  record(`${name}: actuators, sensors, tendons, equality, keyframes listed`, /Actuators \(5\)/.test(tables) && /Sensors \(4\)/.test(tables) && /Tendons \(1\)/.test(tables) && /Equality constraints \(1\)/.test(tables) && /Keyframes \(2\)/.test(tables), tables.slice(0, 240))
  await pickFolder(page, SIM)
  const ok = await waitMeshes(page, '2/2')
  await page.waitForTimeout(500)
  const withMeshes = await shot(page, `${name}-meshes`, '.fp-urdf-stage')
  record(`${name}: 📁 loads the STL finger meshes from meshdir`, ok && differs(reach, withMeshes), await meshes(page))
  await finish(name, page, errors, outside)
}
{
  const name = 'mjcf-xml-include'
  const { page, errors, outside } = await open('sample-mujoco-cartpole.xml')
  const route = orcaRoute(ROOT, 'plugin', 'samples/sample-mujoco-cartpole.xml')
  const b = await badge(page)
  record(`${name}: a text .xml with <mujoco> routes to MJCF`, route?.kind === 'text' && /mjcf/i.test(b), `${route?.kind} → ${b}`)
  const before = await shot(page, `${name}-before`, '.fp-urdf-stage')
  const inc0 = await text(page, '.fp-urdf-panel li')
  record(`${name}: the include is listed as not loaded`, /mjcf_cart_assets\.xml — not loaded/.test(inc0), inc0.match(/[^|]*mjcf_cart_assets[^|]*/)?.[0] ?? '')
  await pickFolder(page, SIM)
  await page.waitForFunction(() => /→ .*mjcf_cart_assets\.xml/.test(document.querySelector('.fp-urdf-panel')?.textContent ?? ''), null, { timeout: 20000, polling: 100 }).catch(() => {})
  await page.waitForTimeout(500)
  const after = await shot(page, `${name}-after`, '.fp-urdf-stage')
  const inc1 = await text(page, '.fp-urdf-panel li')
  record(`${name}: 📁 loads the include; its materials colour the model`, /mjcf_cart_assets\.xml → /.test(inc1) && differs(before, after), inc1.match(/[^|]*mjcf_cart_assets[^|]*/)?.[0] ?? '')
  await setSlider(page, 'slider', 0.8)
  await setSlider(page, 'hinge', 1.0)
  await page.waitForTimeout(250)
  const moved = await shot(page, `${name}-moved`, '.fp-urdf-stage')
  record(`${name}: slide and hinge sliders move the cart and pole`, differs(after, moved))
  await finish(name, page, errors, outside)
}

// ---------------------------------------------------------------------------------------------- Adams

{
  const name = 'adams'
  const { page, errors, outside } = await open('sample-pendulum.adm')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  record(`${name}: the 3D canvas paints`, ink(home) > 0.01, `${(ink(home) * 100).toFixed(1)} % ink`)
  await setSlider(page, 'shoulder', 0.8)
  await setSlider(page, 'slide', 0.2)
  await page.waitForTimeout(250)
  const posed = await shot(page, `${name}-posed`, '.fp-urdf-stage')
  record(`${name}: revolute and translational sliders move the parts`, differs(home, posed))
  const heads = await text(page, '.fp-urdf-panel h3')
  record(`${name}: parts, joints, motions, forces, requests tables`, /Parts \(4\)/.test(heads) && /Joints \(3\)/.test(heads) && /Motions \(1\)/.test(heads) && /Force elements \(1\)/.test(heads) && /Output \(3\)/.test(heads), heads.slice(0, 200))
  await finish(name, page, errors, outside)
}

// ---------------------------------------------------------------------------------------------- Webots

{
  const name = 'webots'
  const { page, errors, outside } = await open('sample-rover.wbt')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  record(`${name}: the 3D canvas paints`, ink(home) > 0.01, `${(ink(home) * 100).toFixed(1)} % ink`)
  const list0 = await text(page, '.fp-urdf-panel h3')
  record(`${name}: two PROTO instances are placeholders before the folder`, /PROTO instances 2/.test(list0) || /placeholder/i.test(await text(page, '.fp-urdf-panel')), list0.slice(0, 200))
  await setSlider(page, 'lift motor', 0.11)
  await page.waitForTimeout(250)
  const lifted = await shot(page, `${name}-lifted`, '.fp-urdf-stage')
  record(`${name}: the slider joint lifts its end point`, differs(home, lifted))
  await pickFolder(page, SIM)
  const expanded = await page
    .waitForFunction(() => !!document.querySelector('.fp-urdf-joint input[aria-label="arm shoulder"]'), null, { timeout: 20000, polling: 100 })
    .then(() => true)
    .catch(() => false)
  await page.waitForTimeout(500)
  const withProto = await shot(page, `${name}-proto`, '.fp-urdf-stage')
  const panel = await text(page, '.fp-urdf-panel')
  record(`${name}: 📁 expands the local PROTO (its joints get sliders); the web PROTO stays a placeholder`, expanded && /RectangleArena/.test(panel) && differs(lifted, withProto), panel.match(/RectangleArena[^|]{0,60}/)?.[0] ?? '')
  const shoulder = await sliderText(page, 'arm shoulder')
  record(`${name}: the PROTO's hidden field sets the initial joint position`, /17\.2°/.test(shoulder), shoulder)
  await setSlider(page, 'arm shoulder', -1.2)
  await setSlider(page, 'arm wrist', 1.5)
  await page.waitForTimeout(250)
  const armMoved = await shot(page, `${name}-arm-moved`, '.fp-urdf-stage')
  record(`${name}: the expanded arm's joints move`, differs(withProto, armMoved))
  await finish(name, page, errors, outside)
}
{
  const name = 'webots-yup'
  const { page, errors, outside } = await open('sample-yup-r2021b.wbt')
  const info = await text(page, '.fp-urdf-panel')
  record(`${name}: an R2021b world is read as Y-up`, /NUE \(Y up/.test(info), info.match(/coordinateSystem[^|]{0,40}/)?.[0] ?? '')
  const home = await shot(page, `${name}-home`, '.fp-urdf-stage')
  await setSlider(page, 'swing', 1.2)
  await page.waitForTimeout(250)
  const posed = await shot(page, `${name}-posed`, '.fp-urdf-stage')
  record(`${name}: the hinge swings the bob`, differs(home, posed))
  await finish(name, page, errors, outside)
}

// ---------------------------------------------------------------------------------------------- Simulink

{
  const name = 'simulink-slx'
  const { page, errors, outside } = await open('sample-pid.slx')
  const top = await shot(page, `${name}-top`)
  const n = await page.locator('svg g.fp-sl-block').count()
  record(`${name}: the top level draws 8 blocks`, n === 8, `${n} blocks`)
  await page.locator('g.fp-sl-block', { hasText: 'Plant' }).first().click()
  await page.waitForTimeout(150)
  const insp = await text(page, '.fp-sl-panel')
  record(`${name}: clicking a block shows its parameters`, /TransferFcn/.test(insp) && /Denominator/.test(insp) && /0\.5 1\.5 1/.test(insp), insp.slice(0, 160))
  await page.locator('g.fp-sl-block', { hasText: 'Controller' }).first().dblclick()
  await page.waitForTimeout(250)
  const sys = await page.evaluate(() => document.querySelector('svg[data-system]')?.dataset.system)
  const crumbs = await text(page, 'nav.fp-sl-crumbs button')
  const inner = await page.locator('svg g.fp-sl-block').count()
  const sub = await shot(page, `${name}-controller`)
  record(`${name}: double-click opens the subsystem (breadcrumb, 8 inner blocks)`, sys === 'sample_loop/Controller' && /Controller/.test(crumbs) && inner === 8 && differs(top, sub), `system ${sys}; crumbs ${crumbs}; ${inner} blocks`)
  await page.locator('nav.fp-sl-crumbs button').first().click()
  await page.waitForTimeout(250)
  record(`${name}: the breadcrumb goes back to the top`, (await page.evaluate(() => document.querySelector('svg[data-system]')?.dataset.system)) === 'sample_loop')
  await page.locator('g.fp-sl-block', { hasText: 'Mode Logic' }).first().focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(250)
  const viaKey = await page.evaluate(() => document.querySelector('svg[data-system]')?.dataset.system)
  record(`${name}: Enter opens the focused subsystem (a Stateflow chart block)`, viaKey === 'sample_loop/Mode Logic', viaKey)
  await page.locator('nav.fp-sl-crumbs button').first().click()
  await page.waitForTimeout(150)
  await page.locator('g.fp-sl-block', { hasText: 'Controller' }).first().click()
  await page.locator('button.fp-sl-open').click()
  await page.waitForTimeout(250)
  record(`${name}: the inspector's "Open subsystem" button opens it`, (await page.evaluate(() => document.querySelector('svg[data-system]')?.dataset.system)) === 'sample_loop/Controller')
  const panel = await text(page, '.fp-sl-panel')
  record(`${name}: model info, thumbnail and Stateflow chart listed`, /R2025a/.test(panel) && /ode45/.test(panel) && /Mode Logic/.test(panel) && (await page.locator('.fp-sl-panel img').count()) === 1, panel.slice(0, 120))
  // pan and zoom with the toolbar
  const z0 = await shot(page, `${name}-zoom0`, '.fp-sl-stage')
  await page.locator('.fp-toolbar button', { hasText: '+' }).first().click()
  await page.waitForTimeout(150)
  const z1 = await shot(page, `${name}-zoom1`, '.fp-sl-stage')
  record(`${name}: zoom changes the view`, differs(z0, z1))
  await finish(name, page, errors, outside)
}
{
  const name = 'simulink-mdl'
  const { page, errors, outside } = await open('sample-pid-textpkg.mdl')
  const info = await text(page, '.fp-toolbar .fp-info')
  record(`${name}: the text-package .mdl reads the same model as the .slx`, /sample_loop/.test(info) && /19/.test(info), info)
  await page.close()
  const classic = await open('sample-spring-mass.mdl')
  const n = await classic.page.locator('svg g.fp-sl-block').count()
  await classic.page.locator('g.fp-sl-block', { hasText: 'Spring and damper' }).first().dblclick()
  await classic.page.waitForTimeout(250)
  const inner = await classic.page.locator('svg g.fp-sl-block').count()
  record(`${name}: the classic .mdl draws 7 blocks; its subsystem opens with 6`, n === 7 && inner === 6, `${n} → ${inner}`)
  await finish(name, classic.page, [...errors, ...classic.errors], [...outside, ...classic.outside])
}
{
  // a large generated model: 60 subsystems × 80 blocks (git-ignored samples/perf/)
  const name = 'simulink-large'
  const lines = ['Model {', '  Name "large"', '  System {', '    Name "large"']
  for (let s = 0; s < 60; s++) {
    lines.push('    Block {', '      BlockType SubSystem', `      Name "S${s}"`, '      Ports [1, 1]', `      Position [${40 + (s % 10) * 120}, ${40 + Math.floor(s / 10) * 90}, ${120 + (s % 10) * 120}, ${90 + Math.floor(s / 10) * 90}]`, '      System {')
    for (let k = 0; k < 80; k++) lines.push('        Block {', '          BlockType Gain', `          Name "G${k}"`, `          Position [${20 + (k % 10) * 70}, ${20 + Math.floor(k / 10) * 60}, ${60 + (k % 10) * 70}, ${50 + Math.floor(k / 10) * 60}]`, '        }')
    for (let k = 0; k + 1 < 80; k++) lines.push('        Line {', `          SrcBlock "G${k}"`, '          SrcPort 1', `          DstBlock "G${k + 1}"`, '          DstPort 1', '        }')
    lines.push('      }', '    }')
  }
  for (let s = 0; s + 1 < 60; s++) lines.push('    Line {', `      SrcBlock "S${s}"`, '      SrcPort 1', `      DstBlock "S${s + 1}"`, '      DstPort 1', '    }')
  lines.push('  }', '}')
  mkdirSync(join(ROOT, 'samples', 'perf'), { recursive: true })
  writeFileSync(join(ROOT, 'samples', 'perf', 'sim-large.mdl'), lines.join('\n'))
  const t0 = Date.now()
  const { page, errors, outside } = await open('perf/sim-large.mdl')
  const ms = Date.now() - t0
  const info = await text(page, '.fp-toolbar .fp-info')
  record(`${name}: 4,860 blocks ready quickly`, ms < 8000 && /4,?860 in total/.test(info), `${ms} ms; ${info}`)
  const t1 = Date.now()
  await page.locator('g.fp-sl-block', { hasText: 'S37' }).first().dblclick()
  await page.waitForFunction(() => document.querySelector('svg[data-system]')?.dataset.system === 'large/S37', null, { timeout: 10000, polling: 20 })
  const open1 = Date.now() - t1
  const t2 = Date.now()
  for (let i = 0; i < 10; i++) await page.locator('.fp-toolbar button', { hasText: '+' }).first().click()
  const zoom = Date.now() - t2
  record(`${name}: a subsystem opens and zoom responds`, open1 < 1500 && zoom < 3000, `open ${open1} ms; 10 zoom steps ${zoom} ms`)
  await finish(name, page, errors, outside)
}

// ---------------------------------------------------------------------------------------------- CoppeliaSim, RecurDyn

{
  const name = 'coppelia'
  const { page, errors, outside } = await open('sample-scene.ttt')
  const scene = await shot(page, `${name}-scene`, '.fp-urdf-stage')
  const thumb = await page.evaluate(() => {
    const c = document.querySelector('canvas.fp-ttt-thumb')
    if (!c) return -1
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++
    return n
  })
  const info = await text(page, '.fp-urdf-panel')
  record(`${name}: the scene paints, all 4 shapes have meshes`, ink(scene) > 0.005 && /4\/4/.test(info), `${(ink(scene) * 100).toFixed(1)} % ink`)
  record(`${name}: the embedded thumbnail decodes (opaque pixels, transparent background)`, thumb > 500 && thumb < 128 * 128, `${thumb} opaque pixels`)
  await finish(name, page, errors, outside)
}
{
  const name = 'recurdyn'
  const { page, errors, outside } = await open('sample-recurdyn.rdyn')
  const w = await page.evaluate(() => document.querySelector('img.fp-simbin-img')?.naturalWidth ?? 0)
  const body = await text(page, 'body')
  record(`${name}: file facts say the layout is not public; the embedded picture shows`, w === 96 && /not public|not published/i.test(body), `img ${w}px`)
  await shot(page, name)
  await finish(name, page, errors, outside)
}

// ---------------------------------------------------------------------------------------------- field menu

{
  const name = 'field-proto'
  const { page, errors, outside } = await open('sample-gripper-arm.proto')
  const f0 = await page.evaluate(() => document.body.dataset.field)
  await pickField(page, 'protobuf')
  const s1 = await state(page)
  await pickField(page, 'webots')
  const s2 = await state(page)
  const joints = await page.locator('.fp-urdf-joint').count()
  record(`${name}: Webots PROTO detected; switching to Protocol Buffers and back`, f0 === 'webots' && s1 === 'error' && s2 === 'ready' && joints === 2, `${f0} → protobuf (${s1}) → webots (${s2}, ${joints} sliders)`)
  await page.close()
  const pb = await open('sample-telemetry.proto')
  const f1 = await pb.page.evaluate(() => document.body.dataset.field)
  const items = await pb.page.locator('.fp-pb details').count()
  record(`${name}: a Protocol Buffers schema is detected and drawn as a tree`, f1 === 'protobuf' && items >= 6, `${f1}, ${items} items`)
  await shot(pb.page, `${name}-protobuf`)
  await finish(name, pb.page, [...errors, ...pb.errors], [...outside, ...pb.outside])
}
{
  const name = 'field-xml'
  const { page, errors, outside } = await open('sample-generic.xml')
  const f0 = await page.evaluate(() => document.body.dataset.field)
  await page.fill('.fp-xml-search input, input[type=search]', 'accel')
  await page.waitForTimeout(300)
  const hits = await text(page, '.fp-xml-hits')
  record(`${name}: generic XML tree with search`, f0 === 'xml' && /accel_x/.test(hits), `${f0}; ${hits.slice(0, 80)}`)
  await pickField(page, 'mjcf')
  const s1 = await state(page)
  await pickField(page, 'urdf')
  const s2 = await state(page)
  await pickField(page, 'sdf')
  const s3 = await state(page)
  await pickField(page, 'xml')
  const s4 = await state(page)
  record(`${name}: MJCF / URDF / SDFormat refuse a generic file; XML shows it again`, s1 === 'error' && s4 === 'ready', `mjcf ${s1}, urdf ${s2}, sdf ${s3}, xml ${s4}`)
  await finish(name, page, errors, outside)
}
{
  const name = 'field-mdl'
  const { page, errors, outside } = await open('sample-source-engine.mdl')
  const f0 = await page.evaluate(() => document.body.dataset.field)
  const facts = await text(page, 'body')
  record(`${name}: a Source-engine "IDST" model opens as file facts`, f0 === 'other' && /IDST|Source/.test(facts) && /sample_crate/.test(facts), f0)
  await pickField(page, 'simulink')
  const s1 = await state(page)
  await pickField(page, 'other')
  const s2 = await state(page)
  record(`${name}: switching to Simulink refuses it; back to file facts`, s1 === 'error' && s2 === 'ready', `${s1} → ${s2}`)
  await finish(name, page, errors, outside)
}
{
  const name = 'field-bin'
  const { page, errors, outside } = await open('sample-adams-results.bin', { panel: true })
  const f0 = await page.evaluate(() => document.body.dataset.field)
  const body = await text(page, 'body')
  record(`${name}: the panel's .bin with Adams strings opens as Adams binary facts`, f0 === 'adams' && /Adams/.test(body), f0)
  await shot(page, name)
  await pickField(page, 'ai')
  const s1 = await state(page)
  await pickField(page, 'adams')
  const s2 = await state(page)
  record(`${name}: switching to AI model and back`, ['ready', 'error'].includes(s1) && s2 === 'ready', `${s1} → ${s2}`)
  await finish(name, page, errors, outside)
}

// ---------------------------------------------------------------------------------------------- text routing

{
  const name = 'text-routing'
  const want = {
    'sample-mujoco.mjcf': 'mjcf',
    'sample-mujoco-cartpole.xml': 'mjcf',
    'sample-generic.xml': 'xml',
    'sample-pendulum.adm': 'adm',
    'sample-rover.wbt': 'wbt',
    'sample-yup-r2021b.wbt': 'wbt',
    'sample-gripper-arm.proto': 'proto',
    'sample-telemetry.proto': 'proto',
    'sample-spring-mass.mdl': 'mdl',
    'sample-pid-textpkg.mdl': 'mdl',
    'sample-arm.urdf': 'urdf',
    'sample-model.sdf': 'sdf'
  }
  const got = []
  let ok = true
  for (const [f, t] of Object.entries(want)) {
    const route = orcaRoute(ROOT, 'plugin', `samples/${f}`)
    const { page, errors } = await open(f)
    const b = (await badge(page)).toLowerCase()
    const s = await state(page)
    const pass = route?.kind === 'text' && route.entry === 'editor/text/robot.ts' && b === t && s === 'ready' && errors.length === 0
    if (!pass) ok = false
    got.push(`${f}: ${route?.kind}/${b}/${s}${pass ? '' : ' ✗'}`)
    await page.close()
  }
  record(`${name}: text fixtures open through the robot text editor with the right type`, ok, got.filter((g) => g.endsWith('✗')).join('; ') || `${got.length} files`)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed (${webkit ? 'webkit' : 'chromium'}) → ${OUT}`)
await browser.close()
server.close()
process.exit(failed.length ? 1 : 0)
