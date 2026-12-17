// GeoPackage (.gpkg) reading off the main thread: SQLite through sql.js (vendor/sqljs.js + sqljs.wasm, MIT).
// Reads the GeoPackage tables (gpkg_contents, gpkg_geometry_columns, gpkg_spatial_ref_sys, tile matrices),
// then the rows of each feature/attribute table (geometry blobs are decoded on the main thread,
// renderers/gis/wkb.ts) and the tiles of one zoom level per tile table. Module worker; plain JavaScript.
//
// in:  { bytes: ArrayBuffer, wasm: URL of vendor/sqljs.wasm, maxRows, only?: table name }
// out: { result: {...} } | { error: message }
import initSqlJs from '../../../vendor/sqljs.js'

let SQL = null

self.onmessage = async (e) => {
  const { bytes, wasm, maxRows, only } = e.data
  let db = null
  try {
    if (!SQL) {
      const res = await fetch(wasm)
      if (!res.ok) throw new Error(`SQLite engine download failed: HTTP ${res.status}`)
      SQL = await initSqlJs({ wasmBinary: new Uint8Array(await res.arrayBuffer()) })
    }
    db = new SQL.Database(new Uint8Array(bytes))
    self.postMessage({ result: read(db, maxRows, only) })
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) })
  } finally {
    try {
      db && db.close()
    } catch {
      // ignore
    }
  }
}

function all(db, sql, params) {
  const st = db.prepare(sql)
  try {
    if (params) st.bind(params)
    const rows = []
    while (st.step()) rows.push(st.getAsObject())
    return rows
  } finally {
    st.free()
  }
}

function hasTable(db, name) {
  return all(db, "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ?", [name]).length > 0
}

const q = (name) => '"' + String(name).replace(/"/g, '""') + '"'

function read(db, maxRows, only) {
  // Throws "file is not a database" for non-SQLite input.
  const master = all(db, "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') ORDER BY name")
  const pragma = (p) => {
    try {
      const r = db.exec(`PRAGMA ${p}`)
      return r[0] ? r[0].values[0][0] : null
    } catch {
      return null
    }
  }
  const out = {
    applicationId: pragma('application_id'),
    userVersion: pragma('user_version'),
    tables: master.map((m) => m.name),
    contents: [],
    srs: [],
    layers: [],
    tiles: [],
    isGpkg: hasTable(db, 'gpkg_contents')
  }
  if (!out.isGpkg) return out
  out.contents = all(db, 'SELECT * FROM gpkg_contents')
  if (hasTable(db, 'gpkg_spatial_ref_sys')) {
    const cols = all(db, "SELECT name FROM pragma_table_info('gpkg_spatial_ref_sys')").map((r) => r.name)
    const extra = cols.includes('definition_12_063') ? ', definition_12_063' : ''
    out.srs = all(db, `SELECT srs_name, srs_id, organization, organization_coordsys_id, definition${extra} FROM gpkg_spatial_ref_sys`)
  }
  const geomCols = hasTable(db, 'gpkg_geometry_columns') ? all(db, 'SELECT * FROM gpkg_geometry_columns') : []
  for (const c of out.contents) {
    if (only && c.table_name !== only) continue
    const type = String(c.data_type || '').toLowerCase()
    if (type === 'features' || type === 'attributes') {
      const gc = geomCols.find((g) => String(g.table_name).toLowerCase() === String(c.table_name).toLowerCase())
      const info = all(db, `SELECT name, type FROM pragma_table_info(${quoteLit(c.table_name)})`)
      if (!info.length) {
        out.layers.push({ table: c.table_name, error: 'table missing' })
        continue
      }
      const geomName = gc ? gc.column_name : null
      const attrCols = info.filter((i) => i.name !== geomName)
      const total = all(db, `SELECT count(*) AS n FROM ${q(c.table_name)}`)[0].n
      const sel = [...(geomName ? [q(geomName)] : []), ...attrCols.map((i) => q(i.name))].join(', ')
      const st = db.prepare(`SELECT ${sel || '*'} FROM ${q(c.table_name)} LIMIT ${Math.max(0, maxRows | 0)}`)
      const geoms = []
      const rows = []
      try {
        while (st.step()) {
          const v = st.get()
          if (geomName) {
            const g = v.shift()
            geoms.push(g instanceof Uint8Array ? g : null)
          }
          rows.push(v)
        }
      } finally {
        st.free()
      }
      out.layers.push({
        table: c.table_name,
        dataType: type,
        identifier: c.identifier,
        description: c.description,
        lastChange: c.last_change,
        srsId: gc ? gc.srs_id : c.srs_id,
        geomColumn: geomName,
        geomType: gc ? gc.geometry_type_name : null,
        z: gc ? gc.z : 0,
        m: gc ? gc.m : 0,
        columns: attrCols.map((i) => ({ name: i.name, type: i.type })),
        rows,
        geoms,
        total
      })
    } else if (type === 'tiles' || type === '2d-gridded-coverage') {
      out.tiles.push(readTiles(db, c))
    }
  }
  return out
}

function quoteLit(s) {
  return "'" + String(s).replace(/'/g, "''") + "'"
}

function readTiles(db, c) {
  const t = { table: c.table_name, identifier: c.identifier, srsId: c.srs_id, matrices: [], tiles: [], zoom: null, count: 0 }
  try {
    const set = all(db, 'SELECT * FROM gpkg_tile_matrix_set WHERE table_name = ?', [c.table_name])[0]
    if (set) t.set = { minX: set.min_x, minY: set.min_y, maxX: set.max_x, maxY: set.max_y, srsId: set.srs_id }
    t.matrices = all(db, 'SELECT zoom_level, matrix_width, matrix_height, tile_width, tile_height, pixel_x_size, pixel_y_size FROM gpkg_tile_matrix WHERE table_name = ? ORDER BY zoom_level', [c.table_name])
    const counts = all(db, `SELECT zoom_level AS z, count(*) AS n FROM ${q(c.table_name)} GROUP BY zoom_level ORDER BY zoom_level`)
    t.count = counts.reduce((a, r) => a + r.n, 0)
    t.levels = counts
    // The most detailed level that stays small; else the coarsest level when it is small enough.
    let pick = null
    for (const r of counts) if (r.n <= 64) pick = r.z
    if (pick == null && counts.length && counts[0].n <= 256) pick = counts[0].z
    if (pick != null && t.set) {
      t.zoom = pick
      const st = db.prepare(`SELECT tile_column, tile_row, tile_data FROM ${q(c.table_name)} WHERE zoom_level = ?`)
      try {
        st.bind([pick])
        while (st.step()) {
          const [col, row, data] = st.get()
          if (data instanceof Uint8Array) t.tiles.push({ col, row, data })
        }
      } finally {
        st.free()
      }
    }
  } catch (err) {
    t.error = String((err && err.message) || err)
  }
  return t
}
