/** 3MF files: slicer projects (Bambu Studio / OrcaSlicer, PrusaSlicer, Cura) and 3MF Production Extension
 *  packages (`p:path` components in 3D/Objects/*.model) are read here: objects with their parts (normal,
 *  modifier, negative, support blocker/enforcer), extruder/filament assignment and per-triangle colour
 *  painting (`paint_color`, `slic3rpe:mmu_segmentation`), plates with their beds and thumbnails, filaments
 *  and a print-settings summary. Sliced files (`Metadata/plate_N.gcode`, .gcode.3mf) show their plate
 *  toolpaths (gcode.ts). Plain 3MF models without any of this go to the three.js loader (model3d.ts). */
import * as THREE from '../../vendor/three.js'
import { strFromU8, unzipSync } from '../../vendor/zip.js'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { renderObject, VIEWER_HOOK, type ViewerHook } from './model3d.ts'
import { summarize } from './gcode/meta.ts'
import { TOOL_COLORS } from './gcode/model.ts'
import { iniPairs, normPath, paintState, parseModelXml, plateColumns, type Mesh3mf, type ModelFile, type Object3mf } from './print3mf/model.ts'

export { paintState, parseModelXml, plateColumns }

export function toMatrix(t: number[] | null): THREE.Matrix4 {
  const m = new THREE.Matrix4()
  if (!t) return m
  m.set(t[0], t[3], t[6], t[9], t[1], t[4], t[7], t[10], t[2], t[5], t[8], t[11], 0, 0, 0, 1)
  return m
}

// ------------------------------------------------------------------------------------------------ slicer metadata

interface PartInfo {
  name: string
  subtype: string
  extruder: number
  meta: [string, string][]
}
interface ObjectInfo {
  name: string
  extruder: number
  parts: Map<string, PartInfo>
  /** PrusaSlicer volumes: triangle ranges of the object's mesh. */
  volumes: { first: number; last: number; info: PartInfo }[]
  meta: [string, string][]
}
interface Plate {
  id: number
  name: string
  thumbnail: string
  instances: { objectId: string; instance: number }[]
}

interface Project {
  slicer: string
  objects: Map<string, ObjectInfo>
  plates: Plate[]
  settings: [string, string][]
  filamentColors: string[]
  filamentTypes: string[]
  bed: [number, number][] | null
}

function xmlDoc(text: string): Document | null {
  const d = new DOMParser().parseFromString(text, 'application/xml')
  return d.querySelector('parsererror') ? null : d
}

function metaOf(el: Element): [string, string][] {
  return Array.from(el.children)
    .filter((c) => c.tagName === 'metadata')
    .map((c) => [c.getAttribute('key') ?? '', c.getAttribute('value') ?? ''] as [string, string])
}

function readProject(files: Record<string, Uint8Array>): Project {
  const text = (k: string) => (files[k] ? strFromU8(files[k]) : '')
  const proj: Project = { slicer: '', objects: new Map(), plates: [], settings: [], filamentColors: [], filamentTypes: [], bed: null }
  // Bambu Studio / OrcaSlicer
  const ms = text('Metadata/model_settings.config')
  if (ms) {
    proj.slicer = 'Bambu Studio / OrcaSlicer'
    const d = xmlDoc(ms)
    if (d) {
      for (const o of Array.from(d.documentElement.children).filter((c) => c.tagName === 'object')) {
        const meta = metaOf(o)
        const get = (k: string) => meta.find(([a]) => a === k)?.[1]
        const info: ObjectInfo = { name: get('name') ?? '', extruder: Number(get('extruder') ?? 1) || 1, parts: new Map(), volumes: [], meta: meta.filter(([k]) => k !== 'name' && k !== 'extruder') }
        for (const p of Array.from(o.children).filter((c) => c.tagName === 'part')) {
          const pm = metaOf(p)
          const pg = (k: string) => pm.find(([a]) => a === k)?.[1]
          info.parts.set(p.getAttribute('id') ?? '', { name: pg('name') ?? '', subtype: p.getAttribute('subtype') ?? 'normal_part', extruder: Number(pg('extruder') ?? 0) || 0, meta: pm.filter(([k]) => !['name', 'extruder', 'matrix', 'source_file', 'source_object_id', 'source_volume_id', 'source_offset_x', 'source_offset_y', 'source_offset_z'].includes(k)) })
        }
        proj.objects.set(o.getAttribute('id') ?? '', info)
      }
      for (const pl of Array.from(d.documentElement.children).filter((c) => c.tagName === 'plate')) {
        const pm = metaOf(pl)
        const pg = (k: string) => pm.find(([a]) => a === k)?.[1]
        proj.plates.push({
          id: Number(pg('plater_id') ?? proj.plates.length + 1),
          name: pg('plater_name') ?? '',
          thumbnail: pg('thumbnail_file') ?? '',
          instances: Array.from(pl.getElementsByTagName('model_instance')).map((mi) => {
            const mm = metaOf(mi)
            return { objectId: mm.find(([k]) => k === 'object_id')?.[1] ?? '', instance: Number(mm.find(([k]) => k === 'instance_id')?.[1] ?? 0) }
          })
        })
      }
    }
  }
  const ps = text('Metadata/project_settings.config')
  if (ps) {
    proj.slicer ||= 'Bambu Studio / OrcaSlicer'
    try {
      const j = JSON.parse(ps) as Record<string, unknown>
      for (const [k, v] of Object.entries(j)) proj.settings.push([k, Array.isArray(v) ? v.map(String).join(';') : typeof v === 'object' && v ? JSON.stringify(v) : String(v)])
    } catch {
      proj.settings.push(...iniPairs(ps))
    }
  }
  // PrusaSlicer
  const pe = Object.keys(files).find((k) => /^Metadata\/Slic3r_PE\.config$/i.test(k)) ?? Object.keys(files).find((k) => /^Metadata\/(PrusaSlicer|SuperSlicer)\.config$/i.test(k))
  if (pe) {
    proj.slicer ||= 'PrusaSlicer'
    proj.settings.push(...iniPairs(text(pe)))
  }
  const pem = Object.keys(files).find((k) => /^Metadata\/(Slic3r_PE_model|PrusaSlicer_model|SuperSlicer_model)\.config$/i.test(k))
  if (pem) {
    proj.slicer ||= 'PrusaSlicer'
    const d = xmlDoc(text(pem))
    if (d) {
      for (const o of Array.from(d.getElementsByTagName('object'))) {
        const om = Array.from(o.children).filter((c) => c.tagName === 'metadata' && c.getAttribute('type') === 'object').map((c) => [c.getAttribute('key') ?? '', c.getAttribute('value') ?? ''] as [string, string])
        const og = (k: string) => om.find(([a]) => a === k)?.[1]
        const info: ObjectInfo = { name: og('name') ?? '', extruder: Number(og('extruder') ?? 1) || 1, parts: new Map(), volumes: [], meta: om.filter(([k]) => k !== 'name' && k !== 'extruder') }
        for (const v of Array.from(o.getElementsByTagName('volume'))) {
          const vm = Array.from(v.children).filter((c) => c.tagName === 'metadata').map((c) => [c.getAttribute('key') ?? '', c.getAttribute('value') ?? ''] as [string, string])
          const vg = (k: string) => vm.find(([a]) => a === k)?.[1]
          const vt = vg('volume_type') ?? (vg('modifier') === '1' ? 'ParameterModifier' : 'ModelPart')
          const subtype = vt === 'ParameterModifier' ? 'modifier_part' : vt === 'NegativeVolume' ? 'negative_part' : vt === 'SupportBlocker' ? 'support_blocker' : vt === 'SupportEnforcer' ? 'support_enforcer' : 'normal_part'
          info.volumes.push({ first: Number(v.getAttribute('firstid') ?? 0), last: Number(v.getAttribute('lastid') ?? -1), info: { name: vg('name') ?? '', subtype, extruder: Number(vg('extruder') ?? 0) || 0, meta: vm.filter(([k]) => !['name', 'extruder', 'matrix', 'volume_type', 'modifier', 'source_object_id', 'source_volume_id', 'source_offset_x', 'source_offset_y', 'source_offset_z', 'source_file', 'source_in_inches', 'source_in_meters'].includes(k)) } })
        }
        proj.objects.set(o.getAttribute('id') ?? '', info)
      }
    }
  }
  // Cura project: settings in Cura/*.cfg
  const cura = Object.keys(files).filter((k) => /^Cura\/.*\.cfg$/i.test(k))
  if (cura.length) {
    proj.slicer ||= 'Cura'
    for (const k of cura) for (const [a, b] of iniPairs(text(k))) proj.settings.push([a, b])
  }
  const get = (k: string) => proj.settings.find(([a]) => a === k)?.[1]
  const fc = get('filament_colour') ?? get('extruder_colour')
  if (fc) proj.filamentColors = fc.split(/[;,]/).map((c) => (/^#[0-9a-f]{6}/i.test(c.trim()) ? c.trim().slice(0, 7) : ''))
  const ec = get('extruder_colour')
  if (ec) {
    // PrusaSlicer: an extruder colour, when set, wins over the filament colour
    ec.split(/[;,]/).forEach((c, i) => {
      if (/^#[0-9a-f]{6}/i.test(c.trim())) proj.filamentColors[i] = c.trim().slice(0, 7)
    })
  }
  const ft = get('filament_type')
  if (ft) proj.filamentTypes = ft.split(/[;,]/).map((x) => x.trim())
  const area = get('printable_area') ?? get('bed_shape')
  if (area) {
    const pts = area.split(/[;,]/).map((p) => p.trim().split('x').map(Number) as [number, number]).filter((p) => p.length === 2 && p.every(Number.isFinite))
    if (pts.length >= 3) proj.bed = pts
  }
  if (!proj.bed && get('machine_width') && get('machine_depth')) {
    const w = Number(get('machine_width'))
    const d = Number(get('machine_depth'))
    if (w > 0 && d > 0) proj.bed = [[0, 0], [w, 0], [w, d], [0, d]]
  }
  return proj
}


// ------------------------------------------------------------------------------------------------ rendering

const pickedPlate = new Map<string, string>()

/** True when a 3MF needs this reader (a slicer project, Production Extension components, painting). */
export function isProject(files: Record<string, Uint8Array>): boolean {
  const names = Object.keys(files)
  if (names.some((k) => /^Metadata\/(model_settings|project_settings|Slic3r_PE|Slic3r_PE_model|PrusaSlicer|PrusaSlicer_model)\.config$/i.test(k) || /^Metadata\/plate_\d+\.(json|gcode|png)$/i.test(k) || /^Cura\//i.test(k) || /^3D\/Objects\//i.test(k))) return true
  return names.some((k) => /\.model$/i.test(k) && /\bp:path\s*=|paint_color\s*=|mmu_segmentation\s*=/.test(strFromU8(files[k].subarray(0, 1 << 20))))
}

export async function render(ctx: PreviewContext, given?: Record<string, Uint8Array>): Promise<() => void> {
  const { tr } = ctx
  let files = given
  if (!files) {
    const bytes = ctx.source ? await ctx.source.read(0, ctx.source.size) : ctx.bytes
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      // not a zip: the 3D loader explains it
      return (await import('./model3d.ts')).render({ ...ctx, fileType: '3mf' })
    }
    try {
      files = unzipSync(bytes)
    } catch {
      throw new PreviewError('3mf-zip', tr('3MF(ZIP) 압축이 손상되었거나 잘렸습니다.', 'The 3MF (zip) archive is damaged or cut off.'))
    }
  }
  if (Object.keys(files).some((k) => /^\/?Metadata\/plate_\d+\.gcode$/i.test(k))) return (await import('./gcode.ts')).renderSliced(ctx, files)
  if (!isProject(files)) return (await import('./model3d.ts')).render({ ...ctx, fileType: '3mf' })
  return renderProject(ctx, files)
}

async function renderProject(ctx: PreviewContext, files: Record<string, Uint8Array>): Promise<() => void> {
  const { tr, signal } = ctx
  const size = ctx.source ? ctx.source.size : ctx.bytes.byteLength
  // the root model part: from the package relationships, else the usual name
  let rootPath = '3D/3dmodel.model'
  const rels = files['_rels/.rels'] ? strFromU8(files['_rels/.rels']) : ''
  const rel = /<Relationship\b[^>]*Type="[^"]*\/3dmodel"[^>]*>/i.exec(rels)?.[0]
  const target = rel ? /Target="([^"]+)"/.exec(rel)?.[1] : undefined
  if (target && files[normPath(target)]) rootPath = normPath(target)
  if (!files[rootPath]) rootPath = Object.keys(files).find((k) => /^3D\/[^/]+\.model$/i.test(k)) ?? rootPath
  if (!files[rootPath]) throw new PreviewError('3mf-model', tr('3MF 안에 3D 모델(3D/3dmodel.model)이 없습니다.', 'The 3MF has no 3D model part (3D/3dmodel.model).'))
  const models = new Map<string, ModelFile>()
  const notes: string[] = []
  const load = (path: string): ModelFile | null => {
    if (models.has(path)) return models.get(path)!
    const b = files[path]
    if (!b) return null
    try {
      const m = parseModelXml(strFromU8(b), path)
      models.set(path, m)
      return m
    } catch {
      notes.push(tr(`${path}를 읽을 수 없습니다 (손상).`, `${path} could not be read (damaged).`))
      return null
    }
  }
  await new Promise((r) => setTimeout(r, 0))
  const root = load(rootPath)
  if (!root) throw new PreviewError('3mf-model', tr('3MF의 3D 모델 XML이 손상되었거나 잘렸습니다.', 'The 3D model XML of this 3MF is damaged or cut off.'))
  const proj = readProject(files)
  const colorOf = (filament: number): string => (filament >= 1 ? proj.filamentColors[filament - 1] || TOOL_COLORS[(filament - 1) % TOOL_COLORS.length] : '#b4bac4')

  // instances in build order (instance index per object), with plate membership
  const counter = new Map<string, number>()
  const items = root.build.map((b, i) => {
    const n = counter.get(b.objectId) ?? 0
    counter.set(b.objectId, n + 1)
    return { ...b, index: i, instance: n }
  })
  const plates = proj.plates.length ? proj.plates : [{ id: 1, name: '', thumbnail: '', instances: items.map((it) => ({ objectId: it.objectId, instance: it.instance })) }]
  const key = `${size}:${items.length}:${plates.length}`
  const choice = pickedPlate.get(key) ?? String(plates[0].id)
  const showAll = choice === 'all'
  const plate = plates.find((p) => String(p.id) === choice) ?? plates[0]
  const onPlate = (it: (typeof items)[number]) => showAll || plate.instances.some((x) => x.objectId === it.objectId && x.instance === it.instance) || (!proj.plates.length)
  if (plates.length > 1) {
    const sel = ctx.toolbar.select(
      tr('플레이트', 'Plate'),
      [...plates.map((p) => ({ value: String(p.id), label: `${tr('플레이트', 'Plate')} ${p.id}${p.name ? `: ${p.name}` : ''}` })), { value: 'all', label: tr('모든 플레이트', 'All plates') }],
      (v) => {
        pickedPlate.set(key, v)
        ctx.rerender?.()
      }
    )
    sel.value = showAll ? 'all' : String(plate.id)
    sel.classList.add('p3-plate')
    ctx.toolbar.separator()
  }

  // geometry, shared between instances of one mesh with one colouring
  const geoms = new Map<string, THREE.BufferGeometry>()
  const materials: THREE.Material[] = []
  const matFor = (subtype: string): THREE.Material => {
    const transparent = subtype !== 'normal_part'
    const color = subtype === 'negative_part' ? 0xe04040 : subtype === 'support_blocker' ? 0xff6060 : subtype === 'support_enforcer' ? 0x40c060 : subtype === 'modifier_part' ? 0xf0c040 : 0xffffff
    const m = new THREE.MeshStandardMaterial({ color, vertexColors: !transparent, roughness: 0.6, metalness: 0.02, side: THREE.DoubleSide, transparent, opacity: transparent ? 0.28 : 1, depthWrite: !transparent, flatShading: true })
    materials.push(m)
    return m
  }
  const matCache = new Map<string, THREE.Material>()
  const material = (subtype: string) => matCache.get(subtype) ?? (matCache.set(subtype, matFor(subtype)), matCache.get(subtype)!)
  let triangles = 0
  let painted = 0
  const filamentsUsed = new Set<number>()
  /** Geometry of triangles [first, last] of a mesh, coloured by painting, else the part's filament. */
  const geometry = (gkey: string, mesh: Mesh3mf, unit: number, filament: number, first = 0, last = mesh.tri.length / 3 - 1): THREE.BufferGeometry => {
    const k = `${gkey}#${filament}#${first}-${last}`
    const have = geoms.get(k)
    if (have) return have
    const nt = Math.max(0, Math.min(mesh.tri.length / 3 - 1, last) - first + 1)
    const pos = new Float32Array(nt * 9)
    const col = new Float32Array(nt * 9)
    const base = new THREE.Color(colorOf(filament))
    const c = new THREE.Color()
    const nv = mesh.pos.length / 3
    for (let t = 0; t < nt; t++) {
      const ti = first + t
      for (let k2 = 0; k2 < 3; k2++) {
        const v = mesh.tri[ti * 3 + k2]
        const o = t * 9 + k2 * 3
        if (v < nv) {
          pos[o] = mesh.pos[v * 3] * unit
          pos[o + 1] = mesh.pos[v * 3 + 1] * unit
          pos[o + 2] = mesh.pos[v * 3 + 2] * unit
        }
      }
      let cc = base
      const st = mesh.paint ? mesh.paint[ti] : 0
      if (st > 0) {
        cc = c.set(colorOf(st))
        painted++
        filamentsUsed.add(st)
      } else if (mesh.color && mesh.color[ti] >= 0) cc = c.setHex(mesh.color[ti])
      for (let k2 = 0; k2 < 3; k2++) {
        col[t * 9 + k2 * 3] = cc.r
        col[t * 9 + k2 * 3 + 1] = cc.g
        col[t * 9 + k2 * 3 + 2] = cc.b
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.computeVertexNormals()
    geoms.set(k, g)
    return g
  }

  const scene = new THREE.Group()
  const parts: { name: string; object: THREE.Object3D }[] = []
  const objectRows: { name: string; instances: number; parts: string[]; triangles: number; painted: number; filament: number; meta: [string, string][] }[] = []
  const rowOf = new Map<string, (typeof objectRows)[number]>()
  let missing = 0
  for (const it of items) {
    const info = proj.objects.get(it.objectId)
    const file = it.path === rootPath ? root : load(it.path)
    const obj = file?.objects.get(it.objectId)
    if (!file || !obj) {
      missing++
      continue
    }
    const objName = info?.name || obj.name || obj.meta.name || `${tr('객체', 'Object')} ${it.objectId}`
    let row = rowOf.get(it.objectId)
    if (!row) {
      row = { name: objName, instances: 0, parts: [], triangles: 0, painted: 0, filament: info?.extruder ?? 1, meta: info?.meta ?? [] }
      rowOf.set(it.objectId, row)
      objectRows.push(row)
    }
    row.instances++
    if (!onPlate(it)) continue
    const group = new THREE.Group()
    group.name = `${objName}${(counter.get(it.objectId) ?? 1) > 1 ? ` #${it.instance + 1}` : ''}`
    group.applyMatrix4(toMatrix(it.transform))
    const objFilament = info?.extruder ?? 1
    // parts: the object's own mesh (PrusaSlicer volumes split it) and its components, recursively
    const addMesh = (mesh: Mesh3mf, unit: number, gkey: string, partId: string, m: THREE.Matrix4, depthName: string) => {
      if (info?.volumes.length) {
        for (const v of info.volumes) {
          const fil = v.info.extruder || objFilament
          const sub = v.info.subtype
          const mm = new THREE.Mesh(geometry(gkey, mesh, unit, fil, v.first, v.last), material(sub))
          mm.applyMatrix4(m)
          mm.name = v.info.name || depthName
          group.add(mm)
          if (sub === 'normal_part') filamentsUsed.add(fil)
          if (it.instance === 0) row!.parts.push(`${v.info.name || depthName} (${subtypeName(sub, tr)}${sub === 'normal_part' ? ` · ${tr('필라멘트', 'filament')} ${fil}` : ''})`)
        }
      } else {
        const pi = info?.parts.get(partId)
        const sub = pi?.subtype ?? (obj.type === 'support' ? 'support_blocker' : 'normal_part')
        const fil = pi?.extruder || objFilament
        const mm = new THREE.Mesh(geometry(gkey, mesh, unit, fil), material(sub))
        mm.applyMatrix4(m)
        mm.name = pi?.name || depthName
        group.add(mm)
        if (sub === 'normal_part') filamentsUsed.add(fil)
        if (it.instance === 0) row!.parts.push(`${pi?.name || depthName} (${subtypeName(sub, tr)}${sub === 'normal_part' ? ` · ${tr('필라멘트', 'filament')} ${fil}` : ''})`)
      }
      if (it.instance === 0) {
        row!.triangles += mesh.tri.length / 3
        row!.painted += mesh.paint ? mesh.paint.reduce((a, s) => a + (s > 0 ? 1 : 0), 0) : 0
      }
      triangles += mesh.tri.length / 3
    }
    const visit = (o: Object3mf, f: ModelFile, path: string, m: THREE.Matrix4, depth: number, partId: string) => {
      if (depth > 16) return
      if (o.mesh) addMesh(o.mesh, f.unit, `${path}#${o.id}`, partId, m, o.name || objName)
      for (const c of o.components) {
        const cf = c.path === path ? f : c.path === rootPath ? root : load(c.path)
        const co = cf?.objects.get(c.objectId)
        if (!cf || !co) {
          missing++
          continue
        }
        visit(co, cf, c.path, m.clone().multiply(toMatrix(c.transform)), depth + 1, c.objectId)
      }
    }
    visit(obj, file, it.path, new THREE.Matrix4(), 0, it.objectId)
    scene.add(group)
    parts.push({ name: group.name, object: group })
  }
  if (missing) notes.push(tr(`참조한 객체 ${missing}개를 찾지 못했습니다.`, `${missing} referenced object(s) are missing from the package.`))
  if (!scene.children.length) {
    if (!items.length && !/<\/(\w+:)?model\s*>|<(\w+:)?model\b[^>]*\/>/.test(strFromU8(files[rootPath].subarray(-4096)))) throw new PreviewError('3mf-model', tr('3MF의 3D 모델 XML이 잘렸거나 손상되었습니다.', 'The 3D model XML of this 3MF is cut off or damaged.'))
    if (!items.length) throw new PreviewError('3mf-empty', tr('이 3MF에는 배치된 객체가 없습니다.', 'This 3MF has no placed objects.'))
    notes.push(tr('이 플레이트에는 객체가 없습니다.', 'This plate has no objects.'))
  }
  // beds: the printable area of each shown plate (plates sit side by side, 1.2 × the bed size apart)
  if (proj.bed) {
    const xs = proj.bed.map((p) => p[0])
    const ys = proj.bed.map((p) => p[1])
    const bw = Math.max(...xs) - Math.min(...xs)
    const bd = Math.max(...ys) - Math.min(...ys)
    const cols = plateColumns(plates.length)
    const shownPlates = showAll ? plates : [plate]
    for (const pl of shownPlates) {
      const idx = plates.indexOf(pl)
      const ox = proj.plates.length > 1 ? (idx % cols) * bw * 1.2 : 0
      const oy = proj.plates.length > 1 ? -Math.floor(idx / cols) * bd * 1.2 : 0
      scene.add(bedObject(proj.bed, ox, oy, `${tr('플레이트', 'Plate')} ${pl.id}`, materials))
    }
  }
  if (!proj.slicer && Object.keys(files).some((k) => /^3D\/Objects\//i.test(k))) proj.slicer = tr('3MF 생산 확장', '3MF Production Extension')
  const app = root.metadata.find(([k]) => /application/i.test(k))?.[1] ?? ''
  const title = root.metadata.find(([k]) => /^title$/i.test(k))?.[1] ?? ''

  // info panel (objects, filaments, settings, thumbnails)
  const urls: string[] = []
  const panel = buildPanel()
  const btn = ctx.toolbar.button({
    label: 'ⓘ',
    title: tr('프로젝트 정보 (객체·필라멘트·설정)', 'Project info (objects, filaments, settings)'),
    onClick: () => {
      const on = panel.style.display === 'none'
      panel.style.display = on ? 'block' : 'none'
      btn.setAttribute('aria-pressed', String(on))
    }
  })
  btn.classList.add('p3-info-btn')
  const open = !ctx.compact
  panel.style.display = open ? 'block' : 'none'
  btn.setAttribute('aria-pressed', String(open))
  scene.userData[VIEWER_HOOK] = (v: ViewerHook) => {
    v.stage.append(panel)
    return () => {
      for (const u of urls) URL.revokeObjectURL(u)
    }
  }
  const disposeExtra = () => {
    for (const g of geoms.values()) g.dispose()
    for (const m of materials) m.dispose()
  }
  signal.addEventListener('abort', disposeExtra, { once: true })
  const label = `3MF · ${proj.slicer || tr('프로젝트', 'project')}${proj.plates.length > 1 ? ` · ${showAll ? tr('모든 플레이트', 'all plates') : `${tr('플레이트', 'plate')} ${plate.id}/${plates.length}`}` : ''}`
  const done = await renderObject(ctx, scene, { label, units: 'mm', zUp: true, notes, parts: parts.length > 1 ? parts : undefined })
  ctx.toolbar.info(
    [label, tr(`객체 ${objectRows.length}`, `${objectRows.length} objects`), tr(`삼각형 ${triangles.toLocaleString()}`, `${triangles.toLocaleString()} triangles`), painted ? tr(`칠한 삼각형 ${painted.toLocaleString()}`, `${painted.toLocaleString()} painted`) : '', formatBytes(size)].filter(Boolean).join(' · ')
  )
  document.body.dataset.p3Objects = String(objectRows.length)
  document.body.dataset.p3Plates = String(plates.length)
  return () => {
    done()
    disposeExtra()
    delete document.body.dataset.p3Objects
    delete document.body.dataset.p3Plates
  }

  function buildPanel(): HTMLElement {
    const el = h('div', 'p3-panel')
    el.style.cssText =
      'position:absolute;right:8px;top:8px;bottom:8px;width:min(340px,calc(100% - 16px));overflow:auto;box-sizing:border-box;padding:6px 8px;font-size:12px;' +
      'background:color-mix(in srgb,var(--orca-card,#fafafa) 92%,transparent);border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px);z-index:2'
    el.append(
      h(
        'style',
        undefined,
        `.p3-panel table{border-collapse:collapse;width:100%}.p3-panel td,.p3-panel th{padding:2px 4px;border-bottom:1px solid color-mix(in srgb,var(--orca-border,#ddd) 60%,transparent);text-align:left;vertical-align:top}
         .p3-panel th{color:var(--orca-muted-foreground,#666);font-weight:600}.p3-panel h3{font-size:12px;margin:8px 0 4px}.p3-panel .p3-sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px;border:1px solid rgba(127,127,127,.5)}
         .p3-panel img{max-width:100%;display:block;margin:4px 0;border:1px solid var(--orca-border,#ddd);background:repeating-conic-gradient(#8883 0% 25%,transparent 0% 50%) 50%/12px 12px}.p3-panel input{width:100%;box-sizing:border-box;font:inherit}
         .p3-panel details summary{cursor:pointer;font-weight:600;margin:8px 0 4px}`
      )
    )
    const table = (rows: [string, string | Node][]) => {
      const t = h('table')
      for (const [k, v] of rows) {
        const r = h('tr')
        const td = h('td')
        td.append(v)
        r.append(h('th', undefined, k), td)
        t.append(r)
      }
      return t
    }
    const proj_: [string, string][] = [[tr('형식', 'Format'), proj.slicer || tr('3MF 모델', '3MF model')]]
    if (app) proj_.push([tr('만든 프로그램', 'Application'), app])
    if (title) proj_.push([tr('제목', 'Title'), title])
    proj_.push([tr('플레이트', 'Plates'), String(plates.length)])
    proj_.push([tr('객체', 'Objects'), `${objectRows.length} (${tr('배치', 'instances')} ${items.length})`])
    el.append(h('h3', undefined, tr('프로젝트', 'Project')), table(proj_))
    // plate thumbnail
    const thumbPath = (!showAll && plate.thumbnail ? normPath(plate.thumbnail) : '') || (files[`Metadata/plate_${plate.id}.png`] ? `Metadata/plate_${plate.id}.png` : '') || ['Metadata/thumbnail.png', 'Thumbnails/thumbnail.png', 'Metadata/plate_1.png'].find((k) => files[k]) || ''
    if (thumbPath && files[thumbPath]) {
      const url = URL.createObjectURL(new Blob([files[thumbPath] as BlobPart], { type: /\.jpe?g$/i.test(thumbPath) ? 'image/jpeg' : 'image/png' }))
      urls.push(url)
      const img = h('img')
      img.src = url
      img.alt = thumbPath
      el.append(h('h3', undefined, showAll ? tr('미리보기 그림', 'Thumbnail') : `${tr('플레이트', 'Plate')} ${plate.id}${plate.name ? `: ${plate.name}` : ''}`), img)
    }
    // objects
    el.append(h('h3', undefined, tr(`객체 ${objectRows.length}`, `${objectRows.length} objects`)))
    const ot = h('table')
    for (const r of objectRows) {
      const tr_ = h('tr')
      const c0 = h('td')
      const s = h('span', 'p3-sw')
      s.style.background = colorOf(r.filament)
      c0.append(s, document.createTextNode(`${r.name}${r.instances > 1 ? ` ×${r.instances}` : ''}`))
      const c1 = h('td', undefined, [`${tr('필라멘트', 'Filament')} ${r.filament}`, ...r.parts, r.painted ? tr(`칠한 삼각형 ${r.painted}`, `${r.painted} painted triangles`) : '', ...r.meta.slice(0, 8).map(([k, v]) => `${k} = ${v}`)].filter(Boolean).join('\n'))
      c1.style.whiteSpace = 'pre-wrap'
      tr_.append(c0, c1)
      ot.append(tr_)
    }
    el.append(ot)
    // filaments
    const nf = Math.max(proj.filamentColors.length, proj.filamentTypes.length, ...filamentsUsed)
    if (nf > 0) {
      el.append(h('h3', undefined, tr('필라멘트', 'Filaments')))
      const ft = h('table')
      const vendors = (proj.settings.find(([k]) => k === 'filament_vendor')?.[1] ?? '').split(';')
      for (let i = 1; i <= nf; i++) {
        const tr_ = h('tr')
        const c0 = h('td')
        const s = h('span', 'p3-sw')
        s.style.background = colorOf(i)
        c0.append(s, document.createTextNode(`${i}`))
        tr_.append(c0, h('td', undefined, [proj.filamentTypes[i - 1], proj.filamentColors[i - 1], vendors[i - 1], filamentsUsed.has(i) ? tr('사용', 'used') : ''].filter(Boolean).join(' · ')))
        ft.append(tr_)
      }
      el.append(ft)
    }
    // settings
    const sum = summarize(proj.settings, tr)
    if (sum.length) el.append(h('h3', undefined, tr('출력 설정 요약', 'Print settings summary')), table(sum))
    if (proj.settings.length) {
      const det = h('details')
      det.append(h('summary', undefined, tr(`모든 설정 (${proj.settings.length})`, `All settings (${proj.settings.length})`)))
      const input = h('input')
      input.type = 'search'
      input.placeholder = tr('설정 찾기…', 'Filter settings…')
      const holder = h('div')
      const fill = () => {
        const q = input.value.trim().toLowerCase()
        holder.replaceChildren(table(proj.settings.filter(([k, v]) => !q || k.toLowerCase().includes(q) || v.toLowerCase().includes(q)).slice(0, 1500).map(([k, v]) => [k, v.length > 200 ? v.slice(0, 197) + '…' : v])))
      }
      input.addEventListener('input', fill)
      det.addEventListener('toggle', () => det.open && !holder.childElementCount && fill(), { once: false })
      det.append(input, holder)
      el.append(det)
    }
    // plate list
    if (proj.plates.length > 1) {
      el.append(h('h3', undefined, tr('플레이트', 'Plates')))
      el.append(table(proj.plates.map((p) => [`${p.id}${p.name ? ` ${p.name}` : ''}`, tr(`배치 ${p.instances.length}`, `${p.instances.length} instances`)])))
    }
    return el
  }
}

function subtypeName(s: string, tr: (ko: string, en: string) => string): string {
  switch (s) {
    case 'modifier_part':
      return tr('수정자', 'modifier')
    case 'negative_part':
      return tr('빼기 부품', 'negative part')
    case 'support_blocker':
      return tr('서포트 차단', 'support blocker')
    case 'support_enforcer':
      return tr('서포트 강제', 'support enforcer')
    default:
      return tr('부품', 'part')
  }
}


function bedObject(poly: [number, number][], ox: number, oy: number, name: string, materials: THREE.Material[]): THREE.Object3D {
  const g = new THREE.Group()
  g.name = name
  const shape: number[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    shape.push(a[0] + ox, a[1] + oy, 0, b[0] + ox, b[1] + oy, 0)
  }
  const lg = new THREE.BufferGeometry()
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(shape), 3))
  const lm = new THREE.LineBasicMaterial({ color: 0x7a8494 })
  materials.push(lm)
  g.add(new THREE.LineSegments(lg, lm))
  // a faint plate surface (fan triangulation of the outline)
  const tri: number[] = []
  for (let i = 1; i + 1 < poly.length; i++) for (const p of [poly[0], poly[i], poly[i + 1]]) tri.push(p[0] + ox, p[1] + oy, -0.05)
  const tg = new THREE.BufferGeometry()
  tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3))
  tg.computeVertexNormals()
  const tm = new THREE.MeshStandardMaterial({ color: 0x8f97a3, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
  materials.push(tm)
  g.add(new THREE.Mesh(tg, tm))
  return g
}
