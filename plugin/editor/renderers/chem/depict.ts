/** 2D structure drawing (SVG): skeletal formula with element labels (carbon unlabelled), hydrogen counts
 *  on heteroatoms (OH, NH₂, H₂N on the left when bonds point right), charges, isotopes and radicals,
 *  double bonds inside rings or centred, triple bonds, aromatic rings as circles, wedge/hash/wavy stereo
 *  bonds. Coordinates come from a 2D file or from layout2d. `depiction` (no DOM) decides what is drawn;
 *  `drawSvg` builds the SVG. */
import { element } from './elements.ts'
import { layout2d } from './layout2d.ts'
import { adjacency, sssr } from './graph.ts'
import type { Molecule } from './model.ts'

export interface DepAtom {
  index: number
  x: number
  y: number
  label: string
  /** Hydrogen label count and side. */
  h: number
  hLeft: boolean
  charge: number
  isotope: number
  radical: number
  color: string
  element: string
}

export interface DepBond {
  a: number
  b: number
  order: number
  stereo?: number
  /** Ring centre for the inner line of a ring double bond. */
  ring?: [number, number]
}

export interface Depiction {
  atoms: DepAtom[]
  bonds: DepBond[]
  /** Centres and radii of aromatic rings (drawn as circles). */
  circles: [number, number, number][]
  width: number
  height: number
}

/** Label colours: CPK hues darkened enough to read on light and dark backgrounds. */
const LABEL_COLOR: Record<string, string> = { N: '#3a6cf4', O: '#e8382d', S: '#c9a400', P: '#e07800', F: '#2fa82f', Cl: '#2fa82f', Br: '#b0413a', I: '#9b30b0', B: '#d08080', Si: '#b08c60' }

export function labelColor(el: string): string {
  if (el === 'C' || el === 'H' || el === '?') return ''
  if (LABEL_COLOR[el]) return LABEL_COLOR[el]
  const c = element(el).color
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255
  const k = 0.75
  return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`
}

/** What to draw: hydrogens on carbon folded away, coordinates from the file (2D) or computed. */
export function depiction(mol: Molecule, useFileCoords: boolean): Depiction {
  const n = mol.atoms.length
  const adj = adjacency(n, mol.bonds)
  // hide explicit H bonded to one atom, unless it carries an isotope/charge, a stereo bond, or its neighbour is H
  const hidden = new Uint8Array(n)
  const extraH = new Int32Array(n)
  const stereoAtoms = new Set<number>()
  for (const b of mol.bonds) if (b.stereo) {
    stereoAtoms.add(b.a)
    stereoAtoms.add(b.b)
  }
  mol.atoms.forEach((a, i) => {
    if (a.element !== 'H' || a.isotope || a.charge || adj[i].length !== 1 || stereoAtoms.has(i)) return
    const p = adj[i][0]
    if (mol.atoms[p].element === 'H') return
    hidden[i] = 1
    extraH[p]++
  })
  const keep: number[] = []
  const map = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) if (!hidden[i]) {
    map[i] = keep.length
    keep.push(i)
  }
  const bonds = mol.bonds.filter((b) => !hidden[b.a] && !hidden[b.b]).map((b) => ({ ...b, a: map[b.a], b: map[b.b] }))
  let xs: Float64Array
  let ys: Float64Array
  let rings: number[][]
  if (useFileCoords) {
    xs = Float64Array.from(keep.map((i) => mol.atoms[i].x))
    ys = Float64Array.from(keep.map((i) => mol.atoms[i].y))
    // scale to bond length 1 (median), y up in the file
    const lens = bonds.map((b) => Math.hypot(xs[b.a] - xs[b.b], ys[b.a] - ys[b.b])).filter((l) => l > 1e-6).sort((p, q) => p - q)
    const med = lens.length ? lens[lens.length >> 1] : 1
    for (let i = 0; i < xs.length; i++) {
      xs[i] /= med
      ys[i] /= med
    }
    rings = sssr(keep.length, adjacency(keep.length, bonds))
  } else {
    const l = layout2d(keep.length, bonds)
    xs = l.x
    ys = l.y
    rings = l.rings
  }
  // drawing y grows downwards
  if (useFileCoords) for (let i = 0; i < ys.length; i++) ys[i] = -ys[i]
  const kadj = adjacency(keep.length, bonds)
  const atoms: DepAtom[] = keep.map((i, k) => {
    const a = mol.atoms[i]
    const nb = kadj[k].length
    const h = a.hCount + extraH[i]
    const special = a.charge !== 0 || a.isotope > 0 || a.radical > 0
    let label = ''
    if (a.element === '?') label = a.name && a.name !== '?' ? a.name.replace(/^\*$/, '*') : '*'
    else if (a.element !== 'C' || nb === 0 || special) label = a.element
    let dx = 0
    for (const j of kadj[k]) dx += xs[j] - xs[k]
    return {
      index: i,
      x: xs[k],
      y: ys[k],
      label,
      h: label && a.element !== '?' ? h : 0,
      hLeft: nb > 0 && dx / nb > 0.3,
      charge: a.charge,
      isotope: a.isotope,
      radical: a.radical,
      color: labelColor(a.element),
      element: a.element
    }
  })
  // ring membership for ring double bonds and aromatic circles
  const circles: [number, number, number][] = []
  const ringCentre = rings.map((r) => {
    let cx = 0, cy = 0
    for (const a of r) {
      cx += xs[a]
      cy += ys[a]
    }
    return [cx / r.length, cy / r.length] as [number, number]
  })
  const bondKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`)
  const bondByKey = new Map(bonds.map((b) => [bondKey(b.a, b.b), b]))
  const aromaticRing = rings.map((r) => r.every((a, i) => bondByKey.get(bondKey(a, r[(i + 1) % r.length]))?.order === 4))
  rings.forEach((r, k) => {
    if (aromaticRing[k] && r.length >= 5 && r.length <= 7) {
      const [cx, cy] = ringCentre[k]
      let d = Infinity
      for (const a of r) d = Math.min(d, Math.hypot(xs[a] - cx, ys[a] - cy))
      circles.push([cx, cy, d * Math.cos(Math.PI / r.length) * 0.62])
    }
  })
  const depBonds: DepBond[] = bonds.map((b) => {
    const out: DepBond = { a: b.a, b: b.b, order: b.order, stereo: b.stereo }
    if (b.order === 2 || b.order === 4) {
      // the smallest ring holding this bond (aromatic rings get a circle, their bonds stay single)
      let best = -1
      rings.forEach((r, k) => {
        const i = r.indexOf(b.a)
        if (i < 0) return
        if (r[(i + 1) % r.length] !== b.b && r[(i + r.length - 1) % r.length] !== b.b) return
        if (best < 0 || (aromaticRing[k] && !aromaticRing[best]) || r.length < rings[best].length) best = k
      })
      if (best >= 0) {
        if (b.order === 4 && aromaticRing[best] && rings[best].length <= 7) out.order = 1
        out.ring = ringCentre[best]
      }
    }
    return out
  })
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const a of atoms) {
    minX = Math.min(minX, a.x)
    maxX = Math.max(maxX, a.x)
    minY = Math.min(minY, a.y)
    maxY = Math.max(maxY, a.y)
  }
  if (!atoms.length) minX = maxX = minY = maxY = 0
  for (const a of atoms) {
    a.x -= minX
    a.y -= minY
  }
  for (const c of circles) {
    c[0] -= minX
    c[1] -= minY
  }
  for (const b of depBonds) if (b.ring) b.ring = [b.ring[0] - minX, b.ring[1] - minY]
  return { atoms, bonds: depBonds, circles, width: maxX - minX, height: maxY - minY }
}

const SVGNS = 'http://www.w3.org/2000/svg'

/** The SVG of a depiction at `scale` pixels per bond. */
export function drawSvg(d: Depiction, scale = 34): SVGSVGElement {
  const pad = 0.9
  const W = (d.width + pad * 2) * scale
  const H = (d.height + pad * 2) * scale
  const svg = document.createElementNS(SVGNS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${W.toFixed(1)} ${H.toFixed(1)}`)
  svg.setAttribute('width', W.toFixed(0))
  svg.setAttribute('height', H.toFixed(0))
  svg.setAttribute('class', 'chem-svg')
  svg.setAttribute('role', 'img')
  const X = (v: number) => (v + pad) * scale
  const el = (tag: string, attrs: Record<string, string | number>, parent: Element = svg) => {
    const e = document.createElementNS(SVGNS, tag)
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
    parent.append(e)
    return e
  }
  const gBonds = el('g', { class: 'chem-bonds', stroke: 'currentColor', 'stroke-width': Math.max(1.2, scale * 0.045), 'stroke-linecap': 'round', fill: 'none' })
  const gAtoms = el('g', { class: 'chem-atoms', 'font-size': Math.round(scale * 0.48), 'text-anchor': 'middle', 'dominant-baseline': 'central' })
  const labelled = d.atoms.map((a) => !!a.label)
  const shrink = 0.3
  const line = (x1: number, y1: number, x2: number, y2: number, extra: Record<string, string | number> = {}) => el('line', { x1: X(x1).toFixed(1), y1: X(y1).toFixed(1), x2: X(x2).toFixed(1), y2: X(y2).toFixed(1), ...extra }, gBonds)
  let drawn = 0
  for (const b of d.bonds) {
    const A = d.atoms[b.a]
    const B = d.atoms[b.b]
    let x1 = A.x, y1 = A.y, x2 = B.x, y2 = B.y
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < 1e-6) continue
    const ux = (x2 - x1) / len
    const uy = (y2 - y1) / len
    if (labelled[b.a]) {
      x1 += ux * shrink
      y1 += uy * shrink
    }
    if (labelled[b.b]) {
      x2 -= ux * shrink
      y2 -= uy * shrink
    }
    const px = -uy
    const py = ux
    drawn++
    if (b.stereo === 1 || b.stereo === 6) {
      const w = 0.13
      if (b.stereo === 1) {
        el('polygon', { points: [[x1, y1], [x2 + px * w, y2 + py * w], [x2 - px * w, y2 - py * w]].map(([p, q]) => `${X(p).toFixed(1)},${X(q).toFixed(1)}`).join(' '), fill: 'currentColor', stroke: 'none', 'data-stereo': 'wedge' }, gBonds)
      } else {
        const steps = 6
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          const cx = x1 + (x2 - x1) * t
          const cy = y1 + (y2 - y1) * t
          line(cx - px * w * t, cy - py * w * t, cx + px * w * t, cy + py * w * t, { 'data-stereo': 'hash' })
        }
      }
      continue
    }
    if (b.stereo === 4 && b.order === 1) {
      const pts: string[] = []
      const waves = 8
      for (let s = 0; s <= waves * 4; s++) {
        const t = s / (waves * 4)
        const off = Math.sin(t * waves * Math.PI * 2) * 0.07
        pts.push(`${X(x1 + (x2 - x1) * t + px * off).toFixed(1)},${X(y1 + (y2 - y1) * t + py * off).toFixed(1)}`)
      }
      el('polyline', { points: pts.join(' ') }, gBonds)
      continue
    }
    if (b.order === 2 || b.order === 4) {
      if (b.ring) {
        // main line plus a shorter inner line towards the ring centre
        line(x1, y1, x2, y2)
        const mx = (A.x + B.x) / 2
        const my = (A.y + B.y) / 2
        const side = (b.ring[0] - mx) * px + (b.ring[1] - my) * py > 0 ? 1 : -1
        const o = 0.17 * side
        const t = 0.14
        line(x1 + px * o + ux * t, y1 + py * o + uy * t, x2 + px * o - ux * t, y2 + py * o - uy * t, b.order === 4 ? { 'stroke-dasharray': `${scale * 0.1} ${scale * 0.08}` } : {})
      } else {
        const o = 0.085
        line(x1 + px * o, y1 + py * o, x2 + px * o, y2 + py * o)
        line(x1 - px * o, y1 - py * o, x2 - px * o, y2 - py * o, b.order === 4 ? { 'stroke-dasharray': `${scale * 0.1} ${scale * 0.08}` } : {})
      }
      continue
    }
    if (b.order === 3) {
      const o = 0.14
      line(x1, y1, x2, y2)
      line(x1 + px * o, y1 + py * o, x2 + px * o, y2 + py * o)
      line(x1 - px * o, y1 - py * o, x2 - px * o, y2 - py * o)
      continue
    }
    line(x1, y1, x2, y2, b.order === 0 ? { 'stroke-dasharray': `${scale * 0.08} ${scale * 0.08}` } : {})
  }
  for (const [cx, cy, r] of d.circles) el('circle', { cx: X(cx).toFixed(1), cy: X(cy).toFixed(1), r: (r * scale).toFixed(1), class: 'chem-arom' }, gBonds)
  let labels = 0
  d.atoms.forEach((a, k) => {
    if (!a.label) return
    labels++
    const t = el('text', { x: X(a.x).toFixed(1), y: X(a.y).toFixed(1), 'data-atom': a.index, 'data-element': a.element }, gAtoms)
    if (a.color) t.setAttribute('fill', a.color)
    else t.setAttribute('fill', 'currentColor')
    const span = (text: string, attrs: Record<string, string | number> = {}) => {
      const s = document.createElementNS(SVGNS, 'tspan')
      for (const [k2, v] of Object.entries(attrs)) s.setAttribute(k2, String(v))
      s.textContent = text
      t.append(s)
      return s
    }
    const small = Math.round(scale * 0.32)
    const hText = a.h > 0 ? 'H' : ''
    const hNum = a.h > 1 ? String(a.h) : ''
    const iso = a.isotope ? String(a.isotope) : ''
    const q = a.charge ? `${Math.abs(a.charge) > 1 ? Math.abs(a.charge) : ''}${a.charge > 0 ? '+' : '−'}` : ''
    const rad = a.radical ? '•'.repeat(Math.min(2, a.radical)) : ''
    // keep the element symbol centred on the atom: text-anchor middle on the symbol alone when nothing precedes it
    if (a.hLeft && hText) {
      t.setAttribute('text-anchor', 'end')
      t.setAttribute('x', X(a.x + 0.24).toFixed(1))
      span(hText)
      if (hNum) span(hNum, { 'font-size': small, dy: small * 0.35 })
      if (iso) span(iso, { 'font-size': small, dy: hNum ? -small * 0.95 : -small * 0.6 })
      span(a.label, iso ? { dy: small * 0.6 } : hNum ? { dy: -small * 0.35 } : {})
    } else {
      if (iso || hText) {
        t.setAttribute('text-anchor', 'start')
        t.setAttribute('x', X(a.x - (iso ? 0.48 : 0) - (a.label.length > 1 ? 0.27 : 0.17)).toFixed(1))
      }
      if (iso) span(iso, { 'font-size': small, dy: -small * 0.6 })
      span(a.label, iso ? { dy: small * 0.6 } : {})
      if (hText) span(hText)
      if (hNum) span(hNum, { 'font-size': small, dy: small * 0.35 })
    }
    if (q || rad) span(`${rad}${q}`, { 'font-size': small, dy: -(hNum ? small * 0.95 : small * 0.6) })
    void k
  })
  svg.dataset.atoms = String(d.atoms.length)
  svg.dataset.bonds = String(drawn)
  svg.dataset.labels = String(labels)
  svg.dataset.rings = String(d.circles.length)
  return svg
}
