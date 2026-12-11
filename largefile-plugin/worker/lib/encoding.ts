/** Encoding detection for the Large Text viewer, as File Preview does it: BOM, UTF-16 without a BOM
 *  (zero bytes on one parity), strict UTF-8, then EUC-KR (CP949) before other legacy code pages.
 *  It looks at a sample from the start of the file, never the whole file. */

export type TextEncoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'euc-kr' | 'shift_jis' | 'gb18030' | 'windows-1252'

export interface Sniffed {
  encoding: TextEncoding
  /** Bytes of a byte order mark to skip at offset 0. */
  bom: number
  /** True when the sample looks like binary data (NUL bytes outside UTF-16, many control bytes). */
  binary: boolean
}

const LEGACY: TextEncoding[] = ['euc-kr', 'shift_jis', 'gb18030', 'windows-1252']

export function sniffUtf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const n = Math.min(bytes.length, 4096) & ~1
  if (n < 4) return null
  let evenZero = 0
  let oddZero = 0
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) evenZero++
    if (bytes[i + 1] === 0) oddZero++
  }
  const half = n / 2
  if (oddZero > half * 0.4 && evenZero < half * 0.05) return 'utf-16le'
  if (evenZero > half * 0.4 && oddZero < half * 0.05) return 'utf-16be'
  return null
}

export function looksBinary(bytes: Uint8Array): boolean {
  if (sniffUtf16(bytes)) return false
  const n = Math.min(bytes.length, 65536)
  let ctrl = 0
  for (let i = 0; i < n; i++) {
    const b = bytes[i]
    if (b === 0) return true
    if (b < 9 || (b > 13 && b < 32 && b !== 27)) ctrl++
  }
  return n > 0 && ctrl / n > 0.1
}

function badCount(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 0xfffd) n++
  return n
}

/** Sniffs a sample (the first 64 KiB or so). A UTF-8 sequence cut at the end of the sample is not an error. */
export function sniffEncoding(sample: Uint8Array): Sniffed {
  if (sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) return { encoding: 'utf-8', bom: 3, binary: false }
  if (sample[0] === 0xff && sample[1] === 0xfe) return { encoding: 'utf-16le', bom: 2, binary: false }
  if (sample[0] === 0xfe && sample[1] === 0xff) return { encoding: 'utf-16be', bom: 2, binary: false }
  const u16 = sniffUtf16(sample)
  if (u16) return { encoding: u16, bom: 0, binary: false }
  if (looksBinary(sample)) return { encoding: 'utf-8', bom: 0, binary: true }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sample, { stream: true })
    return { encoding: 'utf-8', bom: 0, binary: false }
  } catch {
    // not UTF-8
  }
  let best: TextEncoding = 'windows-1252'
  let bestBad = Infinity
  for (const enc of LEGACY) {
    try {
      const bad = badCount(new TextDecoder(enc).decode(sample))
      if (bad < bestBad) {
        best = enc
        bestBad = bad
        if (bad === 0) break
      }
    } catch {
      // not supported by this runtime's ICU
    }
  }
  return { encoding: best, bom: 0, binary: false }
}

/** Code unit width of the encoding's newline: 2 for UTF-16, else 1. */
export const unitOf = (enc: TextEncoding): 1 | 2 => (enc === 'utf-16le' || enc === 'utf-16be' ? 2 : 1)
