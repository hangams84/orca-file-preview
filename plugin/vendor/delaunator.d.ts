/** Types for vendor/delaunator.js (Delaunator 5.1.0, ISC). */
export class Delaunator {
  constructor(coords: Float64Array | number[])
  /** Point indices, three per triangle, counter-clockwise. */
  triangles: Uint32Array
  /** For each half-edge, its opposite half-edge in the adjacent triangle, or -1 on the hull. */
  halfedges: Int32Array
}
