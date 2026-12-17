/** Map and GIS data: GeoJSON, TopoJSON, KML/KMZ, GPX, ESRI Shapefile (.shp with its .shx/.dbf/.prj/.cpg),
 *  dBase tables (.dbf), GeoPackage (.gpkg) and QGIS projects (.qgs/.qgz). Every reader produces the
 *  shared map model (renderers/gis/model.ts); crs.ts projects it (proj4) and view.ts draws it.
 *  Side files (a shapefile's .dbf/.prj, a QGIS project's data) come from files the user hands over
 *  (📁 or drop, core/companions.ts); without them the preview says what is missing. */
import { companionControls, companionFiles } from '../core/companions.ts'
import { formatBytes } from '../core/i18n.ts'
import { joinRef, locateSelf, readRef } from '../core/refs.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { project } from './gis/crs.ts'
import { GisError, layerKind, paletteColor, type GisDoc, type Layer } from './gis/model.ts'

type Tr = PreviewContext['tr']

/** The .dbf code page the user picked (kept across re-renders of the same frame). */
let forcedEncoding: string | undefined

const ENCODINGS: [string, string, string][] = [
  ['', '자동', 'Auto'],
  ['utf-8', 'UTF-8', 'UTF-8'],
  ['euc-kr', 'EUC-KR (CP949)', 'EUC-KR (CP949)'],
  ['windows-1252', 'Windows-1252', 'Windows-1252'],
  ['shift_jis', 'Shift_JIS', 'Shift_JIS'],
  ['gbk', 'GBK', 'GBK'],
  ['big5', 'Big5', 'Big5']
]

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { bytes, tr, signal } = ctx
  let fileType = ctx.fileType
  // Let the spinner paint before parsing on this thread.
  await new Promise((r) => setTimeout(r, 0))
  let doc: GisDoc
  let topFirst = false
  let initialTab: 'table' | 'info' | undefined
  try {
    const text = () => new TextDecoder().decode(bytes)
    if ((fileType === 'geojson' || fileType === 'json') && /"type"\s*:\s*"Topology"/.test(new TextDecoder().decode(bytes.subarray(0, 4096)))) fileType = 'topojson'
    switch (fileType) {
      case 'geojson':
      case 'json': {
        const { readGeoJson } = await import('./gis/geojson.ts')
        doc = readGeoJson(text(), tr)
        break
      }
      case 'topojson': {
        const { readTopoJson } = await import('./gis/geojson.ts')
        doc = readTopoJson(text(), tr)
        break
      }
      case 'kml':
        doc = await readKmlWithRefs(ctx, text())
        break
      case 'kmz': {
        const { readKmz } = await import('./gis/kml.ts')
        doc = await readKmz(bytes, tr)
        break
      }
      case 'gpx': {
        const { readGpx } = await import('./gis/gpx.ts')
        doc = readGpx(text(), tr)
        break
      }
      case 'shp':
        doc = await readShapefileWithSidecars(ctx)
        break
      case 'dbf':
        doc = await readDbfAlone(ctx)
        initialTab = 'table'
        break
      case 'gpkg': {
        const { gpkgDoc, queryGpkg } = await import('./gis/gpkg.ts')
        doc = gpkgDoc(await runGpkg(bytes, signal, tr, queryGpkg), tr)
        break
      }
      case 'qgs':
      case 'qgz':
        doc = await readQgisProject(ctx, fileType)
        topFirst = true
        break
      default:
        throw new PreviewError('gis-type', tr(`지원하지 않는 지도 형식: .${fileType}`, `Unsupported map format: .${fileType}`))
    }
  } catch (err) {
    if (err instanceof GisError) throw new PreviewError(err.code, err.message)
    if (err instanceof PreviewError || (err as Error)?.name === 'AbortError') throw err
    throw new PreviewError(`${fileType}-read`, tr(`파일을 읽을 수 없습니다: ${(err as Error)?.message ?? err}`, `Cannot read the file: ${(err as Error)?.message ?? err}`))
  }
  if (signal.aborted) return
  const proj = await project(doc, tr)
  if (signal.aborted) return
  const { showMap } = await import('./gis/view.ts')
  const summary = [doc.format, doc.title, formatBytes(bytes.byteLength)].filter(Boolean).join(' · ')
  return showMap(ctx, doc, proj, { summary, topFirst, initialTab })
}

async function runGpkg(
  bytes: Uint8Array,
  signal: AbortSignal,
  tr: Tr,
  query: (b: Uint8Array, s: AbortSignal, only?: string) => Promise<import('./gis/gpkg.ts').GpkgResult>,
  only?: string
) {
  if (bytes.byteLength < 100 || new TextDecoder('latin1').decode(bytes.subarray(0, 15)) !== 'SQLite format 3') {
    throw new GisError('gpkg-not-sqlite', tr('SQLite/GeoPackage 파일이 아닙니다 ("SQLite format 3" 서명 없음).', 'Not a SQLite/GeoPackage file (no "SQLite format 3" signature).'))
  }
  try {
    return await query(bytes, signal, only)
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    throw new GisError('gpkg-sqlite', tr(`GeoPackage를 열 수 없습니다: ${(e as Error).message}`, `Cannot open the GeoPackage: ${(e as Error).message}`))
  }
}

function addEncodingPicker(ctx: PreviewContext): void {
  const sel = ctx.toolbar.select(
    ctx.tr('.dbf 문자 인코딩', '.dbf text encoding'),
    ENCODINGS.map(([value, ko, en]) => ({ value, label: value ? ctx.tr(ko, en) : ctx.tr('인코딩: 자동', 'Encoding: auto') })),
    (v) => {
      forcedEncoding = v || undefined
      ctx.rerender?.()
    }
  )
  sel.value = forcedEncoding ?? ''
  sel.classList.add('fp-hide-compact')
}

// ---------------------------------------------------------------------------------------------
// Shapefiles

const baseName = (p: string) => (p.split(/[\\/]/).pop() ?? p).replace(/\.[^.]+$/, '')

async function readShapefileWithSidecars(ctx: PreviewContext): Promise<GisDoc> {
  const { bytes, tr } = ctx
  const { readShapefile, readShpHeader } = await import('./gis/shapefile.ts')
  readShpHeader(bytes, tr) // fail early on a damaged file
  const off = companionControls(ctx, () => ctx.rerender?.(), { what: { ko: '셰이프파일 부속 파일(.dbf·.shx·.prj·.cpg)', en: 'shapefile side files (.dbf, .shx, .prj, .cpg)' } })
  ctx.signal.addEventListener('abort', off, { once: true })
  const self = companionFiles().length ? await locateSelf(bytes, /\.shp$/i) : undefined
  let base = self ? self.replace(/\.[^./\\]+$/, '') : undefined
  if (!base) {
    // The shapefile itself was not in the folder: a lone .dbf (or the one whose name matches a .prj) is taken as its table.
    const dbfs = companionFiles().filter((c) => /\.dbf$/i.test(c.path))
    if (dbfs.length === 1) base = dbfs[0].path.replace(/\.[^./\\]+$/, '')
  }
  const side = async (ext: string) => (base ? ((await readRef(`${baseName(base)}.${ext}`, `${base}.shp`)) ?? (await readRef(`${base}.${ext}`)))?.bytes ?? null : null)
  const [shx, dbf, prj, cpg] = await Promise.all(['shx', 'dbf', 'prj', 'cpg'].map(side))
  const name = base ? baseName(base) : 'Shapefile'
  const { layer, info, notes, dbf: table } = readShapefile({ shp: bytes, shx, dbf, prj, cpg, name, encoding: forcedEncoding }, tr)
  if (table) addEncodingPicker(ctx)
  const missing: string[] = []
  if (!dbf) missing.push(tr('.dbf (속성)', '.dbf (attributes)'))
  if (!prj) missing.push(tr('.prj (좌표계)', '.prj (CRS)'))
  if (!shx) missing.push(tr('.shx (색인)', '.shx (index)'))
  if (!dbf || !prj) {
    notes.unshift(
      tr(`부속 파일 없음: ${missing.join(', ')}. ${dbf ? '' : '도형만 표시합니다. '}📁로 셰이프파일 폴더를 고르거나 파일을 끌어다 놓으세요.`, `Side files not supplied: ${missing.join(', ')}. ${dbf ? '' : 'Showing geometry only. '}Pick the shapefile’s folder with 📁 or drop the files here.`)
    )
  }
  return { format: 'Shapefile', title: base ? baseName(base) : undefined, layers: [layer], info, notes }
}

async function readDbfAlone(ctx: PreviewContext): Promise<GisDoc> {
  const { bytes, tr } = ctx
  const { readShapefile } = await import('./gis/shapefile.ts')
  const off = companionControls(ctx, () => ctx.rerender?.(), { what: { ko: '코드 페이지 파일(.cpg)', en: 'code page file (.cpg)' } })
  ctx.signal.addEventListener('abort', off, { once: true })
  const self = companionFiles().length ? await locateSelf(bytes, /\.dbf$/i) : undefined
  const cpg = self ? (await readRef(`${baseName(self)}.cpg`, self))?.bytes ?? null : null
  const { layer, info, notes } = readShapefile({ dbf: bytes, cpg, name: self ? baseName(self) : 'dBase', encoding: forcedEncoding }, tr)
  addEncodingPicker(ctx)
  return { format: 'dBase', title: self ? baseName(self) : undefined, layers: [layer], info, notes }
}

// ---------------------------------------------------------------------------------------------
// KML with pictures from companion files

async function readKmlWithRefs(ctx: PreviewContext, src: string): Promise<GisDoc> {
  const { readKml, mimeOf } = await import('./gis/kml.ts')
  const self = companionFiles().length ? await locateSelf(ctx.bytes, /\.kml$/i) : undefined
  let misses = 0
  const doc = await readKml(src, ctx.tr, {
    image: async (href) => {
      const r = await readRef(href, self)
      if (!r) misses++
      return r ? { bytes: r.bytes, mime: mimeOf(r.path) } : null
    }
  })
  if (misses) {
    const off = companionControls(ctx, () => ctx.rerender?.(), { what: { ko: '그림 파일', en: 'pictures' } })
    ctx.signal.addEventListener('abort', off, { once: true })
  }
  return doc
}

// ---------------------------------------------------------------------------------------------
// QGIS projects

async function readQgisProject(ctx: PreviewContext, fileType: string): Promise<GisDoc> {
  const { bytes, tr, signal } = ctx
  const q = await import('./gis/qgis.ts')
  const proj = fileType === 'qgz' ? q.readQgz(bytes, tr) : q.readQgs(new TextDecoder().decode(bytes), tr)
  const off = companionControls(ctx, () => ctx.rerender?.(), { what: { ko: '프로젝트 데이터 파일', en: 'project data files' } })
  signal.addEventListener('abort', off, { once: true })
  const self = companionFiles().length ? await locateSelf(bytes, /\.qg[sz]$/i) : undefined

  // GeoPackages are opened once per file.
  const gpkgCache = new Map<string, Promise<GisDoc>>()
  const layers: Layer[] = []
  let loaded = 0
  for (const [i, ql] of proj.layers.entries()) {
    if (signal.aborted) break
    const base: Layer = {
      name: ql.name,
      group: ql.group.length ? ql.group : undefined,
      features: [],
      fields: [],
      crs: ql.crs,
      visible: ql.visible,
      color: paletteColor(i),
      notes: [],
      kind: 'missing',
      geomType: ql.geometry,
      source: ql.datasource.length > 120 ? ql.datasource.slice(0, 117) + '…' : ql.datasource
    }
    const missing = (reason: string) => {
      base.reason = reason
      layers.push(base)
    }
    if (ql.type !== 'vector') {
      missing(tr(`${ql.type || '?'} 레이어 (${ql.provider || '?'})는 그리지 않습니다.`, `${ql.type || '?'} layer (${ql.provider || '?'}) is not drawn.`))
      continue
    }
    if (!ql.path) {
      missing(tr(`${ql.provider || '?'} 공급자는 오프라인으로 읽을 수 없습니다.`, `The ${ql.provider || '?'} provider cannot be read offline.`))
      continue
    }
    const name = ql.path.split(/[\\/]/).pop() ?? ql.path
    const ext = /\.([a-z0-9]+)$/i.exec(ql.path)?.[1]?.toLowerCase() ?? ''
    try {
      let src: Layer | null = null
      if (ext === 'shp') {
        const main = await readRef(ql.path, self)
        if (!main) {
          missing(tr(`파일 없음: ${name}`, `File not supplied: ${name}`))
          continue
        }
        const sib = async (x: string) => (await readRef(joinRef(`${baseName(main.path)}.${x}`, main.path)))?.bytes ?? null
        const [shx, dbf, prj, cpg] = await Promise.all(['shx', 'dbf', 'prj', 'cpg'].map(sib))
        const { readShapefile } = await import('./gis/shapefile.ts')
        const r = readShapefile({ shp: main.bytes, shx, dbf, prj, cpg: cpg ?? (ql.encoding && ql.encoding !== 'System' ? new TextEncoder().encode(ql.encoding) : null), name: ql.name, encoding: forcedEncoding }, tr)
        src = r.layer
        if (!dbf) src.notes.push(tr('.dbf 없음: 속성 없이 표시', '.dbf missing: no attributes'))
      } else if (ext === 'gpkg' || ext === 'sqlite') {
        const key = ql.path.toLowerCase()
        if (!gpkgCache.has(key)) {
          gpkgCache.set(
            key,
            (async () => {
              const r = await readRef(ql.path!, self)
              if (!r) throw new GisError('missing', tr(`파일 없음: ${name}`, `File not supplied: ${name}`))
              const g = await import('./gis/gpkg.ts')
              return g.gpkgDoc(await runGpkg(r.bytes, signal, tr, g.queryGpkg), tr)
            })()
          )
        }
        let gd: GisDoc
        try {
          gd = await gpkgCache.get(key)!
        } catch (e) {
          missing((e as Error).message)
          continue
        }
        src = gd.layers.find((l) => ql.sublayer && (l.source === ql.sublayer || l.name === ql.sublayer)) ?? (ql.sublayer ? null : gd.layers[0]) ?? null
        if (!src) {
          missing(tr(`${name}에 ${ql.sublayer} 레이어가 없습니다.`, `${name} has no layer ${ql.sublayer}.`))
          continue
        }
        // copies: projection works in place, and two project layers may use the same table
        src = { ...src, features: src.features.map((f) => ({ ...f, geom: f.geom && { pts: f.geom.pts.slice(), lines: f.geom.lines.map((l) => l.slice()), polys: f.geom.polys.map((p) => p.map((r) => r.slice())) } })), overlays: src.overlays?.map((o) => ({ ...o })) }
      } else if (['geojson', 'json', 'topojson', 'kml', 'gpx'].includes(ext)) {
        const r = await readRef(ql.path, self)
        if (!r) {
          missing(tr(`파일 없음: ${name}`, `File not supplied: ${name}`))
          continue
        }
        const text = new TextDecoder().decode(r.bytes)
        let d: GisDoc
        if (ext === 'kml') d = await (await import('./gis/kml.ts')).readKml(text, tr)
        else if (ext === 'gpx') d = (await import('./gis/gpx.ts')).readGpx(text, tr)
        else if (/"type"\s*:\s*"Topology"/.test(text.slice(0, 4096))) d = (await import('./gis/geojson.ts')).readTopoJson(text, tr)
        else d = (await import('./gis/geojson.ts')).readGeoJson(text, tr)
        const pick = ql.sublayer ? d.layers.find((l) => l.name === ql.sublayer || l.source === ql.sublayer) : undefined
        src = pick ?? { ...d.layers[0], features: d.layers.flatMap((l) => l.features), fields: d.layers[0].fields }
      } else {
        missing(tr(`.${ext} 데이터는 이 미리보기에서 읽지 않습니다.`, `.${ext} data is not read by this preview.`))
        continue
      }
      const layer: Layer = {
        ...base,
        features: src.features,
        fields: src.fields,
        crs: src.crs ?? ql.crs,
        kind: src.kind === 'table' ? 'table' : 'vector',
        notes: [...src.notes],
        overlays: src.overlays,
        total: src.total,
        geomType: ql.geometry || src.geomType || layerKind(src.features)
      }
      q.applyRenderer(layer, ql.renderer, tr)
      layers.push(layer)
      loaded++
    } catch (e) {
      missing(e instanceof GisError ? e.message : tr(`읽을 수 없음: ${(e as Error).message}`, `Cannot read: ${(e as Error).message}`))
    }
  }
  const notes: string[] = []
  const nMissing = layers.filter((l) => l.kind === 'missing').length
  if (nMissing) {
    notes.push(
      loaded
        ? tr(`레이어 ${nMissing}개를 표시하지 못했습니다 (레이어 목록 참고). 📁로 프로젝트 폴더를 고르면 데이터 파일을 찾습니다.`, `${nMissing} layer(s) not shown (see the layer list). Pick the project folder with 📁 to supply their data.`)
        : tr('레이어 데이터가 없습니다. 📁로 프로젝트 폴더(데이터 포함)를 고르거나 파일을 끌어다 놓으세요.', 'No layer data supplied. Pick the project folder (with its data) with 📁 or drop the files here.')
    )
  }
  const info: [string, string][] = []
  if (proj.version) info.push(['QGIS', proj.version])
  if (proj.crs) info.push([tr('프로젝트 좌표계', 'Project CRS'), proj.crs.label])
  info.push([tr('레이어', 'Layers'), tr(`${proj.layers.length}개 (표시 ${loaded}개)`, `${proj.layers.length} (${loaded} shown)`)])
  if (proj.archive) info.push([tr('압축 내용', 'Archive'), proj.archive.join(', ')])
  if (proj.archive?.some((n) => /\.qgd$/i.test(n))) info.push(['.qgd', tr('보조 저장소(SQLite) 포함', 'auxiliary storage (SQLite) included')])
  if (self) info.push([tr('프로젝트 위치', 'Project location'), self])
  return { format: fileType === 'qgz' ? 'QGIS (.qgz)' : 'QGIS', title: proj.title, layers, info, notes, tree: proj.tree }
}
