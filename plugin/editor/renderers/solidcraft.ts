/** SolidCraft designs (.sc, and .solidcraft from earlier releases): the open-source parametric CAD
 *  application (github.com/tangency-labs/solidcraft, MIT OR Apache-2.0). A design is its feature
 *  timeline; the file may also keep what SolidCraft evaluated from it:
 *
 *  - display meshes (`cache/preview.*`, written by the app window's Save): drawn as they are;
 *  - the saved model (`cache/model.json` + `cache/bodies.bin`, native B-rep records): the bodies the
 *    timeline ends with, meshed here from their exact surfaces (solidcraft/tess.ts);
 *  - a thumbnail picture.
 *
 *  A plain JSON design, or a package saved without its model, keeps only the timeline: the page then
 *  shows the features, parameters and sketches, and says that SolidCraft rebuilds the model. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { createPage, embed, heading, kvTable, list, note, type PropPage, type Tab } from './prop/view.ts'
import { readContainer, ScError, type ScContainer, type ScFeature } from './solidcraft/container.ts'
import { readModelCache, type CachedBody } from './solidcraft/brep.ts'
import { decodePreview, type PreviewMesh } from './solidcraft/preview.ts'
import { sketchSvg } from './solidcraft/sketch.ts'
import { brepSize, tessellate } from './solidcraft/tess.ts'
import type { Part } from './model3d/parse.js'

const MAX_BYTES = 256 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  let sc: ScContainer
  try {
    sc = readContainer(bytes)
  } catch (e) {
    if (e instanceof ScError) {
      if (e.code === 'too-large') throw new PreviewError('too-large', tr('이 SolidCraft 패키지는 너무 큽니다.', 'This SolidCraft package is too large.'))
      throw new PreviewError(
        e.code === 'damaged' ? 'damaged' : 'unsupported',
        e.code === 'damaged'
          ? tr(`SolidCraft 파일을 읽을 수 없습니다. 손상되었을 수 있습니다 (${e.message}).`, `Cannot read this SolidCraft file. It may be damaged (${e.message}).`)
          : tr(`SolidCraft 설계 파일이 아닙니다 (${e.message}).`, `This is not a SolidCraft design (${e.message}).`)
      )
    }
    throw e
  }
  const { doc } = sc
  const model = sc.parts.get('cache/model.json')
  const bodiesBin = sc.parts.get('cache/bodies.bin')
  const previewJson = sc.parts.get('cache/preview.json')
  const previewBin = sc.parts.get('cache/preview.bin')
  const thumb = sc.parts.get('cache/thumbnail.png')
  const has3d = !!(previewJson && previewBin) || !!(model && bodiesBin)
  ctx.toolbar.info(['SolidCraft', doc.name || undefined, `format ${doc.version}`, doc.units, formatBytes(bytes.byteLength)].filter(Boolean).join(' · '))

  const tabs: Tab[] = []
  if (has3d) tabs.push({ id: '3d', label: tr('3D 모델', '3D model'), build: (panel, page) => model3d(panel, page, sc) })
  tabs.push({ id: 'timeline', label: tr(`타임라인 (${doc.features.length})`, `Timeline (${doc.features.length})`), build: (panel) => timeline(panel, ctx, sc, thumb, has3d) })
  const sketches = doc.features.filter((f) => f.type === 'sketch')
  if (sketches.length) tabs.push({ id: 'sketches', label: tr(`스케치 (${sketches.length})`, `Sketches (${sketches.length})`), build: (panel) => sketchPanel(panel, ctx, sketches) })
  tabs.push({ id: 'params', label: tr(`매개변수 (${doc.params.length})`, `Parameters (${doc.params.length})`), build: (panel) => params(panel, ctx, sc) })
  tabs.push({ id: 'info', label: tr('파일 정보', 'File info'), build: (panel) => info(panel, ctx, sc) })
  createPage(ctx, tabs)
}

// ------------------------------------------------------------------- 3D

/** sRGB 0-255 → linear 0-1 (three.js reads vertex colours as linear). */
function linear(c: number): number {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}

const DEFAULT_LINEAR: [number, number, number] = [0.343, 0.393, 0.479]

function colored(n: number, rgb: [number, number, number]): Float32Array {
  const c = new Float32Array(n * 3)
  for (let i = 0; i < n * 3; i += 3) c.set(rgb, i)
  return c
}

async function model3d(panel: HTMLElement, page: PropPage, sc: ScContainer): Promise<void> {
  const { ctx } = page
  const { tr } = ctx
  panel.append(h('div', 'fp-state', tr('모델을 준비하는 중…', 'Preparing the model…')))
  await new Promise((r) => setTimeout(r, 0))
  const parts: Part[] = []
  const notes: string[] = []
  let source = ''
  const colorOf = (name: string): [number, number, number] | null => {
    const c = sc.doc.colors.get(name)
    return c ? [linear(c.rgb[0]), linear(c.rgb[1]), linear(c.rgb[2])] : null
  }
  // 1. the window's display meshes: exactly what SolidCraft drew
  const pj = sc.parts.get('cache/preview.json')
  const pb = sc.parts.get('cache/preview.bin')
  const meshes: PreviewMesh[] | null = pj && pb ? decodePreview(pj, pb) : null
  if (meshes) {
    source = tr('SolidCraft가 저장한 표시 메시', 'the display meshes SolidCraft saved')
    for (const m of meshes) parts.push(previewPart(m, colorOf(m.name) ?? m.color ?? DEFAULT_LINEAR))
  } else {
    // 2. the saved model's B-rep, meshed here
    const mj = sc.parts.get('cache/model.json')
    const bb = sc.parts.get('cache/bodies.bin')
    let bodies: CachedBody[] = []
    try {
      if (mj && bb) bodies = readModelCache(mj, bb).bodies
    } catch (e) {
      notes.push(tr(`저장된 모델을 읽지 못했습니다 (${(e as Error).message}).`, `The saved model could not be read (${(e as Error).message}).`))
    }
    source = tr('저장된 모델(B-rep)을 이 미리보기에서 삼각형으로 나눈 것', 'the saved model (B-rep), triangulated by this preview')
    let skipped = 0
    let unread = 0
    for (const b of bodies) {
      const color = colorOf(b.name) ?? (b.body?.color ? (b.body.color.map((x) => linear(x * 255)) as [number, number, number]) : DEFAULT_LINEAR)
      if (b.body?.mesh) {
        const { positions, index } = b.body.mesh
        parts.push({ type: 'mesh', name: b.name, position: Float32Array.from(positions), index: Uint32Array.from(index), color: colored(positions.length / 3, color), unshared: true })
        continue
      }
      if (!b.body?.solid) {
        unread++
        continue
      }
      const size = brepSize(b.body.solid)
      const t = tessellate(b.body.solid, { tolerance: Math.max(size * 8e-4, 1e-4) })
      skipped += t.skipped
      if (!t.index.length) continue
      const col = colored(t.positions.length / 3, color)
      // per-face paint
      if (b.body.paint.size) {
        for (let i = 0; i < t.index.length; i++) {
          const p = b.body.paint.get(t.faceOf[Math.floor(i / 3)])
          if (p) col.set(p.map((x) => linear(x * 255)), t.index[i] * 3)
        }
      }
      parts.push({ type: 'mesh', name: b.name, position: t.positions, normal: t.normals, index: t.index, color: col })
    }
    if (unread) notes.push(tr(`바디 ${unread}개는 이 미리보기가 읽지 못하는 형식으로 저장되어 있습니다.`, `${unread} bodies are stored in an encoding this preview does not read.`))
    if (skipped) notes.push(tr(`면 ${skipped}개는 곡면 종류를 해석하지 못해 생략했습니다.`, `${skipped} faces were left out (surface kinds this preview does not evaluate).`))
  }
  panel.replaceChildren()
  if (!parts.length) {
    panel.append(note(tr('저장된 모델에 표시할 바디가 없습니다.', 'The saved model has no bodies to show.'), 'warn'))
    const thumb = sc.parts.get('cache/thumbnail.png')
    if (thumb) panel.append(thumbImage(thumb, tr))
    return
  }
  const box = h('div')
  box.style.cssText = 'position:relative;height:max(320px, calc(100vh - 190px));border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px);overflow:hidden'
  panel.append(
    note(
      tr(
        `${source}입니다 (바디 ${parts.length}개). 보기 전용이며, 치수를 바꾸면 SolidCraft에서 다시 계산해야 합니다.`,
        `Showing ${source} (${parts.length} bodies). For viewing only; SolidCraft recomputes the model when parameters change.`
      )
    ),
    ...notes.map((n) => note(n, 'warn')),
    box
  )
  await embed(
    ctx,
    box,
    {
      title: tr('3D 모델', '3D model'),
      bytes: ctx.bytes,
      ext: 'mesh',
      render: async (sub) => {
        const { renderMeshes } = await import('./model3d.ts')
        return renderMeshes(sub, parts, { label: 'SolidCraft', units: 'mm', zUp: true })
      }
    },
    false
  ).ready
}

function previewPart(m: PreviewMesh, color: [number, number, number]): Part {
  // corner normals are per triangle corner: unweld so each corner keeps its own
  const n = m.index.length
  const position = new Float32Array(n * 3)
  const normal = m.cornerNormals ? new Float32Array(n * 3) : undefined
  for (let i = 0; i < n; i++) {
    const k = m.index[i] * 3
    position[i * 3] = m.positions[k]
    position[i * 3 + 1] = m.positions[k + 1]
    position[i * 3 + 2] = m.positions[k + 2]
    if (normal && m.cornerNormals) normal.set(m.cornerNormals.subarray(i * 3, i * 3 + 3), i * 3)
  }
  return { type: 'mesh', name: m.name, position, normal, color: colored(n, color), unshared: !normal }
}

function thumbImage(png: Uint8Array, tr: PreviewContext['tr']): HTMLElement {
  const fig = h('figure')
  fig.style.cssText = 'margin:8px 0'
  const img = h('img')
  img.alt = tr('SolidCraft가 저장한 썸네일', 'Thumbnail saved by SolidCraft')
  img.src = URL.createObjectURL(new Blob([png as BlobPart], { type: 'image/png' }))
  img.style.cssText = 'max-width:min(100%,480px);border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px);background:#fff'
  const cap = h('figcaption', undefined, tr('SolidCraft가 저장한 썸네일', 'Thumbnail saved by SolidCraft'))
  cap.style.cssText = 'font-size:12px;opacity:.75'
  fig.append(img, cap)
  return fig
}

// ------------------------------------------------------------------- timeline

const FEATURE_LABEL: Record<string, [string, string]> = {
  sketch: ['스케치', 'Sketch'],
  extrude: ['돌출', 'Extrude'],
  revolve: ['회전', 'Revolve'],
  sweep: ['스윕', 'Sweep'],
  loft: ['로프트', 'Loft'],
  fillet: ['필렛', 'Fillet'],
  chamfer: ['모따기', 'Chamfer'],
  shell: ['쉘', 'Shell'],
  hole: ['구멍', 'Hole'],
  pattern: ['패턴', 'Pattern'],
  mirror: ['대칭 복사', 'Mirror'],
  move: ['이동', 'Move'],
  box: ['상자', 'Box'],
  cylinder: ['원기둥', 'Cylinder'],
  sphere: ['구', 'Sphere'],
  wedge: ['쐐기', 'Wedge'],
  coil: ['코일', 'Coil'],
  thread: ['나사산', 'Thread'],
  combine: ['결합', 'Combine'],
  split: ['분할', 'Split'],
  scale: ['배율', 'Scale'],
  rib: ['리브', 'Rib'],
  emboss: ['엠보스', 'Emboss'],
  thicken: ['두껍게', 'Thicken'],
  construction_plane: ['구성 평면', 'Construction plane'],
  construction_point: ['구성 점', 'Construction point'],
  body_transfer: ['바디 가져오기', 'Body transfer'],
  sheet_base: ['판금 베이스', 'Sheet metal base'],
  sheet_flange: ['판금 플랜지', 'Sheet metal flange'],
  sheet_contour: ['판금 윤곽', 'Sheet metal contour'],
  sheet_hem: ['판금 헤밍', 'Sheet metal hem'],
  sheet_perforate: ['판금 타공', 'Sheet metal perforation']
}

const OP_LABEL: Record<string, [string, string]> = {
  new_body: ['새 바디', 'new body'],
  join: ['합치기', 'join'],
  cut: ['잘라내기', 'cut'],
  intersect: ['교차', 'intersect']
}

function featureDetail(f: ScFeature, tr: PreviewContext['tr']): string {
  const r = f.raw as Record<string, unknown>
  const bits: string[] = []
  const op = typeof r.operation === 'string' ? OP_LABEL[r.operation] : undefined
  if (op) bits.push(tr(op[0], op[1]))
  const ext = r.extent as { distance?: unknown; direction?: unknown } | undefined
  if (ext && (typeof ext.distance === 'string' || typeof ext.distance === 'number')) bits.push(tr(`거리 ${ext.distance}`, `distance ${ext.distance}`))
  for (const [k, ko, en] of [
    ['radius', '반지름', 'radius'],
    ['thickness', '두께', 'thickness'],
    ['distance', '거리', 'distance'],
    ['angle', '각도', 'angle'],
    ['diameter', '지름', 'diameter'],
    ['depth', '깊이', 'depth'],
    ['height', '높이', 'height'],
    ['length', '길이', 'length']
  ] as const) {
    const v = r[k]
    if (typeof v === 'string' || typeof v === 'number') bits.push(tr(`${ko} ${v}`, `${en} ${v}`))
  }
  const pat = r.pattern as { type?: unknown; count1?: unknown; count2?: unknown } | undefined
  if (pat && typeof pat.type === 'string') bits.push(`${pat.type} ${[pat.count1, pat.count2].filter((x) => x != null).join('×')}`)
  if (Array.isArray(r.edges)) bits.push(tr(`모서리 ${r.edges.length}개`, `${r.edges.length} edges`))
  if (Array.isArray(r.features)) bits.push(tr(`대상: ${r.features.join(', ')}`, `of ${r.features.join(', ')}`))
  if (f.type === 'sketch') {
    const s = r.sketch as { curves?: unknown[]; constraints?: unknown[] } | undefined
    const plane = r.plane as { name?: unknown; type?: unknown } | undefined
    if (plane && typeof plane.name === 'string') bits.push(tr(`평면 ${plane.name}`, `on ${plane.name}`))
    if (s?.curves) bits.push(tr(`곡선 ${s.curves.length}개`, `${s.curves.length} curves`))
    if (s?.constraints) bits.push(tr(`구속 ${s.constraints.length}개`, `${s.constraints.length} constraints`))
  }
  return bits.join(' · ')
}

function timeline(panel: HTMLElement, ctx: PreviewContext, sc: ScContainer, thumb: Uint8Array | undefined, has3d: boolean): void {
  const { tr } = ctx
  const { doc } = sc
  if (!has3d) {
    panel.append(
      note(
        sc.kind === 'json'
          ? tr(
              '일반 JSON으로 저장된 설계라 계산된 모델이 들어 있지 않습니다. 3D 형상은 SolidCraft가 이 타임라인을 다시 계산해서 만듭니다. 아래는 피처, 스케치와 매개변수입니다.',
              'A plain JSON design keeps no evaluated model: SolidCraft builds the 3D shape by recomputing this timeline. Below are its features, sketches and parameters.'
            )
          : tr(
              '이 패키지에는 계산된 모델이 저장되어 있지 않습니다 (모델 캐시 없이 저장). 3D 형상은 SolidCraft가 타임라인을 다시 계산해서 만듭니다.',
              'This package was saved without its evaluated model: SolidCraft builds the 3D shape by recomputing the timeline.'
            )
      )
    )
  }
  if (thumb && !has3d) panel.append(thumbImage(thumb, tr))
  if (thumb && has3d) {
    const d = h('details')
    d.append(h('summary', undefined, tr('저장된 썸네일', 'Saved thumbnail')), thumbImage(thumb, tr))
    panel.append(d)
  }
  panel.append(heading(tr(`피처 타임라인 (${doc.features.length})`, `Feature timeline (${doc.features.length})`)))
  const table = h('table', 'fp-prop-kv')
  table.style.width = '100%'
  const head = h('thead')
  const hr = h('tr')
  for (const t of ['#', tr('이름', 'Name'), tr('종류', 'Type'), tr('내용', 'Details')]) hr.append(h('th', undefined, t))
  head.append(hr)
  const body = h('tbody')
  doc.features.forEach((f, i) => {
    const row = h('tr')
    const label = FEATURE_LABEL[f.type]
    row.append(
      h('td', 'num', String(i + 1)),
      h('td', undefined, f.name || '—'),
      h('td', undefined, label ? tr(label[0], label[1]) : f.type),
      h('td', undefined, [featureDetail(f, tr), f.suppressed ? tr('(억제됨)', '(suppressed)') : ''].filter(Boolean).join(' '))
    )
    if (f.suppressed) row.style.opacity = '0.55'
    body.append(row)
  })
  table.append(head, body)
  panel.append(table)
}

// ------------------------------------------------------------------- sketches

function sketchPanel(panel: HTMLElement, ctx: PreviewContext, sketches: ScFeature[]): void {
  const { tr } = ctx
  const dark = ctx.theme() === 'dark'
  const colors = { stroke: dark ? '#e6e8eb' : '#1f2328', construction: dark ? '#8b95a1' : '#7a8591', point: dark ? '#6aa9ff' : '#1f6feb' }
  panel.append(note(tr('스케치는 SolidCraft가 마지막으로 풀어 저장한 위치로 그립니다. 점선은 보조선입니다.', 'Sketches are drawn at the positions SolidCraft last solved and saved. Dashed lines are construction geometry.')))
  const grid = h('div')
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px'
  for (const f of sketches) {
    const card = h('figure')
    card.style.cssText = 'margin:0;border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px);padding:8px'
    const r = sketchSvg((f.raw as { sketch?: unknown }).sketch, colors)
    const holder = h('div')
    holder.style.cssText = 'aspect-ratio:4/3;display:flex;align-items:center;justify-content:center'
    if (r?.svg) {
      const img = h('img')
      img.alt = f.name
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svg)}`
      img.style.cssText = 'max-width:100%;max-height:100%'
      holder.append(img)
    } else holder.append(h('span', undefined, tr('그릴 곡선 없음', 'Nothing to draw')))
    const plane = (f.raw as { plane?: { name?: unknown } }).plane
    const cap = h('figcaption', undefined, [f.name, typeof plane?.name === 'string' ? plane.name : '', r ? tr(`곡선 ${r.curves}개`, `${r.curves} curves`) : '', r?.unknown ? tr(`(${r.unknown}개는 그리지 않음)`, `(${r.unknown} not drawn)`) : ''].filter(Boolean).join(' · '))
    cap.style.cssText = 'font-size:12px;margin-top:6px;word-break:break-all'
    card.append(holder, cap)
    grid.append(card)
  }
  panel.append(grid)
}

// ------------------------------------------------------------------- parameters, info

function params(panel: HTMLElement, ctx: PreviewContext, sc: ScContainer): void {
  const { tr } = ctx
  const user = sc.doc.params.filter((p) => !p.model)
  const model = sc.doc.params.filter((p) => p.model)
  panel.append(heading(tr(`사용자 매개변수 (${user.length})`, `User parameters (${user.length})`)))
  panel.append(user.length ? kvTable(user.map((p) => [p.name, p.expr] as [string, string])) : note(tr('없음', 'None')))
  if (model.length) {
    panel.append(heading(tr(`모델 매개변수 (${model.length})`, `Model parameters (${model.length})`)))
    panel.append(note(tr('스케치 치수와 피처 값에서 생긴 매개변수입니다.', 'Parameters made by sketch dimensions and feature values.')))
    panel.append(kvTable(model.map((p) => [p.name, p.expr] as [string, string])))
  }
}

function info(panel: HTMLElement, ctx: PreviewContext, sc: ScContainer): void {
  const { tr } = ctx
  const { doc } = sc
  let app = ''
  let cacheFormat = ''
  const mj = sc.parts.get('cache/model.json')
  if (mj) {
    try {
      const m = JSON.parse(new TextDecoder().decode(mj)) as { app?: string; format?: string }
      app = m.app ? `SolidCraft ${m.app}` : ''
      cacheFormat = m.format ?? ''
    } catch {
      // shown without it
    }
  }
  panel.append(
    heading(tr('설계', 'Design')),
    kvTable([
      [tr('이름', 'Name'), doc.name],
      [tr('형식', 'Format'), doc.format],
      [tr('저장 방식', 'Saved as'), sc.kind === 'json' ? tr('일반 JSON', 'plain JSON') : tr('패키지 (ZIP)', 'package (ZIP)')],
      [tr('단위', 'Units'), doc.units],
      [tr('피처', 'Features'), doc.features.length],
      [tr('컴포넌트', 'Components'), doc.components || ''],
      [tr('모델을 저장한 버전', 'Model saved by'), app],
      [tr('모델 캐시 형식', 'Model cache format'), cacheFormat],
      [tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)]
    ])
  )
  const meta = Object.entries(doc.metadata)
  if (meta.length) panel.append(heading(tr('메타데이터', 'Metadata')), kvTable(meta))
  if (sc.entries.length) panel.append(heading(tr(`패키지 구성 (${sc.entries.length})`, `Package contents (${sc.entries.length})`)), list(sc.entries.map((e) => [e.name, formatBytes(e.size)] as [string, string])))
}
