/** Unity files: YAML scenes (.unity), prefabs, materials, animation clips, animator controllers and
 *  other assets (.asset), .meta files, binary serialized assets (Force Binary, built players), asset
 *  bundle headers and .unitypackage archives.
 *
 *  Scenes and prefabs show the GameObject hierarchy with an inspector of each object's components, a 3D
 *  layout (Unity's built-in primitives with their material colours, meshes of model files such as FBX
 *  when the file is in the package or the given folder, lights and cameras as small helpers, other
 *  meshes as placeholder boxes) and their PrefabInstances. Text documents arrive without
 *  their suffix, so the kind comes from the classes the file holds. Materials and prefabs that live in
 *  other files (and model files) resolve through the .unitypackage being browsed, or through a project folder handed over
 *  with 📁 (by the GUIDs in its .meta files). */
import { companionControls } from '../core/companions.ts'
import { decodeText, looksBinary } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, objectUrl } from '../core/ui.ts'
import { createPage, embed, heading, kvTable, note, type PropPage, type Tab } from './prop/view.ts'
import { clipInfo, controllerInfo, evaluate, subMachine, type ClipInfo, type ControllerInfo, type MachineInfo } from './unity/anim.ts'
import { BUILD_TARGETS, BUILTIN_EXTRA_GUID, BUILTIN_MATERIALS, BUILTIN_MESHES, BUILTIN_SHADERS, className, DEFAULT_RESOURCES_GUID, LIGHT_TYPES } from './unity/classes.ts'
import { gunzip, isGzip, PackageError, readPackage, type PackageAsset, type UnityPackage } from './unity/package.ts'
import { companionSource, hasExternalRefs, parseAsset, resolveScene, type AssetSource } from './unity/resolve.ts'
import { assetKind, buildHierarchy, docClass, docLabel, firstMaterial, materialInfo, transformTrs, type AssetKind, type Hierarchy, type PrefabInstanceInfo, type SceneNode } from './unity/scene.ts'
import { buildScene, referencedGuids } from './unity/scene3d.ts'
import { bundleSignature, looksSerialized, readBundleHeader, readSerialized, SerializedError, typeLabel } from './unity/serialized.ts'
import { adoptEngineStyles, baseName, card, chips, dataTable, fieldsView, fmtNum, splitView, stem, swatch, type RefNamer } from './unity/ui.ts'
import { isMap, num, parseUnityYaml, str, type Ref, type UnityDoc, type UnityFile, type YMap } from './unity/yaml.ts'

type Tr = PreviewContext['tr']

const MAX_TEXT = 96 * 1024 * 1024
const MAX_PACKAGE = 512 * 1024 * 1024
const MAX_BINARY = 512 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { bytes, tr } = ctx
  if (!bytes.byteLength) throw new PreviewError('empty', tr('빈 파일입니다.', 'The file is empty.'))
  adoptEngineStyles()
  if (isGzip(bytes) || ctx.fileType === 'unitypackage') return renderPackage(ctx)
  const bundle = bundleSignature(bytes)
  if (bundle) return renderBundle(ctx)
  if (looksBinary(bytes)) {
    if (looksSerialized(bytes)) return renderSerialized(ctx)
    throw new PreviewError(
      'format',
      tr(
        '이 파일은 Unity 텍스트(YAML) 에셋도, 바이너리 직렬화 파일(SerializedFile)도 아닙니다. 손상되었거나 다른 프로그램의 파일일 수 있습니다.',
        'This file is neither a Unity text (YAML) asset nor a binary serialized file (SerializedFile). It may be damaged or belong to another program.'
      )
    )
  }
  if (bytes.byteLength > MAX_TEXT) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  const { text } = decodeText(bytes)
  const source = await companionSource()
  return renderText(ctx, text, source, { companions: true })
}

interface TextOpts {
  /** Offer the 📁 control (not inside a package). */
  companions?: boolean
  /** Name of the asset (inside a package). */
  title?: string
}

/** A Unity YAML asset or .meta text. */
export async function renderText(ctx: PreviewContext, text: string, source: AssetSource | null, opts: TextOpts = {}): Promise<void | (() => void)> {
  const { tr } = ctx
  const start = text.replace(/^\uFEFF/, '').trimStart()
  if (/^fileFormatVersion:\s*\d/.test(start) && !/^---\s*!u!/m.test(start.slice(0, 65536))) return renderMeta(ctx, text, source)
  let file: UnityFile
  try {
    file = parseUnityYaml(text, ctx.signal)
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    throw new PreviewError('damaged', tr(`Unity YAML을 읽을 수 없습니다: ${(e as Error).message}`, `Cannot read the Unity YAML: ${(e as Error).message}`))
  }
  const typed = file.docs.filter((d) => d.classId !== 0 || d.type)
  if (!file.tagged || !typed.length) {
    throw new PreviewError(
      'format',
      tr(
        'Unity YAML 파일이 아닙니다: `%TAG !u! tag:unity3d.com,2011:` 머리말이나 `--- !u!<클래스 ID>` 문서가 없습니다.',
        'This is not a Unity YAML file: there is no `%TAG !u! tag:unity3d.com,2011:` header and no `--- !u!<classID>` documents.'
      )
    )
  }
  const kind = assetKind(file)
  const namer = refNamer(file, source, tr)
  const prefabName = (guid: string) => {
    const p = source?.path(guid)
    return p ? stem(p) : undefined
  }
  const labels: Record<AssetKind, [string, string]> = {
    scene: ['씬', 'scene'],
    prefab: ['프리팹', 'prefab'],
    material: ['머티리얼', 'material'],
    anim: ['애니메이션 클립', 'animation clip'],
    controller: ['애니메이터 컨트롤러', 'animator controller'],
    asset: ['에셋', 'asset']
  }
  const errors = file.docs.filter((d) => d.error).length
  ctx.toolbar.info(['Unity', tr(...labels[kind]), tr(`객체 ${file.docs.length.toLocaleString('en-US')}개`, `${file.docs.length.toLocaleString('en-US')} objects`)].join(' · '))
  let offCompanions: (() => void) | null = null
  if (opts.companions && ctx.rerender && hasExternalRefs(file)) {
    offCompanions = companionControls(ctx, () => ctx.rerender?.(), {
      what: { ko: 'Unity 프로젝트의 Assets 폴더(머티리얼·프리팹·모델 파일과 .meta 파일)', en: 'Unity project Assets folder (materials, prefabs, model files and their .meta files)' }
    })
  }
  const tabs: Tab[] = []
  const notes: HTMLElement[] = []
  if (errors) notes.push(note(tr(`문서 ${errors}개를 읽지 못했습니다. 나머지는 그대로 보여 줍니다.`, `${errors} documents could not be read; the rest is shown.`), 'warn'))
  if (kind === 'scene' || kind === 'prefab') {
    const hier = buildHierarchy(file, prefabName)
    tabs.push({ id: 'hierarchy', label: tr('계층 구조', 'Hierarchy'), build: (p) => hierarchyTab(p, ctx, file, hier, namer, source, notes) })
    tabs.push({ id: '3d', label: tr('3D 배치', '3D layout'), build: (p) => sceneTab(p, ctx, file, hier, source) })
    if (hier.prefabs.length) tabs.push({ id: 'prefabs', label: tr(`프리팹 인스턴스 (${hier.prefabs.length})`, `Prefab instances (${hier.prefabs.length})`), build: (p) => prefabsTab(p, ctx, file, hier, namer, source) })
  } else if (kind === 'material') {
    const d = firstMaterial(file)!
    tabs.push({ id: 'material', label: tr('머티리얼', 'Material'), build: (p) => materialTab(p, ctx, d, namer, notes) })
  } else if (kind === 'anim') {
    const clips = file.docs.filter((d) => d.classId === 74 || d.type === 'AnimationClip')
    tabs.push({ id: 'clip', label: tr('애니메이션', 'Animation'), build: (p) => clipTab(p, ctx, clips, namer, notes) })
  } else if (kind === 'controller') {
    const c = file.docs.find((d) => d.classId === 91 || d.type === 'AnimatorController')!
    tabs.push({ id: 'controller', label: tr('상태 머신', 'State machine'), build: (p) => controllerTab(p, ctx, file, c, namer, notes) })
  }
  tabs.push({ id: 'objects', label: tr(`객체 (${file.docs.length.toLocaleString('en-US')})`, `Objects (${file.docs.length.toLocaleString('en-US')})`), build: (p) => objectsTab(p, ctx, file, namer, tabs.length === 1 ? notes : []) })
  createPage(ctx, tabs)
  return () => offCompanions?.()
}

// ------------------------------------------------------------------------------------------ references

function refNamer(file: UnityFile, source: AssetSource | null, tr: Tr): RefNamer {
  return (r: Ref) => {
    if (r.fileID === '0' && !r.guid) return tr('없음', 'None')
    if (!r.guid) {
      const d = file.byId.get(r.fileID)
      return d ? docLabel(d, file) : tr(`객체 &${r.fileID} (이 파일에 없음)`, `object &${r.fileID} (not in this file)`)
    }
    if (r.guid === DEFAULT_RESOURCES_GUID) return `${BUILTIN_MESHES[r.fileID] ?? `fileID ${r.fileID}`} (${tr('기본 제공', 'built-in')})`
    if (r.guid === BUILTIN_EXTRA_GUID) return `${BUILTIN_MATERIALS[r.fileID] ?? BUILTIN_SHADERS[r.fileID] ?? `fileID ${r.fileID}`} (${tr('기본 제공', 'built-in')})`
    const p = source?.path(r.guid)
    if (p) return p
    return `GUID ${r.guid}${r.fileID !== '0' ? ` · fileID ${r.fileID}` : ''}`
  }
}

// ------------------------------------------------------------------------------------------- hierarchy

function hierarchyTab(panel: HTMLElement, ctx: PreviewContext, file: UnityFile, hier: Hierarchy, namer: RefNamer, source: AssetSource | null, notes: HTMLElement[]): void {
  const { tr } = ctx
  panel.append(...notes)
  if (!hier.nodes.size) {
    panel.append(note(tr('이 파일에는 GameObject가 없습니다.', 'This file holds no GameObjects.'), 'warn'))
    return
  }
  const side = h('div')
  const main = h('div')
  const search = h('input', 'fp-eng-search')
  search.type = 'search'
  search.placeholder = tr('이름으로 찾기', 'Find by name')
  search.setAttribute('aria-label', search.placeholder)
  const treeBox = h('div', 'fp-eng-tree')
  treeBox.setAttribute('role', 'tree')
  side.append(search, treeBox)
  let current: HTMLButtonElement | null = null
  const select = (n: SceneNode, b: HTMLButtonElement | null) => {
    current?.removeAttribute('aria-current')
    current = b
    b?.setAttribute('aria-current', 'true')
    main.replaceChildren(inspector(ctx, file, n, namer, source))
  }
  const pick = (n: SceneNode, depth: number): HTMLButtonElement => {
    const b = h('button', `pick${n.active ? '' : ' inactive'}`)
    b.type = 'button'
    b.append(document.createTextNode(`${n.kind === 'prefab' ? '◈ ' : ''}${n.name}`))
    const comps = n.components.filter((c) => !(c.classId === 4 || c.classId === 224)).map(docClass)
    if (n.kind === 'prefab') b.append(h('small', undefined, tr('프리팹', 'prefab')))
    else if (comps.length) b.append(h('small', undefined, comps.slice(0, 3).join(', ') + (comps.length > 3 ? ' …' : '')))
    b.title = n.name
    b.dataset.depth = String(depth)
    b.addEventListener('click', () => select(n, b))
    return b
  }
  let first: [SceneNode, HTMLButtonElement] | null = null
  let count = 0
  const draw = (n: SceneNode, into: HTMLElement, depth: number) => {
    if (count++ > 20000) return
    const b = pick(n, depth)
    if (!first) first = [n, b]
    if (!n.children.length) {
      const row = h('div', 'fp-eng-node')
      row.setAttribute('role', 'treeitem')
      row.append(b)
      into.append(row)
      return
    }
    const d = h('details')
    d.setAttribute('role', 'treeitem')
    d.open = depth < 2 && n.children.length <= 200
    const s = h('summary')
    s.append(b)
    // the button selects; the arrow (summary) toggles
    b.addEventListener('click', (e) => e.preventDefault())
    d.append(s)
    let drawn = false
    const fill = () => {
      if (drawn) return
      drawn = true
      for (const c of n.children) draw(c, d, depth + 1)
    }
    if (d.open) fill()
    else d.addEventListener('toggle', fill, { once: true })
    into.append(d)
  }
  for (const r of hier.roots) draw(r, treeBox, 0)
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase()
    if (!q) {
      treeBox.replaceChildren()
      count = 0
      for (const r of hier.roots) draw(r, treeBox, 0)
      return
    }
    treeBox.replaceChildren()
    let n = 0
    for (const node of hier.nodes.values()) {
      if (!node.name.toLowerCase().includes(q)) continue
      if (n++ >= 500) break
      const row = h('div', 'fp-eng-node')
      row.append(pick(node, 0))
      treeBox.append(row)
    }
    if (!n) treeBox.append(h('div', undefined, tr('찾는 이름이 없습니다.', 'No match.')))
  })
  panel.append(splitView(side, main))
  const f = first as [SceneNode, HTMLButtonElement] | null
  if (f) select(f[0], f[1])
}

function inspector(ctx: PreviewContext, file: UnityFile, n: SceneNode, namer: RefNamer, source: AssetSource | null): HTMLElement {
  const { tr } = ctx
  const box = h('div')
  const head = h('div', 'fp-eng-insp-head')
  head.append(h('h2', undefined, n.name))
  if (n.kind === 'prefab') {
    head.append(h('small', undefined, tr('프리팹 인스턴스', 'Prefab instance')))
    box.append(head, prefabDetails(ctx, n.prefab!, namer, source))
    return box
  }
  const go = n.go!
  head.append(h('small', undefined, `GameObject &${go.fileId}`))
  box.append(head)
  box.append(
    kvTable([
      [tr('활성', 'Active'), n.active ? tr('예', 'yes') : tr('아니요 (비활성)', 'no (inactive)')],
      [tr('태그', 'Tag'), str(go.body.m_TagString)],
      [tr('레이어', 'Layer'), str(go.body.m_Layer)],
      [tr('정적 플래그', 'Static flags'), str(go.body.m_StaticEditorFlags) || undefined],
      [tr('자식', 'Children'), n.children.length || undefined]
    ])
  )
  box.append(heading(tr(`컴포넌트 (${n.components.length})`, `Components (${n.components.length})`)))
  n.components.forEach((c, i) => {
    box.append(card(componentTitle(c, namer), `&${c.fileId}`, componentBody(ctx, c, namer), i < 4))
  })
  return box
}

function componentTitle(c: UnityDoc, namer: RefNamer): string {
  const cls = docClass(c)
  if (c.classId === 114 || cls === 'MonoBehaviour') {
    const s = c.body.m_Script
    const r = isMap(s) && typeof s.fileID === 'string' ? { fileID: s.fileID, guid: typeof s.guid === 'string' ? s.guid : undefined } : null
    const script = r?.guid ? namer(r) : ''
    const name = script && !script.startsWith('GUID ') ? stem(script) : str(c.body.m_EditorClassIdentifier)
    return name ? `${name} (Script)` : 'MonoBehaviour (Script)'
  }
  return cls
}

function componentBody(ctx: PreviewContext, c: UnityDoc, namer: RefNamer): HTMLElement {
  const { tr } = ctx
  const box = h('div')
  if (c.classId === 4 || c.classId === 224 || c.type === 'Transform' || c.type === 'RectTransform') {
    const t = transformTrs(c)
    const e = eulerFromQuat(t.rotation)
    box.append(
      kvTable([
        [tr('위치', 'Position'), t.position.map((v) => fmtNum(v)).join(', ')],
        [tr('회전 (오일러, 도)', 'Rotation (Euler, degrees)'), e.map((v) => fmtNum(v, 4)).join(', ')],
        [tr('회전 (쿼터니언)', 'Rotation (quaternion)'), t.rotation.map((v) => fmtNum(v)).join(', ')],
        [tr('크기', 'Scale'), t.scale.map((v) => fmtNum(v)).join(', ')]
      ])
    )
  }
  if (c.classId === 108 || c.type === 'Light') {
    box.append(kvTable([[tr('종류', 'Type'), LIGHT_TYPES[num(c.body.m_Type)] ?? str(c.body.m_Type)]]))
  }
  box.append(fieldsView(c.body, ctx, namer))
  return box
}

/** Unity's Euler angles (Z, X, Y order, degrees) of a quaternion, for the inspector. */
export function eulerFromQuat(q: [number, number, number, number]): [number, number, number] {
  const [x, y, z, w] = q
  const sinx = 2 * (w * x - y * z)
  const ex = Math.abs(sinx) >= 1 ? Math.sign(sinx) * 90 : (Math.asin(sinx) * 180) / Math.PI
  const ey = (Math.atan2(2 * (w * y + x * z), 1 - 2 * (x * x + y * y)) * 180) / Math.PI
  const ez = (Math.atan2(2 * (w * z + x * y), 1 - 2 * (x * x + z * z)) * 180) / Math.PI
  const norm = (a: number) => {
    const r = Math.round(a * 1e4) / 1e4
    return r === 0 ? 0 : r
  }
  return [norm(ex), norm(ey), norm(ez)]
}

function prefabDetails(ctx: PreviewContext, p: PrefabInstanceInfo, namer: RefNamer, source: AssetSource | null): HTMLElement {
  const { tr } = ctx
  const box = h('div')
  const guid = p.source?.guid
  const path = guid ? source?.path(guid) : undefined
  box.append(
    kvTable([
      [tr('원본 프리팹', 'Source prefab'), path ?? (guid ? `GUID ${guid}` : tr('(없음)', '(none)'))],
      [tr('원본 GUID', 'Source GUID'), guid],
      [tr('부모 Transform', 'Parent transform'), p.parentTransform === '0' ? tr('(씬 루트)', '(scene root)') : namer({ fileID: p.parentTransform })],
      [tr('수정 항목', 'Modifications'), p.modifications.length],
      [tr('제거한 컴포넌트', 'Removed components'), p.removedComponents || undefined],
      [tr('추가한 GameObject', 'Added GameObjects'), p.addedGameObjects || undefined],
      [tr('추가한 컴포넌트', 'Added components'), p.addedComponents || undefined]
    ])
  )
  if (!path && guid) {
    box.append(
      note(
        source?.kind === 'package'
          ? tr('원본 프리팹이 이 패키지에 들어 있지 않습니다.', 'The source prefab is not in this package.')
          : tr('원본 프리팹 파일을 보려면 📁로 프로젝트의 Assets 폴더를 주세요 (.meta의 GUID로 찾습니다).', 'To find the source prefab, give the project Assets folder with 📁 (found by the GUID in its .meta file).')
      )
    )
  }
  if (p.modifications.length) {
    box.append(heading(tr('수정 항목', 'Modifications')))
    box.append(
      dataTable(
        [tr('대상', 'Target'), tr('속성 경로', 'Property path'), tr('값', 'Value'), tr('객체 참조', 'Object reference')],
        p.modifications.map((m) => [
          m.target ? (m.target.guid ? `fileID ${m.target.fileID}` : namer(m.target)) : '',
          m.propertyPath,
          m.value,
          m.objectReference && !(m.objectReference.fileID === '0' && !m.objectReference.guid) ? namer(m.objectReference) : ''
        ]),
        { mono: [1], max: 2000 }
      )
    )
  }
  return box
}

function prefabsTab(panel: HTMLElement, ctx: PreviewContext, _file: UnityFile, hier: Hierarchy, namer: RefNamer, source: AssetSource | null): void {
  const { tr } = ctx
  panel.append(
    note(
      tr(
        '프리팹 인스턴스는 다른 프리팹 파일을 GUID로 가리키고, 바꾼 값만 수정 항목으로 저장합니다.',
        'A prefab instance refers to another prefab file by GUID and stores only the values it changes (modifications).'
      )
    )
  )
  panel.append(
    dataTable(
      [tr('이름', 'Name'), tr('원본 프리팹', 'Source prefab'), tr('부모', 'Parent'), tr('수정', 'Mods')],
      hier.prefabs.map((p) => [
        p.name,
        p.source?.guid ? (source?.path(p.source.guid) ?? `GUID ${p.source.guid}`) : '',
        p.parentTransform === '0' ? tr('(루트)', '(root)') : namer({ fileID: p.parentTransform }),
        p.modifications.length
      ]),
      { numeric: [3] }
    )
  )
  for (const p of hier.prefabs.slice(0, 200)) panel.append(card(p.name, `&${p.doc.fileId}`, prefabDetails(ctx, p, namer, source), hier.prefabs.length === 1))
}

// -------------------------------------------------------------------------------------------------- 3D

async function sceneTab(panel: HTMLElement, ctx: PreviewContext, file: UnityFile, hier: Hierarchy, source: AssetSource | null): Promise<void> {
  const { tr } = ctx
  panel.append(h('div', 'fp-state', tr('3D 배치를 만드는 중…', 'Building the 3D layout…')))
  const res = await resolveScene(file, source, ctx.signal, referencedGuids)
  if (ctx.signal.aborted) return
  const built = buildScene(file, hier, res)
  const s = built.stats
  const notes: string[] = []
  if (s.modelMeshes || s.modelInstances) {
    const what = [
      s.modelMeshes ? tr(`메시 ${s.modelMeshes}개`, `${s.modelMeshes} mesh${s.modelMeshes === 1 ? '' : 'es'}`) : '',
      s.modelInstances ? tr(`모델 인스턴스 ${s.modelInstances}개`, `${s.modelInstances} model instance${s.modelInstances === 1 ? '' : 's'}`) : ''
    ]
      .filter(Boolean)
      .join(tr('와 ', ' and '))
    notes.push(
      tr(
        `모델 파일 ${s.modelFiles}개에서 ${what}를 실제 모양으로 그렸습니다 (Unity처럼 X축을 뒤집고 파일 단위로 크기를 맞춤, 텍스처는 불러오지 않음).`,
        `${what} drawn from ${s.modelFiles} model file${s.modelFiles === 1 ? '' : 's'} (X mirrored and scaled to the file's unit as Unity imports them; textures are not loaded).`
      )
    )
  }
  if (s.wholeModels)
    notes.push(
      tr(
        `메시 ${s.wholeModels}개는 모델 파일 안의 어느 메시인지 알 수 없어 (.meta에 fileID 표가 없음) 모델 전체를 그렸습니다.`,
        `${s.wholeModels} mesh${s.wholeModels === 1 ? '' : 'es'} could not be matched to one mesh of the model file (no fileID table in its .meta): the whole model is drawn there.`
      )
    )
  if (s.placeholders) {
    const w = s.placeholderWhy
    const why = [
      w.missing ? tr(`모델 파일이 없음 ${w.missing}개${source?.size() ? '' : ' (📁로 Assets 폴더를 주면 불러옵니다)'}`, `${w.missing} in model files not given${source?.size() ? '' : ' (give the Assets folder with 📁 to load them)'}`) : '',
      w.unsupported ? tr(`읽을 수 없는 형식 ${w.unsupported}개 (.blend·.max, Unity 메시 에셋 등)`, `${w.unsupported} in formats not read here (.blend, .max, Unity mesh assets …)`) : '',
      w['too-large'] ? tr(`너무 큰 모델 ${w['too-large']}개`, `${w['too-large']} in models too large to show`) : '',
      w.failed ? tr(`손상되었거나 읽지 못한 모델 ${w.failed}개`, `${w.failed} in damaged or unreadable models`) : '',
      w.limit ? tr(`모델 수·삼각형 한도를 넘음 ${w.limit}개`, `${w.limit} over the limit of model files or triangles`) : '',
      w.local ? tr(`씬 안에 저장된 메시 ${w.local}개`, `${w.local} stored in the scene itself`) : ''
    ]
      .filter(Boolean)
      .join(', ')
    notes.push(tr(`메시 ${s.placeholders}개는 1 m 상자로 대신 표시합니다: ${why}.`, `${s.placeholders === 1 ? '1 mesh is shown as a 1 m placeholder box' : `${s.placeholders} meshes are shown as 1 m placeholder boxes`}: ${why}.`))
  }
  if (s.prefabsMissing) notes.push(tr(`원본을 찾지 못한 프리팹 인스턴스 ${s.prefabsMissing}개는 파란 테두리 상자로 표시합니다.`, `${s.prefabsMissing} prefab instances whose source is not available are shown as blue outline boxes.`))
  if (s.materialsMissing) notes.push(tr(`다른 파일에 있는 머티리얼 ${s.materialsMissing}개는 회색으로 칠합니다.`, `${s.materialsMissing} materials in other files are drawn grey.`))
  if (s.inactive) notes.push(tr(`비활성 객체 ${s.inactive}개는 숨겼습니다.`, `${s.inactive} inactive objects are hidden.`))
  const box = h('div', 'fp-eng-3d')
  const summary = [
    tr(`기본 도형 ${s.primitives}`, `${s.primitives} primitives`),
    s.lights ? tr(`조명 ${s.lights}`, `${s.lights} lights`) : '',
    s.cameras ? tr(`카메라 ${s.cameras}`, `${s.cameras} cameras`) : '',
    s.modelMeshes ? tr(`모델 메시 ${s.modelMeshes}`, `${s.modelMeshes} model meshes`) : '',
    s.modelInstances ? tr(`모델 ${s.modelInstances}`, `${s.modelInstances} models`) : '',
    s.prefabsDrawn ? tr(`프리팹 ${s.prefabsDrawn}`, `${s.prefabsDrawn} prefabs`) : ''
  ]
    .filter(Boolean)
    .join(' · ')
  const head = note(
    tr(
      `Unity 좌표(왼손 Y-up, 미터)를 오른손 좌표로 바꿔 Transform 배치를 그립니다: ${summary}. 조명과 카메라는 작은 도우미로 표시하며 장면을 비추지는 않습니다.`,
      `Transforms laid out from Unity's left-handed Y-up frame (metres): ${summary}. Lights and cameras are small helpers; they do not light the view.`
    )
  )
  panel.replaceChildren(head, box)
  if (!built.object.children.length || (!s.primitives && !s.placeholders && !s.modelMeshes && !s.modelInstances && !s.lights && !s.cameras && !s.prefabsDrawn && !s.prefabsMissing)) {
    box.replaceWith(note(tr('그릴 객체가 없습니다 (메시·조명·카메라가 없음).', 'Nothing to draw (no meshes, lights or cameras).'), 'warn'))
    return
  }
  const handle = embed(
    ctx,
    box,
    {
      title: tr('3D 배치', '3D layout'),
      bytes: ctx.bytes,
      ext: 'mesh',
      render: async (sub) => {
        const { renderObject } = await import('./model3d.ts')
        return renderObject(sub, built.object, { label: 'Unity', units: 'm', zUp: false, notes, parts: built.parts.length > 1 ? built.parts : undefined })
      }
    },
    false
  )
  ctx.signal.addEventListener('abort', () => handle.close(), { once: true })
  await handle.ready
}

// ------------------------------------------------------------------------------------------- materials

function shaderName(r: Ref | null, namer: RefNamer, tr: Tr): string {
  if (!r) return tr('(없음)', '(none)')
  if (r.guid === BUILTIN_EXTRA_GUID || r.guid === DEFAULT_RESOURCES_GUID) return `${BUILTIN_SHADERS[r.fileID] ?? `fileID ${r.fileID}`} (${tr('기본 제공 셰이더', 'built-in shader')})`
  return namer(r)
}

function materialTab(panel: HTMLElement, ctx: PreviewContext, d: UnityDoc, namer: RefNamer, notes: HTMLElement[]): void {
  const { tr } = ctx
  const m = materialInfo(d)
  panel.append(...notes)
  const head = h('div', 'fp-eng-insp-head')
  head.append(h('h2', undefined, m.name || tr('(이름 없음)', '(unnamed)')))
  if (m.main) head.append(swatch(m.main))
  panel.append(head)
  panel.append(
    kvTable([
      [tr('셰이더', 'Shader'), shaderName(m.shader, namer, tr)],
      [tr('렌더 큐', 'Render queue'), Number.isFinite(m.renderQueue) ? (m.renderQueue === -1 ? tr('셰이더 기본값', 'from shader') : m.renderQueue) : undefined],
      [tr('키워드', 'Keywords'), m.keywords.length ? chips(m.keywords.map((k) => ({ text: k }))) : tr('(없음)', '(none)')],
      [tr('메탈릭', 'Metallic'), m.metallic != null ? fmtNum(m.metallic) : undefined],
      [tr('부드러움', 'Smoothness'), m.smoothness != null ? fmtNum(m.smoothness) : undefined]
    ])
  )
  if (m.colors.length) {
    panel.append(heading(tr(`색 (${m.colors.length})`, `Colours (${m.colors.length})`)))
    panel.append(dataTable([tr('속성', 'Property'), tr('색', 'Colour'), 'RGBA'], m.colors.map((c) => [c.name, swatch(c.rgba), c.rgba.map((v) => fmtNum(v, 3)).join(', ')]), { mono: [0, 2] }))
  }
  if (m.textures.length) {
    panel.append(heading(tr(`텍스처 슬롯 (${m.textures.length})`, `Texture slots (${m.textures.length})`)))
    panel.append(
      dataTable(
        [tr('슬롯', 'Slot'), tr('텍스처', 'Texture'), tr('타일링', 'Tiling'), tr('오프셋', 'Offset')],
        m.textures.map((t) => [t.name, t.texture && !(t.texture.fileID === '0' && !t.texture.guid) ? namer(t.texture) : '—', t.scale.map((v) => fmtNum(v)).join(' × '), t.offset.map((v) => fmtNum(v)).join(', ')]),
        { mono: [0] }
      )
    )
  }
  if (m.floats.length) {
    panel.append(heading(tr(`실수 (${m.floats.length})`, `Floats (${m.floats.length})`)))
    panel.append(dataTable([tr('속성', 'Property'), tr('값', 'Value')], m.floats.map((f) => [f.name, fmtNum(f.value)]), { mono: [0], numeric: [1] }))
  }
  if (m.ints.length) {
    panel.append(heading(tr(`정수 (${m.ints.length})`, `Integers (${m.ints.length})`)))
    panel.append(dataTable([tr('속성', 'Property'), tr('값', 'Value')], m.ints.map((f) => [f.name, fmtNum(f.value)]), { mono: [0], numeric: [1] }))
  }
}

// ------------------------------------------------------------------------------------------ animation

const SERIES_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
const SVG = 'http://www.w3.org/2000/svg'

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}

function clipTab(panel: HTMLElement, ctx: PreviewContext, clips: UnityDoc[], _namer: RefNamer, notes: HTMLElement[]): void {
  const { tr } = ctx
  panel.append(...notes)
  for (const d of clips.slice(0, 50)) {
    const c = clipInfo(d)
    panel.append(heading(c.name || tr('(이름 없음)', '(unnamed)')))
    const wrap = ['Default', 'Once', 'Loop', '', 'PingPong', '', '', '', 'ClampForever']
    panel.append(
      kvTable([
        [tr('길이', 'Length'), `${fmtNum(c.length)} s${Number.isFinite(c.sampleRate) && c.sampleRate > 0 ? ` (${Math.round(c.length * c.sampleRate)} ${tr('프레임', 'frames')})` : ''}`],
        [tr('샘플 속도', 'Sample rate'), Number.isFinite(c.sampleRate) ? `${fmtNum(c.sampleRate)} fps` : undefined],
        [tr('반복', 'Loop'), c.loop ? tr('예', 'yes') : tr('아니요', 'no')],
        [tr('랩 모드', 'Wrap mode'), Number.isFinite(c.wrapMode) ? (wrap[c.wrapMode] || String(c.wrapMode)) : undefined],
        [tr('레거시 클립', 'Legacy clip'), c.legacy ? tr('예', 'yes') : undefined],
        [tr('커브', 'Curves'), c.curves.length],
        [tr('이벤트', 'Events'), c.events.length || undefined]
      ])
    )
    if (c.plot.length) {
      const host = h('div')
      const draw = () => host.replaceChildren(...curvePlots(ctx, c))
      draw()
      ctx.onTheme(() => draw())
      panel.append(host)
    }
    if (c.curves.length) {
      const kinds: Record<string, [string, string]> = {
        position: ['위치', 'Position'],
        rotation: ['회전', 'Rotation'],
        euler: ['회전 (오일러)', 'Rotation (Euler)'],
        scale: ['크기', 'Scale'],
        float: ['실수', 'Float'],
        pptr: ['객체 참조', 'Object reference']
      }
      panel.append(
        dataTable(
          [tr('종류', 'Kind'), tr('경로', 'Path'), tr('속성', 'Attribute'), tr('키', 'Keys'), tr('시간', 'Time')],
          c.curves.map((cv) => {
            const times = cv.keys.map((k) => k.time).filter(Number.isFinite)
            return [
              tr(...kinds[cv.kind]),
              cv.path || tr('(루트)', '(root)'),
              `${cv.attribute}${cv.classId && cv.classId !== 4 ? ` · ${className(cv.classId)}` : ''}`,
              cv.keys.length,
              times.length ? `${fmtNum(Math.min(...times))} – ${fmtNum(Math.max(...times))} s` : ''
            ]
          }),
          { numeric: [3], mono: [2] }
        )
      )
    }
    if (c.events.length) {
      panel.append(heading(tr('애니메이션 이벤트', 'Animation events')))
      panel.append(dataTable([tr('시간', 'Time'), tr('함수', 'Function'), tr('데이터', 'Data')], c.events.map((e) => [`${fmtNum(e.time)} s`, e.functionName, e.data]), { mono: [1] }))
    }
  }
}

/** One plot per attribute (Body : m_LocalPosition → its x, y, z), on a shared time axis, so curves with
 *  very different ranges (degrees next to metres) stay readable. */
function curvePlots(ctx: PreviewContext, c: ClipInfo): HTMLElement[] {
  const { tr } = ctx
  const all = c.plot.filter((p) => p.keys.length)
  let t0 = Infinity
  let t1 = -Infinity
  for (const p of all) for (const k of p.keys) if (Number.isFinite(k.time)) {
    t0 = Math.min(t0, k.time)
    t1 = Math.max(t1, k.time)
  }
  if (!Number.isFinite(t0)) return []
  if (t1 <= t0) t1 = t0 + 1
  const groups = new Map<string, ClipInfo['plot']>()
  for (const p of all) {
    const key = p.label.replace(/\.[xyzw]$/, '')
    const g = groups.get(key)
    if (g) g.push(p)
    else groups.set(key, [p])
  }
  const out: HTMLElement[] = []
  const list = [...groups].slice(0, 12)
  for (const [, curves] of list) out.push(...curvePlot(ctx, curves, t0, t1, list.length > 1 ? 150 : 240))
  if (groups.size > list.length) out.push(note(tr(`커브가 많아 처음 ${list.length}개 속성만 그렸습니다.`, `Only the first ${list.length} attributes are drawn.`)))
  return out
}

function curvePlot(ctx: PreviewContext, curves: ClipInfo['plot'], t0: number, t1: number, H: number): HTMLElement[] {
  const { tr } = ctx
  const series = ctx.theme() === 'dark' ? SERIES_DARK : SERIES_LIGHT
  const samples = curves.map((p) => {
    const pts: [number, number][] = []
    const n = 160
    for (let i = 0; i <= n; i++) {
      const t = t0 + ((t1 - t0) * i) / n
      pts.push([t, evaluate(p.keys, t)])
    }
    return pts
  })
  let v0 = Infinity
  let v1 = -Infinity
  for (const s of samples) for (const [, v] of s) if (Number.isFinite(v)) {
    v0 = Math.min(v0, v)
    v1 = Math.max(v1, v)
  }
  if (!Number.isFinite(v0)) return []
  if (v1 - v0 < 1e-9) {
    v0 -= 1
    v1 += 1
  }
  const pad = (v1 - v0) * 0.08
  v0 -= pad
  v1 += pad
  const W = 760
  const L = 48
  const R = 12
  const T = 10
  const B = 26
  const x = (t: number) => L + ((t - t0) / (t1 - t0)) * (W - L - R)
  const y = (v: number) => T + (1 - (v - v0) / (v1 - v0)) * (H - T - B)
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'fp-eng-plot', role: 'img', 'aria-label': tr('애니메이션 커브', 'Animation curves') })
  const grid = ctx.theme() === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)'
  for (let i = 0; i <= (H < 200 ? 2 : 4); i++) {
    const v = v0 + ((v1 - v0) * i) / (H < 200 ? 2 : 4)
    svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: grid }))
    const tx = svgEl('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' })
    tx.textContent = fmtNum(v, 3)
    svg.append(tx)
  }
  for (let i = 0; i <= 6; i++) {
    const t = t0 + ((t1 - t0) * i) / 6
    svg.append(svgEl('line', { x1: x(t), x2: x(t), y1: T, y2: H - B, stroke: grid }))
    const tx = svgEl('text', { x: x(t), y: H - 8, 'text-anchor': 'middle' })
    tx.textContent = `${fmtNum(t, 3)} s`
    svg.append(tx)
  }
  samples.forEach((s, i) => {
    const d = s.filter(([, v]) => Number.isFinite(v)).map(([t, v], j) => `${j ? 'L' : 'M'}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join('')
    svg.append(svgEl('path', { d, fill: 'none', stroke: series[i % series.length], 'stroke-width': 2, 'stroke-linejoin': 'round' }))
    for (const k of curves[i].keys.slice(0, 200)) {
      if (Number.isFinite(k.time) && Number.isFinite(k.value[0])) svg.append(svgEl('circle', { cx: x(k.time), cy: y(k.value[0]), r: 2.6, fill: series[i % series.length] }))
    }
  })
  const legend = h('div', 'fp-eng-legend')
  curves.forEach((p, i) => {
    const s = h('span')
    const sw = h('i')
    sw.style.background = series[i % series.length]
    s.append(sw, document.createTextNode(p.label))
    legend.append(s)
  })
  const wrap = h('div')
  wrap.append(svg as unknown as HTMLElement)
  return [wrap, legend]
}

// ------------------------------------------------------------------------------------------ controller

function controllerTab(panel: HTMLElement, ctx: PreviewContext, file: UnityFile, d: UnityDoc, namer: RefNamer, notes: HTMLElement[]): void {
  const { tr } = ctx
  const nameOf = (r: Ref | null) => (r && !(r.fileID === '0' && !r.guid) ? namer(r) : '')
  const info: ControllerInfo = controllerInfo(file, d, nameOf)
  panel.append(...notes)
  const head = h('div', 'fp-eng-insp-head')
  head.append(h('h2', undefined, info.name || tr('(이름 없음)', '(unnamed)')), h('small', undefined, 'AnimatorController'))
  panel.append(head)
  panel.append(heading(tr(`매개변수 (${info.parameters.length})`, `Parameters (${info.parameters.length})`)))
  if (info.parameters.length) panel.append(dataTable([tr('이름', 'Name'), tr('종류', 'Type'), tr('기본값', 'Default')], info.parameters.map((p) => [p.name, p.type, p.value]), { mono: [0] }))
  else panel.append(h('div', undefined, tr('(없음)', '(none)')))
  info.layers.forEach((layer, li) => {
    panel.append(heading(tr(`레이어: ${layer.name}`, `Layer: ${layer.name}`)))
    // Unity ignores the stored weight of the first (base) layer: it always plays at full weight
    const weight = li === 0 ? tr('1 (기본 레이어)', '1 (base layer)') : Number.isFinite(layer.weight) ? fmtNum(layer.weight) : undefined
    panel.append(
      kvTable([
        [tr('가중치', 'Weight'), weight],
        [tr('블렌딩', 'Blending'), layer.blending],
        [tr('상태', 'States'), layer.machine?.states.length ?? 0]
      ])
    )
    if (layer.machine) machineView(panel, ctx, file, layer.machine, nameOf, 0)
  })
}

function machineView(panel: HTMLElement, ctx: PreviewContext, file: UnityFile, m: MachineInfo, nameOf: (r: Ref | null) => string, depth: number): void {
  const { tr } = ctx
  if (m.states.length || m.machines.length) panel.append(stateGraph(ctx, m))
  const names = new Map(m.states.map((s) => [s.id, s.name]))
  const dest = (t: { to: string; toMachine: string; exit: boolean }) =>
    t.exit ? 'Exit' : names.get(t.to) ?? (t.to !== '0' ? (file.byId.get(t.to) ? str(file.byId.get(t.to)!.body.m_Name) : `&${t.to}`) : t.toMachine !== '0' ? `⧉ ${str(file.byId.get(t.toMachine)?.body.m_Name)}` : 'Exit')
  const cond = (t: { conditions: { mode: string; parameter: string; threshold: string }[]; hasExitTime: boolean; exitTime: number }) =>
    [...t.conditions.map((c) => `${c.parameter} ${c.mode}${/^(>|<|==|!=)$/.test(c.mode) ? ` ${c.threshold}` : ''}`), t.hasExitTime ? `exit time ${fmtNum(t.exitTime, 3)}` : ''].filter(Boolean).join(' & ')
  const rows: (string | number)[][] = []
  for (const s of m.states) {
    for (const t of s.transitions) rows.push([s.name, dest(t), cond(t) || '—', Number.isFinite(t.duration) ? fmtNum(t.duration, 3) : ''])
  }
  for (const t of m.any) rows.push(['Any State', dest(t), cond(t) || '—', Number.isFinite(t.duration) ? fmtNum(t.duration, 3) : ''])
  for (const t of m.entry) rows.push(['Entry', dest(t), cond(t) || '—', ''])
  panel.append(
    dataTable(
      [tr('상태', 'State'), tr('모션', 'Motion'), tr('속도', 'Speed'), tr('태그', 'Tag')],
      m.states.map((s) => [s.id === m.defaultState ? `★ ${s.name}` : s.name, s.motionName || '—', Number.isFinite(s.speed) ? fmtNum(s.speed) : '', s.tag]),
      { label: tr('상태 목록', 'States') }
    )
  )
  if (rows.length) panel.append(dataTable([tr('출발', 'From'), tr('도착', 'To'), tr('조건', 'Conditions'), tr('전환 시간', 'Duration')], rows, { label: tr('전환', 'Transitions') }))
  if (depth < 4) {
    for (const sm of m.machines) {
      const sub = subMachine(file, sm.id, nameOf)
      if (!sub) continue
      panel.append(heading(tr(`하위 상태 머신: ${sm.name}`, `Sub-state machine: ${sm.name}`)))
      machineView(panel, ctx, file, sub, nameOf, depth + 1)
    }
  }
}

function stateGraph(ctx: PreviewContext, m: MachineInfo): HTMLElement {
  const { tr } = ctx
  const dark = ctx.theme() === 'dark'
  const W = 200
  const H = 40
  type Box = { id: string; label: string; x: number; y: number; fill: string; stroke: string; text: string }
  const boxes: Box[] = []
  const base = dark ? { fill: '#2b2f36', stroke: '#5b6270', text: '#e6e6e6' } : { fill: '#e9ecf1', stroke: '#9aa2ae', text: '#1f2328' }
  for (const s of m.states) {
    const def = s.id === m.defaultState
    boxes.push({ id: s.id, label: s.name + (s.blendTree ? ' ⧉' : ''), x: s.x, y: s.y, fill: def ? (dark ? '#6b3f10' : '#f5b46b') : base.fill, stroke: def ? '#d97706' : base.stroke, text: base.text })
  }
  for (const sm of m.machines) boxes.push({ id: sm.id, label: `⧉ ${sm.name}`, x: sm.x, y: sm.y, fill: base.fill, stroke: base.stroke, text: base.text })
  boxes.push({ id: 'entry', label: 'Entry', x: m.entryPos[0], y: m.entryPos[1], fill: dark ? '#1f5130' : '#9ad2a5', stroke: '#2f855a', text: base.text })
  boxes.push({ id: 'any', label: 'Any State', x: m.anyPos[0], y: m.anyPos[1], fill: dark ? '#1c4a57' : '#9bd3e0', stroke: '#0e7490', text: base.text })
  boxes.push({ id: 'exit', label: 'Exit', x: m.exitPos[0], y: m.exitPos[1], fill: dark ? '#5a1f22' : '#eea3a5', stroke: '#b91c1c', text: base.text })
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const b of boxes) {
    x0 = Math.min(x0, b.x)
    y0 = Math.min(y0, b.y)
    x1 = Math.max(x1, b.x + W)
    y1 = Math.max(y1, b.y + H)
  }
  const pad = 30
  x0 -= pad
  y0 -= pad
  x1 += pad
  y1 += pad
  const vw = Math.min(20000, x1 - x0)
  const vh = Math.min(20000, y1 - y0)
  const svg = svgEl('svg', { viewBox: `${x0} ${y0} ${vw} ${vh}`, class: 'fp-eng-graph', role: 'img', 'aria-label': tr('상태 머신 그림', 'State machine diagram') })
  svg.style.width = `${Math.max(320, Math.round(vw * 0.8))}px`
  svg.style.maxWidth = 'none'
  svg.style.display = 'block'
  const arrowColor = dark ? '#aab2bf' : '#4b5563'
  const defs = svgEl('defs')
  const marker = svgEl('marker', { id: 'fp-eng-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' })
  marker.append(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', fill: arrowColor }))
  defs.append(marker)
  svg.append(defs)
  const center = new Map(boxes.map((b) => [b.id, [b.x + W / 2, b.y + H / 2] as [number, number]]))
  const edge = (from: string, to: string) => {
    const a = center.get(from)
    const b = center.get(to)
    if (!a || !b || from === to) return
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    // offset parallel edges sideways so A→B and B→A do not overlap
    const ox = (-dy / len) * 6
    const oy = (dx / len) * 6
    const clip = (p: [number, number], sx: number, sy: number) => {
      const tx = Math.abs(sx) > 1e-6 ? W / 2 / Math.abs(sx) : Infinity
      const ty = Math.abs(sy) > 1e-6 ? H / 2 / Math.abs(sy) : Infinity
      const t = Math.min(tx, ty) + 3
      return [p[0] + sx * t, p[1] + sy * t]
    }
    const ux = dx / len
    const uy = dy / len
    const p0 = clip(a, ux, uy)
    const p1 = clip(b, -ux, -uy)
    svg.append(svgEl('line', { x1: p0[0] + ox, y1: p0[1] + oy, x2: p1[0] + ox, y2: p1[1] + oy, stroke: arrowColor, 'stroke-width': 1.6, 'marker-end': 'url(#fp-eng-arrow)' }))
  }
  for (const b of boxes) {
    const g = svgEl('g')
    g.append(svgEl('rect', { x: b.x, y: b.y, width: W, height: H, rx: 6, fill: b.fill, stroke: b.stroke, 'stroke-width': 1.5 }))
    const t = svgEl('text', { x: b.x + W / 2, y: b.y + H / 2 + 4, 'text-anchor': 'middle', fill: b.text })
    t.textContent = b.label.length > 26 ? b.label.slice(0, 25) + '…' : b.label
    const title = svgEl('title')
    title.textContent = b.label
    g.append(title, t)
    svg.append(g)
  }
  // edges over the boxes, so arrowheads stay visible
  const seen = new Set<string>()
  const link = (a: string, b: string) => {
    if (seen.has(`${a}>${b}`)) return
    seen.add(`${a}>${b}`)
    edge(a, b)
  }
  for (const s of m.states) for (const t of s.transitions) link(s.id, t.exit ? 'exit' : t.to !== '0' ? t.to : t.toMachine !== '0' ? t.toMachine : 'exit')
  for (const t of m.any) link('any', t.to !== '0' ? t.to : t.toMachine)
  if (m.defaultState !== '0') link('entry', m.defaultState)
  for (const t of m.entry) link('entry', t.to !== '0' ? t.to : t.toMachine)
  const wrap = h('div', 'fp-eng-graph-wrap')
  wrap.append(svg as unknown as HTMLElement)
  return wrap
}

// -------------------------------------------------------------------------------------------- objects

function objectsTab(panel: HTMLElement, ctx: PreviewContext, file: UnityFile, namer: RefNamer, notes: HTMLElement[]): void {
  const { tr } = ctx
  panel.append(...notes)
  const counts = new Map<string, number>()
  for (const d of file.docs) counts.set(docClass(d), (counts.get(docClass(d)) ?? 0) + 1)
  panel.append(chips([...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ text: `${k} × ${n}` }))))
  const side = h('div')
  const main = h('div')
  const search = h('input', 'fp-eng-search')
  search.type = 'search'
  search.placeholder = tr('클래스·이름·fileID로 찾기', 'Find by class, name or fileID')
  search.setAttribute('aria-label', search.placeholder)
  const list = h('div', 'fp-eng-tree')
  side.append(search, list)
  let current: HTMLButtonElement | null = null
  const show = (d: UnityDoc, b: HTMLButtonElement) => {
    current?.removeAttribute('aria-current')
    current = b
    b.setAttribute('aria-current', 'true')
    const head = h('div', 'fp-eng-insp-head')
    head.append(h('h2', undefined, docLabel(d, file)), h('small', undefined, `!u!${d.classId} &${d.fileId}${d.stripped ? ' stripped' : ''} · ${tr('줄', 'line')} ${d.line}`))
    const parts: HTMLElement[] = [head]
    if (d.error) parts.push(note(tr(`이 문서를 읽지 못했습니다: ${d.error}`, `This document could not be read: ${d.error}`), 'warn'))
    if (d.stripped) parts.push(note(tr('stripped: 프리팹 인스턴스가 가리키는 자리표시 객체입니다. 내용은 원본 프리팹에 있습니다.', 'Stripped: a stand-in for an object of a prefab instance; its data lives in the source prefab.')))
    parts.push(fieldsView(d.body, ctx, namer))
    main.replaceChildren(...parts)
  }
  const fill = (q: string) => {
    list.replaceChildren()
    let n = 0
    let first: [UnityDoc, HTMLButtonElement] | null = null
    for (const d of file.docs) {
      const label = docLabel(d, file)
      if (q && !`${label} ${d.fileId}`.toLowerCase().includes(q)) continue
      if (n++ >= 3000) {
        list.append(h('div', undefined, tr('… 더 있습니다. 검색으로 좁혀 보세요.', '… more; narrow it down with the search.')))
        break
      }
      const row = h('div', 'fp-eng-node')
      const b = h('button', 'pick')
      b.type = 'button'
      b.append(document.createTextNode(label), h('small', undefined, `&${d.fileId}`))
      b.title = label
      b.addEventListener('click', () => show(d, b))
      row.append(b)
      list.append(row)
      if (!first) first = [d, b]
    }
    const f = first as [UnityDoc, HTMLButtonElement] | null
    if (f) show(f[0], f[1])
    else main.replaceChildren(h('div', undefined, tr('찾는 객체가 없습니다.', 'No match.')))
  }
  search.addEventListener('input', () => fill(search.value.trim().toLowerCase()))
  panel.append(splitView(side, main))
  fill('')
}

// ----------------------------------------------------------------------------------------------- .meta

const IMPORTERS: Record<string, [string, string]> = {
  TextureImporter: ['텍스처', 'Texture'],
  ModelImporter: ['3D 모델', '3D model'],
  AudioImporter: ['오디오', 'Audio'],
  VideoClipImporter: ['비디오', 'Video'],
  MonoImporter: ['C# 스크립트', 'C# script'],
  ShaderImporter: ['셰이더', 'Shader'],
  NativeFormatImporter: ['Unity 에셋 (머티리얼·애니메이션 등)', 'Unity asset (material, animation …)'],
  PrefabImporter: ['프리팹', 'Prefab'],
  DefaultImporter: ['기본 (폴더·씬 등)', 'Default (folders, scenes …)'],
  TextScriptImporter: ['텍스트', 'Text'],
  PluginImporter: ['플러그인 (DLL 등)', 'Plugin (DLL …)'],
  TrueTypeFontImporter: ['글꼴', 'Font'],
  AssemblyDefinitionImporter: ['어셈블리 정의', 'Assembly definition'],
  ScriptedImporter: ['스크립트 임포터', 'Scripted importer'],
  PackageManifestImporter: ['패키지 매니페스트', 'Package manifest'],
  SpeedTreeImporter: ['SpeedTree', 'SpeedTree'],
  ComputeShaderImporter: ['컴퓨트 셰이더', 'Compute shader'],
  IHVImageFormatImporter: ['텍스처 (DDS 등)', 'Texture (DDS …)']
}

function renderMeta(ctx: PreviewContext, text: string, source: AssetSource | null): void {
  const { tr } = ctx
  let file: UnityFile
  try {
    file = parseUnityYaml(text, ctx.signal)
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    throw new PreviewError('damaged', tr('.meta 파일을 읽을 수 없습니다.', 'Cannot read this .meta file.'))
  }
  const body = file.docs[0]?.body ?? (Object.create(null) as YMap)
  const guid = str(body.guid)
  if (!guid) throw new PreviewError('format', tr('Unity .meta 파일이 아닙니다: guid가 없습니다.', 'This is not a Unity .meta file: it has no guid.'))
  const importerKey = Object.keys(body).find((k) => /Importer$/.test(k) && isMap(body[k]))
  const importer = importerKey ? (body[importerKey] as YMap) : null
  const kind = importerKey ? (IMPORTERS[importerKey] ? tr(...IMPORTERS[importerKey]) : importerKey) : ''
  ctx.toolbar.info(['Unity .meta', importerKey ?? '', guid].filter(Boolean).join(' · '))
  const namer = refNamer(file, source, tr)
  const tabs: Tab[] = [
    {
      id: 'meta',
      label: tr('메타 정보', 'Meta'),
      build: (panel) => {
        panel.append(
          note(
            tr(
              '.meta 파일은 에셋 옆에 놓여 프로젝트 안에서 에셋의 GUID(다른 파일이 참조할 때 쓰는 ID)와 가져오기 설정을 저장합니다.',
              'A .meta file sits next to its asset and stores the asset GUID (the ID other files refer to) and its import settings.'
            )
          ),
          kvTable([
            ['GUID', guid],
            [tr('형식 버전', 'File format version'), str(body.fileFormatVersion)],
            [tr('폴더', 'Folder'), body.folderAsset === 'yes' ? tr('예 (폴더의 .meta)', 'yes (a folder .meta)') : undefined],
            [tr('임포터', 'Importer'), importerKey ? `${importerKey} — ${kind}` : tr('(없음)', '(none)')],
            [tr('만든 시각', 'Created'), timeCreated(str(body.timeCreated))],
            [tr('라이선스', 'Licence type'), str(body.licenseType)]
          ])
        )
        if (importer) {
          const scalars: [string, string][] = []
          for (const [k, v] of Object.entries(importer)) if (typeof v === 'string') scalars.push([k, v])
          const main = mainSettings(importerKey!, importer)
          if (main.length) {
            panel.append(heading(tr('주요 설정', 'Main settings')))
            panel.append(kvTable(main))
          }
          panel.append(heading(tr(`${importerKey} 전체 설정`, `All ${importerKey} settings`)))
          panel.append(fieldsView(importer, ctx, namer))
        }
        const rest = Object.create(null) as YMap
        for (const [k, v] of Object.entries(body)) if (k !== importerKey && !['guid', 'fileFormatVersion', 'timeCreated', 'licenseType', 'folderAsset'].includes(k)) rest[k] = v
        if (Object.keys(rest).length) {
          panel.append(heading(tr('기타', 'Other')))
          panel.append(fieldsView(rest, ctx, namer))
        }
      }
    }
  ]
  createPage(ctx, tabs)
}

function timeCreated(s: string): string | undefined {
  const n = Number(s)
  if (!s || !Number.isFinite(n) || n <= 0) return undefined
  return new Date(n * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
}

function mainSettings(importer: string, b: YMap): [string, string][] {
  const pick = (keys: string[]): [string, string][] =>
    keys
      .map((k) => {
        const parts = k.split('.')
        let v: unknown = b
        for (const p of parts) v = v && typeof v === 'object' && !Array.isArray(v) ? (v as YMap)[p] : undefined
        return [k, typeof v === 'string' ? v : ''] as [string, string]
      })
      .filter(([, v]) => v !== '')
  const textureTypes: Record<string, string> = { '0': 'Default', '1': 'Normal map', '2': 'Editor GUI and Legacy GUI', '4': 'Cursor', '6': 'Lightmap', '7': 'Cookie', '8': 'Sprite (2D and UI)', '10': 'Single Channel', '11': 'Shadowmask', '12': 'Directional Lightmap' }
  switch (importer) {
    case 'TextureImporter': {
      const rows = pick(['textureType', 'maxTextureSize', 'mipmaps.enableMipMap', 'sRGBTexture', 'alphaUsage', 'textureCompression', 'spriteMode', 'spritePixelsToUnits', 'wrapU', 'filterMode', 'aniso'])
      return rows.map(([k, v]) => [k, k === 'textureType' ? `${v} (${textureTypes[v] ?? '?'})` : v])
    }
    case 'ModelImporter':
      return pick(['meshes.globalScale', 'meshes.useFileUnits', 'meshes.importBlendShapes', 'meshes.meshCompression', 'importAnimation', 'animationType', 'materials.materialImportMode', 'tangentSpace.normalImportMode'])
    case 'AudioImporter':
      return pick(['defaultSettings.loadType', 'defaultSettings.compressionFormat', 'defaultSettings.quality', 'forceToMono', 'loadInBackground'])
    case 'NativeFormatImporter':
    case 'PrefabImporter':
      return pick(['mainObjectFileID', 'externalObjects', 'userData', 'assetBundleName'])
    case 'MonoImporter':
      return pick(['serializedVersion', 'executionOrder', 'icon', 'userData'])
    default:
      return pick(['userData', 'assetBundleName', 'assetBundleVariant'])
  }
}

// ---------------------------------------------------------------------------------------------- binary

function renderSerialized(ctx: PreviewContext): void {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_BINARY) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  let info
  try {
    info = readSerialized(bytes)
  } catch (e) {
    if (e instanceof SerializedError) throw new PreviewError(e.code, tr(`Unity 바이너리 직렬화 파일을 읽을 수 없습니다: ${e.message}`, `Cannot read this Unity binary serialized file: ${e.message}`))
    throw e
  }
  ctx.toolbar.info(['Unity', tr('바이너리 직렬화 파일', 'binary serialized file'), info.unityVersion, tr(`객체 ${info.objects.length}개`, `${info.objects.length} objects`)].filter(Boolean).join(' · '))
  const counts = new Map<string, number>()
  for (const o of info.objects) {
    const t = className(o.classId)
    counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  const tabs: Tab[] = [
    {
      id: 'header',
      label: tr('파일 정보', 'File'),
      build: (panel) => {
        panel.append(
          note(
            tr(
              '바이너리로 저장된 Unity 에셋입니다 (Asset Serialization = Force Binary, 또는 빌드된 플레이어의 데이터). 머리말과 형식 표, 객체 표를 읽어 보여 줍니다. 객체의 필드 값은 해석하지 않습니다.',
              'A Unity asset saved in binary form (Asset Serialization = Force Binary, or data of a built player). The header, type table and object table are shown; object field values are not decoded.'
            )
          )
        )
        if (info.partial) panel.append(note(tr(`일부만 읽었습니다: ${info.partial}`, `Read in part: ${info.partial}`), 'warn'))
        panel.append(
          kvTable([
            [tr('Unity 버전', 'Unity version'), info.unityVersion || tr('(기록 없음)', '(not stored)')],
            [tr('형식 버전', 'Format version'), info.version],
            [tr('대상 플랫폼', 'Target platform'), info.platform >= -2 ? `${BUILD_TARGETS[info.platform] ?? tr('알 수 없음', 'unknown')} (${info.platform})` : undefined],
            [tr('바이트 순서', 'Byte order'), info.bigEndian ? 'big-endian' : 'little-endian'],
            [tr('파일 크기 (머리말)', 'File size (header)'), formatBytes(info.fileSize)],
            [tr('메타데이터 크기', 'Metadata size'), formatBytes(info.metadataSize)],
            [tr('데이터 시작', 'Data offset'), info.dataOffset],
            [tr('형식 트리', 'Type trees'), info.typeTree ? tr('저장됨', 'stored') : tr('없음', 'not stored')],
            [tr('형식', 'Types'), info.types.length],
            [tr('객체', 'Objects'), info.objects.length],
            [tr('스크립트 형식', 'Script types'), info.scriptTypes || undefined],
            [tr('외부 참조', 'External references'), info.externals.length],
            [tr('사용자 정보', 'User information'), info.userInformation || undefined]
          ])
        )
        if (info.fileSize !== bytes.byteLength) panel.append(note(tr(`머리말의 파일 크기(${info.fileSize})가 실제 크기(${bytes.byteLength})와 다릅니다. 파일이 잘렸을 수 있습니다.`, `The header's file size (${info.fileSize}) differs from the actual size (${bytes.byteLength}); the file may be cut off.`), 'warn'))
        panel.append(heading(tr('클래스별 객체 수', 'Objects per class')), chips([...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ text: `${k} × ${n}` }))))
        if (info.types.length) {
          panel.append(heading(tr('형식 표', 'Types')))
          panel.append(dataTable([tr('클래스 ID', 'Class ID'), tr('클래스', 'Class'), tr('스크립트 번호', 'Script index'), tr('트리 노드', 'Tree nodes')], info.types.map((t) => [t.classId, typeLabel(t), t.scriptIndex >= 0 ? t.scriptIndex : '', t.nodes || '']), { numeric: [0, 2, 3] }))
        }
        if (info.externals.length) {
          panel.append(heading(tr('외부 참조', 'External references')))
          panel.append(dataTable([tr('경로', 'Path'), 'GUID', tr('종류', 'Type')], info.externals.map((e) => [e.path, e.guid, e.type]), { mono: [1] }))
        }
      }
    },
    {
      id: 'objects',
      label: tr(`객체 (${info.objects.length})`, `Objects (${info.objects.length})`),
      build: (panel) => {
        panel.append(
          dataTable(
            ['Path ID', tr('클래스', 'Class'), tr('이름', 'Name'), tr('위치', 'Offset'), tr('크기', 'Size')],
            info.objects.map((o) => [o.pathId.toString(), `${className(o.classId)} (${o.classId})`, o.name ?? '', o.offset + o.size > bytes.byteLength ? `${o.offset} ⚠` : o.offset, o.size]),
            { numeric: [3, 4], mono: [0], max: 5000 }
          )
        )
      }
    }
  ]
  createPage(ctx, tabs)
}

function renderBundle(ctx: PreviewContext): void {
  const { tr, bytes } = ctx
  let b
  try {
    b = readBundleHeader(bytes)
  } catch {
    throw new PreviewError('damaged', tr('에셋 번들 머리말이 손상되었습니다.', 'The asset bundle header is damaged.'))
  }
  ctx.toolbar.info(['Unity AssetBundle', b.signature, b.engineVersion].filter(Boolean).join(' · '))
  createPage(ctx, [
    {
      id: 'bundle',
      label: tr('에셋 번들', 'Asset bundle'),
      build: (panel) => {
        panel.append(
          note(
            tr(
              '빌드된 에셋 번들(또는 플레이어 데이터)입니다. 내용은 블록 단위로 압축(LZ4/LZMA)되어 있어 이 미리보기에서는 머리말만 보여 줍니다.',
              'A built asset bundle (or player data). Its contents are stored in compressed blocks (LZ4/LZMA), so this preview shows the header only.'
            ),
            'warn'
          ),
          kvTable([
            [tr('서명', 'Signature'), b.signature],
            [tr('형식 버전', 'Format version'), b.formatVersion],
            [tr('플레이어 버전', 'Player version'), b.playerVersion],
            [tr('Unity 버전', 'Unity version'), b.engineVersion],
            [tr('번들 크기', 'Bundle size'), b.size != null ? formatBytes(Number(b.size)) : undefined],
            [tr('블록 정보 압축', 'Block info compression'), b.compression],
            [tr('블록 정보 크기', 'Block info size'), b.compressedBlocksInfoSize != null ? `${b.compressedBlocksInfoSize} → ${b.uncompressedBlocksInfoSize}` : undefined]
          ])
        )
      }
    }
  ])
}

// --------------------------------------------------------------------------------------------- package

async function renderPackage(ctx: PreviewContext): Promise<void> {
  const { tr, bytes } = ctx
  if (!isGzip(bytes)) {
    throw new PreviewError('format', tr('Unity 패키지(.unitypackage)가 아닙니다: gzip 압축 파일이 아닙니다.', 'This is not a Unity package (.unitypackage): it is not gzip-compressed.'))
  }
  let pkg: UnityPackage & { damaged: string | null }
  try {
    const tar = await gunzip(bytes, MAX_PACKAGE, ctx.signal)
    pkg = readPackage(tar)
  } catch (e) {
    if (e instanceof PackageError) {
      if (e.code === 'too-large') throw new PreviewError('too-large', tr(`압축을 풀면 ${formatBytes(MAX_PACKAGE)}를 넘습니다.`, `The package unpacks to more than ${formatBytes(MAX_PACKAGE)}.`))
      throw new PreviewError('damaged', tr('Unity 패키지의 압축(gzip)이 손상되었습니다.', 'The Unity package is damaged (gzip).'))
    }
    throw e
  }
  if (ctx.signal.aborted) return
  const files = pkg.assets.filter((a) => !a.folder)
  if (!files.length && pkg.damaged) throw new PreviewError('damaged', tr(`Unity 패키지가 손상되었습니다: ${pkg.damaged}`, `The Unity package is damaged: ${pkg.damaged}`))
  if (!pkg.assets.length) throw new PreviewError('format', tr('Unity 패키지가 아닙니다: <GUID>/asset 항목이 없습니다.', 'This is not a Unity package: there are no <GUID>/asset entries.'))
  const total = files.reduce((s, a) => s + (a.asset?.length ?? 0), 0)
  ctx.toolbar.info(['Unity package', tr(`에셋 ${files.length}개`, `${files.length} assets`), formatBytes(total)].join(' · '))
  const source: AssetSource = {
    kind: 'package',
    asset: async (guid) => pkg.byGuid.get(guid)?.asset ?? null,
    meta: async (guid) => pkg.byGuid.get(guid)?.meta ?? null,
    path: (guid) => {
      const a = pkg.byGuid.get(guid)
      return a && a.path !== guid ? a.path : undefined
    },
    size: () => pkg.byGuid.size
  }
  const previews = files.filter((a) => a.preview?.length)
  const tabs: Tab[] = [{ id: 'contents', label: tr('내용', 'Contents'), build: (panel, page) => packageTree(panel, page, pkg, source) }]
  if (previews.length) tabs.push({ id: 'previews', label: tr(`미리보기 그림 (${previews.length})`, `Previews (${previews.length})`), build: (panel, page) => previewGallery(panel, page, previews, source) })
  createPage(ctx, tabs)
}

const OPENABLE_YAML = /\.(unity|prefab|mat|anim|controller|asset|overrideController|mask|physicMaterial|physicsMaterial2D|flare|guiskin|fontsettings|mixer|renderTexture|cubemap|lighting|playable|signal|spriteatlas|terrainlayer|brush)$/i
const TEXT_EXT = /\.(cs|txt|json|md|shader|hlsl|cginc|compute|xml|asmdef|asmref|uss|uxml|yaml|yml|csv|js|inputactions|shadergraph|shadersubgraph|vfx)$/i
const IMAGE_EXT = /\.(png|jpe?g|gif|bmp|svg)$/i

function assetOpener(page: PropPage, a: PackageAsset, source: AssetSource): (() => void) | undefined {
  const { ctx } = page
  const bytes = a.asset
  if (!bytes) return undefined
  const name = baseName(a.path)
  const isText = (b: Uint8Array) => !looksBinary(b.subarray(0, 8192))
  if (OPENABLE_YAML.test(a.path) || (isText(bytes) && /^\s*%YAML/.test(new TextDecoder().decode(bytes.subarray(0, 64))))) {
    if (!isText(bytes)) {
      if (looksSerialized(bytes)) return () => void page.open({ title: a.path, bytes, ext: 'asset', render: async (sub) => renderSerialized(sub) })
      return undefined
    }
    return () =>
      void page.open({
        title: a.path,
        bytes,
        ext: 'unity',
        render: (sub) => {
          adoptEngineStyles()
          return renderText(sub, decodeText(bytes).text, source, { title: name })
        }
      })
  }
  const img = IMAGE_EXT.exec(a.path)
  if (img) {
    const ext = img[1].toLowerCase().replace('jpeg', 'jpg')
    return () => void page.open({ title: a.path, bytes, ext })
  }
  if (TEXT_EXT.test(a.path) && isText(bytes)) return () => void page.open({ title: a.path, bytes, ext: 'txt' })
  return undefined
}

function packageTree(panel: HTMLElement, page: PropPage, pkg: UnityPackage & { damaged: string | null }, source: AssetSource): void {
  const { ctx } = page
  const { tr } = ctx
  const files = pkg.assets.filter((a) => !a.folder)
  panel.append(
    note(
      tr(
        'Unity 패키지는 에셋마다 GUID 폴더(asset, asset.meta, pathname, preview.png)를 담은 gzip tar 파일입니다. 씬·프리팹·머티리얼 등은 "열기"로 바로 볼 수 있고, 패키지 안의 머티리얼과 프리팹은 GUID로 찾아 씁니다.',
        'A Unity package is a gzip-compressed tar with one GUID folder per asset (asset, asset.meta, pathname, preview.png). Scenes, prefabs, materials and so on open with "Open"; materials and prefabs inside the package are found by GUID.'
      )
    )
  )
  if (pkg.damaged) panel.append(note(tr(`패키지가 손상되어 일부만 읽었습니다: ${pkg.damaged}`, `The package is damaged; read in part: ${pkg.damaged}`), 'warn'))
  const byExt = new Map<string, number>()
  for (const a of files) {
    const e = (/\.([^./]+)$/.exec(a.path)?.[1] ?? '—').toLowerCase()
    byExt.set(e, (byExt.get(e) ?? 0) + 1)
  }
  panel.append(
    kvTable([
      [tr('에셋', 'Assets'), files.length],
      [tr('폴더', 'Folders'), pkg.assets.length - files.length || undefined],
      [tr('압축 크기', 'Compressed size'), formatBytes(ctx.bytes.byteLength)],
      [tr('풀어낸 크기', 'Unpacked size'), formatBytes(pkg.tarSize)],
      [tr('종류', 'Kinds'), chips([...byExt].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ text: `.${k} × ${n}` })))]
    ])
  )
  panel.append(heading(tr('파일 구성', 'Files')))
  interface Node {
    dirs: Map<string, Node>
    files: PackageAsset[]
    count: number
  }
  const root: Node = { dirs: new Map(), files: [], count: 0 }
  for (const a of files) {
    const parts = a.path.split('/').filter(Boolean)
    let n = root
    for (let i = 0; i < parts.length - 1; i++) {
      n.count++
      let next = n.dirs.get(parts[i])
      if (!next) n.dirs.set(parts[i], (next = { dirs: new Map(), files: [], count: 0 }))
      n = next
    }
    n.count++
    n.files.push(a)
  }
  const draw = (n: Node, into: HTMLElement, depth: number) => {
    for (const [name, child] of [...n.dirs].sort((a, b) => a[0].localeCompare(b[0]))) {
      const d = h('details')
      d.open = depth < 3
      d.append(h('summary', undefined, `📁 ${name}  (${child.count})`))
      let drawn = false
      const fill = () => {
        if (drawn) return
        drawn = true
        draw(child, d, depth + 1)
      }
      if (d.open) fill()
      else d.addEventListener('toggle', fill, { once: true })
      into.append(d)
    }
    for (const a of n.files.sort((x, y) => x.path.localeCompare(y.path))) {
      const row = h('div', 'leaf')
      if (a.preview?.length) {
        const img = h('img', 'thumb')
        img.alt = ''
        img.loading = 'lazy'
        img.src = objectUrl(a.preview, 'image/png', ctx.signal)
        row.append(img)
      } else {
        const ph = h('span', 'thumb')
        ph.style.cssText = 'width:28px;height:28px;flex:none'
        row.append(ph)
      }
      const nm = h('span', 'name', baseName(a.path))
      nm.title = `${a.path}\nGUID ${a.guid}`
      row.append(nm, h('span', 'size', formatBytes(a.asset?.length ?? 0)))
      const open = assetOpener(page, a, source)
      if (open) {
        const b = h('button', 'fp-prop-btn', tr('열기', 'Open'))
        b.type = 'button'
        b.title = tr(`${a.path} 열기`, `Open ${a.path}`)
        b.addEventListener('click', open)
        row.append(b)
      }
      into.append(row)
    }
  }
  const tree = h('div', 'fp-eng-pkg')
  draw(root, tree, 0)
  panel.append(tree)
  if (pkg.other.length) panel.append(heading(tr('기타 항목', 'Other entries')), h('div', 'fp-eng-mono', pkg.other.slice(0, 50).join('\n')))
}

function previewGallery(panel: HTMLElement, page: PropPage, assets: PackageAsset[], source: AssetSource): void {
  const { ctx } = page
  const { tr } = ctx
  panel.append(note(tr('Unity가 패키지를 내보낼 때 저장한 에셋 미리보기 그림입니다.', 'Asset preview images Unity stored when it exported the package.')))
  const box = h('div', 'fp-eng-thumbs')
  for (const a of assets.slice(0, 500)) {
    const fig = h('figure')
    const img = h('img')
    img.alt = a.path
    img.loading = 'lazy'
    img.src = objectUrl(a.preview!, 'image/png', ctx.signal)
    const open = assetOpener(page, a, source)
    if (open) {
      img.style.cursor = 'pointer'
      img.title = tr(`${a.path} 열기`, `Open ${a.path}`)
      img.addEventListener('click', open)
    }
    fig.append(img, h('figcaption', undefined, a.path))
    box.append(fig)
  }
  panel.append(box)
}

export { parseAsset }
