/** The Large Text viewer's back end: a file opened by path, never read whole. A line index is built
 *  in chunks (one checkpoint every STEP lines, so a 2-million-line log needs 16k numbers), pages of
 *  lines are read from the nearest checkpoint, and search streams through the file in blocks and
 *  can be cancelled. UTF-16 files are indexed on code units, not bytes. */
import { open, type FileHandle } from 'node:fs/promises'
import { sniffEncoding, unitOf, type Sniffed } from './encoding.ts'
import { CancelledError, tick } from './util.ts'

export const STEP = 128
const BLOCK = 1 << 20
/** Longest line kept, in bytes; the rest is reported as cut. */
export const MAX_LINE_BYTES = 16384

export interface TextLine {
  n: number
  text: string
  /** Bytes of the line that were not returned. */
  cut?: number
}

export interface IndexState {
  size: number
  indexed: number
  lines: number
  done: boolean
}

export class TextDoc {
  /** Byte offset where line k*STEP starts. */
  readonly checkpoints: number[]
  private newlines = 0
  private indexed: number
  private lastWasNewline = false
  done = false
  private indexing: Promise<void> | null = null

  private constructor(
    readonly fh: FileHandle,
    readonly size: number,
    readonly sniff: Sniffed,
    readonly sample: Uint8Array
  ) {
    this.checkpoints = [sniff.bom]
    this.indexed = sniff.bom
    if (size <= sniff.bom) this.done = true
  }

  static async open(path: string): Promise<TextDoc> {
    const fh = await open(path, 'r')
    const st = await fh.stat()
    const sample = Buffer.alloc(Math.min(st.size, 65536))
    await fh.read(sample, 0, sample.length, 0)
    return new TextDoc(fh, st.size, sniffEncoding(sample), sample)
  }

  close(): Promise<void> {
    return this.fh.close()
  }

  get encoding(): string {
    return this.sniff.encoding
  }

  state(): IndexState {
    return { size: this.size, indexed: this.indexed, lines: this.lineCount(), done: this.done }
  }

  /** Lines known so far (all of them once `done`). */
  lineCount(): number {
    if (this.done) return this.newlines + (this.size > this.sniff.bom && !this.lastWasNewline ? 1 : 0)
    return this.newlines
  }

  private isNewline(buf: Buffer, i: number, base: number): boolean {
    const u = unitOf(this.sniff.encoding)
    if (u === 1) return true
    if ((base + i - this.sniff.bom) % 2 !== (this.sniff.encoding === 'utf-16le' ? 0 : 1)) return false
    return this.sniff.encoding === 'utf-16le' ? buf[i + 1] === 0 || i + 1 >= buf.length : buf[i - 1] === 0
  }

  private lock: Promise<unknown> = Promise.resolve()

  /** Indexes up to `budget` more bytes. Calls are serialized: the background indexer, a page
   *  request and a search may all ask at once. */
  indexMore(budget = 32 * BLOCK, signal?: AbortSignal): Promise<IndexState> {
    const run = this.lock.then(() => this.indexStep(budget, signal))
    this.lock = run.catch(() => {})
    return run
  }

  private async indexStep(budget: number, signal?: AbortSignal): Promise<IndexState> {
    const u = unitOf(this.sniff.encoding)
    const buf = Buffer.alloc(BLOCK + 2)
    let spent = 0
    while (!this.done && spent < budget) {
      if (signal?.aborted) throw new CancelledError()
      const want = Math.min(BLOCK, this.size - this.indexed)
      const { bytesRead } = await this.fh.read(buf, 0, Math.min(want + (u - 1), this.size - this.indexed), this.indexed)
      const view = buf.subarray(0, bytesRead)
      const end = Math.min(want, bytesRead)
      let i = view.indexOf(0x0a)
      while (i !== -1 && i < end) {
        if (this.isNewline(view, i, this.indexed)) {
          const nextLine = this.indexed + i + (this.sniff.encoding === 'utf-16le' ? 2 : 1)
          this.newlines++
          if (this.newlines % STEP === 0) this.checkpoints.push(nextLine)
        }
        i = view.indexOf(0x0a, i + 1)
      }
      this.indexed += end
      spent += end
      if (this.indexed >= this.size) {
        this.done = true
        const tail = Buffer.alloc(u)
        await this.fh.read(tail, 0, u, this.size - u)
        this.lastWasNewline = u === 1 ? tail[0] === 0x0a : this.sniff.encoding === 'utf-16le' ? tail[0] === 0x0a && tail[1] === 0 : tail[1] === 0x0a && tail[0] === 0
      }
      await tick()
    }
    return this.state()
  }

  /** Indexes the whole file once, in the background; calls `onState` after each chunk. */
  indexAll(onState?: (s: IndexState) => void, signal?: AbortSignal): Promise<void> {
    this.indexing ??= (async () => {
      while (!this.done) {
        // not `onState?.(await ...)`: an optional call skips evaluating its argument
        const s = await this.indexMore(32 * BLOCK, signal)
        onState?.(s)
      }
      onState?.(this.state())
    })()
    return this.indexing
  }

  private decode(bytes: Uint8Array): string {
    return new TextDecoder(this.sniff.encoding).decode(bytes)
  }

  /** Byte offset of the start of line `n` (0-based), indexing further when needed. */
  async offsetOfLine(n: number): Promise<number | null> {
    while (!this.done && this.newlines < n + 1) await this.indexMore(8 * BLOCK)
    if (n >= this.lineCount() && !(n === 0 && this.lineCount() === 0)) return null
    let pos = this.checkpoints[Math.floor(n / STEP)]
    let skip = n % STEP
    const buf = Buffer.alloc(256 * 1024)
    while (skip > 0) {
      const { bytesRead } = await this.fh.read(buf, 0, buf.length, pos)
      if (!bytesRead) return null
      let i = buf.indexOf(0x0a)
      let consumed = bytesRead
      while (i !== -1 && i < bytesRead && skip > 0) {
        if (this.isNewline(buf, i, pos)) {
          skip--
          if (!skip) {
            consumed = i + (this.sniff.encoding === 'utf-16le' ? 2 : 1)
            break
          }
        }
        i = buf.indexOf(0x0a, i + 1)
      }
      pos += consumed
    }
    return pos
  }

  /** `count` lines from line `start`. Lines longer than MAX_LINE_BYTES are cut. */
  async lines(start: number, count: number): Promise<TextLine[]> {
    const out: TextLine[] = []
    let pos = await this.offsetOfLine(start)
    if (pos === null) return out
    const nl = this.sniff.encoding === 'utf-16le' ? 2 : 1
    const buf = Buffer.alloc(256 * 1024)
    let cur: Buffer[] = []
    let curLen = 0
    let cut = 0
    let n = start
    const flush = (): void => {
      let b = Buffer.concat(cur)
      // drop a trailing CR (and the UTF-16 high byte of LF for big-endian)
      if (this.sniff.encoding === 'utf-16be' && b.length && b[b.length - 1] === 0) b = b.subarray(0, -1)
      let text = this.decode(b)
      if (text.endsWith('\r')) text = text.slice(0, -1)
      const line: TextLine = { n, text }
      if (cut) line.cut = cut
      out.push(line)
      n++
      cur = []
      curLen = 0
      cut = 0
    }
    while (out.length < count && pos < this.size) {
      const { bytesRead } = await this.fh.read(buf, 0, buf.length, pos)
      if (!bytesRead) break
      let from = 0
      let i = buf.indexOf(0x0a)
      let wholeBuffer = false
      while (out.length < count) {
        while (i !== -1 && i < bytesRead && !this.isNewline(buf, i, pos)) i = buf.indexOf(0x0a, i + 1)
        const stop = i !== -1 && i < bytesRead ? i : bytesRead
        const piece = buf.subarray(from, stop)
        const room = MAX_LINE_BYTES - curLen
        if (piece.length <= room) {
          cur.push(Buffer.from(piece))
          curLen += piece.length
        } else {
          if (room > 0) cur.push(Buffer.from(piece.subarray(0, room - (room % unitOf(this.sniff.encoding)))))
          curLen = MAX_LINE_BYTES
          cut += piece.length - Math.max(0, room)
        }
        if (stop === bytesRead) {
          wholeBuffer = true
          break
        }
        flush()
        from = stop + nl
        i = buf.indexOf(0x0a, from)
      }
      pos += wholeBuffer ? bytesRead : from
    }
    if (out.length < count && (curLen || cut) && pos >= this.size) flush()
    return out
  }

  /** Line number that starts at or after `fraction` of the indexed part. */
  lineAtFraction(fraction: number): number {
    const total = this.lineCount()
    return Math.max(0, Math.min(total - 1, Math.floor(total * Math.max(0, Math.min(1, fraction)))))
  }

  /** Raw bytes for the hex view. */
  async bytes(offset: number, length: number): Promise<Buffer> {
    const n = Math.max(0, Math.min(length, this.size - offset, 1 << 20))
    const buf = Buffer.alloc(n)
    if (n) await this.fh.read(buf, 0, n, offset)
    return buf
  }

  /** Streams through the file from line `from`, calling `onHits` with batches of matching lines.
   *  Stops after `max` hits or when `signal` aborts. Answers the number of lines searched. */
  async search(
    query: { text: string; regex?: boolean; caseSensitive?: boolean },
    from: number,
    max: number,
    onHits: (hits: TextLine[], scannedLines: number) => void,
    signal?: AbortSignal
  ): Promise<{ hits: number; scanned: number; complete: boolean }> {
    await this.indexAll(undefined, signal)
    const flags = query.caseSensitive ? '' : 'i'
    const re = query.regex ? new RegExp(query.text, flags) : null
    const needle = query.caseSensitive ? query.text : query.text.toLowerCase()
    const test = (s: string): boolean => (re ? re.test(s) : (query.caseSensitive ? s : s.toLowerCase()).includes(needle))
    const total = this.lineCount()
    let hits = 0
    let n = Math.max(0, from)
    const PAGE = 4096
    while (n < total) {
      if (signal?.aborted) throw new CancelledError()
      const page = await this.lines(n, PAGE)
      if (!page.length) break
      const found: TextLine[] = []
      for (const l of page) {
        if (test(l.text)) {
          found.push({ n: l.n, text: l.text.length > 400 ? l.text.slice(0, 400) : l.text })
          if (++hits >= max) break
        }
      }
      n = page[page.length - 1].n + 1
      onHits(found, n)
      if (hits >= max) return { hits, scanned: n, complete: false }
      await tick()
    }
    return { hits, scanned: n, complete: true }
  }
}
