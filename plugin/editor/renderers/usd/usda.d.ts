/** Types for usda.js (plain JavaScript, also run in the parse worker). */
import type { Layer } from './layers.js'
export const SpecType: Record<string, number>
export class UsdaError extends Error {
  line?: number
}
export function isUsdaText(bytes: Uint8Array): boolean
export function parseUsda(text: string): Omit<Layer, 'format'>
export function typedValue(type: string, v: unknown): unknown
export function flatList<T = unknown>(v: unknown): T[]
