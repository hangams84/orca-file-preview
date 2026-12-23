# Changelog

All notable changes per release. Each release on GitHub carries its verification results
(`docs/release-notes/<tag>.md`) and SHA-256 checksums for every file.

## [Unreleased]

### Added
- **Altium Designer: `.SchDoc` `.SchDot` `.SchLib` `.IntLib` `.PcbDoc` `.PcbLib` `.PcbDot` `.PrjPcb` `.LibPkg` `.OutJob` `.PrjPcbStructure` `.Harness`.** Own readers, no Altium software needed.
  - Schematics (binary and ASCII save formats, sheet templates): the sheet with border and title block, wires, buses, bus entries, junctions, net labels, power ports, ports, off-sheet connectors, no-ERC marks, sheet symbols, text frames, notes and embedded images; components in every part and display mode, pins with names, numbers and symbols. Click a component for its inspector (library reference, description, parameters, footprint and other model links, pins with their nets); components (BOM) and nets tables; nets are highlighted.
  - Schematic and integrated libraries: symbol list with a filter, part and display-mode switches, pins and parameters; integrated libraries add the stored parameters and open the linked footprints.
  - Boards and footprint libraries: a 2D board with the layer stack, layer toggles and quick views, front/back flip, tracks, arcs, pads (round, rectangular, octagonal, rounded, slotted holes), vias, fills, poured regions, texts, outline and cut-outs; click a component, pad or track for details and net highlight; components and nets tables.
  - Projects: documents by kind, parameters, variants, output groups and the sheet hierarchy. With the project folder (📁 or drop) the sheets, boards and libraries open inside the preview, and sheet symbols open their sub-sheets. Output jobs, project structure caches and harness definitions show as tables.
  - Samples in `samples/altium/` written by `tools/make-altium-samples.mjs` (synthetic, generic names), unit tests, and the interaction harness `tools/harness/altium-interact.mjs` (Chromium and WebKit).
- **3D printing and CNC.** G-code (`.gcode` `.g` `.gco`), binary G-code (`.bgcode`), sliced 3MF (`.gcode.3mf`) and CNC programs (`.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc`) open in a toolpath viewer: layers, feature/speed/height/width/tool/fan/temperature colours, travel toggle, layer range, a play/scrub simulation linked both ways to the code listing, thumbnails, slicer settings, statistics and tool changes. CNC programs are read with dialect detection (Fanuc/ISO with subprograms, macros and canned cycles; LinuxCNC o-words and parameters; Sinumerik R parameters, control structures, frames and drilling cycles), with tools, machining extents, cycle time and a warning for every word that is not drawn. A `.nc` file that is NetCDF data shows its header and a quick look.
- **Slicer 3MF projects** (Bambu Studio, OrcaSlicer, PrusaSlicer): plate picker with beds, objects with parts, modifiers, negative parts and support blockers, extruder colours and painted triangles, filaments and a settings summary. 3MF Production Extension packages (`p:path` components) are assembled.
- G-code and CNC programs open at any size in the File Preview panel (ranged reads, merged short moves).

### Changed
- Editor groups (Orca allows 16 editors of 32 suffixes): the EPLAN archive and project suffixes (`.edz` `.zw1` `.zx1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx`) moved from the engineering editor to the office editor ("Office · PDF · EPLAN · Simulation Model Preview") to make room for the binary Altium suffixes in the engineering editor ("CAD · Electronics · Engineering Preview"). EPLAN macros (`.ema` `.emp`) stay where they were. Altium text files share the KiCad text editor ("KiCad · OrCAD · Altium · SPICE Preview"), which tells them from KiCad, OrCAD and SPICE files by their content.
- The 3D editors take the new suffixes: the 3D text editor ("3D · Point Cloud · USD · Medical Image · G-code Preview") the G-code and CNC text suffixes, the 3D bytes editor ("3D · Robot · Simulation · 3D Printing Preview") `.gcode.3mf`, `.bgcode` and binary `.nc`. Text documents are told apart by their content.
- Protocol Buffers: a run of control characters in a damaged file no longer widens the page on phones.

### Notes
- Altium's formats are undocumented. The readers follow public format descriptions and were checked on synthetic samples and 671 public files (schematics, templates, libraries, boards, projects, output jobs, structure and harness files) without errors. Not drawn: 3D bodies and a 3D view, unpoured polygon outlines, and schematic objects of newer record kinds (counted in a note). ASCII PCB files show a message. Nets are worked out per sheet, not across the hierarchy.
- G-code and CNC: cutter compensation (G41/G42), rotary axes, coordinate rotation and threading are not applied, lathe roughing cycles and other Sinumerik cycles show as markers (each with a warning). Painted 3MF triangles show their dominant colour. Checked on synthetic samples and 142 public files.

## [1.0.2] - 2026-12-22

### Added
- **Field menu for suffixes that several fields share.** The preview opens the field the content suggests, and a toolbar "Field" menu offers the others. The choice is remembered per file.
  - `.sdf`: Gazebo SDFormat or a chemistry MDL SD file
  - `.xml`: MuJoCo MJCF, URDF, SDFormat, or an XML tree
  - `.proto`: Webots PROTO or a Protocol Buffers schema
  - `.mdl`: a Simulink model or another program's model
  - `.bin` in the File Preview panel: AI model weights or an Adams binary
- **Chemistry: `.pdb` `.pdbqt` `.mol2` `.mol` `.sdf` `.smi` `.smiles`.**
  - Proteins and ligands in 3D: ball-and-stick, sticks, spacefill, wire and cartoon, with colour schemes, atom picking and distance measurement.
  - 2D structure drawings, including from SMILES with an own parser.
  - Tables of records, AutoDock Vina poses, atoms, residues and bonds; formula and molecular weight.
  - A binary Microsoft debug-symbol `.pdb` shows its file facts.
- **Medical and research imaging: `.dcm` `.nii` `.nii.gz` `.nrrd` `.nhdr` `.mha` `.mhd`.** In the panel also DICOMDIR, DICOM files without an extension and `.hdr`/`.img` pairs.
  - DICOM transfer syntaxes: native, deflated, RLE, JPEG baseline and JPEG lossless.
  - A DICOM series is assembled from a folder.
  - Three-plane viewer with a linked crosshair, window/level presets, colour maps, a 3D MIP, measurement and a searchable tag table.
- **Simulation and dynamics:**
  - MuJoCo MJCF (`.mjcf`, `.xml`) in 3D, with joint sliders and keyframes.
  - MATLAB Simulink (`.slx`, `.mdl`) block diagrams with subsystem navigation.
  - Adams `.adm` in 3D, with tables.
  - Webots `.wbt` and `.proto`.
  - CoppeliaSim `.ttt` and `.ttm`: object tree, thumbnail, and meshes when they can be recovered.
  - RecurDyn `.rdyn` and Adams `.bin`: honest file facts only.
  - Protocol Buffers schemas and a generic XML tree.

### Changed
- **The Gazebo SDFormat preview was reviewed against SDFormat 1.4–1.11 and extended:**
  - sensors drawn by kind, with a sensor table;
  - lights, world physics and scene settings, the GUI camera as the opening view;
  - actors walking their scripted paths;
  - populations, roads, saved states, merge includes and frames;
  - more Gazebo materials, an inertia view, and a searchable contents tree linked to the 3D view.
- **The READMEs (11 languages), the sample gallery and the sample page** cover the new formats and the field menu.

### Notes
- **All new samples are synthetic.** The simulation readers have not yet been tried on files saved by the vendor tools.
- **CoppeliaSim:** its layout follows the open-source library.

## [1.0.1] - 2026-12-22

Version numbers restart at 1.0.1 with the Rust compute core.

### Added
- **Rust compute core (`fpcore.wasm`).** The compute-heavy kernels now run in Rust compiled to WebAssembly. The source is `rust/fpcore` and the module is 176 KB, with no third-party crates. It is shared with the Large File extension. Kernels:
  - **Decompression:** LZ4, zstd, bzip2, xz, and 7z LZMA/LZMA2.
  - **Textures:** BC1–BC7 and BC6H.
  - **ROS views:** raw-image conversion (Bayer, YUV, depth, 16-bit), occupancy grids and PointCloud2 field extraction.
  - **GIMP layer blending** (per-channel and whole-pixel modes).

  Every kernel keeps its TypeScript version as the fallback (no WebAssembly, the module did not load, or a failure). `tools/rust-parity.mjs` requires identical output and identical error messages: 44,805 cases, all identical. Speed in Node 24, TypeScript → Rust:
  - zstd: ×13–28
  - Bayer to RGB: ×10
  - occupancy grid: ×8
  - LZ4 decoding: ×3.2
  - BC7: ×2.6
  - bzip2: ×2.6
  - xz: ×2.2–3.2

  Details: [docs/rust-core.md](docs/rust-core.md).
- **Checks:**
  - `tools/build-rust.mjs` builds the module reproducibly; `--check` and `--rebuild-check` compare it with the committed copy.
  - `tools/harness/rust-core.mjs` renders each sample with and without the core and compares text and pixels, in Chromium and WebKit.
  - A `rust-core` CI workflow builds on Ubuntu and Windows.

### Changed
- **The READMEs (11 languages) are reorganised:**
  - quick start, then one compact format table by field, with the per-format details folded below it;
  - big-file options in one table;
  - a Rust core section;
  - the limitations and the CI matrix folded.

  `tools/check-readmes.mjs` checks that every language keeps the same outline.

### Fixed
- **Large File extension:** a PNG whose zlib stream fails at its end (for example a bad checksum) no longer hangs the downscale. It now reports damaged data.

## [0.12.0] - 2026-12-18

### Added
- **ROS 2 IDL message definitions.** MCAP `ros2idl` schemas and rosbag2 `message_definitions` rows in IDL form are parsed by an own OMG IDL reader. It covers what rosidl emits: modules, structs, constants, typedefs, enums, bounded and unbounded sequences and strings, fixed arrays, and annotations. The output feeds the same decoder and panels as `.msg` definitions. Unsupported constructs (union, map, `@mutable`, `@optional`, among others) leave that topic shown as bytes with the reason, or fall back to the built-in definition of a known type.
- **Whole-file zstd rosbag2 (`.db3.zstd`, `.mcap.zstd`).** These are decompressed in memory with fzstd's streaming decoder: multiple and skippable frames, progress, cancellation, and a 2 GiB cap.
- **Multi-GB bags through the Large File extension 0.2.0** (a separate plugin). It writes a summary MCAP under 45 MB that this preview opens, in two modes plus topic selection:
  - a whole-duration overview, with images thinned and shrunk and point clouds subsampled;
  - a time window kept byte-for-byte.

  It also merges split rosbag2 folders. A 2.3 GB bag becomes a 37 MB overview in about 1.5 s.
- **New samples:** `demo-ros2-idl.mcap`, `demo-ros2-idl.db3`, `demo-ros2.db3.zstd` and `broken.db3.zstd`.

### Changed
- `.db3.zstd` and `.mcap.zstd` join the AI Model · ROS Log editor (20 of 32 extensions).
- The vendored fzstd bundle also exports the streaming decoder.

## [0.11.0] - 2026-12-18

### Added
- **ROS logs: ROS 1 `.bag`, MCAP (`.mcap`) and ROS 2 rosbag2 SQLite (`.db3`).** Own readers:
  - **ROS 1 bag v2.0:** read through the index, or a linear scan for unindexed or truncated bags; chunks may be uncompressed, bz2 or lz4.
  - **MCAP:** read through the summary and chunk indexes, or a linear scan; lz4 and zstd chunks.
  - **`.db3`:** read page by page with an own SQLite page reader. Uses the definitions stored in the file, otherwise 125 built-in ROS 2 message definitions for bags from before Iron. Per-message zstd compression is supported.
- **Decoders:** messages encoded as ros1, CDR (XCDR1), JSON or Protobuf. The ROS 1 and CDR deserializers are driven by parsed `.msg` definitions, with no eval. LZ4 frame and block decoding is written here, zstd uses fzstd 0.1.1 (MIT, 7 KB), and bz2 reuses the GIMP decoder.
- **Viewer:** an overview (file facts and a topic table with counts, frequencies and encodings) plus panels chosen by message type, which you can add, move, widen and close:
  - time-series charts of numeric fields, with a field picker, crosshair, tooltip and zoom;
  - image, compressed image and depth playback, with H.264 `CompressedVideo` through WebCodecs;
  - LaserScan polar plots, PointCloud2 in 3D, and path, pose and odometry trajectories;
  - OccupancyGrid maps and the tf frame tree;
  - log and message tables with an expandable message tree.
- **Synchronized playback** on one timeline that shows message density: play/pause, step, 0.25×–8× speed and scrubbing. Clicking a chart or a table row seeks there. Keys: Space plays or pauses, ←/→ step.
- **Large files:** the File Preview panel reads bags by byte range and indexes lazily, so a 283 MiB synthetic bag indexed in 64 ms in Node. Charts sample at most 8,000 points per topic.

### Changed
- `.bag` `.mcap` `.db3` join the AI model bytes editor, renamed "AI Model · ROS Log Preview" (18 of 32 extensions), and are read by range like the model formats.

## [0.10.0] - 2026-12-17

### Added
- **Photoshop (`.psd` `.psb`).** ag-psd (MIT) parses in a worker; the stored composite is shown as saved, and files
  without one ("Maximize Compatibility" off) are composited here (opacity, fill, masks, clipping, groups, pass-through;
  blend modes without an exact canvas match are approximated and named). Layer tree with thumbnails, kinds, blend
  modes, text-layer contents and visibility toggles that recomposite; info on colour mode (RGB, CMYK, Lab, greyscale,
  indexed, approximate conversion without ICC), bit depth (16/32-bit reduced), resolution, ICC name and XMP.
- **Illustrator (`.ai`).** PDF-compatible files draw their artboards through the PDF renderer; PostScript-only files
  (Illustrator ≤ 8) show their embedded `%AI7_Thumbnail`; XMP info (creator, artboards, plates, fonts, swatches). Orca
  sends a file without a NUL byte in its first 8 KB as lossy UTF-8 text: the preview then shows the XMP and thumbnail
  that survived and offers "Open the original file…" to draw it from its real bytes.
- **GIMP (`.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz`) and OpenRaster (`.ora`).** Own XCF reader for all versions (RLE/zlib
  tiles, 8–32-bit integer, half/float/double, linear or perceptual, RGB/grey/indexed), composited with GIMP's legacy and
  2.10+ layer modes, masks and groups; layer tree with toggles; own bzip2 and xz decoders, output capped at 1 GiB. ORA
  shows `mergedimage.png` and recomposites its layer stack when a layer is toggled.
- **GIMP resources**: brushes (`.gbr`, image pipes `.gih`, parametric `.vbr`), patterns (`.pat`), gradients (`.ggr`,
  every blending and colouring type, with a segment table) and palettes (`.gpl`, swatches and a table).
- **DDS textures (`.dds`).** DX9/DX10 headers, BC1–BC7 (BC6H HDR tone-mapped), uncompressed, 16/32-bit float and
  10:10:10:2 formats, sRGB variants, mipmaps, cube maps (cross or per face), arrays, volume slices, channel views and
  reconstructed normal-map Z.
- **HEIC/HEIF photos (`.heic` `.heif`).** The browser's decoder first (WebKit), else libheif (LGPL-3.0, an unmodified,
  replaceable `vendor/libheif/` worker file): grids, rotation/mirroring, alpha, extra images, thumbnails, depth and
  gain maps, EXIF.
- **DNG raw images (`.dng`).** Embedded preview and a raw development in a worker: uncompressed, lossless JPEG and
  deflate/float data, CFA and LinearRaw, linearization, black/white levels, crop, white balance, colour/forward
  matrices, baseline exposure, bilinear demosaic, orientation; EXIF/DNG info.

### Changed
- **Unity 3D layouts draw real meshes from model files** (FBX, OBJ, COLLADA, glTF/GLB) found in the 📁 folder or the
  `.unitypackage`: the sub-mesh is chosen through the model's `.meta` fileID table, Unity's import (X mirrored, file
  unit scale) is reproduced, renderer materials are applied, and a PrefabInstance of a model file draws the whole
  model. Meshes that still can't be drawn stay boxes with the reason in the note. `model3d.ts` exports
  `loadModelObject()`.
- The new binary suffixes join the media editor (25 of 32 extensions); text forms (`.ai` sent as text, `.ggr` `.gpl`
  `.vbr`) join the web text family and are told apart by content. Orca matches the longest suffix, so `.xcf.gz` keeps
  its full file type; the harness and the README check understand compound suffixes.

### Fixed
- Orca CI no longer opens files no editor registers (`samples/README.md`, shapefile side files), and the KiCad view and
  SPICE plot resize outside their ResizeObserver callbacks (macOS logged "ResizeObserver loop" errors).

## [0.9.0] - 2026-12-17

### Added
- **OpenUSD stages for NVIDIA Isaac Sim (`.usd` `.usda` `.usdc` `.usdz`).**
  - USDA, binary USDC (crate, LZ4) and USDZ, told apart by content. three.js r187's USD loader is vendored as a separate
    bundle that shares `vendor/three.js`; the USDA parser and the stage composition are our own (sublayers, references,
    payloads, variants, inherits; cycle and size limits), parsed in a worker.
  - Tabs: 3D (upAxis, metersPerUnit, displayColor, OmniPBR colours and textures), Prims (tree, types, API schemas,
    search), Physics (articulation roots, rigid bodies, colliders, joints with limits and drives, PhysX schemas, and
    whether the stage looks like an Isaac Sim asset), Stage (metadata, layers, variants, USDZ entries) and References.
  - Referenced layers and textures come from the 📁 folder; missing ones are listed.
- **Unity (`.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage`).** Own Unity YAML reader:
  hierarchy and inspector, a 3D layout of transforms with built-in primitives, material colours and prefab instances,
  materials, animation curve plots, state machine diagrams, `.meta` importer settings, binary SerializedFile headers, and
  `.unitypackage` file trees with preview images whose assets open in place.
- **Unreal Engine (`.uasset` `.umap` `.uproject` `.uplugin`).** Own package reader for UE4 and UE5 editor-saved packages:
  summary, thumbnails, names, imports, exports, level actors, soft references and asset registry; project and plugin
  descriptors. Cooked/unversioned packages and IoStore are reported, not read.
- **Point clouds (`.pcd` `.las` `.laz`, and point-only `.ply`).** PCD ascii/binary/binary_compressed (own LZF), LAS
  1.0–1.4 formats 0–10, LAZ through laz-perf (WebAssembly, in a worker). Colour by RGB, elevation, intensity, ASPRS class,
  return number, GPS time or extra fields; point size; header, VLRs, CRS and field statistics; large clouds subsampled.
- **Voxels (`.vox`, MagicaVoxel)**: meshes with hidden faces culled, palette, scene graph, materials and layers.
- **NumPy data views (`.npy` `.npz`)**: depth maps and 2-D arrays as colour-mapped images with hover readout, RGB(A)
  images, N×3+ point clouds and D×H×W voxels with a cut slider and slices, next to the existing tensor views.
- **Map / GIS data (`.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz`).** Own readers with
  proj4 (coordinate systems, incl. the Korean EPSG:5179/5186 …) and sql.js (GeoPackage, in a worker): a vector map by
  layer with pan/zoom, graticule and scale bar, attribute popups, a sortable/filterable attribute table, GPX elevation
  profiles, CP949 dBase attributes, KML styles, and QGIS project layers and styles; shapefile side files and QGIS data
  come from the 📁 folder. No basemap (the preview has no network).

### Changed
- Orca allows 16 custom editors with at most 32 extensions each: the new suffixes share the existing editors
  (`tools/gen-text-editors.mjs` now fails when a limit is exceeded), and text forms are told apart by content.
- `model3d.ts` exports `renderObject()` for ready three.js objects (USD, Unity, point clouds, voxels).
- **Text files in legacy encodings (EUC-KR/CP949, Shift_JIS, GB18030 …) in the editor tab.** Orca hands a file without a
  NUL byte in its first 8 KB to the editor as UTF-8 text, so the bytes of such a file arrive as � and cannot be recovered.
  - The preview now notices this and shows a notice bar: **Open the original file…** reads the same file through a file
    picker (inside the sandboxed frame) and shows it in its own encoding, with the browser's own decoders. A different
    file is reported, with a way back.
  - **Save as UTF-8…** (desktop, through Orca's save dialog) writes a UTF-8 copy of a legacy-encoded `.txt` `.log` `.csv`
    `.tsv` `.html` `.xhtml`: CSV/TSV with the BOM Excel needs, HTML with its charset declaration changed. DXF is left as it
    is (it must keep its code page). The File Preview panel offers the same copy.
  - README: the limitation and command-line conversions (iconv, PowerShell 7) in all 11 languages.
- **Sample gallery** (`samples/README.md`): a screenshot of every sample with a description, the error-handling samples
  and the subfolders; made by `tools/make-sample-gallery.mjs` and `tools/make-sample-page.mjs`.

## [0.8.0] - 2026-12-16

### Added
- **SolidCraft designs (`.sc`, and `.solidcraft` from earlier releases).** SolidCraft is the open-source parametric CAD
  application (MIT OR Apache-2.0).
  - Packages (ZIP) and plain JSON designs: the feature timeline with readable details, sketches drawn as SVG (lines,
    circles, arcs, splines, conics; construction geometry dashed), user and model parameters, file info.
  - The 3D model, in the shared model viewer:
    - from the display meshes the app saves;
    - otherwise meshed here from the exact saved B-rep: planes, cylinders, cones, spheres, tori and NURBS faces,
      trimmed by their loops. Volumes agree with SolidCraft's own `measure` within 0.2 %.
    - Body colours and names come from the design.
  - A design saved without its model shows its timeline and says that SolidCraft rebuilds the model.
  - Samples (our own designs) are made with SolidCraft's command-line tool by `tools/solidcraft/make-samples.py`.
- **SPICE and OrCAD PSpice circuits (`.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out`), with simulation.**
  - The circuit at a glance: parts with their nodes, models and values; nodes; models and subcircuits; parameters;
    analyses in words; the highlighted source.
  - **Simulation in the preview** with ngspice 46 compiled to WebAssembly, in PSpice compatibility mode. It runs in a
    worker; nothing leaves the frame.
    - Transient, AC (magnitude in dB and phase, one plot each), DC sweep and operating-point results.
    - The waveform viewer has a crosshair tooltip, drag to zoom (double-click to reset), a legend, a data table and the
      ngspice log. Voltages and currents get separate plots, so there is never a second y-axis.
  - PSpice statements that ngspice lacks are adapted, and each change is listed above the results:
    - `.STEP PARAM` / `.STEP TEMP` (LIST, LIN, DEC, OCT) and multi-value `.TEMP` become separate runs, drawn together.
    - `.PROBE` and `.ALIASES` are left out.
    - The implicit `nom.lib` is left out, unless you provide it.
    - A zero `.TRAN` print step gets a value.
    - `.DC LIN` becomes ngspice's form.
  - ngspice `.control` scripts run, and each analysis they start is plotted.
  - Included model libraries (`.inc`, `.lib`, also nested) load from the folder you pick with 📁 or drop. Missing
    ones are named.
  - Model libraries list their models and subcircuits. PSpice output listings (`.out`) open by section. Files of
    other tools with these suffixes (KiCad netlists, Liberty or legacy symbol libraries) show as text.
  - Results were checked against circuit theory: Sallen-Key low-pass corner gain within 0.04 dB, RC corner at
    −3.01 dB / −45°, common-emitter bias point.
  - ngspice is built from the official source by `tools/spice/build-ngspice.sh` (Docker, Emscripten). It ships as
    separate, replaceable files with its licences (BSD-3-Clause; LGPL parts). See `plugin/vendor/ngspice/README.md`.
  - Samples: `samples/sample.cir` (stepped active filter), `samples/sample-rectifier.cir` with
    `samples/sample-models.lib`, `samples/sample-ngspice.sp`.
- **OrCAD Capture and Allegro PCB files (`.opj` `.dsn` `.olb` `.brd`).** These are Cadence's own undocumented
  formats, so the preview reads their structure and contents. It draws no schematic or board graphics.
  - Projects (`.opj`): the project tree with file kinds (designs, libraries, PSpice profiles, outputs), the
    annotation, netlist and Allegro settings, and recent parts and pages.
  - Capture designs and libraries (`.dsn`, `.olb`) show:
    - schematics and pages in their stored order, with each page's placed parts (reference and part) and text;
    - packages with footprint, reference prefix and pin numbers;
    - symbols grouped by kind, cached library parts, the string table and the file structure.
  - Allegro / OrCAD PCB boards (`.brd`) show:
    - the Allegro release, units and accuracy, and object counts;
    - a placement map of component origins (top and bottom sides), and the component table (reference, footprint,
      position, rotation, side);
    - named nets, footprints, padstacks, device types and the string table.
    - Checked on public boards from 16.x to 19.0: components and nets match Allegro's own export exactly. Newer
      releases are read with the closest known layout and flagged as such.
  - A Specctra `.dsn`, an Eagle or KiCad `.brd`, or another file with these suffixes is named as such.
  - Sample: `samples/sample.opj`. Unit tests use synthetic CFB and board fixtures (`tools/orcad/make-fixtures.mjs`).

### Fixed
- **BREP files cut short no longer hang the CAD engine.** OpenCascade looped forever on a text BREP whose shape table
  ended early. These files now get a "file ends early" message at once.
- The browser test harness's old-engine mode loaded its stripped built-ins in a way Orca's CSP refuses (a `blob:`
  script inside workers), which made all STEP/IGES/BREP checks fail in that mode. The wrapper is now inline and queues messages that arrive while the script loads. No change
  in the plugin itself.

### Changed
- The KiCad text editor is now "KiCad · OrCAD · SPICE Preview". Orca allows 16 editors per plugin and all are in use,
  so SPICE netlists and OrCAD projects share it; the content decides which viewer opens.

## [0.7.1] - 2026-12-16

### Fixed
- **Hangul (HWP/HWPX) page view: tables over several pages, checked against Hangul's own output.**
  - Tables keep Hangul's page-break setting. 셀 단위로 나눔 (Hangul's default) splits a row between its lines at the
    page bottom. 나눔 keeps rows whole. 나누지 않음 moves the table to the next page. HWP files read the setting from the
    table record, and the HWP5 table props also give the title-row repeat.
  - A row split between pages keeps the lines that fit, with their spacing, and continues on the next page. Short,
    centred cells in a split row (such as a row title) stay in the part where the row starts.
  - Cells that Hangul saved split over two pages are joined back. Their text is no longer laid out again by the plugin
    and squeezed.
  - Cells spanning the same rows no longer make those rows taller than in Hangul.
  - Page-high tables saved one after another start a new page each instead of being drawn over each other.
- 자간 (letter spacing) is a share of each character's own width, as in Hangul. It used to be a share of the font size,
  which made Latin text and digits too tight.

## [0.7.0] - 2026-12-11

### Added
- **Gazebo SDFormat (`.sdf`, `.world`).** Worlds and models open in the robot scene shared with URDF and xacro.
  - Reads SDFormat 1.4 to 1.11: worlds with several models, `<include>` (`model://`, relative and `file://` URIs),
    lights, ground planes, nested models, `<frame>`, poses with `relative_to` and `degrees="true"`.
  - Geometry: box, cylinder, sphere, capsule, ellipsoid, plane, mesh (`scale`, `submesh`), polyline and heightmap.
  - Materials: ambient, diffuse, emissive and PBR albedo maps. Script materials get a colour fallback.
  - All joint types: revolute, prismatic, continuous, fixed, ball, universal, revolute2, screw and gearbox. Limits and
    axis `expressed_in` are read by the rules of each version.
  - Visual and collision toggle. Sensors are drawn as camera frustums, lidar fans and markers. Plugins are listed and
    never run.
  - Included models, meshes and heightmap images load from the companion folder (📁 or drop). Fuel and other web URIs
    are listed and never fetched. Missing meshes are drawn as labelled placeholders.
  - `model.config` opens from File Preview's panel.
- The `.sdf` suffix is shared with other formats, so the content decides what is shown. Chemical structure files (MDL
  V2000/V3000) show as text with a list of records. Binary files (such as SQL Server Compact) show file info.
- Samples from `tools/sdf/make-sdf-samples.mjs`. Evidence is in `docs/evidence/sdf/`.

### Changed
- CI: the Orca compatibility matrix now includes releases up to 1.4.304 (`docs/research/orca-1.4.278-1.4.304.md`).

## [0.6.0] - 2026-12-09

### Fixed
- **HWP/HWPX: pages now break where Hangul breaks them** (before, lines ran on, so documents had fewer pages than in
  Hangul). Checked against Hangul 2024 on a new Hangul-built corpus (`samples/hangul-truth`).
  - A space was measured at the font's width (about 0.3 em), but Hangul uses half the character size. Lines held
    more words than Hangul's and wrapped too late. Hangul's widths are now used: half-em spaces unless the char shape
    uses the font space, and the real advances of 함초롬바탕/돋움.
  - OWPML `breakNonLatinWord` was read the wrong way round (Hangul writes `KEEP_WORD` for 글자).
  - Hangul's pagination rules are applied: 문단 앞에서 항상 쪽 나눔, 다음 문단과 함께, 문단 보호, 외톨이줄 보호
    (HWP 5 and HWPX). A file that follows them is no longer taken for a bad layout and laid out again.
  - Paragraph indents (들여쓰기/내어쓰기) are applied when drawing. Hangul's saved lines leave them out, so indented
    paragraphs used to start at the margin. 나눔 정렬 spreads words on every line.
  - Page counts match Hangul for all 18 corpus files (with and without saved line layout), at 93–100% line match on
    the documents without special formatting. HWP fidelity stays at 23/23 and DOC at 24/28.

### Added
- **Character formatting:** underline shape and colour, strike-through colour, 강조점, 외곽선, 그림자, 양각/음각,
  글자 위치 and 형광펜 (HWPX markpen). Shown in the page and reading views.
- **조판 부호 (¶ in the toolbar).** Shows paragraph ends ↵, line breaks ↓, tabs →, spaces · and labelled dashed lines
  for page, column and section breaks. Works in both views. Off by default; the choice is kept for the session. The
  marks are drawn by CSS, so copying and searching see only the text.
- **메모 (`메모 N` in the toolbar).** Memos are read from HWPX (`fieldBegin type="MEMO"`, `memoPr`) and HWP 5 (`%unk`
  MEMO fields, `MEMO_LIST`, `MEMO_SHAPE`).
  - Page view: numbered balloons in the memo shape's colours and width, over the right margin as in Hangul, each
    with a leader line and a highlighted anchor. Balloons are placed by Hangul's rule, measured on its PDF export:
    centred above the anchor, and overlapping ones grouped. The two memo documents match within 1 mm, except one
    balloon pushed down by a longer one (4.6 mm).
  - Reading view: memos follow their paragraphs as side notes. A click on an anchor marks its note.
  - Shown by default when the document has memos. Hiding removes the balloons, the pane and the highlights.
- Tools: `tools/hangul-truth/` builds the corpus through Hangul's automation object. All file I/O goes through
  %TEMP%, so Hangul's file-access prompt never appears. The same folder holds Hangul's truth (page counts, PDF, page
  images), the layout comparison, and evidence of the visual diff and memo placement. `tools/harness/hangul-interact.mjs`
  switches the memo and mark toggles. Evidence: `docs/evidence/hangul-format/`.

## [0.5.2] — 2026-12-09

### Fixed
- **HWPX page view, from the user's actual report.**
  - A cover table set as a character and alone on its line was drawn twice: as a block and again inside its line.
    This made the rows look overlapped.
  - A table anchored to a paragraph with top-and-bottom wrap was placed at the line Hangul had pushed under it. This
    left a large gap after its caption, and the table covered the following text.
  - Both now follow Hangul's layout. The trust check uses the same anchor rule.
  - HWP/HWPX fidelity is unchanged (23/23). New sample: `samples/hangul-gen/hangul-anchored.hwpx`. Evidence:
    `docs/evidence/hwpx-fix/`.

## [0.5.1] — 2026-12-08

HWPX page-view fixes reported by a user (tool-generated report on WSL2 Ubuntu 24.04). Evidence: `docs/evidence/hwpx-fix/`.

### Fixed
- **Hangul Preview, HWPX/HWP page view.** Fixes from a user report on files written by tools and agents without
  Hangul (evidence: `docs/evidence/hwpx-fix/`). Reproduced with a generated corpus: `samples/hangul-gen/` (python-hwpx
  and hand-written OWPML).
  - **Cover tables.** The middle rows no longer overlap, and a row no longer shows twice. Rows copied from a template
    row that keep its `cellAddr rowAddr` are placed by row order, and table rows grow to their text.
  - **TOC.** Right-aligned page numbers with dot leaders. Tab stops (`hh:tabPr` / HWP `TAB_DEF`: left, right, centre,
    decimal), `autoTabRight`, leaders and inline `hp:tab` widths now follow Hangul's tab rules, in page and reading
    views. A stale tab width that misses its stop is laid out again.
  - **Heading numbers.** A heading no longer shows its number twice (`2. 2. …`). Outline numbers come from the
    numbering the section names (`outlineShapeIDRef`), and an emptied level draws nothing.
  - **Table gaps.** No large empty gap before a table after its caption, and no extra space around tables. A saved
    line layout (`hp:lineseg` / `PARA_LINE_SEG`) is used only when it could be Hangul's. Otherwise the viewer lays the
    section out itself: measured line breaks, tables as tall as their rows, tables split over pages by rows with their
    title rows repeated. Top captions are counted above the table, and a paragraph holding only a table no longer adds
    an empty line in the reading view. Hangul-saved files keep their saved layout (fidelity 23/23).

## [0.5.0] — 2026-11-27

AI model visualization (PyTorch, safetensors, ONNX, TFLite, GGUF, Keras, NumPy) with seven views, plus READMEs and a
screenshot install guide in 11 languages. Checked in real Orca: `docs/evidence/v0.5.0/`, `docs/evidence/aimodel/`.

### Added
- **AI Model Preview** (`.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` `.onnx` `.tflite` `.gguf` `.keras`
  `.h5` `.hdf5` `.npy` `.npz`; the File Preview panel also opens `.bin`/`.pkl` recognised by content). Nothing in a
  model file is ever executed: PyTorch pickles go through an inert pickle VM (`aimodel/pickle.ts`) where
  GLOBAL/REDUCE/BUILD only make records, and a pickle that asks for `os.system` & co. is shown with a warning.
  Readers: PyTorch zip (state_dict, whole module, Hugging Face `pytorch_model.bin`), legacy non-zip pickles,
  TorchScript (module tree from `data.pkl`, call graph parsed from `code/`), `torch.export` `.pt2`, Lightning
  checkpoints (epoch, step, hyper-parameters, optimizer groups with the type guessed from state, schedulers),
  safetensors; ONNX, TFLite, GGUF, Keras/HDF5 and NumPy from the formats worker. All go into one model description
  (`aimodel/ir.ts`). Views in the toolbar: **graph** (layered layout written for 10k+ nodes, collapsible module
  groups, TB/LR, minimap, search, node details), **module tree**, **layer table** (sort, filter, CSV), **parameter
  map** (treemap/sunburst), **architecture diagram** (NN-SVG style, marked as inferred), **tensor inspector**
  (stats, histogram, heatmap, conv kernel grid, sampled reads, GGUF dequantization), **checkpoint info**, and export
  of the view as SVG/PNG and of the summary as JSON/Markdown. Parameter totals match PyTorch on every sample
  (39/39, `docs/evidence/aimodel/`). Research and design: `docs/research/ai-model-visualization.md`.
- **Ranged reads in the File Preview panel** for AI models: only the ZIP directory, `data.pkl`/headers and the viewed
  tensors are read (`File.slice()`), so a 1.7 GB checkpoint opens in about 0.1 s; the 1 GB panel limit no longer
  applies to these files. Orca itself refuses editor files over 50 MB.

### Changed
- 2D CAD (`.dxf` `.dwf` `.dwfx` as bytes) now shares the "CAD · Engineering Preview" editor with KiCad, SolidWorks
  and EPLAN, freeing one of Orca's 16 custom-editor slots for "AI Model Preview".
- The browser harness skips side files in sample folders that the plugin does not open (`truth.json`, `.onnx.data`).

### Documentation
- **README in 11 languages** (Orca's own UI languages): `README.md` is now Korean only (default), plus `README.en.md`,
  `README.zh-CN.md`, `README.zh-TW.md`, `README.ja.md`, `README.de.md`, `README.fr.md`, `README.es.md`,
  `README.pt-BR.md`, `README.ru.md` and `README.tr.md`, with the same language bar and structure. The install steps
  in the Orca app use Orca's own localized labels and link the screenshot guides `docs/install-guide/<lang>.md`. The
  format table gains the Hangul (`.hwp` `.hwpx`) row. The CI table stays only in `README.md` (`#ci-matrix`).
- `tools/check-readmes.mjs`: checks the language bar, relative links and anchors, the CI markers, and that every
  language's format table has the same rows and extensions and covers every extension in both manifests.
- `plugin/README.md` links the language READMEs on GitHub.
- **Screenshot install guide** in 11 languages (`docs/install-guide/<lang>.md`, index `docs/install-guide/README.md`):
  Settings → Plugins → Add plugin → From a Git URL → Install → trust prompt → Enable → preview, plus the optional DWG
  companion and troubleshooting. Captured from a real Orca 1.4.279 in Docker over CDP, one fresh profile per UI
  language, labels read from the DOM; re-run with `bash tools/install-guide/run.sh` (see `tools/install-guide/README.md`).

## [0.4.0] — 2026-11-27

Text formats open in the preview, and files the user hands over (a folder, files, a drop) lift the "only the
opened file" and 50 MB limits. Checked in real Orca 1.4.277: `docs/evidence/v0.4.0/`, `docs/evidence/text-editors/`.

### Fixed
- **URDF, xacro, KiCad, draw.io, ASCII DXF, STEP/IGES/BREP, OBJ and other text formats showed only source.**
  Orca offers a `contentKind: "bytes"` editor only for binary files: a NUL byte in the first 8 KB, or an image/PDF
  suffix. Every editor of this plugin was `bytes`. The manifest now has 6 bytes editors and 10 text editors (16
  max), generated by `tools/gen-text-editors.mjs`. A text document carries no suffix, so `textType()` picks it from
  the content. Text files now open in the preview by default; Orca's own types (`.txt .csv .tsv .html .htm`) open
  in Source, with the preview in the view toggle. RTF/HTML `.doc` and XML `.xls` preview too. The harness routes
  fixtures the way Orca does (`tools/harness/route.mjs`), so this cannot hide again.

### Added
- **Companion files for 3D, robot and DXF previews.** The editor only gets the opened file, but the sandboxed frame can
  read files the user picks (📁 toolbar button: a folder, Shift: single files) or drops. References resolve by the longest
  path tail and relative to the referring file (`core/refs.ts` on top of `core/companions.ts`):
  - Robot Preview: meshes (STL binary/ASCII, COLLADA with textures, OBJ with `.mtl` and textures, glTF/GLB) replace
    their placeholders live; the joint pose stays. `scale`, origins and materials as in rviz (a mesh's own colours,
    else the URDF material; COLLADA up-axis not turned, unit scale kept). `xacro:include` (`$(find pkg)/…`, relative,
    nested; cycles stopped) is read and the file expanded again; the "not loaded" lists shrink and keep a hint to
    pick the package or workspace folder.
  - 3D Preview: OBJ `mtllib` and textures, glTF external `.bin` and images, DAE/FBX/3MF textures, all through blob:
    URLs (images and buffers only). A glTF without its `.bin` is a friendly refusal with the 📁 button.
  - CAD Drawing Preview: DXF external references (xref blocks; nested xrefs, cycles reported) are parsed and
    inserted with their layers as `XREF|layer`; IMAGE entities draw the picked raster. Missing ones are listed above
    the drawing.
- **File Preview panel** (right sidebar, `panel/main.ts`): "Open file…", "Open folder…" and drag and drop show any
  supported file with the same renderers, without Orca's 50 MB editor limit (renderers' own limits, up to 1 GB) and for
  files outside a workspace; files opened together are companions. Same `sandboxed-ui` execution, no capabilities; a
  panel does not use one of the 16 editor slots.
- `tools/make-companion-samples.mjs` (samples/companions: a ROS-style package, OBJ+MTL+texture, glTF+bin, DAE+texture,
  DXF with xrefs and an image), `tools/harness/companions.mjs` (folder picker, synthetic drop, panel, 150 MB STL),
  `tools/vendor-one.mjs`; three.js bundle adds `MTLLoader` and `TextureLoader` (+4 KB). Evidence:
  `docs/evidence/companions/`.
- **Companion files for KiCad, SolidWorks and EPLAN** (📁 / drop, same `core/companions.ts`). Evidence:
  `docs/evidence/companions-eng/`.
  - KiCad: with the project folder, a root schematic lists its sheet tree (pages, nested sheets, missing or recursive
    sheets in a note with a hint) and opens sub-sheets (select, double-click, ↑) with their instance references and
    units (KiCad 7+ symbol `instances`, KiCad 6 `symbol_instances`); `.kicad_pro` opens the root schematic and board;
    the project's custom drawing sheet (`.kicad_wks`: lines, rects, texts, polygons, repeats, page-1 options, text
    variables) is drawn for schematics and boards; a `.kicad_wks` opened on its own shows as a template. Matches `kicad-cli` 10.0.5 on the generated sample project.
  - SolidWorks: **3D assembly** tab. Component placements come from `COMPINSTANCETREE` (column-major 4×4 per instance,
    nested sub-assemblies, suppressed/hidden, display states; verified on 5 public assemblies against their stored
    bounding boxes); meshes from the assembly's own `FaceTessellations` (2015+, no parts needed) or from given part files
    (2014 OLE files), recursing into given sub-assemblies; placement table in References. Drawings: referenced
    models open when given.
  - EPLAN: macros (`.ema`, `.emp`, and **Draw** for macros in `.edz`) drawn from PXF (lines, arcs, curves, texts,
    rectangles, device black boxes; per variant). Link files read the project folder (`.edb`): ProjectInfo.xml, page
    descriptions and a **Parts** tab from `Article.eod` (also in `.zw1` backups). The `.edb` store is EPLAN's own
    `.eod`/`.eox` format (not SQLite/SQL CE/XML); schematic pages stay undrawn.
  - New text editor family `eplan` (`.ema` `.emp`): 16 editors in total. Samples: `tools/make-kicad-project.mjs`,
    `tools/make-sw-assembly.py`, `tools/make-eplan-project.py`; harness `tools/harness/companions-eng.mjs`.
- 3D Preview: a model with a missing external texture drew black. The stand-in 1×1 PNG was corrupt; it is now a
  valid white pixel, and the view draws again once side textures have loaded.

## [0.3.0] — 2026-11-26

New viewers for CAD drawings, diagrams, electronics, robot descriptions (URDF/xacro) and engineering files, plus an Ubuntu 26.04 column in the Orca
compatibility CI. Checked in real Orca 1.4.263: `docs/evidence/v0.3.0/`.

### Added
- **Robot Preview** (`.urdf`, `.xacro`, `.urdf.xacro`): ROS robot descriptions in 3D with three.js. Own XML reader and
  xacro processor following ROS 2 xacro 2.x (properties: lazy, block, `default`, `remove`, `scope`; args; macros with
  `:=`, `^`, `^|` defaults, `*`/`**` blocks, `insert_block`, recursion, `xacro:call`; `if`/`unless`; `element`/
  `attribute`; `$(arg)`, `$(find)` → `package://`, `$(optenv)`, `$(eval)`) with a safe Python-expression evaluator
  (no `eval`/`new Function`). Output matches the PyPI `xacro` 2.1.1 package exactly on every comparable sample and on
  the ROS `urdf_tutorial` files (`tools/urdf/xacro-compare.mjs`). URDF: box, cylinder, sphere, capsule, origins,
  named/inline materials, fixed/revolute/continuous/prismatic/floating/planar joints, limits, mimic chains. UI: link/
  joint tree, joint sliders (continuous ±π), reset pose, visual/collision/frames/joint-axes toggles, click-to-select in
  3D, info bar (name, links, joints, DOF, extents). Meshes and `xacro:include` files cannot be read (the editor gets one
  file): meshes become labelled translucent placeholders and are listed, includes and their macros become notes; a
  macro-only xacro shows its macro list. Problems (missing links, two parents, loops, bad numbers) become notes.
  Evidence: `docs/evidence/urdf/`.
- three.js vendor bundle: geometry classes, `Raycaster`, `EdgesGeometry` added (+7 KB).
- **Orca compatibility CI on Ubuntu 26.04** (Docker; Orca 1.4.248, 1.4.253, 1.4.258 and 1.4.277), and Orca 1.4.277 on
  every OS. Local check: Ubuntu 26.04.1 LTS with Orca 1.4.277, 9/9 (`docs/evidence/platforms/ubuntu-26.04`).
- **File Preview DWG** — a separate plugin, published as [hangams84/orca-file-preview-dwg](https://github.com/hangams84/orca-file-preview-dwg) v0.1.0 (source in `dwg-plugin/`) (id `file-preview-dwg`, **GPL-3.0-or-later**, installs on
  its own; the main plugin stays MIT and unchanged) for AutoCAD `.dwg` drawings and `.dwt` templates. GNU LibreDWG
  (`@mlightcad/libredwg-web` 0.9.4, WebAssembly) reads the file in a module worker; the embind glue's two `new Function`
  sites are patched to closures (`tools/libredwg-patches.mjs`, verified under `node --disallow-code-generation-from-strings`).
  Canvas viewer: model space and paper-space layouts with viewports, layer toggles, blocks (rotated/scaled/mirrored/
  arrayed/nested), attributes, TEXT/MTEXT with Korean, dimensions, leaders, solid/pattern/gradient hatches with holes,
  polylines with bulges and widths, arcs, circles, ellipses, splines, line types, colours, line weights; pan/zoom/fit,
  dark/light background, info bar (version, units, extents). Unreadable or 3D-only files show the preview image stored
  in the DWG. R13–AutoCAD 2018 open (142 DWG files of LibreDWG's test data, R2.6–2018, all settle, 131 drawn, 7 show the stored preview image); evidence in `docs/evidence/dwg/`.
- `tools/harness/run.mjs --plugin dwg-plugin` (default unchanged), `tools/harness/dwg-interact.mjs`,
  `tools/check-dwg-plugin.mjs`, `tools/build-dwg-vendor.mjs`, `tools/make-dwg-samples.py`, `samples/dwg/`.
- **SolidWorks** (`.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot`): reads both containers (OLE
  compound files up to 2014 with `__ZLB` zlib frames, and the 2015+ disguised-ZIP container) without SolidWorks. Shows
  the saved preview pictures (PNG and bitmap), drawing sheet images, summary/custom/configuration properties, the
  release that saved the file and the save history, configurations, referenced files (assembly components, drawing
  models), component instances and feature names, and the stream list. **Parts** get a 3D view of the display mesh
  SolidWorks saved (three.js; triangles, not exact surfaces). Assemblies get no 3D view: their stored component meshes
  carry no placement. Files from 2001 and earlier (PKWARE implode) show pictures and properties only.
- **EPLAN Electric P8**: `.edz` part packages (7z or ZIP): parts list with search, part data (numbers, manufacturer,
  multilingual descriptions, dimensions, free technical properties), part pictures, PDF documents opened in the PDF
  viewer, macro names/types/variants. `.zw1` backups (and `.elp` `.elx` `.zx1` when they are archives): project
  properties from ProjectInfo.xml, backup info, page descriptions found in Page.eod, pictures, contents tree.
  `.elk` `.ell` `.elr` `.els` `.ela` link files: data directory and database version. Schematic pages and macro
  graphics are not drawn, and every page says so.
- Own **7z reader** with LZMA / LZMA2 decoders (written from the public-domain LZMA specification), Copy and Deflate
  coders; encrypted archives are reported as such.
- **Generic inspector** for registered files that cannot be read: format identification, size, entropy, hex dump and
  readable strings (and OLE stream lists) instead of a bare error.
- Samples generated by `tools/make-prop-samples.py`; harness walk `tools/harness/prop-interact.mjs`; evidence in
  `docs/evidence/prop/`.
- **Diagram Preview** for draw.io (`.drawio`, `.dio`) and Visio (`.vsdx`, `.vsdm`, `.vstx`, `.vssx`): a page picker
  (PageUp/PageDown), pan/zoom/fit, a dark canvas switch (◐, remembered) and links (page links switch pages, web links
  ask before opening; linked shapes carry a small badge). Text-looking `.drawio` files open in Orca's Source view first.
  - draw.io: `mxfile`/`mxGraphModel`, compressed pages (base64 + raw deflate + URI encoding, and older non-URI ones),
    layers, groups, swimlanes/containers, about 50 built-in shapes, edges (straight, orthogonal, elbow, entity-relation,
    curved, rounded, waypoints, fixed connection points, 20 arrow kinds, labels), fill/stroke/gradient/dashed/opacity/
    shadow/rotation/flip/fonts, HTML labels sanitised with DOMPurify, placeholders, embedded images. Unknown stencils
    draw as a dashed box with the stencil name. Written in-tree: the official viewer (Apache-2.0) is 3.6 MB, loads math,
    fonts and stencils from the network, injects `<style>` and evaluates code for some styles.
  - Visio: masters (geometry, text and cells inherited row by row, group masters), style sheets (line/fill/text
    chains), every Geometry row type (MoveTo, LineTo, ArcTo, EllipticalArcTo, NURBSTo, SplineStart/SplineKnot,
    PolylineTo, Ellipse, InfiniteLine, Rel* rows), groups, 1-D connectors with arrow heads, text blocks (character and
    paragraph rows, bullets, margins, alignment, rotation, fields, text background), fill patterns, legacy and
    multi-stop gradients, transparency, shadows, line patterns, theme colours and fonts, PNG/JPEG/EMF/WMF pictures,
    hyperlinks, page sizes and background pages; stencils (`.vssx`) show one master per page. Binary `.vsd` gets a
    clear message.
  - Fidelity on a generated corpus (`tools/make-diagram-samples.py`): draw.io against the official draw.io viewer,
    Visio against LibreOffice (Visio is not installed): `docs/evidence/diagram/`.
- **KiCad Preview** for `.kicad_sch`, `.kicad_pcb`, `.kicad_mod`, `.kicad_sym` and `.kicad_pro` (KiCad 6–10), drawn
  as SVG by an own S-expression reader with KiCad's stroke font (newstroke subset, CC0, via KiCanvas/MIT):
  - Schematic: library symbols with units and De Morgan body styles, pins with names/numbers and pin shapes, wires,
    buses and bus entries, junctions, no-connects, local/global/hierarchical labels and net class flags, power
    symbols, hierarchical sheets with pins (a toolbar list jumps to each sheet and names its file), text, text boxes
    (word-wrapped), graphics, fields, embedded PNG images, DNP marks, title block and paper size.
  - Board: per-layer toggles (copper incl. inner, silkscreen, mask, paste, Edge.Cuts, fab, courtyard, user, drawing
    sheet) with Front/Back/Copper presets, footprints with rect/roundrect/chamfered/circle/oval/trapezoid/custom pads
    and round/oval drills, tracks, arcs, through/blind/micro vias, filled zones, graphics, text, dimensions; back-side
    flip (mirrored view).
  - Footprint and symbol library files standalone (library list with filter, unit and De Morgan selection).
  - Project: a summary of sheets, text variables, net classes and patterns, board rules and presets, schematic
    settings, check severities and pinned libraries, plus the raw JSON.
  - Pan (drag), zoom at the pointer (wheel, pinch, keys), fit, dark/light themes; hover shows pin (with net name),
    symbol, label, pad, track, via, zone and footprint details.
- Fidelity check against `kicad-cli` SVG exports (`tools/kicad/fidelity.mjs`), hand-written KiCad 8 corpus
  (`tools/kicad/make-kicad-samples.mjs`), results in `docs/evidence/kicad/`.

- **CAD Drawing Preview** for 2D drawings: `.dxf` (ASCII and binary, R12–2018+, code pages incl. ANSI_949),
  `.dwf` (DWF 6 packages with W2D sheets, legacy single-stream DWF) and `.dwfx` (XPS FixedPages). Own Canvas 2D
  renderer on a format-neutral scene model (`renderers/cad2d/scene.ts`, reusable by other CAD readers): blocks
  (nested, arrays, attributes), dimensions, hatches (solid, pattern lines, islands), MTEXT formatting, leaders and
  multileaders, wipeouts, linetypes, ACI/true colours, lineweights, OCS; paper-space layouts with viewports; DWF
  polylines/contours/circles/ellipses/text/fonts/colour maps/images/zlib sections, the package thumbnail with a clear
  notice when a sheet uses opcodes it cannot draw; DWFx paths, glyphs, obfuscated embedded fonts, image brushes.
  Viewer: wheel/pinch/button zoom around the pointer, drag pan, fit, layer list with toggles, model/layout/sheet
  selector, dark/light background, line-weight toggle, info bar with version, units, extents, entity counts and
  cursor position. Hangul uses the system fonts (no font bundled). Evidence: `docs/evidence/cad2d/`.
- Samples and tools: `tools/make-cad2d-samples.py` (DXF via ezdxf, DWF/W2D and DWFx written byte by byte),
  `tools/cad2d/` (view screenshots, interaction checks, fidelity against ezdxf's renderer).

## [0.2.4] — 2026-11-24

### Changed
- **Size limits raised to 1 GB** inside the plugin: 3D/CAD files (was 768 MB), Office/HWPX ZIP contents (was 120–400 MB),
  and the most a compressed model may expand to. CAD reading may take up to 30 minutes (was 5), with progress shown.
- **Orca's own 50 MB limit still applies.** "File too large: … exceeds 50MB limit" is Orca's load error: Orca 1.4.263
  (and its current source) reads at most 50 MB before it hands a file to any plugin editor (images and PDFs excepted), and
  offers plugins no other way to read a file (stablyai/orca#46775). A plugin cannot raise it.

### Added
- **`.stpz` (gzip-compressed STEP)**, and gzip-compressed content in any 3D/CAD file: unpacked in the frame
  (DecompressionStream, refused above 1 GB). STEP usually shrinks 5–8×, so large STEP files fit under Orca's 50 MB:
  verified in Orca 1.4.263 — a 58.6 MB `.step` is refused by Orca, the same model as a 10 MB `.stpz` opens (1,332 parts).
- A clear message when a CAD file does not fit in the engine's memory (OpenCascade, 32-bit WebAssembly, 4 GB) instead
  of "damaged". Measured on synthetic STEP assemblies: 61 MB in 1.5 min, 189 MB in 14 min, 343 MB exceeds the time
  limit, 412 MB runs out of memory.
- Harness `--warnings` prints console warnings.

## [0.2.3] — 2026-11-20

### Fixed
- **STEP / IGES / BREP did not open in Orca** (`preview refused: cad-engine`). The OpenCascade engine was started
  from a `blob:` script, which Orca's plugin frames refuse, also inside workers. The vendor build now ships
  `vendor/occt/occt-import-js.csp.js` (the library with its two `new Function` sites replaced, with an LGPL
  modification notice, beside the unmodified file), and the worker loads it by URL. The browser harness now
  refuses `blob:` scripts like Orca. Verified in Orca 1.4.258: a STEP assembly and an IGES part render.
- **Pictures missing in PowerPoint slides**, depending on the picture's format and effects. Checked against
  PowerPoint's own slide export on a 49-case corpus built with PowerPoint (formats, sizes, effects, placements):
  31 → 46 match, 6 → 0 missing.
  - Now shown: TIFF (LZW, multipage), EMF (shapes, text, embedded bitmaps; in-tree player), WMF (rtf.js WMFJS).
  - EXIF-rotated JPEGs are no longer rotated twice (Office stores the rotation on the shape).
  - Recolour (grayscale, black and white, washout, duotone), brightness/contrast, transparency and "set
    transparent colour" are applied; shape picture fills (stretch, tile) and pictures in table cells are drawn.
  - Very large pictures (above 16 MP) are decoded within a size budget.
  - HEIC and JPEG XR show a named placeholder; linked (external) pictures show their path.
- The same picture decoder fixes Word and legacy files: `.docx` 9/14 → 14/14, `.doc` 9/12 → 12/12, `.ppt` 19/23 → 22/23
  pictures shown.

### Added
- `samples/pptx-images/` corpus, `tools/make-pptx-images.ps1` and `tools/pptx-images/` (PowerPoint COM ground truth
  and comparison); report in `docs/evidence/office/pptx-images/report.md`; Orca captures in `docs/evidence/orca-cad/`.

## [0.2.2] — 2026-11-16

### Fixed
- **Install from the Git URL** (`https://github.com/hangams84/orca-file-preview.git` in Orca → Settings → Plugins →
  Install, or `orca plugin install <url>`) failed with "plugin exceeds the install size or file count limit": Orca
  installs the newest `vX.Y.Z` tag and expects `orca-plugin.json` at the repository root, but the tags pointed at the
  whole source tree (tests, evidence, tools). Releases now commit only the plugin to the root of the `dist` branch and
  put the version tag there; the source is tagged `source-vX.Y.Z`. Every release checks the Git URL install in a fresh
  Orca. The installers' online source and the READMEs use the plain repository URL.
- Older tags (v0.1.0–v0.2.1) still point at the source tree, so installing exactly those by Git URL keeps failing;
  their release packages and executables are unaffected.

## [0.2.1] — 2026-11-13

### Fixed
- Windows updater (`update.cmd`, `FilePreviewSetup.exe /update`, `file-preview.ps1 update`) reported a checksum
  mismatch for every download: GitHub serves `.sha256` files as binary, so the hash text was parsed wrongly.
  The v0.2.0 Windows updater cannot update itself — download 0.2.1 once by hand. macOS/Linux were not affected.

### Verified
- Updater against the real v0.2.0 release: Windows 11 (fixed script) and Ubuntu 22.04/24.04 (6/6 each).

## [0.2.0] — 2026-11-13

### Added
- **Hangul documents**: `.hwp` (HWP 5) and `.hwpx` (OWPML) previews laid out from Hangul's own saved line
  layout; distribution-protected, password and HWP 3 files get a friendly message.
- **3D models**: `.stl` `.obj` `.ply` `.glb` `.gltf` (embedded) `.3mf` `.off` `.fbx` `.dae` (three.js): orbit/zoom/pan,
  fit, wireframe, shading, grid/axes, backgrounds.
- **Installers** for Windows (`.cmd` + PowerShell), macOS (`.command`) and Linux (`.sh`), with `update` (newest
  GitHub release, SHA-256 verified) and `uninstall`; executables `FilePreviewSetup.exe`, `File Preview Setup.app`,
  `file-preview-setup.run`.
- **Fidelity checks** (`tools/fidelity`): Word and Hangul ground truth vs the preview's page size, line positions,
  indents and font sizes.
- **CI** (`orca-compat`): fresh Orca installs of every release 1.4.247–1.4.258 on Linux, macOS and Windows
  (Windows 10 and 11 kernels), results written into README; Windows 7 refusal check.
- Platform tests in Docker (Ubuntu 22.04/24.04) and on GitHub's macOS runners.

### Fixed
- `.doc` files from other Word versions: page size, margins, spacing, line spacing, indents and pagination
  (layout fidelity vs Word 3/27 → 23/27 files within limits; all Word-made files pass).
- Word list bullets showed as empty boxes on Linux/macOS (Symbol-font characters).
- Installers hung when Orca was not running (Windows); Orca 1.4.248–1.4.251 have no `plugin install` — the
  folder is registered with `plugin dev load` there.

## [0.1.0] — 2026-11-12

First verified release: read-only previews for `.docx` `.doc` `.pptx` `.ppt` `.xlsx` `.xlsm` `.xls` `.ods` `.pdf`
`.txt` `.log` `.csv` `.tsv` `.html` `.htm` `.xhtml` `.svg` `.gif` `.bmp` in Orca 1.4.248+, on desktop and
browser/mobile clients. Five verification rounds (63 issues found, all high/medium fixed); final round 10/10
checks. [Release](https://github.com/hangams84/orca-file-preview/releases/tag/v0.1.0)

[0.2.2]: https://github.com/hangams84/orca-file-preview/releases/tag/v0.2.2
[0.2.1]: https://github.com/hangams84/orca-file-preview/releases/tag/v0.2.1
[0.2.0]: https://github.com/hangams84/orca-file-preview/releases/tag/v0.2.0
[0.1.0]: https://github.com/hangams84/orca-file-preview/releases/tag/v0.1.0
