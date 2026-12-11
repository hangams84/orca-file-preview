import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument } from '../../vendor/pdf-lib/pdf-lib.esm.min.js'
import { pdfRange } from './pdf.ts'
import { cleanup, tmp } from '../test/tmp.ts'

after(cleanup)

test('copies a page range that fits the budget, starting where asked', async () => {
  const d = tmp()
  const doc = await PDFDocument.create()
  // each page carries an uncompressible stream so pages have real size
  const { PDFName, PDFRawStream, PDFDict } = (await import('../../vendor/pdf-lib/pdf-lib.esm.min.js')) as unknown as Record<string, any>
  void PDFName; void PDFRawStream; void PDFDict
  for (let i = 0; i < 40; i++) (doc as any).addPage([200, 200]).drawText(`page ${i + 1} ` + 'x'.repeat(2000).replace(/x/g, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))), { size: 4 })
  const src = join(d, 'big.pdf')
  writeFileSync(src, await doc.save({ useObjectStreams: false }))
  const size = readFileSync(src).length
  const budget = Math.floor(size / 4)
  const r = await pdfRange(src, join(d, 'a.pdf'), budget, 10, () => {})
  assert.equal(r.pages, 40)
  assert.equal(r.from, 10)
  assert.ok(r.to > 11 && r.to <= 40, `range ${r.from}-${r.to}`)
  assert.ok(r.bytes <= budget)
  const out = await PDFDocument.load(readFileSync(join(d, 'a.pdf')))
  assert.equal(out.getPageCount(), r.to - r.from)
  const all = await pdfRange(src, join(d, 'b.pdf'), size * 2, 0, () => {})
  assert.deepEqual([all.from, all.to], [0, 40])
})
