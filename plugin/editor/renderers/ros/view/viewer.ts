/** The ROS log viewer: an overview (file facts and the topic table) and a grid of panels chosen by message
 *  type, both above one shared timeline. Panels can be added (per topic and kind), moved, widened and
 *  closed. Keys: Space plays / pauses, ← / → step to the previous / next message. */
import type { PreviewContext } from '../../../core/types.ts'
import { formatBytes } from '../../../core/i18n.ts'
import { decoderFor } from '../decode.ts'
import type { Msg } from '../deserialize.ts'
import type { Bag, Topic } from '../model.ts'
import { button, CSS, el, fmtAbs, fmtDuration, type Columns, type ViewCtx } from './common.ts'
import { loadColumns } from './extract.ts'
import { autoLayout, KIND_LABEL, kindsFor, panelFrame, type PanelFrame, type PanelKind, type PanelSpec } from './panels.ts'
import { Player, timeline } from './player.ts'

export function showBag(pctx: PreviewContext, bag: Bag): () => void {
  const { tr, toolbar, root, signal } = pctx
  const style = el('style')
  style.textContent = CSS
  document.head.append(style)

  const player = new Player(bag, bag.start, bag.end)
  // decoded messages: a small cache keyed by topic and index
  const cache = new Map<string, Msg>()
  const columns = new Map<number, Promise<Columns>>()
  const ctx: ViewCtx = {
    bag,
    tr,
    player,
    theme: pctx.theme,
    signal,
    compact: pctx.compact,
    async decode(topic: Topic, i: number): Promise<Msg> {
      const key = `${topic.id}:${i}`
      const hit = cache.get(key)
      if (hit) return hit
      const m = decoderFor(topic)(await bag.read(topic, i))
      cache.set(key, m)
      if (cache.size > 256) cache.delete(cache.keys().next().value as string)
      return m
    },
    columns(topic: Topic, onProgress?: (f: number) => void): Promise<Columns> {
      let p = columns.get(topic.id)
      if (!p) {
        p = loadColumns(ctx, topic, onProgress)
        columns.set(topic.id, p)
        p.catch(() => columns.delete(topic.id))
      } else if (onProgress) void p.then(() => onProgress(1))
      return p
    }
  }

  const app = el('div', 'ros-app')
  const main = el('div', 'ros-main')
  const grid = el('div', 'ros-grid')
  const overview = el('div', 'ros-overview')
  const tl = timeline(player, tr, pctx.theme, signal)
  app.append(main, tl.el)
  root.replaceChildren(app)
  root.style.overflow = 'hidden'

  // ---- panels --------------------------------------------------------------------------------------
  let frames: PanelFrame[] = []
  let nextId = 1
  const build = (specs: PanelSpec[]) => {
    for (const f of frames) f.dispose()
    frames = specs.map((s) => {
      const spec = { ...s, id: s.id || nextId++ }
      nextId = Math.max(nextId, spec.id + 1)
      const frame: PanelFrame = panelFrame(ctx, spec, {
        move: (dir) => {
          const i = frames.indexOf(frame)
          const j = i + dir
          if (j < 0 || j >= frames.length) return
          ;[frames[i], frames[j]] = [frames[j], frames[i]]
          grid.replaceChildren(...frames.map((f) => f.el))
          ;(frame.el.querySelector(`button[title^="${dir < 0 ? tr('앞으로', 'Move earlier') : tr('뒤로', 'Move later')}"]`) as HTMLElement | null)?.focus()
        },
        close: () => {
          frame.dispose()
          frames = frames.filter((f) => f !== frame)
          frame.el.remove()
          if (!frames.length) grid.append(emptyGrid())
          updateInfo()
        },
        widen: () => rebuildOne(frame, { ...frame.spec, wide: !frame.spec.wide }),
        retopic: (topic) => rebuildOne(frame, { ...frame.spec, topic, fields: undefined })
      })
      return frame
    })
    grid.replaceChildren(...frames.map((f) => f.el))
    if (!frames.length) grid.append(emptyGrid())
    updateInfo()
  }
  const specs = (): PanelSpec[] => frames.map((f) => ({ ...f.spec, fields: f.impl?.fields?.() ?? f.spec.fields }))
  const rebuildOne = (frame: PanelFrame, spec: PanelSpec) => {
    const all = specs()
    const i = frames.indexOf(frame)
    all[i] = spec
    build(all)
  }
  const emptyGrid = () => el('div', 'ros-empty', tr('패널이 없습니다. 도구 모음의 "패널 추가"로 추가하세요.', 'No panels. Add one with "Add panel" in the toolbar.'))
  const addPanel = (kind: PanelKind, topic: number) => {
    build([...specs(), { id: nextId++, kind, topic }])
    setView('panels')
    frames.at(-1)?.el.scrollIntoView?.({ block: 'nearest' })
  }

  // ---- overview ------------------------------------------------------------------------------------
  const renderOverview = () => {
    overview.replaceChildren()
    const facts = el('section')
    facts.append(el('h3', undefined, tr('파일 정보', 'File')))
    const dl = el('dl', 'ros-kv')
    const kv = (k: string, v: string) => dl.append(el('dt', undefined, k), el('dd', undefined, v))
    kv(tr('형식', 'Format'), bag.format)
    kv(tr('크기', 'Size'), formatBytes(bag.size))
    kv(tr('길이', 'Duration'), fmtDuration(bag.end - bag.start))
    kv(tr('시작', 'Start'), fmtAbs(bag.start))
    kv(tr('끝', 'End'), fmtAbs(bag.end))
    kv(tr('메시지', 'Messages'), bag.messageCount.toLocaleString())
    kv(tr('토픽', 'Topics'), bag.topics.length.toLocaleString())
    kv(tr('압축', 'Compression'), bag.compression)
    for (const [ko, en, v] of bag.info) kv(tr(ko, en), v)
    facts.append(dl)
    overview.append(facts)
    if (bag.notes.length) {
      const ul = el('ul', 'ros-notes')
      for (const n of bag.notes) ul.append(el('li', undefined, tr(n.ko, n.en)))
      overview.append(ul)
    }
    const sec = el('section')
    sec.append(el('h3', undefined, tr('토픽', 'Topics')))
    const table = el('table', 'ros-table ros-topics')
    const head = el('tr')
    for (const h of [tr('토픽', 'Topic'), tr('형식', 'Type'), tr('메시지 수', 'Count'), tr('빈도', 'Frequency'), tr('인코딩', 'Encoding'), tr('정의', 'Definition'), tr('보기', 'View')]) head.append(el('th', undefined, h))
    const thead = el('thead')
    thead.append(head)
    const tbody = el('tbody')
    for (const t of bag.topics) {
      const tr0 = el('tr')
      tr0.dataset.topic = t.name
      const span = t.count > 1 ? t.times[t.count - 1] - t.times[0] : 0
      const hz = span > 0 ? (t.count - 1) / span : 0
      const name = el('td')
      name.append(el('code', undefined, t.name))
      const type = el('td')
      type.append(el('code', undefined, t.type))
      type.title = t.extra.map(([k, v]) => `${k}: ${v}`).join('\n')
      const def = el('td', t.defSource === 'none' ? 'ros-def-none' : '', t.defSource === 'file' ? tr('파일', 'file') : t.defSource === 'builtin' ? tr('내장', 'built-in') : tr('없음 (바이트로 표시)', 'none (shown as bytes)'))
      const views = el('td')
      for (const k of kindsFor(t)) if (t.count) views.append(button(`+ ${tr(...KIND_LABEL[k])}`, tr(`${t.name}을(를) ${KIND_LABEL[k][0]} 패널로 추가`, `Add ${t.name} as a ${KIND_LABEL[k][1].toLowerCase()} panel`), () => addPanel(k, t.id)), ' ')
      tr0.append(name, type, el('td', 'num', t.count.toLocaleString()), el('td', 'num', hz ? `${hz >= 10 ? hz.toFixed(1) : hz.toFixed(2)} Hz` : '—'), el('td', undefined, `${t.encoding}${t.schemaEncoding && t.schemaEncoding !== t.encoding ? ` · ${t.schemaEncoding}` : ''}`), def, views)
      tbody.append(tr0)
    }
    table.append(thead, tbody)
    sec.append(table)
    overview.append(sec)
  }

  // ---- toolbar -------------------------------------------------------------------------------------
  let view: 'panels' | 'overview' = 'panels'
  const panelsBtn = toolbar.button({ label: tr('패널', 'Panels'), title: tr('패널 보기', 'Panels view'), onClick: () => setView('panels') })
  const overviewBtn = toolbar.button({ label: tr('개요', 'Overview'), title: tr('파일 정보와 토픽 목록', 'File facts and the topic list'), onClick: () => setView('overview') })
  toolbar.separator()
  const addOptions = [{ value: '', label: tr('+ 패널 추가…', '+ Add panel…') }]
  for (const t of bag.topics) if (t.count) for (const k of kindsFor(t)) addOptions.push({ value: `${k}:${t.id}`, label: `${tr(...KIND_LABEL[k])} · ${t.name}` })
  const addSel = toolbar.select(tr('패널 추가', 'Add panel'), addOptions, (v) => {
    if (!v) return
    const [k, id] = v.split(':')
    addSel.value = ''
    addPanel(k as PanelKind, Number(id))
  })
  toolbar.button({ label: '↺', title: tr('패널 배치 초기화', 'Reset the panel layout'), onClick: () => build(autoLayout(bag.topics, pctx.compact)) })
  const setView = (v: 'panels' | 'overview') => {
    view = v
    panelsBtn.setAttribute('aria-pressed', String(v === 'panels'))
    overviewBtn.setAttribute('aria-pressed', String(v === 'overview'))
    main.replaceChildren(v === 'panels' ? grid : overview)
    if (v === 'overview') renderOverview()
    document.body.dataset.rosView = v
  }
  const updateInfo = () =>
    toolbar.info(
      `${bag.format} · ${bag.topics.length} ${tr('토픽', 'topics')} · ${bag.messageCount.toLocaleString()} ${tr('메시지', 'messages')} · ${fmtDuration(bag.end - bag.start)} · ${formatBytes(bag.size)}${bag.notes.length ? ' · ⚠' : ''}`
    )

  // ---- clock → panels, keys, theme ---------------------------------------------------------------
  player.onTime((t) => {
    for (const f of frames) f.impl?.update(t)
    document.body.dataset.rosTime = (t - bag.start).toFixed(3)
  })
  player.onState(() => (document.body.dataset.rosPlaying = String(player.playing)))
  const onKey = (e: KeyboardEvent) => {
    const tgt = e.target as HTMLElement | null
    if (tgt && (tgt.closest('input, select, textarea, [contenteditable="true"]') || (tgt.tagName === 'BUTTON' && e.key === ' '))) return
    if (e.key === ' ' || e.key === 'k') player.toggle()
    else if (e.key === 'ArrowRight') player.step(1)
    else if (e.key === 'ArrowLeft') player.step(-1)
    else if (e.key === 'Home') player.seek(bag.start)
    else if (e.key === 'End') player.seek(bag.end)
    else return
    e.preventDefault()
  }
  document.addEventListener('keydown', onKey)
  pctx.onTheme(() => {
    for (const f of frames) f.impl?.theme?.()
    tl.repaint()
  })

  setView('panels')
  build(autoLayout(bag.topics, pctx.compact))
  document.body.dataset.rosTime = '0.000'
  document.body.dataset.rosPlaying = 'false'
  return () => {
    player.dispose()
    for (const f of frames) f.dispose()
    document.removeEventListener('keydown', onKey)
    style.remove()
    delete document.body.dataset.rosView
    delete document.body.dataset.rosTime
    delete document.body.dataset.rosPlaying
  }
}
