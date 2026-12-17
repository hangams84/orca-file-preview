// How Orca hands a file to this plugin (Orca 1.4.277: src/shared/file-preview/binary-buffer.ts,
// src/renderer/src/components/editor/panel/editor-panel-render-model.ts):
// - a file is binary when its first 8 KB hold a NUL byte; only then are `bytes` editors offered, and the
//   document carries `fileType` (the matched suffix);
// - otherwise only `text` editors are offered, and the document is the UTF-8 text without a fileType;
// - a file no editor of the right kind matches stays in Orca's own Source view (no plugin at all).
// - the bytes document's fileType is the manifest suffix that matched, the longest one (".xcf.gz", not ".gz").
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const BINARY_PROBE_BYTES = 8192
/** Suffixes Orca reads as images/PDF by MIME type: always binary, whatever the content
 *  (src/shared/file-preview/image-mime-types.ts, file-preview-kind.ts). */
export const MIME_BINARY = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.bmp', '.ico', '.pdf']

export function isBinaryBuffer(buf) {
  const n = Math.min(buf.length, BINARY_PROBE_BYTES)
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true
  return false
}

const manifests = new Map()
function editorsOf(root, plugin) {
  if (!manifests.has(plugin)) {
    manifests.set(plugin, JSON.parse(readFileSync(join(root, plugin, 'orca-plugin.json'), 'utf8')).contributes.customEditors)
  }
  return manifests.get(plugin)
}

/** { kind: 'bytes' | 'text', entry, suffix } for the editor Orca would open, or null when Orca keeps the file in Source. */
export function orcaRoute(root, plugin, file) {
  const bytes = readFileSync(join(root, file))
  const name = file.toLowerCase().split(/[\\/]/).pop()
  const kind = MIME_BINARY.some((x) => name.endsWith(x)) || isBinaryBuffer(bytes) ? 'bytes' : 'text'
  const editor = editorsOf(root, plugin).find(
    (e) => (e.contentKind ?? 'text') === kind && e.extensions.some((x) => name.endsWith(x.toLowerCase()))
  )
  if (!editor) return null
  const suffix = editor.extensions
    .map((x) => x.toLowerCase())
    .filter((x) => name.endsWith(x))
    .sort((a, b) => b.length - a.length)[0]
  return { kind, entry: editor.entry, suffix }
}

/** True when `name` ends with one of `suffixes` (".xcf.gz" counts, unlike path.extname). */
export function hasSuffix(name, suffixes) {
  const n = name.toLowerCase()
  for (const x of suffixes) if (n.endsWith(x)) return true
  return false
}

/** Query string for the harness page: the editor entry and how the mock host sends the document. */
export function routeQuery(route) {
  if (!route) return ''
  const ft = route.kind === 'bytes' && route.suffix ? `&ft=${encodeURIComponent(route.suffix.replace(/^\./, ''))}` : ''
  return `&kind=${route.kind}&entry=${encodeURIComponent(route.entry)}${ft}`
}
