/** QGIS projects (.qgs XML; .qgz is a zip holding the .qgs and its .qgd auxiliary storage): title, project
 *  CRS, the layer tree (groups, visibility), map layers (provider, data source, CRS, geometry type) and
 *  their simple renderers (single symbol, categorized, graduated colours). Loading the layers' data from
 *  companion files happens in the renderer (gis.ts); this module only reads the project. */
import { unzipSync } from '../../../vendor/zip.js'
import { crsFromEpsg, crsFromName, crsFromWkt } from './crs.ts'
import { GisError, type Crs } from './model.ts'
import { attrOf, kid, kids, kidText, local, parseXmlDoc, text, type XElement } from './xmlutil.ts'

type Tr = (ko: string, en: string) => string

export interface QRenderer {
  type: string
  attr?: string
  color?: string
  categories?: { value: string; label: string; color: string; render: boolean }[]
  ranges?: { lower: number; upper: number; label: string; color: string; render: boolean }[]
}

export interface QLayer {
  id: string
  name: string
  type: string
  provider: string
  encoding?: string
  datasource: string
  /** File path part of an OGR/GDAL data source (before `|`). */
  path?: string
  /** `layername=` of a GeoPackage/multi-layer source. */
  sublayer?: string
  crs: Crs | null
  geometry?: string
  renderer?: QRenderer
  visible: boolean
  group: string[]
}

export interface QProject {
  title?: string
  version?: string
  crs: Crs | null
  layers: QLayer[]
  tree: { depth: number; name: string; group: boolean; checked: boolean; layer?: string }[]
  /** Names of the files inside a .qgz. */
  archive?: string[]
}

/** QGIS colour "r,g,b,a" (optionally followed by ",rgb:…") → CSS. */
export function qColor(s: string | undefined): string | undefined {
  if (!s) return undefined
  const p = s.split(',').slice(0, 4).map(Number)
  if (p.length < 3 || p.some((x) => !Number.isFinite(x))) {
    return /^#[0-9a-f]{6,8}$/i.test(s.trim()) ? s.trim() : undefined
  }
  const a = p.length > 3 ? p[3] / 255 : 1
  return `rgba(${p[0]},${p[1]},${p[2]},${Math.round(a * 1000) / 1000})`
}

export function spatialRefSys(el: XElement | undefined): Crs | null {
  const s = el && local(el) === 'spatialrefsys' ? el : kid(el, 'spatialrefsys')
  if (!s) return null
  const authid = kidText(s, 'authid')
  const proj4 = kidText(s, 'proj4')
  const wkt = kidText(s, 'wkt')
  const desc = kidText(s, 'description')
  const m = /^EPSG:(\d+)$/i.exec(authid ?? '')
  if (m) {
    const c = crsFromEpsg(Number(m[1]), proj4 || wkt)
    if (c && desc && !c.label.includes('·')) c.label = `${c.label} · ${desc}`
    return c
  }
  if (proj4) {
    const c = crsFromName(proj4)
    if (c) return { ...c, label: desc || authid || c.label }
  }
  if (wkt) return crsFromWkt(wkt, desc)
  return null
}

/** The colour of a <symbol>: its first symbol layer's fill/line/marker colour. */
function symbolColor(sym: XElement | undefined): string | undefined {
  if (!sym) return undefined
  for (const layer of kids(sym, 'layer')) {
    const props = new Map<string, string>()
    for (const p of kids(layer, 'prop')) props.set(attrOf(p, 'k') ?? '', attrOf(p, 'v') ?? '')
    const opt = kid(layer, 'Option')
    if (opt) for (const o of kids(opt, 'Option')) props.set(attrOf(o, 'name') ?? '', attrOf(o, 'value') ?? '')
    const c = qColor(props.get('color') || props.get('line_color') || props.get('outline_color'))
    if (c) return c
  }
  return undefined
}

function readRenderer(el: XElement | undefined): QRenderer | undefined {
  if (!el) return undefined
  const type = attrOf(el, 'type') ?? ''
  const symbols = new Map<string, XElement>()
  for (const s of kids(kid(el, 'symbols') ?? el, 'symbol')) symbols.set(attrOf(s, 'name') ?? '', s)
  const r: QRenderer = { type, attr: attrOf(el, 'attr') }
  if (type === 'singleSymbol') r.color = symbolColor(symbols.get('0') ?? [...symbols.values()][0])
  if (type === 'categorizedSymbol') {
    r.categories = kids(kid(el, 'categories') ?? el, 'category').map((c) => ({
      value: attrOf(c, 'value') ?? '',
      label: attrOf(c, 'label') ?? attrOf(c, 'value') ?? '',
      color: symbolColor(symbols.get(attrOf(c, 'symbol') ?? '')) ?? '#888',
      render: attrOf(c, 'render') !== 'false'
    }))
  }
  if (type === 'graduatedSymbol') {
    r.ranges = kids(kid(el, 'ranges') ?? el, 'range').map((c) => ({
      lower: Number(attrOf(c, 'lower')),
      upper: Number(attrOf(c, 'upper')),
      label: attrOf(c, 'label') ?? '',
      color: symbolColor(symbols.get(attrOf(c, 'symbol') ?? '')) ?? '#888',
      render: attrOf(c, 'render') !== 'false'
    }))
  }
  return r
}

/** `./data/x.gpkg|layername=parks|subset=…` → path and sublayer; null path for non-file providers. */
export function splitSource(provider: string, ds: string): { path?: string; sublayer?: string } {
  if (!['ogr', 'gdal', 'spatialite'].includes(provider)) {
    if (provider === 'delimitedtext' || provider === 'gpx') {
      const m = /^(?:file:\/\/)?([^?|]+)/.exec(ds)
      return m ? { path: decodeURIComponent(m[1]) } : {}
    }
    return {}
  }
  if (provider === 'spatialite') {
    const m = /dbname='([^']+)'/.exec(ds)
    const t = /table="([^"]+)"/.exec(ds)
    return m ? { path: m[1], sublayer: t?.[1] } : {}
  }
  const parts = ds.split('|')
  const out: { path?: string; sublayer?: string } = { path: parts[0].replace(/^file:\/\//, '') }
  for (const p of parts.slice(1)) {
    const m = /^layername=(.*)$/.exec(p)
    if (m) out.sublayer = m[1]
  }
  return out
}

export function readQgs(src: string, tr: Tr): QProject {
  const root = parseXmlDoc(src, 'qgs-xml', tr)
  if (local(root) !== 'qgis') throw new GisError('qgs-format', tr(`QGIS 프로젝트가 아닙니다 (최상위 요소 <${root.name}>).`, `Not a QGIS project (root element <${root.name}>).`))
  const title = kidText(root, 'title') || attrOf(root, 'projectname') || undefined
  const crs = spatialRefSys(kid(root, 'projectCrs')) ?? spatialRefSys(kid(kid(root, 'properties'), 'SpatialRefSys'))

  // Layer tree: visibility and groups.
  const tree: QProject['tree'] = []
  const vis = new Map<string, { visible: boolean; group: string[] }>()
  const walk = (g: XElement, depth: number, path: string[], on: boolean) => {
    for (const c of kids(g)) {
      const n = local(c)
      const checked = attrOf(c, 'checked') !== 'Qt::Unchecked'
      if (n === 'layer-tree-group') {
        const name = attrOf(c, 'name') ?? ''
        tree.push({ depth, name, group: true, checked })
        walk(c, depth + 1, [...path, name], on && checked)
      } else if (n === 'layer-tree-layer') {
        const id = attrOf(c, 'id') ?? ''
        tree.push({ depth, name: attrOf(c, 'name') ?? id, group: false, checked, layer: id })
        vis.set(id, { visible: on && checked, group: path })
      }
    }
  }
  const treeRoot = kid(root, 'layer-tree-group')
  if (treeRoot) walk(treeRoot, 0, [], true)

  const layers: QLayer[] = []
  for (const ml of kids(kid(root, 'projectlayers') ?? root, 'maplayer')) {
    const id = kidText(ml, 'id') ?? ''
    const providerEl = kid(ml, 'provider')
    const provider = providerEl ? text(providerEl).trim() : ''
    const datasource = kidText(ml, 'datasource') ?? ''
    const t = vis.get(id)
    const { path, sublayer } = splitSource(provider, datasource)
    layers.push({
      id,
      name: kidText(ml, 'layername') || id,
      type: attrOf(ml, 'type') ?? '',
      provider,
      encoding: attrOf(providerEl, 'encoding'),
      datasource,
      path,
      sublayer,
      crs: spatialRefSys(kid(ml, 'srs')),
      geometry: attrOf(ml, 'geometry'),
      renderer: readRenderer(kid(ml, 'renderer-v2')),
      visible: t ? t.visible : true,
      group: t?.group ?? []
    })
  }
  // Layers in tree order (as QGIS lists them), then any the tree does not name.
  const order = new Map(tree.filter((x) => x.layer).map((x, i) => [x.layer!, i]))
  layers.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9))
  const version = attrOf(root, 'version')
  return { title, version, crs, layers, tree }
}

/** A .qgz archive: the .qgs inside, plus the member list. */
export function readQgz(bytes: Uint8Array, tr: Tr): QProject {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: (f) => /\.qgs$/i.test(f.name) && f.originalSize < 128 * 1024 * 1024 })
  } catch (e) {
    throw new GisError('qgz-zip', tr(`QGZ(zip)를 열 수 없습니다: ${(e as Error).message}`, `Cannot open the QGZ (zip): ${(e as Error).message}`))
  }
  const name = Object.keys(files)[0]
  if (!name) throw new GisError('qgz-empty', tr('QGZ 안에 .qgs 프로젝트가 없습니다.', 'The QGZ holds no .qgs project.'))
  const p = readQgs(new TextDecoder().decode(files[name]), tr)
  const members = listZip(bytes)
  p.archive = members.length ? members : [name]
  return p
}

/** Member names of a zip from its central directory (no inflation). */
export function listZip(b: Uint8Array): string[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let e = -1
  for (let i = b.byteLength - 22; i >= Math.max(0, b.byteLength - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      e = i
      break
    }
  }
  if (e < 0) return []
  const n = v.getUint16(e + 10, true)
  let o = v.getUint32(e + 16, true)
  const out: string[] = []
  for (let i = 0; i < n && o + 46 <= b.byteLength; i++) {
    if (v.getUint32(o, true) !== 0x02014b50) break
    const nl = v.getUint16(o + 28, true)
    const xl = v.getUint16(o + 30, true)
    const cl = v.getUint16(o + 32, true)
    out.push(new TextDecoder().decode(b.subarray(o + 46, o + 46 + nl)))
    o += 46 + nl + xl + cl
  }
  return out
}

/** Feature colours and a legend from a QGIS renderer (single symbol, categorized, graduated). */
export function applyRenderer(
  layer: { features: { props: Record<string, unknown>; style?: { fill?: string; stroke?: string; hidden?: boolean } }[]; color: string; legend?: { label: string; color: string }[]; renderer?: string },
  r: QRenderer | undefined,
  tr: Tr
): void {
  if (!r) return
  if (r.type === 'singleSymbol') {
    if (r.color) layer.color = r.color
    layer.renderer = tr('단일 심볼', 'Single symbol')
    return
  }
  const attr = r.attr ?? ''
  const get = (p: Record<string, unknown>) => {
    if (attr in p) return p[attr]
    // case-insensitive (shapefile field names are often upper case)
    const k = Object.keys(p).find((x) => x.toLowerCase() === attr.toLowerCase())
    return k ? p[k] : undefined
  }
  if (r.type === 'categorizedSymbol' && r.categories) {
    layer.renderer = tr(`분류: ${attr}`, `Categorized on ${attr}`)
    layer.legend = r.categories.map((c) => ({ label: c.label || c.value || tr('(기타)', '(other)'), color: c.color }))
    const byValue = new Map(r.categories.map((c) => [c.value, c]))
    const other = byValue.get('')
    for (const f of layer.features) {
      const v = get(f.props)
      const c = byValue.get(v == null ? '' : String(v)) ?? other
      f.style = c ? { fill: c.color, stroke: c.color, hidden: !c.render || undefined } : { hidden: true }
    }
  } else if (r.type === 'graduatedSymbol' && r.ranges) {
    layer.renderer = tr(`단계 구분: ${attr}`, `Graduated on ${attr}`)
    layer.legend = r.ranges.map((c) => ({ label: c.label || `${c.lower} – ${c.upper}`, color: c.color }))
    for (const f of layer.features) {
      const v = Number(get(f.props))
      const c = Number.isFinite(v) ? r.ranges.find((x, i) => v >= x.lower && (v < x.upper || (i === r.ranges!.length - 1 && v <= x.upper))) : undefined
      f.style = c ? { fill: c.color, stroke: c.color, hidden: !c.render || undefined } : { hidden: true }
    }
  } else {
    layer.renderer = r.type
  }
}
