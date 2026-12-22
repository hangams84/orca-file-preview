# Third-party software

`vendor/` bundles these libraries (built by `tools/build-vendor.mjs` in the repository). Each keeps
its own license; the license texts are included in the bundles' trailing comments
(`legalComments: 'eof'`) and in the projects' repositories.

| File | Project | Version | License |
| --- | --- | --- | --- |
| `vendor/pdf.js`, `vendor/pdf.worker.min.js`, `vendor/pdf-assets/` | [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | 6.5.438 | Apache-2.0 |
| `vendor/docx.js` | [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) | 0.4.1 | Apache-2.0 |
| `vendor/docx.js` (bundled dependency) | [JSZip](https://github.com/Stuk/jszip) | 3.10.x | MIT (dual MIT / GPL-3.0; used under MIT) |
| `vendor/sheet.js` | [SheetJS Community Edition](https://sheetjs.com) (`xlsx`) | 0.20.3 | Apache-2.0 |
| `vendor/purify.js` | [DOMPurify](https://github.com/cure53/DOMPurify) | 3.4.17 | Apache-2.0 (dual Apache-2.0 / MPL-2.0; used under Apache-2.0) |
| `vendor/zip.js` | [fflate](https://github.com/101arrowz/fflate) | 0.8.3 | MIT |
| `vendor/zstd.js` | [fzstd](https://github.com/101arrowz/fzstd) Zstandard decompressor, for ROS 2 bags (MCAP chunks, rosbag2 messages) | 0.1.1 | MIT (© 2020 Arjun Barrett) |
| `vendor/fpcore/fpcore.wasm` (its zstd decoder) | A Rust port of fzstd's decoder (rust/fpcore/src/zstd.rs in the repository), compiled into File Preview's compute core | fzstd 0.1.1 | MIT (fzstd's licence and copyright, as `vendor/zstd.js` above) |
| `vendor/metafile.js` | [rtf.js](https://github.com/tbluemel/rtf.js) — WMFJS only (WMF → SVG) | 3.0.9 | MIT |
| `vendor/tiff.js` | [UTIF.js](https://github.com/photopea/UTIF.js) (`utif`) | 3.1.0 | MIT |
| `vendor/tiff.js` (bundled dependency) | [pako](https://github.com/nodeca/pako) | 1.0.x | MIT (dual MIT / Zlib) |
| `vendor/three.js` | [three.js](https://github.com/mrdoob/three.js) (core subset incl. primitive geometries and Raycaster, loaders STL/OBJ/MTL/PLY/GLTF/3MF/FBX/COLLADA/DRACO, OrbitControls, RoomEnvironment, BufferGeometryUtils) | 0.179.1 | MIT |
| `vendor/three.js` (bundled dependency of the 3MF/FBX loaders) | [fflate](https://github.com/101arrowz/fflate) (copy shipped in three.js) | 0.8.x | MIT |
| `vendor/meshopt.js` | [meshoptimizer](https://github.com/zeux/meshoptimizer) decoder (copy shipped in three.js) | three 0.179.1 | MIT |
| `vendor/occt/occt-import-js.js`, `vendor/occt/occt-import-js.csp.js` (modified copy), `vendor/occt/occt-import-js.wasm` | [occt-import-js](https://github.com/kovacsv/occt-import-js) (OpenCascade Technology compiled to WebAssembly) | 0.0.23 | LGPL-2.1 (occt-import-js); OCCT: LGPL-2.1 with the Open CASCADE exception. Shipped unchanged, plus `occt-import-js.csp.js`, a modified copy in which two `new Function` code-generation calls are swapped for closures (CSP, see `vendor/occt/README.md`); licence texts in `vendor/occt/license.*.txt`; see `vendor/occt/README.md` |
| `vendor/draco/draco_decoder.js` | [Draco](https://github.com/google/draco) glTF decoder, asm.js build (copy shipped in three.js) | three 0.179.1 | Apache-2.0 |
| `vendor/delaunator.js` | [Delaunator](https://github.com/mapbox/delaunator) (Delaunay triangulation, for the SolidCraft B-rep tessellation) | 5.1.0 | ISC (text below) |
| `vendor/delaunator.js` (bundled dependency) | [robust-predicates](https://github.com/mourner/robust-predicates) | 3.0.3 | Unlicense (public domain) |
| `vendor/ngspice/ngspice.js`, `vendor/ngspice/ngspice.wasm` | [ngspice](https://ngspice.sourceforge.io/) circuit simulator, release 46, compiled to WebAssembly by `tools/spice/build-ngspice.sh` (Emscripten 4.0.10) | 46 | Modified BSD (BSD-3-Clause); its parameter-expression code (`numparam`) and KLU solver are LGPL-2.1-or-later, the Sparse solver MIT-style, `ndev` public domain. Shipped as separate, replaceable files with `license.ngspice.txt`, `BUILD.txt` (source commit) and `README.md`; XSPICE (with its GPL code model) is not built |
| `vendor/usd.js`, `vendor/usd-crate.js` | [three.js](https://github.com/mrdoob/three.js) USD loader: `USDComposer.js` and `USDCParser.js` from r187 (built from `tools/vendor/three-usd/`, sharing `vendor/three.js`) | 0.187.0 | MIT (© 2010–2025 three.js authors) |
| `vendor/lazperf.js`, `vendor/lazperf/laz-perf.wasm` | [laz-perf](https://github.com/hobuinc/laz-perf) LASzip decoder (WebAssembly build, unchanged), for `.laz` point clouds | 0.0.7 | Apache-2.0 (text in `vendor/lazperf/LICENSE.txt`) |
| `vendor/sqljs.js`, `vendor/sqljs.wasm` | [sql.js](https://github.com/sql-js/sql.js) (SQLite compiled to WebAssembly), for GeoPackage files | 1.17.0 | MIT; SQLite itself is public domain |
| `vendor/proj4.js` | [proj4js](https://github.com/proj4js/proj4js) coordinate transformations, with its bundled [wkt-parser](https://github.com/proj4js/wkt-parser) 1.9.0 and [mgrs](https://github.com/proj4js/mgrs) 1.0.0, for map data | 2.23.0 | MIT (© 2014 Mike Adair, Richard Greenwood, Didier Richard, Stephen Irons, Olivier Terral, Calvin Metcalf, and contributors) |
| `vendor/agpsd.js` | [ag-psd](https://github.com/Agamnentzar/ag-psd) Photoshop .psd/.psb reader (reading only; used by `editor/renderers/adobe/psd-worker.js`) | 34.2.6 | MIT (© 2016 Agamnentzar) |
| `vendor/agpsd.js` (bundled dependencies) | [pako](https://github.com/nodeca/pako) 2.1.0, [base64-js](https://github.com/beatgammit/base64-js) 1.5.1 | — | MIT (pako dual MIT / Zlib) |
| `vendor/libheif/libheif.js`, `vendor/libheif/libheif.wasm` | [libheif-js](https://github.com/catdad-experiments/libheif-js) (Emscripten build of [libheif](https://github.com/strukturag/libheif) with the [libde265](https://github.com/strukturag/libde265) HEVC decoder), HEIC/HEIF fallback decoder when the browser has none | 1.23.7 | LGPL-3.0 (libheif, libde265). Shipped unchanged as separate, replaceable files loaded at run time in a Web Worker (not bundled or linked into the plugin code); licence text in `vendor/libheif/LICENSE`; how to replace it in `vendor/libheif/README.md` |

`vendor/pdf-assets/cmaps/` and `vendor/pdf-assets/standard_fonts/` come from `pdfjs-dist` and carry
their own notices (Adobe CMap resources under the BSD-3-Clause license; Foxit/Liberation fonts under
their respective licenses), included in those folders where provided by the package.

The SolidWorks and EPLAN readers (`editor/renderers/prop/`) bundle no third-party code. The LZMA / LZMA2
decoder is written from the LZMA specification in the public-domain LZMA SDK (Igor Pavlov). The SolidWorks
container and display-mesh layouts follow the facts documented at
[blussyya/sldprt-format-research](https://github.com/blussyya/sldprt-format-research) (CC BY-SA 4.0 notes;
no text or code copied). EDZ and EPLAN project structure were read from public files (see
`docs/evidence/prop/README.md`).
The SolidCraft reader (`editor/renderers/solidcraft/`) bundles no SolidCraft code. The `.sc` package layout,
the document JSON, the model-cache and native B-rep records (`SCBREP05`, `SCMESH01/02`, `SCCOPY01`) were read from
SolidCraft's public format documentation and source ([tangency-labs/solidcraft](https://github.com/tangency-labs/solidcraft),
MIT OR Apache-2.0) and checked against files written by its command-line tool; the B-rep is meshed here with
Delaunator.

The SPICE reader and waveform plot (`editor/renderers/spice/`) are written for this plugin; only the simulation
engine (ngspice, above) is third-party. OrCAD PSpice syntax follows Cadence's public PSpice reference; no Cadence
code or libraries are included.

The OrCAD readers (`editor/renderers/orcad/`) bundle no third-party code. The Capture container layout follows
[OpenOrCadParser](https://github.com/Werni2A/OpenOrCadParser) (MIT) documentation; the Allegro board layout follows the
format notes of KiCad's Allegro importer (`pcbnew/pcb_io/allegro/FORMAT.md`). No KiCad (GPL) source code is included;
public boards were used only for testing and are not distributed.

The OpenUSD stage composition, prim tree and physics summary (`editor/renderers/usd/`) are written for this plugin around
the three.js USD loader above; the USDA parser is our own. Sample stages are written by Pixar's `usd-core` (Modified
Apache 2.0) in `tools/usd/make-usd-samples.py`; it is not shipped.

The Unity and Unreal Engine readers (`editor/renderers/unity/`, `editor/renderers/unreal/`) bundle no third-party code.
The Unreal package layout follows the public format notes of open-source readers such as UAssetAPI and CUE4Parse (MIT);
no code from them is included. No Unity or Epic Games assets are included; all samples are synthetic.

The point-cloud and voxel readers (`editor/renderers/pointcloud/`, `editor/renderers/voxel/`) are written for this plugin.
`editor/renderers/pointcloud/colormap.ts` holds 33 sampled stops of the Turbo colour map (© Google LLC, Apache-2.0) and of
Viridis (matplotlib, CC0); the MagicaVoxel default palette values come from three.js `VOXLoader` (MIT). `sample.laz` was
written with laspy 2.7.0 (BSD-2-Clause) and lazrs 0.9.0 (MIT), which are not shipped.

The map readers (`editor/renderers/gis/`: GeoJSON, TopoJSON, KML/KMZ, GPX, shapefile/dBase, GeoPackage geometry, QGIS
projects) are written for this plugin; only SQLite (sql.js) and proj4js above are third-party. The map has no basemap
(the preview has no network); all sample features are fictional.

The DDS, HEIC/HEIF and DNG readers (`editor/renderers/raster/`) are written for this plugin; only libheif (above) is
third-party. The BC7/BC6H partition and interpolation tables in `raster/bc.ts` (and in its Rust port, compiled into
`vendor/fpcore/fpcore.wasm`) follow Pillow's `BcnDecode.c`, which is public domain (CC0 1.0). Pillow and pillow-heif are used only by `tools/raster/` to write the samples and test vectors;
they are not shipped.

### Delaunator licence (ISC)

```
ISC License

Copyright (c) 2026, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## Data embedded in source files

| File | Content | Source | License |
| --- | --- | --- | --- |
| `editor/renderers/kicad/newstroke.ts` | Subset of the **newstroke** stroke font (KiCad's default font): Latin, Latin Extended, Greek, Cyrillic, arrows, math and technical symbols (1,788 glyphs). The CJK glyphs (derived from Source Han Sans, OFL-1.1) are **not** included. | Glyph data by Vladimir Uryvaev and KiCad contributors, as converted to JavaScript by [KiCanvas](https://github.com/theacodes/kicanvas) (`src/kicad/text/newstroke-glyphs.ts`, MIT, © 2023 Alethea Katherine Flowers); extracted by `tools/kicad/extract-newstroke.mjs` | Newstroke: CC0 1.0 (per the font's own README); KiCanvas conversion: MIT |
| `editor/renderers/medical/dicom-dict.ts` | DICOM data dictionary subset: tag, VR and keyword of 2,434 elements (groups used by images, series and DICOMDIR, plus the 50xx/60xx repeating groups) and the names of 363 UIDs (transfer syntaxes, SOP classes) | The DICOM Standard, PS3.6 Data Dictionary (NEMA), as tabulated by [pydicom](https://github.com/pydicom/pydicom) 3.0.2 (`pydicom/_dicom_dict.py`, `pydicom/_uid_dict.py`); extracted by `tools/medical/gen-dicom-dict.py` | DICOM Standard: free to use (NEMA); pydicom tables: MIT, © 2008-2024 Darcy Mason and pydicom contributors |

The KiCad preview's stroke-font layout (`editor/renderers/kicad/font.ts`) follows KiCanvas's port of KiCad's
`STROKE_FONT` (MIT). No KiCad (GPL) source code is included; KiCad file formats are read from their public
documentation and from files written by KiCad.

## 2D CAD preview (`editor/renderers/cad2d/`)

No third-party code. The DXF, W2D/DWF and XPS/DWFx readers are written for this plugin from the published format
descriptions (Autodesk DXF reference; the WHIP!/DWF stream layout as documented with Autodesk's DWF Toolkit — no
Toolkit code is used; Ecma-388/XPS). The AutoCAD colour index and the DWF default colour map are generated from
their published construction rules. Text uses the device's own fonts. ezdxf (MIT) and fontTools (MIT) are used only
by `tools/` to generate test drawings and reference renders; they are not shipped.

