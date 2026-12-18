/** Messages of one topic as a list (time and a one-line summary; log levels marked) beside the expandable
 *  tree of the current message. A filter searches the summaries. Clicking a row seeks the shared clock.
 *  Topics with at most 5,000 messages are summarised whole in the background; larger topics show the 300
 *  messages around the current time. */
import { breathe } from '../model.ts'
import type { Msg } from '../deserialize.ts'
import { el, fmtRel, Follower, isLogType, logLevel, messageTree, summary } from './common.ts'
import type { PanelEnv, PanelImpl } from './panels.ts'

const FULL_LIMIT = 5000
const WINDOW = 300
const SHOWN = 400

export function tablePanel(env: PanelEnv): PanelImpl {
  const { ctx, body, foot, topic } = env
  const { tr, player } = ctx
  const wrap = el('div', 'ros-msgs')
  const bar = el('div', 'ros-msgs-bar')
  const filter = el('input')
  filter.type = 'search'
  filter.placeholder = tr('필터 (요약 검색)', 'Filter (search summaries)')
  filter.setAttribute('aria-label', filter.placeholder)
  bar.append(filter)
  const split = el('div', 'ros-msgs-split')
  const list = el('div', 'ros-msgs-list')
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', tr('메시지 목록', 'Messages'))
  const detail = el('div', 'ros-msgs-detail')
  split.append(list, detail)
  wrap.append(bar, split)
  body.append(wrap)
  const isLog = isLogType(topic.key)
  const full = topic.count <= FULL_LIMIT
  const rows = new Map<number, { text: string; level: number }>()
  let current = -1

  const rowOf = (m: Msg) => ({ text: summary(topic, m), level: isLog ? logLevel(Number(m.level)).rank : 1 })

  async function ensure(from: number, to: number): Promise<void> {
    for (let i = Math.max(0, from); i <= Math.min(topic.count - 1, to); i++) {
      if (rows.has(i)) continue
      try {
        rows.set(i, rowOf(await ctx.decode(topic, i)))
      } catch (e) {
        rows.set(i, { text: `⚠ ${(e as Error)?.message ?? e}`, level: 3 })
      }
      if (ctx.signal.aborted) return
    }
  }

  function draw(): void {
    const q = filter.value.trim().toLowerCase()
    list.replaceChildren()
    let idx: number[]
    if (full || q) {
      idx = [...rows.keys()].sort((a, b) => a - b)
      if (q) idx = idx.filter((i) => rows.get(i)!.text.toLowerCase().includes(q))
      // keep the current message near the middle when the list is long
      if (idx.length > SHOWN) {
        const at = Math.max(0, idx.findIndex((i) => i >= current))
        const a = Math.max(0, Math.min(idx.length - SHOWN, at - SHOWN / 2))
        idx = idx.slice(a, a + SHOWN)
      }
    } else {
      idx = []
      for (let i = Math.max(0, current - WINDOW / 2); i <= Math.min(topic.count - 1, current + WINDOW / 2); i++) if (rows.has(i)) idx.push(i)
    }
    let currentRow: HTMLElement | null = null
    for (const i of idx) {
      const r = rows.get(i)!
      const row = el('div', `ros-row lv${r.level}`)
      row.setAttribute('role', 'option')
      row.dataset.index = String(i)
      if (i === current) {
        row.setAttribute('aria-current', 'true')
        row.setAttribute('aria-selected', 'true')
        currentRow = row
      }
      row.append(el('span', 't', fmtRel(topic.times[i], player.start)), el('span', 's', r.text))
      row.title = r.text
      row.addEventListener('click', () => player.seek(topic.times[i]))
      list.append(row)
    }
    if (!idx.length) list.append(el('div', 'ros-empty', q ? tr('일치하는 메시지가 없습니다', 'No matching messages') : tr('메시지를 읽는 중…', 'Reading messages…')))
    if (currentRow) {
      const r = currentRow
      const top = r.offsetTop - list.clientHeight / 2
      list.scrollTop = Math.max(0, top)
    }
    foot.textContent = `${topic.name} · ${topic.count.toLocaleString()} ${tr('개 메시지', 'messages')}${q ? ` · ${tr('일치', 'matches')} ${idx.length}` : ''}${!full ? tr(' · 현재 시각 주변만 표시', ' · showing the messages around the current time') : ''}`
    body.dataset.rows = String(idx.length)
  }

  async function loadAll(): Promise<void> {
    for (let i = 0; i < topic.count; i += 200) {
      await ensure(i, i + 199)
      if (ctx.signal.aborted) return
      draw()
      await breathe()
    }
    body.dataset.ready = '1'
    draw()
  }

  filter.addEventListener('input', () => draw())
  const follower = new Follower(
    ctx,
    topic,
    async (m, i) => {
      current = i
      detail.replaceChildren()
      if (m) {
        detail.append(el('div', 'ros-tree-note', `#${i + 1} · ${fmtRel(topic.times[i], player.start)}`), messageTree(m, tr))
        if (!rows.has(i)) rows.set(i, rowOf(m))
      } else detail.append(el('div', 'ros-tree-note', tr('이 시각 이전의 메시지가 없습니다', 'No message at or before this time')))
      if (!full) {
        await ensure(i - WINDOW / 2, i + WINDOW / 2)
        body.dataset.ready = '1'
      }
      draw()
      body.dataset.index = String(i)
    },
    (e) => {
      detail.replaceChildren(el('div', 'ros-tree-note', String((e as Error)?.message ?? e)))
    }
  )
  if (full) void loadAll()
  return {
    update: (t) => follower.update(t),
    dispose: () => {}
  }
}
