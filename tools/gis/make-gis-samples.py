"""Generates the map/GIS samples: GeoJSON, TopoJSON, KML, KMZ, GPX, an ESRI shapefile set in EPSG:5186 with
CP949 attributes, a GeoPackage (features in EPSG:4326 and EPSG:5186, an attribute table, a small tile table),
a QGIS project (.qgs and .qgz) over the data in samples/gis/, and damaged files for the error paths.

Every feature is fictional (made-up park, trail and building names at generic coordinates); nothing is
copied from OpenStreetMap or any other dataset, so the files are public-safe (MIT, like the repository).

    python tools/gis/make-gis-samples.py
"""
import io
import json
import math
import sqlite3
import struct
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "samples"
GIS = OUT / "gis"
GIS.mkdir(parents=True, exist_ok=True)


def write(path, data):
    path = Path(path)
    if isinstance(data, str):
        data = data.encode("utf-8")
    path.write_bytes(data)
    print(f"{path.relative_to(ROOT)}  {len(data):,} B")


# ----------------------------------------------------------------------------- projection (EPSG:5186)

A = 6378137.0
F = 1 / 298.257222101
E2 = F * (2 - F)
EP2 = E2 / (1 - E2)


def _m(phi):
    e4, e6 = E2 * E2, E2 * E2 * E2
    return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * math.sin(2 * phi)
                + (15 * e4 / 256 + 45 * e6 / 1024) * math.sin(4 * phi) - (35 * e6 / 3072) * math.sin(6 * phi))


def tm5186(lon, lat):
    """Korea 2000 / Central Belt 2010: TM, lat0 38, lon0 127, k 1, FE 200000, FN 600000, GRS80."""
    phi, lam = math.radians(lat), math.radians(lon - 127)
    n = A / math.sqrt(1 - E2 * math.sin(phi) ** 2)
    t = math.tan(phi) ** 2
    c = EP2 * math.cos(phi) ** 2
    a = lam * math.cos(phi)
    x = 200000 + n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5 / 120)
    y = 600000 + (_m(phi) - _m(math.radians(38)) + n * math.tan(phi) * (a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24
                                                                      + (61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6 / 720))
    return round(x, 3), round(y, 3)


def merc(lon, lat):
    return 6378137 * math.radians(lon), 6378137 * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


PRJ_5186 = ('PROJCS["Korea_2000_Korea_Central_Belt_2010",GEOGCS["GCS_Korea_2000",DATUM["D_Korea_2000",SPHEROID["GRS_1980",6378137.0,298.257222101]],'
            'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",200000.0],'
            'PARAMETER["False_Northing",600000.0],PARAMETER["Central_Meridian",127.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Latitude_Of_Origin",38.0],UNIT["Meter",1.0]]')
WKT_4326 = ('GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],'
            'PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]]')
WKT_5186 = ('PROJCS["Korea 2000 / Central Belt 2010",GEOGCS["Korea 2000",DATUM["Geocentric_datum_of_Korea",SPHEROID["GRS 1980",6378137,298.257222101]],'
            'PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",38],'
            'PARAMETER["central_meridian",127],PARAMETER["scale_factor",1],PARAMETER["false_easting",200000],PARAMETER["false_northing",600000],'
            'UNIT["metre",1],AUTHORITY["EPSG","5186"]]')
WKT_3857 = ('PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],'
            'UNIT["degree",0.0174532925199433]],PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],'
            'PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1],AUTHORITY["EPSG","3857"]]')


# ----------------------------------------------------------------------------- small PNG (RGBA)

def png(w, h, pixel):
    raw = b"".join(b"\x00" + b"".join(bytes(pixel(x, y)) for x in range(w)) for y in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def pin(x, y):
    d = math.hypot(x - 15.5, y - 13.5)
    if d < 6:
        return (255, 255, 255, 255)
    if d < 11:
        return (214, 51, 132, 255)
    if y > 20 and abs(x - 15.5) < (31 - y) * 0.6:
        return (214, 51, 132, 255)
    return (0, 0, 0, 0)


ICON = png(32, 32, pin)
OVERLAY = png(96, 64, lambda x, y: (40 + x, 140 + y, 220 - x, 120) if (x // 12 + y // 12) % 2 else (250, 210, 80, 110))


# ----------------------------------------------------------------------------- shared fictional geography

def ring(cx, cy, rx, ry, n=24, phase=0.0, wobble=0.0):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n + phase
        k = 1 + wobble * math.sin(3 * t)
        pts.append([round(cx + rx * k * math.cos(t), 6), round(cy + ry * k * math.sin(t), 6)])
    pts.append(pts[0])
    return pts


def rect(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]


PARK = ring(127.015, 37.014, 0.006, 0.0045, 32, wobble=0.08)
POND = list(reversed(ring(127.0155, 37.0138, 0.0016, 0.001, 16)))
TRAIL = [[round(127.008 + i * 0.0006, 6), round(37.012 + 0.003 * math.sin(i / 3.0), 6)] for i in range(22)]


# ----------------------------------------------------------------------------- GeoJSON

def geojson():
    feats = [
        {"type": "Feature", "id": 1, "properties": {"name": "샘플 공원", "name_en": "Sample Park", "kind": "park", "area_ha": 82.4, "opened": "2019-04-01", "pets": True},
         "geometry": {"type": "Polygon", "coordinates": [PARK, POND]}},
        {"type": "Feature", "id": 2, "properties": {"name": "Sample Trail", "kind": "trail", "length_km": 1.4, "surface": "흙길", "lit": False, "stroke": "#b55fd6", "stroke-width": 3},
         "geometry": {"type": "LineString", "coordinates": TRAIL}},
        {"type": "Feature", "id": 3, "properties": {"name": "정문 입구", "kind": "entrance", "open_hours": "06:00–22:00", "note": None},
         "geometry": {"type": "Point", "coordinates": [127.0092, 37.0121]}},
        {"type": "Feature", "id": 4, "properties": {"name": "전망대", "kind": "viewpoint", "elevation_m": 112, "marker-color": "#e8a317"},
         "geometry": {"type": "Point", "coordinates": [127.0198, 37.0172]}},
        {"type": "Feature", "id": 5, "properties": {"name": "샘플 관리동", "kind": "building", "floors": 2},
         "geometry": {"type": "MultiPolygon", "coordinates": [[rect(127.0118, 37.0093, 127.0126, 37.0099)], [rect(127.0129, 37.0093, 127.0133, 37.0097)]]}},
        {"type": "Feature", "id": 6, "properties": {"name": "벤치", "kind": "bench", "count": 4},
         "geometry": {"type": "MultiPoint", "coordinates": [[127.0105, 37.0135], [127.0128, 37.0161], [127.0171, 37.0158], [127.0186, 37.0131]]}},
        {"type": "Feature", "id": 7, "properties": {"name": "Loop Path", "kind": "path"},
         "geometry": {"type": "MultiLineString", "coordinates": [[[127.0102, 37.0108], [127.0125, 37.0104], [127.0149, 37.0109]],
                                                                  [[127.0181, 37.0119], [127.0196, 37.0138], [127.0192, 37.0157]]]}},
        {"type": "Feature", "id": 8, "properties": {"name": "안내판과 쉼터", "kind": "facility"},
         "geometry": {"type": "GeometryCollection", "geometries": [
             {"type": "Point", "coordinates": [127.0142, 37.0182]},
             {"type": "Polygon", "coordinates": [rect(127.0145, 37.0178, 127.0151, 37.0184)]}]}},
    ]
    return {"type": "FeatureCollection", "name": "sample_park", "features": feats}


write(OUT / "sample.geojson", json.dumps(geojson(), ensure_ascii=False, indent=1))
write(GIS / "park.geojson", json.dumps(geojson(), ensure_ascii=False))
write(OUT / "broken.geojson", json.dumps(geojson(), ensure_ascii=False)[:900])


# ----------------------------------------------------------------------------- TopoJSON (quantized, shared arc)

def topojson():
    q = 10000
    x0, y0, x1, y1 = 127.05, 37.0, 127.07, 37.02
    sx, sy = (x1 - x0) / (q - 1), (y1 - y0) / (q - 1)

    def quant(p):
        return [round((p[0] - x0) / sx), round((p[1] - y0) / sy)]

    def delta(points):
        qs = [quant(p) for p in points]
        out = [qs[0]]
        for a, b in zip(qs, qs[1:]):
            out.append([b[0] - a[0], b[1] - a[1]])
        return out

    shared = [[127.06, 37.0], [127.0605, 37.006], [127.0598, 37.013], [127.06, 37.02]]  # west → east boundary, south to north
    west = [[127.06, 37.02], [127.05, 37.02], [127.05, 37.0], [127.06, 37.0]]  # closes the west district
    east = [[127.06, 37.0], [127.07, 37.0], [127.07, 37.02], [127.06, 37.02]]
    arcs = [delta(shared), delta(west), delta(east)]
    return {
        "type": "Topology",
        "transform": {"scale": [sx, sy], "translate": [x0, y0]},
        "objects": {
            "districts": {"type": "GeometryCollection", "geometries": [
                {"type": "Polygon", "arcs": [[0, 1]], "id": "W", "properties": {"name": "서쪽 샘플 구역", "pop": 1200}},
                {"type": "Polygon", "arcs": [[2, ~0]], "id": "E", "properties": {"name": "동쪽 샘플 구역", "pop": 860}}]},
            "stops": {"type": "GeometryCollection", "geometries": [
                {"type": "Point", "coordinates": quant([127.055, 37.01]), "properties": {"name": "Stop A"}},
                {"type": "Point", "coordinates": quant([127.065, 37.012]), "properties": {"name": "Stop B"}}]},
        },
        "arcs": arcs,
    }


write(OUT / "sample.topojson", json.dumps(topojson(), ensure_ascii=False))


# ----------------------------------------------------------------------------- KML / KMZ

def kml_coords(pts):
    return " ".join(f"{x},{y},0" for x, y in pts)


def kml(icon_href=None, overlay_href=None):
    cx, cy = 127.045, 37.03
    style_icon = f"<Icon><href>{icon_href}</href></Icon>" if icon_href else ""
    overlay = ""
    if overlay_href:
        overlay = f"""
    <GroundOverlay>
      <name>샘플 오버레이</name>
      <Icon><href>{overlay_href}</href></Icon>
      <LatLonBox><north>37.038</north><south>37.032</south><east>127.056</east><west>127.048</west></LatLonBox>
    </GroundOverlay>"""
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>샘플 지도 Sample Map</name>
    <Style id="poi-normal"><IconStyle><color>ff2e57e4</color><scale>1.1</scale>{style_icon}</IconStyle></Style>
    <Style id="poi-hi"><IconStyle><color>ff00d4ff</color><scale>1.4</scale></IconStyle></Style>
    <StyleMap id="poi"><Pair><key>normal</key><styleUrl>#poi-normal</styleUrl></Pair><Pair><key>highlight</key><styleUrl>#poi-hi</styleUrl></Pair></StyleMap>
    <Style id="route"><LineStyle><color>ffd65fb5</color><width>4</width></LineStyle></Style>
    <Style id="zone"><LineStyle><color>ff6aa329</color><width>2</width></LineStyle><PolyStyle><color>6629a36a</color></PolyStyle></Style>
    <Style id="outline"><LineStyle><color>ff17a2b8</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>
    <Folder>
      <name>시설 Facilities</name>
      <Placemark>
        <name>샘플 도서관</name>
        <description><![CDATA[<b>Sample Library</b><br/>열람실 2곳 · 주차 가능<script>alert(1)</script><p>Open <i>09:00–18:00</i> &amp; weekends</p>]]></description>
        <styleUrl>#poi</styleUrl>
        <ExtendedData><Data name="floors"><value>3</value></Data><Data name="seats"><value>120</value></Data></ExtendedData>
        <Point><coordinates>{cx},{cy},0</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Sample Café</name>
        <description>Coffee &amp; tea, no HTML here.</description>
        <styleUrl>#poi</styleUrl>
        <ExtendedData><Data name="floors"><value>1</value></Data><Data name="seats"><value>24</value></Data></ExtendedData>
        <Point><coordinates>{cx + 0.004},{cy + 0.002},0</coordinates></Point>
      </Placemark>
      <Folder>
        <name>숨긴 폴더 Hidden</name>
        <visibility>0</visibility>
        <Placemark><name>숨은 지점</name><Point><coordinates>{cx - 0.003},{cy + 0.004},0</coordinates></Point></Placemark>
      </Folder>
    </Folder>
    <Folder>
      <name>경로 Routes</name>
      <Placemark>
        <name>샘플 순환로</name>
        <styleUrl>#route</styleUrl>
        <LineString><tessellate>1</tessellate><coordinates>{kml_coords([[cx - 0.006, cy - 0.004], [cx - 0.002, cy - 0.001], [cx + 0.002, cy - 0.003], [cx + 0.007, cy + 0.001]])}</coordinates></LineString>
      </Placemark>
      <Placemark>
        <name>Track (gx)</name>
        <styleUrl>#route</styleUrl>
        <gx:Track><when>2026-05-10T09:00:00Z</when><when>2026-05-10T09:05:00Z</when><when>2026-05-10T09:10:00Z</when>
          <gx:coord>{cx - 0.006} {cy + 0.006} 30</gx:coord><gx:coord>{cx - 0.003} {cy + 0.007} 34</gx:coord><gx:coord>{cx} {cy + 0.0065} 31</gx:coord></gx:Track>
      </Placemark>
    </Folder>
    <Folder>
      <name>구역 Zones</name>
      <Placemark>
        <name>샘플 광장</name>
        <styleUrl>#zone</styleUrl>
        <ExtendedData><SchemaData schemaUrl="#zoneSchema"><SimpleData name="zone_code">Z-01</SimpleData><SimpleData name="use">광장</SimpleData></SchemaData></ExtendedData>
        <Polygon>
          <outerBoundaryIs><LinearRing><coordinates>{kml_coords(rect(cx - 0.008, cy - 0.009, cx - 0.001, cy - 0.005))}</coordinates></LinearRing></outerBoundaryIs>
          <innerBoundaryIs><LinearRing><coordinates>{kml_coords(rect(cx - 0.006, cy - 0.008, cx - 0.004, cy - 0.006))}</coordinates></LinearRing></innerBoundaryIs>
        </Polygon>
      </Placemark>
      <Placemark>
        <name>Twin Blocks</name>
        <styleUrl>#outline</styleUrl>
        <MultiGeometry>
          <Polygon><outerBoundaryIs><LinearRing><coordinates>{kml_coords(rect(cx + 0.001, cy - 0.009, cx + 0.003, cy - 0.006))}</coordinates></LinearRing></outerBoundaryIs></Polygon>
          <Polygon><outerBoundaryIs><LinearRing><coordinates>{kml_coords(rect(cx + 0.004, cy - 0.009, cx + 0.006, cy - 0.006))}</coordinates></LinearRing></outerBoundaryIs></Polygon>
          <Point><coordinates>{cx + 0.0035},{cy - 0.0045},0</coordinates></Point>
        </MultiGeometry>
      </Placemark>
    </Folder>{overlay}
  </Document>
</kml>
"""


write(OUT / "sample.kml", kml())
write(OUT / "broken.kml", kml()[:1500] + "\n<Placemark><name>unclosed</name>\n</Document>\n")
kmz = io.BytesIO()
with zipfile.ZipFile(kmz, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("doc.kml", kml("files/pin.png", "files/overlay.png"))
    z.writestr("files/pin.png", ICON)
    z.writestr("files/overlay.png", OVERLAY)
write(OUT / "sample.kmz", kmz.getvalue())


# ----------------------------------------------------------------------------- GPX

def gpx():
    pts = []
    n = 140
    for i in range(n):
        t = 2 * math.pi * i / (n - 1)
        lon = 127.010 + 0.008 * math.sin(t) + 0.0006 * math.sin(5 * t)
        lat = 37.027 + 0.006 * math.sin(t / 2) + 0.0015 * math.cos(3 * t)
        ele = 60 + 95 * math.sin(t / 2) ** 2 + 6 * math.sin(7 * t)
        sec = i * 14
        pts.append((round(lon, 6), round(lat, 6), round(ele, 1), f"2026-05-10T{6 + sec // 3600:02d}:{sec // 60 % 60:02d}:{sec % 60:02d}Z"))
    seg1 = "\n".join(f'      <trkpt lat="{la}" lon="{lo}"><ele>{e}</ele><time>{tm}</time></trkpt>' for lo, la, e, tm in pts[:80])
    seg2 = "\n".join(f'      <trkpt lat="{la}" lon="{lo}"><ele>{e}</ele><time>{tm}</time></trkpt>' for lo, la, e, tm in pts[80:])
    rte = "\n".join(f'    <rtept lat="{37.020 + i * 0.002}" lon="{127.004 + (i % 2) * 0.003}"><name>R{i + 1}</name></rtept>' for i in range(5))
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="File Preview sample generator" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>샘플 산행 Sample Hike</name><desc>가상의 산책 기록 (fictional walk)</desc><time>2026-05-10T06:00:00Z</time></metadata>
  <wpt lat="37.0272" lon="127.0100"><ele>61</ele><name>출발점</name><sym>Flag</sym></wpt>
  <wpt lat="37.0331" lon="127.0181"><ele>152</ele><name>Sample Summit</name><desc>가장 높은 곳</desc><sym>Summit</sym></wpt>
  <wpt lat="37.0236" lon="127.0047"><ele>74</ele><name>약수터</name><sym>Drinking Water</sym></wpt>
  <rte><name>계획 경로 Planned Route</name>
{rte}
  </rte>
  <trk><name>아침 산행 Morning Hike</name><type>hiking</type>
    <trkseg>
{seg1}
    </trkseg>
    <trkseg>
{seg2}
    </trkseg>
  </trk>
</gpx>
"""


write(OUT / "sample.gpx", gpx())
write(GIS / "walk.gpx", gpx())


# ----------------------------------------------------------------------------- Shapefile (EPSG:5186, CP949)

def shp_files(shape_type, records):
    """records: list of parts lists (each part a list of (x, y) or (x, y, z)). Returns (shp, shx)."""
    zed = shape_type in (11, 13, 15, 18)
    contents = []
    allx, ally, allz = [], [], []
    for parts in records:
        pts = [p for part in parts for p in part]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        allx += xs
        ally += ys
        b = struct.pack("<i4d", shape_type, min(xs), min(ys), max(xs), max(ys))
        b += struct.pack("<2i", len(parts), len(pts))
        off = 0
        for part in parts:
            b += struct.pack("<i", off)
            off += len(part)
        for p in pts:
            b += struct.pack("<2d", p[0], p[1])
        if zed:
            zs = [p[2] for p in pts]
            allz += zs
            b += struct.pack("<2d", min(zs), max(zs)) + b"".join(struct.pack("<d", z) for z in zs)
            b += struct.pack("<2d", 0, 0) + b"".join(struct.pack("<d", 0) for _ in zs)
        contents.append(b)

    def header(length_bytes):
        h = struct.pack(">7i", 9994, 0, 0, 0, 0, 0, length_bytes // 2)
        h += struct.pack("<2i", 1000, shape_type)
        h += struct.pack("<4d", min(allx), min(ally), max(allx), max(ally))
        h += struct.pack("<4d", min(allz) if allz else 0, max(allz) if allz else 0, 0, 0)
        return h

    body, index, pos = b"", b"", 100
    for i, c in enumerate(contents):
        rec = struct.pack(">2i", i + 1, len(c) // 2) + c
        index += struct.pack(">2i", pos // 2, len(c) // 2)
        body += rec
        pos += len(rec)
    shp = header(100 + len(body)) + body
    shx = header(100 + len(index)) + index
    return shp, shx


def dbf_file(fields, rows, encoding="cp949", ldid=0x79):
    """fields: (name, type, length, decimals)."""
    rec_len = 1 + sum(f[2] for f in fields)
    head_len = 32 + 32 * len(fields) + 1
    h = struct.pack("<B3BIHH20x", 0x03, 126, 5, 10, len(rows), head_len, rec_len)
    h = h[:29] + bytes([ldid]) + h[30:]
    for name, typ, length, dec in fields:
        nb = name.encode(encoding)[:10]
        h += nb + b"\x00" * (11 - len(nb)) + typ.encode() + b"\x00" * 4 + bytes([length, dec]) + b"\x00" * 14
    h += b"\x0d"
    body = b""
    for row in rows:
        body += b" "
        for (name, typ, length, dec), v in zip(fields, row):
            if typ == "C":
                raw = ("" if v is None else str(v)).encode(encoding)[:length]
                body += raw + b" " * (length - len(raw))
            elif typ == "N":
                s = "" if v is None else (f"{v:.{dec}f}" if dec else str(int(v)))
                body += s.rjust(length).encode()[:length]
            elif typ == "L":
                body += b"T" if v else b"F"
            elif typ == "D":
                body += (v or "").replace("-", "").ljust(8).encode()
    return h + body + b"\x1a"


PARCELS = []
classes = ["공원", "주거", "상업", "주거", "공원", "상업"]
names = ["샘플 녹지 1", "가상 주택단지 가", "Sample Market", "가상 주택단지 나", "샘플 녹지 2", "샘플 상가"]
for i in range(6):
    col, row = i % 3, i // 3
    x0, y0 = 127.024 + col * 0.0055, 37.008 + row * 0.0062
    outer = [tm5186(*p) for p in rect(x0, y0, x0 + 0.005, y0 + 0.0056)]
    outer = list(reversed(outer))  # shapefile outer rings run clockwise
    parts = [outer]
    if i == 0:
        hole = [tm5186(*p) for p in rect(x0 + 0.0015, y0 + 0.0015, x0 + 0.003, y0 + 0.003)]
        parts.append(hole)  # counter-clockwise hole
    PARCELS.append(parts)
shp, shx = shp_files(5, PARCELS)
fields = [("ID", "N", 6, 0), ("NAME", "C", 40, 0), ("CLASS", "C", 10, 0), ("AREA_M2", "N", 14, 2), ("BUILT", "D", 8, 0), ("ACTIVE", "L", 1, 0)]
rows = []
for i, parts in enumerate(PARCELS):
    o = parts[0]
    area = abs(sum(o[k][0] * o[k + 1][1] - o[k + 1][0] * o[k][1] for k in range(len(o) - 1)) / 2)
    rows.append((i + 1, names[i], classes[i], area, f"20{10 + i:02d}-0{1 + i}-15", i % 2 == 0))
dbf = dbf_file(fields, rows)
for d in (OUT, GIS):
    write(d / "sample.shp", shp)
    write(d / "sample.shx", shx)
    write(d / "sample.dbf", dbf)
    write(d / "sample.prj", PRJ_5186)
    write(d / "sample.cpg", "CP949")
write(OUT / "broken.shp", struct.pack(">7i", 9994, 0, 0, 0, 0, 0, 400) + struct.pack("<2i", 1000, 5) + b"\x00" * 64 + struct.pack(">2i", 1, 200) + b"\x05\x00\x00\x00" + b"\xff" * 40)

# roads: PolyLineZ in EPSG:5186
ROADS = [
    [[(*tm5186(127.022, 37.0075), 41.0), (*tm5186(127.035, 37.0075), 44.5), (*tm5186(127.0425, 37.0078), 47.0)]],
    [[(*tm5186(127.0295, 37.006), 40.0), (*tm5186(127.0295, 37.0145), 46.0), (*tm5186(127.0293, 37.021), 52.0)]],
    [[(*tm5186(127.022, 37.0141), 43.0), (*tm5186(127.0407, 37.0141), 49.0)], [(*tm5186(127.0407, 37.0141), 49.0), (*tm5186(127.0425, 37.0195), 55.0)]],
]
rshp, rshx = shp_files(13, ROADS)
rdbf = dbf_file([("RD_ID", "N", 4, 0), ("RD_NAME", "C", 30, 0), ("LANES", "N", 2, 0)],
                [(1, "샘플대로", 4), (2, "가상로 12길", 2), (3, "Sample-ro", 2)])
write(GIS / "roads.shp", rshp)
write(GIS / "roads.shx", rshx)
write(GIS / "roads.dbf", rdbf)
write(GIS / "roads.prj", PRJ_5186)
write(GIS / "roads.cpg", "CP949")


# ----------------------------------------------------------------------------- GeoPackage

def gp_header(srs_id, env=None):
    flags = 0x01  # little-endian
    if env:
        flags |= 0x02  # envelope [minx, maxx, miny, maxy]
    h = b"GP" + bytes([0, flags]) + struct.pack("<i", srs_id)
    if env:
        h += struct.pack("<4d", env[0], env[2], env[1], env[3])
    return h


def wkb_point(x, y):
    return struct.pack("<BIdd", 1, 1, x, y)


def wkb_line_z(pts):
    return struct.pack("<BII", 1, 1002, len(pts)) + b"".join(struct.pack("<3d", *p) for p in pts)


def wkb_polygon(rings):
    b = struct.pack("<BII", 1, 3, len(rings))
    for r in rings:
        b += struct.pack("<I", len(r)) + b"".join(struct.pack("<2d", *p) for p in r)
    return b


def wkb_multipolygon(polys):
    return struct.pack("<BII", 1, 6, len(polys)) + b"".join(wkb_polygon(p) for p in polys)


def bbox(pts):
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


def make_gpkg(path):
    if path.exists():
        path.unlink()
    db = sqlite3.connect(path)
    db.execute("PRAGMA page_size = 1024")
    db.execute("PRAGMA application_id = 1196444487")
    db.execute("PRAGMA user_version = 10200")
    db.executescript("""
CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER NOT NULL PRIMARY KEY, organization TEXT NOT NULL,
  organization_coordsys_id INTEGER NOT NULL, definition TEXT NOT NULL, description TEXT);
CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL, identifier TEXT UNIQUE, description TEXT DEFAULT '',
  last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE, srs_id INTEGER);
CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL, geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL,
  z TINYINT NOT NULL, m TINYINT NOT NULL, CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name));
CREATE TABLE gpkg_tile_matrix_set (table_name TEXT NOT NULL PRIMARY KEY, srs_id INTEGER NOT NULL, min_x DOUBLE NOT NULL, min_y DOUBLE NOT NULL,
  max_x DOUBLE NOT NULL, max_y DOUBLE NOT NULL);
CREATE TABLE gpkg_tile_matrix (table_name TEXT NOT NULL, zoom_level INTEGER NOT NULL, matrix_width INTEGER NOT NULL, matrix_height INTEGER NOT NULL,
  tile_width INTEGER NOT NULL, tile_height INTEGER NOT NULL, pixel_x_size DOUBLE NOT NULL, pixel_y_size DOUBLE NOT NULL,
  CONSTRAINT pk_ttm PRIMARY KEY (table_name, zoom_level));
""")
    srs = [("Undefined cartesian SRS", -1, "NONE", -1, "undefined"), ("Undefined geographic SRS", 0, "NONE", 0, "undefined"),
           ("WGS 84 geodetic", 4326, "EPSG", 4326, WKT_4326), ("Korea 2000 / Central Belt 2010", 5186, "EPSG", 5186, WKT_5186),
           ("WGS 84 / Pseudo-Mercator", 3857, "EPSG", 3857, WKT_3857)]
    db.executemany("INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,NULL)", srs)
    ts = "2026-05-10T00:00:00.000Z"

    # poi: points in EPSG:4326
    db.execute("CREATE TABLE poi (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom POINT, name TEXT, category TEXT, visitors INTEGER, rating REAL, opened DATE)")
    pois = [("샘플 미술관", "문화", 5200, 4.6, "2018-03-02", 127.031, 37.026), ("Sample Bakery", "음식", 830, 4.2, "2021-07-15", 127.0345, 37.0275),
            ("가상 체육관", "체육", 2100, 3.9, "2016-11-01", 127.0372, 37.0248), ("샘플 쉼터", "휴식", 150, None, None, 127.0328, 37.0238),
            ("Sample Clinic", "의료", 1900, 4.8, "2012-01-20", 127.0392, 37.0283)]
    for n, c, v, r, o, x, y in pois:
        db.execute("INSERT INTO poi (geom, name, category, visitors, rating, opened) VALUES (?,?,?,?,?,?)", (gp_header(4326) + wkb_point(x, y), n, c, v, r, o))
    pb = bbox([(p[5], p[6]) for p in pois])
    db.execute("INSERT INTO gpkg_contents VALUES ('poi','features','관심 지점 POI','가상의 관심 지점',?,?,?,?,?,4326)", (ts, *pb))
    db.execute("INSERT INTO gpkg_geometry_columns VALUES ('poi','geom','POINT',4326,0,0)")

    # zones: multipolygons in EPSG:5186
    db.execute("CREATE TABLE zones (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom MULTIPOLYGON, zone_name TEXT, zone_class TEXT, area_m2 REAL)")
    allpts = []
    zone_defs = [("북쪽 샘플 지구", "보전", [rect(127.024, 37.031, 127.031, 37.036)]),
                 ("Sample Twin Lots", "개발", [rect(127.033, 37.031, 127.036, 37.0335), rect(127.0368, 37.031, 127.0398, 37.0335)])]
    for name, cls, polys in zone_defs:
        tp = [[[tm5186(*p) for p in poly]] for poly in polys]
        pts = [p for poly in tp for r in poly for p in r]
        allpts += pts
        area = sum(abs(sum(r[k][0] * r[k + 1][1] - r[k + 1][0] * r[k][1] for k in range(len(r) - 1)) / 2) for poly in tp for r in poly)
        env = bbox(pts)
        db.execute("INSERT INTO zones (geom, zone_name, zone_class, area_m2) VALUES (?,?,?,?)", (gp_header(5186, env) + wkb_multipolygon(tp), name, cls, round(area, 1)))
    db.execute("INSERT INTO gpkg_contents VALUES ('zones','features','구역 Zones','',?,?,?,?,?,5186)", (ts, *bbox(allpts)))
    db.execute("INSERT INTO gpkg_geometry_columns VALUES ('zones','geom','MULTIPOLYGON',5186,0,0)")

    # paths: 3D lines (ISO WKB Z) in EPSG:4326
    db.execute("CREATE TABLE paths (fid INTEGER PRIMARY KEY AUTOINCREMENT, geom LINESTRING, label TEXT)")
    line = [(127.030 + i * 0.0012, 37.0295 + 0.0012 * math.sin(i), 50 + i * 3.0) for i in range(9)]
    db.execute("INSERT INTO paths (geom, label) VALUES (?, ?)", (gp_header(4326) + wkb_line_z(line), "샘플 오솔길 (3D)"))
    db.execute("INSERT INTO gpkg_contents VALUES ('paths','features','오솔길 Paths','',?,?,?,?,?,4326)", (ts, *bbox(line)))
    db.execute("INSERT INTO gpkg_geometry_columns VALUES ('paths','geom','LINESTRING',4326,1,0)")

    # an attribute table
    db.execute("CREATE TABLE visit_log (id INTEGER PRIMARY KEY, poi_name TEXT, day DATE, count INTEGER)")
    db.executemany("INSERT INTO visit_log (poi_name, day, count) VALUES (?,?,?)", [("샘플 미술관", f"2026-05-{d:02d}", 100 + d * 7) for d in range(1, 11)])
    db.execute("INSERT INTO gpkg_contents (table_name, data_type, identifier, last_change) VALUES ('visit_log','attributes','방문 기록 Visits',?)", (ts,))

    # a tile table: 2 × 2 tiles in Web Mercator around the area
    x0, y0 = merc(127.020, 37.020)
    x1, y1 = merc(127.044, 37.040)
    db.execute("CREATE TABLE overview (id INTEGER PRIMARY KEY AUTOINCREMENT, zoom_level INTEGER NOT NULL, tile_column INTEGER NOT NULL, tile_row INTEGER NOT NULL, tile_data BLOB NOT NULL, UNIQUE (zoom_level, tile_column, tile_row))")
    db.execute("INSERT INTO gpkg_contents VALUES ('overview','tiles','음영 타일 Shading','',?,?,?,?,?,3857)", (ts, x0, y0, x1, y1))
    db.execute("INSERT INTO gpkg_tile_matrix_set VALUES ('overview',3857,?,?,?,?)", (x0, y0, x1, y1))
    db.execute("INSERT INTO gpkg_tile_matrix VALUES ('overview',0,2,2,32,32,?,?)", ((x1 - x0) / 64, (y1 - y0) / 64))
    for col in range(2):
        for row in range(2):
            tile = png(32, 32, lambda x, y, c=col, r=row: (90 + 60 * c, 150 + 40 * r, 200, 40 + ((x + y + 8 * c) % 16) * 4))
            db.execute("INSERT INTO overview (zoom_level, tile_column, tile_row, tile_data) VALUES (0,?,?,?)", (col, row, tile))
    db.commit()
    db.execute("VACUUM")
    db.close()
    print(f"{path.relative_to(ROOT)}  {path.stat().st_size:,} B")


make_gpkg(OUT / "sample.gpkg")
make_gpkg(GIS / "sample.gpkg")
good = (OUT / "sample.gpkg").read_bytes()
write(OUT / "broken.gpkg", good[:100] + bytes((b * 7 + 13) & 255 for b in good[100:4096]))


# ----------------------------------------------------------------------------- QGIS project

def srs_xml(code):
    d = {4326: ("+proj=longlat +datum=WGS84 +no_defs", "WGS 84", "true"),
         5186: ("+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs", "Korea 2000 / Central Belt 2010", "false"),
         3857: ("+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs", "WGS 84 / Pseudo-Mercator", "false")}[code]
    return (f"<spatialrefsys><wkt></wkt><proj4>{d[0]}</proj4><srsid>0</srsid><srid>{code}</srid><authid>EPSG:{code}</authid>"
            f"<description>{d[1]}</description><projectionacronym></projectionacronym><ellipsoidacronym></ellipsoidacronym><geographicflag>{d[2]}</geographicflag></spatialrefsys>")


def symbol(name, kind, rgba):
    cls = {"fill": "SimpleFill", "line": "SimpleLine", "marker": "SimpleMarker"}[kind]
    key = "line_color" if kind == "line" else "color"
    return (f'<symbol name="{name}" type="{kind}" alpha="1"><layer class="{cls}" enabled="1" locked="0"><Option type="Map">'
            f'<Option name="{key}" type="QString" value="{rgba},rgb:0,0,0,1"/><Option name="outline_color" type="QString" value="60,60,60,255"/></Option></layer></symbol>')


def maplayer(lid, name, geom, ds, provider, srs, renderer, encoding="UTF-8", ltype="vector"):
    geom_attr = f' geometry="{geom}"' if geom else ""
    return f"""    <maplayer type="{ltype}"{geom_attr} autoRefreshEnabled="0">
      <id>{lid}</id>
      <datasource>{ds}</datasource>
      <layername>{name}</layername>
      <srs>{srs_xml(srs)}</srs>
      <provider encoding="{encoding}">{provider}</provider>
      {renderer}
    </maplayer>
"""


def qgs(title):
    cat = ("<renderer-v2 type=\"categorizedSymbol\" attr=\"CLASS\" symbollevels=\"0\" enableorderby=\"0\"><categories>"
           '<category value="공원" label="공원 Park" symbol="0" render="true"/><category value="주거" label="주거 Residential" symbol="1" render="true"/>'
           '<category value="상업" label="상업 Commercial" symbol="2" render="true"/></categories><symbols>'
           + symbol("0", "fill", "86,170,90,255") + symbol("1", "fill", "232,163,23,255") + symbol("2", "fill", "214,51,132,255") + "</symbols></renderer-v2>")
    grad = ('<renderer-v2 type="graduatedSymbol" attr="visitors" graduatedMethod="GraduatedColor"><ranges>'
            '<range lower="0" upper="1000" label="0 – 1000" symbol="0" render="true"/><range lower="1000" upper="3000" label="1000 – 3000" symbol="1" render="true"/>'
            '<range lower="3000" upper="10000" label="3000 – 10000" symbol="2" render="true"/></ranges><symbols>'
            + symbol("0", "marker", "255,224,130,255") + symbol("1", "marker", "245,124,0,255") + symbol("2", "marker", "183,28,28,255") + "</symbols></renderer-v2>")
    single_line = '<renderer-v2 type="singleSymbol"><symbols>' + symbol("0", "line", "47,126,216,255") + "</symbols></renderer-v2>"
    single_fill = '<renderer-v2 type="singleSymbol"><symbols>' + symbol("0", "fill", "23,162,184,255") + "</symbols></renderer-v2>"
    zone_cat = ('<renderer-v2 type="categorizedSymbol" attr="zone_class"><categories><category value="보전" label="보전" symbol="0" render="true"/>'
                '<category value="개발" label="개발" symbol="1" render="false"/></categories><symbols>'
                + symbol("0", "fill", "41,163,106,255") + symbol("1", "fill", "120,120,120,255") + "</symbols></renderer-v2>")
    layers = [
        ("parcels_1", "필지 Parcels", "Polygon", "./gis/sample.shp", "ogr", 5186, cat, "CP949"),
        ("roads_1", "도로 Roads", "Line", "./gis/roads.shp", "ogr", 5186, single_line, "CP949"),
        ("poi_1", "관심 지점 POI", "Point", "./gis/sample.gpkg|layername=poi", "ogr", 4326, grad, "UTF-8"),
        ("zones_1", "구역 Zones", "Polygon", "./gis/sample.gpkg|layername=zones", "ogr", 5186, zone_cat, "UTF-8"),
        ("park_1", "공원 Park (GeoJSON)", "Polygon", "./gis/park.geojson", "ogr", 4326, single_fill, "UTF-8"),
        ("walk_1", "산책 기록 Walk", "Line", "./gis/walk.gpx|layername=tracks", "ogr", 4326, single_line, "UTF-8"),
        ("rivers_1", "하천 Rivers (없음)", "Line", "./gis/rivers.shp", "ogr", 5186, single_line, "UTF-8"),
        ("dem_1", "고도 DEM", None, "./gis/dem.tif", "gdal", 5186, "", "UTF-8"),
        ("wms_1", "온라인 지도 WMS", None, "contextualWMSLegend=0&crs=EPSG:3857&format=image/png&layers=base&url=https://example.invalid/wms", "wms", 3857, "", "UTF-8"),
    ]
    xml_layers = "".join(maplayer(lid, n, g, ds.replace("&", "&amp;"), p, s, r, e, "vector" if g else "raster") for lid, n, g, ds, p, s, r, e in layers)

    def tl(lid, name, ds, prov, checked=True):
        c = "Qt::Checked" if checked else "Qt::Unchecked"
        return f'      <layer-tree-layer id="{lid}" name="{name}" source="{ds.replace("&", "&amp;")}" providerKey="{prov}" checked="{c}" expanded="1"/>\n'

    tree = ('  <layer-tree-group>\n'
            '    <customproperties/>\n'
            '    <layer-tree-group name="관심 지점 Points" checked="Qt::Checked" expanded="1">\n'
            + tl("poi_1", "관심 지점 POI", layers[2][3], "ogr") + tl("walk_1", "산책 기록 Walk", layers[5][3], "ogr", False)
            + '    </layer-tree-group>\n'
            '    <layer-tree-group name="기본 데이터 Base" checked="Qt::Checked" expanded="1">\n'
            + tl("roads_1", "도로 Roads", layers[1][3], "ogr") + tl("parcels_1", "필지 Parcels", layers[0][3], "ogr") + tl("zones_1", "구역 Zones", layers[3][3], "ogr")
            + tl("park_1", "공원 Park (GeoJSON)", layers[4][3], "ogr") + tl("rivers_1", "하천 Rivers (없음)", layers[6][3], "ogr")
            + '    </layer-tree-group>\n'
            + tl("dem_1", "고도 DEM", layers[7][3], "gdal", False) + tl("wms_1", "온라인 지도 WMS", layers[8][3], "wms", False)
            + '  </layer-tree-group>\n')
    return f"""<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis projectname="{title}" version="3.34.6-Prizren">
  <homePath path=""/>
  <title>{title}</title>
  <projectCrs>{srs_xml(5186)}</projectCrs>
{tree}  <projectlayers>
{xml_layers}  </projectlayers>
</qgis>
"""


write(OUT / "sample.qgs", qgs("샘플 지도 프로젝트 Sample Map Project"))
qgd = GIS / "_tmp.qgd"
if qgd.exists():
    qgd.unlink()
c = sqlite3.connect(qgd)
c.execute("PRAGMA page_size = 1024")
c.execute("CREATE TABLE IF NOT EXISTS sample_aux (fid INTEGER PRIMARY KEY)")
c.commit()
c.close()
qgz = io.BytesIO()
with zipfile.ZipFile(qgz, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("sample.qgs", qgs("샘플 지도 프로젝트 (qgz)"))
    z.writestr("sample.qgd", qgd.read_bytes())
qgd.unlink()
write(OUT / "sample.qgz", qgz.getvalue())
