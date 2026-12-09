// Our page layout of HWP / HWPX files, as text per page and line (for comparison with Hangul's PDF).
//   node tools/hangul-truth/ours.mjs <file> [--json out.json] [--lines]
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { readHwp } from '../../plugin/editor/renderers/hangul/hwp5.ts'
import { isZip, readHwpx } from '../../plugin/editor/renderers/hangul/hwpx.ts'
import { layoutDoc } from '../../plugin/editor/renderers/hangul/layout.ts'
import { trustReport } from '../../plugin/editor/renderers/hangul/reflow.ts'

const lineText = (para, li) => {
  const s = para.lines[li].start
  const e = para.lines[li + 1]?.start ?? para.text.length
  return para.text.slice(s, e).replace(/￼/g, '').replace(/\n/g, '↓')
}

export function ourPages(file, measure) {
  const bytes = new Uint8Array(readFileSync(file))
  const doc = isZip(bytes) ? readHwpx(bytes) : readHwp(bytes)
  const trust = trustReport(doc, measure)
  const lay = layoutDoc(doc, { measure })
  const pages = lay.pages.map((p) => ({
    flow: !!p.flow,
    lines: p.flow
      ? p.flow.paras.map((q) => q.text.replace(/￼/g, '').replace(/\n/g, '↓'))
      : [
          // Numbering / bullet prefixes are part of the first line, as Hangul prints them.
          ...p.lines.map((l) => (l.li === 0 && lay.prefixes.get(l.para) ? lay.prefixes.get(l.para) + ' ' : '') + lineText(l.para, l.li)),
          // Text of the tables on the page, a line per cell line (rows of a split table on their page).
          ...p.objs
            .filter((o) => o.obj.kind === 'table')
            .flatMap((o) => o.obj.cells.filter((c) => !o.rows || (c.row >= o.rows[0] && c.row < o.rows[1])).flatMap((c) => c.paras.flatMap((q) => q.lines.map((_, li) => lineText(q, li)))))
        ]
  }))
  return { doc, lay, trust, pages }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2]
  const { trust, pages } = ourPages(file)
  if (trust.length) console.log('relaid:', trust.slice(0, 5).join(' | '))
  console.log('pages', pages.length)
  if (process.argv.includes('--lines'))
    pages.forEach((p, i) => {
      console.log(`--- page ${i + 1}${p.flow ? ' (flow)' : ''}`)
      for (const l of p.lines) console.log(l)
    })
  const j = process.argv.indexOf('--json')
  if (j > 0) writeFileSync(process.argv[j + 1], JSON.stringify(pages))
}
