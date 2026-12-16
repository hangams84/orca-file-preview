/** OrCAD / Cadence files: Capture projects (.opj, text), Capture designs (.dsn) and libraries
 *  (.olb, OLE compound files), and Allegro / OrCAD PCB Editor boards (.brd, binary database).
 *
 *  Schematic and board graphics are stored in Cadence's own undocumented binary records, so this
 *  preview shows what can be read reliably: the project tree, the design's schematics, pages, parts
 *  and library contents, and for boards the header, string table, nets, footprints and component
 *  placement. Each page says what is and is not shown. */
import { decodeText, looksBinary } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { isCfb } from './legacy/cfb.ts'
import { collapsible, createPage, formatDate, heading, kvTable, list, note, tree, type Tab } from './prop/view.ts'
import { readBoard, isAllegro, otherStrings, roleName, unitName, AllegroError, type Board, type Placement } from './orcad/allegro.ts'
import { compareRefs, kindName, readCapture, CaptureError, type CaptureFile, type Package, type Page } from './orcad/capture.ts'
import { baseName, readProject, OpjError, type Project, type ProjectFolder } from './orcad/opj.ts'

type Tr = PreviewContext['tr']

const MAX_BYTES = 512 * 1024 * 1024
const MAX_OPJ = 32 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  if (!bytes.byteLength) throw new PreviewError('empty', tr('빈 파일입니다.', 'The file is empty.'))
  switch (ctx.fileType) {
    case 'opj':
      return renderProject(ctx)
    case 'dsn':
    case 'olb':
      return renderCapture(ctx)
    case 'brd':
      return renderBoard(ctx)
    default:
      if (isCfb(bytes)) return renderCapture(ctx)
      if (isAllegro(bytes)) return renderBoard(ctx)
      return renderProject(ctx)
  }
}

// ======================================================================================= .opj

const FILE_TYPES: Record<string, [string, string]> = {
  'Schematic Design': ['회로도 설계', 'Schematic design'],
  'Schematic Library': ['회로도 라이브러리', 'Schematic library'],
  'PSpice Profile': ['PSpice 시뮬레이션 프로파일', 'PSpice simulation profile'],
  'PSpice Library': ['PSpice 모델 라이브러리', 'PSpice model library'],
  'Report': ['보고서/출력', 'Report / output'],
  'VHDL File': ['VHDL 파일', 'VHDL file'],
  'Verilog File': ['Verilog 파일', 'Verilog file']
}

function fileTypeLabel(type: string | undefined, tr: Tr): string {
  if (!type) return ''
  const t = FILE_TYPES[type]
  return t ? tr(...t) : type
}

const FOLDER_NAMES: Record<string, [string, string]> = {
  'Design Resources': ['설계 리소스', 'Design Resources'],
  Library: ['라이브러리', 'Library'],
  Outputs: ['출력', 'Outputs'],
  'PSpice Resources': ['PSpice 리소스', 'PSpice Resources'],
  'Simulation Profiles': ['시뮬레이션 프로파일', 'Simulation Profiles'],
  'Model Libraries': ['모델 라이브러리', 'Model Libraries'],
  'Stimulus Files': ['자극(Stimulus) 파일', 'Stimulus Files'],
  'Include Files': ['포함 파일', 'Include Files'],
  'Referenced Projects': ['참조 프로젝트', 'Referenced Projects']
}

function renderProject(ctx: PreviewContext): void {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_OPJ) throw new PreviewError('too-large', tr('이 프로젝트 파일은 너무 큽니다.', 'This project file is too large.'))
  if (looksBinary(bytes)) throw new PreviewError('format', tr('OrCAD Capture 프로젝트(.opj)는 텍스트 파일인데, 이 파일은 바이너리입니다.', 'An OrCAD Capture project (.opj) is a text file, but this file is binary.'))
  const { text } = decodeText(bytes)
  let project: Project
  try {
    project = readProject(text)
  } catch (e) {
    if (e instanceof OpjError && /ExpressProject/.test(e.message)) {
      throw new PreviewError('format', tr('OrCAD Capture 프로젝트가 아닙니다: (ExpressProject …) 항목이 없습니다.', 'This is not an OrCAD Capture project: there is no (ExpressProject …) entry.'))
    }
    throw new PreviewError('damaged', tr(`프로젝트 파일을 읽을 수 없습니다. 손상되었을 수 있습니다 (${(e as Error).message}).`, `Cannot read this project file. It may be damaged (${(e as Error).message}).`))
  }
  const name = project.name || tr('(이름 없음)', '(unnamed)')
  ctx.toolbar.info(['OrCAD Capture', tr('프로젝트', 'project'), name, tr(`파일 ${project.fileCount}개`, `${project.fileCount} files`)].join(' · '))
  const settings = collectSettings(project.root)
  const tabs: Tab[] = [{ id: 'project', label: tr('프로젝트', 'Project'), build: (panel) => projectTab(panel, ctx, project) }]
  if (settings.length || project.properties.length) tabs.push({ id: 'settings', label: tr('설정', 'Settings'), build: (panel) => settingsTab(panel, ctx, project, settings) })
  if (project.recentParts.length || project.openDocs.some((d) => d.schematic)) tabs.push({ id: 'session', label: tr('최근 사용', 'Recent'), build: (panel) => sessionTab(panel, ctx, project) })
  createPage(ctx, tabs)
}

function projectTab(panel: HTMLElement, ctx: PreviewContext, p: Project): void {
  const { tr } = ctx
  panel.append(
    note(
      tr(
        '프로젝트 파일은 설계(.dsn), 라이브러리, 시뮬레이션 프로파일과 출력 파일의 목록입니다. 회로도 자체는 .dsn 파일에 있으니 그 파일을 열어 보세요.',
        'A project file lists the design (.dsn), libraries, simulation profiles and outputs. The schematic itself is in the .dsn file; open that file to see it.'
      )
    ),
    kvTable([
      [tr('프로젝트 이름', 'Project name'), p.name || tr('(이름 없음)', '(unnamed)')],
      [tr('프로젝트 종류', 'Project type'), p.type],
      [tr('프로젝트 형식 버전', 'Project format version'), p.version],
      [tr('파일 수', 'Files'), p.fileCount],
      [tr('설계 파일', 'Design files'), allFiles(p.root).filter((f) => f.type === 'Schematic Design').map((f) => f.path).join(', ')]
    ]),
    heading(tr('프로젝트 구성', 'Project tree'))
  )
  const el = h('div', 'fp-prop-tree')
  const draw = (f: ProjectFolder, into: HTMLElement, depth: number) => {
    for (const sub of f.folders) {
      const d = h('details')
      d.open = depth < 2
      const n = countFiles(sub)
      const label = FOLDER_NAMES[sub.name] ? tr(...FOLDER_NAMES[sub.name]) : sub.name
      d.append(h('summary', undefined, `📁 ${label}${n ? `  (${n})` : ''}`))
      draw(sub, d, depth + 1)
      into.append(d)
    }
    for (const file of f.files) {
      const row = h('div', 'leaf')
      const nameEl = h('span', 'name', file.path || file.displayName || '')
      nameEl.title = file.path
      const extra = [fileTypeLabel(file.type, tr), file.displayName && file.displayName !== file.path ? file.displayName : ''].filter(Boolean).join(' · ')
      row.append(nameEl, h('span', 'size', extra))
      into.append(row)
    }
  }
  draw(p.root, el, 0)
  if (!p.fileCount && !p.root.folders.length) el.append(h('div', undefined, tr('(비어 있음)', '(empty)')))
  panel.append(el)
}

function allFiles(f: ProjectFolder): ProjectFolder['files'] {
  return [...f.files, ...f.folders.flatMap(allFiles)]
}

function countFiles(f: ProjectFolder): number {
  return allFiles(f).length
}

function collectSettings(f: ProjectFolder, path: string[] = []): { folder: string; rows: [string, string][] }[] {
  const out: { folder: string; rows: [string, string][] }[] = []
  if (f.settings.length) out.push({ folder: path.join(' / '), rows: f.settings })
  for (const s of f.folders) out.push(...collectSettings(s, [...path, s.name]))
  return out
}

function settingsTab(panel: HTMLElement, ctx: PreviewContext, p: Project, settings: { folder: string; rows: [string, string][] }[]): void {
  const { tr } = ctx
  panel.append(note(tr('Capture가 프로젝트에 저장한 설정(주석 달기, 넷리스트, Allegro 연동 등)입니다.', 'Settings Capture keeps in the project (annotation, netlist, Allegro hand-off and so on).')))
  if (p.properties.length) panel.append(heading(tr('프로젝트', 'Project')), kvTable(p.properties.map(([k, v]) => [k, v || '—'])))
  for (const s of settings) {
    panel.append(collapsible(`${s.folder || tr('프로젝트', 'Project')} (${s.rows.length})`, kvTable(s.rows.map(([k, v]) => [k, v || '—'])), settings.length === 1))
  }
}

function sessionTab(panel: HTMLElement, ctx: PreviewContext, p: Project): void {
  const { tr } = ctx
  const pages = p.openDocs.filter((d) => d.schematic)
  if (pages.length) {
    panel.append(heading(tr('마지막 저장 때 열려 있던 회로도 페이지', 'Schematic pages open when last saved')))
    panel.append(list(pages.map((d) => [`${d.schematic}${d.page ? ` / ${d.page}` : ''}`, d.path ? baseName(d.path) : ''] as [string, string])))
  }
  if (p.recentParts.length) {
    panel.append(heading(tr(`최근 배치한 부품 (${p.recentParts.length})`, `Recently placed parts (${p.recentParts.length})`)))
    panel.append(list(p.recentParts.map((r) => [r.name, r.library ?? ''] as [string, string])))
  }
}

// ================================================================================= .dsn / .olb

function renderCapture(ctx: PreviewContext): void {
  const { tr, bytes, fileType } = ctx
  if (!isCfb(bytes)) {
    if (fileType === 'dsn') {
      const head = decodeText(bytes.subarray(0, 4096)).text.trimStart()
      if (/^\(\s*pcb\b/i.test(head) || /^\(\s*(session|PCB)\b/.test(head)) {
        throw new PreviewError(
          'format',
          tr(
            '이 .dsn 파일은 OrCAD Capture 설계가 아니라 Specctra DSN(자동 배선기용 보드 설명, 텍스트)으로 보입니다. Specctra 파일은 이 미리보기가 지원하지 않습니다.',
            'This .dsn file looks like a Specctra DSN (a text board description for autorouters), not an OrCAD Capture design. Specctra files are not supported by this preview.'
          )
        )
      }
      throw new PreviewError(
        'format',
        tr(
          'OrCAD Capture 설계(.dsn)가 아닙니다. Capture 설계는 OLE 복합 파일인데 이 파일은 그렇지 않습니다. 텍스트라면 Specctra DSN일 수 있습니다.',
          'This is not an OrCAD Capture design (.dsn): Capture designs are OLE compound files and this one is not. If it is text, it may be a Specctra DSN.'
        )
      )
    }
    throw new PreviewError('format', tr('OrCAD Capture 라이브러리(.olb)가 아닙니다. Capture 라이브러리는 OLE 복합 파일입니다.', 'This is not an OrCAD Capture library (.olb): Capture libraries are OLE compound files.'))
  }
  let cap: CaptureFile
  try {
    cap = readCapture(bytes)
  } catch (e) {
    if (e instanceof CaptureError && e.code === 'not-orcad') {
      throw new PreviewError('format', tr('OLE 복합 파일이지만 OrCAD Capture 데이터(Library, Views, Packages 등)가 없습니다.', 'This is an OLE compound file, but it has no OrCAD Capture data (Library, Views, Packages, ...).'))
    }
    throw new PreviewError('damaged', tr(`OrCAD 파일을 읽을 수 없습니다. 손상되었을 수 있습니다 (${(e as Error).message}).`, `Cannot read this OrCAD file. It may be damaged (${(e as Error).message}).`))
  }
  const design = cap.kind === 'design'
  const pageCount = cap.schematics.reduce((n, s) => n + s.pages.length, 0)
  const packageNames = dirNames(cap, 'Packages Directory', cap.packages.map((p) => p.name))
  const symbolCount = dirNames(cap, 'Symbols Directory', cap.symbols.map((s) => s.name)).length
  ctx.toolbar.info(
    [
      design ? tr('OrCAD Capture 설계', 'OrCAD Capture design') : tr('OrCAD Capture 라이브러리', 'OrCAD Capture library'),
      design
        ? tr(`회로도 ${cap.schematics.length}개, 페이지 ${pageCount}장`, `${plural(cap.schematics.length, 'schematic')}, ${plural(pageCount, 'page')}`)
        : packageNames.length || !symbolCount
          ? tr(`패키지 ${packageNames.length}개`, `${packageNames.length} packages`)
          : tr(`심볼 ${symbolCount}개`, `${symbolCount} symbols`),
      formatBytes(bytes.byteLength)
    ].join(' · ')
  )
  const tabs: Tab[] = [{ id: 'overview', label: tr('개요', 'Overview'), build: (panel) => captureOverview(panel, ctx, cap) }]
  if (pageCount) tabs.push({ id: 'pages', label: tr(`회로도 (${pageCount})`, `Schematics (${pageCount})`), build: (panel) => pagesTab(panel, ctx, cap) })
  if (cap.packages.length) tabs.push({ id: 'packages', label: tr(`패키지 (${cap.packages.length})`, `Packages (${cap.packages.length})`), build: (panel) => packagesTab(panel, ctx, cap.packages) })
  const symbols = dirItems(cap, 'Symbols Directory')
  if (symbols.length || cap.symbols.length) tabs.push({ id: 'symbols', label: tr(`심볼 (${symbols.length || cap.symbols.length})`, `Symbols (${symbols.length || cap.symbols.length})`), build: (panel) => symbolsTab(panel, ctx, cap) })
  if (design && (cap.cache.parts.length || cap.cache.libraries.length)) tabs.push({ id: 'cache', label: tr('사용한 라이브러리 부품', 'Library parts used'), build: (panel) => cacheTab(panel, ctx, cap) })
  if (cap.header?.strings.length || cap.header?.aliases.length) tabs.push({ id: 'strings', label: tr('문자열 표', 'String table'), build: (panel) => stringsTab(panel, ctx, cap) })
  tabs.push({ id: 'structure', label: tr('파일 구조', 'File structure'), build: (panel) => structureTab(panel, ctx, cap) })
  createPage(ctx, tabs, design && pageCount ? 'pages' : cap.packages.length ? 'packages' : 'overview')
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

function dirItems(cap: CaptureFile, name: string) {
  return cap.directories.find((d) => d.name === name)?.items ?? []
}

function dirNames(cap: CaptureFile, name: string, fallback: string[]): string[] {
  const items = dirItems(cap, name)
  return items.length ? items.map((i) => i.name) : fallback
}

function captureNote(tr: Tr, design: boolean): HTMLElement {
  return note(
    design
      ? tr(
          '회로도 그림(선, 심볼, 배치)은 OrCAD 고유의 바이너리 형식이라 그리지 않습니다. 여기서는 파일 구조에서 확실히 읽을 수 있는 회로도·페이지 목록, 페이지에 놓인 부품(참조 번호와 부품 이름), 패키지와 라이브러리 정보, 그리고 각 부분에 저장된 텍스트를 보여 줍니다.',
          'The schematic drawings (wires, symbols, placement) are in OrCAD’s own binary format and are not drawn. This page shows what the file structure gives reliably: schematics and pages, the parts placed on each page (reference and part name), packages and library information, and the text stored in each part of the file.'
        )
      : tr(
          '심볼 그림은 OrCAD 고유의 바이너리 형식이라 그리지 않습니다. 여기서는 패키지·파트·셀·심볼 목록, 패키지의 참조 접두어·PCB 풋프린트·핀 번호, 그리고 각 부분에 저장된 텍스트를 보여 줍니다.',
          'Symbol graphics are in OrCAD’s own binary format and are not drawn. This page lists the packages, parts, cells and symbols, each package’s reference prefix, PCB footprint and pin numbers, and the text stored in each part of the file.'
        )
  )
}

function captureOverview(panel: HTMLElement, ctx: PreviewContext, cap: CaptureFile): void {
  const { tr } = ctx
  const hd = cap.header
  const design = cap.kind === 'design'
  const versions = [...new Set(cap.directories.flatMap((d) => d.items.map((i) => i.version)))].filter((v) => v > 0).sort((a, b) => a - b)
  panel.append(captureNote(tr, design))
  if (cap.truncated) panel.append(note(tr('파일 길이가 OLE 복합 파일의 섹터 크기에 맞지 않습니다. 잘린 파일이라 일부 내용이 빠졌을 수 있습니다.', 'The file length does not fit the compound file’s sector size. It looks truncated, so some content may be missing.'), 'warn'))
  panel.append(
    kvTable([
      [tr('종류', 'Kind'), design ? tr('Capture 설계 (.dsn)', 'Capture design (.dsn)') : cap.kind === 'library' ? tr('Capture 라이브러리 (.olb)', 'Capture library (.olb)') : tr('알 수 없음', 'Unknown')],
      [tr('머리글', 'Header'), hd?.intro],
      [tr('데이터베이스 버전', 'Database version'), hd?.version],
      [tr('항목 형식 번호', 'Item format numbers'), versions.length ? versions.join(', ') : undefined],
      [tr('만든 날짜', 'Created'), formatDate(hd?.created)],
      [tr('수정한 날짜', 'Modified'), formatDate(hd?.modified)],
      [tr('최상위 회로도', 'Root schematic'), hd?.rootSchematic],
      [tr('회로도', 'Schematics'), design ? cap.schematics.length : undefined],
      [tr('페이지', 'Pages'), design ? cap.schematics.reduce((n, s) => n + s.pages.length, 0) : undefined],
      [tr('패키지', 'Packages'), dirNames(cap, 'Packages Directory', cap.packages.map((p) => p.name)).length],
      [tr('파트', 'Parts'), dirNames(cap, 'Parts Directory', cap.parts).length],
      [tr('셀', 'Cells'), dirNames(cap, 'Cells Directory', cap.cells).length],
      [tr('심볼', 'Symbols'), dirNames(cap, 'Symbols Directory', cap.symbols.map((s) => s.name)).length],
      [tr('부품 별칭', 'Part aliases'), hd?.aliases.length || undefined],
      [tr('스트림 수', 'Streams'), cap.streams.length]
    ])
  )
  if (hd && !hd.complete) panel.append(note(tr('Library 스트림은 앞부분(머리글)만 읽었습니다. 이 버전의 나머지 배치를 알지 못합니다.', 'Only the start (header) of the Library stream was read; the rest has a layout this preview does not know.'), 'warn'))
  if (design && cap.schematics.length) {
    panel.append(heading(tr('회로도와 페이지', 'Schematics and pages')))
    panel.append(list(cap.schematics.map((s) => [s.name + (s.name === hd?.rootSchematic ? tr(' (최상위)', ' (root)') : ''), s.pages.map((p) => p.name).join(', ')] as [string, string])))
  }
  if (hd?.partFields.some(Boolean)) {
    panel.append(collapsible(tr('Part Field 1–8 속성 매핑', 'Part Field 1–8 property mapping'), kvTable(hd.partFields.map((f, i) => [`Part Field ${i + 1}`, f || '—']))))
  }
}

function pagesTab(panel: HTMLElement, ctx: PreviewContext, cap: CaptureFile): void {
  const { tr } = ctx
  const root = cap.header?.rootSchematic
  const ordered = [...cap.schematics].sort((a, b) => Number(b.name === root) - Number(a.name === root))
  const pages: { schematic: string; page: Page }[] = ordered.flatMap((s) => s.pages.map((page) => ({ schematic: s.name, page })))
  panel.append(
    note(
      tr(
        '회로도 그림은 그리지 않습니다. 각 페이지에 놓인 부품은 페이지 데이터에서 “<부품>.Normal” 다음에 오는 참조 번호로 찾은 것이고, 전원·그라운드 심볼과 넷 이름은 “페이지의 텍스트”에 있습니다.',
        'Schematic drawings are not drawn. The parts on each page are found in the page data as a “<part>.Normal” entry followed by its reference; power/ground symbols and net names are among “Text on this page”.'
      )
    )
  )
  picker(
    panel,
    ctx,
    pages.map((p) => ({ label: `${p.schematic} / ${p.page.name}`, sub: tr(`부품 ${p.page.parts.length}개`, `${p.page.parts.length} parts`), search: `${p.schematic} ${p.page.name} ${p.page.parts.map((x) => x.reference).join(' ')}` })),
    tr('페이지 검색 (참조 번호도 가능)', 'Search pages (references too)'),
    (i) => pageDetail(ctx, pages[i].schematic, pages[i].page, cap)
  )
}

function pageDetail(ctx: PreviewContext, schematic: string, page: Page, cap: CaptureFile): HTMLElement {
  const { tr } = ctx
  const el = h('div')
  el.append(
    h('h3', undefined, `${schematic} / ${page.name}`),
    kvTable([
      [tr('회로도', 'Schematic'), schematic + (schematic === cap.header?.rootSchematic ? tr(' (최상위)', ' (root)') : '')],
      [tr('페이지', 'Page'), page.name],
      [tr('페이지 크기', 'Page size'), page.pageSize],
      [tr('배치된 부품', 'Placed parts'), page.parts.length],
      [tr('데이터 크기', 'Data size'), formatBytes(page.size)]
    ])
  )
  if (page.parts.length) {
    el.append(heading(tr('배치된 부품', 'Placed parts')))
    const parts = [...page.parts].sort((a, b) => compareRefs(a.reference, b.reference))
    el.append(table([tr('참조', 'Reference'), tr('부품', 'Part')], parts.map((p) => [p.reference, p.part])))
  }
  el.append(collapsible(tr(`페이지의 텍스트 (${page.strings.length})`, `Text on this page (${page.strings.length})`), list(page.strings), !page.parts.length))
  return el
}

function packagesTab(panel: HTMLElement, ctx: PreviewContext, packages: Package[]): void {
  const { tr } = ctx
  picker(
    panel,
    ctx,
    packages.map((p) => ({ label: p.name, sub: [p.refPrefix, p.pcbFootprint].filter(Boolean).join(' · '), search: `${p.name} ${p.pcbFootprint ?? ''}` })),
    tr('패키지 검색', 'Search packages'),
    (i) => packageDetail(ctx, packages[i])
  )
}

function packageDetail(ctx: PreviewContext, p: Package): HTMLElement {
  const { tr } = ctx
  const el = h('div')
  el.append(
    h('h3', undefined, p.name),
    kvTable([
      [tr('참조 접두어', 'Reference prefix'), p.refPrefix],
      [tr('PCB 풋프린트', 'PCB footprint'), p.pcbFootprint],
      [tr('원본 라이브러리', 'Source library'), p.sourceLibrary],
      [tr('디바이스(섹션) 수', 'Devices (sections)'), p.devices],
      [tr('데이터 크기', 'Data size'), formatBytes(p.size)]
    ])
  )
  if (p.devices === undefined) el.append(note(tr('패키지 머리글을 찾지 못해 텍스트만 보여 줍니다.', 'The package record was not found; only its text is shown.'), 'warn'))
  if (p.pins.length) {
    el.append(heading(tr(`핀 번호 (${p.pins.length})`, `Pin numbers (${p.pins.length})`)))
    const pins = h('p', undefined, p.pins.join(', '))
    pins.style.cssText = 'font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;margin:0'
    el.append(pins)
  }
  el.append(collapsible(tr(`저장된 텍스트 (${p.strings.length})`, `Stored text (${p.strings.length})`), list(p.strings)))
  return el
}

function symbolsTab(panel: HTMLElement, ctx: PreviewContext, cap: CaptureFile): void {
  const { tr } = ctx
  const items = dirItems(cap, 'Symbols Directory')
  if (items.length) {
    const groups = new Map<string, string[]>()
    for (const i of items) {
      const k = kindName(i.kind, tr)
      groups.set(k, [...(groups.get(k) ?? []), i.name])
    }
    for (const [k, names] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
      panel.append(heading(`${k} (${names.length})`), list(names.sort((a, b) => a.localeCompare(b))))
    }
  } else {
    panel.append(list(cap.symbols.map((s) => [s.name, formatBytes(s.size)] as [string, string])))
  }
}

function cacheTab(panel: HTMLElement, ctx: PreviewContext, cap: CaptureFile): void {
  const { tr } = ctx
  panel.append(note(tr('설계는 사용한 라이브러리 부품의 사본을 Cache에 보관합니다. 아래는 그 부품 이름과 원본 라이브러리 경로입니다.', 'A design keeps copies of the library parts it uses in its Cache. These are those parts and the libraries they came from.')))
  if (cap.cache.parts.length) panel.append(heading(tr(`부품 (${cap.cache.parts.length})`, `Parts (${cap.cache.parts.length})`)), list(cap.cache.parts))
  if (cap.cache.libraries.length) panel.append(heading(tr(`라이브러리 (${cap.cache.libraries.length})`, `Libraries (${cap.cache.libraries.length})`)), list(cap.cache.libraries))
}

function stringsTab(panel: HTMLElement, ctx: PreviewContext, cap: CaptureFile): void {
  const { tr } = ctx
  const hd = cap.header!
  panel.append(note(tr('속성 이름과 값은 이 문자열 표의 번호로 저장됩니다. 설계나 라이브러리에 쓰인 속성 이름·값을 여기서 볼 수 있습니다.', 'Property names and values are stored as numbers into this string table, so it shows the property names and values used in the file.')))
  if (hd.aliases.length) panel.append(collapsible(tr(`부품 별칭 (${hd.aliases.length})`, `Part aliases (${hd.aliases.length})`), list(hd.aliases.map(([a, p]) => [a, `→ ${p}`] as [string, string]))))
  panel.append(heading(tr(`문자열 (${hd.strings.length})`, `Strings (${hd.strings.length})`)), searchableList(ctx, hd.strings.filter((s) => s.trim()).map((s) => s)))
}

function structureTab(panel: HTMLElement, ctx: PreviewContext, cap: CaptureFile): void {
  const { tr } = ctx
  panel.append(note(tr('OLE 복합 파일 안의 저장소와 스트림입니다.', 'The storages and streams inside the OLE compound file.')))
  panel.append(tree(cap.streams.map((s) => ({ path: s.path, size: s.size })), tr, 1))
  const dirs = cap.directories.filter((d) => d.items.length)
  if (dirs.length) {
    panel.append(heading(tr('목록 스트림 (Directory)', 'Directory streams')))
    for (const d of dirs) {
      panel.append(
        collapsible(
          `${d.name} (${d.items.length})${d.modified ? ` · ${formatDate(d.modified)}` : ''}`,
          table([tr('이름', 'Name'), tr('종류', 'Kind'), tr('형식 번호', 'Format')], d.items.map((i) => [i.name, kindName(i.kind, tr), String(i.version)]))
        )
      )
    }
  }
}

// ======================================================================================= .brd

function renderBoard(ctx: PreviewContext): void {
  const { tr, bytes } = ctx
  if (!isAllegro(bytes)) {
    const head = decodeText(bytes.subarray(0, 4096)).text.trimStart()
    if (/^<\?xml/.test(head) && /<eagle\b/i.test(head)) {
      throw new PreviewError('format', tr('이 .brd 파일은 Allegro 보드가 아니라 Autodesk EAGLE 보드(XML)입니다. EAGLE 보드는 이 미리보기가 지원하지 않습니다.', 'This .brd file is an Autodesk EAGLE board (XML), not an Allegro board. EAGLE boards are not supported by this preview.'))
    }
    if (/^PCBNEW-BOARD/.test(head)) {
      throw new PreviewError('format', tr('이 .brd 파일은 Allegro 보드가 아니라 옛 KiCad 보드(PCBNEW-BOARD)입니다.', 'This .brd file is a legacy KiCad board (PCBNEW-BOARD), not an Allegro board.'))
    }
    if (!looksBinary(bytes)) {
      throw new PreviewError('format', tr('이 .brd 파일은 텍스트 파일이라 Cadence Allegro / OrCAD PCB 보드가 아닙니다 (다른 프로그램의 보드 형식일 수 있습니다).', 'This .brd file is a text file, so it is not a Cadence Allegro / OrCAD PCB board (it may be another program’s board format).'))
    }
    throw new PreviewError('format', tr('Cadence Allegro / OrCAD PCB 보드 머리글을 찾지 못했습니다. 다른 프로그램의 .brd이거나 손상된 파일입니다.', 'No Cadence Allegro / OrCAD PCB board header was found. This is another program’s .brd or a damaged file.'))
  }
  let board: Board
  try {
    board = readBoard(bytes)
  } catch (e) {
    if (e instanceof AllegroError && e.code === 'not-allegro') throw new PreviewError('format', tr('Allegro 보드가 아닙니다.', 'This is not an Allegro board.'))
    throw new PreviewError('damaged', tr(`Allegro 보드를 읽을 수 없습니다. 손상되었을 수 있습니다 (${(e as Error).message}).`, `Cannot read this Allegro board. It may be damaged (${(e as Error).message}).`))
  }
  const hd = board.header
  const named = board.nets.filter(Boolean).length
  ctx.toolbar.info(
    [
      `Allegro ${hd.release}`,
      hd.layout === 'pre16' ? '' : roleName(hd.role, tr),
      hd.layout === 'pre16' || hd.role !== 1 ? '' : tr(`넷 ${named}개, 부품 ${board.placements.length}개`, `${plural(named, 'net')}, ${plural(board.placements.length, 'component')}`),
      hd.role === 2 && board.padstacks.length ? tr(`패드스택 ${board.padstacks.length}개`, plural(board.padstacks.length, 'padstack')) : '',
      formatBytes(bytes.byteLength)
    ]
      .filter(Boolean)
      .join(' · ')
  )
  const tabs: Tab[] = [{ id: 'overview', label: tr('개요', 'Overview'), build: (panel) => boardOverview(panel, ctx, board) }]
  if (board.placements.length) tabs.push({ id: 'placement', label: tr(`부품 배치 (${board.placements.length})`, `Placement (${board.placements.length})`), build: (panel) => placementTab(panel, ctx, board) })
  if (board.nets.length) tabs.push({ id: 'nets', label: tr(`넷 (${named})`, `Nets (${named})`), build: (panel) => netsTab(panel, ctx, board) })
  if (board.footprints.length || board.padstacks.length || board.devices.length) tabs.push({ id: 'library', label: tr('풋프린트·패드스택', 'Footprints & padstacks'), build: (panel) => boardLibraryTab(panel, ctx, board) })
  if (board.strings.size) tabs.push({ id: 'strings', label: tr(`문자열 표 (${board.strings.size})`, `String table (${board.strings.size})`), build: (panel) => boardStringsTab(panel, ctx, board) })
  createPage(ctx, tabs, board.placements.length ? 'placement' : 'overview')
}

/** The header's program stamps (`all`/`bat`/`dbd`/`uni`, then a version and a date), as a list. */
function stamps(text: string): string {
  return text
    .replace(/\.+/g, ' ')
    .split(/(?=(?:all|bat|dbd|uni)(?:v\d|\d))/)
    .map((t) => t.trim())
    .filter(Boolean)
    .join(' · ')
}

function boardOverview(panel: HTMLElement, ctx: PreviewContext, board: Board): void {
  const { tr } = ctx
  const hd = board.header
  if (hd.layout === 'pre16') {
    panel.append(
      note(
        tr(
          `Allegro 16 이전 세대(${hd.release})의 데이터베이스입니다. 이 형식은 구조가 알려져 있지 않아 머리글만 보여 줍니다. Allegro 16 이후 버전에서 열어 저장하면 내용을 볼 수 있습니다.`,
          `This is an Allegro database from before release 16 (${hd.release}). Its layout is not known, so only the header is shown. Opening and saving it in Allegro 16 or later makes its content readable here.`
        ),
        'warn'
      ),
      kvTable([
        [tr('파일 식별값', 'File magic'), `0x${hd.magic.toString(16).padStart(8, '0')}`],
        [tr('버전 표기', 'Version text'), hd.versionText]
      ])
    )
    return
  }
  panel.append(
    note(
      tr(
        '보드 그래픽(외곽선, 배선, 패드, 동박 영역)은 Cadence 고유의 바이너리 형식이라 그리지 않습니다. 여기서는 머리글, 문자열 표, 그리고 확실히 따라갈 수 있는 목록(넷, 패드스택, 풋프린트와 배치된 부품의 위치·회전·면)을 보여 줍니다.',
        'Board graphics (outline, tracks, pads, copper shapes) are in Cadence’s own binary format and are not drawn. This page shows the header, the string table, and the lists that can be followed reliably: nets, padstacks, footprints, and the position, rotation and side of each placed component.'
      )
    )
  )
  if (hd.guessed) panel.append(note(tr(`이 파일의 형식 식별값(0x${hd.magic.toString(16)})은 알려진 값이 아니어서 가장 가까운 세대의 배치로 읽었습니다. 일부 값이 틀릴 수 있습니다.`, `This file’s format magic (0x${hd.magic.toString(16)}) is not a known value, so it was read with the closest generation’s layout. Some values may be wrong.`), 'warn'))
  if (board.truncated) panel.append(note(tr('파일이 머리글에 적힌 길이보다 짧습니다. 잘렸거나 다운로드가 끝나지 않은 파일일 수 있어, 일부 목록이 빠질 수 있습니다.', 'The file is shorter than its header says. It may be truncated or incompletely downloaded, so some lists may be incomplete.'), 'warn'))
  if (!board.stringsComplete) panel.append(note(tr('문자열 표가 머리글의 개수보다 일찍 끝났습니다. 파일이 잘렸거나 손상되었을 수 있습니다.', 'The string table ends before the count in the header. The file may be truncated or damaged.'), 'warn'))
  if (board.listsBroken.length) panel.append(note(tr(`일부 목록(${board.listsBroken.join(', ')})을 끝까지 따라가지 못해 개수가 실제보다 적을 수 있습니다.`, `Some lists (${board.listsBroken.join(', ')}) could not be followed to the end, so their counts may be short.`), 'warn'))
  const unit = unitName(hd.units)
  const ext = extents(board.placements)
  const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(3)).replace(/\.?0+$/, '')
  panel.append(
    kvTable([
      [tr('파일 종류', 'File kind'), roleName(hd.role, tr)],
      [tr('형식 세대', 'Format generation'), `Allegro ${hd.release} (0x${hd.magic.toString(16).padStart(8, '0')})`],
      [tr('저장 기록', 'Save stamps'), stamps(hd.versionText)],
      [tr('설계 단위', 'Design units'), unit || `#${hd.units}`],
      [tr('정밀도', 'Accuracy'), hd.divisor > 0 ? `1/${hd.divisor} ${unit} (${Math.round(Math.log10(hd.divisor))} ${tr('자리', 'decimal places')})` : undefined],
      [tr('객체 수', 'Objects'), hd.objectCount.toLocaleString()],
      [tr('문자열 수', 'Strings'), hd.stringCount.toLocaleString()],
      [tr('넷', 'Nets'), unnamedNets(board) ? tr(`${board.nets.length - unnamedNets(board)}개 (이름 없는 넷 ${unnamedNets(board)}개 별도)`, `${board.nets.length - unnamedNets(board)} (plus ${unnamedNets(board)} unnamed)`) : board.nets.length],
      [tr('배치된 부품', 'Placed components'), board.placements.length],
      [tr('풋프린트 정의', 'Footprint definitions'), board.footprints.length],
      [tr('패드스택', 'Padstacks'), board.padstacks.length],
      [tr('디바이스 종류', 'Device types'), board.devices.length],
      [tr('부품 배치 범위', 'Component placement extents'), ext ? `X ${fmt(ext.minX)} … ${fmt(ext.maxX)}, Y ${fmt(ext.minY)} … ${fmt(ext.maxY)} ${unit} (${fmt(ext.maxX - ext.minX)} × ${fmt(ext.maxY - ext.minY)})` : undefined]
    ])
  )
  if (ext) panel.append(note(tr('부품 배치 범위는 부품 원점들의 범위이며 보드 외곽선 크기가 아닙니다.', 'The placement extents span the component origins; they are not the board outline.')))
}

function extents(ps: Placement[]): { minX: number; maxX: number; minY: number; maxY: number } | null {
  if (!ps.length) return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const p of ps) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minY = Math.min(minY, p.y)
    maxY = Math.max(maxY, p.y)
  }
  return Number.isFinite(minX) ? { minX, maxX, minY, maxY } : null
}

const SVG_NS = 'http://www.w3.org/2000/svg'

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}

function placementTab(panel: HTMLElement, ctx: PreviewContext, board: Board): void {
  const { tr } = ctx
  const unit = unitName(board.header.units)
  const ps = board.placements
  panel.append(
    note(
      tr(
        '각 점은 배치된 부품의 원점입니다 (파랑: 윗면, 주황: 아랫면). 보드 외곽선과 배선은 그리지 않습니다. 점 위에 마우스를 올리면 부품 정보가 보입니다.',
        'Each dot is a placed component’s origin (blue: top, orange: bottom). The board outline and tracks are not drawn. Hover a dot for the component.'
      )
    )
  )
  // components without a reference (logos, fiducials, drawing blocks) may sit far off the board:
  // the map spans the referenced ones when there are any
  const drawn = ps.some((p) => p.reference) ? ps.filter((p) => p.reference) : ps
  const ext = extents(drawn)
  if (drawn.length < ps.length) {
    panel.append(note(tr(`참조 번호가 없는 항목 ${ps.length - drawn.length}개(로고, 기준 마크, 도면 블록 등)는 지도에 그리지 않고 아래 목록에만 넣었습니다.`, `${ps.length - drawn.length} items without a reference (logos, fiducials, drawing blocks and so on) are listed below but not drawn on the map.`)))
  }
  if (ext) {
    const w = Math.max(ext.maxX - ext.minX, 1e-6)
    const hgt = Math.max(ext.maxY - ext.minY, 1e-6)
    const pad = Math.max(w, hgt) * 0.05
    const vb = [ext.minX - pad, -(ext.maxY + pad), w + 2 * pad, hgt + 2 * pad]
    const svg = svgEl('svg', { viewBox: vb.join(' '), role: 'img' })
    svg.setAttribute('aria-label', tr('부품 배치도', 'Component placement map'))
    svg.style.cssText = 'display:block;width:100%;max-height:calc(100vh - 220px);min-height:240px;background:var(--orca-muted,#f4f4f5);border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px)'
    const size = Math.max(w, hgt)
    const r = size / Math.max(250, Math.sqrt(drawn.length) * 12)
    const font = r * 1.8
    const showLabels = drawn.length <= 3000
    for (const p of drawn) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
      const g = svgEl('g', {})
      const c = svgEl('circle', { cx: p.x, cy: -p.y, r, fill: p.bottom ? '#d97706' : '#2563eb', 'fill-opacity': 0.85 })
      const t = svgEl('title', {})
      t.textContent = `${p.reference || '?'} · ${p.footprint} · (${p.x}, ${p.y}) ${unit} · ${p.rotation}° · ${p.bottom ? tr('아랫면', 'bottom') : tr('윗면', 'top')}`
      g.append(t, c)
      if (showLabels && p.reference) {
        const label = svgEl('text', { x: p.x + r * 1.2, y: -p.y - r * 0.4, 'font-size': font, fill: 'currentColor', 'fill-opacity': 0.75 })
        label.style.fontFamily = 'ui-sans-serif,system-ui,sans-serif'
        label.textContent = p.reference
        g.append(label)
      }
      svg.append(g)
    }
    panel.append(svg)
  }
  panel.append(heading(tr('부품 목록', 'Components')))
  const rows = [...ps].sort((a, b) => compareRefs(a.reference || '~', b.reference || '~'))
  const num = (v: number) => String(Math.round(v * 1e4) / 1e4)
  panel.append(
    table(
      [tr('참조', 'Reference'), tr('풋프린트', 'Footprint'), `X (${unit})`, `Y (${unit})`, tr('회전', 'Rotation'), tr('면', 'Side')],
      rows.slice(0, 5000).map((p) => [p.reference || '—', p.footprint, num(p.x), num(p.y), `${num(p.rotation)}°`, p.bottom ? tr('아랫면', 'Bottom') : tr('윗면', 'Top')])
    )
  )
  if (rows.length > 5000) panel.append(h('p', undefined, `… +${rows.length - 5000}`))
}

function unnamedNets(board: Board): number {
  return board.nets.filter((n) => !n).length
}

function netsTab(panel: HTMLElement, ctx: PreviewContext, board: Board): void {
  const { tr } = ctx
  const unnamed = unnamedNets(board)
  if (unnamed) {
    panel.append(
      note(
        tr(
          `이름 없는 넷 ${unnamed}개는 목록에서 뺐습니다. Allegro가 이름을 붙이지 않은 넷(연결되지 않은 핀 등)으로, Allegro의 넷 보고서에도 나오지 않습니다.`,
          `${unnamed} unnamed nets are left out of the list. These are nets Allegro keeps without a name (for unconnected pins, for example); Allegro’s own net reports leave them out too.`
        )
      )
    )
  }
  const names = board.nets.filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  panel.append(searchableList(ctx, names))
}

function boardLibraryTab(panel: HTMLElement, ctx: PreviewContext, board: Board): void {
  const { tr } = ctx
  if (board.footprints.length) {
    panel.append(heading(tr(`풋프린트 (${board.footprints.length})`, `Footprints (${board.footprints.length})`)))
    panel.append(list([...board.footprints].sort((a, b) => a.name.localeCompare(b.name)).map((f) => [f.name, tr(`배치 ${f.count}개`, `${f.count} placed`)] as [string, string])))
  }
  if (board.padstacks.length) {
    panel.append(heading(tr(`패드스택 (${board.padstacks.length})`, `Padstacks (${board.padstacks.length})`)))
    panel.append(list([...board.padstacks].sort((a, b) => a.localeCompare(b))))
  }
  if (board.devices.length) {
    panel.append(heading(tr(`디바이스 종류 (${board.devices.length})`, `Device types (${board.devices.length})`)))
    panel.append(list([...board.devices].sort((a, b) => a.localeCompare(b))))
  }
}

function boardStringsTab(panel: HTMLElement, ctx: PreviewContext, board: Board): void {
  const { tr } = ctx
  const other = otherStrings(board)
  panel.append(
    note(
      tr(
        '보드의 이름과 텍스트는 이 문자열 표에 모여 있습니다. 넷·풋프린트·패드스택·참조 번호로 쓰인 것은 각 탭에 있고, 여기에는 그 밖의 문자열(층 이름, 속성 값, 텍스트, 파일 경로 등)을 보여 줍니다.',
        'A board keeps its names and text in this string table. Those used as nets, footprints, padstacks and references are in their own tabs; the rest (layer names, property values, text, file paths and so on) is listed here.'
      )
    ),
    heading(tr(`그 밖의 문자열 (${other.length})`, `Other strings (${other.length})`)),
    searchableList(ctx, other),
    collapsible(tr(`문자열 표 전체 (${board.strings.size})`, `Whole string table (${board.strings.size})`), searchableList(ctx, [...board.strings.values()]))
  )
}

// ==================================================================================== widgets

/** A side list with a search box and a detail pane (built on demand). */
function picker(panel: HTMLElement, ctx: PreviewContext, items: { label: string; sub?: string; search: string }[], placeholder: string, detail: (i: number) => HTMLElement): void {
  const { tr } = ctx
  const split = h('div', 'fp-prop-split')
  const side = h('div', 'side')
  const pane = h('div')
  split.append(side, pane)
  panel.append(split)
  const search = h('input', 'fp-prop-search')
  search.type = 'search'
  search.placeholder = placeholder
  search.setAttribute('aria-label', placeholder)
  const listEl = h('div')
  side.append(search, listEl)
  let current: HTMLButtonElement | null = null
  const show = (i: number, btn: HTMLButtonElement) => {
    current?.removeAttribute('aria-current')
    btn.setAttribute('aria-current', 'true')
    current = btn
    try {
      pane.replaceChildren(detail(i))
    } catch (e) {
      pane.replaceChildren(note(tr(`이 항목을 읽지 못했습니다: ${(e as Error).message}`, `This item could not be read: ${(e as Error).message}`), 'warn'))
    }
  }
  const lowered = items.map((it) => it.search.toLowerCase())
  const draw = () => {
    const q = search.value.trim().toLowerCase()
    listEl.replaceChildren()
    let shown = 0
    let more = 0
    for (let i = 0; i < items.length; i++) {
      if (q && !lowered[i].includes(q)) continue
      if (shown >= 1000) {
        more++
        continue
      }
      shown++
      const b = h('button', 'fp-prop-pick')
      b.type = 'button'
      b.append(document.createTextNode(items[i].label))
      if (items[i].sub) b.append(h('small', undefined, items[i].sub))
      b.addEventListener('click', () => show(i, b))
      listEl.append(b)
    }
    if (more) listEl.append(h('div', 'fp-prop-pick', `… +${more}`))
    if (!shown) listEl.append(h('div', 'fp-prop-pick', tr('일치하는 항목 없음', 'No matches')))
  }
  search.addEventListener('input', draw)
  draw()
  const first = listEl.querySelector('button')
  if (first) show(0, first as HTMLButtonElement)
}

/** A list with a filter box; draws at most 2000 rows. */
function searchableList(ctx: PreviewContext, items: string[]): HTMLElement {
  const { tr } = ctx
  const wrap = h('div')
  const search = h('input', 'fp-prop-search')
  search.type = 'search'
  search.placeholder = tr('검색', 'Search')
  search.setAttribute('aria-label', search.placeholder)
  search.style.cssText = 'position:static;border:1px solid var(--orca-border,#ddd);border-radius:var(--orca-radius,6px);margin:4px 0 6px;max-width:360px'
  const host = h('div')
  const draw = () => {
    const q = search.value.trim().toLowerCase()
    host.replaceChildren(list(q ? items.filter((s) => s.toLowerCase().includes(q)) : items, 2000))
  }
  search.addEventListener('input', draw)
  draw()
  if (items.length > 12) wrap.append(search)
  wrap.append(host)
  return wrap
}

function table(headers: string[], rows: string[][]): HTMLElement {
  const t = h('table', 'fp-prop-kv')
  t.style.tableLayout = 'auto'
  const thead = h('thead')
  const hr = h('tr')
  for (const x of headers) {
    const th = h('th', undefined, x)
    th.scope = 'col'
    th.style.width = 'auto'
    hr.append(th)
  }
  thead.append(hr)
  const tb = h('tbody')
  for (const r of rows) {
    const tr = h('tr')
    for (const c of r) tr.append(h('td', undefined, c))
    tb.append(tr)
  }
  t.append(thead, tb)
  return t
}
