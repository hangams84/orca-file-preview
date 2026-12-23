/** G-code for 3D printers (.gcode .g .gco, Prusa binary .bgcode, sliced plates in .gcode.3mf) and CNC
 *  programs (.nc .ngc .tap .cnc, Sinumerik .mpf/.spf, .mpt): one interpreter with dialect detection
 *  (gcode/machine.ts) and a toolpath viewer (gcode/view.ts). A `.nc` file that arrives as bytes may be
 *  NetCDF (scientific data, CDF/HDF5 signature): its header is shown instead. Large files opened in the File
 *  Preview panel are read by range in chunks (merged segments, head and tail of the listing kept). */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, showLoading } from '../core/ui.ts'
import { parseRangedText, parseStream, parseText, type Parsed } from './gcode/load.ts'
import { mountView, type ViewData } from './gcode/view.ts'
import type { Thumb } from './gcode/meta.ts'

/** Whole-file reads in the panel up to this size; larger files stream with merged segments. */
const FULL_LIMIT = 64 << 20

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  const type = ctx.fileType
  const size = ctx.source ? ctx.source.size : ctx.bytes.byteLength
  if (type === 'gcode.3mf') return renderSliced(ctx)
  const head = ctx.source ? await ctx.source.read(0, Math.min(ctx.source.size, 4096)) : ctx.bytes.subarray(0, 4096)
  const { isBgcode } = await import('./gcode/bgcode.ts')
  if (isBgcode(head)) return renderBgcode(ctx)
  // NetCDF (and other binary data) under a CNC suffix
  const { netcdfKind } = await import('./gcode/netcdf.ts')
  const nc = netcdfKind(head)
  if (nc) return renderNetcdf(ctx, nc)
  if (looksBinary(head)) {
    // a zip (a 3MF project saved under another suffix) or unknown binary data
    if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4 && !ctx.source) return (await import('./print3mf.ts')).render({ ...ctx, fileType: '3mf' })
    throw new PreviewError(
      'gcode-binary',
      tr(
        `이 .${type} 파일은 텍스트 G 코드가 아닌 바이너리 데이터입니다 (NetCDF·HDF5·3MF도 아님).`,
        `This .${type} file is binary data, not text G-code (and not NetCDF, HDF5 or 3MF).`
      )
    )
  }
  const progress = progressReporter(ctx, tr('G 코드를 읽는 중…', 'Reading G-code…'))
  let parsed: Parsed
  if (ctx.source && size > FULL_LIMIT) {
    parsed = await parseRangedText(ctx.source, type, tr, { signal: ctx.signal, onProgress: progress })
  } else {
    const bytes = ctx.source ? await ctx.source.read(0, size) : ctx.bytes
    const text = new TextDecoder().decode(bytes)
    parsed = await parseText(text, type, tr, { signal: ctx.signal, onProgress: progress })
  }
  return show(ctx, parsed, size)
}

function show(ctx: PreviewContext, parsed: Parsed, size: number, extra: Partial<ViewData> = {}): () => void {
  const { tr } = ctx
  if (ctx.signal.aborted) return () => {}
  if (parsed.path.count === 0) {
    const reasons = parsed.path.warnings.slice(0, 4).map((w) => tr(w.ko, w.text))
    throw new PreviewError(
      'gcode-empty',
      tr('이 파일에는 그릴 이동이 없습니다. G 코드가 아니거나 잘렸거나 손상된 파일입니다.', 'This file contains no moves to draw. It is not G-code, or it is cut off or damaged.') + (reasons.length ? ` (${reasons.join(' · ')})` : '')
    )
  }
  const notes: string[] = []
  if (parsed.path.decimated) notes.push(tr('큰 파일: 범위를 나눠 읽고 이어지는 짧은 선분을 합쳐 그렸습니다. 코드 목록은 처음과 끝 부분만 보여 줍니다.', 'Large file: read in chunks, with short continuing segments merged. The code listing keeps its start and end.'))
  if (!ctx.source && size >= 49 * 1024 * 1024) notes.push(tr('Orca는 편집기에 최대 50 MB만 넘겨 줍니다. 파일 전체는 File Preview 패널에서 여세요.', 'Orca hands editors at most 50 MB: open the whole file in the File Preview panel.'))
  return mountView(ctx, {
    path: parsed.path,
    meta: parsed.meta,
    listing: parsed.listing,
    label: parsed.label,
    bytes: size,
    programName: parsed.programName,
    messages: parsed.messages,
    parseMs: parsed.parseMs,
    ...extra,
    notes: [...notes, ...(extra.notes ?? [])]
  })
}

function looksBinary(b: Uint8Array): boolean {
  let bad = 0
  const n = Math.min(b.length, 4096)
  for (let i = 0; i < n; i++) {
    const c = b[i]
    if (c === 0) return true
    if (c < 9 || (c > 13 && c < 32)) bad++
  }
  return n > 0 && bad / n > 0.05
}

/** Updates the spinner text with a percentage. */
function progressReporter(ctx: PreviewContext, label: string): (f: number) => void {
  showLoading(ctx.root, label)
  return (f) => {
    const line = ctx.root.querySelector('.fp-state[role="status"] > div:last-child')
    if (line) line.textContent = `${label} ${Math.round(f * 100)}%`
  }
}

// ------------------------------------------------------------------------------------------------ binary G-code

async function renderBgcode(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  const { readBgcode, streamBgcode } = await import('./gcode/bgcode.ts')
  const size = ctx.source ? ctx.source.size : ctx.bytes.byteLength
  const progress = progressReporter(ctx, tr('바이너리 G 코드를 푸는 중…', 'Decoding binary G-code…'))
  const metaText = (info: { file: [string, string][]; printer: [string, string][]; print: [string, string][]; slicer: [string, string][] }) =>
    [...info.file, ...info.printer, ...info.print, ...info.slicer].map(([k, v]) => `; ${k} = ${v}`).join('\n') + '\n'
  const thumbs = (list: { format: 'png' | 'jpg' | 'qoi'; width: number; height: number; data: Uint8Array }[]): Thumb[] => list.map((t) => ({ ...t }))
  let parsed: Parsed
  let info
  try {
    if (ctx.source && size > FULL_LIMIT) {
      // stream block by block; the metadata blocks come first
      const src = ctx.source
      let headText = ''
      const gathered: string[] = []
      let infoOut: Awaited<ReturnType<typeof streamBgcode>> | null = null
      parsed = await parseStream(
        size,
        '',
        '',
        'bgcode',
        async (onText) => {
          infoOut = await streamBgcode(
            (o, l) => src.read(o, l),
            size,
            async (text) => {
              if (headText.length < 1 << 20) {
                headText += text.slice(0, (1 << 20) - headText.length)
                gathered.push(text.slice(0, 1 << 16))
              }
              await onText(text)
            },
            ctx.signal
          )
        },
        tr,
        { signal: ctx.signal, onProgress: progress }
      )
      info = infoOut as unknown as Awaited<ReturnType<typeof streamBgcode>>
      const { readMeta } = await import('./gcode/meta.ts')
      parsed.meta = readMeta(metaText(info) + headText, '')
      parsed.meta.thumbnails = thumbs(info.thumbnails)
    } else {
      const bytes = ctx.source ? await ctx.source.read(0, size) : ctx.bytes
      const res = readBgcode(bytes)
      info = res
      parsed = await parseText(res.gcode, 'bgcode', tr, { signal: ctx.signal, onProgress: progress, metaPrefix: metaText(res) })
      if (res.thumbnails.length) parsed.meta.thumbnails = thumbs(res.thumbnails)
      if (res.truncated) parsed.path.warnings.unshift({ line: 0, text: 'The binary G-code was cut short: only the first part is drawn.', ko: '바이너리 G 코드가 잘려 앞부분만 그렸습니다.', count: 1 })
    }
  } catch (e) {
    if (e instanceof PreviewError || (e as Error)?.name === 'AbortError') throw e
    throw new PreviewError('bgcode', tr('바이너리 G 코드(.bgcode)를 읽을 수 없습니다. 파일이 손상되었거나 지원하지 않는 변형입니다.', 'Cannot read this binary G-code (.bgcode) file. It is damaged or uses an unsupported variant.') + ` (${(e as Error)?.message ?? e})`)
  }
  for (const w of info.warnings) parsed.path.warnings.unshift({ line: 0, text: w, ko: w, count: 1 })
  if (info.badChecksums) parsed.path.warnings.unshift({ line: 0, text: `${info.badChecksums} block(s) fail their CRC32 checksum.`, ko: `블록 ${info.badChecksums}개의 CRC32 검사합이 맞지 않습니다.`, count: 1 })
  parsed.label = tr(`바이너리 G 코드 v${info.version} (${parsed.label})`, `Binary G-code v${info.version} (${parsed.label})`)
  const blocks = new Map<string, number>()
  for (const b of info.blocks) blocks.set(`${b.type}${b.compression !== 'none' ? ` · ${b.compression}` : ''}${b.encoding && b.encoding !== 'none' ? ` · ${b.encoding}` : ''}`, (blocks.get(`${b.type}${b.compression !== 'none' ? ` · ${b.compression}` : ''}${b.encoding && b.encoding !== 'none' ? ` · ${b.encoding}` : ''}`) ?? 0) + 1)
  const extra: [string, string][] = [
    [tr('블록', 'Blocks'), [...blocks].map(([k, v]) => `${k} ×${v}`).join(', ')],
    [tr('검사합', 'Checksum'), info.checksum === 'crc32' ? `CRC32${info.badChecksums ? tr(` (불일치 ${info.badChecksums})`, ` (${info.badChecksums} bad)`) : ' ✓'}` : tr('없음', 'none')]
  ]
  return show(ctx, parsed, size, { extra })
}

// ------------------------------------------------------------------------------------------------ NetCDF

async function renderNetcdf(ctx: PreviewContext, kind: string): Promise<() => void> {
  const { tr } = ctx
  const size = ctx.source ? ctx.source.size : ctx.bytes.byteLength
  if (kind === 'netcdf4-hdf5') {
    // netCDF-4 is HDF5: the HDF5 reader of the data views shows its groups and arrays
    try {
      return await (await import('./aimodel.ts')).render({ ...ctx, fileType: 'h5' })
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e
      throw new PreviewError('netcdf4', tr('netCDF-4(HDF5) 과학 데이터 파일입니다. G 코드가 아니며, 이 파일의 HDF5 구조를 읽지 못했습니다.', 'This is a netCDF-4 (HDF5) scientific data file, not G-code, and its HDF5 structure could not be read.'))
    }
  }
  const { readNetcdfHeader, readNetcdfValues } = await import('./gcode/netcdf.ts')
  const bytes = ctx.source ? await ctx.source.read(0, Math.min(size, 256 << 20)) : ctx.bytes
  let hdr
  try {
    hdr = readNetcdfHeader(bytes)
  } catch (e) {
    throw new PreviewError('netcdf', tr('NetCDF 파일의 머리말이 손상되었습니다.', 'The NetCDF header is damaged.') + ` (${(e as Error)?.message ?? e})`)
  }
  const root = ctx.root
  root.replaceChildren()
  const box = h('div', 'fp-scroll-pad nc-view')
  box.append(
    h(
      'style',
      undefined,
      `.nc-view table { border-collapse: collapse; margin: 4px 0 14px; font-size: 12px; } .nc-view td, .nc-view th { border-bottom: 1px solid var(--orca-border, #ddd); padding: 2px 8px; text-align: left; vertical-align: top; }
       .nc-view th { color: var(--orca-muted-foreground, #666); font-weight: 600; } .nc-view h2 { font-size: 15px; margin: 4px 0 8px; } .nc-view h3 { font-size: 13px; margin: 10px 0 4px; }
       .nc-view canvas { image-rendering: pixelated; border: 1px solid var(--orca-border, #ddd); max-width: 100%; } .nc-view .nc-note { color: var(--orca-muted-foreground, #666); font-size: 12px; }`
    )
  )
  const kindName: Record<string, string> = { classic: 'NetCDF classic (CDF-1)', '64bit-offset': 'NetCDF 64-bit offset (CDF-2)', cdf5: 'NetCDF CDF-5 (64-bit data)' }
  box.append(h('h2', undefined, `${kindName[kind] ?? 'NetCDF'} · ${tr('과학 데이터 (G 코드 아님)', 'scientific data (not G-code)')}`))
  box.append(h('div', 'nc-note', tr('.nc 확장자는 CNC 프로그램과 NetCDF가 함께 씁니다. 이 파일은 NetCDF 바이너리라 머리말(차원·변수·속성)을 보여 줍니다.', 'The .nc suffix is shared by CNC programs and NetCDF. This file is NetCDF binary data, so its header (dimensions, variables, attributes) is shown.')))
  const tbl = (head: string[], rows: string[][]) => {
    const t = h('table')
    const tr0 = h('tr')
    for (const c of head) tr0.append(h('th', undefined, c))
    t.append(tr0)
    for (const r of rows) {
      const row = h('tr')
      for (const c of r) row.append(h('td', undefined, c))
      t.append(row)
    }
    return t
  }
  box.append(h('h3', undefined, tr(`차원 ${hdr.dims.length}`, `${hdr.dims.length} dimensions`)))
  box.append(tbl([tr('이름', 'Name'), tr('길이', 'Length')], hdr.dims.map((d) => [d.name, `${d.length.toLocaleString()}${d.unlimited ? tr(' (무제한, 레코드)', ' (unlimited, records)') : ''}`])))
  box.append(h('h3', undefined, tr(`변수 ${hdr.vars.length}`, `${hdr.vars.length} variables`)))
  box.append(
    tbl(
      [tr('이름', 'Name'), tr('형', 'Type'), tr('차원', 'Dimensions'), tr('속성', 'Attributes'), tr('처음 값', 'First values')],
      hdr.vars.map((v) => {
        let first = ''
        try {
          const vals = readNetcdfValues(bytes, hdr, v, 6)
          first = vals.map((x) => (Number.isInteger(x) ? String(x) : x.toPrecision(5))).join(', ') + (vals.length >= 6 ? ' …' : '')
        } catch {
          first = ''
        }
        return [v.name, v.type, `${v.dims.join(' × ') || tr('스칼라', 'scalar')} (${v.shape.join('×') || '1'})`, v.attrs.map((a) => `${a.name} = ${a.value}`).join('\n'), first]
      })
    )
  )
  box.append(h('h3', undefined, tr(`전역 속성 ${hdr.attrs.length}`, `${hdr.attrs.length} global attributes`)))
  box.append(tbl([tr('이름', 'Name'), tr('형', 'Type'), tr('값', 'Value')], hdr.attrs.map((a) => [a.name, a.type, a.value])))
  // quick look: the first 2-D slice of the first numeric variable with two or more dimensions
  const grid = hdr.vars.find((v) => v.shape.length >= 2 && v.type !== 'char' && v.shape[v.shape.length - 1] > 1 && v.shape[v.shape.length - 2] > 1)
  if (grid) {
    const w = grid.shape[grid.shape.length - 1]
    const hh = grid.shape[grid.shape.length - 2]
    if (w * hh <= 4_000_000) {
      try {
        const vals = readNetcdfValues(bytes, hdr, grid, w * hh)
        if (vals.length === w * hh) {
          const fill = Number(grid.attrs.find((a) => a.name === '_FillValue' || a.name === 'missing_value')?.value)
          let lo = Infinity
          let hi = -Infinity
          for (const x of vals) if (Number.isFinite(x) && x !== fill) (lo = Math.min(lo, x)), (hi = Math.max(hi, x))
          const c = h('canvas')
          c.width = w
          c.height = hh
          const g = c.getContext('2d')
          if (g && hi >= lo) {
            const img = g.createImageData(w, hh)
            for (let y = 0; y < hh; y++)
              for (let x = 0; x < w; x++) {
                const v = vals[y * w + x]
                const o = ((hh - 1 - y) * w + x) * 4
                if (!Number.isFinite(v) || v === fill) {
                  img.data[o + 3] = 0
                  continue
                }
                const t = hi > lo ? (v - lo) / (hi - lo) : 0.5
                img.data[o] = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 3))))
                img.data[o + 1] = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 2))))
                img.data[o + 2] = Math.round(255 * Math.min(1, Math.max(0, 1.5 - Math.abs(4 * t - 1))))
                img.data[o + 3] = 255
              }
            g.putImageData(img, 0, 0)
            c.style.width = `${Math.min(640, Math.max(w, 240))}px`
            box.append(h('h3', undefined, tr(`미리보기: ${grid.name} (첫 2차원 단면, ${lo.toPrecision(4)} – ${hi.toPrecision(4)})`, `Quick look: ${grid.name} (first 2-D slice, ${lo.toPrecision(4)} – ${hi.toPrecision(4)})`)), c)
          }
        }
      } catch {
        // no quick look
      }
    }
  }
  root.append(box)
  ctx.toolbar.info(`${kindName[kind] ?? 'NetCDF'} · ${tr(`변수 ${hdr.vars.length}`, `${hdr.vars.length} variables`)} · ${formatBytes(size)}`)
  return () => {}
}

// ------------------------------------------------------------------------------------------------ sliced plates (.gcode.3mf)

const pickedPlate = new Map<string, string>()

/** A sliced 3MF: one G-code per plate (Metadata/plate_N.gcode), its thumbnails and slice info. */
export async function renderSliced(ctx: PreviewContext, files?: Record<string, Uint8Array>): Promise<() => void> {
  const { tr } = ctx
  const size = ctx.source ? ctx.source.size : ctx.bytes.byteLength
  if (!files) {
    const { unzipSync } = await import('../../vendor/zip.js')
    const bytes = ctx.source ? await ctx.source.read(0, size) : ctx.bytes
    try {
      files = unzipSync(bytes, { filter: (f) => !/\.(stl|step|stp)$/i.test(f.name) })
    } catch {
      throw new PreviewError('3mf-zip', tr('3MF(ZIP) 압축이 손상되었거나 잘렸습니다.', 'The 3MF (zip) archive is damaged or cut off.'))
    }
  }
  const plates = Object.keys(files)
    .map((k) => /^\/?Metadata\/plate_(\d+)\.gcode$/i.exec(k))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ n: Number(m[1]), path: m[0] }))
    .sort((a, b) => a.n - b.n)
  if (!plates.length) return (await import('./print3mf.ts')).render({ ...ctx, fileType: '3mf' }, files)
  const key = `${size}:${plates.map((p) => p.n).join(',')}`
  const chosen = plates.find((p) => String(p.n) === pickedPlate.get(key)) ?? plates[0]
  if (plates.length > 1) {
    const sel = ctx.toolbar.select(
      tr('플레이트', 'Plate'),
      plates.map((p) => ({ value: String(p.n), label: tr(`플레이트 ${p.n}`, `Plate ${p.n}`) })),
      (v) => {
        pickedPlate.set(key, v)
        ctx.rerender?.()
      }
    )
    sel.value = String(chosen.n)
    sel.classList.add('gc-plate')
    ctx.toolbar.separator()
  }
  const { strFromU8 } = await import('../../vendor/zip.js')
  const slice = files['Metadata/slice_info.config'] ? parseSliceInfo(strFromU8(files['Metadata/slice_info.config'])) : []
  const info = slice.find((p) => p.index === chosen.n)
  const toolColors: string[] = []
  for (const f of info?.filaments ?? []) toolColors[f.id - 1] = f.color
  const progress = progressReporter(ctx, tr(`플레이트 ${chosen.n} G 코드를 읽는 중…`, `Reading the G-code of plate ${chosen.n}…`))
  const text = strFromU8(files[chosen.path])
  const parsed = await parseText(text, 'gcode.3mf', tr, { signal: ctx.signal, onProgress: progress, toolColors })
  parsed.label = tr(`슬라이스된 3MF · 플레이트 ${chosen.n}/${plates.length} · ${parsed.label}`, `Sliced 3MF · plate ${chosen.n}/${plates.length} · ${parsed.label}`)
  const extra: [string, string][] = []
  if (info) {
    if (info.prediction) extra.push([tr('예상 시간 (슬라이스 정보)', 'Predicted time (slice info)'), formatSec(info.prediction)])
    if (info.weight) extra.push([tr('무게 (슬라이스 정보)', 'Weight (slice info)'), `${info.weight} g`])
    for (const f of info.filaments) extra.push([tr(`필라멘트 ${f.id}`, `Filament ${f.id}`), `${f.type} ${f.color} · ${f.usedM} m · ${f.usedG} g`])
    if (info.objects.length) extra.push([tr('객체', 'Objects'), info.objects.join(', ')])
    for (const [k, v] of info.meta) extra.push([k, v])
  }
  const pictures: { title: string; url: string }[] = []
  for (const name of [`Metadata/plate_${chosen.n}.png`, `Metadata/top_${chosen.n}.png`, `Metadata/plate_no_light_${chosen.n}.png`]) {
    const b = files[name]
    if (!b) continue
    const url = URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/png' }))
    ctx.signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true })
    pictures.push({ title: name.replace(/^Metadata\//, ''), url })
  }
  if (info?.meta.some(([k, v]) => /outside/i.test(k) && v === 'true')) parsed.path.warnings.unshift({ line: 0, text: 'The slicer marked objects of this plate as outside the printable area.', ko: '슬라이서가 이 플레이트의 객체를 출력 영역 밖으로 표시했습니다.', count: 1 })
  return show(ctx, parsed, files[chosen.path].byteLength, { extra, pictures })
}

function formatSec(s: number): string {
  const h_ = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h_ ? `${h_} h ${m} m` : `${m} m ${Math.round(s % 60)} s`
}

interface SliceInfo {
  index: number
  prediction: number
  weight: string
  filaments: { id: number; type: string; color: string; usedM: string; usedG: string }[]
  objects: string[]
  meta: [string, string][]
}

/** Metadata/slice_info.config: per plate the predicted time, weight, filaments and objects. */
export function parseSliceInfo(xml: string): SliceInfo[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) return []
  const out: SliceInfo[] = []
  for (const plate of Array.from(doc.getElementsByTagName('plate'))) {
    const meta: [string, string][] = []
    let index = 0
    let prediction = 0
    let weight = ''
    for (const m of Array.from(plate.children).filter((c) => c.tagName === 'metadata')) {
      const k = m.getAttribute('key') ?? ''
      const v = m.getAttribute('value') ?? ''
      if (k === 'index') index = Number(v)
      else if (k === 'prediction') prediction = Number(v)
      else if (k === 'weight') weight = v
      else if (meta.length < 20) meta.push([k, v])
    }
    const filaments = Array.from(plate.getElementsByTagName('filament')).map((f) => ({
      id: Number(f.getAttribute('id') ?? 0),
      type: f.getAttribute('type') ?? '',
      color: f.getAttribute('color') ?? '',
      usedM: f.getAttribute('used_m') ?? '',
      usedG: f.getAttribute('used_g') ?? ''
    }))
    const objects = Array.from(plate.getElementsByTagName('object'))
      .map((o) => o.getAttribute('name') ?? '')
      .filter(Boolean)
    out.push({ index, prediction, weight, filaments, objects, meta })
  }
  return out
}
