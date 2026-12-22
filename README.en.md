[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An [Orca](https://github.com/stablyai/orca) plugin that shows **read-only previews** of Office, Hangul, PDF, image, 3D, CAD,
electronics, robotics and AI-model files. It works in the Orca desktop app (Windows · macOS · Linux) and in browser/mobile clients.

- **Latest release v1.0.1** · requires Orca **1.4.248** or later (**1.4.252** or later to install from the Git URL)
- **Sandboxed, read-only, no network**: runs as `sandboxed-ui` only, with no extra capabilities and no network access, and never modifies your files.
- **Rust compute core**: decompression, image conversion and point-cloud work run in a Rust module compiled to WebAssembly (`fpcore.wasm`) ([Rust core](#rust-core)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF robot"> <img src="samples/gallery/sample.kicad_pcb.jpg" width="24%" alt="KiCad PCB"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS log"></a>

Screenshots of every format are in the [sample gallery](samples/README.md).

## Quick start

With Orca **1.4.252** or later:

1. Open **Settings** → **Plugins**.
2. Choose **Add plugin** → **From a Git URL…**.
3. Paste `https://github.com/hangams84/orca-file-preview.git` into **Repository URL**, then click **Continue** → **Install**.
4. Review the access Orca shows (sandboxed UI only) and click **Enable plugin**.

Command line: `orca plugin install https://github.com/hangams84/orca-file-preview`

Screenshot guide, executables and scripts, updating and removing: [Install · update · remove](#install--update--remove)

## Supported formats

| Field | Extensions | What you see |
| --- | --- | --- |
| Documents | `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.hwp` `.hwpx` `.pdf` `.html` `.htm` `.xhtml` `.csv` `.tsv` `.txt` `.log` | Word, PowerPoint, Excel, Hangul and PDF as laid out; web pages with scripts blocked; sortable tables; text with encoding detection |
| Images & graphics | `.gif` `.bmp` `.svg` `.psd` `.psb` `.ai` `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` `.dds` `.heic` `.heif` `.dng` | Photoshop and GIMP layers composited with a layer tree, Illustrator artboards, DDS textures, HEIC photos, DNG raw development |
| Diagrams | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | draw.io and Visio pages as SVG, page picker, pan and zoom, links |
| 3D & CAD | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` `.dxf` `.dwf` `.dwfx` `.dwg` `.dwt` `.sc` `.solidcraft` `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | 3D models to orbit and zoom, STEP assemblies with part lists, layered 2D drawings, SolidWorks and SolidCraft models (DWG is a separate plugin) |
| Electronics | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | KiCad schematics and boards, SPICE simulated in the preview with waveforms, OrCAD/Allegro parts and nets, EPLAN macros and parts lists |
| Robotics & simulation | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | URDF robots with joint sliders, Gazebo worlds, Isaac Sim USD stages with physics, synchronized playback of ROS logs |
| Game engines | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity hierarchy, inspector, 3D layout and animations; Unreal package summary, thumbnails and actors |
| Data & AI | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | AI-model operator graphs and a tensor inspector without running code; arrays and depth maps, point clouds, voxels, GIS maps with attribute tables |
| Generic inspector | All of the above · unreadable files | Format identification, size, entropy, hex dump, strings |
| **File Preview panel** | All of the above | A right-sidebar panel for big files and files outside a workspace ([Big files](#big-files)) |

**In every preview**: the dark/light theme follows Orca live, Korean/English UI, zoom with Ctrl+wheel, pinch or buttons, fit-to-width
on phones, automatic refresh when the file changes, and a clear message for damaged files.

**Text formats open straight in the preview.** Orca treats URDF, xacro, KiCad, draw.io, ASCII DXF, STEP/IGES/BREP, OBJ and the other
text 3D formats, `.doc` files saved as RTF/HTML and XML `.xls` files as text. The plugin registers text editors for them, so they open in
the preview by default. Formats that Orca opens itself are the exception ([Limitations](#limitations)).

### Details by format

<details><summary><b>Documents</b> — Word · PowerPoint · Excel · Hangul · PDF · web · tables · text</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| Word | `.docx` `.doc` | docx-preview · own OLE/CFB parser (detects `.doc` files saved as RTF, HTML or DOCX) |
| PowerPoint | `.pptx` `.ppt` | Own OOXML renderer · own PPT record parser |
| Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, formula fallback, virtual scrolling) |
| Hangul | `.hwp` `.hwpx` | HWP 5 and HWPX (OWPML), rendered with the line layout saved by Hangul. Distribution-protected files, password-protected files and HWP 3 files show a notice |
| PDF | `.pdf` | pdf.js (lazy rendering, Korean CMaps, password prompt) |
| Web | `.html` `.htm` `.xhtml` | DOMPurify + sandboxed iframe (scripts never run) |
| Tables | `.csv` `.tsv` | Own RFC 4180 parser (encoding and delimiter detection, sorting, filtering) |
| Text | `.txt` `.log` | Encoding detection (UTF-8/16, EUC-KR and more), line numbers, word wrap |

</details>

<details><summary><b>Images & graphics</b> — images · Photoshop · Illustrator · GIMP · textures · photos · raw</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| Images | `.gif` `.bmp` `.svg` | Browser decoder (SVG scripts blocked, selectable background) |
| Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + own compositing: composite image, layer tree (groups, masks, clipping, blend modes; toggling visibility recomposites), text layer contents, colour mode (RGB, CMYK, Lab, greyscale, indexed), bit depth, resolution, ICC name. AI: PDF-compatible files render their artboards with pdf.js, PostScript AI shows its embedded preview, XMP (fonts, swatches). An AI file Orca hands over as text shows what survived and offers to reopen the original file |
| GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Own XCF reader (all versions, RLE/zlib, 8–32-bit and float, indexed, greyscale): layer compositing (GIMP layer modes, masks, groups), layer tree with visibility toggles, info. Compressed XCF (own gzip/bzip2/xz decoding), ORA layer stacks. Brushes (GBR, GIH, VBR), patterns (PAT), gradients (GGR) and palettes (GPL) drawn with tables |
| Textures · photos · raw | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7 (BC6H HDR tone-mapped), uncompressed and float formats, mipmaps, cube maps, arrays, volumes, channel views. HEIC/HEIF: the browser decoder or libheif (WebAssembly, LGPL, a separate replaceable file): grids, rotation, alpha, auxiliary images, depth maps, EXIF. DNG: embedded preview and raw development (uncompressed, lossless JPEG, deflate; linearization, white balance, colour matrix, demosaic), EXIF |

</details>

<details><summary><b>Diagrams</b> — draw.io · Visio</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| Diagrams | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Own SVG renderer: draw.io (compressed and multi-page files, built-in shapes, connectors, styles, HTML labels sanitized with DOMPurify), Visio (master and style-sheet inheritance, every Geometry row, groups, connectors, text formatting, fill patterns, gradients, themes, EMF/WMF pictures, background pages). Page picker, pan, zoom, fit, dark canvas, links |

</details>

<details><summary><b>3D & CAD</b> — 3D models · STEP/IGES · DXF/DWF · DWG · SolidCraft · SolidWorks</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| 3D models | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, orbit, zoom, pan, touch, Draco and meshopt, parsing in a Web Worker). OBJ `.mtl` files and textures, glTF external `.bin` files and images, and DAE/FBX/3MF textures load from companion files (📁 or drop) |
| CAD (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): assemblies, part list, colors, tessellation quality setting. `.stpz` is gzip-compressed STEP |
| 2D CAD drawings | `.dxf` `.dwf` `.dwfx` | Own Canvas 2D renderer: DXF (ASCII and binary, R12–2018+, blocks, dimensions, hatches, MTEXT, Korean text), DWF (W2D streams, sheets, thumbnail fallback), DWFx (XPS pages, embedded fonts). Layer list, model/layout (viewport)/sheet picker, light/dark background, info bar. DXF external references (xrefs) and IMAGE entities load from companion files (xref layers appear as `XREF\|layer`) |
| AutoCAD drawings (separate plugin) | `.dwg` `.dwt` | **File Preview DWG** — [separate repository](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, installed on its own (Git URL `https://github.com/hangams84/orca-file-preview-dwg.git`, source in [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas: model/layouts, layers, blocks, Korean text, dimensions, hatches |
| SolidCraft designs | `.sc` `.solidcraft` | Own reader: feature timeline, sketches (SVG) and parameters of `.sc` packages (ZIP) and JSON designs; the 3D model from the saved display meshes, or meshed here from the exact B-rep (planes, cylinders, cones, spheres, tori, NURBS) with body colours. A design saved without its model shows its timeline and says SolidCraft rebuilds it |
| SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Own container reader (OLE/CFB for 2014 and earlier, the 2015+ format): stored preview pictures, the part's display mesh in 3D, **3D assembly** (stored placements + meshes, or part files given with 📁), properties, configurations, referenced files, feature names, save history |

</details>

<details><summary><b>Electronics</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| SPICE · OrCAD PSpice circuits | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Own netlist reader + ngspice 46 (WebAssembly, PSpice compatibility mode) simulating inside the preview: transient, AC (dB/phase), DC and operating-point waveforms, `.STEP PARAM/TEMP` sweeps, ngspice `.control` scripts, included libraries via 📁 or drop. Part, node, model and subcircuit tables, highlighted source. Also model libraries (`.lib`) and PSpice output (`.out`); files of other tools with these suffixes show as text |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Own readers: project (`.opj`) tree and settings; Capture designs and libraries (`.dsn` `.olb`, CFB): schematics, pages, placed parts, packages (footprint, pins), symbols, strings; Allegro / OrCAD PCB boards (`.brd`, 16.x–19.0): release, units, a component placement map, nets, footprints, padstacks. Schematic wires, board outline and routing are not drawn. Specctra `.dsn` and Eagle `.brd` files are named as such |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Own S-expression parser + SVG renderer (KiCad 6–10, KiCad's newstroke stroke font): schematics, boards (layer toggles, front/back flip), footprints, symbol libraries, project summary, tooltips for pads, pins and nets. With the project folder: hierarchical sheet navigation and custom drawing sheets |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Own 7z (LZMA/LZMA2) and ZIP reader: EDZ part data, pictures and PDF documents, **macro graphics** (PXF: lines, arcs, curves, text, per variant), project backups with properties, page descriptions, **parts list**, pictures and contents tree, link files + the 📁 project folder (`.edb`) |

</details>

<details><summary><b>Robotics & simulation</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · ROS logs</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| Robot descriptions (ROS) | `.urdf` `.xacro` | Own XML reader + xacro processor (ROS 2 xacro 2.x rules, safe expression evaluator without eval) + three.js: kinematic tree, primitive shapes, origins and materials, all six joint types, limits, mimic, joint sliders, visual/collision/frame/joint-axis toggles. Also opens `.urdf.xacro`. Meshes and `xacro:include` files load from companion files |
| Gazebo worlds and models (SDFormat) | `.sdf` `.world` | Own SDFormat 1.4–1.11 reader + the robot scene (three.js): worlds with many models, `<include>`, lights, nested models, frames and `relative_to`, primitives, meshes, polylines, heightmaps, materials (PBR), all nine joint types (ball, universal, screw, gearbox too), sensor and camera gizmos, plugin list. Chemical SDF (MDL) files show as text, binary `.sdf` files as file info |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | three.js USD loader (incl. binary USDC) + own USDA parser and stage composition (sublayers, references, payloads, variants): 3D view (upAxis, metersPerUnit), prim tree with search, physics (articulations, rigid bodies, colliders, joint limits, drives, PhysX), stage metadata; external layers and textures via 📁 |
| ROS logs (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Own readers: ROS 1 bag (uncompressed, bz2 and lz4 chunks), MCAP (lz4 and zstd chunks; ros1, CDR, JSON and Protobuf messages), ROS 2 rosbag2 SQLite (pre-Iron bags without stored definitions are decoded with built-in message definitions). Panels by message type: time-series charts of numeric fields, image, compressed image and depth playback (H.264 via WebCodecs), LaserScan, PointCloud2 in 3D, path and odometry trajectories, OccupancyGrid maps, tf tree, log and message tables. **Synchronized playback** on one timeline (play, step, speed, seek; clicking a chart or table row seeks). The File Preview panel reads by range and opens bags of several GB. Message definitions are read in `.msg` form and as ROS 2 IDL; whole-file zstd `.db3.zstd` and `.mcap.zstd` are decompressed in memory (up to 2 GiB). Multi-GB bags: the [Large File extension](https://github.com/hangams84/orca-file-preview-largefile-extention) writes a summary MCAP under 45 MB (whole-duration overview, time window, topic selection, split rosbag2 folders merged) that opens in this preview |

</details>

<details><summary><b>Game engines</b> — Unity · Unreal Engine</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Own Unity YAML reader: hierarchy with inspector, 3D layout of transforms (built-in primitives, material colours, prefab instances), materials, animation curve plots, state machine diagram, `.meta` importer settings, binary SerializedFile header/types/objects, package file tree with preview images and contained assets that open in place; real meshes from FBX, OBJ, DAE and glTF model files (📁 or inside the package; sub-mesh chosen by the `.meta` fileID) |
| Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Own package reader (UE4 and UE5 editor-saved files): package summary, thumbnails, names/imports/exports tables, actors in a level, soft references, asset registry; project/plugin descriptors (modules, plugins). Cooked packages and IoStore are reported only |

</details>

<details><summary><b>Data & AI</b> — AI models · NumPy · point clouds · voxels · maps/GIS</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| AI models (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | Own pickle interpreter that **never runs code**: state_dict, whole pickled modules, TorchScript, torch.export, Lightning checkpoints, legacy pickles, safetensors. Seven views (**operator graph**, module tree, layer table, parameter map, inferred architecture diagram, **tensor inspector**, checkpoint info) and SVG/PNG/JSON/Markdown export. The File Preview panel reads files in byte ranges, so it opens multi-GB files as well as bin and pkl files recognized by content |
| AI models (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | Shown in the same views: operator graphs for ONNX, TFLite and Keras, GGUF metadata and quantized tensor values (Q4_K and more), HDF5 and NumPy arrays. ONNX external data via the 📁 folder |
| NumPy data views | `.npy` `.npz` | Depth maps and 2-D arrays as colour-mapped images (value range, 0/NaN as invalid, hover readout); RGB(A) images; N×3+ point clouds; D×H×W voxels with a cut slider and slices (next to the tensor views) |
| Point clouds | `.pcd` `.las` `.laz` (and point-only `.ply`) | Own PCD (ascii, binary, binary_compressed) and LAS 1.0–1.4 readers + laz-perf (WebAssembly): colour by RGB, elevation, intensity, ASPRS class, return number, GPS time or extra fields; point size; header, VLRs, CRS and field statistics; large clouds subsampled uniformly |
| Voxels | `.vox` | MagicaVoxel: voxel meshes with hidden faces culled; palette, scene placements, materials and layers |
| Map / GIS data | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Own readers + proj4 (coordinate systems) + sql.js (GeoPackage): vector map by layer (pan/zoom, graticule, scale bar), attribute popup on click, sortable and filterable attribute table, GPX elevation profile, Korean CRSs (EPSG:5186 …), CP949 attributes, QGIS project layers and styles. Shapefile side files and QGIS data via 📁. No basemap (no network) |

</details>

## Big files

Orca hands a plugin editor **at most 50 MB** of a file (images and PDFs are exempt; plugins cannot change this; see
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). Open larger files in the File Preview panel or with the separate
Large File extension.

| Where | Size | How |
| --- | --- | --- |
| Orca editor tab | up to 50 MB | the file is opened as is |
| **File Preview panel** (right sidebar) | up to 1 GB · any size for ranged formats (ROS bags, AI models) | the same renderers; only the needed byte ranges are read |
| [Large File extension](https://github.com/hangams84/orca-file-preview-largefile-extention) (separate plugin) | several GB | writes a preview of at most 45 MB (summary MCAP, simplified 3D …) and opens it |

STEP files can also be compressed with gzip and opened as `.stpz` (STEP usually shrinks 5–8×): `gzip -c model.step > model.stpz`.

### File Preview panel

Open the **File Preview** panel in the right sidebar and use "Open file…", "Open folder…" or drag and drop: the file is shown with the
same renderers, without Orca's 50 MB editor limit (only the renderers' own limits apply, up to 1 GB), and files outside a workspace work
too. Files opened together serve as companion files. The panel needs no extra permissions.

## Companion files (📁 or drop)

Orca hands an editor only the file you opened. Pick a folder with the 📁 toolbar button (hold Shift to pick individual files) or drop
files onto the preview, and the plugin reads them inside its sandboxed frame:

| Preview | What a folder or dropped files add |
| --- | --- |
| Robot (URDF/xacro) | Meshes (STL, DAE with textures, OBJ with `.mtl`, glTF) replace the placeholders while the joint pose stays; `xacro:include` is resolved (`$(find pkg)`, relative, nested). SDF: `<include>` models (`model://`, relative paths, `model.config`) and heightmap images. Fuel and other web URIs are listed, never fetched |
| 3D | OBJ materials and textures, glTF external `.bin` files and images, DAE textures |
| CAD drawing (DXF) | External references (xrefs) inserted as `XREF\|layer`, IMAGE entities drawn |
| KiCad | Sub-sheet navigation with per-instance references, `.kicad_pro` → schematic and board, custom `.kicad_wks` |
| SolidWorks | **3D assembly** from the stored placements (2015+ files need no part files; 2014 files use the part files you provide) |
| EPLAN | Macros drawn (`.ema` `.emp`, macros inside `.edz`); `.elk` + `.edb` folder → project properties, pages, parts list |

## Install · update · remove

### In the Orca app (recommended)

Follow the four steps of the [Quick start](#quick-start) (Orca **1.4.252** or later). Step-by-step guide with screenshots:
[docs/install-guide/en.md](docs/install-guide/en.md)

<!-- install-guide-thumbs -->
<a href="docs/install-guide/en.md"><img src="docs/install-guide/en/05-from-git-url.png" width="32%" alt="5"><img src="docs/install-guide/en/08-install.png" width="32%" alt="8"><img src="docs/install-guide/en/10-enable.png" width="32%" alt="10"></a>

For `.dwg` and `.dwt`, install `https://github.com/hangams84/orca-file-preview-dwg.git` the same way.

### From the command line

```sh
# Install the latest version from GitHub (Orca 1.4.252+). Orca prints the requested access and an approval fingerprint.
orca plugin install https://github.com/hangams84/orca-file-preview
orca plugin install https://github.com/hangams84/orca-file-preview --approve <fingerprint>
# A specific version: https://github.com/hangams84/orca-file-preview#v1.0.1

# Or from a local folder
orca plugin install ./plugin
```

### Executables and scripts

Download them from [GitHub Releases](https://github.com/hangams84/orca-file-preview/releases). You need a computer with Orca 1.4.248 or
later installed and launched at least once; no administrator rights are required. Every installer shows the access Orca asks you to
approve and approves it only after you confirm.

| OS | Executable | Scripts (zip or tar.gz package) |
| --- | --- | --- |
| Windows 10/11 | `FilePreviewSetup-<version>.exe` (menu: install · update · uninstall · status) | `installer\windows\install.cmd` |
| macOS | `File-Preview-Setup-<version>-macos.zip` → *File Preview Setup.app* | `installer/macos/Install File Preview.command` |
| macOS · Linux | `sh file-preview-setup-<version>.run [install\|update\|uninstall\|status]` | `sh installer/linux/install.sh` (Linux) |

- The executables are unsigned. If Windows SmartScreen blocks one, choose *More info* → *Run anyway*; on macOS, Control-click → *Open* to get past Gatekeeper.
- Orca 1.4.248–1.4.251 lack `plugin install`, so the installers register the folder as a development plugin with `plugin dev load`; do not delete that folder.
- The installers refuse Windows 7/8 with a clear message, since Orca needs Windows 10 or later.

All options: [installer/README.md](installer/README.md)

### Update and uninstall

| Installed with | Update | Uninstall |
| --- | --- | --- |
| Orca app · CLI (find the key with `orca plugin list`) | `orca plugin update <key>` | `orca plugin uninstall <key>` |
| Executables | `FilePreviewSetup-<version>.exe` menu or `/update` · `file-preview-setup-<version>.run update` · *File Preview Setup.app* on macOS | the same, with `/uninstall` · `uninstall` |
| Scripts | `installer\windows\update.cmd` · macOS `Update File Preview.command` · `sh installer/linux/update.sh` | `uninstall.cmd` · `Uninstall File Preview.command` · `sh installer/linux/uninstall.sh` |

Updating a Git URL install moves it to the latest version tag. The executables and scripts check this repository's latest GitHub
release, download the package, verify its SHA-256 and reinstall after your approval; the previous version is kept. `--check`
(Windows: `-Check`) only checks, without installing.

## Rust core

File Preview's compute-heavy kernels — decompression such as LZ4, zstd, bzip2 and xz, texture and image conversion, point clouds — run
in a Rust module compiled to WebAssembly, `fpcore.wasm` (source in `rust/`). File Preview and the Large File extension share the same module.

- Every kernel keeps its TypeScript version as a fallback, and both must produce identical output (checked with `node tools/rust-parity.mjs`).
- Kernel list and benchmarks: [docs/rust-core.md](docs/rust-core.md)

## Limitations

- **50 MB editor limit**: Orca hands a plugin editor at most 50 MB of a file. Open larger files in the [File Preview panel](#file-preview-panel)
  or with the Large File extension ([Big files](#big-files)). The plugin itself accepts up to 1 GB.
- **Formats that open in Source first**: Orca opens `.txt` `.csv` `.tsv` `.html` `.htm` itself, so its Source view comes first. Pick the
  preview with the view toggle at the top right of the tab.
- **Text that is not UTF-8 (EUC-KR …)**: Orca hands it over decoded as UTF-8, so characters turn into �. Choose the same file with
  **Open the original file…** in the notice above the preview, or open it in the [File Preview panel](#file-preview-panel), to see it in its own encoding.
- **CAD engine size**: STEP files opened with OpenCascade top out at roughly 200 MB in practice.

<details><summary>More: encodings, CAD measurements, what is not drawn per format, test coverage</summary>

- **Text files that are not UTF-8**: Orca's editor tab treats a file without a NUL byte in its first 8 KB as text and hands it over
  decoded as UTF-8. In `.txt` `.csv` `.html` `.dxf` (R12) files saved as EUC-KR (CP949), Shift_JIS and the like, the characters become �
  at that point and the plugin cannot recover them. **Save as UTF-8…** (desktop) writes a UTF-8 copy (CSV with the BOM Excel needs,
  HTML with its charset declaration changed; not DXF, which must keep its code page). On the command line:
  `iconv -f CP949 -t UTF-8 in.csv > out.csv` · PowerShell 7: `Get-Content in.csv -Encoding 949 | Set-Content out.csv -Encoding utf8BOM`.
- **CAD engine size**: OpenCascade (32-bit WebAssembly, up to 4 GB of memory). Measured on synthetic assemblies with many parts:
  61 MB in 1.5 min · 189 MB in 14 min · 343 MB does not finish within 30 min · 412 MB runs out of memory.
- **What is not drawn**:
  - EPLAN: schematic pages (EPLAN's own binary object store, `.eod`/`.eox`) and symbol library graphics.
  - SolidWorks: exact B-rep geometry and drawing views are not redrawn; the stored pictures are shown instead. Hidden and
    suppressed components are listed, not drawn.
  - draw.io: stencil libraries that are not bundled (`mxgraph.aws4.*` and others) appear as dashed boxes labeled with the stencil
    name; remote pictures show a placeholder.
  - Visio: formulas are not evaluated (the stored values are used). Binary `.vsd` is not supported (a clear message is shown).
  - DWF: a sheet with drawing commands the reader cannot handle shows the package's stored thumbnail and a notice.
  - DWG (separate plugin): 3D solids and regions (ACIS), raster image content, OLE objects and xrefs are not drawn; they are
    listed in a note.
  - ROS: XCDR2/PL_CDR encodings, IDL unions, maps and `@mutable` types, and ROS 1 bag v1.2 show a notice instead. Charts sample at most 8,000 points per topic.
  - Office: charts and SmartArt in PPTX and cell styles in spreadsheets are simplified; spreadsheets show the first 20,000
    rows. Equations, charts and OLE objects in `.hwp` show as labeled boxes.
- **Test coverage**: mobile clients were tested with the browser harness (phone profiles, WebKit, older-engine mode), not on physical devices.

</details>

## Compatibility (CI)

Orca **1.4.248** or later; installing from the Git URL requires **1.4.252** or later. The compatibility CI installs each Orca release
fresh on Ubuntu, macOS and Windows, installs the plugin and tests it. Its results table (Orca version × OS) is kept in one place only,
the Korean README: [Orca compatibility (CI)](README.md#ci-matrix).

### Tests by operating system

A fresh install of the real Orca (1.4.258), then plugin install → validation → unit tests → every fixture mounted → renders captured.

| Environment | Run | Result |
| --- | --- | --- |
| Ubuntu 22.04 / 24.04 / 26.04 | `bash tools/platform-test/run-docker.sh 22.04 24.04 26.04` (Docker on WSL2 or Linux, Xvfb) | 9/9 · 9/9 · 9/9 (26.04.1, Orca 1.4.277) |
| macOS 15 (arm64) | GitHub Actions `platform-macos` workflow (`gh workflow run platform-macos --ref ci/macos-orca`) | 12/12 |
| Windows 11 | `node tools/verify.mjs --round <n>` (installed Orca app) | 10/10 |

Evidence: `docs/evidence/platforms/` (summary.md, contact-sheet.png, captures, logs)

## Development

```sh
npm ci
npm run vendor                 # bundle third-party libraries into plugin/vendor
node tools/build-rust.mjs      # rust/fpcore → plugin/vendor/fpcore and largefile-plugin/vendor/fpcore (needs rustup)
node tools/rust-parity.mjs     # check that the Rust kernels and their TypeScript fallbacks give identical output
orca plugin dev load plugin --approve <fingerprint>
npm run typecheck
node tools/harness/run.mjs --only docx,pdf --profiles desktop-dark,mobile-light
node tools/verify.mjs --round <n> && node tools/build-docs.mjs
node tools/check-readmes.mjs   # check the language bar, links and format tables of all 11 READMEs
```

### Repository layout

```text
plugin/            the shipped plugin (orca-plugin.json, editor/, panel/, vendor/)
rust/              the Rust compute core fpcore (built to WebAssembly by tools/build-rust.mjs)
largefile-plugin/  source of the Large File extension (MIT, separate plugin)
dwg-plugin/        source of File Preview DWG (GPL-3.0-or-later, separate plugin)
installer/         installer scripts for Windows · macOS · Linux
samples/           test fixtures and the sample gallery (tools/make-samples.py and others)
tools/harness/     browser harness with an Orca-like CSP and a mock host (Playwright)
tools/verify.mjs   verification round runner (tsc, validate, unit tests, 4 harness profiles, fuzz, Orca app captures)
docs/              development and verification docs (README.md, index.html, evidence/, release-notes/, rust-core.md)
```

Verification records and screenshots: [docs/README.md](docs/README.md) · [docs/index.html](docs/index.html). Changes:
[CHANGELOG.md](CHANGELOG.md).

## License

This project is licensed under the MIT License ([LICENSE](LICENSE)). Bundled libraries keep their own licenses:
[plugin/THIRD_PARTY_NOTICES.md](plugin/THIRD_PARTY_NOTICES.md).
**File Preview DWG** for `.dwg` and `.dwt` is a separate plugin under GPL-3.0-or-later and is not part of this MIT plugin.
The Large File extension is a separate MIT plugin.
