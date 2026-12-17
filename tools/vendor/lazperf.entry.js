// laz-perf 0.0.7 (Apache-2.0, https://github.com/hobuinc/laz-perf): the LASzip decoder compiled to WebAssembly,
// for the point-cloud preview (editor/renderers/pointcloud/worker.js). Its Emscripten glue (the worker build) is
// CommonJS; this entry turns it into an ES module. The .wasm is copied beside it as vendor/lazperf/laz-perf.wasm (with its licence)
// by tools/build-vendor.mjs and handed to the factory as `wasmBinary` (no eval, no blob: scripts).
export { default } from 'laz-perf/lib/worker/laz-perf.js'
