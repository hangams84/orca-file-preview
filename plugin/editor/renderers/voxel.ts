/** MagicaVoxel .vox: models (SIZE/XYZI), palette (RGBA, or MagicaVoxel's default), and the scene graph of
 *  newer files (nTRN/nGRP/nSHP transforms, LAYR layers, MATL materials). Each model becomes one mesh of its
 *  visible faces (hidden faces culled) with vertex colours from the palette, placed by the scene graph, and
 *  is shown in the 3D preview's viewer (model3d.ts renderObject). An info panel lists the models, the
 *  palette, materials and layers. */
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import * as THREE from '../../vendor/three.js'
import { renderObject, VIEWER_HOOK, type ViewerHook } from './model3d.ts'
import { VIEW_CSS } from './pointcloud.ts'
import { meshGrid, type VoxelMesh } from './voxel/mesh.ts'
import { parseVox, VoxError, type VoxFile } from './voxel/vox.ts'

/** Faces above this are refused (two triangles each). */
const MAX_FACES = 6_000_000

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  let vox: VoxFile
  try {
    vox = parseVox(ctx.bytes)
  } catch (e) {
    if (e instanceof VoxError) throw new PreviewError(e.code, tr(e.ko, e.message))
    if (e instanceof RangeError) throw new PreviewError('vox-damaged', tr('.vox 파일이 손상되었습니다.', 'The .vox file is damaged.'))
    throw e
  }
  await new Promise((r) => setTimeout(r, 0))
  ctx.signal.throwIfAborted?.()

  const group = new THREE.Group()
  const material = voxelMaterial()
  const meshes: (THREE.Mesh | null)[] = []
  let faces = 0
  // one mesh per model, shared by its instances
  for (const m of vox.models) {
    const [nx, ny, nz] = m.size
    const grid = new Uint8Array(nx * ny * nz)
    for (let i = 0; i < m.count; i++) {
      const x = m.voxels[i * 4], y = m.voxels[i * 4 + 1], z = m.voxels[i * 4 + 2], c = m.voxels[i * 4 + 3]
      if (x < nx && y < ny && z < nz && c) grid[x + nx * (y + ny * z)] = c
    }
    let mesh: VoxelMesh
    try {
      mesh = meshGrid(grid, nx, ny, nz, (c) => [vox.palette[c * 4], vox.palette[c * 4 + 1], vox.palette[c * 4 + 2]], { maxFaces: MAX_FACES - faces })
    } catch {
      throw new PreviewError('vox-too-large', tr('복셀 면이 너무 많아 표시할 수 없습니다.', 'The voxel models have too many faces to show.'))
    }
    faces += mesh.faces
    meshes.push(mesh.faces ? voxelMesh(mesh, material) : null)
  }
  const parts: { name: string; object: THREE.Object3D }[] = []
  vox.instances.forEach((inst, k) => {
    const base = meshes[inst.model]
    if (!base) return
    const model = vox.models[inst.model]
    const obj = k === vox.instances.findIndex((i) => i.model === inst.model) ? base : new THREE.Mesh(base.geometry, material)
    // world = T(t) · R · T(−floor(size / 2)): MagicaVoxel places a model's centre at its translation
    const r = inst.rotation
    const pivot = model.size.map((s) => -Math.floor(s / 2))
    const R = new THREE.Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1)
    const M = new THREE.Matrix4().makeTranslation(inst.translation[0], inst.translation[1], inst.translation[2]).multiply(R).multiply(new THREE.Matrix4().makeTranslation(pivot[0], pivot[1], pivot[2]))
    obj.matrixAutoUpdate = false
    obj.matrix.copy(M)
    obj.visible = !inst.hidden
    obj.name = inst.name || tr(`모델 ${inst.model}`, `Model ${inst.model}`)
    group.add(obj)
    parts.push({ name: `${obj.name} (${model.size.join('×')})`, object: obj })
  })
  if (!group.children.some((o) => o.visible)) {
    if (!group.children.length) throw new PreviewError('vox-empty', tr('.vox 파일의 모델에 복셀이 없습니다.', 'The models in this .vox file have no voxels.'))
    for (const o of group.children) o.visible = true
  }

  const totalVoxels = vox.models.reduce((s, m) => s + m.count, 0)
  const notes: string[] = []
  if (!vox.paletteFromFile) notes.push(tr('팔레트가 없어 MagicaVoxel 기본 팔레트로 칠했습니다.', 'No palette in the file: coloured with the MagicaVoxel default palette.'))
  if (!vox.sceneGraph && vox.models.length > 1) notes.push(tr(`장면 정보가 없어 모델 ${vox.models.length}개를 나란히 놓았습니다.`, `No scene graph: the ${vox.models.length} models are placed side by side.`))
  const hidden = vox.instances.filter((i) => i.hidden).length
  if (hidden) notes.push(tr(`숨김 상태의 모델 ${hidden}개는 부품 목록에서 켤 수 있습니다.`, `${hidden} hidden model(s) can be shown from the parts list.`))

  group.userData[VIEWER_HOOK] = (v: ViewerHook) => {
    v.stage.append(h('style', undefined, VIEW_CSS))
    const panel = infoPanel(vox, ctx)
    panel.hidden = true
    v.stage.append(panel)
    ctx.toolbar.separator()
    const btn = ctx.toolbar.button({
      label: tr('ⓘ 정보', 'ⓘ Info'),
      title: tr('모델, 팔레트, 재질, 레이어', 'Models, palette, materials and layers'),
      onClick: () => {
        panel.hidden = !panel.hidden
        btn.setAttribute('aria-pressed', String(!panel.hidden))
      }
    })
    btn.setAttribute('aria-pressed', 'false')
    btn.dataset.pcInfo = '1'
    panel.querySelector('.pc-close')?.addEventListener('click', () => {
      panel.hidden = true
      btn.setAttribute('aria-pressed', 'false')
    })
    document.body.dataset.voxFaces = String(faces)
    return () => {
      delete document.body.dataset.voxFaces
    }
  }
  const label = `MagicaVoxel v${vox.version} · ${tr(`모델 ${vox.models.length}`, `${vox.models.length} model${vox.models.length === 1 ? '' : 's'}`)} · ${tr(`복셀 ${totalVoxels.toLocaleString()}`, `${totalVoxels.toLocaleString('en-US')} voxels`)}`
  return renderObject(ctx, group, { label, units: tr('복셀', 'voxels'), zUp: true, notes, parts: parts.length > 1 ? parts : undefined })
}

/** Lit, flat-shaded material with vertex colours for voxel meshes (double-sided: mirrored transforms). */
export function voxelMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, flatShading: true, side: THREE.DoubleSide })
}

export function voxelMesh(m: VoxelMesh, material: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3))
  g.setAttribute('color', new THREE.BufferAttribute(m.color, 3))
  g.setIndex(new THREE.BufferAttribute(m.index, 1))
  return new THREE.Mesh(g, material)
}

function infoPanel(vox: VoxFile, ctx: PreviewContext): HTMLElement {
  const { tr } = ctx
  const panel = h('div', 'pc-info')
  panel.setAttribute('role', 'region')
  panel.setAttribute('aria-label', tr('복셀 정보', 'Voxel info'))
  const close = h('button', 'pc-close', '×')
  close.type = 'button'
  close.title = tr('닫기', 'Close')
  panel.append(close)
  const table = (head: string[], rows: string[][], numCols: number[] = []) => {
    const t = h('table')
    const hr = h('tr')
    head.forEach((c, i) => hr.append(h('th', numCols.includes(i) ? 'num' : undefined, c)))
    t.append(hr)
    for (const r of rows) {
      const row = h('tr')
      r.forEach((c, i) => row.append(h('td', numCols.includes(i) ? 'num' : undefined, c)))
      t.append(row)
    }
    return t
  }
  panel.append(h('h3', undefined, tr(`모델 ${vox.models.length}개`, `Models (${vox.models.length})`)))
  panel.append(table([tr('#', '#'), tr('크기', 'Size'), tr('복셀', 'Voxels')], vox.models.map((m, i) => [String(i), m.size.join(' × '), m.count.toLocaleString()]), [0, 2]))
  if (vox.sceneGraph) {
    panel.append(h('h3', undefined, tr(`장면 배치 ${vox.instances.length}개`, `Placements (${vox.instances.length})`)))
    panel.append(
      table(
        [tr('이름', 'Name'), tr('모델', 'Model'), tr('위치', 'Translation'), tr('레이어', 'Layer')],
        vox.instances.map((i) => [(i.name || '—') + (i.hidden ? tr(' (숨김)', ' (hidden)') : ''), String(i.model), i.translation.join(', '), i.layer >= 0 ? String(i.layer) : '—']),
        [1, 3]
      )
    )
  }
  // palette: colours used by the models, marked
  const used = new Set<number>()
  for (const m of vox.models) for (let i = 0; i < m.count; i++) used.add(m.voxels[i * 4 + 3])
  panel.append(h('h3', undefined, tr(`팔레트 (${vox.paletteFromFile ? '파일' : '기본'}) · 사용 ${used.size}색`, `Palette (${vox.paletteFromFile ? 'from the file' : 'default'}) · ${used.size} used`)))
  const grid = h('div')
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(16,1fr);gap:1px;max-width:320px'
  grid.dataset.voxPalette = '1'
  for (let c = 1; c < 256; c++) {
    const sw = h('span')
    const p = vox.palette
    sw.style.cssText = `aspect-ratio:1;background:rgb(${p[c * 4]},${p[c * 4 + 1]},${p[c * 4 + 2]});${used.has(c) ? 'outline:2px solid var(--orca-foreground,#000);outline-offset:-1px;z-index:1' : 'opacity:.55'}`
    sw.title = `${c}: #${[0, 1, 2].map((k) => p[c * 4 + k].toString(16).padStart(2, '0')).join('')}${used.has(c) ? tr(' (사용)', ' (used)') : ''}`
    grid.append(sw)
  }
  panel.append(grid)
  if (vox.materials.length) {
    panel.append(h('h3', undefined, tr(`재질 ${vox.materials.length}개`, `Materials (${vox.materials.length})`)))
    panel.append(
      table(
        [tr('색 번호', 'Index'), tr('종류', 'Type'), tr('속성', 'Properties')],
        vox.materials.slice(0, 256).map((m) => [String(m.id), (m.props._type ?? '').replace(/^_/, '') || '—', Object.entries(m.props).filter(([k]) => k !== '_type').map(([k, v]) => `${k.replace(/^_/, '')}=${v}`).join(' ')]),
        [0]
      )
    )
  }
  if (vox.layers.length) {
    panel.append(h('h3', undefined, tr(`레이어 ${vox.layers.length}개`, `Layers (${vox.layers.length})`)))
    panel.append(table(['#', tr('이름', 'Name'), tr('표시', 'Visible')], vox.layers.map((l) => [String(l.id), l.name || '—', l.hidden ? tr('숨김', 'hidden') : tr('예', 'yes')]), [0]))
  }
  const chunks = Object.entries(vox.chunks).map(([k, n]) => `${k}×${n}`).join(' ')
  panel.append(h('h3', undefined, tr('청크', 'Chunks')), h('div', undefined, chunks))
  return panel
}
