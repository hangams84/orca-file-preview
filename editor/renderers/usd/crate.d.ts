/** Types for crate.js (plain JavaScript, also run in the parse worker). */
import type { Layer } from './layers.js'
export class CrateError extends Error {}
export function isCrate(bytes: Uint8Array): boolean
export function parseCrate(bytes: Uint8Array): Omit<Layer, 'format'>
