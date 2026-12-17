/** Data view for NumPy arrays that hold spatial data: H × W numbers as an image with a colour map (depth
 *  maps: value range by percentile, NaN and optionally 0 as invalid, hover readout of row, column and value);
 *  H × W × 3|4 as an RGB(A) image; D × H × W integers or booleans as voxels in the 3D viewer with a cut
 *  slider, or any D × H × W numbers slice by slice; N × (3 + k) floats as a point cloud (the point-cloud
 *  viewer). Values are read through TensorInfo.read: large arrays by row or block ranges (the File Preview
 *  panel reads files of any size by range), so only what is shown is decoded. */
import type { PreviewContext, ThemeName, Toolbar } from '../../../core/types.ts'
import { decode, elementBytes } from '../dtype.ts'
import type { TensorInfo } from '../ir.ts'
import { el, fmtShape, type View } from './common.ts'
import { dataModes, type DataMode } from './data-kinds.ts'
import { categoryColor, fmtNum, gradientCss, lut, MAP_NAMES, percentileRange, type MapName } from '../../pointcloud/colormap.ts'

const CSS = `
.dv { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.dv-stage { position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; }
.dv-img { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.dv-img canvas { image-rendering: pixelated; image-rendering: crisp-edges; cursor: crosshair; touch-action: none;
  background: repeating-conic-gradient(rgba(127,127,127,.28) 0 25%, transparent 0 50%) 0 0 / 12px 12px; }
.dv-foot { flex: none; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; padding: 4px 8px; font-size: 12px; min-height: 26px;
  border-top: 1px solid var(--orca-border, #ddd); color: var(--orca-muted-foreground, #666); font-variant-numeric: tabular-nums; }
.dv-foot b { color: var(--orca-foreground, inherit); font-weight: 600; }
.dv-ramp { display: inline-block; width: 120px; height: 10px; border-radius: 3px; vertical-align: middle; margin: 0 6px; }
.dv-slider { display: inline-flex; align-items: center; gap: 6px; flex: 1 1 200px; max-width: 420px; }
.dv-slider input { flex: 1 1 auto; min-width: 80px; }
.dv-sep { width: 1px; align-self: stretch; margin: 2px 2px; background: var(--orca-border, #ddd); }
.dv-msg { padding: 24px; text-align: center; color: var(--orca-muted-foreground, #666); }
.am-bar label { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; }
`

/** Arrays read whole up to this size; larger ones by rows (images) or blocks (points). */
const WHOLE_BYTES = 64 * 1024 * 1024
/** Longest image side drawn; larger images are shown with a row/column step. */
const MAX_SIDE = 2048
/** Voxel volumes up to this many cells. */
const MAX_CELLS = 32 * 1024 * 1024

const MODE_LABEL: Record<DataMode, [string, string]> = {
  points: ['점군', 'Points'],
  image: ['이미지', 'Image'],
  rgb: ['RGB', 'RGB'],
  voxels: ['복셀', 'Voxels'],
  slices: ['단면', 'Slices']
}

export const view: View = {
  mount(host, app, arg) {
    const { tr } = app
    const arrays = app.ir.tensors.filter((t) => dataModes(t).length)
    const root = el('div', 'dv')
    host.append(el('style', undefined, CSS), root)
    if (!arrays.length) {
      root.append(el('div', 'dv-msg', tr('이미지·점군·복셀로 볼 수 있는 배열이 없습니다.', 'No array here looks like an image, points or voxels.')))
      return
    }
    const bar = el('div', 'am-bar')
    const stage = el('div', 'dv-stage')
    const foot = el('div', 'dv-foot')
    root.append(bar, stage, foot)
    let current = arrays.find((t) => t.name === arg) ?? arrays[0]
    let mode: DataMode = dataModes(current)[0]
    let sub: AbortController | null = null
    let cleanup: (() => void) | void
    /** Image settings kept while slicing through a volume (reset when the array or mode changes). */
    let imgState: { map?: MapName; range?: string; zeroInvalid?: boolean } = {}

    const arraySel = el('select')
    arraySel.title = tr('배열', 'Array')
    arraySel.setAttribute('aria-label', tr('배열', 'Array'))
    arraySel.dataset.dvArray = '1'
    for (const t of arrays) {
      const o = el('option', undefined, `${t.name} · ${fmtShape(t.shape)} ${t.dtype}`)
      o.value = t.name
      arraySel.append(o)
    }
    arraySel.value = current.name
    arraySel.addEventListener('change', () => {
      current = arrays.find((t) => t.name === arraySel.value) ?? arrays[0]
      mode = dataModes(current)[0]
      void show()
    })
    const modeBox = el('span')
    modeBox.style.cssText = 'display:inline-flex;gap:4px'
    const tools = el('span')
    tools.style.cssText = 'display:inline-flex;flex-wrap:wrap;gap:4px;align-items:center'
    bar.append(arraySel, modeBox, tools)

    async function show(): Promise<void> {
      sub?.abort()
      try {
        cleanup?.()
      } catch {
        // keep going
      }
      cleanup = undefined
      imgState = {}
      sub = new AbortController()
      const signal = sub.signal
      app.signal.addEventListener('abort', () => sub?.abort(), { once: true })
      modeBox.replaceChildren()
      for (const m of dataModes(current)) {
        const b = el('button', undefined, tr(...MODE_LABEL[m]))
        b.type = 'button'
        b.dataset.dvMode = m
        b.setAttribute('aria-pressed', String(m === mode))
        b.addEventListener('click', () => {
          mode = m
          void show()
        })
        modeBox.append(b)
      }
      tools.replaceChildren()
      foot.replaceChildren()
      stage.replaceChildren(el('div', 'dv-msg', tr('값을 읽는 중…', 'Reading values…')))
      document.body.dataset.dvMode = ''
      const t = current
      try {
        if (mode === 'image' || mode === 'rgb') cleanup = await showImage(t, mode, signal)
        else if (mode === 'slices') cleanup = await showSlices(t, signal)
        else if (mode === 'points') cleanup = await showPoints(t, signal)
        else cleanup = await showVoxels(t, signal)
        if (!signal.aborted) document.body.dataset.dvMode = mode
      } catch (e) {
        if (signal.aborted) return
        const msg = (e as { hint?: string; message?: string })?.hint ?? (e as Error)?.message ?? String(e)
        stage.replaceChildren(el('div', 'dv-msg', msg))
        document.body.dataset.dvMode = 'error'
      }
    }

    // ---- images --------------------------------------------------------------------------------

    async function showImage(t: TensorInfo, m: 'image' | 'rgb', signal: AbortSignal): Promise<() => void> {
      const [H, W] = t.shape
      const C = m === 'rgb' ? t.shape[2] : 1
      const img = await readImage(t, 0, H, W, C)
      if (signal.aborted) return () => {}
      return drawImage(img, C, signal)
    }

    async function showSlices(t: TensorInfo, signal: AbortSignal): Promise<() => void> {
      const [D, H, W] = t.shape
      let k = Math.floor(D / 2)
      let undo: (() => void) | null = null
      const slider = el('label', 'dv-slider')
      const input = el('input')
      input.type = 'range'
      input.min = '0'
      input.max = String(D - 1)
      input.value = String(k)
      input.dataset.dvSlice = '1'
      input.setAttribute('aria-label', tr('단면 (축 0)', 'Slice (axis 0)'))
      const label = el('span', undefined, '')
      slider.append(tr('단면', 'Slice'), input, label)
      let busy = 0
      const load = async () => {
        const my = ++busy
        label.textContent = `${k} / ${D - 1}`
        const img = await readImage(t, k * H * W, H, W, 1)
        if (signal.aborted || my !== busy) return
        undo?.()
        undo = drawImage(img, 1, signal, slider, `[${k}, :, :]`)
      }
      input.addEventListener('input', () => {
        k = Number(input.value)
        void load()
      })
      await load()
      return () => undo?.()
    }

    /** Draws an image (or a slice) with its controls; returns cleanup. */
    function drawImage(img: Img, C: number, signal: AbortSignal, extraFoot?: HTMLElement, where = ''): () => void {
      const { values, h, w, rowStep, colStep } = img
      const box = el('div', 'dv-img')
      const canvas = el('canvas')
      canvas.width = w
      canvas.height = h
      canvas.dataset.dvImage = `${w}x${h}`
      canvas.setAttribute('role', 'img')
      canvas.setAttribute('aria-label', tr(`배열 이미지 ${w} × ${h}`, `Array image ${w} × ${h}`))
      box.append(canvas)
      stage.replaceChildren(box)
      tools.replaceChildren()
      foot.replaceChildren()
      const readout = el('span', undefined, tr('픽셀 위에 포인터를 올리면 값을 보여 줍니다.', 'Point at a pixel to read its value.'))
      readout.dataset.dvReadout = '1'
      const legend = el('span')
      if (extraFoot) foot.append(extraFoot)
      foot.append(legend, readout)
      if (rowStep > 1 || colStep > 1) foot.append(el('span', undefined, tr(`축소 표시 (행 ${rowStep}칸, 열 ${colStep}칸마다)`, `Reduced (every ${rowStep} rows, ${colStep} columns)`)))

      // value statistics
      let zeros = 0
      let finite = 0
      let minPos = Infinity
      let vmin = Infinity
      let vmax = -Infinity
      for (let i = 0; i < values.length; i++) {
        const v = values[i]
        if (!Number.isFinite(v)) continue
        finite++
        if (v === 0) zeros++
        else if (v > 0 && v < minPos) minPos = v
        if (v < vmin) vmin = v
        if (v > vmax) vmax = v
      }
      const isFloat = /^(f|bf)/.test(img.dtype)
      let map: MapName = imgState.map ?? (C === 1 && isFloat ? 'turbo' : 'viridis')
      let range = imgState.range ?? (C === 1 ? 'p2' : 'minmax')
      // depth maps: zeros mean "no measurement" when every other value is positive
      let zeroInvalid = imgState.zeroInvalid ?? (C === 1 && isFloat && zeros > 0 && zeros < finite && vmin >= 0)
      let lo = 0
      let hi = 1
      // RGB(A): 8-bit as is, floats in 0–1 scaled, other integers scaled by their maximum
      const rgbScale = C === 1 ? 1 : img.dtype === 'u8' ? 1 : isFloat && vmax <= 1.0001 ? 255 : vmax > 255 ? 255 / vmax : 1

      const paint = () => {
        const g = canvas.getContext('2d')
        if (!g) return
        const out = g.createImageData(w, h)
        const d = out.data
        if (C === 1) {
          ;[lo, hi] =
            range === 'minmax'
              ? [Number.isFinite(zeroInvalid ? minPos : vmin) ? (zeroInvalid ? minPos : vmin) : 0, Number.isFinite(vmax) ? vmax : 1]
              : percentileRange(values, range === 'p1' ? 0.01 : range === 'p2' ? 0.02 : 0.05, range === 'p1' ? 0.99 : range === 'p2' ? 0.98 : 0.95, zeroInvalid)
          if (!(hi > lo)) hi = lo + 1
          const l = lut(map)
          const k = 255 / (hi - lo)
          for (let i = 0; i < w * h; i++) {
            const v = values[i]
            if (!Number.isFinite(v) || (zeroInvalid && v === 0)) continue // transparent: the checkerboard shows
            const j = Math.max(0, Math.min(255, Math.round((v - lo) * k))) * 3
            d[i * 4] = l[j]
            d[i * 4 + 1] = l[j + 1]
            d[i * 4 + 2] = l[j + 2]
            d[i * 4 + 3] = 255
          }
          const ramp = el('span', 'dv-ramp')
          ramp.style.background = gradientCss(map)
          legend.replaceChildren(el('b', undefined, fmtNum(lo)), ramp, el('b', undefined, fmtNum(hi)))
        } else {
          for (let i = 0; i < w * h; i++) {
            for (let c = 0; c < 3; c++) {
              const v = values[i * C + c]
              d[i * 4 + c] = Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round(v * rgbScale))) : 0
            }
            const a = C === 4 ? values[i * C + 3] : NaN
            d[i * 4 + 3] = C === 4 && Number.isFinite(a) ? Math.max(0, Math.min(255, Math.round(a * rgbScale))) : 255
          }
          legend.replaceChildren(tr(rgbScale === 1 ? '0–255 그대로' : `값 × ${fmtNum(rgbScale)}`, rgbScale === 1 ? '0–255 as stored' : `values × ${fmtNum(rgbScale)}`))
        }
        g.putImageData(out, 0, 0)
      }

      if (C === 1) {
        const mapSel = select(tools, tr('색 지도', 'Colour map'), MAP_NAMES.map((m) => [m, m]), map, (v) => {
          map = imgState.map = v as MapName
          paint()
        })
        mapSel.dataset.dvMap = '1'
        const rangeSel = select(
          tools,
          tr('값 범위', 'Value range'),
          [
            ['minmax', tr('최소–최대', 'Min–max')],
            ['p1', tr('1–99 백분위', '1–99 percentile')],
            ['p2', tr('2–98 백분위', '2–98 percentile')],
            ['p5', tr('5–95 백분위', '5–95 percentile')]
          ],
          range,
          (v) => {
            range = imgState.range = v
            paint()
          }
        )
        rangeSel.dataset.dvRange = '1'
        const zl = el('label')
        const zb = el('input')
        zb.type = 'checkbox'
        zb.checked = zeroInvalid
        zb.dataset.dvZero = '1'
        zb.addEventListener('change', () => {
          zeroInvalid = imgState.zeroInvalid = zb.checked
          paint()
        })
        zl.append(zb, tr('0 = 값 없음', '0 = no value'))
        zl.title = tr('0을 측정값이 없는 픽셀로 보고 투명하게 그립니다 (깊이 지도).', 'Treat 0 as a missing measurement and draw it transparent (depth maps).')
        tools.append(zl)
      }
      paint()

      // fit the canvas into the stage, keeping square pixels
      const fit = () => {
        const r = stage.getBoundingClientRect()
        const s = Math.max(0.01, Math.min((r.width - 16) / w, (r.height - 16) / h))
        canvas.style.width = `${Math.max(1, Math.floor(w * s))}px`
        canvas.style.height = `${Math.max(1, Math.floor(h * s))}px`
      }
      const ro = new ResizeObserver(fit)
      ro.observe(stage)
      fit()
      const onMove = (e: PointerEvent) => {
        const r = canvas.getBoundingClientRect()
        const x = Math.floor(((e.clientX - r.left) / r.width) * w)
        const y = Math.floor(((e.clientY - r.top) / r.height) * h)
        if (x < 0 || y < 0 || x >= w || y >= h) return
        const row = y * rowStep
        const col = x * colStep
        let text: string
        if (C === 1) {
          const v = values[y * w + x]
          text = !Number.isFinite(v) ? String(v) : zeroInvalid && v === 0 ? tr('0 (값 없음)', '0 (no value)') : fmtNum(v)
        } else text = `(${Array.from({ length: C }, (_, c) => fmtNum(values[(y * w + x) * C + c])).join(', ')})`
        readout.replaceChildren(tr(`${where ? where + ' ' : ''}행 ${row}, 열 ${col}: `, `${where ? where + ' ' : ''}row ${row}, col ${col}: `), el('b', undefined, text))
      }
      canvas.addEventListener('pointermove', onMove, { signal })
      return () => ro.disconnect()
    }

    // ---- points --------------------------------------------------------------------------------

    async function showPoints(t: TensorInfo, signal: AbortSignal): Promise<() => void> {
      const [N, C] = t.shape
      const { cloudFromColumns } = await import('../../pointcloud/parse.js')
      const { showCloud, pointCap } = await import('../../pointcloud.ts')
      const cap = pointCap(app.compact)
      const values = await readRows(t, N, C, cap)
      if (signal.aborted) return () => {}
      const cloud = cloudFromColumns(values.values, values.rows, C, { maxPoints: cap, label: `NumPy ${t.name} · ${N.toLocaleString('en-US')} × ${C}` })
      if (values.rows < N) {
        cloud.total = N
        cloud.notes.unshift([`큰 배열이라 행 ${values.rows.toLocaleString()}개를 고르게 읽었습니다.`, `A large array: ${values.rows.toLocaleString('en-US')} rows were read evenly.`])
      }
      const ctx = subContext(signal)
      stage.replaceChildren()
      return showCloud(ctx, cloud, { extraInfo: [[tr('배열', 'Array'), `${t.name} · ${fmtShape(t.shape)} ${t.dtype}`]] })
    }

    // ---- voxels --------------------------------------------------------------------------------

    async function showVoxels(t: TensorInfo, signal: AbortSignal): Promise<() => void> {
      const [D, H, W] = t.shape
      const cells = D * H * W
      if (cells > MAX_CELLS)
        throw new Error(tr(`복셀이 너무 많습니다 (${cells.toLocaleString()}칸). 단면 보기를 쓰세요.`, `Too many cells for voxels (${cells.toLocaleString('en-US')}). Use the slice view.`))
      const values = decode(await t.read!(), t.dtype, t.byteOrder ?? 'little')
      if (signal.aborted) return () => {}
      const [THREE, { renderObject, VIEWER_HOOK }, { meshGrid }, { voxelMaterial, voxelMesh }] = await Promise.all([
        import('../../../../vendor/three.js'),
        import('../../model3d.ts'),
        import('../../voxel/mesh.ts'),
        import('../../voxel.ts')
      ])
      let up: 0 | 2 = 0
      const isBool = t.dtype === 'bool'
      // distinct labels (integers): coloured by label; booleans by height
      const labels = new Set<number>()
      let filled = 0
      for (let i = 0; i < values.length; i++) {
        const v = values[i]
        if (v) {
          filled++
          if (labels.size < 4096) labels.add(v)
        }
      }
      if (!filled) throw new Error(tr('채워진 칸이 없습니다 (모든 값이 0).', 'No filled cells (every value is 0).'))
      const byHeight = isBool || labels.size === 1
      // grid ids: height + 1 (booleans) or an index into the sorted labels
      const sorted = [...labels].sort((a, b) => a - b)
      const labelIndex = new Map(sorted.map((v, i) => [v, i + 1]))
      const build = (zMax: number) => {
        const [nx, ny, nz] = up === 0 ? [W, H, D] : [D, H, W]
        const grid = new Uint16Array(nx * ny * nz)
        for (let d = 0; d < D; d++)
          for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++) {
              const v = values[x + W * (y + H * d)]
              if (!v) continue
              const [gx, gy, gz] = up === 0 ? [x, y, d] : [d, y, x]
              grid[gx + nx * (gy + ny * gz)] = byHeight ? Math.min(gz, 65534) + 1 : labelIndex.get(v) ?? 1
            }
        const l = lut('viridis')
        const color = (id: number): [number, number, number] => {
          if (byHeight) {
            const j = Math.round(((id - 1) / Math.max(1, nz - 1)) * 255) * 3
            return [l[j], l[j + 1], l[j + 2]]
          }
          return categoryColor(sorted[id - 1] ?? id)
        }
        return { mesh: meshGrid(grid, nx, ny, nz, color, { zMax, maxFaces: 6_000_000 }), nz }
      }
      let built = build(Infinity)
      const material = voxelMaterial()
      const mesh = voxelMesh(built.mesh, material)
      const group = new THREE.Group()
      group.add(mesh)
      let redraw = () => {}
      group.userData[VIEWER_HOOK] = (v: { redraw(): void }) => {
        redraw = v.redraw
      }
      const ctx = subContext(signal)
      stage.replaceChildren()
      const dispose = await renderObject(ctx, group, {
        label: `NumPy ${t.name} · ${fmtShape(t.shape)} ${t.dtype}`,
        units: tr('칸', 'cells'),
        zUp: true,
        notes: [
          tr(
            `채워진 칸 ${filled.toLocaleString()}개 · ${byHeight ? '높이별 색' : `레이블 ${labels.size}${labels.size >= 4096 ? '+' : ''}개`} · 위쪽 = 축 ${up}`,
            `${filled.toLocaleString('en-US')} filled cells · ${byHeight ? 'coloured by height' : `${labels.size}${labels.size >= 4096 ? '+' : ''} labels`} · up = axis ${up}`
          )
        ]
      })
      // cut slider: show layers 0…k along the up axis
      const slider = el('label', 'dv-slider')
      const input = el('input')
      input.type = 'range'
      input.min = '0'
      input.dataset.dvSlice = '1'
      input.setAttribute('aria-label', tr('위에서 자르기', 'Cut from the top'))
      const label = el('span')
      const setRange = () => {
        input.max = String(built.nz - 1)
        input.value = String(built.nz - 1)
        label.textContent = `${built.nz} / ${built.nz}`
      }
      setRange()
      slider.append(tr('단면까지', 'Up to layer'), input, label)
      let timer = 0
      const rebuild = (zMax: number) => {
        built = build(zMax)
        const g = mesh.geometry
        g.setAttribute('position', new THREE.BufferAttribute(built.mesh.position, 3))
        g.setAttribute('normal', new THREE.BufferAttribute(built.mesh.normal, 3))
        g.setAttribute('color', new THREE.BufferAttribute(built.mesh.color, 3))
        g.setIndex(new THREE.BufferAttribute(built.mesh.index, 1))
        g.computeBoundingSphere()
        g.computeBoundingBox()
        redraw()
        document.body.dataset.dvFaces = String(built.mesh.faces)
      }
      input.addEventListener('input', () => {
        const k = Number(input.value)
        label.textContent = `${k + 1} / ${built.nz}`
        clearTimeout(timer)
        timer = window.setTimeout(() => rebuild(k), 30)
      })
      const upSel = select(
        tools,
        tr('위쪽 축', 'Up axis'),
        [
          ['0', tr('축 0 (D × H × W)', 'Axis 0 (D × H × W)')],
          ['2', tr('축 2 (X × Y × Z)', 'Axis 2 (X × Y × Z)')]
        ],
        '0',
        (v) => {
          up = v === '2' ? 2 : 0
          built = build(Infinity)
          setRange()
          rebuild(Infinity)
        }
      )
      upSel.dataset.dvUp = '1'
      foot.append(slider)
      document.body.dataset.dvFaces = String(built.mesh.faces)
      return () => {
        clearTimeout(timer)
        dispose()
        delete document.body.dataset.dvFaces
      }
    }

    /** A PreviewContext for the 3D viewer inside this view: its toolbar goes into the view's bar. */
    function subContext(signal: AbortSignal): PreviewContext {
      const listeners = new Set<(t: ThemeName) => void>()
      const mo = new MutationObserver(() => {
        for (const l of listeners) l(app.theme())
      })
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
      signal.addEventListener('abort', () => mo.disconnect(), { once: true })
      const info = el('span', 'am-info')
      const toolbar: Toolbar = {
        button(spec) {
          const b = el('button', undefined, spec.label)
          b.type = 'button'
          b.title = spec.title
          b.setAttribute('aria-label', spec.title)
          b.addEventListener('click', spec.onClick)
          tools.append(b)
          return b
        },
        select(title, options, onChange) {
          return select(tools, title, options.map((o) => [o.value, o.label]), options[0]?.value ?? '', onChange)
        },
        info(text) {
          // the viewer's facts, without the file size (the array is part of a larger file)
          info.textContent = text.replace(/ · [\d.,]+ (B|KB|MB|GB)$/, '')
          foot.append(info)
        },
        zoom() {},
        separator() {
          tools.append(el('span', 'dv-sep'))
        }
      }
      return {
        bytes: new Uint8Array(0),
        fileType: 'npy',
        root: stage,
        toolbar,
        tr,
        signal,
        theme: app.theme,
        onTheme: (l) => listeners.add(l),
        compact: app.compact
      }
    }

    function select(parent: HTMLElement, title: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLSelectElement {
      const s = el('select')
      s.title = title
      s.setAttribute('aria-label', title)
      for (const [v, l] of options) {
        const o = el('option', undefined, l)
        o.value = v
        s.append(o)
      }
      s.value = value
      s.addEventListener('change', () => onChange(s.value))
      parent.append(s)
      return s
    }

    void show()
    return () => {
      sub?.abort()
      try {
        cleanup?.()
      } catch {
        // ignore
      }
      delete document.body.dataset.dvMode
    }
  }
}

interface Img {
  values: Float32Array | Float64Array
  h: number
  w: number
  rowStep: number
  colStep: number
  dtype: string
}

/** An H × W × C image starting at element `start` (a slice of a volume): whole when small, else every
 *  rowStep-th row read by range and every colStep-th column kept. */
async function readImage(t: TensorInfo, start: number, H: number, W: number, C: number): Promise<Img> {
  const isz = elementBytes(t.dtype)
  const order = t.byteOrder ?? 'little'
  const rowStep = Math.max(1, Math.ceil(H / MAX_SIDE))
  const colStep = Math.max(1, Math.ceil(W / MAX_SIDE))
  const h = Math.ceil(H / rowStep)
  const w = Math.ceil(W / colStep)
  const bytes = H * W * C * isz
  if (bytes <= WHOLE_BYTES) {
    const all = decode(await t.read!({ offset: start * isz, length: bytes }), t.dtype, order)
    if (rowStep === 1 && colStep === 1) return { values: all, h, w, rowStep, colStep, dtype: t.dtype }
    const out = new Float32Array(h * w * C)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < C; c++) out[(y * w + x) * C + c] = all[((y * rowStep) * W + x * colStep) * C + c]
    return { values: out, h, w, rowStep, colStep, dtype: t.dtype }
  }
  const out = new Float32Array(h * w * C)
  for (let y = 0; y < h; y++) {
    const row = decode(await t.read!({ offset: (start + y * rowStep * W * C) * isz, length: W * C * isz }), t.dtype, order)
    for (let x = 0; x < w; x++) for (let c = 0; c < C; c++) out[(y * w + x) * C + c] = row[x * colStep * C + c]
  }
  return { values: out, h, w, rowStep, colStep, dtype: t.dtype }
}

/** Rows of an N × C array: all when small, else about `cap` rows in evenly spaced blocks. */
async function readRows(t: TensorInfo, N: number, C: number, cap: number): Promise<{ values: Float32Array | Float64Array; rows: number }> {
  const isz = elementBytes(t.dtype)
  const order = t.byteOrder ?? 'little'
  if (t.byteLength <= WHOLE_BYTES * 2 || N <= cap) return { values: decode(await t.read!(), t.dtype, order), rows: N }
  const blocks = 256
  const per = Math.ceil(cap / blocks)
  const out = new Float32Array(blocks * per * C)
  let rows = 0
  for (let b = 0; b < blocks; b++) {
    const first = Math.floor((b * (N - per)) / (blocks - 1))
    const v = decode(await t.read!({ offset: first * C * isz, length: per * C * isz }), t.dtype, order)
    out.set(v.subarray(0, per * C), rows * C)
    rows += Math.floor(v.length / C)
  }
  return { values: out.subarray(0, rows * C), rows }
}

