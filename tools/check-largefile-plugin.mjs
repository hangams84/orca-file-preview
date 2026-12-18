// Checks the separate MIT plugin folder largefile-plugin/ before it is committed or published on its own:
//  - Orca's limits: folder size (50 MiB) and file count (2000); the generated .orca/ typings and
//    node_modules are left out because they are git-ignored and never shipped
//  - licence files: LICENSE (MIT), README.md, README.en.md, THIRD_PARTY_NOTICES.md naming every vendored
//    library, and the licence text next to each vendored library
//  - manifest: id, name, licence, trusted-worker with exactly the minimal capabilities
//  - self-contained: no import or new URL(...) that leaves the folder (nothing from plugin/)
//  - CSP: no eval / new Function and no blob: scripts in the frame code (panel/, viewer/)
//  - safety: no shell: true, exec() or execSync() in the worker (engines get argument arrays), and no
//    network module (http, https, net, dgram, tls, fetch) anywhere in the worker
//
//   node tools/check-largefile-plugin.mjs [--dir largefile-plugin] [--json]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const dirArg = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1] : 'largefile-plugin'
const DIR = resolve(ROOT, dirArg)
const MAX_BYTES = 50 * 1024 * 1024
const MAX_FILES = 2000
const CAPABILITIES = ['settings:own', 'storage:own', 'workspace:read', 'workspace:write']

const problems = []
const info = {}
const fail = (msg) => problems.push(msg)

// ---- files and size ----
const files = []
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f)
    const rel = relative(DIR, p).split(sep).join('/')
    if (rel === '.orca' || rel.startsWith('.orca/') || rel === 'node_modules') continue
    if (statSync(p).isDirectory()) walk(p)
    else files.push({ rel, size: statSync(p).size })
  }
}
walk(DIR)
const total = files.reduce((a, f) => a + f.size, 0)
info.files = files.length
info.bytes = total
info.largest = [...files].sort((a, b) => b.size - a.size).slice(0, 5).map((f) => `${f.rel} ${(f.size / 1024 / 1024).toFixed(2)} MB`)
if (total > MAX_BYTES) fail(`folder is ${(total / 1024 / 1024).toFixed(1)} MB, over Orca's 50 MiB limit`)
if (files.length > MAX_FILES) fail(`${files.length} files, over Orca's 2000-file limit`)

// ---- licence files and manifest ----
const has = (rel) => files.some((f) => f.rel === rel)
const required = ['LICENSE', 'README.md', 'README.en.md', 'THIRD_PARTY_NOTICES.md', 'orca-plugin.json', 'vendor/pdf-lib/LICENSE.md', 'vendor/jpeg-js/LICENSE', 'vendor/occt/license.occt-import-js.txt', 'vendor/occt/license.occt.txt', 'vendor/fzstd/LICENSE', 'vendor/README.md']
for (const rel of required) if (!has(rel)) fail(`missing ${rel}`)
if (has('LICENSE') && !/MIT License/.test(readFileSync(join(DIR, 'LICENSE'), 'utf8'))) fail('LICENSE is not the MIT licence')
let manifest = null
try {
  manifest = JSON.parse(readFileSync(join(DIR, 'orca-plugin.json'), 'utf8'))
} catch (e) {
  fail(`orca-plugin.json: ${e.message}`)
}
if (manifest) {
  if (manifest.id !== 'file-preview-largefile') fail(`manifest id is ${manifest.id}, expected file-preview-largefile`)
  if (manifest.license !== 'MIT') fail(`manifest license is ${manifest.license}, expected MIT`)
  if (manifest.execution !== 'trusted-worker') fail(`execution is ${manifest.execution}, expected trusted-worker`)
  const caps = (manifest.capabilities ?? []).map((c) => (typeof c === 'string' ? c : c.kind)).sort()
  if (JSON.stringify(caps) !== JSON.stringify(CAPABILITIES)) fail(`capabilities are ${caps.join(', ')}; expected exactly ${CAPABILITIES.join(', ')}`)
  info.capabilities = caps
}
if (has('THIRD_PARTY_NOTICES.md')) {
  const n = readFileSync(join(DIR, 'THIRD_PARTY_NOTICES.md'), 'utf8')
  for (const word of ['pdf-lib', 'pako', 'tslib', 'jpeg-js', 'occt-import-js', 'Open CASCADE', 'LGPL-2.1', 'Apache-2.0', 'BSD-3-Clause', 'fzstd']) if (!n.includes(word)) fail(`THIRD_PARTY_NOTICES.md does not mention ${word}`)
}

// ---- code checks ----
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
const code = files.filter((f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f.rel) && !f.rel.endsWith('.d.ts'))
const refRe = /(?:\bimport\s*(?:[^'"`;]*?\bfrom\s*)?|\bimport\s*\(\s*|\bexport\s+[^'"`;]*?\bfrom\s*|new URL\(\s*)(['"`])([^'"`]+)\1/g
let refs = 0
for (const f of code) {
  const text = readFileSync(join(DIR, f.rel), 'utf8')
  const vendor = f.rel.startsWith('vendor/')
  const scan = vendor ? text : strip(text)
  if (!vendor) {
    for (const m of scan.matchAll(refRe)) {
      const spec = m[2]
      if (spec.startsWith('node:') || spec === 'orca' || spec.startsWith('orca/')) continue
      refs++
      if (/^(https?:|blob:|data:)/.test(spec)) {
        fail(`${f.rel}: loads ${spec}`)
        continue
      }
      if (!spec.startsWith('.')) {
        fail(`${f.rel}: bare import "${spec}" (only node: built-ins and vendored files resolve)`)
        continue
      }
      const target = normalize(join(DIR, dirname(f.rel), spec))
      if (relative(DIR, target).startsWith('..')) fail(`${f.rel}: "${spec}" points outside ${dirArg}/`)
      else if (!/\$\{/.test(spec)) {
        try {
          statSync(target)
        } catch {
          fail(`${f.rel}: "${spec}" does not exist`)
        }
      }
    }
    if (/plugin\/editor|plugin\/vendor/.test(scan)) fail(`${f.rel}: refers to plugin/ files`)
  }
  // frame code runs under Orca's CSP: no string evaluation, no blob: scripts
  if (f.rel.startsWith('panel/') || f.rel.startsWith('viewer/')) {
    if (/\bnew Function\s*\(|(?<![\w$.])eval\s*\(/.test(scan)) fail(`${f.rel}: uses eval / new Function (refused by Orca's CSP)`)
    if (/importScripts\s*\(|URL\.createObjectURL\s*\(/.test(scan)) fail(`${f.rel}: creates or loads a blob: script`)
  }
  // the worker: engines get argument arrays, never a shell; no network
  if (f.rel.startsWith('worker/') || f.rel.startsWith('tools/')) {
    if (/shell\s*:\s*true/.test(scan)) fail(`${f.rel}: spawns with shell: true`)
    if (/\b(exec|execSync)\s*\(/.test(scan.replace(/\.exec\(/g, ''))) fail(`${f.rel}: uses exec/execSync (a shell string)`)
    if (/['"]node:(https?|net|dgram|tls|http2)['"]/.test(scan) || /\bfetch\s*\(/.test(scan)) fail(`${f.rel}: uses the network`)
  }
}
info.references = refs

if (argv.includes('--json')) console.log(JSON.stringify({ ok: problems.length === 0, problems, ...info }, null, 2))
else {
  console.log(`${dirArg}/: ${info.files} files, ${(info.bytes / 1024 / 1024).toFixed(2)} MB (limits ${MAX_FILES} files, 50 MiB); ${info.references} relative references checked`)
  for (const l of info.largest) console.log(`  ${l}`)
  for (const p of problems) console.log(`FAIL ${p}`)
  console.log(problems.length ? `\n${problems.length} problem(s)` : '\nOK')
}
process.exitCode = problems.length ? 1 : 0
