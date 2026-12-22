/** Chemistry: molecules, proteins and docking files — PDB, PDBQT (AutoDock/Vina), Tripos MOL2, MDL molfile
 *  and SD file (V2000/V3000), SMILES lists. Own readers (chem/*), no network, no eval. Views: 3D
 *  (three.js: ball-and-stick, sticks, spacefill, wire, cartoon; colour by element, chain, residue,
 *  secondary structure, B-factor, charge, torsion branch; picking and distance measurement), 2D structure
 *  (SVG from the file's 2D coordinates or our own layout), tables (records with data items, poses, atoms,
 *  residues, chains: sortable, filterable, clickable) and info (formula, weight, counts, header facts).
 *  `.pdb` files that are Microsoft debug databases get a short description instead of a parse error. */
import { decodeText, looksBinary } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, showLoading } from '../core/ui.ts'
import { atomColors, type ColorScheme, rampCss, secondaryStructure } from './chem/colors.ts'
import { depiction, drawSvg } from './chem/depict.ts'
import { composition, prettyFormula, ringCount } from './chem/graph.ts'
import { type Atom, ChemError, type ChemFile, type ChemFormat, isPolymer, isWater, type Molecule, residueKey } from './chem/model.ts'
import { detectFormat, type Loaded, msPdbInfo, readChem, type RecordInfo } from './chem/read.ts'
import { createView3D, type Settings, type Style, type View3D, VIEW3D_CSS } from './chem/view3d.ts'

const CSS = `
.chem-root { position: absolute; inset: 0; }
.chem-pane { position: absolute; inset: 0; overflow: auto; }
.chem-pane[hidden] { display: none; }
.chem-2d { display: flex; flex-direction: column; align-items: center; padding: 12px; box-sizing: border-box; min-height: 100%; }
.chem-2d .chem-svg { color: var(--orca-foreground, #111); max-width: none; flex: none; }
.chem-2d .chem-svg .chem-arom { stroke: currentColor; fill: none; }
.chem-2d .chem-svg text { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
.chem-caption { margin-top: 8px; text-align: center; font-size: 12px; color: var(--orca-muted-foreground, #666); max-width: 100%; word-break: break-all; }
.chem-caption b { color: var(--orca-foreground, #111); font-weight: 600; }
.chem-msg { margin: auto; padding: 24px; text-align: center; color: var(--orca-muted-foreground, #666); }
.chem-table-bar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 8px;
  background: var(--orca-background, #fff); border-bottom: 1px solid var(--orca-border, #ddd); }
.chem-table-bar input, .chem-table-bar select { font: inherit; min-height: 26px; padding: 0 6px; border-radius: var(--orca-radius, 6px);
  border: 1px solid var(--orca-input, var(--orca-border, #ccc)); background: var(--orca-background, #fff); color: inherit; }
.chem-table-bar input { flex: 1 1 160px; min-width: 120px; }
.chem-table-bar .chem-count { color: var(--orca-muted-foreground, #666); font-size: 12px; white-space: nowrap; }
.chem-table { border-collapse: collapse; font-size: 12px; min-width: 100%; }
.chem-table th, .chem-table td { padding: 3px 8px; border-bottom: 1px solid var(--orca-border, #eee); text-align: left; white-space: nowrap; max-width: 360px; overflow: hidden; text-overflow: ellipsis; }
.chem-table th { position: sticky; top: 39px; background: var(--orca-card, #fafafa); cursor: pointer; user-select: none; font-weight: 600; z-index: 1; }
.chem-table th[aria-sort="ascending"]::after { content: " ▲"; font-size: 9px; }
.chem-table th[aria-sort="descending"]::after { content: " ▼"; font-size: 9px; }
.chem-table td.num, .chem-table th.num { text-align: right; font-variant-numeric: tabular-nums; }
.chem-table tbody tr { cursor: pointer; }
.chem-table tbody tr:hover { background: var(--orca-accent, rgba(127,127,127,.12)); }
.chem-table tbody tr.current { background: color-mix(in srgb, var(--orca-primary, #36f) 18%, transparent); }
.chem-table td.err { color: #d33; }
.chem-more { padding: 6px 8px; font-size: 12px; color: var(--orca-muted-foreground, #666); }
.chem-info { padding: 10px 14px; max-width: 900px; font-size: 13px; }
.chem-info h3 { margin: 14px 0 4px; font-size: 13px; color: var(--orca-muted-foreground, #666); }
.chem-info h3:first-child { margin-top: 0; }
.chem-info table { border-collapse: collapse; }
.chem-info td { padding: 2px 10px 2px 0; vertical-align: top; }
.chem-info td:first-child { color: var(--orca-muted-foreground, #666); white-space: nowrap; }
.chem-info .chem-seq { font: 12px/1.5 ui-monospace, Consolas, monospace; word-break: break-all; }
.chem-info .chem-note { margin: 4px 0; padding: 4px 8px; border-radius: 4px; background: var(--orca-muted, rgba(127,127,127,.12)); }
.chem-info ul { margin: 2px 0; padding-left: 18px; }
.chem-facts { padding: 24px; max-width: 640px; margin: 0 auto; }
.chem-facts h2 { font-size: 16px; margin: 0 0 8px; }
.chem-facts table { border-collapse: collapse; margin: 10px 0; }
.chem-facts td { padding: 2px 12px 2px 0; }
.chem-facts td:first-child { color: var(--orca-muted-foreground, #666); }
`

type ViewName = '3d' | '2d' | 'table' | 'info'

const FORMAT_LABEL: Record<ChemFormat, string> = { pdb: 'PDB', pdbqt: 'PDBQT', mol2: 'Tripos MOL2', mol: 'MDL molfile', sdf: 'MDL SD file', smi: 'SMILES' }

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr, bytes } = ctx
  const ms = msPdbInfo(bytes)
  if (ms) return showMsPdb(ctx, ms)
  if (looksBinary(bytes)) {
    throw new PreviewError(
      'chem-binary',
      tr(`이진 파일이라 .${ctx.fileType} 화학 형식(텍스트)으로 읽을 수 없습니다.`, `This is a binary file, so it cannot be read as the .${ctx.fileType} chemistry format (text).`)
    )
  }
  showLoading(ctx.root, tr('분자 구조를 읽는 중…', 'Reading the structure…'))
  await new Promise((r) => setTimeout(r, 0))
  const text = decodeText(bytes).text.replace(/^\uFEFF/, '')
  const format = detectFormat(text, ctx.fileType)
  if (!format) {
    if (/^\s*</.test(text) && ctx.fileType === 'sdf') {
      throw new PreviewError(
        'chem-not-mdl',
        tr('이 .sdf 파일은 XML(Gazebo SDFormat)이라 화학 SD 파일이 아닙니다. 도구 막대의 분야 메뉴에서 "로봇"을 고르세요.', 'This .sdf file is XML (Gazebo SDFormat), not a chemistry SD file. Choose "Robotics" in the Field menu of the toolbar.')
      )
    }
    throw new PreviewError('chem-format', tr(`.${ctx.fileType} 파일의 내용이 알려진 화학 형식(PDB, MOL2, molfile, SMILES)이 아닙니다.`, `The content of this .${ctx.fileType} file is not a known chemistry format (PDB, MOL2, molfile, SMILES).`))
  }
  const status = ctx.root.querySelector('.fp-state > div:last-child')
  const t0 = performance.now()
  let loaded: Loaded
  try {
    loaded = await readChem(text, format, {
      signal: ctx.signal,
      progress: (done, total) => {
        if (status) status.textContent = tr(`읽는 중… ${done.toLocaleString()} / ${total.toLocaleString()}`, `Reading… ${done.toLocaleString('en-US')} / ${total.toLocaleString('en-US')}`)
      }
    })
  } catch (e) {
    if (e instanceof ChemError) throw new PreviewError(e.code, tr(e.ko, e.en))
    throw e
  }
  document.body.dataset.chemReadMs = String(Math.round(performance.now() - t0))
  ctx.signal.throwIfAborted?.()
  return mount(ctx, loaded, format)
}

function showMsPdb(ctx: PreviewContext, info: { version: string; pageSize: number; pages: number }): () => void {
  const { tr } = ctx
  const box = h('div', 'chem-facts')
  box.append(h('style', undefined, CSS))
  box.append(h('h2', undefined, tr('Microsoft 디버그 기호 파일 (Program Database)', 'Microsoft debug symbols (Program Database)')))
  box.append(
    h(
      'p',
      undefined,
      tr(
        '.pdb 확장자는 단백질 구조(Protein Data Bank)와 Windows 프로그램의 디버그 기호 파일이 함께 씁니다. 이 파일은 컴파일러가 만든 디버그 기호 파일이라 분자 구조가 없습니다. 디버거(Visual Studio, WinDbg 등)에서 여세요.',
        "The .pdb suffix is used both by protein structures (Protein Data Bank) and by debug symbol files of Windows programs. This file is a compiler's debug symbol file, so it holds no molecule. Open it with a debugger (Visual Studio, WinDbg …)."
      )
    )
  )
  const t = h('table')
  const rows: [string, string][] = [
    [tr('형식', 'Format'), `Microsoft C/C++ ${info.version}`],
    [tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)]
  ]
  if (info.pageSize) rows.push([tr('페이지 크기', 'Page size'), `${info.pageSize.toLocaleString()} B`])
  if (info.pages) rows.push([tr('페이지 수', 'Pages'), info.pages.toLocaleString()])
  for (const [k, v] of rows) {
    const r = h('tr')
    r.append(h('td', undefined, k), h('td', undefined, v))
    t.append(r)
  }
  box.append(t)
  ctx.root.replaceChildren(box)
  ctx.toolbar.info(tr('Microsoft 디버그 기호 (PDB) · 분자 아님', 'Microsoft debug symbols (PDB) · not a molecule'))
  document.body.dataset.chemFormat = 'mspdb'
  return () => {
    delete document.body.dataset.chemFormat
  }
}

/** Short atom description for tooltips and measurement rows. */
function describe(a: Atom): string {
  const res = a.resName ? ` · ${a.resName}${a.resSeq ? ` ${a.resSeq}${a.iCode}` : ''}${a.chain ? ` ${a.chain}` : ''}` : ''
  return `${a.element}${a.name && a.name !== a.element ? ` ${a.name}` : ''} #${a.serial}${res}`
}

function mount(ctx: PreviewContext, loaded: Loaded, format: ChemFormat): () => void {
  const { tr, toolbar, signal } = ctx
  const { file, records } = loaded
  const root = h('div', 'chem-root')
  root.append(h('style', undefined, CSS + VIEW3D_CSS))
  const panes: Record<ViewName, HTMLElement> = { '3d': h('div', 'chem-pane'), '2d': h('div', 'chem-pane chem-2d'), table: h('div', 'chem-pane'), info: h('div', 'chem-pane') }
  for (const p of Object.values(panes)) {
    p.hidden = true
    root.append(p)
  }
  ctx.root.replaceChildren(root)
  ctx.root.style.overflow = 'hidden'
  document.body.dataset.chemFormat = format
  document.body.dataset.chemRecords = String(records.length)

  // ---- record cache
  const cache = new Map<number, Molecule>()
  const ssCache = new WeakMap<Molecule, Uint8Array>()
  const molAt = (i: number): Molecule => {
    let m = cache.get(i)
    if (!m) {
      m = loaded.load(i)
      cache.set(i, m)
      if (cache.size > 12) cache.delete(cache.keys().next().value!)
    }
    return m
  }
  const ssOf = (m: Molecule) => {
    let s = ssCache.get(m)
    if (!s) ssCache.set(m, (s = secondaryStructure(m, file.sec)))
    return s
  }
  let current = Math.max(0, records.findIndex((r) => !r.error))
  let mol = molAt(current)

  // ---- settings
  const hasPolymer = (m: Molecule) => m.atoms.length > 0 && m.atoms.filter((a) => a.name === 'CA' && isPolymer(a)).length >= 20
  const settings: Settings = { style: 'ballstick', scheme: 'element', water: true, hydrogens: true, labels: false }
  const defaults = (m: Molecule) => {
    if (hasPolymer(m)) {
      settings.style = 'cartoon'
      settings.scheme = file.sec.length ? 'ss' : 'chain'
    } else settings.style = m.atoms.length > 20000 ? 'wire' : 'ballstick'
    if (m.atoms.length > 5000) {
      settings.water = false
      settings.hydrogens = false
    }
  }
  defaults(mol)

  // ---- views available for a molecule
  const heavyCount = (m: Molecule) => m.atoms.reduce((s, a) => s + (a.element !== 'H' ? 1 : 0), 0)
  const can3d = (m: Molecule) => m.dim !== 0 && m.atoms.length > 0
  const can2d = (m: Molecule) => m.atoms.length > 0 && (m.dim === 2 ? m.atoms.length <= 5000 : heavyCount(m) <= 400)
  let view: ViewName = 'info'
  const firstView = (m: Molecule): ViewName => (m.dim === 3 && can3d(m) ? '3d' : can2d(m) ? '2d' : can3d(m) ? '3d' : records.length > 1 ? 'table' : 'info')

  // ---- toolbar
  const viewButtons = new Map<ViewName, HTMLButtonElement>()
  const viewSpec: [ViewName, string, string, string, string][] = [
    ['3d', '3D', '3D', '3D 보기: 돌리기, 원자 고르기, 거리 재기', '3D view: orbit, pick atoms, measure distances'],
    ['2d', '2D', '2D', '2D 구조식', '2D structure drawing'],
    ['table', '표', 'Table', records.length > 1 ? '레코드·원자·잔기 표 (정렬, 거르기)' : '원자·잔기 표 (정렬, 거르기)', records.length > 1 ? 'Records, atoms and residues (sort, filter)' : 'Atoms and residues (sort, filter)'],
    ['info', '정보', 'Info', '분자식, 분자량, 개수, 파일 정보', 'Formula, weight, counts, file facts']
  ]
  for (const [v, ko, en, tko, ten] of viewSpec) {
    const b = toolbar.button({ label: tr(ko, en), title: tr(tko, ten), onClick: () => setView(v) })
    b.dataset.chemView = v
    viewButtons.set(v, b)
  }
  toolbar.separator()

  // record picker
  let recordSelect: HTMLSelectElement | null = null
  const recordLabel = (r: RecordInfo, i: number) => {
    const pose = r.affinity !== undefined ? ` (${r.affinity.toFixed(1)} kcal/mol)` : ''
    return `${i + 1}. ${r.name || '—'}${pose}`.slice(0, 80)
  }
  const recordControls: HTMLElement[] = []
  if (records.length > 1) {
    const prev = toolbar.button({ label: '◀', title: tr('이전 레코드', 'Previous record'), onClick: () => go(current - 1) })
    if (records.length <= 5000) {
      recordSelect = toolbar.select(
        tr('레코드 / 모델', 'Record / model'),
        records.map((r, i) => ({ value: String(i), label: recordLabel(r, i) })),
        (v) => go(Number(v))
      )
      recordSelect.dataset.chemRecord = '1'
      recordSelect.style.maxWidth = ctx.compact ? '42vw' : '280px'
      recordControls.push(recordSelect)
    }
    const next = toolbar.button({ label: '▶', title: tr('다음 레코드', 'Next record'), onClick: () => go(current + 1) })
    recordControls.push(prev, next)
    toolbar.separator()
  }

  // 3D controls
  const styleOptions = (): { value: Style; label: string }[] => [
    ...(hasPolymer(mol) ? [{ value: 'cartoon' as Style, label: tr('만화 (리본)', 'Cartoon') }] : []),
    { value: 'ballstick', label: tr('공-막대', 'Ball & stick') },
    { value: 'sticks', label: tr('막대', 'Sticks') },
    { value: 'spacefill', label: tr('공간 채움 (반데르발스)', 'Spacefill (VDW)') },
    { value: 'wire', label: tr('선', 'Wire') }
  ]
  const ctl3d: HTMLElement[] = []
  const styleSelect = toolbar.select(tr('표현 방식', 'Style'), styleOptions(), (v) => {
    settings.style = v as Style
    refresh3d(true)
  })
  styleSelect.dataset.chemStyle = '1'
  ctl3d.push(styleSelect)
  const schemeOptions = (): { value: ColorScheme; label: string }[] => {
    const out: { value: ColorScheme; label: string }[] = [{ value: 'element', label: tr('원소 색', 'Colour: element') }]
    if (mol.atoms.some((a) => a.chain)) out.push({ value: 'chain', label: tr('사슬 색', 'Colour: chain') })
    if (mol.atoms.some((a) => isPolymer(a))) out.push({ value: 'residue', label: tr('잔기 색', 'Colour: residue') }, { value: 'ss', label: tr('2차 구조 색', 'Colour: secondary structure') })
    if (mol.atoms.some((a) => Number.isFinite(a.bfactor) && a.bfactor !== 0)) out.push({ value: 'bfactor', label: tr('B-인자 색', 'Colour: B-factor') })
    if (mol.atoms.some((a) => Number.isFinite(a.partial) || a.charge)) out.push({ value: 'charge', label: tr('전하 색', 'Colour: charge') })
    if (mol.branches?.length) out.push({ value: 'branch', label: tr('비틀림 가지 색', 'Colour: torsion branch') })
    return out
  }
  const schemeSelect = toolbar.select(tr('색 기준', 'Colour by'), schemeOptions(), (v) => {
    settings.scheme = v as ColorScheme
    refresh3d(true)
  })
  schemeSelect.dataset.chemScheme = '1'
  ctl3d.push(schemeSelect)
  const toggle = (label: string, title: string, get: () => boolean, set: (on: boolean) => void, data: string) => {
    const b = toolbar.button({
      label,
      title,
      onClick: () => {
        set(!get())
        b.setAttribute('aria-pressed', String(get()))
      }
    })
    b.setAttribute('aria-pressed', String(get()))
    b.dataset.chemToggle = data
    ctl3d.push(b)
    return b
  }
  const waterBtn = toggle(tr('물', 'Water'), tr('물 분자 보이기', 'Show water molecules'), () => settings.water, (on) => ((settings.water = on), refresh3d(true)), 'water')
  const hBtn = toggle('H', tr('수소 보이기', 'Show hydrogens'), () => settings.hydrogens, (on) => ((settings.hydrogens = on), refresh3d(true)), 'hydrogens')
  toggle(tr('이름표', 'Labels'), tr('원자·잔기 이름표', 'Atom and residue labels'), () => settings.labels, (on) => ((settings.labels = on), refresh3d(true)), 'labels')
  let measuring = false
  const measureBtn = toggle('📏', tr('거리 재기: 원자 두 개를 누르세요', 'Measure: click two atoms'), () => measuring, (on) => {
    measuring = on
    view3d?.setMeasure(on)
  }, 'measure')
  const fitBtn = toolbar.button({ label: '⤢', title: tr('화면에 맞추기 (F)', 'Fit to view (F)'), onClick: () => view3d?.fit() })
  ctl3d.push(fitBtn)
  void measureBtn

  // ---- 3D view (created on first use)
  let view3d: View3D | null = null
  let webglFailed = ''
  let legend: HTMLElement | null = null
  const ensure3d = (): View3D | null => {
    if (view3d || webglFailed) return view3d
    try {
      view3d = createView3D(ctx, panes['3d'], {
        onPick: (atom) => {
          if (atom !== null) document.body.dataset.chemPicked = String(atom)
        },
        describe,
        info: atomInfo
      })
      legend = h('div', 'chem-legend')
      view3d.stage.append(legend)
    } catch (e) {
      if (!(e instanceof PreviewError)) throw e
      webglFailed = e.hint ?? e.message
      panes['3d'].replaceChildren(h('div', 'chem-msg', webglFailed))
    }
    return view3d
  }
  const atomInfo = (a: Atom, m: Molecule): [string, string][] => {
    const rows: [string, string][] = [[tr('원소', 'Element'), a.element === '?' ? '?' : a.element]]
    if (a.name && a.name !== a.element) rows.push([tr('이름', 'Name'), a.name])
    rows.push([tr('번호', 'Serial'), String(a.serial)])
    if (a.resName) rows.push([tr('잔기', 'Residue'), `${a.resName} ${a.resSeq}${a.iCode}`])
    if (a.chain) rows.push([tr('사슬', 'Chain'), a.chain])
    if (a.altLoc) rows.push(['altLoc', a.altLoc])
    rows.push([tr('좌표', 'Coordinates'), `${a.x.toFixed(3)}, ${a.y.toFixed(3)}, ${a.z.toFixed(3)}`])
    if (a.charge) rows.push([tr('형식 전하', 'Formal charge'), signed(a.charge)])
    if (Number.isFinite(a.partial)) rows.push([tr('부분 전하', 'Partial charge'), a.partial.toFixed(3)])
    if (a.type) rows.push([tr('원자 유형', 'Atom type'), a.type])
    if (a.isotope) rows.push([tr('동위원소', 'Isotope'), String(a.isotope)])
    if (Number.isFinite(a.occupancy)) rows.push([tr('점유율', 'Occupancy'), a.occupancy.toFixed(2)])
    if (Number.isFinite(a.bfactor)) rows.push([tr('B-인자', 'B-factor'), a.bfactor.toFixed(2)])
    if (a.branch >= 0 && m.branches) rows.push([tr('비틀림 가지', 'Torsion branch'), a.branch === 0 ? 'ROOT' : `BRANCH ${m.branches[a.branch]?.from ?? '?'} ${m.branches[a.branch]?.to ?? '?'}`])
    return rows
  }
  const updateLegend = (info: ReturnType<typeof atomColors>['info']) => {
    if (!legend) return
    legend.replaceChildren()
    if (info.range) {
      const ramp = h('div', 'ramp')
      ramp.style.background = rampCss()
      const ends = h('div', 'ends')
      ends.append(h('span', undefined, fmt(info.range[0])), h('span', undefined, fmt(info.range[1])))
      legend.append(h('div', undefined, settings.scheme === 'bfactor' ? tr('B-인자', 'B-factor') : tr('전하', 'Charge')), ramp, ends)
    }
    for (const [label, c] of info.legend) {
      const row = h('div', 'row')
      const sw = h('span', 'sw')
      sw.style.background = `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`
      row.append(sw, h('span', undefined, label))
      legend.append(row)
    }
    legend.hidden = !legend.childElementCount
  }
  const refresh3d = (keepCamera: boolean) => {
    if (view !== '3d') return
    const v = ensure3d()
    if (!v) return
    const ss = ssOf(mol)
    const { colors, info } = atomColors(mol, settings.scheme, ss)
    v.show(mol, ss, colors, settings, keepCamera)
    updateLegend(info)
    document.body.dataset.chemStyle = settings.style
    document.body.dataset.chemScheme = settings.scheme
  }
  const sync3dControls = () => {
    const sopts = styleOptions()
    if (!sopts.some((o) => o.value === settings.style)) settings.style = sopts[0].value
    styleSelect.replaceChildren(...sopts.map((o) => Object.assign(h('option', undefined, o.label), { value: o.value })))
    styleSelect.value = settings.style
    const copts = schemeOptions()
    if (!copts.some((o) => o.value === settings.scheme)) settings.scheme = 'element'
    schemeSelect.replaceChildren(...copts.map((o) => Object.assign(h('option', undefined, o.label), { value: o.value })))
    schemeSelect.value = settings.scheme
    waterBtn.hidden = !mol.atoms.some(isWater)
    hBtn.hidden = !mol.atoms.some((a) => a.element === 'H')
    waterBtn.setAttribute('aria-pressed', String(settings.water))
    hBtn.setAttribute('aria-pressed', String(settings.hydrogens))
  }

  // ---- 2D
  let scale2d = 0
  const render2d = () => {
    const pane = panes['2d']
    pane.replaceChildren()
    if (!can2d(mol)) {
      pane.append(h('div', 'chem-msg', mol.atoms.length ? tr('원자가 너무 많아 2D 구조식을 그리지 않습니다. 3D 보기를 쓰세요.', 'Too many atoms for a 2D drawing. Use the 3D view.') : tr('이 레코드에는 그릴 원자가 없습니다.', 'This record has no atoms to draw.')))
      return
    }
    const d = depiction(mol, mol.dim === 2)
    const avail = Math.max(200, pane.clientWidth - 24)
    const availH = Math.max(160, pane.clientHeight - 70)
    const fitScale = Math.max(8, Math.min(40, avail / (d.width + 1.8), availH / (d.height + 1.8)))
    const svg = drawSvg(d, scale2d || fitScale)
    svg.setAttribute('aria-label', tr(`2D 구조식: ${mol.name}`, `2D structure: ${mol.name}`))
    pane.append(svg)
    const cap = h('div', 'chem-caption')
    const c = composition(mol.atoms, format === 'mol' || format === 'sdf' || format === 'smi')
    cap.append(h('b', undefined, mol.name || ''), ` ${prettyFormula(c.formula)} · ${c.weight.toFixed(2)} g/mol`)
    if (mol.source) cap.append(h('div', undefined, mol.source))
    if (mol.dim === 3) cap.append(h('div', undefined, tr('3D 좌표에서 결합 그래프로 그린 2D 구조식', '2D drawing computed from the bond graph of 3D coordinates')))
    pane.append(cap)
  }
  panes['2d'].addEventListener(
    'wheel',
    (e) => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      const svg = panes['2d'].querySelector('svg')
      const cur = scale2d || Number(svg?.getAttribute('width')) / Number((svg?.getAttribute('viewBox') ?? '0 0 1 1').split(' ')[2]) * 34 || 34
      scale2d = Math.max(6, Math.min(120, cur * Math.exp(-e.deltaY * 0.002)))
      render2d()
    },
    { passive: false, signal }
  )

  // ---- tables
  type Col<T> = { key: string; label: string; num?: boolean; get: (r: T) => string | number }
  let tableKind = ''
  let filterText = ''
  const sortState = new Map<string, { key: string; dir: 1 | -1 }>()
  const MAX_ROWS = 1000
  function table<T>(kind: string, cols: Col<T>[], rows: T[], onRow: (r: T, i: number) => void, isCurrent?: (r: T) => boolean, rowClass?: (r: T) => string): HTMLElement {
    const wrap = h('div')
    const t = h('table', 'chem-table')
    t.dataset.kind = kind
    const thead = h('thead')
    const hr = h('tr')
    const sort = sortState.get(kind)
    for (const c of cols) {
      const th = h('th', c.num ? 'num' : undefined, c.label)
      th.dataset.key = c.key
      if (sort?.key === c.key) th.setAttribute('aria-sort', sort.dir > 0 ? 'ascending' : 'descending')
      th.addEventListener('click', () => {
        const s = sortState.get(kind)
        sortState.set(kind, { key: c.key, dir: s?.key === c.key ? (-s.dir as 1 | -1) : 1 })
        renderTable()
      })
      hr.append(th)
    }
    thead.append(hr)
    t.append(thead)
    const q = filterText.trim().toLowerCase()
    let list = rows.map((r, i) => ({ r, i }))
    if (q) list = list.filter(({ r }) => cols.some((c) => String(c.get(r)).toLowerCase().includes(q)))
    if (sort) {
      const col = cols.find((c) => c.key === sort.key)
      if (col) {
        list.sort((a, b) => {
          const x = col.get(a.r)
          const y = col.get(b.r)
          const xn = typeof x === 'number' ? x : NaN
          const yn = typeof y === 'number' ? y : NaN
          if (col.num || (!Number.isNaN(xn) && !Number.isNaN(yn))) {
            const xx = Number.isFinite(xn) ? xn : Infinity
            const yy = Number.isFinite(yn) ? yn : Infinity
            return (xx - yy) * sort.dir || a.i - b.i
          }
          return String(x).localeCompare(String(y), undefined, { numeric: true }) * sort.dir || a.i - b.i
        })
      }
    }
    const tbody = h('tbody')
    for (const { r, i } of list.slice(0, MAX_ROWS)) {
      const tr_ = h('tr')
      tr_.dataset.index = String(i)
      if (isCurrent?.(r)) tr_.classList.add('current')
      const extra = rowClass?.(r)
      for (const c of cols) {
        const v = c.get(r)
        const td = h('td', [c.num ? 'num' : '', extra && c.key === 'name' ? extra : ''].filter(Boolean).join(' ') || undefined, typeof v === 'number' ? (Number.isFinite(v) ? fmt(v) : '') : v)
        td.title = String(v)
        tr_.append(td)
      }
      tr_.addEventListener('click', () => onRow(r, i))
      tbody.append(tr_)
    }
    t.append(tbody)
    wrap.append(t)
    const count = panes.table.querySelector('.chem-count')
    if (count) count.textContent = q ? tr(`${list.length.toLocaleString()} / ${rows.length.toLocaleString()}행`, `${list.length.toLocaleString('en-US')} of ${rows.length.toLocaleString('en-US')} rows`) : tr(`${rows.length.toLocaleString()}행`, `${rows.length.toLocaleString('en-US')} rows`)
    if (list.length > MAX_ROWS) wrap.append(h('div', 'chem-more', tr(`처음 ${MAX_ROWS.toLocaleString()}행만 보여 줍니다. 거르기로 좁히세요.`, `Showing the first ${MAX_ROWS.toLocaleString('en-US')} rows. Filter to narrow down.`)))
    return wrap
  }

  const tableKinds = (): { value: string; label: string }[] => {
    const out: { value: string; label: string }[] = []
    if (records.length > 1) out.push({ value: 'records', label: records.some((r) => r.affinity !== undefined) ? tr('자세 (도킹 결과)', 'Poses (docking results)') : format === 'pdb' ? tr('모델', 'Models') : tr('레코드 / 분자', 'Records / molecules') })
    out.push({ value: 'atoms', label: tr('원자', 'Atoms') })
    if (mol.atoms.some((a) => a.resName)) out.push({ value: 'residues', label: tr('잔기', 'Residues') })
    if (mol.atoms.some((a) => a.chain)) out.push({ value: 'chains', label: tr('사슬', 'Chains') })
    if (mol.bonds.length) out.push({ value: 'bonds', label: tr('결합', 'Bonds') })
    if (mol.props.length) out.push({ value: 'props', label: tr('데이터 항목', 'Data items') })
    return out
  }
  // data item columns of SD files: the most common item names
  const dataCols = (() => {
    const freq = new Map<string, number>()
    for (const r of records.slice(0, 5000)) for (const [k] of r.props) if (!['program', 'comment', 'atoms (header)', 'bonds (header)', 'mol_type', 'charge_type', 'substructures (header)', 'substructures'].includes(k)) freq.set(k, (freq.get(k) ?? 0) + 1)
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k)
  })()
  const recordCols = (): Col<RecordInfo>[] => {
    const cols: Col<RecordInfo>[] = [
      { key: 'idx', label: '#', num: true, get: (r) => records.indexOf(r) + 1 },
      { key: 'name', label: tr('이름', 'Name'), get: (r) => (r.error ? `${r.name} — ${tr(r.error[0], r.error[1])}` : r.name) }
    ]
    if (records.some((r) => r.affinity !== undefined)) {
      cols.push({ key: 'affinity', label: tr('결합 에너지 (kcal/mol)', 'Affinity (kcal/mol)'), num: true, get: (r) => r.affinity ?? NaN })
      cols.push({ key: 'rmsdlb', label: 'RMSD l.b.', num: true, get: (r) => r.rmsdLb ?? NaN })
      cols.push({ key: 'rmsdub', label: 'RMSD u.b.', num: true, get: (r) => r.rmsdUb ?? NaN })
    }
    cols.push(
      { key: 'formula', label: tr('분자식', 'Formula'), get: (r) => r.formula },
      { key: 'mw', label: tr('분자량', 'MW'), num: true, get: (r) => r.weight },
      { key: 'atoms', label: tr('원자', 'Atoms'), num: true, get: (r) => r.atoms },
      { key: 'bonds', label: tr('결합', 'Bonds'), num: true, get: (r) => r.bonds },
      { key: 'rings', label: tr('고리', 'Rings'), num: true, get: (r) => r.rings }
    )
    if (records.some((r) => r.charge)) cols.push({ key: 'charge', label: tr('전하', 'Charge'), num: true, get: (r) => r.charge })
    if (format === 'smi') cols.push({ key: 'smiles', label: 'SMILES', get: (r) => r.smiles ?? '' })
    for (const k of dataCols) cols.push({ key: `d:${k}`, label: k, get: (r) => numOrText(r.props.find((p) => p[0] === k)?.[1] ?? '') })
    return cols
  }
  const atomCols = (): Col<Atom>[] => {
    const cols: Col<Atom>[] = [
      { key: 'serial', label: tr('번호', 'Serial'), num: true, get: (a) => a.serial },
      { key: 'name', label: tr('이름', 'Name'), get: (a) => a.name },
      { key: 'element', label: tr('원소', 'Element'), get: (a) => a.element }
    ]
    if (mol.atoms.some((a) => a.resName)) cols.push({ key: 'res', label: tr('잔기', 'Residue'), get: (a) => a.resName }, { key: 'seq', label: tr('잔기 번호', 'Res #'), num: true, get: (a) => a.resSeq })
    if (mol.atoms.some((a) => a.chain)) cols.push({ key: 'chain', label: tr('사슬', 'Chain'), get: (a) => a.chain })
    cols.push({ key: 'x', label: 'x', num: true, get: (a) => a.x }, { key: 'y', label: 'y', num: true, get: (a) => a.y }, { key: 'z', label: 'z', num: true, get: (a) => a.z })
    if (mol.atoms.some((a) => a.charge)) cols.push({ key: 'charge', label: tr('형식 전하', 'Charge'), num: true, get: (a) => a.charge })
    if (mol.atoms.some((a) => Number.isFinite(a.partial))) cols.push({ key: 'partial', label: tr('부분 전하', 'Partial'), num: true, get: (a) => a.partial })
    if (mol.atoms.some((a) => a.type)) cols.push({ key: 'type', label: tr('유형', 'Type'), get: (a) => a.type })
    if (mol.atoms.some((a) => Number.isFinite(a.occupancy))) cols.push({ key: 'occ', label: tr('점유율', 'Occ.'), num: true, get: (a) => a.occupancy })
    if (mol.atoms.some((a) => Number.isFinite(a.bfactor))) cols.push({ key: 'b', label: 'B', num: true, get: (a) => a.bfactor })
    if (mol.atoms.some((a) => a.hCount)) cols.push({ key: 'h', label: tr('수소', 'H'), num: true, get: (a) => a.hCount })
    return cols
  }
  interface Residue { key: string; name: string; seq: number; iCode: string; chain: string; atoms: number; first: number; kind: string }
  const residuesOf = (m: Molecule): Residue[] => {
    const map = new Map<string, Residue>()
    m.atoms.forEach((a, i) => {
      const k = residueKey(a)
      let r = map.get(k)
      if (!r) map.set(k, (r = { key: k, name: a.resName, seq: a.resSeq, iCode: a.iCode, chain: a.chain, atoms: 0, first: i, kind: isWater(a) ? tr('물', 'water') : isPolymer(a) ? tr('중합체', 'polymer') : tr('리간드/이온', 'ligand/ion') }))
      r.atoms++
      if (a.name === 'CA') r.first = i
    })
    return [...map.values()]
  }
  interface Chain { id: string; residues: number; atoms: number; polymer: number; ligands: number; waters: number; seq: number }
  const chainsOf = (m: Molecule): Chain[] => {
    const map = new Map<string, Chain>()
    for (const r of residuesOf(m)) {
      let c = map.get(r.chain)
      if (!c) map.set(r.chain, (c = { id: r.chain, residues: 0, atoms: 0, polymer: 0, ligands: 0, waters: 0, seq: file.seqres.get(r.chain)?.length ?? 0 }))
      c.residues++
      c.atoms += r.atoms
      if (r.kind === tr('물', 'water')) c.waters++
      else if (r.kind === tr('중합체', 'polymer')) c.polymer++
      else c.ligands++
    }
    return [...map.values()]
  }
  const selectAtom = (i: number) => {
    setView('3d')
    if (!view3d) return
    const p = view3d.project(i)
    if (!p) return
    const r = view3d.canvas.getBoundingClientRect()
    const opts = { clientX: r.left + p[0], clientY: r.top + p[1], bubbles: true, pointerId: 1, pointerType: 'mouse' }
    view3d.canvas.dispatchEvent(new PointerEvent('pointerdown', opts))
    view3d.canvas.dispatchEvent(new PointerEvent('pointerup', opts))
  }
  function renderTable(): void {
    const pane = panes.table
    const kinds = tableKinds()
    if (!kinds.some((k) => k.value === tableKind)) tableKind = kinds[0].value
    let bar = pane.querySelector<HTMLElement>('.chem-table-bar')
    if (!bar) {
      bar = h('div', 'chem-table-bar')
      const kindSel = h('select')
      kindSel.dataset.chemTable = '1'
      kindSel.setAttribute('aria-label', tr('표 종류', 'Table'))
      kindSel.addEventListener('change', () => {
        tableKind = kindSel.value
        renderTable()
      })
      const input = h('input')
      input.type = 'search'
      input.placeholder = tr('거르기 (이름, 분자식, 값…)', 'Filter (name, formula, value…)')
      input.setAttribute('aria-label', tr('거르기', 'Filter'))
      input.dataset.chemFilter = '1'
      input.addEventListener('input', () => {
        filterText = input.value
        renderTable()
      })
      bar.append(kindSel, input, h('span', 'chem-count'))
      pane.append(bar)
    }
    const kindSel = bar.querySelector('select')!
    kindSel.replaceChildren(...kinds.map((k) => Object.assign(h('option', undefined, k.label), { value: k.value })))
    kindSel.value = tableKind
    pane.querySelector('.chem-table-body')?.remove()
    const body = h('div', 'chem-table-body')
    if (tableKind === 'records') {
      body.append(table('records', recordCols(), records, (_r, i) => (go(i), setView(firstView(mol))), (r) => records.indexOf(r) === current, (r) => (r.error ? 'err' : '')))
    } else if (tableKind === 'atoms') {
      body.append(table('atoms', atomCols(), mol.atoms, (_a, i) => selectAtom(i)))
    } else if (tableKind === 'residues') {
      const cols: Col<Residue>[] = [
        { key: 'chain', label: tr('사슬', 'Chain'), get: (r) => r.chain },
        { key: 'name', label: tr('잔기', 'Residue'), get: (r) => r.name },
        { key: 'seq', label: tr('번호', 'Number'), num: true, get: (r) => r.seq },
        { key: 'icode', label: tr('삽입 코드', 'iCode'), get: (r) => r.iCode },
        { key: 'kind', label: tr('종류', 'Kind'), get: (r) => r.kind },
        { key: 'atoms', label: tr('원자', 'Atoms'), num: true, get: (r) => r.atoms }
      ]
      body.append(table('residues', cols, residuesOf(mol), (r) => selectAtom(r.first)))
    } else if (tableKind === 'chains') {
      const cols: Col<Chain>[] = [
        { key: 'id', label: tr('사슬', 'Chain'), get: (c) => c.id || '—' },
        { key: 'res', label: tr('잔기', 'Residues'), num: true, get: (c) => c.residues },
        { key: 'poly', label: tr('중합체 잔기', 'Polymer residues'), num: true, get: (c) => c.polymer },
        { key: 'lig', label: tr('리간드/이온', 'Ligands/ions'), num: true, get: (c) => c.ligands },
        { key: 'wat', label: tr('물', 'Waters'), num: true, get: (c) => c.waters },
        { key: 'atoms', label: tr('원자', 'Atoms'), num: true, get: (c) => c.atoms },
        { key: 'seqres', label: 'SEQRES', num: true, get: (c) => c.seq || NaN }
      ]
      body.append(table('chains', cols, chainsOf(mol), () => setView('3d')))
    } else if (tableKind === 'bonds') {
      type B = { a: number; b: number; order: number; label?: string; len: number }
      const rows: B[] = mol.bonds.map((b) => ({ ...b, len: Math.hypot(mol.atoms[b.a].x - mol.atoms[b.b].x, mol.atoms[b.a].y - mol.atoms[b.b].y, mol.atoms[b.a].z - mol.atoms[b.b].z) }))
      const cols: Col<B>[] = [
        { key: 'a', label: tr('원자 1', 'Atom 1'), get: (b) => describe(mol.atoms[b.a]) },
        { key: 'b', label: tr('원자 2', 'Atom 2'), get: (b) => describe(mol.atoms[b.b]) },
        { key: 'order', label: tr('차수', 'Order'), get: (b) => b.label ?? (b.order === 4 ? tr('방향족', 'aromatic') : String(b.order)) },
        ...(mol.dim === 3 ? [{ key: 'len', label: tr('길이 (Å)', 'Length (Å)'), num: true, get: (b: B) => b.len }] : [])
      ]
      body.append(table('bonds', cols, rows, (b) => selectAtom(b.a)))
    } else {
      const cols: Col<[string, string]>[] = [
        { key: 'k', label: tr('항목', 'Item'), get: (p) => p[0] },
        { key: 'v', label: tr('값', 'Value'), get: (p) => p[1] }
      ]
      body.append(table('props', cols, mol.props, () => undefined))
    }
    pane.append(body)
  }

  // ---- info
  const renderInfo = () => {
    const pane = panes.info
    const box = h('div', 'chem-info')
    const section = (title: string, rows: [string, string][]) => {
      if (!rows.length) return
      box.append(h('h3', undefined, title))
      const t = h('table')
      for (const [k, v] of rows) {
        const r = h('tr')
        r.append(h('td', undefined, k), h('td', undefined, v))
        t.append(r)
      }
      box.append(t)
    }
    const implicit = format === 'mol' || format === 'sdf' || format === 'smi'
    const c = composition(mol.atoms, implicit)
    const rec = records[current]
    const fileRows: [string, string][] = [
      [tr('형식', 'Format'), FORMAT_LABEL[format]],
      [tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)]
    ]
    if (records.length > 1 || file.totalRecords > 1) fileRows.push([format === 'pdb' ? tr('모델', 'Models') : records.some((r) => r.affinity !== undefined) ? tr('자세', 'Poses') : tr('레코드', 'Records'), file.totalRecords > records.length ? `${records.length.toLocaleString()} / ${file.totalRecords.toLocaleString()}` : records.length.toLocaleString()])
    const readMs = document.body.dataset.chemReadMs
    if (readMs) fileRows.push([tr('읽은 시간', 'Read in'), `${readMs} ms`])
    for (const [ko, en, v] of file.facts) fileRows.push([tr(ko, en), v])
    section(tr('파일', 'File'), fileRows)
    for (const [ko, en] of file.notes) box.append(h('div', 'chem-note', tr(ko, en)))
    const hd = file.header
    section(
      tr('머리말', 'Header'),
      ([
        [tr('분류', 'Classification'), hd.classification],
        [tr('날짜', 'Date'), hd.date],
        ['ID', hd.idCode],
        [tr('제목', 'Title'), hd.title],
        [tr('화합물', 'Compound'), hd.compound],
        [tr('출처', 'Source'), hd.source],
        [tr('키워드', 'Keywords'), hd.keywds],
        [tr('실험 방법', 'Method'), hd.expdta],
        [tr('분해능', 'Resolution'), hd.resolution]
      ] as [string, string][]).filter(([, v]) => v)
    )
    if (file.cell) {
      const cl = file.cell
      section(tr('단위 세포 (CRYST1)', 'Unit cell (CRYST1)'), [
        ['a, b, c (Å)', `${cl.a.toFixed(3)}, ${cl.b.toFixed(3)}, ${cl.c.toFixed(3)}`],
        ['α, β, γ (°)', `${cl.alpha.toFixed(2)}, ${cl.beta.toFixed(2)}, ${cl.gamma.toFixed(2)}`],
        [tr('공간군', 'Space group'), cl.group],
        ['Z', cl.z]
      ])
    }
    const molRows: [string, string][] = [
      [tr('이름', 'Name'), mol.name || '—'],
      [tr('분자식 (Hill)', 'Formula (Hill)'), prettyFormula(c.formula) + (implicit ? '' : mol.atoms.some((a) => a.element === 'H') ? '' : tr(' (파일에 수소 없음)', ' (no hydrogens in the file)'))],
      [tr('분자량', 'Molecular weight'), `${c.weight.toFixed(3)} g/mol`],
      [tr('원자', 'Atoms'), tr(`${mol.atoms.length.toLocaleString()} (무거운 원자 ${c.heavy.toLocaleString()}, 수소 ${c.hydrogens.toLocaleString()}${implicit ? ' — 암시적 수소 포함' : ''})`, `${mol.atoms.length.toLocaleString('en-US')} (heavy ${c.heavy.toLocaleString('en-US')}, hydrogens ${c.hydrogens.toLocaleString('en-US')}${implicit ? ' incl. implicit' : ''})`)],
      [tr('결합', 'Bonds'), `${mol.bonds.length.toLocaleString()}${mol.perceived ? tr(' (거리로 추정)', ' (perceived from distances)') : ''}`],
      [tr('고리', 'Rings'), String(ringCount(mol.atoms.length, mol.bonds))],
      [tr('알짜 전하 (형식)', 'Net formal charge'), signed(c.charge)]
    ]
    if (Number.isFinite(c.partial)) molRows.push([tr('부분 전하 합', 'Sum of partial charges'), c.partial.toFixed(3)])
    molRows.push([tr('좌표', 'Coordinates'), mol.dim === 3 ? '3D' : mol.dim === 2 ? '2D' : tr('없음 (그래프만)', 'none (graph only)')])
    const stereo = mol.atoms.filter((a) => a.chiral).length
    if (stereo) molRows.push([tr('입체 표시 원자', 'Stereo-tagged atoms'), String(stereo)])
    if (mol.source) molRows.push(['SMILES', mol.source])
    if (rec?.affinity !== undefined) molRows.push([tr('Vina 결합 에너지', 'Vina affinity'), `${rec.affinity.toFixed(2)} kcal/mol (RMSD ${rec.rmsdLb?.toFixed(3)} / ${rec.rmsdUb?.toFixed(3)})`])
    if (mol.torsdof !== undefined) molRows.push(['TORSDOF', String(mol.torsdof)])
    const res = mol.atoms.some((a) => a.resName) ? residuesOf(mol) : []
    if (res.length) {
      const polymer = res.filter((r) => r.kind === tr('중합체', 'polymer')).length
      const waters = res.filter((r) => r.kind === tr('물', 'water')).length
      const ligands = res.filter((r) => r.kind === tr('리간드/이온', 'ligand/ion'))
      molRows.push([tr('사슬', 'Chains'), String(new Set(mol.atoms.map((a) => a.chain)).size)])
      molRows.push([tr('잔기', 'Residues'), tr(`${res.length.toLocaleString()} (중합체 ${polymer}, 물 ${waters}, 리간드/이온 ${ligands.length})`, `${res.length.toLocaleString('en-US')} (polymer ${polymer}, water ${waters}, ligands/ions ${ligands.length})`)])
      if (ligands.length) molRows.push([tr('리간드/이온', 'Ligands/ions'), ligands.slice(0, 30).map((l) => `${l.name} ${l.chain}${l.seq}`).join(', ') + (ligands.length > 30 ? ' …' : '')])
      const ss = file.sec
      if (ss.length) molRows.push([tr('2차 구조', 'Secondary structure'), tr(`나선 ${ss.filter((s) => s.kind === 'helix').length}, 병풍 가닥 ${ss.filter((s) => s.kind === 'sheet').length}`, `${ss.filter((s) => s.kind === 'helix').length} helices, ${ss.filter((s) => s.kind === 'sheet').length} strands`)])
    }
    section(records.length > 1 ? tr(`분자 (${current + 1}번째)`, `Molecule (record ${current + 1})`) : tr('분자', 'Molecule'), molRows)
    if (mol.warnings.length) for (const w of mol.warnings) box.append(h('div', 'chem-note', w))
    if (mol.branches?.length) {
      box.append(h('h3', undefined, tr('비틀림 트리 (ROOT/BRANCH)', 'Torsion tree (ROOT/BRANCH)')))
      const ul = h('ul')
      mol.branches.forEach((b, i) => {
        const name = (serial: number) => {
          const a = mol.atoms.find((x) => x.serial === serial)
          return a ? `${a.name || a.element}(${serial})` : String(serial)
        }
        const li = h('li', undefined, `${'  '.repeat(b.depth)}${i === 0 ? 'ROOT' : `BRANCH ${name(b.from)} → ${name(b.to)}`} · ${tr(`원자 ${b.atoms}개`, `${b.atoms} atoms`)}`)
        li.style.marginLeft = `${b.depth * 14}px`
        ul.append(li)
      })
      box.append(ul)
    }
    const dataRows = mol.props.filter(([k]) => !['atoms (header)', 'bonds (header)'].includes(k)).map(([k, v]) => [k, v.length > 400 ? `${v.slice(0, 400)}…` : v] as [string, string])
    section(format === 'sdf' || format === 'mol' ? tr('데이터 항목', 'Data items') : tr('기타', 'Other'), dataRows)
    if (file.seqres.size) {
      box.append(h('h3', undefined, 'SEQRES'))
      for (const [chain, list] of file.seqres) box.append(h('div', 'chem-seq', `${chain || '—'} (${list.length}): ${oneLetter(list).slice(0, 2000)}`))
    }
    pane.replaceChildren(box)
  }

  // ---- switching
  function setView(v: ViewName): void {
    if (v === '3d' && (!can3d(mol) || webglFailed)) v = can2d(mol) ? '2d' : 'info'
    if (v === '2d' && !can2d(mol)) v = can3d(mol) && !webglFailed ? '3d' : 'info'
    view = v
    for (const [k, p] of Object.entries(panes)) p.hidden = k !== v
    for (const [k, b] of viewButtons) b.setAttribute('aria-pressed', String(k === v))
    for (const c of ctl3d) c.style.display = v === '3d' ? '' : 'none'
    document.body.dataset.chemView = v
    if (v === '3d') refresh3d(true)
    else if (v === '2d') render2d()
    else if (v === 'table') renderTable()
    else renderInfo()
  }
  function updateButtons(): void {
    viewButtons.get('3d')!.disabled = !can3d(mol) || !!webglFailed
    viewButtons.get('2d')!.disabled = !can2d(mol)
    viewButtons.get('3d')!.title = can3d(mol) ? tr(viewSpec[0][3], viewSpec[0][4]) : tr('이 레코드에는 3D 좌표가 없습니다', 'This record has no 3D coordinates')
  }
  function info(): void {
    const r = records[current]
    const parts = [FORMAT_LABEL[format]]
    if (records.length > 1) parts.push(`${current + 1} / ${records.length.toLocaleString()}`)
    if (r?.formula) parts.push(prettyFormula(r.formula), `${r.weight.toFixed(2)} g/mol`)
    parts.push(tr(`원자 ${mol.atoms.length.toLocaleString()}`, `${mol.atoms.length.toLocaleString('en-US')} atoms`))
    if (r?.affinity !== undefined) parts.push(`${r.affinity.toFixed(1)} kcal/mol`)
    parts.push(formatBytes(ctx.bytes.byteLength))
    toolbar.info(parts.join(' · '))
  }
  function go(i: number): void {
    if (i < 0 || i >= records.length) return
    const keepView = view
    current = i
    try {
      mol = molAt(i)
    } catch (e) {
      if (!(e instanceof ChemError)) throw e
      mol = { ...molAt(0), atoms: [], bonds: [], name: records[i].name, warnings: [e.en] }
    }
    document.body.dataset.chemRecord = String(i)
    if (recordSelect) recordSelect.value = String(i)
    sync3dControls()
    updateButtons()
    info()
    // a new record keeps the view when it can, the camera is fitted again
    if (keepView === '3d') {
      if (can3d(mol) && !webglFailed) refresh3d(false)
      else setView(firstView(mol))
    } else setView(keepView)
  }

  ctx.onTheme(() => {
    if (view === '2d') render2d()
  })
  sync3dControls()
  updateButtons()
  info()
  document.body.dataset.chemRecord = String(current)
  setView(firstView(mol))
  if (file.notes.length && view !== 'info') {
    // keep notes visible: they are in Info; mark the button
    viewButtons.get('info')!.textContent = `${tr('정보', 'Info')} •`
  }
  return () => {
    view3d?.dispose()
    view3d = null
    for (const k of ['chemFormat', 'chemRecords', 'chemRecord', 'chemView', 'chemStyle', 'chemScheme', 'chemPicked', 'chemReadMs']) delete document.body.dataset[k]
    void recordControls
  }
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n)
}

function fmt(v: number): string {
  if (!Number.isFinite(v)) return ''
  if (Number.isInteger(v)) return v.toLocaleString('en-US')
  return Math.abs(v) >= 100 ? v.toFixed(2) : v.toFixed(3)
}

function numOrText(s: string): string | number {
  const t = s.trim()
  return /^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(t) ? Number(t) : t.replace(/\s+/g, ' ')
}

const ONE: Record<string, string> = { ALA: 'A', ARG: 'R', ASN: 'N', ASP: 'D', CYS: 'C', GLN: 'Q', GLU: 'E', GLY: 'G', HIS: 'H', ILE: 'I', LEU: 'L', LYS: 'K', MET: 'M', PHE: 'F', PRO: 'P', SER: 'S', THR: 'T', TRP: 'W', TYR: 'Y', VAL: 'V', MSE: 'M', SEC: 'U', PYL: 'O', DA: 'A', DC: 'C', DG: 'G', DT: 'T', A: 'A', C: 'C', G: 'G', U: 'U' }
function oneLetter(list: string[]): string {
  return list.map((r) => ONE[r] ?? 'X').join('')
}
