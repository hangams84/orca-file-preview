/** GIMP images and resources, and OpenRaster:
 *  - .xcf (every version, all precisions), also wrapped in gzip, bzip2 or xz (.xcf.gz .xcf.bz2 .xcf.xz):
 *    the visible layers composited here (XCF stores no composite), a layer panel with toggles, info;
 *  - .ora: the stored mergedimage.png, or the stack composited, with the same layer panel;
 *  - brushes .gbr .gih .vbr, patterns .pat, gradients .ggr, palettes .gpl.
 *  Parsing lives in renderers/gimp/ (xcf.ts, ora.ts, resources.ts, the decompressors), drawing in
 *  layered-view.ts and resource-view.ts. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { APPROXIMATE_MODES, MODE_NAMES, type CNode } from './gimp/composite.ts'
import { decompress, MAX_DECOMPRESSED, wrapperOf } from './gimp/decompress.ts'
import type { LayeredDoc, ViewLayer } from './gimp/layered-view.ts'
import { TooLargeError } from './gimp/sink.ts'
import {
  BASE_TYPES,
  channelPixels,
  iccDescription,
  isXcf,
  layerPixels,
  layerTree,
  MAX_LAYER_BYTES,
  MAX_MEGAPIXELS,
  parseXcf,
  precisionLabel,
  type LayerTreeNode,
  type XcfImage
} from './gimp/xcf.ts'

export async function render(ctx: PreviewContext): Promise<void> {
  const { tr, fileType } = ctx
  // let the spinner paint before parsing on this thread
  await new Promise((r) => setTimeout(r, 0))
  try {
    if (fileType === 'xcf' || fileType.startsWith('xcf.')) return await renderXcf(ctx)
    if (fileType === 'ora') return await renderOra(ctx)
    const rv = await import('./gimp/resource-view.ts')
    switch (fileType) {
      case 'gbr':
        return rv.renderGbr(ctx)
      case 'gih':
        return rv.renderGih(ctx)
      case 'pat':
        return rv.renderPat(ctx)
      case 'vbr':
        return rv.renderVbr(ctx)
      case 'ggr':
        return rv.renderGgr(ctx)
      case 'gpl':
        return rv.renderGpl(ctx)
    }
    throw new PreviewError('gimp-type', tr(`지원하지 않는 형식: .${fileType}`, `Unsupported format: .${fileType}`))
  } catch (e) {
    throw friendly(e, ctx)
  }
}

function friendly(e: unknown, ctx: PreviewContext): unknown {
  const { tr } = ctx
  if (e instanceof PreviewError || (e as Error)?.name === 'AbortError') return e
  if (e instanceof TooLargeError) {
    return new PreviewError('gimp-too-large', tr(`압축을 풀면 ${formatBytes(e.cap)}를 넘습니다. 너무 크거나 압축 폭탄일 수 있어 열지 않습니다.`, `It expands to more than ${formatBytes(e.cap)}. It is too large or a decompression bomb, so it is not opened.`))
  }
  const err = e as Error & { code?: string }
  const what = /^(gzip|bzip2|xz)/.test(err.code ?? '') ? tr('압축된 데이터가 손상되었습니다', 'The compressed data is damaged') : tr('파일이 손상되었거나 지원하지 않는 변형입니다', 'The file is damaged or uses an unsupported variant')
  if (err?.code && ['XcfError', 'OraError', 'ResourceError', 'DecodeError'].includes(err.name)) {
    return new PreviewError(err.code, `${what}: ${err.message}.`)
  }
  return new PreviewError(`${ctx.fileType}-read`, `${what}: ${err?.message ?? String(e)}`)
}

// ---- XCF -----------------------------------------------------------------------------------------

const WRAPPER_NAMES = { gzip: 'gzip', bzip2: 'bzip2', xz: 'xz' } as const

function gimpVersion(v: number): string {
  if (v <= 2) return 'GIMP ≤ 2.6'
  if (v === 3) return 'GIMP 2.8'
  if (v <= 12) return 'GIMP 2.10'
  return 'GIMP 2.99 / 3.x'
}

async function renderXcf(ctx: PreviewContext): Promise<void> {
  const { tr, signal } = ctx
  let bytes = ctx.bytes
  const wrapper = wrapperOf(bytes)
  if (wrapper) {
    bytes = await decompress(bytes, wrapper, MAX_DECOMPRESSED)
    if (signal.aborted) return
  } else if (ctx.fileType !== 'xcf' && !isXcf(bytes)) {
    throw new PreviewError('xcf-wrapper', tr(`.${ctx.fileType} 파일인데 gzip·bzip2·xz 압축 데이터가 아닙니다.`, `This .${ctx.fileType} file holds no gzip, bzip2 or xz data.`))
  }
  if (!isXcf(bytes)) {
    throw new PreviewError('xcf-magic', wrapper ? tr('압축을 풀었지만 XCF 이미지가 아닙니다.', 'The decompressed data is not an XCF image.') : tr('XCF 파일이 아닙니다 ("gimp xcf" 서명 없음).', 'Not an XCF file (no "gimp xcf" signature).'))
  }
  const img = parseXcf(bytes)
  const mp = (img.width * img.height) / 1e6
  if (mp > MAX_MEGAPIXELS) {
    throw new PreviewError('xcf-too-large', tr(`이미지가 너무 큽니다 (${img.width} × ${img.height}, ${mp.toFixed(0)} MP). ${MAX_MEGAPIXELS} MP까지 미리 봅니다.`, `The image is too large (${img.width} × ${img.height}, ${mp.toFixed(0)} MP). Previews go up to ${MAX_MEGAPIXELS} MP.`))
  }
  const layerBytes = img.layers.reduce((a, l) => a + l.width * l.height * (4 + (l.mask ? 1 : 0)), 0)
  if (layerBytes > MAX_LAYER_BYTES) {
    throw new PreviewError('xcf-too-large', tr(`레이어 픽셀이 너무 많습니다 (${formatBytes(layerBytes)}). 미리보기 메모리 한도를 넘습니다.`, `The layers hold too many pixels (${formatBytes(layerBytes)}), beyond the preview's memory limit.`))
  }

  const notes: string[] = []
  const tree = layerTree(img.layers)
  let readable = 0
  let unreadable = 0
  const usedModes = new Set<number>()
  const build = (n: LayerTreeNode): ViewLayer => {
    const l = n.layer
    usedModes.add(l.mode)
    let remark: string | undefined
    let pixels: Uint8ClampedArray | null = null
    if (!l.isGroup) {
      try {
        pixels = layerPixels(img, l)
        readable++
      } catch (e) {
        unreadable++
        remark = tr('픽셀을 읽을 수 없음', 'pixels unreadable')
        notes.push(tr(`레이어 "${l.name}"의 픽셀을 읽을 수 없습니다: ${(e as Error).message}`, `The pixels of layer "${l.name}" cannot be read: ${(e as Error).message}`))
      }
    }
    let mask: Uint8Array | null = null
    if (l.mask && l.applyMask) {
      try {
        mask = channelPixels(img, l.mask)
        if (l.mask.width !== l.width || l.mask.height !== l.height) mask = null
      } catch (e) {
        notes.push(tr(`레이어 "${l.name}"의 마스크를 읽을 수 없습니다: ${(e as Error).message}`, `The mask of layer "${l.name}" cannot be read: ${(e as Error).message}`))
      }
    }
    const children = n.children.map(build)
    const node: CNode = {
      visible: l.visible,
      opacity: l.opacity,
      mode: l.mode,
      composite: l.compositeMode,
      x: l.x,
      y: l.y,
      w: l.width,
      h: l.height,
      pixels: pixels ? () => pixels! : undefined,
      mask: mask ? () => mask! : null,
      children: l.isGroup ? children.map((c) => c.node) : undefined
    }
    if (l.mask && !l.applyMask) remark = tr('마스크 꺼짐', 'mask disabled')
    return {
      name: l.name,
      kind: l.isGroup ? 'group' : l.text ? 'text' : 'layer',
      node,
      mode: MODE_NAMES[l.mode] ?? `mode ${l.mode}`,
      opacity: l.opacity,
      x: l.x,
      y: l.y,
      w: l.width,
      h: l.height,
      hasMask: !!l.mask,
      remark,
      expanded: l.expanded,
      children: l.isGroup ? children : []
    }
  }
  const layers = tree.map(build)
  if (signal.aborted) return
  if (unreadable && !readable) throw new PreviewError('xcf-pixels', tr('레이어 픽셀을 하나도 읽을 수 없습니다. 파일이 손상되었습니다.', 'None of the layer pixels can be read: the file is damaged.') + ` (${notes[0] ?? ''})`)

  const approx = [...usedModes].filter((m) => APPROXIMATE_MODES.has(m))
  if (approx.length) notes.push(tr(`근사로 그린 레이어 모드: ${approx.map((m) => MODE_NAMES[m]).join(', ')}.`, `Layer modes drawn approximately: ${approx.map((m) => MODE_NAMES[m]).join(', ')}.`))
  if ([...usedModes].some((m) => m >= 23 && m !== 28 && m !== 61 && m !== 29 && m !== 58)) {
    notes.push(tr('GIMP 2.10+ 레이어 모드는 GIMP가 선형광에서 섞는 것과 달리 sRGB 값으로 섞으므로 색이 조금 다를 수 있습니다.', 'GIMP 2.10+ layer modes are blended on sRGB values here (GIMP blends them in linear light), so colours can differ slightly.'))
  }
  if (img.layers.some((l) => l.floating)) notes.push(tr('떠 있는 선택 영역(floating selection)은 합성하지 않았습니다.', 'The floating selection is not composited.'))
  if (img.layers.some((l) => l.text)) notes.push(tr('텍스트 레이어는 파일에 저장된 픽셀로 그렸습니다.', 'Text layers are drawn from the pixels stored in the file.'))

  const info = xcfInfo(ctx, img, wrapper, bytes.byteLength)
  const nLayers = img.layers.filter((l) => !l.isGroup && !l.floating).length
  const toolbarInfo = [
    `${img.width} × ${img.height}`,
    BASE_TYPES[img.baseType],
    `${img.precision.bits}-bit${img.precision.kind === 'int' ? '' : ' float'}${img.precision.linear ? ' linear' : ''}`,
    tr(`레이어 ${nLayers}개`, `${nLayers} layer${nLayers === 1 ? '' : 's'}`),
    `XCF v${img.version}${wrapper ? ` (${WRAPPER_NAMES[wrapper]})` : ''}`,
    formatBytes(ctx.bytes.byteLength)
  ].join(' · ')
  const { showLayered } = await import('./gimp/layered-view.ts')
  if (signal.aborted) return
  showLayered(ctx, { width: img.width, height: img.height, layers, info, notes, toolbarInfo } satisfies LayeredDoc)
}

function xcfInfo(ctx: PreviewContext, img: XcfImage, wrapper: keyof typeof WRAPPER_NAMES | null, expanded: number): [string, string][] {
  const { tr } = ctx
  const rows: [string, string][] = [[tr('이미지', 'Image'), '']]
  rows.push([tr('크기', 'Size'), `${img.width} × ${img.height} px (${((img.width * img.height) / 1e6).toFixed(2)} MP)`])
  if (img.resolution) {
    const [xr, yr] = img.resolution
    const mm = (px: number, r: number) => ((px / r) * 25.4).toFixed(1)
    rows.push([tr('해상도', 'Resolution'), `${+xr.toFixed(2)} × ${+yr.toFixed(2)} ppi`])
    if (xr > 0 && yr > 0) rows.push([tr('인쇄 크기', 'Print size'), `${mm(img.width, xr)} × ${mm(img.height, yr)} mm`])
  }
  rows.push([tr('색 모드', 'Base type'), BASE_TYPES[img.baseType] + (img.colormap ? tr(` (색 ${img.colormap.length / 3}개)`, ` (${img.colormap.length / 3} colours)`) : '')])
  rows.push([tr('정밀도', 'Precision'), precisionLabel(img.precision, tr)])
  const icc = img.parasites.get('icc-profile')
  rows.push([tr('색 프로필', 'Colour profile'), icc ? `${iccDescription(icc) ?? tr('내장 프로필', 'embedded profile')} (${formatBytes(icc.byteLength)})` : tr('없음 (GIMP 기본 sRGB)', "none (GIMP's built-in sRGB)")])
  const comment = img.parasites.get('gimp-comment')
  if (comment) rows.push([tr('설명', 'Comment'), new TextDecoder().decode(comment).replace(/\0+$/, '')])

  rows.push([tr('파일', 'File'), ''])
  rows.push([tr('XCF 버전', 'XCF version'), `${img.version} (${gimpVersion(img.version)})`])
  rows.push([tr('타일 압축', 'Tile compression'), [tr('없음', 'none'), 'RLE', 'zlib'][img.compression] ?? String(img.compression)])
  if (wrapper) rows.push([tr('파일 압축', 'File compression'), `${WRAPPER_NAMES[wrapper]}: ${formatBytes(ctx.bytes.byteLength)} → ${formatBytes(expanded)}`])
  rows.push([tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)])
  rows.push([tr('64비트 오프셋', '64-bit offsets'), img.version >= 11 ? tr('예', 'yes') : tr('아니요', 'no')])

  const layers = img.layers.filter((l) => !l.floating)
  const groups = layers.filter((l) => l.isGroup).length
  const text = layers.filter((l) => l.text).length
  const masks = layers.filter((l) => l.mask).length
  rows.push([tr('내용', 'Contents'), ''])
  rows.push([tr('레이어', 'Layers'), tr(`${layers.length - groups}개 (그룹 ${groups}, 텍스트 ${text}, 마스크 ${masks}, 숨김 ${layers.filter((l) => !l.visible).length})`, `${layers.length - groups} (${groups} groups, ${text} text, ${masks} masks, ${layers.filter((l) => !l.visible).length} hidden)`)])
  const channels = img.channels.filter((c) => !c.selection)
  rows.push([tr('채널', 'Channels'), channels.length ? `${channels.length}: ${channels.map((c) => c.name).join(', ')}` : '0'])
  rows.push([tr('선택 영역 저장', 'Saved selection'), img.channels.some((c) => c.selection) ? tr('있음', 'yes') : tr('없음', 'no')])
  rows.push([tr('경로', 'Paths'), String(img.paths)])
  if (img.guides) rows.push([tr('안내선', 'Guides'), String(img.guides)])
  if (img.samplePoints) rows.push([tr('샘플 포인트', 'Sample points'), String(img.samplePoints)])
  if (img.parasites.size) rows.push([tr('패러사이트', 'Parasites'), [...img.parasites.keys()].join(', ')])
  return rows
}

// ---- OpenRaster ----------------------------------------------------------------------------------

async function renderOra(ctx: PreviewContext): Promise<void> {
  const { tr, signal } = ctx
  const { readOra, oraMode, decodeImage, KNOWN_OPS } = await import('./gimp/ora.ts')
  const doc = readOra(ctx.bytes)
  const mp = (doc.width * doc.height) / 1e6
  if (mp > MAX_MEGAPIXELS) {
    throw new PreviewError('ora-too-large', tr(`이미지가 너무 큽니다 (${doc.width} × ${doc.height}). ${MAX_MEGAPIXELS} MP까지 미리 봅니다.`, `The image is too large (${doc.width} × ${doc.height}). Previews go up to ${MAX_MEGAPIXELS} MP.`))
  }
  const notes: string[] = []
  const unknownOps = new Set<string>()
  let pixels = 0
  let layerCount = 0
  let stackCount = 0
  type OraNodeT = import('./gimp/ora.ts').OraNode
  const build = async (n: OraNodeT): Promise<ViewLayer> => {
    const op = n.compositeOp.replace(/^svg:/, '')
    if (!KNOWN_OPS.has(op)) unknownOps.add(n.compositeOp)
    let [mode, composite] = oraMode(n.compositeOp)
    let remark: string | undefined
    if (n.kind === 'stack') {
      stackCount++
      const children = await Promise.all(n.children.map(build))
      // a non-isolated src-over stack passes its children through to the backdrop
      if (n.isolation !== 'isolate' && op === 'src-over') mode = 61
      const node: CNode = { visible: n.visible, opacity: n.opacity, mode, composite, x: 0, y: 0, w: doc.width, h: doc.height, children: children.map((c) => c.node) }
      return { name: n.name, kind: 'group', node, mode: mode === 61 ? tr('통과(pass through)', 'pass through') : `${op}${n.isolation === 'isolate' ? tr(' (격리)', ' (isolated)') : ''}`, opacity: n.opacity, x: n.x, y: n.y, w: doc.width, h: doc.height, hasMask: false, children }
    }
    layerCount++
    let rgba: Uint8ClampedArray | null = null
    let w = 0
    let hh = 0
    const file = n.src ? doc.files[n.src] ?? doc.files[n.src.replace(/^\.?\//, '')] : undefined
    if (!file) {
      remark = tr('그림 파일 없음', 'image file missing')
      notes.push(tr(`레이어 "${n.name}"의 그림(${n.src ?? '?'})이 압축 파일에 없습니다.`, `The image of layer "${n.name}" (${n.src ?? '?'}) is not in the archive.`))
    } else {
      try {
        const d = await decodeImage(file, /\.jpe?g$/i.test(n.src ?? '') ? 'image/jpeg' : 'image/png')
        d.bitmap.close()
        rgba = d.rgba
        w = d.width
        hh = d.height
        pixels += w * hh
        if (pixels * 4 > MAX_LAYER_BYTES) throw new PreviewError('ora-too-large', tr('레이어 픽셀이 너무 많습니다.', 'The layers hold too many pixels.'))
      } catch (e) {
        if (e instanceof PreviewError) throw e
        remark = tr('그림을 읽을 수 없음', 'image unreadable')
        notes.push(tr(`레이어 "${n.name}"의 그림을 읽을 수 없습니다.`, `The image of layer "${n.name}" cannot be decoded.`))
      }
    }
    const node: CNode = { visible: n.visible, opacity: n.opacity, mode, composite, x: n.x, y: n.y, w, h: hh, pixels: rgba ? () => rgba! : undefined }
    return { name: n.name, kind: 'layer', node, mode: n.compositeOp.replace(/^svg:/, ''), opacity: n.opacity, x: n.x, y: n.y, w, h: hh, hasMask: false, remark, children: [] }
  }
  const layers = await Promise.all(doc.stack.map(build))
  if (signal.aborted) return
  let stored: ImageBitmap | null = null
  if (doc.merged) {
    try {
      const m = await decodeImage(doc.merged)
      stored = m.bitmap
      if (m.width !== doc.width || m.height !== doc.height) notes.push(tr(`mergedimage.png 크기(${m.width} × ${m.height})가 이미지 크기와 다릅니다.`, `mergedimage.png (${m.width} × ${m.height}) differs from the image size.`))
    } catch {
      notes.push(tr('mergedimage.png를 읽을 수 없어 레이어를 합성해 보여 줍니다.', 'mergedimage.png cannot be decoded: showing the layers composited.'))
    }
  } else notes.push(tr('mergedimage.png가 없어 레이어를 합성해 보여 줍니다.', 'There is no mergedimage.png: showing the layers composited.'))
  if (!layerCount && !stored) throw new PreviewError('ora-empty', tr('레이어도 합성 이미지(mergedimage.png)도 없습니다.', 'There are no layers and no merged image (mergedimage.png).'))
  if (unknownOps.size) notes.push(tr(`모르는 합성 연산은 보통(src-over)으로 그렸습니다: ${[...unknownOps].join(', ')}`, `Unknown composite operations are drawn as normal (src-over): ${[...unknownOps].join(', ')}`))
  if (doc.mimetype !== 'image/openraster') notes.push(tr(`mimetype 항목이 "image/openraster"가 아닙니다 (${doc.mimetype || '없음'}).`, `The mimetype entry is not "image/openraster" (${doc.mimetype || 'missing'}).`))

  const info: [string, string][] = [
    [tr('이미지', 'Image'), ''],
    [tr('크기', 'Size'), `${doc.width} × ${doc.height} px`]
  ]
  if (doc.xres && doc.yres) info.push([tr('해상도', 'Resolution'), `${doc.xres} × ${doc.yres} ppi`])
  info.push([tr('레이어', 'Layers'), tr(`${layerCount}개 (스택 ${stackCount}개)`, `${layerCount} (${stackCount} stacks)`)])
  info.push([tr('파일', 'File'), ''])
  info.push(['OpenRaster', doc.version || '—'])
  info.push(['mimetype', doc.mimetype || '—'])
  info.push([tr('합성 이미지', 'Merged image'), doc.merged ? `mergedimage.png (${formatBytes(doc.merged.byteLength)})` : tr('없음', 'none')])
  info.push([tr('미리보기 그림', 'Thumbnail'), doc.thumbnail ? `Thumbnails/thumbnail.png (${formatBytes(doc.thumbnail.byteLength)})` : tr('없음', 'none')])
  info.push([tr('압축 항목', 'Archive entries'), String(Object.keys(doc.files).length)])
  info.push([tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)])
  const toolbarInfo = [`${doc.width} × ${doc.height}`, tr(`레이어 ${layerCount}개`, `${layerCount} layer${layerCount === 1 ? '' : 's'}`), 'OpenRaster', formatBytes(ctx.bytes.byteLength)].join(' · ')
  const { showLayered } = await import('./gimp/layered-view.ts')
  if (signal.aborted) return
  showLayered(ctx, { width: doc.width, height: doc.height, layers, info, notes, toolbarInfo, stored })
}
