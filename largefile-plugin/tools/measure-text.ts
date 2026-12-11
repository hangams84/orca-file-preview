/** Measures the Large Text viewer's back end on one file: first page, full line index, a page in
 *  the middle and a search over the whole file.
 *
 *    node --experimental-transform-types tools/measure-text.ts <file> <query>
 */
import { TextDoc } from '../worker/lib/textdoc.ts'
import { MB } from '../worker/lib/util.ts'

const [file, query] = process.argv.slice(2)
let peak = 0
const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 100)
const t0 = performance.now()
const doc = await TextDoc.open(file!)
const first = await doc.lines(0, 200)
const tFirst = performance.now() - t0
await doc.indexAll()
const tIndex = performance.now() - t0 - tFirst
const t1 = performance.now()
const mid = doc.lineAtFraction(0.5)
await doc.lines(mid, 200)
const tMid = performance.now() - t1
const t2 = performance.now()
const r = await doc.search({ text: query ?? 'ERROR' }, 0, 1000, () => {})
const hits = r.hits
const tSearch = performance.now() - t2
clearInterval(timer)
console.log(JSON.stringify({ file: file!.split(/[\/]/).pop(), lines: doc.lineCount(), firstPageMs: Math.round(tFirst), firstLines: first.length, indexMs: Math.round(tIndex), middlePageMs: Math.round(tMid), searchMs: Math.round(tSearch), hits, maxRssMB: Math.round(Math.max(peak, process.resourceUsage().maxRSS * 1024) / MB) }))
await doc.close()
