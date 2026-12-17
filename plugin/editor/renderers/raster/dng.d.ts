/** Types for dng.js (plain JavaScript so it runs in dng-worker.js without a transpile step). */
import type { Ifd, Tiff } from './tiff.js'

export class DngError extends Error {
  constructor(code: string, en: string, ko?: string)
  code: string
  ko: string
}

export const DNG: Record<string, number>
export const MAX_PIXELS: number

export interface DngPreview {
  ifd: Ifd
  /** Baseline JPEG data, or uncompressed 8-bit RGB strips. */
  kind: 'jpeg' | 'rgb'
  /** From the directory (0 when unknown, e.g. a JPEGInterchangeFormat thumbnail). */
  width: number
  height: number
  offset: number
  length: number
}

export function locateImages(b: Uint8Array, tiff: Tiff): { raw: Ifd | null; previews: DngPreview[] }
export function readRgbPreview(b: Uint8Array, ifd: Ifd): { width: number; height: number; data: Uint8ClampedArray }

export interface RawSamples {
  width: number
  height: number
  spp: number
  bps: number
  isFloat: boolean
  data: Uint16Array | Float32Array
  /** Strips/tiles that could not be read. */
  missing: number
  compression: number
}

export function readRawSamples(b: Uint8Array, tiff: Tiff, ifd: Ifd, onProgress?: (f: number) => void): Promise<RawSamples>

export interface ColourTransform {
  matrix: number[][]
  source: string
  illuminant: number
}
export function colourTransform(ifd0: Ifd, rawIfd: Ifd): ColourTransform

export interface Developed {
  width: number
  height: number
  data: Uint8ClampedArray
  notes: string[]
  colour: ColourTransform
  /** White balance multipliers (smallest = 1). */
  wb: number[]
  baseline: number
  half: boolean
}

export function develop(raw: RawSamples, ifd0: Ifd, rawIfd: Ifd, opts?: { exposure?: number; half?: boolean }, onProgress?: (f: number) => void): Developed

export interface RawSummary {
  width: number
  height: number
  bits: number
  spp: number
  compression: number
  photometric: number
  tiled: boolean
  cfa: string | null
  black: number[] | null
  white: number[] | null
  activeArea: number[] | null
  cropOrigin: number[] | null
  cropSize: number[] | null
  linearization: number
  opcodes: number[]
}
export function rawSummary(rawIfd: Ifd): RawSummary
