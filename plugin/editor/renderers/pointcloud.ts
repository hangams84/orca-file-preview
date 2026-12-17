/** Point clouds: PCD (Point Cloud Library; ascii, binary, binary_compressed), LAS 1.0–1.4 and LAZ (laz-perf,
 *  WebAssembly), and point-only PLY (routed here from the 3D preview). Files are read in a module worker
 *  (pointcloud/worker.js) so large clouds do not freeze the page; at most a few million points are kept,
 *  chosen uniformly. The points are shown in the 3D preview's viewer (model3d.ts renderObject) with colour
 *  modes (RGB, elevation, intensity, classification, return number and other fields the file has), point
 *  size, a legend, and an info panel with the header, VLRs (CRS as WKT or GeoTIFF keys) and per-field
 *  statistics. NumPy point arrays reuse the same viewer (showCloud). */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, showLoading } from '../core/ui.ts'
import * as THREE from '../../vendor/three.js'
import { renderObject, VIEWER_HOOK, type ViewerHook } from './model3d.ts'
import type { Cloud, CloudScalar } from './pointcloud/parse.js'
import { categoryColor, fmtNum, gradientCss, lut, type MapName, MAP_NAMES, percentileRange, SRGB_TO_LINEAR } from './pointcloud/colormap.ts'

const PARSE_TIMEOUT_MS = 120_000
/** Files above this are refused (Orca hands editors at most 50 MB; the panel may pass more). */
const MAX_BYTES = 1024 * 1024 * 1024
const SIZE_KEY = 'file-preview.pointcloud.size'

export function pointCap(compact: boolean): number {
  return compact ? 1_000_000 : 3_000_000
}

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  const kind = (['pcd', 'las', 'laz', 'ply'] as const).find((k) => k === ctx.fileType) ?? 'pcd'
  if (ctx.bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  if (!ctx.bytes.byteLength) throw new PreviewError('pointcloud-empty', tr('빈 파일입니다.', 'The file is empty.'))
  showLoading(ctx.root, tr('점군을 읽는 중…', 'Reading the point cloud…'))
  const cloud = await readCloud(kind, ctx)
  ctx.signal.throwIfAborted?.()
  return showCloud(ctx, cloud)
}

/** Reads the file in a module worker; falls back to this thread when workers cannot load. */
async function readCloud(kind: 'pcd' | 'las' | 'laz' | 'ply', ctx: PreviewContext): Promise<Cloud> {
  const { tr, signal } = ctx
  const maxPoints = pointCap(ctx.compact)
  const base = new URL('../../vendor/lazperf/', import.meta.url).href
  const buffer = ctx.bytes.slice().buffer
  const status = ctx.root.querySelector('.fp-state > div:last-child')
  const failed = (d: { code?: string; message?: string; ko?: string }) =>
    new PreviewError(d.code ?? 'pointcloud-failed', tr(d.ko ?? d.message ?? '점군을 읽지 못했습니다.', d.message ?? 'The point cloud could not be read.'))
  const here = async (): Promise<Cloud> => {
    const { parseFile } = await import('./pointcloud/read.js')
    try {
      return await parseFile(kind, new Uint8Array(buffer), { maxPoints, base })
    } catch (e) {
      throw failed(e as { code?: string; message?: string; ko?: string })
    }
  }
  let worker: Worker
  try {
    worker = new Worker(new URL('./pointcloud/worker.js', import.meta.url), { type: 'module' })
  } catch {
    return here()
  }
  return new Promise<Cloud>((resolve, reject) => {
    let settled = false
    let loaded = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      worker.terminate()
      fn()
    }
    const timer = setTimeout(() => finish(() => reject(new PreviewError('pointcloud-timeout', tr('점군을 읽는 데 너무 오래 걸립니다.', 'Reading the point cloud takes too long.')))), PARSE_TIMEOUT_MS)
    const onAbort = () => finish(() => reject(new DOMException('aborted', 'AbortError')))
    signal.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (e: MessageEvent<{ loaded?: boolean; progress?: number; ok?: boolean; cloud?: Cloud; code?: string; message?: string; ko?: string }>) => {
      const d = e.data
      if (d.loaded) {
        loaded = true
        worker.postMessage({ kind, buffer, maxPoints, base }, [buffer])
        return
      }
      if (d.progress !== undefined) {
        if (status) status.textContent = tr(`점군을 읽는 중… ${Math.round(d.progress * 100)}%`, `Reading the point cloud… ${Math.round(d.progress * 100)}%`)
        return
      }
      finish(() => (d.ok && d.cloud ? resolve(d.cloud) : reject(failed(d))))
    }
    worker.onerror = (e) => {
      e.preventDefault()
      if (!loaded) finish(() => here().then(resolve, reject))
      else finish(() => reject(new PreviewError('pointcloud-crashed', tr('점군을 읽다가 메모리가 부족했거나 작업이 중단되었습니다.', 'Reading the point cloud ran out of memory or stopped.'))))
    }
  })
}

// ---------------------------------------------------------------------------------------------------
// Viewer

/** Styles of the legend and info panel overlays (also used by the voxel views). */
export const VIEW_CSS = `
.pc-legend { position: absolute; left: 8px; top: 8px; z-index: 2; max-width: min(260px, calc(100% - 16px)); max-height: calc(100% - 60px); overflow: auto;
  box-sizing: border-box; padding: 6px 8px; border-radius: var(--orca-radius, 6px); font-size: 12px; line-height: 1.45;
  background: color-mix(in srgb, var(--orca-card, #fff) 88%, transparent); color: var(--orca-foreground, #111); border: 1px solid var(--orca-border, #ddd); }
.pc-legend .pc-title { font-weight: 600; margin-bottom: 2px; }
.pc-legend .pc-ramp { height: 10px; border-radius: 3px; margin: 3px 0 2px; min-width: 140px; }
.pc-legend .pc-ends { display: flex; justify-content: space-between; gap: 8px; color: var(--orca-muted-foreground, #666); font-variant-numeric: tabular-nums; }
.pc-legend .pc-cat { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.pc-legend .pc-cat span:last-child { margin-left: auto; padding-left: 8px; color: var(--orca-muted-foreground, #666); font-variant-numeric: tabular-nums; }
.pc-sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; flex: none; border: 1px solid rgba(127,127,127,.4); }
.pc-info { position: absolute; top: 8px; right: 8px; bottom: 8px; z-index: 3; width: min(420px, calc(100% - 16px)); overflow: auto; box-sizing: border-box;
  padding: 8px 10px; border-radius: var(--orca-radius, 6px); font-size: 12px; line-height: 1.45;
  background: var(--orca-popover, var(--orca-card, #fff)); color: var(--orca-popover-foreground, var(--orca-foreground, #111));
  border: 1px solid var(--orca-border, #ddd); box-shadow: 0 2px 8px rgba(0,0,0,.25); }
.pc-info[hidden] { display: none; }
.pc-info h3 { margin: 10px 0 4px; font-size: 12px; color: var(--orca-muted-foreground, #666); font-weight: 600; }
.pc-info h3:first-of-type { margin-top: 0; }
.pc-info table { border-collapse: collapse; width: 100%; }
.pc-info td, .pc-info th { padding: 2px 4px; border-bottom: 1px solid var(--orca-border, #eee); text-align: left; vertical-align: top; word-break: break-word; }
.pc-info th { color: var(--orca-muted-foreground, #666); font-weight: 600; }
.pc-info td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pc-info .pc-kv td:first-child { color: var(--orca-muted-foreground, #666); white-space: nowrap; width: 1%; }
.pc-info pre { margin: 2px 0 4px; padding: 4px 6px; white-space: pre-wrap; word-break: break-all; font: 11px/1.4 ui-monospace, Consolas, monospace;
  background: var(--orca-muted, rgba(127,127,127,.12)); border-radius: 4px; max-height: 160px; overflow: auto; }
.pc-info .pc-close { position: sticky; top: 0; float: right; font: inherit; min-height: 24px; padding: 0 8px; cursor: pointer; border-radius: var(--orca-radius, 6px);
  border: 1px solid var(--orca-border, #ccc); background: var(--orca-secondary, #eee); color: inherit; }
`

type Mode = { value: string; ko: string; en: string; scalar?: CloudScalar; kind: 'rgb' | 'height' | 'scalar' }

/** Shows a cloud in the 3D viewer with colour modes, point size, legend and info panel. `extraInfo`
 *  rows go first in the info panel (NumPy arrays). */
export async function showCloud(ctx: PreviewContext, cloud: Cloud, opts: { extraInfo?: [string, string][]; units?: string } = {}): Promise<() => void> {
  const { tr } = ctx
  if (!cloud.count) {
    throw new PreviewError('pointcloud-empty', tr(cloud.total ? '표시할 수 있는 점이 없습니다 (모든 좌표가 NaN).' : '점이 하나도 없습니다.', cloud.total ? 'There are no points to show (every coordinate is NaN).' : 'The cloud has no points.'))
  }
  const n = cloud.count
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(cloud.position, 3))
  const colors = new Float32Array(n * 3)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  let size = defaultSize(n)
  try {
    const s = Number(localStorage.getItem(SIZE_KEY))
    if (s >= 1 && s <= 12) size = s
  } catch {
    // storage unavailable
  }
  const material = new THREE.PointsMaterial({ size, vertexColors: true, sizeAttenuation: false })
  const points = new THREE.Points(geometry, material)
  points.name = cloud.label
  // a depth camera's frame (y down, z forward): turned so up is up and the camera looks into the scene
  if (cloud.cameraFrame) points.rotation.x = Math.PI

  // Colour modes the file supports
  const modes: Mode[] = []
  if (cloud.rgb) modes.push({ value: 'rgb', ko: 'RGB 색', en: 'RGB colour', kind: 'rgb' })
  const axisName = cloud.cameraFrame ? '−Y' : cloud.zUp ? 'Z' : 'Y'
  modes.push({ value: 'height', ko: `높이 (${axisName})`, en: `Elevation (${axisName})`, kind: 'height' })
  for (const s of cloud.scalars) {
    const named = MODE_NAMES[s.key]
    modes.push({ value: `s:${s.key}`, ko: named?.[0] ?? s.ko ?? s.name, en: named?.[1] ?? s.name, scalar: s, kind: 'scalar' })
  }
  const notes: string[] = []
  if (cloud.count < cloud.total - cloud.invalid)
    notes.push(tr(`점 ${cloud.total.toLocaleString()}개 중 ${cloud.count.toLocaleString()}개를 고르게 골라 표시합니다.`, `Showing ${cloud.count.toLocaleString('en-US')} of ${cloud.total.toLocaleString('en-US')} points (uniform subsample).`))
  for (const [ko, en] of cloud.notes) notes.push(tr(ko, en))

  let mode = modes[0]
  let map: MapName = 'turbo'
  let legend: HTMLElement | null = null
  const upAxis = () => (cloud.zUp ? 2 : 1)

  const paint = () => {
    if (mode.kind === 'rgb' && cloud.rgb) {
      const c = cloud.rgb
      for (let i = 0; i < n * 3; i++) colors[i] = SRGB_TO_LINEAR[c[i]]
    } else if (mode.kind === 'height' || (mode.scalar && !mode.scalar.categorical)) {
      let values: ArrayLike<number>
      if (mode.kind === 'height') {
        const ax = upAxis()
        const sign = cloud.cameraFrame ? -1 : 1
        const v = new Float32Array(n)
        for (let i = 0; i < n; i++) v[i] = sign * cloud.position[i * 3 + ax]
        values = v
      } else values = mode.scalar!.values
      const [lo, hi] = percentileRange(values, 0.02, 0.98)
      const l = lut(map)
      const k = 255 / (hi - lo)
      for (let i = 0; i < n; i++) {
        const v = values[i]
        const j = Number.isFinite(v) ? Math.max(0, Math.min(255, Math.round((v - lo) * k))) * 3 : 0
        colors[i * 3] = SRGB_TO_LINEAR[l[j]]
        colors[i * 3 + 1] = SRGB_TO_LINEAR[l[j + 1]]
        colors[i * 3 + 2] = SRGB_TO_LINEAR[l[j + 2]]
      }
      const off = mode.kind === 'height' ? (cloud.cameraFrame ? -1 : 1) * cloud.origin[upAxis()] : 0
      setLegendRamp(mode, lo + off, hi + off)
    } else if (mode.scalar) {
      const s = mode.scalar
      const counts = new Map<number, number>()
      const cache = new Map<number, [number, number, number]>()
      for (let i = 0; i < n; i++) {
        const v = s.values[i]
        let c = cache.get(v)
        if (!c) cache.set(v, (c = categoryColor(v, s.colors)))
        counts.set(v, (counts.get(v) ?? 0) + 1)
        colors[i * 3] = SRGB_TO_LINEAR[c[0]]
        colors[i * 3 + 1] = SRGB_TO_LINEAR[c[1]]
        colors[i * 3 + 2] = SRGB_TO_LINEAR[c[2]]
      }
      setLegendCats(mode, counts)
    }
    if (mode.kind === 'rgb' && legend) legend.hidden = true
    ;(geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
  }

  const setLegendRamp = (m: Mode, lo: number, hi: number) => {
    if (!legend) return
    legend.hidden = false
    const ramp = h('div', 'pc-ramp')
    ramp.style.background = gradientCss(map)
    const ends = h('div', 'pc-ends')
    ends.append(h('span', undefined, fmtNum(lo)), h('span', undefined, tr('2–98 백분위', '2–98 percentile')), h('span', undefined, fmtNum(hi)))
    legend.replaceChildren(h('div', 'pc-title', tr(m.ko, m.en)), ramp, ends)
    legend.dataset.mode = m.value
  }
  const setLegendCats = (m: Mode, counts: Map<number, number>) => {
    if (!legend) return
    legend.hidden = false
    legend.replaceChildren(h('div', 'pc-title', tr(m.ko, m.en)))
    legend.dataset.mode = m.value
    const keys = [...counts.keys()].sort((a, b) => a - b)
    for (const k of keys.slice(0, 40)) {
      const row = h('div', 'pc-cat')
      const sw = h('span', 'pc-sw')
      const [r, g, b] = categoryColor(k, m.scalar?.colors)
      sw.style.background = `rgb(${r},${g},${b})`
      const name = m.scalar?.labels?.[k]
      const label = m.scalar?.key === 'return' ? tr(`${k}번째 반사`, `Return ${k}`) : name ? `${k} · ${tr(name[0], name[1])}` : String(k)
      row.append(sw, h('span', undefined, label), h('span', undefined, counts.get(k)!.toLocaleString()))
      legend.append(row)
    }
    if (keys.length > 40) legend.append(h('div', undefined, tr(`… 외 ${keys.length - 40}개`, `… and ${keys.length - 40} more`)))
  }

  paint()

  points.userData[VIEWER_HOOK] = (v: ViewerHook) => {
    const { toolbar } = ctx
    v.stage.append(h('style', undefined, VIEW_CSS))
    legend = h('div', 'pc-legend')
    legend.hidden = true
    v.stage.append(legend)
    toolbar.separator()
    const modeSel = toolbar.select(
      tr('색 기준', 'Colour by'),
      modes.map((m) => ({ value: m.value, label: tr(m.ko, m.en) })),
      (value) => {
        mode = modes.find((m) => m.value === value) ?? modes[0]
        mapSel.disabled = !(mode.kind === 'height' || (mode.scalar && !mode.scalar.categorical))
        paint()
        v.redraw()
      }
    )
    modeSel.dataset.pcMode = '1'
    const mapSel = toolbar.select(
      tr('색 지도', 'Colour map'),
      MAP_NAMES.map((m) => ({ value: m, label: m })),
      (value) => {
        map = value as MapName
        paint()
        v.redraw()
      }
    )
    mapSel.value = map
    mapSel.dataset.pcMap = '1'
    mapSel.disabled = mode.kind === 'rgb' || !!mode.scalar?.categorical
    const sizeSel = toolbar.select(
      tr('점 크기', 'Point size'),
      [1, 2, 3, 4, 6, 8].map((s) => ({ value: String(s), label: `${s} px` })),
      (value) => {
        material.size = Number(value)
        try {
          localStorage.setItem(SIZE_KEY, value)
        } catch {
          // ignore
        }
        v.redraw()
      }
    )
    sizeSel.value = String([1, 2, 3, 4, 6, 8].reduce((a, b) => (Math.abs(b - size) < Math.abs(a - size) ? b : a)))
    sizeSel.dataset.pcSize = '1'
    const info = infoPanel(cloud, ctx, opts.extraInfo ?? [])
    info.hidden = true
    v.stage.append(info)
    const infoBtn = toolbar.button({
      label: tr('ⓘ 정보', 'ⓘ Info'),
      title: tr('헤더, VLR, 필드 통계', 'Header, VLRs and field statistics'),
      onClick: () => {
        info.hidden = !info.hidden
        infoBtn.setAttribute('aria-pressed', String(!info.hidden))
      }
    })
    infoBtn.setAttribute('aria-pressed', 'false')
    infoBtn.dataset.pcInfo = '1'
    info.querySelector('.pc-close')?.addEventListener('click', () => {
      info.hidden = true
      infoBtn.setAttribute('aria-pressed', 'false')
    })
    paint()
    v.redraw()
    document.body.dataset.pcPoints = String(n)
    return () => {
      delete document.body.dataset.pcPoints
    }
  }

  const units = opts.units ?? (cloud.format === 'LAS' || cloud.format === 'LAZ' ? 'm' : undefined)
  return renderObject(ctx, points, { label: cloud.label, units, zUp: cloud.zUp, notes })
}

const MODE_NAMES: Record<string, [string, string]> = {
  intensity: ['반사 강도', 'Intensity'],
  classification: ['분류 (ASPRS)', 'Classification (ASPRS)'],
  return: ['반사 순번', 'Return number'],
  gps: ['GPS 시각', 'GPS time'],
  label: ['레이블', 'Label'],
  curvature: ['곡률', 'Curvature']
}

function defaultSize(n: number): number {
  return n > 1_000_000 ? 1 : n > 150_000 ? 2 : 3
}

function infoPanel(cloud: Cloud, ctx: PreviewContext, extra: [string, string][]): HTMLElement {
  const { tr } = ctx
  const panel = h('div', 'pc-info')
  panel.setAttribute('role', 'region')
  panel.setAttribute('aria-label', tr('점군 정보', 'Point cloud info'))
  const close = h('button', 'pc-close', '×')
  close.type = 'button'
  close.title = tr('닫기', 'Close')
  panel.append(close)
  const kv = (rows: [string, string][]) => {
    const t = h('table', 'pc-kv')
    for (const [k, v] of rows) {
      const tr_ = h('tr')
      tr_.append(h('td', undefined, k), h('td', undefined, v))
      t.append(tr_)
    }
    return t
  }
  const fmtXYZ = (a: number[]) => a.map((v) => fmtNum(v)).join(', ')
  panel.append(h('h3', undefined, tr('요약', 'Summary')))
  panel.append(
    kv([
      ...extra,
      [tr('형식', 'Format'), cloud.label],
      [tr('점', 'Points'), cloud.total.toLocaleString() + (cloud.count < cloud.total ? tr(` (표시 ${cloud.count.toLocaleString()})`, ` (${cloud.count.toLocaleString('en-US')} shown)`) : '')],
      ...(cloud.invalid ? ([[tr('NaN 점', 'NaN points'), cloud.invalid.toLocaleString()]] as [string, string][]) : []),
      [tr('최소', 'Min'), fmtXYZ(cloud.bounds.min)],
      [tr('최대', 'Max'), fmtXYZ(cloud.bounds.max)],
      [tr('크기', 'Extent'), fmtXYZ(cloud.bounds.max.map((v, k) => v - cloud.bounds.min[k]))]
    ])
  )
  if (cloud.crs) {
    panel.append(h('h3', undefined, tr('좌표계 (CRS)', 'Coordinate system (CRS)')))
    panel.append(h('pre', undefined, cloud.crs))
  }
  if (cloud.header.length) {
    panel.append(h('h3', undefined, tr('헤더', 'Header')))
    panel.append(kv(cloud.header))
  }
  if (cloud.vlrs.length) {
    panel.append(h('h3', undefined, tr(`가변 길이 레코드 (VLR) ${cloud.vlrs.length}개`, `Variable-length records (${cloud.vlrs.length})`)))
    const t = h('table')
    const head = h('tr')
    head.append(h('th', undefined, tr('사용자 ID', 'User ID')), h('th', undefined, tr('레코드', 'Record')), h('th', undefined, tr('설명', 'Description')), h('th', undefined, tr('바이트', 'Bytes')))
    t.append(head)
    for (const v of cloud.vlrs) {
      const row = h('tr')
      const num = h('td', 'num', v.length.toLocaleString())
      row.append(h('td', undefined, v.user + (v.extended ? ' (EVLR)' : '')), h('td', 'num', String(v.id)), h('td', undefined, v.description || VLR_NAMES[`${v.user}/${v.id}`] || ''), num)
      t.append(row)
      if (v.text && v.id !== 34737) {
        const r2 = h('tr')
        const td = h('td')
        td.colSpan = 4
        td.append(h('pre', undefined, v.text.slice(0, 4000)))
        r2.append(td)
        t.append(r2)
      }
    }
    panel.append(t)
  }
  if (cloud.classes?.length) {
    panel.append(h('h3', undefined, tr('분류 (ASPRS)', 'Classes (ASPRS)')))
    const t = h('table')
    for (const c of cloud.classes) {
      const row = h('tr')
      const sw = h('span', 'pc-sw')
      const [r, g, b] = categoryColor(c.code, c.color ? { [c.code]: c.color } : undefined)
      sw.style.background = `rgb(${r},${g},${b})`
      const name = h('td')
      name.append(sw, ` ${tr(c.ko, c.en)}`)
      row.append(h('td', 'num', String(c.code)), name, h('td', 'num', c.count.toLocaleString()))
      t.append(row)
    }
    panel.append(t)
  }
  if (cloud.stats.length) {
    panel.append(h('h3', undefined, tr('필드 통계 (파일 전체)', 'Field statistics (whole file)')))
    const t = h('table')
    const head = h('tr')
    head.append(h('th', undefined, tr('필드', 'Field')), h('th', 'num', tr('최소', 'Min')), h('th', 'num', tr('최대', 'Max')))
    t.append(head)
    for (const s of cloud.stats) {
      const row = h('tr')
      row.append(h('td', undefined, s.name + (s.unit ? ` (${s.unit})` : '')), h('td', 'num', s.min === null ? '—' : fmtNum(s.min)), h('td', 'num', s.max === null ? '—' : fmtNum(s.max)))
      t.append(row)
    }
    panel.append(t)
  }
  return panel
}

const VLR_NAMES: Record<string, string> = {
  'LASF_Projection/34735': 'GeoKeyDirectoryTag',
  'LASF_Projection/34736': 'GeoDoubleParamsTag',
  'LASF_Projection/34737': 'GeoAsciiParamsTag',
  'LASF_Projection/2111': 'OGC math transform WKT',
  'LASF_Projection/2112': 'OGC coordinate system WKT',
  'LASF_Spec/0': 'Classification lookup',
  'LASF_Spec/3': 'Text area description',
  'LASF_Spec/4': 'Extra bytes',
  'laszip encoded/22204': 'LASzip compression'
}
