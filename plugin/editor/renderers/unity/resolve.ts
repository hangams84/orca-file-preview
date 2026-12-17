/** Where referenced assets come from: the .unitypackage being browsed (by GUID folder), or the project
 *  files the user handed over with 📁 / a drop (each asset found through its .meta file's `guid:`). */
import { companionFiles } from '../../core/companions.ts'
import { decodeText } from '../../core/encoding.ts'
import { BUILTIN_EXTRA_GUID } from './classes.ts'
import type { Resolved } from './scene3d.ts'
import { firstMaterial, materialInfo } from './scene.ts'
import { isList, parseUnityYaml, ref, type UnityFile } from './yaml.ts'

export interface AssetSource {
  kind: 'package' | 'folder'
  /** Bytes of the asset with this GUID, or null. */
  asset(guid: string): Promise<Uint8Array | null>
  /** Project path of the asset (`Assets/Materials/Red.mat`), when known. */
  path(guid: string): string | undefined
  /** How many assets the source can resolve (0: nothing given yet). */
  size(): number
}

const MAX_ASSET = 32 * 1024 * 1024

let folderIndex: { count: number; map: Map<string, { path: string; file: File }> } | null = null

/** Indexes the companion files' .meta GUIDs (re-indexed when files were added). */
export async function companionSource(): Promise<AssetSource> {
  const files = companionFiles()
  if (!folderIndex || folderIndex.count !== files.length) {
    const map = new Map<string, { path: string; file: File }>()
    const byPath = new Map(files.map((c) => [c.path.replace(/\\/g, '/').toLowerCase(), c]))
    for (const c of files) {
      if (!/\.meta$/i.test(c.path) || c.file.size > 1024 * 1024) continue
      try {
        const head = new TextDecoder().decode(new Uint8Array(await c.file.slice(0, 4096).arrayBuffer()))
        const m = /^guid:\s*([0-9a-f]{32})/m.exec(head)
        if (!m) continue
        const assetPath = c.path.replace(/\\/g, '/').replace(/\.meta$/i, '')
        const asset = byPath.get(assetPath.toLowerCase())
        if (asset) map.set(m[1], { path: asset.path, file: asset.file })
        else map.set(m[1], { path: assetPath, file: null as unknown as File })
      } catch {
        // unreadable: skip
      }
    }
    folderIndex = { count: files.length, map }
  }
  const index = folderIndex.map
  return {
    kind: 'folder',
    async asset(guid) {
      const e = index.get(guid)
      if (!e?.file || e.file.size > MAX_ASSET) return null
      try {
        return new Uint8Array(await e.file.arrayBuffer())
      } catch {
        return null
      }
    },
    path: (guid) => index.get(guid)?.path,
    size: () => index.size
  }
}

/** Parses an asset's bytes as Unity YAML, or null (binary, not Unity). */
export function parseAsset(bytes: Uint8Array): UnityFile | null {
  if (!bytes.length || bytes.length > MAX_ASSET) return null
  const n = Math.min(bytes.length, 8192)
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return null
  const text = decodeText(bytes).text
  if (!/^\s*(%YAML|---\s*!u!)/.test(text)) return null
  try {
    const f = parseUnityYaml(text)
    return f.docs.length ? f : null
  } catch {
    return null
  }
}

/** Loads the materials and prefabs a scene refers to (prefabs' own references too, a few levels deep). */
export async function resolveScene(file: UnityFile, src: AssetSource | null, signal: AbortSignal, refs: (f: UnityFile) => { materials: Set<string>; prefabs: Set<string> }): Promise<Resolved> {
  const res: Resolved = { materials: new Map(), prefabs: new Map() }
  if (!src || !src.size()) return res
  const tried = new Set<string>()
  let queue = [file]
  for (let depth = 0; depth < 4 && queue.length; depth++) {
    const next: UnityFile[] = []
    for (const f of queue) {
      const { materials, prefabs } = refs(f)
      for (const g of materials) {
        if (tried.has(g) || g === BUILTIN_EXTRA_GUID) continue
        tried.add(g)
        const b = await src.asset(g)
        if (signal.aborted) return res
        const mf = b ? parseAsset(b) : null
        const md = mf ? firstMaterial(mf) : null
        if (md) res.materials.set(g, materialInfo(md))
      }
      for (const g of prefabs) {
        if (tried.has(g)) continue
        tried.add(g)
        const b = await src.asset(g)
        if (signal.aborted) return res
        const pf = b ? parseAsset(b) : null
        if (pf) {
          res.prefabs.set(g, pf)
          next.push(pf)
        }
      }
    }
    queue = next
  }
  return res
}

/** GUIDs of every reference with a GUID in the file (to know whether the 📁 control is useful). */
export function hasExternalRefs(file: UnityFile): boolean {
  for (const d of file.docs.slice(0, 50000)) {
    for (const v of Object.values(d.body)) {
      const r = ref(v)
      if (r?.guid && !/^0{16}[ef]0{15}$/.test(r.guid)) return true
      if (isList(v)) for (const x of v.slice(0, 50)) {
        const rr = ref(x)
        if (rr?.guid && !/^0{16}[ef]0{15}$/.test(rr.guid)) return true
      }
    }
  }
  return false
}
