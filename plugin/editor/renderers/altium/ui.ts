/** Shared UI pieces of the Altium views: stylesheet, the right-hand drawer (inspector, component and net
 *  tables), sortable/filterable tables, hit picking and the selection outline. */
import type { PreviewContext } from '../../core/types.ts'
import { h } from '../../core/ui.ts'
import type { Hit } from '../kicad/view.ts'
import { Box, fmt } from './svg.ts'

export const CSS = `
.al-wrap { position: absolute; inset: 0; display: flex; }
.al-main { position: relative; flex: 1 1 auto; min-width: 0; }
.al-side { flex: none; width: 240px; display: flex; flex-direction: column; border-right: 1px solid var(--orca-border, #ddd);
  background: var(--orca-card, #fafafa); color: var(--orca-card-foreground, inherit); min-height: 0; }
.al-side input { margin: 6px; padding: 4px 6px; font: inherit; border-radius: 6px; border: 1px solid var(--orca-input, #ccc);
  background: var(--orca-background, #fff); color: inherit; }
.al-list { flex: 1 1 auto; overflow: auto; margin: 0; padding: 0 0 6px; list-style: none; }
.al-list li { padding: 3px 10px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12px; }
.al-list li:hover { background: var(--orca-accent, #e8e8e8); }
.al-list li[aria-selected="true"] { background: var(--orca-primary, #333); color: var(--orca-primary-foreground, #fff); }
.al-list li small { opacity: .65; margin-left: 6px; }
.al-drawer { position: absolute; top: 0; right: 0; bottom: 0; z-index: 5; width: min(380px, 100%); display: flex; flex-direction: column;
  background: var(--orca-popover, var(--orca-card, #fff)); color: var(--orca-popover-foreground, inherit);
  border-left: 1px solid var(--orca-border, #ccc); box-shadow: -4px 0 16px rgba(0,0,0,.18); font-size: 12px; }
.al-drawer[hidden] { display: none; }
.al-tabs { flex: none; display: flex; gap: 2px; padding: 4px 6px 0; border-bottom: 1px solid var(--orca-border, #ddd); align-items: center; }
.al-tabs button { font: inherit; background: none; border: 0; border-bottom: 2px solid transparent; padding: 5px 8px; cursor: pointer; color: inherit; opacity: .75; }
.al-tabs button[aria-selected="true"] { border-bottom-color: var(--orca-primary, #333); opacity: 1; font-weight: 600; }
.al-tabs .al-x { margin-left: auto; opacity: .8; }
.al-body { flex: 1 1 auto; overflow: auto; padding: 8px 10px 16px; min-height: 0; }
.al-body h4 { margin: 10px 0 4px; font-size: 12px; font-weight: 600; }
.al-body h4:first-child { margin-top: 0; }
.al-kv { border-collapse: collapse; width: 100%; table-layout: fixed; }
.al-kv th, .al-kv td { text-align: left; vertical-align: top; padding: 3px 6px; border-bottom: 1px solid var(--orca-border, #e5e5e5); overflow-wrap: anywhere; }
.al-kv th { width: 38%; font-weight: 500; opacity: .75; }
.al-tbl { border-collapse: collapse; width: 100%; font-size: 12px; }
.al-tbl th, .al-tbl td { text-align: left; padding: 3px 6px; border-bottom: 1px solid var(--orca-border, #e5e5e5); vertical-align: top; overflow-wrap: anywhere; }
.al-tbl th { position: sticky; top: -8px; background: var(--orca-popover, var(--orca-card, #fff)); cursor: pointer; user-select: none; font-weight: 600; }
.al-tbl tr.al-click { cursor: pointer; }
.al-tbl tr.al-click:hover td { background: var(--orca-accent, #eee); }
.al-tbl tr[aria-selected="true"] td { background: var(--orca-accent, #e4e4e4); font-weight: 600; }
.al-filter { width: 100%; box-sizing: border-box; margin: 0 0 6px; padding: 4px 6px; font: inherit; border-radius: 6px; border: 1px solid var(--orca-input, #ccc);
  background: var(--orca-background, #fff); color: inherit; }
.al-muted { opacity: .7; }
.al-btn { font: inherit; font-size: 12px; padding: 2px 8px; border-radius: 6px; border: 1px solid var(--orca-border, #ccc); background: var(--orca-secondary, #eee);
  color: inherit; cursor: pointer; margin: 2px 4px 2px 0; }
.al-btn:disabled { opacity: .5; cursor: default; }
.al-note { position: absolute; left: 8px; bottom: 8px; z-index: 4; max-width: min(460px, calc(100% - 16px)); max-height: 40%; overflow: auto;
  background: var(--orca-popover, var(--orca-card, #fff)); color: var(--orca-popover-foreground, inherit); border: 1px solid var(--orca-border, #ccc);
  border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.2); padding: 6px 10px; font-size: 12px; line-height: 1.45; }
.al-note button { font: inherit; font-size: 11px; margin-left: 6px; padding: 0 6px; border-radius: 5px; border: 1px solid var(--orca-border, #ccc);
  background: var(--orca-secondary, #eee); color: inherit; cursor: pointer; }
.al-layers { position: absolute; top: 8px; left: 8px; z-index: 4; max-height: calc(100% - 16px); overflow: auto; min-width: 190px;
  background: var(--orca-popover, var(--orca-card, #fff)); color: var(--orca-popover-foreground, inherit);
  border: 1px solid var(--orca-border, #ccc); border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.25); padding: 6px 0; font-size: 12px; }
.al-layers label { display: flex; align-items: center; gap: 6px; padding: 2px 10px; cursor: pointer; white-space: nowrap; }
.al-layers label:hover { background: var(--orca-accent, #eee); }
.al-layers .al-sw { width: 12px; height: 12px; border-radius: 3px; flex: none; border: 1px solid rgba(127,127,127,.5); }
.al-layers .al-row { display: flex; gap: 4px; padding: 2px 8px 6px; flex-wrap: wrap; }
.al-layers h3 { margin: 4px 10px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; opacity: .7; font-weight: 600; }
.al-sel { fill: none; stroke-width: 2px; vector-effect: non-scaling-stroke; pointer-events: none; stroke-dasharray: 6 3; }
.fp-drop-over .al-main { outline: 2px dashed var(--orca-primary, #48f); outline-offset: -6px; }
@media (max-width: 600px) {
  .al-side { display: none; }
  .al-drawer { top: auto; height: 55%; width: 100%; border-left: 0; border-top: 1px solid var(--orca-border, #ccc); }
  .al-layers { right: 8px; min-width: 0; }
}
`

export function kv(rows: [string, string | number | HTMLElement | null | undefined][]): HTMLElement {
  const t = h('table', 'al-kv')
  for (const [k, v] of rows) {
    if (v == null || v === '') continue
    const tr = h('tr')
    const th = h('th', undefined, k)
    const td = h('td')
    if (v instanceof HTMLElement) td.append(v)
    else td.textContent = String(v)
    tr.append(th, td)
    t.append(tr)
  }
  return t
}

export interface Column<T> {
  label: string
  get(row: T): string | number
  /** Numeric sort. */
  num?: boolean
}

/** A sortable table with a filter box. `onPick` makes rows clickable. */
export function table<T>(cols: Column<T>[], rows: T[], tr: PreviewContext['tr'], onPick?: (row: T, el: HTMLTableRowElement) => void, max = 3000): HTMLElement {
  const wrap = h('div')
  const filter = h('input', 'al-filter')
  filter.type = 'search'
  filter.placeholder = tr('검색', 'Filter')
  filter.setAttribute('aria-label', filter.placeholder)
  const t = h('table', 'al-tbl')
  const thead = h('thead')
  const hr = h('tr')
  const tbody = h('tbody')
  let sortCol = -1
  let dir = 1
  const render = () => {
    const q = filter.value.trim().toLowerCase()
    let list = q ? rows.filter((r) => cols.some((c) => String(c.get(r)).toLowerCase().includes(q))) : rows.slice()
    if (sortCol >= 0) {
      const c = cols[sortCol]
      list.sort((a, b) => {
        const x = c.get(a)
        const y = c.get(b)
        return dir * (c.num ? Number(x) - Number(y) : String(x).localeCompare(String(y), undefined, { numeric: true }))
      })
    }
    const more = list.length - max
    list = list.slice(0, max)
    tbody.replaceChildren(
      ...list.map((r) => {
        const row = h('tr')
        for (const c of cols) row.append(h('td', undefined, String(c.get(r))))
        if (onPick) {
          row.className = 'al-click'
          row.tabIndex = 0
          row.addEventListener('click', () => {
            tbody.querySelectorAll('tr[aria-selected]').forEach((x) => x.removeAttribute('aria-selected'))
            row.setAttribute('aria-selected', 'true')
            onPick(r, row)
          })
          row.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') row.click()
          })
        }
        return row
      })
    )
    if (more > 0) {
      const tr0 = h('tr')
      const td = h('td', 'al-muted', `… +${more}`)
      td.colSpan = cols.length
      tr0.append(td)
      tbody.append(tr0)
    }
  }
  cols.forEach((c, i) => {
    const th = h('th', undefined, c.label)
    th.addEventListener('click', () => {
      if (sortCol === i) dir = -dir
      else {
        sortCol = i
        dir = 1
      }
      render()
    })
    hr.append(th)
  })
  thead.append(hr)
  t.append(thead, tbody)
  filter.addEventListener('input', render)
  render()
  if (rows.length > 8) wrap.append(filter)
  wrap.append(t)
  return wrap
}

export interface Drawer {
  el: HTMLElement
  /** Shows the drawer on a tab (building it when needed). */
  show(tab: string): void
  hide(): void
  /** Replaces a tab's content. */
  set(tab: string, content: () => HTMLElement): void
  toggle(): void
  readonly open: boolean
}

export function createDrawer(host: HTMLElement, tabs: { id: string; label: string }[], tr: PreviewContext['tr']): Drawer {
  const el = h('div', 'al-drawer')
  el.hidden = true
  el.setAttribute('role', 'complementary')
  const strip = h('div', 'al-tabs')
  strip.setAttribute('role', 'tablist')
  const body = h('div', 'al-body')
  const builders = new Map<string, () => HTMLElement>()
  const built = new Map<string, HTMLElement>()
  const btns = new Map<string, HTMLButtonElement>()
  let current = tabs[0]?.id ?? ''
  for (const t of tabs) {
    const b = h('button', undefined, t.label)
    b.type = 'button'
    b.setAttribute('role', 'tab')
    b.dataset.tab = t.id
    b.addEventListener('click', () => show(t.id))
    btns.set(t.id, b)
    strip.append(b)
  }
  const x = h('button', 'al-x', '×')
  x.type = 'button'
  x.title = tr('닫기', 'Close')
  x.setAttribute('aria-label', x.title)
  x.addEventListener('click', () => (el.hidden = true))
  strip.append(x)
  el.append(strip, body)
  host.append(el)
  const show = (id: string) => {
    current = id
    el.hidden = false
    for (const [k, b] of btns) b.setAttribute('aria-selected', String(k === id))
    let c = built.get(id)
    if (!c) {
      const make = builders.get(id)
      c = make ? make() : h('div', 'al-muted', '—')
      built.set(id, c)
    }
    body.replaceChildren(c)
    body.scrollTop = 0
  }
  return {
    el,
    show,
    hide: () => (el.hidden = true),
    set(tab, content) {
      builders.set(tab, content)
      built.delete(tab)
      if (!el.hidden && current === tab) show(tab)
    },
    toggle() {
      if (el.hidden) show(current)
      else el.hidden = true
    },
    get open() {
      return !el.hidden
    }
  }
}

export interface Pickable {
  box: Box
  seg?: [number, number, number, number, number?]
  title: string
  lines: string[]
  d?: string
}

/** The item under a world point: the smallest box that contains it (segments by distance). */
export function pick<T extends Pickable>(items: T[], x: number, y: number, tol: number, rank: (t: T) => number = () => 0): T | null {
  let best: T | null = null
  let bestScore = Infinity
  for (const it of items) {
    if (!it.box.contains(x, y, tol)) continue
    let score: number
    if (it.seg) {
      const [x0, y0, x1, y1, w = 0] = it.seg
      const dx = x1 - x0
      const dy = y1 - y0
      const l2 = dx * dx + dy * dy
      const t = l2 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)) : 0
      const d = Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy))
      if (d > tol + w) continue
      score = rank(it) * 1e12 + d * d
    } else score = rank(it) * 1e12 + it.box.w * it.box.h
    if (score < bestScore) {
      bestScore = score
      best = it
    }
  }
  return best
}

export const boxPath = (b: Box, pad = 0): string => `M${fmt(b.x0 - pad)} ${fmt(b.y0 - pad)}H${fmt(b.x1 + pad)}V${fmt(b.y1 + pad)}H${fmt(b.x0 - pad)}Z`

export function toHit(p: Pickable | null): Hit | null {
  if (!p) return null
  return { title: p.title, lines: p.lines.filter(Boolean), d: p.d ?? (p.seg ? `M${fmt(p.seg[0])} ${fmt(p.seg[1])}L${fmt(p.seg[2])} ${fmt(p.seg[3])}` : boxPath(p.box)) }
}

const NS = 'http://www.w3.org/2000/svg'

/** A persistent selection outline in the view's content group. */
export function selectionOutline(content: SVGGElement, d: string | null, color: string): void {
  content.querySelector(':scope > path.al-sel')?.remove()
  if (!d) return
  const p = document.createElementNS(NS, 'path')
  p.setAttribute('class', 'al-sel')
  p.setAttribute('d', d)
  p.setAttribute('stroke', color)
  content.append(p)
}

export function note(host: HTMLElement, lines: string[], tr: PreviewContext['tr']): HTMLElement | null {
  if (!lines.length) return null
  const n = h('div', 'al-note')
  n.setAttribute('role', 'note')
  const first = h('div', undefined, lines[0])
  const close = h('button', undefined, '×')
  close.type = 'button'
  close.title = tr('닫기', 'Close')
  close.setAttribute('aria-label', close.title)
  close.addEventListener('click', () => n.remove())
  first.append(close)
  n.append(first, ...lines.slice(1).map((l) => h('div', undefined, l)))
  host.append(n)
  return n
}
