/** DirectDraw Surface textures (.dds): DX9 and DX10 headers, BC1-BC7 (incl. BC6H HDR, tone-mapped),
 *  common uncompressed and float formats, mip levels, cube maps (cross layout or one face), texture
 *  arrays and volume slices, a channel view (RGB, alpha, single channels) and a Z rebuild for
 *  two-channel normal maps. Decoding (raster/bc.ts, raster/dds.ts) runs on demand per surface. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { ALPHA_MODES, DdsError, decodeDdsSurface, FACE_NAMES, parseDds, reconstructZ, type DdsInfo, type DdsSurface, type DecodedSurface } from './raster/dds.ts'
import { channelView, createRasterStage, floatRange, infoSection, toneMap, type ChannelMode, type Rgba8 } from './raster/view.ts'

export async function render(ctx: PreviewContext): Promise<void> {
  const { bytes, tr, toolbar, signal } = ctx
  let info: DdsInfo
  try {
    info = parseDds(bytes)
  } catch (e) {
    if (e instanceof DdsError) throw new PreviewError(e.code, tr(e.ko, e.message))
    throw e
  }
  // let the spinner paint before the first decode
  await new Promise((r) => setTimeout(r, 0))
  if (signal.aborted) return

  const f = info.format
  const layers = info.arraySize
  const state = {
    view: 'image' as 'image' | 'info',
    mip: 0,
    face: info.cube ? -2 : -1, // -2: cross layout
    layer: 0, // array element (a cube counts once)
    slice: 0,
    channel: 'rgba' as ChannelMode,
    exposure: 0,
    curve: 'reinhard' as 'reinhard' | 'clamp',
    normalZ: f.twoChannel
  }
  const cache = new Map<DdsSurface, DecodedSurface>()
  const decode = (s: DdsSurface) => {
    let d = cache.get(s)
    if (!d) {
      d = decodeDdsSurface(bytes, info, s)
      if (cache.size > 48) cache.clear()
      cache.set(s, d)
    }
    return d
  }
  const surface = (face: number, mip: number, slice: number) => {
    const layerIndex = info.cube ? state.layer * info.faces.length + Math.max(0, info.faces.indexOf(face)) : state.layer
    return info.surfaces.find((s) => s.layer === layerIndex && s.mip === mip && s.slice === slice) ?? null
  }
  const available = (s: DdsSurface | null) => !!s && s.offset < bytes.length

  /** 8-bit RGBA of a decoded surface with tone mapping, Z rebuild and the channel view applied. */
  const present = (d: DecodedSurface): Uint8ClampedArray => {
    let px = d.hdr ? toneMap(d.data as Float32Array, state.exposure, state.curve) : (d.data as Uint8ClampedArray)
    if (state.normalZ && f.twoChannel) px = reconstructZ(px)
    return channelView(px, state.channel)
  }

  // small textures are fitted up to the window (pixelated)
  const stage = createRasterStage(ctx, { upscale: true })

  const draw = () => {
    if (state.view === 'info') {
      stage.showPanel(infoPanel())
      return
    }
    const mipW = Math.max(1, info.width >> state.mip)
    const mipH = Math.max(1, info.height >> state.mip)
    let truncated = false
    let img: Rgba8
    let range: { min: number; max: number } | null = null
    if (info.cube && state.face === -2) {
      // cross: +Y on top, −X +Z +X −Z across the middle, −Y below
      const pos: Record<number, [number, number]> = { 0: [2, 1], 1: [0, 1], 2: [1, 0], 3: [1, 2], 4: [1, 1], 5: [3, 1] }
      const W = mipW * 4
      const H = mipH * 3
      const out = new Uint8ClampedArray(W * H * 4)
      for (const face of info.faces) {
        const s = surface(face, state.mip, 0)
        if (!available(s)) {
          truncated = true
          continue
        }
        const d = decode(s!)
        truncated ||= d.truncated
        if (d.hdr) range = mergeRange(range, floatRange(d.data as Float32Array))
        const px = present(d)
        const [cx, cy] = pos[face]
        for (let y = 0; y < mipH; y++) out.set(px.subarray(y * mipW * 4, (y + 1) * mipW * 4), ((cy * mipH + y) * W + cx * mipW) * 4)
      }
      img = { width: W, height: H, data: out }
      stage.showPixels(img, { width: info.width * 4, height: info.height * 3 })
    } else {
      const s = surface(state.face, state.mip, state.slice)
      if (!available(s)) {
        stage.showPanel(h('p', 'fp-prop-note warn', tr('이 표면의 데이터가 파일에 없습니다 (파일이 잘렸습니다).', 'This surface is missing from the file (it is cut short).')))
        return
      }
      const d = decode(s!)
      truncated = d.truncated
      if (d.hdr) range = floatRange(d.data as Float32Array)
      img = { width: d.width, height: d.height, data: present(d) }
      stage.showPixels(img, { width: info.width, height: info.height })
    }
    const parts = [`${info.width} × ${info.height}${info.volume ? ` × ${info.depth}` : ''}`, f.name]
    if (state.mip > 0) parts.push(tr(`밉 ${state.mip}: ${mipW} × ${mipH}`, `mip ${state.mip}: ${mipW} × ${mipH}`))
    if (range) parts.push(tr(`값 ${range.min.toPrecision(3)}…${range.max.toPrecision(3)}`, `values ${range.min.toPrecision(3)}…${range.max.toPrecision(3)}`))
    parts.push(formatBytes(bytes.byteLength))
    if (truncated) parts.push(tr('⚠ 파일이 잘림', '⚠ file cut short'))
    toolbar.info(parts.join(' · '))
    document.body.dataset.ddsView = `${state.mip}/${state.face}/${state.layer}/${state.slice}/${state.channel}`
  }

  // ---- toolbar ---------------------------------------------------------------------------------
  toolbar.select(
    tr('보기', 'View'),
    [
      { value: 'image', label: tr('이미지', 'Image') },
      { value: 'info', label: tr('정보', 'Info') }
    ],
    (v) => {
      state.view = v as 'image' | 'info'
      draw()
    }
  )
  if (info.mips > 1) {
    toolbar.select(
      tr('밉맵 단계', 'Mip level'),
      Array.from({ length: info.mips }, (_, m) => ({ value: String(m), label: `${tr('밉', 'Mip')} ${m} · ${Math.max(1, info.width >> m)}×${Math.max(1, info.height >> m)}` })),
      (v) => {
        state.mip = Number(v)
        if (state.slice >= Math.max(1, info.depth >> state.mip)) state.slice = 0
        sliceSel && fillSlices()
        draw()
      }
    )
  }
  if (info.cube) {
    const sel = toolbar.select(
      tr('큐브맵 면', 'Cube face'),
      [{ value: '-2', label: tr('십자 펼침', 'Cross layout') }, ...info.faces.map((i) => ({ value: String(i), label: `${tr('면', 'Face')} ${FACE_NAMES[i]}` }))],
      (v) => {
        state.face = Number(v)
        draw()
      }
    )
    sel.value = '-2'
  }
  if (layers > 1) {
    toolbar.select(
      tr('배열 요소', 'Array element'),
      Array.from({ length: layers }, (_, i) => ({ value: String(i), label: `${info.cube ? tr('큐브', 'Cube') : tr('요소', 'Element')} ${i}` })),
      (v) => {
        state.layer = Number(v)
        draw()
      }
    )
  }
  let sliceSel: HTMLSelectElement | null = null
  const fillSlices = () => {
    if (!sliceSel) return
    const n = Math.max(1, info.depth >> state.mip)
    sliceSel.replaceChildren(
      ...Array.from({ length: n }, (_, i) => {
        const o = h('option', undefined, `${tr('깊이', 'Slice')} ${i + 1}/${n}`)
        o.value = String(i)
        return o
      })
    )
    sliceSel.value = String(state.slice)
  }
  if (info.volume) {
    sliceSel = toolbar.select(tr('볼륨 깊이 조각', 'Volume slice'), [], (v) => {
      state.slice = Number(v)
      draw()
    })
    fillSlices()
  }
  const channels: { value: ChannelMode; label: string }[] = [
    { value: 'rgba', label: tr('RGB + 알파', 'RGB + alpha') },
    { value: 'rgb', label: tr('RGB (알파 끔)', 'RGB (alpha off)') },
    { value: 'r', label: tr('R 채널', 'R channel') },
    { value: 'g', label: tr('G 채널', 'G channel') },
    { value: 'b', label: tr('B 채널', 'B channel') },
    { value: 'a', label: tr('알파 채널', 'Alpha channel') }
  ]
  const chSel = toolbar.select(tr('채널', 'Channel'), channels, (v) => {
    state.channel = v as ChannelMode
    draw()
  })
  chSel.value = state.channel
  if (f.hdr) {
    const ev = toolbar.select(
      tr('HDR 표시', 'HDR display'),
      [
        { value: 'reinhard:0', label: tr('톤 매핑 (Reinhard)', 'Tone map (Reinhard)') },
        ...[-4, -2, 0, 2, 4].map((e) => ({ value: `clamp:${e}`, label: tr(`자르기 · EV ${e > 0 ? '+' : ''}${e}`, `Clip · EV ${e > 0 ? '+' : ''}${e}`) }))
      ],
      (v) => {
        const [curve, e] = v.split(':')
        state.curve = curve as 'reinhard' | 'clamp'
        state.exposure = Number(e)
        draw()
      }
    )
    ev.value = 'reinhard:0'
  }
  if (f.twoChannel) {
    const btn = toolbar.button({
      label: tr('노멀 Z', 'Normal Z'),
      title: tr('두 채널 노멀맵: 파랑(Z)을 R·G에서 다시 계산해 보여 줍니다', 'Two-channel normal map: rebuild blue (Z) from red and green'),
      onClick: () => {
        state.normalZ = !state.normalZ
        btn.setAttribute('aria-pressed', String(state.normalZ))
        draw()
      }
    })
    btn.setAttribute('aria-pressed', String(state.normalZ))
  }

  // ---- info panel ------------------------------------------------------------------------------
  const infoPanel = () => {
    const box = h('div')
    const yes = tr('예', 'yes')
    box.append(
      infoSection(tr('텍스처', 'Texture'), [
        [tr('형식', 'Format'), f.name],
        [tr('헤더', 'Header'), info.dx10 ? `DX10 (DXGI_FORMAT ${info.dxgiFormat})` : `DX9${info.fourCC ? ` · FourCC ${JSON.stringify(info.fourCC)}` : ''}`],
        [tr('크기', 'Dimensions'), `${info.width} × ${info.height}${info.volume ? ` × ${info.depth}` : ''}`],
        [tr('밉맵 단계', 'Mip levels'), info.mips],
        [tr('큐브맵', 'Cube map'), info.cube ? `${yes} · ${info.faces.map((i) => FACE_NAMES[i]).join(' ')}` : null],
        [tr('배열 요소', 'Array elements'), info.arraySize > 1 ? info.arraySize : null],
        [tr('볼륨 깊이', 'Volume depth'), info.volume ? info.depth : null],
        [tr('색 공간', 'Colour space'), f.hdr ? tr('선형 HDR (화면용 톤 매핑)', 'linear HDR (tone-mapped for display)') : f.srgb ? 'sRGB' : tr('선형/미지정 (값 그대로 표시)', 'linear / unspecified (values shown as stored)')],
        [tr('부호 있는 값', 'Signed values'), f.signed ? tr('예 (−1…1을 0…255로 표시)', 'yes (−1…1 shown as 0…255)') : null],
        [tr('두 채널 노멀맵', 'Two-channel normal map'), f.twoChannel ? tr('R·G = X·Y, Z는 계산 가능', 'R·G = X·Y, Z can be rebuilt') : null],
        [tr('알파 모드', 'Alpha mode'), info.alphaMode != null ? ALPHA_MODES[info.alphaMode] ?? String(info.alphaMode) : null],
        [tr('데이터', 'Data'), `${formatBytes(info.expectedBytes - info.dataOffset)} (${tr('헤더', 'header')} ${info.dataOffset} B)`],
        [tr('파일 크기', 'File size'), `${formatBytes(info.fileBytes)}${info.fileBytes < info.expectedBytes ? tr(' — 잘림', ' — cut short') : info.fileBytes > info.expectedBytes ? tr(` — 뒤에 ${info.fileBytes - info.expectedBytes}바이트 더 있음`, ` — ${info.fileBytes - info.expectedBytes} extra bytes at the end`) : ''}`],
        ['Flags / Caps / Caps2', `0x${info.flags.toString(16)} / 0x${info.caps.toString(16)} / 0x${info.caps2.toString(16)}`]
      ])
    )
    const mipRows: [string, string][] = []
    for (let m = 0; m < info.mips; m++) {
      const s = info.surfaces.find((x) => x.mip === m)!
      mipRows.push([`${tr('밉', 'Mip')} ${m}`, `${s.width} × ${s.height}${info.volume ? ` × ${Math.max(1, info.depth >> m)}` : ''} · ${formatBytes(s.size)}${s.offset + s.size > bytes.length ? tr(' (잘림)', ' (cut short)') : ''}`])
    }
    box.append(infoSection(tr('밉맵', 'Mip chain'), mipRows))
    return box
  }

  draw()
}

function mergeRange(a: { min: number; max: number } | null, b: { min: number; max: number }) {
  return a ? { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) } : b
}
