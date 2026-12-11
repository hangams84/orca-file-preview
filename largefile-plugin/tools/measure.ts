/** Measures one derivation outside Orca: derivative size, time and peak memory.
 *
 *    node --experimental-transform-types tools/measure.ts <file> <engine> <workspace> [budgetMB]
 *
 *  Writes into <workspace>/.orca-preview-cache/ and prints one JSON line. Engines are detected as
 *  the worker does (PATH and known folders); FREECAD/BLENDER/... paths are not overridden here. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PreviewCache } from '../worker/lib/cache.ts'
import { derive } from '../worker/lib/derive.ts'
import { detectTools, type EngineId } from '../worker/lib/engines.ts'
import { firstLine } from '../worker/lib/proc.ts'
import { MB } from '../worker/lib/util.ts'

const [file, engine, ws, budgetArg] = process.argv.slice(2)
if (!file || !engine || !ws) {
  console.error('usage: measure.ts <file> <engine> <workspace> [budgetMB]')
  process.exit(2)
}
const tools = await detectTools(
  {
    platform: process.platform,
    env: process.env,
    isFile: (p) => {
      try {
        return statSync(p).isFile()
      } catch {
        return false
      }
    },
    listDirs: (d) => {
      try {
        return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
      } catch {
        return []
      }
    },
    version: async (p, args) => {
      if (/soffice\.exe$/i.test(p)) {
        try {
          return `LibreOffice ${/^UpdateID=LibreOffice_(\d+)/m.exec(readFileSync(join(dirname(p), 'version.ini'), 'utf8'))?.[1] ?? ''}`
        } catch {
          return 'LibreOffice'
        }
      }
      return firstLine(p, args, 30000)
    }
  },
  {}
)
const cache = new PreviewCache(ws, 64 * 1024 * MB)
cache.ensure()
let peakHeap = 0
const timer = setInterval(() => {
  peakHeap = Math.max(peakHeap, process.memoryUsage().rss)
}, 200)
const t0 = Date.now()
let last = -1
try {
  const r = await derive(file, engine as EngineId, {}, {
    cache,
    tools,
    settings: { budget: Number(budgetArg || 45) * MB, maxTriangles: 1_500_000, timeoutMs: 1_800_000 },
    progress: (f, m) => {
      const p = Math.floor(f * 10)
      if (p !== last) {
        last = p
        process.stderr.write(`  ${Math.round(f * 100)}% ${m ?? ''}\n`)
      }
    },
    pointer: async () => 'measure-token'
  })
  const ms = Date.now() - t0
  clearInterval(timer)
  const outs = r.entry.files.map((f) => ({ name: f, bytes: statSync(join(cache.dirFor(r.entry.key), f)).size }))
  console.log(JSON.stringify({ file: file.split(/[\/]/).pop(), engine, sourceBytes: statSync(file).size, ms, maxRssMB: Math.round(Math.max(peakHeap, process.resourceUsage().maxRSS * 1024) / MB), outs, info: r.entry.info }))
} catch (e) {
  clearInterval(timer)
  console.log(JSON.stringify({ file: file.split(/[\/]/).pop(), engine, error: (e as Error).message, ms: Date.now() - t0 }))
  process.exitCode = 1
}
