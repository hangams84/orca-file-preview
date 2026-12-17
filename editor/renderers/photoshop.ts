/** Photoshop documents (.psd, and .psb, the large document format): the stored composite image in the
 *  shared image viewer (fit, zoom, pan, backdrop), a layers panel (groups, visibility toggles that
 *  recomposite, thumbnails, kind, blend mode, opacity, text), and document information. Without a usable
 *  composite ("Maximize Compatibility" off) the visible layers are composited here (see adobe/psd-layers.ts).
 *  ag-psd (MIT, vendor/agpsd.js) parses the file in a worker. Colours are converted to sRGB approximately
 *  (no ICC colour management): CMYK naively, Lab through D50 → sRGB, 32-bit linear light through the sRGB curve. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { bindZoomGestures, h } from '../core/ui.ts'
import type { Psd } from '../../vendor/agpsd.js'
import { iccDescription, MODE_NAMES, PsdFormatError, ppi, readPsdHeader, withDecodeMode, type PsdHeader } from './adobe/psd-header.ts'
import { allLayers, approximatedModes, buildLayers, compositeLayers, type LayerKind, type LayerNode } from './adobe/psd-layers.ts'
import { isUniform, toRgba8, workingFactor, type Rgba8 } from './adobe/psd-pixels.ts'
import { PsdParseError, readPsdOffThread } from './adobe/psd-read.ts'
import { createFrame, gridTable, kvTable, noteBar } from './adobe/ui.ts'
import { readXmp } from './adobe/xmp.ts'
import { bindZoomKeys } from './media/keys.ts'
import { createImageView } from './media/image-view.ts'
import { adoptStyle } from './media/styles.ts'

type Tr = PreviewContext['tr']

/** Documents larger than this are refused (decoding needs several bytes per pixel and channel). */
export const MAX_PIXELS = 400_000_000
/** Layer pixels are decoded only up to this document size; larger documents show the composite only. */
const LAYER_PIXELS = 100_000_000
/** Working (display and recomposite) resolution budget; larger documents are box-downscaled. */
const WORK_PIXELS = 12_000_000
/** ag-psd's decode memory limit. */
const MEMORY_LIMIT = 1_600_000_000

const CSS = `
.psd-list { list-style: none; margin: 0; padding: 0; }
.psd-row { display: flex; align-items: center; gap: 6px; padding: 3px 8px 3px 0; min-height: 40px; border-bottom: 1px solid color-mix(in srgb, var(--orca-border, #ddd) 60%, transparent); }
.psd-row.hidden-layer .psd-meta, .psd-row.hidden-layer .psd-thumb { opacity: .45; }
.psd-row .psd-eye { flex: none; width: 26px; height: 26px; padding: 0; border: 1px solid transparent; border-radius: 4px; background: none; color: inherit; cursor: pointer; font-size: 14px; line-height: 1; }
.psd-row .psd-eye:hover { background: var(--orca-accent, #e4e4e4); }
.psd-row .psd-eye:focus-visible, .psd-row .psd-caret:focus-visible { outline: 2px solid var(--orca-ring, #48f); outline-offset: -1px; }
.psd-row .psd-eye[aria-pressed="false"] { opacity: .28; filter: grayscale(1); }
.psd-row .psd-caret { flex: none; width: 18px; height: 22px; padding: 0; border: none; background: none; color: var(--orca-muted-foreground, #777); cursor: pointer; }
.psd-row .psd-caret.none { visibility: hidden; cursor: default; }
.psd-thumb { flex: none; border: 1px solid var(--orca-border, #ccc); border-radius: 2px;
  background: repeating-conic-gradient(#cfcfcf 0 25%, #f5f5f5 0 50%) 0 0 / 8px 8px; display: grid; place-items: center; font-size: 15px; color: #555; box-sizing: border-box; }
.psd-meta { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.psd-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.psd-sub { color: var(--orca-muted-foreground, #777); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.psd-text { color: var(--orca-foreground, inherit); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-style: italic; opacity: .85; }
.psd-clip { color: var(--orca-muted-foreground, #888); flex: none; }
`

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { bytes, tr, signal, toolbar } = ctx
  let header: PsdHeader
  try {
    header = readPsdHeader(bytes)
  } catch (e) {
    throw new PreviewError(
      e instanceof PsdFormatError ? e.code : 'psd-header',
      tr('Photoshop 파일이 아니거나 머리글이 손상되었습니다.', 'This is not a Photoshop file, or its header is damaged.')
    )
  }
  const W = header.width
  const H = header.height
  if (W * H > MAX_PIXELS) {
    throw new PreviewError(
      'psd-too-large',
      tr(
        `${W.toLocaleString()} × ${H.toLocaleString()} 픽셀(${Math.round((W * H) / 1e6)} MP) 문서는 너무 커서 미리 볼 수 없습니다 (최대 ${MAX_PIXELS / 1e6} MP).`,
        `This ${W.toLocaleString()} × ${H.toLocaleString()} pixel (${Math.round((W * H) / 1e6)} MP) document is too large to preview (limit ${MAX_PIXELS / 1e6} MP).`
      )
    )
  }
  // Let the spinner paint.
  await new Promise((r) => setTimeout(r, 0))
  const decodeLayers = W * H <= LAYER_PIXELS
  let psd: Psd
  try {
    psd = await readPsdOffThread(
      withDecodeMode(bytes, header),
      { skipLinkedFilesData: true, skipLayerImageData: !decodeLayers, totalMemoryLimit: MEMORY_LIMIT, logMissingFeatures: false },
      signal
    )
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    const msg = String((e as Error)?.message ?? e)
    if (/memory limit|Invalid array length|allocation/i.test(msg)) {
      throw new PreviewError('psd-memory', tr('문서가 너무 커서 이 미리보기의 메모리 한도를 넘습니다.', 'The document is too large for this preview’s memory limit.'))
    }
    throw new PreviewError(
      'psd-read',
      tr(`Photoshop 파일을 읽을 수 없습니다. 파일이 손상되었거나 지원하지 않는 변형입니다. (${msg})`, `Cannot read this Photoshop file; it is damaged or uses an unsupported variant. (${msg})`)
    )
  }
  if (signal.aborted) return

  const k = workingFactor(W, H, WORK_PIXELS)
  const conv = { depth: header.depth === 1 ? 8 : header.depth, lab: header.mode === 9, k }
  const make = (w: number, hh: number) => {
    const c = document.createElement('canvas')
    c.width = Math.max(1, w)
    c.height = Math.max(1, hh)
    return c
  }
  const layers = buildLayers(psd.children, { ...conv, canvas: make })
  const all = allLayers(layers)
  const hasPixels = all.some((n) => n.bitmap)

  const stored: Rgba8 | null = psd.imageData && psd.imageData.width > 0 ? toRgba8(psd.imageData, conv) : null
  const realMerged = psd.imageResources?.versionInfo?.hasRealMergedData !== false
  const storedBlank = stored ? isUniform(stored) : true
  const storedUsable = !!stored && !(hasPixels && (!realMerged || storedBlank))

  const w = Math.max(1, Math.ceil(W / k))
  const hh = Math.max(1, Math.ceil(H / k))
  const display = make(w, hh)
  display.setAttribute('role', 'img')
  display.setAttribute('aria-label', tr('합성 이미지', 'Composite image'))
  const dg = display.getContext('2d')!
  const putStored = () => {
    dg.clearRect(0, 0, w, hh)
    dg.putImageData(new ImageData(stored!.data as Uint8ClampedArray<ArrayBuffer>, stored!.width, stored!.height), 0, 0)
  }
  const putComposite = () => {
    const c = compositeLayers(layers, w, hh, make)
    dg.clearRect(0, 0, w, hh)
    dg.drawImage(c, 0, 0)
    c.width = 0
    c.height = 0
  }

  let source: 'stored' | 'layers' | 'thumbnail' = 'stored'
  if (storedUsable) putStored()
  else if (hasPixels) {
    putComposite()
    source = 'layers'
  } else if (stored) putStored()
  else if (psd.imageResources?.thumbnailRaw?.data?.byteLength) {
    const bmp = await createImageBitmap(new Blob([psd.imageResources.thumbnailRaw.data as BlobPart], { type: 'image/jpeg' })).catch(() => null)
    if (!bmp) throw new PreviewError('psd-no-image', tr('이 문서에는 표시할 이미지가 없습니다.', 'This document has no image to show.'))
    dg.drawImage(bmp, 0, 0, w, hh)
    source = 'thumbnail'
  } else {
    throw new PreviewError('psd-no-image', tr('이 문서에는 표시할 이미지가 없습니다.', 'This document has no image to show.'))
  }
  display.dataset.source = source

  // ---- layout ---------------------------------------------------------------------------------
  adoptStyle('psd', CSS)
  const frame = createFrame(ctx)
  const imagePane = h('div')
  const note = noteBar()
  const row = h('div')
  row.style.cssText = 'position:relative;flex:1 1 auto;min-height:0;display:flex'
  const scroll = h('div', 'adb-scroll')
  scroll.style.cssText = 'position:relative;flex:1 1 auto;min-width:0;min-height:0;overflow:auto'
  scroll.tabIndex = 0
  const side = h('div', 'adb-side psd-side')
  side.setAttribute('aria-label', tr('레이어', 'Layers'))
  row.append(scroll, side)
  imagePane.append(note.el, row)
  const infoPane = h('div')
  const info = h('div', 'adb-info')
  infoPane.append(info)
  frame.addTab('image', tr('이미지', 'Image'), imagePane)
  frame.addTab('info', tr('정보', 'Info'), infoPane)
  frame.select('image')

  const view = createImageView({ ...ctx, root: scroll }, display, { width: W, height: H }, { pixelate: true, backdropKey: 'psd' })
  toolbar.zoom(view.zoom)
  bindZoomGestures(scroll, view.zoom, signal)
  bindZoomKeys(scroll, view.zoom, signal)
  frame.onSelect((id) => {
    if (id === 'image') view.zoom.fit?.()
  })

  // ---- notes ----------------------------------------------------------------------------------
  const approxNotes = (): string[] => {
    const out: string[] = []
    const modes = approximatedModes(layers)
    if (modes.length) out.push(tr(`혼합 모드 ${modes.join(', ')}은(는) 비슷한 모드로 근사했습니다.`, `Blend modes ${modes.join(', ')} are approximated.`))
    const visible = all.filter((n) => n.visible)
    if (visible.some((n) => n.kind === 'adjustment')) out.push(tr('조정 레이어는 적용하지 않았습니다.', 'Adjustment layers are not applied.'))
    if (visible.some((n) => n.effects)) out.push(tr('레이어 효과(그림자, 획 등)는 그리지 않았습니다.', 'Layer effects (shadows, strokes …) are not drawn.'))
    return out
  }
  const colourNote = (): string | null => {
    if (header.mode === 4) return tr('CMYK 색상을 ICC 프로필 없이 RGB로 대략 변환해 표시합니다.', 'CMYK colours are converted to RGB approximately (no ICC profile).')
    if (header.mode === 9) return tr('Lab 색상을 sRGB로 대략 변환해 표시합니다.', 'Lab colours are converted to sRGB approximately.')
    if (header.mode === 8) return tr('이중톤(Duotone) 문서를 회색조로 표시합니다.', 'The duotone document is shown in greyscale.')
    if (header.mode === 7) return tr('다중 채널 문서의 첫 채널만 회색조로 표시합니다.', 'Only the first channel of the multichannel document is shown, in greyscale.')
    if (header.depth === 32) return tr('32비트(HDR) 값을 sRGB로 변환하고 1을 넘는 값은 잘라 표시합니다.', '32-bit (HDR) values are shown through the sRGB curve; values above 1 are clipped.')
    return null
  }
  let noteClosed = false
  const savedState = () => all.every((n) => n.visible === n.savedVisible)
  const updateNote = () => {
    const parts: string[] = []
    const buttons: { label: string; onClick: () => void }[] = []
    if (source === 'layers') {
      if (!stored || !realMerged || storedBlank) {
        parts.push(
          tr(
            '저장된 합성 이미지가 없어("호환성 최대화" 꺼짐) 레이어를 직접 합성했습니다.',
            'The file has no stored composite image ("Maximize Compatibility" was off): the layers were composited here.'
          )
        )
      } else parts.push(tr('레이어 표시 설정에 따라 다시 합성했습니다.', 'Recomposited from the layers as shown.'))
      parts.push(...approxNotes())
      if (!savedState()) buttons.push({ label: tr('원래대로', 'Reset'), onClick: resetVisibility })
    } else if (source === 'thumbnail') {
      parts.push(tr('합성 이미지가 없어 문서에 저장된 축소판을 표시합니다.', 'No composite image: showing the thumbnail stored in the document.'))
    }
    if (!decodeLayers && all.length) parts.push(tr('큰 문서라 레이어 픽셀은 읽지 않았습니다 (레이어 표시 전환 불가).', 'Large document: layer pixels were not decoded (layer toggles are off).'))
    const c = colourNote()
    if (c) parts.push(c)
    if (k > 1) parts.push(tr(`큰 문서라 1/${k} 해상도로 표시합니다.`, `Large document: shown at 1/${k} resolution.`))
    if (!parts.length || (noteClosed && !buttons.length)) return note.set(null)
    buttons.push({
      label: '×',
      onClick: () => {
        noteClosed = true
        note.set(null)
      }
    })
    note.set(parts.join(' '), buttons)
  }

  // ---- layers panel ----------------------------------------------------------------------------
  let pending = 0
  const recomposite = () => {
    if (pending) return
    pending = window.setTimeout(() => {
      pending = 0
      if (signal.aborted) return
      if (savedState() && storedUsable) {
        putStored()
        source = 'stored'
      } else {
        putComposite()
        source = 'layers'
      }
      display.dataset.source = source
      noteClosed = false
      updateNote()
      refreshRows()
    }, 0)
  }
  signal.addEventListener('abort', () => clearTimeout(pending), { once: true })
  const resetVisibility = () => {
    for (const n of all) n.visible = n.savedVisible
    recomposite()
  }

  const rows = new Map<number, { row: HTMLElement; eye: HTMLButtonElement }>()
  const refreshRows = () => {
    for (const n of all) {
      const r = rows.get(n.key)
      if (!r) continue
      r.eye.setAttribute('aria-pressed', String(n.visible))
      r.eye.textContent = '👁'
      r.row.classList.toggle('hidden-layer', !n.visible)
    }
  }
  const thumbW = 40
  const thumbH = Math.max(16, Math.min(40, Math.round((40 * H) / W)))
  const thumbFor = (n: LayerNode): HTMLElement => {
    const box = h('div', 'psd-thumb')
    box.style.width = `${thumbW}px`
    box.style.height = `${thumbH}px`
    if (n.bitmap) {
      const c = make(thumbW, thumbH)
      c.style.cssText = 'width:100%;height:100%;display:block'
      const g = c.getContext('2d')!
      const s = Math.min(thumbW / w, thumbH / hh)
      g.imageSmoothingQuality = 'high'
      g.drawImage(n.bitmap.canvas as CanvasImageSource, n.bitmap.x * s, n.bitmap.y * s, n.bitmap.w * s, n.bitmap.h * s)
      box.append(c)
    } else box.textContent = KIND_ICON[n.kind]
    return box
  }

  const list = h('ul', 'psd-list')
  list.setAttribute('role', 'tree')
  list.setAttribute('aria-label', tr('레이어', 'Layers'))
  const addRows = (parent: HTMLElement, nodes: LayerNode[], depth: number) => {
    // top layer first, as in Photoshop
    for (const n of [...nodes].reverse()) {
      const li = h('li')
      li.setAttribute('role', 'treeitem')
      const row = h('div', 'psd-row')
      row.dataset.layer = n.name
      row.dataset.key = String(n.key)
      row.style.paddingLeft = `${4 + depth * 14}px`
      const eye = h('button', 'psd-eye')
      eye.type = 'button'
      eye.title = tr(`표시 전환: ${n.name}`, `Toggle visibility: ${n.name}`)
      eye.setAttribute('aria-label', eye.title)
      eye.disabled = !decodeLayers
      eye.onclick = () => {
        n.visible = !n.visible
        refreshRows()
        recomposite()
      }
      const caret = h('button', `psd-caret${n.children ? '' : ' none'}`, n.children ? (n.open ? '▾' : '▸') : '')
      caret.type = 'button'
      caret.tabIndex = n.children ? 0 : -1
      if (n.children) {
        caret.title = tr('펼치기/접기', 'Expand/collapse')
        caret.setAttribute('aria-label', caret.title)
        li.setAttribute('aria-expanded', String(n.open))
      }
      const meta = h('div', 'psd-meta')
      const name = h('span', 'psd-name', n.name || tr('(이름 없음)', '(unnamed)'))
      name.title = n.name
      const sub = [kindLabel(n.kind, tr, n.adjustment)]
      if (n.blend !== 'normal' && n.blend !== 'pass through') sub.push(n.blend)
      else if (n.kind === 'group' && n.blend === 'normal') sub.push('normal')
      if (n.opacity < 1) sub.push(`${Math.round(n.opacity * 100)}%`)
      if (n.fillOpacity < 1) sub.push(tr(`칠 ${Math.round(n.fillOpacity * 100)}%`, `fill ${Math.round(n.fillOpacity * 100)}%`))
      if (n.effects) sub.push('fx')
      if (n.mask) sub.push(tr('마스크', 'mask'))
      meta.append(name, h('span', 'psd-sub', sub.join(' · ')))
      if (n.text) {
        const t = h('span', 'psd-text', `“${n.text.replace(/\s+/g, ' ').trim()}”`)
        t.title = n.text
        meta.append(t)
      }
      row.append(eye, caret)
      if (n.clipping) row.append(h('span', 'psd-clip', '↳'))
      row.append(thumbFor(n), meta)
      li.append(row)
      rows.set(n.key, { row, eye })
      parent.append(li)
      if (n.children) {
        const ul = h('ul', 'psd-list')
        ul.setAttribute('role', 'group')
        ul.hidden = !n.open
        addRows(ul, n.children, depth + 1)
        li.append(ul)
        caret.onclick = () => {
          n.open = !n.open
          ul.hidden = !n.open
          caret.textContent = n.open ? '▾' : '▸'
          li.setAttribute('aria-expanded', String(n.open))
        }
      }
    }
  }
  addRows(list, layers, 0)
  refreshRows()

  const sideHead = h('header')
  sideHead.append(h('strong', undefined, tr(`레이어 ${all.length}개`, `${all.length} layer${all.length === 1 ? '' : 's'}`)))
  const showAll = h('button', undefined, tr('모두 표시', 'Show all'))
  showAll.type = 'button'
  showAll.disabled = !decodeLayers
  showAll.onclick = () => {
    for (const n of all) n.visible = true
    refreshRows()
    recomposite()
  }
  const closeSide = h('button', undefined, '×')
  closeSide.type = 'button'
  closeSide.title = tr('레이어 패널 닫기', 'Close the layers panel')
  closeSide.setAttribute('aria-label', closeSide.title)
  sideHead.append(showAll, closeSide)
  const listBox = h('div', 'adb-list')
  if (all.length) listBox.append(list)
  else {
    const empty = h('div', 'adb-muted', tr('레이어가 없습니다 (배경만 있는 문서).', 'No layers (a background-only document).'))
    empty.style.padding = '10px'
    listBox.append(empty)
  }
  side.append(sideHead, listBox)

  let sideOpen = !ctx.compact && all.length > 0
  const layersBtn = toolbar.button({
    label: tr('레이어', 'Layers'),
    title: tr('레이어 패널 보기/숨기기', 'Show or hide the layers panel'),
    onClick: () => setSide(!sideOpen)
  })
  const setSide = (open: boolean) => {
    sideOpen = open
    side.hidden = !open
    layersBtn.setAttribute('aria-pressed', String(open))
    if (frame.current() !== 'image') frame.select('image')
    // the picture area changed width: fit again unless zoomed by hand (the view refits on resize)
  }
  closeSide.onclick = () => setSide(false)
  setSide(sideOpen)

  const facts = [`${W.toLocaleString()} × ${H.toLocaleString()}`, `${MODE_NAMES[header.mode]} ${header.depth}-bit`]
  if (header.version === 2) facts.push('PSB')
  if (all.length) facts.push(tr(`레이어 ${all.length}개`, `${all.length} layers`))
  facts.push(formatBytes(bytes.byteLength))
  toolbar.info(facts.join(' · '))
  updateNote()

  // ---- info -------------------------------------------------------------------------------------
  fillInfo(info, { ctx, header, psd, layers, all, source, k, stored: !!stored, realMerged, storedBlank })
}

const KIND_ICON: Record<LayerKind, string> = { group: '📁', pixel: '▦', text: 'T', adjustment: '◐', smart: '▣', shape: '◆', fill: '■', empty: '·' }

function kindLabel(kind: LayerKind, tr: Tr, adjustment?: string): string {
  switch (kind) {
    case 'group':
      return tr('그룹', 'group')
    case 'text':
      return tr('텍스트', 'text')
    case 'adjustment':
      return tr(`조정${adjustment ? ` (${adjustment})` : ''}`, `adjustment${adjustment ? ` (${adjustment})` : ''}`)
    case 'smart':
      return tr('고급 개체', 'smart object')
    case 'shape':
      return tr('모양', 'shape')
    case 'fill':
      return tr('칠', 'fill')
    case 'empty':
      return tr('빈 레이어', 'empty')
    default:
      return tr('픽셀', 'pixel')
  }
}

function fillInfo(
  el: HTMLElement,
  o: { ctx: PreviewContext; header: PsdHeader; psd: Psd; layers: LayerNode[]; all: LayerNode[]; source: string; k: number; stored: boolean; realMerged: boolean; storedBlank: boolean }
): void {
  const { ctx, header, psd, all } = o
  const { tr } = ctx
  const res = psd.imageResources
  const dpi = ppi(res?.resolutionInfo)
  const icc = iccDescription(res?.iccProfile)
  const xmp = res?.xmpMetadata ? readXmp(res.xmpMetadata) : null
  const count = (kind: LayerKind) => all.filter((n) => n.kind === kind).length
  const kinds = (['pixel', 'text', 'group', 'adjustment', 'smart', 'shape', 'fill'] as LayerKind[])
    .map((kd) => [kd, count(kd)] as const)
    .filter(([, c]) => c > 0)
    .map(([kd, c]) => `${kindLabel(kd, tr)} ${c}`)
    .join(', ')
  const size = dpi ? `${((header.width / dpi) * 2.54).toFixed(1)} × ${((header.height / dpi) * 2.54).toFixed(1)} cm @ ${Math.round(dpi * 100) / 100} ppi` : ''
  el.append(
    h('h3', undefined, tr('문서', 'Document')),
    kvTable([
      [tr('형식', 'Format'), header.version === 2 ? tr('Photoshop 대용량 문서 (PSB)', 'Photoshop Large Document (PSB)') : 'Photoshop (PSD)'],
      [tr('크기', 'Size'), `${header.width.toLocaleString()} × ${header.height.toLocaleString()} px (${((header.width * header.height) / 1e6).toFixed(1)} MP)`],
      [tr('인쇄 크기', 'Print size'), size],
      [tr('색상 모드', 'Colour mode'), MODE_NAMES[header.mode]],
      [tr('비트 심도', 'Bit depth'), tr(`${header.depth}비트/채널`, `${header.depth} bits/channel`)],
      [tr('채널', 'Channels'), header.channels],
      [tr('해상도', 'Resolution'), dpi ? `${Math.round(dpi * 100) / 100} ppi` : ''],
      [tr('ICC 프로필', 'ICC profile'), icc ?? (res?.iccUntaggedProfile ? tr('태그 없음', 'untagged') : tr('없음', 'none'))],
      [tr('레이어', 'Layers'), all.length ? `${all.length} (${kinds})` : tr('없음', 'none')],
      [tr('대지', 'Artboards'), psd.artboards?.count ? psd.artboards.count : ''],
      [
        tr('합성 이미지', 'Composite image'),
        o.stored && o.realMerged && !(o.storedBlank && all.some((n) => n.bitmap))
          ? tr('저장됨', 'stored in the file')
          : tr('없음 ("호환성 최대화" 꺼짐) — 레이어에서 합성', 'missing ("Maximize Compatibility" off) — composited from the layers')
      ],
      [tr('표시 해상도', 'Shown at'), o.k > 1 ? `1/${o.k} (${Math.ceil(header.width / o.k)} × ${Math.ceil(header.height / o.k)} px)` : ''],
      [tr('작성 프로그램', 'Written by'), res?.versionInfo?.writerName ?? ''],
      [tr('만든 도구', 'Creator tool'), xmp?.creatorTool ?? ''],
      [tr('만든 날짜', 'Created'), xmp?.createDate ?? ''],
      [tr('수정 날짜', 'Modified'), xmp?.modifyDate ?? ''],
      [tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)]
    ])
  )
  const texts = all.filter((n) => n.text != null)
  if (texts.length) {
    el.append(
      h('h3', undefined, tr(`텍스트 레이어 (${texts.length})`, `Text layers (${texts.length})`)),
      gridTable(
        [tr('레이어', 'Layer'), tr('텍스트', 'Text')],
        texts.map((n) => [n.name, h('pre', undefined, n.text ?? '')])
      )
    )
  }
  const smart = psd.linkedFiles?.filter((f) => f.name) ?? []
  if (smart.length) {
    el.append(h('h3', undefined, tr('고급 개체 파일', 'Smart object files')))
    const ul = h('ul')
    for (const f of smart) ul.append(h('li', undefined, f.name!))
    el.append(ul)
  }
  const notes: string[] = []
  if (header.mode === 4) notes.push(tr('CMYK → RGB 변환은 ICC 프로필 없이 근사합니다.', 'CMYK → RGB is an approximation without the ICC profile.'))
  if (header.mode === 9) notes.push(tr('Lab → sRGB 변환은 근사입니다 (D50 → D65).', 'Lab → sRGB is an approximation (D50 → D65).'))
  if (header.depth === 16) notes.push(tr('16비트 값을 8비트로 줄여 표시합니다.', '16-bit values are shown reduced to 8 bits.'))
  if (header.depth === 32) notes.push(tr('32비트 선형 값을 sRGB 곡선으로 표시하며 1을 넘는 값은 잘립니다.', '32-bit linear values go through the sRGB curve; values above 1 are clipped.'))
  notes.push(
    tr(
      '레이어를 직접 합성할 때 레이어 효과와 조정 레이어는 적용하지 않으며, 일부 혼합 모드는 근사합니다.',
      'When compositing layers here, layer effects and adjustment layers are not applied and some blend modes are approximated.'
    )
  )
  el.append(h('h3', undefined, tr('참고', 'Notes')))
  const ul = h('ul')
  for (const n of notes) ul.append(h('li', undefined, n))
  el.append(ul)
}
