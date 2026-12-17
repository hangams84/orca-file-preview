/** GPX 1.0 / 1.1: waypoints, routes and tracks (segments) as three layers; every track with elevations
 *  also gets an elevation profile (distance along the track on the horizontal axis). */
import { emptyGeom, GisError, LIMITS, paletteColor, type Feature, type GisDoc, type Layer, type Profile } from './model.ts'
import { attrOf, kid, kids, kidText, local, parseXmlDoc, type XElement } from './xmlutil.ts'

type Tr = (ko: string, en: string) => string

/** Great-circle distance in metres (WGS 84 mean radius). */
export function haversine(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const r = Math.PI / 180
  const dLat = (lat2 - lat1) * r
  const dLon = (lon2 - lon1) * r
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)))
}

interface Pt {
  lon: number
  lat: number
  ele?: number
  time?: string
}

function point(el: XElement): Pt | null {
  const lat = Number(attrOf(el, 'lat'))
  const lon = Number(attrOf(el, 'lon'))
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  const e = kidText(el, 'ele')
  const ele = e != null && e !== '' ? Number(e) : undefined
  return { lon, lat, ele: Number.isFinite(ele) ? ele : undefined, time: kidText(el, 'time') }
}

function common(el: XElement): Record<string, unknown> {
  const p: Record<string, unknown> = {}
  for (const k of ['name', 'cmt', 'desc', 'src', 'sym', 'type', 'number']) {
    const v = kidText(el, k)
    if (v) p[k] = v
  }
  return p
}

export function readGpx(src: string, tr: Tr): GisDoc {
  const root = parseXmlDoc(src, 'gpx-xml', tr)
  if (local(root) !== 'gpx') throw new GisError('gpx-format', tr(`GPX 문서가 아닙니다 (최상위 요소 <${root.name}>).`, `Not a GPX document (root element <${root.name}>).`))
  const version = attrOf(root, 'version') ?? ''
  const creator = attrOf(root, 'creator')
  const crs = { label: 'WGS 84 (GPX)', wgs84: true, epsg: 4326 }

  const wpts: Feature[] = []
  for (const w of kids(root, 'wpt')) {
    if (wpts.length >= LIMITS.features) break
    const p = point(w)
    if (!p) continue
    const props: Record<string, unknown> = { ...common(w), ...(p.ele != null ? { ele: p.ele } : {}), ...(p.time ? { time: p.time } : {}), lat: p.lat, lon: p.lon }
    const g = emptyGeom()
    g.pts.push(p.lon, p.lat)
    wpts.push({ geom: g, props, name: props.name as string | undefined, description: props.desc as string | undefined })
  }

  const lineFeature = (el: XElement, parts: Pt[][], kind: string, profiles: Profile[] | null): Feature => {
    const props = common(el)
    const g = emptyGeom()
    let dist = 0
    let up = 0
    let down = 0
    let n = 0
    let t0: string | undefined
    let t1: string | undefined
    const prof: Profile = { name: (props.name as string) ?? kind, points: [] }
    for (const seg of parts) {
      const flat: number[] = []
      for (let i = 0; i < seg.length; i++) {
        const p = seg[i]
        flat.push(p.lon, p.lat)
        if (i > 0) {
          dist += haversine(seg[i - 1].lon, seg[i - 1].lat, p.lon, p.lat)
          const a = seg[i - 1].ele
          if (a != null && p.ele != null) {
            if (p.ele > a) up += p.ele - a
            else down += a - p.ele
          }
        }
        if (p.ele != null && prof.points.length < 200_000) prof.points.push({ d: dist, ele: p.ele, time: p.time })
        if (p.time) {
          t0 ??= p.time
          t1 = p.time
        }
        n++
      }
      if (flat.length >= 4) g.lines.push(flat)
      else if (flat.length === 2) g.pts.push(...flat)
    }
    props[kind === 'route' ? 'points' : 'trackpoints'] = n
    props.length_km = Math.round(dist) / 1000
    if (prof.points.length) {
      props.ascent_m = Math.round(up)
      props.descent_m = Math.round(down)
    }
    if (t0) props.start = t0
    if (t1 && t1 !== t0) {
      props.end = t1
      const ms = Date.parse(t1) - Date.parse(t0!)
      if (ms > 0) props.duration = fmtDuration(ms)
    }
    if (profiles && prof.points.length >= 2) profiles.push(prof)
    return { geom: g, props, name: props.name as string | undefined, description: props.desc as string | undefined }
  }

  const profiles: Profile[] = []
  const rtes = kids(root, 'rte').map((r) => lineFeature(r, [kids(r, 'rtept').map(point).filter((p): p is Pt => !!p)], 'route', null))
  const trks = kids(root, 'trk').map((t) => lineFeature(t, kids(t, 'trkseg').map((s) => kids(s, 'trkpt').map(point).filter((p): p is Pt => !!p)), 'track', profiles))

  const layer = (name: string, features: Feature[], i: number, geomType: string, source: string): Layer => ({
    name,
    source,
    features,
    fields: [...new Set(features.flatMap((f) => Object.keys(f.props)))].map((n) => ({ name: n })),
    crs,
    visible: true,
    color: paletteColor(i),
    notes: [],
    kind: 'vector',
    geomType
  })
  const layers: Layer[] = []
  if (trks.length) layers.push(layer(tr('트랙', 'Tracks'), trks, 0, 'LineString', 'tracks'))
  if (rtes.length) layers.push(layer(tr('경로', 'Routes'), rtes, 1, 'LineString', 'routes'))
  if (wpts.length) layers.push(layer(tr('웨이포인트', 'Waypoints'), wpts, 2, 'Point', 'waypoints'))
  if (!layers.length) throw new GisError('gpx-empty', tr('GPX에 웨이포인트·경로·트랙이 없습니다.', 'The GPX has no waypoints, routes or tracks.'))
  const meta = kid(root, 'metadata')
  const title = kidText(meta, 'name') ?? kidText(root, 'name')
  const info: [string, string][] = [['GPX', version]]
  if (creator) info.push([tr('만든 프로그램', 'Creator'), creator])
  const desc = kidText(meta, 'desc') ?? kidText(root, 'desc')
  if (desc) info.push([tr('설명', 'Description'), desc])
  info.push([tr('구성', 'Contents'), tr(`트랙 ${trks.length} · 경로 ${rtes.length} · 웨이포인트 ${wpts.length}`, `${trks.length} tracks · ${rtes.length} routes · ${wpts.length} waypoints`)])
  return { format: 'GPX', title, layers, info, notes: [], profiles: profiles.length ? profiles : undefined }
}

export function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
