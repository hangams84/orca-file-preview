/** Unreal Engine files: editor packages (.uasset, .umap) and project / plugin descriptors (.uproject,
 *  .uplugin).
 *
 *  Packages show what the package header says: the engine that saved it, versions and package flags, the
 *  exports (object, class, outer, serial size), imports, the name map, soft references, asset registry
 *  tags and the thumbnails the editor stores (PNG/JPEG). Property values inside the exports are not
 *  decoded. Cooked packages without versions (unversioned properties) and IoStore containers
 *  (.utoc/.ucas) are out of scope and say so. */
import { decodeText, looksBinary } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, objectUrl } from '../core/ui.ts'
import { createPage, heading, kvTable, note, type PropPage, type Tab } from './prop/view.ts'
import { adoptEngineStyles, chips, dataTable } from './unity/ui.ts'
import { DescriptorError, engineLabel, readDescriptor, type Descriptor } from './unreal/descriptor.ts'
import {
  exportClass,
  flagNames,
  formatEngine,
  indexName,
  isPackage,
  objectPath,
  PACKAGE_TAG_SWAPPED,
  PKG_CONTAINS_MAP,
  readPackage,
  UnrealError,
  type Thumbnail,
  type UnrealPackage
} from './unreal/package.ts'

type Tr = PreviewContext['tr']

const MAX_BYTES = 1024 * 1024 * 1024
const MAX_TEXT = 16 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<void> {
  const { bytes, tr } = ctx
  if (!bytes.byteLength) throw new PreviewError('empty', tr('빈 파일입니다.', 'The file is empty.'))
  adoptEngineStyles()
  const binary = looksBinary(bytes)
  if (ctx.fileType === 'uproject' || ctx.fileType === 'uplugin' || (!binary && /^\s*\{/.test(decodeText(bytes.subarray(0, 256)).text))) {
    if (binary) throw new PreviewError('format', tr('.uproject/.uplugin은 JSON 텍스트 파일인데 이 파일은 바이너리입니다.', 'A .uproject/.uplugin is a JSON text file, but this file is binary.'))
    return renderDescriptor(ctx)
  }
  if (bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  return renderPackage(ctx)
}

// ----------------------------------------------------------------------------------------- descriptors

function renderDescriptor(ctx: PreviewContext): void {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_TEXT) throw new PreviewError('too-large', tr('이 파일은 너무 큽니다.', 'This file is too large.'))
  const text = decodeText(bytes).text
  let d: Descriptor
  try {
    d = readDescriptor(text, ctx.fileType === 'uproject' || ctx.fileType === 'uplugin' ? ctx.fileType : null)
  } catch (e) {
    if (e instanceof DescriptorError) throw new PreviewError('damaged', tr(`Unreal 설명 파일(JSON)을 읽을 수 없습니다: ${e.message}`, `Cannot read this Unreal descriptor (JSON): ${e.message}`))
    throw e
  }
  const isProject = d.kind === 'uproject'
  ctx.toolbar.info(
    [isProject ? tr('Unreal 프로젝트', 'Unreal project') : tr('Unreal 플러그인', 'Unreal plugin'), d.friendlyName, d.version, d.engine ? `UE ${d.engine}` : '']
      .filter(Boolean)
      .join(' · ')
  )
  const tabs: Tab[] = [
    {
      id: 'overview',
      label: isProject ? tr('프로젝트', 'Project') : tr('플러그인', 'Plugin'),
      build: (panel) => {
        const engineKind = engineLabel(d.engine)
        const engine =
          engineKind === 'version'
            ? d.engine
            : engineKind === 'guid'
              ? tr(`${d.engine} (이 컴퓨터에 등록된 소스 빌드 엔진)`, `${d.engine} (a source-built engine registered on the machine)`)
              : engineKind === 'empty'
                ? isProject
                  ? tr('(비어 있음: 프로젝트와 함께 있는 소스 빌드 엔진)', '(empty: a source-built engine next to the project)')
                  : ''
                : d.engine
        panel.append(
          kvTable([
            [tr('이름', 'Name'), d.friendlyName],
            [tr('버전', 'Version'), d.version ? `${d.version}${d.versionNumber != null ? ` (${d.versionNumber})` : ''}` : d.versionNumber != null ? String(d.versionNumber) : undefined],
            [isProject ? tr('엔진 버전', 'Engine association') : tr('엔진 버전', 'Engine version'), engine],
            [tr('분류', 'Category'), d.category],
            [tr('설명', 'Description'), d.description],
            [tr('만든 곳', 'Created by'), d.createdBy ? `${d.createdBy}${d.createdByUrl ? ` — ${d.createdByUrl}` : ''}` : undefined],
            [tr('문서', 'Docs'), d.docsUrl],
            [tr('지원', 'Support'), d.supportUrl],
            [tr('콘텐츠 포함', 'Can contain content'), d.canContainContent == null ? undefined : d.canContainContent ? tr('예', 'yes') : tr('아니요', 'no')],
            [tr('기본 활성', 'Enabled by default'), d.enabledByDefault == null ? undefined : d.enabledByDefault ? tr('예', 'yes') : tr('아니요', 'no')],
            [tr('상태', 'Status'), [d.isBeta ? 'Beta' : '', d.isExperimental ? 'Experimental' : '', d.installed ? 'Installed' : ''].filter(Boolean).join(', ') || undefined],
            [tr('설명 파일 버전', 'File version'), Number.isFinite(d.fileVersion) ? d.fileVersion : undefined],
            [tr('대상 플랫폼', 'Target platforms'), d.targetPlatforms.length ? chips(d.targetPlatforms.map((p) => ({ text: p }))) : isProject ? tr('(전체)', '(all)') : undefined],
            [tr('추가 플러그인 폴더', 'Additional plugin folders'), d.additionalPluginDirectories.join(', ')]
          ])
        )
        panel.append(heading(tr(`모듈 (${d.modules.length})`, `Modules (${d.modules.length})`)))
        if (d.modules.length) {
          panel.append(
            dataTable(
              [tr('이름', 'Name'), tr('종류', 'Type'), tr('로딩 단계', 'Loading phase'), tr('플랫폼', 'Platforms')],
              d.modules.map((m) => [m.name, m.type, m.loadingPhase, m.platforms.join(', ') || tr('(전체)', '(all)')]),
              { mono: [0] }
            )
          )
        } else panel.append(h('div', undefined, isProject ? tr('(C++ 모듈 없음: 블루프린트 전용 프로젝트)', '(no C++ modules: a Blueprint-only project)') : tr('(모듈 없음: 콘텐츠 전용 플러그인)', '(no modules: a content-only plugin)')))
        const title = isProject ? tr(`플러그인 (${d.plugins.length})`, `Plugins (${d.plugins.length})`) : tr(`의존 플러그인 (${d.plugins.length})`, `Plugin dependencies (${d.plugins.length})`)
        panel.append(heading(title))
        if (d.plugins.length) {
          panel.append(
            dataTable(
              [tr('이름', 'Name'), tr('상태', 'State'), tr('플랫폼', 'Platforms')],
              d.plugins.map((p) => [p.name, `${p.enabled ? tr('사용', 'enabled') : tr('사용 안 함', 'disabled')}${p.optional ? tr(' · 선택', ' · optional') : ''}`, p.platforms.join(', ')]),
              { mono: [0] }
            )
          )
        } else panel.append(h('div', undefined, tr('(없음)', '(none)')))
        if (d.other.length) {
          panel.append(heading(tr('기타 항목', 'Other fields')))
          panel.append(kvTable(d.other.map(([k, v]) => [k, v.length > 500 ? v.slice(0, 500) + '…' : v])))
        }
      }
    }
  ]
  createPage(ctx, tabs)
}

// ------------------------------------------------------------------------------------------- packages

function renderPackage(ctx: PreviewContext): void {
  const { tr, bytes } = ctx
  if (!isPackage(bytes)) {
    const swapped = bytes.length >= 4 && new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true) === PACKAGE_TAG_SWAPPED
    throw new PreviewError(
      'format',
      swapped
        ? tr('빅 엔디언(콘솔용) Unreal 패키지는 지원하지 않습니다.', 'Big-endian (console) Unreal packages are not supported.')
        : tr(
            '에디터에서 저장한 Unreal 패키지가 아닙니다 (패키지 태그 0x9E2A83C1이 없음). 쿡(cook)된 IoStore/Zen 패키지(.utoc/.ucas에서 꺼낸 파일)나 .uexp 데이터는 이 미리보기가 읽지 않습니다.',
            'This is not an editor-saved Unreal package (no package tag 0x9E2A83C1). Cooked IoStore/Zen packages (files taken from .utoc/.ucas) and .uexp data are not read by this preview.'
          )
    )
  }
  let pkg: UnrealPackage
  try {
    pkg = readPackage(bytes)
  } catch (e) {
    if (!(e instanceof UnrealError)) throw e
    const hint: Record<string, [string, string]> = {
      truncated: ['패키지 머리말이 잘렸거나 손상되었습니다', 'The package header is cut off or damaged'],
      damaged: ['패키지 머리말이 손상되었습니다', 'The package header is damaged'],
      version: ['지원하지 않는 패키지 버전입니다', 'Unsupported package version'],
      compressed: ['압축된 옛 쿡 형식 패키지는 지원하지 않습니다', 'Old cooked packages with compressed chunks are not supported'],
      'big-endian': ['빅 엔디언(콘솔용) 패키지는 지원하지 않습니다', 'Big-endian (console) packages are not supported']
    }
    const [ko, en] = hint[e.code] ?? ['Unreal 패키지를 읽을 수 없습니다', 'Cannot read this Unreal package']
    throw new PreviewError(e.code, tr(`${ko}: ${e.message}`, `${en}: ${e.message}`))
  }
  const s = pkg.summary
  const isMap = (s.packageFlags & PKG_CONTAINS_MAP) !== 0 || ctx.fileType === 'umap'
  const main = mainAsset(pkg)
  ctx.toolbar.info(
    [
      isMap ? tr('Unreal 맵', 'Unreal map') : tr('Unreal 에셋', 'Unreal asset'),
      main ? `${main.name} (${main.cls})` : '',
      s.savedBy && (s.savedBy.major || s.savedBy.minor) ? `UE ${s.savedBy.major}.${s.savedBy.minor}.${s.savedBy.patch}` : ''
    ]
      .filter(Boolean)
      .join(' · ')
  )
  const tabs: Tab[] = [{ id: 'summary', label: tr('요약', 'Summary'), build: (p, page) => summaryTab(p, page, pkg, isMap) }]
  if (!pkg.unversioned) {
    tabs.push({ id: 'exports', label: tr(`익스포트 (${pkg.exports.length})`, `Exports (${pkg.exports.length})`), build: (p) => exportsTab(p, ctx, pkg, isMap) })
    tabs.push({ id: 'imports', label: tr(`임포트 (${pkg.imports.length})`, `Imports (${pkg.imports.length})`), build: (p) => importsTab(p, ctx, pkg) })
    tabs.push({ id: 'names', label: tr(`이름 (${pkg.names.length})`, `Names (${pkg.names.length})`), build: (p) => namesTab(p, ctx, pkg) })
    if (pkg.softObjectPaths.length || pkg.softPackageRefs.length || pkg.registry.length) tabs.push({ id: 'refs', label: tr('참조 · 레지스트리', 'References · registry'), build: (p) => refsTab(p, ctx, pkg) })
  }
  createPage(ctx, tabs)
}

function mainAsset(pkg: UnrealPackage): { name: string; cls: string } | null {
  const e = pkg.exports.find((x) => x.isAsset) ?? pkg.exports.find((x) => x.outer === 0)
  return e ? { name: e.objectName, cls: exportClass(pkg, e) } : null
}

function summaryTab(panel: HTMLElement, page: PropPage, pkg: UnrealPackage, isMap: boolean): void {
  const { ctx } = page
  const { tr } = ctx
  const s = pkg.summary
  if (pkg.unversioned) {
    panel.append(
      note(
        tr(
          '쿡(cook)된 패키지이며 버전 정보가 없습니다(unversioned). 이런 패키지의 표 구조는 그 패키지를 만든 엔진 빌드에 따라 달라 읽지 않습니다. 에디터에서 저장한 .uasset/.umap을 열어 보세요. IoStore(.utoc/.ucas)도 지원하지 않습니다.',
          'A cooked package without versions (unversioned). The layout of its tables depends on the engine build that cooked it, so they are not read. Open an editor-saved .uasset/.umap instead. IoStore containers (.utoc/.ucas) are not supported either.'
        ),
        'warn'
      )
    )
  } else if (pkg.cooked) {
    panel.append(note(tr('쿡(cook)된 패키지입니다. 머리말 표는 읽지만, 에디터 전용 정보(썸네일 등)는 없을 수 있습니다.', 'A cooked package: its header tables are read, but editor-only data (thumbnails …) may be missing.'), 'warn'))
  }
  for (const p of pkg.problems) panel.append(note(tr(`일부를 읽지 못했습니다 — ${p}`, `Part could not be read — ${p}`), 'warn'))
  const thumbs = pkg.thumbnails.filter((t) => t.format !== 'empty')
  if (thumbs.length) panel.append(thumbnailStrip(ctx, thumbs))
  const main = mainAsset(pkg)
  panel.append(
    kvTable([
      [tr('패키지', 'Package'), s.packageName || undefined],
      [tr('주 에셋', 'Main asset'), main ? `${main.name} (${main.cls})` : undefined],
      [tr('종류', 'Kind'), isMap ? tr('맵 (레벨)', 'Map (level)') : tr('에셋', 'Asset')],
      [tr('저장한 엔진', 'Saved by engine'), formatEngine(s.savedBy) || tr('(기록 없음)', '(not recorded)')],
      [tr('호환 엔진', 'Compatible with engine'), formatEngine(s.compatibleWith) || undefined],
      [tr('파일 버전 (UE4 / UE5)', 'Object version (UE4 / UE5)'), `${s.fileVersionUE4}${s.fileVersionUE5 ? ` / ${s.fileVersionUE5}` : ''}`],
      [tr('라이선시 버전', 'Licensee version'), s.fileVersionLicensee & 0x7fffffff ? String(s.fileVersionLicensee & 0x7fffffff) : '0'],
      [tr('레거시 파일 버전', 'Legacy file version'), s.legacyFileVersion],
      [tr('패키지 플래그', 'Package flags'), flagsView(s.packageFlags)],
      [tr('머리말 크기', 'Header size'), formatBytes(s.totalHeaderSize)],
      [tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)],
      [tr('이름 / 임포트 / 익스포트', 'Names / imports / exports'), `${s.nameCount} / ${s.importCount} / ${s.exportCount}`],
      [tr('소프트 오브젝트 경로', 'Soft object paths'), s.softObjectPathsCount || undefined],
      [tr('번역 대상 텍스트', 'Gatherable texts'), s.gatherableTextCount || undefined],
      [tr('로컬라이제이션 ID', 'Localization ID'), s.localizationId || undefined],
      [tr('패키지 GUID', 'Package GUID'), s.guid ? formatGuid(s.guid) : undefined],
      [tr('영구 GUID', 'Persistent GUID'), s.persistentGuid ? formatGuid(s.persistentGuid) : undefined],
      [tr('저장 해시', 'Saved hash'), s.savedHash],
      [tr('청크 ID', 'Chunk IDs'), s.chunkIds.join(', ') || undefined],
      [tr('세대', 'Generations'), s.generations.length || undefined]
    ])
  )
  if (s.customVersions.length) {
    const t = dataTable(
      ['GUID', tr('이름', 'Name'), tr('버전', 'Version')],
      s.customVersions.map((c) => [formatGuid(c.guid), c.name ?? '', c.version]),
      { mono: [0], numeric: [2] }
    )
    const d = h('details')
    d.append(h('summary', undefined, tr(`사용자 정의 버전 (${s.customVersions.length})`, `Custom versions (${s.customVersions.length})`)), t)
    d.querySelector('summary')!.setAttribute('style', 'cursor:pointer;font-size:12.5px;padding:8px 0 4px')
    panel.append(d)
  }
  if (!pkg.unversioned) {
    panel.append(
      note(
        tr(
          '익스포트 안의 속성 값(머티리얼 설정, 블루프린트 그래프 등)은 해석하지 않습니다. 표에는 객체 이름, 클래스, 바깥 객체, 데이터 크기가 나옵니다.',
          'Property values inside the exports (material settings, Blueprint graphs …) are not decoded; the tables list object names, classes, outers and data sizes.'
        )
      )
    )
  }
}

function formatGuid(g: string): string {
  return /^[0-9A-F]{32}$/.test(g) ? `${g.slice(0, 8)}-${g.slice(8, 12)}-${g.slice(12, 16)}-${g.slice(16, 20)}-${g.slice(20)}` : g
}

function flagsView(flags: number): HTMLElement {
  const names = flagNames(flags)
  const box = h('span')
  box.append(h('span', 'fp-eng-mono', `0x${(flags >>> 0).toString(16).toUpperCase().padStart(8, '0')}`))
  if (names.length) {
    const c = chips(names.map((n) => ({ text: n, kind: n === 'Cooked' || n === 'UnversionedProperties' || n === 'FilterEditorOnly' ? ('warn' as const) : undefined })))
    c.style.marginTop = '4px'
    box.append(c)
  }
  return box
}

function thumbnailStrip(ctx: PreviewContext, thumbs: Thumbnail[]): HTMLElement {
  const { tr } = ctx
  const box = h('div', 'fp-eng-thumbs')
  for (const t of thumbs.slice(0, 32)) {
    const fig = h('figure')
    const cap = `${t.objectPath} (${t.className}) · ${t.width}×${t.height} ${t.format.toUpperCase()}`
    if (t.format === 'png' || t.format === 'jpeg') {
      const img = h('img')
      img.alt = tr(`${t.objectPath} 썸네일`, `${t.objectPath} thumbnail`)
      img.src = objectUrl(t.data, t.format === 'png' ? 'image/png' : 'image/jpeg', ctx.signal)
      img.width = Math.min(256, t.width)
      img.addEventListener('error', () => img.replaceWith(h('div', undefined, tr('그림을 해석할 수 없습니다.', 'The image cannot be decoded.'))))
      fig.append(img)
    } else if (t.data.length === t.width * t.height * 4 && t.width > 0 && t.width <= 4096 && t.height <= 4096) {
      // raw BGRA (old packages)
      const c = h('canvas')
      c.width = t.width
      c.height = t.height
      const g = c.getContext('2d')
      if (g) {
        const img = g.createImageData(t.width, t.height)
        for (let i = 0; i < t.data.length; i += 4) {
          img.data[i] = t.data[i + 2]
          img.data[i + 1] = t.data[i + 1]
          img.data[i + 2] = t.data[i]
          img.data[i + 3] = 255
        }
        g.putImageData(img, 0, 0)
      }
      c.style.cssText = 'max-width:256px;border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px)'
      fig.append(c)
    } else {
      fig.append(h('div', undefined, tr('이 썸네일 형식은 표시할 수 없습니다.', 'This thumbnail format cannot be shown.')))
    }
    fig.append(h('figcaption', undefined, cap))
    box.append(fig)
  }
  return box
}

function exportsTab(panel: HTMLElement, ctx: PreviewContext, pkg: UnrealPackage, isMap: boolean): void {
  const { tr } = ctx
  if (isMap) {
    // actors: exports whose outer is a Level export
    const levels = new Set(pkg.exports.map((e, i) => (exportClass(pkg, e) === 'Level' ? i + 1 : 0)).filter(Boolean))
    const actors = pkg.exports.filter((e) => levels.has(e.outer))
    if (actors.length) {
      const counts = new Map<string, number>()
      for (const a of actors) counts.set(exportClass(pkg, a), (counts.get(exportClass(pkg, a)) ?? 0) + 1)
      panel.append(heading(tr(`레벨의 액터 (${actors.length})`, `Actors in the level (${actors.length})`)))
      panel.append(chips([...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ text: `${k} × ${n}` }))))
    }
  }
  panel.append(heading(tr('익스포트 (이 패키지가 담은 객체)', 'Exports (objects this package holds)')))
  panel.append(
    dataTable(
      ['#', tr('객체', 'Object'), tr('클래스', 'Class'), tr('바깥 객체', 'Outer'), tr('부모 클래스', 'Super'), tr('데이터 크기', 'Serial size'), tr('에셋', 'Asset')],
      pkg.exports.map((e, i) => [
        i + 1,
        e.objectName,
        exportClass(pkg, e),
        e.outer ? objectPath(pkg, e.outer) : tr('(패키지)', '(package)'),
        e.superIndex ? indexName(pkg, e.superIndex) : '',
        e.serialOffset + e.serialSize > ctx.bytes.byteLength ? `${formatBytes(e.serialSize)} ⚠` : formatBytes(e.serialSize),
        e.isAsset ? '★' : ''
      ]),
      { numeric: [0, 5], max: 5000 }
    )
  )
  const outside = pkg.exports.filter((e) => e.serialOffset + e.serialSize > ctx.bytes.byteLength).length
  if (outside) panel.append(note(tr(`익스포트 ${outside}개의 데이터가 파일 밖을 가리킵니다 (⚠). 데이터가 .uexp에 있거나 파일이 잘렸습니다.`, `${outside} exports point past the end of the file (⚠): their data is in a .uexp file, or the file is cut off.`), 'warn'))
}

function importsTab(panel: HTMLElement, ctx: PreviewContext, pkg: UnrealPackage): void {
  const { tr } = ctx
  const packages = pkg.imports.filter((i) => i.className === 'Package' && i.outer === 0).map((i) => i.objectName)
  panel.append(heading(tr(`참조하는 패키지 (${packages.length})`, `Referenced packages (${packages.length})`)))
  panel.append(chips(packages.slice(0, 500).map((p) => ({ text: p }))))
  panel.append(heading(tr('임포트 (다른 패키지의 객체)', 'Imports (objects from other packages)')))
  panel.append(
    dataTable(
      ['#', tr('객체', 'Object'), tr('클래스', 'Class'), tr('클래스 패키지', 'Class package'), tr('바깥 객체', 'Outer')],
      pkg.imports.map((im, i) => [-(i + 1), im.objectName, im.className, im.classPackage, im.outer ? objectPath(pkg, im.outer) : '']),
      { numeric: [0], max: 5000 }
    )
  )
}

function namesTab(panel: HTMLElement, ctx: PreviewContext, pkg: UnrealPackage): void {
  const { tr } = ctx
  const search = h('input', 'fp-eng-search')
  search.type = 'search'
  search.placeholder = tr('이름 찾기', 'Find a name')
  search.setAttribute('aria-label', search.placeholder)
  search.style.cssText = 'border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px);margin-bottom:6px;position:static'
  const host = h('div')
  const fill = () => {
    const q = search.value.trim().toLowerCase()
    const rows = pkg.names.map((n, i) => [i, n] as [number, string]).filter(([, n]) => !q || n.toLowerCase().includes(q))
    host.replaceChildren(dataTable(['#', tr('이름', 'Name')], rows, { numeric: [0], mono: [1], max: 5000 }))
  }
  search.addEventListener('input', fill)
  panel.append(search, host)
  fill()
}

function refsTab(panel: HTMLElement, ctx: PreviewContext, pkg: UnrealPackage): void {
  const { tr } = ctx
  if (pkg.softPackageRefs.length) {
    panel.append(heading(tr(`소프트 패키지 참조 (${pkg.softPackageRefs.length})`, `Soft package references (${pkg.softPackageRefs.length})`)))
    panel.append(dataTable([tr('패키지', 'Package')], pkg.softPackageRefs.map((r) => [r]), { mono: [0] }))
  }
  if (pkg.softObjectPaths.length) {
    panel.append(heading(tr(`소프트 오브젝트 경로 (${pkg.softObjectPaths.length})`, `Soft object paths (${pkg.softObjectPaths.length})`)))
    panel.append(dataTable([tr('경로', 'Path')], pkg.softObjectPaths.map((r) => [r]), { mono: [0] }))
  }
  if (pkg.registry.length) {
    panel.append(heading(tr('에셋 레지스트리 태그', 'Asset registry tags')))
    for (const r of pkg.registry.slice(0, 200)) {
      panel.append(h('div', 'fp-eng-mono', `${r.path} (${r.className})`))
      if (r.tags.length) panel.append(dataTable([tr('태그', 'Tag'), tr('값', 'Value')], r.tags.map(([k, v]) => [k, v.length > 300 ? v.slice(0, 300) + '…' : v]), { mono: [0] }))
    }
  }
}

export type { Tr }
