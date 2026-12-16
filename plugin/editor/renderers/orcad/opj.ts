/** OrCAD Capture projects (.opj): a text S-expression `(ExpressProject "name" ...)` that lists the
 *  project's folders and files (design, libraries, PSpice profiles, outputs) with their types, plus
 *  settings as `(Key "value")` pairs. Strings are quoted without escapes (Windows paths keep their
 *  backslashes). */

export type Sx = string | SxList
export interface SxList {
  items: Sx[]
}

export class OpjError extends Error {}

const MAX_DEPTH = 200
const MAX_NODES = 2_000_000

/** Parses every top-level form. Throws OpjError on unbalanced input. */
export function parseSx(text: string): SxList[] {
  const top: SxList[] = []
  const stack: SxList[] = []
  let nodes = 0
  const n = text.length
  let i = 0
  const add = (x: Sx) => {
    if (++nodes > MAX_NODES) throw new OpjError('too many items')
    if (stack.length) stack[stack.length - 1].items.push(x)
    else if (typeof x !== 'string') top.push(x)
  }
  while (i < n) {
    const c = text.charCodeAt(i)
    if (c === 0x28) {
      // (
      if (stack.length >= MAX_DEPTH) throw new OpjError('nested too deeply')
      const l: SxList = { items: [] }
      add(l)
      stack.push(l)
      i++
    } else if (c === 0x29) {
      // )
      if (!stack.length) throw new OpjError(`unexpected ")" at ${i}`)
      stack.pop()
      i++
    } else if (c === 0x22) {
      // "
      const end = text.indexOf('"', i + 1)
      if (end < 0) throw new OpjError('unterminated string')
      add(text.slice(i + 1, end))
      i = end + 1
    } else if (c <= 0x20) {
      i++
    } else {
      let j = i
      while (j < n) {
        const d = text.charCodeAt(j)
        if (d <= 0x20 || d === 0x28 || d === 0x29 || d === 0x22) break
        j++
      }
      add(text.slice(i, j))
      i = j
    }
  }
  if (stack.length) throw new OpjError('unbalanced parentheses (the file ends inside a list)')
  return top
}

const head = (l: SxList): string => (typeof l.items[0] === 'string' ? (l.items[0] as string) : '')
const lists = (l: SxList): SxList[] => l.items.filter((x): x is SxList => typeof x !== 'string')
const strArgs = (l: SxList): string[] => l.items.slice(1).filter((x): x is string => typeof x === 'string')
const child = (l: SxList, name: string): SxList | undefined => lists(l).find((c) => head(c) === name)
const childStr = (l: SxList, name: string): string | undefined => {
  const c = child(l, name)
  return c ? strArgs(c)[0] : undefined
}

export interface ProjectFile {
  path: string
  displayName?: string
  type?: string
  /** The element name when it is not plain `File` (e.g. `File.PSpice.{…}`). */
  tag?: string
}

export interface ProjectFolder {
  name: string
  folders: ProjectFolder[]
  files: ProjectFile[]
  /** `(Key "value")` settings stored in this folder. */
  settings: [string, string][]
}

export interface OpenDoc {
  type: string
  path?: string
  schematic?: string
  page?: string
}

export interface Project {
  name: string
  version?: string
  type?: string
  /** Other top-level `(Key "value")` entries. */
  properties: [string, string][]
  root: ProjectFolder
  recentParts: { name: string; part?: string; library?: string }[]
  openDocs: OpenDoc[]
  fileCount: number
}

export function readProject(text: string): Project {
  const forms = parseSx(text)
  const root = forms.find((f) => head(f) === 'ExpressProject')
  if (!root) throw new OpjError('no (ExpressProject ...) form')
  let fileCount = 0
  const folder = (l: SxList, name: string): ProjectFolder => {
    const f: ProjectFolder = { name, folders: [], files: [], settings: [] }
    for (const c of lists(l)) {
      const h = head(c)
      if (h === 'Folder') f.folders.push(folder(c, strArgs(c)[0] ?? ''))
      else if (h === 'File' || h.startsWith('File.')) {
        const path = strArgs(c)[0] ?? ''
        fileCount++
        f.files.push({
          path,
          displayName: childStr(c, 'DisplayName'),
          type: childStr(c, 'Type'),
          tag: h === 'File' ? undefined : h
        })
      } else if (h && h !== 'PartMRUSelector' && h !== 'GlobalState') {
        const args = strArgs(c)
        if (lists(c).length === 0) f.settings.push([h, args.join(' ')])
      }
    }
    return f
  }
  const top = folder(root, '')
  const name = strArgs(root)[0] ?? ''
  const properties = top.settings.filter(([k]) => k !== 'ProjectVersion' && k !== 'ProjectType')
  top.settings = []

  const recentParts: Project['recentParts'] = []
  const mru = child(root, 'PartMRUSelector')
  if (mru) {
    for (const p of lists(mru)) {
      recentParts.push({ name: head(p), part: childStr(p, 'FullPartName'), library: childStr(p, 'LibraryName') })
    }
  }

  const openDocs: OpenDoc[] = []
  const state = child(root, 'GlobalState')
  if (state) {
    for (const d of lists(state)) {
      if (head(d) !== 'Doc') continue
      openDocs.push({ type: childStr(d, 'Type') ?? '', path: childStr(d, 'Path'), schematic: childStr(d, 'Schematic'), page: childStr(d, 'Page') })
    }
  }

  return {
    name,
    version: childStr(root, 'ProjectVersion'),
    type: childStr(root, 'ProjectType'),
    properties,
    root: top,
    recentParts,
    openDocs,
    fileCount
  }
}

/** Last path component of a Windows or POSIX path. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}
