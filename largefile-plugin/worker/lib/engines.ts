/** The engine registry: which engines can derive which file types, and the external tools they
 *  need. Built-in engines run in this worker (Node); external ones run a program that is installed
 *  on this computer, found by auto-detection or a path in Settings. Nothing here is ever required:
 *  a missing tool only removes the engines that need it. */
import { posix, win32 } from 'node:path'

/** Path joining for the platform being detected (tests detect other platforms). */
const joinFor = (de: DetectEnv) => (de.platform === 'win32' ? win32.join : posix.join)

export type ToolId = 'freecad' | 'blender' | 'libreoffice' | 'ffmpeg' | 'kicad'

export type EngineId =
  | 'mesh'
  | 'freecad'
  | 'occt'
  | 'blender'
  | 'office'
  | 'libreoffice'
  | 'pdf-split'
  | 'image'
  | 'ffmpeg-image'
  | 'ffmpeg-video'
  | 'ffmpeg-audio'
  | 'ai-skeleton'
  | 'kicad'
  | 'rosbag'
  | 'rosbag-folder'
  | 'text'
  | 'hex'

export interface EngineDef {
  id: EngineId
  tool?: ToolId
  /** Extensions (lower case, no dot) this engine takes. Empty: any file (text and hex viewers). */
  exts: string[]
  /** What it writes; `lfview` is the Large Text viewer's pointer file. */
  out: string
  en: string
  ko: string
  /** Further test on the file name (double suffixes such as .db3.zstd, metadata.yaml). */
  match?: (name: string) => boolean
}

export const ENGINES: EngineDef[] = [
  { id: 'mesh', exts: ['stl', 'obj', 'ply', '3mf'], out: 'glb', en: 'Built-in mesh decimation → GLB', ko: '내장 메시 단순화 → GLB' },
  { id: 'freecad', tool: 'freecad', exts: ['step', 'stp', 'iges', 'igs', 'brep', 'brp'], out: 'glb', en: 'FreeCAD tessellation → GLB', ko: 'FreeCAD 테셀레이션 → GLB' },
  { id: 'occt', exts: ['step', 'stp', 'iges', 'igs', 'brep', 'brp'], out: 'glb', en: 'Built-in OpenCascade (WASM) → GLB', ko: '내장 OpenCascade(WASM) → GLB' },
  { id: 'blender', tool: 'blender', exts: ['fbx', 'dae', 'obj', 'ply', 'stl', 'glb', 'gltf', 'abc', 'usd', 'usdc', 'usdz', 'x3d'], out: 'glb', en: 'Blender (headless) → GLB', ko: 'Blender(헤드리스) → GLB' },
  { id: 'office', exts: ['docx', 'docm', 'pptx', 'pptm', 'xlsx', 'xlsm', 'hwpx', 'odt', 'odp', 'ods'], out: 'same', en: 'Built-in: downscale images, strip media (same format)', ko: '내장: 이미지 축소·미디어 제거(같은 형식)' },
  { id: 'libreoffice', tool: 'libreoffice', exts: ['docx', 'docm', 'doc', 'pptx', 'pptm', 'ppt', 'xlsx', 'xlsm', 'xls', 'odt', 'odp', 'ods', 'rtf', 'hwp', 'hwpx'], out: 'pdf', en: 'LibreOffice → PDF', ko: 'LibreOffice → PDF' },
  { id: 'pdf-split', exts: ['pdf'], out: 'pdf', en: 'Built-in PDF page ranges', ko: '내장 PDF 페이지 범위 분할' },
  { id: 'image', exts: ['png', 'bmp'], out: 'png', en: 'Built-in streaming downscale → PNG', ko: '내장 스트리밍 축소 → PNG' },
  { id: 'ffmpeg-image', tool: 'ffmpeg', exts: ['png', 'bmp', 'jpg', 'jpeg', 'tif', 'tiff', 'webp', 'gif', 'jp2', 'exr', 'hdr', 'psd', 'tga'], out: 'jpg', en: 'ffmpeg downscale → JPEG/PNG', ko: 'ffmpeg 축소 → JPEG/PNG' },
  { id: 'ffmpeg-video', tool: 'ffmpeg', exts: ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'flv', 'm4v', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', '3gp'], out: 'mp4', en: 'ffmpeg → low-resolution MP4 + contact sheet', ko: 'ffmpeg → 저해상도 MP4 + 썸네일 시트' },
  { id: 'ffmpeg-audio', tool: 'ffmpeg', exts: ['wav', 'flac', 'mp3', 'm4a', 'ogg', 'oga', 'opus', 'aac', 'aif', 'aiff', 'wma'], out: 'm4a', en: 'ffmpeg → compressed audio + waveform', ko: 'ffmpeg → 압축 오디오 + 파형' },
  { id: 'ai-skeleton', exts: ['safetensors', 'gguf', 'pt', 'pth', 'ckpt', 'onnx', 'npz'], out: 'same', en: 'Built-in model skeleton (structure, no tensor data)', ko: '내장 모델 골격(구조만, 텐서 데이터 제외)' },
  { id: 'rosbag', exts: ['bag', 'mcap', 'db3', 'zstd'], match: (n) => !/\.zstd$/i.test(n) || /\.(db3|mcap)\.zstd$/i.test(n), out: 'mcap', en: 'Built-in ROS bag → MCAP (overview or time window)', ko: '내장 ROS bag → MCAP(전체 개요 또는 시간 구간)' },
  { id: 'rosbag-folder', exts: ['bag', 'mcap', 'db3', 'zstd', 'yaml', 'yml'], match: (n) => !/\.(zstd|ya?ml)$/i.test(n) || /\.(db3|mcap)\.zstd$/i.test(n) || /(^|[\\/])metadata\.ya?ml$/i.test(n), out: 'mcap', en: 'Built-in ROS bag folder (all splits) → MCAP', ko: '내장 ROS bag 폴더(분할 파일 전체) → MCAP' },
  { id: 'kicad', tool: 'kicad', exts: ['kicad_pcb', 'kicad_sch'], out: 'pdf', en: 'kicad-cli → PDF', ko: 'kicad-cli → PDF' },
  { id: 'text', exts: [], out: 'lfview', en: 'Large Text viewer (paged)', ko: '대용량 텍스트 뷰어(페이지)' },
  { id: 'hex', exts: [], out: 'lfview', en: 'Hex viewer', ko: '16진수 뷰어' }
]

export const engineById = (id: string): EngineDef | undefined => ENGINES.find((e) => e.id === id)

/** Extensions that are text: they open in the Large Text viewer without sniffing. */
export const TEXT_EXTS = new Set([
  'txt', 'log', 'out', 'err', 'csv', 'tsv', 'psv', 'jsonl', 'ndjson', 'json', 'geojson', 'xml', 'sql', 'md', 'yaml', 'yml',
  'ini', 'cfg', 'conf', 'toml', 'html', 'htm', 'svg', 'js', 'ts', 'py', 'c', 'h', 'cpp', 'java', 'go', 'rs', 'srt', 'vtt',
  'gcode', 'nc', 'tap', 'ifc', 'dxf', 'asc', 'xyz', 'pts', 'pcd', 'las_txt', 'har', 'trace'
])

// ---------------------------------------------------------------------------------------------
// Tool detection

export interface ToolInfo {
  id: ToolId
  path: string
  version?: string
  /** `setting`: the path from Settings; `path`: found on PATH; `known`: a usual install folder. */
  source: 'setting' | 'path' | 'known'
}

export type ToolSet = Partial<Record<ToolId, ToolInfo>>

/** What detection needs from the system; tests pass a fake one. */
export interface DetectEnv {
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
  isFile(path: string): boolean
  /** Directory names in `dir`, or [] when it does not exist. */
  listDirs(dir: string): string[]
  /** Runs `path args` and answers the first line of its output (or null on failure/timeout). */
  version?(path: string, args: string[]): Promise<string | null>
}

const EXE: Record<ToolId, { names: string[]; versionArgs: string[] }> = {
  freecad: { names: ['freecadcmd', 'FreeCADCmd', 'freecad.cmd'], versionArgs: ['--version'] },
  blender: { names: ['blender'], versionArgs: ['--version'] },
  libreoffice: { names: ['soffice', 'libreoffice'], versionArgs: ['--version'] },
  ffmpeg: { names: ['ffmpeg'], versionArgs: ['-version'] },
  kicad: { names: ['kicad-cli'], versionArgs: ['version'] }
}

export const TOOL_IDS = Object.keys(EXE) as ToolId[]

/** Settings key of each tool's path override. */
export const TOOL_SETTING: Record<ToolId, string> = {
  freecad: 'freecadPath',
  blender: 'blenderPath',
  libreoffice: 'libreofficePath',
  ffmpeg: 'ffmpegPath',
  kicad: 'kicadCliPath'
}

/** Newest first: version folders sort so that `FreeCAD 1.1` comes before `FreeCAD 0.21`. */
const newestFirst = (names: string[]): string[] =>
  [...names].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))

/** Environment lookup that ignores case on Windows: the worker's env is a plain object there, so
 *  `ProgramFiles` may arrive as `PROGRAMFILES`. */
function envOf(de: DetectEnv, key: string): string | undefined {
  if (de.env[key] !== undefined) return de.env[key]
  if (de.platform !== 'win32') return undefined
  const k = Object.keys(de.env).find((n) => n.toLowerCase() === key.toLowerCase())
  return k ? de.env[k] : undefined
}

/** Usual install locations, per platform. Version folders are expanded with `listDirs`. */
export function knownLocations(tool: ToolId, de: DetectEnv): string[] {
  const join = joinFor(de)
  const out: string[] = []
  if (de.platform === 'win32') {
    const sysDrive = envOf(de, 'SystemDrive') ?? 'C:'
    const local = envOf(de, 'LOCALAPPDATA')
    const roots = [...new Set([envOf(de, 'ProgramFiles'), envOf(de, 'ProgramW6432'), envOf(de, 'ProgramFiles(x86)'), join(sysDrive + '\\', 'Program Files'), local && join(local, 'Programs')].filter(Boolean) as string[])]
    for (const pf of roots) {
      if (tool === 'freecad') for (const d of newestFirst(de.listDirs(pf).filter((n) => /^freecad/i.test(n)))) out.push(join(pf, d, 'bin', 'freecadcmd.exe'), join(pf, d, 'bin', 'FreeCADCmd.exe'))
      if (tool === 'libreoffice') out.push(join(pf, 'LibreOffice', 'program', 'soffice.exe'))
      if (tool === 'kicad') for (const d of newestFirst(de.listDirs(join(pf, 'KiCad')))) out.push(join(pf, 'KiCad', d, 'bin', 'kicad-cli.exe'))
      if (tool === 'blender') {
        const bf = join(pf, 'Blender Foundation')
        for (const d of newestFirst(de.listDirs(bf))) out.push(join(bf, d, 'blender.exe'))
      }
      if (tool === 'ffmpeg') out.push(join(pf, 'ffmpeg', 'bin', 'ffmpeg.exe'))
    }
    if (tool === 'ffmpeg' && local) {
      // WinGet installs ffmpeg under Packages and links it from Links (also on PATH).
      out.push(join(local, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'))
    }
  } else if (de.platform === 'darwin') {
    if (tool === 'freecad') out.push('/Applications/FreeCAD.app/Contents/Resources/bin/freecadcmd', '/Applications/FreeCAD.app/Contents/MacOS/FreeCADCmd')
    if (tool === 'blender') out.push('/Applications/Blender.app/Contents/MacOS/Blender')
    if (tool === 'libreoffice') out.push('/Applications/LibreOffice.app/Contents/MacOS/soffice')
    if (tool === 'kicad') out.push('/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli')
    if (tool === 'ffmpeg') out.push('/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg')
  } else {
    for (const n of EXE[tool].names) out.push(`/usr/bin/${n}`, `/usr/local/bin/${n}`, `/snap/bin/${n}`)
  }
  return out
}

/** Looks a program name up on PATH (with PATHEXT on Windows). */
export function onPath(names: string[], de: DetectEnv): string | null {
  const join = joinFor(de)
  const sep = de.platform === 'win32' ? ';' : ':'
  const dirs = (envOf(de, 'PATH') ?? '').split(sep).filter(Boolean)
  const exts = de.platform === 'win32' ? (envOf(de, 'PATHEXT') ?? '.EXE;.CMD;.BAT').split(';').filter((e) => /^\.(exe|com)$/i.test(e)) : ['']
  for (const dir of dirs) for (const n of names) for (const e of exts.length ? exts : ['']) {
    const p = join(dir.replace(/^"|"$/g, ''), n + e.toLowerCase())
    if (de.isFile(p)) return p
  }
  return null
}

/** Finds each tool: the Settings path first (when it exists), then PATH, then usual folders. */
export async function detectTools(de: DetectEnv, overrides: Partial<Record<ToolId, string>>): Promise<ToolSet> {
  const found: ToolSet = {}
  await Promise.all(
    TOOL_IDS.map(async (id) => {
      let info: ToolInfo | null = null
      const o = overrides[id]?.trim()
      if (o && de.isFile(o)) info = { id, path: o, source: 'setting' }
      if (!info) {
        const p = onPath(EXE[id].names, de)
        if (p) info = { id, path: p, source: 'path' }
      }
      if (!info) {
        const k = knownLocations(id, de).find((p) => de.isFile(p))
        if (k) info = { id, path: k, source: 'known' }
      }
      if (!info) return
      if (de.version) {
        const v = await de.version(info.path, EXE[id].versionArgs)
        if (v === null) return // present but does not run
        info.version = v
      }
      found[id] = info
    })
  )
  return found
}
