/** Well-known binary geometry (OGC/ISO WKB with Z, M, ZM codes 1000/2000/3000, and EWKB flag bits) and
 *  the GeoPackage binary header (magic "GP", version, flags, srs_id, envelope) in front of it. */
import { emptyGeom, mergeGeom, type Geom } from './model.ts'

export interface GpkgGeometry {
  geom: Geom | null
  srsId: number
  empty: boolean
  /** WKB type name of the top-level geometry. */
  type: string
  hasZ: boolean
  hasM: boolean
}

const NAMES = ['Geometry', 'Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection', 'CircularString', 'CompoundCurve', 'CurvePolygon', 'MultiCurve', 'MultiSurface', 'Curve', 'Surface', 'PolyhedralSurface', 'TIN', 'Triangle']

export class WkbError extends Error {}

/** Reads one WKB geometry at `o`; returns the geometry and the offset after it. Curves are linearised by their control points. */
export function readWkb(v: DataView, o: number, depth = 0): { geom: Geom; next: number; type: string; hasZ: boolean; hasM: boolean } {
  if (depth > 32) throw new WkbError('nesting too deep')
  if (o + 5 > v.byteLength) throw new WkbError('truncated geometry')
  const le = v.getUint8(o) === 1
  let code = v.getUint32(o + 1, le)
  o += 5
  let hasZ = false
  let hasM = false
  // EWKB flags (PostGIS, some writers)
  if (code & 0x80000000) hasZ = true
  if (code & 0x40000000) hasM = true
  if (code & 0x20000000) o += 4 // embedded SRID
  code &= 0x0fffffff
  const iso = Math.floor(code / 1000)
  const base = code % 1000
  if (iso === 1 || iso === 3) hasZ = true
  if (iso === 2 || iso === 3) hasM = true
  const dims = 2 + (hasZ ? 1 : 0) + (hasM ? 1 : 0)
  const stride = dims * 8
  const g = emptyGeom()
  const u32 = () => {
    if (o + 4 > v.byteLength) throw new WkbError('truncated geometry')
    const n = v.getUint32(o, le)
    o += 4
    return n
  }
  const seq = (): number[] => {
    const n = u32()
    if (n > (v.byteLength - o) / stride) throw new WkbError('point count beyond the data')
    const out: number[] = []
    for (let i = 0; i < n; i++) {
      const x = v.getFloat64(o, le)
      const y = v.getFloat64(o + 8, le)
      o += stride
      if (!Number.isNaN(x) && !Number.isNaN(y)) out.push(x, y)
    }
    return out
  }
  const type = NAMES[base] ?? `WKB ${code}`
  switch (base) {
    case 1: {
      if (o + stride > v.byteLength) throw new WkbError('truncated point')
      const x = v.getFloat64(o, le)
      const y = v.getFloat64(o + 8, le)
      o += stride
      // empty point: NaN coordinates
      if (!Number.isNaN(x) && !Number.isNaN(y)) g.pts.push(x, y)
      break
    }
    case 2:
    case 8: {
      const l = seq()
      if (l.length >= 4) g.lines.push(l)
      break
    }
    case 3:
    case 17: {
      const n = u32()
      if (n > (v.byteLength - o) / 4) throw new WkbError('ring count beyond the data')
      const rings: number[][] = []
      for (let i = 0; i < n; i++) {
        const r = seq()
        if (r.length >= 6) rings.push(r)
      }
      if (rings.length) g.polys.push(rings)
      break
    }
    case 4:
    case 5:
    case 6:
    case 7:
    case 9:
    case 10:
    case 11:
    case 12:
    case 15:
    case 16: {
      const n = u32()
      if (n > (v.byteLength - o) / 5) throw new WkbError('part count beyond the data')
      const curvePoly = base === 10
      for (let i = 0; i < n; i++) {
        const r = readWkb(v, o, depth + 1)
        o = r.next
        if (curvePoly) {
          // rings of a curve polygon arrive as line strings: make them one polygon
          const rings = r.geom.lines.filter((l) => l.length >= 6)
          if (rings.length) {
            if (!g.polys.length) g.polys.push([])
            g.polys[0].push(...rings)
          }
        } else if (base === 9) {
          // compound curve: join the pieces
          const l = r.geom.lines.flat()
          if (l.length >= 4) {
            if (!g.lines.length) g.lines.push([])
            g.lines[0].push(...l)
          }
        } else mergeGeom(g, r.geom)
      }
      break
    }
    default:
      throw new WkbError(`unsupported geometry type ${code}`)
  }
  return { geom: g, next: o, type, hasZ, hasM }
}

const ENVELOPE_DOUBLES = [0, 4, 6, 6, 8]

/** A GeoPackage geometry blob. Throws WkbError when it is not one. */
export function readGpkgGeometry(b: Uint8Array): GpkgGeometry {
  if (b.byteLength < 8 || b[0] !== 0x47 || b[1] !== 0x50) {
    // Some writers store plain WKB (spatialite-style blobs are not supported)
    if (b.byteLength >= 5 && (b[0] === 0 || b[0] === 1)) {
      const r = readWkb(new DataView(b.buffer, b.byteOffset, b.byteLength), 0)
      return { geom: r.geom, srsId: -1, empty: false, type: r.type, hasZ: r.hasZ, hasM: r.hasM }
    }
    throw new WkbError('not a GeoPackage geometry (no "GP" magic)')
  }
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const flags = b[3]
  const le = (flags & 1) === 1
  const env = (flags >> 1) & 7
  if (env > 4) throw new WkbError(`bad envelope indicator ${env}`)
  const empty = (flags & 0x10) !== 0
  const srsId = v.getInt32(4, le)
  const at = 8 + ENVELOPE_DOUBLES[env] * 8
  if (at > b.byteLength) throw new WkbError('truncated header')
  if (at === b.byteLength) return { geom: null, srsId, empty: true, type: 'Geometry', hasZ: false, hasM: false }
  const r = readWkb(v, at)
  return { geom: empty ? null : r.geom, srsId, empty, type: r.type, hasZ: r.hasZ, hasM: r.hasM }
}
