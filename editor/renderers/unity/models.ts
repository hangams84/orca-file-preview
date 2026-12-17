/** Model files (FBX, OBJ, COLLADA, glTF) in Unity scenes: what their .meta says (the fileID → name table of
 *  the objects Unity imported, the import scale), which mesh of the file a MeshFilter means, and which
 *  PrefabInstance modifications target the model's root. Pure data, no three.js. */
import { isList, isMap, num, parseUnityYaml, str, type YMap } from './yaml.ts'

export interface ModelMeta {
  /** fileID → class ID and name of an imported object (43 Mesh, 4 Transform, 1 GameObject, 21 Material). */
  names: Map<string, { classId: number; name: string }>
  /** ModelImporter `meshes.globalScale` (Scale Factor). */
  globalScale: number
  /** ModelImporter `meshes.useFileScale` (Convert Units): apply the file's own unit. */
  useFileScale: boolean
}

/** Model file suffixes Unity imports as models (the ones after the `|` cannot be read here). */
export const MODEL_EXT = /\.(fbx|obj|dae|gltf|glb|3ds|dxf|blend|max|ma|mb|c4d|lxo|skp|jas)$/i
export const READABLE_MODEL_EXT = /\.(fbx|obj|dae|gltf|glb)$/i

/** The fileIDs Unity (2019.3 and later) gives a model's root Transform and root GameObject, and the
 *  legacy fixed IDs (Transform 400000, GameObject 100000). */
const ROOT_TRANSFORM_IDS = new Set(['-8679921383154817045', '400000'])
export const ROOT_NODE = '//RootNode'

/** Reads a model's .meta: `internalIDToNameTable` (`- first: {43: N}` / `second: Name`, Unity 2019.3+) or
 *  `fileIDToRecycleName` (`N: Name`, older; the class is the ID divided by 100000). */
export function parseModelMeta(text: string): ModelMeta | null {
  let body: YMap
  try {
    const f = parseUnityYaml(text)
    body = f.docs[0]?.body
  } catch {
    return null
  }
  if (!body || !str(body.guid)) return null
  const key = Object.keys(body).find((k) => /Importer$/.test(k) && isMap(body[k]))
  const imp = key ? (body[key] as YMap) : null
  const names = new Map<string, { classId: number; name: string }>()
  const meta: ModelMeta = { names, globalScale: 1, useFileScale: true }
  if (!imp) return meta
  const table = imp.internalIDToNameTable
  if (isList(table)) {
    for (const e of table) {
      if (!isMap(e) || !isMap(e.first)) continue
      const name = str(e.second)
      for (const [cls, id] of Object.entries(e.first)) {
        const c = Number(cls)
        const fid = str(id)
        if (Number.isFinite(c) && /^-?\d+$/.test(fid)) names.set(fid, { classId: c, name })
      }
    }
  }
  const recycle = imp.fileIDToRecycleName
  if (isMap(recycle)) {
    for (const [fid, name] of Object.entries(recycle)) {
      if (!/^-?\d+$/.test(fid) || names.has(fid)) continue
      names.set(fid, { classId: Math.floor(Math.abs(Number(fid)) / 100000), name: str(name) })
    }
  }
  const meshes = imp.meshes
  if (isMap(meshes)) {
    const g = num(meshes.globalScale)
    if (Number.isFinite(g) && g > 0) meta.globalScale = g
    if (str(meshes.useFileScale) === '0') meta.useFileScale = false
  }
  return meta
}

/** Names compare the way the loaders store them: three.js turns spaces into `_` and drops `[]:./`. */
export function sameName(a: string, b: string): boolean {
  const n = (s: string) => s.trim().replace(/\s+/g, '_').replace(/[[\].:/]/g, '').toLowerCase()
  return n(a) === n(b)
}

export type MeshPick = { index: number; how: 'table' | 'only' | 'object-name' } | { index: -1; how: 'whole'; wanted: string }

/** Which mesh of a model file a MeshFilter `m_Mesh: {fileID, guid}` means. The name comes from the
 *  .meta's fileID → name table; without it (or when no mesh has that name): the only mesh of the file,
 *  then the mesh named like the GameObject, else the whole model (`index: -1`). */
export function pickSubMesh(meshNames: string[], fileID: string, meta: ModelMeta | null, objectName: string): MeshPick {
  const entry = meta?.names.get(fileID)
  const wanted = entry && (entry.classId === 43 || entry.classId === 0) ? entry.name : ''
  if (wanted) {
    const exact = meshNames.indexOf(wanted)
    if (exact >= 0) return { index: exact, how: 'table' }
    const loose = meshNames.findIndex((n) => sameName(n, wanted))
    if (loose >= 0) return { index: loose, how: 'table' }
  }
  if (meshNames.length === 1) return { index: 0, how: 'only' }
  if (objectName) {
    const byObject = meshNames.findIndex((n) => sameName(n, objectName))
    if (byObject >= 0) return { index: byObject, how: 'object-name' }
  }
  return { index: -1, how: 'whole', wanted }
}

/** Does a modification target (fileID inside the model) mean the model's root Transform? */
export function isRootTarget(fileID: string, meta: ModelMeta | null): boolean {
  const e = meta?.names.get(fileID)
  if (e) return e.name === ROOT_NODE && (e.classId === 4 || e.classId === 224)
  return ROOT_TRANSFORM_IDS.has(fileID)
}

/** The name of the Transform a modification targets (a child node of the model), or ''. */
export function targetName(fileID: string, meta: ModelMeta | null): string {
  const e = meta?.names.get(fileID)
  return e && (e.classId === 4 || e.classId === 224) && e.name !== ROOT_NODE ? e.name : ''
}

/** Unity's import scale: Scale Factor × the file's unit when Convert Units is on (FBX stores its unit as
 *  centimetres per unit in UnitScaleFactor, so a centimetre file becomes 0.01; FBX's default unit is cm).
 *  COLLADA arrives in metres from the loader; OBJ and glTF are taken as metres. */
export function importScale(kind: string, unitScaleFactor: number | undefined, meta: ModelMeta | null): number {
  const global = meta?.globalScale ?? 1
  if (meta && !meta.useFileScale) return global
  if (kind === 'fbx-binary' || kind === 'fbx-ascii') {
    const cm = unitScaleFactor && Number.isFinite(unitScaleFactor) && unitScaleFactor > 0 ? unitScaleFactor : 1
    return global * (cm / 100)
  }
  return global
}
