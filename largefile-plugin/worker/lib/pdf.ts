/** Built-in PDF engine: copies a page range of a large PDF into a new PDF under the size budget,
 *  with pdf-lib (MIT, vendored). The range starts at `from` (0-based); its length is estimated from
 *  the average page size and halved until the result fits. pdf-lib parses the whole file, so the
 *  planner only offers this engine when about four times the file size is free in memory. */
import { readFile, writeFile } from 'node:fs/promises'
import { PDFDocument } from '../../vendor/pdf-lib/pdf-lib.esm.min.js'
import { CancelledError, UserError, type Progress } from './util.ts'

export interface PdfRange {
  pages: number
  from: number
  /** Exclusive. */
  to: number
  bytes: number
  ms: number
}

export async function pdfRange(src: string, dst: string, budget: number, from: number, progress: Progress, signal?: AbortSignal, maxPages = 0): Promise<PdfRange> {
  const t0 = Date.now()
  progress(0.05, 'reading the PDF')
  const bytes = await readFile(src)
  if (signal?.aborted) throw new CancelledError()
  progress(0.15, 'parsing the PDF')
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false })
  } catch (e) {
    throw new UserError(`pdf-lib could not read this PDF: ${(e as Error).message}`)
  }
  const pages = doc.getPageCount()
  if (!pages) throw new UserError('The PDF has no pages.')
  const start = Math.max(0, Math.min(from, pages - 1))
  const perPage = bytes.length / pages
  let n = Math.max(1, Math.min(pages - start, Math.floor((budget / perPage) * 0.8)))
  if (maxPages > 0) n = Math.min(n, maxPages)
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new CancelledError()
    progress(0.3 + Math.min(0.6, attempt * 0.15), `copying pages ${start + 1}–${start + n}`)
    const out = await PDFDocument.create({ updateMetadata: false })
    const idx = Array.from({ length: n }, (_, i) => start + i)
    for (const p of await out.copyPages(doc, idx)) out.addPage(p)
    out.setProducer('File Preview Large File Extension (pdf-lib)')
    const saved = await out.save({ useObjectStreams: true })
    if (saved.length <= budget || n === 1) {
      await writeFile(dst, saved)
      progress(1)
      return { pages, from: start, to: start + n, bytes: saved.length, ms: Date.now() - t0 }
    }
    n = Math.max(1, Math.floor(n * (budget / saved.length) * 0.9))
  }
}
