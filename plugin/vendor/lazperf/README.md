# laz-perf (LAZ decompression)

- `../lazperf.js` is the Emscripten glue of the npm package [laz-perf](https://www.npmjs.com/package/laz-perf)
  **0.0.7** (`lib/worker/laz-perf.js`), bundled unchanged into an ES module by `tools/build-vendor.mjs`
  (entry `tools/vendor/lazperf.entry.js`). `laz-perf.wasm` is the package's `lib/worker/laz-perf.wasm`, unchanged.
  - Source code: https://github.com/hobuinc/laz-perf
- **Licence:** Apache License 2.0 (`LICENSE.txt`).
- Used by `editor/renderers/pointcloud/worker.js` to read `.laz` point clouds. The glue builds no code from strings
  (no `new Function`), so it runs under Orca's frame policy; the `.wasm` is fetched by the worker and passed in as
  `wasmBinary`.
