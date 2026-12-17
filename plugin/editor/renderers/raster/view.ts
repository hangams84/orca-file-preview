/** Shared stage for the decoded raster formats (DDS, HEIC, DNG): pixels go into a canvas shown by
 *  the common image viewer (media/image-view.ts: fit, zoom, pan, backdrop), and an information panel
 *  can take the content area instead. The image view is rebuilt when the picture's size changes
 *  (another mip layout, the DNG preview against the raw image); zoom controls and gestures bind once
 *  to a forwarding controller, and the backdrop picked on the first view carries over. */
import type { PreviewContext, ZoomController } from '../../core/types.ts'
import { bindZoomGestures, h } from '../../core/ui.ts'
import { createImageView, type ImageView } from '../media/image-view.ts'
import { bindZoomKeys } from '../media/keys.ts'
import { adoptPropStyles, kvTable, type KvValue } from '../prop/view.ts'
import { adoptStyle } from '../media/styles.ts'
import type { Rgba8 } from './pixels.ts'

export { channelView, floatRange, linearToSrgb8, orient, toneMap, type ChannelMode, type Rgba8 } from './pixels.ts'

export interface RasterStage {
  /** Draws RGBA pixels. `display` stretches them to another box size (a small mip shown at the base size). */
  showPixels(img: Rgba8, display?: { width: number; height: number }): HTMLCanvasElement
  /** Shows a ready element (an <img>) of the given natural size. */
  showElement(el: HTMLElement, width: number, height: number): void
  /** Replaces the picture with a scrolling panel (information tables). */
  showPanel(el: HTMLElement): void
  readonly zoom: ZoomController
}

const CSS = `
.fp-raster-panel { padding: 12px 16px 24px; box-sizing: border-box; max-width: 1100px; }
.fp-raster-panel h3 { font-size: 13px; margin: 18px 0 6px; }
.fp-raster-panel h3:first-child { margin-top: 4px; }
.fp-raster-progress { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 100%;
  padding: 24px; box-sizing: border-box; color: var(--orca-muted-foreground, #666); text-align: center; }
.fp-raster-progress progress { width: min(320px, 80%); }
.fp-raster-thumbs { display: flex; flex-wrap: wrap; gap: 12px; }
.fp-raster-thumbs figure { margin: 0; display: flex; flex-direction: column; gap: 4px; max-width: 240px; }
.fp-raster-thumbs canvas, .fp-raster-thumbs img { max-width: 240px; max-height: 180px; border: 1px solid var(--orca-border, #ddd); background: #888; }
.fp-raster-thumbs figcaption { font-size: 11.5px; color: var(--orca-muted-foreground, #666); }
`

/** Builds the stage in ctx.root and binds the toolbar zoom controls once. */
export function createRasterStage(ctx: PreviewContext, opts: { upscale?: boolean } = {}): RasterStage {
  adoptStyle('raster', CSS)
  adoptPropStyles()
  const { root, signal } = ctx
  let current: { view: ImageView; holder: HTMLElement; w: number; h: number; ac: AbortController } | null = null
  let firstBox: HTMLElement | null = null
  const listeners: ((s: number) => void)[] = []

  const copyBackdrop = (box: HTMLElement) => {
    if (!firstBox || box === firstBox) return
    for (const k of ['background-color', 'background-image', 'background-size']) box.style.setProperty(k, firstBox.style.getPropertyValue(k))
  }

  const mount = (el: HTMLElement, w: number, hgt: number) => {
    el.style.cssText = 'display:block;width:100%;height:100%;margin:0'
    if (current && current.w === w && current.h === hgt) {
      current.holder.replaceChildren(el)
      current.view.show()
      return
    }
    current?.ac.abort()
    const ac = new AbortController()
    signal.addEventListener('abort', () => ac.abort(), { once: true })
    const holder = h('div')
    holder.append(el)
    const first = !firstBox
    const view = createImageView({ ...ctx, signal: ac.signal }, holder, { width: w, height: hgt }, { pixelate: true, upscale: opts.upscale, backdropKey: 'image', backdropPicker: first })
    if (first) {
      firstBox = view.box
      // later views follow the backdrop picked on the first one
      const mo = new MutationObserver(() => current && copyBackdrop(current.view.box))
      mo.observe(view.box, { attributes: true, attributeFilter: ['style'] })
      signal.addEventListener('abort', () => mo.disconnect(), { once: true })
    } else copyBackdrop(view.box)
    view.zoom.onChange((s) => {
      if (current?.view === view) for (const l of listeners) l(s)
    })
    current = { view, holder, w, h: hgt, ac }
    for (const l of listeners) l(view.zoom.get())
  }

  const zoom: ZoomController = {
    get: () => current?.view.zoom.get() ?? 1,
    set: (s) => current?.view.zoom.set(s),
    fit: () => current?.view.zoom.fit?.(),
    onChange: (l) => {
      listeners.push(l)
    }
  }
  ctx.toolbar.zoom(zoom)
  bindZoomGestures(root, zoom, signal)
  bindZoomKeys(root, zoom, signal)

  return {
    zoom,
    showPixels(img, display) {
      const c = h('canvas')
      c.width = Math.max(1, img.width)
      c.height = Math.max(1, img.height)
      c.className = 'fp-raster-canvas'
      const g = c.getContext('2d')
      if (g && img.width > 0 && img.height > 0) g.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0)
      const dw = display?.width ?? img.width
      const dh = display?.height ?? img.height
      mount(c, dw, dh)
      // a stretched small mip stays crisp
      if (dw > img.width * 1.5) c.style.imageRendering = 'pixelated'
      return c
    },
    showElement(el, w, hgt) {
      mount(el, w, hgt)
    },
    showPanel(el) {
      root.onscroll = null
      const wrap = h('div', 'fp-raster-panel')
      wrap.append(el)
      root.replaceChildren(wrap)
      root.scrollTo(0, 0)
    }
  }
}

/** A titled key/value table (empty values skipped). */
export function infoSection(title: string, rows: [string, KvValue][]): HTMLElement {
  const box = h('section')
  if (!rows.some(([, v]) => v != null && v !== '')) return box
  box.append(h('h3', undefined, title), kvTable(rows))
  return box
}

/** A progress view in the content area; returns an updater. */
export function showProgress(root: HTMLElement, text: string): (fraction: number | null, label?: string) => void {
  const box = h('div', 'fp-raster-progress')
  box.setAttribute('role', 'status')
  const label = h('div', undefined, text)
  const bar = h('progress')
  bar.max = 1
  box.append(h('div', 'fp-spinner'), label, bar)
  root.replaceChildren(box)
  return (f, l) => {
    if (f == null) bar.removeAttribute('value')
    else bar.value = f
    if (l) label.textContent = l
  }
}
