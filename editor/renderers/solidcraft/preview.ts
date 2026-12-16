/** A design's saved display meshes (`cache/preview.json` + `cache/preview.bin`), written by
 *  SolidCraft's window when it saves (the meshes Quick Look shows). The manifest lists slices of
 *  the data: `SCMESH01` (u64 coordinate and index counts, f64 coordinates, u32 indices),
 *  `SCMESH02` (also a u64 normal count and one f64 normal per triangle corner) or `SCCOPY01` (an
 *  earlier slice's mesh placed again: its index as u64 and a 4x4 placement, f64, row by row, a
 *  point a row vector on the left). Bounds as SolidCraft's own reader: 1,024 bodies, 100,000
 *  triangles, 8 MiB. Pure. */

export interface PreviewMesh {
  name: string
  /** Linear RGB 0-1, or null for the default. */
  color: [number, number, number] | null
  positions: Float64Array
  index: Uint32Array
  /** One normal per triangle corner, or null. */
  cornerNormals: Float64Array | null
}

const FORMATS = new Set(['solidcraft-preview/1', 'solidcraft-preview/2'])
const MAX_BODIES = 1024
const MAX_TRIANGLES = 100_000
const MAX_DATA = 8 << 20
const MAX_COORDINATE = 1e9

export function decodePreview(manifestBytes: Uint8Array, data: Uint8Array): PreviewMesh[] | null {
  let manifest: { format?: unknown; meshes?: { name?: unknown; color?: unknown; offset?: unknown; length?: unknown }[] }
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes))
  } catch {
    return null
  }
  if (!FORMATS.has(String(manifest.format)) || !Array.isArray(manifest.meshes) || !manifest.meshes.length || manifest.meshes.length > MAX_BODIES) return null
  if (data.length > MAX_DATA) return null
  const copies = manifest.format === 'solidcraft-preview/2'
  const out: PreviewMesh[] = []
  const full: boolean[] = []
  let end = 0
  let triangles = 0
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  for (const e of manifest.meshes) {
    const offset = Number(e.offset)
    const length = Number(e.length)
    if (offset !== end || !Number.isInteger(length) || length < 8 || offset + length > data.length) return null
    end = offset + length
    const tag = String.fromCharCode(...data.subarray(offset, offset + 8))
    const c = Array.isArray(e.color) && e.color.length >= 3 && e.color.slice(0, 3).every((x) => typeof x === 'number' && x >= 0 && x <= 1) ? ([e.color[0], e.color[1], e.color[2]] as [number, number, number]) : null
    const name = typeof e.name === 'string' ? e.name : `Body${out.length + 1}`
    let mesh: PreviewMesh | null
    if (tag === 'SCCOPY01' && copies) {
      if (length !== 8 + 8 + 128) return null
      const of = Number(dv.getBigUint64(offset + 8, true))
      if (!full[of] || !out[of]) return null
      const m: number[] = []
      for (let i = 0; i < 16; i++) {
        const v = dv.getFloat64(offset + 16 + i * 8, true)
        if (!Number.isFinite(v) || Math.abs(v) > MAX_COORDINATE) return null
        m.push(v)
      }
      mesh = placed(out[of], m, name, c)
      full.push(false)
    } else {
      mesh = decodeMesh(dv, offset, length, name, c)
      full.push(true)
    }
    if (!mesh) return null
    triangles += mesh.index.length / 3
    if (triangles > MAX_TRIANGLES) return null
    out.push(mesh)
  }
  return out
}

function decodeMesh(dv: DataView, at: number, length: number, name: string, color: PreviewMesh['color']): PreviewMesh | null {
  const tag = String.fromCharCode(...new Uint8Array(dv.buffer, dv.byteOffset + at, 8))
  const shaded = tag === 'SCMESH02'
  if (!shaded && tag !== 'SCMESH01') return null
  const header = shaded ? 32 : 24
  if (length < header) return null
  const nPos = Number(dv.getBigUint64(at + 8, true))
  const nIdx = Number(dv.getBigUint64(at + 16, true))
  const nNor = shaded ? Number(dv.getBigUint64(at + 24, true)) : 0
  if (nPos % 3 || nIdx % 3 || (nNor !== 0 && nNor !== nIdx * 3)) return null
  if (header + nPos * 8 + nIdx * 4 + nNor * 8 !== length) return null
  const positions = new Float64Array(nPos)
  for (let i = 0; i < nPos; i++) {
    const v = dv.getFloat64(at + header + i * 8, true)
    if (!Number.isFinite(v) || Math.abs(v) > MAX_COORDINATE) return null
    positions[i] = v
  }
  const index = new Uint32Array(nIdx)
  const i0 = at + header + nPos * 8
  for (let i = 0; i < nIdx; i++) {
    const k = dv.getUint32(i0 + i * 4, true)
    if (k >= nPos / 3) return null
    index[i] = k
  }
  let cornerNormals: Float64Array | null = null
  if (nNor) {
    cornerNormals = new Float64Array(nNor)
    const n0 = i0 + nIdx * 4
    for (let i = 0; i < nNor; i++) {
      const v = dv.getFloat64(n0 + i * 8, true)
      if (!Number.isFinite(v)) return null
      cornerNormals[i] = v
    }
  }
  return { name, color, positions, index, cornerNormals }
}

/** `[x y z w] · m` with m row by row: a point with w 1, a direction with w 0. */
function placed(src: PreviewMesh, m: number[], name: string, color: PreviewMesh['color']): PreviewMesh | null {
  const apply = (arr: Float64Array, w: number) => {
    const out = new Float64Array(arr.length)
    for (let i = 0; i < arr.length; i += 3) {
      const [x, y, z] = [arr[i], arr[i + 1], arr[i + 2]]
      for (let k = 0; k < 3; k++) out[i + k] = x * m[k] + y * m[4 + k] + z * m[8 + k] + w * m[12 + k]
    }
    return out
  }
  const positions = apply(src.positions, 1)
  if (positions.some((v) => !Number.isFinite(v) || Math.abs(v) > MAX_COORDINATE)) return null
  return { name, color: color ?? src.color, positions, index: src.index, cornerNormals: src.cornerNormals ? apply(src.cornerNormals, 0) : null }
}
