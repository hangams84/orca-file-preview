# Third-party notices — File Preview Large File Extension

File Preview Large File Extension is licensed under the **MIT License** (see [`LICENSE`](LICENSE)). It
ships the following third-party work, unmodified except where noted. Nothing is downloaded at run
time.

## pdf-lib 1.17.1 — MIT

- What: PDF page-range splitting in the worker (`vendor/pdf-lib/pdf-lib.esm.min.js`, the package's own
  minified ES build; `pdf-lib.esm.min.d.ts` is a hand-written type stub for the functions used)
- Copyright © 2019 Andrew Dillon
- Source: <https://github.com/Hopding/pdf-lib> (npm `pdf-lib@1.17.1`)
- Licence: MIT — [`vendor/pdf-lib/LICENSE.md`](vendor/pdf-lib/LICENSE.md)

The pdf-lib build bundles these libraries:

| Library | Licence | Copyright |
|---|---|---|
| tslib | 0BSD | © Microsoft Corporation |
| pako | MIT (zlib port; zlib licence for the original C code) | © 2014-2017 Vitaly Puzrin and Andrei Tuputcyn; zlib © 1995-2013 Jean-loup Gailly and Mark Adler |
| @pdf-lib/standard-fonts | MIT | © 2019 Andrew Dillon; font metrics © Adobe Systems Incorporated |
| @pdf-lib/upng | MIT | © 2017 Photopea |

## jpeg-js 0.4.4 — BSD-3-Clause (decoder part Apache-2.0)

- What: JPEG decoding and encoding for the built-in image downscaler and the Office image rewrite
  (`vendor/jpeg-js/decoder.cjs`, `vendor/jpeg-js/encoder.cjs`; the package's `lib/decoder.js` and
  `lib/encoder.js`, renamed to `.cjs` so Node loads them as CommonJS inside an ES module package)
- Copyright © 2014 Eugene Ware — [`vendor/jpeg-js/LICENSE`](vendor/jpeg-js/LICENSE) (BSD-3-Clause)
- The decoder derives from pdf.js: Copyright 2011 Mozilla Foundation, licensed under the Apache
  License, Version 2.0 — [`vendor/jpeg-js/LICENSE-Apache-2.0.txt`](vendor/jpeg-js/LICENSE-Apache-2.0.txt).
  Its notice is kept at the top of `decoder.cjs`.
- The encoder derives from Adobe's AS3 JPEG encoder: Copyright © 2008 Adobe Systems Incorporated,
  BSD-3-Clause; its notice is kept at the top of `encoder.cjs`.
- Source: <https://github.com/jpeg-js/jpeg-js> (npm `jpeg-js@0.4.4`)

## fzstd 0.1.1 — MIT

- What: Zstandard decompression for ROS bags (zstd-compressed MCAP chunks, rosbag2 `.db3` messages and
  whole `.db3.zstd` / `.mcap.zstd` files) when Node's own `zlib` Zstandard is missing
  (`vendor/fzstd/fzstd.js`, the package's `esm/index.mjs` renamed; `fzstd.d.ts` is its `lib/index.d.ts`)
- Copyright © 2020 Arjun Barrett
- Source: <https://github.com/101arrowz/fzstd> (npm `fzstd@0.1.1`)
- Licence: MIT — [`vendor/fzstd/LICENSE`](vendor/fzstd/LICENSE)
- `vendor/fpcore/fpcore.wasm` (File Preview's compute core) contains a Rust port of fzstd's decoder
  (`rust/fpcore/src/zstd.rs` in the File Preview repository), under the same licence and copyright

## occt-import-js 0.0.23 — LGPL-2.1

- What: the built-in STEP/IGES/BREP reader, Open CASCADE compiled to WebAssembly
  (`vendor/occt/occt-import-js.cjs`, `vendor/occt/occt-import-js.wasm`; the package's
  `dist/occt-import-js.js` renamed to `.cjs`, otherwise unmodified)
- Copyright © Viktor Kovacs
- Source: <https://github.com/kovacsv/occt-import-js> (npm `occt-import-js@0.0.23`)
- Licence: GNU Lesser General Public License v2.1 —
  [`vendor/occt/license.occt-import-js.txt`](vendor/occt/license.occt-import-js.txt)

## Open CASCADE Technology (inside occt-import-js) — LGPL-2.1 with exception

- What: the geometry kernel compiled into `occt-import-js.wasm`
- Copyright © Open CASCADE SAS
- Source: <https://github.com/Open-Cascade-SAS/OCCT>, <https://dev.opencascade.org/>
- Licence: GNU Lesser General Public License v2.1 with the Open CASCADE exception —
  [`vendor/occt/license.occt.txt`](vendor/occt/license.occt.txt)

### LGPL: replacing the library

The LGPL-covered files are loaded at run time as separate files and are not combined with the
plugin's own code. To use a modified or newer build, replace `vendor/occt/occt-import-js.cjs` and
`vendor/occt/occt-import-js.wasm` with your own build of occt-import-js (same exported
`occtimportjs()` factory); the plugin loads them through `worker/lib/occt.ts`. The corresponding
source is at the links above, tag `v0.0.23`.

## External programs (not shipped)

FreeCAD (LGPL-2.0+), Blender (GPL-2.0+), LibreOffice (MPL-2.0), FFmpeg (LGPL-2.1+/GPL-2.0+ depending on
the build) and KiCad (GPL-3.0+) are **not** included. When they are installed, the plugin runs them as
separate programs with argument lists; their licences apply to those programs, not to this plugin.
