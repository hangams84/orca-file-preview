/** SolidCraft designs (.sc, and the older .solidcraft): a plain JSON document, or a ZIP container
 *  (`container.json` `solidcraft-container/1` + `document.json`) that may also keep the evaluated
 *  model (`cache/model.json` + `cache/bodies.bin`: SolidCraft's native B-rep, one `SCBREP05` record
 *  per body), the window's display meshes (`cache/preview.json` + `cache/preview.bin`) and a
 *  thumbnail (`cache/thumbnail.png`). Layouts from SolidCraft's docs/design-container.md and
 *  docs/native-brep.md (MIT OR Apache-2.0); this is an independent reader. Pure: no DOM. */
import { unzipSync } from '../../../vendor/zip.js'

export interface ScParam {
  name: string
  expr: string
  unit?: string
  /** Made by a feature (a sketch dimension, an extrude distance), not by the user. */
  model?: boolean
}

export interface ScFeature {
  id: number
  name: string
  type: string
  suppressed: boolean
  raw: Record<string, unknown>
}

export interface ScDocument {
  format: string
  /** The number in `solidcraft/N` (0 when unreadable). */
  version: number
  name: string
  units: string
  params: ScParam[]
  features: ScFeature[]
  /** Body name → sRGB colour 0-255 and opacity, from `appearances.bodies`. */
  colors: Map<string, { rgb: [number, number, number]; opacity: number }>
  metadata: Record<string, string>
  components: number
}

export interface ScContainer {
  /** 'json': a plain JSON design; 'container': a ZIP package. */
  kind: 'json' | 'container'
  doc: ScDocument
  /** Part name → bytes, for the parts this reader uses (cache and thumbnail). */
  parts: Map<string, Uint8Array>
  /** Every part name in the package, with its size. */
  entries: { name: string; size: number }[]
}

export class ScError extends Error {
  constructor(
    readonly code: 'not-solidcraft' | 'damaged' | 'too-large',
    message: string
  ) {
    super(message)
  }
}

/** Parts read from a package: the document and what draws it. Others are listed only. */
const WANTED = /^(container\.json|document\.json|cache\/(model\.json|bodies\.bin|preview\.json|preview\.bin|thumbnail\.png|thumbnail\.json))$/
/** The reader's own bounds (SolidCraft's are 256 MiB per file, 768 MiB in all). */
const MAX_PART = 512 * 1024 * 1024
const MAX_TOTAL = 768 * 1024 * 1024

export function isZipBytes(b: Uint8Array): boolean {
  return b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04
}

export function readContainer(bytes: Uint8Array): ScContainer {
  if (!isZipBytes(bytes)) {
    const doc = parseDocument(new TextDecoder().decode(bytes))
    return { kind: 'json', doc, parts: new Map(), entries: [] }
  }
  const entries: { name: string; size: number }[] = []
  let total = 0
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: (f: { name: string; originalSize: number }) => {
        entries.push({ name: f.name, size: f.originalSize })
        total += f.originalSize
        if (f.originalSize > MAX_PART || total > MAX_TOTAL) throw new ScError('too-large', `part ${f.name} is too large`)
        return WANTED.test(f.name)
      }
    })
  } catch (e) {
    if (e instanceof ScError) throw e
    throw new ScError('damaged', `the ZIP package cannot be read (${(e as Error).message})`)
  }
  const header = files['container.json']
  const docBytes = files['document.json']
  if (!docBytes) throw new ScError('not-solidcraft', 'the package has no document.json')
  if (header) {
    let format = ''
    try {
      format = String((JSON.parse(new TextDecoder().decode(header)) as { format?: unknown }).format ?? '')
    } catch {
      // a damaged header: the document decides
    }
    if (format && !/^(solidcraft|solvecraft)-container\//.test(format)) throw new ScError('not-solidcraft', `unknown container format ${format}`)
  }
  const doc = parseDocument(new TextDecoder().decode(docBytes))
  const parts = new Map<string, Uint8Array>()
  for (const [k, v] of Object.entries(files)) if (k !== 'document.json' && k !== 'container.json') parts.set(k, v)
  return { kind: 'container', doc, parts, entries }
}

export function parseDocument(text: string): ScDocument {
  let d: Record<string, unknown>
  try {
    d = JSON.parse(text.replace(/^﻿/, '')) as Record<string, unknown>
  } catch (e) {
    throw new ScError('not-solidcraft', `not JSON (${(e as Error).message})`)
  }
  const format = typeof d?.format === 'string' ? d.format : ''
  const m = /^(?:solidcraft|solvecraft)\/(\d+)$/.exec(format)
  if (!m || !Array.isArray(d.features)) throw new ScError('not-solidcraft', format ? `unknown format ${format}` : 'no "format": "solidcraft/N"')
  const params: ScParam[] = []
  for (const p of Array.isArray(d.params) ? d.params : []) {
    if (!p || typeof p !== 'object') continue
    const o = p as Record<string, unknown>
    params.push({ name: String(o.name ?? ''), expr: String(o.expr ?? o.expression ?? ''), unit: typeof o.unit === 'string' ? o.unit : undefined, model: o.model === true })
  }
  const features: ScFeature[] = []
  for (const f of d.features as unknown[]) {
    if (!f || typeof f !== 'object') continue
    const o = f as Record<string, unknown>
    features.push({ id: Number(o.id ?? features.length + 1), name: String(o.name ?? ''), type: String(o.type ?? '?'), suppressed: o.suppressed === true, raw: o })
  }
  const colors = new Map<string, { rgb: [number, number, number]; opacity: number }>()
  const bodies = (d.appearances as { bodies?: Record<string, unknown> } | undefined)?.bodies
  if (bodies && typeof bodies === 'object') {
    for (const [name, v] of Object.entries(bodies)) {
      // format 3 and later: {name, color, opacity}; earlier: a bare [r, g, b]
      const c = Array.isArray(v) ? v : (v as { color?: unknown })?.color
      if (Array.isArray(c) && c.length >= 3 && c.slice(0, 3).every((x) => typeof x === 'number')) {
        const opacity = Array.isArray(v) ? 1 : Number((v as { opacity?: unknown }).opacity ?? 1)
        colors.set(name, { rgb: [c[0], c[1], c[2]] as [number, number, number], opacity: Number.isFinite(opacity) ? opacity : 1 })
      }
    }
  }
  const metadata: Record<string, string> = {}
  if (d.metadata && typeof d.metadata === 'object') {
    for (const [k, v] of Object.entries(d.metadata as Record<string, unknown>)) if (typeof v === 'string' || typeof v === 'number') metadata[k] = String(v)
  }
  return {
    format,
    version: Number(m[1]),
    name: typeof d.name === 'string' ? d.name : '',
    units: typeof d.units === 'string' ? d.units : 'mm',
    params,
    features,
    colors,
    metadata,
    components: Array.isArray(d.components) ? d.components.length : 0
  }
}
