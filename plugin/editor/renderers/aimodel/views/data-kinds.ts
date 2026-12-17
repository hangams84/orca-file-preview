/** Which data views fit a NumPy array (kept light: aimodel.ts imports it to decide on the Data button). */
import { decodable } from '../dtype.ts'
import type { TensorInfo } from '../ir.ts'

/** points: N × (3 + k) floats; image: H × W numbers; rgb: H × W × 3|4; voxels: D × H × W integers or
 *  booleans; slices: any D × H × W numbers, one H × W slice at a time. */
export type DataMode = 'points' | 'image' | 'rgb' | 'voxels' | 'slices'

const isFloat = (d: string) => /^(f16|f32|f64|bf16)$/.test(d)
const isInt = (d: string) => /^([iu](8|16|32|64)|bool)$/.test(d)

/** The views that suit an array, best first; empty when none does. */
export function dataModes(t: TensorInfo): DataMode[] {
  if (!t.read || !t.byteLength || !decodable(t.dtype) || /^(c|q)/.test(t.dtype) || t.quant || t.decode) return []
  if (!isFloat(t.dtype) && !isInt(t.dtype)) return []
  const s = t.shape
  const out: DataMode[] = []
  if (s.length === 2) {
    const [a, b] = s
    if (isFloat(t.dtype) && b >= 3 && b <= 16 && a >= 8 && a > 2 * b) out.push('points')
    // small matrices (weights, a few rows of numbers) stay with the tensor views
    if (a >= 8 && b >= 8) out.push('image')
  } else if (s.length === 3) {
    const [a, b, c] = s
    const rgb = (c === 3 || c === 4) && a >= 4 && b >= 4 && t.dtype !== 'bool'
    if (rgb) out.push('rgb')
    if (isInt(t.dtype) && a >= 4 && b >= 4 && c >= 4) out.push('voxels')
    if (!rgb && a >= 4 && b >= 4 && c >= 4) out.push('slices')
  }
  return out
}

/** True when some array of the file has a data view. */
export function hasDataView(tensors: TensorInfo[]): boolean {
  return tensors.some((t) => dataModes(t).length > 0)
}
