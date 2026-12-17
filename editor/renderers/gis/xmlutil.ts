/** Namespace-agnostic helpers over the DOM-free XML tree of renderers/urdf/xml.ts (KML, GPX, QGIS). */
import { parseXml, XmlError, type XElement } from '../urdf/xml.ts'
import { GisError } from './model.ts'

export type { XElement }

export const local = (el: XElement): string => {
  const i = el.name.indexOf(':')
  return i >= 0 ? el.name.slice(i + 1) : el.name
}

export function kids(el: XElement, name?: string): XElement[] {
  const out: XElement[] = []
  for (const c of el.children) if (c.type === 'element' && (name == null || local(c) === name)) out.push(c)
  return out
}

export function kid(el: XElement | undefined, name: string): XElement | undefined {
  if (!el) return undefined
  for (const c of el.children) if (c.type === 'element' && local(c) === name) return c
  return undefined
}

/** Every descendant with this local name (depth-first, document order). */
export function descendants(el: XElement, name: string, out: XElement[] = [], limit = 1_000_000): XElement[] {
  for (const c of el.children) {
    if (out.length >= limit) break
    if (c.type !== 'element') continue
    if (local(c) === name) out.push(c)
    descendants(c, name, out, limit)
  }
  return out
}

/** Text content (all text and CDATA below). */
export function text(el: XElement | undefined): string {
  if (!el) return ''
  let s = ''
  for (const c of el.children) {
    if (c.type === 'text') s += c.text
    else if (c.type === 'element') s += text(c)
  }
  return s
}

export const kidText = (el: XElement | undefined, name: string): string | undefined => {
  const k = kid(el, name)
  return k ? text(k).trim() : undefined
}

export function attrOf(el: XElement | undefined, name: string): string | undefined {
  if (!el) return undefined
  for (const [k, v] of el.attrs) if (k === name || k.endsWith(':' + name)) return v
  return undefined
}

/** Parses XML, turning syntax errors into a GisError with the format's code. */
export function parseXmlDoc(src: string, code: string, tr: (ko: string, en: string) => string): XElement {
  try {
    return parseXml(src)
  } catch (e) {
    if (e instanceof XmlError) throw new GisError(code, tr(`XML 구문 오류: ${e.message}`, `XML syntax error: ${e.message}`))
    throw e
  }
}
