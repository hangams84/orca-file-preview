/** Photoshop layers: the preview's layer model (from ag-psd's tree), layer kinds, blend-mode mapping to
 *  Canvas 2D composite operations, and compositing the visible layers (normal blending, opacity and fill,
 *  visibility, layer masks, clipping masks, groups; pass-through groups; other blend modes through the
 *  closest canvas operation). Layer effects and adjustment layers are not applied. */
import type { Layer } from '../../../vendor/agpsd.js'
import { maskToAlpha, toRgba8, type ConvertOptions } from './psd-pixels.ts'

export type LayerKind = 'group' | 'pixel' | 'text' | 'adjustment' | 'smart' | 'shape' | 'fill' | 'empty'

export interface LayerNode {
  /** Index in depth-first order (stable key for the UI). */
  key: number
  name: string
  kind: LayerKind
  visible: boolean
  /** Visibility as saved in the file. */
  savedVisible: boolean
  opacity: number
  fillOpacity: number
  blend: string
  clipping: boolean
  open: boolean
  children?: LayerNode[]
  text?: string
  adjustment?: string
  effects: boolean
  /** Pixels at working scale, positioned at (x, y) in working-scale document coordinates. */
  bitmap?: { canvas: HTMLCanvasElement | OffscreenCanvas; x: number; y: number; w: number; h: number }
  mask?: { canvas: HTMLCanvasElement | OffscreenCanvas; x: number; y: number; w: number; h: number; fill: number }
  /** Layer bounds in document pixels. */
  bounds: { left: number; top: number; width: number; height: number }
}

/** Photoshop blend mode (ag-psd name) → Canvas 2D globalCompositeOperation; `exact` false when approximated. */
export function canvasBlend(mode: string | undefined): { op: GlobalCompositeOperation; exact: boolean } {
  switch (mode ?? 'normal') {
    case 'normal':
    case 'pass through':
      return { op: 'source-over', exact: true }
    case 'multiply':
      return { op: 'multiply', exact: true }
    case 'screen':
      return { op: 'screen', exact: true }
    case 'overlay':
      return { op: 'overlay', exact: true }
    case 'darken':
      return { op: 'darken', exact: true }
    case 'lighten':
      return { op: 'lighten', exact: true }
    case 'color dodge':
      return { op: 'color-dodge', exact: true }
    case 'color burn':
      return { op: 'color-burn', exact: true }
    case 'hard light':
      return { op: 'hard-light', exact: true }
    case 'soft light':
      return { op: 'soft-light', exact: true }
    case 'difference':
      return { op: 'difference', exact: true }
    case 'exclusion':
      return { op: 'exclusion', exact: true }
    case 'hue':
      return { op: 'hue', exact: true }
    case 'saturation':
      return { op: 'saturation', exact: true }
    case 'color':
      return { op: 'color', exact: true }
    case 'luminosity':
      return { op: 'luminosity', exact: true }
    case 'linear dodge':
      return { op: 'lighter', exact: true }
    case 'linear burn':
      return { op: 'multiply', exact: false }
    case 'darker color':
      return { op: 'darken', exact: false }
    case 'lighter color':
      return { op: 'lighten', exact: false }
    case 'vivid light':
    case 'linear light':
    case 'pin light':
    case 'hard mix':
      return { op: 'hard-light', exact: false }
    case 'subtract':
      return { op: 'difference', exact: false }
    case 'divide':
      return { op: 'color-dodge', exact: false }
    default:
      // dissolve and unknown modes
      return { op: 'source-over', exact: false }
  }
}

export function layerKind(l: Layer): LayerKind {
  if (l.children) return 'group'
  if (l.text) return 'text'
  if (l.adjustment) return 'adjustment'
  if (l.placedLayer) return 'smart'
  if (l.vectorFill && (l.vectorMask || l.vectorOrigination)) return 'shape'
  if (l.vectorFill) return 'fill'
  if (l.vectorMask || l.vectorOrigination) return 'shape'
  const w = (l.right ?? 0) - (l.left ?? 0)
  const h = (l.bottom ?? 0) - (l.top ?? 0)
  return w > 0 && h > 0 ? 'pixel' : 'empty'
}

const clamp01 = (v: number | undefined, dflt = 1) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : dflt)

export interface BuildOptions extends ConvertOptions {
  /** Makes a canvas (document in the page; OffscreenCanvas in tests is not used). */
  canvas?: (w: number, h: number) => HTMLCanvasElement | OffscreenCanvas
}

/** The layer tree (bottom layer first, as in the file), with pixels converted to working-scale canvases
 *  when `opts.canvas` is given. */
export function buildLayers(layers: Layer[] | undefined, opts: BuildOptions): LayerNode[] {
  let key = 0
  const k = Math.max(1, opts.k ?? 1)
  const walk = (list: Layer[]): LayerNode[] =>
    list.map((l) => {
      const kind = layerKind(l)
      const left = l.left ?? 0
      const top = l.top ?? 0
      const node: LayerNode = {
        key: key++,
        name: l.name ?? '',
        kind,
        visible: !l.hidden,
        savedVisible: !l.hidden,
        opacity: clamp01(l.opacity),
        fillOpacity: clamp01(l.fillOpacity),
        blend: l.blendMode ?? (kind === 'group' ? 'pass through' : 'normal'),
        clipping: !!l.clipping,
        open: !!l.opened,
        effects: !!l.effects && Object.keys(l.effects).some((e) => e !== 'scale' && e !== 'disabled'),
        bounds: { left, top, width: Math.max(0, (l.right ?? 0) - left), height: Math.max(0, (l.bottom ?? 0) - top) }
      }
      if (l.text?.text != null) node.text = String(l.text.text).replace(/\r\n?|\u0003/g, '\n')
      if (l.adjustment?.type) node.adjustment = l.adjustment.type
      if (l.children) node.children = walk(l.children)
      const img = l.imageData
      if (opts.canvas && img && img.width > 0 && img.height > 0) {
        const rgba = toRgba8(img, { ...opts, k })
        const c = opts.canvas(rgba.width, rgba.height)
        put(c, rgba)
        node.bitmap = { canvas: c, x: Math.floor(left / k), y: Math.floor(top / k), w: rgba.width, h: rgba.height }
      }
      const m = l.mask
      if (opts.canvas && m?.imageData && !m.disabled && m.imageData.width > 0 && m.imageData.height > 0) {
        const a = maskToAlpha(m.imageData, opts.depth, k)
        const c = opts.canvas(a.width, a.height)
        put(c, a)
        node.mask = { canvas: c, x: Math.floor((m.left ?? 0) / k), y: Math.floor((m.top ?? 0) / k), w: a.width, h: a.height, fill: (m.defaultColor ?? 0) / 255 }
      }
      return node
    })
  return walk(layers ?? [])
}

function put(c: HTMLCanvasElement | OffscreenCanvas, img: { width: number; height: number; data: Uint8ClampedArray }): void {
  const g = c.getContext('2d') as CanvasRenderingContext2D | null
  if (!g) return
  g.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0)
}

/** Every node, depth first. */
export function allLayers(nodes: LayerNode[]): LayerNode[] {
  const out: LayerNode[] = []
  const walk = (list: LayerNode[]) => {
    for (const n of list) {
      out.push(n)
      if (n.children) walk(n.children)
    }
  }
  walk(nodes)
  return out
}

/** Bottom-to-top list split into (base, clipped layers above it) units. A clipping layer with no base
 *  below it in its group draws as a normal layer. */
export function clipUnits(list: LayerNode[]): { base: LayerNode; clipped: LayerNode[] }[] {
  const units: { base: LayerNode; clipped: LayerNode[] }[] = []
  for (const n of list) {
    const last = units[units.length - 1]
    if (n.clipping && last) last.clipped.push(n)
    else units.push({ base: n, clipped: [] })
  }
  return units
}

/** Blend modes in the visible layers the canvas can only approximate (for the note). */
export function approximatedModes(nodes: LayerNode[]): string[] {
  const set = new Set<string>()
  for (const n of allLayers(nodes)) if (n.visible && !canvasBlend(n.blend).exact) set.add(n.blend)
  return [...set]
}

type Ctx2D = CanvasRenderingContext2D

/** Draws the visible layers onto a transparent canvas of the working size. */
export function compositeLayers(nodes: LayerNode[], w: number, h: number, make: (w: number, h: number) => HTMLCanvasElement): HTMLCanvasElement {
  // Full-size scratch canvases are released as soon as they are drawn (a zero-sized canvas frees its memory).
  const temp = () => make(w, h)
  const free = (c: HTMLCanvasElement | null) => {
    if (!c) return
    c.width = 0
    c.height = 0
  }
  const ctx2d = (c: HTMLCanvasElement) => c.getContext('2d') as Ctx2D

  /** The node's own content (without its opacity and blend mode) on a full-size canvas, mask applied. */
  const content = (n: LayerNode): HTMLCanvasElement | null => {
    let c: HTMLCanvasElement | null = null
    if (n.kind === 'group') {
      c = temp()
      drawList(ctx2d(c), n.children ?? [])
    } else if (n.bitmap) {
      c = temp()
      ctx2d(c).drawImage(n.bitmap.canvas as CanvasImageSource, n.bitmap.x, n.bitmap.y)
    }
    if (c && n.mask) {
      const mc = temp()
      const g = ctx2d(mc)
      // outside the mask rectangle the mask's default colour applies
      if (n.mask.fill > 0) {
        g.fillStyle = `rgba(0,0,0,${n.mask.fill})`
        g.fillRect(0, 0, w, h)
        g.clearRect(n.mask.x, n.mask.y, n.mask.w, n.mask.h)
      }
      g.drawImage(n.mask.canvas as CanvasImageSource, n.mask.x, n.mask.y)
      const cg = ctx2d(c)
      cg.globalCompositeOperation = 'destination-in'
      cg.drawImage(mc, 0, 0)
      cg.globalCompositeOperation = 'source-over'
      free(mc)
    }
    return c
  }

  const drawUnit = (target: Ctx2D, base: LayerNode, clipped: LayerNode[]) => {
    // a pass-through group without opacity, mask or clipped layers draws its children straight onto the backdrop
    if (base.kind === 'group' && base.blend === 'pass through' && base.opacity >= 1 && !base.mask && !clipped.length) {
      drawList(target, base.children ?? [])
      return
    }
    const c = content(base)
    if (!c) return
    const g = ctx2d(c)
    for (const cl of clipped) {
      if (!cl.visible) continue
      const cc = content(cl)
      if (!cc) continue
      const masked = temp()
      const mg = ctx2d(masked)
      mg.globalAlpha = cl.opacity * cl.fillOpacity
      mg.drawImage(cc, 0, 0)
      mg.globalAlpha = 1
      mg.globalCompositeOperation = 'destination-in'
      mg.drawImage(c, 0, 0)
      g.globalCompositeOperation = canvasBlend(cl.blend).op
      g.drawImage(masked, 0, 0)
      g.globalCompositeOperation = 'source-over'
      free(cc)
      free(masked)
    }
    target.globalAlpha = base.opacity * (base.kind === 'group' ? 1 : base.fillOpacity)
    target.globalCompositeOperation = canvasBlend(base.blend).op
    target.drawImage(c, 0, 0)
    target.globalAlpha = 1
    target.globalCompositeOperation = 'source-over'
    free(c)
  }

  const drawList = (target: Ctx2D, list: LayerNode[]) => {
    for (const { base, clipped } of clipUnits(list)) {
      if (!base.visible) continue
      drawUnit(target, base, clipped)
    }
  }

  const out = make(w, h)
  drawList(ctx2d(out), nodes)
  return out
}
