/** Voxel grid → triangle mesh of the faces that touch empty space (hidden faces culled), one colour per
 *  voxel. Used by the .vox preview and by NumPy occupancy/label volumes. */
import { SRGB_TO_LINEAR } from '../pointcloud/colormap.ts'

export interface VoxelMesh {
  position: Float32Array
  normal: Float32Array
  color: Float32Array
  index: Uint32Array
  faces: number
}

// For each direction: neighbour offset, normal, and the four corners of the face (counter-clockwise seen
// from outside).
const FACES: { d: [number, number, number]; c: number[] }[] = [
  { d: [1, 0, 0], c: [1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1] },
  { d: [-1, 0, 0], c: [0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0] },
  { d: [0, 1, 0], c: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0] },
  { d: [0, -1, 0], c: [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1] },
  { d: [0, 0, 1], c: [0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1] },
  { d: [0, 0, -1], c: [0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0] }
]

/** `grid[x + nx * (y + ny * z)]` is a colour id (0 = empty); `color(id)` gives 8-bit sRGB. Voxels with
 *  z > zMax are treated as empty (a cut through the volume). Throws when the mesh would exceed `maxFaces`. */
export function meshGrid(
  grid: ArrayLike<number>,
  nx: number,
  ny: number,
  nz: number,
  color: (id: number) => [number, number, number],
  opts: { zMax?: number; maxFaces?: number } = {}
): VoxelMesh {
  const zTop = Math.min(nz - 1, opts.zMax ?? nz - 1)
  const at = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z > zTop ? 0 : grid[x + nx * (y + ny * z)])
  let faces = 0
  for (let z = 0; z <= zTop; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        if (!grid[x + nx * (y + ny * z)]) continue
        for (const f of FACES) if (!at(x + f.d[0], y + f.d[1], z + f.d[2])) faces++
      }
  if (opts.maxFaces && faces > opts.maxFaces) throw new RangeError(`too many faces (${faces})`)
  const position = new Float32Array(faces * 12)
  const normal = new Float32Array(faces * 12)
  const col = new Float32Array(faces * 12)
  const index = new Uint32Array(faces * 6)
  const cache = new Map<number, [number, number, number]>()
  let q = 0
  for (let z = 0; z <= zTop; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const id = grid[x + nx * (y + ny * z)]
        if (!id) continue
        let c = cache.get(id)
        if (!c) {
          const s = color(id)
          cache.set(id, (c = [SRGB_TO_LINEAR[s[0]], SRGB_TO_LINEAR[s[1]], SRGB_TO_LINEAR[s[2]]]))
        }
        for (const f of FACES) {
          if (at(x + f.d[0], y + f.d[1], z + f.d[2])) continue
          const v = q * 12
          for (let k = 0; k < 4; k++) {
            position[v + k * 3] = x + f.c[k * 3]
            position[v + k * 3 + 1] = y + f.c[k * 3 + 1]
            position[v + k * 3 + 2] = z + f.c[k * 3 + 2]
            normal[v + k * 3] = f.d[0]
            normal[v + k * 3 + 1] = f.d[1]
            normal[v + k * 3 + 2] = f.d[2]
            col[v + k * 3] = c[0]
            col[v + k * 3 + 1] = c[1]
            col[v + k * 3 + 2] = c[2]
          }
          const b = q * 4
          index.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6)
          q++
        }
      }
  return { position, normal, color: col, index, faces }
}
