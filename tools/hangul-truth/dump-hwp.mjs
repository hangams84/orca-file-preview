// Record tree of an HWP 5 file (DocInfo and BodyText sections): tag, level, size and a short hex / text
// preview, for finding how Hangul stores a feature.   node tools/hangul-truth/dump-hwp.mjs <file.hwp> [--docinfo]
import { readFileSync } from 'node:fs'
import { inflateSync } from '../../plugin/vendor/zip.js'
import { readCfb } from '../../plugin/editor/renderers/legacy/cfb.ts'
import { readFileHeader } from '../../plugin/editor/renderers/hangul/hwp5.ts'
import { buildTree, readRecords, TAG, ctrlName } from '../../plugin/editor/renderers/hangul/records.ts'

const NAMES = Object.fromEntries(Object.entries(TAG).map(([k, v]) => [v, k]))
const file = process.argv[2]
const cfb = readCfb(new Uint8Array(readFileSync(file)))
const fh = readFileHeader(cfb.open?.('FileHeader') ?? cfb.stream('FileHeader'))
const raw = (s) => (fh.compressed ? inflateSync(s) : s)
const hex = (d) => [...d.slice(0, 48)].map((b) => b.toString(16).padStart(2, '0')).join(' ')
const u16text = (d) => {
  let s = ''
  for (let i = 0; i + 1 < d.length && s.length < 60; i += 2) {
    const c = d[i] | (d[i + 1] << 8)
    s += c >= 32 ? String.fromCharCode(c) : `\\${c}`
  }
  return s
}
const show = (recs, depth) => {
  for (const r of recs) {
    const name = NAMES[r.tag] ?? `TAG_${r.tag.toString(16)}`
    let extra = hex(r.data)
    if (r.tag === TAG.PARA_TEXT) extra = u16text(r.data)
    if (r.tag === TAG.CTRL_HEADER) extra = `'${ctrlName(new DataView(r.data.buffer, r.data.byteOffset).getUint32(0, true))}' ` + hex(r.data.slice(4))
    console.log(`${'  '.repeat(depth)}${name} (${r.data.length}) ${extra}`)
    show(r.children, depth + 1)
  }
}
if (process.argv.includes('--docinfo')) show(buildTree(readRecords(raw(cfb.stream('DocInfo')))), 0)
for (const n of cfb.list?.('BodyText') ?? []) {
  console.log(`== BodyText/${n}`)
  show(buildTree(readRecords(raw(cfb.open?.(`BodyText/${n}`)))), 0)
}
