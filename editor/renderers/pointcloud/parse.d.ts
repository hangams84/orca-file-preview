/** Types for parse.js (plain JavaScript so it runs in a module worker without a transpile step). */
export class CloudError extends Error {
  constructor(code: string, en: string, ko?: string)
  code: string
  ko: string
}

/** A field the viewer can colour by. */
export interface CloudScalar {
  key: string
  name: string
  ko?: string
  categorical?: boolean
  /** Category names [Korean, English] (LAS classes). */
  labels?: Record<number, [string, string]>
  /** Fixed category colours (#rrggbb). */
  colors?: Record<number, string>
  values: Float32Array
}

export interface CloudStat {
  name: string
  min: number | null
  max: number | null
  unit?: string
}

export interface CloudVlr {
  user: string
  id: number
  description: string
  length: number
  extended: boolean
  size: number
  text?: string
}

export interface Cloud {
  /** 'PCD' | 'LAS' | 'LAZ' | 'PLY' | 'NumPy' */
  format: string
  label: string
  /** Points in the file. */
  total: number
  /** Points kept for display (after the cap; invalid ones dropped). */
  count: number
  /** Points dropped for NaN coordinates. */
  invalid: number
  /** Added to `position` for the file's own coordinates. */
  origin: number[]
  position: Float32Array
  /** 8-bit sRGB per kept point. */
  rgb: Uint8Array | null
  scalars: CloudScalar[]
  /** Per field over all points of the file. */
  stats: CloudStat[]
  header: [string, string][]
  vlrs: CloudVlr[]
  crs: string | null
  /** [Korean, English] */
  notes: [string, string][]
  bounds: { min: number[]; max: number[] }
  zUp: boolean
  /** Camera optical frame (x right, y down, z forward): shown as the camera saw it. */
  cameraFrame?: boolean
  units?: string
  /** LAS: point classes present, with counts. */
  classes?: { code: number; count: number; ko: string; en: string; color?: string }[]
  returns?: { code: number; count: number }[]
}

export const ASPRS_CLASSES: Record<number, [string, string, string]>
export function sampler(total: number, cap: number): (i: number) => boolean
export function lzfDecompress(src: Uint8Array, size: number): Uint8Array
export function parsePCD(bytes: Uint8Array, maxPoints?: number): Cloud
export function parseLAS(bytes: Uint8Array, maxPoints?: number, onProgress?: (f: number) => void): Cloud
export function parsePLY(bytes: Uint8Array, maxPoints?: number): Cloud
export function plyPointsOnly(bytes: Uint8Array): boolean
export function parseExtraBytes(data: Uint8Array): { name: string; kind: string | null; size: number; scale: number; offset: number; at: number }[]
export function describeGeoKeys(dir: number[], doubles: Float64Array | null, ascii: string | null): string[]
export function cloudFromColumns(
  values: ArrayLike<number>,
  n: number,
  c: number,
  opts?: { maxPoints?: number; label?: string; header?: [string, string][]; zUp?: boolean }
): Cloud
export function transferables(cloud: Cloud): ArrayBuffer[]
