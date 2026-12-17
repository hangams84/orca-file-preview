/** The attribute table: one layer at a time, sortable columns, a filter over every cell and virtual
 *  scrolling (only the rows in view exist in the DOM), so 300k-row tables scroll smoothly. */
import { h } from '../../core/ui.ts'
import type { Layer } from './model.ts'

const ROW = 26

export function cellText(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(+v.toPrecision(12))
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v)
    } catch {
      return String(v)
    }
  }
  return String(v)
}

export interface TableHandle {
  el: HTMLElement
  show(layer: number): void
  refresh(): void
  /** Layer index currently shown. */
  current(): number
}

export function attributeTable(
  layers: Layer[],
  tr: (ko: string, en: string) => string,
  onPick: (layer: number, feature: number) => void,
  signal: AbortSignal
): TableHandle {
  const el = h('div', 'gis-table')
  const bar = h('div', 'gis-tbar')
  const choices = layers.map((l, i) => ({ l, i })).filter(({ l }) => l.features.length > 0)
  const sel = h('select')
  sel.setAttribute('aria-label', tr('레이어', 'Layer'))
  for (const { l, i } of choices) {
    const o = h('option', undefined, `${l.group?.length ? l.group.join(' / ') + ' / ' : ''}${l.name} (${l.features.length.toLocaleString()})`)
    o.value = String(i)
    sel.append(o)
  }
  const filter = h('input')
  filter.type = 'search'
  filter.placeholder = tr('필터…', 'Filter…')
  filter.setAttribute('aria-label', tr('행 필터', 'Filter rows'))
  const count = h('span', 'gis-tcount')
  bar.append(sel, filter, count)
  const scroll = h('div', 'gis-tscroll')
  scroll.tabIndex = 0
  const inner = h('div', 'gis-tinner')
  const head = h('div', 'gis-thead')
  const space = h('div', 'gis-tspace')
  const rows = h('div', 'gis-trows')
  space.append(rows)
  inner.append(head, space)
  scroll.append(inner)
  el.append(bar, scroll)

  let li = choices[0]?.i ?? -1
  let cols: string[] = []
  let widths: number[] = []
  let order: number[] = []
  let sortCol = -1
  let sortDir: 1 | -1 = 1
  let text: string[][] = []
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

  const build = () => {
    const layer = layers[li]
    if (!layer) {
      head.replaceChildren()
      rows.replaceChildren(h('div', 'gis-tempty', tr('속성이 있는 레이어가 없습니다.', 'No layer with attributes.')))
      return
    }
    cols = layer.fields.length ? layer.fields.map((f) => f.name) : [...new Set(layer.features.slice(0, 2000).flatMap((f) => Object.keys(f.props)))]
    text = layer.features.map((f) => cols.map((c) => cellText(f.props[c])))
    // widths from the header and a sample of values (7 px per character, capped)
    const measure = (s: string) => {
      let w = 0
      for (const ch of s) w += ch.charCodeAt(0) > 0x2e80 ? 13 : 7.2
      return w
    }
    widths = cols.map((c, j) => {
      let w = measure(c) + 26
      for (let r = 0; r < text.length && r < 400; r++) w = Math.max(w, measure(text[r][j]) + 18)
      return Math.min(320, Math.max(56, Math.round(w)))
    })
    const nw = Math.max(48, String(layer.features.length).length * 8 + 18)
    inner.style.width = `${nw + widths.reduce((a, b) => a + b, 0)}px`
    head.replaceChildren()
    const hn = h('span', 'gis-tc gis-tn', '#')
    hn.style.width = `${nw}px`
    head.append(hn)
    cols.forEach((c, j) => {
      const cell = h('span', 'gis-tc gis-th', c)
      cell.style.width = `${widths[j]}px`
      cell.title = `${c}${layer.fields[j]?.type ? ` · ${layer.fields[j].type}` : ''}`
      cell.setAttribute('role', 'columnheader')
      cell.tabIndex = 0
      const arrow = h('span', 'gis-tarrow', j === sortCol ? (sortDir > 0 ? '▲' : '▼') : '')
      cell.append(arrow)
      const click = () => {
        if (sortCol === j) sortDir = sortDir > 0 ? -1 : 1
        else {
          sortCol = j
          sortDir = 1
        }
        build()
      }
      cell.addEventListener('click', click)
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          click()
        }
      })
      head.append(cell)
    })
    ;(head as HTMLElement & { _nw?: number })._nw = nw
    apply()
  }

  const apply = () => {
    const q = filter.value.trim().toLowerCase()
    order = []
    for (let r = 0; r < text.length; r++) if (!q || text[r].some((s) => s.toLowerCase().includes(q))) order.push(r)
    if (sortCol >= 0) {
      const j = sortCol
      const num = text.every((t) => t[j] === '' || Number.isFinite(Number(t[j])))
      order.sort((a, b) => {
        const x = text[a][j]
        const y = text[b][j]
        if (x === '' || y === '') return x === y ? a - b : x === '' ? 1 : -1
        const c = num ? Number(x) - Number(y) : collator.compare(x, y)
        return (c || a - b) * sortDir
      })
    }
    const total = layers[li]?.features.length ?? 0
    count.textContent = q ? tr(`${order.length.toLocaleString()} / ${total.toLocaleString()}행`, `${order.length.toLocaleString()} of ${total.toLocaleString()} rows`) : tr(`${total.toLocaleString()}행`, `${total.toLocaleString()} rows`)
    space.style.height = `${order.length * ROW}px`
    scroll.scrollTop = 0
    paint(true)
  }

  let first = -1
  let last = -1
  const paint = (force = false) => {
    const top = scroll.scrollTop
    const hh = head.offsetHeight
    const view = scroll.clientHeight || 600
    const a = Math.max(0, Math.floor((top - hh) / ROW) - 10)
    const b = Math.min(order.length, Math.ceil((top + view) / ROW) + 10)
    if (!force && a === first && b === last) return
    first = a
    last = b
    rows.style.transform = `translateY(${a * ROW}px)`
    const nw = (head as HTMLElement & { _nw?: number })._nw ?? 48
    const frag = document.createDocumentFragment()
    for (let k = a; k < b; k++) {
      const r = order[k]
      const row = h('div', 'gis-tr')
      row.dataset.feature = String(r)
      const n = h('span', 'gis-tc gis-tn', String(r + 1))
      n.style.width = `${nw}px`
      row.append(n)
      text[r].forEach((s, j) => {
        const c = h('span', 'gis-tc', s)
        c.style.width = `${widths[j]}px`
        if (s && Number.isFinite(Number(s))) c.classList.add('gis-num')
        if (s.length > 40) c.title = s
        row.append(c)
      })
      frag.append(row)
    }
    rows.replaceChildren(frag)
  }
  scroll.addEventListener('scroll', () => paint(), { signal, passive: true })
  rows.addEventListener(
    'click',
    (e) => {
      const row = (e.target as HTMLElement).closest('.gis-tr') as HTMLElement | null
      if (row) onPick(li, Number(row.dataset.feature))
    },
    { signal }
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  filter.addEventListener('input', () => {
    clearTimeout(timer)
    timer = setTimeout(apply, text.length > 20000 ? 250 : 60)
  }, { signal })
  sel.addEventListener('change', () => {
    li = Number(sel.value)
    sortCol = -1
    filter.value = ''
    build()
  }, { signal })
  let built = false
  return {
    el,
    show(i: number) {
      if (i >= 0 && layers[i]?.features.length && (i !== li || !built)) {
        li = i
        sel.value = String(i)
        sortCol = -1
        filter.value = ''
        built = true
        build()
      } else if (!built) {
        built = true
        build()
      } else paint(true)
    },
    refresh: () => paint(true),
    current: () => li
  }
}
