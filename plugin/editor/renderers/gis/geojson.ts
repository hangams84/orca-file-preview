/** GeoJSON (RFC 7946, plus the 2008 `crs` member) and TopoJSON (arcs, delta-encoded quantization,
 *  object collections) → map layers. */
import { crsFromName, crsFromEpsg } from './crs.ts'
import { emptyGeom, GisError, layerKind, LIMITS, mergeGeom, nameOf, paletteColor, type Crs, type Feature, type Field, type Geom, type GisDoc, type Layer } from './model.ts'

type Json = Record<string, unknown>
type Tr = (ko: string, en: string) => string

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

function parseJson(text: string, tr: Tr, what: string): Json {
  let v: unknown
  try {
    v = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (e) {
    throw new GisError(`${what}-json`, tr(`JSON 구문 오류: ${(e as Error).message}`, `JSON syntax error: ${(e as Error).message}`))
  }
  if (!isObj(v)) throw new GisError(`${what}-json`, tr('최상위가 JSON 객체가 아닙니다.', 'The top level is not a JSON object.'))
  return v
}

/** The legacy GeoJSON 2008 `crs` member: named (`urn:ogc:def:crs:EPSG::5186`) or `{type: EPSG, properties: {code}}`. */
export function geojsonCrs(o: Json): Crs | null | undefined {
  const c = o.crs
  if (!isObj(c)) return undefined
  const p = isObj(c.properties) ? c.properties : {}
  if (c.type === 'name' && typeof p.name === 'string') return crsFromName(p.name)
  if (c.type === 'EPSG' && p.code != null) return crsFromEpsg(Number(p.code))
  return null
}

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v))

function pos(c: unknown, out: number[]): void {
  if (Array.isArray(c) && c.length >= 2) {
    const x = num(c[0])
    const y = num(c[1])
    if (Number.isFinite(x) && Number.isFinite(y)) out.push(x, y)
  }
}
function line(c: unknown): number[] {
  const out: number[] = []
  if (Array.isArray(c)) for (const p of c) pos(p, out)
  return out
}
function rings(c: unknown): number[][] {
  return Array.isArray(c) ? c.map(line).filter((r) => r.length >= 6) : []
}

/** A GeoJSON geometry object (any type, nested collections) as a Geom. */
export function geojsonGeom(g: unknown, depth = 0): Geom | null {
  if (!isObj(g) || depth > 16) return null
  const out = emptyGeom()
  const c = g.coordinates
  switch (g.type) {
    case 'Point':
      pos(c, out.pts)
      break
    case 'MultiPoint':
      if (Array.isArray(c)) for (const p of c) pos(p, out.pts)
      break
    case 'LineString': {
      const l = line(c)
      if (l.length >= 4) out.lines.push(l)
      break
    }
    case 'MultiLineString':
      if (Array.isArray(c)) for (const p of c) {
        const l = line(p)
        if (l.length >= 4) out.lines.push(l)
      }
      break
    case 'Polygon': {
      const r = rings(c)
      if (r.length) out.polys.push(r)
      break
    }
    case 'MultiPolygon':
      if (Array.isArray(c)) for (const p of c) {
        const r = rings(p)
        if (r.length) out.polys.push(r)
      }
      break
    case 'GeometryCollection':
      if (Array.isArray(g.geometries)) for (const s of g.geometries) mergeGeom(out, geojsonGeom(s, depth + 1))
      break
    default:
      return null
  }
  return out
}

function propsOf(v: unknown): Record<string, unknown> {
  return isObj(v) ? v : {}
}

function styleOf(props: Record<string, unknown>): Feature['style'] {
  // simplestyle-spec (common in GeoJSON from web tools)
  const s: NonNullable<Feature['style']> = {}
  if (typeof props.stroke === 'string') s.stroke = props.stroke
  if (typeof props.fill === 'string') s.fill = props.fill
  if (typeof props['marker-color'] === 'string') s.fill = s.fill ?? (props['marker-color'] as string)
  if (typeof props['stroke-width'] === 'number') s.width = props['stroke-width'] as number
  return Object.keys(s).length ? s : undefined
}

function fieldsOf(features: Feature[]): Field[] {
  const seen = new Map<string, string>()
  for (let i = 0; i < features.length && i < 5000; i++) {
    for (const [k, v] of Object.entries(features[i].props)) {
      if (!seen.has(k) || (seen.get(k) === 'null' && v != null)) seen.set(k, v == null ? 'null' : Array.isArray(v) ? 'array' : typeof v)
    }
  }
  return [...seen].map(([name, type]) => ({ name, type }))
}

export function readGeoJson(text: string, tr: Tr): GisDoc {
  const o = parseJson(text, tr, 'geojson')
  const crs = geojsonCrs(o)
  const features: Feature[] = []
  let total = 0
  const add = (g: unknown, props: Record<string, unknown>, id?: unknown) => {
    total++
    if (features.length >= LIMITS.features) return
    const p = id != null && !('id' in props) ? { id, ...props } : props
    features.push({ geom: geojsonGeom(g), props: p, name: nameOf(p), style: styleOf(p) })
  }
  if (o.type === 'FeatureCollection') {
    if (!Array.isArray(o.features)) throw new GisError('geojson-format', tr('FeatureCollection에 features 배열이 없습니다.', 'The FeatureCollection has no "features" array.'))
    for (const f of o.features) if (isObj(f)) add(f.geometry, propsOf(f.properties), f.id)
  } else if (o.type === 'Feature') {
    add(o.geometry, propsOf(o.properties), o.id)
  } else if (typeof o.type === 'string' && /^(Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon|GeometryCollection)$/.test(o.type)) {
    add(o, {})
  } else {
    throw new GisError('geojson-format', tr('GeoJSON 객체가 아닙니다 ("type" 없음 또는 알 수 없음).', 'Not a GeoJSON object (missing or unknown "type").'))
  }
  const layer: Layer = {
    name: typeof o.name === 'string' ? o.name : 'GeoJSON',
    features,
    fields: fieldsOf(features),
    crs: crs === undefined ? { label: 'WGS 84 (RFC 7946)', wgs84: true, epsg: 4326 } : crs,
    visible: true,
    color: paletteColor(0),
    notes: [],
    kind: 'vector',
    total
  }
  layer.geomType = layerKind(features)
  if (total > features.length) layer.notes.push(tr(`지형지물 ${total.toLocaleString()}개 중 ${features.length.toLocaleString()}개만 표시`, `Showing ${features.length.toLocaleString()} of ${total.toLocaleString()} features`))
  const info: [string, string][] = [['GeoJSON', o.type as string]]
  if (crs === null) info.push([tr('좌표계', 'CRS'), tr('알 수 없는 crs 멤버', 'unrecognised crs member')])
  return { format: 'GeoJSON', layers: [layer], info, notes: [] }
}

// ---------------------------------------------------------------------------------------------
// TopoJSON

export function readTopoJson(text: string, tr: Tr): GisDoc {
  const o = parseJson(text, tr, 'topojson')
  if (o.type !== 'Topology' || !isObj(o.objects)) throw new GisError('topojson-format', tr('TopoJSON Topology 객체가 아닙니다.', 'Not a TopoJSON Topology object.'))
  const arcsIn = Array.isArray(o.arcs) ? o.arcs : []
  const tf = isObj(o.transform) ? o.transform : null
  const sc = tf && Array.isArray(tf.scale) ? [num(tf.scale[0]), num(tf.scale[1])] : null
  const tr0 = tf && Array.isArray(tf.translate) ? [num(tf.translate[0]), num(tf.translate[1])] : [0, 0]
  // Decode every arc once: delta-encoded and quantized when a transform is given.
  const arcs: number[][] = arcsIn.map((a) => {
    const out: number[] = []
    if (!Array.isArray(a)) return out
    let x = 0
    let y = 0
    for (const p of a) {
      if (!Array.isArray(p)) continue
      if (sc) {
        x += num(p[0])
        y += num(p[1])
        out.push(x * sc[0] + tr0[0], y * sc[1] + tr0[1])
      } else out.push(num(p[0]), num(p[1]))
    }
    return out
  })
  const point = (p: unknown, out: number[]) => {
    if (!Array.isArray(p)) return
    if (sc) out.push(num(p[0]) * sc[0] + tr0[0], num(p[1]) * sc[1] + tr0[1])
    else out.push(num(p[0]), num(p[1]))
  }
  /** Stitches arc indices (~i = reversed) into one coordinate list; shared end points appear once. */
  const stitch = (idx: unknown): number[] => {
    const out: number[] = []
    if (!Array.isArray(idx)) return out
    for (const raw of idx) {
      const i = num(raw)
      const rev = i < 0
      const a = arcs[rev ? ~i : i]
      if (!a) continue
      const n = a.length / 2
      for (let k = 0; k < n; k++) {
        const j = rev ? n - 1 - k : k
        if (k === 0 && out.length) continue
        out.push(a[j * 2], a[j * 2 + 1])
      }
    }
    return out
  }
  const geom = (g: Json, depth = 0): Geom | null => {
    const out = emptyGeom()
    const A = g.arcs as unknown[]
    switch (g.type) {
      case 'Point':
        point(g.coordinates, out.pts)
        break
      case 'MultiPoint':
        if (Array.isArray(g.coordinates)) for (const p of g.coordinates) point(p, out.pts)
        break
      case 'LineString': {
        const l = stitch(A)
        if (l.length >= 4) out.lines.push(l)
        break
      }
      case 'MultiLineString':
        if (Array.isArray(A)) for (const p of A) {
          const l = stitch(p)
          if (l.length >= 4) out.lines.push(l)
        }
        break
      case 'Polygon':
        if (Array.isArray(A)) {
          const r = A.map(stitch).filter((x) => x.length >= 6)
          if (r.length) out.polys.push(r)
        }
        break
      case 'MultiPolygon':
        if (Array.isArray(A)) for (const p of A) {
          if (!Array.isArray(p)) continue
          const r = p.map(stitch).filter((x) => x.length >= 6)
          if (r.length) out.polys.push(r)
        }
        break
      case 'GeometryCollection':
        if (depth < 16 && Array.isArray(g.geometries)) for (const s of g.geometries) if (isObj(s)) mergeGeom(out, geom(s, depth + 1))
        break
      default:
        return null
    }
    return out
  }
  const layers: Layer[] = []
  let k = 0
  for (const [name, obj] of Object.entries(o.objects)) {
    if (!isObj(obj)) continue
    const features: Feature[] = []
    const members = obj.type === 'GeometryCollection' && Array.isArray(obj.geometries) ? obj.geometries : [obj]
    for (const m of members) {
      if (!isObj(m) || features.length >= LIMITS.features) continue
      const props = { ...(m.id != null ? { id: m.id } : {}), ...propsOf(m.properties) }
      // A nested collection member is one feature.
      features.push({ geom: geom(m), props, name: nameOf(props) })
    }
    const layer: Layer = { name, features, fields: fieldsOf(features), crs: crsGuess(o), visible: true, color: paletteColor(k++), notes: [], kind: 'vector' }
    layer.geomType = layerKind(features)
    layers.push(layer)
  }
  if (!layers.length) throw new GisError('topojson-empty', tr('TopoJSON에 객체가 없습니다.', 'The TopoJSON has no objects.'))
  const info: [string, string][] = [
    ['TopoJSON', tr(`객체 ${layers.length}개 · 호(arc) ${arcs.length.toLocaleString()}개`, `${layers.length} objects · ${arcs.length.toLocaleString()} arcs`)],
    [tr('양자화', 'Quantization'), sc ? `scale ${sc.join(', ')} · translate ${tr0.join(', ')}` : tr('없음', 'none')]
  ]
  return { format: 'TopoJSON', layers, info, notes: [] }
}

/** TopoJSON has no CRS member in its spec; a 2008-style `crs` is honoured, otherwise WGS 84 is assumed by `project`. */
function crsGuess(o: Json): Crs | null {
  const c = geojsonCrs(o)
  return c ?? null
}
