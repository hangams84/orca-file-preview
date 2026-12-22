/** Panel sections for the simulation formats drawn by the robot scene (renderers/urdf.ts mountRobot):
 *  a heading and a list or a compact table, in the scene's own panel classes. */
import { h } from '../../core/ui.ts'

const STYLE = `.fp-sim-table{width:calc(100% - 20px);margin:0 10px 6px;border-collapse:collapse;font-size:11px;table-layout:fixed}
.fp-sim-table th,.fp-sim-table td{text-align:left;padding:2px 4px;border-bottom:1px solid var(--orca-border,#ddd);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fp-sim-table th{color:var(--orca-muted-foreground,#666);font-weight:600}
.fp-sim-keys{display:flex;flex-wrap:wrap;gap:4px;padding:2px 10px 6px}
.fp-sim-keys button{font:inherit;font-size:11px;cursor:pointer;color:var(--orca-secondary-foreground,inherit);background:var(--orca-secondary,#eee);border:1px solid var(--orca-border,#ccc);border-radius:var(--orca-radius,6px);padding:1px 8px}
.fp-sim-keys button[aria-pressed="true"]{background:#2f6bff;color:#fff;border-color:#2f6bff}`

let styled = new WeakSet<HTMLElement>()

function ensureStyle(panel: HTMLElement): void {
  if (styled.has(panel)) return
  styled.add(panel)
  panel.append(h('style', undefined, STYLE))
}

export function heading(panel: HTMLElement, title: string): HTMLElement {
  ensureStyle(panel)
  const hd = h('h3', undefined, title)
  panel.append(hd)
  return hd
}

/** A table of rows (at most `max` shown); nothing when there are no rows. Cells get their text as a tooltip. */
export function table(panel: HTMLElement, title: string, cols: string[], rows: string[][], max = 400): HTMLTableElement | null {
  if (!rows.length) return null
  heading(panel, title)
  const t = h('table', 'fp-sim-table')
  const head = h('tr')
  for (const c of cols) head.append(h('th', undefined, c))
  t.append(head)
  for (const r of rows.slice(0, max)) {
    const tr = h('tr')
    for (const c of r) {
      const td = h('td', undefined, c)
      td.title = c
      tr.append(td)
    }
    t.append(tr)
  }
  if (rows.length > max) {
    const tr = h('tr')
    const td = h('td', undefined, `… ${rows.length - max} more`)
    td.colSpan = cols.length
    tr.append(td)
    t.append(tr)
  }
  panel.append(t)
  return t
}

/** A list of items (key + text), as the robot panel lists notes and files. */
export function list(panel: HTMLElement, title: string, items: { key?: string; text: string; cls?: string }[], max = 500): void {
  if (!items.length) return
  heading(panel, title)
  const ul = h('ul', 'fp-urdf-list')
  for (const it of items.slice(0, max)) {
    const li = h('li', it.cls)
    if (it.key) li.append(h('span', 'k', it.key + ' '))
    li.append(document.createTextNode(it.text))
    ul.append(li)
  }
  if (items.length > max) ul.append(h('li', undefined, `… ${items.length - max} more`))
  panel.append(ul)
}

export function resetPanelStyles(): void {
  styled = new WeakSet()
}
