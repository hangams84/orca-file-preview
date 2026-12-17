/** HEIC / HEIF (and AVIF in a HEIF container): the browser's own decoder first (Safari and the iOS
 *  clients decode HEIC; Chromium decodes AVIF), otherwise libheif in a worker (vendor/libheif, LGPL-3.0,
 *  a separate replaceable file). Grid images, rotation and mirroring, alpha, further top-level
 *  images, thumbnails and auxiliary images (depth, gain maps) are offered in a picker; an information
 *  view lists the container (brands, items, colour, bit depth) and the EXIF data. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, objectUrl } from '../core/ui.ts'
import { loadImage } from './media/image-view.ts'
import { collapsible, kvTable, note } from './prop/view.ts'
import { exifSource, exifSummary, GPS_NAMES, tagRows } from './raster/exif.ts'
import {
  auxKind,
  bitDepth,
  colourOf,
  gridSize,
  HeifError,
  hevcConfig,
  itemData,
  NCLX_MATRIX,
  NCLX_PRIMARIES,
  NCLX_TRANSFER,
  parseHeif,
  standaloneItem,
  type HeifInfo,
  type Item
} from './raster/heif.ts'
import { readTiff, type Tiff } from './raster/tiff.js'
import { createRasterStage, infoSection, showProgress, type Rgba8 } from './raster/view.ts'

interface Entry {
  label: string
  item: Item
  kind: 'image' | 'thumbnail' | 'aux'
  /** Position among the top-level images (libheif's list), for kind 'image'. */
  index: number
}

type Decoded = { kind: 'element'; el: HTMLElement; width: number; height: number; by: string } | { kind: 'pixels'; img: Rgba8; by: string }

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { bytes, tr, toolbar, signal, root } = ctx
  let info: HeifInfo
  try {
    info = parseHeif(bytes)
  } catch (e) {
    if (e instanceof HeifError) throw new PreviewError(e.code, tr(e.ko, e.message))
    throw e
  }
  if (!info.images.length) {
    throw new PreviewError('heif-no-image', tr('이 HEIF 파일에는 이미지 항목이 없습니다.', 'This HEIF file contains no image item.'))
  }
  const exif = readExif(bytes, info)
  const primary = info.images.find((it) => it.id === info.primaryId) ?? info.images[0]

  // ---- picker entries ----------------------------------------------------------------------------
  const size = (it: Item) => {
    const g = gridSize(bytes, info, it)
    const w = it.width || g?.width || 0
    const hh = it.height || g?.height || 0
    const turned = it.rotation % 2 === 1
    return w && hh ? (turned ? `${hh}×${w}` : `${w}×${hh}`) : ''
  }
  const entries: Entry[] = info.images.map((it, i) => ({
    label: `${it === primary ? tr('기본 이미지', 'Primary image') : tr(`이미지 ${i + 1}`, `Image ${i + 1}`)} ${size(it)}`,
    item: it,
    kind: 'image',
    index: i
  }))
  for (const it of info.thumbnails) entries.push({ label: `${tr('썸네일', 'Thumbnail')} ${size(it)}`, item: it, kind: 'thumbnail', index: -1 })
  for (const it of info.auxiliary) {
    const k = auxKind(it)
    if (k === 'alpha') continue // already combined into its image
    const name = k === 'depth' ? tr('깊이 맵', 'Depth map') : k === 'gainmap' ? tr('HDR 게인 맵', 'HDR gain map') : tr('보조 이미지', 'Auxiliary image')
    entries.push({ label: `${name} ${size(it)}`, item: it, kind: 'aux', index: -1 })
  }

  // ---- decoders ------------------------------------------------------------------------------------
  let worker: Worker | null = null
  let queue: Promise<unknown> = Promise.resolve()
  const sentKeys = new Set<string>()
  const engineBase = new URL('../../vendor/libheif/', import.meta.url).href
  const viaLibheif = (key: string, file: () => Uint8Array, index: number | 'primary', onStage: (s: string) => void): Promise<Rgba8> => {
    const run = () =>
      new Promise<Rgba8>((resolve, reject) => {
        if (!worker) {
          try {
            worker = new Worker(new URL('./raster/heif-worker.js', import.meta.url))
          } catch (e) {
            reject(new Error(tr('HEIF 디코더를 시작할 수 없습니다.', 'The HEIF decoder could not be started.')))
            return
          }
        }
        const w = worker
        const onAbort = () => {
          w.terminate()
          reject(new DOMException('aborted', 'AbortError'))
        }
        signal.addEventListener('abort', onAbort, { once: true })
        w.onmessage = (e: MessageEvent) => {
          const d = e.data
          if (d.images) {
            onStage(tr('HEVC 디코딩 중…', 'Decoding HEVC…'))
            return
          }
          signal.removeEventListener('abort', onAbort)
          if (d.error) reject(new Error(d.error))
          else resolve({ width: d.result.width, height: d.result.height, data: new Uint8ClampedArray(d.result.data) })
        }
        w.onerror = (e) => {
          e.preventDefault()
          signal.removeEventListener('abort', onAbort)
          worker = null
          sentKeys.clear()
          reject(new Error(tr('HEIF 디코더를 불러오지 못했습니다.', 'The HEIF decoder could not be loaded.')))
        }
        const msg: { key: string; index: number | 'primary'; base: string; bytes?: ArrayBuffer } = { key, index, base: engineBase }
        if (!sentKeys.has(key)) {
          sentKeys.clear() // the worker keeps one file at a time
          sentKeys.add(key)
          msg.bytes = file().slice().buffer
          w.postMessage(msg, [msg.bytes])
        } else w.postMessage(msg)
      })
    const p = queue.then(run, run)
    queue = p.catch(() => {})
    return p
  }

  /** The browser's own decoder (WebKit: HEIC; Chromium: AVIF). */
  const native = async (data: Uint8Array, mime: string): Promise<HTMLImageElement | null> => {
    try {
      const img = await Promise.race([
        loadImage(objectUrl(data, mime, signal)),
        new Promise<null>((r) => setTimeout(() => r(null), 8000))
      ])
      return img && img.naturalWidth > 0 ? img : null
    } catch {
      return null
    }
  }

  let nativeTried = false
  let nativeOk = false
  const cache = new Map<Entry, Decoded>()
  const decode = async (entry: Entry, onStage: (s: string) => void): Promise<Decoded> => {
    const hit = cache.get(entry)
    if (hit) return hit
    let out: Decoded
    const it = entry.item
    if (it.type === 'jpeg') {
      const img = await native(itemData(bytes, info, it), 'image/jpeg')
      if (!img) throw new Error(tr('JPEG 항목을 풀 수 없습니다.', 'The JPEG item cannot be decoded.'))
      out = { kind: 'element', el: img, width: img.naturalWidth, height: img.naturalHeight, by: tr('브라우저 (JPEG)', 'browser (JPEG)') }
    } else if (entry.kind === 'image' && it === primary && !nativeTried) {
      nativeTried = true
      onStage(tr('브라우저 디코더로 여는 중…', 'Trying the browser’s decoder…'))
      const img = await native(bytes, info.avif ? 'image/avif' : 'image/heic')
      if (img) {
        nativeOk = true
        out = { kind: 'element', el: img, width: img.naturalWidth, height: img.naturalHeight, by: tr('브라우저 내장 디코더', 'the browser’s own decoder') }
      } else out = await fromLibheif(entry, onStage)
    } else out = await fromLibheif(entry, onStage)
    cache.set(entry, out)
    return out
  }
  const fromLibheif = async (entry: Entry, onStage: (s: string) => void): Promise<Decoded> => {
    onStage(tr('HEIF 디코더(libheif) 불러오는 중…', 'Loading the HEIF decoder (libheif)…'))
    const it = entry.item
    let img: Rgba8
    if (entry.kind === 'image') {
      // libheif lists the top-level images in file (item id) order, the primary flagged
      const index: number | 'primary' = it === primary ? 'primary' : [...info.images].sort((a, b) => a.id - b.id).indexOf(it)
      img = await viaLibheif('file', () => bytes, index, onStage)
    } else {
      img = await viaLibheif(`item-${it.id}`, () => standaloneItem(bytes, info, it), 'primary', onStage)
    }
    return { kind: 'pixels', img, by: 'libheif (WebAssembly)' }
  }
  // ---- view ------------------------------------------------------------------------------------------
  const stage = createRasterStage(ctx)
  let current = entries[0]
  let view: 'image' | 'info' = 'image'
  let lastBy = ''
  let seq = 0
  const draw = async () => {
    const my = ++seq
    if (view === 'info') {
      toolbar.info(summary())
      stage.showPanel(infoPanel())
      return
    }
    const entry = current
    let progress: ((f: number | null, l?: string) => void) | null = null
    if (!cache.has(entry)) {
      progress = showProgress(root, tr('여는 중…', 'Opening…'))
      progress(null)
    }
    try {
      const d = await decode(entry, (s) => progress?.(null, s))
      if (my !== seq || signal.aborted) return
      lastBy = d.by
      if (d.kind === 'element') stage.showElement(d.el, d.width, d.height)
      else stage.showPixels(d.img)
      const w = d.kind === 'element' ? d.width : d.img.width
      const hh = d.kind === 'element' ? d.height : d.img.height
      document.body.dataset.heifDecoder = d.kind === 'element' && entry.item === primary ? 'native' : 'libheif'
      toolbar.info([`${w} × ${hh}`, entry.label.replace(/\s+\S+×\S+$/, ''), summary()].join(' · '))
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || signal.aborted) return
      if (my !== seq) return
      if (entry === entries[0]) throw decodeFailure(e as Error)
      stage.showPanel(note((e as Error).message, 'warn'))
    }
  }
  const decodeFailure = (e: Error) =>
    new PreviewError(
      'heif-decode',
      tr(
        `이 HEIF 이미지를 풀 수 없습니다: ${e.message}. 브라우저에 HEIC 디코더가 없고, 내장 디코더(libheif)도 이 파일을 읽지 못했습니다.`,
        `This HEIF image cannot be decoded: ${e.message}. The browser has no HEIC decoder and the bundled decoder (libheif) could not read the file either.`
      )
    )
  const summary = () => {
    const parts = [info.avif ? 'AVIF' : 'HEIF', tr(`이미지 ${info.images.length}개`, `${info.images.length} image${info.images.length > 1 ? 's' : ''}`), formatBytes(bytes.byteLength)]
    return parts.join(' · ')
  }

  // ---- toolbar ---------------------------------------------------------------------------------------
  const viewSel = toolbar.select(
    tr('보기', 'View'),
    [
      { value: 'image', label: tr('이미지', 'Image') },
      { value: 'info', label: tr('정보', 'Info') }
    ],
    (v) => {
      view = v as 'image' | 'info'
      void draw()
    }
  )
  viewSel.value = 'image'
  if (entries.length > 1) {
    toolbar.select(
      tr('이미지 선택', 'Image'),
      entries.map((e, i) => ({ value: String(i), label: e.label })),
      (v) => {
        current = entries[Number(v)]
        view = 'image'
        viewSel.value = 'image'
        void draw()
      }
    )
  }

  // ---- information -----------------------------------------------------------------------------------
  const infoPanel = () => {
    const box = h('div')
    const it = primary
    const grid = gridSize(bytes, info, it)
    // a grid's codec, colour and depth properties sit on its tiles
    const coded = it.type === 'grid' ? info.items.find((x) => x.id === it.refs.find((r) => r.type === 'dimg')?.to[0]) ?? it : it
    const colourItem = colourOf(bytes, it).kind !== 'none' ? colourOf(bytes, it) : colourOf(bytes, coded)
    const depth = bitDepth(bytes, it) ?? bitDepth(bytes, coded)
    const hevc = hevcConfig(bytes, coded)
    const alpha = info.auxiliary.some((a) => auxKind(a) === 'alpha' && a.refs.some((r) => r.type === 'auxl' && r.to.includes(it.id)))
    const rot = it.rotation ? tr(`${it.rotation * 90}° 반시계`, `${it.rotation * 90}° counter-clockwise`) : null
    const mir = it.mirror != null ? (it.mirror === 0 ? tr('좌우 반전', 'mirrored left-right') : tr('상하 반전', 'mirrored top-bottom')) : null
    let colourText: string | null = null
    if (colourItem.kind === 'nclx') {
      colourText = `nclx · ${NCLX_PRIMARIES[colourItem.primaries!] ?? colourItem.primaries} · ${NCLX_TRANSFER[colourItem.transfer!] ?? colourItem.transfer} · ${NCLX_MATRIX[colourItem.matrix!] ?? colourItem.matrix}${colourItem.fullRange ? tr(' · 전체 범위', ' · full range') : ''}`
    } else if (colourItem.kind === 'icc') colourText = `ICC${colourItem.iccName ? ` “${colourItem.iccName}”` : ''} · ${formatBytes(colourItem.iccSize ?? 0)}`
    box.append(
      infoSection(tr('이미지', 'Image'), [
        [tr('형식', 'Format'), `${info.avif ? 'AVIF' : 'HEIF'} · ${tr('주 브랜드', 'major brand')} ${info.major} · ${tr('호환', 'compatible')} ${info.compatible.join(', ')}`],
        [tr('크기', 'Dimensions'), size(it) || null],
        [tr('기본 항목', 'Primary item'), `#${info.primaryId} (${it.type}${it.name ? ` “${it.name}”` : ''})`],
        [tr('타일 격자', 'Tile grid'), grid ? `${grid.cols} × ${grid.rows} ${tr('타일', 'tiles')} → ${grid.width} × ${grid.height}` : null],
        [tr('코덱', 'Codec'), hevc ? `HEVC ${hevc.profile} · ${hevc.chroma}` : coded.type === 'av01' ? 'AV1' : coded.type],
        [tr('비트 깊이', 'Bit depth'), depth ? depth.join('/') : null],
        [tr('색 정보', 'Colour'), colourText],
        [tr('알파', 'Alpha'), alpha ? tr('있음 (보조 이미지)', 'yes (auxiliary image)') : null],
        [tr('회전', 'Rotation'), rot],
        [tr('반전', 'Mirror'), mir],
        [tr('이미지 수', 'Images'), `${info.images.length}${info.thumbnails.length ? tr(` · 썸네일 ${info.thumbnails.length}`, ` · ${info.thumbnails.length} thumbnail(s)`) : ''}${info.auxiliary.length ? tr(` · 보조 ${info.auxiliary.length}`, ` · ${info.auxiliary.length} auxiliary`) : ''}`],
        [tr('메타데이터', 'Metadata'), [info.exif.length ? 'EXIF' : '', info.xmp.length ? 'XMP' : ''].filter(Boolean).join(', ') || null],
        [tr('디코더', 'Decoder'), lastBy || null],
        [tr('파일 크기', 'File size'), formatBytes(bytes.byteLength)]
      ])
    )
    if (exif) {
      const src = exifSource(exif)
      box.append(infoSection('EXIF', exifSummary(src, tr)))
      const ori = src.ifd0?.entries.get(274)?.values?.[0]
      if (ori && ori > 1) box.append(note(tr('EXIF 방향 값은 HEIF에서는 참고용입니다. 회전·반전은 이미지 속성(irot/imir)으로 적용합니다.', 'In HEIF the EXIF orientation is informative only; rotation and mirroring come from the image properties (irot/imir).')))
    }
    const rows: [string, string][] = info.items.map((x) => {
      const roles: string[] = []
      if (x.id === info.primaryId) roles.push(tr('기본', 'primary'))
      if (info.thumbnails.includes(x)) roles.push(tr('썸네일', 'thumbnail'))
      if (info.auxiliary.includes(x)) roles.push(auxKind(x))
      if (x.hidden) roles.push(tr('숨김', 'hidden'))
      const len = x.extents.reduce((s, e) => s + e.length, 0)
      return [`#${x.id} ${x.type}`, [x.width && x.height ? `${x.width}×${x.height}` : '', roles.join(', '), x.contentType, formatBytes(len)].filter(Boolean).join(' · ')]
    })
    box.append(h('h3', undefined, tr('항목', 'Items')), collapsible(tr(`항목 ${rows.length}개`, `${rows.length} items`), kvTable(rows), rows.length <= 12))
    if (exif) {
      const src = exifSource(exif)
      const all = h('div')
      const dirs: [string, ReturnType<typeof tagRows>][] = [['IFD0', tagRows(src.ifd0)]]
      if (src.exif) dirs.push(['EXIF', tagRows(src.exif)])
      if (src.gps) dirs.push(['GPS', tagRows(src.gps, GPS_NAMES)])
      for (const [name, r] of dirs) all.append(collapsible(`${name} · ${r.length}`, kvTable(r)))
      box.append(h('h3', undefined, tr('모든 EXIF 태그', 'All EXIF tags')), all)
    }
    return box
  }

  await draw()
  if (nativeOk) document.body.dataset.heifDecoder = 'native'
  return () => (worker as Worker | null)?.terminate()
}

/** The EXIF block of the first Exif item (4-byte offset to the TIFF header, then the TIFF data). */
function readExif(b: Uint8Array, info: HeifInfo): Tiff | null {
  const it = info.exif[0]
  if (!it) return null
  try {
    const d = itemData(b, info, it)
    const off = ((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0
    let p = 4 + off
    // tolerate writers that leave "Exif\0\0" before the header or give no offset
    if (!(d[p] === 0x49 || d[p] === 0x4d)) {
      const i = d.findIndex((v, k) => k < 64 && (v === 0x49 || v === 0x4d) && d[k + 1] === v && (d[k + 2] === 42 || d[k + 3] === 42))
      if (i < 0) return null
      p = i
    }
    return readTiff(d.subarray(p))
  } catch {
    return null
  }
}
