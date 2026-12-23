# File Preview for Orca — 개발 문서 / Development docs

Orca 데스크톱(Windows · macOS · Linux)과 브라우저/모바일 클라이언트에서 문서 · 이미지 · 3D/CAD · 전자 설계 · 로봇/시뮬레이션 · 게임 엔진 · 데이터/AI · 화학 · 의료 영상 파일을 **읽기 전용으로 미리보기** 하는 Orca 플러그인입니다.

> HTML 버전: [index.html](index.html) · 원본 증빙 자료: [evidence/](evidence/)

## 지원 형식 / Supported formats

12개 분야, 57개 형식 / 12 fields, 57 formats. 같은 확장자를 여러 분야가 쓰면(`.sdf` `.xml` `.proto` `.mdl` `.bin`) 미리보기 도구 막대의 분야 메뉴로 고릅니다 / Suffixes shared by several fields are switched with the preview's field menu ([README](../README.en.md#field-menu)).

| 분야 / Field | 형식 / Format | 확장자 / Extensions | 엔진 · 기능 / Engine · what you see |
| --- | --- | --- | --- |
| **문서** / Documents | Word | `.docx` `.doc` | docx-preview · own OLE/CFB parser (detects `.doc` files saved as RTF, HTML or DOCX) |
|  | PowerPoint | `.pptx` `.ppt` | Own OOXML renderer · own PPT record parser |
|  | Excel | `.xlsx` `.xlsm` `.xls` `.ods` | SheetJS CE (Web Worker, formula fallback, virtual scrolling) |
|  | Hangul | `.hwp` `.hwpx` | HWP 5 and HWPX (OWPML), rendered with the line layout saved by Hangul. Distribution-protected files, password-protected files and HWP 3 files show a notice |
|  | PDF | `.pdf` | pdf.js (lazy rendering, Korean CMaps, password prompt) |
|  | Web | `.html` `.htm` `.xhtml` | DOMPurify + sandboxed iframe (scripts never run) |
|  | Tables | `.csv` `.tsv` | Own RFC 4180 parser (encoding and delimiter detection, sorting, filtering) |
|  | Text | `.txt` `.log` | Encoding detection (UTF-8/16, EUC-KR and more), line numbers, word wrap |
| **이미지 · 그래픽** / Images & graphics | Images | `.gif` `.bmp` `.svg` | Browser decoder (SVG scripts blocked, selectable background) |
|  | Photoshop · Illustrator | `.psd` `.psb` `.ai` | ag-psd + own compositing: composite image, layer tree (groups, masks, clipping, blend modes; toggling visibility recomposites), text layer contents, colour mode (RGB, CMYK, Lab, greyscale, indexed), bit depth, resolution, ICC name. AI: PDF-compatible files render their artboards with pdf.js, PostScript AI shows its embedded preview, XMP (fonts, swatches). An AI file Orca hands over as text shows what survived and offers to reopen the original file |
|  | GIMP · OpenRaster | `.xcf` `.xcf.gz` `.xcf.bz2` `.xcf.xz` `.ora` `.gbr` `.gih` `.pat` `.vbr` `.ggr` `.gpl` | Own XCF reader (all versions, RLE/zlib, 8–32-bit and float, indexed, greyscale): layer compositing (GIMP layer modes, masks, groups), layer tree with visibility toggles, info. Compressed XCF (own gzip/bzip2/xz decoding), ORA layer stacks. Brushes (GBR, GIH, VBR), patterns (PAT), gradients (GGR) and palettes (GPL) drawn with tables |
|  | Textures · photos · raw | `.dds` `.heic` `.heif` `.dng` | DDS: BC1–BC7 (BC6H HDR tone-mapped), uncompressed and float formats, mipmaps, cube maps, arrays, volumes, channel views. HEIC/HEIF: the browser decoder or libheif (WebAssembly, LGPL, a separate replaceable file): grids, rotation, alpha, auxiliary images, depth maps, EXIF. DNG: embedded preview and raw development (uncompressed, lossless JPEG, deflate; linearization, white balance, colour matrix, demosaic), EXIF |
| **다이어그램** / Diagrams | Diagrams | `.drawio` `.dio` `.vsdx` `.vsdm` `.vstx` `.vssx` | Own SVG renderer: draw.io (compressed and multi-page files, built-in shapes, connectors, styles, HTML labels sanitized with DOMPurify), Visio (master and style-sheet inheritance, every Geometry row, groups, connectors, text formatting, fill patterns, gradients, themes, EMF/WMF pictures, background pages). Page picker, pan, zoom, fit, dark canvas, links |
| **3D · CAD** / 3D & CAD | 3D models | `.stl` `.obj` `.ply` `.glb` `.gltf` `.3mf` `.off` `.fbx` `.dae` | three.js (WebGL, orbit, zoom, pan, touch, Draco and meshopt, parsing in a Web Worker). OBJ `.mtl` files and textures, glTF external `.bin` files and images, and DAE/FBX/3MF textures load from companion files (📁 or drop) |
|  | CAD (B-rep) | `.step` `.stp` `.stpz` `.iges` `.igs` `.brep` | OpenCascade (occt-import-js, WebAssembly, Web Worker): assemblies, part list, colors, tessellation quality setting. `.stpz` is gzip-compressed STEP |
|  | 2D CAD drawings | `.dxf` `.dwf` `.dwfx` | Own Canvas 2D renderer: DXF (ASCII and binary, R12–2018+, blocks, dimensions, hatches, MTEXT, Korean text), DWF (W2D streams, sheets, thumbnail fallback), DWFx (XPS pages, embedded fonts). Layer list, model/layout (viewport)/sheet picker, light/dark background, info bar. DXF external references (xrefs) and IMAGE entities load from companion files (xref layers appear as `XREF\|layer`) |
|  | AutoCAD drawings (separate plugin) | `.dwg` `.dwt` | **File Preview DWG** — [separate repository](https://github.com/hangams84/orca-file-preview-dwg), GPL-3.0-or-later, installed on its own (Git URL `https://github.com/hangams84/orca-file-preview-dwg.git`, source in [dwg-plugin/](dwg-plugin/README.md)). LibreDWG (WebAssembly, Web Worker) + Canvas: model/layouts, layers, blocks, Korean text, dimensions, hatches |
|  | SolidCraft designs | `.sc` `.solidcraft` | Own reader: feature timeline, sketches (SVG) and parameters of `.sc` packages (ZIP) and JSON designs; the 3D model from the saved display meshes, or meshed here from the exact B-rep (planes, cylinders, cones, spheres, tori, NURBS) with body colours. A design saved without its model shows its timeline and says SolidCraft rebuilds it |
|  | SolidWorks | `.sldprt` `.sldasm` `.slddrw` `.slddrt` `.prtdot` `.asmdot` `.drwdot` | Own container reader (OLE/CFB for 2014 and earlier, the 2015+ format): stored preview pictures, the part's display mesh in 3D, **3D assembly** (stored placements + meshes, or part files given with 📁), properties, configurations, referenced files, feature names, save history |
| **전자 설계** / Electronics | SPICE · OrCAD PSpice circuits | `.cir` `.sp` `.spi` `.spice` `.ckt` `.net` `.lib` `.out` | Own netlist reader + ngspice 46 (WebAssembly, PSpice compatibility mode) simulating inside the preview: transient, AC (dB/phase), DC and operating-point waveforms, `.STEP PARAM/TEMP` sweeps, ngspice `.control` scripts, included libraries via 📁 or drop. Part, node, model and subcircuit tables, highlighted source. Also model libraries (`.lib`) and PSpice output (`.out`); files of other tools with these suffixes show as text |
|  | OrCAD Capture · Allegro PCB | `.opj` `.dsn` `.olb` `.brd` | Own readers: project (`.opj`) tree and settings; Capture designs and libraries (`.dsn` `.olb`, CFB): schematics, pages, placed parts, packages (footprint, pins), symbols, strings; Allegro / OrCAD PCB boards (`.brd`, 16.x–19.0): release, units, a component placement map, nets, footprints, padstacks. Schematic wires, board outline and routing are not drawn. Specctra `.dsn` and Eagle `.brd` files are named as such |
|  | KiCad | `.kicad_sch` `.kicad_pcb` `.kicad_mod` `.kicad_sym` `.kicad_pro` `.kicad_wks` | Own S-expression parser + SVG renderer (KiCad 6–10, KiCad's newstroke stroke font): schematics, boards (layer toggles, front/back flip), footprints, symbol libraries, project summary, tooltips for pads, pins and nets. With the project folder: hierarchical sheet navigation and custom drawing sheets |
|  | EPLAN Electric P8 | `.edz` `.zw1` `.elk` `.ell` `.elr` `.els` `.ela` `.elp` `.elx` `.zx1` `.ema` `.emp` | Own 7z (LZMA/LZMA2) and ZIP reader: EDZ part data, pictures and PDF documents, **macro graphics** (PXF: lines, arcs, curves, text, per variant), project backups with properties, page descriptions, **parts list**, pictures and contents tree, link files + the 📁 project folder (`.edb`) |
|  | Altium Designer schematics | `.schdoc` `.schdot` `.schlib` | Own record reader (binary and ASCII save formats) + SVG renderer: sheet with border and title block, wires, buses, net labels, power ports, ports, sheet symbols, components in every part and display mode, pins, parameters, notes and embedded images. Click a component for its inspector; components (BOM) and nets tables. Libraries: symbol list, part and display-mode switch, pins table. With the project folder, sheet symbols open their sub-sheets |
|  | Altium Designer boards · libraries | `.pcbdoc` `.pcblib` `.pcbdot` `.intlib` | Own reader: 2D board with layer list and toggles, front/back flip — tracks, arcs, pads (round, rectangular, octagonal, rounded, slots), vias, fills, poured regions, texts, board outline and cut-outs. Click a component, pad or track for details and net highlight; components and nets tables. Footprint libraries with a pads table. Integrated libraries: symbols, parameters and linked footprints |
|  | Altium Designer projects | `.prjpcb` `.libpkg` `.outjob` `.prjpcbstructure` `.harness` | Project overview: documents by kind, parameters, variants, output groups, hierarchy (from `.PrjPcbStructure` or the sheets); with 📁 the documents open in the preview. Output jobs, structure caches and harness definitions as tables |
| **로봇 · 시뮬레이션** / Robotics & simulation | Robot descriptions (ROS) | `.urdf` `.xacro` | Own XML reader + xacro processor (ROS 2 xacro 2.x rules, safe expression evaluator without eval) + three.js: kinematic tree, primitive shapes, origins and materials, all six joint types, limits, mimic, joint sliders, visual/collision/frame/joint-axis toggles. Also opens `.urdf.xacro`. Meshes and `xacro:include` files load from companion files |
|  | Gazebo worlds and models (SDFormat) | `.sdf` `.world` | Own SDFormat 1.4–1.11 reader + the robot scene (three.js): worlds with many models, `<include>` (merge too), nested models, frames, `relative_to` and `placement_frame`, primitives (cone too), meshes, polylines, heightmaps and roads, materials (PBR metal and specular workflows, Gazebo/* materials), all nine joint types (ball, universal, screw, gearbox too). **Sensors** drawn by kind (camera, depth, RGB-D, thermal, segmentation and logical camera frustums, lidar fans with their vertical layers, sonar cone, IMU, GNSS, altimeter, magnetometer, force-torque and contact markers) with a sensor table (type, rate, topic, noise, link); **lights** (directional rays, spot cones, point ranges) with a light table; world settings (physics profiles, gravity, magnetic field, atmosphere, wind, scene, geodetic origin, the GUI camera as the opening view); **actors** walking their scripted trajectories (play, time slider); populations (grid, random, uniform, linear; 1,000 clones stay responsive); saved `<state>` poses; inertia toggle (centre of mass + equivalent box); plugin parameter tree; Gazebo Classic vs Gazebo Sim detection; a searchable contents tree linked to the 3D selection; a count of elements not drawn. Chemistry SD files open through the [field menu](../README.en.md#field-menu), binary `.sdf` files as file info |
|  | OpenUSD (Isaac Sim) | `.usd` `.usda` `.usdc` `.usdz` | three.js USD loader (incl. binary USDC) + own USDA parser and stage composition (sublayers, references, payloads, variants): 3D view (upAxis, metersPerUnit), prim tree with search, physics (articulations, rigid bodies, colliders, joint limits, drives, PhysX), stage metadata; external layers and textures via 📁 |
|  | ROS logs (rosbag) | `.bag` `.mcap` `.db3` `.db3.zstd` `.mcap.zstd` | Own readers: ROS 1 bag (uncompressed, bz2 and lz4 chunks), MCAP (lz4 and zstd chunks; ros1, CDR, JSON and Protobuf messages), ROS 2 rosbag2 SQLite (pre-Iron bags without stored definitions are decoded with built-in message definitions). Panels by message type: time-series charts of numeric fields, image, compressed image and depth playback (H.264 via WebCodecs), LaserScan, PointCloud2 in 3D, path and odometry trajectories, OccupancyGrid maps, tf tree, log and message tables. **Synchronized playback** on one timeline (play, step, speed, seek; clicking a chart or table row seeks). The File Preview panel reads by range and opens bags of several GB. Message definitions are read in `.msg` form and as ROS 2 IDL; whole-file zstd `.db3.zstd` and `.mcap.zstd` are decompressed in memory (up to 2 GiB). Multi-GB bags: the [Large File extension](https://github.com/hangams84/orca-file-preview-largefile-extention) writes a summary MCAP under 45 MB (whole-duration overview, time window, topic selection, split rosbag2 folders merged) that opens in this preview |
| **시뮬레이션 · 동역학** / Simulation & dynamics | MuJoCo (MJCF) | `.mjcf` `.xml` | Own MJCF reader + the robot scene (three.js): body tree, defaults and classes (`<default>`), every geom type, `<include>`, meshes and textures via 📁, joint sliders, keyframes, actuator, sensor, tendon, equality and contact tables. Nothing is simulated |
|  | MATLAB Simulink | `.slx` `.mdl` | Own reader (SLX packages, text MDL): block diagrams as SVG, subsystem navigation with a breadcrumb, block inspector (parameters), solver settings, thumbnail. Stateflow charts are listed, not drawn. Nothing in the model runs |
|  | Adams | `.adm` | Own Adams/Solver dataset reader: parts, markers, joints, motions and forces, GRAPHICS shapes in 3D, joint sliders and tables. Expressions (`FUNCTION=`) are not evaluated. Adams View binaries (`.bin` in the File Preview panel) show file facts only |
|  | RecurDyn | `.rdyn` | File facts only (container, version strings, embedded pictures): the layout is not published |
|  | CoppeliaSim | `.ttt` `.ttm` | Own reader: header facts, object tree, thumbnail, shape meshes where they can be recovered. Joints are shown as fixed frames |
|  | Webots | `.wbt` `.proto` | Own reader + the robot scene: scene tree, joints with limits, devices (cameras, lidars, sensors), DEF/USE, local PROTOs expanded via 📁, missing or web PROTOs as labelled placeholder boxes. PROTO template code is not run |
|  | Protocol Buffers · XML | `.proto` `.xml` | Protocol Buffers schema tree (package, messages, fields, oneofs, enums, services); a generic XML element tree with search. Other formats with the same suffix: [field menu](../README.en.md#field-menu) |
| **게임 엔진** / Game engines | Unity | `.unity` `.prefab` `.asset` `.mat` `.anim` `.controller` `.meta` `.unitypackage` | Own Unity YAML reader: hierarchy with inspector, 3D layout of transforms (built-in primitives, material colours, prefab instances), materials, animation curve plots, state machine diagram, `.meta` importer settings, binary SerializedFile header/types/objects, package file tree with preview images and contained assets that open in place; real meshes from FBX, OBJ, DAE and glTF model files (📁 or inside the package; sub-mesh chosen by the `.meta` fileID) |
|  | Unreal Engine | `.uasset` `.umap` `.uproject` `.uplugin` | Own package reader (UE4 and UE5 editor-saved files): package summary, thumbnails, names/imports/exports tables, actors in a level, soft references, asset registry; project/plugin descriptors (modules, plugins). Cooked packages and IoStore are reported only |
| **데이터 · AI** / Data & AI | AI models (PyTorch) | `.pt` `.pth` `.ckpt` `.chkpt` `.pt2` `.ptl` `.safetensors` | Own pickle interpreter that **never runs code**: state_dict, whole pickled modules, TorchScript, torch.export, Lightning checkpoints, legacy pickles, safetensors. Seven views (**operator graph**, module tree, layer table, parameter map, inferred architecture diagram, **tensor inspector**, checkpoint info) and SVG/PNG/JSON/Markdown export. The File Preview panel reads files in byte ranges, so it opens multi-GB files as well as bin and pkl files recognized by content |
|  | AI models (ONNX, TFLite, GGUF, Keras, NumPy) | `.onnx` `.tflite` `.gguf` `.keras` `.h5` `.hdf5` `.npy` `.npz` | Shown in the same views: operator graphs for ONNX, TFLite and Keras, GGUF metadata and quantized tensor values (Q4_K and more), HDF5 and NumPy arrays. ONNX external data via the 📁 folder |
|  | NumPy data views | `.npy` `.npz` | Depth maps and 2-D arrays as colour-mapped images (value range, 0/NaN as invalid, hover readout); RGB(A) images; N×3+ point clouds; D×H×W voxels with a cut slider and slices (next to the tensor views) |
|  | Point clouds | `.pcd` `.las` `.laz` (and point-only `.ply`) | Own PCD (ascii, binary, binary_compressed) and LAS 1.0–1.4 readers + laz-perf (WebAssembly): colour by RGB, elevation, intensity, ASPRS class, return number, GPS time or extra fields; point size; header, VLRs, CRS and field statistics; large clouds subsampled uniformly |
|  | Voxels | `.vox` | MagicaVoxel: voxel meshes with hidden faces culled; palette, scene placements, materials and layers |
|  | Map / GIS data | `.geojson` `.topojson` `.kml` `.kmz` `.gpx` `.shp` `.dbf` `.gpkg` `.qgs` `.qgz` | Own readers + proj4 (coordinate systems) + sql.js (GeoPackage): vector map by layer (pan/zoom, graticule, scale bar), attribute popup on click, sortable and filterable attribute table, GPX elevation profile, Korean CRSs (EPSG:5186 …), CP949 attributes, QGIS project layers and styles. Shapefile side files and QGIS data via 📁. No basemap (no network) |
| **화학** / Chemistry | PDB · PDBQT | `.pdb` `.pdbqt` | Own reader: models, chains, HELIX/SHEET secondary structure, bonds from CONECT records or atom distances, B-factors. PDBQT: partial charges, AutoDock atom types, torsion tree, Vina poses with their binding affinity. Binary Microsoft debug-symbol `.pdb` files show file facts |
|  | MOL2 | `.mol2` | Tripos MOL2 with several molecules: atom types, partial charges, bond orders, residues |
|  | MDL molfile · SD file | `.mol` `.sdf` | V2000 and V3000 molfiles, SD files with data items (record table). `.sdf` is told apart from Gazebo SDFormat with the [field menu](../README.en.md#field-menu) |
|  | SMILES | `.smi` `.smiles` | Own SMILES parser with a 2D structure layout (coordinates generated) |
| **의료 영상** / Medical imaging | DICOM | `.dcm` | Own reader: explicit and implicit VR, big endian, deflated, sequences, private tags, character sets (Korean too), multi-frame and enhanced objects. Transfer syntaxes decoded: uncompressed (LE, BE), deflated, RLE lossless, JPEG baseline, JPEG lossless (JPEG 2000, JPEG-LS, HTJ2K and MPEG show the header and a message). Series assembled from the 📁 folder in slice-position order (series picker), DICOMDIR tree. The File Preview panel also opens `DICOMDIR` and extension-less DICOM files |
|  | NIfTI · ANALYZE | `.nii` `.nii.gz` | NIfTI-1/2, every datatype, sform/qform orientation, 4D/5D. The File Preview panel also opens `.hdr`/`.img` pairs (NIfTI, ANALYZE 7.5) |
|  | NRRD | `.nrrd` `.nhdr` | Attached and detached data (`.nhdr` + its data file via 📁); raw, gzip, bzip2, ascii and hex encodings |
|  | MetaImage | `.mha` `.mhd` | Single-file `.mha`; `.mhd` + its `.raw`/`.zraw` data file (via 📁) |
| **3D 프린팅 · CNC** / 3D printing & CNC | G-code (3D printers) | `.gcode` `.g` `.gco` | Own interpreter: G0/G1, G2/G3 arcs (I/J and R), absolute and relative positions and extrusion (G90/G91, M82/M83, G92), inch/mm, firmware retraction (G10/G11), tool changes. Layers from slicer comments or Z; features from the slicer comments (PrusaSlicer, Cura, Simplify3D and Bambu Studio/OrcaSlicer styles). Colour by feature, speed, layer height, width, extruder, fan, temperature or layer; travel toggle; layer range sliders; play/scrub simulation with the code listing linked both ways (click a line or the toolpath); embedded thumbnails (PNG, JPG, QOI), slicer settings and statistics |
|  | Binary G-code | `.bgcode` | Own reader for the binary G-code format: heatshrink and MeatPack decoding, CRC check, metadata and thumbnails; drawn like G-code |
|  | Sliced 3MF | `.gcode.3mf` | The G-code of each plate (`Metadata/plate_N.gcode`) with a plate picker, plate pictures and filament colours from the slice info |
|  | CNC programs | `.nc` `.ngc` `.mpt` `.mpf` `.spf` `.tap` `.cnc` | Own interpreter with dialect detection: Fanuc/ISO (O numbers, M98/M99 subprograms, macro variables with IF/GOTO/WHILE, canned cycles G73/G81–G89 expanded, lathe programs), LinuxCNC (o-word subroutines and loops, numbered and named parameters, expressions), Sinumerik (R parameters, DEF variables, IF/FOR/WHILE/REPEAT, CR= arcs, TRANS/ROT frames, CYCLE81–89 expanded, other cycles as markers). Rapids and cuts in their own colours, arcs in G17/G18/G19, work offsets, inch/mm, tool list with a colour per tool, machining extents, cycle time, highlighted code listing, scrubber, and a warning for every word that is not drawn. A `.nc` file that is NetCDF data shows its dimensions, variables and attributes |

## 검증 라운드 요약 / Verification rounds

![pass rate](evidence/charts/pass-rate.svg)

![issues](evidence/charts/issues.svg)

| Round | 날짜 | 커밋 | 정적 검사 | 브라우저 하네스 | Orca 앱 | 발견/수정 |
| --- | --- | --- | --- | --- | --- | --- |
| [1](#round-1) | 2026-11-12 06:03 | `858c111` | 6/6 | 168/168 | 52/52 | 15/14 |
| [2](#round-2) | 2026-11-12 06:33 | `7ed1655` | 7/7 | 168/168 | 52/52 | 18/18 |
| [3](#round-3) | 2026-11-12 07:15 | `9d6ca3a` | 7/8 | 168/168 | 57/58 | 11/10 |
| [4](#round-4) | 2026-11-12 08:02 | `459a5dc` | 8/9 | 220/220 | 66/68 | 14/14 |
| [5](#round-5) | 2026-11-12 08:31 | `0c7fc8c` | 10/10 | 220/220 | 68/68 | 5/1 |
| [6](#round-6) | 2026-11-13 08:49 | `2d02e1e` | 10/10 | 280/280 | 86/86 | 9/8 |
| [7](#round-7) | 2026-12-16 11:00 | `7e00a2c` | 9/9 | 568/568 | 0/0 | 8/8 |
| [8](#round-8) | 2026-12-17 03:42 | `d2879f0` | 9/9 | 772/772 | 0/0 | 9/9 |
| [9](#round-9) | 2026-12-17 10:21 | `98c60c0` | 9/9 | 936/936 | 0/0 | 8/8 |
| [10](#round-10) | 2026-12-18 04:15 | `fd2d1c3` | 9/9 | 948/948 | 0/0 | 5/4 |
| [11](#round-11) | 2026-12-18 07:38 | `505d0ee` | 9/9 | 952/952 | 0/0 | 5/5 |
| [12](#round-12) | 2026-12-22 05:22 | `c515217` | 11/11 | 952/952 | 0/0 | 4/4 |
| [13](#round-13) | 2026-12-22 09:24 | `ce5c0d4` | 9/11 | 1224/1224 | 0/0 | 8/8 |
| [14](#round-14) | 2026-12-22 12:28 | `b65d4f0` | 11/11 | 1224/1224 | 0/0 | 1/1 |
| [15](#round-15) | 2026-12-23 10:37 | `049e9ea` | 9/12 | 1396/1396 | 488/496 | 8/7 |
| [16](#round-16) | 2026-12-23 12:59 | `730be78` | 12/12 | 1396/1396 | 482/482 | 1/1 |

### Round 1

커밋 `858c111` · 2026-11-12T06:03:19.387Z · Orca 1.4.257 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 5 · failed 0 |
| orca plugin check (static) | ✅ | "" |
| Browser harness (4 profiles) | ✅ | 168 / 168 passed |
| Orca app screenshots (plugin shot) | ✅ | 52 / 52 rendered in Orca; 32 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R1-1 | medium | pdf | PDF pages blank in Orca captures and in hidden/occluded windows | Orca captures at first paint (mostly a timing artifact); drawing also relied on IntersectionObserver and pdf.js requestAnimationFrame, which pause in hidden windows | Visibility from scroll geometry, rAF-free print-intent fallback, harness --no-raf mode with pixel check (24/24) | fixed |
| R1-2 | medium | sheet | Formula cells without cached values show '=C2*D2' instead of a result | Files written by scripts (openpyxl) store no cached values; SheetJS CE does not calculate | Safe formula evaluator (no eval) for common operators and functions, with unit tests (fp-office) | fixed |
| R1-3 | low | docx/pptx | Body text falls back to a serif font when Office fonts are missing | Documents name Calibri/Cambria/맑은 고딕, which macOS, Linux and phones lack | @font-face local() aliases to metric-compatible or platform fonts (fp-office); note: sample.docx body is Cambria by design, so it stays serif where a Cambria alias exists | fixed |
| R1-4 | medium | build | Plugin folder exceeded Orca's 50 MiB limit | Orca counts the whole folder: node_modules, Orca child worktrees and evidence screenshots | Shipped plugin moved to plugin/ (manifest, editor, vendor only: about 6 MB) | fixed |
| R1-5 | low | tooling | orca plugin test fails: cannot import ./orca-runtime.mjs | Orca's Windows test loader rejects its own runtime when the plugin is on a different drive (D:) than Orca (C:) | verify.mjs runs unit tests from a temporary copy on the system drive | fixed |
| R1-6 | info | orca | txt/csv/tsv/log/html/svg open in Orca's own Source view first | Orca always treats suffixes it opens itself (and text-looking files) as priority 'option' | Documented: switch with the view toggle at the tab's top right; preview editors are registered for these suffixes | documented |
| R1-7 | high | core | A .doc that is really DOCX stayed on the spinner in Orca captures; every file rendered twice | Orca delivers the same document more than once; the dedupe compared object identity | main.ts dedupes by file type and bytes; verify.mjs opens, waits, then captures | fixed |
| R1-8 | medium | ppt | Extra "기타 그림" gallery with a placeholder picture after the last slide | All unplaced blips (thumbnail/master pictures) were shown | Only slide-referenced, decodable pictures (fp-legacy) | fixed |
| R1-9 | low | ppt | PPT 97 slide text smaller and tighter than the same slide elsewhere | Font size / master text style defaults | Read sizes from master text styles (fp-legacy) | fixed |
| R1-10 | low | ppt/doc | Korean glyphs heavier than Latin, lines nearly touch | Font stack without Korean fallbacks | Korean font fallbacks and line-height (fp-legacy) | fixed |
| R1-11 | medium | docx | DOCX unreadable on phones (page fitted at ~43%, ~5 px text) | Fixed page width scaled down to fit | Reading/reflow mode by default on phones (fp-office) | fixed |
| R1-12 | medium | docx | Word table style and cell padding not applied | docx-preview ignores conditional table formatting and default cell margins | CSS fallbacks for header/banding and padding (fp-office) | fixed |
| R1-13 | low | docx | List bullets without hanging indent | Numbering indents not applied | Numbering CSS (fp-office) | fixed |
| R1-14 | low | sheet | Dates cut off in narrow columns | No overflow into empty neighbours | Excel-like overflow / minimum widths (fp-office) | fixed |
| R1-15 | low | sheet | .xls column widths about twice the .xlsx widths | BIFF width unit conversion | Prefer wpx, then wch (fp-office) | fixed |

증빙: [harness](evidence/round-1/harness/) · [orca](evidence/round-1/orca/) · [summary.json](evidence/round-1/summary.json)

### Round 2

커밋 `7ed1655` · 2026-11-12T06:33:40.913Z · Orca 1.4.257 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 17 · failed 0 |
| orca plugin check (static) | ✅ | "" |
| Browser harness (4 profiles) | ✅ | 168 / 168 passed |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 42 / 42 passed |
| Orca app screenshots (plugin shot) | ✅ | 52 / 52 rendered in Orca; 32 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R2-1 | high | ppt | Legacy .ppt slides blank in a hidden/occluded window | Slides were built only from IntersectionObserver callbacks; the harness counted 'ready' as a pass | Geometry-based visibility fallback like pdf.ts (fp-legacy); harness now requires visible content for 'ready' | fixed |
| R2-2 | medium | doc (RTF) | RTF character colour and size ignored (red 14pt text shown black) | RTF reader dropped \cfN / \fsN inside groups | Colour table and font size per run (fp-legacy) | fixed |
| R2-3 | low | ppt | Legacy .ppt subtitle colour differs from the .pptx | Not a .ppt bug: the .ppt matches the PDF (#898989); the .pptx tint maths was off (see R2-7) | Covered by R2-7 | fixed |
| R2-4 | low | ppt | Korean run in a .ppt title smaller and not bold | Fixture set only Western font attributes for the Hangul run | Fixture regenerated with East Asian size/weight; renders 32 pt bold | fixed |
| R2-5 | low | pptx/ppt | Slide frames differ between .pptx and .ppt | Two renderers with separate frame styles | One frame style: shadow, no double border, same number badge (fp-office, fp-legacy) | fixed |
| R2-6 | medium | docx | DOCX reading mode: tight table cells, headings flush on content, list indent, large gap at page breaks | Reading-mode CSS drops cell margins and paragraph spacing; page break rendered as a spacer | Reading-mode spacing rules (fp-office) | fixed |
| R2-7 | low | pptx | Tinted theme colours too dark (subtitle #404040 instead of #898989) | Tint applied in RGB instead of PowerPoint's HSL luminance formula | Office colour transforms in linear RGB (tinted tx1 = #898989) with unit tests | fixed |
| R2-8 | low | pptx | Shape labels cross the shape outline (chevron, triangle) | Text placed in the bounding box, not the preset's text rectangle | Preset text insets (fp-office) | fixed |
| R2-9 | low | sheet | Formula indicator marks poke past cell borders | Overlay positioned outside the cell | Clip indicator inside the cell (fp-office) | fixed |
| R2-10 | low | pdf | Page box shows 2/3 when the first page is at the top | Current page picked by the most visible page | Page whose top is nearest the viewport top (fp-media) | fixed |
| R2-11 | low | svg/image | Black SVG text unreadable on the dark checkerboard | Transparency background follows the dark theme only | Background toggle (checker light/dark, white, black) (fp-media) | fixed |
| R2-12 | low | core | Error cards show developer text ('PreviewError: cfb · 35 B') | Diagnostic line always visible | Moved into a collapsed Details element; consistent error codes | fixed |
| R2-13 | low | core | Toolbar file info cut off with … on phones | Single-line ellipsis | Info gets its own wrapping row on phones | fixed |
| R2-14 | medium | tooling | Orca editor captures show the loading state for slow renderers; verify left sample tabs open | plugin shot mounts a fresh frame and captures at first paint | plugin shot used as a mount/error check; finished renders captured from a few real open tabs (window capture, cropped) | fixed |
| R2-15 | medium | tooling | Harness passed previews that were blank | 'ready' state alone counted as a pass | Harness requires visible text/image/canvas in the first viewport | fixed |
| R2-16 | high | sheet | A damaged (bit-flipped) .xlsx freezes the preview for about 60 s | SheetJS parses on the main thread and loops on corrupted input (found by the fuzz pass) | Spreadsheets parse in a module Web Worker with a 10 s limit; damaged file now shows a friendly error at ~10.8 s with the page responsive; verified in Orca | fixed |
| R2-17 | medium | tooling | Fuzz run stalled on a frozen page | In-page checks had no timeout; same-origin pages share a renderer process | Harness records 'did not settle' and continues in a fresh browser context | fixed |
| R2-18 | medium | pdf | Damaged PDFs raised unhandled rejections (5-15 page errors per fuzzed file) | pdf.js prefetch promises without handlers; getPage failures thrown | Per-page error tiles, A4 fallback for page 1, worker entry that downgrades pdf.js internal rejections (fp-media) | fixed |

증빙: [harness](evidence/round-2/harness/) · [orca](evidence/round-2/orca/) · [summary.json](evidence/round-2/summary.json)

### Round 3

커밋 `9d6ca3a` · 2026-11-12T07:15:07.207Z · Orca 1.4.257 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 64 · failed 0 |
| orca plugin check (static) | ✅ | "" |
| Browser harness (4 profiles) | ✅ | 168 / 168 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 253 / 253 settled (135 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 42 / 42 passed |
| Orca app: editor mounts without errors (plugin shot) | ❌ | 51 / 52 mounted in Orca; 32 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R3-1 | medium | core/renderers | 'ResizeObserver loop completed' errors in Orca logs; fails the Orca mount check for a .ppt delegated to the .pptx renderer at 390px | ResizeObserver callbacks changed layout synchronously | All 5 observers defer and coalesce layout work and skip unchanged sizes (fp-media); confirm in round 4 | fixed |
| R3-2 | low | html | Malformed fragment link (#%E0%A4%A) threw an uncaught URIError | decodeURIComponent without try/catch | Undecodable fragments treated as not found (security review S-1) | fixed |
| R3-3 | medium | html | Defense in depth: preview iframe was unsandboxed | srcdoc iframe without sandbox (sandbox="" does not render in Orca) | sandbox="allow-same-origin" without allow-scripts; verified rendering in real Orca with UTF-16 .xhtml fixtures (S-2) | fixed |
| R3-4 | low | html | CSS filter missed escaped @import and image-set() | Regex on raw CSS text | Normalise escapes; drop loading tokens (S-3) | fixed |
| R3-5 | info | html | Link click opened the browser without showing the URL | Direct shell.openExternal | Confirm bar with the full URL first (S-5) | fixed |
| R3-6 | info | html | CSP console errors from DOMPurify's inert documents ('base-uri none') | Inert DOMParser documents report CSP violations | Documented as noise; proven not executable | documented |
| R3-7 | medium | sheet/docx | 100k-row .xlsx took 5.4 s to first content; zoom long tasks of 620-740 ms | Whole grid parsed and built | Parse at most 20,000 rows, virtualised rows; docx content-visibility: 2.2-2.4 s, no long task > 70 ms (fp-office) | fixed |
| R3-8 | low | a11y | Muted text on muted fill 4.40:1 (below 4.5:1) | Badge colours | Badge fixed in core/ui.ts; sheet headers and doc/ppt notes left for round 4; doc/ppt notes and sheet headers fixed in round 4 (theme-switch 0 warnings) | fixed |
| R3-9 | low | core | '+' zoomed out above 800% | stepZoom edge case | Fixed with keyboard shortcuts (fp-media) | fixed |
| R3-10 | info | html | UTF-16 and .xhtml HTML | Orca opens text-like files in Source; UTF-16 files open in the plugin directly | Added .xhtml; UTF-16 fixtures used to verify html.ts inside Orca | fixed |
| R3-11 | low | tooling | Window captures not cropped (sidebar included) | Inline python -c mangled by shell quoting | tools/crop.py called without a shell | fixed |

증빙: [harness](evidence/round-3/harness/) · [orca](evidence/round-3/orca/) · [summary.json](evidence/round-3/summary.json)

### Round 4

커밋 `459a5dc` · 2026-11-12T08:02:50.349Z · Orca 1.4.257 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 72 · failed 0 |
| orca plugin check (static) | ✅ | "" |
| Browser harness (4 profiles) | ✅ | 220 / 220 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 55 / 55 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 321 / 321 settled (152 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 55 / 55 passed |
| Orca app: editor mounts without errors (plugin shot) | ❌ | 60 / 62 mounted in Orca; 48 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R4-1 | high | doc | Crafted .doc could loop forever in the piece-table walk | Signed skip length allowed p to stand still or move back | Unsigned length, strictly increasing cursor, unit test (fp-legacy) | fixed |
| R4-2 | high | pdf | PDFs fail on iOS 16-17.3, Safari 16 and older Android WebViews | pdf.js modern build needs Promise.withResolvers and newer built-ins | pdf.js legacy build + targeted polyfills (page and worker); harness --old-engine 55/55 | fixed |
| R4-3 | medium | core/legacy | A render superseded mid-load could write into the newer render and leak observers | No abort checks after awaits; stale cleanup stored | main.ts releases superseded renders; abort checks in delegate/fallbacks (fp-legacy) | fixed |
| R4-4 | medium | docx | Document hyperlinks navigated the preview frame (incl. javascript: hrefs) | docx-preview renders live <a href> from relationships | Intercept clicks, confirm bar, http(s)/mailto only (fp-office) | fixed |
| R4-5 | medium | docx | Object URLs for images/fonts leaked on every re-render | docx-preview never revokes them | Track and revoke on abort (fp-office) | fixed |
| R4-6 | medium | pdf | ResizeObserver could stay attached after a re-render; canvases kept alive | Registered after an await without an abort check; no canvas release | Abort checks; canvases zeroed; document destroyed (fp-media) | fixed |
| R4-7 | medium | core | Stale root.onscroll kept the previous document alive | reset() did not clear renderer handlers | reset() clears onscroll/onkeydown/style | fixed |
| R4-8 | low | image/html | GIF controls could land in a newer toolbar; HTML links unwired after a slow iframe load | Missing abort check; wiring only once | Abort check; re-wire on each load (fp-media) | fixed |
| R4-9 | low | doc/csv | Quadratic work on many field pairs (.doc) or long-space cells (CSV) | Per-character array scan; backtracking regex | Counter; trim and length cap (fp-legacy) | fixed |
| R4-10 | low | zip | Text fallbacks fail before Safari 16.4; zip bombs inflate everything | DecompressionStream('deflate-raw') unguarded; unzipSync without a filter | Feature detection with fflate fallback; entry filter and size cap (fp-legacy, fp-office) | fixed |
| R4-11 | low | a11y | Muted text contrast 4.40:1 in sheet headers | --orca-muted-foreground on --orca-muted | --orca-foreground on --orca-muted (fp-office); doc/ppt notes in progress (fp-legacy) | fixed |
| R4-12 | info | core | Round-3 ResizeObserver loop errors confirmed gone in Orca logs | - | Deferred observer work (R3-1) verified: 0 occurrences during round 4 | fixed |
| R4-13 | low | html | XSS fixture failed the Orca mount check with a CSP 'base-uri' report | DOMPurify's inert parse of a <base> vector triggered a CSP report (blocked, not executed) | Strip <base> tags before sanitising; Orca mount errors now empty | fixed |
| R4-14 | info | tooling | Cross-engine coverage | Only Chromium was tested | Harness --engine webkit (Safari engine) added for round 5 | fixed |

증빙: [harness](evidence/round-4/harness/) · [orca](evidence/round-4/orca/) · [summary.json](evidence/round-4/summary.json)

### Round 5

커밋 `0c7fc8c` · 2026-11-12T08:31:39.063Z · Orca 1.4.257 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 72 · failed 0 |
| orca plugin check (static) | ✅ | "" |
| Browser harness (4 profiles) | ✅ | 220 / 220 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 55 / 55 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 110 / 110 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 321 / 321 settled (152 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 55 / 55 passed |
| Orca app: editor mounts without errors (plugin shot) | ✅ | 62 / 62 mounted in Orca; 48 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R5-1 | medium | pptx | 'Chevron' label broke mid-word into a column of letters | overflow-wrap: break-word splits words that do not fit the shape's text rectangle | overflow-wrap: normal; word-break: keep-all (words never split, like PowerPoint); pptx harness re-run 8/8 after the round-5 run (evidence: fix-sample-shapes.pptx.desktop-dark.png) | fixed |
| R5-2 | low | html | A long unbreakable string in an HTML <listing> is cut at the right edge (Chromium) | Author content without wrap points; the preview keeps the page's own CSS | Documented: horizontal scroll inside the preview reaches it | documented |
| R5-3 | low | html (WebKit) | WebKit: the harness's target=_top click shows no 'links cannot be opened here' bar | Click event path differs in WebKit's iframe; navigation is still blocked (security checks pass) | Documented; manual check on Safari recommended | documented |
| R5-4 | info | gif (WebKit) | No GIF pause button in WebKit | ImageDecoder is unavailable; GIF animates natively (intended fallback) | Documented | documented |
| R5-5 | info | evidence | Last toolbar button clipped at the right edge in window captures | Crop box edge (Orca's own toolbar is clipped at the same x) | Capture artifact, not a plugin defect | documented |

증빙: [harness](evidence/round-5/harness/) · [orca](evidence/round-5/orca/) · [summary.json](evidence/round-5/summary.json)

### Round 6

커밋 `2d02e1e` · 2026-11-13T08:49:36.547Z · Orca 1.4.258 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 131 · failed 0 |
| orca plugin check (static) | ✅ | "" |
| Browser harness (4 profiles) | ✅ | 280 / 280 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 70 / 70 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 140 / 140 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 429 / 429 settled (234 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 70 / 70 passed |
| Orca app: editor mounts without errors (plugin shot) | ✅ | 80 / 80 mounted in Orca; 60 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R6-1 | high | doc | .doc files from other Word versions: wrong page size, margins, spacing, indents, pagination (user report) | Section/paragraph/character properties and styles not applied; no pagination | Word 97 and 6/95 SPRMs, STSH inheritance, SEP/PAP/CHP/TAP, page layout at physical size; fidelity 3/27 -> 23/27 (all Word-made files pass) | fixed |
| R6-2 | high | hwp | Korean .hwp/.hwpx not supported (user report) | No renderer | HWP 5 / HWPX renderer laid out from Hangul's saved line layout; fidelity 23/23 | fixed |
| R6-3 | medium | 3d | 3D models requested (user request) | No renderer | three.js renderer for 9 formats; verified in Orca incl. WebGL | fixed |
| R6-4 | medium | 3d | 3D model off-centre in Orca | Vertical fit used the bounding sphere; canvas size depended on an injected stylesheet | Fit from projected outline, inline sizes, refit on resize | fixed |
| R6-5 | high | installer | Windows installer hung when Orca was closed | Pipe inherited by the launched Orca app | Output via temp files | fixed |
| R6-6 | medium | installer | Orca 1.4.248-1.4.251 have no plugin install | CLI difference | dev load fallback in installers and CI | fixed |
| R6-7 | low | docx | Word bullets showed as boxes on Linux/macOS | Symbol-font private-use characters | Mapped to Unicode | fixed |
| R6-8 | info | fidelity | 4 .doc fixtures outside limits | sample.doc/sample-rtf.doc: Word adds a gap before Hangul in these LibreOffice-made files; sample-html.doc is HTML (text view); sample-docx.doc is a DOCX drawn by docx.ts | Documented | documented |
| R6-9 | info | evidence | BMP looked off-centre in an Orca capture | Fixed crop box cut the editor pane | Crops now drop only the left sidebar | fixed |

증빙: [harness](evidence/round-6/harness/) · [orca](evidence/round-6/orca/) · [summary.json](evidence/round-6/summary.json)

### Round 7

커밋 `7e00a2c` · 2026-12-16T11:00:18.892Z · Orca 1.4.311 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 379 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 568 / 568 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 142 / 142 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 284 / 284 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 897 / 897 settled (525 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 142 / 142 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R7-1 | medium | solidcraft | SolidCraft 3D CAD designs (.sc, .solidcraft) requested (user request) | No renderer | Package/JSON reader, feature timeline, sketches, parameters; 3D from display meshes or from the saved native B-rep meshed here (Delaunay in the face parameter space); volumes within 0.2 % of SolidCraft's measure | fixed |
| R7-2 | medium | spice | PSpice circuit simulation requested (user request) | No renderer, no simulator | SPICE/PSpice netlist reader and ngspice 46 (WebAssembly, PSpice mode) in a worker; PSpice-only statements adapted (.STEP, .PROBE, nom.lib, .TRAN 0, .DC LIN); waveform plot; results checked against circuit theory | fixed |
| R7-3 | medium | orcad | OrCAD PCB design files requested (user request) | No renderer | Readers for .opj projects, Capture .dsn/.olb (CFB) and Allegro .brd (16.x-19.0): structure, pages, placed parts, packages, nets, placement map; checked against public files (not distributed) | fixed |
| R7-4 | high | 3d | Truncated text BREP files hang the CAD engine (fuzz: sample.trunc50/90.brep timed out) | OpenCascade loops forever when the TShapes table ends early | brepTruncated() pre-check: a text BREP must hold all announced shapes and the root reference, else a 'file ends early' message at once | fixed |
| R7-5 | medium | harness | Old-engine harness: all STEP/IGES/BREP samples failed, later the spreadsheet samples | The worker wrapper imported a blob: script (refused by the Orca-like CSP); after inlining it, messages posted while the module loaded were dropped | Strip code inline in the wrapper; early messages queued and replayed after the import (harness only, plugin unchanged) | fixed |
| R7-6 | medium | spice | ngspice .control scripts failed ('Setting the output memory is not possible') | ngspice sizes in-memory results from /proc/meminfo, which WebAssembly lacks; -r is refused together with a script | The worker provides /proc/meminfo and runs scripts without -r; a write follows each analysis | fixed |
| R7-7 | low | spice | Switching to the operating point kept the previous plot's controls and data table | The analysis switch destroyed only the canvas | The view is cleared before the next analysis is drawn (caught by tools/harness/spice-interact.mjs) | fixed |
| R7-8 | medium | kicad | broken.kicad_pcb (legacy EESchema text) rendered as plain text instead of the KiCad message | The shared KiCad/SPICE text editor sent unknown text to the SPICE viewer | Text in KiCad's syntax (also legacy EESchema/PCBNEW headers) stays with the KiCad viewer | fixed |

증빙: [harness](evidence/round-7/harness/) · [orca](evidence/round-7/orca/) · [summary.json](evidence/round-7/summary.json)

### Round 8

커밋 `d2879f0` · 2026-12-17T03:42:01.303Z · Orca 1.4.311 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 454 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 772 / 772 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 193 / 193 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 386 / 386 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 1248 / 1248 settled (771 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 193 / 193 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R8-1 | medium | usd | Isaac Sim (OpenUSD) files requested (user request) | No renderer; the vendored three.js 0.179 has only a stub USDC (binary crate) parser | three.js r187 USD loader vendored as a separate bundle sharing vendor/three.js; own USDA parser and stage composition (sublayers, references, payloads, variants) in a worker; 3D, prim tree, physics (articulations, joints, drives, PhysX), stage and references tabs | fixed |
| R8-2 | medium | engine | Unity and Unreal Engine files requested (user request) | No renderer | Own Unity YAML reader (hierarchy, inspector, 3D layout with built-in primitives, materials, animation curves, state machines, .meta, binary SerializedFile headers, .unitypackage trees) and Unreal package reader (UE4/UE5 summary, thumbnails, names/imports/exports, level actors; .uproject/.uplugin) | fixed |
| R8-3 | medium | pointcloud | Point clouds (pcd, ply, las/laz), voxels (vox) and depth maps (npy/npz) requested (user request) | No renderer for PCD/LAS/LAZ/VOX; NumPy arrays were only listed as tensors | PCD (incl. binary_compressed LZF) and LAS 1.0-1.4 readers, LAZ through laz-perf (WebAssembly, worker), colour modes and point size; MagicaVoxel meshes; NumPy data view (depth image with hover readout, RGB, point clouds, voxels with slices) | fixed |
| R8-4 | medium | gis | Map data (GIS, QGIS) requested (user request) | No renderer | GeoJSON, TopoJSON, KML/KMZ, GPX, shapefile + dBase (CP949), GeoPackage (sql.js worker) and QGIS .qgs/.qgz readers; proj4 with Korean EPSG codes; vector map, attribute popup and table, GPX elevation profile | fixed |
| R8-5 | high | manifest | Manifest rejected after adding the new suffixes: two editors had more than 32 extensions | Orca's manifest schema allows at most 32 extensions per custom editor (and 16 editors); the 3D and engineering groups reached 36 | Binary Unity/Unreal and map files moved to the diagram editor; tools/gen-text-editors.mjs now fails when either limit is exceeded (caught by orca plugin check) | fixed |
| R8-6 | medium | text | EUC-KR (and other non-UTF-8) text files show broken characters in the editor tab | Orca decodes a file without a NUL byte in its first 8 KB as UTF-8 (TextDecoder without fatal) before the plugin sees it, so the original bytes are lost | Notice bar with 'Open the original file…' (re-reads the same file through a file picker and decodes it in its own encoding) and 'Save as UTF-8…' (orca.files.saveAs); limitation and command-line conversions documented in the 11 READMEs | fixed |
| R8-7 | low | model3d | Shared viewer entry for ready three.js objects: the 📁 side-file control was missing, and point clouds were labelled 'points/lines only' | renderObject() passed sideFiles to the viewer but never wired the control; the toolbar counted vertices for point sets | renderObject() wires the 📁 control when sideFiles is set; point-only objects read 'N points' | fixed |
| R8-8 | low | gis | Map preview layout: a TopoJSON layer left off the map, polygon labels hiding points, cramped info table on phones | Found by looking at the harness screenshots | Layer bounds include all TopoJSON objects; labels placed after points with collision checks; info table wraps on narrow screens | fixed |
| R8-9 | low | engine | Unity/Unreal preview layout: misaligned columns, mid-word breaks on phones, hidden state-machine arrowheads, squashed animation plot | Found by looking at the harness screenshots | Table columns and wrapping fixed; arrows stop at the state box edge; one small plot per animated attribute | fixed |

증빙: [harness](evidence/round-8/harness/) · [orca](evidence/round-8/orca/) · [summary.json](evidence/round-8/summary.json)

### Round 9

커밋 `98c60c0` · 2026-12-17T10:21:36.530Z · Orca 1.4.312 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 529 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 936 / 936 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 234 / 234 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 468 / 468 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 1475 / 1475 settled (901 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 234 / 234 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R9-1 | medium | unity | Unity meshes from FBX model files shown as placeholder boxes (user request) | The Unity 3D layout drew only built-in primitives; meshes and PrefabInstances that refer to model files by GUID had no loader path | model3d.ts exports loadModelObject(); the Unity resolver loads FBX/OBJ/DAE/glTF by GUID from the 📁 folder or the .unitypackage, picks the sub-mesh through the .meta fileID table, reproduces Unity's import (X mirrored, file unit scale) and applies renderer materials; model PrefabInstances draw the whole model | fixed |
| R9-2 | medium | adobe | Photoshop .psd/.psb and Illustrator .ai requested (user request) | No renderer | ag-psd in a worker: stored composite or own compositing, layer tree with toggles, colour modes and bit depths converted to sRGB; .ai: PDF-compatible artboards through pdf.js, PostScript thumbnail, XMP info | fixed |
| R9-3 | medium | adobe | Illustrator files without a NUL byte in the first 8 KB reach the plugin as lossy UTF-8 text | Orca offers a bytes editor only to files it judges binary; other files are decoded with a replacing UTF-8 decoder, which destroys the binary streams | .ai also joins the web text family; the renderer detects the loss, shows the XMP and thumbnail that survived, and offers 'Open the original file…' to draw from the real bytes | fixed |
| R9-4 | medium | gimp | GIMP .xcf (plain, .gz, .bz2, .xz), OpenRaster and GIMP resources requested (user request) | No renderer; XCF stores no composite image, and bzip2/xz have no browser decoder | Own XCF reader for all versions and precisions composited with GIMP's layer modes, masks and groups; own bzip2 and xz decoders with a 1 GiB output cap; ORA stacks; GBR, GIH, VBR, PAT, GGR and GPL drawn with tables | fixed |
| R9-5 | low | harness | Compound suffixes (.xcf.gz) were skipped by the harness and rejected by the README check | Fixture filters, the mock host and check-readmes took only the last extension | The harness passes Orca's longest matching manifest suffix as fileType; the gallery and README check match compound suffixes | fixed |
| R9-6 | medium | raster | DDS textures, HEIC/HEIF photos and DNG raw images requested (user request) | No renderer; Chromium (Orca desktop) cannot decode HEIC, DDS block compression or DNG raw data | Own DDS decoders (BC1–BC7, uncompressed and float formats, mips, cubes, arrays, volumes); HEIC through the browser decoder or libheif (LGPL, separate replaceable worker file); DNG embedded preview and raw development (LJ92, deflate, linearization, white balance, colour matrix, demosaic) in a worker | fixed |
| R9-7 | low | ci | Orca CI counted samples/README.md and shapefile side files as mount failures | The platform scripts opened every file in samples/, including files no editor registers | Only files with an extension in the manifest's custom editors are opened (Linux, macOS, Windows and the local Git install test) | fixed |
| R9-8 | low | kicad | macOS Orca logged 'ResizeObserver loop completed with undelivered notifications' from the KiCad/SPICE family | The KiCad view refit and the SPICE plot re-layout ran inside their ResizeObserver callbacks and changed the observed size | Both now defer the work to a coalesced timer outside the callback | fixed |

증빙: [harness](evidence/round-9/harness/) · [orca](evidence/round-9/orca/) · [summary.json](evidence/round-9/summary.json)

### Round 10

커밋 `fd2d1c3` · 2026-12-18T04:15:33.156Z · Orca 1.4.312 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 547 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 948 / 948 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 237 / 237 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 474 / 474 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 944 / 944 settled (521 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 237 / 237 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R10-1 | medium | ros | ROS 1 .bag, MCAP and ROS 2 .db3 logs requested, with type-specific views and synchronized playback (user request) | No renderer | Own readers (ROS 1 bag v2.0 via index or linear scan with none/bz2/lz4 chunks; MCAP via summary and chunk indexes or linear scan with lz4/zstd chunks; rosbag2 SQLite read page by page), ROS 1 and CDR deserializers driven by parsed .msg definitions, panels by message type (charts, images, depth, compressed images, H.264 via WebCodecs, laser scans, point clouds, trajectories, maps, tf tree, tables) and one shared timeline for play, step, speed and seek | fixed |
| R10-2 | medium | ros | rosbag2 .db3 files from before Iron carry no message definitions | Foxy/Humble bags store only type names in the topics table | 125 built-in ROS 2 definitions (std, geometry, sensor, nav, tf2, visualization, diagnostic, rcl_interfaces and related packages) decode those topics; unknown types are shown as hex with a bilingual notice | fixed |
| R10-3 | medium | ros | Bags are often several GB | Loading a whole bag into memory is not possible, and Orca hands the editor at most 50 MB | .bag .mcap .db3 join RANGED_TYPES: the File Preview panel reads by range and indexes lazily (283 MiB synthetic bag indexed in 64 ms in Node); charts sample at most 8,000 points and only shown images are decoded | fixed |
| R10-4 | low | ros | Quoted SQLite column names with spaces were read wrongly | The CREATE TABLE column parser split on spaces inside quoted identifiers | Quoted identifiers are tokenized whole; unit test added | fixed |
| R10-5 | low | ros | Formats and encodings left out | ROS 2 IDL schemas, XCDR2/PL_CDR, whole-file .db3.zstd and ROS 1 bag v1.2 are rare and need separate parsers | Each is refused with a bilingual notice instead of a hang; listed under known limitations | known-limitation |

증빙: [harness](evidence/round-10/harness/) · [orca](evidence/round-10/orca/) · [summary.json](evidence/round-10/summary.json)

### Round 11

커밋 `505d0ee` · 2026-12-18T07:38:47.580Z · Orca 1.4.312 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 555 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 952 / 952 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 238 / 238 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 476 / 476 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 944 / 944 settled (521 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 238 / 238 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R11-1 | medium | ros | ROS 2 IDL message definitions requested (user request) | MCAP ros2idl schemas and rosbag2 IDL message_definitions fell back to built-in definitions or bytes | Own OMG IDL reader for the rosidl subset (modules, structs, constants, typedefs, enums, bounded/unbounded sequences and strings, arrays, annotations) producing the .msg definition structure; unsupported constructs show that topic as bytes with the reason. Every message of the two IDL samples decodes identically to the .msg route | fixed |
| R11-2 | medium | ros | Whole-file zstd rosbag2 (.db3.zstd, .mcap.zstd) requested (user request) | Refused with a notice in 0.11.0 | Streaming fzstd decoding in memory (multiple/skippable frames, progress, cancellation, 2 GiB cap), then the existing readers; compound suffixes registered | fixed |
| R11-3 | medium | largefile | Multi-GB ROS 1 / ROS 2 bags requested through the Large File extension (user request) | Orca hands an editor at most 50 MB; the extension had no ROS engine | Large File extension 0.2.0: streamed ROS bag engine (.bag, .mcap, .db3, .db3.zstd/.mcap.zstd, split rosbag2 folders) writing one MCAP under the budget: whole-duration overview (images thinned and downscaled, point clouds subsampled), byte-exact time windows, topic selection. 2.3 GB bag: overview 38.6 MB in 11.3 s cold cache (1.5 s warm), peak RSS 101 MB; derived files pass the main plugin's harness (18/18) | fixed |
| R11-4 | low | largefile | 16-bit depth images stored as PNG lost their colour map in the viewer | The overview converted every raw image to PNG CompressedImage, which the viewer draws as 8-bit | Only 8-bit images are converted to PNG; deeper images are downscaled and kept raw | fixed |
| R11-5 | low | largefile | Window clamped to the end was named t0-75.0 | Rounding applied after formatting | Bounds rounded before naming | fixed |

증빙: [harness](evidence/round-11/harness/) · [orca](evidence/round-11/orca/) · [summary.json](evidence/round-11/summary.json)

### Round 12

커밋 `c515217` · 2026-12-22T05:22:59.511Z · Orca 1.4.316 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| Rust core: copies in sync, TypeScript parity | ✅ | build-rust --check: OK (fpcore.wasm 179814 bytes, sha256 b9098d70c3d41045)<br>lz4 · frame decode, samples 20.9 MB: TypeScript 21.98 ms 951 MB/s · Rust 7.22 ms 2897 MB/s · ×3.05<br>  lz4 · frame decode (Large File copy): TypeScript 21.10 ms 991 MB/s · Rust 7.18 ms 2913 MB/s · ×2.94<br>  lz4 · frame c |
| Rust core in the browser frame: same render with and without it | ✅ | rust-core (chromium): 50/50 passed<br>rust-core (webkit): 50/50 passed |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 555 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 952 / 952 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 238 / 238 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 476 / 476 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 1499 / 1499 settled (927 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 238 / 238 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R12-1 | medium | core | Move compute-heavy parts to Rust for speed (user request) | Decompressors, texture decoding, ROS image conversion and pixel kernels ran in TypeScript only | Rust core rust/fpcore compiled to fpcore.wasm (no third-party crates), shared by File Preview and the Large File extension: LZ4, zstd, bzip2, xz/LZMA/LZMA2, BC1-BC7/BC6H, ROS image/occupancy/PointCloud2 kernels, Large File downscale/subsample/image reduction, GIMP blending. TypeScript kept as fallback; 44,805/44,805 parity cases identical; browser renders identical with and without the core (Chromium, WebKit) | fixed |
| R12-2 | low | docs | README hard to read as features grew (user request) | Long format table with paragraph cells, stale version (v0.4.0), limitations and CI matrix in the main flow | 11 READMEs reorganised: quick start, compact format table by field with folded per-format details, big-file table, Rust core section, folded limitations and CI matrix; check-readmes enforces the same outline in every language | fixed |
| R12-3 | medium | largefile | PNG downscale hung on a zlib stream failing after its last input | Waited for zlib 'end', which never comes after a checksum error | Also settles on 'close' and reports damaged data; parity cases added | fixed |
| R12-4 | low | core | Version numbers restart at 1.0.1 (user request) | - | File Preview and the Large File extension both 1.0.1 | fixed |

증빙: [harness](evidence/round-12/harness/) · [orca](evidence/round-12/orca/) · [summary.json](evidence/round-12/summary.json)

### Round 13

커밋 `ce5c0d4` · 2026-12-22T09:24:29.382Z · Orca 1.4.316 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| Rust core: copies in sync, TypeScript parity | ✅ | build-rust --check: OK (fpcore.wasm 179814 bytes, sha256 b9098d70c3d41045)<br>lz4 · frame decode, samples 20.2 MB: TypeScript 25.84 ms 780 MB/s · Rust 8.86 ms 2277 MB/s · ×2.92<br>  lz4 · frame decode (Large File copy): TypeScript 26.98 ms 747 MB/s · Rust 8.01 ms 2517 MB/s · ×3.37<br>  lz4 · frame c |
| Rust core in the browser frame: same render with and without it | ❌ | rust-core (chromium): 50/50 passed<br>rust-core (webkit): 49/50 passed |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 626 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 1224 / 1224 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 306 / 306 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 612 / 612 passed |
| Fuzz: damaged inputs settle without page errors | ❌ | 1909 / 1911 settled (1166 as friendly errors)<br>✗ sample-pid-textpkg.one-byte.mdl: timeout did not settle (frozen or too slow) console: Failed to load resource: net::ERR_INSUFFICIENT_RESOURCES; pageerror: Failed to fetch; pageerror: Failed to fetch; harness: page.waitForFunction: Timeou<br>✗ sample |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 306 / 306 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R13-1 | medium | chem | Chemistry formats requested: pdb, pdbqt, mol2, sdf, smiles (user request) | Only .sdf chemistry files were recognised, shown as text | Own readers (PDB/PDBQT, MOL2, MDL V2000/V3000 molfile and SD file, SMILES) with 3D, 2D, table and info views; samples/chem; chem-interact 87/87 (Chromium, WebKit) | fixed |
| R13-2 | medium | core | Choose the field for a suffix shared by several fields (user request) | .sdf could only open the field its content suggested | Toolbar field menu (core/fields.ts), remembered per file: .sdf, .xml, .proto, .mdl, panel .bin | fixed |
| R13-3 | medium | sdf | Gazebo SDFormat review: worlds, environments, sensors (user request) | Sensors, lights, actors, populations, world settings and several SDFormat 1.9-1.11 features were missing or listed only | Sensors by kind with a table, lights, physics/scene/geodetic settings, GUI camera, actors on their paths, populations, roads, states, merge includes, frames, materials, inertia, contents tree; sdf-interact 71/71 (Chromium, WebKit) | fixed |
| R13-4 | medium | medical | Medical imaging requested: dcm, nii, nii.gz, nrrd, mha, mhd (user request) | Not supported | DICOM (series, DICOMDIR, RLE/JPEG/deflate), NIfTI-1/2, NRRD, MetaImage; three-plane viewer, window/level, MIP, tags; medical-interact 132/132 (Chromium, WebKit) | fixed |
| R13-5 | medium | sim | Simulation/dynamics formats requested: MJCF, slx, mdl, rdyn, adm, bin, ttt, ttm, wbt, proto (user request) | Not supported | MJCF, Simulink, Adams .adm, Webots, CoppeliaSim, Protocol Buffers, XML tree; RecurDyn/Adams binaries as file facts; sim-interact 87/87 (Chromium, WebKit) | fixed |
| R13-6 | low | harness | Two fuzz files timed out with net::ERR_INSUFFICIENT_RESOURCES late in the 1,911-file run | All fuzz pages shared one browser context (one renderer process) for ~1,900 pages; each file alone settles in about 1 s | run.mjs starts a fresh context every 250 files; re-run 1911/1911 | fixed |
| R13-7 | low | harness | rust-core WebKit: one ROS bag sample sometimes differed in pixels with and without the core | The snapshot was taken while pictures were still decoding asynchronously (passes on re-runs) | The harness takes snapshots until two agree; WebKit 50/50 on three runs | fixed |
| R13-8 | low | sim | A non-XML text file of the robot family said 'XML is not well-formed' | Text documents carry no suffix; unrecognised text fell through to URDF | It now says the text matches none of the family's formats | fixed |

증빙: [harness](evidence/round-13/harness/) · [orca](evidence/round-13/orca/) · [summary.json](evidence/round-13/summary.json)

### Round 14

커밋 `b65d4f0` · 2026-12-22T12:28:28.775Z · Orca 1.4.316 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| Rust core: copies in sync, TypeScript parity | ✅ | build-rust --check: OK (fpcore.wasm 179814 bytes, sha256 b9098d70c3d41045)<br>lz4 · frame decode, samples 19.5 MB: TypeScript 28.61 ms 681 MB/s · Rust 7.77 ms 2507 MB/s · ×3.68<br>  lz4 · frame decode (Large File copy): TypeScript 27.82 ms 700 MB/s · Rust 7.76 ms 2510 MB/s · ×3.59<br>  lz4 · frame c |
| Rust core in the browser frame: same render with and without it | ✅ | rust-core (chromium): 50/50 passed<br>rust-core (webkit): 50/50 passed |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 626 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 1224 / 1224 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 306 / 306 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 612 / 612 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 1911 / 1911 settled (1167 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 306 / 306 passed |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R14-1 | low | release | Clean round for 1.0.2 after the round-13 harness fixes | - | 11/11 checks: unit 626, harness 1224/1224, WebKit 612, old engine 306, fuzz 1911/1911, no-rAF 306, rust-core 50/50 Chromium and WebKit; interaction harnesses urdf 19, sdf 71, chem 87, medical 132, sim 87 | fixed |

증빙: [harness](evidence/round-14/harness/) · [orca](evidence/round-14/orca/) · [summary.json](evidence/round-14/summary.json)

### Round 15

커밋 `049e9ea` · 2026-12-23T10:37:58.493Z · Orca 1.4.316 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| Rust core: copies in sync, TypeScript parity | ✅ | build-rust --check: OK (fpcore.wasm 179814 bytes, sha256 b9098d70c3d41045)<br>lz4 · frame decode, samples 18.3 MB: TypeScript 21.87 ms 836 MB/s · Rust 6.80 ms 2689 MB/s · ×3.22<br>  lz4 · frame decode (Large File copy): TypeScript 24.08 ms 759 MB/s · Rust 6.06 ms 3013 MB/s · ×3.97<br>  lz4 · frame c |
| Rust core in the browser frame: same render with and without it | ❌ | rust-core (chromium): 50/50 passed<br>rust-core (webkit): 49/50 passed |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 664 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 1396 / 1396 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 349 / 349 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 698 / 698 passed |
| Fuzz: damaged inputs settle without page errors | ❌ | 2191 / 2192 settled (1313 as friendly errors)<br>✗ sample-large.flip.doc: timeout did not settle (frozen or too slow) harness: page.waitForFunction: Timeout 15000ms exceeded. |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 349 / 349 passed |
| Orca app: editor mounts without errors (plugin shot) | ❌ | 482 / 490 mounted in Orca; 40 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R15-1 | medium | electronics | Altium Designer files requested: PrjPcb, SchDoc, SchLib, IntLib, SchDot (user request) | Not supported | Own readers for schematics (binary and ASCII), templates, schematic and integrated libraries, boards and footprint libraries (2D), projects, output jobs, project structure and harness files; EPLAN archive suffixes moved to the office editor to make room; 671 public files parsed without errors (not committed) | fixed |
| R15-2 | medium | print-cnc | Bambu Studio 3MF, G-code (gcode, g, gco) and CNC (nc, ngc, mpt, mpf) requested (user request) | 3MF opened as a plain mesh; G-code and NC programs not supported | Slicer-project 3MF (plates, objects, filaments, settings, Production Extension), sliced .gcode.3mf, G-code and binary G-code toolpath viewer, CNC dialects (Fanuc/ISO, LinuxCNC, Sinumerik, basic Heidenhain), NetCDF .nc recognised; 142 public files checked (not committed) | fixed |
| R15-3 | medium | legacy | A damaged .doc kept the preview busy for 18 s (fuzz sample-large.flip.doc) | One damaged paragraph of 12,755 odd characters spread over 17 pages; every page split laid the remaining text out again, slow with font fallback | Page splitting has a 5 s budget; what is left stays unsplit on its page (7 s; normal .doc files stay under 1 s) | fixed |
| R15-4 | low | sim | A damaged .proto widened the page on phones (fuzz sample-telemetry.zero.proto) | A run of NUL characters in the syntax value became one unbreakable gap | Runs of control characters become one U+FFFD before parsing | fixed |
| R15-5 | low | harness | Orca mount check counted companion and panel-only files as failures | .bin, .cpg, .prj and .shx have no editor on purpose; Orca now answers 'No … editor opens' | verify.mjs checks only suffixes with a registered editor | fixed |
| R15-6 | medium | harness | verify.mjs captured the whole Orca window by default | The finished-render step used `orca plugin shot --window`, which shows whatever else is open in Orca | Window captures run only with --window; the six uncropped captures of this round were deleted unopened and never committed | fixed |
| R15-7 | low | harness | rust-core WebKit comparison of demo-ros1-lz4.bag differs now and then (49/50) | Timing under load in WebKit: alone 4/4, four full runs 50/50; the kernels are identical in 44,805 parity cases | The report now lists a hash per canvas and --only runs one file, to pin the canvas down next time | open |
| R15-8 | low | harness | chem-interact WebKit: Korean toolbar check failed (86/87), also with 1.0.2 | WebKit's innerText leaves out the option text of a <select> | The check reads the chosen <select> labels explicitly: 87/87 in Chromium and WebKit | fixed |

증빙: [harness](evidence/round-15/harness/) · [orca](evidence/round-15/orca/) · [summary.json](evidence/round-15/summary.json)

### Round 16

커밋 `730be78` · 2026-12-23T12:59:56.871Z · Orca 1.4.316 · win32 x64

| 검사 | 결과 | 상세 |
| --- | --- | --- |
| TypeScript (tsc --noEmit) | ✅ |  |
| Rust core: copies in sync, TypeScript parity | ✅ | build-rust --check: OK (fpcore.wasm 179814 bytes, sha256 b9098d70c3d41045)<br>lz4 · frame decode, samples 18.3 MB: TypeScript 21.16 ms 864 MB/s · Rust 6.01 ms 3039 MB/s · ×3.52<br>  lz4 · frame decode (Large File copy): TypeScript 20.92 ms 874 MB/s · Rust 6.56 ms 2786 MB/s · ×3.19<br>  lz4 · frame c |
| Rust core in the browser frame: same render with and without it | ✅ | rust-core (chromium): 50/50 passed<br>rust-core (webkit): 50/50 passed |
| orca plugin validate | ✅ |  |
| orca plugin test (unit) | ✅ | passed 664 · failed 0 |
| orca plugin check (static) | ✅ | ["host calls were checked in the first 64 files (32 MiB, 512 lookups) the entries load; the rest were not checked"] |
| Browser harness (4 profiles) | ✅ | 1396 / 1396 passed |
| Harness on an older engine (no Promise.withResolvers etc.) | ✅ | 349 / 349 passed |
| Harness on WebKit (Safari engine, phone + desktop) | ✅ | 698 / 698 passed |
| Fuzz: damaged inputs settle without page errors | ✅ | 2192 / 2192 settled (1313 as friendly errors) |
| Harness without rAF/IntersectionObserver (hidden window) | ✅ | 349 / 349 passed |
| Orca app: editor mounts without errors (plugin shot) | ✅ | 482 / 482 mounted in Orca; 40 open in Orca's own view first (preview via the view toggle) |

**발견된 문제와 조치 / Issues and fixes**

| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| R16-1 | low | release | Clean round after the round-15 fixes | - | 12/12 checks: unit 664, harness 1396/1396, WebKit 698, old engine 349, fuzz 2192/2192, no-rAF 349, rust-core 50/50, Orca editor mounts 482/482 (editor-only shots); interaction harnesses in Chromium and WebKit: urdf 19, sdf 71, chem 87, medical 132, sim 87, altium 125, print 107 | fixed |

증빙: [harness](evidence/round-16/harness/) · [orca](evidence/round-16/orca/) · [summary.json](evidence/round-16/summary.json)

## 운영체제별 Orca 설치 테스트 / Platform tests

각 환경에 Orca를 새로 설치하고 플러그인을 폴더에서 설치(승인 포함)한 뒤 검사·단위 테스트·전 픽스처 마운트·실제 렌더 캡처를 수행했습니다.

| 환경 | 방식 | Orca | 검사 | 렌더 |
| --- | --- | --- | --- | --- |
| macOS 15.8.2 (24H232, arm64) | GitHub Actions macOS runner | 1.4.258 | 12/12 | [contact sheet](evidence/platforms/macos-15-arm64/contact-sheet.png) · [summary](evidence/platforms/macos-15-arm64/summary.md) |
| Ubuntu 22.04.5 LTS | Docker on WSL2 (Xvfb) | 1.4.258 | 9/9 | [contact sheet](evidence/platforms/ubuntu-22.04/contact-sheet.png) · [summary](evidence/platforms/ubuntu-22.04/summary.md) |
| Ubuntu 24.04.5 LTS | Docker on WSL2 (Xvfb) | 1.4.258 | 9/9 | [contact sheet](evidence/platforms/ubuntu-24.04/contact-sheet.png) · [summary](evidence/platforms/ubuntu-24.04/summary.md) |
| Ubuntu 26.04.1 LTS | Docker on WSL2 (Xvfb) | 1.4.277 | 9/9 | [contact sheet](evidence/platforms/ubuntu-26.04/contact-sheet.png) · [summary](evidence/platforms/ubuntu-26.04/summary.md) |

설치/제거 스크립트(`installer/`) 테스트: [macos-15-arm64](evidence/platforms/macos-15-arm64/installer/installer.md) · [ubuntu-22.04](evidence/platforms/ubuntu-22.04/installer.md) · [ubuntu-24.04](evidence/platforms/ubuntu-24.04/installer.md) · [windows-11](evidence/platforms/windows-11/installer.md)

## 영역별 개발 노트 / Development notes

- [3d](evidence/3d/NOTES.md)
- [hwp](evidence/hwp/NOTES.md)
- [legacy](evidence/legacy/NOTES.md)
- [media](evidence/media/NOTES.md)
- [office](evidence/office/NOTES.md)

## 구조 / Architecture

```text
plugin/                     # 배포되는 Orca 플러그인 (orca-plugin.json, editor/, panel/, vendor/)
  editor/main.ts · app.ts   # 확장자 · 내용 판별 → 렌더러 디스패처, 분야 메뉴, 파일 변경 시 재렌더
  editor/core/              # 툴바, 줌/핀치, 인코딩 감지, i18n, 분야 정의(fields.ts), Rust 코어 로더(wasm.ts)
  editor/renderers/*.ts     # 형식별 렌더러 (지연 로딩)
  panel/                    # File Preview 패널 (큰 파일 · 작업 공간 밖 파일, 범위 읽기)
  vendor/                   # esbuild 로 번들한 서드파티 ESM과 fpcore.wasm (네트워크 없음)
rust/fpcore/                # Rust 계산 코어 (tools/build-rust.mjs → WebAssembly)
largefile-plugin/           # Large File 확장 (별도 플러그인)
dwg-plugin/                 # File Preview DWG (별도 플러그인, GPL)
installer/                  # Windows · macOS · Linux 설치 스크립트
samples/                    # 테스트 픽스처 · 샘플 갤러리
tools/harness/              # Orca 유사 CSP + 모의 호스트 브라우저 하네스 (Playwright)
tools/verify.mjs            # 검증 라운드 실행기
tools/build-docs.mjs        # 이 문서 생성기 (지원 형식 표는 README에서 읽음)
docs/evidence/              # 라운드별 스크린샷 · 결과 · 차트
```
