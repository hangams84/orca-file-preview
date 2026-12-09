// Our page count against Hangul's (from pagecounts.py) for any set of files.
//   node tools/hangul-truth/pagecheck.mjs .orca/hangul-counts.json
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../harness/lib.mjs'
import { ourPages } from './ours.mjs'

const counts = JSON.parse(readFileSync(process.argv[2], 'utf8'))
let bad = 0
for (const [f, n] of Object.entries(counts)) {
  if (typeof n !== 'number') continue
  let ours = '?'
  let trust = []
  try {
    const r = ourPages(join(ROOT, f))
    ours = r.pages.length
    trust = r.trust
  } catch (e) {
    ours = 'error ' + e.message
  }
  const ok = ours === n
  if (!ok) bad++
  console.log(`${ok ? 'ok ' : 'BAD'} ${f.padEnd(48)} ours ${ours} hangul ${n}${trust.length ? '  relaid: ' + trust[0].slice(0, 80) : ''}`)
}
console.log(bad ? `${bad} differ` : 'all match')
