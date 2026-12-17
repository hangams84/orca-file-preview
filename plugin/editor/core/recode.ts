/** Text in a legacy encoding (EUC-KR/CP949, Shift_JIS, GB18030, Windows-1252 …).
 *
 *  Why: Orca hands a custom editor any file without a NUL byte in its first 8 KB as text, decoded as UTF-8.
 *  Bytes that are not UTF-8 become U+FFFD before the plugin sees them, so an EUC-KR .txt/.csv/.html/.dxf
 *  cannot be recovered from the editor document. `lostBytes` spots that; the editor then asks the person
 *  for the same file (a file picker reads its bytes inside the frame) and decodes it with the browser's
 *  own TextDecoder, which knows the legacy encodings. `toUtf8` makes a UTF-8 copy for `orca.files.saveAs`. */
import { decodeText } from './encoding.ts'

/** Replacement characters in a text document: each stands for bytes that were not UTF-8. */
export function lostBytes(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 0xfffd) n++
  return n
}

/** Types a UTF-8 copy makes sense for. DXF is left out: before AutoCAD 2007 a DXF names its code page in
 *  $DWGCODEPAGE and CAD programs read it that way, so a UTF-8 copy would break it for them. */
export const CONVERTIBLE = new Set(['txt', 'log', 'csv', 'tsv', 'html', 'htm', 'xhtml'])

/** Charset a BOM-less HTML file declares (<meta charset>, http-equiv, or an XML declaration). */
export function declaredCharset(bytes: Uint8Array): string | null {
  const head = new TextDecoder('windows-1252').decode(bytes.subarray(0, 1024))
  const m =
    /<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head) ?? /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([\w.:-]+)["']/i.exec(head)
  if (!m) return null
  try {
    return new TextDecoder(m[1]).encoding
  } catch {
    return null
  }
}

/** The encoding the preview reads `bytes` with, as TextDecoder names it. */
export function sourceEncoding(bytes: Uint8Array, type: string): string {
  const bom = bytes[0] === 0xef || bytes[0] === 0xff || bytes[0] === 0xfe
  if (!bom && (type === 'html' || type === 'htm' || type === 'xhtml')) {
    const declared = declaredCharset(bytes)
    if (declared) return declared
  }
  return decodeText(bytes).encoding
}

const UNICODE = /^utf-(8|16le|16be)$/

/** A UTF-8 copy of a legacy-encoded text file, or null when it already is Unicode or the type is not text.
 *  HTML gets its charset declaration rewritten (or the copy would be read with the old one again);
 *  CSV/TSV get a BOM, which Excel needs to read UTF-8. */
export function toUtf8(bytes: Uint8Array, type: string): { data: Uint8Array; from: string } | null {
  if (!CONVERTIBLE.has(type)) return null
  const from = sourceEncoding(bytes, type)
  if (UNICODE.test(from)) return null
  let text = new TextDecoder(from).decode(bytes)
  if (type === 'html' || type === 'htm' || type === 'xhtml') {
    text = text
      .replace(/(<meta[^>]+charset\s*=\s*["']?\s*)[\w.:-]+/i, '$1utf-8')
      .replace(/^(\s*<\?xml[^>]*\bencoding\s*=\s*["'])[\w.:-]+/i, '$1UTF-8')
  }
  const body = new TextEncoder().encode(text)
  if (type !== 'csv' && type !== 'tsv') return { data: body, from }
  const data = new Uint8Array(body.length + 3)
  data.set([0xef, 0xbb, 0xbf])
  data.set(body, 3)
  return { data, from }
}

/** `report.csv` → `report.utf8.csv`. */
export function utf8Name(name: string): string {
  const base = name.replace(/^.*[\\/]/, '')
  const dot = base.lastIndexOf('.')
  return dot > 0 ? `${base.slice(0, dot)}.utf8${base.slice(dot)}` : `${base}.utf8`
}

/** Whether `bytes` is the file the editor document came from: Orca's lossy UTF-8 decode of it gives the
 *  same text (line endings aside). */
export function sameSource(bytes: Uint8Array, docText: string): boolean {
  const norm = (s: string) => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  return norm(new TextDecoder('utf-8').decode(bytes)) === norm(docText)
}

/** Display name of an encoding label: `euc-kr` → `EUC-KR`. */
export function encodingLabel(enc: string): string {
  return enc === 'shift_jis' ? 'Shift_JIS' : enc.toUpperCase()
}
