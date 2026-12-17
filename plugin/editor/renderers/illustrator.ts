/** Adobe Illustrator (.ai). PDF-compatible files (Illustrator 9 and later saved with "Create PDF Compatible
 *  File", the default) show their artboards, one PDF page each, through the PDF renderer (pdf.js), plus
 *  the XMP metadata: creator tool, artboard count and size, fonts, swatches, thumbnail. PostScript-only
 *  files (Illustrator 8 and earlier) show their embedded %AI7_Thumbnail preview and document information
 *  (bounding box, creator, fonts, layers); PostScript artwork itself is not rendered.
 *
 *  Orca hands a file over as bytes only when its first 8 KB hold a NUL byte; many .ai files have none and
 *  arrive as UTF-8 text, their binary streams replaced by U+FFFD (see app.ts textType). Then this preview
 *  shows what survived (XMP metadata and thumbnail, PostScript comments) and offers to open the original
 *  file through a file picker, to render it from its real bytes. */
import { formatBytes } from '../core/i18n.ts'
import { sameSource } from '../core/recode.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { bindZoomGestures, h, objectUrl } from '../core/ui.ts'
import { detectAi, hasAiPrivateData, isLossy, pdfVersion, readPsAi, replacementCount, type AiThumbnail, type PsAiInfo } from './adobe/ai-parse.ts'
import { createFrame, gridTable, kvTable, noteBar, swatch } from './adobe/ui.ts'
import { base64Bytes, documentXmp, findXmpPackets, readXmp, type XmpInfo } from './adobe/xmp.ts'
import { bindZoomKeys } from './media/keys.ts'
import { createImageView } from './media/image-view.ts'

type Tr = PreviewContext['tr']

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  return renderBytes(ctx, ctx.bytes, null)
}

/** `picked`: the bytes came from the person's file picker (the original of a lossy text document). */
async function renderBytes(ctx: PreviewContext, bytes: Uint8Array, picked: { name: string; same: boolean } | null): Promise<void | (() => void)> {
  const { tr } = ctx
  const kind = detectAi(bytes)
  const lossy = !picked && isLossy(bytes)
  const xmpText = documentXmp(findXmpPackets(bytes))
  const xmp = xmpText ? readXmp(xmpText) : null

  if (kind.kind === 'pdf') {
    if (lossy) return showLossy(ctx, bytes, xmp)
    return showPdf(ctx, bytes, kind.offset, xmp, picked)
  }
  if (kind.kind === 'ps') {
    const text = new TextDecoder('latin1').decode(bytes.subarray(kind.offset, kind.offset + kind.length))
    if (!/^%!PS-Adobe/.test(text) || !/%%Creator:|%AI\d/.test(text.slice(0, 65536))) {
      throw new PreviewError('ai-ps', tr('PostScript 머리글이 손상된 Illustrator 파일입니다.', 'The PostScript header of this Illustrator file is damaged.'))
    }
    return showPostScript(ctx, bytes, readPsAi(text), xmp, lossy)
  }
  throw new PreviewError(
    'ai-format',
    tr(
      'Illustrator 파일로 읽을 수 없습니다. PDF 호환 파일(%PDF)도 PostScript 파일(%!PS-Adobe)도 아니거나 손상되었습니다.',
      'Cannot read this as an Illustrator file: it is neither PDF-compatible (%PDF) nor PostScript (%!PS-Adobe), or it is damaged.'
    )
  )
}

// ---- PDF-compatible ---------------------------------------------------------------------------

async function showPdf(ctx: PreviewContext, bytes: Uint8Array, offset: number, xmp: XmpInfo | null, picked: { name: string; same: boolean } | null): Promise<void | (() => void)> {
  const { tr, toolbar } = ctx
  const frame = createFrame(ctx)
  const boards = h('div')
  const note = noteBar()
  const scroll = h('div', 'adb-scroll')
  scroll.style.cssText = 'position:relative;flex:1 1 auto;min-height:0;overflow:auto'
  scroll.tabIndex = 0
  boards.append(note.el, scroll)
  const infoPane = h('div')
  const info = h('div', 'adb-info')
  infoPane.append(info)
  frame.addTab('artboards', tr('대지', 'Artboards'), boards)
  frame.addTab('info', tr('정보', 'Info'), infoPane)
  frame.select('artboards')

  const { render: renderPdf } = await import('./pdf.ts')
  const pdfBytes = offset ? bytes.subarray(offset) : bytes
  let cleanup: void | (() => void)
  try {
    cleanup = await renderPdf({ ...ctx, bytes: pdfBytes, root: scroll })
  } catch (e) {
    if (e instanceof PreviewError) {
      throw new PreviewError(
        e.message === 'pdf-password' ? 'ai-password' : 'ai-pdf',
        e.message === 'pdf-password'
          ? tr('암호로 보호된 Illustrator 파일입니다.', 'This Illustrator file is password-protected.')
          : tr('Illustrator 파일의 PDF 부분이 손상되어 대지를 그릴 수 없습니다.', 'The PDF part of this Illustrator file is damaged; its artboards cannot be drawn.')
      )
    }
    throw e
  }
  const pages = scroll.querySelectorAll<HTMLElement>('.fp-pdf-page')
  pages.forEach((p, i) => p.setAttribute('aria-label', tr(`대지 ${i + 1}`, `Artboard ${i + 1}`)))
  const n = pages.length

  const notes: string[] = []
  if (picked) {
    notes.push(
      picked.same
        ? tr(`원본 파일(${picked.name})에서 다시 읽었습니다.`, `Read again from the original file (${picked.name}).`)
        : tr(`고른 파일(${picked.name})은 이 탭의 파일과 내용이 다릅니다. 고른 파일을 보여 줍니다.`, `The chosen file (${picked.name}) differs from this tab's file. Showing the chosen file.`)
    )
  }
  if (!hasAiPrivateData(bytes) && !xmp?.creatorTool?.match(/Illustrator/i)) {
    notes.push(tr('Illustrator 고유 데이터가 없는 일반 PDF로 보입니다.', 'This looks like a plain PDF without Illustrator data.'))
  }
  if (notes.length) note.set(notes.join(' '))

  toolbar.info([tr(`대지 ${n}개`, `${n} artboard${n === 1 ? '' : 's'}`), pdfVersion(bytes, offset) ? `PDF ${pdfVersion(bytes, offset)}` : '', formatBytes(bytes.byteLength)].filter(Boolean).join(' · '))

  info.append(
    h('h3', undefined, tr('문서', 'Document')),
    kvTable([
      [tr('형식', 'Format'), tr('Illustrator (PDF 호환)', 'Illustrator (PDF-compatible)')],
      ['PDF', pdfVersion(bytes, offset) ?? ''],
      [tr('대지', 'Artboards'), n],
      [tr('파일 크기', 'File size'), formatBytes(bytes.byteLength)]
    ])
  )
  appendXmp(info, xmp, tr, ctx)
  return cleanup
}

// ---- lossy text route ----------------------------------------------------------------------------

function showLossy(ctx: PreviewContext, bytes: Uint8Array, xmp: XmpInfo | null): void {
  const { tr, toolbar, signal } = ctx
  const frame = createFrame(ctx)
  const pane = h('div')
  const note = noteBar()
  const info = h('div', 'adb-info')
  pane.append(note.el, info)
  frame.addTab('info', tr('정보', 'Info'), pane)
  frame.select('info')

  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.ai,application/pdf,application/illustrator,application/postscript'
  input.hidden = true
  input.className = 'adb-original'
  pane.append(input)
  input.addEventListener(
    'change',
    async () => {
      const file = input.files?.[0]
      input.value = ''
      if (!file || signal.aborted) return
      const real = new Uint8Array(await file.arrayBuffer())
      if (signal.aborted) return
      const same = sameSource(real, new TextDecoder().decode(bytes))
      try {
        ctx.root.replaceChildren()
        ctx.root.style.cssText = ''
        await renderBytes({ ...ctx, bytes: real }, real, { name: file.name, same })
      } catch (e) {
        const err = e as Error
        const box = h('div', 'fp-state')
        box.setAttribute('role', 'alert')
        box.append(
          h('h2', undefined, tr('미리보기를 표시할 수 없습니다', 'Cannot preview this file')),
          h('div', undefined, e instanceof PreviewError ? (err as PreviewError).hint ?? err.message : String(err?.message ?? err))
        )
        ctx.root.replaceChildren(box)
      }
    },
    { signal }
  )
  const lost = replacementCount(bytes)
  note.set(
    tr(
      `Orca가 이 파일을 텍스트로 넘겨 이진 데이터 ${lost.toLocaleString()}곳이 깨진 문자(�)로 바뀌었습니다. 아래는 남아 있는 메타데이터입니다. 같은 파일을 고르면 원래 바이트로 대지를 그립니다.`,
      `Orca handed this file over as text, so ${lost.toLocaleString()} pieces of binary data became replacement characters (�). Below is the metadata that survived. Choose the same file to draw its artboards from the original bytes.`
    ),
    [{ label: tr('원본 파일 열기…', 'Open the original file…'), onClick: () => input.click() }]
  )
  toolbar.info([tr('Illustrator (PDF 호환) · 텍스트로 받음', 'Illustrator (PDF-compatible) · received as text'), formatBytes(bytes.byteLength)].join(' · '))

  info.append(
    h('h3', undefined, tr('문서', 'Document')),
    kvTable([
      [tr('형식', 'Format'), tr('Illustrator (PDF 호환)', 'Illustrator (PDF-compatible)')],
      ['PDF', pdfVersion(bytes) ?? ''],
      [tr('대지', 'Artboards'), xmp?.nPages ?? ''],
      [tr('깨진 문자', 'Replacement characters'), lost]
    ])
  )
  if (!xmp) info.append(h('p', 'adb-muted', tr('XMP 메타데이터가 없습니다.', 'No XMP metadata.')))
  appendXmp(info, xmp, tr, ctx)
}

// ---- PostScript ---------------------------------------------------------------------------------

function showPostScript(ctx: PreviewContext, bytes: Uint8Array, ps: PsAiInfo, xmp: XmpInfo | null, lossy: boolean): void {
  const { tr, toolbar, signal } = ctx
  const frame = createFrame(ctx)
  const note = noteBar()
  const notes = [
    tr(
      'PostScript 형식(Illustrator 8 이하)의 Illustrator 파일은 그림 전체를 그리지 않습니다. 파일에 들어 있는 미리보기와 문서 정보를 보여 줍니다.',
      'Full rendering of PostScript Illustrator files (Illustrator 8 and earlier) is not supported. Showing the embedded preview and document information.'
    )
  ]
  if (lossy) notes.push(tr('Orca가 파일을 텍스트로 넘겨 일부 이진 데이터가 깨졌지만 미리보기와 정보에는 영향이 없습니다.', 'Orca handed the file over as text; some binary data was lost, which does not affect the preview or the information.'))
  note.set(notes.join(' '))

  const thumb = ps.thumbnail ?? null
  const xthumb = xmp?.thumbnails[0]
  const infoPane = h('div')
  const info = h('div', 'adb-info')
  if (thumb || xthumb) {
    const pane = h('div')
    const scroll = h('div', 'adb-scroll')
    scroll.style.cssText = 'position:relative;flex:1 1 auto;min-height:0;overflow:auto'
    scroll.tabIndex = 0
    pane.append(note.el, scroll)
    frame.addTab('preview', tr('미리보기', 'Preview'), pane)
    infoPane.append(info)
    frame.addTab('info', tr('정보', 'Info'), infoPane)
    frame.select('preview')
    const el = thumb ? thumbCanvas(thumb) : thumbImg(xthumb!.base64, signal)
    const w = thumb?.width ?? xthumb!.width
    const hgt = thumb?.height ?? xthumb!.height
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', tr('내장 미리보기', 'Embedded preview'))
    const view = createImageView({ ...ctx, root: scroll }, el, { width: w, height: hgt }, { pixelate: true, upscale: true, backdropKey: 'ai', defaultBackdrop: 'white' })
    toolbar.zoom(view.zoom)
    bindZoomGestures(scroll, view.zoom, signal)
    bindZoomKeys(scroll, view.zoom, signal)
  } else {
    infoPane.append(note.el, info)
    frame.addTab('info', tr('정보', 'Info'), infoPane)
    frame.select('info')
    info.prepend(h('p', 'adb-muted', tr('이 파일에는 내장 미리보기가 없습니다.', 'This file has no embedded preview.')))
  }
  const bb = ps.hiResBoundingBox ?? ps.boundingBox
  const size = bb ? `${fmt(bb[2] - bb[0])} × ${fmt(bb[3] - bb[1])} pt (${fmt(((bb[2] - bb[0]) / 72) * 25.4)} × ${fmt(((bb[3] - bb[1]) / 72) * 25.4)} mm)` : ''
  toolbar.info([tr('Illustrator (PostScript)', 'Illustrator (PostScript)'), ps.version ? `v${ps.version}` : '', formatBytes(bytes.byteLength)].filter(Boolean).join(' · '))

  info.append(
    h('h3', undefined, tr('문서', 'Document')),
    kvTable([
      [tr('형식', 'Format'), tr('Illustrator (PostScript, PDF 호환 아님)', 'Illustrator (PostScript, not PDF-compatible)')],
      [tr('만든 프로그램', 'Creator'), ps.creator ?? ''],
      [tr('제목', 'Title'), ps.title ?? ''],
      [tr('만든 날짜', 'Created'), ps.creationDate ?? ''],
      [tr('경계 상자', 'Bounding box'), bb ? `${bb.map(fmt).join(' ')} (${size})` : ''],
      [tr('대지 크기', 'Art size'), ps.artSize ? `${fmt(ps.artSize[0])} × ${fmt(ps.artSize[1])} pt` : ''],
      [tr('파일 형식', 'File format'), ps.fileFormat ?? ''],
      [tr('색상 사용', 'Colour usage'), ps.colorUsage ?? ''],
      [tr('미리보기', 'Preview'), thumb ? `${thumb.width} × ${thumb.height}, ${thumb.bpp}-bit (%AI7_Thumbnail)` : xthumb ? `${xthumb.width} × ${xthumb.height} (XMP)` : tr('없음', 'none')],
      [tr('파일 크기', 'File size'), formatBytes(bytes.byteLength)]
    ])
  )
  if (ps.layers.length) {
    info.append(
      h('h3', undefined, tr(`레이어 (${ps.layers.length})`, `Layers (${ps.layers.length})`)),
      gridTable(
        [tr('레이어', 'Layer'), tr('표시', 'Visible'), tr('인쇄', 'Print'), tr('잠금', 'Locked')],
        ps.layers.map((l) => {
          const name = h('span')
          if (l.colour) name.append(swatch(l.colour))
          name.append(l.name)
          const yn = (v: boolean | undefined) => (v == null ? '' : v ? tr('예', 'yes') : tr('아니요', 'no'))
          return [name, yn(l.visible), yn(l.printing), yn(l.locked)]
        })
      )
    )
  }
  if (ps.fonts.length) list(info, tr(`글꼴 (${ps.fonts.length})`, `Fonts (${ps.fonts.length})`), ps.fonts)
  if (ps.processColors.length || ps.customColors.length) {
    list(info, tr('색상', 'Colours'), [...ps.processColors, ...ps.customColors.map((c) => tr(`별색: ${c}`, `spot: ${c}`))])
  }
  appendXmp(info, xmp, tr, ctx)
}

// ---- shared -------------------------------------------------------------------------------------

const fmt = (v: number) => String(Math.round(v * 100) / 100)

function list(el: HTMLElement, title: string, items: string[]): void {
  el.append(h('h3', undefined, title))
  const ul = h('ul')
  for (const i of items) ul.append(h('li', undefined, i))
  el.append(ul)
}

function thumbCanvas(t: AiThumbnail): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = t.width
  c.height = t.height
  c.getContext('2d')!.putImageData(new ImageData(t.rgba as Uint8ClampedArray<ArrayBuffer>, t.width, t.height), 0, 0)
  return c
}

function thumbImg(base64: string, signal: AbortSignal): HTMLImageElement {
  const img = new Image()
  img.className = 'adb-thumb'
  img.src = objectUrl(base64Bytes(base64), 'image/jpeg', signal)
  return img
}

function appendXmp(el: HTMLElement, xmp: XmpInfo | null, tr: Tr, ctx: PreviewContext): void {
  if (!xmp) return
  const size = xmp.maxPageSize
  el.append(
    h('h3', undefined, tr('XMP 메타데이터', 'XMP metadata')),
    kvTable([
      [tr('만든 도구', 'Creator tool'), xmp.creatorTool ?? ''],
      [tr('제목', 'Title'), xmp.title ?? ''],
      [tr('작성자', 'Author'), xmp.creator ?? ''],
      [tr('만든 날짜', 'Created'), xmp.createDate ?? ''],
      [tr('수정 날짜', 'Modified'), xmp.modifyDate ?? ''],
      [tr('대지 수', 'Artboards (pages)'), xmp.nPages ?? ''],
      [tr('최대 대지 크기', 'Largest artboard'), size ? `${fmt(size.w)} × ${fmt(size.h)} ${size.unit}` : ''],
      ['PDF producer', xmp.producer ?? ''],
      [tr('분판', 'Plates'), xmp.plates.join(', ')],
      ...xmp.extra
    ])
  )
  if (xmp.thumbnails.length) {
    const t = xmp.thumbnails[0]
    el.append(h('h3', undefined, tr(`축소판 (${t.width} × ${t.height})`, `Thumbnail (${t.width} × ${t.height})`)))
    const img = thumbImg(t.base64, ctx.signal)
    img.alt = tr('XMP 축소판', 'XMP thumbnail')
    el.append(img)
  }
  if (xmp.fonts.length) {
    el.append(
      h('h3', undefined, tr(`글꼴 (${xmp.fonts.length})`, `Fonts (${xmp.fonts.length})`)),
      gridTable(
        [tr('글꼴', 'Font'), tr('패밀리', 'Family'), tr('스타일', 'Style'), tr('종류', 'Type')],
        xmp.fonts.map((f) => [f.name, f.family ?? '', f.face ?? '', f.type ?? ''])
      )
    )
  }
  if (xmp.swatches.length) {
    el.append(
      h('h3', undefined, tr(`견본 (${xmp.swatches.length})`, `Swatches (${xmp.swatches.length})`)),
      gridTable(
        [tr('견본', 'Swatch'), tr('그룹', 'Group'), tr('모드', 'Mode'), tr('값', 'Values')],
        xmp.swatches.map((s) => {
          const name = h('span')
          if (s.css) name.append(swatch(s.css, s.values))
          name.append(s.name)
          return [name, s.group, [s.mode, s.type].filter(Boolean).join(' · '), s.values ?? '']
        })
      )
    )
  }
}
