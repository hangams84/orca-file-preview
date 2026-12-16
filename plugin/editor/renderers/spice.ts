/** SPICE / PSpice circuits (.cir .sp .spi .spice .ckt .net, model libraries .lib, PSpice output .out): the
 *  circuit at a glance (parts, nodes, models, subcircuits, analyses), its source, and a simulation run in
 *  the preview with ngspice (WebAssembly, PSpice compatibility mode) whose results are drawn as waveforms.
 *
 *  OrCAD PSpice netlists use PSpice syntax that ngspice understands in its `psa` mode; the few PSpice-only
 *  statements are adapted before the run (spice/netlist.ts prepareRuns): `.STEP PARAM/TEMP` become separate
 *  runs, `.PROBE` and the implicit `nom.lib` are left out, a zero `.TRAN` print step gets a value. Model
 *  libraries the netlist includes come from the files the user hands to the preview (folder button or drop). */
import { companionControls, companionFiles } from '../core/companions.ts'
import { decodeText, looksBinary } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { readRef, joinRef, locateSelf } from '../core/refs.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { adoptStyle } from './media/styles.ts'
import { button, collapsible, createPage, heading, kvTable, note, type PropPage, type Tab } from './prop/view.ts'
import {
  fsPath,
  includeRefs,
  parseNetlist,
  prepareRuns,
  rewriteIncludes,
  type Netlist,
  type Prepared,
  type SpiceDirective,
  type SpiceElement
} from './spice/netlist.ts'
import { createPlot, fmt, MAX_SERIES, SERIES_DARK, SERIES_LIGHT, type Panel, type PlotHandle, type Trace } from './spice/plot.ts'
import { magDb, parseRaw, phaseDeg, RawError, type RawPlot } from './spice/raw.ts'

const MAX_BYTES = 32 * 1024 * 1024
const SIM_LIMIT_MS = 90_000
const MAX_INCLUDE_FILES = 64

const CSS = `
.sp-table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
.sp-table th, .sp-table td { text-align: left; vertical-align: top; padding: 4px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); overflow-wrap: anywhere; }
.sp-table th { font-weight: 500; color: var(--orca-muted-foreground, #666); position: sticky; top: 0; background: var(--orca-background, #fff); }
.sp-table td.mono, .sp-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; }
.sp-table td.num { font-variant-numeric: tabular-nums; text-align: right; }
.sp-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 10px; }
.sp-bar select { font: inherit; font-size: 12.5px; min-height: 26px; }
.sp-status { font-size: 12px; color: var(--orca-muted-foreground, #666); }
.sp-signals { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 6px 0 10px; font-size: 12.5px; }
.sp-signals label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.sp-legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; margin: 0 0 6px; color: var(--orca-foreground, #111); }
.sp-legend span.sw { display: inline-block; width: 14px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: middle; }
.sp-src { margin: 0; padding: 8px 0; font: 12.5px/1.5 ui-monospace, "Cascadia Mono", Consolas, "D2Coding", monospace; counter-reset: ln; }
.sp-src .ln { display: block; white-space: pre-wrap; overflow-wrap: anywhere; padding-left: 56px; position: relative; min-height: 1.5em; }
.sp-src .ln::before { counter-increment: ln; content: counter(ln); position: absolute; left: 0; width: 44px; text-align: right; color: var(--orca-muted-foreground, #888); opacity: .7; user-select: none; }
.sp-src .c { color: var(--orca-muted-foreground, #777); }
.sp-src .d { color: #2f6fb4; font-weight: 600; }
.sp-src .x { color: #8a5a00; }
.dark .sp-src .d, :root.dark .sp-src .d { color: #6aabf1; }
.dark .sp-src .x, :root.dark .sp-src .x { color: #e0b050; }
.sp-log { font: 12px/1.45 ui-monospace, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; padding: 8px; max-height: 360px; overflow: auto;
  background: var(--orca-muted, #f4f4f5); border-radius: var(--orca-radius, 6px); }
.sp-out h4 { margin: 14px 0 4px; font-size: 12.5px; }
`

const KIND_NAMES: Record<string, [string, string]> = {
  R: ['저항', 'Resistor'],
  C: ['커패시터', 'Capacitor'],
  L: ['인덕터', 'Inductor'],
  K: ['상호 인덕턴스', 'Coupling'],
  V: ['전압원', 'Voltage source'],
  I: ['전류원', 'Current source'],
  E: ['전압 제어 전압원', 'VCVS'],
  F: ['전류 제어 전류원', 'CCCS'],
  G: ['전압 제어 전류원', 'VCCS'],
  H: ['전류 제어 전압원', 'CCVS'],
  B: ['동작 모델 전원', 'Behavioral source'],
  D: ['다이오드', 'Diode'],
  Q: ['BJT', 'BJT'],
  J: ['JFET', 'JFET'],
  M: ['MOSFET', 'MOSFET'],
  Z: ['MESFET/IGBT', 'MESFET/IGBT'],
  S: ['전압 제어 스위치', 'Voltage switch'],
  W: ['전류 제어 스위치', 'Current switch'],
  T: ['전송선', 'Transmission line'],
  O: ['손실 전송선', 'Lossy line'],
  X: ['서브회로', 'Subcircuit'],
  U: ['디지털 소자 (PSpice)', 'Digital primitive (PSpice)'],
  N: ['디지털 입력', 'Digital input'],
  A: ['코드 모델', 'Code model']
}

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  if (looksBinary(bytes)) throw new PreviewError('binary', tr('SPICE 넷리스트가 아닌 바이너리 파일입니다.', 'This is a binary file, not a SPICE netlist.'))
  adoptStyle('spice', CSS)
  const { text, encoding } = decodeText(bytes)
  const net = parseNetlist(text)
  if (net.kind === 'other') {
    // a .lib/.net/.out of another tool: plain text
    const mod = await import('./text.ts')
    return mod.render(ctx)
  }
  const dialect = guessDialect(text)
  if (net.kind === 'output') {
    ctx.toolbar.info([tr('시뮬레이션 출력', 'Simulation output'), dialect, formatBytes(bytes.byteLength)].filter(Boolean).join(' · '))
    createPage(ctx, [
      { id: 'out', label: tr('출력', 'Output'), build: (panel) => outputView(panel, ctx, text) },
      { id: 'source', label: tr('원본', 'Source'), build: (panel) => sourceView(panel, text) }
    ])
    return
  }
  const library = net.kind === 'library'
  const subCount = net.subckts.length
  ctx.toolbar.info(
    [
      library ? tr('SPICE 모델 라이브러리', 'SPICE model library') : tr('SPICE 회로', 'SPICE circuit'),
      dialect,
      library ? tr(`모델 ${net.models.length} · 서브회로 ${subCount}`, `${net.models.length} models · ${subCount} subcircuits`) : tr(`소자 ${net.elements.length} · 노드 ${net.nodes.length}`, `${net.elements.length} parts · ${net.nodes.length} nodes`),
      encoding !== 'utf-8' ? encoding : '',
      formatBytes(bytes.byteLength)
    ]
      .filter(Boolean)
      .join(' · ')
  )
  const canSimulate = !library && (net.analyses.length > 0 || net.control.length > 0)
  const tabs: Tab[] = []
  let cleanup: (() => void) | undefined
  if (canSimulate)
    tabs.push({
      id: 'sim',
      label: tr('시뮬레이션', 'Simulation'),
      build: (panel, page) => {
        cleanup = simulationView(panel, page, text, net)
      }
    })
  if (!library) tabs.push({ id: 'circuit', label: tr('회로 요약', 'Circuit'), build: (panel) => circuitView(panel, ctx, net, canSimulate) })
  if (net.elements.length) tabs.push({ id: 'parts', label: tr(`소자 (${net.elements.length})`, `Parts (${net.elements.length})`), build: (panel) => partsView(panel, ctx, net.elements) })
  if (net.models.length || subCount)
    tabs.push({ id: 'models', label: tr(`모델·서브회로 (${net.models.length + subCount})`, `Models & subcircuits (${net.models.length + subCount})`), build: (panel) => modelsView(panel, ctx, net) })
  tabs.push({ id: 'source', label: tr('원본', 'Source'), build: (panel) => sourceView(panel, text) })
  createPage(ctx, tabs)
  return () => cleanup?.()
}

function guessDialect(text: string): string {
  const head = text.slice(0, 200_000)
  if (/^\*\*\s*Profile:|^\.PROBE(64)?\b|PARAMS:|^\s*\.lib\s+"?nom\.lib|^[RCLVIEDQXMJ]_\w+\s/im.test(head) || /PSpice/i.test(head.slice(0, 4000))) return 'PSpice'
  if (/^\s*\.control\b/im.test(head)) return 'ngspice'
  if (/^\s*\.backanno\b|LTspice/im.test(head)) return 'LTspice'
  return ''
}

// ------------------------------------------------------------------- circuit overview

function describeAnalysis(d: SpiceDirective, tr: PreviewContext['tr']): string {
  const a = d.args
  switch (d.name) {
    case '.tran':
      return tr(`과도 해석 (시간 영역): ${a}`, `Transient (time domain): ${a}`)
    case '.ac':
      return tr(`AC 소신호 해석 (주파수 응답): ${a}`, `AC small-signal (frequency response): ${a}`)
    case '.dc':
      return tr(`DC 스윕: ${a}`, `DC sweep: ${a}`)
    case '.op':
      return tr('동작점 (바이어스)', 'Operating point (bias)')
    case '.noise':
      return tr(`잡음 해석: ${a}`, `Noise: ${a}`)
    case '.tf':
      return tr(`전달 함수: ${a}`, `Transfer function: ${a}`)
    case '.four':
      return tr(`푸리에 분석: ${a}`, `Fourier: ${a}`)
    case '.sens':
      return tr(`감도 해석: ${a}`, `Sensitivity: ${a}`)
    default:
      return `${d.name} ${a}`
  }
}

function circuitView(panel: HTMLElement, ctx: PreviewContext, net: Netlist, canSimulate: boolean): void {
  const { tr } = ctx
  const byKind = new Map<string, number>()
  for (const e of net.elements) byKind.set(e.kind, (byKind.get(e.kind) ?? 0) + 1)
  const kinds = [...byKind].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${kindName(k, tr)} ${n}`)
  panel.append(
    kvTable([
      [tr('제목', 'Title'), net.title || '—'],
      [tr('소자', 'Parts'), `${net.elements.length}${kinds.length ? ` (${kinds.join(', ')})` : ''}`],
      [tr('노드', 'Nodes'), net.nodes.length ? `${net.nodes.length}: ${net.nodes.slice(0, 60).join(', ')}${net.nodes.length > 60 ? ' …' : ''}` : '—'],
      [tr('모델', 'Models'), net.models.length || null],
      [tr('서브회로', 'Subcircuits'), net.subckts.length || null],
      [tr('매개변수', 'Parameters'), net.params.length ? net.params.map((p) => `${p.name} = ${p.expr}`).join(', ') : null],
      [tr('포함 파일', 'Included files'), net.includes.length ? net.includes.map((i) => i.path + (i.section ? ` [${i.section}]` : '')).join(', ') : null]
    ])
  )
  panel.append(heading(tr('해석', 'Analyses')))
  if (net.analyses.length) {
    const ul = h('ul')
    ul.style.cssText = 'margin:4px 0 8px 18px;padding:0;font-size:12.5px'
    for (const a of net.analyses) ul.append(h('li', undefined, describeAnalysis(a, tr)))
    panel.append(ul)
  } else if (net.control.length) panel.append(note(tr('해석은 ngspice .control 스크립트 안에 있습니다.', 'The analyses are in an ngspice .control script.')))
  else panel.append(note(tr('이 회로에는 해석 명령(.tran, .ac, .dc, .op …)이 없습니다.', 'This circuit has no analysis statements (.tran, .ac, .dc, .op …).')))
  const other = net.directives.filter((d) => !['.param', '.params', '.inc', '.include', '.lib', '.end'].includes(d.name))
  if (other.length) {
    panel.append(heading(tr('기타 명령', 'Other statements')))
    const t = table([tr('줄', 'Line'), tr('명령', 'Statement')], other.slice(0, 500).map((d) => [String(d.line), `${d.name} ${d.args}`]), [1])
    panel.append(t)
  }
  if (net.control.length) panel.append(collapsible(tr(`ngspice .control 스크립트 (${net.control.length}줄)`, `ngspice .control script (${net.control.length} lines)`), h('pre', 'sp-log', net.control.join('\n'))))
  if (canSimulate) panel.append(note(tr('시뮬레이션 탭에서 ngspice로 실행한 결과를 볼 수 있습니다.', 'The Simulation tab runs the circuit with ngspice and plots the results.')))
}

function kindName(k: string, tr: PreviewContext['tr']): string {
  const n = KIND_NAMES[k]
  return n ? tr(n[0], n[1]) : k
}

function partsView(panel: HTMLElement, ctx: PreviewContext, elements: SpiceElement[]): void {
  const { tr } = ctx
  const rows = elements.slice(0, 5000).map((e) => [e.name, kindName(e.kind, tr), e.nodes.join(' '), e.ref ?? '', e.value, String(e.line)])
  panel.append(table([tr('이름', 'Name'), tr('종류', 'Type'), tr('노드', 'Nodes'), tr('모델/서브회로', 'Model/subcircuit'), tr('값·사양', 'Value / spec'), tr('줄', 'Line')], rows, [0, 2, 3, 4]))
  if (elements.length > 5000) panel.append(note(tr(`처음 5000개만 표시합니다 (전체 ${elements.length}개).`, `Showing the first 5000 of ${elements.length}.`)))
}

function modelsView(panel: HTMLElement, ctx: PreviewContext, net: Netlist): void {
  const { tr } = ctx
  if (net.subckts.length) {
    panel.append(heading(tr(`서브회로 (${net.subckts.length})`, `Subcircuits (${net.subckts.length})`)))
    panel.append(
      table(
        [tr('이름', 'Name'), tr('단자', 'Ports'), tr('매개변수', 'Parameters'), tr('내부 소자', 'Parts inside'), tr('줄', 'Line')],
        net.subckts.slice(0, 5000).map((s) => [s.name, s.ports.join(' '), s.params, String(s.elements.length), String(s.line)]),
        [0, 1, 2]
      )
    )
  }
  if (net.models.length) {
    panel.append(heading(tr(`모델 (${net.models.length})`, `Models (${net.models.length})`)))
    panel.append(table([tr('이름', 'Name'), tr('종류', 'Type'), tr('매개변수', 'Parameters'), tr('줄', 'Line')], net.models.slice(0, 5000).map((m) => [m.name, m.type, m.params, String(m.line)]), [0, 2]))
  }
}

function table(head: string[], rows: string[][], mono: number[] = []): HTMLElement {
  const wrap = h('div')
  wrap.style.cssText = 'overflow:auto;max-width:100%'
  const t = h('table', 'sp-table')
  const thead = h('thead')
  const hr = h('tr')
  for (const c of head) hr.append(h('th', undefined, c))
  thead.append(hr)
  const tb = h('tbody')
  for (const r of rows) {
    const tr = h('tr')
    r.forEach((c, i) => tr.append(h('td', mono.includes(i) ? 'mono' : undefined, c)))
    tb.append(tr)
  }
  t.append(thead, tb)
  wrap.append(t)
  return wrap
}

function sourceView(panel: HTMLElement, text: string): void {
  const pre = h('div', 'sp-src')
  const lines = text.split(/\r\n|\r|\n/)
  const max = 50_000
  for (let i = 0; i < Math.min(lines.length, max); i++) {
    const l = lines[i]
    const span = h('span', 'ln')
    const t = l.trimStart()
    if (i === 0 && t && !t.startsWith('.')) span.classList.add('c')
    else if (t.startsWith('*')) span.classList.add('c')
    else if (t.startsWith('.') || t.startsWith('+')) {
      const m = /^(\s*[.+]\S*)(.*)$/.exec(l)
      if (m && t.startsWith('.')) {
        span.append(h('span', 'd', m[1]))
        commentSplit(span, m[2])
      } else commentSplit(span, l)
    } else if (t) {
      const m = /^(\s*\S+)(.*)$/.exec(l)!
      span.append(h('span', 'x', m[1]))
      commentSplit(span, m[2])
    }
    if (!span.childNodes.length) span.textContent = l
    pre.append(span)
  }
  panel.append(pre)
  if (lines.length > max) panel.append(note(`… +${lines.length - max}`))
}

function commentSplit(span: HTMLElement, s: string): void {
  const i = s.indexOf(';')
  if (i < 0) span.append(s)
  else span.append(s.slice(0, i), h('span', 'c', s.slice(i)))
}

/** PSpice .out listings: sections between `****` banners, each folded. */
function outputView(panel: HTMLElement, ctx: PreviewContext, text: string): void {
  const { tr } = ctx
  const lines = text.split(/\r\n|\r|\n/)
  const sections: { title: string; body: string[] }[] = []
  let cur: { title: string; body: string[] } = { title: tr('머리말', 'Header'), body: [] }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const m = /^\*{4}\s+(.*\S)\s*$/.exec(l)
    // a banner is `**** <date> PSpice …` followed by `**** <SECTION NAME>`; take the line that names it
    if (m && !/^\*{4}\s+\d/.test(l) && !/PSpice|Cadence|Copyright/i.test(m[1])) {
      if (cur.body.some((x) => x.trim())) sections.push(cur)
      cur = { title: m[1].replace(/\s+/g, ' '), body: [] }
      continue
    }
    if (m) continue
    cur.body.push(l)
  }
  if (cur.body.some((x) => x.trim())) sections.push(cur)
  const errors = lines.filter((l) => /^\s*(ERROR|WARNING)\b/i.test(l))
  panel.append(note(tr(`PSpice 출력 파일입니다. 구역 ${sections.length}개${errors.length ? `, 오류/경고 ${errors.length}줄` : ''}.`, `PSpice output listing: ${sections.length} sections${errors.length ? `, ${errors.length} error/warning lines` : ''}.`), errors.length ? 'warn' : 'info'))
  const box = h('div', 'sp-out')
  sections.forEach((s, i) => {
    const body = s.body.join('\n').replace(/^\n+|\s+$/g, '')
    box.append(collapsible(`${s.title} (${s.body.length})`, h('pre', 'sp-log', body), i < 3 || /SOLUTION|ERROR/i.test(s.title)))
  })
  panel.append(box)
}

// ------------------------------------------------------------------- simulation

interface RunResult {
  label: string
  ok: boolean
  plots: RawPlot[]
  log: string
}

function simulationView(panel: HTMLElement, page: PropPage, text: string, net: Netlist): () => void {
  const { ctx } = page
  const { tr, signal } = ctx
  const bar = h('div', 'sp-bar')
  const runBtn = button(tr('▶ 실행', '▶ Run'), tr('ngspice로 다시 시뮬레이션', 'Simulate again with ngspice'), () => void start())
  const stopBtn = button(tr('■ 중지', '■ Stop'), tr('시뮬레이션 중지', 'Stop the simulation'), () => stop?.())
  stopBtn.hidden = true
  const status = h('span', 'sp-status')
  status.setAttribute('role', 'status')
  bar.append(runBtn, stopBtn, status)
  const notesBox = h('div')
  const resultBox = h('div')
  panel.append(bar, notesBox, resultBox)
  let stop: (() => void) | null = null
  let plot: PlotHandle | null = null
  let selfPath: string | undefined
  const undo = companionControls(ctx, () => void start(), { accept: '.lib,.inc,.mod,.cir,.net,.sp,.txt,.olb', what: { ko: '모델 라이브러리(.lib/.inc)', en: 'model libraries (.lib/.inc)' } })

  async function gatherFiles(prep: Prepared): Promise<{ files: { path: string; bytes: Uint8Array }[]; missing: string[] }> {
    if (selfPath === undefined && companionFiles().length) selfPath = await locateSelf(ctx.bytes)
    const files: { path: string; bytes: Uint8Array }[] = []
    const missing: string[] = []
    const seen = new Set<string>()
    // queue of [reference as written, the reference it is relative to]
    const queue: [string, string | undefined][] = prep.needs.map((p) => [p, undefined])
    while (queue.length && files.length < MAX_INCLUDE_FILES) {
      const [ref, parent] = queue.shift()!
      const joined = parent ? joinRef(ref, parent) : ref
      const target = fsPath(joined)
      if (seen.has(target)) continue
      seen.add(target)
      const got = (parent ? await readRef(joined, selfPath) : null) ?? (await readRef(ref, parent ?? selfPath))
      if (!got) {
        missing.push(ref)
        continue
      }
      let body = decodeText(got.bytes).text
      const inner = includeRefs(body)
      if (inner.length) {
        body = rewriteIncludes(body, (r) => fsPath(joinRef(r, joined)))
        for (const r of inner) queue.push([r, joined])
      }
      files.push({ path: target, bytes: new TextEncoder().encode(body) })
    }
    return { files, missing }
  }

  async function start(): Promise<void> {
    stop?.()
    const prep = prepareRuns(text, (p) => companionFiles().some((c) => c.path.toLowerCase().endsWith(p.toLowerCase())))
    const { files, missing } = await gatherFiles(prep)
    if (signal.aborted) return
    notesBox.replaceChildren(...prepNotes(prep, missing, ctx))
    runBtn.disabled = true
    stopBtn.hidden = false
    resultBox.replaceChildren()
    const t0 = Date.now()
    const results: RunResult[] = []
    let worker: Worker
    try {
      worker = new Worker(new URL('./spice/worker.js', import.meta.url), { type: 'module' })
    } catch (err) {
      console.warn('spice: worker unavailable', err)
      finish(tr('시뮬레이션 엔진(ngspice)을 시작할 수 없습니다.', 'The simulation engine (ngspice) could not be started.'), true)
      return
    }
    let progress = tr('ngspice 엔진 불러오는 중', 'Loading the ngspice engine')
    const tick = () => (status.textContent = `${progress}… ${Math.round((Date.now() - t0) / 1000)} s`)
    tick()
    const ticker = setInterval(tick, 1000)
    const timer = setTimeout(() => end(tr(`시뮬레이션이 ${SIM_LIMIT_MS / 1000}초 안에 끝나지 않아 중지했습니다.`, `The simulation did not finish within ${SIM_LIMIT_MS / 1000} s and was stopped.`)), SIM_LIMIT_MS)
    const onAbort = () => end('')
    signal.addEventListener('abort', onAbort, { once: true })
    let ended = false
    function end(message: string, failed = !!message): void {
      if (ended) return
      ended = true
      clearInterval(ticker)
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      worker.terminate()
      stop = null
      if (!signal.aborted) {
        finish(message, failed)
        if (results.length) showResults(results, net)
      }
    }
    stop = () => end(tr('중지했습니다.', 'Stopped.'), false)
    worker.onmessage = (e: MessageEvent) => {
      const d = e.data
      if (d.progress) {
        progress = d.progress.of > 1 ? tr(`시뮬레이션 ${d.progress.run + 1}/${d.progress.of}`, `Simulating run ${d.progress.run + 1}/${d.progress.of}`) : tr('시뮬레이션 중', 'Simulating')
        tick()
      } else if (d.result) {
        const r = d.result
        let plots: RawPlot[] = []
        let log = r.log as string
        if (r.raw) {
          try {
            plots = parseRaw(new Uint8Array(r.raw))
          } catch (err) {
            log += `\n(preview) ${err instanceof RawError ? err.message : String(err)}`
          }
        }
        results.push({ label: r.label, ok: !!r.ok && plots.length > 0, plots, log })
      } else if (d.done) {
        const okRuns = results.filter((r) => r.ok).length
        const secs = ((Date.now() - t0) / 1000).toFixed(1)
        end(
          okRuns === results.length
            ? tr(`완료 · ${results.length > 1 ? `${results.length}회 실행 · ` : ''}${secs} s · ngspice 46`, `Done · ${results.length > 1 ? `${results.length} runs · ` : ''}${secs} s · ngspice 46`)
            : tr(`${results.length - okRuns}/${results.length}회 실행이 실패했습니다. 아래 로그를 확인하세요.`, `${results.length - okRuns} of ${results.length} runs failed; see the log below.`),
          okRuns === 0
        )
      } else if (d.error) {
        console.warn('spice: engine', d.error)
        end(tr(`시뮬레이션 엔진 오류: ${d.error}`, `Simulation engine error: ${d.error}`))
      }
    }
    worker.onerror = (e) => {
      console.warn('spice: worker error', e.message)
      end(tr('시뮬레이션 엔진(ngspice)을 불러오지 못했습니다.', 'The simulation engine (ngspice) could not be loaded.'))
    }
    worker.postMessage({ runs: prep.runs, files, base: new URL('../../vendor/ngspice/', import.meta.url).href })
  }

  function finish(message: string, failed: boolean): void {
    runBtn.disabled = false
    stopBtn.hidden = true
    status.textContent = message
    status.style.color = failed ? '#d97706' : ''
  }

  function showResults(results: RunResult[], net: Netlist): void {
    plot?.destroy()
    plot = null
    resultBox.replaceChildren()
    const ok = results.filter((r) => r.ok)
    if (ok.length) {
      const names = ok[0].plots.map((p) => p.plotname)
      const view = h('div')
      const sel = h('select')
      sel.title = tr('해석 결과 선택', 'Pick an analysis')
      names.forEach((n, i) => sel.append(new Option(plotLabel(n, tr), String(i))))
      const head = h('div', 'sp-bar')
      head.append(sel)
      const reset = button(tr('전체 보기', 'Zoom out'), tr('확대 해제 (더블클릭)', 'Reset the zoom (double-click)'), () => plot?.resetZoom())
      head.append(reset)
      resultBox.append(head, view)
      const show = () => {
        plot?.destroy()
        plot = null
        view.replaceChildren()
        const pi = Number(sel.value)
        const plots = ok.map((r) => ({ label: r.label, plot: r.plots[pi] })).filter((x) => x.plot && x.plot.plotname === names[pi])
        reset.hidden = plots[0]?.plot.points <= 1
        plot = showPlot(view, ctx, plots, net)
      }
      sel.addEventListener('change', show)
      // transient first when there is one: it is what people look at first
      const tranIdx = names.findIndex((n) => /transient/i.test(n))
      sel.value = String(tranIdx >= 0 ? tranIdx : 0)
      show()
    }
    const logs = results.map((r) => (results.length > 1 ? `===== ${r.label} =====\n` : '') + r.log).join('\n\n')
    resultBox.append(collapsible(tr('ngspice 로그', 'ngspice log'), h('pre', 'sp-log', logs), !ok.length))
  }

  void start()
  return () => {
    stop?.()
    plot?.destroy()
    undo()
  }
}

function prepNotes(prep: Prepared, missing: string[], ctx: PreviewContext): HTMLElement[] {
  const { tr } = ctx
  const out: HTMLElement[] = []
  const msgs: string[] = []
  for (const n of prep.notes) {
    if (n.code === 'nom-lib')
      msgs.push(tr('PSpice 기본 라이브러리(nom.lib)는 포함되지 않아 생략했습니다. 그 라이브러리의 부품을 쓰면 해당 .lib 파일을 넣어 주세요.', "PSpice's default library (nom.lib) is not included and was left out; if the circuit uses its parts, add those .lib files."))
    else if (n.code === 'tran-step') msgs.push(tr(`PSpice의 .TRAN 출력 간격 0을 끝 시간의 1/1000로 바꿨습니다 (${n.detail}).`, `PSpice's zero .TRAN print step was set to 1/1000 of the stop time (${n.detail}).`))
    else if (n.code === 'step-unsupported') msgs.push(tr(`이 .STEP 형식(전원·모델 매개변수)은 지원하지 않아 기본값으로 한 번 실행합니다: ${n.detail}`, `This .STEP form (source or model parameter) is not supported; the circuit runs once with nominal values: ${n.detail}`))
    else if (n.code === 'dc-unsupported') msgs.push(tr(`ngspice에 없는 .DC 스윕 형식이라 생략했습니다: ${n.detail}`, `This .DC sweep form has no ngspice equivalent and was left out: ${n.detail}`))
    else if (n.code === 'too-many-runs') msgs.push(tr(`.STEP 조합 ${n.detail}개 중 처음 64개만 실행합니다.`, `Only the first 64 of ${n.detail} .STEP combinations run.`))
    else if (n.code === 'control-no-run') msgs.push(tr('.control 스크립트에 해석 명령이 없어 결과 파형이 없을 수 있습니다.', 'The .control script runs no analysis, so there may be no waveforms.'))
  }
  if (prep.runs.length > 1)
    msgs.unshift(tr(`.STEP/.TEMP 스윕: ${prep.axes.map((a) => `${a.label} (${a.values.length})`).join(' × ')} → ${prep.runs.length}회 실행`, `.STEP/.TEMP sweep: ${prep.axes.map((a) => `${a.label} (${a.values.length})`).join(' × ')} → ${prep.runs.length} runs`))
  if (msgs.length) out.push(note(msgs.join(' · ')))
  if (missing.length)
    out.push(
      note(
        tr(
          `포함 파일 ${missing.length}개를 찾지 못했습니다: ${missing.join(', ')}. 툴바의 📁 버튼으로 해당 폴더를 고르거나 파일을 끌어다 놓으면 다시 실행합니다.`,
          `${missing.length} included file(s) not found: ${missing.join(', ')}. Pick their folder with the 📁 toolbar button, or drop the files here, and the circuit runs again.`
        ),
        'warn'
      )
    )
  return out
}

function plotLabel(name: string, tr: PreviewContext['tr']): string {
  if (/transient/i.test(name)) return tr('과도 해석 (시간)', 'Transient (time)')
  if (/^ac/i.test(name)) return tr('AC 해석 (주파수 응답)', 'AC (frequency response)')
  if (/dc transfer/i.test(name)) return tr('DC 스윕', 'DC sweep')
  if (/operating point/i.test(name)) return tr('동작점', 'Operating point')
  if (/noise/i.test(name)) return tr(`잡음 (${name})`, `Noise (${name})`)
  return name
}

/** Whether a vector is ngspice's own (subcircuit internals, behavioural-source helpers, step-control vectors). */
function internalVector(name: string): boolean {
  return /\.|#|_int\d|^(speedcheck|deltacheck)$|^i\(b|^v\(v-sweep\)$|^i\(be_|^i\(e\.|^i\(b\./i.test(name)
}

function unitOf(type: string, name: string): string {
  if (/voltage/i.test(type) || /^v\(/i.test(name)) return 'V'
  if (/current/i.test(type) || /^i\(/i.test(name)) return 'A'
  if (/noise/i.test(type) || /onoise|inoise/i.test(name)) return 'V/√Hz'
  return type || ''
}

function showPlot(host: HTMLElement, ctx: PreviewContext, runs: { label: string; plot: RawPlot }[], net: Netlist): PlotHandle | null {
  const { tr } = ctx
  const first = runs[0]?.plot
  if (!first) return null
  const vars = first.variables
  // Operating point: a table, one column per run
  if (first.points <= 1) {
    const head = [tr('신호', 'Signal'), ...(runs.length > 1 ? runs.map((r) => r.label) : [tr('값', 'Value')])]
    const rows: string[][] = []
    vars.forEach((v, i) => {
      if (internalVector(v.name)) return
      rows.push([v.name, ...runs.map((r) => `${fmt(r.plot.re[i]?.[0] ?? NaN, 5)} ${unitOf(v.type, v.name)}`)])
    })
    host.append(table(head, rows, [0]))
    return null
  }
  const isDark = () => ctx.theme() === 'dark'
  const stepped = runs.length > 1
  const scale = vars[0]
  const xLog = first.complex || /frequency/i.test(scale.type)
  const candidates = vars.map((v, i) => ({ v, i })).filter(({ i, v }) => i > 0 && !internalVector(v.name))
  const hidden = vars.map((v, i) => ({ v, i })).filter(({ i, v }) => i > 0 && internalVector(v.name))
  // default: user nodes, outputs first
  const userNodes = new Set(net.nodes.filter((n) => n !== '0').map((n) => `v(${n.toLowerCase()})`))
  const ranked = candidates
    .filter(({ v }) => userNodes.has(v.name.toLowerCase()))
    .sort((a, b) => score(b.v.name) - score(a.v.name))
  const initial = (ranked.length ? ranked : candidates).slice(0, stepped ? 1 : 3).map(({ i }) => i)
  const selected = new Set<number>(initial)
  const slotOf = new Map<number, number>()
  const assign = (i: number) => {
    if (slotOf.has(i)) return
    const used = new Set(slotOf.values())
    for (let s = 0; s < MAX_SERIES; s++)
      if (!used.has(s)) {
        slotOf.set(i, s)
        return
      }
  }
  for (const i of initial) assign(i)
  const shownRuns = new Set<number>(runs.slice(0, MAX_SERIES).map((_, k) => k))

  const picker = h('div', 'sp-signals')
  const runPicker = h('div', 'sp-signals')
  const legend = h('div', 'sp-legend')
  const limitNote = h('div', 'sp-status')
  const plotHost = h('div')
  host.append(picker)
  if (stepped) host.append(runPicker)
  host.append(limitNote, legend, plotHost)
  const handle = createPlot(plotHost, isDark)

  const addCheck = (box: HTMLElement, label: string, checked: boolean, onChange: (on: boolean, input: HTMLInputElement) => void, radio = false) => {
    const l = h('label')
    const c = h('input')
    c.type = radio ? 'radio' : 'checkbox'
    if (radio) c.name = 'sp-signal'
    c.checked = checked
    c.addEventListener('change', () => onChange(c.checked, c))
    l.append(c, h('span', 'sp-mono', label))
    box.append(l)
  }
  for (const { v, i } of candidates)
    addCheck(
      picker,
      v.name,
      selected.has(i),
      (on, input) => {
        if (stepped) {
          selected.clear()
          if (on) selected.add(i)
        } else if (on) {
          if (selected.size >= MAX_SERIES) {
            input.checked = false
            limitNote.textContent = tr(`한 번에 최대 ${MAX_SERIES}개 신호까지 그립니다.`, `At most ${MAX_SERIES} signals are drawn at once.`)
            return
          }
          selected.add(i)
          assign(i)
        } else {
          selected.delete(i)
          slotOf.delete(i)
        }
        limitNote.textContent = ''
        redraw()
      },
      stepped
    )
  if (hidden.length) {
    const more = button(tr(`내부 신호 ${hidden.length}개 보기`, `Show ${hidden.length} internal signals`), tr('서브회로 내부, 보조 벡터', 'Subcircuit internals and helper vectors'), () => {
      more.remove()
      for (const { v, i } of hidden)
        addCheck(
          picker,
          v.name,
          false,
          (on) => {
            if (stepped) {
              selected.clear()
              if (on) selected.add(i)
            } else if (on && selected.size < MAX_SERIES) {
              selected.add(i)
              assign(i)
            } else {
              selected.delete(i)
              slotOf.delete(i)
            }
            redraw()
          },
          stepped
        )
    })
    picker.append(more)
  }
  if (stepped) {
    runs.forEach((r, k) =>
      addCheck(runPicker, r.label, shownRuns.has(k), (on, input) => {
        if (on && shownRuns.size >= MAX_SERIES) {
          input.checked = false
          limitNote.textContent = tr(`스윕 결과는 한 번에 최대 ${MAX_SERIES}개까지 그립니다.`, `At most ${MAX_SERIES} sweep results are drawn at once.`)
          return
        }
        if (on) shownRuns.add(k)
        else shownRuns.delete(k)
        limitNote.textContent = ''
        redraw()
      })
    )
  }

  function redraw(): void {
    const traces: { trace: Trace; unit: string; im?: Float64Array; re: Float64Array }[] = []
    const series: { name: string; slot: number }[] = []
    for (const i of selected) {
      const v = vars[i]
      runs.forEach((r, k) => {
        if (stepped && !shownRuns.has(k)) return
        const p = r.plot
        if (!p.re[i]) return
        const slot = stepped ? k % MAX_SERIES : (slotOf.get(i) ?? 0)
        const name = stepped ? `${v.name} · ${r.label}` : v.name
        series.push({ name, slot })
        traces.push({ trace: { name, x: p.re[0], y: p.re[i], slot }, unit: unitOf(v.type, v.name), re: p.re[i], im: p.complex ? p.im[i] : undefined })
      })
    }
    const panels: Panel[] = []
    if (first.complex) {
      panels.push({ unit: 'dB', traces: traces.map((t) => ({ ...t.trace, y: magDb(t.re, t.im ?? new Float64Array(t.re.length)) })) })
      panels.push({ unit: tr('위상 (°)', 'Phase (°)'), valueUnit: '°', traces: traces.map((t) => ({ ...t.trace, y: phaseDeg(t.re, t.im ?? new Float64Array(t.re.length)) })) })
    } else {
      const units = [...new Set(traces.map((t) => t.unit))]
      for (const u of units) panels.push({ unit: u, traces: traces.filter((t) => t.unit === u).map((t) => t.trace) })
    }
    const xName = /time/i.test(scale.type) ? tr('시간', 'Time') : /frequency/i.test(scale.type) ? tr('주파수', 'Frequency') : scale.name
    const xUnit = /time/i.test(scale.type) ? 's' : /frequency/i.test(scale.type) ? 'Hz' : /voltage/i.test(scale.type) ? 'V' : /current/i.test(scale.type) ? 'A' : ''
    handle.set({ xLabel: xName, xUnit, xLog, panels })
    // legend for two or more series (identity is never colour alone: names sit beside the swatches)
    legend.replaceChildren()
    if (series.length > 1) {
      const pal = isDark() ? SERIES_DARK : SERIES_LIGHT
      for (const s of series) {
        const item = h('span')
        const sw = h('span', 'sw')
        sw.style.background = pal[s.slot]
        item.append(sw, s.name)
        legend.append(item)
      }
    }
    dataTable(traces.map((t) => t.trace), panels)
  }

  const tableBox = h('div')
  host.append(tableBox)
  function dataTable(traces: Trace[], panels: Panel[]): void {
    tableBox.replaceChildren()
    if (!traces.length) return
    const x = traces[0].x
    const n = x.length
    const step = Math.max(1, Math.ceil(n / 200))
    const cols: { name: string; y: Float64Array }[] = []
    for (const p of panels) for (const t of p.traces) cols.push({ name: `${t.name} [${p.unit}]`, y: t.y })
    const rows: string[][] = []
    for (let i = 0; i < n; i += step) rows.push([fmt(x[i], 5), ...cols.map((c) => (c.y.length === n ? fmt(c.y[i], 5) : ''))])
    tableBox.append(collapsible(tr(`데이터 표 (${rows.length}행${step > 1 ? `, ${step}개마다 1개` : ''})`, `Data table (${rows.length} rows${step > 1 ? `, every ${step}th point` : ''})`), table([scale.name, ...cols.map((c) => c.name)], rows)))
  }

  ctx.onTheme(() => {
    if (plotHost.isConnected) redraw()
  })
  redraw()
  return handle
}

function score(name: string): number {
  const n = name.toLowerCase()
  if (/\bv\((v?out|output|o)\)/.test(n) || /out/.test(n)) return 3
  if (/\bv\((v?in|input|i)\)/.test(n) || /in/.test(n)) return 2
  return 1
}
