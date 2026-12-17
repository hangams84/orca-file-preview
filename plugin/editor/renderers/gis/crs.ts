/** Coordinate reference systems: CRS found in files (.prj WKT, GeoPackage srs, QGIS spatialrefsys, GeoJSON
 *  `crs`, bare EPSG codes) → proj4 (vendor/proj4.js, MIT) → WGS 84 longitude/latitude → Web Mercator for
 *  display. A small built-in table covers the EPSG codes that files often give without a definition
 *  (WGS 84, Web Mercator, the Korean systems, UTM). Without any known CRS the map draws file units. */
import type { Converter } from '../../../vendor/proj4.js'
import { boxIsEmpty, emptyBox, finishLayer, mapCoords, unionBox, type BBox, type Crs, type GisDoc, type Layer } from './model.ts'

const KOR_TM = (lon: number, y0: number, k = 1, x0 = 200000) => `+proj=tmerc +lat_0=38 +lon_0=${lon} +k=${k} +x_0=${x0} +y_0=${y0} +ellps=GRS80 +units=m +no_defs`
const BESSEL_KR = '+ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43'

const TABLE: Record<number, [string, string]> = {
  4326: ['WGS 84', '+proj=longlat +datum=WGS84 +no_defs'],
  4019: ['Unknown datum based upon the GRS 1980 ellipsoid', '+proj=longlat +ellps=GRS80 +no_defs'],
  4737: ['Korea 2000', '+proj=longlat +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +no_defs'],
  4269: ['NAD83', '+proj=longlat +datum=NAD83 +no_defs'],
  4258: ['ETRS89', '+proj=longlat +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +no_defs'],
  4162: ['Korean 1985', '+proj=longlat ' + BESSEL_KR],
  3857: ['WGS 84 / Pseudo-Mercator', '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +no_defs'],
  900913: ['Google Mercator', '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +no_defs'],
  3395: ['WGS 84 / World Mercator', '+proj=merc +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs'],
  5179: ['Korea 2000 / Unified CS', KOR_TM(127.5, 2000000, 0.9996, 1000000)],
  5180: ['Korea 2000 / West Belt', KOR_TM(125, 500000)],
  5181: ['Korea 2000 / Central Belt', KOR_TM(127, 500000)],
  5182: ['Korea 2000 / Central Belt Jeju', KOR_TM(127, 550000)],
  5183: ['Korea 2000 / East Belt', KOR_TM(129, 500000)],
  5184: ['Korea 2000 / East Sea Belt', KOR_TM(131, 500000)],
  5185: ['Korea 2000 / West Belt 2010', KOR_TM(125, 600000)],
  5186: ['Korea 2000 / Central Belt 2010', KOR_TM(127, 600000)],
  5187: ['Korea 2000 / East Belt 2010', KOR_TM(129, 600000)],
  5188: ['Korea 2000 / East Sea Belt 2010', KOR_TM(131, 600000)],
  5174: ['Korean 1985 / Modified Central Belt', `+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 ${BESSEL_KR}`],
  2097: ['Korean 1985 / Central Belt', `+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 ${BESSEL_KR}`],
  5178: ['Korean 1985 / Unified CS', `+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 ${BESSEL_KR}`]
}

/** proj4 definition and name for an EPSG code from the built-in table (with UTM zones 32601–32760). */
export function epsgDef(code: number): { name: string; def: string } | undefined {
  const t = TABLE[code]
  if (t) return { name: t[0], def: t[1] }
  if (code >= 32601 && code <= 32660) return { name: `WGS 84 / UTM zone ${code - 32600}N`, def: `+proj=utm +zone=${code - 32600} +datum=WGS84 +units=m +no_defs` }
  if (code >= 32701 && code <= 32760) return { name: `WGS 84 / UTM zone ${code - 32700}S`, def: `+proj=utm +zone=${code - 32700} +south +datum=WGS84 +units=m +no_defs` }
  return undefined
}

const GEOGRAPHIC_WGS = new Set([4326, 4019, 4737, 4258, 4269])

export function crsFromEpsg(code: number, fallbackDef?: string): Crs | null {
  if (!Number.isFinite(code) || code <= 0) return null
  const t = epsgDef(code)
  if (t) return { label: `EPSG:${code} · ${t.name}`, def: t.def, epsg: code, wgs84: GEOGRAPHIC_WGS.has(code) }
  if (fallbackDef && fallbackDef.trim() && !/^undefined$/i.test(fallbackDef.trim())) return crsFromWkt(fallbackDef, `EPSG:${code}`)
  return { label: `EPSG:${code}`, epsg: code }
}

/** The CRS named by a URN/code string: `EPSG:5186`, `urn:ogc:def:crs:EPSG::4326`, `urn:ogc:def:crs:OGC:1.3:CRS84`, `http://www.opengis.net/def/crs/EPSG/0/3857`. */
export function crsFromName(name: string): Crs | null {
  const s = name.trim()
  if (/CRS:?84$|CRS84$|^WGS ?84$/i.test(s)) return { label: 'WGS 84 (CRS84)', wgs84: true, def: TABLE[4326][1], epsg: 4326 }
  const m = /EPSG(?::|::|\/\d+\/|\/)(?:[\d.]*:)?(\d+)\s*$/i.exec(s) ?? /^(\d{4,6})$/.exec(s)
  if (m) return crsFromEpsg(Number(m[1]))
  if (/^\+proj=/.test(s)) return { label: s.length > 60 ? s.slice(0, 57) + '…' : s, def: s, wgs84: /\+proj=longlat/.test(s) && /WGS84|GRS80/.test(s) }
  if (/^\s*(PROJCS|GEOGCS|PROJCRS|GEOGCRS|GEODCRS|COMPD_CS|COMPOUNDCRS)\s*\[/i.test(s)) return crsFromWkt(s)
  return null
}

/** WKT (.prj, GeoPackage definition, QGIS wkt): the EPSG code of the whole CRS when given (table wins),
 *  else the WKT itself for proj4. ESRI .prj files have no codes; proj4 reads them. */
export function crsFromWkt(wkt: string, fallbackLabel?: string): Crs | null {
  const s = wkt.trim()
  if (!s) return null
  // The top-level authority of WKT1 is the last AUTHORITY before the final bracket; WKT2 uses ID["EPSG",n].
  const top = /(?:AUTHORITY\s*\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]|ID\s*\[\s*"EPSG"\s*,\s*(\d+)\s*\])\s*\]\s*$/i.exec(s)
  const code = top ? Number(top[1] ?? top[2]) : NaN
  const name = /^\s*\w+\s*\[\s*"([^"]*)"/.exec(s)?.[1]?.replace(/_/g, ' ')
  if (code && epsgDef(code)) return crsFromEpsg(code)
  const named = code ? undefined : crsFromPrjName(s)
  if (named) return { ...crsFromEpsg(named)!, label: `${name ?? 'WKT'} (EPSG:${named})` }
  const geographic = /^\s*(GEOGCS|GEOGCRS|GEODCRS)\b/i.test(s)
  const wgs = geographic && /WGS[ _]?1984|WGS[ _]?84|GRS[ _]?1980|GRS[ _]?80|Korea[ _]2000/i.test(s)
  const label = code ? `EPSG:${code}${name ? ' · ' + name : ''}` : name ?? fallbackLabel ?? 'WKT'
  return { label, def: s, epsg: code || undefined, wgs84: wgs || undefined }
}

/** Korean shapefiles and other files often name a known CRS without codes: recognise a few names. */
export function crsFromPrjName(wkt: string): number | undefined {
  const n = /^\s*PROJCS\s*\[\s*"([^"]+)"/i.exec(wkt)?.[1]?.toLowerCase().replace(/[\s_-]+/g, '_')
  if (!n) return undefined
  if (/korea_2000.*central_belt_2010/.test(n)) return 5186
  if (/korea_2000.*west_belt_2010/.test(n)) return 5185
  if (/korea_2000.*east_belt_2010/.test(n) && !/sea/.test(n)) return 5187
  if (/korea_2000.*unified/.test(n)) return 5179
  if (/web_mercator|pseudo_mercator/.test(n)) return 3857
  return undefined
}

// ---------------------------------------------------------------------------------------------
// Display projection

const R = 6378137
const MAX_LAT = 85.05112878

export function mercator(lon: number, lat: number): [number, number] {
  const la = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat))
  return [(R * lon * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360))]
}

export function inverseMercator(x: number, y: number): [number, number] {
  return [(x / R) * (180 / Math.PI), (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI)]
}

type Proj4 = (from: string, to: string) => Converter
let proj4Promise: Promise<Proj4> | null = null
export function loadProj4(): Promise<Proj4> {
  proj4Promise ??= import('../../../vendor/proj4.js').then((m) => m.default as unknown as Proj4)
  return proj4Promise
}

/** A function from the CRS to WGS 84 lon/lat, or null when proj4 cannot use the definition. */
export async function toLonLat(crs: Crs): Promise<((x: number, y: number) => [number, number] | null) | null> {
  if (crs.wgs84 || crs.epsg === 4326) return (x, y) => [x, y]
  if (crs.epsg === 3857 || crs.epsg === 900913) return (x, y) => inverseMercator(x, y)
  if (!crs.def) return null
  const proj4 = await loadProj4()
  let conv: Converter
  try {
    conv = proj4(crs.def, 'WGS84')
    const probe = conv.forward([0, 0])
    if (!Array.isArray(probe)) return null
  } catch {
    return null
  }
  return (x, y) => {
    try {
      const p = conv.forward([x, y])
      return Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [p[0], p[1]] : null
    } catch {
      return null
    }
  }
}

export interface Projection {
  /** `lonlat`: display units are Web Mercator metres; `native`: the files' own units. */
  mode: 'lonlat' | 'native'
  box: BBox
  notes: string[]
}

const looksLonLat = (b: BBox) => !boxIsEmpty(b) && b[0] >= -180.5 && b[2] <= 360.5 && b[1] >= -90.5 && b[3] <= 90.5

/** Puts every vector layer into display units, in place: Web Mercator when CRSs are known (layers without one
 *  whose numbers fit longitude/latitude are taken as WGS 84), else the native units of the files. */
export async function project(doc: GisDoc, tr: (ko: string, en: string) => string): Promise<Projection> {
  const notes: string[] = []
  const layers = doc.layers.filter((l) => l.kind === 'vector')
  const rawBox = new Map<Layer, BBox>()
  for (const l of layers) rawBox.set(l, finishLayer(l))
  const anyKnown = layers.some((l) => l.crs)
  const allLonLat = layers.every((o) => !o.crs && looksLonLat(rawBox.get(o)!))
  // Layers without a CRS: lon/lat-looking numbers are assumed WGS 84 when that lets them join a map.
  for (const l of layers) {
    if (l.crs || !looksLonLat(rawBox.get(l)!)) continue
    if (anyKnown || allLonLat) {
      l.crs = { label: tr('WGS 84 (추정)', 'WGS 84 (assumed)'), wgs84: true }
      l.notes.push(tr('좌표계 정보가 없어 경위도(WGS 84)로 간주했습니다.', 'No CRS given: coordinates taken as longitude/latitude (WGS 84).'))
    }
  }
  const mode: Projection['mode'] = layers.some((l) => l.crs) ? 'lonlat' : 'native'
  let box = emptyBox()
  for (const l of layers) {
    if (mode === 'native') {
      box = unionBox(box, rawBox.get(l)!)
      continue
    }
    const crs = l.crs
    const conv = crs ? await toLonLat(crs) : null
    if (!conv) {
      l.unplaced = true
      l.visible = false
      l.notes.push(
        crs
          ? tr(`좌표계(${crs.label})를 변환할 수 없어 지도에 그리지 않았습니다.`, `Its CRS (${crs.label}) cannot be converted, so it is not drawn.`)
          : tr('좌표계를 알 수 없어 다른 레이어와 겹쳐 그릴 수 없습니다.', 'Its CRS is unknown, so it cannot be placed with the other layers.')
      )
      notes.push(tr(`${l.name}: 좌표계를 알 수 없어 표시하지 않음`, `${l.name}: not drawn (unknown CRS)`))
      continue
    }
    const f = (x: number, y: number): [number, number] | null => {
      const p = conv(x, y)
      return p ? mercator(p[0], p[1]) : null
    }
    for (const feat of l.features) if (feat.geom) mapCoords(feat.geom, f)
    for (const o of l.overlays ?? []) {
      const a = f(o.x0, o.y0)
      const b = f(o.x1, o.y1)
      if (a && b) [o.x0, o.y0, o.x1, o.y1] = [a[0], a[1], b[0], b[1]]
    }
    box = unionBox(box, finishLayer(l))
  }
  if (mode === 'native' && layers.length) {
    notes.push(tr('좌표계를 알 수 없어 파일 좌표 그대로 그렸습니다.', 'CRS unknown: drawn in the file’s own units.'))
  }
  return { mode, box, notes }
}
