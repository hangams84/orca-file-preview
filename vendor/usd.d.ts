/** Types for vendor/usd.js: three.js r187's USDComposer (MIT), bundled against the plugin's vendor/three.js. */
import type { Group, LoadingManager } from './three.js'

export const SpecType: Record<string, number>

export class USDComposer {
  constructor(manager?: LoadingManager)
  /** Promises of the textures being decoded (resolve also when one fails). */
  texturePromises: Promise<void>[]
  /** Builds a three.js scene from `{ specsByPath }`; `assets` maps resolved paths to image bytes or parsed layers. */
  compose(parsedData: { specsByPath: Record<string, unknown> }, assets?: Record<string, unknown>, variantSelections?: Record<string, string>, basePath?: string): Group
}
