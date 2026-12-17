/** Types for read.js. */
import type { Cloud } from './parse.js'
export interface ReadOptions {
  maxPoints?: number
  /** URL of vendor/lazperf/ (LAZ only). */
  base?: string
  onProgress?: (fraction: number) => void
}
export function parseLAZ(bytes: Uint8Array, opts?: ReadOptions): Promise<Cloud>
export function parseFile(kind: 'pcd' | 'las' | 'laz' | 'ply', bytes: Uint8Array, opts?: ReadOptions): Promise<Cloud>
