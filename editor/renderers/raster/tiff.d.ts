/** Types for tiff.js (plain JavaScript so the DNG worker can import it without a transpile step). */
export class TiffError extends Error {
  constructor(code: string, en: string, ko?: string)
  code: string
  ko: string
}

export interface TiffEntry {
  tag: number
  type: number
  count: number
  /** Byte offset of the value in the file. */
  offset: number
  /** Numbers (rationals divided out); null for ASCII and long byte runs. */
  values: number[] | null
  /** ASCII values. */
  text: string | null
  /** BYTE/UNDEFINED data as a view into the file. */
  bytes: Uint8Array | null
}

export interface Ifd {
  offset: number
  kind: string
  entries: Map<number, TiffEntry>
  subIfds: Ifd[]
  exif: Ifd | null
  gps: Ifd | null
  interop: Ifd | null
  next: number
}

export interface Tiff {
  le: boolean
  ifds: Ifd[]
  warnings: string[]
}

export const TAG: {
  NewSubfileType: number
  ImageWidth: number
  ImageLength: number
  BitsPerSample: number
  Compression: number
  Photometric: number
  Make: number
  Model: number
  StripOffsets: number
  Orientation: number
  SamplesPerPixel: number
  RowsPerStrip: number
  StripByteCounts: number
  PlanarConfiguration: number
  Predictor: number
  TileWidth: number
  TileLength: number
  TileOffsets: number
  TileByteCounts: number
  SubIFDs: number
  SampleFormat: number
  JPEGInterchangeFormat: number
  JPEGInterchangeFormatLength: number
  CFARepeatPatternDim: number
  CFAPattern: number
  ExifIFD: number
  GpsIFD: number
  InteropIFD: number
}

export function readTiff(b: Uint8Array, opts?: { maxChain?: number }): Tiff
export function num(ifd: Ifd | null | undefined, tag: number, fallback: number): number
export function num(ifd: Ifd | null | undefined, tag: number, fallback?: undefined): number | undefined
export function nums(ifd: Ifd | null | undefined, tag: number): number[] | null
export function text(ifd: Ifd | null | undefined, tag: number): string | null
export function allImageIfds(tiff: Tiff): Ifd[]
export function unpackBits(src: Uint8Array, bits: number, count: number, out: Uint16Array | Uint32Array | number[], outOffset: number): number
