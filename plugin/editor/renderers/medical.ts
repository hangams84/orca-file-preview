/** Medical and research imaging: DICOM (.dcm, extension-less files and DICOMDIR through the panel), NIfTI-1/2
 *  (.nii, .nii.gz, the .hdr/.img pair), NRRD (.nrrd, detached .nhdr) and MetaImage (.mha, .mhd with .raw/.zraw).
 *  Every reader (renderers/medical/) produces one Volume; view.ts shows it in three orthogonal planes.
 *  Side files — a DICOM series' other slices, the data file of a .mhd/.nhdr/.hdr — come from the files the
 *  user hands over (📁 or drop, core/companions.ts); without them the header is shown with a hint. */
import { companionControls, companionFiles, type CompanionFile } from '../core/companions.ts'
import { formatBytes } from '../core/i18n.ts'
import { locateSelf, readRef } from '../core/refs.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { dicomDirTree, dicomMeta, dicomVolume, isDicomDir, recordFiles, seriesKey, type DirRecord } from './medical/dicom.ts'
import { readDicom, type DicomFile } from './medical/dicom-parse.ts'
import { pixelInfo, unsupportedReason } from './medical/dicom-pixels.ts'
import { MissingData } from './medical/nrrd.ts'
import { MedError, type MetaRow, type Volume } from './medical/volume.ts'

type Tr = PreviewContext['tr']

/** The series picked in the toolbar (kept across re-renders of the same frame), by SeriesInstanceUID. */
let chosenSeries: string | null = null
/** The DICOMDIR series being viewed (record index path), or null for the directory list. */
let dirSelection: { key: string; files: string[]; label: string } | null = null

/** Most bytes of a DICOM series read into memory. */
const SERIES_CAP = 1024 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { tr } = ctx
  await new Promise((r) => setTimeout(r, 0))
  try {
    const t = ctx.fileType
    if (t === 'dcm') return await renderDicom(ctx)
    if (t === 'nii' || t === 'nii.gz' || t === 'hdr') return await renderNifti(ctx)
    if (t === 'nrrd' || t === 'nhdr') return await renderNrrd(ctx)
    if (t === 'mha' || t === 'mhd') return await renderMeta(ctx)
    throw new PreviewError('med-type', tr(`지원하지 않는 의료 영상 형식: .${t}`, `Unsupported medical image format: .${t}`))
  } catch (e) {
    if (e instanceof MissingData) return showHeader(ctx, { format: e.format, meta: e.meta, missing: e.files })
    throw asPreviewError(e, tr)
  }
}

function asPreviewError(e: unknown, tr: Tr): unknown {
  if (e instanceof PreviewError || (e as Error)?.name === 'AbortError') return e
  if (e instanceof MedError) return new PreviewError(e.code, tr(e.ko, e.message))
  if (e instanceof RangeError) return new PreviewError('med-damaged', tr('파일이 손상되었거나 잘렸습니다.', 'The file is damaged or cut short.'))
  return e
}

const bytesOf = async (c: CompanionFile): Promise<Uint8Array> => new Uint8Array(await c.file.arrayBuffer())

/** Reads a side file named in a header, relative to the header's own place when the user's folder holds it. */
async function sideReader(ctx: PreviewContext, self: RegExp): Promise<(name: string) => Promise<Uint8Array | null>> {
  const at = companionFiles().length ? await locateSelf(ctx.bytes, self) : undefined
  return async (name) => (await readRef(name, at))?.bytes ?? null
}

/** Frames that already carry the 📁 control (a header view after a reader asked for it must not add a second). */
const withControls = new WeakSet<PreviewContext>()

function companions(ctx: PreviewContext, what: { ko: string; en: string }): void {
  if (withControls.has(ctx)) return
  withControls.add(ctx)
  const off = companionControls(ctx, () => ctx.rerender?.(), { what })
  ctx.signal.addEventListener('abort', off, { once: true })
}

// ---- NIfTI ----------------------------------------------------------------------------------------------------

async function renderNifti(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  const { isNifti, niftiVolume, parseNiftiHeader } = await import('./medical/nifti.ts')
  let vol: Volume
  if (ctx.fileType === 'hdr') {
    companions(ctx, { ko: '영상 데이터 파일(.img)', en: 'image data file (.img)' })
    const h = parseNiftiHeader(ctx.bytes, tr)
    if (h.single) {
      vol = niftiVolume(h, memorySource(ctx.bytes), Math.max(h.headerSize, h.voxOffset), tr)
    } else {
      // the .img of the same name next to the header; else the only .img given
      const self = companionFiles().length ? await locateSelf(ctx.bytes, /\.hdr$/i) : undefined
      const name = self ? `${self.split('/').pop()!.replace(/\.hdr$/i, '')}.img` : null
      const imgs = companionFiles().filter((c) => /\.img$/i.test(c.path))
      const img = name ? ((await readRef(name, self))?.bytes ?? null) : imgs.length === 1 ? await bytesOf(imgs[0]) : null
      if (!img) throw new MissingData([name ?? '*.img'], headerRows(h, tr), h.magic ? 'NIfTI-1 (.hdr/.img)' : 'ANALYZE 7.5')
      vol = niftiVolume(h, memorySource(img), Math.max(0, h.voxOffset), tr)
    }
  } else if (ctx.source && ctx.fileType === 'nii') {
    // the File Preview panel: read the header, then one frame at a time
    const src = ctx.source
    const head = await src.read(0, Math.min(src.size, 1 << 20))
    if (head[0] === 0x1f && head[1] === 0x8b) {
      if (src.size > 1024 * 1024 * 1024) throw new PreviewError('nifti-too-large', tr('gzip으로 압축된 1 GB 넘는 NIfTI는 열 수 없습니다.', 'A gzip-compressed NIfTI over 1 GB cannot be opened.'))
      const all = await src.read(0, src.size)
      vol = await niftiFromBytes(await gunzipNifti(all, tr), tr)
    } else {
      const h = parseNiftiHeader(head, tr)
      vol = niftiVolume(h, { size: src.size, read: (o, n) => src.read(o, n) }, Math.max(h.headerSize + 4, h.voxOffset), tr)
    }
  } else {
    let b = ctx.bytes
    if (ctx.fileType === 'nii.gz' || (b[0] === 0x1f && b[1] === 0x8b)) b = await gunzipNifti(b, tr)
    if (!isNifti(b)) throw new PreviewError('nifti-not-nifti', tr('NIfTI 파일이 아닙니다 (sizeof_hdr가 348/540이 아님).', 'Not a NIfTI file (sizeof_hdr is not 348 or 540).'))
    vol = await niftiFromBytes(b, tr)
  }
  return view(ctx, vol)
}

async function niftiFromBytes(b: Uint8Array, tr: Tr): Promise<Volume> {
  const { niftiVolume, parseNiftiHeader } = await import('./medical/nifti.ts')
  const h = parseNiftiHeader(b, tr)
  if (!h.single && h.magic) throw new MedError('nifti-pair', 'NIfTI 헤더(ni1)입니다: 영상은 같은 이름의 .img 파일에 있습니다.', 'This is a NIfTI pair header (ni1): the image is in the .img file of the same name.')
  return niftiVolume(h, memorySource(b), Math.max(h.headerSize + 4, h.voxOffset), tr)
}

async function gunzipNifti(b: Uint8Array, tr: Tr): Promise<Uint8Array> {
  const { unpack } = await import('./medical/unpack.ts')
  try {
    return await unpack(b, 'gzip')
  } catch {
    throw new PreviewError('nifti-gzip', tr('.nii.gz의 gzip 데이터가 손상되었거나 잘렸습니다.', 'The gzip data of the .nii.gz is damaged or cut short.'))
  }
}

const memorySource = (b: Uint8Array) => ({ size: b.byteLength, read: async (o: number, n: number) => b.subarray(o, Math.min(b.byteLength, o + n)) })

function headerRows(h: { dim: number[]; datatype: number; pixdim: number[]; magic: string }, tr: Tr): MetaRow[] {
  return [
    { tag: '', name: 'magic', vr: '', value: h.magic || tr('(ANALYZE 7.5)', '(ANALYZE 7.5)') },
    { tag: '', name: 'dim', vr: 'int', value: `[${h.dim.join(', ')}]` },
    { tag: '', name: 'datatype', vr: 'int', value: String(h.datatype) },
    { tag: '', name: 'pixdim', vr: 'float', value: `[${h.pixdim.map((x) => Number(x.toPrecision(6))).join(', ')}]` }
  ]
}

// ---- NRRD / MetaImage -----------------------------------------------------------------------------------------

async function renderNrrd(ctx: PreviewContext): Promise<() => void> {
  const { nrrdVolume, parseNrrdHeader } = await import('./medical/nrrd.ts')
  const h = parseNrrdHeader(ctx.bytes)
  if (h.dataFiles.length || ctx.fileType === 'nhdr') companions(ctx, { ko: '데이터 파일', en: 'data file' })
  const vol = await nrrdVolume(ctx.bytes, h, await sideReader(ctx, /\.(nhdr|nrrd)$/i), ctx.tr)
  return view(ctx, vol)
}

async function renderMeta(ctx: PreviewContext): Promise<() => void> {
  const { metaImageVolume, parseMetaHeader } = await import('./medical/metaimage.ts')
  const h = parseMetaHeader(ctx.bytes)
  if (!/^LOCAL$/i.test(h.fields.get('elementdatafile') ?? 'LOCAL') || ctx.fileType === 'mhd') companions(ctx, { ko: '데이터 파일(.raw/.zraw)', en: 'data file (.raw/.zraw)' })
  const vol = await metaImageVolume(ctx.bytes, h, await sideReader(ctx, /\.(mhd|mha)$/i), ctx.tr)
  return view(ctx, vol)
}

// ---- DICOM ----------------------------------------------------------------------------------------------------

async function renderDicom(ctx: PreviewContext): Promise<void | (() => void)> {
  const { tr, signal } = ctx
  let file: DicomFile
  if (ctx.source) {
    // not registered as ranged; kept for completeness
    file = await readDicom(await ctx.source.read(0, ctx.source.size))
  } else file = await readDicom(ctx.bytes)
  companions(ctx, { ko: 'DICOM 시리즈 폴더', en: 'DICOM series folder' })
  if (isDicomDir(file)) return renderDicomDir(ctx, file)
  const info = pixelInfo(file)
  const why = unsupportedReason(info, file.transferSyntax, tr)
  if (why && !(file.truncated && info.element)) {
    return showHeader(ctx, { format: dicomFormat(file), meta: dicomMeta(file), message: why })
  }
  // the rest of the series from the companion files
  const series = await scanSeries(ctx, file)
  if (signal.aborted) return
  let files = [file]
  let note = ''
  if (series.length) {
    const own = seriesKey(file).uid
    const pick = series.find((s) => s.uid === (chosenSeries ?? own)) ?? series.find((s) => s.uid === own)
    if (series.length > 1 || (pick && pick.files.length > 1)) addSeriesPicker(ctx, series, pick?.uid ?? own)
    if (pick && pick.files.length > 1) {
      files = await loadSeries(pick.files, tr, signal)
      if (pick.uid !== own) note = tr(`선택한 시리즈: ${pick.label}`, `Chosen series: ${pick.label}`)
    }
  }
  if (signal.aborted) return
  const vol = await dicomVolume(files, tr, signal)
  vol.meta = dicomMeta(files[0] === file ? file : files[0])
  if (file.truncated) vol.notes.push(tr('파일이 잘려 일부 태그를 읽지 못했을 수 있습니다.', 'The file is cut short: some tags may be missing.'))
  if (note) vol.notes.unshift(note)
  if (files.length === 1 && info.frames === 1 && !companionFiles().length) vol.notes.push(tr('시리즈 전체를 보려면 📁로 시리즈 폴더를 고르거나 파일들을 끌어다 놓으세요.', 'To see the whole series, pick its folder with 📁 or drop its files here.'))
  return view(ctx, vol, files.length > 1 ? tr(`${files.length}개 파일`, `${files.length} files`) : undefined)
}

function dicomFormat(f: DicomFile): string {
  const key = seriesKey(f)
  return ['DICOM', key.modality, f.transferSyntax].filter(Boolean).join(' · ')
}

interface SeriesEntry {
  uid: string
  label: string
  files: CompanionFile[]
}

/** DICOM files among the companions, grouped by SeriesInstanceUID (headers only). */
async function scanSeries(ctx: PreviewContext, self: DicomFile): Promise<SeriesEntry[]> {
  const list = companionFiles().filter((c) => {
    const name = c.path.split('/').pop() ?? ''
    if (/^dicomdir$/i.test(name)) return false
    return /\.(dcm|dicom|dic|ima)$/i.test(name) || !name.includes('.') || /^\d+(\.\d+)+$/.test(name)
  })
  if (!list.length) return []
  const groups = new Map<string, SeriesEntry>()
  const ownUid = seriesKey(self).uid
  for (const c of list.slice(0, 10000)) {
    if (ctx.signal.aborted) return []
    try {
      const head = new Uint8Array(await c.file.slice(0, Math.min(c.file.size, 256 * 1024)).arrayBuffer())
      const f = await readDicom(head, { headerOnly: true })
      const k = seriesKey(f)
      let g = groups.get(k.uid)
      if (!g) {
        const label = [k.modality, k.number ? `#${k.number}` : '', k.description].filter(Boolean).join(' · ') || k.uid
        g = { uid: k.uid, label, files: [] }
        groups.set(k.uid, g)
      }
      g.files.push(c)
    } catch {
      // not DICOM: skip
    }
  }
  const out = [...groups.values()]
  out.sort((a, b) => (a.uid === ownUid ? -1 : b.uid === ownUid ? 1 : a.label.localeCompare(b.label)))
  return out
}

async function loadSeries(list: CompanionFile[], tr: Tr, signal: AbortSignal): Promise<DicomFile[]> {
  const total = list.reduce((s, c) => s + c.file.size, 0)
  if (total > SERIES_CAP) throw new PreviewError('dicom-series-too-large', tr(`시리즈가 너무 큽니다 (${formatBytes(total)}, 최대 ${formatBytes(SERIES_CAP)}).`, `The series is too large (${formatBytes(total)}, at most ${formatBytes(SERIES_CAP)}).`))
  const out: DicomFile[] = []
  for (const c of list) {
    if (signal.aborted) break
    try {
      out.push(await readDicom(await bytesOf(c)))
    } catch {
      // a damaged member is left out
    }
  }
  if (!out.length) throw new PreviewError('dicom-series-empty', tr('시리즈의 파일을 읽을 수 없습니다.', 'The files of the series cannot be read.'))
  return out
}

function addSeriesPicker(ctx: PreviewContext, series: SeriesEntry[], current: string): void {
  const sel = ctx.toolbar.select(
    ctx.tr('시리즈', 'Series'),
    series.map((s) => ({ value: s.uid, label: `${s.label} (${s.files.length})` })),
    (v) => {
      chosenSeries = v
      ctx.rerender?.()
    }
  )
  sel.value = current
  sel.dataset.medSeries = '1'
}

// ---- DICOMDIR -------------------------------------------------------------------------------------------------

async function renderDicomDir(ctx: PreviewContext, file: DicomFile): Promise<void | (() => void)> {
  const { tr, signal } = ctx
  const tree = dicomDirTree(file)
  const self = companionFiles().length ? await locateSelf(ctx.bytes, /dicomdir$/i) : undefined
  if (dirSelection) {
    const sel = dirSelection
    const found: CompanionFile[] = []
    const missing: string[] = []
    for (const f of sel.files) {
      const r = await readRef(f, self)
      if (r) found.push({ path: r.path, file: new File([r.bytes as BlobPart], r.path) })
      else missing.push(f)
    }
    ctx.toolbar.button({
      label: tr('← DICOMDIR', '← DICOMDIR'),
      title: tr('디렉터리 목록으로 돌아가기', 'Back to the directory list'),
      onClick: () => {
        dirSelection = null
        ctx.rerender?.()
      }
    }).dataset.medBack = '1'
    if (found.length) {
      const files = await loadSeries(found, tr, signal)
      if (signal.aborted) return
      const info = pixelInfo(files[0])
      const why = unsupportedReason(info, files[0].transferSyntax, tr)
      if (why) return showHeader(ctx, { format: dicomFormat(files[0]), meta: dicomMeta(files[0]), message: why })
      const vol = await dicomVolume(files, tr, signal)
      vol.meta = dicomMeta(files[0])
      vol.notes.unshift(sel.label)
      if (missing.length) vol.notes.push(tr(`파일 ${missing.length}개를 찾지 못했습니다.`, `${missing.length} file(s) not found.`))
      return view(ctx, vol, tr(`${files.length}개 파일`, `${files.length} files`))
    }
    dirSelection = null
  }
  ctx.root.style.overflow = 'auto'
  const box = h('div', 'fp-scroll-pad')
  box.append(h('style', undefined, DIR_CSS))
  const has = companionFiles().length > 0
  const head = h('div', 'med-dir-head')
  head.append(h('b', undefined, 'DICOMDIR'), document.createTextNode(` · ${str0(file, 0x00041130) || tr('파일 세트', 'File set')} · ${tr(`레코드 ${countRecords(tree)}개`, `${countRecords(tree)} records`)}`))
  box.append(head)
  if (!has) box.append(h('div', 'med-dir-hint', tr('영상을 보려면 📁로 DICOMDIR가 있는 폴더(매체 전체)를 고르세요. 그러면 시리즈를 눌러 열 수 있습니다.', 'To view images, pick the folder holding the DICOMDIR (the whole medium) with 📁; then click a series to open it.')))
  const ul = h('ul', 'med-dir')
  const add = (r: DirRecord, parent: HTMLElement, path: string) => {
    const li = h('li')
    li.dataset.type = r.type
    const files = recordFiles(r)
    const label = `${r.type}${r.label ? ` · ${r.label}` : ''}${r.type !== 'IMAGE' && files.length ? tr(` (영상 ${files.length})`, ` (${files.length} images)`) : ''}`
    if ((r.type === 'SERIES' || r.type === 'IMAGE') && files.length && has) {
      const b = h('button', undefined, label)
      b.type = 'button'
      b.dataset.medDirOpen = path
      b.addEventListener('click', () => {
        dirSelection = { key: path, files, label: r.label }
        ctx.rerender?.()
      })
      li.append(b)
    } else li.append(h('span', undefined, label))
    if (r.type === 'IMAGE' && r.file) li.append(h('span', 'med-dir-file', ` ${r.file}`))
    parent.append(li)
    if (r.children.length) {
      const sub = h('ul')
      r.children.slice(0, 5000).forEach((c, i) => add(c, sub, `${path}.${i}`))
      li.append(sub)
    }
  }
  tree.forEach((r, i) => add(r, ul, String(i)))
  box.append(ul)
  // the tags of the DICOMDIR itself
  const { tagTable } = await import('./medical/view.ts')
  const det = h('details')
  det.append(h('summary', undefined, tr('DICOMDIR 태그', 'DICOMDIR tags')), tagTable(dicomMeta(file), tr, '', () => {}))
  box.append(det)
  ctx.root.replaceChildren(box)
  ctx.toolbar.info(`DICOMDIR · ${formatBytes(ctx.bytes.byteLength)}`)
}

const str0 = (f: DicomFile, tag: number): string => {
  const el = f.ds.elements.get(tag >>> 0)
  return el ? new TextDecoder('latin1').decode(f.ds.buf.subarray(el.offset, el.offset + el.length)).trim() : ''
}
const countRecords = (t: DirRecord[]): number => t.reduce((s, r) => s + 1 + countRecords(r.children), 0)

const DIR_CSS = `
.med-dir, .med-dir ul { list-style: none; margin: 0; padding-left: 18px; }
.med-dir { padding-left: 0; }
.med-dir li { margin: 2px 0; }
.med-dir li[data-type="PATIENT"] > span, .med-dir li[data-type="PATIENT"] > button { font-weight: 600; }
.med-dir button { font: inherit; text-align: left; cursor: pointer; padding: 2px 8px; border-radius: var(--orca-radius, 6px);
  border: 1px solid var(--orca-border, #ccc); background: var(--orca-secondary, #eee); color: var(--orca-secondary-foreground, inherit); }
.med-dir button:hover { background: var(--orca-accent, #e4e4e4); }
.med-dir-file { color: var(--orca-muted-foreground, #888); font-family: ui-monospace, Consolas, monospace; font-size: 11px; }
.med-dir-head { margin-bottom: 8px; }
.med-dir-hint { margin: 6px 0 10px; padding: 6px 10px; border-radius: 6px; background: var(--orca-muted, #f4f4f5); }
.med-header-msg { margin: 0 0 10px; padding: 8px 12px; border-radius: 6px; background: var(--orca-muted, #f4f4f5); }
.med-header-msg b { display: block; margin-bottom: 2px; }
.med-tags { border-collapse: collapse; width: 100%; font-size: 12px; }
.med-tags td, .med-tags th { border-bottom: 1px solid var(--orca-border, #ddd); padding: 2px 6px; text-align: left; vertical-align: top; word-break: break-word; }
.med-tags td { font-family: ui-monospace, Consolas, monospace; font-size: 11px; }
.fp-scroll-pad input[type=search] { width: 100%; max-width: 480px; box-sizing: border-box; font: inherit; padding: 4px 6px; margin: 6px 0; border-radius: 4px;
  border: 1px solid var(--orca-input, #ccc); background: var(--orca-background, #fff); color: inherit; }
`

// ---- shared ---------------------------------------------------------------------------------------------------

async function view(ctx: PreviewContext, vol: Volume, extra?: string): Promise<() => void> {
  const { showVolume } = await import('./medical/view.ts')
  const dims = `${vol.dims.join('×')}${vol.frames > 1 ? `×${vol.frames}` : ''}`
  const size = ctx.source ? ctx.source.size : ctx.bytes.byteLength
  const summary = [vol.format, dims, extra, formatBytes(size)].filter(Boolean).join(' · ')
  return showVolume(ctx, vol, { summary })
}

/** The header without an image: a missing data file or an unsupported codec. */
async function showHeader(ctx: PreviewContext, o: { format: string; meta: MetaRow[]; missing?: string[]; message?: string }): Promise<() => void> {
  const { tr } = ctx
  const { tagTable } = await import('./medical/view.ts')
  ctx.root.style.overflow = 'auto'
  const box = h('div', 'fp-scroll-pad')
  box.append(h('style', undefined, DIR_CSS))
  const msg = h('div', 'med-header-msg')
  msg.dataset.medHeaderOnly = '1'
  if (o.missing) {
    companions(ctx, { ko: '데이터 파일', en: 'data file' })
    msg.append(
      h('b', undefined, tr('데이터 파일이 없습니다', 'The data file is missing')),
      document.createTextNode(
        tr(
          `헤더가 가리키는 ${o.missing.slice(0, 3).join(', ')}${o.missing.length > 3 ? ' …' : ''} 파일을 찾지 못했습니다. 📁로 그 파일이 있는 폴더를 고르거나 파일을 끌어다 놓으면 영상을 표시합니다. 지금은 헤더만 보여 줍니다.`,
          `The header refers to ${o.missing.slice(0, 3).join(', ')}${o.missing.length > 3 ? ' …' : ''}, which was not supplied. Pick the folder holding it with 📁 or drop the file here to see the image. Showing the header only.`
        )
      )
    )
    msg.dataset.medMissing = o.missing.join('|')
  } else msg.append(h('b', undefined, tr('영상을 표시할 수 없습니다', 'The image cannot be shown')), document.createTextNode(o.message ?? ''))
  box.append(msg, h('div', 'med-dir-head', o.format), tagTable(o.meta, tr, '', () => {}))
  ctx.root.replaceChildren(box)
  ctx.toolbar.info(`${o.format} · ${formatBytes(ctx.source ? ctx.source.size : ctx.bytes.byteLength)}`)
  return () => {}
}
