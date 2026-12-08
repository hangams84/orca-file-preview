// Page layout of every Hangul-saved corpus file (HWP / HWPX from samples/fidelity and samples/),
// as JSON: pages, placed lines and placed objects. Hangul's saved line segments must keep giving
// exactly the same layout, so a run before and after a layout change is compared line by line.
//   node tools/hwpx-fix/layout-dump.mjs --out .orca/layout-before.json
//   node tools/hwpx-fix/layout-dump.mjs --out .orca/layout-after.json --compare .orca/layout-before.json
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, parseArgs } from '../harness/lib.mjs'
import { readHwp } from '../../plugin/editor/renderers/hangul/hwp5.ts'
import { isZip, readHwpx } from '../../plugin/editor/renderers/hangul/hwpx.ts'
import { layoutDoc } from '../../plugin/editor/renderers/hangul/layout.ts'

const args = parseArgs()
const files = []
for (const dir of ['samples/fidelity/hwp', 'samples/fidelity/hwpx', 'samples']) {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) continue
  for (const f of readdirSync(abs).sort()) if (/\.hwpx?$/i.test(f)) files.push(`${dir}/${f}`)
}
const out = {}
for (const f of files) {
  const bytes = new Uint8Array(readFileSync(join(ROOT, f)))
  try {
    const doc = isZip(bytes) ? readHwpx(bytes) : readHwp(bytes)
    const paras = new Map()
    doc.sections.forEach((s, si) => s.paras.forEach((p, pi) => paras.set(p, `${si}.${pi}`)))
    const lay = layoutDoc(doc)
    const r = (v) => Math.round(v)
    out[f] = lay.pages.map((p) => ({
      flow: !!p.flow,
      lines: p.lines.map((l) => [paras.get(l.para) ?? '?', l.li, r(l.x), r(l.y)]),
      objs: p.objs.map((o) => [o.obj.kind, r(o.x), r(o.y), o.rows ?? null])
    }))
  } catch (e) {
    out[f] = { error: String(e?.message ?? e) }
  }
}
if (typeof args.out === 'string') writeFileSync(join(ROOT, args.out), JSON.stringify(out))
let diffs = 0
if (typeof args.compare === 'string') {
  const before = JSON.parse(readFileSync(join(ROOT, args.compare), 'utf8'))
  for (const f of Object.keys(before)) {
    const a = JSON.stringify(before[f])
    const b = JSON.stringify(out[f])
    if (a !== b) {
      diffs++
      console.log(`DIFF ${f}`)
    }
  }
  console.log(`${Object.keys(before).length - diffs} / ${Object.keys(before).length} files with identical layout`)
} else console.log(`${files.length} files dumped`)
process.exitCode = diffs ? 1 : 0
