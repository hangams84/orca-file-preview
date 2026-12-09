// Our layout of the Hangul corpus against Hangul's own: page count of every variant, and per page the text
// lines against the lines of Hangul's PDF export (truth/<name>.json from truth.py).
//   node tools/hangul-truth/compare.mjs [--only name] [--verbose] [--json out.json]
// Line match: a line of ours matches when Hangul's PDF has a line with the same text (spaces ignored) on the
// same page. Text recall: share of Hangul's characters found on the same page of ours.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, parseArgs } from '../harness/lib.mjs'
import { ourPages } from './ours.mjs'

const args = parseArgs()
const DIR = join(ROOT, 'samples', 'hangul-truth')
// Spaces, our line-break marks and combining marks (Hangul's PDF writes 강조점 as U+0307) are ignored.
const norm = (s) => s.normalize('NFC').replace(/[\s   ↓\t̀-ͯ]/g, '')

/** Lines of Hangul's PDF page that belong to the body (the memo pane excluded). The PDF splits a line
 *  where text is raised, lowered or spread (super / subscript, 글자 위치, bigger sizes, 배분 정렬):
 *  pieces on the same baseline band that do not overlap horizontally are one line. */
function truthLines(page, memoPane) {
  const body = page.lines.filter((l) => !(memoPane && l.x > page.width * 0.72))
  const merged = []
  for (const l of [...body].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const size = l.size || 10
    const band = merged.filter((m) => Math.abs(m.y - l.y) < 0.55 * Math.max(size, m.size))
    // A shadow (그림자) is the same text again, slightly offset: drawn once.
    if (band.some((m) => m.parts.some((p) => p.text === l.text && Math.abs(p.x - l.x) < size))) continue
    // Pieces close enough to be one line (table cells further apart stay separate).
    const near = (m) => m.parts.some((p) => Math.min(Math.abs(l.x - (p.x + p.w)), Math.abs(p.x - (l.x + l.w))) < 4 * size)
    const row = band.find((m) => !m.parts.some((p) => l.x < p.x + p.w - 0.5 && p.x < l.x + l.w - 0.5) && near(m))
    if (row) {
      row.parts.push(l)
      row.size = Math.max(row.size, size)
    } else merged.push({ y: l.y, size, parts: [l] })
  }
  return merged.map((m) => norm(m.parts.sort((a, b) => a.x - b.x).map((p) => p.text).join(''))).filter(Boolean)
}

export function compareDoc(name, variant) {
  const truth = JSON.parse(readFileSync(join(DIR, 'truth', name + '.json'), 'utf8'))
  const file = join(DIR, name + variant)
  const { pages } = ourPages(file)
  const hasMemo = name.includes('memo')
  const tPages = truth.pdf.map((p) => truthLines(p, hasMemo))
  let lines = 0
  let matched = 0
  let tChars = 0
  let found = 0
  const perPage = []
  const n = Math.max(pages.length, tPages.length)
  for (let i = 0; i < n; i++) {
    const ours = (pages[i]?.lines ?? []).map(norm).filter(Boolean)
    const theirs = tPages[i] ?? []
    const pool = [...theirs]
    let m = 0
    for (const l of ours) {
      const k = pool.indexOf(l)
      if (k >= 0) {
        pool.splice(k, 1)
        m++
      }
    }
    lines += theirs.length
    matched += m
    const ourText = ours.join('')
    const tText = theirs.join('')
    tChars += tText.length
    // characters of Hangul's page found in ours, by greedy line containment
    for (const l of theirs) if (ourText.includes(l)) found += l.length
    perPage.push({ page: i + 1, ours: ours.length, hangul: theirs.length, matched: m, missing: pool.slice(0, 3) })
  }
  return {
    name,
    variant,
    hangulPages: truth.pages[variant] ?? truth.pdf.length,
    ourPages: pages.length,
    lineMatch: lines ? matched / lines : 1,
    textRecall: tChars ? found / tChars : 1,
    perPage
  }
}

if (process.argv[1] && process.argv[1].endsWith('compare.mjs')) {
  const names = readdirSync(join(DIR, 'truth')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
  const rows = []
  for (const name of names) {
    if (typeof args.only === 'string' && !args.only.split(',').includes(name)) continue
    for (const v of ['.hwpx', '.hwp', '.noseg.hwpx']) {
      if (!existsSync(join(DIR, name + v))) continue
      const r = compareDoc(name, v)
      rows.push(r)
      const ok = r.ourPages === r.hangulPages ? 'ok ' : 'BAD'
      console.log(`${ok} ${(name + v).padEnd(26)} pages ${r.ourPages}/${r.hangulPages}  lines ${(r.lineMatch * 100).toFixed(1)}%  text ${(r.textRecall * 100).toFixed(1)}%`)
      if (args.verbose) for (const p of r.perPage) if (p.matched < p.hangul || p.ours !== p.hangul) console.log(`     p${p.page}: ours ${p.ours} hangul ${p.hangul} matched ${p.matched} missing ${JSON.stringify(p.missing)}`)
    }
  }
  if (typeof args.json === 'string') writeFileSync(join(ROOT, args.json), JSON.stringify(rows, null, 1))
}
