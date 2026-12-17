/** Growable output buffer with a hard size cap, shared by the decompressors. */

/** A decoding failure; `code` is a stable identifier, `message` English detail. */
export class DecodeError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'DecodeError'
  }
}

/** Raised when the output would grow past the cap (a decompression bomb or simply too large). */
export class TooLargeError extends DecodeError {
  constructor(readonly cap: number) {
    super('too-large', `the decompressed data exceeds ${cap} bytes`)
  }
}

export class Sink {
  buf: Uint8Array
  pos = 0
  constructor(
    initial: number,
    readonly cap: number
  ) {
    this.buf = new Uint8Array(Math.max(16, Math.min(initial, cap)))
  }
  /** Makes room for `n` more bytes. */
  ensure(n: number): void {
    const need = this.pos + n
    if (need <= this.buf.length) return
    if (need > this.cap) throw new TooLargeError(this.cap)
    let size = this.buf.length
    while (size < need) size = Math.min(this.cap, size * 2)
    const next = new Uint8Array(size)
    next.set(this.buf.subarray(0, this.pos))
    this.buf = next
  }
  push(byte: number): void {
    if (this.pos >= this.buf.length) this.ensure(1)
    this.buf[this.pos++] = byte
  }
  append(bytes: Uint8Array): void {
    this.ensure(bytes.length)
    this.buf.set(bytes, this.pos)
    this.pos += bytes.length
  }
  result(): Uint8Array {
    return this.pos === this.buf.length ? this.buf : this.buf.slice(0, this.pos)
  }
}
