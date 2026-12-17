/** XMP metadata as Adobe applications write it (Illustrator, Photoshop): creator tool, dates, title,
 *  page count and size (xmpTPg), fonts, swatch groups, plate names and the base64 JPEG thumbnail
 *  (xmpGImg). Text scanning, no XML parser: XMP packets are regular and this also works on partly
 *  damaged files. Pure functions. */

export interface XmpFont {
  name: string
  family?: string
  face?: string
  type?: string
}

export interface XmpSwatch {
  group: string
  name: string
  mode?: string
  type?: string
  /** CSS colour (approximate for CMYK and Lab). */
  css?: string
  /** Original values, e.g. "C 0 M 100 Y 100 K 0". */
  values?: string
}

export interface XmpThumb {
  width: number
  height: number
  format: string
  /** base64 (whitespace removed). */
  base64: string
}

export interface XmpInfo {
  creatorTool?: string
  createDate?: string
  modifyDate?: string
  title?: string
  creator?: string
  format?: string
  producer?: string
  nPages?: number
  maxPageSize?: { w: number; h: number; unit: string }
  fonts: XmpFont[]
  swatches: XmpSwatch[]
  plates: string[]
  thumbnails: XmpThumb[]
  /** illustrator:Type / StartupProfile etc. */
  extra: [string, string][]
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, x) => String.fromCodePoint(parseInt(x, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A simple property: element form `<p>v</p>` or attribute form `p="v"`. */
function prop(x: string, name: string): string | undefined {
  const n = esc(name)
  const m = new RegExp(`<${n}>([^<]*)</${n}>`).exec(x) ?? new RegExp(`\\s${n}="([^"]*)"`).exec(x)
  return m ? decodeEntities(m[1]).trim() : undefined
}

/** The first rdf:li text of a container property (rdf:Alt / rdf:Seq / rdf:Bag). */
function firstLi(x: string, name: string): string | undefined {
  const block = section(x, name)
  if (!block) return undefined
  const m = /<rdf:li[^>]*>([^<]*)<\/rdf:li>/.exec(block)
  return m ? decodeEntities(m[1]).trim() : undefined
}

function allLi(x: string, name: string): string[] {
  const block = section(x, name)
  if (!block) return []
  return [...block.matchAll(/<rdf:li[^>]*>([^<]*)<\/rdf:li>/g)].map((m) => decodeEntities(m[1]).trim()).filter(Boolean)
}

/** Inner text of `<name ...>…</name>` (first occurrence). */
function section(x: string, name: string): string | undefined {
  const open = new RegExp(`<${esc(name)}(\\s[^>]*)?>`).exec(x)
  if (!open) return undefined
  const end = x.indexOf(`</${name}>`, open.index)
  return end < 0 ? x.slice(open.index + open[0].length) : x.slice(open.index + open[0].length, end)
}

/** Fields of each leaf rdf:li in a block, element or attribute form, for one namespace prefix. */
function liRecords(block: string, prefix: string): Record<string, string>[] {
  const out: Record<string, string>[] = []
  for (const chunk of block.split(/<rdf:li\b/).slice(1)) {
    const rec: Record<string, string> = {}
    const re = new RegExp(`<${prefix}:(\\w+)>([^<]*)</${prefix}:\\1>|\\s${prefix}:(\\w+)="([^"]*)"`, 'g')
    for (const m of chunk.matchAll(re)) {
      const k = m[1] ?? m[3]
      const v = decodeEntities(m[2] ?? m[4]).trim()
      if (!(k in rec)) rec[k] = v
    }
    if (Object.keys(rec).length) out.push(rec)
  }
  return out
}

const num = (v: string | undefined) => {
  const n = v == null ? NaN : parseFloat(v)
  return Number.isFinite(n) ? n : undefined
}

/** CMYK percentages (0..100) to an approximate sRGB hex. */
export function cmykCss(c: number, m: number, y: number, k: number): string {
  const f = (v: number) => Math.round(255 * (1 - Math.min(100, Math.max(0, v)) / 100) * (1 - Math.min(100, Math.max(0, k)) / 100))
  return hex(f(c), f(m), f(y))
}

function hex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0')).join('')
}

function swatchColour(r: Record<string, string>): { css?: string; values?: string } {
  const mode = (r.mode ?? '').toUpperCase()
  if (mode === 'RGB' && r.red != null) {
    const [R, G, B] = [num(r.red) ?? 0, num(r.green) ?? 0, num(r.blue) ?? 0]
    return { css: hex(R, G, B), values: `R ${R} G ${G} B ${B}` }
  }
  if (mode === 'CMYK' && r.cyan != null) {
    const [C, M, Y, K] = [num(r.cyan) ?? 0, num(r.magenta) ?? 0, num(r.yellow) ?? 0, num(r.black) ?? 0]
    const f = (v: number) => Math.round(v * 100) / 100
    return { css: cmykCss(C, M, Y, K), values: `C ${f(C)} M ${f(M)} Y ${f(Y)} K ${f(K)}` }
  }
  if (mode === 'GRAY' && r.gray != null) {
    const g = num(r.gray) ?? 0
    return { css: hex(255 * (1 - g / 100), 255 * (1 - g / 100), 255 * (1 - g / 100)), values: `K ${g}` }
  }
  if (mode === 'LAB' && r.L != null) return { values: `L ${r.L} a ${r.A} b ${r.B}` }
  return {}
}

export function readXmp(x: string): XmpInfo {
  const info: XmpInfo = { fonts: [], swatches: [], plates: [], thumbnails: [], extra: [] }
  info.creatorTool = prop(x, 'xmp:CreatorTool')
  info.createDate = prop(x, 'xmp:CreateDate')
  info.modifyDate = prop(x, 'xmp:ModifyDate')
  info.title = firstLi(x, 'dc:title')
  info.creator = firstLi(x, 'dc:creator')
  info.format = prop(x, 'dc:format')
  info.producer = prop(x, 'pdf:Producer')
  info.nPages = num(prop(x, 'xmpTPg:NPages'))
  const size = section(x, 'xmpTPg:MaxPageSize') ?? (/<xmpTPg:MaxPageSize\b[^>]*\/>/.exec(x)?.[0] ?? undefined)
  if (size) {
    const w = num(prop(size, 'stDim:w'))
    const hh = num(prop(size, 'stDim:h'))
    if (w != null && hh != null) info.maxPageSize = { w, h: hh, unit: prop(size, 'stDim:unit') ?? '' }
  }
  const fonts = section(x, 'xmpTPg:Fonts')
  if (fonts) {
    for (const r of liRecords(fonts, 'stFnt')) {
      if (r.fontName) info.fonts.push({ name: r.fontName, family: r.fontFamily, face: r.fontFace, type: r.fontType })
    }
  }
  const groups = section(x, 'xmpTPg:SwatchGroups')
  if (groups) {
    // each group: a groupName followed by its Colorants
    const parts = groups.split(/(?=<xmpG:groupName>|\sxmpG:groupName=")/)
    for (const part of parts) {
      const group = prop(part, 'xmpG:groupName') ?? ''
      const colorants = section(part, 'xmpG:Colorants')
      if (!colorants) continue
      for (const r of liRecords(colorants, 'xmpG')) {
        if (!r.swatchName) continue
        info.swatches.push({ group, name: r.swatchName, mode: r.mode, type: r.type, ...swatchColour(r) })
      }
    }
  }
  info.plates = allLi(x, 'xmpTPg:PlateNames')
  const thumbs = section(x, 'xmp:Thumbnails')
  if (thumbs) {
    for (const r of liRecords(thumbs, 'xmpGImg')) {
      const base64 = (r.image ?? '').replace(/[^A-Za-z0-9+/=]/g, '')
      if (base64.length > 16) info.thumbnails.push({ width: num(r.width) ?? 0, height: num(r.height) ?? 0, format: r.format ?? 'JPEG', base64 })
    }
  }
  for (const [k, label] of [
    ['illustrator:Type', 'Illustrator type'],
    ['illustrator:StartupProfile', 'Startup profile'],
    ['illustrator:CreatorSubTool', 'Creator sub-tool'],
    ['xmpMM:DocumentID', 'Document ID']
  ] as const) {
    const v = prop(x, k)
    if (v) info.extra.push([label, v])
  }
  return info
}

/** The XMP packets in a file's bytes (`<x:xmpmeta …>…</x:xmpmeta>`), decoded as UTF-8. */
export function findXmpPackets(b: Uint8Array, limit = 8): string[] {
  const out: string[] = []
  const open = enc('<x:xmpmeta')
  const close = enc('</x:xmpmeta>')
  let from = 0
  while (out.length < limit) {
    const i = indexOf(b, open, from)
    if (i < 0) break
    const j = indexOf(b, close, i)
    if (j < 0) break
    out.push(new TextDecoder().decode(b.subarray(i, j + close.length)))
    from = j + close.length
  }
  return out
}

/** The document-level packet: the one describing pages (xmpTPg), else the one naming a creator tool, else the first. */
export function documentXmp(packets: string[]): string | null {
  return packets.find((p) => /xmpTPg:/.test(p)) ?? packets.find((p) => /xmp:CreatorTool/.test(p)) ?? packets[0] ?? null
}

function enc(s: string): Uint8Array {
  return new TextEncoder().encode(s)
}

export function indexOf(hay: Uint8Array, needle: Uint8Array, from = 0): number {
  const n = needle.length
  const first = needle[0]
  for (let i = hay.indexOf(first, from); i >= 0 && i <= hay.length - n; i = hay.indexOf(first, i + 1)) {
    let k = 1
    while (k < n && hay[i + k] === needle[k]) k++
    if (k === n) return i
  }
  return -1
}

/** base64 to bytes (atob is available in pages, workers and Node). */
export function base64Bytes(b64: string): Uint8Array {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
