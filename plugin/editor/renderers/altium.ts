/** Altium Designer Preview: schematics (.SchDoc, .SchDot), schematic libraries (.SchLib), integrated
 *  libraries (.IntLib), boards and footprint libraries (.PcbDoc, .PcbLib, .PcbDot), projects (.PrjPcb,
 *  .LibPkg), output jobs (.OutJob), project structure caches and harness definitions. All read-only, with
 *  readers written for this plugin from public format descriptions (altium/*.ts). */
import { companionControls, companionFiles, findCompanion } from '../core/companions.ts'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext, type ThemeName } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { isCfb, readCfb } from './legacy/cfb.ts'
import { createView, type View } from './kicad/view.ts'
import { adoptPropStyles, createPage, embed, heading, kvTable, list, note as pageNote, type Tab } from './prop/view.ts'
import { componentParams, readIntLib, type IntLibrary } from './altium/intlib.ts'
import { layerInfo, readPcb, type Component, type Footprint, type PcbModel, type Prims } from './altium/pcb.ts'
import { drawOrder, drawPcb, fmtMil, layerColor, pcbCss, pcbPalette, pcbSvg, type PcbDrawing, type PcbHit } from './altium/pcbdraw.ts'
import { get, parseHarness, parseProject, parseStructure, textKind, type Project } from './altium/project.ts'
import { AltiumError } from './altium/records.ts'
import { bom, buildNets, drawSheet, electricalName, natural, readSchematic, sheetSymbols, type HitItem, type SchComponent, type SchModel, type SchNet, type SheetDrawing } from './altium/sch.ts'
import { drawSymbol, readSchLib, type LibSymbol } from './altium/schlib.ts'
import { Box, darken, identity } from './altium/svg.ts'
import { boxPath, createDrawer, CSS, kv, note, pick, selectionOutline, table, toHit, type Drawer } from './altium/ui.ts'

type Tr = PreviewContext['tr']

const paintFor = (t: ThemeName) => (t === 'dark' ? darken : identity)
const stageBg = (t: ThemeName) => (t === 'dark' ? '#1b1d21' : '#e4e4e0')
const selColor = (t: ThemeName) => (t === 'dark' ? '#ffd60a' : '#0a84ff')

function fail(tr: Tr, e: unknown, what: string): never {
  if (e instanceof PreviewError) throw e
  if (e instanceof AltiumError) {
    const msg =
      e.code === 'not-altium'
        ? tr(`Altium ${what} 파일이 아닙니다 (${e.message}).`, `This is not an Altium ${what} file (${e.message}).`)
        : e.code === 'empty'
          ? tr(`파일에 표시할 내용이 없습니다 (${e.message}).`, `The file has nothing to show (${e.message}).`)
          : e.code === 'unsupported'
            ? tr(`지원하지 않는 Altium 파일 변형입니다 (${e.message}).`, `This Altium file variant is not supported (${e.message}).`)
            : tr(`Altium ${what} 파일이 손상되었거나 잘렸습니다 (${e.message}).`, `The Altium ${what} file is damaged or truncated (${e.message}).`)
    throw new PreviewError(`altium-${e.code}`, msg)
  }
  throw new PreviewError('altium-damaged', tr(`Altium ${what} 파일을 읽을 수 없습니다 (${(e as Error)?.message ?? e}).`, `Cannot read this Altium ${what} file (${(e as Error)?.message ?? e}).`))
}

type Kind = 'sch' | 'schlib' | 'pcb' | 'intlib' | 'text'

/** The kind of an Altium file from its content (the suffix only breaks ties). */
export function detectKind(bytes: Uint8Array, fileType: string): Kind {
  if (!isCfb(bytes)) return 'text'
  let names: string[] = []
  let head = ''
  try {
    const c = readCfb(bytes)
    names = c.rootNames()
    const fh = c.stream('FileHeader')
    if (fh) for (let i = 0; i < Math.min(fh.length, 300); i++) head += fh[i] >= 32 && fh[i] < 127 ? String.fromCharCode(fh[i]) : ' '
    if (!fh && names.some((n) => /^(SchLib|PCBLib)$/i.test(n))) return 'intlib'
    if (names.some((n) => /^(Board6|Tracks6|Library)$/i.test(n))) return 'pcb'
  } catch {
    // damaged: let the suffix decide, the reader reports the error
  }
  if (/Schematic Library/i.test(head)) return 'schlib'
  if (/Schematic/i.test(head)) return 'sch'
  if (/PCB\s*\d/i.test(head)) return 'pcb'
  if (fileType === 'intlib') return 'intlib'
  if (fileType === 'schlib') return 'schlib'
  if (fileType === 'pcbdoc' || fileType === 'pcblib' || fileType === 'pcbdot') return 'pcb'
  return 'sch'
}

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { bytes, tr, fileType } = ctx
  const kind = detectKind(bytes, fileType)
  await new Promise((r) => setTimeout(r, 0))
  if (ctx.signal.aborted) return
  if (kind === 'sch') {
    let model: SchModel
    try {
      model = readSchematic(bytes)
    } catch (e) {
      fail(tr, e, tr('회로도', 'schematic'))
    }
    if (model.library) return libraryView(ctx, schLibOrFail(ctx), null)
    return schematicView(ctx, model)
  }
  if (kind === 'schlib') return libraryView(ctx, schLibOrFail(ctx), null)
  if (kind === 'intlib') {
    let lib: IntLibrary
    try {
      lib = readIntLib(bytes)
    } catch (e) {
      fail(tr, e, tr('통합 라이브러리', 'integrated library'))
    }
    return libraryView(ctx, lib.symbols, lib)
  }
  if (kind === 'pcb') {
    let model: PcbModel
    try {
      model = readPcb(bytes)
    } catch (e) {
      fail(tr, e, 'PCB')
    }
    if (model.library) return footprintLibraryView(ctx, model.footprints, tr('PCB 라이브러리', 'PCB library'))
    return boardView(ctx, model)
  }
  // text
  const text = decodeAltiumText(bytes)
  const tk = textKind(text)
  if (tk === 'schematic' || (!tk && /^(schdoc|schdot)$/.test(fileType))) {
    let model: SchModel
    try {
      model = readSchematic(bytes)
    } catch (e) {
      fail(tr, e, tr('회로도', 'schematic'))
    }
    if (model.library) return libraryView(ctx, schLibOrFail(ctx), null)
    return schematicView(ctx, model)
  }
  if (tk === 'pcb' || /^(pcbdoc|pcblib|pcbdot)$/.test(fileType))
    throw new PreviewError(
      'altium-ascii-pcb',
      tr(
        'ASCII 형식으로 저장된 Altium PCB는 아직 그리지 못합니다. Altium에서 바이너리(.PcbDoc 기본 형식)로 저장하면 열 수 있습니다.',
        'Altium PCB files saved in the ASCII format are not drawn yet. Save the board in the default binary format to open it here.'
      )
    )
  if (!tk && /\0/.test(text.slice(0, 4096)))
    throw new PreviewError('altium-damaged', tr('Altium 텍스트 파일이 아니거나 손상되었습니다.', 'This is not an Altium text file, or it is damaged.'))
  if (fileType === 'harness' || (!tk && /^[^\[\r\n=]+=[^\r\n]*,/.test(text.trimStart()))) return harnessView(ctx, text)
  if (tk === 'structure' || fileType === 'prjpcbstructure') return structureView(ctx, text)
  if (tk === 'outjob' || fileType === 'outjob') return projectView(ctx, text, 'outjob')
  if (tk === 'project' || /^(prjpcb|libpkg|prjscr|prjfpg|prjemb|prjmbd)$/.test(fileType)) return projectView(ctx, text, 'project')
  throw new PreviewError('altium-not-altium', tr('Altium 파일로 보이지 않습니다.', 'This does not look like an Altium file.'))
}

function schLibOrFail(ctx: PreviewContext): LibSymbol[] {
  try {
    const lib = readSchLib(ctx.bytes)
    if (!lib.symbols.length) throw new AltiumError('empty', `${lib.missing.length} components could not be read`)
    return lib.symbols
  } catch (e) {
    fail(ctx.tr, e, tr2(ctx.tr))
  }
}
const tr2 = (tr: Tr) => tr('회로도 라이브러리', 'schematic library')

export function decodeAltiumText(bytes: Uint8Array): string {
  let s: string
  try {
    s = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    s = new TextDecoder('windows-1252').decode(bytes)
  }
  return s.replace(/^\uFEFF/, '')
}

// ----------------------------------------------------------------------------------- embedded overlay

/** Opens another file over the current view (sub-sheet, project document, footprint), with a Back button. */
function openOverlay(ctx: PreviewContext, title: string, bytes: Uint8Array, ext: string, renderFn?: (sub: PreviewContext) => Promise<void | (() => void)>): void {
  adoptPropStyles()
  const root = ctx.root
  const layer = h('div', 'fp-prop-embed')
  layer.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;z-index:8;background:var(--orca-background,#fff)'
  root.style.position = 'relative'
  root.append(layer)
  const handle = embed(ctx, layer, { title, bytes, ext, render: renderFn ?? ((sub) => render(sub)) }, true)
  handle.onBack(() => {
    handle.close()
    layer.remove()
  })
}

async function openCompanion(ctx: PreviewContext, ref: string): Promise<boolean> {
  const c = findCompanion(ref)
  if (!c) return false
  const ext = (/\.([^.\\/]+)$/.exec(c.path)?.[1] ?? '').toLowerCase()
  const buf = new Uint8Array(await c.file.arrayBuffer())
  openOverlay(ctx, c.path, buf, ext)
  return true
}

// ------------------------------------------------------------------------------------------ schematic

function schematicView(ctx: PreviewContext, model: SchModel): () => void {
  const { tr, toolbar, root: host } = ctx
  const style = h('style')
  style.textContent = CSS
  const wrap = h('div', 'al-wrap')
  const main = h('div', 'al-main')
  wrap.append(main)
  host.replaceChildren(style, wrap)
  let drawing: SheetDrawing = drawSheet(model, { tr, paint: paintFor(ctx.theme()) })
  const { nets, wireNet } = buildNets(model, drawing.components)
  const comps = drawing.components
  const byIndex = new Map(comps.map((c) => [c.index, c]))
  let selected: { kind: 'comp'; index: number } | { kind: 'net'; index: number } | null = null
  const hits = () => drawing.hits
  const rank = (x: HitItem) => (x.kind === 'pin' ? 0 : x.kind === 'net' || x.kind === 'port' ? 1 : x.kind === 'component' || x.kind === 'sheet' ? 2 : 3)
  const withNet = (x: HitItem | null): HitItem | null => {
    if (x && x.kind === 'wire' && x.seg) {
      const n = wireNet.get(`${x.seg[0]},${x.seg[1]},${x.seg[2]},${x.seg[3]}`)
      if (n != null) return { ...x, title: nets[n].name, lines: [tr(`와이어 · 핀 ${nets[n].pins.length}개`, `Wire · ${nets[n].pins.length} pins`)], net: n }
    }
    return x
  }
  const view: View = createView(
    ctx,
    {
      css: () => '',
      background: stageBg,
      hit: (x, y, tol) => toHit(withNet(pick(hits(), x, y, tol, rank))),
      click: (x, y, tol) => onClick(withNet(pick(hits(), x, y, tol, rank)))
    },
    main
  )
  const drawer = createDrawer(
    main,
    [
      { id: 'inspect', label: tr('속성', 'Inspector') },
      { id: 'parts', label: tr('부품', 'Components') },
      { id: 'nets', label: tr('넷', 'Nets') }
    ],
    tr
  )
  const outline = () => {
    if (!selected) return selectionOutline(view.content, null, '')
    if (selected.kind === 'comp') {
      const c = byIndex.get(selected.index)
      selectionOutline(view.content, c && !c.box.empty ? boxPath(c.box, 2) : null, selColor(ctx.theme()))
    } else {
      const n = selected.index
      let d = ''
      for (const [k, v] of wireNet) if (v === n) {
        const [a, b, c, e] = k.split(',')
        d += `M${a} ${b}L${c} ${e}`
      }
      selectionOutline(view.content, d || null, selColor(ctx.theme()))
    }
  }
  const draw = (keep: boolean) => {
    drawing = drawSheet(model, { tr, paint: paintFor(ctx.theme()) })
    // keep the component objects (and their boxes) in step
    for (const c of drawing.components) {
      const old = byIndex.get(c.index)
      if (old) old.box = c.box
    }
    view.setContent(drawing.svg, drawing.bounds, keep)
    outline()
  }
  view.setContent(drawing.svg, drawing.bounds)
  ctx.onTheme(() => draw(true))

  const compInspector = (c: SchComponent) => () => {
    const el = h('div')
    el.append(
      h('h4', undefined, `${c.shown || c.designator || '?'}${c.comment ? ` · ${c.comment}` : ''}`),
      kv([
        [tr('라이브러리 참조', 'Library ref'), c.libRef],
        [tr('설명', 'Description'), c.description],
        [tr('풋프린트', 'Footprint'), c.footprint],
        [tr('파트', 'Part'), c.parts > 1 ? `${c.currentPart} / ${c.parts}` : ''],
        [tr('표시 모드', 'Display mode'), c.displayModes > 1 ? `${c.displayMode + 1} / ${c.displayModes}` : ''],
        [tr('라이브러리', 'Library'), c.library !== '*' ? c.library : '']
      ])
    )
    if (c.params.length) el.append(h('h4', undefined, tr('파라미터', 'Parameters')), kv(c.params.map(([k, v]) => [k, v])))
    if (c.models.length) el.append(h('h4', undefined, tr('모델', 'Models')), kv(c.models.map((m) => [`${m.type}${m.current ? ' ✓' : ''}`, [m.name, m.library && m.library !== m.name ? `(${m.library})` : ''].filter(Boolean).join(' ')])))
    const pins = c.pins.filter((p) => !(p.part > 0 && c.parts > 1 && p.part !== c.currentPart))
    if (pins.length) {
      el.append(h('h4', undefined, tr(`핀 ${pins.length}개`, `${pins.length} pins`)))
      const pinNet = new Map<string, string>()
      for (const n of nets) for (const p of n.pins) if (p.comp === (c.shown || c.designator)) pinNet.set(p.pin, n.name)
      el.append(
        table(
          [
            { label: '#', get: (p) => p.designator },
            { label: tr('이름', 'Name'), get: (p) => p.name.replace(/\\/g, '') },
            { label: tr('타입', 'Type'), get: (p) => electricalName(p.electrical) },
            { label: tr('넷', 'Net'), get: (p) => pinNet.get(p.designator) ?? '' }
          ],
          pins.sort((a, b) => natural(a.designator, b.designator)),
          tr
        )
      )
    }
    return el
  }
  const netInspector = (n: SchNet) => () => {
    const el = h('div')
    el.append(
      h('h4', undefined, n.name),
      kv([
        [tr('핀', 'Pins'), String(n.pins.length)],
        [tr('라벨', 'Labels'), n.labels.join(', ')]
      ]),
      table(
        [
          { label: tr('부품', 'Component'), get: (p) => p.comp },
          { label: tr('핀', 'Pin'), get: (p) => p.pin },
          { label: tr('이름', 'Name'), get: (p) => p.name.replace(/\\/g, '') }
        ],
        n.pins,
        tr
      )
    )
    return el
  }
  const sheetInspector = (x: HitItem) => () => {
    const el = h('div')
    el.append(h('h4', undefined, x.title), kv([[tr('시트 파일', 'Sheet file'), x.file ?? ''], ...x.lines.slice(1).map((l): [string, string] => ['', l])]))
    if (x.file) {
      const have = !!findCompanion(x.file)
      const b = h('button', 'al-btn', have ? tr(`${x.file} 열기`, `Open ${x.file}`) : tr('📁 프로젝트 폴더를 주면 열 수 있습니다', 'Give the project folder (📁) to open it'))
      b.type = 'button'
      b.disabled = !have
      b.addEventListener('click', () => void openCompanion(ctx, x.file!))
      el.append(b)
    }
    return el
  }
  const selectComp = (c: SchComponent, focus: boolean) => {
    selected = { kind: 'comp', index: c.index }
    drawer.set('inspect', compInspector(c))
    drawer.show('inspect')
    outline()
    if (focus && !c.box.empty) view.focus(pad(c.box))
  }
  const selectNet = (i: number, focus: boolean) => {
    selected = { kind: 'net', index: i }
    drawer.set('inspect', netInspector(nets[i]))
    drawer.show('inspect')
    outline()
    if (focus) {
      const b = new Box()
      for (const [k, v] of wireNet) if (v === i) {
        const [a, bb, c, e] = k.split(',').map(Number)
        b.add(a, bb)
        b.add(c, e)
      }
      if (!b.empty) view.focus(pad(b))
    }
  }
  let lastSheet: HitItem | null = null
  function onClick(x: HitItem | null): void {
    lastSheet = x && x.kind === 'sheet' ? x : null
    if (!x) {
      selected = null
      outline()
      return
    }
    if ((x.kind === 'component' || x.kind === 'pin') && x.comp != null) {
      const c = byIndex.get(x.comp)
      if (c) return selectComp(c, false)
    }
    if (x.kind === 'wire' && x.net != null) return selectNet(x.net, false)
    if (x.kind === 'net' || x.kind === 'port') {
      const i = nets.findIndex((n) => n.labels.includes(x.title) || n.name === x.title)
      if (i >= 0) return selectNet(i, false)
    }
    if (x.kind === 'sheet') {
      drawer.set('inspect', sheetInspector(x))
      drawer.show('inspect')
      selected = null
      selectionOutline(view.content, boxPath(x.box, 2), selColor(ctx.theme()))
    }
  }
  drawer.set('inspect', () => {
    const el = h('div')
    const syms = sheetSymbols(model)
    el.append(
      h('h4', undefined, tr('시트', 'Sheet')),
      kv([
        [tr('크기', 'Size'), `${drawing.size.name} · ${Math.round(drawing.size.w * 0.254)} × ${Math.round(drawing.size.h * 0.254)} mm`],
        [tr('부품', 'Components'), String(comps.length)],
        [tr('넷', 'Nets'), String(nets.length)],
        [tr('하위 시트', 'Sub-sheets'), syms.length ? syms.map((s) => `${s.name} (${s.file})`).join(', ') : ''],
        [tr('형식', 'Format'), model.ascii ? 'ASCII' : tr('바이너리', 'Binary')],
        [tr('헤더', 'Header'), model.header?.get('HEADER') ?? '']
      ]),
      h('p', 'al-muted', tr('부품이나 와이어를 누르면 속성이 여기에 나옵니다.', 'Click a component or a wire to inspect it here.'))
    )
    return el
  })
  drawer.set('parts', () => {
    const rows = bom(comps)
    const el = h('div')
    el.append(
      h('h4', undefined, tr(`부품 목록 (BOM) · ${rows.reduce((n, r) => n + r.qty, 0)}개`, `Bill of materials · ${rows.reduce((n, r) => n + r.qty, 0)} parts`)),
      table(
        [
          { label: tr('수량', 'Qty'), get: (r) => r.qty, num: true },
          { label: tr('부품 번호', 'Designators'), get: (r) => r.designators.join(', ') },
          { label: tr('값/코멘트', 'Comment'), get: (r) => r.comment },
          { label: tr('풋프린트', 'Footprint'), get: (r) => r.footprint },
          { label: tr('라이브러리 참조', 'Library ref'), get: (r) => r.libRef }
        ],
        rows,
        tr,
        (r) => {
          const c = comps.find((x) => x.designator === r.designators[0])
          if (c) selectComp(c, true)
        }
      )
    )
    return el
  })
  drawer.set('nets', () => {
    const el = h('div')
    el.append(
      h('h4', undefined, tr(`이 시트의 넷 ${nets.length}개`, `${nets.length} nets on this sheet`)),
      table(
        [
          { label: tr('넷', 'Net'), get: (n) => n.name },
          { label: tr('핀', 'Pins'), get: (n) => n.pins.length, num: true },
          { label: tr('연결', 'Connections'), get: (n) => n.pins.slice(0, 8).map((p) => `${p.comp}.${p.pin}`).join(' ') + (n.pins.length > 8 ? ' …' : '') }
        ],
        nets,
        tr,
        (n) => selectNet(nets.indexOf(n), true)
      )
    )
    return el
  })
  const panelBtn = toolbar.button({ label: tr('☰ 패널', '☰ Panel'), title: tr('속성 · 부품 · 넷 패널', 'Inspector · components · nets panel'), onClick: () => drawer.toggle() })
  panelBtn.dataset.alPanel = '1'
  const syms = sheetSymbols(model)
  toolbar.info(
    [
      model.sheet && /template|dot/i.test(ctx.fileType) ? tr('회로도 템플릿', 'Schematic template') : tr('회로도', 'Schematic'),
      'Altium' + (model.ascii ? ' ASCII' : ''),
      drawing.size.name,
      tr(`부품 ${comps.length}개`, `${comps.length} components`),
      tr(`넷 ${nets.length}개`, `${nets.length} nets`),
      formatBytes(ctx.bytes.byteLength)
    ]
      .filter(Boolean)
      .join(' · ')
  )
  const notes: string[] = []
  if (model.truncated) notes.push(tr('파일이 잘려 있어 앞부분만 그렸습니다.', 'The file is truncated; only its first part is drawn.'))
  if (drawing.skipped.size)
    notes.push(
      tr(
        `그리지 않은 개체 ${[...drawing.skipped.values()].reduce((a, b) => a + b, 0)}개 (레코드 ${[...drawing.skipped.keys()].join(', ')})`,
        `${[...drawing.skipped.values()].reduce((a, b) => a + b, 0)} objects not drawn (records ${[...drawing.skipped.keys()].join(', ')})`
      )
    )
  if (syms.length && !companionFiles().length)
    notes.push(tr(`하위 시트 ${syms.length}개: 프로젝트 폴더를 고르거나(📁) 끌어다 놓으면 시트 심볼을 눌러 열 수 있습니다.`, `${syms.length} sub-sheet${syms.length > 1 ? 's' : ''}: pick the project folder (📁) or drop it here, then click a sheet symbol to open it.`))
  note(main, notes, tr)
  const undo = companionControls(ctx, () => drawer.set('inspect', () => h('div', 'al-muted', tr('시트 심볼을 눌러 하위 시트를 여세요.', 'Click a sheet symbol to open its sheet.'))), {
    accept: '.SchDoc,.PrjPcb,.PcbDoc',
    what: { ko: 'Altium 프로젝트 파일', en: 'Altium project files' }
  })
  // double-click on a sheet symbol opens its sheet (when the project folder was given)
  const dbl = () => {
    if (lastSheet?.file) void openCompanion(ctx, lastSheet.file)
  }
  main.addEventListener('dblclick', dbl)
  return () => {
    undo()
    main.removeEventListener('dblclick', dbl)
  }
}

/** A box grown around its centre by 40 % plus a margin (focus on a part or net). */
const pad = (b: Box): Box => {
  const c = new Box()
  const m = Math.max(b.w, b.h) * 0.4 + 5
  c.add(b.x0, b.y0, m)
  c.add(b.x1, b.y1, m)
  return c
}
/** At least w × h around the centre, so small symbols and footprints are not blown up to the whole view. */
const atLeast = (b: Box, w: number, h: number): Box => {
  if (b.empty) return b
  const c = new Box()
  c.addBox(b)
  const cx = (b.x0 + b.x1) / 2
  const cy = (b.y0 + b.y1) / 2
  c.add(cx - w / 2, cy - h / 2)
  c.add(cx + w / 2, cy + h / 2)
  return c
}

// ------------------------------------------------------------------------------- symbol libraries

function libraryView(ctx: PreviewContext, symbols: LibSymbol[], intlib: IntLibrary | null): void {
  const { tr, toolbar, root: host } = ctx
  if (!symbols.length) {
    if (intlib?.footprints.length) return footprintLibraryView(ctx, intlib.footprints, tr('통합 라이브러리', 'Integrated library'))
    throw new PreviewError('altium-empty', tr('라이브러리에 부품이 없습니다.', 'The library has no components.'))
  }
  const style = h('style')
  style.textContent = CSS
  const wrap = h('div', 'al-wrap')
  const side = h('div', 'al-side')
  const main = h('div', 'al-main')
  wrap.append(side, main)
  host.replaceChildren(style, wrap)
  let index = 0
  let part = 1
  let mode = 0
  let current: ReturnType<typeof drawSymbol> | null = null
  const view = createView(ctx, { css: () => '', background: stageBg, hit: (x, y, tol) => toHit(current ? pick(current.hits, x, y, tol, (k) => (k.kind === 'pin' ? 0 : 1)) : null) }, main)
  const drawer = createDrawer(
    main,
    [
      { id: 'inspect', label: tr('부품', 'Component') },
      { id: 'pins', label: tr('핀', 'Pins') },
      ...(intlib?.footprints.length ? [{ id: 'fps', label: tr('풋프린트', 'Footprints') }] : [])
    ],
    tr
  )
  const filter = h('input')
  filter.type = 'search'
  filter.placeholder = tr('부품 검색', 'Filter components')
  filter.setAttribute('aria-label', filter.placeholder)
  const listEl = h('ul', 'al-list')
  listEl.setAttribute('role', 'listbox')
  side.append(filter, listEl)
  const items = symbols.map((s, i) => {
    const li = h('li', undefined, s.name)
    li.setAttribute('role', 'option')
    li.title = s.description ? `${s.name} — ${s.description}` : s.name
    if (s.info.parts > 1) li.append(h('small', undefined, `×${s.info.parts}`))
    li.addEventListener('click', () => select(i))
    listEl.append(li)
    return li
  })
  filter.addEventListener('input', () => {
    const q = filter.value.trim().toLowerCase()
    items.forEach((li, i) => (li.hidden = !!q && !`${symbols[i].name} ${symbols[i].description}`.toLowerCase().includes(q)))
  })
  const symSel = toolbar.select(
    tr('부품', 'Component'),
    symbols.map((s, i) => ({ value: String(i), label: s.name })),
    (v) => select(Number(v))
  )
  if (!ctx.compact) symSel.style.display = 'none'
  const partSel = toolbar.select(tr('파트', 'Part'), [], (v) => {
    part = Number(v)
    draw(false)
  })
  const modeSel = toolbar.select(tr('표시 모드', 'Display mode'), [], (v) => {
    mode = Number(v)
    draw(false)
  })
  toolbar.button({ label: tr('☰ 패널', '☰ Panel'), title: tr('부품 · 핀 패널', 'Component · pins panel'), onClick: () => drawer.toggle() })
  const fill = (sel: HTMLSelectElement, opts: { value: string; label: string }[], value: string) => {
    sel.replaceChildren(
      ...opts.map((o) => {
        const e = h('option', undefined, o.label)
        e.value = o.value
        return e
      })
    )
    sel.value = value
    sel.hidden = opts.length < 2
    sel.style.display = opts.length < 2 ? 'none' : ''
  }
  const draw = (keep: boolean) => {
    const s = symbols[index]
    current = drawSymbol(s, part, mode, tr, paintFor(ctx.theme()))
    view.setContent(current.svg, atLeast(current.bounds, 160, 110), keep)
    toolbar.info(
      [
        s.name,
        s.info.parts > 1 ? tr(`파트 ${part}/${s.info.parts}`, `part ${part} of ${s.info.parts}`) : '',
        s.description,
        intlib ? tr(`통합 라이브러리 · 부품 ${symbols.length}개`, `Integrated library · ${symbols.length} components`) : tr(`라이브러리 부품 ${symbols.length}개`, `${symbols.length} components in library`)
      ]
        .filter(Boolean)
        .join(' · ')
    )
  }
  ctx.onTheme(() => draw(true))
  const inspector = (s: LibSymbol) => () => {
    const c = s.info
    const el = h('div')
    el.append(
      h('h4', undefined, s.name),
      kv([
        [tr('설명', 'Description'), s.description || c.description],
        [tr('기본 부품 번호', 'Default designator'), c.designator],
        [tr('파트', 'Parts'), c.parts > 1 ? String(c.parts) : ''],
        [tr('표시 모드', 'Display modes'), c.displayModes > 1 ? String(c.displayModes) : ''],
        [tr('핀', 'Pins'), String(c.pins.length)]
      ])
    )
    if (c.params.length) el.append(h('h4', undefined, tr('파라미터', 'Parameters')), kv(c.params.map(([k, v]) => [k, v])))
    if (c.models.length) {
      el.append(h('h4', undefined, tr('모델', 'Models')))
      for (const m of c.models) {
        const row = h('div', undefined, `${m.type}: ${m.name}${m.library && m.library !== m.name ? ` (${m.library})` : ''}${m.description ? ` — ${m.description}` : ''}`)
        const fp = intlib && /^PCBLIB$/i.test(m.type) ? intlib.footprints.find((f) => f.name.toLowerCase() === m.name.toLowerCase()) : undefined
        if (fp) {
          const b = h('button', 'al-btn', tr('풋프린트 보기', 'Show footprint'))
          b.type = 'button'
          b.addEventListener('click', () => showFootprint(ctx, fp))
          row.append(' ', b)
        }
        el.append(row)
      }
    }
    const extra = intlib ? componentParams(intlib, s.name) : undefined
    if (extra?.size) el.append(h('h4', undefined, tr('통합 라이브러리 파라미터', 'Integrated library parameters')), kv([...extra]))
    return el
  }
  const pinsTab = (s: LibSymbol) => () =>
    table(
      [
        { label: '#', get: (p) => p.designator },
        { label: tr('이름', 'Name'), get: (p) => p.name.replace(/\\/g, '') },
        { label: tr('타입', 'Type'), get: (p) => electricalName(p.electrical) },
        { label: tr('파트', 'Part'), get: (p) => (p.part > 0 ? p.part : tr('공통', 'all')) },
        { label: tr('숨김', 'Hidden'), get: (p) => (p.hidden ? '✓' : '') }
      ],
      [...s.info.pins].sort((a, b) => natural(a.designator, b.designator)),
      tr
    )
  if (intlib?.footprints.length)
    drawer.set('fps', () =>
      table(
        [
          { label: tr('풋프린트', 'Footprint'), get: (f) => f.name },
          { label: tr('패드', 'Pads'), get: (f) => f.pads.length, num: true },
          { label: tr('설명', 'Description'), get: (f) => f.description }
        ],
        intlib.footprints,
        tr,
        (f) => showFootprint(ctx, f)
      )
    )
  function select(i: number): void {
    index = i
    part = 1
    mode = 0
    const s = symbols[i]
    items.forEach((li, j) => li.setAttribute('aria-selected', String(j === i)))
    symSel.value = String(i)
    items[i].scrollIntoView?.({ block: 'nearest' })
    fill(partSel, Array.from({ length: s.info.parts }, (_, k) => ({ value: String(k + 1), label: `${tr('파트', 'Part')} ${String.fromCharCode(65 + (k % 26))}` })), '1')
    fill(modeSel, Array.from({ length: s.info.displayModes }, (_, k) => ({ value: String(k), label: k === 0 ? tr('일반', 'Normal') : `${tr('대체', 'Alternate')} ${k}` })), '0')
    drawer.set('inspect', inspector(s))
    drawer.set('pins', pinsTab(s))
    draw(false)
  }
  select(0)
}

function showFootprint(ctx: PreviewContext, fp: Footprint): void {
  openOverlay(ctx, fp.name, new Uint8Array(1), 'pcblib', async (sub) => footprintLibraryView(sub, [fp], ctx.tr('풋프린트', 'Footprint')))
}

// ------------------------------------------------------------------------------------------- boards

interface BoardStage {
  view: View
  drawer: Drawer
  main: HTMLElement
  redraw(keep: boolean): void
  setPrims(p: Prims, comps: Component[], nets: string[], outline: PcbModel['outline'], keep: boolean): void
  highlightNet(n: number | null): void
  drawing(): PcbDrawing
}

function boardStage(ctx: PreviewContext, host: HTMLElement, layers: PcbModel['layers'], tabs: { id: string; label: string }[], onPick: (h: PcbHit | null) => void, minSize: [number, number] = [0, 0]): BoardStage {
  const { tr, toolbar } = ctx
  const hidden = new Set<string>(['35', '36', '37', '38', '55', '73'])
  let flipped = false
  let net: number | null = null
  let prims: Prims | null = null
  let comps: Component[] = []
  let nets: string[] = []
  let outline: PcbModel['outline'] = []
  let d: PcbDrawing | null = null
  const rank = (x: PcbHit) => (x.kind === 'pad' || x.kind === 'via' ? 0 : x.kind === 'track' ? 1 : 2)
  const visibleHit = (x: PcbHit) => x.kind === 'component' || !hidden.has('74') || x.kind === 'track'
  const view = createView(
    ctx,
    {
      css: (t) => pcbCss(t, layers, hidden, net),
      background: (t) => pcbPalette(t).background,
      hit: (x, y, tol) => toHit(d ? pick(d.hits.filter(visibleHit), x, y, tol, rank) : null),
      click: (x, y, tol) => onPick(d ? pick(d.hits.filter(visibleHit), x, y, tol, rank) : null)
    },
    host
  )
  const drawer = createDrawer(host, tabs, tr)
  const redraw = (keep: boolean) => {
    if (!prims) return
    if (!d || !keep) d = drawPcb(prims, { components: comps, nets, outline, tr })
    view.setContent(pcbSvg(d, drawOrder(layers, flipped)), atLeast(d.bounds, minSize[0], minSize[1]), keep)
  }
  // layer panel
  const panel = h('div', 'al-layers')
  panel.hidden = true
  const boxes = new Map<string, HTMLInputElement>()
  const sync = () => {
    for (const [n, b] of boxes) b.checked = !hidden.has(n)
    view.restyle()
  }
  const quick = h('div', 'al-row')
  const qb = (label: string, fn: () => void) => {
    const b = h('button', 'al-btn', label)
    b.type = 'button'
    b.addEventListener('click', () => {
      fn()
      sync()
    })
    quick.append(b)
  }
  const ids = [...layers.map((l) => String(l.id)), 'holes', 'outline']
  qb(tr('모두', 'All'), () => hidden.clear())
  qb(tr('없음', 'None'), () => ids.forEach((n) => hidden.add(n)))
  qb(tr('앞면', 'Top'), () => {
    hidden.clear()
    for (const l of layers) if (l.side === 'bottom' || l.side === 'inner' || l.kind === 'paste' || l.kind === 'solder') hidden.add(String(l.id))
  })
  qb(tr('뒷면', 'Bottom'), () => {
    hidden.clear()
    for (const l of layers) if (l.side === 'top' || l.side === 'inner' || l.kind === 'paste' || l.kind === 'solder') hidden.add(String(l.id))
  })
  qb(tr('구리', 'Copper'), () => {
    hidden.clear()
    for (const l of layers) if (!(l.kind === 'copper' || l.kind === 'plane' || l.kind === 'multi')) hidden.add(String(l.id))
  })
  panel.append(h('h3', undefined, tr('레이어', 'Layers')), quick)
  const sw: [HTMLElement, number | string][] = []
  const addRow = (id: string, label: string, color: number | string) => {
    const row = h('label')
    const cb = h('input')
    cb.type = 'checkbox'
    cb.checked = !hidden.has(id)
    cb.addEventListener('change', () => {
      if (cb.checked) hidden.delete(id)
      else hidden.add(id)
      view.restyle()
    })
    const s = h('span', 'al-sw')
    sw.push([s, color])
    row.append(cb, s, h('span', undefined, label))
    panel.append(row)
    boxes.set(id, cb)
  }
  for (const l of layers) addRow(String(l.id), l.name, l.id)
  addRow('holes', tr('홀', 'Holes'), 'hole')
  addRow('outline', tr('보드 외곽', 'Board outline'), 'outline')
  const paint = () => {
    const t = ctx.theme()
    for (const [s, c] of sw) s.style.background = typeof c === 'number' ? layerColor(t, c) : pcbPalette(t)[c === 'hole' ? 'multi' : 'outline']
  }
  paint()
  ctx.onTheme(paint)
  host.append(panel)
  const layersBtn = toolbar.button({
    label: tr('레이어', 'Layers'),
    title: tr('레이어 표시/숨김', 'Show or hide layers'),
    onClick: () => {
      panel.hidden = !panel.hidden
      layersBtn.setAttribute('aria-pressed', String(!panel.hidden))
    }
  })
  layersBtn.setAttribute('aria-pressed', 'false')
  const flipBtn = toolbar.button({
    label: tr('뒤집기', 'Flip'),
    title: tr('뒷면에서 보기 (좌우 반전)', 'View from the bottom (mirrored)'),
    onClick: () => {
      flipped = !flipped
      flipBtn.setAttribute('aria-pressed', String(flipped))
      view.setFlip(flipped)
      redraw(true)
    }
  })
  flipBtn.setAttribute('aria-pressed', 'false')
  toolbar.button({ label: tr('☰ 패널', '☰ Panel'), title: tr('속성 · 부품 · 넷 패널', 'Inspector · components · nets panel'), onClick: () => drawer.toggle() })
  return {
    view,
    drawer,
    main: host,
    redraw,
    setPrims(p, c, n, o, keep) {
      prims = p
      comps = c
      nets = n
      outline = o
      d = null
      redraw(keep)
    },
    highlightNet(n) {
      net = n
      view.restyle()
    },
    drawing: () => d!
  }
}

function boardView(ctx: PreviewContext, model: PcbModel): void {
  const { tr, toolbar, root: host } = ctx
  const style = h('style')
  style.textContent = CSS
  const wrap = h('div', 'al-wrap')
  const main = h('div', 'al-main')
  wrap.append(main)
  host.replaceChildren(style, wrap)
  // per-net statistics
  const netStats = model.nets.map(() => ({ pads: 0, tracks: 0, vias: 0, length: 0 }))
  for (const p of model.pads) if (netStats[p.net]) netStats[p.net].pads++
  for (const v of model.vias) if (netStats[v.net]) netStats[v.net].vias++
  for (const t of model.tracks)
    if (netStats[t.net]) {
      netStats[t.net].tracks++
      netStats[t.net].length += Math.hypot(t.x2 - t.x1, t.y2 - t.y1)
    }
  for (const a of model.arcs) if (netStats[a.net]) netStats[a.net].length += (a.r * Math.PI * (((a.ea - a.sa + 360) % 360) || 360)) / 180
  let stage: BoardStage
  const compInspector = (i: number) => () => {
    const c = model.components[i]
    const el = h('div')
    el.append(
      h('h4', undefined, `${c.designator}${c.comment ? ` · ${c.comment}` : ''}`),
      kv([
        [tr('풋프린트', 'Footprint'), c.pattern],
        [tr('설명', 'Description'), c.description],
        [tr('라이브러리 참조', 'Library ref'), c.libRef],
        [tr('풋프린트 라이브러리', 'Footprint library'), c.footprintLib],
        [tr('면', 'Side'), c.layer === 'BOTTOM' ? tr('뒷면', 'Bottom') : tr('앞면', 'Top')],
        [tr('위치', 'Position'), `${fmtMil(c.x)}, ${fmtMil(c.y)}`],
        [tr('회전', 'Rotation'), `${Math.round(c.rot * 100) / 100}°`]
      ])
    )
    const pads = model.pads.filter((p) => p.comp === i)
    if (pads.length) {
      el.append(h('h4', undefined, tr(`패드 ${pads.length}개`, `${pads.length} pads`)))
      el.append(
        table(
          [
            { label: tr('패드', 'Pad'), get: (p) => p.name },
            { label: tr('넷', 'Net'), get: (p) => model.nets[p.net] ?? '' }
          ],
          pads.sort((a, b) => natural(a.name, b.name)),
          tr,
          (p) => {
            if (p.net >= 0) selectNet(p.net, false)
          }
        )
      )
    }
    return el
  }
  const netInspector = (n: number) => () => {
    const s = netStats[n]
    const el = h('div')
    const pads = model.pads.filter((p) => p.net === n).map((p) => `${model.components[p.comp]?.designator ?? ''}.${p.name}`)
    el.append(
      h('h4', undefined, model.nets[n]),
      kv([
        [tr('패드', 'Pads'), String(s.pads)],
        [tr('트랙', 'Tracks'), String(s.tracks)],
        [tr('비아', 'Vias'), String(s.vias)],
        [tr('배선 길이', 'Routed length'), fmtMil(s.length)],
        [tr('클래스', 'Classes'), model.classes.filter((c) => c.kind === 0 && c.members.includes(model.nets[n])).map((c) => c.name).join(', ')]
      ]),
      list(pads.sort(natural), 500)
    )
    const clear = h('button', 'al-btn', tr('강조 해제', 'Clear highlight'))
    clear.type = 'button'
    clear.addEventListener('click', () => stage.highlightNet(null))
    el.prepend(clear)
    return el
  }
  const selectComp = (i: number, focus: boolean) => {
    stage.drawer.set('inspect', compInspector(i))
    stage.drawer.show('inspect')
    const b = stage.drawing().compBoxes.get(i)
    selectionOutline(stage.view.content, b ? boxPath(b, 4) : null, pcbPalette(ctx.theme()).hl)
    if (focus && b) stage.view.focus(pad(b))
  }
  const selectNet = (n: number, focus: boolean) => {
    stage.highlightNet(n)
    stage.drawer.set('inspect', netInspector(n))
    stage.drawer.show('inspect')
    if (focus) {
      const b = new Box()
      for (const x of stage.drawing().hits) if (x.net === n) b.addBox(x.box)
      if (!b.empty) stage.view.focus(pad(b))
    }
  }
  stage = boardStage(
    ctx,
    main,
    model.layers,
    [
      { id: 'inspect', label: tr('속성', 'Inspector') },
      { id: 'parts', label: tr('부품', 'Components') },
      { id: 'nets', label: tr('넷', 'Nets') }
    ],
    (x) => {
      if (!x) {
        selectionOutline(stage.view.content, null, '')
        return
      }
      if (x.kind === 'component' && x.comp != null) return selectComp(x.comp, false)
      if ((x.kind === 'pad' || x.kind === 'via' || x.kind === 'track') && x.net != null && x.net >= 0) {
        if (x.kind === 'pad' && x.comp != null) selectComp(x.comp, false)
        selectNet(x.net, false)
      }
    }
  )
  stage.setPrims(model, model.components, model.nets, model.outline, false)
  stage.drawer.set('inspect', () => {
    const el = h('div')
    const copper = model.layers.filter((l) => l.kind === 'copper' || l.kind === 'plane')
    el.append(
      h('h4', undefined, tr('보드', 'Board')),
      kv([
        [tr('형식', 'Format'), model.version],
        [tr('구리층', 'Copper layers'), `${copper.length} (${copper.map((l) => l.name).join(', ')})`],
        [tr('부품', 'Components'), String(model.components.length)],
        [tr('넷', 'Nets'), String(model.nets.length)],
        [tr('트랙 · 원호', 'Tracks · arcs'), `${model.tracks.length} · ${model.arcs.length}`],
        [tr('패드 · 비아', 'Pads · vias'), `${model.pads.length} · ${model.vias.length}`],
        [tr('영역 · 채움', 'Regions · fills'), `${model.regions.length} · ${model.fills.length}`],
        [tr('폴리곤', 'Polygons'), String(model.polygons.length)],
        [tr('보드 크기', 'Board size'), boardSize(model)]
      ]),
      h('p', 'al-muted', tr('부품, 패드나 트랙을 누르면 속성이 나오고 넷이 강조됩니다.', 'Click a component, pad or track to inspect it and highlight its net.'))
    )
    return el
  })
  stage.drawer.set('parts', () =>
    table(
      [
        { label: tr('부품 번호', 'Designator'), get: (c: Component & { i: number }) => c.designator },
        { label: tr('풋프린트', 'Footprint'), get: (c) => c.pattern },
        { label: tr('코멘트', 'Comment'), get: (c) => c.comment },
        { label: tr('면', 'Side'), get: (c) => (c.layer === 'BOTTOM' ? tr('뒷면', 'Bottom') : tr('앞면', 'Top')) }
      ],
      model.components.map((c, i) => ({ ...c, i })).sort((a, b) => natural(a.designator, b.designator)),
      tr,
      (c) => selectComp(c.i, true)
    )
  )
  stage.drawer.set('nets', () =>
    table(
      [
        { label: tr('넷', 'Net'), get: (n: { name: string; i: number }) => n.name },
        { label: tr('패드', 'Pads'), get: (n) => netStats[n.i].pads, num: true },
        { label: tr('트랙', 'Tracks'), get: (n) => netStats[n.i].tracks, num: true },
        { label: tr('비아', 'Vias'), get: (n) => netStats[n.i].vias, num: true }
      ],
      model.nets.map((name, i) => ({ name, i })),
      tr,
      (n) => selectNet(n.i, true)
    )
  )
  ctx.onTheme(() => stage.redraw(true))
  const copper = model.layers.filter((l) => l.kind === 'copper' || l.kind === 'plane').length
  toolbar.info(
    [
      `PCB · Altium`,
      tr(`구리 ${copper}층`, `${copper} copper layers`),
      tr(`부품 ${model.components.length}개`, `${model.components.length} components`),
      tr(`트랙 ${model.tracks.length} · 비아 ${model.vias.length}`, `${model.tracks.length} tracks · ${model.vias.length} vias`),
      model.nets.length ? tr(`넷 ${model.nets.length}개`, `${model.nets.length} nets`) : '',
      formatBytes(ctx.bytes.byteLength)
    ]
      .filter(Boolean)
      .join(' · ')
  )
  const notes: string[] = []
  if (model.truncated) notes.push(tr('일부 레코드를 읽지 못했습니다 (파일이 잘렸거나 새 형식).', 'Some records could not be read (truncated file or a newer layout).'))
  if (model.skipped) notes.push(tr(`그리지 않은 개체 ${model.skipped}개 (3D 바디 등)`, `${model.skipped} objects not drawn (3D bodies and others)`))
  note(main, notes, tr)
}

function boardSize(m: PcbModel): string {
  if (m.outline.length < 3) return ''
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const [x, y] of m.outline) {
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  return `${Math.round((x1 - x0) * 0.0254 * 100) / 100} × ${Math.round((y1 - y0) * 0.0254 * 100) / 100} mm`
}

function footprintLibraryView(ctx: PreviewContext, fps: Footprint[], label: string): void {
  const { tr, toolbar, root: host } = ctx
  if (!fps.length) throw new PreviewError('altium-empty', tr('라이브러리에 풋프린트가 없습니다.', 'The library has no footprints.'))
  const style = h('style')
  style.textContent = CSS
  const wrap = h('div', 'al-wrap')
  const side = h('div', 'al-side')
  const main = h('div', 'al-main')
  wrap.append(side, main)
  host.replaceChildren(style, wrap)
  // layers used by any footprint
  const used = new Set<number>()
  for (const f of fps) {
    for (const x of [...f.tracks, ...f.arcs, ...f.fills, ...f.regions, ...f.texts, ...f.pads]) used.add(x.layer)
    if (f.vias.length) used.add(74)
  }
  used.add(1)
  const layers = [...used].filter((n) => n > 0).sort((a, b) => a - b).map((id) => ({ ...layerInfoSafe(id) }))
  let markList: ((i: number) => void) | undefined
  const stage = boardStage(ctx, main, layers, [{ id: 'inspect', label: tr('풋프린트', 'Footprint') }, { id: 'pads', label: tr('패드', 'Pads') }], () => void 0, [500, 350])
  if (fps.length > 1) {
    const filter = h('input')
    filter.type = 'search'
    filter.placeholder = tr('풋프린트 검색', 'Filter footprints')
    filter.setAttribute('aria-label', filter.placeholder)
    const ul = h('ul', 'al-list')
    ul.setAttribute('role', 'listbox')
    side.append(filter, ul)
    const items = fps.map((f, i) => {
      const li = h('li', undefined, f.name)
      li.setAttribute('role', 'option')
      li.title = f.description ? `${f.name} — ${f.description}` : f.name
      li.append(h('small', undefined, String(f.pads.length)))
      li.addEventListener('click', () => select(i))
      ul.append(li)
      return li
    })
    filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase()
      items.forEach((li, i) => (li.hidden = !!q && !`${fps[i].name} ${fps[i].description}`.toLowerCase().includes(q)))
    })
    const sel = toolbar.select(
      tr('풋프린트', 'Footprint'),
      fps.map((f, i) => ({ value: String(i), label: f.name })),
      (v) => select(Number(v))
    )
    if (!ctx.compact) sel.style.display = 'none'
    markList = (i: number) => {
      items.forEach((li, j) => li.setAttribute('aria-selected', String(j === i)))
      items[i].scrollIntoView?.({ block: 'nearest' })
      sel.value = String(i)
    }
  } else side.remove()
  function select(i: number): void {
    const f = fps[i]
    markList?.(i)
    stage.setPrims(f, [], [], [], false)
    stage.drawer.set('inspect', () => {
      const el = h('div')
      el.append(
        h('h4', undefined, f.name),
        kv([
          [tr('설명', 'Description'), f.description],
          [tr('높이', 'Height'), f.height],
          [tr('패드', 'Pads'), String(f.pads.length)],
          [tr('트랙 · 원호', 'Tracks · arcs'), `${f.tracks.length} · ${f.arcs.length}`],
          [tr('영역 · 채움 · 글자', 'Regions · fills · texts'), `${f.regions.length} · ${f.fills.length} · ${f.texts.length}`]
        ])
      )
      return el
    })
    stage.drawer.set('pads', () =>
      table(
        [
          { label: tr('패드', 'Pad'), get: (p) => p.name },
          { label: tr('레이어', 'Layer'), get: (p) => layerInfoSafe(p.layer).name },
          { label: tr('크기', 'Size'), get: (p) => `${Math.round(p.size[0][0] * 100) / 100} × ${Math.round(p.size[0][1] * 100) / 100} mil` },
          { label: tr('홀', 'Hole'), get: (p) => (p.hole ? `${Math.round(p.hole * 100) / 100} mil` : '') }
        ],
        [...f.pads].sort((a, b) => natural(a.name, b.name)),
        tr
      )
    )
    toolbar.info([f.name, tr(`패드 ${f.pads.length}개`, `${f.pads.length} pads`), fps.length > 1 ? `${label} · ${tr(`풋프린트 ${fps.length}개`, `${fps.length} footprints`)}` : label].join(' · '))
  }
  ctx.onTheme(() => stage.redraw(true))
  select(0)
}
const layerInfoSafe = (id: number) => layerInfo(id)

// --------------------------------------------------------------------------------- projects & text

function docButtons(ctx: PreviewContext, docs: { path: string }[]): HTMLElement {
  const box = h('div')
  for (const d of docs) {
    const row = h('div')
    row.style.cssText = 'display:flex;gap:8px;align-items:center;padding:3px 0;border-bottom:1px solid var(--orca-border,#e5e5e5);font-size:12.5px'
    const name = h('span', undefined, d.path)
    name.style.cssText = 'flex:1 1 auto;overflow-wrap:anywhere'
    const c = findCompanion(d.path)
    const b = h('button', 'fp-prop-btn', c ? ctx.tr('열기', 'Open') : ctx.tr('폴더 필요', 'Needs folder'))
    b.type = 'button'
    b.disabled = !c || !/\.(schdoc|schdot|schlib|pcbdoc|pcblib|intlib|outjob|harness|prjpcbstructure|pcbdot)$/i.test(d.path)
    b.title = c ? ctx.tr('미리보기에서 열기', 'Open in the preview') : ctx.tr('프로젝트 폴더(📁)를 주면 열 수 있습니다', 'Give the project folder (📁) to open it')
    b.addEventListener('click', () => void openCompanion(ctx, d.path))
    row.append(name, b)
    box.append(row)
  }
  return box
}

const KIND_LABEL: Record<string, [string, string]> = {
  schematic: ['회로도', 'Schematics'],
  pcb: ['PCB', 'PCB documents'],
  library: ['라이브러리', 'Libraries'],
  output: ['출력', 'Outputs'],
  harness: ['하네스', 'Harnesses'],
  script: ['스크립트', 'Scripts'],
  other: ['기타', 'Other']
}

function projectView(ctx: PreviewContext, text: string, kind: 'project' | 'outjob'): () => void {
  const { tr, toolbar } = ctx
  const p: Project = parseProject(text)
  if (!p.ini.some((x) => x.name && x.entries.length)) throw new PreviewError('altium-empty', tr('프로젝트 설정 섹션이 없습니다.', 'The file has no project sections.'))
  const tabs: Tab[] = []
  if (kind === 'project') {
    tabs.push({
      id: 'docs',
      label: tr('문서', 'Documents'),
      build(panel) {
        const design = p.ini.find((s) => /^design$/i.test(s.name))
        panel.append(
          kvTable([
            [tr('종류', 'Kind'), p.kind === 'library-package' ? tr('통합 라이브러리 패키지', 'Integrated library package') : p.kind === 'script' ? tr('스크립트 프로젝트', 'Script project') : tr('PCB 프로젝트', 'PCB project')],
            [tr('계층 모드', 'Hierarchy mode'), p.hierarchyMode],
            [tr('출력 경로', 'Output path'), get(design, 'OutputPath')],
            [tr('문서', 'Documents'), String(p.documents.filter((d) => !d.generated).length)],
            [tr('생성된 문서', 'Generated documents'), String(p.documents.filter((d) => d.generated).length)],
            [tr('변형', 'Variants'), String(p.variants.length)]
          ])
        )
        if (!companionFiles().length)
          panel.append(pageNote(tr('프로젝트 폴더를 고르거나(📁) 여기에 끌어다 놓으면 회로도와 PCB를 이 미리보기에서 열 수 있습니다.', 'Pick the project folder (📁) or drop it here to open the schematics and boards in this preview.')))
        const groups = new Map<string, Project['documents']>()
        for (const d of p.documents) {
          const k = d.generated ? 'output' : d.kind
          const g = groups.get(k) ?? []
          g.push(d)
          groups.set(k, g)
        }
        for (const k of ['schematic', 'pcb', 'library', 'harness', 'output', 'script', 'other']) {
          const g = groups.get(k)
          if (!g?.length) continue
          const [ko, en] = KIND_LABEL[k]
          panel.append(heading(`${tr(ko, en)} (${g.length})`), docButtons(ctx, g))
        }
      }
    })
    tabs.push({
      id: 'tree',
      label: tr('계층', 'Hierarchy'),
      build(panel) {
        void buildHierarchy(ctx, p).then((el) => panel.replaceChildren(el))
        panel.append(h('p', undefined, tr('읽는 중…', 'Reading…')))
      }
    })
    if (p.parameters.length) tabs.push({ id: 'params', label: tr('파라미터', 'Parameters'), build: (panel) => panel.append(kvTable(p.parameters)) })
    if (p.variants.length)
      tabs.push({
        id: 'variants',
        label: tr('변형', 'Variants'),
        build(panel) {
          for (const v of p.variants) {
            panel.append(heading(v.name), kvTable([[tr('제작 허용', 'Allow fabrication'), v.allowFabrication]]))
            if (v.variations.length) panel.append(list(v.variations.map((x) => [x.designator, `${x.kind}${x.alternate ? ` → ${x.alternate}` : ''}`] as [string, string])))
            if (v.params.length) panel.append(list(v.params.map((x) => [`${x.designator} · ${x.name}`, x.value] as [string, string])))
          }
        }
      })
  }
  if (p.outputGroups.length)
    tabs.push({
      id: 'outputs',
      label: tr('출력', 'Outputs'),
      build(panel) {
        for (const g of p.outputGroups) panel.append(heading(`${g.name} (${g.outputs.length})`), list(g.outputs.map((o) => [`${o.type}${o.name && o.name !== o.type ? ` · ${o.name}` : ''}`, o.document] as [string, string])))
      }
    })
  tabs.push({
    id: 'settings',
    label: tr('설정', 'Settings'),
    build(panel) {
      panel.append(pageNote(tr(`섹션 ${p.ini.length}개 (INI 원문 값)`, `${p.ini.length} sections (raw INI values)`)))
      for (const s of p.ini.slice(0, 400)) {
        const d = h('details')
        d.append(h('summary', undefined, `[${s.name}] · ${s.entries.length}`), kvTable(s.entries.slice(0, 2000)))
        panel.append(d)
      }
    }
  })
  createPage(ctx, tabs)
  toolbar.info(
    [kind === 'outjob' ? tr('Altium 출력 작업', 'Altium output job') : tr('Altium 프로젝트', 'Altium project'), kind === 'project' ? tr(`문서 ${p.documents.length}개`, `${p.documents.length} documents`) : tr(`출력 ${p.outputGroups.reduce((n, g) => n + g.outputs.length, 0)}개`, `${p.outputGroups.reduce((n, g) => n + g.outputs.length, 0)} outputs`), formatBytes(ctx.bytes.byteLength)].join(' · ')
  )
  if (kind === 'outjob') return () => void 0
  return companionControls(ctx, () => ctx.rerender?.(), { accept: '.SchDoc,.PcbDoc,.SchLib,.PcbLib,.IntLib,.OutJob,.Harness,.PrjPcbStructure', what: { ko: 'Altium 프로젝트 파일', en: 'Altium project files' } })
}

/** Sheet hierarchy: from a .PrjPcbStructure among the companions, else from the given schematics' sheet symbols. */
async function buildHierarchy(ctx: PreviewContext, p: Project): Promise<HTMLElement> {
  const { tr } = ctx
  const box = h('div')
  const sheets = p.documents.filter((d) => d.kind === 'schematic')
  const children = new Map<string, { file: string; name: string }[]>()
  const base = (s: string) => s.replace(/\\/g, '/').split('/').pop()!.toLowerCase()
  let source = ''
  const structure = companionFiles().find((c) => /\.PrjPcbStructure$/i.test(c.path))
  if (structure) {
    const s = parseStructure(await structure.file.text())
    for (const l of s.links) {
      const k = base(l.parent)
      const a = children.get(k) ?? []
      a.push({ file: l.child, name: l.designator })
      children.set(k, a)
    }
    source = structure.path
  } else {
    for (const d of sheets) {
      const c = findCompanion(d.path)
      if (!c) continue
      try {
        const model = readSchematic(new Uint8Array(await c.file.arrayBuffer()))
        children.set(base(d.path), sheetSymbols(model).map((s) => ({ file: s.file, name: s.name })))
      } catch {
        // unreadable sheet: no children
      }
    }
    source = children.size ? tr('주어진 회로도의 시트 심볼', 'sheet symbols of the given schematics') : ''
  }
  if (!children.size) {
    box.append(pageNote(tr('계층을 보려면 프로젝트 폴더(📁)를 주세요. 문서 목록 순서대로 회로도를 보여 줍니다.', 'Give the project folder (📁) to see the hierarchy. The schematics are listed in project order.')), docButtons(ctx, sheets))
    return box
  }
  const referenced = new Set<string>()
  for (const a of children.values()) for (const c of a) referenced.add(base(c.file))
  const tops = sheets.filter((s) => !referenced.has(base(s.path)))
  const ul = h('ul')
  ul.style.cssText = 'font-size:12.5px;line-height:1.7'
  const add = (parent: HTMLElement, file: string, name: string, depth: number, seen: Set<string>) => {
    const li = h('li')
    const b = h('button', 'fp-prop-btn', name ? `${name} — ${file}` : file)
    b.type = 'button'
    b.disabled = !findCompanion(file)
    b.addEventListener('click', () => void openCompanion(ctx, file))
    li.append(b)
    parent.append(li)
    const kids = children.get(base(file)) ?? []
    if (kids.length && depth < 20 && !seen.has(base(file))) {
      const sub = h('ul')
      const s2 = new Set(seen).add(base(file))
      for (const k of kids) add(sub, k.file, k.name, depth + 1, s2)
      li.append(sub)
    }
  }
  for (const t of tops.length ? tops : sheets.slice(0, 1)) add(ul, t.path, '', 0, new Set())
  box.append(pageNote(tr(`출처: ${source}`, `From ${source}`)), ul)
  return box
}

function structureView(ctx: PreviewContext, text: string): void {
  const { tr, toolbar } = ctx
  const s = parseStructure(text)
  if (!s.top.length && !s.links.length) throw new PreviewError('altium-empty', tr('프로젝트 구조 레코드가 없습니다.', 'No project structure records.'))
  createPage(ctx, [
    {
      id: 'tree',
      label: tr('계층', 'Hierarchy'),
      build(panel) {
        panel.append(heading(tr('최상위 문서', 'Top-level documents')), list(s.top), heading(tr('시트 심볼', 'Sheet symbols')), list(s.links.map((l) => [`${l.parent} → ${l.child}`, l.designator] as [string, string])))
      }
    }
  ])
  toolbar.info([tr('Altium 프로젝트 구조', 'Altium project structure'), tr(`링크 ${s.links.length}개`, `${s.links.length} links`), formatBytes(ctx.bytes.byteLength)].join(' · '))
}

function harnessView(ctx: PreviewContext, text: string): void {
  const { tr, toolbar } = ctx
  const hs = parseHarness(text)
  if (!hs.length) throw new PreviewError('altium-empty', tr('하네스 정의가 없습니다.', 'No harness definitions.'))
  createPage(ctx, [
    {
      id: 'h',
      label: tr('하네스', 'Harnesses'),
      build(panel) {
        for (const x of hs) panel.append(heading(`${x.name} (${x.entries.length})`), list(x.entries))
      }
    }
  ])
  toolbar.info([tr('Altium 하네스 정의', 'Altium harness definitions'), tr(`하네스 ${hs.length}개`, `${hs.length} harness types`), formatBytes(ctx.bytes.byteLength)].join(' · '))
}

