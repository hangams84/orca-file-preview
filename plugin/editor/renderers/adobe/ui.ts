/** Layout shared by the Photoshop and Illustrator previews: a tab strip over panes that fill the content
 *  area, a side panel (layers) beside the picture that becomes a drawer on phones, notes, key/value
 *  tables. Theme colours come from Orca's CSS variables. */
import type { PreviewContext } from '../../core/types.ts'
import { h } from '../../core/ui.ts'
import { adoptStyle } from '../media/styles.ts'

const CSS = `
.adb-root { position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden; }
.adb-tabs { flex: none; display: flex; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid var(--orca-border, #ddd); overflow-x: auto; }
.adb-tabs button { font: inherit; font-size: 12.5px; padding: 4px 12px; border: 1px solid transparent; border-bottom: none; border-radius: 6px 6px 0 0;
  background: transparent; color: var(--orca-muted-foreground, #666); cursor: pointer; white-space: nowrap; min-height: 28px; }
.adb-tabs button[aria-selected="true"] { background: var(--orca-card, #fafafa); color: var(--orca-foreground, #111); border-color: var(--orca-border, #ddd); margin-bottom: -1px; }
.adb-tabs button:focus-visible { outline: 2px solid var(--orca-ring, #48f); outline-offset: -2px; }
.adb-body { position: relative; flex: 1 1 auto; min-height: 0; display: flex; }
.adb-pane { position: relative; flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.adb-pane[hidden] { display: none; }
.adb-main { position: relative; flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.adb-scroll { position: relative; flex: 1 1 auto; min-height: 0; overflow: auto; outline: none; touch-action: pan-x pan-y; }
.adb-note { flex: none; display: flex; gap: 8px; align-items: flex-start; padding: 6px 10px; font-size: 12px; border-bottom: 1px solid var(--orca-border, #ddd);
  background: var(--orca-muted, #f4f4f5); color: var(--orca-foreground, inherit); }
.adb-note[hidden] { display: none; }
.adb-note > span { flex: 1 1 auto; white-space: pre-line; }
.adb-note button { font: inherit; color: var(--orca-secondary-foreground, inherit); background: var(--orca-secondary, #eee); flex: none;
  border: 1px solid var(--orca-input, var(--orca-border, #ccc)); border-radius: var(--orca-radius, 6px); min-height: 26px; padding: 0 8px; cursor: pointer; }
.adb-note button:hover { background: var(--orca-accent, #e4e4e4); }
.adb-side { flex: none; width: 290px; max-width: 75vw; display: flex; flex-direction: column; border-left: 1px solid var(--orca-border, #ccc);
  background: var(--orca-card, #fafafa); color: var(--orca-card-foreground, inherit); font-size: 12px; min-height: 0; }
.adb-side[hidden] { display: none; }
.adb-side > header { flex: none; display: flex; gap: 6px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #ddd); }
.adb-side > header strong { flex: 1 1 auto; }
.adb-side > header button { font: inherit; padding: 1px 6px; border-radius: 4px; border: 1px solid var(--orca-border, #ccc); background: var(--orca-secondary, #eee);
  color: var(--orca-secondary-foreground, inherit); cursor: pointer; min-height: 24px; }
.adb-side > .adb-list { flex: 1 1 auto; overflow: auto; padding: 2px 0; }
.adb-info { overflow: auto; padding: 12px 16px; box-sizing: border-box; font-size: 12.5px; flex: 1 1 auto; }
.adb-info h3 { font-size: 13px; margin: 16px 0 6px; }
.adb-info h3:first-child { margin-top: 0; }
.adb-info table { border-collapse: collapse; max-width: 900px; width: 100%; }
.adb-info th, .adb-info td { text-align: left; vertical-align: top; padding: 3px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); overflow-wrap: anywhere; }
.adb-info th { color: var(--orca-muted-foreground, #666); font-weight: 500; width: 30%; }
.adb-info table.adb-grid th { width: auto; background: var(--orca-muted, #f4f4f5); color: var(--orca-foreground, inherit); font-weight: 600; }
.adb-info ul { margin: 0; padding-left: 18px; }
.adb-info pre { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; font: 12px ui-monospace, SFMono-Regular, Consolas, monospace; }
.adb-info .adb-thumb { max-width: min(100%, 360px); max-height: 320px; display: block; margin: 4px 0 8px; border: 1px solid var(--orca-border, #ddd);
  background: repeating-conic-gradient(#cfcfcf 0 25%, #f5f5f5 0 50%) 0 0 / 16px 16px; }
.adb-swatch { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 1px solid rgba(128,128,128,.6); vertical-align: -2px; margin-right: 6px; }
.adb-muted { color: var(--orca-muted-foreground, #777); }
.adb-center { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 16px; box-sizing: border-box; }
@media (max-width: 600px) {
  .adb-side { position: absolute; right: 0; top: 0; bottom: 0; z-index: 6; width: 82vw; box-shadow: -2px 0 8px rgba(0,0,0,.3); }
  .adb-info { padding: 10px; }
  .adb-info th { width: 38%; }
}
`

export interface Frame {
  wrap: HTMLElement
  addTab(id: string, label: string, pane: HTMLElement): HTMLButtonElement
  select(id: string): void
  current(): string
  onSelect(fn: (id: string) => void): void
}

/** Replaces the content area with a tab strip and a body; panes are added with addTab. */
export function createFrame(ctx: PreviewContext): Frame {
  adoptStyle('adobe', CSS)
  const { root } = ctx
  root.style.overflow = 'hidden'
  const wrap = h('div', 'adb-root')
  const tabs = h('div', 'adb-tabs')
  tabs.setAttribute('role', 'tablist')
  const body = h('div', 'adb-body')
  // critical layout inline as well (see media/styles.ts)
  wrap.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden'
  body.style.cssText = 'position:relative;flex:1 1 auto;min-height:0;display:flex'
  wrap.append(tabs, body)
  root.replaceChildren(wrap)
  const panes: Record<string, HTMLElement> = {}
  const buttons: Record<string, HTMLButtonElement> = {}
  const listeners: ((id: string) => void)[] = []
  let cur = ''
  const select = (id: string) => {
    if (!panes[id]) return
    cur = id
    for (const [k, p] of Object.entries(panes)) {
      p.hidden = k !== id
      buttons[k].setAttribute('aria-selected', String(k === id))
      buttons[k].tabIndex = k === id ? 0 : -1
    }
    for (const l of listeners) l(id)
  }
  return {
    wrap,
    addTab(id, label, pane) {
      const b = h('button', undefined, label)
      b.type = 'button'
      b.setAttribute('role', 'tab')
      b.dataset.tab = id
      b.onclick = () => select(id)
      tabs.append(b)
      buttons[id] = b
      pane.classList.add('adb-pane')
      pane.setAttribute('role', 'tabpanel')
      pane.hidden = true
      panes[id] = pane
      body.append(pane)
      // a single tab needs no strip
      tabs.hidden = Object.keys(panes).length < 2
      return b
    },
    select,
    current: () => cur,
    onSelect: (fn) => listeners.push(fn)
  }
}

/** A note bar (hidden when empty) with optional buttons. */
export function noteBar(): { el: HTMLElement; set(text: string | null, buttons?: { label: string; onClick: () => void }[]): void } {
  const el = h('div', 'adb-note')
  el.setAttribute('role', 'note')
  el.hidden = true
  return {
    el,
    set(text, buttons = []) {
      el.replaceChildren()
      el.hidden = !text
      if (!text) return
      el.append(h('span', undefined, text))
      for (const b of buttons) {
        const btn = h('button', undefined, b.label)
        btn.type = 'button'
        btn.onclick = b.onClick
        el.append(btn)
      }
    }
  }
}

export type Cell = string | number | Node | null | undefined

/** A two-column key/value table; rows with an empty value are left out. */
export function kvTable(rows: [string, Cell][]): HTMLTableElement {
  const t = h('table')
  for (const [k, v] of rows) {
    if (v == null || v === '') continue
    const tr = h('tr')
    const th = h('th', undefined, k)
    th.scope = 'row'
    const td = h('td')
    if (v instanceof Node) td.append(v)
    else td.textContent = typeof v === 'number' ? v.toLocaleString('en-US') : v
    tr.append(th, td)
    t.append(tr)
  }
  return t
}

/** A table with a header row. */
export function gridTable(headers: string[], rows: Cell[][]): HTMLElement {
  const wrap = h('div')
  wrap.style.overflowX = 'auto'
  const t = h('table', 'adb-grid')
  const hr = h('tr')
  for (const x of headers) {
    const th = h('th', undefined, x)
    th.scope = 'col'
    hr.append(th)
  }
  t.append(hr)
  for (const r of rows) {
    const tr = h('tr')
    for (const c of r) {
      const td = h('td')
      if (c instanceof Node) td.append(c)
      else if (c != null) td.textContent = typeof c === 'number' ? c.toLocaleString('en-US') : c
      tr.append(td)
    }
    t.append(tr)
  }
  wrap.append(t)
  return wrap
}

export function swatch(css: string, title?: string): HTMLElement {
  const s = h('span', 'adb-swatch')
  s.style.background = css
  if (title) s.title = title
  return s
}
