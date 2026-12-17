/** Types for layers.js, usda.js and crate.js (plain JavaScript so they run in a module worker without a transpile step). */

/** A list-edited value (apiSchemas, references, payload, inherits, variantSets): the items per operation. */
export interface ListOp<T> {
  listOp: true
  isExplicit?: boolean
  explicit?: T[]
  prepended?: T[]
  appended?: T[]
  added?: T[]
  deleted?: T[]
  ordered?: T[]
}

/** A reference or payload: `@assetPath@<primPath>`; an empty assetPath is an internal reference. */
export interface UsdRef {
  assetPath: string
  primPath?: string
  layerOffset?: { offset: number; scale: number }
  offset?: number
  scale?: number
  customData?: Record<string, unknown>
}

export interface Spec {
  specType: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fields: Record<string, any>
}

export interface Layer {
  format: 'usda' | 'usdc'
  version: string
  specsByPath: Record<string, Spec>
  /** Value types the crate reader skipped (unknown encodings). */
  skipped?: string[]
}

export interface ParsedFile {
  kind: 'usda' | 'usdc' | 'usdz'
  /** Name of the root layer: the file name, or the first entry of a USDZ package. */
  root: string
  layers: Record<string, Layer>
  /** Images packed in a USDZ package, by entry name. */
  images: Record<string, Uint8Array>
  entries: { name: string; size: number }[]
  problems: string[]
}

export const MAX_UNPACKED: number
export class LayerError extends Error {
  code: 'not-usd' | 'damaged' | 'too-large' | 'unsupported'
  constructor(code: string, message: string)
}
export function sniff(bytes: Uint8Array): 'usdc' | 'usda' | 'usdz' | null
export function parseLayer(bytes: Uint8Array): Layer
export function parseFile(bytes: Uint8Array, name?: string): ParsedFile
