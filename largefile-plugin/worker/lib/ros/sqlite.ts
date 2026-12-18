// Copied from File Preview (plugin/editor/renderers/ros/sqlite.ts, same author, MIT); 64-bit integers outside
// the safe range come back as bigint (rosbag2 nanosecond timestamps), and the page cache is smaller.
/** A small read-only SQLite reader that reads pages by range: table b-trees (interior and leaf pages),
 *  records with overflow pages, sqlite_master. Enough for rosbag2 .db3 files of any size without loading
 *  them whole (sql.js would need the entire file in memory). Index b-trees, WAL files and writes are not
 *  supported. File format: https://www.sqlite.org/fileformat.html */
import type { ByteSource } from './model.ts'

export class SqliteError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SqliteError'
  }
}

export type Value = number | bigint | string | Uint8Array | null

/** A cell of a table leaf page: its rowid, and where its payload lives. */
export interface CellRef {
  page: number
  cell: number
}

const utf8 = new TextDecoder()

function varint(b: Uint8Array, i: number): [number, number] {
  let v = 0
  for (let k = 0; k < 8; k++) {
    if (i + k >= b.length) throw new SqliteError('varint past the end of the page')
    const c = b[i + k]
    v = v * 128 + (c & 0x7f)
    if (c < 0x80) return [v, k + 1]
  }
  if (i + 8 >= b.length) throw new SqliteError('varint past the end of the page')
  return [v * 256 + b[i + 8], 9]
}

export class Sqlite {
  readonly pageSize: number
  readonly usable: number
  readonly pageCount: number
  readonly wal: boolean
  private cache = new Map<number, Uint8Array>()

  private constructor(
    readonly src: ByteSource,
    header: Uint8Array
  ) {
    const dv = new DataView(header.buffer, header.byteOffset, header.byteLength)
    const ps = dv.getUint16(16)
    this.pageSize = ps === 1 ? 65536 : ps
    if (this.pageSize < 512 || this.pageSize & (this.pageSize - 1)) throw new SqliteError(`invalid page size ${ps}`)
    this.usable = this.pageSize - header[20]
    const count = dv.getUint32(28)
    this.pageCount = count > 0 ? Math.min(count, Math.floor(src.size / this.pageSize)) : Math.floor(src.size / this.pageSize)
    this.wal = header[18] === 2 || header[19] === 2
    if (dv.getUint32(56) > 1) throw new SqliteError('only UTF-8 databases are supported')
  }

  static async open(src: ByteSource): Promise<Sqlite> {
    const h = await src.read(0, 100)
    if (h.length < 100 || new TextDecoder('latin1').decode(h.subarray(0, 16)) !== 'SQLite format 3\u0000') throw new SqliteError('not a SQLite database')
    return new Sqlite(src, h)
  }

  async page(n: number): Promise<Uint8Array> {
    const hit = this.cache.get(n)
    if (hit) return hit
    if (n < 1 || n > this.pageCount) throw new SqliteError(`page ${n} is outside the file (${this.pageCount} pages)`)
    const b = await this.src.read((n - 1) * this.pageSize, this.pageSize)
    if (b.length < this.pageSize) throw new SqliteError(`page ${n} is cut short`)
    this.remember(n, b)
    return b
  }

  private remember(n: number, b: Uint8Array): void {
    if (this.cache.size > Math.max(256, (16 << 20) / this.pageSize)) this.cache.delete(this.cache.keys().next().value as number)
    this.cache.set(n, b)
  }

  /** Reads several pages that may be contiguous in one go (fills the cache). */
  async prefetch(pages: number[]): Promise<void> {
    const want = pages.filter((p) => !this.cache.has(p) && p >= 1 && p <= this.pageCount).sort((a, b) => a - b)
    let i = 0
    while (i < want.length) {
      let j = i
      // read through small gaps; at most 4 MB per read
      while (j + 1 < want.length && want[j + 1] - want[j] <= 8 && (want[j + 1] - want[i] + 1) * this.pageSize <= 4 << 20) j++
      const first = want[i]
      const last = want[j]
      const buf = await this.src.read((first - 1) * this.pageSize, (last - first + 1) * this.pageSize)
      for (let k = i; k <= j; k++) {
        const off = (want[k] - first) * this.pageSize
        if (off + this.pageSize <= buf.length) this.remember(want[k], buf.slice(off, off + this.pageSize))
      }
      i = j + 1
    }
  }

  private hdr(n: number): number {
    return n === 1 ? 100 : 0
  }

  /** Leaf pages of the table b-tree rooted at `root`, in key order. */
  async leaves(root: number, onProgress?: (n: number) => void | Promise<void>): Promise<number[]> {
    const out: number[] = []
    let level = [root]
    const seen = new Set<number>()
    for (let depth = 0; level.length && depth < 32; depth++) {
      await this.prefetch(level)
      const next: number[] = []
      for (const p of level) {
        if (seen.has(p)) throw new SqliteError('b-tree loop')
        seen.add(p)
        const b = await this.page(p)
        const h = this.hdr(p)
        const type = b[h]
        if (type === 0x0d) {
          out.push(p)
          continue
        }
        if (type !== 0x05) throw new SqliteError(`page ${p} is not a table b-tree page (type ${type})`)
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
        const cells = dv.getUint16(h + 3)
        for (let c = 0; c < cells; c++) next.push(dv.getUint32(dv.getUint16(h + 12 + c * 2)))
        next.push(dv.getUint32(h + 8))
      }
      level = next
      await onProgress?.(out.length)
    }
    return out
  }

  /** Cell offsets of a table leaf page. */
  cellOffsets(page: number, b: Uint8Array): number[] {
    const h = this.hdr(page)
    if (b[h] !== 0x0d) throw new SqliteError(`page ${page} is not a table leaf page`)
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const n = dv.getUint16(h + 3)
    const out: number[] = []
    for (let c = 0; c < n; c++) out.push(dv.getUint16(h + 8 + c * 2))
    return out
  }

  /** The rowid, the payload size and the local part of a table leaf cell, plus the first overflow page. */
  leafCell(b: Uint8Array, off: number): { rowid: number; size: number; local: Uint8Array; overflow: number } {
    const [size, a] = varint(b, off)
    const [rowid, c] = varint(b, off + a)
    const start = off + a + c
    const U = this.usable
    const X = U - 35
    let localLen = size
    if (size > X) {
      const M = Math.floor(((U - 12) * 32) / 255) - 23
      const K = M + ((size - M) % (U - 4))
      localLen = K <= X ? K : M
    }
    if (start + localLen > b.length) throw new SqliteError('cell past the end of its page')
    const local = b.subarray(start, start + localLen)
    const overflow = localLen < size ? new DataView(b.buffer, b.byteOffset + start + localLen, 4).getUint32(0) : 0
    return { rowid, size, local, overflow }
  }

  /** The whole payload of a cell, following its overflow chain. */
  async payload(cell: { size: number; local: Uint8Array; overflow: number }): Promise<Uint8Array> {
    if (!cell.overflow) return cell.local
    const out = new Uint8Array(cell.size)
    out.set(cell.local)
    let n = cell.local.length
    let page = cell.overflow
    const per = this.usable - 4
    // overflow pages are usually consecutive: read the expected run at once
    const need = Math.ceil((cell.size - n) / per)
    if (need > 1) {
      const run: number[] = []
      for (let k = 0; k < need && page + k <= this.pageCount; k++) run.push(page + k)
      await this.prefetch(run)
    }
    let guard = 0
    while (n < cell.size) {
      if (!page || ++guard > this.pageCount) throw new SqliteError('overflow chain broken')
      const b = await this.page(page)
      const next = new DataView(b.buffer, b.byteOffset, 4).getUint32(0)
      const take = Math.min(per, cell.size - n)
      out.set(b.subarray(4, 4 + take), n)
      n += take
      page = next
    }
    return out
  }

  /** Decodes the columns of a record; columns past the local part are read only when `full`. */
  static record(p: Uint8Array, upTo = Infinity): Value[] {
    const [hsize, a] = varint(p, 0)
    if (hsize > p.length) throw new SqliteError('record header past the payload')
    const types: number[] = []
    let i = a
    while (i < hsize && types.length < upTo) {
      const [t, k] = varint(p, i)
      types.push(t)
      i += k
    }
    const out: Value[] = []
    let pos = hsize
    const dv = new DataView(p.buffer, p.byteOffset, p.byteLength)
    for (const t of types) {
      let len = 0
      let v: Value = null
      switch (t) {
        case 0:
          break
        case 1:
          len = 1
          if (pos < p.length) v = dv.getInt8(pos)
          break
        case 2:
          len = 2
          if (pos + 2 <= p.length) v = dv.getInt16(pos)
          break
        case 3:
          len = 3
          if (pos + 3 <= p.length) v = (dv.getInt8(pos) << 16) | (p[pos + 1] << 8) | p[pos + 2]
          break
        case 4:
          len = 4
          if (pos + 4 <= p.length) v = dv.getInt32(pos)
          break
        case 5:
          len = 6
          if (pos + 6 <= p.length) v = dv.getInt16(pos) * 4294967296 + dv.getUint32(pos + 2)
          break
        case 6:
          len = 8
          if (pos + 8 <= p.length) {
            const big = dv.getBigInt64(pos)
            v = big >= -9007199254740991n && big <= 9007199254740991n ? Number(big) : big
          }
          break
        case 7:
          len = 8
          if (pos + 8 <= p.length) v = dv.getFloat64(pos)
          break
        case 8:
          v = 0
          break
        case 9:
          v = 1
          break
        default:
          if (t >= 12) {
            len = t & 1 ? (t - 13) / 2 : (t - 12) / 2
            if (pos + len <= p.length) {
              const s = p.subarray(pos, pos + len)
              v = t & 1 ? utf8.decode(s) : s
            }
          }
      }
      out.push(v)
      pos += len
    }
    return out
  }

  /** Every row of a (small) table as column arrays, the rowid first. */
  async rows(root: number): Promise<{ rowid: number; values: Value[] }[]> {
    const out: { rowid: number; values: Value[] }[] = []
    for (const p of await this.leaves(root)) {
      const b = await this.page(p)
      for (const off of this.cellOffsets(p, b)) {
        const c = this.leafCell(b, off)
        out.push({ rowid: c.rowid, values: Sqlite.record(await this.payload(c)) })
      }
    }
    return out
  }

  /** sqlite_master: tables with their root pages and CREATE statements. */
  async schema(): Promise<{ type: string; name: string; root: number; sql: string }[]> {
    return (await this.rows(1)).map((r) => ({ type: String(r.values[0]), name: String(r.values[1]), root: Number(r.values[3]), sql: String(r.values[4] ?? '') }))
  }
}

/** Column names of a CREATE TABLE statement, and which one is the INTEGER PRIMARY KEY (rowid alias). */
export function columnsOf(sql: string): { names: string[]; rowidAlias: number } {
  const open = sql.indexOf('(')
  const close = sql.lastIndexOf(')')
  if (open < 0 || close < open) return { names: [], rowidAlias: -1 }
  const body = sql.slice(open + 1, close)
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of body) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  parts.push(cur)
  const names: string[] = []
  let rowidAlias = -1
  for (const p of parts) {
    const t = p.trim()
    if (/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(t)) continue
    const m = /^(?:"((?:[^"]|"")*)"|`([^`]*)`|\[([^\]]*)\]|(\S+))\s*(.*)$/s.exec(t)
    if (!m) continue
    if (/^INTEGER\s+PRIMARY\s+KEY\b/i.test(m[5])) rowidAlias = names.length
    names.push(m[1] != null ? m[1].replace(/""/g, '"') : (m[2] ?? m[3] ?? m[4]))
  }
  return { names, rowidAlias }
}
