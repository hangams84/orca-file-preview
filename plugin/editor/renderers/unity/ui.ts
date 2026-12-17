/** UI pieces shared by the Unity and Unreal previews: data tables, a field inspector for Unity YAML
 *  values, colour swatches, a split list/detail layout and the stylesheet (Orca theme variables, light
 *  and dark, narrow screens). */
import type { PreviewContext } from '../../core/types.ts'
import { h } from '../../core/ui.ts'
import { adoptStyle } from '../media/styles.ts'
import { isList, isMap, type YMap, type YValue, type Ref, ref } from './yaml.ts'

const CSS = `
.fp-eng-table-wrap { overflow-x: auto; margin: 4px 0 8px; border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px); }
.fp-eng-table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
.fp-eng-table th, .fp-eng-table td { text-align: left; padding: 4px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); vertical-align: top; }
.fp-eng-table th { position: sticky; top: 0; background: var(--orca-muted, #f4f4f5); font-weight: 600; color: var(--orca-foreground, #111); white-space: nowrap; }
.fp-eng-table td { overflow-wrap: break-word; }
.fp-eng-table td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.fp-eng-table td.mono, .fp-eng-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; }
.fp-eng-table tr:last-child td { border-bottom: 0; }
.fp-eng-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.fp-eng-chip { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; border: 1px solid var(--orca-border, #ddd);
  background: var(--orca-muted, #f4f4f5); color: var(--orca-foreground, #111); white-space: nowrap; }
.fp-eng-chip.warn { border-color: #d97706; }
.fp-eng-chip.off { opacity: .6; text-decoration: line-through; }
.fp-eng-swatch { display: inline-block; width: 14px; height: 14px; border-radius: 3px; border: 1px solid var(--orca-border, #999);
  vertical-align: -2px; margin-right: 6px; background-image: linear-gradient(45deg, #bbb 25%, transparent 25%, transparent 75%, #bbb 75%), linear-gradient(45deg, #bbb 25%, #fff 25%, #fff 75%, #bbb 75%);
  background-size: 8px 8px; background-position: 0 0, 4px 4px; position: relative; overflow: hidden; }
.fp-eng-swatch > i { position: absolute; inset: 0; }
.fp-eng-fields { width: 100%; border-collapse: collapse; font-size: 12.5px; table-layout: fixed; }
.fp-eng-fields th, .fp-eng-fields td { text-align: left; vertical-align: top; padding: 4px 8px; border-bottom: 1px solid var(--orca-border, #eee); overflow-wrap: anywhere; }
.fp-eng-fields th { width: 34%; font-weight: 500; color: var(--orca-muted-foreground, #666); }
.fp-eng-fields details > summary { cursor: pointer; color: var(--orca-muted-foreground, #666); }
.fp-eng-fields .fp-eng-fields { margin: 2px 0 2px 4px; }
.fp-eng-ref { color: var(--orca-primary, #2563eb); }
.fp-eng-comp { border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px); margin: 0 0 8px; background: var(--orca-card, transparent); }
.fp-eng-comp > summary { cursor: pointer; padding: 6px 10px; font-size: 12.5px; font-weight: 600; list-style-position: inside; }
.fp-eng-comp > summary small { font-weight: 400; color: var(--orca-muted-foreground, #666); margin-left: 6px; }
.fp-eng-comp > .body { padding: 0 8px 8px; }
.fp-eng-tree { font-size: 12.5px; padding: 4px 0; }
.fp-eng-tree details { margin-left: 12px; }
.fp-eng-tree > details, .fp-eng-tree > .fp-eng-node { margin-left: 0; }
.fp-eng-tree summary { list-style: none; display: flex; align-items: center; gap: 2px; cursor: default; }
.fp-eng-tree summary::-webkit-details-marker { display: none; }
.fp-eng-tree summary::before { content: '▸'; width: 14px; flex: none; text-align: center; cursor: pointer; color: var(--orca-muted-foreground, #888); }
.fp-eng-tree details[open] > summary::before { content: '▾'; }
.fp-eng-node { display: flex; align-items: center; gap: 2px; margin-left: 12px; }
.fp-eng-node::before { content: ''; width: 14px; flex: none; }
.fp-eng-tree button.pick { font: inherit; text-align: left; border: 0; background: none; color: inherit; padding: 3px 6px; border-radius: 4px; cursor: pointer;
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-height: 26px; }
.fp-eng-tree button.pick:hover { background: var(--orca-accent, #eee); }
.fp-eng-tree button.pick[aria-current="true"] { background: var(--orca-accent, #e4e4e4); font-weight: 600; }
.fp-eng-tree button.pick.inactive { opacity: .55; }
.fp-eng-tree button.pick small { color: var(--orca-muted-foreground, #777); margin-left: 6px; font-weight: 400; }
.fp-eng-split { display: grid; grid-template-columns: minmax(220px, 34%) 1fr; gap: 14px; align-items: start; }
.fp-eng-split > .side { position: sticky; top: 0; max-height: calc(100vh - 110px); overflow: auto; border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px); }
.fp-eng-split > .main { min-width: 0; }
.fp-eng-search { width: 100%; box-sizing: border-box; font: inherit; font-size: 12.5px; padding: 6px 8px; border: 0; border-bottom: 1px solid var(--orca-border, #ddd);
  background: var(--orca-background, #fff); color: inherit; position: sticky; top: 0; z-index: 1; }
.fp-eng-insp-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin: 2px 0 8px; }
.fp-eng-insp-head h2 { font-size: 15px; margin: 0; overflow-wrap: anywhere; }
.fp-eng-insp-head small { color: var(--orca-muted-foreground, #666); }
.fp-eng-plot { width: 100%; height: auto; display: block; border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px); background: var(--orca-background, transparent); }
.fp-eng-plot text { font: 11px system-ui, sans-serif; fill: var(--orca-muted-foreground, #666); }
.fp-eng-legend { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; margin: 6px 0 10px; }
.fp-eng-legend span { display: inline-flex; align-items: center; gap: 5px; }
.fp-eng-legend i { width: 14px; height: 3px; border-radius: 2px; display: inline-block; }
.fp-eng-graph-wrap { overflow: auto; border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px); margin: 4px 0 10px; max-height: 70vh; }
.fp-eng-graph text { font: 12px system-ui, sans-serif; }
.fp-eng-thumbs { display: flex; flex-wrap: wrap; gap: 10px; margin: 6px 0 12px; }
.fp-eng-thumbs figure { margin: 0; display: flex; flex-direction: column; gap: 4px; max-width: 280px; }
.fp-eng-thumbs img { max-width: 100%; max-height: 256px; image-rendering: auto; border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px);
  background: repeating-conic-gradient(#cfcfcf 0 25%, #f5f5f5 0 50%) 0 0 / 16px 16px; }
.fp-eng-thumbs figcaption { font-size: 11.5px; color: var(--orca-muted-foreground, #666); overflow-wrap: anywhere; }
.fp-eng-pkg .leaf img.thumb { width: 28px; height: 28px; object-fit: contain; flex: none; border-radius: 3px; background: var(--orca-muted, #eee); }
.fp-eng-pkg .leaf { display: flex; align-items: center; gap: 8px; margin-left: 18px; padding: 2px 0; min-height: 30px; }
.fp-eng-pkg .leaf .name { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.fp-eng-pkg .leaf .size { flex: none; color: var(--orca-muted-foreground, #666); font-variant-numeric: tabular-nums; font-size: 12px; }
.fp-eng-pkg details { margin-left: 14px; }
.fp-eng-pkg > details { margin-left: 0; }
.fp-eng-pkg summary { cursor: pointer; padding: 3px 0; }
.fp-eng-pkg { font-size: 12.5px; }
.fp-eng-3d { position: relative; height: max(320px, calc(100vh - 200px)); border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px); overflow: hidden; }
@media (max-width: 700px) {
  .fp-eng-split { grid-template-columns: 1fr; }
  .fp-eng-split > .side { position: static; max-height: 42vh; }
  .fp-eng-fields th { width: 42%; }
  .fp-eng-table { font-size: 12px; }
  .fp-eng-3d { height: max(300px, calc(100vh - 230px)); }
  .fp-eng-pkg .leaf .size { display: none; }
}
`

export function adoptEngineStyles(): void {
  adoptStyle('engine', CSS)
}

export type Cell = string | number | HTMLElement | null | undefined

/** A table with a header row. Numeric columns align right. At most `max` rows (a "+N" line after). */
export function dataTable(headers: string[], rows: Cell[][], opts: { numeric?: number[]; mono?: number[]; max?: number; label?: string } = {}): HTMLElement {
  const wrap = h('div', 'fp-eng-table-wrap')
  const t = h('table', 'fp-eng-table')
  if (opts.label) t.setAttribute('aria-label', opts.label)
  const thead = h('thead')
  const hr = h('tr')
  for (const x of headers) {
    const th = h('th', undefined, x)
    th.scope = 'col'
    hr.append(th)
  }
  thead.append(hr)
  const tb = h('tbody')
  const max = opts.max ?? 5000
  for (const r of rows.slice(0, max)) {
    const tr = h('tr')
    r.forEach((c, i) => {
      const td = h('td')
      if (c instanceof HTMLElement) td.append(c)
      else if (c != null) td.textContent = typeof c === 'number' ? c.toLocaleString('en-US') : c
      if (opts.numeric?.includes(i)) td.className = 'num'
      else if (opts.mono?.includes(i)) td.className = 'mono'
      tr.append(td)
    })
    tb.append(tr)
  }
  t.append(thead, tb)
  wrap.append(t)
  if (rows.length > max) {
    const more = h('div', undefined, `… +${(rows.length - max).toLocaleString('en-US')}`)
    more.style.cssText = 'padding:4px 8px;font-size:12px;opacity:.75'
    wrap.append(more)
  }
  return wrap
}

export function chips(items: { text: string; title?: string; kind?: 'warn' | 'off' }[]): HTMLElement {
  const box = h('div', 'fp-eng-chips')
  for (const c of items) {
    const s = h('span', `fp-eng-chip${c.kind ? ' ' + c.kind : ''}`, c.text)
    if (c.title) s.title = c.title
    box.append(s)
  }
  return box
}

export function swatch(rgba: [number, number, number, number], text?: string): HTMLElement {
  const box = h('span')
  const sw = h('span', 'fp-eng-swatch')
  const fill = h('i')
  const c = rgba.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)) * 255))
  const a = Math.min(1, Math.max(0, Number.isFinite(rgba[3]) ? rgba[3] : 1))
  fill.style.background = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`
  sw.append(fill)
  box.append(sw, document.createTextNode(text ?? `#${c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}${a < 1 ? ` · α ${a.toFixed(2)}` : ''}`))
  return box
}

/** A list on the side (with a search box) and a detail panel; `select` fills the detail. */
export function splitView(side: HTMLElement, main: HTMLElement): HTMLElement {
  const wrap = h('div', 'fp-eng-split')
  side.classList.add('side')
  main.classList.add('main')
  wrap.append(side, main)
  return wrap
}

export function fmtNum(n: number, digits = 4): string {
  if (!Number.isFinite(n)) return String(n)
  if (Number.isInteger(n)) return String(n)
  return String(Number(n.toPrecision(digits)))
}

/** How a reference reads: `None`, a local object, a built-in resource or an asset path / GUID. */
export type RefNamer = (r: Ref) => string

const isFlatSmall = (m: YMap): boolean => {
  const keys = Object.keys(m)
  return keys.length > 0 && keys.length <= 6 && keys.every((k) => typeof m[k] === 'string' && (m[k] as string).length <= 24)
}

/** Unity YAML fields as a nested table: vectors and colours inline, references by name, long lists folded. */
export function fieldsView(value: YMap, ctx: PreviewContext, nameRef: RefNamer, depth = 0): HTMLElement {
  const t = h('table', 'fp-eng-fields')
  const tb = h('tbody')
  const keys = Object.keys(value)
  for (const k of keys.slice(0, 400)) {
    const tr = h('tr')
    const th = h('th', undefined, k)
    th.scope = 'row'
    const td = h('td')
    td.append(fieldValue(value[k], ctx, nameRef, depth))
    tr.append(th, td)
    tb.append(tr)
  }
  if (keys.length > 400) {
    const tr = h('tr')
    tr.append(h('td', undefined, `… +${keys.length - 400}`))
    tb.append(tr)
  }
  t.append(tb)
  return t
}

function fieldValue(v: YValue, ctx: PreviewContext, nameRef: RefNamer, depth: number): Node {
  if (typeof v === 'string') {
    if (v.length > 400) {
      const d = h('details')
      d.append(h('summary', undefined, `${v.slice(0, 80)}… (${v.length.toLocaleString('en-US')})`))
      const pre = h('div', 'fp-eng-mono', v.slice(0, 20000))
      pre.style.cssText = 'white-space:pre-wrap;word-break:break-all;max-height:240px;overflow:auto'
      d.append(pre)
      return d
    }
    return document.createTextNode(v === '' ? '—' : v)
  }
  const r = ref(v)
  if (r) {
    const s = h('span', 'fp-eng-ref', nameRef(r))
    s.title = `fileID ${r.fileID}${r.guid ? `, guid ${r.guid}` : ''}${r.type ? `, type ${r.type}` : ''}`
    return s
  }
  if (isMap(v)) {
    if ('r' in v && 'g' in v && 'b' in v && Object.keys(v).length <= 4) {
      return swatch([Number(v.r), Number(v.g), Number(v.b), v.a != null ? Number(v.a) : 1], Object.entries(v).map(([k, x]) => `${k} ${fmtNum(Number(x), 3)}`).join('  '))
    }
    if (!Object.keys(v).length) return document.createTextNode('{ }')
    if (isFlatSmall(v)) return document.createTextNode(Object.entries(v).map(([k, x]) => `${k}: ${x}`).join('   '))
    if (depth > 12) return document.createTextNode('{…}')
    const d = h('details')
    d.open = depth < 1 && Object.keys(v).length <= 12
    d.append(h('summary', undefined, `{${Object.keys(v).length}}`))
    let built = false
    const fill = () => {
      if (built) return
      built = true
      d.append(fieldsView(v, ctx, nameRef, depth + 1))
    }
    if (d.open) fill()
    else d.addEventListener('toggle', fill, { once: true })
    return d
  }
  if (isList(v)) {
    if (!v.length) return document.createTextNode('[ ]')
    if (v.every((x) => typeof x === 'string') && v.length <= 16 && v.join(', ').length < 200) return document.createTextNode(`[${v.join(', ')}]`)
    const d = h('details')
    d.open = depth < 1 && v.length <= 8
    d.append(h('summary', undefined, ctx.tr(`목록 ${v.length}개`, `${v.length} items`)))
    let built = false
    const fill = () => {
      if (built) return
      built = true
      const asMap = Object.create(null) as YMap
      v.slice(0, 1000).forEach((x, i) => (asMap[`[${i}]`] = x))
      d.append(fieldsView(asMap, ctx, nameRef, depth + 1))
      if (v.length > 1000) d.append(h('div', undefined, `… +${v.length - 1000}`))
    }
    if (d.open) fill()
    else d.addEventListener('toggle', fill, { once: true })
    return d
  }
  return document.createTextNode('')
}

/** A collapsible card (component in the inspector). */
export function card(title: string, sub: string, body: HTMLElement, open: boolean): HTMLElement {
  const d = h('details', 'fp-eng-comp')
  d.open = open
  const s = h('summary', undefined, title)
  if (sub) s.append(h('small', undefined, sub))
  const b = h('div', 'body')
  b.append(body)
  d.append(s, b)
  return d
}

export function baseName(p: string): string {
  return p.split(/[\\/]/).pop() ?? p
}

export function stem(p: string): string {
  return baseName(p).replace(/\.[^.]+$/, '')
}
