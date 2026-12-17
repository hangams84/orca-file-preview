// Bundles third-party libraries into self-contained ESM files under vendor/, because Orca plugin
// frames have no network and no bare-package imports. Each tools/vendor/<name>.entry.js becomes
// vendor/<name>.js. Run `npm run vendor` after changing an entry or a dependency version; the
// outputs are committed so the plugin itself needs no build step.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { patchOcct } from './occt-patches.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const entriesDir = join(root, 'tools', 'vendor')
const outDir = join(root, 'plugin', 'vendor')
mkdirSync(outDir, { recursive: true })

const entries = readdirSync(entriesDir).filter((f) => f.endsWith('.entry.js'))
// Bundles that build on three.js import the plugin's own vendor/three.js instead of a second copy of three's
// core: one set of classes, so `instanceof` (Mesh, Material …) holds between them and the 3D viewer.
const SHARES_THREE = new Set(['usd'])
const threeExternal = {
  name: 'three-external',
  setup(b) {
    b.onResolve({ filter: /^three$/ }, () => ({ path: './three.js', external: true }))
  }
}
const report = []
for (const file of entries) {
  const name = file.replace(/\.entry\.js$/, '')
  const outfile = join(outDir, `${name}.js`)
  await build({
    entryPoints: [join(entriesDir, file)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['chrome110', 'safari16', 'firefox115'],
    minify: true,
    legalComments: 'eof',
    define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
    logLevel: 'warning',
    plugins: SHARES_THREE.has(name) ? [threeExternal] : []
  })
  report.push([`${name}.js`, statSync(outfile).size])
}

// Files copied as-is (already ESM, loaded separately such as a Web Worker script).
const copies = [
  ['node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'pdf.worker.min.js'],
  // Draco's asm.js decoder for glTF (no WebAssembly, so no 'wasm-unsafe-eval' needed; no eval)
  ['node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js', 'draco/draco_decoder.js'],
  // occt-import-js (LGPL-2.1, OpenCascade in WebAssembly) for STEP/IGES/BREP: shipped unmodified as
  // separate, replaceable files with their licences (see THIRD_PARTY_NOTICES.md and vendor/occt/README.md)
  ['node_modules/occt-import-js/dist/occt-import-js.js', 'occt/occt-import-js.js'],
  ['node_modules/occt-import-js/dist/occt-import-js.wasm', 'occt/occt-import-js.wasm'],
  ['node_modules/occt-import-js/dist/license.occt-import-js.txt', 'occt/license.occt-import-js.txt'],
  ['node_modules/occt-import-js/dist/license.occt.txt', 'occt/license.occt.txt'],
  // sql.js (MIT) SQLite engine for GeoPackage files, loaded by vendor/sqljs.js in renderers/gis/gpkg-worker.js
  ['node_modules/sql.js/dist/sql-wasm-browser.wasm', 'sqljs.wasm'],
  // laz-perf (Apache-2.0): the LASzip decoder's WebAssembly for .laz point clouds; its glue is bundled from
  // tools/vendor/lazperf.entry.js into vendor/lazperf.js (licence and notes in vendor/lazperf/)
  ['node_modules/laz-perf/lib/worker/laz-perf.wasm', 'lazperf/laz-perf.wasm'],
  // libheif-js (LGPL-3.0: libheif with libde265) for HEIC/HEIF where the browser cannot decode them: shipped
  // unmodified as separate, replaceable files, loaded by renderers/raster/heif-worker.js (see vendor/libheif/README.md)
  ['node_modules/libheif-js/libheif-wasm/libheif.js', 'libheif/libheif.js'],
  ['node_modules/libheif-js/libheif-wasm/libheif.wasm', 'libheif/libheif.wasm'],
  ['node_modules/libheif-js/libheif-wasm/LICENSE', 'libheif/LICENSE']
]
for (const [from, to] of copies) {
  try {
    mkdirSync(dirname(join(outDir, to)), { recursive: true })
    copyFileSync(join(root, from), join(outDir, to))
    report.push([to, statSync(join(outDir, to)).size])
  } catch {
    // dependency not installed yet: skip
  }
}

// occt-import-js under a CSP without 'unsafe-eval' and without blob: scripts (Orca): a patched copy
// beside the unmodified file, with a modification notice (LGPL-2.1 section 2a).
try {
  const src = readFileSync(join(outDir, 'occt/occt-import-js.js'), 'utf8')
  const note =
    '/* Modified copy of occt-import-js 0.0.23 (LGPL-2.1), made by tools/build-vendor.mjs for File Preview:\n' +
    ' * two embind `new Function` code-generation sites are replaced by equivalent closures so the library runs\n' +
    ' * under a Content Security Policy without unsafe-eval. The unmodified file is occt-import-js.js. */\n'
  writeFileSync(join(outDir, 'occt/occt-import-js.csp.js'), note + patchOcct(src))
  report.push(['occt/occt-import-js.csp.js', statSync(join(outDir, 'occt/occt-import-js.csp.js')).size])
} catch (err) {
  if (err.code !== 'ENOENT') throw err
}

// ngspice (WebAssembly) is built from source by tools/spice/build-ngspice.sh (Docker), not from npm:
// listed here so this README stays complete.
try {
  for (const f of readdirSync(join(outDir, 'ngspice')).sort()) report.push([`ngspice/${f}`, statSync(join(outDir, 'ngspice', f)).size])
} catch {
  // not built: skip
}

// pdf.js data files fetched at run time: cMaps (CJK CID fonts), standard fonts, image decoders.
const pdfDist = join(root, 'node_modules/pdfjs-dist')
const pdfAssets = [
  ['cmaps', (f) => f.endsWith('.bcmap') || f === 'LICENSE'],
  ['standard_fonts', () => true],
  ['wasm', (f) => !f.includes('quickjs')]
]
for (const [dir, keep] of pdfAssets) {
  try {
    const files = readdirSync(join(pdfDist, dir)).filter(keep)
    mkdirSync(join(outDir, 'pdf-assets', dir), { recursive: true })
    let size = 0
    for (const f of files) {
      copyFileSync(join(pdfDist, dir, f), join(outDir, 'pdf-assets', dir, f))
      size += statSync(join(outDir, 'pdf-assets', dir, f)).size
    }
    report.push([`pdf-assets/${dir}/ (${files.length} files)`, size])
  } catch {
    // dependency not installed yet: skip
  }
}

writeFileSync(
  join(outDir, 'README.md'),
  '# vendor\n\nGenerated by `npm run vendor` (tools/build-vendor.mjs). Do not edit by hand.\n\n' +
    report.map(([f, s]) => `- \`${f}\` — ${(s / 1024).toFixed(0)} KB`).join('\n') +
    '\n'
)
for (const [f, s] of report) console.log(`${f.padEnd(28)} ${(s / 1024).toFixed(0).padStart(6)} KB`)
