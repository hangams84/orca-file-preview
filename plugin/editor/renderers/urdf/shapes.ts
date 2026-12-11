/** Geometry the robot scene builds for SDFormat shapes that URDF lacks: planes, extruded polylines,
 *  heightmap terrain from a grey-level image, and the named part of a mesh file (<submesh>). */
import * as THREE from '../../../vendor/three.js'
import type { MeshFile } from '../meshfiles.ts'
import type { FileGeometry, Geometry } from './model.ts'

/** A flat rectangle of `size` facing `normal` (an SDF <plane>). */
export function planeGeometry(normal: [number, number, number], size: [number, number]): THREE.BufferGeometry {
  const [w, hgt] = [size[0] / 2 || 1e-6, size[1] / 2 || 1e-6]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w, -hgt, 0, w, -hgt, 0, w, hgt, 0, -w, hgt, 0], 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  const n = new THREE.Vector3(...normal).normalize()
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n))
  return g
}

/** Extruded polygons (an SDF <polyline>): each outline from z = 0 to its height. */
export function polylineGeometry(lines: { points: [number, number][]; height: number }[]): THREE.BufferGeometry {
  const pos: number[] = []
  for (const l of lines) {
    let pts = l.points
    if (pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts = pts.slice(0, -1)
    // Counter-clockwise outline, so the caps face outwards.
    if (signedArea(pts) < 0) pts = [...pts].reverse()
    const hh = l.height
    for (const tri of triangulate(pts)) {
      const [a, b, c] = tri.map((i) => pts[i])
      pos.push(a[0], a[1], hh, b[0], b[1], hh, c[0], c[1], hh)
      pos.push(a[0], a[1], 0, c[0], c[1], 0, b[0], b[1], 0)
    }
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i]
      const [x1, y1] = pts[(i + 1) % pts.length]
      pos.push(x0, y0, 0, x1, y1, 0, x1, y1, hh, x0, y0, 0, x1, y1, hh, x0, y0, hh)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

export function signedArea(pts: [number, number][]): number {
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i]
    const [x1, y1] = pts[(i + 1) % pts.length]
    area += x0 * y1 - x1 * y0
  }
  return area / 2
}

/** Ear clipping for a simple counter-clockwise polygon; falls back to a fan if it gets stuck. */
export function triangulate(pts: [number, number][]): [number, number, number][] {
  const idx = pts.map((_, i) => i)
  const out: [number, number, number][] = []
  const cross = (a: number, b: number, c: number) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0])
  const inside = (p: number, a: number, b: number, c: number) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0
  let guard = 0
  while (idx.length > 3 && guard++ < 100000) {
    let cut = false
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length]
      const b = idx[i]
      const c = idx[(i + 1) % idx.length]
      if (cross(a, b, c) <= 0) continue
      if (idx.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue
      out.push([a, b, c])
      idx.splice(i, 1)
      cut = true
      break
    }
    if (!cut) break
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]])
  else for (let i = 1; i + 1 < idx.length; i++) out.push([idx[0], idx[i], idx[i + 1]])
  return out
}

/** An SDF <submesh>: the named part of a mesh file, optionally moved so its centre is the origin. */
export function pickSubmesh(obj: THREE.Object3D, geo: FileGeometry, warn: (m: string) => void): THREE.Object3D {
  if (geo.type !== 'mesh' || !geo.submesh) return obj
  let found: THREE.Object3D | undefined
  obj.traverse((o) => {
    if (!found && o.name === geo.submesh!.name) found = o
  })
  if (!found) {
    warn(`sdf: submesh "${geo.submesh.name}" not found in ${geo.filename}; the whole mesh is drawn`)
    return obj
  }
  obj.updateMatrixWorld(true)
  const part = found.clone(true)
  // Keep the part where it sits in the file.
  found.matrixWorld.decompose(part.position, part.quaternion, part.scale)
  const holder = new THREE.Group()
  holder.add(part)
  if (geo.submesh.center) {
    holder.updateMatrixWorld(true)
    const c = new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3())
    part.position.sub(c)
  }
  return holder
}

/** A heightmap image (grey levels) as terrain of `g.size` centred on `g.pos`; at most 257 × 257 samples. */
export async function heightfield(file: Blob, g: Extract<Geometry, { type: 'heightmap' }>): Promise<MeshFile> {
  const bmp = await createImageBitmap(file)
  const n = Math.max(2, Math.min(257, bmp.width, bmp.height))
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n })
  const c2 = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!c2) throw new Error('no 2D canvas')
  c2.drawImage(bmp, 0, 0, n, n)
  bmp.close?.()
  const px = c2.getImageData(0, 0, n, n).data
  const pos = new Float32Array(n * n * 3)
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * n + c
      const v = (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / (3 * 255)
      pos[i * 3] = g.pos[0] - g.size[0] / 2 + (g.size[0] * c) / (n - 1)
      pos[i * 3 + 1] = g.pos[1] + g.size[1] / 2 - (g.size[1] * r) / (n - 1)
      pos[i * 3 + 2] = g.pos[2] + v * g.size[2]
    }
  const index: number[] = []
  for (let r = 0; r + 1 < n; r++)
    for (let c = 0; c + 1 < n; c++) {
      const a = r * n + c
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x9aa58a, roughness: 0.9, metalness: 0 }))
  return { object: mesh, ownMaterials: false, missing: [] }
}
