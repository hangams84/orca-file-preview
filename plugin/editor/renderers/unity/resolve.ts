/** Where referenced assets come from: the .unitypackage being browsed (by GUID folder), or the project
 *  files the user handed over with 📁 / a drop (each asset found through its .meta file's `guid:`). */
import { companionFiles } from '../../core/companions.ts'
import { decodeText } from '../../core/encoding.ts'
import { BUILTIN_EXTRA_GUID } from './classes.ts'
import { importScale, MODEL_EXT, parseModelMeta, READABLE_MODEL_EXT, type ModelMeta } from './models.ts'
import type { ModelAsset, Resolved } from './scene3d.ts'
import type * as THREE from '../../../vendor/three.js'
import { firstMaterial, materialInfo } from './scene.ts'
import { isList, parseUnityYaml, ref, type UnityFile } from './yaml.ts'

export interface AssetSource {
  kind: 'package' | 'folder'
  /** Bytes of the asset with this GUID, or null. */
  asset(guid: string): Promise<Uint8Array | null>
  /** Bytes of the asset's .meta file, or null. */
  meta?(guid: string): Promise<Uint8Array | null>
  /** Project path of the asset (`Assets/Materials/Red.mat`), when known. */
  path(guid: string): string | undefined
  /** How many assets the source can resolve (0: nothing given yet). */
  size(): number
}

const MAX_ASSET = 32 * 1024 * 1024

let folderIndex: { count: number; map: Map<string, { path: string; file: File; meta: File }> } | null = null

/** Indexes the companion files' .meta GUIDs (re-indexed when files were added). */
export async function companionSource(): Promise<AssetSource> {
  const files = companionFiles()
  if (!folderIndex || folderIndex.count !== files.length) {
    const map = new Map<string, { path: string; file: File; meta: File }>()
    const byPath = new Map(files.map((c) => [c.path.replace(/\\/g, '/').toLowerCase(), c]))
    for (const c of files) {
      if (!/\.meta$/i.test(c.path) || c.file.size > 1024 * 1024) continue
      try {
        const head = new TextDecoder().decode(new Uint8Array(await c.file.slice(0, 4096).arrayBuffer()))
        const m = /^guid:\s*([0-9a-f]{32})/m.exec(head)
        if (!m) continue
        const assetPath = c.path.replace(/\\/g, '/').replace(/\.meta$/i, '')
        const asset = byPath.get(assetPath.toLowerCase())
        if (asset) map.set(m[1], { path: asset.path, file: asset.file, meta: c.file })
        else map.set(m[1], { path: assetPath, file: null as unknown as File, meta: c.file })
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
    async meta(guid) {
      const e = index.get(guid)
      if (!e?.meta || e.meta.size > 1024 * 1024) return null
      try {
        return new Uint8Array(await e.meta.arrayBuffer())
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

/** Model files: at most this many distinct files per scene, each at most MAX_MODEL_BYTES and
 *  MAX_MODEL_VERTICES, all together at most MAX_TOTAL_VERTICES. */
export const MAX_MODELS = 16
export const MAX_MODEL_BYTES = 32 * 1024 * 1024
export const MAX_MODEL_VERTICES = 1_000_000
export const MAX_TOTAL_VERTICES = 2_000_000

/** Parsed model files by GUID and size, kept across renders of the same scene (re-render after 📁,
 *  theme or tab changes); the oldest are dropped. Geometry is shared, never the objects themselves. */
const modelCache = new Map<string, { object: THREE.Object3D; kind: string; vertices: number }>()
const MODEL_CACHE_SIZE = 6

/** Loads the materials, prefabs and model files a scene refers to (prefabs' own references too, a few
 *  levels deep). A PrefabInstance whose source is a model file (an FBX dragged into the scene) and a
 *  MeshFilter's mesh GUID both load the model. */
export async function resolveScene(
  file: UnityFile,
  src: AssetSource | null,
  signal: AbortSignal,
  refs: (f: UnityFile) => { materials: Set<string>; prefabs: Set<string>; meshes?: Set<string> }
): Promise<Resolved> {
  const res: Resolved = { materials: new Map(), prefabs: new Map(), models: new Map() }
  if (!src || !src.size()) return res
  const tried = new Set<string>()
  // model GUIDs in the order they are met, with bytes already read (prefab sources that are not YAML)
  const models = new Map<string, Uint8Array | null>()
  let queue = [file]
  for (let depth = 0; depth < 4 && queue.length; depth++) {
    const next: UnityFile[] = []
    for (const f of queue) {
      const { materials, prefabs, meshes } = refs(f)
      for (const g of meshes ?? []) if (!models.has(g)) models.set(g, null)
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
        } else if (b && isModelAsset(b, src.path(g))) models.set(g, b)
      }
    }
    queue = next
  }
  let total = 0
  let count = 0
  for (const [g, known] of models) {
    if (signal.aborted) return res
    const path = src.path(g)
    const fail = (error: ModelAsset['error']): void => void res.models.set(g, { path, object: null, kind: '', meta: null, scale: 1, vertices: 0, error })
    if (count >= MAX_MODELS) {
      fail('limit')
      continue
    }
    const bytes = known ?? (await src.asset(g))
    if (signal.aborted) return res
    if (!bytes) continue // not given: the mesh stays a placeholder ("not found")
    count++
    if (bytes.length > MAX_MODEL_BYTES) {
      fail('too-large')
      continue
    }
    if ((path && MODEL_EXT.test(path) && !READABLE_MODEL_EXT.test(path)) || parseAsset(bytes)) {
      // .blend/.max … (need their application), or a Unity Mesh asset (YAML)
      fail('unsupported')
      continue
    }
    let meta: ModelMeta | null = null
    const mb = await src.meta?.(g)
    if (mb) meta = parseModelMeta(decodeText(mb).text)
    const ext = /\.([a-z0-9]+)$/i.exec(path ?? '')?.[1] ?? ''
    const key = `${g}:${bytes.length}`
    let entry = modelCache.get(key)
    if (!entry) {
      try {
        const { loadModelObject } = await import('../model3d.ts')
        const { object, kind } = await loadModelObject(bytes, ext, signal)
        entry = { object, kind, vertices: countVertices(object) }
      } catch (e) {
        if (signal.aborted) return res
        console.warn('unity: model', path ?? g, e)
        fail(/not a mesh model/.test(String((e as Error)?.message)) ? 'unsupported' : 'failed')
        continue
      }
      modelCache.set(key, entry)
      while (modelCache.size > MODEL_CACHE_SIZE) modelCache.delete(modelCache.keys().next().value as string)
    }
    if (entry.vertices > MAX_MODEL_VERTICES || total + entry.vertices > MAX_TOTAL_VERTICES) {
      fail('too-large')
      continue
    }
    total += entry.vertices
    const unit = Number(entry.object.userData?.unitScaleFactor)
    res.models.set(g, { path, object: entry.object, kind: entry.kind, meta, scale: importScale(entry.kind, Number.isFinite(unit) ? unit : undefined, meta), vertices: entry.vertices })
  }
  return res
}

/** A prefab source that is not Unity YAML: a model file (by its path, or its bytes when the path is unknown). */
function isModelAsset(b: Uint8Array, path: string | undefined): boolean {
  if (path) return MODEL_EXT.test(path)
  const head = new TextDecoder().decode(b.subarray(0, 256))
  return /^Kaydara FBX Binary|^;\s*FBX|<COLLADA[\s>]|^glTF/.test(head) || /"asset"\s*:/.test(head)
}

function countVertices(root: THREE.Object3D): number {
  let n = 0
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined
    n += g?.getAttribute?.('position')?.count ?? 0
  })
  return n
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
