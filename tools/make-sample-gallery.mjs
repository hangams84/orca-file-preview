// Screenshots for the sample page (samples/README.md): every sample at the top of samples/ opened in the
// browser harness (mock Orca host, Orca's CSP), captured once its preview has finished (3D scenes drawn,
// SPICE simulations done), saved as compressed JPEG in samples/gallery/, plus gallery.json with what the
// toolbar says (pages, parts, size …), the tabs and, for refused files, the message shown.
// Damaged (broken.*, damaged.*) and script-injection (xss-*) samples get metadata only, no picture.
//
//   node tools/make-sample-gallery.mjs [--only sample.cir,sample.sc] [--out samples/gallery]
import { mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fixtures, launch, openFixture, parseArgs, ROOT, serve } from './harness/lib.mjs'
import { hasSuffix } from './harness/route.mjs'

const args = parseArgs()
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : 'samples/gallery')
mkdirSync(OUT, { recursive: true })
const EXT = new Set(
  JSON.parse(readFileSync(join(ROOT, 'plugin', 'orca-plugin.json'), 'utf8'))
    .contributes.customEditors.flatMap((e) => e.extensions)
    .map((x) => x.toLowerCase())
)
// documents read best on white; 3D, CAD and electronics on the dark canvas
const LIGHT = /\.(docx?|pptx?|xlsx?|xlsm|ods|pdf|hwpx?|txt|log|csv|tsv|html?|xhtml|svg|gif|bmp|drawio|dio|vs[dst]x|vsdm)$/i
const NO_SHOT = /^(broken\.|damaged\.|xss-)/
// legacy-encoded text: captured as the File Preview panel opens it (see below)
const PANEL = /^(sample-euckr\.|sample-r12\.dxf)/

const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = await launch(args)
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
// a few samples from the sub-folders, for formats that have none at the top (AI models) or a richer case
const EXTRA = [
  'aimodel/cnn.export.pt2',
  'aimodel/gpt.bf16.safetensors',
  'aimodel/mlp.torchscript.pt',
  'ai-formats/onnx-transformer.onnx',
  'ai-formats/gguf-tiny-llama.gguf',
  'ai-formats/keras-functional.keras',
  'ai-formats/tflite-int8.tflite',
  'ai-formats/np-struct.npy',
  'cad2d/dimensions.dxf',
  'cad2d/hatches.dxf',
  'kicad-project/demo.kicad_sch',
  'altium/Top.SchDoc',
  'altium/Sensor.SchDoc',
  'altium/Demo.SchLib',
  'altium/Demo.IntLib',
  'altium/Demo.PcbDoc',
  'altium/Demo.PcbLib',
  'altium/Demo.PrjPcb',
  'diagram/masters.vsdx',
  'ros/demo-ros2-zstd.mcap',
  'ros/demo-ros1-lz4.mcap',
  'ros/demo-ros1.bag',
  'ros/demo-ros1-bz2.bag',
  'ros/demo-ros2-jazzy.db3',
  'ros/demo-ros2-humble.db3',
  'ros/demo-ros2-idl.mcap',
  'ros/demo-ros2-idl.db3',
  'ros/demo-ros2.db3.zstd',
  'chem/protein.pdb',
  'chem/peptide-models.pdb',
  'chem/ligand.pdbqt',
  'chem/vina-out.pdbqt',
  'chem/molecules.mol2',
  'chem/nitrobenzyl-alcohol-v2000.mol',
  'chem/ibuprofen-sodium-v3000.mol',
  'chem/drugs.sdf',
  'chem/library.smi',
  'chem/debug-symbols.pdb',
  'medical/ct-series/ct-0020.dcm',
  'medical/mr-slice.dcm',
  'medical/mr-multiframe.dcm',
  'medical/us-cine-rgb.dcm',
  'medical/xa-jpeg-baseline.dcm',
  'medical/ct-j2k.dcm',
  'medical/phantom.nii.gz',
  'medical/fmri-4d.nii.gz',
  'medical/phantom-gzip.nrrd',
  'medical/phantom.mha',
  'medical/rgb.nii',
  'print/calibration-cube.gcode',
  'print/two-colour-part.gcode',
  'print/spiral-vase.gcode',
  'print/arcs-retract.g',
  'print/bracket-inch.gco',
  'print/sample.bgcode',
  'print/sliced-plates.gcode.3mf',
  'print/multi-plate-project.3mf',
  'print/volume-ranges-project.3mf',
  'cnc/pocket-subs.ngc',
  'cnc/drill-plate.nc',
  'cnc/face-contour.mpf',
  'cnc/lathe-shaft.nc',
  'cnc/adapter.mpt',
  'cnc/climate-grid.nc'
]
const only = typeof args.only === 'string' ? args.only.split(',') : null
const files = [...fixtures(args), ...EXTRA.filter((f) => !only || only.some((o) => f.includes(o)))].filter((f) => hasSuffix(f, EXT))
const listPath = join(OUT, 'gallery.json')
const previous = existsSync(listPath) && typeof args.only === 'string' ? JSON.parse(readFileSync(listPath, 'utf8')) : []
const entries = new Map(previous.map((e) => [e.file, e]))

for (const file of files) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const theme = LIGHT.test(file) ? 'light' : 'dark'
  let state = 'timeout'
  const viaPanel = PANEL.test(file)
  try {
    if (viaPanel) {
      // as the File Preview panel shows it: the file's bytes (Orca's editor tab hands a text file over as
      // UTF-8 text, which has already lost legacy encodings such as EUC-KR)
      await page.goto(`${base}/harness?file=samples/${encodeURIComponent(file)}&theme=${theme}&locale=ko&kind=bytes&entry=${encodeURIComponent('editor/main.ts')}`)
      await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 120000, polling: 100 })
      state = await page.evaluate(() => document.body.dataset.state)
    } else state = await openFixture(page, base, file, { theme, locale: 'ko', timeout: 120000 })
  } catch {
    // keep 'timeout'
  }
  // let slower parts finish: simulations, WebGL scenes, lazily drawn pages
  const sim = await page.$('.sp-status')
  if (sim)
    await page
      .waitForFunction(() => /완료|실패|오류|중지|Done|failed/.test(document.querySelector('.sp-status')?.textContent ?? ''), null, { timeout: 90000, polling: 200 })
      .catch(() => {})
  await page.waitForTimeout((await page.$('canvas')) ? 2500 : 900)
  const meta = await page.evaluate(() => ({
    info: document.querySelector('.fp-toolbar .fp-info')?.textContent?.trim() ?? '',
    tabs: [...document.querySelectorAll('.fp-prop-tabs button, [role="tab"]')].map((b) => b.textContent?.trim()).filter(Boolean),
    message: document.body.dataset.state === 'error' ? (document.querySelector('.fp-content')?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 240) : ''
  }))
  let image = null
  if (!NO_SHOT.test(file)) {
    image = `${file.replace(/\//g, '__')}.jpg`
    writeFileSync(join(OUT, image), await page.screenshot({ type: 'jpeg', quality: 72 }))
  }
  entries.set(file, { file, bytes: statSync(join(ROOT, 'samples', file)).size, theme, state, viaPanel, ...meta, image, errors })
  console.log(`${state.padEnd(7)} ${file}  ${meta.info.slice(0, 90)}`)
  await page.close()
}
writeFileSync(listPath, JSON.stringify([...entries.values()].sort((a, b) => a.file.localeCompare(b.file)), null, 1) + '\n')
await browser.close()
server.close()
