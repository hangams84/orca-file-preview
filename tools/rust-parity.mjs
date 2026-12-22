// Parity and speed of the Rust core (fpcore.wasm) against the TypeScript kernels it replaces.
// Each case runs the same input through TypeScript (globalThis.__fpNoWasm = true) and through the core,
// and requires identical output (or the identical error message). Then it times both.
//
//   node tools/rust-parity.mjs                 all kernels, parity + timing
//   node tools/rust-parity.mjs --only lz4      one group
//   node tools/rust-parity.mjs --quick         parity only (no timing)
//   node tools/rust-parity.mjs --json out.json write the results
//
// Imports the plugins' TypeScript sources directly (Node 22.18+ strips types).
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'

// the TypeScript sources use parameter properties: Node needs its type transform, not just stripping
if (!process.execArgv.includes('--experimental-transform-types')) {
  const { spawnSync } = await import('node:child_process')
  const r = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit' })
  process.exit(r.status ?? 1)
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null
const quick = argv.includes('--quick')
const jsonOut = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null

const imp = (rel) => import(pathToFileURL(join(ROOT, rel)).href)
const wasm = readFileSync(join(ROOT, 'plugin/vendor/fpcore/fpcore.wasm'))
// both plugins carry their own copy of the binding; load the core into each
for (const rel of ['plugin/editor/core/fpcore.ts', 'largefile-plugin/worker/lib/fpcore.ts']) {
  const m = await imp(rel)
  if (!m.instantiateCoreSync(wasm)) throw new Error(`${rel}: core did not load (${m.coreStatus()})`)
}

const setTs = (on) => {
  globalThis.__fpNoWasm = on
}

/** Runs fn once (a promise is awaited); answers { ok, value } or { ok: false, error }. */
async function attempt(fn) {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    return { ok: false, error: `${e?.name}: ${e?.message}` }
  }
}

function same(a, b) {
  if (a instanceof Uint8Array || ArrayBuffer.isView(a)) {
    if (!ArrayBuffer.isView(b) || a.byteLength !== b.byteLength) return false
    const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
    const y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
    return true
  }
  // objects and arrays: same keys, each value the same (typed arrays byte for byte, numbers by Object.is)
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (ArrayBuffer.isView(b) || Array.isArray(a) !== Array.isArray(b) || a.constructor !== b.constructor) return false
    const ka = Object.keys(a)
    if (ka.length !== Object.keys(b).length) return false
    return ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  }
  return Object.is(a, b)
}

async function timeIt(fn, budgetMs = 400) {
  await fn() // warm up (JIT, core memory growth)
  let n = 0
  const t0 = performance.now()
  let t = t0
  while (t - t0 < budgetMs || n < 3) {
    await fn()
    n++
    t = performance.now()
  }
  return (t - t0) / n
}

/** Sample files of the repository, as test inputs. */
export function sampleBytes(maxFiles = 400, maxBytes = 64 << 20) {
  const out = []
  let total = 0
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f)
      if (f === 'fuzz' || f === 'perf' || f.startsWith('.')) continue
      const st = statSync(p)
      if (st.isDirectory()) walk(p)
      else if (out.length < maxFiles && st.size > 0 && st.size < 8 << 20 && total < maxBytes) {
        out.push({ name: p.slice(ROOT.length + 1).replace(/\\/g, '/'), bytes: new Uint8Array(readFileSync(p)) })
        total += st.size
      }
    }
  }
  walk(join(ROOT, 'samples'))
  return out
}

// ---- cases: { group, name, input bytes (for MB/s), run: () => value, time?: false } ----
const groups = {}
const register = (group, make) => {
  groups[group] = make
}

register('lz4', async () => {
  const pl = await imp('plugin/editor/renderers/ros/lz4.ts')
  const lf = await imp('largefile-plugin/worker/lib/ros/lz4.ts')
  const cases = []
  const samples = sampleBytes()
  const all = new Uint8Array(samples.reduce((a, s) => a + s.bytes.length, 0))
  let o = 0
  for (const s of samples) {
    all.set(s.bytes, o)
    o += s.bytes.length
  }
  setTs(true)
  const frame = lf.lz4CompressFrame(all)
  setTs(false)
  cases.push({ name: `frame decode, samples ${(all.length / 1048576).toFixed(1)} MB`, bytes: all.length, run: () => pl.lz4Frame(frame, all.length, 1 << 30) })
  cases.push({ name: 'frame decode (Large File copy)', bytes: all.length, run: () => lf.lz4Frame(frame, all.length, 1 << 30) })
  cases.push({ name: 'frame compress', bytes: all.length, run: () => lf.lz4CompressFrame(all) })
  cases.push({ name: 'xxh32', bytes: all.length, run: () => lf.xxh32(all) })
  // per-file block round trips (parity only) and damaged inputs (same error)
  for (const s of samples.slice(0, 120)) {
    setTs(true)
    const blk = lf.lz4CompressBlock(s.bytes)
    setTs(false)
    cases.push({ name: `block ${s.name}`, bytes: s.bytes.length, time: false, run: () => pl.lz4Block(blk, s.bytes.length, 1 << 30) })
    cases.push({ name: `compress block ${s.name}`, bytes: s.bytes.length, time: false, run: () => lf.lz4CompressBlock(s.bytes) })
    cases.push({ name: `truncated ${s.name}`, bytes: 0, time: false, run: () => pl.lz4Block(blk.subarray(0, blk.length >> 1), s.bytes.length, 1 << 30) })
    cases.push({ name: `capped ${s.name}`, bytes: 0, time: false, run: () => pl.lz4Block(blk, 16, Math.max(16, s.bytes.length >> 1)) })
  }
  for (const bad of [new Uint8Array(0), Uint8Array.of(4, 0x22, 0x4d, 0x18), Uint8Array.of(1, 2, 3, 4, 5), frame.subarray(0, 100)])
    cases.push({ name: `bad frame (${bad.length} B)`, bytes: 0, time: false, run: () => pl.lz4Frame(bad, 0, 1 << 20) })
  return cases
})

// Kernel groups added later register themselves from tools/rust-parity/*.mjs
const extraDir = join(ROOT, 'tools', 'rust-parity')
try {
  for (const f of readdirSync(extraDir).filter((f) => f.endsWith('.mjs')).sort()) {
    const m = await import(pathToFileURL(join(extraDir, f)).href)
    m.default({ register, imp, sampleBytes, setTs, ROOT })
  }
} catch (e) {
  if (e.code !== 'ENOENT') throw e
}

const results = []
let failures = 0
for (const [group, make] of Object.entries(groups)) {
  if (only && !only.includes(group)) continue
  const cases = await make()
  let passed = 0
  for (const c of cases) {
    setTs(true)
    const ts = await attempt(c.run)
    setTs(false)
    const rs = await attempt(c.run)
    const ok = ts.ok === rs.ok && (ts.ok ? same(ts.value, rs.value) : ts.error.replace(/^\w+: /, '') === rs.error.replace(/^\w+: /, ''))
    if (!ok) {
      failures++
      console.log(`✗ ${group} · ${c.name}\n    ts: ${ts.ok ? 'ok' : ts.error}\n    rs: ${rs.ok ? 'ok' : rs.error}`)
    } else passed++
    const row = { group, name: c.name, ok, bytes: c.bytes }
    if (ok && !quick && c.time !== false && ts.ok) {
      setTs(true)
      row.tsMs = await timeIt(c.run)
      setTs(false)
      row.rsMs = await timeIt(c.run)
      row.speedup = row.tsMs / row.rsMs
      const mbs = (ms) => (c.bytes ? `${(c.bytes / 1048576 / (ms / 1000)).toFixed(0)} MB/s` : '')
      console.log(`  ${group} · ${c.name}: TypeScript ${row.tsMs.toFixed(2)} ms ${mbs(row.tsMs)} · Rust ${row.rsMs.toFixed(2)} ms ${mbs(row.rsMs)} · ×${row.speedup.toFixed(2)}`)
    }
    results.push(row)
  }
  console.log(`${group}: ${passed}/${cases.length} identical`)
}
setTs(false)
// compact: per-group counts, the timed rows and any difference (44k rows would be megabytes)
const groupsOut = {}
for (const r of results) {
  const g = (groupsOut[r.group] ??= { cases: 0, identical: 0 })
  g.cases++
  if (r.ok) g.identical++
}
if (jsonOut) writeFileSync(join(ROOT, jsonOut), JSON.stringify({ node: process.version, groups: groupsOut, results: results.filter((r) => r.tsMs || !r.ok) }, null, 1))
console.log(failures ? `rust-parity: ${failures} difference(s)` : `rust-parity: OK (${results.length} cases)`)
process.exit(failures ? 1 : 0)
