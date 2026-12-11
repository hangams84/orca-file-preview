/** Built-in STEP/IGES/BREP engine: occt-import-js (OpenCascade in WebAssembly, LGPL-2.1, vendored
 *  unchanged) run in this worker. It reads the whole file into WebAssembly memory (at most 4 GiB),
 *  so the planner only offers it when enough memory is free; FreeCAD is preferred when installed. */
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { indexedSource, type TriangleSource } from './mesh.ts'
import { UserError } from './util.ts'

interface OcctMesh {
  attributes: { position: { array: number[] } }
  index?: { array: number[] }
}
interface OcctResult {
  success: boolean
  meshes: OcctMesh[]
}
interface Occt {
  ReadStepFile(b: Uint8Array, p: unknown): OcctResult
  ReadIgesFile(b: Uint8Array, p: unknown): OcctResult
  ReadBrepFile(b: Uint8Array, p: unknown): OcctResult
}

let occt: Promise<Occt> | null = null
const vendorDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'vendor', 'occt')

function load(): Promise<Occt> {
  occt ??= (async () => {
    const factory = createRequire(import.meta.url)(join(vendorDir, 'occt-import-js.cjs')) as (o: unknown) => Promise<Occt>
    return factory({ locateFile: (f: string) => join(vendorDir, f) })
  })()
  return occt
}

/** Tessellates the model with a deflection of `relDeflection` of its bounding box. */
export async function occtSource(path: string, ext: string, relDeflection: number): Promise<TriangleSource & { meshes: number }> {
  const lib = await load()
  const bytes = new Uint8Array(await readFile(path))
  const params = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: relDeflection, angularDeflection: 0.5 }
  const res = ext === 'iges' || ext === 'igs' ? lib.ReadIgesFile(bytes, params) : ext === 'brep' || ext === 'brp' ? lib.ReadBrepFile(bytes, params) : lib.ReadStepFile(bytes, params)
  if (!res?.success) throw new UserError('OpenCascade could not read this model.')
  // merge the meshes into one indexed mesh
  let nv = 0
  let ni = 0
  for (const m of res.meshes) {
    nv += m.attributes.position.array.length / 3
    ni += m.index ? m.index.array.length : m.attributes.position.array.length / 3
  }
  // occt-import-js 0.0.23 answers success with empty meshes when its tessellation runs out of room:
  // measured here with STEP files from about 30 MB up (7 MB still meshed). Say so instead of "no triangles".
  if (ni === 0) throw new UserError('OpenCascade (WebAssembly) read the model but could not tessellate it; this happens with very large STEP files. Install FreeCAD (preferred engine) or open the file as text.', 'occt-empty')
  const pos = new Float32Array(nv * 3)
  const idx = new Uint32Array(ni)
  let v = 0
  let i = 0
  for (const m of res.meshes) {
    const p = m.attributes.position.array
    pos.set(p, v * 3)
    if (m.index) for (const k of m.index.array) idx[i++] = k + v
    else for (let k = 0; k < p.length / 3; k++) idx[i++] = v + k
    v += p.length / 3
  }
  return { ...indexedSource(pos, idx), meshes: res.meshes.length }
}
