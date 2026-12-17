/** The map model every GIS reader produces (GeoJSON, TopoJSON, KML/KMZ, GPX, Shapefile, GeoPackage,
 *  QGIS projects) and the map view draws. Coordinates are flat [x0, y0, x1, y1, …] arrays: in the layer's
 *  own CRS after reading, in display units after `project` (crs.ts). No DOM: the unit tests run in Node. */

export interface Geom {
  /** Points (multi-points flattened): x, y pairs. */
  pts: number[]
  /** Line strings: one flat x, y array per part. */
  lines: number[][]
  /** Polygons: rings (outer first, then holes), each a flat x, y array. */
  polys: number[][][]
}

export interface Style {
  stroke?: string
  fill?: string
  width?: number
  /** Point marker radius in CSS pixels. */
  radius?: number
  /** Index into the document's icon list (KMZ icons). */
  icon?: number
  /** Not drawn (a QGIS category switched off). */
  hidden?: boolean
}

export interface Feature {
  geom: Geom | null
  props: Record<string, unknown>
  /** A display name (KML/GPX name, a "name" attribute). */
  name?: string
  /** Free text such as a KML description (plain text, never HTML). */
  description?: string
  style?: Style
  /** Bounding box in display units: x0, y0, x1, y1 (set by `finish`). */
  bbox?: [number, number, number, number]
}

export interface Field {
  name: string
  /** dBase/SQLite/GeoJSON type in short form (C, N, TEXT, REAL, …). */
  type?: string
}

/** A coordinate reference system as found in the file. */
export interface Crs {
  /** Short label for the user (EPSG:5186, a WKT name …). */
  label: string
  /** proj4 string or WKT that proj4 understands. */
  def?: string
  epsg?: number
  /** True when coordinates are already WGS 84 longitude/latitude (or close enough to draw as such). */
  wgs84?: boolean
}

/** A georeferenced picture (KML GroundOverlay, GeoPackage tiles): corners in the layer's CRS. */
export interface Overlay {
  x0: number
  y0: number
  x1: number
  y1: number
  bytes: Uint8Array
  mime: string
}

export interface Layer {
  name: string
  /** Folder/group path (KML folders, QGIS layer-tree groups). */
  group?: string[]
  features: Feature[]
  fields: Field[]
  crs: Crs | null
  visible: boolean
  color: string
  /** Geometry kind for the list (Point, LineString, Polygon, Mixed …). */
  geomType?: string
  /** Where the data came from (a file name, a table, a QGIS datasource). */
  source?: string
  notes: string[]
  overlays?: Overlay[]
  /** `missing`: listed only (data not supplied or not readable); `table`: attributes without geometry. */
  kind: 'vector' | 'missing' | 'table'
  /** Why a missing layer is not drawn. */
  reason?: string
  /** QGIS renderer summary (single symbol, categorized on X …) */
  renderer?: string
  /** Legend entries (categorized/graduated). */
  legend?: { label: string; color: string }[]
  /** Feature count before a size guard cut the list. */
  total?: number
  /** Unknown CRS in a projected map: not drawn. */
  unplaced?: boolean
}

export interface ProfilePoint {
  /** Distance from the start in metres. */
  d: number
  ele: number
  time?: string
}

export interface Profile {
  name: string
  points: ProfilePoint[]
}

export interface GisDoc {
  format: string
  title?: string
  layers: Layer[]
  /** Facts for the info tab: label, value. */
  info: [string, string][]
  /** Notes shown over the map (missing side files, assumptions). */
  notes: string[]
  profiles?: Profile[]
  /** Icons referenced by Style.icon (KMZ images). */
  icons?: { bytes: Uint8Array; mime: string }[]
  /** Layer tree from a QGIS project: rows to show in the info tab. */
  tree?: { depth: number; name: string; group: boolean; checked: boolean; layer?: string }[]
}

export const emptyGeom = (): Geom => ({ pts: [], lines: [], polys: [] })

export function isEmptyGeom(g: Geom | null | undefined): boolean {
  return !g || (g.pts.length === 0 && g.lines.length === 0 && g.polys.length === 0)
}

/** Appends `b` into `a`. */
export function mergeGeom(a: Geom, b: Geom | null): Geom {
  if (!b) return a
  for (const v of b.pts) a.pts.push(v)
  for (const l of b.lines) a.lines.push(l)
  for (const p of b.polys) a.polys.push(p)
  return a
}

export function geomKind(g: Geom | null): string {
  if (!g) return ''
  const k = (g.pts.length ? 1 : 0) + (g.lines.length ? 2 : 0) + (g.polys.length ? 4 : 0)
  return k === 1 ? 'Point' : k === 2 ? 'LineString' : k === 4 ? 'Polygon' : k ? 'Mixed' : ''
}

/** The layer's geometry kind from its features (first 2000). */
export function layerKind(features: Feature[]): string {
  const kinds = new Set<string>()
  for (let i = 0; i < features.length && i < 2000; i++) {
    const k = geomKind(features[i].geom)
    if (k) kinds.add(k)
  }
  return kinds.size === 1 ? [...kinds][0] : kinds.size ? 'Mixed' : ''
}

/** Calls `f(x, y)` for every coordinate and stores what it returns (in place). */
export function mapCoords(g: Geom, f: (x: number, y: number) => [number, number] | null): void {
  const conv = (a: number[]): number[] => {
    const out: number[] = []
    for (let i = 0; i + 1 < a.length; i += 2) {
      const p = f(a[i], a[i + 1])
      if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) out.push(p[0], p[1])
    }
    return out
  }
  g.pts = conv(g.pts)
  g.lines = g.lines.map(conv).filter((l) => l.length >= 4)
  g.polys = g.polys.map((p) => p.map(conv).filter((r) => r.length >= 6)).filter((p) => p.length > 0)
}

export type BBox = [number, number, number, number]

export function emptyBox(): BBox {
  return [Infinity, Infinity, -Infinity, -Infinity]
}

export function boxIsEmpty(b: BBox): boolean {
  return !(b[0] <= b[2] && b[1] <= b[3])
}

function addArr(b: BBox, a: number[]): void {
  for (let i = 0; i + 1 < a.length; i += 2) {
    const x = a[i]
    const y = a[i + 1]
    if (x < b[0]) b[0] = x
    if (y < b[1]) b[1] = y
    if (x > b[2]) b[2] = x
    if (y > b[3]) b[3] = y
  }
}

export function geomBox(g: Geom, b: BBox = emptyBox()): BBox {
  addArr(b, g.pts)
  for (const l of g.lines) addArr(b, l)
  for (const p of g.polys) if (p[0]) addArr(b, p[0])
  return b
}

export function unionBox(a: BBox, b: BBox): BBox {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
}

/** Feature boxes, set once coordinates are final. */
export function finishLayer(layer: Layer): BBox {
  let box = emptyBox()
  for (const f of layer.features) {
    if (!f.geom || isEmptyGeom(f.geom)) {
      f.bbox = undefined
      continue
    }
    const b = geomBox(f.geom)
    f.bbox = boxIsEmpty(b) ? undefined : b
    if (f.bbox) box = unionBox(box, f.bbox)
  }
  for (const o of layer.overlays ?? []) box = unionBox(box, [Math.min(o.x0, o.x1), Math.min(o.y0, o.y1), Math.max(o.x0, o.x1), Math.max(o.y0, o.y1)])
  return box
}

export function vertexCount(g: Geom | null): number {
  if (!g) return 0
  let n = g.pts.length / 2
  for (const l of g.lines) n += l.length / 2
  for (const p of g.polys) for (const r of p) n += r.length / 2
  return n
}

/** Distinct, readable layer colours (work on light and dark backgrounds). */
export const PALETTE = ['#2f7ed8', '#e4572e', '#29a36a', '#b55fd6', '#e8a317', '#17a2b8', '#d63384', '#7a8a00', '#8c564b', '#5c6bc0']

export const paletteColor = (i: number): string => PALETTE[((i % PALETTE.length) + PALETTE.length) % PALETTE.length]

/** A feature's name from common attribute names. */
export function nameOf(props: Record<string, unknown>): string | undefined {
  for (const k of Object.keys(props)) {
    if (/^(name|names|title|label|nm|이름|명칭|name_ko|name_en)$/i.test(k)) {
      const v = props[k]
      if (v != null && String(v).trim()) return String(v)
    }
  }
  return undefined
}

/** Guards against inputs that would freeze the frame. */
export const LIMITS = {
  /** Features kept per layer. */
  features: 300_000,
  /** Vertices kept over all layers. */
  vertices: 6_000_000
}

/** Plain text from an HTML fragment (KML descriptions): tags dropped, entities decoded, never parsed as HTML. */
export function htmlToText(html: string): string {
  let s = html.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  s = s.replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, '')
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)\s*>/gi, '\n').replace(/<\/t[dh]\s*>/gi, '\t')
  s = s.replace(/<[^>]*>/g, '')
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[e.toLowerCase()] ?? m
  })
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Thrown by readers for damaged input; the renderer turns it into a PreviewError. */
export class GisError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'GisError'
  }
}
