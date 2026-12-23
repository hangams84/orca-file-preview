/** File Preview: one read-only viewer for every format this plugin registers. It never edits the
 *  file; it re-renders when the file changes on disk. Renderers load lazily per format. */
import { formatBytes, makeTr } from './core/i18n.ts'
import { PreviewError, type PreviewContext, type RandomAccessSource, type Renderer, type ThemeName } from './core/types.ts'
import { createShell, installStyles, showLoading, showMessage, type Shell } from './core/ui.ts'
import { CONVERTIBLE, encodingLabel, lostBytes, sameSource, sourceEncoding, toUtf8, utf8Name } from './core/recode.ts'
import { coreStatus, loadCore } from './core/wasm.ts'
import { chosenField, FIELDS, rememberField } from './core/fields.ts'
import { chemTextType } from './renderers/chem/sniff.ts'
import { gcodeTextType } from './renderers/gcode/dialect.ts'
import { genericXmlType, simTextType } from './renderers/sim/sniff.ts'

type Loader = () => Promise<{ render: Renderer }>

/** Suffix (without the dot, lower case) to its renderer module. Keep in step with orca-plugin.json. */
export const RENDERERS: Record<string, Loader> = {
  txt: () => import('./renderers/text.ts'),
  log: () => import('./renderers/text.ts'),
  csv: () => import('./renderers/csv.ts'),
  tsv: () => import('./renderers/csv.ts'),
  html: () => import('./renderers/html.ts'),
  htm: () => import('./renderers/html.ts'),
  xhtml: () => import('./renderers/html.ts'),
  svg: () => import('./renderers/svg.ts'),
  gif: () => import('./renderers/image.ts'),
  bmp: () => import('./renderers/image.ts'),
  // Photoshop and Illustrator
  psd: () => import('./renderers/photoshop.ts'),
  psb: () => import('./renderers/photoshop.ts'),
  ai: () => import('./renderers/illustrator.ts'),
  // GIMP images and resources, OpenRaster
  xcf: () => import('./renderers/gimp.ts'),
  'xcf.gz': () => import('./renderers/gimp.ts'),
  'xcf.bz2': () => import('./renderers/gimp.ts'),
  'xcf.xz': () => import('./renderers/gimp.ts'),
  ora: () => import('./renderers/gimp.ts'),
  gbr: () => import('./renderers/gimp.ts'),
  gih: () => import('./renderers/gimp.ts'),
  pat: () => import('./renderers/gimp.ts'),
  vbr: () => import('./renderers/gimp.ts'),
  ggr: () => import('./renderers/gimp.ts'),
  gpl: () => import('./renderers/gimp.ts'),
  // Textures, HEIF photos and raw camera images
  dds: () => import('./renderers/dds.ts'),
  heic: () => import('./renderers/heic.ts'),
  heif: () => import('./renderers/heic.ts'),
  dng: () => import('./renderers/dng.ts'),
  pdf: () => import('./renderers/pdf.ts'),
  docx: () => import('./renderers/docx.ts'),
  doc: () => import('./renderers/doc.ts'),
  pptx: () => import('./renderers/pptx.ts'),
  ppt: () => import('./renderers/ppt.ts'),
  xlsx: () => import('./renderers/sheet.ts'),
  xlsm: () => import('./renderers/sheet.ts'),
  xls: () => import('./renderers/sheet.ts'),
  ods: () => import('./renderers/sheet.ts'),
  stl: () => import('./renderers/model3d.ts'),
  obj: () => import('./renderers/model3d.ts'),
  ply: () => import('./renderers/model3d.ts'),
  glb: () => import('./renderers/model3d.ts'),
  gltf: () => import('./renderers/model3d.ts'),
  '3mf': () => import('./renderers/print3mf.ts'),
  // 3D printing and CNC: G-code toolpaths, sliced 3MF plates, binary G-code (also NetCDF .nc, told apart by content)
  gcode: () => import('./renderers/gcode.ts'),
  g: () => import('./renderers/gcode.ts'),
  gco: () => import('./renderers/gcode.ts'),
  bgcode: () => import('./renderers/gcode.ts'),
  'gcode.3mf': () => import('./renderers/gcode.ts'),
  nc: () => import('./renderers/gcode.ts'),
  ngc: () => import('./renderers/gcode.ts'),
  mpt: () => import('./renderers/gcode.ts'),
  mpf: () => import('./renderers/gcode.ts'),
  spf: () => import('./renderers/gcode.ts'),
  tap: () => import('./renderers/gcode.ts'),
  cnc: () => import('./renderers/gcode.ts'),
  off: () => import('./renderers/model3d.ts'),
  fbx: () => import('./renderers/model3d.ts'),
  dae: () => import('./renderers/model3d.ts'),
  step: () => import('./renderers/model3d.ts'),
  stp: () => import('./renderers/model3d.ts'),
  stpz: () => import('./renderers/model3d.ts'),
  iges: () => import('./renderers/model3d.ts'),
  igs: () => import('./renderers/model3d.ts'),
  brep: () => import('./renderers/model3d.ts'),
  drawio: () => import('./renderers/diagram.ts'),
  dio: () => import('./renderers/diagram.ts'),
  vsdx: () => import('./renderers/diagram.ts'),
  vsdm: () => import('./renderers/diagram.ts'),
  vstx: () => import('./renderers/diagram.ts'),
  vssx: () => import('./renderers/diagram.ts'),
  dxf: () => import('./renderers/cad2d.ts'),
  dwf: () => import('./renderers/cad2d.ts'),
  dwfx: () => import('./renderers/cad2d.ts'),
  hwp: () => import('./renderers/hwp.ts'),
  hwpx: () => import('./renderers/hwp.ts'),
  sldprt: () => import('./renderers/solidworks.ts'),
  sldasm: () => import('./renderers/solidworks.ts'),
  slddrw: () => import('./renderers/solidworks.ts'),
  slddrt: () => import('./renderers/solidworks.ts'),
  prtdot: () => import('./renderers/solidworks.ts'),
  asmdot: () => import('./renderers/solidworks.ts'),
  drwdot: () => import('./renderers/solidworks.ts'),
  elk: () => import('./renderers/eplan.ts'),
  ell: () => import('./renderers/eplan.ts'),
  elr: () => import('./renderers/eplan.ts'),
  els: () => import('./renderers/eplan.ts'),
  elp: () => import('./renderers/eplan.ts'),
  elx: () => import('./renderers/eplan.ts'),
  ela: () => import('./renderers/eplan.ts'),
  zw1: () => import('./renderers/eplan.ts'),
  zx1: () => import('./renderers/eplan.ts'),
  edz: () => import('./renderers/eplan.ts'),
  ema: () => import('./renderers/eplan.ts'),
  emp: () => import('./renderers/eplan.ts'),
  kicad_sch: () => import('./renderers/kicad.ts'),
  kicad_pcb: () => import('./renderers/kicad.ts'),
  kicad_mod: () => import('./renderers/kicad.ts'),
  kicad_sym: () => import('./renderers/kicad.ts'),
  kicad_pro: () => import('./renderers/kicad.ts'),
  kicad_wks: () => import('./renderers/kicad.ts'),
  urdf: () => import('./renderers/urdf.ts'),
  xacro: () => import('./renderers/urdf.ts'),
  sdf: () => import('./renderers/sdf.ts'),
  world: () => import('./renderers/sdf.ts'),
  // Chemistry: molecules and proteins (.sdf chemistry files reach chem.ts through the field menu, core/fields.ts)
  pdb: () => import('./renderers/chem.ts'),
  pdbqt: () => import('./renderers/chem.ts'),
  mol2: () => import('./renderers/chem.ts'),
  mol: () => import('./renderers/chem.ts'),
  smi: () => import('./renderers/chem.ts'),
  smiles: () => import('./renderers/chem.ts'),
  sc: () => import('./renderers/solidcraft.ts'),
  solidcraft: () => import('./renderers/solidcraft.ts'),
  cir: () => import('./renderers/spice.ts'),
  sp: () => import('./renderers/spice.ts'),
  spi: () => import('./renderers/spice.ts'),
  spice: () => import('./renderers/spice.ts'),
  ckt: () => import('./renderers/spice.ts'),
  net: () => import('./renderers/spice.ts'),
  lib: () => import('./renderers/spice.ts'),
  out: () => import('./renderers/spice.ts'),
  opj: () => import('./renderers/orcad.ts'),
  schdoc: () => import('./renderers/altium.ts'),
  schdot: () => import('./renderers/altium.ts'),
  schlib: () => import('./renderers/altium.ts'),
  intlib: () => import('./renderers/altium.ts'),
  pcbdoc: () => import('./renderers/altium.ts'),
  pcblib: () => import('./renderers/altium.ts'),
  pcbdot: () => import('./renderers/altium.ts'),
  prjpcb: () => import('./renderers/altium.ts'),
  libpkg: () => import('./renderers/altium.ts'),
  outjob: () => import('./renderers/altium.ts'),
  prjpcbstructure: () => import('./renderers/altium.ts'),
  harness: () => import('./renderers/altium.ts'),
  dsn: () => import('./renderers/orcad.ts'),
  olb: () => import('./renderers/orcad.ts'),
  brd: () => import('./renderers/orcad.ts'),
  pt: () => import('./renderers/aimodel.ts'),
  pth: () => import('./renderers/aimodel.ts'),
  ckpt: () => import('./renderers/aimodel.ts'),
  chkpt: () => import('./renderers/aimodel.ts'),
  pt2: () => import('./renderers/aimodel.ts'),
  ptl: () => import('./renderers/aimodel.ts'),
  safetensors: () => import('./renderers/aimodel.ts'),
  onnx: () => import('./renderers/aimodel.ts'),
  tflite: () => import('./renderers/aimodel.ts'),
  gguf: () => import('./renderers/aimodel.ts'),
  keras: () => import('./renderers/aimodel.ts'),
  h5: () => import('./renderers/aimodel.ts'),
  hdf5: () => import('./renderers/aimodel.ts'),
  npy: () => import('./renderers/aimodel.ts'),
  npz: () => import('./renderers/aimodel.ts'),
  // ROS logs: ROS1 bags, MCAP, rosbag2 SQLite, and rosbag2 whole-file zstd compression (.db3.zstd, .mcap.zstd)
  bag: () => import('./renderers/ros.ts'),
  mcap: () => import('./renderers/ros.ts'),
  db3: () => import('./renderers/ros.ts'),
  'db3.zstd': () => import('./renderers/ros.ts'),
  'mcap.zstd': () => import('./renderers/ros.ts'),
  // Isaac Sim / OpenUSD stages
  usd: () => import('./renderers/usd.ts'),
  usda: () => import('./renderers/usd.ts'),
  usdc: () => import('./renderers/usd.ts'),
  usdz: () => import('./renderers/usd.ts'),
  // Unity (YAML scenes, prefabs, materials, assets, .meta, .unitypackage) and Unreal (packages, descriptors)
  unity: () => import('./renderers/unity.ts'),
  prefab: () => import('./renderers/unity.ts'),
  asset: () => import('./renderers/unity.ts'),
  mat: () => import('./renderers/unity.ts'),
  anim: () => import('./renderers/unity.ts'),
  controller: () => import('./renderers/unity.ts'),
  meta: () => import('./renderers/unity.ts'),
  unitypackage: () => import('./renderers/unity.ts'),
  uasset: () => import('./renderers/unreal.ts'),
  umap: () => import('./renderers/unreal.ts'),
  uproject: () => import('./renderers/unreal.ts'),
  uplugin: () => import('./renderers/unreal.ts'),
  // Point clouds and voxels (point-only PLY stays with the 3D preview, which shows points)
  pcd: () => import('./renderers/pointcloud.ts'),
  las: () => import('./renderers/pointcloud.ts'),
  laz: () => import('./renderers/pointcloud.ts'),
  vox: () => import('./renderers/voxel.ts'),
  // Map data
  geojson: () => import('./renderers/gis.ts'),
  topojson: () => import('./renderers/gis.ts'),
  kml: () => import('./renderers/gis.ts'),
  kmz: () => import('./renderers/gis.ts'),
  gpx: () => import('./renderers/gis.ts'),
  shp: () => import('./renderers/gis.ts'),
  dbf: () => import('./renderers/gis.ts'),
  gpkg: () => import('./renderers/gis.ts'),
  qgs: () => import('./renderers/gis.ts'),
  qgz: () => import('./renderers/gis.ts'),
  // Medical and research imaging: DICOM, NIfTI (.nii.gz: Orca matches the longest suffix), NRRD, MetaImage
  dcm: () => import('./renderers/medical.ts'),
  nii: () => import('./renderers/medical.ts'),
  'nii.gz': () => import('./renderers/medical.ts'),
  nrrd: () => import('./renderers/medical.ts'),
  nhdr: () => import('./renderers/medical.ts'),
  mha: () => import('./renderers/medical.ts'),
  mhd: () => import('./renderers/medical.ts'),
  // NIfTI/ANALYZE .hdr with its .img (panel-only: .hdr is also Radiance HDR and ENVI)
  hdr: () => import('./renderers/medical.ts'),
  // Simulation and dynamics: MuJoCo, Simulink, Adams, RecurDyn, CoppeliaSim, Webots (renderers/sim/). Shared
  // suffixes (.xml .proto .mdl, and the panel-only .bin) offer their other fields in the field menu (core/fields.ts).
  mjcf: () => import('./renderers/mjcf.ts'),
  xml: () => import('./renderers/xmltree.ts'),
  slx: () => import('./renderers/simulink.ts'),
  mdl: () => import('./renderers/simulink.ts'),
  adm: () => import('./renderers/adams.ts'),
  rdyn: () => import('./renderers/simbin.ts'),
  ttt: () => import('./renderers/coppelia.ts'),
  ttm: () => import('./renderers/coppelia.ts'),
  wbt: () => import('./renderers/webots.ts'),
  proto: () => import('./renderers/webots.ts'),
  // Generic suffixes: not registered as editors (orca-plugin.json), opened by the panel and told apart
  // by content (PyTorch zip/pickle, safetensors, GGUF).
  bin: () => import('./renderers/aimodel.ts'),
  pkl: () => import('./renderers/aimodel.ts'),
  // Gazebo model.config (a generic suffix, so panel-only): its metadata, and its model when the folder is given.
  config: () => import('./renderers/sdf.ts')
}

/** Suffixes whose renderer reads by range (RandomAccessSource): the panel hands them a File instead of
 *  its bytes, so files of any size open (AI models, ROS logs). A .db3.zstd/.mcap.zstd cannot be read by
 *  range: its renderer streams the File through the decompressor once (up to 2 GiB decompressed). */
export const RANGED_TYPES = new Set(['pt', 'pth', 'ckpt', 'chkpt', 'pt2', 'ptl', 'safetensors', 'onnx', 'tflite', 'gguf', 'keras', 'h5', 'hdf5', 'npy', 'npz', 'bin', 'pkl', 'bag', 'mcap', 'db3', 'db3.zstd', 'mcap.zstd', 'nii', 'gcode', 'g', 'gco', 'bgcode', 'nc', 'ngc', 'mpt', 'mpf', 'spf', 'tap', 'cnc'])

/** Suffixes in RENDERERS that the manifest deliberately does not register (generic binaries). */
export const PANEL_ONLY_TYPES = new Set(['bin', 'pkl', 'config', 'hdr'])

/** Starts the viewer. `textFamily` is set by the text entries (editor/text/<family>.ts): Orca sends a text
 *  document without its suffix, so the exact type comes from the content (textType). */
export function boot(textFamily?: string): void {
  installStyles()
  const tr = makeTr(orca.locale)
  const shell = createShell()
  const { show } = createPreview(shell, tr)
  const notice = shell.notice
  // The document last rendered; re-render only when the bytes or the file type really changed.
  let lastBytes: Uint8Array | null = null
  let lastType = ''

  function toBytes(content: { kind: 'text'; text: string } | { kind: 'bytes'; bytes: ArrayBuffer }): Uint8Array {
    return content.kind === 'bytes' ? new Uint8Array(content.bytes) : new TextEncoder().encode(content.text)
  }

  const api = orca.document
  if (!api) {
    showMessage(shell.root, 'File Preview', tr('이 파일은 편집기 탭에서만 열 수 있습니다.', 'This page runs as a custom editor.'))
  } else {
    // Orca can deliver the same document more than once (the replay on subscribe, a re-open, a capture).
    api.onDidChange((doc) => {
      const bytes = toBytes(doc.content)
      // Text documents (contentKind "text") carry no fileType: their entry passes it (editor/text/<ext>.ts).
      // Bytes documents carry the manifest suffix (".xcf.gz" → "xcf.gz", ".db3.zstd" → "db3.zstd"); a bare
      // compression suffix means the same (the ROS renderer tells .db3 from .mcap inside a .zstd by content).
      const type = textFamily ? textType(textFamily, bytes) : (doc.fileType ?? '').replace(/^\./, '').toLowerCase().replace(/^(gz|bz2|xz)$/, 'xcf.$1').replace(/^zstd$/, 'db3.zstd')
      if (type === lastType && lastBytes && sameBytes(lastBytes, bytes)) return
      lastBytes = bytes
      lastType = type
      const lost = doc.content.kind === 'text' ? lostBytes(doc.content.text) : 0
      // Illustrator files that arrive as text are binary: their renderer explains the loss and offers the original itself.
      if (lost > 0 && doc.content.kind === 'text' && type !== 'ai') offerOriginal(doc.content.text, type, lost)
      else setNotice(notice, null)
      void show(bytes, type)
    })
  }

  /** The text came through Orca's UTF-8 decode with replacement characters: the file is in another
   *  encoding (EUC-KR …) and its bytes are gone. The person can hand the same file over again. */
  function offerOriginal(docText: string, type: string, lost: number): void {
    const docBytes = lastBytes
    const input = document.createElement('input')
    input.type = 'file'
    input.hidden = true
    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (lastBytes !== docBytes) return // Orca sent a newer document meanwhile
      const label = encodingLabel(sourceEncoding(bytes, type))
      const same = sameSource(bytes, docText)
      const back = {
        label: tr('탭 내용으로 돌아가기', 'Back to the tab content'),
        onClick: () => {
          offerOriginal(docText, type, lost)
          if (docBytes) void show(docBytes, type)
        }
      }
      setNotice(
        notice,
        same
          ? tr(`원본 파일을 ${label} 인코딩으로 다시 읽었습니다.`, `Read the original file again as ${label}.`)
          : tr(
              `고른 파일(${file.name})은 이 탭의 파일과 내용이 다릅니다. 고른 파일을 ${label} 인코딩으로 보여 줍니다.`,
              `The chosen file (${file.name}) differs from this tab's file. Showing the chosen file as ${label}.`
            ),
        same ? [] : [back]
      )
      void show(bytes, type, undefined, file.name)
    })
    setNotice(
      notice,
      tr(
        `UTF-8이 아닌 글자 ${lost.toLocaleString()}곳이 깨진 문자(�)로 바뀌었습니다. EUC-KR(CP949) 같은 다른 인코딩으로 저장된 파일로 보입니다. ` +
          'Orca 편집기 탭은 텍스트 파일을 UTF-8로만 넘기므로 여기서는 되살릴 수 없습니다. 같은 파일을 고르면 원래 인코딩으로 다시 엽니다.',
        `${lost.toLocaleString()} characters that are not UTF-8 became replacement characters (�). The file looks saved in another ` +
          "encoding such as EUC-KR (CP949). Orca's editor tab hands text files over as UTF-8 only, so they cannot be recovered here. " +
          'Choose the same file to open it again in its own encoding.'
      ),
      [{ label: tr('원본 파일 열기…', 'Open the original file…'), onClick: () => input.click() }],
      input
    )
  }
}

/** Fills the notice bar (null hides it). */
function setNotice(bar: HTMLElement, text: string | null, buttons: { label: string; onClick: () => void }[] = [], extra?: HTMLElement): void {
  bar.replaceChildren()
  bar.hidden = text === null
  if (text === null) return
  const span = document.createElement('span')
  span.className = 'fp-notice-text'
  span.textContent = text
  bar.append(span)
  for (const spec of buttons) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = spec.label
    b.addEventListener('click', () => spec.onClick())
    bar.append(b)
  }
  if (extra) bar.append(extra)
}

/** The preview inside a shell: `show` renders bytes of a type (a RENDERERS key), replacing what was
 *  shown. Used by the custom editors (boot) and by the File Preview panel (panel/main.ts). */
export function createPreview(shell: Shell, tr: (ko: string, en: string) => string): { show(bytes: Uint8Array, fileType: string, source?: RandomAccessSource, name?: string): Promise<void> } {
  const themeListeners = new Set<(t: ThemeName) => void>()
  const currentTheme = (): ThemeName => (document.documentElement.classList.contains('light') ? 'light' : 'dark')
  orca.on('theme', () => {
    for (const l of themeListeners) l(currentTheme())
  })

  let generation = 0
  let abort: AbortController | null = null
  let cleanup: (() => void) | void = undefined

  /** `name`: the file's name when its bytes came from the person (the panel, a picked original): then a
   *  legacy-encoded text file offers a UTF-8 copy. */
  async function show(bytes: Uint8Array, fileType: string, source?: RandomAccessSource, name?: string): Promise<void> {
    const gen = ++generation
    document.body.dataset.state = 'loading'
    abort?.abort()
    try {
      cleanup?.()
    } catch {
      // a renderer's cleanup must not stop the next render
    }
    cleanup = undefined
    themeListeners.clear()
    abort = new AbortController()
    shell.reset()
    shell.setBadge(fileType || '?')
    let load = RENDERERS[fileType]
    // One suffix used by several fields (e.g. .sdf: Gazebo or chemistry): open the remembered or detected
    // field and offer the others in the toolbar.
    const fields = FIELDS[fileType]
    let field: string | undefined
    if (fields && (source ? source.size : bytes.byteLength) > 0) {
      // A ranged file (the panel's .bin) is told apart by its first 64 KB.
      const probe = source ? await source.read(0, Math.min(source.size, 65536)) : bytes
      if (gen !== generation) return
      field = chosenField(fileType, probe) ?? fields.detect(probe)
      const opt = fields.options.find((o) => o.id === field) ?? fields.options[0]
      field = opt.id
      load = opt.load
      const pick = shell.toolbar.select(
        tr('분야: 같은 확장자를 쓰는 다른 분야의 형식으로 열기', 'Field: open as the format of another field that uses this suffix'),
        fields.options.map((o) => ({ value: o.id, label: tr(o.ko, o.en) })),
        (v) => {
          rememberField(fileType, probe, v)
          void show(bytes, fileType, source, name)
        }
      )
      pick.value = field
      pick.classList.add('fp-field')
      document.body.dataset.field = field
      shell.toolbar.separator()
    } else delete document.body.dataset.field
    if (!load) {
      showMessage(shell.root, tr('지원하지 않는 형식입니다', 'Unsupported format'), `.${fileType}`)
      document.body.dataset.state = 'error'
      return
    }
    if ((source ? source.size : bytes.byteLength) === 0) {
      showMessage(shell.root, tr('빈 파일입니다', 'This file is empty'), formatBytes(0))
      document.body.dataset.state = 'ready'
      return
    }
    showLoading(shell.root, tr('미리보기를 준비하는 중…', 'Preparing preview…'))
    const ctx: PreviewContext = {
      bytes,
      source,
      fileType,
      field,
      root: shell.root,
      toolbar: shell.toolbar,
      tr,
      signal: abort.signal,
      theme: currentTheme,
      onTheme: (l) => {
        themeListeners.add(l)
      },
      compact: window.matchMedia('(max-width: 600px)').matches,
      rerender: () => {
        if (gen === generation) void show(bytes, fileType, source, name)
      }
    }
    try {
      // the Rust core (fpcore.wasm) loads beside the renderer; without it the kernels run in TypeScript
      const [mod, fast] = await Promise.all([load(), loadCore()])
      document.body.dataset.core = fast ? 'rust' : (coreStatus() ?? 'off')
      if (gen !== generation) return
      const done = await mod.render(ctx)
      if (gen !== generation) {
        // A newer render started while this one ran: release this one's resources, never let it
        // replace the newer render's cleanup.
        try {
          done?.()
        } catch {
          // ignore
        }
        return
      }
      cleanup = done
      if (name && !source) offerUtf8Copy(bytes, fileType, name)
      document.body.dataset.state = 'ready'
    } catch (err) {
      if (gen !== generation) return
      document.body.dataset.state = 'error'
      const e = err as Error
      // An expected refusal (damaged, encrypted, unsupported) is not a plugin fault.
      if (e instanceof PreviewError) console.warn(`preview refused: ${e.message}`)
      else console.error(err)
      showMessage(
        shell.root,
        tr('미리보기를 표시할 수 없습니다', 'Cannot preview this file'),
        e instanceof PreviewError ? (e.hint ?? e.message) : tr('파일이 손상되었거나 지원하지 않는 변형일 수 있습니다.', 'The file may be damaged or use an unsupported variant.'),
        `${e instanceof PreviewError ? `code: ${e.message}` : `${e?.name ?? 'Error'}: ${e?.message ?? String(err)}`} · .${fileType} · ${formatBytes(source ? source.size : bytes.byteLength)}`,
        tr('자세히', 'Details')
      )
    }
  }

  /** A "Save as UTF-8" button for legacy-encoded text, through Orca's save dialog (desktop only). */
  function offerUtf8Copy(bytes: Uint8Array, fileType: string, name: string): void {
    const files = orca.files
    if (!files?.saveAs || !CONVERTIBLE.has(fileType)) return
    const from = sourceEncoding(bytes, fileType)
    if (/^utf-(8|16le|16be)$/.test(from)) return
    const label = encodingLabel(from)
    shell.toolbar.separator()
    shell.toolbar.button({
      label: tr('UTF-8로 저장…', 'Save as UTF-8…'),
      title: tr(`${label} 파일을 UTF-8로 바꾼 사본을 저장합니다 (원본은 그대로)`, `Saves a UTF-8 copy of this ${label} file (the original stays as it is)`),
      onClick: () => {
        const copy = toUtf8(bytes, fileType)
        if (!copy) return
        const data = copy.data.buffer.slice(copy.data.byteOffset, copy.data.byteOffset + copy.data.byteLength) as ArrayBuffer
        void files.saveAs({ suggestedName: utf8Name(name), mimeType: fileType === 'csv' || fileType === 'tsv' ? 'text/csv' : fileType.startsWith('htm') || fileType === 'xhtml' ? 'text/html' : 'text/plain', data }).catch((e: unknown) => {
          console.warn(`saveAs: ${(e as Error)?.message ?? e}`)
        })
      }
    })
  }

  return { show }
}

export { chemTextType }

/** Altium Designer text files: ASCII schematics and boards, projects (INI with a [Design] section), output jobs,
 *  project structure caches and harness definitions (only "Name=Entry,Entry" lines, never SPICE syntax). */
export function altiumTextType(start: string): string | null {
  if (/^\|?HEADER=Protel for Windows - Schematic/i.test(start)) return 'schdoc'
  if (/^\|?RECORD=Board\|/i.test(start)) return 'pcbdoc'
  if (/^\[OutputJobFile\]/i.test(start)) return 'outjob'
  if (/^\[Design\]\s*$/im.test(start.slice(0, 200)) && /^(HierarchyMode|DocumentPath|Version)=/im.test(start)) return 'prjpcb'
  if (/^Record=(TopLevelDocument|SheetSymbol)\|/.test(start)) return 'prjpcbstructure'
  const lines = start.slice(0, 8192).split(/\r?\n/).filter((l) => l.trim())
  if (lines.length && lines.length < 400 && lines.every((l) => /^[^=\s.*+;#/[(][^=\r\n]*=[^\s=][^=\r\n]*$/.test(l)) && lines.some((l) => l.includes(','))) return 'harness'
  return null
}

/** The suffix a text document most likely has, from its family (see tools/gen-text-editors.mjs) and its
 *  first bytes. Renderers sniff the content again, so this only has to pick the right renderer and label. */
export function textType(family: string, bytes: Uint8Array): string {
  const head = new TextDecoder().decode(bytes.subarray(0, 65536)).replace(/^﻿/, '')
  const start = head.trimStart()
  switch (family) {
    case 'text':
      return 'txt'
    case 'csv': {
      const line = start.split(/\r?\n/, 1)[0] ?? ''
      return line.includes('\t') && !line.includes(',') ? 'tsv' : 'csv'
    }
    case 'web':
      // shared with Illustrator files Orca judged text, and GIMP's text resources
      if (/^%PDF-/.test(start) || /^%!PS-Adobe/.test(start)) return 'ai'
      if (/^GIMP Gradient\b/.test(start)) return 'ggr'
      if (/^GIMP Palette\b/.test(start)) return 'gpl'
      if (/^GIMP-VBR\b/.test(start)) return 'vbr'
      return 'html'
    case 'diagram':
      // shared with map data in text form
      if (/<kml[\s>]/.test(head)) return 'kml'
      if (/<gpx[\s>]/.test(head)) return 'gpx'
      if (/<qgis[\s>]/.test(head)) return 'qgs'
      if (start.startsWith('{') && /"type"\s*:\s*"Topology"/.test(head)) return 'topojson'
      if (start.startsWith('{') && /"type"\s*:\s*"(FeatureCollection|Feature|Point|MultiPoint|LineString|MultiLineString|Polygon|MultiPolygon|GeometryCollection)"/.test(head)) return 'geojson'
      return 'drawio'
    case 'dxf':
      return 'dxf'
    case 'eplan':
      // Window macros (Type="WindowMacro") and page macros share the PXF format.
      return /<EplanPxfRoot\b[^>]*\bType="PageMacro"/.test(head) ? 'emp' : 'ema'
    case 'office':
      // .doc saved as RTF/HTML by other word processors, .xls saved as SpreadsheetML or HTML by Excel.
      return /<\?mso-application\s+progid="Excel|<Workbook[\s>]|urn:schemas-microsoft-com:office:excel/i.test(head) ? 'xls' : 'doc'
    case 'robot': {
      // shared with Unity YAML assets and Unreal descriptors
      if (/^%YAML\b/.test(start) && /tag:unity3d\.com|--- !u!/.test(head)) return 'unity'
      if (/^fileFormatVersion:\s*\d/.test(start) && /^guid:\s*[0-9a-f]{32}/m.test(head)) return 'meta'
      if (start.startsWith('{') && /"FileVersion"\s*:/.test(head)) {
        if (/"EngineAssociation"\s*:/.test(head) || /"TargetPlatforms"\s*:/.test(head)) return 'uproject'
        if (/"(FriendlyName|VersionName|CanContainContent|CreatedBy)"\s*:/.test(head)) return 'uplugin'
        return 'uproject'
      }
      // simulation and dynamics text (MJCF, Webots, Protocol Buffers, Simulink .mdl, Adams .adm)
      const simType = simTextType(start, head)
      if (simType) return simType
      // chemistry (shares the robot family: no editor slot left)
      const chemType = chemTextType(start, head)
      if (chemType) return chemType
      // other XML than URDF/xacro/SDFormat: the generic XML tree
      const xmlType = genericXmlType(start, head)
      if (xmlType) return xmlType
      // .sdf/.world: SDFormat, or a chemical structure-data file (the field menu switches between them).
      const root = /^(?:<\?xml[\s\S]*?\?>\s*)?(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*<([\w:.-]+)/.exec(start)?.[1]
      if (root === 'sdf' || root === 'gazebo') return /<world[\s>]/.test(head) ? 'world' : 'sdf'
      if (root === 'world' || (root === 'model' && !/xmlns:xacro/.test(head))) return 'sdf'
      if (!root && (/^M {2}END\s*$/m.test(head) || /^\$\$\$\$\s*$/m.test(head))) return 'sdf'
      return /xmlns:xacro\s*=|<xacro:/.test(head) ? 'xacro' : 'urdf'
    }
    case 'kicad': {
      // shared with OrCAD projects, Altium Designer text files and SPICE netlists (the 16-editor limit): told apart by content
      if (/^\(\s*ExpressProject\b/.test(start)) return 'opj'
      const altium = altiumTextType(start)
      if (altium) return altium
      if (start.startsWith('{')) return 'kicad_pro'
      if (/^\(\s*kicad_sch\b/.test(start)) return 'kicad_sch'
      if (/^\(\s*kicad_pcb\b/.test(start)) return 'kicad_pcb'
      if (/^\(\s*kicad_symbol_lib\b/.test(start)) return 'kicad_sym'
      if (/^\(\s*(kicad_wks|page_layout)\b/.test(start)) return 'kicad_wks'
      // footprints, and anything else in KiCad's own syntax (also legacy EESchema/PCBNEW text), so KiCad explains it
      if (/^(\(|EESchema|PCBNEW)/.test(start)) return 'kicad_mod'
      // SPICE netlists, model libraries and simulator output (the spice renderer tells these apart)
      return 'cir'
    }
    case 'model3d':
      // shared with medical image headers: NRRD (attached data, or detached .nhdr) and MetaImage (.mha inline, .mhd)
      if (/^NRRD000\d/.test(start)) return /^data ?file:/im.test(head) ? 'nhdr' : 'nrrd'
      if (/^(ObjectType\s*=\s*Image\b|NDims\s*=)/im.test(start) && /^\s*(DimSize|ElementType)\s*=/m.test(head)) return /^\s*ElementDataFile\s*=\s*LOCAL\s*$/im.test(head) ? 'mha' : 'mhd'
      if (/^#usda\b/.test(start)) return 'usda'
      // PCD: an optional "# .PCD" comment, then VERSION/FIELDS/… header lines
      if (/^(#[^\n]*\n\s*)*VERSION\s/.test(start) && /^FIELDS\s/m.test(head) && /^DATA\s/m.test(head)) return 'pcd'
      if (/^ISO-10303-21\s*;/.test(start)) return 'step'
      if (/^(DBRep_DrawableShape|CASCADE Topology V\d)/.test(start)) return 'brep'
      if (/^ply\r?\n/.test(start)) return 'ply'
      if (/^(ST)?C?N?OFF(\s|$)/.test(start)) return 'off'
      if (/<COLLADA[\s>]/.test(head)) return 'dae'
      if (start.startsWith('{') && /"format"\s*:\s*"solidcraft\//.test(head)) return 'solidcraft'
      if (start.startsWith('{')) return 'gltf'
      if (/^;\s*FBX/.test(start) || /\bFBXHeaderExtension\s*:/.test(head)) return 'fbx'
      if (/^solid\b/i.test(start) && /\bfacet\b|\bendsolid\b/i.test(head)) return 'stl'
      // IGES: fixed 80-column records whose column 73 is the section letter (S for the first).
      if (/^.{72}S\s*0*1\s*\r?\n/.test(head)) return 'igs'
      // G-code and CNC programs (printer, Fanuc, LinuxCNC, Sinumerik); OBJ-like line mixes stay OBJ
      return gcodeTextType(start, head) ?? 'obj'
    default:
      return family
  }
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true
  if (a.byteLength !== b.byteLength) return false
  // Compare 4 bytes at a time where alignment allows; files are at most tens of MB.
  const n4 = a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0 ? a.byteLength >> 2 : 0
  if (n4) {
    const a4 = new Uint32Array(a.buffer, a.byteOffset, n4)
    const b4 = new Uint32Array(b.buffer, b.byteOffset, n4)
    for (let i = 0; i < n4; i++) if (a4[i] !== b4[i]) return false
  }
  for (let i = n4 << 2; i < a.byteLength; i++) if (a[i] !== b[i]) return false
  return true
}
