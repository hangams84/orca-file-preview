// Writes contributes.customEditors of plugin/orca-plugin.json and the text entries in plugin/editor/text/.
//
// Why: Orca offers a `contentKind: "bytes"` editor only for files it judges binary (a NUL byte in the first
// 8 KB, or a suffix Orca previews itself: .png .jpg .gif .svg .webp .bmp .ico .pdf), and a `text` editor
// only for the others; a text document carries no fileType. URDF, xacro, KiCad,
// draw.io, ASCII DXF/STL, STEP, OBJ, SVG … are text, so they need text editors. Orca allows at most 16 editors
// per plugin, so binary suffixes share 6 bytes editors (entry editor/main.ts, dispatch on fileType) and text
// suffixes share 10 text editors, one per format family (entry editor/text/<family>.ts; the viewer tells the
// exact type from the content, see textType() in editor/app.ts). Orca shows exactly one of the two per file.
//
//   node tools/gen-text-editors.mjs          rewrite the manifest editors and the entries
//   node tools/gen-text-editors.mjs --check  fail when they are out of date (unit tests and CI run this)
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MANIFEST = join(ROOT, 'plugin', 'orca-plugin.json')
const DIR = join(ROOT, 'plugin', 'editor', 'text')

/** Binary documents: one editor per group, all on editor/main.ts. */
export const BYTES_GROUPS = [
  // Simulation and dynamics models (Simulink, RecurDyn, CoppeliaSim; the text formats too, for binary variants such as
  // Source-engine .mdl or UTF-16 .xml) share the office editor, which had room. EPLAN archives and project files
  // (elk … edz) moved here from the engineering editor in 1.0.3 to make room for Altium Designer; the EPLAN macros
  // (ema emp) stay there next to the other CAD formats.
  ['office', 'Office · PDF · EPLAN · Simulation Model Preview', 'docx doc pptx ppt xlsx xlsm xls ods hwp hwpx pdf slx mdl rdyn ttt ttm adm mjcf xml wbt proto elk ell elr els elp elx ela zw1 zx1 edz'],
  // Layered and raw images (Photoshop, Illustrator, GIMP and its resources, OpenRaster, DDS, HEIC, DNG) share the media
  // editor. Orca matches the longest suffix, so .xcf.gz/.xcf.bz2/.xcf.xz arrive with that fileType.
  ['media', 'Text · Web · Image Preview', 'txt log csv tsv html htm xhtml svg gif bmp psd psb ai ora xcf xcf.gz xcf.bz2 xcf.xz gbr gih pat dds heic heif dng'],
  // Orca allows at most 32 extensions per editor: binary map data (shapefiles, GeoPackage, KMZ, QGIS archives),
  // binary Unity/Unreal files and medical images (DICOM, NIfTI incl. .nii.gz, NRRD, MetaImage) share the diagram
  // editor, which had room. Extension-less DICOM files and DICOMDIR open in the File Preview panel.
  ['diagram', 'Diagram · Map · Game Engine · Medical Image Preview', 'drawio dio vsdx vsdm vstx vssx shp dbf gpkg kmz qgz unity prefab asset mat unitypackage uasset umap dcm nii nii.gz nrrd nhdr mha mhd'],
  // Isaac Sim (OpenUSD) stages, point clouds and voxels share the 3D editor.
  // 3D printing and CNC in binary form share it too: sliced .gcode.3mf archives, binary G-code (.bgcode) and NetCDF
  // .nc files (a binary .nc is never a CNC program; gcode.ts tells them apart).
  ['model3d', '3D · Robot · Simulation · 3D Printing Preview', 'stl obj ply glb gltf 3mf off fbx dae step stp stpz iges igs brep urdf xacro sdf world sc solidcraft usd usda usdc usdz pcd las laz vox gcode.3mf bgcode nc'],
  // 2D CAD (dxf dwf dwfx) shares the engineering editor since 2026-11 to free a slot for AI models. Binary Altium
  // Designer documents (schematics, libraries, boards) joined it in 1.0.3; the editor dispatches on the content.
  ['engineering', 'CAD · Electronics · Engineering Preview', 'dxf dwf dwfx kicad_sch kicad_pcb kicad_mod kicad_sym kicad_pro kicad_wks sldprt sldasm slddrw slddrt prtdot asmdot drwdot ema emp brd dsn olb schdoc schdot schlib intlib pcbdoc pcblib pcbdot'],
  // .bin and .pkl are generic: not registered; the File Preview panel opens them by content. ROS logs (ROS1 bags, MCAP,
  // rosbag2 SQLite) share this editor: both are large binary recordings read by range. rosbag2 whole-file zstd
  // compression (.db3.zstd, .mcap.zstd) arrives with that compound fileType (Orca matches the longest suffix).
  // Chemistry (molecules, proteins, docking files) shares this editor (room left; .pdb may also be a binary
  // Microsoft debug database, which the chemistry viewer recognises and describes).
  ['aimodel', 'AI Model · ROS Log · Molecule Preview', 'pt pth ckpt chkpt pt2 ptl safetensors onnx tflite gguf keras h5 hdf5 npy npz bag mcap db3 db3.zstd mcap.zstd pdb pdbqt mol2 mol smi smiles']
]

/** Text documents: one editor per family, entry editor/text/<family>.ts. */
export const TEXT_FAMILIES = [
  ['text', 'Text Preview', 'txt log'],
  ['csv', 'Table Preview', 'csv tsv'],
  // Text graphics resources share the web family: Illustrator files without a NUL byte in their first 8 KB (Orca then
  // sends them as lossy UTF-8 text), GIMP gradients, palettes and parametric brushes. textType() sorts them.
  ['web', 'HTML · Graphics Preview', 'html htm xhtml ai ggr gpl vbr'],
  // Map data in text form (GeoJSON, TopoJSON, KML, GPX, QGIS projects) shares the diagram family.
  ['diagram', 'Diagram · Map Preview', 'drawio dio geojson topojson kml gpx qgs'],
  // Medical image headers in text form (MetaImage .mhd, detached NRRD .nhdr, and .nrrd/.mha whose first 8 KB hold
  // no NUL byte) share the 3D family, and so do G-code (3D printers) and CNC programs (Fanuc/ISO, LinuxCNC,
  // Sinumerik); textType() tells them apart.
  ['model3d', '3D · Point Cloud · USD · Medical Image · G-code Preview', 'stl obj ply gltf off fbx dae step stp iges igs brep sc solidcraft usd usda pcd mhd nhdr nrrd mha gcode g gco nc ngc mpt mpf spf tap cnc'],
  // SPICE netlists, OrCAD projects and Altium Designer text files (projects, output jobs, project structure,
  // harness definitions, ASCII schematics) share the KiCad family (no editor slot left); textType() sorts them.
  ['kicad', 'KiCad · OrCAD · Altium · SPICE Preview', 'kicad_sch kicad_pcb kicad_mod kicad_sym kicad_pro kicad_wks opj cir sp spi spice ckt net lib out prjpcb libpkg schdoc schdot pcbdoc outjob prjpcbstructure harness'],
  ['dxf', 'CAD Drawing Preview', 'dxf'],
  // Unity YAML assets and Unreal project/plugin descriptors share the robot family (simulation and game engines).
  // Chemistry text formats share it too (no editor slot left): textType() → chemTextType() sorts them by content.
  // Simulation and dynamics text formats (MuJoCo, Simulink .mdl, Adams .adm, Webots, Protocol Buffers, other XML) too.
  ['robot', 'Robot · Simulation · Game Engine · Molecule Preview', 'urdf xacro sdf world unity prefab asset mat anim controller meta uproject uplugin pdb pdbqt mol2 mol smi smiles mjcf xml mdl adm wbt proto'],
  ['office', 'Office Preview', 'doc xls'],
  ['eplan', 'EPLAN Macro Preview', 'ema emp']
]

const exts = (s) => s.split(' ').map((x) => `.${x}`)
const editors = [
  ...BYTES_GROUPS.map(([id, title, list]) => ({ id, title, extensions: exts(list), entry: 'editor/main.ts', contentKind: 'bytes', frame: 'any' })),
  ...TEXT_FAMILIES.map(([id, title, list]) => ({ id: `${id}-text`, title, extensions: exts(list), entry: `editor/text/${id}.ts`, contentKind: 'text', frame: 'any' }))
]
// Orca's manifest schema: at most 16 custom editors, each with at most 32 extensions.
if (editors.length > 16) throw new Error(`${editors.length} custom editors: Orca allows 16`)
for (const e of editors) if (e.extensions.length > 32) throw new Error(`editor ${e.id}: ${e.extensions.length} extensions, Orca allows 32`)
const entries = new Map(
  TEXT_FAMILIES.map(([id, title, list]) => [
    `${id}.ts`,
    `// Generated by tools/gen-text-editors.mjs: the ${title} for files Orca sends as text (${exts(list).join(' ')}).\nimport { boot } from '../app.ts'\n\nboot('${id}')\n`
  ])
)

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'))
const check = process.argv.includes('--check')
let ok = JSON.stringify(manifest.contributes.customEditors) === JSON.stringify(editors)
try {
  const have = readdirSync(DIR).filter((f) => f.endsWith('.ts'))
  ok &&= have.length === entries.size && have.every((f) => entries.get(f) === readFileSync(join(DIR, f), 'utf8'))
} catch {
  ok = false
}
if (check) {
  if (!ok) {
    console.error('custom editors are out of date: run node tools/gen-text-editors.mjs')
    process.exit(1)
  }
  console.log(`custom editors up to date (${editors.length})`)
  process.exit(0)
}
if (editors.length > 16) throw new Error(`Orca allows at most 16 custom editors (have ${editors.length})`)
manifest.contributes.customEditors = editors
writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n')
rmSync(DIR, { recursive: true, force: true })
mkdirSync(DIR, { recursive: true })
for (const [f, body] of entries) writeFileSync(join(DIR, f), body)
console.log(`wrote ${editors.length} custom editors (${BYTES_GROUPS.length} bytes, ${TEXT_FAMILIES.length} text) and ${entries.size} text entries`)
