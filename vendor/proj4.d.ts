/** Types for vendor/proj4.js (proj4 2.23, MIT): only what renderers/gis/crs.ts uses. */
export interface Converter {
  forward(p: [number, number]): [number, number]
  inverse(p: [number, number]): [number, number]
}
declare function proj4(from: string, to: string): Converter
declare namespace proj4 {
  function defs(name: string, def?: string): unknown
}
export default proj4
