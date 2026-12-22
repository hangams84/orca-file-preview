/** DICOM images to a volume: one file (single or multi-frame, enhanced MR/CT functional groups) or a series of
 *  files sorted by ImagePositionPatient along the slice normal, then InstanceNumber. Frames at the same
 *  position become time points. Rescale, window presets, spacing and orientation come from the tags.
 *  Also DICOMDIR (the media directory): its patient / study / series / image records. */
import { metaRows, nums, num, seq, str, strings, T, uidName, type DicomDataSet, type DicomFile } from './dicom-parse.ts'
import { decodeFrame, pixelInfo, unsupportedReason, type PixelInfo } from './dicom-pixels.ts'
import { allocate, fmtNum, MedError, scaleAffine, type MetaRow, type SampleKind, type Volume, type VoxelArray, type WindowPreset } from './volume.ts'

type Tr = (ko: string, en: string) => string

/** One frame of one file, with what places it in space and time. */
interface FrameRef {
  file: DicomFile
  info: PixelInfo
  frame: number
  pos: number[] | null
  iop: number[] | null
  spacing: number[] | null
  thickness: number
  slope: number
  intercept: number
  instance: number
  temporal: number
  /** the projection of pos on the slice normal */
  d: number
}

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** The first item of a functional group sequence in the per-frame item, else the shared one. */
function group(ds: DicomDataSet, frame: number, tag: number): DicomDataSet | null {
  const per = seq(ds, T(0x5200, 0x9230))[frame]
  const hit = per ? seq(per, tag)[0] : undefined
  if (hit) return hit
  return seq(seq(ds, T(0x5200, 0x9229))[0] ?? emptyDs(ds), tag)[0] ?? null
}
const emptyDs = (ds: DicomDataSet): DicomDataSet => ({ buf: ds.buf, little: ds.little, explicit: ds.explicit, elements: new Map(), list: [] })

function frameRefs(file: DicomFile): FrameRef[] {
  const ds = file.ds
  const info = pixelInfo(file)
  const out: FrameRef[] = []
  const baseIop = nums(ds, T(0x0020, 0x0037))
  const basePos = nums(ds, T(0x0020, 0x0032))
  const baseSp = nums(ds, T(0x0028, 0x0030)).length === 2 ? nums(ds, T(0x0028, 0x0030)) : nums(ds, T(0x0018, 0x1164))
  const enhanced = ds.elements.has(T(0x5200, 0x9229)) || ds.elements.has(T(0x5200, 0x9230))
  // classic multi-frame (NM, US, XA …): Frame Increment Pointer to a slice/time vector
  const zVec = nums(ds, T(0x3004, 0x000c)) // Grid Frame Offset Vector (RT dose)
  const sliceVec = nums(ds, T(0x0054, 0x0080))
  for (let f = 0; f < info.frames; f++) {
    let pos = basePos.length === 3 ? basePos : null
    let iop = baseIop.length === 6 ? baseIop : null
    let spacing = baseSp.length === 2 ? baseSp : null
    let thickness = num(ds, T(0x0018, 0x0050), 0)
    let slope = num(ds, T(0x0028, 0x1053), 1)
    let intercept = num(ds, T(0x0028, 0x1052), 0)
    let temporal = num(ds, T(0x0020, 0x0100), 0)
    if (enhanced) {
      const pp = group(ds, f, T(0x0020, 0x9113))
      const po = group(ds, f, T(0x0020, 0x9116))
      const pm = group(ds, f, T(0x0028, 0x9110))
      const pv = group(ds, f, T(0x0028, 0x9145))
      const fc = group(ds, f, T(0x0020, 0x9111))
      if (pp && nums(pp, T(0x0020, 0x0032)).length === 3) pos = nums(pp, T(0x0020, 0x0032))
      if (po && nums(po, T(0x0020, 0x0037)).length === 6) iop = nums(po, T(0x0020, 0x0037))
      if (pm && nums(pm, T(0x0028, 0x0030)).length === 2) spacing = nums(pm, T(0x0028, 0x0030))
      if (pm) thickness = num(pm, T(0x0018, 0x0050), thickness)
      if (pv) {
        slope = num(pv, T(0x0028, 0x1053), slope)
        intercept = num(pv, T(0x0028, 0x1052), intercept)
      }
      if (fc) temporal = num(fc, T(0x0020, 0x9128), temporal)
    } else if (info.frames > 1 && pos && iop) {
      // a classic multi-frame volume: positions along the normal from a frame offset vector, else none
      const vec = zVec.length === info.frames ? zVec : null
      if (vec) pos = add(pos, scale(cross(iop.slice(0, 3), iop.slice(3)), vec[f]))
      else if (sliceVec.length === info.frames && thickness) pos = add(pos, scale(cross(iop.slice(0, 3), iop.slice(3)), (sliceVec[f] - 1) * (num(ds, T(0x0018, 0x0088), thickness) || thickness)))
      else pos = null
    }
    out.push({ file, info, frame: f, pos, iop, spacing, thickness, slope: slope || 1, intercept, instance: num(ds, T(0x0020, 0x0013), 0), temporal, d: 0 })
  }
  return out
}
const add = (a: number[], b: number[]) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a: number[], s: number) => [a[0] * s, a[1] * s, a[2] * s]

export interface DicomVolume {
  volume: Volume
  /** files used, in slice order */
  count: number
}

/** Builds the volume from the files of one series (or one file). Throws a MedError when nothing can be shown. */
export async function dicomVolume(files: DicomFile[], tr: Tr, signal?: AbortSignal): Promise<Volume> {
  const first = files[0]
  const info0 = pixelInfo(first)
  const why = unsupportedReason(info0, first.transferSyntax, tr)
  if (why) throw new MedError(info0.element ? 'dicom-codec' : 'dicom-no-image', why, why)
  const notes: string[] = []
  let refs = files.flatMap(frameRefs)
  // one image size per volume
  const sizeKey = (r: FrameRef) => `${r.info.rows}x${r.info.cols}x${r.info.spp}`
  const want = sizeKey(refs[0])
  const skipped = refs.filter((r) => sizeKey(r) !== want).length
  if (skipped) {
    refs = refs.filter((r) => sizeKey(r) === want)
    notes.push(tr(`크기가 다른 프레임 ${skipped}개는 제외했습니다.`, `${skipped} frame(s) of another size were left out.`))
  }
  const { rows, cols, spp } = refs[0].info
  // geometry
  const iop = refs.find((r) => r.iop)?.iop ?? null
  const normal = iop ? cross(iop.slice(0, 3), iop.slice(3)) : [0, 0, 1]
  const allPos = refs.every((r) => r.pos)
  if (allPos) for (const r of refs) r.d = dot(r.pos!, normal)
  // group by position (same position: time points)
  let slices: FrameRef[][]
  if (allPos && refs.length > 1) {
    const sorted = refs.slice().sort((a, b) => a.d - b.d || a.temporal - b.temporal || a.instance - b.instance || a.frame - b.frame)
    const tol = Math.max(1e-3, (refs[0].thickness || 1) * 1e-3)
    slices = []
    for (const r of sorted) {
      const last = slices[slices.length - 1]
      if (last && Math.abs(last[0].d - r.d) <= tol) last.push(r)
      else slices.push([r])
    }
  } else if (refs.length > 1 && files.length === 1) {
    // a multi-frame file without positions: cine frames (time) of one slice
    slices = [refs]
  } else {
    slices = refs
      .slice()
      .sort((a, b) => a.instance - b.instance || a.frame - b.frame)
      .map((r) => [r])
    if (refs.length > 1) notes.push(tr('위치 정보(ImagePositionPatient)가 없어 InstanceNumber 순서로 쌓았습니다.', 'No ImagePositionPatient: slices stacked in InstanceNumber order.'))
  }
  const counts = new Set(slices.map((s) => s.length))
  let frames = slices[0].length
  if (counts.size > 1) {
    frames = 1
    notes.push(tr('위치마다 프레임 수가 달라 위치별 첫 프레임만 표시합니다.', 'The number of frames differs between positions: the first frame of each position is shown.'))
  }
  const nz = slices.length
  // spacing
  const sp = refs[0].spacing ?? [1, 1]
  let dz = refs[0].thickness || 1
  if (allPos && nz > 1) {
    const diffs = slices.slice(1).map((s, i) => s[0].d - slices[i][0].d)
    const sortedDiffs = diffs.slice().sort((a, b) => a - b)
    dz = sortedDiffs[Math.floor(sortedDiffs.length / 2)] || dz
    const worst = Math.max(...diffs.map((x) => Math.abs(x - dz)))
    if (worst > Math.max(0.01, dz * 0.01)) notes.push(tr(`슬라이스 간격이 고르지 않습니다 (${fmtNum(Math.min(...diffs))}–${fmtNum(Math.max(...diffs))} mm). 중앙값 ${fmtNum(dz)} mm로 표시합니다.`, `Slices are not evenly spaced (${fmtNum(Math.min(...diffs))}–${fmtNum(Math.max(...diffs))} mm); shown at the median ${fmtNum(dz)} mm.`))
  }
  const oriented = !!iop && !!refs[0].pos
  let affine: number[]
  if (oriented) {
    const r = iop!.slice(0, 3)
    const c = iop!.slice(3)
    const o = slices[0][0].pos!
    // column index i runs along the row direction (spacing: PixelSpacing[1]), row index j along the column direction
    affine = [r[0] * sp[1], c[0] * sp[0], normal[0] * dz, o[0], r[1] * sp[1], c[1] * sp[0], normal[1] * dz, o[1], r[2] * sp[1], c[2] * sp[0], normal[2] * dz, o[2], 0, 0, 0, 1]
  } else affine = scaleAffine([sp[1], sp[0], dz])
  // rescale: shared, or values converted to float
  const slopes = new Set(refs.map((r) => `${r.slope}|${r.intercept}`))
  const uniform = slopes.size === 1
  const info = refs[0].info
  let kind: SampleKind = info.float === 32 ? 'f32' : info.float === 64 ? 'f64' : spp === 3 || info.photometric === 'PALETTE COLOR' ? 'u8' : info.bitsAllocated <= 8 || info.codec === 'jpeg' ? (info.signed ? 'i8' : 'u8') : info.bitsAllocated === 32 ? (info.signed ? 'i32' : 'u32') : info.signed ? 'i16' : 'u16'
  if (!uniform) kind = 'f32'
  const comp = spp === 3 || info.photometric === 'PALETTE COLOR' ? 3 : 1
  const per = rows * cols
  const data: VoxelArray[] = []
  for (let t = 0; t < frames; t++) data.push(allocate(kind, per * nz * comp))
  for (let z = 0; z < nz; z++) {
    for (let t = 0; t < frames; t++) {
      const r = slices[z][t]
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
      const px = await decodeFrame(r.file, r.info, r.frame)
      const dst = data[t]
      const off = z * per * comp
      if (uniform) dst.set(px.length === per * comp ? px : px.subarray(0, per * comp), off)
      else for (let i = 0; i < per * comp; i++) dst[off + i] = px[i] * r.slope + r.intercept
    }
  }
  const ds = first.ds
  const modality = str(ds, T(0x0008, 0x0060)).toUpperCase()
  const windows = windowPresets(ds, refs[0], tr)
  const units = modality === 'CT' || /HU/i.test(str(ds, T(0x0028, 0x1054))) ? 'HU' : modality === 'PT' ? str(ds, T(0x0054, 0x1001)) : ''
  const sop = str(first.meta, T(0x0002, 0x0002)) || str(ds, T(0x0008, 0x0016))
  const what = [modality, uidName(sop)?.replace(/ Storage$/, '')].filter(Boolean).join(' · ')
  const timeLabel = frames > 1 ? (files.length === 1 && nz === 1 ? tr('프레임', 'Frame') : tr('시간', 'Time')) : ''
  const frameTime = num(ds, T(0x0018, 0x1063))
  return {
    format: `DICOM${what ? ` · ${what}` : ''}`,
    dims: [cols, rows, nz],
    frames,
    components: comp,
    frame: (t) => data[t],
    spacing: [sp[1] || 1, sp[0] || 1, Math.abs(dz) || 1],
    affine,
    oriented,
    space: 'LPS',
    slope: uniform ? refs[0].slope : 1,
    intercept: uniform ? refs[0].intercept : 0,
    unit: units,
    invert: info.photometric === 'MONOCHROME1',
    windows,
    modality,
    frameLabel: timeLabel,
    frameStep: frameTime ? frameTime / 1000 : undefined,
    notes,
    meta: []
  }
}

function windowPresets(ds: DicomDataSet, r: FrameRef, tr: Tr): WindowPreset[] {
  let centers = nums(ds, T(0x0028, 0x1050))
  let widths = nums(ds, T(0x0028, 0x1051))
  let names = strings(ds, T(0x0028, 0x1055))
  const voi = group(ds, r.frame, T(0x0028, 0x9132))
  if (!centers.length && voi) {
    centers = nums(voi, T(0x0028, 0x1050))
    widths = nums(voi, T(0x0028, 0x1051))
    names = strings(voi, T(0x0028, 0x1055))
  }
  const out: WindowPreset[] = []
  for (let i = 0; i < Math.min(centers.length, widths.length); i++) {
    if (!Number.isFinite(centers[i]) || !(widths[i] > 0)) continue
    out.push({ name: names[i] || tr(`파일 창 ${i + 1}`, `File window ${i + 1}`), center: centers[i], width: widths[i] })
  }
  return out
}

/** Header rows of the file meta group and the data set. */
export function dicomMeta(file: DicomFile): MetaRow[] {
  return [...metaRows(file.meta), ...metaRows(file.ds)]
}

/** Grouping keys of a file for series listing. */
export interface SeriesKey {
  uid: string
  description: string
  modality: string
  number: number
  patient: string
  study: string
}

export function seriesKey(file: DicomFile): SeriesKey {
  const ds = file.ds
  return {
    uid: str(ds, T(0x0020, 0x000e)) || '(no SeriesInstanceUID)',
    description: str(ds, T(0x0008, 0x103e)),
    modality: str(ds, T(0x0008, 0x0060)),
    number: num(ds, T(0x0020, 0x0011), 0),
    patient: str(ds, T(0x0010, 0x0010)),
    study: str(ds, T(0x0008, 0x1030))
  }
}

// ---- DICOMDIR ----------------------------------------------------------------------------------------------

export interface DirRecord {
  type: string
  /** a label: patient name/ID, study description/date, series modality/description, image number */
  label: string
  /** ReferencedFileID as a relative path (DICOMDIR's folder) */
  file?: string
  children: DirRecord[]
  ds: DicomDataSet
}

export function isDicomDir(file: DicomFile): boolean {
  return str(file.meta, T(0x0002, 0x0002)) === '1.2.840.10008.1.3.10' || file.ds.elements.has(T(0x0004, 0x1220))
}

/** The record tree of a DICOMDIR (links by byte offset, PS3.10 / PS3.3 F.3). */
export function dicomDirTree(file: DicomFile): DirRecord[] {
  const el = file.ds.elements.get(T(0x0004, 0x1220))
  const items = el?.items ?? []
  const offs = el?.itemOffsets ?? []
  // item offsets are file offsets (the data set shares the file's buffer; DICOMDIRs are never deflated)
  const byOffset = new Map<number, number>()
  offs.forEach((o, i) => byOffset.set(o, i))
  const records: DirRecord[] = items.map((ds) => {
    const type = str(ds, T(0x0004, 0x1430)).toUpperCase()
    const fileId = strings(ds, T(0x0004, 0x1500))
    return { type, label: recordLabel(type, ds), file: fileId.length ? fileId.join('/') : undefined, children: [], ds }
  })
  const used = new Set<number>()
  const chain = (start: number, depth: number): DirRecord[] => {
    const out: DirRecord[] = []
    let o = start
    let guard = 0
    while (o && guard++ < 1_000_000) {
      const i = byOffset.get(o)
      if (i === undefined || used.has(i)) break
      used.add(i)
      const r = records[i]
      out.push(r)
      const lower = num(items[i], T(0x0004, 0x1420), 0)
      if (lower && depth < 8) r.children = chain(lower, depth + 1)
      o = num(items[i], T(0x0004, 0x1400), 0)
    }
    return out
  }
  const root = num(file.ds, T(0x0004, 0x1200), 0)
  let tree = root ? chain(root, 0) : []
  if (!tree.length && records.length) {
    // no usable links: nest by record type order
    tree = []
    const levels = ['PATIENT', 'STUDY', 'SERIES']
    const stack: DirRecord[] = []
    for (const r of records) {
      const lvl = levels.indexOf(r.type)
      const depth = lvl >= 0 ? lvl : 3
      stack.length = Math.min(stack.length, depth)
      const parent = stack[depth - 1]
      if (parent) parent.children.push(r)
      else tree.push(r)
      if (lvl >= 0) stack[depth] = r
    }
  }
  return tree
}

function recordLabel(type: string, ds: DicomDataSet): string {
  const j = (...xs: string[]) => xs.filter(Boolean).join(' · ')
  switch (type) {
    case 'PATIENT':
      return j(str(ds, T(0x0010, 0x0010)).replace(/\^/g, ' '), str(ds, T(0x0010, 0x0020)))
    case 'STUDY':
      return j(str(ds, T(0x0008, 0x1030)), fmtDate(str(ds, T(0x0008, 0x0020))), str(ds, T(0x0020, 0x0010)))
    case 'SERIES':
      return j(str(ds, T(0x0008, 0x0060)), `#${str(ds, T(0x0020, 0x0011))}`, str(ds, T(0x0008, 0x103e)))
    default:
      return j(type, str(ds, T(0x0020, 0x0013)) ? `#${str(ds, T(0x0020, 0x0013))}` : '')
  }
}

const fmtDate = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : d)

/** Image files under a record (depth first). */
export function recordFiles(r: DirRecord): string[] {
  const out: string[] = []
  const walk = (x: DirRecord) => {
    if (x.file) out.push(x.file)
    x.children.forEach(walk)
  }
  walk(r)
  return out
}
