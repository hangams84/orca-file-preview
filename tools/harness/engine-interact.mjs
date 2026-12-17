// Unity and Unreal previews in the browser harness (Orca-like CSP, mock host):
//  - sample.unity: hierarchy tree and inspector, the 3D layout (canvas with coloured primitives), then the
//    project folder given with 📁 (samples/unity): materials, the lamp post prefab, the script name and the
//    meshes of Models/Demo.fbx (two MeshFilters and a PrefabInstance of the model) resolve
//  - sample.prefab, sample.controller, sample.anim: 3D canvas, state machine diagram, curve plots
//  - sample.unitypackage: file tree with preview thumbnails; the scene opens inside the package and its
//    3D layout takes the materials and prefab from the package
//  - sample.uasset / sample.umap: thumbnail decoded, exports and actors listed
//  - every page: no page errors, no CSP violations
// Screenshots and results.json go to --out (default .orca/engine-interact).
//
//   node tools/harness/engine-interact.mjs [--out dir] [--locale en|ko]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : '.orca/engine-interact')
mkdirSync(OUT, { recursive: true })
const locale = typeof args.locale === 'string' ? args.locale : 'en'
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })

async function open(file, theme = 'dark') {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' && !/Failed to load resource/.test(t)) errors.push(t)
    if (/Content Security Policy|Refused to/i.test(t)) errors.push(`CSP: ${t}`)
  })
  page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('/favicon.ico') && errors.push(`${r.status()} ${r.url()}`))
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 60000, polling: 100 })
  const state = await page.evaluate(() => document.body.dataset.state)
  return { page, errors, state }
}
const shot = async (page, name) => {
  const buf = await page.screenshot()
  writeFileSync(join(OUT, `${name}.png`), buf)
  return buf
}
const finish = async (name, page, errors) => {
  const csp = await page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await page.close()
}
const tab = (page, text) => page.locator('.fp-prop-tabs button', { hasText: text }).first().click()
const waitCanvas = (page, scope = '') =>
  page.waitForFunction((s) => !!document.querySelector(`${s} .fp-3d-stage canvas`), scope, { timeout: 30000, polling: 100 }).then(() => page.waitForTimeout(600))

/** Counts saturated pixels per hue family in the canvas area of a screenshot (decoded in the page). */
async function canvasColours(page, selector = '.fp-3d-stage canvas') {
  const box = await page.locator(selector).last().boundingBox()
  const buf = await page.screenshot({ clip: box })
  return page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    // teal: the Demo.fbx material (hue ≈ 175), also counted in its family
    const out = { red: 0, blue: 0, yellow: 0, green: 0, purple: 0, teal: 0, grey: 0, drawn: 0, total: d.length / 4 }
    for (let i = 0; i < d.length; i += 4) {
      // "drawn": differs from the background (top-left pixel) by more than a little
      if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 30) out.drawn++
      const r = d[i] / 255
      const gg = d[i + 1] / 255
      const bb = d[i + 2] / 255
      const max = Math.max(r, gg, bb)
      const min = Math.min(r, gg, bb)
      const s = max ? (max - min) / max : 0
      if (s < 0.3 || max < 0.25) {
        out.grey++
        continue
      }
      let h = 0
      if (max === r) h = ((gg - bb) / (max - min)) % 6
      else if (max === gg) h = (bb - r) / (max - min) + 2
      else h = (r - gg) / (max - min) + 4
      h = (h * 60 + 360) % 360
      if (h >= 165 && h < 190 && s > 0.6) out.teal++
      if (h < 20 || h >= 340) out.red++
      else if (h < 70) out.yellow++
      else if (h < 160) out.green++
      else if (h < 250) out.blue++
      else out.purple++
    }
    return out
  }, buf.toString('base64'))
}

// ---- sample.unity --------------------------------------------------------------------------------------
{
  const { page, errors, state } = await open('samples/sample.unity')
  record('sample.unity: renders', state === 'ready', state)
  const names = await page.locator('.fp-eng-tree button.pick').allTextContents()
  record(
    'sample.unity: hierarchy lists roots, nested objects and the prefab instance',
    ['Main Camera', 'Ground', 'Red Cube', 'Stack', 'Crate', 'Capsule Top', 'Lamp Post (east)'].every((n) => names.some((x) => x.startsWith(n) || x.includes(n))),
    names.map((n) => n.slice(0, 18)).join(' | ')
  )
  await page.locator('.fp-eng-tree button.pick', { hasText: 'Red Cube' }).first().click()
  const comps = await page.locator('.fp-eng-comp > summary').allTextContents()
  record('sample.unity: inspector shows the components of the selected object', comps.length === 4 && comps.some((c) => /MeshRenderer/.test(c)) && comps.some((c) => /Script/.test(c)), comps.join(', '))
  const pos = await page.evaluate(() => [...document.querySelectorAll('.fp-eng-comp')][0]?.textContent ?? '')
  record('sample.unity: transform position and Euler rotation', /-2\.5, 0\.5, 1/.test(pos) && /0, 30, 0/.test(pos), pos.slice(0, 160))
  await shot(page, 'unity-hierarchy')
  await tab(page, '3D')
  await waitCanvas(page)
  const c0 = await canvasColours(page)
  const note0 = await page.evaluate(() => document.querySelector('.fp-3d-note')?.textContent ?? '')
  record('sample.unity: 3D layout draws (grey materials, prefab marker) before the project folder is given', c0.grey > c0.total * 0.5 && /prefab/i.test(note0) && /grey/.test(note0), `${JSON.stringify(c0)} · ${note0.slice(0, 160)}`)
  record(
    'sample.unity: meshes of model files not given are placeholders, and the note says why',
    c0.teal === 0 && /3 meshes are shown as 1 m placeholder boxes: 3 in model files not given/.test(note0),
    `teal ${c0.teal} · ${note0.slice(0, 220)}`
  )
  await shot(page, 'unity-3d-alone')
  // the project folder through 📁
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.fp-toolbar button', { hasText: '📁' }).first().click()])
  await chooser.setFiles(join(ROOT, 'samples/unity'))
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && document.querySelector('.fp-eng-tree'), null, { timeout: 20000 }).catch(() => {})
  await page.waitForTimeout(400)
  await page.locator('.fp-eng-tree button.pick', { hasText: 'Red Cube' }).first().click()
  const comps2 = await page.locator('.fp-eng-comp > summary').allTextContents()
  record('sample.unity + folder: the script is named from its .meta GUID', comps2.some((c) => /Rotator \(Script\)/.test(c)), comps2.join(', '))
  await tab(page, '3D')
  await waitCanvas(page)
  const c1 = await canvasColours(page)
  const note1 = await page.evaluate(() => document.querySelector('.fp-3d-note')?.textContent ?? '')
  record('sample.unity + folder: material colours (red, blue, yellow, green) and the prefab are drawn', c1.red > 300 && c1.blue > 300 && c1.yellow > 100 && c1.green > 1000 && !/grey/.test(note1) && !/prefab instances whose/.test(note1), `${JSON.stringify(c1)} · ${note1.slice(0, 160)}`)
  const parts = await page.locator('.fp-3d-parts label').allTextContents().catch(() => [])
  record('sample.unity + folder: parts list names the root objects', parts.some((p) => /Lamp Post/.test(p)) && parts.some((p) => /Ground/.test(p)), parts.join(', ').slice(0, 200))
  record(
    'sample.unity + folder: Demo.fbx meshes drawn (2 MeshFilters by the .meta fileID table, 1 PrefabInstance of the model), 1 placeholder left',
    /2 meshes and 1 model instance drawn from 1 model file/.test(note1) && !/could not be matched/.test(note1) && /1 mesh is shown as a 1 m placeholder box: 1 in model files not given/.test(note1) && c1.teal > 300 && c1.purple > c0.purple,
    `teal ${c1.teal} · purple ${c1.purple} · ${note1.slice(0, 220)}`
  )
  await shot(page, 'unity-3d-folder')
  // a view from above (drag the orbit downwards): the arrows point along Unity's -X, the Ell's foot too
  {
    const box = await page.locator('.fp-3d-stage canvas').last().boundingBox()
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    for (let i = 1; i <= 16; i++) await page.mouse.move(cx, cy + i * 30)
    await page.mouse.up()
    await page.mouse.move(cx, cy)
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 120)
    await page.waitForTimeout(400)
    await shot(page, 'unity-3d-folder-top')
  }
  await tab(page, 'Prefab')
  const pf = await page.evaluate(() => document.querySelector('.fp-prop-panel:not([hidden])')?.textContent ?? '')
  record('sample.unity: prefab instance tab names the source prefab path and modifications', /Assets\/Prefabs\/LampPost\.prefab/.test(pf) && /m_LocalPosition\.x/.test(pf), pf.slice(0, 160))
  await shot(page, 'unity-prefabs')
  await tab(page, 'Objects')
  const objs = await page.locator('.fp-eng-tree button.pick').count()
  record('sample.unity: objects tab lists every document', objs > 40, `${objs}`)
  await finish('sample.unity', page, errors)
}

// ---- sample.prefab, light theme ------------------------------------------------------------------------
{
  const { page, errors } = await open('samples/sample.prefab', 'light')
  await tab(page, '3D')
  await waitCanvas(page)
  const c = await canvasColours(page)
  const prefabNote = await page.evaluate(() => document.querySelector('.fp-3d-note')?.textContent ?? '')
  // its two materials live in other files, so the post is drawn grey: count pixels that differ from the background
  record('sample.prefab: 3D layout draws the lamp post (grey, materials elsewhere)', c.drawn > 3000 && /grey/.test(prefabNote), `${JSON.stringify(c)} · ${prefabNote.slice(0, 120)}`)
  await shot(page, 'prefab-3d')
  await finish('sample.prefab', page, errors)
}

// ---- controller and clip ---------------------------------------------------------------------------------
{
  const { page, errors } = await open('samples/sample.controller')
  const rects = await page.locator('.fp-eng-graph rect').count()
  const lines = await page.locator('.fp-eng-graph line').count()
  record('sample.controller: state machine diagrams (states, entry/any/exit, transitions)', rects >= 9 && lines >= 6, `${rects} boxes, ${lines} arrows`)
  const text = await page.evaluate(() => document.querySelector('.fp-prop-panel')?.textContent ?? '')
  record('sample.controller: parameters, conditions and the sub-state machine', /Trigger/.test(text) && /Open is true/.test(text) && /Extras/.test(text), '')
  await shot(page, 'controller')
  await finish('sample.controller', page, errors)
}
{
  const { page, errors } = await open('samples/sample.anim', 'light')
  const plots = await page.locator('svg.fp-eng-plot').count()
  const paths = await page.locator('svg.fp-eng-plot path').count()
  record('sample.anim: one curve plot per attribute', plots === 2 && paths === 2, `${plots} plots, ${paths} curves`)
  await shot(page, 'anim')
  await finish('sample.anim', page, errors)
}

// ---- package ---------------------------------------------------------------------------------------------
{
  const { page, errors } = await open('samples/sample.unitypackage')
  const leaves = await page.locator('.fp-eng-pkg .leaf .name').allTextContents()
  record('sample.unitypackage: file tree by pathname', leaves.includes('Demo.unity') && leaves.includes('Red.mat') && leaves.includes('Rotator.cs'), leaves.join(', ').slice(0, 200))
  const thumbs = await page.evaluate(() => [...document.querySelectorAll('.fp-eng-pkg img.thumb')].filter((i) => i.complete && i.naturalWidth > 0).length)
  record('sample.unitypackage: preview thumbnails decode', thumbs >= 10, `${thumbs}`)
  await shot(page, 'package-tree')
  await page.locator('.fp-eng-pkg .leaf', { hasText: 'Demo.unity' }).locator('button').click()
  await page.waitForFunction(() => document.querySelectorAll('.fp-prop-embed .fp-prop-tabs button').length >= 3, null, { timeout: 15000 })
  const inner = await page.locator('.fp-prop-embed .fp-prop-tabs button').allTextContents()
  record('sample.unitypackage: a contained scene opens in the preview', inner.some((t) => /Hierarchy/.test(t)), inner.join(', '))
  await page.locator('.fp-prop-embed .fp-prop-tabs button', { hasText: '3D' }).click()
  await waitCanvas(page, '.fp-prop-embed')
  const c = await canvasColours(page)
  const note = await page.evaluate(() => document.querySelector('.fp-prop-embed .fp-3d-note')?.textContent ?? '')
  record('sample.unitypackage: the scene draws Demo.fbx from the package', /2 meshes and 1 model instance drawn from 1 model file/.test(note) && c.teal > 300, `teal ${c.teal} · ${note.slice(0, 160)}`)
  record('sample.unitypackage: the scene takes materials and the prefab from the package', c.red > 300 && c.blue > 300 && !/grey/.test(note) && !/prefab instances whose/.test(note), `${JSON.stringify(c)} · ${note.slice(0, 140)}`)
  await shot(page, 'package-scene-3d')
  await page.locator('.fp-prop-embed-bar button', { hasText: 'Back' }).first().click()
  await page.locator('.fp-eng-pkg .leaf', { hasText: 'Red.mat' }).locator('button').click()
  await page.waitForFunction(() => !!document.querySelector('.fp-prop-embed .fp-eng-swatch'), null, { timeout: 15000 })
  const mat = await page.evaluate(() => document.querySelector('.fp-prop-embed .fp-prop-panel')?.textContent ?? '')
  record('sample.unitypackage: a contained material opens with its colour', /#DB332E/.test(mat), mat.slice(0, 120))
  await shot(page, 'package-material')
  await page.locator('.fp-prop-embed-bar button', { hasText: 'Back' }).first().click()
  await tab(page, 'Previews')
  // the gallery loads lazily: bring each image into view and wait for it to decode
  const gallery = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll('.fp-eng-thumbs img')]
    for (const i of imgs) i.scrollIntoView({ block: 'nearest' })
    await Promise.all(imgs.map((i) => i.decode().catch(() => {})))
    return imgs.filter((i) => i.complete && i.naturalWidth > 0).length
  })
  record('sample.unitypackage: previews gallery', gallery >= 10, `${gallery}`)
  await shot(page, 'package-previews')
  await finish('sample.unitypackage', page, errors)
}

// ---- Unreal ----------------------------------------------------------------------------------------------
{
  const { page, errors } = await open('samples/sample.uasset')
  const w = await page.evaluate(async () => {
    const img = document.querySelector('.fp-eng-thumbs img')
    if (!img) return 0
    await img.decode().catch(() => {})
    return img.naturalWidth
  })
  record('sample.uasset: the stored thumbnail decodes (128 px PNG)', w === 128, `${w}`)
  const info = await page.locator('.fp-toolbar .fp-info').first().textContent()
  record('sample.uasset: toolbar names the asset and the engine', /SM_DemoCrate \(StaticMesh\)/.test(info) && /UE 5\.4\.4/.test(info), info)
  await tab(page, 'Exports')
  const rows = await page.locator('.fp-prop-panel:not([hidden]) tbody tr').count()
  record('sample.uasset: exports table', rows === 5, `${rows}`)
  await shot(page, 'uasset-exports')
  await tab(page, 'Imports')
  const imp = await page.evaluate(() => document.querySelector('.fp-prop-panel:not([hidden])')?.textContent ?? '')
  record('sample.uasset: imports with class and outer', /M_DemoWood/.test(imp) && /\/Game\/Materials\/M_DemoWood/.test(imp), '')
  await tab(page, 'References')
  const reg = await page.evaluate(() => document.querySelector('.fp-prop-panel:not([hidden])')?.textContent ?? '')
  record('sample.uasset: soft references and asset registry tags', /SM_DemoCrateLid/.test(reg) && /Triangles/.test(reg), '')
  await finish('sample.uasset', page, errors)
}
{
  const { page, errors } = await open('samples/sample.umap', 'light')
  await tab(page, 'Exports')
  const text = await page.evaluate(() => document.querySelector('.fp-prop-panel:not([hidden])')?.textContent ?? '')
  record('sample.umap (UE 4.27 layout): actors in the level', /Actors in the level \(6\)/.test(text) && /StaticMeshActor × 3/.test(text), text.slice(0, 120))
  await shot(page, 'umap-exports')
  await finish('sample.umap', page, errors)
}
for (const f of ['sample.uproject', 'sample.uplugin', 'sample.mat.meta', 'sample-binary.asset', 'sample.mat']) {
  const { page, errors, state } = await open(`samples/${f}`)
  record(`${f}: renders`, state === 'ready', state)
  await finish(f, page, errors)
}
for (const f of ['broken.unity', 'broken.unitypackage', 'broken.uasset']) {
  const { page, errors, state } = await open(`samples/${f}`)
  const msg = await page.evaluate(() => document.querySelector('.fp-state')?.textContent ?? '')
  record(`${f}: a clear error`, state === 'error' && msg.length > 20, msg.slice(0, 140))
  await finish(f, page, errors)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ date: new Date().toISOString(), results }, null, 2))
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed → ${OUT}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
