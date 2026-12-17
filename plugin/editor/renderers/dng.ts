/** Adobe Digital Negative (.dng): the embedded preview (largest JPEG or RGB preview) and a development
 *  of the raw data (raster/dng.js in a worker: lossless JPEG or uncompressed CFA / LinearRaw, black and
 *  white levels, white balance, colour matrices to sRGB, bilinear demosaic, default crop), with the
 *  TIFF Orientation applied to both; an information view lists the DNG, raw and EXIF tags. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, objectUrl } from '../core/ui.ts'
import { loadImage } from './media/image-view.ts'
import { collapsible, kvTable, note } from './prop/view.ts'
import { DNG, locateImages, rawSummary, readRgbPreview, type DngPreview } from './raster/dng.js'
import { compressionName, exifSource, exifSummary, GPS_NAMES, illuminantName, ORIENTATION, photometricName, tagRows } from './raster/exif.ts'
import { num, nums, readTiff, TAG, text, TiffError, type Tiff } from './raster/tiff.js'
import { createRasterStage, infoSection, orient, showProgress, type Rgba8 } from './raster/view.ts'

interface DevResult {
  img: Rgba8
  notes: string[]
  colour: { matrix: number[][]; source: string; illuminant: number }
  wb: number[]
  baseline: number
  half: boolean
  missing: number
}

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { bytes, tr, toolbar, signal, root } = ctx
  let tiff: Tiff
  try {
    tiff = readTiff(bytes)
  } catch (e) {
    if (e instanceof TiffError) throw new PreviewError(e.code, tr(e.ko, e.message))
    throw e
  }
  const { raw, previews } = locateImages(bytes, tiff)
  if (!raw && !previews.length) {
    throw new PreviewError('dng-empty', tr('이 파일에서 raw 이미지도 미리보기 이미지도 찾지 못했습니다. 손상되었거나 DNG가 아닌 TIFF일 수 있습니다.', 'Neither a raw image nor a preview image was found in this file. It may be damaged, or a TIFF that is not a DNG.'))
  }
  const ifd0 = tiff.ifds[0]
  const orientation = num(ifd0, TAG.Orientation, 1)
  const stage = createRasterStage(ctx)
  type View = 'preview' | 'raw' | 'info'
  // the embedded preview first (instant), unless it is only a small thumbnail of the raw image
  const big = previews[0]
  const rawLong = raw ? Math.max(num(raw, TAG.ImageWidth, 0), num(raw, TAG.ImageLength, 0)) : 0
  const previewLong = big ? Math.max(big.width, big.height) : 0
  let view: View = big && (!raw || (previewLong >= 256 && previewLong * 3 >= rawLong)) ? 'preview' : 'raw'
  let previewIndex = 0
  let exposure = 0

  // ---- previews ----------------------------------------------------------------------------------
  const previewCache = new Map<number, Rgba8 | Error>()
  const decodePreview = async (i: number): Promise<Rgba8> => {
    const hit = previewCache.get(i)
    if (hit instanceof Error) throw hit
    if (hit) return hit
    const p = previews[i]
    try {
      let img: Rgba8
      if (p.kind === 'rgb') img = readRgbPreview(bytes, p.ifd)
      else {
        const el = await loadImage(objectUrl(bytes.subarray(p.offset, p.offset + p.length), 'image/jpeg', signal))
        const c = h('canvas')
        c.width = el.naturalWidth
        c.height = el.naturalHeight
        const g = c.getContext('2d')!
        g.drawImage(el, 0, 0)
        img = { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data }
      }
      const out = orient(img, orientation)
      previewCache.set(i, out)
      return out
    } catch (e) {
      const err = new Error(tr('내장 미리보기 JPEG를 풀 수 없습니다.', 'The embedded preview JPEG cannot be decoded.'))
      previewCache.set(i, err)
      void e
      throw err
    }
  }

  // ---- raw development ---------------------------------------------------------------------------
  const devCache = new Map<number, DevResult>()
  let rawError: string | null = null
  let worker: Worker | null = null
  let sentBytes = false
  const developOnce = (ev: number, onProgress: (f: number) => void): Promise<DevResult> =>
    new Promise((resolve, reject) => {
      const done = (r: { width: number; height: number; data: ArrayBuffer; notes: string[]; colour: DevResult['colour']; wb: number[]; baseline: number; half: boolean; missing: number }) => {
        const img = orient({ width: r.width, height: r.height, data: new Uint8ClampedArray(r.data) }, orientation)
        resolve({ img, notes: r.notes, colour: r.colour, wb: r.wb, baseline: r.baseline, half: r.half, missing: r.missing })
      }
      const mainThread = async () => {
        // no module workers: develop here (the page is busy meanwhile)
        const m = await import('./raster/dng.js')
        const t = readTiff(bytes)
        const s = await m.readRawSamples(bytes, t, raw!, (f) => onProgress(0.4 * f))
        const d = m.develop(s, t.ifds[0], raw!, { exposure: ev }, (f) => onProgress(0.4 + 0.6 * f))
        done({ ...d, data: d.data.buffer as ArrayBuffer, missing: s.missing })
      }
      if (!worker) {
        try {
          worker = new Worker(new URL('./raster/dng-worker.js', import.meta.url), { type: 'module' })
        } catch {
          mainThread().catch(reject)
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
        if (d.progress != null) return onProgress(d.progress)
        signal.removeEventListener('abort', onAbort)
        if (d.error) reject(new PreviewError(d.error.code, tr(d.error.ko, d.error.message)))
        else done(d.result)
      }
      w.onerror = (e) => {
        signal.removeEventListener('abort', onAbort)
        e.preventDefault()
        worker = null
        sentBytes = false
        mainThread().catch(reject)
      }
      // a copy: the preview never hands its own buffer away
      const msg: { exposure: number; bytes?: ArrayBuffer } = { exposure: ev }
      if (!sentBytes) {
        msg.bytes = bytes.slice().buffer
        sentBytes = true
        w.postMessage(msg, [msg.bytes])
      } else w.postMessage(msg)
    })
  let pending: Promise<DevResult> | null = null
  const developed = async (onProgress: (f: number) => void): Promise<DevResult> => {
    const hit = devCache.get(exposure)
    if (hit) return hit
    while (pending) await pending.catch(() => {})
    const again = devCache.get(exposure)
    if (again) return again
    const ev = exposure
    pending = developOnce(ev, onProgress)
    try {
      const r = await pending
      devCache.set(ev, r)
      return r
    } finally {
      pending = null
    }
  }
  signal.addEventListener('abort', () => (worker as Worker | null)?.terminate(), { once: true })

  // ---- drawing -----------------------------------------------------------------------------------
  const summary = () => {
    const make = text(ifd0, TAG.Make)
    const model = text(ifd0, TAG.Model) ?? text(ifd0, DNG.UniqueCameraModel)
    return [make && model && !model.startsWith(make) ? `${make} ${model}` : model ?? make, formatBytes(bytes.byteLength)].filter(Boolean).join(' · ')
  }
  let drawSeq = 0
  const draw = async () => {
    const seq = ++drawSeq
    document.body.dataset.dngView = view
    if (view === 'info') {
      toolbar.info(summary())
      stage.showPanel(infoPanel())
      return
    }
    if (view === 'preview') {
      const p = previews[previewIndex]
      try {
        const img = await decodePreview(previewIndex)
        if (seq !== drawSeq || signal.aborted) return
        stage.showPixels(img)
        toolbar.info([tr(`미리보기 ${img.width} × ${img.height}`, `Preview ${img.width} × ${img.height}`), p.kind === 'jpeg' ? 'JPEG' : 'RGB', summary()].join(' · '))
      } catch (e) {
        if (seq !== drawSeq) return
        stage.showPanel(note((e as Error).message, 'warn'))
      }
      return
    }
    // raw
    if (!raw) {
      stage.showPanel(note(tr('이 파일에는 raw 이미지가 없습니다 (미리보기만 있음).', 'This file has no raw image (only previews).'), 'warn'))
      return
    }
    if (rawError) {
      stage.showPanel(note(rawError, 'warn'))
      return
    }
    const cached = devCache.get(exposure)
    let set: ((f: number | null, label?: string) => void) | null = null
    if (!cached) set = showProgress(root, tr('raw 데이터를 현상하는 중…', 'Developing the raw data…'))
    try {
      const r = await developed((f) => set?.(f))
      if (seq !== drawSeq || signal.aborted) return
      stage.showPixels(r.img)
      document.body.dataset.dngRaw = 'ready'
      const parts = [tr(`raw 현상 ${r.img.width} × ${r.img.height}`, `Raw ${r.img.width} × ${r.img.height}`)]
      if (r.half) parts.push(tr('½ 크기', 'half size'))
      if (r.missing) parts.push(tr(`⚠ 읽지 못한 조각 ${r.missing}개`, `⚠ ${r.missing} unreadable tiles`))
      parts.push(summary())
      toolbar.info(parts.join(' · '))
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || signal.aborted) return
      rawError = (e as PreviewError).hint ?? (e as Error).message
      document.body.dataset.dngRaw = 'error'
      if (seq === drawSeq) stage.showPanel(note(rawError, 'warn'))
    }
  }

  // ---- toolbar -----------------------------------------------------------------------------------
  const views: { value: View; label: string }[] = []
  if (previews.length) views.push({ value: 'preview', label: tr('내장 미리보기', 'Embedded preview') })
  if (raw) views.push({ value: 'raw', label: tr('raw 현상', 'Raw development') })
  views.push({ value: 'info', label: tr('정보', 'Info') })
  const viewSel = toolbar.select(tr('보기', 'View'), views, (v) => {
    view = v as View
    void draw()
  })
  viewSel.value = view
  viewSel.classList.add('fp-dng-view')
  if (previews.length > 1) {
    toolbar.select(
      tr('미리보기 선택', 'Preview image'),
      previews.map((p, i) => ({ value: String(i), label: `${p.width && p.height ? `${p.width}×${p.height}` : tr('썸네일', 'thumbnail')} ${p.kind === 'jpeg' ? 'JPEG' : 'RGB'}` })),
      (v) => {
        previewIndex = Number(v)
        view = 'preview'
        viewSel.value = view
        void draw()
      }
    )
  }
  if (raw) {
    const ev = toolbar.select(
      tr('raw 노출', 'Raw exposure'),
      [-2, -1, 0, 1, 2].map((e) => ({ value: String(e), label: `EV ${e > 0 ? '+' : ''}${e}` })),
      (v) => {
        exposure = Number(v)
        view = 'raw'
        viewSel.value = view
        void draw()
      }
    )
    ev.value = '0'
  }

  // ---- information -------------------------------------------------------------------------------
  const infoPanel = () => {
    const box = h('div')
    const ver = nums(ifd0, DNG.DNGVersion)
    box.append(
      infoSection(tr('파일', 'File'), [
        [tr('형식', 'Format'), ver ? `DNG ${ver.slice(0, 4).join('.')}` : tr('TIFF (DNG 버전 태그 없음)', 'TIFF (no DNG version tag)')],
        [tr('카메라 모델', 'Camera model'), text(ifd0, DNG.UniqueCameraModel)],
        [tr('바이트 순서', 'Byte order'), tiff.le ? 'II (little endian)' : 'MM (big endian)'],
        [tr('방향', 'Orientation'), `${orientation} (${ORIENTATION[orientation] ?? '?'})`],
        [tr('파일 크기', 'File size'), formatBytes(bytes.byteLength)],
        [tr('경고', 'Warnings'), tiff.warnings.length ? tiff.warnings.slice(0, 5).join('; ') : null]
      ])
    )
    if (raw) {
      const s = rawSummary(raw)
      const r = devCache.get(exposure)
      box.append(
        infoSection(tr('raw 이미지', 'Raw image'), [
          [tr('크기', 'Size'), `${s.width} × ${s.height}`],
          [tr('종류', 'Kind'), photometricName(s.photometric)],
          [tr('컬러 필터 배열', 'Colour filter array'), s.cfa],
          [tr('샘플', 'Samples'), `${s.spp} × ${s.bits} bit`],
          [tr('압축', 'Compression'), `${compressionName(s.compression)}${s.tiled ? tr(' · 타일', ' · tiles') : tr(' · 스트립', ' · strips')}`],
          [tr('블랙 레벨', 'Black level'), s.black ? s.black.slice(0, 8).map((v) => +v.toFixed(2)).join(' ') : null],
          [tr('화이트 레벨', 'White level'), s.white ? s.white.join(' ') : null],
          [tr('선형화 표', 'Linearization table'), s.linearization ? tr(`${s.linearization}개 값`, `${s.linearization} entries`) : null],
          [tr('유효 영역', 'Active area'), s.activeArea ? s.activeArea.join(', ') : null],
          [tr('기본 자르기', 'Default crop'), s.cropOrigin && s.cropSize ? `${s.cropOrigin.join(', ')} · ${s.cropSize.map((v) => Math.round(v)).join(' × ')}` : null],
          [tr('적용하지 않은 처리', 'Not applied'), s.opcodes.length ? tr(`OpcodeList${s.opcodes.join(', ')} (렌즈 보정 등)`, `OpcodeList${s.opcodes.join(', ')} (lens corrections etc.)`) : null]
        ])
      )
      const neutral = nums(raw, DNG.AsShotNeutral) ?? nums(ifd0, DNG.AsShotNeutral)
      box.append(
        infoSection(tr('색', 'Colour'), [
          [tr('보정 광원', 'Calibration illuminants'), [num(ifd0, DNG.CalibrationIlluminant1), num(ifd0, DNG.CalibrationIlluminant2)].filter((v) => v != null).map((v) => illuminantName(v!)).join(', ') || null],
          [tr('촬영 시 중성점', 'As-shot neutral'), neutral ? neutral.map((v) => v.toFixed(4)).join(' ') : null],
          [tr('기준 노출', 'Baseline exposure'), num(ifd0, DNG.BaselineExposure) != null ? `${num(ifd0, DNG.BaselineExposure)!.toFixed(2)} EV` : null],
          [tr('프로필', 'Profile'), text(ifd0, DNG.ProfileName)],
          [tr('현상에 쓴 행렬', 'Matrix used'), r ? `${r.colour.source}${r.colour.illuminant ? ` (${illuminantName(r.colour.illuminant)})` : ''}` : tr('(raw 보기에서 현상한 뒤 표시)', '(shown after the raw view has developed)')],
          [tr('화이트 밸런스 배율', 'White balance multipliers'), r ? r.wb.map((v) => v.toFixed(3)).join(' ') : null],
          [tr('메모', 'Notes'), r && r.notes.length ? r.notes.join('; ') : null]
        ])
      )
    }
    if (previews.length) {
      box.append(
        infoSection(
          tr('미리보기 이미지', 'Preview images'),
          previews.map((p, i): [string, string] => [`#${i + 1}`, `${p.width && p.height ? `${p.width} × ${p.height}` : tr('크기 미상', 'size unknown')} · ${p.kind === 'jpeg' ? 'JPEG' : 'RGB'} · ${formatBytes(p.length)}`])
        )
      )
    }
    const ex = exifSource(tiff)
    box.append(infoSection('EXIF', exifSummary(ex, tr)))
    const all = h('div')
    const dirs: [string, ReturnType<typeof tagRows>][] = [['IFD0', tagRows(ifd0)]]
    if (raw && raw !== ifd0) dirs.push([tr('raw 디렉터리', 'Raw directory'), tagRows(raw)])
    if (ex.exif) dirs.push(['EXIF', tagRows(ex.exif)])
    if (ex.gps) dirs.push(['GPS', tagRows(ex.gps, GPS_NAMES)])
    for (const [name, rows] of dirs) all.append(collapsible(`${name} · ${rows.length}`, kvTable(rows)))
    box.append(h('h3', undefined, tr('모든 태그', 'All tags')), all)
    return box
  }

  await draw()
  return () => worker?.terminate()
}
