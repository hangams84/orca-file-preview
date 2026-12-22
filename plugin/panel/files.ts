/** Files for the File Preview panel: the type of a file from its name, which of several files can be
 *  opened, and the files of a drop (folders read recursively, keeping their relative paths). */
import type { CompanionFile } from '../editor/core/companions.ts'

/** The panel reads files itself, so the renderers' own limits apply; this caps the read. */
export const PANEL_MAX_BYTES = 1024 * 1024 * 1024

/** The renderer key for a file name: its longest known suffix (`a.kicad_sch` → `kicad_sch`,
 *  `robot.urdf.xacro` → `xacro`), or '' when none is known. A DICOM media directory (`DICOMDIR`, no suffix)
 *  is DICOM. */
export function fileTypeOf(path: string, known: Iterable<string>): string {
  const name = path.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? ''
  let best = ''
  let dcm = false
  for (const k of known) {
    if (name.endsWith(`.${k}`) && k.length > best.length) best = k
    if (k === 'dcm') dcm = true
  }
  if (!best && dcm && name === 'dicomdir') return 'dcm'
  return best
}

/** Files without a suffix (or with a numeric one, `1.2.840…`, `IM0001.001`) that hold DICOM data: the 128-byte
 *  preamble and `DICM`, or a raw data set starting with group 0002/0008 (scanners and media often write these). */
export async function sniffDicom(files: readonly CompanionFile[], max = 2000): Promise<CompanionFile[]> {
  const out: CompanionFile[] = []
  for (const c of files.slice(0, max)) {
    const name = c.path.replace(/\\/g, '/').split('/').pop() ?? ''
    if (name.includes('.') && !/\.\d+$/.test(name)) continue
    if (c.file.size < 132) continue
    try {
      if (isDicomHead(new Uint8Array(await c.file.slice(0, 140).arrayBuffer()))) out.push(c)
    } catch {
      // unreadable: skip
    }
  }
  return out
}

/** The first bytes of a DICOM file. */
export function isDicomHead(b: Uint8Array): boolean {
  if (b.length >= 132 && b[128] === 0x44 && b[129] === 0x49 && b[130] === 0x43 && b[131] === 0x4d) return true
  if (b.length < 8) return false
  const group = b[0] | (b[1] << 8)
  if (group !== 0x0002 && group !== 0x0008) return false
  const vr = String.fromCharCode(b[4], b[5])
  if (/^(AE|AS|AT|CS|DA|DS|DT|FL|FD|IS|LO|LT|OB|OW|PN|SH|SL|SQ|SS|ST|TM|UI|UL|UN|US|UT)$/.test(vr)) return true
  // implicit VR: a 4-byte length that fits the element of a data set's start
  const len = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0
  return (b[2] | (b[3] << 8)) <= 0x0100 && len < 1024
}

/** Files that can be previewed, the least nested first, then by path. */
export function openCandidates(files: readonly CompanionFile[], known: Iterable<string>): CompanionFile[] {
  const keys = [...known]
  const depth = (p: string) => p.replace(/\\/g, '/').split('/').length
  return files
    .filter((f) => fileTypeOf(f.path, keys) !== '')
    .sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path))
}

/** The files of a drop: folders are walked (entries API) so files keep paths like `pkg/meshes/a.stl`. */
export async function filesFromDrop(dt: DataTransfer): Promise<CompanionFile[]> {
  const entries = Array.from(dt.items ?? [])
    .map((i) => (i as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.() ?? null)
    .filter((x): x is FileSystemEntry => x !== null)
  const out: CompanionFile[] = []
  if (entries.length) for (const e of entries) await walk(e, '', out)
  else for (const f of Array.from(dt.files)) out.push({ path: f.name, file: f })
  return out
}

async function walk(entry: FileSystemEntry, prefix: string, out: CompanionFile[]): Promise<void> {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name
  if (entry.isFile) {
    const file = await new Promise<File | null>((res) => (entry as FileSystemFileEntry).file(res, () => res(null)))
    if (file) out.push({ path, file })
    return
  }
  if (!entry.isDirectory) return
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((res) => reader.readEntries(res, () => res([])))
    if (!batch.length) break
    for (const child of batch) await walk(child, path, out)
  }
}
