/** How the three orthogonal planes cut a volume: which voxel axis runs along the screen's x and y and
 *  which one the slice steps through, from the volume's orientation, so anatomy shows the radiological way
 *  (axial: the patient's right on the screen's left, anterior up; coronal: right on the left, superior up;
 *  sagittal: anterior on the left, superior up). Oblique volumes use the nearest orthogonal axes. */
import { axisVector, norm3, type Volume } from './volume.ts'

export type PlaneName = 'axial' | 'coronal' | 'sagittal'
export const PLANES: PlaneName[] = ['axial', 'coronal', 'sagittal']

/** World axis (0 x/L, 1 y/P, 2 z/S) and direction for the screen's x and y, and the slice normal's axis. */
export const LAYOUT: Record<PlaneName, { u: [number, 1 | -1]; v: [number, 1 | -1]; s: number }> = {
  axial: { u: [0, 1], v: [1, 1], s: 2 },
  coronal: { u: [0, 1], v: [2, -1], s: 1 },
  sagittal: { u: [1, 1], v: [2, -1], s: 0 }
}

/** Screen-edge letters (left, right, top, bottom) per plane. */
export const LABELS: Record<PlaneName, [string, string, string, string]> = {
  axial: ['R', 'L', 'A', 'P'],
  coronal: ['R', 'L', 'S', 'I'],
  sagittal: ['A', 'P', 'S', 'I']
}

export interface Orientation {
  /** voxel axis (0 i, 1 j, 2 k) that runs along world axis x, y, z */
  axisOf: [number, number, number]
  /** +1 when the index grows towards +x/+y/+z (L, P, S), −1 otherwise */
  sign: [1 | -1, 1 | -1, 1 | -1]
  /** largest angle (degrees) between a voxel axis and its world axis */
  obliqueDeg: number
}

/** Nearest world axis for each voxel axis (greedy on the largest direction cosine, so it is a permutation). */
export function orientationOf(affine: number[]): Orientation {
  const dirs = [0, 1, 2].map((c) => {
    const v = axisVector(affine, c)
    const n = norm3(v) || 1
    return v.map((x) => x / n)
  })
  const pairs: { a: number; w: number; c: number }[] = []
  for (let a = 0; a < 3; a++) for (let w = 0; w < 3; w++) pairs.push({ a, w, c: Math.abs(dirs[a][w]) })
  pairs.sort((p, q) => q.c - p.c || p.a - q.a || p.w - q.w)
  const axisOf: [number, number, number] = [-1, -1, -1]
  const taken = [false, false, false]
  let minCos = 1
  for (const p of pairs) {
    if (axisOf[p.w] >= 0 || taken[p.a]) continue
    axisOf[p.w] = p.a
    taken[p.a] = true
    minCos = Math.min(minCos, p.c)
  }
  const sign = axisOf.map((a, w) => (dirs[a][w] < 0 ? -1 : 1)) as [1 | -1, 1 | -1, 1 | -1]
  return { axisOf, sign, obliqueDeg: (Math.acos(Math.min(1, minCos)) * 180) / Math.PI }
}

/** A plane's sampling: output pixel (x, y) reads voxel `base + x * stepU + y * stepV` (in voxels, times the
 *  component count for RGB) of slice `s` (the plane's own slice number, 0 = most right/anterior/inferior). */
export interface PlaneGeometry {
  plane: PlaneName
  /** voxel axes along the screen's x, y and the slice normal */
  au: number
  av: number
  as: number
  /** index direction along screen x / y / increasing slice number */
  du: 1 | -1
  dv: 1 | -1
  ds: 1 | -1
  width: number
  height: number
  slices: number
  /** mm per pixel along x and y */
  pxW: number
  pxH: number
}

export function planeGeometry(vol: Pick<Volume, 'dims' | 'spacing'>, o: Orientation, plane: PlaneName): PlaneGeometry {
  const L = LAYOUT[plane]
  const au = o.axisOf[L.u[0]]
  const av = o.axisOf[L.v[0]]
  const as = o.axisOf[L.s]
  return {
    plane,
    au,
    av,
    as,
    du: (L.u[1] * o.sign[L.u[0]]) as 1 | -1,
    dv: (L.v[1] * o.sign[L.v[0]]) as 1 | -1,
    ds: o.sign[L.s],
    width: vol.dims[au],
    height: vol.dims[av],
    slices: vol.dims[as],
    pxW: vol.spacing[au],
    pxH: vol.spacing[av]
  }
}

/** Voxel index along the plane's normal for slice number `s`, and back. */
export const sliceToIndex = (g: PlaneGeometry, s: number): number => (g.ds > 0 ? s : g.slices - 1 - s)
export const indexToSlice = sliceToIndex

/** Start offset and steps (in voxels) of slice number `s`. */
export function sliceSteps(g: PlaneGeometry, dims: [number, number, number], s: number): { base: number; stepU: number; stepV: number } {
  const st = [1, dims[0], dims[0] * dims[1]]
  const k = sliceToIndex(g, s)
  let base = k * st[g.as]
  if (g.du < 0) base += (g.width - 1) * st[g.au]
  if (g.dv < 0) base += (g.height - 1) * st[g.av]
  return { base, stepU: g.du * st[g.au], stepV: g.dv * st[g.av] }
}

/** Voxel (i, j, k) shown at pixel (x, y) of slice `s`. */
export function pixelToVoxel(g: PlaneGeometry, x: number, y: number, s: number): [number, number, number] {
  const v: [number, number, number] = [0, 0, 0]
  v[g.au] = g.du > 0 ? x : g.width - 1 - x
  v[g.av] = g.dv > 0 ? y : g.height - 1 - y
  v[g.as] = sliceToIndex(g, s)
  return v
}

/** Pixel (x, y) and slice number where voxel `v` shows in this plane. */
export function voxelToPixel(g: PlaneGeometry, v: readonly number[]): { x: number; y: number; s: number } {
  return {
    x: g.du > 0 ? v[g.au] : g.width - 1 - v[g.au],
    y: g.dv > 0 ? v[g.av] : g.height - 1 - v[g.av],
    s: indexToSlice(g, v[g.as])
  }
}
