[한국어](README.md) · [English](README.en.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [Türkçe](README.tr.md)

# File Preview for Orca

[![release](https://img.shields.io/github/v/release/hangams84/orca-file-preview)](https://github.com/hangams84/orca-file-preview/releases)
[![orca-compat](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml/badge.svg)](https://github.com/hangams84/orca-file-preview/actions/workflows/orca-compat.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

An [Orca](https://github.com/stablyai/orca) plugin that shows **read-only previews** of Office, Hangul, PDF, image, 3D, CAD,
electronics, robotics, simulation, chemistry, medical-imaging and AI-model files. It works in the Orca desktop app (Windows · macOS · Linux) and in browser/mobile clients.

- **Latest release v1.0.2** · requires Orca **1.4.248** or later (**1.4.252** or later to install from the Git URL)
- **Sandboxed, read-only, no network**: runs as `sandboxed-ui` only, with no extra capabilities and no network access, and never modifies your files.
- **Rust compute core**: decompression, image conversion and point-cloud work run in a Rust module compiled to WebAssembly (`fpcore.wasm`) ([Rust core](#rust-core)).

<a href="samples/README.md"><img src="samples/gallery/sample-shapes.pptx.jpg" width="24%" alt="PowerPoint"> <img src="samples/gallery/sample-arm.urdf.jpg" width="24%" alt="URDF robot"> <img src="samples/gallery/chem__protein.pdb.jpg" width="24%" alt="Protein (PDB)"> <img src="samples/gallery/ros-playing.jpg" width="24%" alt="ROS log"></a>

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
| Electronics | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` `.opj` `.dsn` `.olb` `.brd` `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` `.prjpcb` `.schdoc` `.schdot` `.schlib` `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | KiCad schematics and boards, SPICE simulated in the preview with waveforms, OrCAD/Allegro parts and nets, EPLAN macros and parts lists, Altium schematics, boards, libraries and projects |
| Robotics & simulation | `.urdf` `.xacro` `.sdf` `.world` `.usd` `.usda` `.usdc` `.usdz` `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | URDF robots with joint sliders, Gazebo worlds with sensors, lights and walking actors, Isaac Sim USD stages with physics, synchronized playback of ROS logs |
| Simulation & dynamics | `.mjcf` `.xml` `.slx` `.mdl` `.adm` `.rdyn` `.ttt` `.ttm` `.wbt` `.proto` | MuJoCo models with joint sliders, Simulink block diagrams, Adams, CoppeliaSim and Webots scenes, Protocol Buffers schemas, XML trees |
| Game engines | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` `.uasset` `.umap` `.uproject` `.uplugin` | Unity hierarchy, inspector, 3D layout and animations; Unreal package summary, thumbnails and actors |
| Data & AI | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` `.pcd` `.las` `.laz` `.vox` `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | AI-model operator graphs and a tensor inspector without running code; arrays and depth maps, point clouds, voxels, GIS maps with attribute tables |
| Chemistry | `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles` | Proteins and molecules in 3D (ball-and-stick, cartoon …), 2D structure drawings, docking poses, atom/residue/bond tables, formula and molecular weight |
| Medical imaging | `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd` | DICOM series, NIfTI, NRRD and MetaImage volumes in three orthogonal planes and 3D, window/level, measurements, DICOM tag table |
| 3D printing & CNC | `.gcode` `.g` `.gco` `.bgcode` `.gcode.3mf` `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | G-code toolpaths by layer in feature, speed or tool colours, a play/scrub simulation linked to the code; sliced 3MF plates; slicer projects; CNC programs (Fanuc/ISO, LinuxCNC, Sinumerik) with tools, cycles and cycle time |
| Generic inspector | All of the above · unreadable files | Format identification, size, entropy, hex dump, strings |
| **File Preview panel** | All of the above | A right-sidebar panel for big files and files outside a workspace ([Big files](#big-files)) |

**In every preview**: the dark/light theme follows Orca live, Korean/English UI, zoom with Ctrl+wheel, pinch or buttons, fit-to-width
on phones, automatic refresh when the file changes, and a clear message for damaged files.

**Text formats open straight in the preview.** Orca treats URDF, xacro, KiCad, Altium, draw.io, ASCII DXF, STEP/IGES/BREP, OBJ and the other
text 3D formats, molecule files (PDB, MOL2, SMILES …), MuJoCo, Webots and Adams models, NRRD and MetaImage headers, `.doc` files saved as RTF/HTML and XML `.xls` files as text. The plugin registers text editors for them, so they open in
the preview by default. Formats that Orca opens itself are the exception ([Limitations](#limitations)).

**G-code and CNC programs** are text too and open straight in the preview; the viewer tells them apart from OBJ and the other 3D text formats by their content.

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

<details><summary><b>Electronics</b> — SPICE · OrCAD · Allegro · KiCad · EPLAN · Altium</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| SPICE · OrCAD PSpice circuits | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Own netlist reader + ngspice 46 (WebAssembly, PSpice compatibility mode) simulating inside the preview: transient, AC (dB/phase), DC and operating-point waveforms, `.STEP PARAM/TEMP` sweeps, ngspice `.control` scripts, included libraries via 📁 or drop. Part, node, model and subcircuit tables, highlighted source. Also model libraries (`.lib`) and PSpice output (`.out`); files of other tools with these suffixes show as text |
| OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Own readers: project (`.opj`) tree and settings; Capture designs and libraries (`.dsn` `.olb`, CFB): schematics, pages, placed parts, packages (footprint, pins), symbols, strings; Allegro / OrCAD PCB boards (`.brd`, 16.x–19.0): release, units, a component placement map, nets, footprints, padstacks. Schematic wires, board outline and routing are not drawn. Specctra `.dsn` and Eagle `.brd` files are named as such |
| KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Own S-expression parser + SVG renderer (KiCad 6–10, KiCad's newstroke stroke font): schematics, boards (layer toggles, front/back flip), footprints, symbol libraries, project summary, tooltips for pads, pins and nets. With the project folder: hierarchical sheet navigation and custom drawing sheets |
| EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Own 7z (LZMA/LZMA2) and ZIP reader: EDZ part data, pictures and PDF documents, **macro graphics** (PXF: lines, arcs, curves, text, per variant), project backups with properties, page descriptions, **parts list**, pictures and contents tree, link files + the 📁 project folder (`.edb`) |
| Altium Designer schematics | `.schdoc` `.schdot` `.schlib` | Own record reader (binary and ASCII save formats) + SVG renderer: sheet with border and title block, wires, buses, net labels, power ports, ports, sheet symbols, components in every part and display mode, pins, parameters, notes and embedded images. Click a component for its inspector; components (BOM) and nets tables. Libraries: symbol list, part and display-mode switch, pins table. With the project folder, sheet symbols open their sub-sheets |
| Altium Designer boards · libraries | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | Own reader: 2D board with layer list and toggles, front/back flip — tracks, arcs, pads (round, rectangular, octagonal, rounded, slots), vias, fills, poured regions, texts, board outline and cut-outs. Click a component, pad or track for details and net highlight; components and nets tables. Footprint libraries with a pads table. Integrated libraries: symbols, parameters and linked footprints |
| Altium Designer projects | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Project overview: documents by kind, parameters, variants, output groups, hierarchy (from `.PrjPcbStructure` or the sheets); with 📁 the documents open in the preview. Output jobs, structure caches and harness definitions as tables |

</details>

<details><summary><b>Robotics & simulation</b> — URDF/xacro · Gazebo SDFormat · OpenUSD · ROS logs</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| Robot descriptions (ROS) | `.urdf` `.xacro` | Own XML reader + xacro processor (ROS 2 xacro 2.x rules, safe expression evaluator without eval) + three.js: kinematic tree, primitive shapes, origins and materials, all six joint types, limits, mimic, joint sliders, visual/collision/frame/joint-axis toggles. Also opens `.urdf.xacro`. Meshes and `xacro:include` files load from companion files |
| Gazebo worlds and models (SDFormat) | `.sdf` `.world` | Own SDFormat 1.4–1.11 reader + the robot scene (three.js): worlds with many models, `<include>` (merge too), nested models, frames, `relative_to` and `placement_frame`, primitives (cone too), meshes, polylines, heightmaps and roads, materials (PBR metal and specular workflows, Gazebo/* materials), all nine joint types (ball, universal, screw, gearbox too). **Sensors** drawn by kind (camera, depth, RGB-D, thermal, segmentation and logical camera frustums, lidar fans with their vertical layers, sonar cone, IMU, GNSS, altimeter, magnetometer, force-torque and contact markers) with a sensor table (type, rate, topic, noise, link); **lights** (directional rays, spot cones, point ranges) with a light table; world settings (physics profiles, gravity, magnetic field, atmosphere, wind, scene, geodetic origin, the GUI camera as the opening view); **actors** walking their scripted trajectories (play, time slider); populations (grid, random, uniform, linear; 1,000 clones stay responsive); saved `<state>` poses; inertia toggle (centre of mass + equivalent box); plugin parameter tree; Gazebo Classic vs Gazebo Sim detection; a searchable contents tree linked to the 3D selection; a count of elements not drawn. Chemistry SD files open through the [field menu](#field-menu), binary `.sdf` files as file info |
| OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | three.js USD loader (incl. binary USDC) + own USDA parser and stage composition (sublayers, references, payloads, variants): 3D view (upAxis, metersPerUnit), prim tree with search, physics (articulations, rigid bodies, colliders, joint limits, drives, PhysX), stage metadata; external layers and textures via 📁 |
| ROS logs (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Own readers: ROS 1 bag (uncompressed, bz2 and lz4 chunks), MCAP (lz4 and zstd chunks; ros1, CDR, JSON and Protobuf messages), ROS 2 rosbag2 SQLite (pre-Iron bags without stored definitions are decoded with built-in message definitions). Panels by message type: time-series charts of numeric fields, image, compressed image and depth playback (H.264 via WebCodecs), LaserScan, PointCloud2 in 3D, path and odometry trajectories, OccupancyGrid maps, tf tree, log and message tables. **Synchronized playback** on one timeline (play, step, speed, seek; clicking a chart or table row seeks). The File Preview panel reads by range and opens bags of several GB. Message definitions are read in `.msg` form and as ROS 2 IDL; whole-file zstd `.db3.zstd` and `.mcap.zstd` are decompressed in memory (up to 2 GiB). Multi-GB bags: the [Large File extension](https://github.com/hangams84/orca-file-preview-largefile-extention) writes a summary MCAP under 45 MB (whole-duration overview, time window, topic selection, split rosbag2 folders merged) that opens in this preview |

</details>

<details><summary><b>Simulation & dynamics</b> — MuJoCo · Simulink · Adams · RecurDyn · CoppeliaSim · Webots · Protocol Buffers · XML</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| MuJoCo (MJCF) | `.mjcf` `.xml` | Own MJCF reader + the robot scene (three.js): body tree, defaults and classes (`<default>`), every geom type, `<include>`, meshes and textures via 📁, joint sliders, keyframes, actuator, sensor, tendon, equality and contact tables. Nothing is simulated |
| MATLAB Simulink | `.slx` `.mdl` | Own reader (SLX packages, text MDL): block diagrams as SVG, subsystem navigation with a breadcrumb, block inspector (parameters), solver settings, thumbnail. Stateflow charts are listed, not drawn. Nothing in the model runs |
| Adams | `.adm` | Own Adams/Solver dataset reader: parts, markers, joints, motions and forces, GRAPHICS shapes in 3D, joint sliders and tables. Expressions (`FUNCTION=`) are not evaluated. Adams View binaries (`.bin` in the File Preview panel) show file facts only |
| RecurDyn | `.rdyn` | File facts only (container, version strings, embedded pictures): the layout is not published |
| CoppeliaSim | `.ttt` `.ttm` | Own reader: header facts, object tree, thumbnail, shape meshes where they can be recovered. Joints are shown as fixed frames |
| Webots | `.wbt` `.proto` | Own reader + the robot scene: scene tree, joints with limits, devices (cameras, lidars, sensors), DEF/USE, local PROTOs expanded via 📁, missing or web PROTOs as labelled placeholder boxes. PROTO template code is not run |
| Protocol Buffers · XML | `.proto` `.xml` | Protocol Buffers schema tree (package, messages, fields, oneofs, enums, services); a generic XML element tree with search. Other formats with the same suffix: [field menu](#field-menu) |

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

<details><summary><b>Chemistry</b> — PDB/PDBQT · MOL2 · MDL molfile/SD · SMILES</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| PDB · PDBQT | `.pdb` `.pdbqt` | Own reader: models, chains, HELIX/SHEET secondary structure, bonds from CONECT records or atom distances, B-factors. PDBQT: partial charges, AutoDock atom types, torsion tree, Vina poses with their binding affinity. Binary Microsoft debug-symbol `.pdb` files show file facts |
| MOL2 | `.mol2` | Tripos MOL2 with several molecules: atom types, partial charges, bond orders, residues |
| MDL molfile · SD file | `.mol` `.sdf` | V2000 and V3000 molfiles, SD files with data items (record table). `.sdf` is told apart from Gazebo SDFormat with the [field menu](#field-menu) |
| SMILES | `.smi` `.smiles` | Own SMILES parser with a 2D structure layout (coordinates generated) |

**Views**: 3D (ball-and-stick, sticks, spacefill, wire, cartoon; colour by element, chain, residue, secondary structure, B-factor, charge or
torsion branch; hover or click an atom for its details; distance measurement), 2D SVG structure, sortable tables (records/poses, atoms,
residues, chains, bonds, properties), info (Hill formula, molecular weight, counts, charge).

</details>

<details><summary><b>Medical imaging</b> — DICOM · NIfTI · NRRD · MetaImage</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| DICOM | `.dcm` | Own reader: explicit and implicit VR, big endian, deflated, sequences, private tags, character sets (Korean too), multi-frame and enhanced objects. Transfer syntaxes decoded: uncompressed (LE, BE), deflated, RLE lossless, JPEG baseline, JPEG lossless (JPEG 2000, JPEG-LS, HTJ2K and MPEG show the header and a message). Series assembled from the 📁 folder in slice-position order (series picker), DICOMDIR tree. The File Preview panel also opens `DICOMDIR` and extension-less DICOM files |
| NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, every datatype, sform/qform orientation, 4D/5D. The File Preview panel also opens `.hdr`/`.img` pairs (NIfTI, ANALYZE 7.5) |
| NRRD | `.nrrd` `.nhdr` | Attached and detached data (`.nhdr` + its data file via 📁); raw, gzip, bzip2, ascii and hex encodings |
| MetaImage | `.mha` `.mhd` | Single-file `.mha`; `.mhd` + its `.raw`/`.zraw` data file (via 📁) |

**Views**: three orthogonal planes, a single plane, or 2×2 with 3D (slices or a rotatable MIP); linked crosshair; window/level with presets
(from the file, CT brain, abdomen, lung, bone, mediastinum, auto, full); colormaps; zoom and pan; value under the pointer with LPS/RAS mm;
orientation letters; time slider; distance measurement; info (dimensions, spacing, orientation, histogram); a searchable tag table
(2,434-tag dictionary). The samples are synthetic phantoms; no patient data.

</details>

<details><summary><b>3D printing & CNC</b> — G-code · binary G-code · sliced 3MF · CNC programs</summary>

| Format | Extensions | Engine · what you see |
| --- | --- | --- |
| G-code (3D printers) | `.gcode` `.g` `.gco` | Own interpreter: G0/G1, G2/G3 arcs (I/J and R), absolute and relative positions and extrusion (G90/G91, M82/M83, G92), inch/mm, firmware retraction (G10/G11), tool changes. Layers from slicer comments or Z; features from the slicer comments (PrusaSlicer, Cura, Simplify3D and Bambu Studio/OrcaSlicer styles). Colour by feature, speed, layer height, width, extruder, fan, temperature or layer; travel toggle; layer range sliders; play/scrub simulation with the code listing linked both ways (click a line or the toolpath); embedded thumbnails (PNG, JPG, QOI), slicer settings and statistics |
| Binary G-code | `.bgcode` | Own reader for the binary G-code format: heatshrink and MeatPack decoding, CRC check, metadata and thumbnails; drawn like G-code |
| Sliced 3MF | `.gcode.3mf` | The G-code of each plate (`Metadata/plate_N.gcode`) with a plate picker, plate pictures and filament colours from the slice info |
| CNC programs | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Own interpreter with dialect detection: Fanuc/ISO (O numbers, M98/M99 subprograms, macro variables with IF/GOTO/WHILE, canned cycles G73/G81–G89 expanded, lathe programs), LinuxCNC (o-word subroutines and loops, numbered and named parameters, expressions), Sinumerik (R parameters, DEF variables, IF/FOR/WHILE/REPEAT, CR= arcs, TRANS/ROT frames, CYCLE81–89 expanded, other cycles as markers). Rapids and cuts in their own colours, arcs in G17/G18/G19, work offsets, inch/mm, tool list with a colour per tool, machining extents, cycle time, highlighted code listing, scrubber, and a warning for every word that is not drawn. A `.nc` file that is NetCDF data shows its dimensions, variables and attributes |

**Slicer projects** (`.3mf` from Bambu Studio, OrcaSlicer and PrusaSlicer; the row under 3D & CAD): plates with their beds (plate picker, all plates), objects with their parts, modifiers, negative parts and support blockers, extruder assignment and painted colours (the dominant filament of each triangle), filaments, a print-settings summary and plate thumbnails. 3MF Production Extension files (components in `3D/Objects/*.model`) are assembled. `.mpt` has no single documented owner: it is read as an ISO G-code program and the dialect comes from the content. CNC cycle times assume a rapid rate of 5,000 mm/min.

</details>

### Field menu

When several fields use the same suffix, the preview opens the field the content suggests and offers the others in the toolbar's
**Field** select. Your choice is remembered per file.

- `.sdf`: Robotics · Gazebo SDFormat / Chemistry · MDL SD file
- `.xml`: MuJoCo MJCF / URDF / Gazebo SDFormat / XML tree
- `.proto`: Webots PROTO / Protocol Buffers schema
- `.mdl`: Simulink model / other (a Source-engine model and the like: file facts)
- `.bin` (File Preview panel): AI model weights / Adams View binary

## Big files

Orca hands a plugin editor **at most 50 MB** of a file (images and PDFs are exempt; plugins cannot change this; see
[stablyai/orca#46775](https://github.com/stablyai/orca/issues/46775)). Open larger files in the File Preview panel or with the separate
Large File extension.

| Where | Size | How |
| --- | --- | --- |
| Orca editor tab | up to 50 MB | the file is opened as is |
| **File Preview panel** (right sidebar) | up to 1 GB · any size for ranged formats (ROS bags, AI models) | the same renderers; only the needed byte ranges are read |
| [Large File extension](https://github.com/hangams84/orca-file-preview-largefile-extention) (separate plugin) | several GB | writes a preview of at most 45 MB (summary MCAP, simplified 3D …) and opens it |

G-code and CNC programs open at any size in the File Preview panel: the file is read in ranges, short continuing moves are merged, and the code listing keeps the first 50,000 and the last 20,000 lines.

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
| Altium | `.PrjPcb` → schematics, boards and libraries open in the preview; sheet symbols open their sub-sheets; hierarchy from `.PrjPcbStructure` |
| SolidWorks | **3D assembly** from the stored placements (2015+ files need no part files; 2014 files use the part files you provide) |
| EPLAN | Macros drawn (`.ema` `.emp`, macros inside `.edz`); `.elk` + `.edb` folder → project properties, pages, parts list |
| Medical imaging | DICOM series folder → a volume stacked by slice position, with a series picker (up to 1 GB); the data files of `.mhd`, `.nhdr` and `.hdr` (`.raw` `.zraw` `.img` …) |
| Simulation (MuJoCo · Webots) | MJCF `<include>` files, meshes (STL, OBJ) and texture images; local Webots PROTO files replace the placeholder boxes |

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
# A specific version: https://github.com/hangams84/orca-file-preview#v1.0.2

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
  - Altium Designer: the formats are undocumented; the readers follow public format descriptions and were tested on synthetic samples made by a script and 671 public files (no errors). Not drawn: 3D bodies and a 3D view, unpoured polygon outlines, and schematic objects of newer record kinds (counted in a note). ASCII PCB files are not supported, and nets are worked out per sheet (no connectivity across the hierarchy).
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
  - Gazebo SDFormat: joint angles in `<state>` are not applied, actor skeleton animations are not played (actors move along their
    trajectories only), and DEM heightmaps are not read. Lights in the file are drawn but do not light the 3D view. Models at Fuel and
    other web URIs are listed, never fetched.
  - Chemistry: secondary structure comes only from HELIX/SHEET records (no DSSP). The 2D layout of cage structures is approximate.
    Beyond 1.5 million PDB atoms, 50,000 SD records or 100,000 SMILES lines, only the first part is read, and the preview says so.
  - Medical imaging: oblique volumes are shown in the nearest orthogonal planes. DICOM series are capped at 1 GB, and `.nii.gz` files over
    1 GB are refused. JPEG 2000, JPEG-LS, HTJ2K and MPEG DICOM show the header only.
  - Simulation & dynamics: no model is simulated. Simulink Stateflow charts are only listed, Webots PROTO templates are not run, and
    Adams View binaries (`.bin`) and RecurDyn (`.rdyn`) show file facts only. CoppeliaSim joints are shown as fixed frames; the `.ttt`/`.ttm`
    layout was reverse-engineered from the open-source library and has not been checked against files saved by CoppeliaSim.
  - 3D printing & CNC: cutter radius compensation (G41/G42), rotary axes and lathe roughing cycles (G70–G76, other Sinumerik cycles) are not computed; the programmed path or a marker is drawn, with a warning. Painted 3MF triangles show their dominant colour, not the painted pattern inside them. Encrypted binary G-code is not drawn; Heidenhain programs: lines and circles only.
- **Test coverage**: mobile clients were tested with the browser harness (phone profiles, WebKit, older-engine mode), not on physical devices.
  The MuJoCo, Simulink, Adams, RecurDyn, CoppeliaSim and Webots readers were tested only with synthetic samples made by scripts, not yet
  with files saved by those tools. The chemistry and medical-imaging samples are synthetic too (the medical images are phantoms, no patient data).

</details>

## Compatibility (CI)

Orca **1.4.248** or later; installing from the Git URL requires **1.4.252** or later. The compatibility CI installs each Orca release
fresh on Ubuntu, macOS and Windows, installs the plugin and tests it. It runs on every push of plugin changes and every Monday,
and each run also tests the newest Orca release and adds it to the tested list (`.github/orca-versions.json`). Its results table (Orca version × OS) is kept in one place only,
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
