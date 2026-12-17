/** GeoPackage (.gpkg, SQLite): feature tables with their attributes, attribute-only tables, tile tables
 *  (one modest zoom level drawn as pictures), spatial reference systems. SQLite runs in a module worker
 *  (gpkg-worker.js, sql.js); this module turns its answer into map layers. */
import { crsFromEpsg, crsFromWkt } from './crs.ts'
import { GisError, layerKind, LIMITS, nameOf, paletteColor, type Crs, type Feature, type GisDoc, type Layer, type Overlay } from './model.ts'
import { readGpkgGeometry } from './wkb.ts'

type Tr = (ko: string, en: string) => string

export interface GpkgSrs {
  srs_name: string
  srs_id: number
  organization: string
  organization_coordsys_id: number
  definition: string
  definition_12_063?: string
}

export interface GpkgLayerData {
  table: string
  dataType?: string
  identifier?: string
  description?: string
  lastChange?: string
  srsId?: number
  geomColumn?: string | null
  geomType?: string | null
  z?: number
  m?: number
  columns?: { name: string; type: string }[]
  rows?: unknown[][]
  geoms?: (Uint8Array | null)[]
  total?: number
  error?: string
}

export interface GpkgTiles {
  table: string
  identifier?: string
  srsId?: number
  set?: { minX: number; minY: number; maxX: number; maxY: number; srsId: number }
  matrices: { zoom_level: number; matrix_width: number; matrix_height: number; tile_width: number; tile_height: number }[]
  levels?: { z: number; n: number }[]
  tiles: { col: number; row: number; data: Uint8Array }[]
  zoom: number | null
  count: number
  error?: string
}

export interface GpkgResult {
  applicationId: number | null
  userVersion: number | null
  tables: string[]
  contents: Record<string, unknown>[]
  srs: GpkgSrs[]
  layers: GpkgLayerData[]
  tiles: GpkgTiles[]
  isGpkg: boolean
}

/** Runs the worker on the bytes (copied: the preview never hands its own buffer away). */
export function queryGpkg(bytes: Uint8Array, signal: AbortSignal, only?: string): Promise<GpkgResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./gpkg-worker.js', import.meta.url), { type: 'module' })
    } catch (e) {
      reject(e)
      return
    }
    const done = () => {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      done()
      reject(new DOMException('aborted', 'AbortError'))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = (e: MessageEvent) => {
      done()
      if (e.data?.error) reject(new Error(e.data.error))
      else resolve(e.data.result as GpkgResult)
    }
    worker.onerror = (e) => {
      done()
      reject(new Error(e.message || 'GeoPackage worker failed'))
    }
    const copy = bytes.slice().buffer
    worker.postMessage({ bytes: copy, wasm: new URL('../../../vendor/sqljs.wasm', import.meta.url).href, maxRows: LIMITS.features, only }, [copy])
  })
}

export function srsCrs(srs: GpkgSrs[], id: number | undefined, tr: Tr): Crs | null {
  if (id == null) return null
  const s = srs.find((r) => r.srs_id === id)
  if (s && String(s.organization).toUpperCase() === 'EPSG' && s.organization_coordsys_id > 0) {
    const def = s.definition && s.definition !== 'undefined' ? s.definition : s.definition_12_063
    return crsFromEpsg(s.organization_coordsys_id, def)
  }
  if (s && s.definition && s.definition !== 'undefined') return crsFromWkt(s.definition, s.srs_name)
  if (id === 0) return { label: tr('정의되지 않은 지리 좌표계 (경위도)', 'Undefined geographic (lon/lat)'), wgs84: true }
  if (id === 4326 || id === 3857) return crsFromEpsg(id)
  return null
}

const mimeOfTile = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x52 && b[1] === 0x49 ? 'image/webp' : 'image/png')

export function gpkgDoc(r: GpkgResult, tr: Tr): GisDoc {
  if (!r.isGpkg) {
    throw new GisError(
      'gpkg-not-geopackage',
      tr(`SQLite 데이터베이스이지만 GeoPackage가 아닙니다 (gpkg_contents 없음). 테이블: ${r.tables.slice(0, 12).join(', ') || '없음'}`, `A SQLite database, but not a GeoPackage (no gpkg_contents). Tables: ${r.tables.slice(0, 12).join(', ') || 'none'}`)
    )
  }
  const layers: Layer[] = []
  const notes: string[] = []
  let k = 0
  for (const d of r.layers) {
    if (d.error) {
      layers.push({ name: d.table, features: [], fields: [], crs: null, visible: false, color: paletteColor(k++), notes: [], kind: 'missing', reason: d.error })
      continue
    }
    const cols = d.columns ?? []
    const features: Feature[] = []
    let bad = 0
    let hasZ = false
    const rows = d.rows ?? []
    for (let i = 0; i < rows.length; i++) {
      const props: Record<string, unknown> = {}
      cols.forEach((c, j) => {
        const v = rows[i][j]
        props[c.name] = v instanceof Uint8Array ? `(BLOB ${v.byteLength} B)` : v
      })
      let geom = null
      const blob = d.geoms?.[i]
      if (blob) {
        try {
          const g = readGpkgGeometry(blob)
          geom = g.geom
          if (g.hasZ) hasZ = true
        } catch {
          bad++
        }
      }
      features.push({ geom, props, name: nameOf(props) })
    }
    const isFeatures = d.dataType === 'features' && !!d.geomColumn
    const layer: Layer = {
      name: d.identifier || d.table,
      features,
      fields: cols.map((c) => ({ name: c.name, type: c.type })),
      crs: srsCrs(r.srs, d.srsId, tr),
      visible: true,
      color: paletteColor(k++),
      notes: [],
      kind: isFeatures ? 'vector' : 'table',
      source: d.table,
      total: d.total
    }
    layer.geomType = d.geomType ? prettyType(d.geomType) + (hasZ || d.z === 1 ? ' Z' : '') + (d.m === 1 ? ' M' : '') : layerKind(features)
    if (bad) layer.notes.push(tr(`읽을 수 없는 도형 ${bad}개`, `${bad} unreadable geometries`))
    if (d.total != null && d.total > features.length) layer.notes.push(tr(`행 ${d.total.toLocaleString()}개 중 ${features.length.toLocaleString()}개만 읽음`, `Read ${features.length.toLocaleString()} of ${d.total.toLocaleString()} rows`))
    if (d.description) layer.notes.push(d.description)
    layers.push(layer)
  }
  for (const t of r.tiles) {
    const overlays: Overlay[] = []
    const m = t.matrices.find((x) => x.zoom_level === t.zoom)
    if (t.set && m && m.matrix_width > 0 && m.matrix_height > 0) {
      const w = (t.set.maxX - t.set.minX) / m.matrix_width
      const h = (t.set.maxY - t.set.minY) / m.matrix_height
      for (const tile of t.tiles) {
        overlays.push({ x0: t.set.minX + tile.col * w, y1: t.set.maxY - tile.row * h, x1: t.set.minX + (tile.col + 1) * w, y0: t.set.maxY - (tile.row + 1) * h, bytes: tile.data, mime: mimeOfTile(tile.data) })
      }
    }
    const levels = (t.levels ?? []).map((l) => `z${l.z}: ${l.n}`).join(', ')
    const layer: Layer = {
      name: t.identifier || t.table,
      features: [],
      fields: [],
      crs: srsCrs(r.srs, t.set?.srsId ?? t.srsId, tr),
      visible: true,
      color: paletteColor(k++),
      notes: [tr(`타일 ${t.count}개 (${levels || '—'})`, `${t.count} tiles (${levels || '—'})`)],
      kind: overlays.length ? 'vector' : 'missing',
      source: t.table,
      geomType: tr('타일', 'Tiles'),
      overlays
    }
    if (overlays.length) layer.notes.push(tr(`확대 수준 ${t.zoom}의 타일 ${overlays.length}개를 표시`, `Showing ${overlays.length} tiles of zoom level ${t.zoom}`))
    else layer.reason = t.error ?? tr('타일이 너무 많거나 타일 행렬 정보가 없어 목록만 표시', 'Listed only: too many tiles or no tile matrix')
    layers.push(layer)
  }
  if (!layers.length) throw new GisError('gpkg-empty', tr('GeoPackage에 피처·타일 테이블이 없습니다.', 'The GeoPackage has no feature or tile tables.'))
  const info: [string, string][] = []
  const app = r.applicationId ?? 0
  const appStr = app ? String.fromCharCode((app >>> 24) & 255, (app >>> 16) & 255, (app >>> 8) & 255, app & 255) : ''
  const uv = r.userVersion ?? 0
  info.push(['GeoPackage', `${appStr || '—'}${uv ? ` ${Math.floor(uv / 10000)}.${Math.floor(uv / 100) % 100}.${uv % 100}` : ''}`])
  info.push([tr('테이블', 'Tables'), tr(`피처 ${r.layers.filter((l) => l.dataType === 'features').length} · 속성 ${r.layers.filter((l) => l.dataType === 'attributes').length} · 타일 ${r.tiles.length}`, `${r.layers.filter((l) => l.dataType === 'features').length} features · ${r.layers.filter((l) => l.dataType === 'attributes').length} attributes · ${r.tiles.length} tiles`)])
  for (const s of r.srs) if (s.srs_id > 0) info.push([`SRS ${s.srs_id}`, `${s.srs_name} (${s.organization}:${s.organization_coordsys_id})`])
  const other = r.tables.filter((t) => !/^(gpkg_|rtree_|sqlite_|gpkgext_)/.test(t) && !r.layers.some((l) => l.table === t) && !r.tiles.some((x) => x.table === t))
  if (other.length) info.push([tr('기타 테이블', 'Other tables'), other.slice(0, 20).join(', ') + (other.length > 20 ? ' …' : '')])
  return { format: 'GeoPackage', layers, info, notes }
}

function prettyType(t: string): string {
  const u = t.toUpperCase()
  const map: Record<string, string> = {
    GEOMETRY: 'Geometry', POINT: 'Point', LINESTRING: 'LineString', POLYGON: 'Polygon', MULTIPOINT: 'MultiPoint', MULTILINESTRING: 'MultiLineString',
    MULTIPOLYGON: 'MultiPolygon', GEOMETRYCOLLECTION: 'GeometryCollection', CIRCULARSTRING: 'CircularString', COMPOUNDCURVE: 'CompoundCurve', CURVEPOLYGON: 'CurvePolygon'
  }
  return map[u] ?? t
}
