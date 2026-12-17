/** Types for vendor/usd-crate.js: three.js r187's USDCParser (MIT), the binary USD ("crate") reader. */
export class USDCParser {
  parseData(buffer: ArrayBuffer): { specsByPath: Record<string, { specType: number; fields: Record<string, unknown> }> }
}
