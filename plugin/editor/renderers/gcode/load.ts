/** Reading a G-code program into a toolpath: a whole text (editor tab, plates of a sliced 3MF, decoded
 *  binary G-code), or a large file read in chunks by range (the File Preview panel), where neighbouring
 *  segments are merged and only the head and tail lines are kept for the listing. */
import { detectDialect, looksLathe } from './dialect.ts'
import { Machine, TextProgram } from './machine.ts'
import { readMeta, type GcodeMeta } from './meta.ts'
import type { Dialect, Toolpath } from './model.ts'
import type { Listing } from './view.ts'
import type { RandomAccessSource } from '../../core/types.ts'

export interface Parsed {
  path: Toolpath
  meta: GcodeMeta
  listing: Listing
  label: string
  programName: string
  messages: { line: number; text: string }[]
  parseMs: number
}

const HEAD = 1 << 20
const LAYER_MARK = /^;\s*(LAYER_CHANGE|LAYER:\s*-?\d|CHANGE_LAYER|layer \d+, Z =|BEGIN_LAYER_OBJECT)/m

/** "PrusaSlicer-style G-code" and the like, from the comment structure. */
export function styleLabel(dialect: Dialect, head: string, tr: (ko: string, en: string) => string): string {
  if (dialect !== 'printer') {
    const names: Record<string, string> = { fanuc: tr('ISO/Fanuc 방식 NC 프로그램', 'ISO/Fanuc-style NC program'), linuxcnc: 'LinuxCNC RS274NGC', sinumerik: tr('Sinumerik NC 프로그램', 'Sinumerik NC program'), heidenhain: tr('Heidenhain 대화형 프로그램', 'Heidenhain conversational program'), generic: tr('G 코드 NC 프로그램', 'G-code NC program') }
    return names[dialect] ?? 'G-code'
  }
  let style = ''
  if (/^; (HEADER_BLOCK_START|CHANGE_LAYER|FEATURE:)/m.test(head)) style = 'Bambu Studio / OrcaSlicer'
  else if (/^;(TYPE:|LAYER_CHANGE)/m.test(head) && /^;(Z:|HEIGHT:|LAYER_CHANGE)/m.test(head)) style = 'PrusaSlicer / SuperSlicer'
  else if (/^;(FLAVOR:|LAYER:\s*-?\d|TYPE:[A-Z-]+$)/m.test(head)) style = 'Cura'
  else if (/^; (layer \d+, Z =|feature )/m.test(head)) style = 'Simplify3D'
  return style ? tr(`3D 프린터 G 코드 (${style} 형식)`, `3D-printer G-code (${style} style)`) : tr('3D 프린터 G 코드', '3D-printer G-code')
}

function machineFor(text: string, fileType: string, meta: GcodeMeta, extra: { decimate?: boolean; minLength?: number; toolColors?: string[] } = {}): { machine: Machine; dialect: Dialect } {
  const head = text.slice(0, 65536)
  // the first 64 KB of a printer file may be all thumbnails: look past them for the dialect
  const probe = /^;\s*thumbnail/im.test(head) ? skipThumbs(text.slice(0, HEAD * 2)) : head
  const dialect = detectDialect(probe, fileType)
  const lathe = looksLathe(probe, dialect)
  const machine = new Machine({
    dialect,
    lathe,
    layerComments: dialect === 'printer' && LAYER_MARK.test(text.slice(0, HEAD * 8)),
    filamentDiameter: meta.filamentDiameter,
    toolColors: extra.toolColors?.length ? extra.toolColors : meta.filamentColors,
    decimate: extra.decimate,
    minLength: extra.minLength
  })
  if (dialect === 'sinumerik') machine.usesM6Global = /\bM0?6\b/.test(text.slice(0, HEAD * 4))
  return { machine, dialect }
}

function skipThumbs(s: string): string {
  return s.replace(/^;\s*(thumbnail(_\w+)?|png|jpg) begin[\s\S]*?^;\s*(thumbnail(_\w+)?|png|jpg) end.*$/gim, '').slice(0, 65536)
}

/** A whole program in memory. */
export async function parseText(
  text: string,
  fileType: string,
  tr: (ko: string, en: string) => string,
  opts: { signal?: AbortSignal; onProgress?: (f: number) => void; metaPrefix?: string; toolColors?: string[] } = {}
): Promise<Parsed> {
  const t0 = performance.now()
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const head = text.slice(0, HEAD)
  const tail = text.length > HEAD ? text.slice(-HEAD) : ''
  const meta = readMeta((opts.metaPrefix ?? '') + head, tail)
  const { machine, dialect } = machineFor(text, fileType, meta, { toolColors: opts.toolColors })
  const program = new TextProgram(text)
  await machine.run(program, { signal: opts.signal, onProgress: opts.onProgress })
  const path = machine.finish(false)
  return {
    path,
    meta,
    listing: { count: program.count, line: (i) => (i >= 0 && i < program.count ? program.line(i) : null), full: true },
    label: styleLabel(dialect, skipThumbs(head), tr),
    programName: machine.programName,
    messages: machine.messages,
    parseMs: performance.now() - t0
  }
}

const KEEP_HEAD = 50_000
const KEEP_TAIL = 20_000
const CHUNK = 8 << 20

/** A large file read in chunks (File Preview panel). `gcodeChunks` yields the text: plain G-code by range,
 *  or decoded binary G-code blocks. */
export async function parseStream(
  size: number,
  headText: string,
  tailText: string,
  fileType: string,
  chunks: (onText: (text: string) => Promise<void>) => Promise<void>,
  tr: (ko: string, en: string) => string,
  opts: { signal?: AbortSignal; onProgress?: (f: number) => void; metaPrefix?: string } = {}
): Promise<Parsed> {
  const t0 = performance.now()
  const meta = readMeta((opts.metaPrefix ?? '') + headText, tailText)
  // budget: about four million segments (memory: the view keeps ~90 bytes per segment). The merge length
  // starts from the file size and grows while the projected count stays over the budget.
  const BUDGET = 4e6
  const estSegs = size / 32
  let minLength = estSegs > BUDGET ? Math.min(3, 0.15 * (estSegs / BUDGET)) : 0
  const { machine, dialect } = machineFor(headText, fileType, meta, { decimate: true, minLength })
  const headLines: string[] = []
  const tailLines: string[] = new Array(KEEP_TAIL)
  let lineNo = 0
  let carry = ''
  let last = performance.now()
  const feed = (line: string) => {
    if (line.charCodeAt(line.length - 1) === 13) line = line.slice(0, -1)
    if (lineNo < KEEP_HEAD) headLines.push(line)
    tailLines[lineNo % KEEP_TAIL] = line
    machine.feedLine(line, lineNo++)
  }
  let done = 0
  let chunkCount = 0
  await chunks(async (text) => {
    done += text.length
    let start = 0
    const s = carry + text
    carry = ''
    for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', start)) {
      feed(s.slice(start, i))
      start = i + 1
    }
    carry = s.slice(start)
    // the count so far plus the rest of the file at this chunk's rate
    const count = machine.store.count
    const projected = count + ((count - chunkCount) / Math.max(1, text.length)) * Math.max(0, size - done)
    chunkCount = count
    if (projected > BUDGET && minLength < 4) {
      minLength = Math.min(4, Math.max(0.3, minLength * 1.5))
      machine.coarsen(minLength)
    }
    if (performance.now() - last > 30) {
      opts.onProgress?.(Math.min(1, done / Math.max(1, size)))
      await new Promise((r) => setTimeout(r, 0))
      if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError')
      last = performance.now()
    }
  })
  if (carry) feed(carry)
  const path = machine.finish(true)
  const total = lineNo
  const listing: Listing = {
    count: total,
    full: false,
    line: (i) => {
      if (i < 0 || i >= total) return null
      if (i < headLines.length) return headLines[i]
      if (i >= total - KEEP_TAIL) return tailLines[i % KEEP_TAIL] ?? null
      return null
    }
  }
  return { path, meta, listing, label: styleLabel(dialect, skipThumbs(headText), tr), programName: machine.programName, messages: machine.messages, parseMs: performance.now() - t0 }
}

/** Reads a plain-text G-code file by range in chunks. */
export async function parseRangedText(source: RandomAccessSource, fileType: string, tr: (ko: string, en: string) => string, opts: { signal?: AbortSignal; onProgress?: (f: number) => void } = {}): Promise<Parsed> {
  const dec = new TextDecoder()
  const headText = dec.decode(await source.read(0, Math.min(source.size, HEAD)))
  const tailStart = Math.max(0, source.size - HEAD)
  let tailText = tailStart > HEAD ? new TextDecoder().decode(await source.read(tailStart, source.size - tailStart)) : ''
  // drop the partial first line of the tail
  if (tailText) tailText = tailText.slice(tailText.indexOf('\n') + 1)
  return parseStream(
    source.size,
    headText,
    tailText,
    fileType,
    async (onText) => {
      const d = new TextDecoder()
      for (let off = 0; off < source.size; off += CHUNK) {
        const bytes = await source.read(off, Math.min(CHUNK, source.size - off))
        await onText(d.decode(bytes, { stream: off + CHUNK < source.size }))
      }
    },
    tr,
    opts
  )
}
