/** Altium schematic libraries (.SchLib): the library index in FileHeader, one storage per component with a
 *  `Data` stream of records (the component, then its graphics, pins, parameters and model links). Also the
 *  drawing of one symbol (a part in a display mode), shared with integrated libraries. */
import { unzlibSync } from '../../../vendor/zip.js'
import { isCfb, readCfb, type Cfb } from '../legacy/cfb.ts'
import { AltiumError, int, parseProps, readSchAscii, readSchStream, str, type Rec } from './records.ts'
import { componentInfo, drawComponent, finish, imageDataUrl, type HitItem, type SchComponent, type SchModel } from './sch.ts'
import { Box, Svg } from './svg.ts'

export interface LibSymbol {
  name: string
  description: string
  model: SchModel
  info: SchComponent
  /** Storage name in the file. */
  storage: string
}

export interface SchLibrary {
  header: Map<string, string>
  symbols: LibSymbol[]
  /** Components the index names whose storage could not be read. */
  missing: string[]
}

/** Storage name Altium uses for a component: at most 31 characters, `/` replaced. */
export const storageName = (name: string): string => name.replace(/\//g, '_').slice(0, 31)

export function readSchLib(bytes: Uint8Array, limit = 20000): SchLibrary {
  if (!isCfb(bytes)) {
    // ASCII libraries: records follow one another, each component starting with RECORD=1
    const text = new TextDecoder('windows-1252').decode(bytes)
    const { header, records } = readSchAscii(text)
    if (!header) throw new AltiumError('not-altium', 'not an Altium library')
    return { header, symbols: splitAscii(header, records), missing: [] }
  }
  let cfb: Cfb
  try {
    cfb = readCfb(bytes)
  } catch (e) {
    throw new AltiumError('damaged', (e as Error).message)
  }
  const fh = cfb.stream('FileHeader')
  if (!fh) throw new AltiumError('not-altium', 'no FileHeader stream')
  const head = readSchStream(fh)
  const header = head.header ?? new Map<string, string>()
  if (!/library/i.test(header.get('HEADER') ?? '') && !header.has('COMPCOUNT')) throw new AltiumError('not-altium', 'not a schematic library')
  const keys = new Map<string, string>()
  const sk = cfb.stream('SectionKeys')
  if (sk) {
    const r = readSchStream(sk, false)
    const p = r.records[0]?.props ?? parseProps(sk.subarray(4))
    const n = int(p, 'KEYCOUNT')
    for (let i = 0; i < n; i++) keys.set(str(p, `LIBREF${i}`), str(p, `SECTIONKEY${i}`))
  }
  const images = new Map<string, Uint8Array>()
  const storage = cfb.stream('Storage')
  if (storage) readImageStore(storage, images)
  const count = Math.min(int(header, 'COMPCOUNT'), limit)
  const names: { name: string; descr: string }[] = []
  for (let i = 0; i < count; i++) names.push({ name: str(header, `LIBREF${i}`), descr: str(header, `COMPDESCR${i}`) })
  // Libraries without an index (or with a short one): every storage that has a Data stream.
  if (!names.length && cfb.list)
    for (const n of cfb.list('')) if (cfb.open?.(`${n}/Data`)) names.push({ name: n, descr: '' })
  const symbols: LibSymbol[] = []
  const missing: string[] = []
  for (const { name, descr } of names) {
    const st = keys.get(name) ?? storageName(name)
    const data = cfb.open?.(`${st}/Data`) ?? null
    if (!data) {
      missing.push(name)
      continue
    }
    const { records } = readSchStream(data, false)
    if (!records.length || records[0].type !== 1) {
      missing.push(name)
      continue
    }
    const model = libraryModel(header, records, images)
    const info = componentInfo(model, records[0], true)
    symbols.push({ name: name || info.libRef, description: descr || info.description, model, info, storage: st })
  }
  if (!symbols.length && !missing.length) throw new AltiumError('empty', 'no components')
  return { header, symbols, missing }
}

function readImageStore(d: Uint8Array, out: Map<string, Uint8Array>): void {
  // same layout as a schematic's Storage stream
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let o = 0
  while (o + 4 <= d.length) {
    const word = dv.getUint32(o, true)
    const len = word & 0xffffff
    o += 4
    if (o + len > d.length) break
    const body = d.subarray(o, o + len)
    o += len
    if (word >>> 24 !== 1 || body[0] !== 0xd0) continue
    const n = body[1]
    const name = new TextDecoder('windows-1252').decode(body.subarray(2, 2 + n)).toLowerCase()
    const p = 2 + n
    if (p + 4 > body.length) continue
    const size = new DataView(body.buffer, body.byteOffset + p, 4).getUint32(0, true)
    try {
      const data = unzlibSync(body.subarray(p + 4, p + 4 + size))
      out.set(name, data)
      out.set(name.split(/[\\/]/).pop()!, data)
    } catch {
      // skipped
    }
  }
}

/** A model for one library component: records indexed from the component (0); records without an owner
 *  belong to it. */
export function libraryModel(header: Map<string, string>, records: Rec[], images = new Map<string, Uint8Array>()): SchModel {
  records.forEach((r, i) => (r.index = i))
  const model = finish(header, records, images, false, false, true)
  model.kids[0] = records.filter((r, i) => i > 0 && (!r.props.has('OWNERINDEX') || int(r, 'OWNERINDEX', -1) === 0))
  return model
}

function splitAscii(header: Map<string, string>, records: Rec[]): LibSymbol[] {
  const out: LibSymbol[] = []
  let cur: Rec[] = []
  const flush = () => {
    if (!cur.length || cur[0].type !== 1) return
    const model = libraryModel(header, cur)
    const info = componentInfo(model, cur[0], true)
    out.push({ name: info.libRef, description: info.description, model, info, storage: '' })
  }
  for (const r of records) {
    if (r.type === 1) {
      flush()
      cur = []
    }
    cur.push({ ...r, props: r.props })
  }
  flush()
  return out
}

export interface SymbolDrawing {
  svg: string
  bounds: Box
  hits: HitItem[]
}

/** Draws one part of a library symbol in a display mode, around its origin. */
export function drawSymbol(sym: LibSymbol, part: number, mode: number, tr: (ko: string, en: string) => string, paint: (c: string) => string): SymbolDrawing {
  const svg = new Svg(paint)
  const hits: HitItem[] = []
  const model = sym.model
  const urls = new Map<string, string | null>()
  const env = {
    model,
    svg,
    hits,
    tr,
    sheetParam: () => undefined,
    imageUrl: (n: string) => {
      const k = n.toLowerCase()
      if (!urls.has(k)) {
        const b = model.images.get(k) ?? model.images.get(k.split(/[\\/]/).pop()!)
        urls.set(k, b ? imageDataUrl(b) : null)
      }
      return urls.get(k)!
    },
    skipped: new Map<number, number>()
  }
  // origin cross
  svg.push(`<path d="M-3 0H3M0 -3V3" stroke="${paint('#a0a0a0')}" stroke-width="0.3" fill="none"/>`)
  svg.grow(-3, -3)
  svg.grow(3, 3)
  drawComponent(env, model, sym.info, model.kids[0] ?? [], part, mode, true)
  return { svg: svg.toString(), bounds: svg.box, hits }
}
