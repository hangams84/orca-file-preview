/** Illustrator (.ai) file reading without rendering: which kind of file it is (PDF-compatible, PostScript,
 *  DOS EPS wrapper), whether its bytes went through a lossy UTF-8 decode (Orca's text route), and for
 *  PostScript files the DSC header, the layers (%AI5_BeginLayer) and the %AI7_Thumbnail preview.
 *  Pure functions. */

export type AiKind = 'pdf' | 'ps' | 'unknown'

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)

/** Where the readable part starts: PDF (`%PDF-` within the first KB), PostScript (`%!PS-Adobe`), or a DOS
 *  EPS binary header (C5 D0 D3 C6) pointing at the PostScript section. */
export function detectAi(b: Uint8Array): { kind: AiKind; offset: number; length: number } {
  if (b.length >= 30 && b[0] === 0xc5 && b[1] === 0xd0 && b[2] === 0xd3 && b[3] === 0xc6) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const off = dv.getUint32(4, true)
    const len = dv.getUint32(8, true)
    if (off < b.length) return { kind: 'ps', offset: off, length: Math.min(len, b.length - off) }
  }
  const head = latin1(b.subarray(0, 1024))
  const pdf = head.indexOf('%PDF-')
  const ps = head.indexOf('%!PS-Adobe')
  if (pdf >= 0 && (ps < 0 || pdf < ps)) return { kind: 'pdf', offset: pdf, length: b.length - pdf }
  if (ps >= 0) return { kind: 'ps', offset: ps, length: b.length - ps }
  return { kind: 'unknown', offset: 0, length: b.length }
}

/** Number of U+FFFD replacement characters (EF BF BD) in the bytes: Orca decoded a binary file as UTF-8
 *  text and these bytes are lost. A real binary file almost never holds this sequence. */
export function replacementCount(b: Uint8Array): number {
  let n = 0
  for (let i = b.indexOf(0xef); i >= 0 && i + 2 < b.length; i = b.indexOf(0xef, i + 1)) {
    if (b[i + 1] === 0xbf && b[i + 2] === 0xbd) {
      n++
      i += 2
    }
  }
  return n
}

/** True when the bytes look like a lossy UTF-8 round trip of a binary file. */
export function isLossy(b: Uint8Array): boolean {
  return replacementCount(b) >= 2
}

export interface PsLayer {
  name: string
  visible: boolean
  printing?: boolean
  locked?: boolean
  colour?: string
}

export interface AiThumbnail {
  width: number
  height: number
  bpp: number
  /** RGBA pixels. */
  rgba: Uint8ClampedArray
}

export interface PsAiInfo {
  creator?: string
  title?: string
  creationDate?: string
  for?: string
  boundingBox?: [number, number, number, number]
  hiResBoundingBox?: [number, number, number, number]
  artSize?: [number, number]
  fileFormat?: string
  colorUsage?: string
  fonts: string[]
  processColors: string[]
  customColors: string[]
  layers: PsLayer[]
  thumbnail?: AiThumbnail
  /** Illustrator version from the creator line (e.g. 8). */
  version?: number
}

const unparen = (s: string) => {
  const t = s.trim()
  return t.startsWith('(') && t.endsWith(')') ? t.slice(1, -1).replace(/\\([()\\])/g, '$1') : t
}

/** DSC comment values: `%%Key: value`, with `%%+` continuation lines joined. */
function dscValues(text: string, key: string): string[] {
  const out: string[] = []
  const re = new RegExp(`^%%${key}:[ \\t]*(.*)$`, 'gm')
  for (const m of text.matchAll(re)) {
    out.push(m[1].trim())
    // continuation lines
    let at = m.index! + m[0].length
    for (;;) {
      const nl = text.indexOf('\n', at)
      if (nl < 0) break
      const next = /^%%\+[ \t]*(.*)$/m.exec(text.slice(nl + 1, nl + 400))
      if (!next || next.index !== 0) break
      out.push(next[1].trim())
      at = nl + 1 + next[0].length
    }
  }
  return out
}

const box = (s: string | undefined): [number, number, number, number] | undefined => {
  if (!s) return undefined
  const n = s.trim().split(/\s+/).map(Number)
  return n.length >= 4 && n.slice(0, 4).every(Number.isFinite) ? [n[0], n[1], n[2], n[3]] : undefined
}

/** Reads a PostScript Illustrator file (text). Comments are read from the whole text (layers come after the prolog). */
export function readPsAi(text: string): PsAiInfo {
  const end = text.indexOf('%%EndComments')
  const head = end > 0 ? text.slice(0, end) : text.slice(0, 65536)
  const first = (k: string) => dscValues(head, k)[0]
  const words = (k: string) =>
    dscValues(head, k)
      .flatMap((v) => (v.includes('(') ? [...v.matchAll(/\(((?:\\.|[^)])*)\)/g)].map((m) => m[1]) : v.split(/\s+/)))
      .filter((v) => v && v !== '(atend)')
  const info: PsAiInfo = { fonts: [], processColors: [], customColors: [], layers: [] }
  info.creator = first('Creator')
  info.title = first('Title') ? unparen(first('Title')!) : undefined
  info.creationDate = first('CreationDate') ? unparen(first('CreationDate')!).replace(/\)\s*\(/g, ' ') : undefined
  info.for = first('For') ? unparen(first('For')!).replace(/\)\s*\(/g, ' · ') : undefined
  info.boundingBox = box(first('BoundingBox'))
  info.hiResBoundingBox = box(first('HiResBoundingBox'))
  info.fonts = [...new Set([...words('DocumentFonts'), ...words('DocumentNeededFonts')])]
  info.processColors = words('DocumentProcessColors')
  info.customColors = words('DocumentCustomColors')
  const v = /Illustrator\(R\)\s*(\d+(?:\.\d+)?)/.exec(info.creator ?? '') ?? /^%AI\d+_CreatorVersion:\s*(\d+(?:\.\d+)?)/m.exec(head)
  if (v) info.version = parseFloat(v[1])
  info.fileFormat = /^%AI5_FileFormat\s+(.*)$/m.exec(head)?.[1]?.trim()
  info.colorUsage = /^%AI3_ColorUsage:\s*(.*)$/m.exec(head)?.[1]?.trim()
  const art = /^%AI5_ArtSize:\s*([\d.]+)\s+([\d.]+)/m.exec(head)
  if (art) info.artSize = [parseFloat(art[1]), parseFloat(art[2])]
  info.layers = readLayers(text)
  info.thumbnail = readThumbnail(text) ?? undefined
  return info
}

/** Layers: `%AI5_BeginLayer`, then a flags line ending in `Lb`
 *  (visible preview enabled printing dimmed hasMultiLayerMasks colourIndex red green blue …) and `(name) Ln`. */
export function readLayers(text: string): PsLayer[] {
  const out: PsLayer[] = []
  let at = 0
  for (;;) {
    const i = text.indexOf('%AI5_BeginLayer', at)
    if (i < 0) break
    at = i + 15
    const chunk = text.slice(at, at + 2000)
    const lb = /^([\d.\s-]+)\bLb\s*$/m.exec(chunk)
    const ln = /^\(((?:\\.|[^)])*)\)\s*Ln\s*$/m.exec(chunk)
    const flags = lb ? lb[1].trim().split(/\s+/).map(Number) : []
    const layer: PsLayer = { name: ln ? ln[1].replace(/\\([()\\])/g, '$1') : `Layer ${out.length + 1}`, visible: flags.length ? flags[0] !== 0 : true }
    if (flags.length >= 4) layer.printing = flags[3] !== 0
    if (flags.length >= 3) layer.locked = flags[2] === 0
    if (flags.length >= 10) {
      const [r, g, b] = flags.slice(7, 10)
      if ([r, g, b].every((c) => Number.isFinite(c) && c >= 0 && c <= 255)) layer.colour = `rgb(${r}, ${g}, ${b})`
    }
    out.push(layer)
  }
  return out
}

/** The `%AI7_Thumbnail: w h bpp` preview: hex lines (each starting with %) between %%BeginData and %%EndData.
 *  8-bit data starts with a 256-entry RGB colour table; the pixels are RLE-compressed when they start with
 *  "RLE" (0xFD n c repeats c n times; 0xFD 0xFD is a literal 0xFD). */
export function readThumbnail(text: string): AiThumbnail | null {
  const m = /%AI7_Thumbnail:\s*(\d+)\s+(\d+)\s+(\d+)/.exec(text)
  if (!m) return null
  const width = +m[1]
  const height = +m[2]
  const bpp = +m[3]
  if (!width || !height || width * height > 4_000_000 || (bpp !== 8 && bpp !== 24)) return null
  const start = text.indexOf('%%BeginData', m.index)
  if (start < 0) return null
  const lineEnd = text.indexOf('\n', start)
  const stop = text.indexOf('%%EndData', lineEnd)
  const body = text.slice(lineEnd + 1, stop < 0 ? undefined : stop)
  const hex = body.replace(/^%/gm, '').replace(/[^0-9a-fA-F]/g, '')
  const bytes = new Uint8Array(hex.length >> 1)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16)
  return decodeAiThumbnail(bytes, width, height, bpp)
}

export function decodeAiThumbnail(bytes: Uint8Array, width: number, height: number, bpp: number): AiThumbnail | null {
  let p = 0
  let palette: Uint8Array | null = null
  if (bpp === 8) {
    if (bytes.length < 768) return null
    palette = bytes.subarray(0, 768)
    p = 768
  }
  const per = bpp === 8 ? 1 : 3
  const need = width * height * per
  let data: Uint8Array
  if (bytes[p] === 0x52 && bytes[p + 1] === 0x4c && bytes[p + 2] === 0x45) {
    data = new Uint8Array(need)
    let o = 0
    for (let i = p + 3; i < bytes.length && o < need; ) {
      const c = bytes[i++]
      if (c !== 0xfd) {
        data[o++] = c
        continue
      }
      const n = bytes[i++]
      if (n === 0xfd) {
        data[o++] = 0xfd
        continue
      }
      const v = bytes[i++]
      for (let k = 0; k < n && o < need; k++) data[o++] = v
    }
  } else data = bytes.subarray(p, p + need)
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const o = i * 4
    if (palette) {
      const c = data[i] ?? 0
      rgba[o] = palette[c * 3]
      rgba[o + 1] = palette[c * 3 + 1]
      rgba[o + 2] = palette[c * 3 + 2]
    } else {
      rgba[o] = data[i * 3] ?? 0
      rgba[o + 1] = data[i * 3 + 1] ?? 0
      rgba[o + 2] = data[i * 3 + 2] ?? 0
    }
    rgba[o + 3] = 255
  }
  return { width, height, bpp, rgba }
}

/** The PDF header version (`%PDF-1.6` → "1.6"). */
export function pdfVersion(b: Uint8Array, offset = 0): string | null {
  return /^%PDF-(\d\.\d)/.exec(latin1(b.subarray(offset, offset + 16)))?.[1] ?? null
}

/** Illustrator markers in a PDF-compatible file: the private data dictionary (the native artwork). */
export function hasAiPrivateData(b: Uint8Array): boolean {
  const s = latin1(b.subarray(0, Math.min(b.length, 4_000_000)))
  return /\/AIPrivateData\d*|\/Illustrator\s*<</.test(s)
}
