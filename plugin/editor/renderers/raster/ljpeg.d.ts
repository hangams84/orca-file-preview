/** Types for ljpeg.js (plain JavaScript for the DNG worker). */
export class LjpegError extends Error {}

export interface LjpegImage {
  width: number
  height: number
  components: number
  precision: number
  predictor: number
  /** Samples row by row, components interleaved (width × components per row). */
  data: Uint16Array
}

export function decodeLjpeg(b: Uint8Array, start?: number, end?: number): LjpegImage
