# libheif-js (HEIC / HEIF decoding)

- `libheif.js` and `libheif.wasm` come from the npm package [libheif-js](https://www.npmjs.com/package/libheif-js)
  **1.23.7** (folder `libheif-wasm/`), **unchanged**. `tools/build-vendor.mjs` copies them from `node_modules/libheif-js/`.
  - libheif-js source: https://github.com/catdad-experiments/libheif-js (Emscripten build of libheif).
  - libheif source: https://github.com/strukturag/libheif (version 1.23.x); it includes the libde265 HEVC decoder
    (https://github.com/strukturag/libde265).
- **Licence:** GNU Lesser General Public License 3.0 (libheif and libde265); the full text is in `LICENSE`.
- **How it is used:** the File Preview code does not link or bundle this library. When the browser cannot decode a
  HEIC/HEIF picture itself (Chromium/Electron cannot; Safari can), `editor/renderers/raster/heif-worker.js` starts a
  classic Web Worker, loads `libheif.js` with `importScripts`, hands it `libheif.wasm` and asks it to decode. Only the
  public JavaScript API (`HeifDecoder`, `HeifImage.display`) is used.
- **Replacing the library:** both files are separate and replaceable. To use another build (a newer libheif, or one
  you compiled yourself), put a compatible `libheif.js` (an Emscripten `MODULARIZE` build exposing a global `libheif`
  factory with the libheif-js API) and its `libheif.wasm` in this folder. Nothing else needs to change.
- The glue code contains no `eval`/`new Function`, so it runs unchanged under the plugin frame's Content Security
  Policy; the WebAssembly is passed in as bytes (`wasmBinary`), never fetched by the library itself.
