/** The view for layered images (XCF, OpenRaster): the composite on the shared image stage (fit, zoom,
 *  pan, backdrop), a layer panel (tree with visibility toggles that recomposite, thumbnails, mask,
 *  mode, opacity, size and offset) and an information tab. On phones the panel slides over the image. */
import type { PreviewContext } from '../../core/types.ts'
import { bindZoomGestures, h } from '../../core/ui.ts'
import { bindZoomKeys } from '../media/keys.ts'
import { createImageView } from '../media/image-view.ts'
import { compositeNodes, type CNode } from './composite.ts'

export interface ViewLayer {
  name: string
  kind: 'layer' | 'group' | 'text'
  node: CNode
  mode: string
  opacity: number
  x: number
  y: number
  w: number
  h: number
  hasMask: boolean
  /** A short remark (floating selection, unreadable pixels …). */
  remark?: string
  expanded?: boolean
  children: ViewLayer[]
}

export interface LayeredDoc {
  width: number
  height: number
  layers: ViewLayer[]
  /** Rows for the information tab; a row with an empty value is a section heading. */
  info: [string, string][]
  notes: string[]
  toolbarInfo: string
  /** A stored composite (OpenRaster's mergedimage.png) shown until a layer is toggled. */
  stored?: ImageBitmap | null
}

export const CSS = `
.gp-root { position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden; }
.gp-tabs { flex: none; display: flex; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid var(--orca-border, #ddd); background: var(--orca-background, #fff); overflow-x: auto; }
.gp-tabs button { font: inherit; font-size: 12.5px; padding: 4px 12px; border: 1px solid transparent; border-bottom: none; border-radius: 6px 6px 0 0;
  background: transparent; color: var(--orca-muted-foreground, #666); cursor: pointer; white-space: nowrap; min-height: 28px; }
.gp-tabs button[aria-selected="true"] { background: var(--orca-card, #fafafa); color: var(--orca-foreground, #111); border-color: var(--orca-border, #ddd); margin-bottom: -1px; }
.gp-tabs button:focus-visible { outline: 2px solid var(--orca-ring, #48f); outline-offset: -2px; }
.gp-body { position: relative; flex: 1 1 auto; min-height: 0; display: flex; }
.gp-pane { position: relative; flex: 1 1 auto; min-width: 0; display: flex; }
.gp-pane[hidden] { display: none; }
.gp-scroll { position: relative; flex: 1 1 auto; min-width: 0; overflow: auto; outline: none; touch-action: pan-x pan-y; }
.gp-side { flex: none; width: 300px; max-width: 80vw; display: flex; flex-direction: column; border-left: 1px solid var(--orca-border, #ccc);
  background: var(--orca-card, #fafafa); color: var(--orca-card-foreground, inherit); font-size: 12px; }
.gp-side[hidden] { display: none; }
.gp-side header { display: flex; gap: 6px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #ddd); }
.gp-side header strong { flex: 1 1 auto; }
.gp-side header button { font: inherit; padding: 1px 8px; border-radius: 4px; border: 1px solid var(--orca-border, #ccc); background: var(--orca-secondary, #eee);
  color: var(--orca-secondary-foreground, inherit); cursor: pointer; min-height: 24px; }
.gp-side .gp-status { padding: 4px 8px; color: var(--orca-muted-foreground, #777); font-size: 11px; border-bottom: 1px solid var(--orca-border, #ddd); }
.gp-side ul { list-style: none; margin: 0; padding: 2px 0; }
.gp-side .gp-list { overflow: auto; flex: 1 1 auto; }
.gp-row { display: flex; align-items: center; gap: 6px; padding: 3px 8px 3px calc(8px + var(--depth, 0) * 16px); min-height: 40px; }
.gp-row:hover { background: var(--orca-accent, rgba(0,0,0,.06)); }
.gp-row.gp-off .gp-meta, .gp-row.gp-off canvas, .gp-row.gp-inherited .gp-meta { opacity: .5; }
.gp-row input { margin: 0; flex: none; width: 16px; height: 16px; cursor: pointer; color: var(--orca-foreground, #111); background: var(--orca-background, #fff); accent-color: var(--orca-primary, #333); }
.gp-row .gp-twisty { flex: none; width: 16px; border: none; background: none; color: inherit; cursor: pointer; padding: 0; font-size: 11px; }
span.gp-twisty { display: inline-block; }
.gp-thumb { flex: none; width: 36px; height: 36px; border: 1px solid var(--orca-border, #ccc); border-radius: 3px; box-sizing: border-box;
  background-color: #fff; background-image: conic-gradient(#d9d9d9 25%, #fff 0 50%, #d9d9d9 0 75%, #fff 0); background-size: 8px 8px; }
.gp-folder { flex: none; width: 36px; height: 36px; display: grid; place-items: center; font-size: 20px; }
.gp-meta { flex: 1 1 auto; min-width: 0; }
.gp-meta .gp-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.gp-meta small { display: block; color: var(--orca-muted-foreground, #777); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gp-info { position: absolute; inset: 0; overflow: auto; padding: 12px 16px; box-sizing: border-box; font-size: 12.5px; }
.gp-info table { border-collapse: collapse; max-width: 900px; width: 100%; }
.gp-info th, .gp-info td { text-align: left; vertical-align: top; padding: 3px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); overflow-wrap: anywhere; }
.gp-info th { color: var(--orca-muted-foreground, #666); font-weight: 500; width: 32%; }
.gp-info th.gp-head { color: var(--orca-foreground, inherit); font-weight: 600; padding-top: 14px; border-bottom: 1px solid var(--orca-border, #ccc); }
.gp-info td pre { margin: 0; white-space: pre-wrap; font: inherit; }
.gp-notes { margin: 0 0 12px; padding: 8px 12px 8px 28px; border-radius: 6px; background: var(--orca-muted, #f4f4f5); max-width: 900px; box-sizing: border-box; }
@media (max-width: 600px) {
  .gp-side { position: absolute; right: 0; top: 0; bottom: 0; z-index: 6; width: 86vw; box-shadow: -2px 0 8px rgba(0,0,0,.3); }
  .gp-info { padding: 8px; }
  .gp-info th { width: 40%; }
}
`

export function showLayered(ctx: PreviewContext, doc: LayeredDoc): void {
  const { root, toolbar, tr, signal } = ctx
  root.style.overflow = 'hidden'
  const wrap = h('div', 'gp-root')
  const tabs = h('div', 'gp-tabs')
  tabs.setAttribute('role', 'tablist')
  const body = h('div', 'gp-body')
  wrap.append(tabs, body)
  root.replaceChildren(h('style', undefined, CSS), wrap)

  // ---- image pane with the layer panel
  const imagePane = h('div', 'gp-pane')
  const scroll = h('div', 'gp-scroll')
  scroll.tabIndex = 0
  const side = h('div', 'gp-side')
  side.setAttribute('aria-label', tr('레이어', 'Layers'))
  imagePane.append(scroll, side)
  const infoPane = h('div', 'gp-pane')
  body.append(imagePane, infoPane)

  const canvas = h('canvas')
  canvas.width = doc.width
  canvas.height = doc.height
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', tr('합성된 이미지', 'Composited image'))
  const g = canvas.getContext('2d')!
  const view = createImageView({ ...ctx, root: scroll }, canvas, { width: doc.width, height: doc.height }, { pixelate: true, backdropKey: 'image' })

  const status = h('div', 'gp-status')
  let showingStored = !!doc.stored
  const roots: CNode[] = doc.layers.map((l) => l.node)
  const paint = () => {
    if (showingStored && doc.stored) {
      g.clearRect(0, 0, doc.width, doc.height)
      g.drawImage(doc.stored, 0, 0, doc.width, doc.height)
      status.textContent = tr('파일에 저장된 합성 이미지(mergedimage.png)를 표시 중입니다. 레이어를 켜고 끄면 다시 합성합니다.', 'Showing the stored composite (mergedimage.png). Toggling a layer recomposites the stack.')
      return
    }
    const px = compositeNodes(doc.width, doc.height, roots)
    g.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, doc.width, doc.height), 0, 0)
    status.textContent = tr('보이는 레이어를 합성한 결과입니다.', 'Composite of the visible layers.')
  }
  paint()

  let pending = 0
  const recomposite = () => {
    showingStored = false
    if (pending) return
    pending = window.setTimeout(() => {
      pending = 0
      if (!signal.aborted) paint()
    }, 0)
  }
  signal.addEventListener('abort', () => clearTimeout(pending), { once: true })

  // ---- layer panel
  const head = h('header')
  head.append(h('strong', undefined, tr('레이어', 'Layers')))
  const initial = new Map<CNode, boolean>()
  const walk = (ls: ViewLayer[], f: (l: ViewLayer) => void) => ls.forEach((l) => (f(l), walk(l.children, f)))
  walk(doc.layers, (l) => initial.set(l.node, l.node.visible))
  const resetBtn = h('button', undefined, tr('원래대로', 'Reset'))
  resetBtn.type = 'button'
  resetBtn.title = tr('파일에 저장된 표시 상태로 되돌립니다', 'Restore the visibility saved in the file')
  resetBtn.onclick = () => {
    for (const [n, v] of initial) n.visible = v
    for (const cb of side.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) cb.dispatchEvent(new Event('sync'))
    showingStored = !!doc.stored
    paint()
  }
  head.append(resetBtn)
  const close = h('button', undefined, '×')
  close.type = 'button'
  close.title = tr('닫기', 'Close')
  close.setAttribute('aria-label', close.title)
  close.onclick = () => setSide(false)
  head.append(close)
  const list = h('div', 'gp-list')
  side.append(head, status, list)

  const rows = h('ul')
  rows.setAttribute('role', 'tree')
  list.append(rows)
  const addRows = (ls: ViewLayer[], depth: number, parentOn: () => boolean, into: HTMLElement) => {
    for (const l of ls) {
      const li = h('li')
      li.setAttribute('role', 'treeitem')
      const row = h('div', 'gp-row')
      row.style.setProperty('--depth', String(depth))
      // groups get a disclosure button, other rows an empty spacer of the same width
      const twisty = l.children.length ? h('button', 'gp-twisty', l.expanded === false ? '▸' : '▾') : h('span', 'gp-twisty')
      if (twisty instanceof HTMLButtonElement) {
        twisty.type = 'button'
        twisty.setAttribute('aria-label', `${tr('펼치기/접기', 'Expand/collapse')}: ${l.name}`)
      }
      const cb = h('input')
      cb.type = 'checkbox'
      cb.checked = l.node.visible
      cb.title = tr('보이기', 'Visible')
      cb.setAttribute('aria-label', `${tr('보이기', 'Visible')}: ${l.name}`)
      const sync = () => {
        cb.checked = l.node.visible
        row.classList.toggle('gp-off', !l.node.visible)
        row.classList.toggle('gp-inherited', l.node.visible && !parentOn())
      }
      cb.addEventListener('sync', sync)
      cb.onchange = () => {
        l.node.visible = cb.checked
        for (const c of li.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) c.dispatchEvent(new Event('sync'))
        recomposite()
      }
      const icon = l.kind === 'group' ? h('span', 'gp-folder', '📁') : thumbnail(l)
      const meta = h('span', 'gp-meta')
      const name = h('span', 'gp-name', (l.kind === 'text' ? 'T  ' : '') + (l.name || tr('(이름 없음)', '(unnamed)')))
      name.title = l.name
      const facts = [l.mode, `${Math.round(l.opacity * 100)}%`, `${l.w}×${l.h}`]
      if (l.x || l.y) facts.push(`@ ${l.x}, ${l.y}`)
      if (l.hasMask) facts.push(tr('마스크', 'mask'))
      if (l.remark) facts.push(l.remark)
      const small = h('small', undefined, facts.join(' · '))
      small.title = facts.join(' · ')
      meta.append(name, small)
      row.append(twisty, cb, icon)
      if (l.hasMask && l.node.mask && l.kind !== 'group') {
        const m = maskThumb(l)
        if (m) row.append(m)
      }
      row.append(meta)
      li.append(row)
      into.append(li)
      sync()
      if (l.children.length) {
        const sub = h('ul')
        sub.setAttribute('role', 'group')
        sub.hidden = l.expanded === false
        li.setAttribute('aria-expanded', String(!sub.hidden))
        twisty.onclick = () => {
          sub.hidden = !sub.hidden
          twisty.textContent = sub.hidden ? '▸' : '▾'
          li.setAttribute('aria-expanded', String(!sub.hidden))
        }
        addRows(l.children, depth + 1, () => parentOn() && l.node.visible, sub)
        li.append(sub)
      }
    }
  }
  addRows(doc.layers, 0, () => true, rows)
  if (!doc.layers.length) list.append(h('div', 'gp-status', tr('레이어가 없습니다.', 'No layers.')))

  const sideBtn = toolbar.button({ label: tr('레이어', 'Layers'), title: tr('레이어 패널 보이기/숨기기', 'Show or hide the layer panel'), onClick: () => setSide(!!side.hidden) })
  function setSide(open: boolean): void {
    side.hidden = !open
    sideBtn.setAttribute('aria-pressed', String(open))
  }
  setSide(!ctx.compact && window.innerWidth > 700 && doc.layers.length > 0)

  // ---- information pane
  const info = h('div', 'gp-info')
  if (doc.notes.length) {
    const ul = h('ul', 'gp-notes')
    for (const n of doc.notes) ul.append(h('li', undefined, n))
    info.append(ul)
  }
  info.append(infoTable(doc.info))
  infoPane.append(info)

  // ---- tabs
  const panes: [string, string, HTMLElement][] = [
    ['image', tr('이미지', 'Image'), imagePane],
    ['info', tr('정보', 'Info'), infoPane]
  ]
  const buttons: HTMLButtonElement[] = []
  const select = (id: string) => {
    panes.forEach(([pid, , pane], i) => {
      pane.hidden = pid !== id
      buttons[i].setAttribute('aria-selected', String(pid === id))
    })
    sideBtn.disabled = id !== 'image'
  }
  for (const [id, label] of panes) {
    const b = h('button', undefined, label)
    b.type = 'button'
    b.setAttribute('role', 'tab')
    b.dataset.tab = id
    b.onclick = () => select(id)
    tabs.append(b)
    buttons.push(b)
  }
  select('image')

  toolbar.info(doc.toolbarInfo)
  toolbar.zoom(view.zoom)
  bindZoomGestures(scroll, view.zoom, signal)
  bindZoomKeys(scroll, view.zoom, signal)
}

export function infoTable(rows: [string, string][]): HTMLTableElement {
  const table = h('table')
  for (const [k, v] of rows) {
    const tr = h('tr')
    if (v === '') {
      const th = h('th', 'gp-head', k)
      th.colSpan = 2
      tr.append(th)
    } else {
      const td = h('td')
      if (v.includes('\n')) td.append(h('pre', undefined, v))
      else td.textContent = v
      tr.append(h('th', undefined, k), td)
    }
    table.append(tr)
  }
  return table
}

/** A small preview of straight RGBA pixels, aspect kept, on a checkerboard. */
export function rgbaThumb(rgba: Uint8ClampedArray, w: number, h0: number, size = 36): HTMLCanvasElement {
  const c = h('canvas', 'gp-thumb')
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  c.width = c.height = Math.round(size * dpr)
  if (!w || !h0) return c
  // big layers: pick an intermediate of at most 8 samples per thumbnail pixel first (no full-size canvas)
  const limit = c.width * 8
  let sw = w
  let sh = h0
  let data = rgba
  if (w > limit || h0 > limit) {
    const k = Math.max(w, h0) / limit
    sw = Math.max(1, Math.round(w / k))
    sh = Math.max(1, Math.round(h0 / k))
    data = new Uint8ClampedArray(sw * sh * 4)
    for (let y = 0; y < sh; y++) {
      const sy = Math.min(h0 - 1, Math.floor((y + 0.5) * (h0 / sh)))
      for (let x = 0; x < sw; x++) {
        const sx = Math.min(w - 1, Math.floor((x + 0.5) * (w / sw)))
        data.set(rgba.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * sw + x) * 4)
      }
    }
  }
  const src = document.createElement('canvas')
  src.width = sw
  src.height = sh
  src.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, sw, sh), 0, 0)
  const s = Math.min(c.width / w, c.height / h0)
  const dw = Math.max(1, Math.round(w * s))
  const dh = Math.max(1, Math.round(h0 * s))
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh)
  return c
}

function thumbnail(l: ViewLayer): HTMLElement {
  try {
    const px = l.node.pixels?.()
    if (px && l.w * l.h * 4 === px.length) return rgbaThumb(px, l.w, l.h)
  } catch {
    // unreadable pixels: an empty thumbnail
  }
  return rgbaThumb(new Uint8ClampedArray(0), 0, 0)
}

function maskThumb(l: ViewLayer): HTMLCanvasElement | null {
  try {
    const m = l.node.mask?.()
    if (!m || m.length !== l.w * l.h) return null
    const rgba = new Uint8ClampedArray(m.length * 4)
    for (let i = 0; i < m.length; i++) {
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = m[i]
      rgba[i * 4 + 3] = 255
    }
    const c = rgbaThumb(rgba, l.w, l.h)
    c.title = 'mask'
    return c
  } catch {
    return null
  }
}
