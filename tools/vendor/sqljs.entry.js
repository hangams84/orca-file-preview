// sql.js (MIT, SQLite compiled to WebAssembly): reads GeoPackage (.gpkg) files in a module worker
// (renderers/gis/gpkg-worker.js). The WebAssembly binary is copied beside it as vendor/sqljs.wasm and
// handed over as `wasmBinary`, so nothing is fetched by the library itself.
export { default } from 'sql.js/dist/sql-wasm-browser.js'
