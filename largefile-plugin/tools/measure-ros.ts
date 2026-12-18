/** Measures the ROS bag engine outside Orca: reading the facts, then one derivation (overview or a
 *  time window), with time and peak memory, as one JSON line.
 *
 *    node --experimental-transform-types tools/measure-ros.ts <bag | metadata.yaml> <workspace> overview [budgetMB]
 *    node --experimental-transform-types tools/measure-ros.ts <bag | metadata.yaml> <workspace> window <start s> <end s> [budgetMB]
 *
 *  Writes into <workspace>/.orca-preview-cache/ as the worker does (each run starts from an empty
 *  cache entry: the entry for these options is removed first). metadata.yaml runs the bag-folder engine.
 *  A trailing topics=/a,/b keeps only those topics (in Git Bash set MSYS_NO_PATHCONV=1, or it rewrites /a). */
import { statSync } from 'node:fs'
import { basename } from 'node:path'
import { PreviewCache } from '../worker/lib/cache.ts'
import { derive, inspectRos } from '../worker/lib/derive.ts'
import { MB } from '../worker/lib/util.ts'

const argv = process.argv.slice(2)
// topics=/imu,/odom keeps only those topics
const topicArg = argv.find((x) => x.startsWith('topics='))
const topics = topicArg ? topicArg.slice(7).split(',').filter(Boolean) : undefined
const [file, ws, mode, a, b, c] = argv.filter((x) => x !== topicArg)
if (!file || !ws || (mode !== 'overview' && mode !== 'window')) {
  console.error('usage: measure-ros.ts <bag | metadata.yaml> <workspace> overview [budgetMB] | window <start> <end> [budgetMB]')
  process.exit(2)
}
const engine = /metadata\.ya?ml$/i.test(file) ? 'rosbag-folder' : 'rosbag'
const budgetMB = Number((mode === 'window' ? c : a) || 45)
const ros = { ...(mode === 'window' ? { mode: 'window' as const, start: Number(a), end: Number(b) } : { mode: 'overview' as const }), ...(topics ? { topics } : {}) }
const cache = new PreviewCache(ws, 64 * 1024 * MB)
cache.ensure()
let peak = 0
const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 100)
let last = -1
const progress = (f: number, m?: string): void => {
  const p = Math.floor(f * 10)
  if (p !== last) {
    last = p
    process.stderr.write(`  ${Math.round(f * 100)}% ${m ?? ''}\n`)
  }
}
const t0 = Date.now()
try {
  const facts = await inspectRos(file, engine, cache, progress)
  const inspectMs = Date.now() - t0
  const inspectRssMB = Math.round(Math.max(peak, process.memoryUsage().rss) / MB)
  // a fresh derivation every run: drop an earlier entry for the same options
  for (const e of cache.entries()) if (e.engine === engine && e.source.path.endsWith(basename(file))) cache.remove(e.key)
  const t1 = Date.now()
  const r = await derive(file, engine, { ros }, { cache, tools: {}, settings: { budget: budgetMB * MB, maxTriangles: 1e6, timeoutMs: 3600000 }, progress, pointer: async () => '' })
  const deriveMs = Date.now() - t1
  clearInterval(timer)
  const info = r.entry.info as { ros: { topics: { name: string; kept: number; of: number; from?: string; to?: string; outHz: number; srcHz: number }[]; compression: string; messages: number } }
  console.log(
    JSON.stringify({
      file: basename(file),
      engine,
      mode: ros,
      sourceBytes: facts.size,
      sourceFiles: facts.files,
      format: facts.format,
      duration: Math.round(facts.duration * 10) / 10,
      sourceMessages: facts.messages,
      inspectMs,
      inspectRssMB,
      deriveMs,
      maxRssMB: Math.round(Math.max(peak, process.resourceUsage().maxRSS * 1024) / MB),
      output: r.open.split('/').pop(),
      outputBytes: statSync(`${ws}/${r.open}`).size,
      budgetMB,
      chunkCompression: info.ros.compression,
      outputMessages: info.ros.messages,
      topics: info.ros.topics.map((t) => ({ name: t.name, kept: t.kept, of: t.of, srcHz: Math.round(t.srcHz * 10) / 10, outHz: Math.round(t.outHz * 100) / 100, change: t.to ? `${t.from} → ${t.to}` : undefined })),
      node: process.version
    })
  )
} catch (e) {
  clearInterval(timer)
  console.log(JSON.stringify({ file: basename(file), engine, mode: ros, error: (e as Error).message, ms: Date.now() - t0 }))
  process.exitCode = 1
}
