/** A ZIP reader that works on a file by offsets (ZIP64 included, never the whole archive in
 *  memory) and a writer that streams entries to a file. Enough for Office/HWPX packages, 3MF,
 *  PyTorch checkpoints and NumPy .npz archives. */
import { createReadStream, createWriteStream, type WriteStream } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { createInflateRaw, crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

export interface ZipEntry {
  name: string
  method: number
  crc: number
  compressedSize: number
  size: number
  /** Offset of the local file header. */
  localOffset: number
  /** Raw bytes of the general purpose flags. */
  flags: number
}

export class ZipReader {
  private constructor(
    readonly path: string,
    readonly fh: FileHandle,
    readonly size: number,
    readonly entries: ZipEntry[]
  ) {}

  static async open(path: string): Promise<ZipReader> {
    const fh = await open(path, 'r')
    try {
      const size = (await fh.stat()).size
      const tailLen = Math.min(size, 65557 + 20)
      const tail = Buffer.alloc(tailLen)
      await fh.read(tail, 0, tailLen, size - tailLen)
      let eocd = -1
      for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) {
        eocd = i
        break
      }
      if (eocd < 0) throw new Error('not a ZIP archive (no end of central directory)')
      let count = tail.readUInt16LE(eocd + 10)
      let cdSize = tail.readUInt32LE(eocd + 12)
      let cdOffset = tail.readUInt32LE(eocd + 16)
      // ZIP64: a locator 20 bytes before the EOCD points at the ZIP64 EOCD record
      if ((count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) && eocd >= 20 && tail.readUInt32LE(eocd - 20) === 0x07064b50) {
        const z64 = Number(tail.readBigUInt64LE(eocd - 20 + 8))
        const rec = Buffer.alloc(56)
        await fh.read(rec, 0, 56, z64)
        if (rec.readUInt32LE(0) !== 0x06064b50) throw new Error('damaged ZIP64 record')
        count = Number(rec.readBigUInt64LE(32))
        cdSize = Number(rec.readBigUInt64LE(40))
        cdOffset = Number(rec.readBigUInt64LE(48))
      }
      if (cdSize > 512 * 1024 * 1024) throw new Error('central directory too large')
      const cd = Buffer.alloc(cdSize)
      await fh.read(cd, 0, cdSize, cdOffset)
      const entries: ZipEntry[] = []
      let p = 0
      for (let k = 0; k < count && p + 46 <= cd.length; k++) {
        if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('damaged central directory')
        const flags = cd.readUInt16LE(p + 8)
        const method = cd.readUInt16LE(p + 10)
        const crc = cd.readUInt32LE(p + 16)
        let csize = cd.readUInt32LE(p + 20)
        let usize = cd.readUInt32LE(p + 24)
        const nlen = cd.readUInt16LE(p + 28)
        const xlen = cd.readUInt16LE(p + 30)
        const clen = cd.readUInt16LE(p + 32)
        let local = cd.readUInt32LE(p + 42)
        const name = cd.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nlen)
        // ZIP64 extra field: the 0xffffffff fields, in order
        let x = p + 46 + nlen
        const xend = x + xlen
        while (x + 4 <= xend) {
          const id = cd.readUInt16LE(x)
          const len = cd.readUInt16LE(x + 2)
          if (id === 1) {
            let q = x + 4
            if (usize === 0xffffffff) (usize = Number(cd.readBigUInt64LE(q))), (q += 8)
            if (csize === 0xffffffff) (csize = Number(cd.readBigUInt64LE(q))), (q += 8)
            if (local === 0xffffffff) local = Number(cd.readBigUInt64LE(q))
          }
          x += 4 + len
        }
        entries.push({ name, method, crc, compressedSize: csize, size: usize, localOffset: local, flags })
        p = xend + clen
      }
      return new ZipReader(path, fh, size, entries)
    } catch (e) {
      await fh.close()
      throw e
    }
  }

  close(): Promise<void> {
    return this.fh.close()
  }

  get(name: string): ZipEntry | undefined {
    return this.entries.find((e) => e.name === name)
  }

  /** Offset of an entry's stored (maybe compressed) data. */
  async dataOffset(e: ZipEntry): Promise<number> {
    const h = Buffer.alloc(30)
    await this.fh.read(h, 0, 30, e.localOffset)
    if (h.readUInt32LE(0) !== 0x04034b50) throw new Error(`damaged local header of ${e.name}`)
    return e.localOffset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28)
  }

  /** The stored bytes of an entry, as they are in the archive (compressed when deflated). */
  async raw(e: ZipEntry): Promise<Buffer> {
    const off = await this.dataOffset(e)
    const b = Buffer.alloc(e.compressedSize)
    await this.fh.read(b, 0, b.length, off)
    return b
  }

  /** The whole uncompressed entry; for entries that fit in memory. */
  async read(e: ZipEntry): Promise<Buffer> {
    const raw = await this.raw(e)
    if (e.method === 0) return raw
    if (e.method === 8) return inflateRawSync(raw)
    throw new Error(`${e.name}: compression method ${e.method} is not supported`)
  }

  /** The uncompressed entry as a stream (for entries too large to hold). */
  async stream(e: ZipEntry): Promise<Readable> {
    const off = await this.dataOffset(e)
    const rs = createReadStream(this.path, { start: off, end: off + e.compressedSize - 1, highWaterMark: 1 << 20 })
    if (e.method === 0) return rs
    if (e.method === 8) return rs.pipe(createInflateRaw())
    rs.destroy()
    throw new Error(`${e.name}: compression method ${e.method} is not supported`)
  }
}

interface Written {
  name: Buffer
  method: number
  crc: number
  csize: number
  usize: number
  offset: number
}

/** Writes a ZIP file entry by entry. Sizes over 4 GiB are refused (derivatives stay far below). */
export class ZipWriter {
  private out: WriteStream
  private pos = 0
  private done: Written[] = []

  constructor(path: string) {
    this.out = createWriteStream(path)
  }

  private async put(b: Buffer): Promise<void> {
    this.pos += b.length
    if (!this.out.write(b)) await once(this.out, 'drain')
  }

  /** Adds an entry; `deflate` compresses it (level 6). */
  async add(name: string, data: Buffer, deflate = true): Promise<void> {
    const crc = crc32(data) >>> 0
    const body = deflate ? deflateRawSync(data, { level: 6 }) : data
    const method = deflate && body.length < data.length ? 8 : 0
    await this.addRaw(name, method === 8 ? body : data, method, crc, data.length)
  }

  /** Adds an entry's already compressed bytes as they were (copying an entry unchanged). */
  async addRaw(name: string, stored: Buffer, method: number, crc: number, usize: number): Promise<void> {
    if (this.pos + stored.length > 0xfffffff0) throw new Error('the derivative would exceed 4 GiB')
    const nb = Buffer.from(name, 'utf8')
    const h = Buffer.alloc(30)
    h.writeUInt32LE(0x04034b50, 0)
    h.writeUInt16LE(20, 4)
    h.writeUInt16LE(0x800, 6)
    h.writeUInt16LE(method, 8)
    h.writeUInt32LE(0x00210000, 10) // 1980-01-01 00:00, fixed so a rerun writes the same bytes
    h.writeUInt32LE(crc >>> 0, 14)
    h.writeUInt32LE(stored.length, 18)
    h.writeUInt32LE(usize, 22)
    h.writeUInt16LE(nb.length, 26)
    h.writeUInt16LE(0, 28)
    const offset = this.pos
    await this.put(h)
    await this.put(nb)
    await this.put(stored)
    this.done.push({ name: nb, method, crc: crc >>> 0, csize: stored.length, usize, offset })
  }

  async close(): Promise<number> {
    const cdStart = this.pos
    for (const w of this.done) {
      const c = Buffer.alloc(46)
      c.writeUInt32LE(0x02014b50, 0)
      c.writeUInt16LE(20, 4)
      c.writeUInt16LE(20, 6)
      c.writeUInt16LE(0x800, 8)
      c.writeUInt16LE(w.method, 10)
      c.writeUInt32LE(0x00210000, 12)
      c.writeUInt32LE(w.crc, 16)
      c.writeUInt32LE(w.csize, 20)
      c.writeUInt32LE(w.usize, 24)
      c.writeUInt16LE(w.name.length, 28)
      c.writeUInt32LE(w.offset, 42)
      await this.put(c)
      await this.put(w.name)
    }
    const e = Buffer.alloc(22)
    e.writeUInt32LE(0x06054b50, 0)
    e.writeUInt16LE(this.done.length, 8)
    e.writeUInt16LE(this.done.length, 10)
    e.writeUInt32LE(this.pos - cdStart, 12)
    e.writeUInt32LE(cdStart, 16)
    await this.put(e)
    this.out.end()
    await once(this.out, 'finish')
    return this.pos
  }

  abort(): void {
    this.out.destroy()
  }
}
