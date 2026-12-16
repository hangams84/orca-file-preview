/** Byte-string helpers shared by the OrCAD readers: OrCAD writes 8-bit strings in the Windows code
 *  page of the machine that saved the file, so ASCII is read as is and anything else is tried as
 *  UTF-8, then EUC-KR (CP949), then Windows-1252. */

const utf8 = new TextDecoder('utf-8', { fatal: true })
let euckr: TextDecoder | null | undefined
const latin = new TextDecoder('windows-1252')

export function decodeBytes(b: Uint8Array): string {
  let ascii = true
  for (let i = 0; i < b.length; i++) {
    if (b[i] >= 0x80) {
      ascii = false
      break
    }
  }
  if (ascii) {
    let s = ''
    for (let i = 0; i < b.length; i += 4096) s += String.fromCharCode(...b.subarray(i, i + 4096))
    return s
  }
  try {
    return utf8.decode(b)
  } catch {
    // not UTF-8
  }
  if (euckr === undefined) {
    try {
      euckr = new TextDecoder('euc-kr', { fatal: true })
    } catch {
      euckr = null
    }
  }
  if (euckr) {
    try {
      const s = euckr.decode(b)
      if (/[가-힣]/.test(s)) return s
    } catch {
      // not CP949
    }
  }
  return latin.decode(b)
}

/** A byte that may appear in a name or label: printable ASCII, tab, or a high (code page) byte. */
export function textByte(c: number): boolean {
  return (c >= 0x20 && c !== 0x7f) || c === 0x09
}

/** Little-endian readers with bounds checks: they return -1 (or null) instead of throwing. */
export function u16(b: Uint8Array, o: number): number {
  return o >= 0 && o + 2 <= b.length ? b[o] | (b[o + 1] << 8) : -1
}

export function u32(b: Uint8Array, o: number): number {
  return o >= 0 && o + 4 <= b.length ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : -1
}

export function i32(b: Uint8Array, o: number): number {
  return o >= 0 && o + 4 <= b.length ? b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24) : 0
}

/** Seconds since 1970 → Date, or undefined for 0 and values outside 1985–2100. */
export function unixDate(sec: number): Date | undefined {
  if (!(sec > 473385600 && sec < 4102444800)) return undefined
  return new Date(sec * 1000)
}
