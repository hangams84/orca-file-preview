/** The volume every medical reader produces (DICOM, NIfTI, NRRD, MetaImage) and the viewer shows.
 *
 *  Voxels are stored as read (no rescale), index i fastest, then j, then k: `data[i + nx * (j + ny * k)]`
 *  (times `components` for RGB). The display value is `raw * slope + intercept`. World coordinates are
 *  patient LPS millimetres (DICOM's convention: +x towards the patient's left, +y posterior, +z superior);
 *  NIfTI's RAS is converted on reading and shown as RAS again in the readout. */

export type VoxelArray = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array

export interface WindowPreset {
  name: string
  center: number
  width: number
}

/** One row of the metadata table: a DICOM element, a NIfTI header field, an NRRD/MetaImage header line. */
export interface MetaRow {
  /** `(0010,0010)`, a field name, or '' */
  tag: string
  /** keyword or field description */
  name: string
  /** DICOM VR or a type */
  vr: string
  value: string
  /** nesting depth (DICOM sequences) */
  depth?: number
}

export interface Volume {
  /** Format label, e.g. `DICOM · CT`, `NIfTI-1`, `NRRD`, `MetaImage`. */
  format: string
  /** voxel counts along i, j, k */
  dims: [number, number, number]
  /** time points / frames shown one at a time (1 for a plain volume) */
  frames: number
  /** 1: scalar, 3: RGB (8-bit display per channel) */
  components: 1 | 3
  /** One frame's voxels: in memory, or read on demand (NIfTI read by range in the File Preview panel). */
  frame(t: number): VoxelArray | Promise<VoxelArray>
  /** voxel size along i, j, k in mm (positive) */
  spacing: [number, number, number]
  /** Row-major 4×4 from (i, j, k, 1) to LPS mm. */
  affine: number[]
  /** False when the file has no orientation (pixel grid only): no anatomical labels. */
  oriented: boolean
  /** Readout coordinate system. */
  space: 'LPS' | 'RAS'
  slope: number
  intercept: number
  /** unit of the display value (HU, …) or '' */
  unit: string
  /** Default greyscale is inverted (DICOM MONOCHROME1). */
  invert: boolean
  /** Window presets from the file (DICOM WindowCenter/Width, NIfTI cal_min/max, …). */
  windows: WindowPreset[]
  /** Modality (CT, MR, …) when known: CT gets the standard CT presets. */
  modality: string
  /** Label of the frame axis, e.g. `Time`, `Frame`, `Component`; and the time step per frame (s) when known. */
  frameLabel: string
  frameStep?: number
  /** Notes shown above the info table (non-uniform slices, approximations, …). */
  notes: string[]
  /** Header fields for the info panel's metadata table. */
  meta: MetaRow[]
}

/** Bytes per voxel of an array type. */
export function bytesPer(a: VoxelArray): number {
  return a.BYTES_PER_ELEMENT
}

/** The identity orientation with spacing (no position information). */
export function scaleAffine(sp: [number, number, number], origin: [number, number, number] = [0, 0, 0]): number[] {
  return [sp[0], 0, 0, origin[0], 0, sp[1], 0, origin[1], 0, 0, sp[2], origin[2], 0, 0, 0, 1]
}

/** (i, j, k) → world through a row-major 4×4. */
export function applyAffine(m: number[], i: number, j: number, k: number): [number, number, number] {
  return [m[0] * i + m[1] * j + m[2] * k + m[3], m[4] * i + m[5] * j + m[6] * k + m[7], m[8] * i + m[9] * j + m[10] * k + m[11]]
}

/** Column `c` (0..2) of the affine: the world step of one voxel along i, j or k. */
export function axisVector(m: number[], c: number): [number, number, number] {
  return [m[c], m[4 + c], m[8 + c]]
}

export const norm3 = (v: readonly number[]): number => Math.hypot(v[0], v[1], v[2])

/** RAS ↔ LPS: negate x and y rows of an affine. */
export function flipXY(m: number[]): number[] {
  const r = m.slice()
  for (let c = 0; c < 4; c++) {
    r[c] = -r[c]
    r[4 + c] = -r[4 + c]
  }
  return r
}

/** Typed array for a sample kind, sized `n`. */
export function allocate(kind: SampleKind, n: number): VoxelArray {
  switch (kind) {
    case 'u8':
      return new Uint8Array(n)
    case 'i8':
      return new Int8Array(n)
    case 'u16':
      return new Uint16Array(n)
    case 'i16':
      return new Int16Array(n)
    case 'u32':
      return new Uint32Array(n)
    case 'i32':
      return new Int32Array(n)
    case 'f32':
      return new Float32Array(n)
    default:
      return new Float64Array(n)
  }
}

export type SampleKind = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f32' | 'f64' | 'u64' | 'i64'

export const KIND_BYTES: Record<SampleKind, number> = { u8: 1, i8: 1, u16: 2, i16: 2, u32: 4, i32: 4, f32: 4, f64: 8, u64: 8, i64: 8 }

const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

/** `n` samples of `kind` from `bytes` at `offset` in the given byte order. A view without copying when the
 *  offset is aligned and the order is the machine's; 64-bit integers become Float64. */
export function samplesOf(bytes: Uint8Array, offset: number, n: number, kind: SampleKind, little: boolean): VoxelArray {
  const size = KIND_BYTES[kind]
  const len = n * size
  if (offset + len > bytes.byteLength) throw new RangeError('short data')
  if (kind === 'u64' || kind === 'i64') {
    const out = new Float64Array(n)
    const dv = new DataView(bytes.buffer, bytes.byteOffset + offset, len)
    for (let x = 0; x < n; x++) out[x] = Number(kind === 'u64' ? dv.getBigUint64(x * 8, little) : dv.getBigInt64(x * 8, little))
    return out
  }
  if (size === 1) {
    const view = bytes.subarray(offset, offset + n)
    return kind === 'u8' ? view : new Int8Array(view.buffer, view.byteOffset, n)
  }
  const abs = bytes.byteOffset + offset
  let src: Uint8Array
  let start: number
  if (abs % size === 0 && little === LITTLE) {
    src = bytes
    start = abs
    return view(kind, src.buffer as ArrayBuffer, start, n)
  }
  // copy (and swap when the byte order differs)
  const copy = new Uint8Array(len)
  copy.set(bytes.subarray(offset, offset + len))
  if (little !== LITTLE) swapBytes(copy, size)
  return view(kind, copy.buffer, 0, n)
}

function view(kind: SampleKind, buf: ArrayBuffer, off: number, n: number): VoxelArray {
  switch (kind) {
    case 'u16':
      return new Uint16Array(buf, off, n)
    case 'i16':
      return new Int16Array(buf, off, n)
    case 'u32':
      return new Uint32Array(buf, off, n)
    case 'i32':
      return new Int32Array(buf, off, n)
    case 'f32':
      return new Float32Array(buf, off, n)
    default:
      return new Float64Array(buf, off, n)
  }
}

/** Reverses the bytes of each `size`-byte sample in place. */
export function swapBytes(b: Uint8Array, size: number): void {
  if (size === 2) {
    for (let i = 0; i + 1 < b.length; i += 2) {
      const t = b[i]
      b[i] = b[i + 1]
      b[i + 1] = t
    }
  } else if (size === 4) {
    for (let i = 0; i + 3 < b.length; i += 4) {
      let t = b[i]
      b[i] = b[i + 3]
      b[i + 3] = t
      t = b[i + 1]
      b[i + 1] = b[i + 2]
      b[i + 2] = t
    }
  } else if (size === 8) {
    for (let i = 0; i + 7 < b.length; i += 8) {
      for (let k = 0; k < 4; k++) {
        const t = b[i + k]
        b[i + k] = b[i + 7 - k]
        b[i + 7 - k] = t
      }
    }
  }
}

/** A failure with a code and Korean/English text (the renderer turns it into a PreviewError). */
export class MedError extends Error {
  constructor(
    readonly code: string,
    readonly ko: string,
    en: string
  ) {
    super(en)
    this.name = 'MedError'
  }
}

/** Splits interleaved components (`c` per voxel, `n` voxels) into `c` arrays. */
export function deinterleave(src: VoxelArray, c: number, n: number): VoxelArray[] {
  const out: VoxelArray[] = []
  for (let k = 0; k < c; k++) {
    const a = new (src.constructor as new (n: number) => VoxelArray)(n)
    for (let x = 0, s = k; x < n; x++, s += c) a[x] = src[s]
    out.push(a)
  }
  return out
}

/** Finite minimum and maximum of an array (NaN and infinities skipped). */
export function minMax(a: VoxelArray): [number, number] {
  let lo = Infinity
  let hi = -Infinity
  if (a instanceof Float32Array || a instanceof Float64Array) {
    for (let i = 0; i < a.length; i++) {
      const v = a[i]
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = Infinity
      hi = -Infinity
      for (let i = 0; i < a.length; i++) {
        const v = a[i]
        if (!Number.isFinite(v)) continue
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    }
  } else {
    for (let i = 0; i < a.length; i++) {
      const v = a[i]
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
  }
  return Number.isFinite(lo) ? [lo, hi] : [0, 0]
}

export function fmtNum(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return String(v)
  if (Number.isInteger(v)) return String(v)
  const a = Math.abs(v)
  if (a !== 0 && (a < 1e-3 || a >= 1e6)) return v.toExponential(3)
  return String(Number(v.toPrecision(digits + 2)))
}
