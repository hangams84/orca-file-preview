import { assert, test } from 'orca/testing'
import { textType } from '../../app.ts'
import { crsFromName, crsFromWkt, epsgDef, inverseMercator, mercator, project, toLonLat } from './crs.ts'
import { readGeoJson, readTopoJson } from './geojson.ts'
import { gpkgDoc, type GpkgResult } from './gpkg.ts'
import { haversine, readGpx } from './gpx.ts'
import { kmlColor, readKml } from './kml.ts'
import { GisError, htmlToText, type GisDoc } from './model.ts'
import { hitTest } from './paint.ts'
import { applyRenderer, qColor, readQgs, splitSource } from './qgis.ts'
import { cpgEncoding, readDbf, readShapefile, readShp } from './shapefile.ts'
import { readGpkgGeometry, readWkb } from './wkb.ts'

const tr = (_ko: string, en: string) => en
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps
const enc = (s: string) => new TextEncoder().encode(s)

// ---- CRS --------------------------------------------------------------------------------------

test('built-in EPSG table: Korean belts, Web Mercator and UTM zones', () => {
  assert.match(epsgDef(5186)!.def, /lon_0=127 .*y_0=600000/)
  assert.match(epsgDef(5179)!.def, /lon_0=127\.5 .*k=0\.9996/)
  assert.match(epsgDef(32652)!.def, /\+zone=52 /)
  assert.match(epsgDef(32733)!.def, /\+zone=33 \+south/)
  assert.equal(epsgDef(12345), undefined)
})

test('CRS names: URNs, CRS84, bare codes', () => {
  assert.equal(crsFromName('urn:ogc:def:crs:EPSG::5186')!.epsg, 5186)
  assert.equal(crsFromName('EPSG:3857')!.epsg, 3857)
  assert.equal(crsFromName('http://www.opengis.net/def/crs/EPSG/0/4326')!.epsg, 4326)
  assert.ok(crsFromName('urn:ogc:def:crs:OGC:1.3:CRS84')!.wgs84)
})

test('WKT: the top-level EPSG authority wins; ESRI Korean names map to their codes', () => {
  const ogc = 'PROJCS["Korea 2000 / Central Belt 2010",GEOGCS["Korea 2000",AUTHORITY["EPSG","4737"]],PROJECTION["Transverse_Mercator"],AUTHORITY["EPSG","5186"]]'
  assert.equal(crsFromWkt(ogc)!.epsg, 5186)
  const esri = 'PROJCS["Korea_2000_Korea_Central_Belt_2010",GEOGCS["GCS_Korea_2000"],PROJECTION["Transverse_Mercator"]]'
  assert.equal(crsFromWkt(esri)!.epsg, 5186)
  const geo = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]]]'
  assert.ok(crsFromWkt(geo)!.wgs84)
})

test('proj4: EPSG:5186 false origin and a round trip through Web Mercator', async () => {
  const f = (await toLonLat(crsFromName('EPSG:5186')!))!
  const p = f(200000, 600000)!
  assert.ok(near(p[0], 127, 1e-9) && near(p[1], 38, 1e-9), String(p))
  const q = f(200000, 489000)!
  assert.ok(near(q[0], 127, 1e-6) && near(q[1], 36.99988, 1e-4), String(q))
  const [x, y] = mercator(127.5, 37.25)
  const [lo, la] = inverseMercator(x, y)
  assert.ok(near(lo, 127.5) && near(la, 37.25))
  // an ESRI .prj (no codes) goes through proj4's WKT reader
  const esri = crsFromWkt('PROJCS["Custom_TM",GEOGCS["GCS_GRS_1980",DATUM["D_GRS_1980",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",127.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]')!
  const g = (await toLonLat(esri))!
  const r = g(200000, 600000)!
  assert.ok(near(r[0], 127, 1e-6) && near(r[1], 38, 1e-6), String(r))
})

test('project: EPSG:5186 data lands next to lon/lat data; unknown CRS in a projected map is not placed', async () => {
  const doc = readGeoJson(JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [127, 37] } }] }), tr)
  const tm = readGeoJson(
    JSON.stringify({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::5186' } }, features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [200000, 489000] } }] }),
    tr
  ).layers[0]
  const lost = { ...readGeoJson('{"type":"Point","coordinates":[500000,4000000]}', tr).layers[0], crs: null }
  const all: GisDoc = { ...doc, layers: [doc.layers[0], tm, lost] }
  const p = await project(all, tr)
  assert.equal(p.mode, 'lonlat')
  const a = all.layers[0].features[0].geom!.pts
  const b = all.layers[1].features[0].geom!.pts
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 20, `${a} vs ${b}`)
  assert.ok(all.layers[2].unplaced && !all.layers[2].visible)
})

test('project: without any CRS, projected numbers stay in native units', async () => {
  const d = readTopoJson(JSON.stringify({ type: 'Topology', objects: { a: { type: 'Point', coordinates: [1000, 2000] } }, arcs: [] }), tr)
  const p = await project(d, tr)
  assert.equal(p.mode, 'native')
  assert.deepEqual(d.layers[0].features[0].geom!.pts, [1000, 2000])
})

// ---- GeoJSON / TopoJSON -------------------------------------------------------------------------

test('GeoJSON: all geometry types, holes, collections, ids and simplestyle', () => {
  const d = readGeoJson(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', id: 7, properties: { name: '샘플', stroke: '#ff0000' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 4], [0, 0]], [[1, 1], [2, 1], [2, 2], [1, 1]]] } },
        { type: 'Feature', properties: null, geometry: { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]], [[2, 2], [3, 3]]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [1, 2] }, { type: 'LineString', coordinates: [[0, 0], [1, 0]] }] } },
        { type: 'Feature', properties: {}, geometry: null }
      ]
    }),
    tr
  )
  const f = d.layers[0].features
  assert.equal(f.length, 4)
  assert.equal(f[0].geom!.polys[0].length, 2)
  assert.equal(f[0].name, '샘플')
  assert.equal(f[0].props.id, 7)
  assert.equal(f[0].style?.stroke, '#ff0000')
  assert.equal(f[1].geom!.lines.length, 2)
  assert.deepEqual(f[2].geom!.pts, [1, 2])
  assert.equal(f[3].geom, null)
  assert.equal(d.layers[0].geomType, 'Mixed')
})

test('GeoJSON: syntax errors and non-GeoJSON objects are GisErrors', () => {
  assert.throws(() => readGeoJson('{"type":"FeatureCollection","features":[', tr), (e) => e instanceof GisError && e.code === 'geojson-json')
  assert.throws(() => readGeoJson('{"hello":1}', tr), (e) => e instanceof GisError && e.code === 'geojson-format')
})

test('TopoJSON: quantized delta arcs, shared reversed arcs, points', () => {
  const t = {
    type: 'Topology',
    transform: { scale: [0.5, 0.5], translate: [100, 10] },
    objects: {
      polys: {
        type: 'GeometryCollection',
        geometries: [
          { type: 'Polygon', arcs: [[0, 1]], properties: { name: 'W' } },
          { type: 'Polygon', arcs: [[2, ~0]], properties: { name: 'E' } }
        ]
      },
      pt: { type: 'Point', coordinates: [4, 4] }
    },
    // arc 0: (2,0)→(2,4) shared; arc 1: (2,4)→(0,4)→(0,0)→(2,0); arc 2: (2,0)→(4,0)→(4,4)→(2,4)
    arcs: [
      [[2, 0], [0, 4]],
      [[2, 4], [-2, 0], [0, -4], [2, 0]],
      [[2, 0], [2, 0], [0, 4], [-2, 0]]
    ]
  }
  const d = readTopoJson(JSON.stringify(t), tr)
  assert.equal(d.layers.length, 2)
  const w = d.layers[0].features[0].geom!.polys[0][0]
  assert.deepEqual(w, [101, 10, 101, 12, 100, 12, 100, 10, 101, 10])
  const e = d.layers[0].features[1].geom!.polys[0][0]
  assert.deepEqual(e, [101, 10, 102, 10, 102, 12, 101, 12, 101, 10])
  assert.deepEqual(d.layers[1].features[0].geom!.pts, [102, 12])
})

// ---- KML / GPX ----------------------------------------------------------------------------------

const KML = `<?xml version="1.0"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Doc</name>
<Style id="s"><LineStyle><color>ff0000ff</color><width>3</width></LineStyle><PolyStyle><color>7f00ff00</color></PolyStyle></Style>
<StyleMap id="m"><Pair><key>normal</key><styleUrl>#s</styleUrl></Pair></StyleMap>
<Folder><name>A</name>
 <Placemark><name>P1</name><description><![CDATA[<b>Bold</b><script>alert(1)</script> &amp; more]]></description><styleUrl>#m</styleUrl>
  <ExtendedData><Data name="k"><value>v</value></Data></ExtendedData><Point><coordinates>127,37,0</coordinates></Point></Placemark>
 <Folder><name>Hidden</name><visibility>0</visibility><Placemark><name>H</name><Point><coordinates>1,2</coordinates></Point></Placemark></Folder>
</Folder>
<Placemark><name>Poly</name><styleUrl>#s</styleUrl><MultiGeometry><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs>
<innerBoundaryIs><LinearRing><coordinates>0.1,0.1 0.2,0.1 0.2,0.2 0.1,0.1</coordinates></LinearRing></innerBoundaryIs></Polygon><LineString><coordinates>0,0 2,2</coordinates></LineString></MultiGeometry></Placemark>
</Document></kml>`

test('KML: folders as layers, styles through style maps, attributes, sanitised descriptions', async () => {
  const d = await readKml(KML, tr)
  assert.deepEqual(d.layers.map((l) => l.name), ['Doc', 'A', 'Hidden'])
  const poly = d.layers[0].features[0]
  assert.equal(poly.geom!.polys[0].length, 2)
  assert.equal(poly.geom!.lines.length, 1)
  assert.equal(poly.style?.stroke, 'rgba(255,0,0,1)')
  assert.equal(poly.style?.fill, 'rgba(0,255,0,0.498)')
  const p1 = d.layers[1].features[0]
  assert.equal(p1.props.k, 'v')
  assert.equal(p1.style?.stroke, 'rgba(255,0,0,1)')
  assert.equal(p1.description, 'Bold & more')
  assert.equal(d.layers[2].visible, false)
  assert.deepEqual(d.layers[2].group, ['Doc', 'A'])
  assert.equal(kmlColor('80ff0000'), 'rgba(0,0,255,0.502)')
})

test('KML: XML errors and empty documents fail with codes', async () => {
  await assert.rejects(readKml('<kml><Document><Placemark></Document></kml>', tr), (e) => e instanceof GisError && e.code === 'kml-xml')
  await assert.rejects(readKml('<kml><Document/></kml>', tr), (e) => e instanceof GisError && e.code === 'kml-empty')
})

test('HTML descriptions become plain text', () => {
  assert.equal(htmlToText('<p>a<br>b</p><style>x{}</style><img src=x onerror=alert(1)>&lt;tag&gt; &#x41;'), 'a\nb\n<tag> A')
})

test('GPX: waypoints, routes, tracks with segments, statistics and an elevation profile', () => {
  const pts = [0, 1, 2, 3].map((i) => `<trkpt lat="37" lon="${127 + i * 0.001}"><ele>${100 + i * 10}</ele><time>2026-05-10T06:00:${String(i * 10).padStart(2, '0')}Z</time></trkpt>`)
  const d = readGpx(
    `<gpx version="1.1" creator="t"><metadata><name>N</name></metadata><wpt lat="37" lon="127"><name>W</name><ele>5</ele></wpt>
     <rte><name>R</name><rtept lat="37" lon="127"/><rtept lat="37.01" lon="127"/></rte>
     <trk><name>T</name><trkseg>${pts.slice(0, 2).join('')}</trkseg><trkseg>${pts.slice(2).join('')}</trkseg></trk></gpx>`,
    tr
  )
  assert.equal(d.title, 'N')
  assert.deepEqual(d.layers.map((l) => l.source), ['tracks', 'routes', 'waypoints'])
  const t = d.layers[0].features[0]
  assert.equal(t.geom!.lines.length, 2)
  assert.equal(t.props.ascent_m, 20) // the gap between segments does not count
  assert.equal(t.props.duration, '0:00:30')
  assert.equal(d.profiles![0].points.length, 4)
  assert.ok(near(d.profiles![0].points[1].d, haversine(127, 37, 127.001, 37), 1e-6))
  assert.ok(near(haversine(127, 37, 127, 38), 111195, 50))
  assert.throws(() => readGpx('<gpx version="1.1"></gpx>', tr), (e) => e instanceof GisError && e.code === 'gpx-empty')
})

// ---- Shapefile / dBase ------------------------------------------------------------------------------

function shpPolygonWithHole(): Uint8Array {
  // one PolygonZ record: outer square + hole, with Z
  const pts = [[0, 0], [0, 10], [10, 10], [10, 0], [0, 0], [2, 2], [4, 2], [4, 4], [2, 4], [2, 2]]
  const content = 4 + 32 + 8 + 2 * 4 + pts.length * 16 + 16 + pts.length * 8 + 16 + pts.length * 8
  const b = new Uint8Array(100 + 8 + content)
  const v = new DataView(b.buffer)
  v.setInt32(0, 9994)
  v.setInt32(24, b.length / 2)
  v.setInt32(28, 1000, true)
  v.setInt32(32, 15, true)
  ;[0, 0, 10, 10].forEach((x, i) => v.setFloat64(36 + i * 8, x, true))
  v.setInt32(100, 1)
  v.setInt32(104, content / 2)
  let o = 108
  v.setInt32(o, 15, true)
  ;[0, 0, 10, 10].forEach((x, i) => v.setFloat64(o + 4 + i * 8, x, true))
  v.setInt32(o + 36, 2, true)
  v.setInt32(o + 40, pts.length, true)
  v.setInt32(o + 44, 0, true)
  v.setInt32(o + 48, 5, true)
  o += 52
  for (const [x, y] of pts) {
    v.setFloat64(o, x, true)
    v.setFloat64(o + 8, y, true)
    o += 16
  }
  return b
}

function dbf(fields: [string, string, number, number][], rows: (Uint8Array | string)[][], ldid = 0): Uint8Array {
  const recLen = 1 + fields.reduce((a, f) => a + f[2], 0)
  const headLen = 32 + 32 * fields.length + 1
  const b = new Uint8Array(headLen + recLen * rows.length + 1)
  const v = new DataView(b.buffer)
  b[0] = 3
  v.setUint32(4, rows.length, true)
  v.setUint16(8, headLen, true)
  v.setUint16(10, recLen, true)
  b[29] = ldid
  fields.forEach(([name, type, len, dec], i) => {
    const p = 32 + i * 32
    b.set(enc(name), p)
    b[p + 11] = type.charCodeAt(0)
    b[p + 16] = len
    b[p + 17] = dec
  })
  b[headLen - 1] = 0x0d
  rows.forEach((r, k) => {
    let o = headLen + k * recLen
    b[o++] = 0x20
    r.forEach((cell, j) => {
      const bytes = typeof cell === 'string' ? enc(cell) : cell
      const len = fields[j][2]
      b.fill(0x20, o, o + len)
      b.set(bytes.subarray(0, len), fields[j][1] === 'N' ? o + len - Math.min(len, bytes.length) : o)
      o += len
    })
  })
  b[b.length - 1] = 0x1a
  return b
}

// "공원" and "주거" in CP949
const GONGWON = new Uint8Array([0xb0, 0xf8, 0xbf, 0xf8])
const JUGEO = new Uint8Array([0xc1, 0xd6, 0xb0, 0xc5])

test('Shapefile: PolygonZ with a hole, header extents, Z range', () => {
  const r = readShp(shpPolygonWithHole(), null, tr)
  assert.equal(r.header.type, 15)
  assert.equal(r.total, 1)
  const g = r.geoms[0]!
  assert.equal(g.polys.length, 1)
  assert.equal(g.polys[0].length, 2)
  assert.deepEqual(r.header.box, [0, 0, 10, 10])
})

test('dBase: CP949 from the language driver id, the .cpg, or a guess; numbers, dates, logicals', () => {
  const fields: [string, string, number, number][] = [['CLASS', 'C', 10, 0], ['N', 'N', 6, 2], ['D', 'D', 8, 0], ['L', 'L', 1, 0]]
  const rows = [[GONGWON, '12.50', '20240115', 'T'], [JUGEO, '', '', 'F']]
  const byLdid = readDbf(dbf(fields, rows, 0x79), tr)
  assert.equal(byLdid.encoding, 'euc-kr')
  assert.equal(byLdid.encodingFrom, 'ldid')
  assert.deepEqual(byLdid.rows[0], { CLASS: '공원', N: 12.5, D: '2024-01-15', L: true })
  assert.deepEqual(byLdid.rows[1], { CLASS: '주거', N: null, D: null, L: false })
  const guessed = readDbf(dbf(fields, rows), tr)
  assert.equal(guessed.encoding, 'euc-kr')
  assert.equal(guessed.rows[0].CLASS, '공원')
  const utf = readDbf(dbf(fields, [[enc('공원'), '1', '', 'T']]), tr)
  assert.equal(utf.encoding, 'utf-8')
  assert.equal(utf.rows[0].CLASS, '공원')
  assert.equal(readDbf(dbf(fields, rows), tr, { cpg: 'ANSI 949' }).encodingFrom, 'cpg')
  assert.equal(cpgEncoding('UTF-8'), 'utf-8')
  assert.equal(cpgEncoding('65001'), 'utf-8')
  assert.equal(cpgEncoding('EUC-KR'), 'euc-kr')
  assert.equal(cpgEncoding('1252'), 'windows-1252')
})

test('Shapefile set: .dbf attributes on the shapes, .prj CRS, missing parts reported by count', () => {
  const r = readShapefile({ shp: shpPolygonWithHole(), dbf: dbf([['NAME', 'C', 8, 0]], [[GONGWON]], 0x79), prj: enc('PROJCS["Korea_2000_Korea_Central_Belt_2010",GEOGCS["x"]]'), name: 'parcels' }, tr)
  assert.equal(r.layer.features[0].props.NAME, '공원')
  assert.equal(r.layer.crs!.epsg, 5186)
  assert.equal(r.layer.kind, 'vector')
  const alone = readShapefile({ dbf: dbf([['NAME', 'C', 8, 0]], [[GONGWON], [JUGEO]], 0x79), name: 't' }, tr)
  assert.equal(alone.layer.kind, 'table')
  assert.equal(alone.layer.features.length, 2)
  assert.throws(() => readShp(new Uint8Array(100), null, tr), (e) => e instanceof GisError && e.code === 'shp-magic')
})

// ---- WKB / GeoPackage ---------------------------------------------------------------------------------

function gpkgPoint(x: number, y: number, srs = 4326, envelope = false): Uint8Array {
  const b = new Uint8Array(8 + (envelope ? 32 : 0) + 21)
  const v = new DataView(b.buffer)
  b[0] = 0x47
  b[1] = 0x50
  b[3] = 1 | (envelope ? 2 : 0)
  v.setInt32(4, srs, true)
  let o = 8
  if (envelope) {
    ;[x, x, y, y].forEach((d, i) => v.setFloat64(8 + i * 8, d, true))
    o += 32
  }
  b[o] = 1
  v.setUint32(o + 1, 1, true)
  v.setFloat64(o + 5, x, true)
  v.setFloat64(o + 13, y, true)
  return b
}

test('WKB: ISO Z line strings, big-endian polygons, multi geometries', () => {
  const z = new Uint8Array(9 + 2 * 24)
  const v = new DataView(z.buffer)
  z[0] = 1
  v.setUint32(1, 1002, true)
  v.setUint32(5, 2, true)
  ;[1, 2, 3, 4, 5, 6].forEach((d, i) => v.setFloat64(9 + i * 8, d, true))
  const r = readWkb(v, 0)
  assert.ok(r.hasZ)
  assert.deepEqual(r.geom.lines[0], [1, 2, 4, 5])
  // big-endian polygon with one ring
  const p = new Uint8Array(9 + 4 + 4 * 16)
  const pv = new DataView(p.buffer)
  p[0] = 0
  pv.setUint32(1, 3)
  pv.setUint32(5, 1)
  pv.setUint32(9, 4)
  ;[0, 0, 1, 0, 1, 1, 0, 0].forEach((d, i) => pv.setFloat64(13 + i * 8, d))
  assert.deepEqual(readWkb(pv, 0).geom.polys[0][0], [0, 0, 1, 0, 1, 1, 0, 0])
  assert.throws(() => readWkb(new DataView(new Uint8Array([1, 2, 0, 0, 0, 255, 255, 255, 255]).buffer), 0))
})

test('GeoPackage geometry: header, envelope, srs id', () => {
  const g = readGpkgGeometry(gpkgPoint(127, 37, 4326, true))
  assert.equal(g.srsId, 4326)
  assert.deepEqual(g.geom!.pts, [127, 37])
  assert.throws(() => readGpkgGeometry(new Uint8Array([0x58, 0x58, 0, 0, 0, 0, 0, 0])))
})

test('GeoPackage result → layers: features with CRS, attribute tables, tiles', () => {
  const r: GpkgResult = {
    applicationId: 0x47504b47,
    userVersion: 10200,
    tables: ['poi', 'log', 'tiles'],
    contents: [],
    isGpkg: true,
    srs: [{ srs_name: 'Korea', srs_id: 5186, organization: 'EPSG', organization_coordsys_id: 5186, definition: 'undefined' }],
    layers: [
      { table: 'poi', dataType: 'features', identifier: 'POI', srsId: 5186, geomColumn: 'geom', geomType: 'POINT', columns: [{ name: 'name', type: 'TEXT' }], rows: [['a'], ['b']], geoms: [gpkgPoint(200000, 500000, 5186), null], total: 2 },
      { table: 'log', dataType: 'attributes', columns: [{ name: 'n', type: 'INTEGER' }], rows: [[1]], geoms: [], total: 1 }
    ],
    tiles: [{ table: 'tiles', srsId: 3857, set: { minX: 0, minY: 0, maxX: 100, maxY: 100, srsId: 3857 }, matrices: [{ zoom_level: 0, matrix_width: 2, matrix_height: 2, tile_width: 256, tile_height: 256 }], tiles: [{ col: 1, row: 0, data: new Uint8Array([0x89, 0x50]) }], zoom: 0, count: 1 }]
  }
  const d = gpkgDoc(r, tr)
  assert.equal(d.layers[0].crs!.epsg, 5186)
  assert.equal(d.layers[0].geomType, 'Point')
  assert.equal(d.layers[0].features[0].name, 'a')
  assert.equal(d.layers[1].kind, 'table')
  assert.deepEqual([d.layers[2].overlays![0].x0, d.layers[2].overlays![0].y0, d.layers[2].overlays![0].x1, d.layers[2].overlays![0].y1], [50, 50, 100, 100])
  assert.match(d.info[0][1], /GPKG 1\.2\.0/)
  assert.throws(() => gpkgDoc({ ...r, isGpkg: false }, tr), (e) => e instanceof GisError && e.code === 'gpkg-not-geopackage')
})

// ---- QGIS ---------------------------------------------------------------------------------------------

const QGS = `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis projectname="P" version="3.34.6">
 <title>Project</title>
 <projectCrs><spatialrefsys><proj4>+proj=tmerc</proj4><authid>EPSG:5186</authid><description>Korea</description></spatialrefsys></projectCrs>
 <layer-tree-group>
  <layer-tree-group name="G" checked="Qt::Unchecked"><layer-tree-layer id="a" name="A" checked="Qt::Checked"/></layer-tree-group>
  <layer-tree-layer id="b" name="B" checked="Qt::Checked"/>
 </layer-tree-group>
 <projectlayers>
  <maplayer type="vector" geometry="Polygon"><id>b</id><datasource>./data/b.gpkg|layername=zones</datasource><layername>B</layername>
   <srs><spatialrefsys><authid>EPSG:4326</authid></spatialrefsys></srs><provider encoding="UTF-8">ogr</provider>
   <renderer-v2 type="categorizedSymbol" attr="cls"><categories><category value="x" label="X" symbol="0" render="true"/><category value="y" label="Y" symbol="1" render="false"/></categories>
   <symbols><symbol name="0" type="fill"><layer class="SimpleFill"><Option type="Map"><Option name="color" value="255,0,0,255,rgb:1,0,0,1"/></Option></layer></symbol>
   <symbol name="1" type="fill"><layer class="SimpleFill"><prop k="color" v="0,0,255,128"/></layer></symbol></symbols></renderer-v2></maplayer>
  <maplayer type="vector" geometry="Line"><id>a</id><datasource>./data/a.shp</datasource><layername>A</layername><provider>ogr</provider>
   <renderer-v2 type="graduatedSymbol" attr="v"><ranges><range lower="0" upper="10" label="low" symbol="0"/><range lower="10" upper="20" label="high" symbol="1"/></ranges>
   <symbols><symbol name="0" type="line"><layer class="SimpleLine"><prop k="line_color" v="1,2,3,255"/></layer></symbol><symbol name="1" type="line"><layer class="SimpleLine"><prop k="line_color" v="4,5,6,255"/></layer></symbol></symbols></renderer-v2></maplayer>
 </projectlayers>
</qgis>`

test('QGIS project: title, CRS, tree order and visibility, data sources, renderers', () => {
  const p = readQgs(QGS, tr)
  assert.equal(p.title, 'Project')
  assert.equal(p.crs!.epsg, 5186)
  assert.deepEqual(p.layers.map((l) => l.id), ['a', 'b'])
  assert.equal(p.layers[0].visible, false) // its group is unchecked
  assert.deepEqual(p.layers[0].group, ['G'])
  assert.equal(p.layers[1].path, './data/b.gpkg')
  assert.equal(p.layers[1].sublayer, 'zones')
  assert.equal(p.layers[1].crs!.epsg, 4326)
  const layer = { features: [{ props: { cls: 'x' } }, { props: { cls: 'y' } }, { props: { cls: 'z' } }] as { props: Record<string, unknown>; style?: { fill?: string; hidden?: boolean } }[], color: '#000' } as Parameters<typeof applyRenderer>[0]
  applyRenderer(layer, p.layers[1].renderer, tr)
  assert.equal(layer.features[0].style!.fill, 'rgba(255,0,0,1)')
  assert.equal(layer.features[1].style!.hidden, true)
  assert.equal(layer.features[2].style!.hidden, true)
  assert.equal(layer.legend!.length, 2)
  const g = { features: [{ props: { V: 5 } }, { props: { V: 20 } }], color: '#000' } as Parameters<typeof applyRenderer>[0]
  applyRenderer(g, p.layers[0].renderer, tr)
  assert.equal(g.features[0].style!.stroke, 'rgba(1,2,3,1)')
  assert.equal(g.features[1].style!.stroke, 'rgba(4,5,6,1)')
  assert.equal(qColor('0,0,255,128'), 'rgba(0,0,255,0.502)')
  assert.deepEqual(splitSource('wms', 'url=https://x'), {})
  assert.deepEqual(splitSource('spatialite', "dbname='./d.sqlite' table=\"t\" (geom)"), { path: './d.sqlite', sublayer: 't' })
})

// ---- hit testing and routing ------------------------------------------------------------------------------

test('hit testing: points before lines before polygons, holes are outside', () => {
  const d = readGeoJson(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { n: 'poly' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] } },
        { type: 'Feature', properties: { n: 'line' }, geometry: { type: 'LineString', coordinates: [[0, 2], [10, 2]] } },
        { type: 'Feature', properties: { n: 'pt' }, geometry: { type: 'Point', coordinates: [8, 8] } }
      ]
    }),
    tr
  )
  const layers = d.layers
  for (const l of layers) for (const f of l.features) f.bbox = undefined
  // boxes are set by finishLayer through project(); emulate
  for (const f of layers[0].features) {
    const g = f.geom!
    const xs: number[] = []
    const ys: number[] = []
    const add = (a: number[]) => a.forEach((v, i) => (i % 2 ? ys : xs).push(v))
    add(g.pts)
    g.lines.forEach(add)
    g.polys.forEach((p) => add(p[0]))
    f.bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  assert.equal(hitTest(layers, 8, 8.1, 0.3)?.feature.props.n, 'pt')
  assert.equal(hitTest(layers, 5, 2.1, 0.3)?.feature.props.n, 'line')
  assert.equal(hitTest(layers, 2, 8, 0.3)?.feature.props.n, 'poly')
  assert.equal(hitTest(layers, 5, 5, 0.3), null)
})

test('text routing: map documents get their own suffixes', () => {
  assert.equal(textType('diagram', enc('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2">')), 'kml')
  assert.equal(textType('diagram', enc('<gpx version="1.1">')), 'gpx')
  assert.equal(textType('diagram', enc('<!DOCTYPE qgis><qgis version="3">')), 'qgs')
  assert.equal(textType('diagram', enc('{"type":"Topology","objects":{}}')), 'topojson')
  assert.equal(textType('diagram', enc('{"type": "FeatureCollection", "features": []}')), 'geojson')
})

test('project: several layers without a CRS in lon/lat range are all taken as WGS 84', async () => {
  const d = readTopoJson(JSON.stringify({ type: 'Topology', objects: { a: { type: 'Point', coordinates: [127, 37] }, b: { type: 'Point', coordinates: [127.1, 37.1] } }, arcs: [] }), tr)
  const p = await project(d, tr)
  assert.equal(p.mode, 'lonlat')
  assert.ok(d.layers.every((l) => l.crs?.wgs84 && !l.unplaced))
})
