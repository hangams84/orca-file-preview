/** KML 2.2 (and KMZ, the zipped form): Documents and Folders become layers, Placemarks become features
 *  (Point, LineString, LinearRing, Polygon with holes, MultiGeometry, gx:Track/gx:MultiTrack), shared and
 *  inline Styles and StyleMaps give colours and icons, ExtendedData gives attributes, GroundOverlays become
 *  pictures on the map. Descriptions are HTML in KML: they are reduced to plain text, never rendered. */
import { unzipSync } from '../../../vendor/zip.js'
import { emptyGeom, GisError, htmlToText, layerKind, LIMITS, mergeGeom, paletteColor, type Feature, type Field, type Geom, type GisDoc, type Layer, type Overlay, type Style } from './model.ts'
import { attrOf, descendants, kid, kids, kidText, local, parseXmlDoc, text, type XElement } from './xmlutil.ts'

type Tr = (ko: string, en: string) => string

/** KML colour aabbggrr → CSS rgba(). */
export function kmlColor(s: string | undefined): string | undefined {
  const m = /^\s*#?([0-9a-f]{8})\s*$/i.exec(s ?? '')
  if (!m) return undefined
  const v = m[1]
  const a = parseInt(v.slice(0, 2), 16) / 255
  const b = parseInt(v.slice(2, 4), 16)
  const g = parseInt(v.slice(4, 6), 16)
  const r = parseInt(v.slice(6, 8), 16)
  return `rgba(${r},${g},${b},${Math.round(a * 1000) / 1000})`
}

function coords(s: string | undefined): number[] {
  const out: number[] = []
  if (!s) return out
  for (const tuple of s.trim().split(/\s+/)) {
    const p = tuple.split(',')
    if (p.length < 2) continue
    const x = Number(p[0])
    const y = Number(p[1])
    if (Number.isFinite(x) && Number.isFinite(y)) out.push(x, y)
  }
  return out
}

function geometry(el: XElement, depth = 0): Geom | null {
  const g = emptyGeom()
  switch (local(el)) {
    case 'Point':
      g.pts.push(...coords(kidText(el, 'coordinates')).slice(0, 2))
      break
    case 'LineString': {
      const l = coords(kidText(el, 'coordinates'))
      if (l.length >= 4) g.lines.push(l)
      break
    }
    case 'LinearRing': {
      const l = coords(kidText(el, 'coordinates'))
      if (l.length >= 6) g.polys.push([l])
      break
    }
    case 'Polygon': {
      const ring = (b: XElement | undefined) => coords(kidText(kid(b, 'LinearRing'), 'coordinates'))
      const outer = ring(kid(el, 'outerBoundaryIs'))
      if (outer.length >= 6) g.polys.push([outer, ...kids(el, 'innerBoundaryIs').map(ring).filter((r) => r.length >= 6)])
      break
    }
    case 'Track': {
      const l: number[] = []
      for (const c of kids(el, 'coord')) {
        const p = text(c).trim().split(/\s+/).map(Number)
        if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) l.push(p[0], p[1])
      }
      if (l.length >= 4) g.lines.push(l)
      else if (l.length === 2) g.pts.push(...l)
      break
    }
    case 'MultiGeometry':
    case 'MultiTrack':
      if (depth < 16) for (const c of kids(el)) mergeGeom(g, geometry(c, depth + 1))
      break
    default:
      return null
  }
  return g
}

const GEOMS = new Set(['Point', 'LineString', 'LinearRing', 'Polygon', 'MultiGeometry', 'Track', 'MultiTrack'])

interface KmlStyle extends Style {
  iconHref?: string
  fillOff?: boolean
}

function readStyle(el: XElement): KmlStyle {
  const s: KmlStyle = {}
  const ls = kid(el, 'LineStyle')
  if (ls) {
    s.stroke = kmlColor(kidText(ls, 'color'))
    const w = Number(kidText(ls, 'width'))
    if (w > 0) s.width = Math.min(w, 12)
  }
  const ps = kid(el, 'PolyStyle')
  if (ps) {
    s.fill = kmlColor(kidText(ps, 'color'))
    if (kidText(ps, 'fill') === '0') s.fillOff = true
  }
  const is = kid(el, 'IconStyle')
  if (is) {
    const c = kmlColor(kidText(is, 'color'))
    if (c && !s.fill) s.fill = c
    const href = kidText(kid(is, 'Icon'), 'href')
    if (href) s.iconHref = href
    const sc = Number(kidText(is, 'scale'))
    if (sc > 0) s.radius = Math.max(3, Math.min(14, 5 * sc))
  }
  return s
}

export interface KmlResources {
  /** Bytes of a referenced picture (KMZ member, or a companion file), or null. */
  image(href: string): Promise<{ bytes: Uint8Array; mime: string } | null>
}

export const mimeOf = (path: string): string => {
  const ext = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(path)?.[1]?.toLowerCase() ?? ''
  return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' } as Record<string, string>)[ext] ?? 'image/png'
}

export async function readKml(src: string, tr: Tr, res?: KmlResources): Promise<GisDoc> {
  const root = parseXmlDoc(src, 'kml-xml', tr)
  if (local(root) !== 'kml' && local(root) !== 'Document' && local(root) !== 'Folder')
    throw new GisError('kml-format', tr(`KML 문서가 아닙니다 (최상위 요소 <${root.name}>).`, `Not a KML document (root element <${root.name}>).`))

  // Shared styles and style maps, by id.
  const styles = new Map<string, KmlStyle>()
  for (const s of descendants(root, 'Style')) {
    const id = attrOf(s, 'id')
    if (id) styles.set(id, readStyle(s))
  }
  const maps = new Map<string, string>()
  for (const m of descendants(root, 'StyleMap')) {
    const id = attrOf(m, 'id')
    if (!id) continue
    const pair = kids(m, 'Pair').find((p) => kidText(p, 'key') === 'normal') ?? kids(m, 'Pair')[0]
    const url = kidText(pair, 'styleUrl')
    if (url) maps.set(id, url)
    else if (kid(pair, 'Style')) styles.set(id, readStyle(kid(pair, 'Style')!))
  }
  const lookup = (url: string | undefined, hops = 0): KmlStyle | undefined => {
    if (!url || hops > 4) return undefined
    const id = url.replace(/^.*#/, '')
    return styles.get(id) ?? lookup(maps.get(id), hops + 1)
  }

  // Icons (KMZ pictures) by href, loaded once.
  const icons: { bytes: Uint8Array; mime: string }[] = []
  const iconIndex = new Map<string, number>()
  const iconFor = async (href: string | undefined): Promise<number | undefined> => {
    if (!href || !res || /^https?:/i.test(href)) return undefined
    if (iconIndex.has(href)) return iconIndex.get(href)! < 0 ? undefined : iconIndex.get(href)
    const img = await res.image(href)
    iconIndex.set(href, img ? icons.length : -1)
    if (!img) return undefined
    icons.push(img)
    return icons.length - 1
  }

  const layers: Layer[] = []
  const notes: string[] = []
  let total = 0
  let networkLinks = 0
  let overlaysMissing = 0
  let nameOfDoc: string | undefined

  const walk = async (container: XElement, path: string[], visible: boolean): Promise<void> => {
    const name = kidText(container, 'name') || (local(container) === 'kml' ? 'KML' : local(container))
    if (!nameOfDoc && local(container) === 'Document') nameOfDoc = kidText(container, 'name')
    const vis = visible && kidText(container, 'visibility') !== '0'
    const features: Feature[] = []
    const overlays: Overlay[] = []
    const fieldNames = new Set<string>()
    for (const el of kids(container)) {
      const n = local(el)
      if (n === 'Placemark') {
        total++
        if (features.length >= LIMITS.features) continue
        const props: Record<string, unknown> = {}
        const pname = kidText(el, 'name')
        if (pname) props.name = pname
        const ext = kid(el, 'ExtendedData')
        if (ext) {
          for (const d of kids(ext, 'Data')) {
            const k = attrOf(d, 'name')
            if (k) props[k] = kidText(d, 'value') ?? ''
          }
          for (const sd of kids(ext, 'SchemaData')) for (const d of kids(sd, 'SimpleData')) {
            const k = attrOf(d, 'name')
            if (k) props[k] = text(d).trim()
          }
        }
        for (const k of Object.keys(props)) fieldNames.add(k)
        const ts = kidText(kid(el, 'TimeStamp'), 'when')
        if (ts) props.time = ts
        const geomEl = kids(el).find((c) => GEOMS.has(local(c)))
        const geom = geomEl ? geometry(geomEl) : null
        const st: KmlStyle = { ...(lookup(kidText(el, 'styleUrl')) ?? {}), ...(kid(el, 'Style') ? readStyle(kid(el, 'Style')!) : {}) }
        const style: Style = {}
        if (st.stroke) style.stroke = st.stroke
        if (st.fill && !st.fillOff) style.fill = st.fill
        if (st.fillOff) style.fill = 'rgba(0,0,0,0)'
        if (st.width) style.width = st.width
        if (st.radius) style.radius = st.radius
        const icon = await iconFor(st.iconHref)
        if (icon != null) style.icon = icon
        const desc = kidText(el, 'description')
        features.push({
          geom,
          props,
          name: pname,
          description: desc ? htmlToText(desc) : undefined,
          style: Object.keys(style).length ? style : undefined
        })
      } else if (n === 'GroundOverlay') {
        const box = kid(el, 'LatLonBox')
        const href = kidText(kid(el, 'Icon'), 'href')
        const N = Number(kidText(box, 'north'))
        const S = Number(kidText(box, 'south'))
        const E = Number(kidText(box, 'east'))
        const W = Number(kidText(box, 'west'))
        const img = href && res && [N, S, E, W].every(Number.isFinite) ? await res.image(href) : null
        if (img) overlays.push({ x0: W, y0: S, x1: E, y1: N, ...img })
        else overlaysMissing++
      } else if (n === 'NetworkLink') {
        networkLinks++
      }
    }
    if (features.length || overlays.length) {
      const fields: Field[] = [...fieldNames].map((name) => ({ name }))
      const layer: Layer = {
        name,
        group: path,
        features,
        fields,
        crs: { label: 'WGS 84 (KML)', wgs84: true, epsg: 4326 },
        visible: vis,
        color: paletteColor(layers.length),
        notes: [],
        kind: 'vector',
        overlays: overlays.length ? overlays : undefined
      }
      layer.geomType = layerKind(features) || (overlays.length ? tr('그림', 'Image') : '')
      layers.push(layer)
    }
    for (const el of kids(container)) {
      const n = local(el)
      if (n === 'Folder' || n === 'Document') await walk(el, local(container) === 'kml' ? path : [...path, name], vis)
    }
  }
  await walk(root, [], true)
  if (!layers.length && !networkLinks) throw new GisError('kml-empty', tr('KML에 장소표시(Placemark)가 없습니다.', 'The KML has no placemarks.'))
  if (networkLinks) notes.push(tr(`네트워크 링크 ${networkLinks}개는 불러오지 않습니다 (오프라인).`, `${networkLinks} network link(s) not loaded (offline).`))
  if (overlaysMissing) notes.push(tr(`그림 오버레이 ${overlaysMissing}개의 그림을 찾을 수 없습니다.`, `${overlaysMissing} ground overlay image(s) not found.`))
  const info: [string, string][] = [[tr('장소표시', 'Placemarks'), total.toLocaleString()]]
  const ver = /xmlns(?::\w+)?="http:\/\/(?:www\.opengis\.net\/kml|earth\.google\.com\/kml)\/([\d.]+)"/.exec(src.slice(0, 2000))?.[1]
  if (ver) info.unshift(['KML', ver])
  return { format: 'KML', title: nameOfDoc, layers, info, notes, icons: icons.length ? icons : undefined }
}

/** KMZ: a zip with one KML (doc.kml, or the first .kml at the top level) and the pictures it refers to. */
export async function readKmz(bytes: Uint8Array, tr: Tr): Promise<GisDoc> {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: (f) => f.originalSize < 64 * 1024 * 1024 })
  } catch (e) {
    throw new GisError('kmz-zip', tr(`KMZ(zip)를 열 수 없습니다: ${(e as Error).message}`, `Cannot open the KMZ (zip): ${(e as Error).message}`))
  }
  const names = Object.keys(files)
  const kmlName =
    names.find((n) => n.toLowerCase() === 'doc.kml') ??
    names.filter((n) => /\.kml$/i.test(n)).sort((a, b) => a.split('/').length - b.split('/').length)[0]
  if (!kmlName) throw new GisError('kmz-empty', tr('KMZ 안에 KML 문서가 없습니다.', 'The KMZ holds no KML document.'))
  const src = new TextDecoder().decode(files[kmlName])
  const base = kmlName.includes('/') ? kmlName.slice(0, kmlName.lastIndexOf('/') + 1) : ''
  const lower = new Map(names.map((n) => [n.toLowerCase(), n]))
  const doc = await readKml(src, tr, {
    image: async (href) => {
      const clean = href.replace(/^\.\//, '').replace(/\\/g, '/')
      const key = lower.get((base + clean).toLowerCase()) ?? lower.get(clean.toLowerCase())
      return key ? { bytes: files[key], mime: mimeOf(key) } : null
    }
  })
  doc.format = 'KMZ'
  doc.info.push([tr('압축 내용', 'Archive'), tr(`파일 ${names.length}개 (${kmlName})`, `${names.length} files (${kmlName})`)])
  return doc
}
