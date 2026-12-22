/** Any XML document (.xml that is not MuJoCo, URDF or SDFormat): a collapsible element tree with
 *  attributes and text, built lazily (only opened elements are drawn, so large files stay responsive),
 *  and a search over element names, attributes and text that reveals each hit in the tree.
 *  Parsed by the browser's DOMParser (no scripts run: an XML document never executes). */
import { formatBytes } from '../core/i18n.ts'
import { decodeText } from '../core/encoding.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'

const MAX_BYTES = 40 * 1024 * 1024
const MAX_CHILDREN = 2000
const MAX_HITS = 500

const STYLE = `.fp-xml{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;font-size:12px}
.fp-xml-bar{display:flex;gap:8px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--orca-border,#ddd);background:var(--orca-card,#fafafa)}
.fp-xml-bar input{flex:1 1 auto;min-width:0;font:inherit;padding:3px 6px;border:1px solid var(--orca-input,#ccc);border-radius:var(--orca-radius,6px);background:var(--orca-background,#fff);color:inherit}
.fp-xml-bar .n{color:var(--orca-muted-foreground,#666);white-space:nowrap}
.fp-xml-main{flex:1 1 auto;min-height:0;display:flex}
.fp-xml-tree{flex:1 1 auto;min-width:0;overflow:auto;padding:6px 10px;font-family:ui-monospace,Consolas,monospace}
.fp-xml-hits{flex:0 0 280px;overflow:auto;border-left:1px solid var(--orca-border,#ddd);padding:4px 0;background:var(--orca-card,#fafafa)}
.fp-xml-hits[hidden]{display:none}
.fp-xml-hits button{display:block;width:100%;text-align:left;font:inherit;font-size:11px;padding:3px 10px;border:0;background:none;color:inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fp-xml-hits button:hover{background:var(--orca-accent,#e4e4e4)}
.fp-xml-tree details{margin-left:14px}.fp-xml-tree>details{margin-left:0}
.fp-xml-tree summary{cursor:pointer;white-space:nowrap;list-style-position:outside}
.fp-xml-leaf{margin-left:14px;white-space:nowrap}
.fp-xml-tag{color:#3b82f6}.fp-xml-an{color:#a855f7}.fp-xml-av{color:#16a34a}.fp-xml-tx{color:var(--orca-foreground,inherit);white-space:pre-wrap}
.fp-xml-cm{color:var(--orca-muted-foreground,#888);font-style:italic}
.fp-xml-hit{outline:2px solid #f59e0b;border-radius:3px}
.fp-xml-note{padding:6px 10px;color:var(--orca-muted-foreground,#666);border-bottom:1px solid var(--orca-border,#ddd)}
@media (max-width:600px){.fp-xml-hits{flex-basis:45%}}`

export async function render(ctx: PreviewContext): Promise<void> {
  const { tr, root } = ctx
  if (ctx.bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  const { text } = decodeText(ctx.bytes)
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const err = doc.getElementsByTagName('parsererror')[0]
  if (err || !doc.documentElement) {
    const msg = (err?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
    throw new PreviewError('xml-parse', tr(`XML 형식이 올바르지 않습니다: ${msg}`, `The XML is not well-formed: ${msg}`))
  }
  const top = doc.documentElement
  let elements = 0
  const counter = doc.createTreeWalker(top, NodeFilter.SHOW_ELEMENT)
  for (let n: Node | null = counter.currentNode; n; n = counter.nextNode()) elements++

  root.replaceChildren()
  root.style.overflow = 'hidden'
  const wrap = h('div', 'fp-xml')
  const bar = h('div', 'fp-xml-bar')
  const search = h('input')
  search.type = 'search'
  search.placeholder = tr('요소·속성·텍스트 검색', 'Search elements, attributes, text')
  search.setAttribute('aria-label', search.placeholder)
  const count = h('span', 'n')
  bar.append(search, count)
  const main = h('div', 'fp-xml-main')
  const treeBox = h('div', 'fp-xml-tree')
  treeBox.setAttribute('role', 'tree')
  const hits = h('div', 'fp-xml-hits')
  hits.hidden = true
  main.append(treeBox, hits)
  wrap.append(h('style', undefined, STYLE), bar)
  if (ctx.field === 'xml' && /^(mujoco|robot|sdf)$/.test(top.localName)) {
    wrap.append(h('div', 'fp-xml-note', tr('도구 모음의 "분야" 메뉴에서 이 파일을 로봇·시뮬레이션 모델로 열 수 있습니다.', 'Use the Field menu in the toolbar to open this file as a robot or simulation model.')))
  }
  wrap.append(main)
  root.append(wrap)

  const views = new WeakMap<Node, HTMLDetailsElement | HTMLElement>()
  const label = (el: Element): HTMLElement => {
    const s = h('span')
    s.append(h('span', 'fp-xml-tag', `<${el.tagName}`))
    for (const a of [...el.attributes].slice(0, 40)) {
      s.append(' ', h('span', 'fp-xml-an', a.name), '=', h('span', 'fp-xml-av', `"${a.value.length > 200 ? a.value.slice(0, 200) + '…' : a.value}"`))
    }
    s.append(h('span', 'fp-xml-tag', '>'))
    const kids = el.children.length
    const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE).map((n) => n.textContent ?? '').join('').trim()
    if (own && kids) s.append(' ', h('span', 'fp-xml-tx', own.length > 80 ? own.slice(0, 80) + '…' : own))
    if (kids) s.append(h('span', 'fp-xml-cm', `  ${kids}`))
    return s
  }
  const build = (el: Element): HTMLElement => {
    const kids = [...el.childNodes].filter((n) => n.nodeType === Node.ELEMENT_NODE || n.nodeType === Node.COMMENT_NODE)
    const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE).map((n) => n.textContent ?? '').join('').trim()
    if (!el.children.length) {
      const leaf = h('div', 'fp-xml-leaf')
      leaf.setAttribute('role', 'treeitem')
      leaf.append(label(el))
      if (own) {
        leaf.lastChild?.remove()
        const s = label(el)
        leaf.replaceChildren(s, h('span', 'fp-xml-tx', own.length > 2000 ? own.slice(0, 2000) + '…' : own), h('span', 'fp-xml-tag', `</${el.tagName}>`))
      }
      views.set(el, leaf)
      return leaf
    }
    const det = document.createElement('details')
    det.setAttribute('role', 'treeitem')
    const sum = document.createElement('summary')
    sum.append(label(el))
    det.append(sum)
    let filled = false
    const fill = () => {
      if (filled) return
      filled = true
      let n = 0
      for (const k of kids) {
        if (n++ >= MAX_CHILDREN) {
          det.append(h('div', 'fp-xml-leaf fp-xml-cm', tr(`… 외 ${kids.length - MAX_CHILDREN}개`, `… and ${kids.length - MAX_CHILDREN} more`)))
          break
        }
        if (k.nodeType === Node.COMMENT_NODE) det.append(h('div', 'fp-xml-leaf fp-xml-cm', `<!--${(k.textContent ?? '').slice(0, 200)}-->`))
        else det.append(build(k as Element))
      }
    }
    det.addEventListener('toggle', () => det.open && fill())
    ;(det as HTMLDetailsElement & { fill?: () => void }).fill = fill
    views.set(el, det)
    return det
  }
  const rootView = build(top)
  treeBox.append(rootView)
  if (rootView instanceof HTMLDetailsElement) rootView.open = true

  /** Opens the ancestors of `node` and scrolls it into view. */
  const reveal = (node: Element) => {
    const chain: Element[] = []
    for (let n: Element | null = node; n; n = n.parentElement) chain.unshift(n)
    for (const n of chain) {
      const v = views.get(n) as (HTMLDetailsElement & { fill?: () => void }) | undefined
      if (!v) break
      if (n !== node && v instanceof HTMLDetailsElement) {
        v.fill?.()
        v.open = true
      }
    }
    const v = views.get(node)
    if (!v) return
    for (const old of treeBox.querySelectorAll('.fp-xml-hit')) old.classList.remove('fp-xml-hit')
    const target = v instanceof HTMLDetailsElement ? (v.firstElementChild as HTMLElement) : v
    target.classList.add('fp-xml-hit')
    target.scrollIntoView({ block: 'center' })
  }

  let timer = 0
  const runSearch = () => {
    const q = search.value.trim().toLowerCase()
    hits.replaceChildren()
    if (!q) {
      hits.hidden = true
      count.textContent = tr(`요소 ${elements.toLocaleString()}개`, `${elements.toLocaleString()} elements`)
      return
    }
    const found: Element[] = []
    const walker = doc.createTreeWalker(top, NodeFilter.SHOW_ELEMENT)
    let total = 0
    for (let n = walker.currentNode as Element | null; n; n = walker.nextNode() as Element | null) {
      let hit = n.tagName.toLowerCase().includes(q)
      if (!hit) for (const a of n.attributes) if (a.name.toLowerCase().includes(q) || a.value.toLowerCase().includes(q)) hit = true
      if (!hit) for (const c of n.childNodes) if (c.nodeType === Node.TEXT_NODE && (c.textContent ?? '').toLowerCase().includes(q)) hit = true
      if (hit) {
        total++
        if (found.length < MAX_HITS) found.push(n)
      }
    }
    count.textContent = tr(`${total.toLocaleString()}개 일치`, `${total.toLocaleString()} matches`)
    hits.hidden = false
    for (const n of found) {
      const b = h('button')
      b.type = 'button'
      const path: string[] = []
      for (let p: Element | null = n; p && path.length < 4; p = p.parentElement) path.unshift(p.getAttribute('name') ? `${p.tagName}[${p.getAttribute('name')}]` : p.tagName)
      b.textContent = path.join(' › ')
      b.title = b.textContent
      b.addEventListener('click', () => reveal(n))
      hits.append(b)
    }
    if (total > MAX_HITS) hits.append(h('div', 'fp-xml-note', tr(`처음 ${MAX_HITS}개만 표시`, `First ${MAX_HITS} shown`)))
    if (found[0]) reveal(found[0])
  }
  search.addEventListener('input', () => {
    clearTimeout(timer)
    timer = window.setTimeout(runSearch, 200)
  })
  ctx.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  runSearch()
  ctx.toolbar.info(['XML', `<${top.tagName}>`, tr(`요소 ${elements.toLocaleString()}`, `${elements.toLocaleString()} elements`), formatBytes(ctx.bytes.byteLength)].join(' · '))
}
