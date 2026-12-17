/** EXIF and TIFF tags for the information tables (DNG, HEIC): a readable summary (camera, lens, date,
 *  exposure, GPS position as numbers — never a map, nothing is sent anywhere) and a full tag list. */
import type { KvValue } from '../prop/view.ts'
import { num, nums, text, type Ifd, type Tiff } from './tiff.js'

type Tr = (ko: string, en: string) => string

/** Names of common TIFF, EXIF, GPS and DNG tags. */
export const TAG_NAMES: Record<number, string> = {
  254: 'NewSubfileType', 256: 'ImageWidth', 257: 'ImageLength', 258: 'BitsPerSample', 259: 'Compression', 262: 'PhotometricInterpretation',
  270: 'ImageDescription', 271: 'Make', 272: 'Model', 273: 'StripOffsets', 274: 'Orientation', 277: 'SamplesPerPixel', 278: 'RowsPerStrip',
  279: 'StripByteCounts', 282: 'XResolution', 283: 'YResolution', 284: 'PlanarConfiguration', 296: 'ResolutionUnit', 305: 'Software',
  306: 'DateTime', 315: 'Artist', 317: 'Predictor', 322: 'TileWidth', 323: 'TileLength', 324: 'TileOffsets', 325: 'TileByteCounts',
  330: 'SubIFDs', 339: 'SampleFormat', 513: 'JPEGInterchangeFormat', 514: 'JPEGInterchangeFormatLength', 529: 'YCbCrCoefficients',
  530: 'YCbCrSubSampling', 531: 'YCbCrPositioning', 532: 'ReferenceBlackWhite', 700: 'XMP', 33421: 'CFARepeatPatternDim', 33422: 'CFAPattern',
  33432: 'Copyright', 33434: 'ExposureTime', 33437: 'FNumber', 34665: 'ExifIFD', 34675: 'ICCProfile', 34850: 'ExposureProgram',
  34853: 'GPSInfo', 34855: 'ISOSpeedRatings', 34864: 'SensitivityType', 36864: 'ExifVersion', 36867: 'DateTimeOriginal',
  36868: 'DateTimeDigitized', 36880: 'OffsetTime', 36881: 'OffsetTimeOriginal', 37121: 'ComponentsConfiguration', 37377: 'ShutterSpeedValue',
  37378: 'ApertureValue', 37379: 'BrightnessValue', 37380: 'ExposureBiasValue', 37381: 'MaxApertureValue', 37382: 'SubjectDistance',
  37383: 'MeteringMode', 37384: 'LightSource', 37385: 'Flash', 37386: 'FocalLength', 37500: 'MakerNote', 37510: 'UserComment',
  37520: 'SubSecTime', 37521: 'SubSecTimeOriginal', 40960: 'FlashpixVersion', 40961: 'ColorSpace', 40962: 'PixelXDimension',
  40963: 'PixelYDimension', 40965: 'InteropIFD', 41495: 'SensingMethod', 41728: 'FileSource', 41729: 'SceneType', 41985: 'CustomRendered',
  41986: 'ExposureMode', 41987: 'WhiteBalance', 41988: 'DigitalZoomRatio', 41989: 'FocalLengthIn35mmFilm', 41990: 'SceneCaptureType',
  42016: 'ImageUniqueID', 42032: 'CameraOwnerName', 42033: 'BodySerialNumber', 42034: 'LensSpecification', 42035: 'LensMake',
  42036: 'LensModel', 42037: 'LensSerialNumber', 50706: 'DNGVersion', 50707: 'DNGBackwardVersion', 50708: 'UniqueCameraModel',
  50709: 'LocalizedCameraModel', 50710: 'CFAPlaneColor', 50711: 'CFALayout', 50712: 'LinearizationTable', 50713: 'BlackLevelRepeatDim',
  50714: 'BlackLevel', 50715: 'BlackLevelDeltaH', 50716: 'BlackLevelDeltaV', 50717: 'WhiteLevel', 50718: 'DefaultScale',
  50719: 'DefaultCropOrigin', 50720: 'DefaultCropSize', 50721: 'ColorMatrix1', 50722: 'ColorMatrix2', 50723: 'CameraCalibration1',
  50724: 'CameraCalibration2', 50727: 'AnalogBalance', 50728: 'AsShotNeutral', 50729: 'AsShotWhiteXY', 50730: 'BaselineExposure',
  50731: 'BaselineNoise', 50732: 'BaselineSharpness', 50733: 'BayerGreenSplit', 50734: 'LinearResponseLimit', 50735: 'CameraSerialNumber',
  50736: 'LensInfo', 50738: 'AntiAliasStrength', 50740: 'DNGPrivateData', 50778: 'CalibrationIlluminant1', 50779: 'CalibrationIlluminant2',
  50780: 'BestQualityScale', 50781: 'RawDataUniqueID', 50829: 'ActiveArea', 50932: 'ProfileCalibrationSignature', 50936: 'ProfileName',
  50941: 'ProfileEmbedPolicy', 50964: 'ForwardMatrix1', 50965: 'ForwardMatrix2', 50966: 'PreviewApplicationName',
  50967: 'PreviewApplicationVersion', 50969: 'PreviewSettingsDigest', 50970: 'PreviewColorSpace', 50971: 'PreviewDateTime',
  51008: 'OpcodeList1', 51009: 'OpcodeList2', 51022: 'OpcodeList3', 51041: 'NoiseProfile', 51125: 'DefaultUserCrop'
}
export const GPS_NAMES: Record<number, string> = {
  0: 'GPSVersionID', 1: 'GPSLatitudeRef', 2: 'GPSLatitude', 3: 'GPSLongitudeRef', 4: 'GPSLongitude', 5: 'GPSAltitudeRef', 6: 'GPSAltitude',
  7: 'GPSTimeStamp', 12: 'GPSSpeedRef', 13: 'GPSSpeed', 16: 'GPSImgDirectionRef', 17: 'GPSImgDirection', 18: 'GPSMapDatum', 29: 'GPSDateStamp'
}

const COMPRESSION: Record<number, string> = { 1: 'none', 6: 'JPEG (old)', 7: 'JPEG / lossless JPEG', 8: 'Deflate', 32773: 'PackBits', 34892: 'lossy JPEG', 52546: 'JPEG XL' }
const PHOTOMETRIC: Record<number, string> = { 0: 'WhiteIsZero', 1: 'BlackIsZero', 2: 'RGB', 6: 'YCbCr', 32803: 'CFA (colour filter array)', 34892: 'LinearRaw' }
const ILLUMINANT: Record<number, string> = {
  0: 'unknown', 1: 'Daylight', 2: 'Fluorescent', 3: 'Tungsten', 4: 'Flash', 9: 'Fine weather', 10: 'Cloudy', 11: 'Shade', 17: 'Standard light A',
  18: 'Standard light B', 19: 'Standard light C', 20: 'D55', 21: 'D65', 22: 'D75', 23: 'D50', 24: 'ISO studio tungsten', 255: 'other'
}
const EXPOSURE_PROGRAM = ['not defined', 'manual', 'normal program', 'aperture priority', 'shutter priority', 'creative', 'action', 'portrait', 'landscape']
const METERING: Record<number, string> = { 0: 'unknown', 1: 'average', 2: 'centre-weighted', 3: 'spot', 4: 'multi-spot', 5: 'pattern', 6: 'partial', 255: 'other' }
export const ORIENTATION = ['', 'normal', 'mirrored', 'rotated 180°', 'flipped', 'mirrored, rotated 90° CCW', 'rotated 90° CW', 'mirrored, rotated 90° CW', 'rotated 90° CCW']

export const compressionName = (c: number) => COMPRESSION[c] ?? String(c)
export const photometricName = (p: number) => PHOTOMETRIC[p] ?? String(p)
export const illuminantName = (i: number) => ILLUMINANT[i] ?? String(i)

function fraction(t: number): string {
  if (!(t > 0)) return String(t)
  if (t >= 1) return `${+t.toFixed(1)} s`
  return `1/${Math.round(1 / t)} s`
}

function dms(v: number[] | null, ref: string | null, neg: string): number | null {
  if (!v || v.length < 3) return null
  const d = v[0] + v[1] / 60 + v[2] / 3600
  return ref && ref.toUpperCase().startsWith(neg) ? -d : d
}

/** Where EXIF data lives: IFD0 (camera, software, date) and its EXIF and GPS sub-directories. */
export interface ExifSource {
  ifd0: Ifd | null
  exif: Ifd | null
  gps: Ifd | null
}

export function exifSource(tiff: Tiff | null): ExifSource {
  const ifd0 = tiff?.ifds[0] ?? null
  return { ifd0, exif: ifd0?.exif ?? null, gps: ifd0?.gps ?? null }
}

/** The readable summary rows. */
export function exifSummary(src: ExifSource, tr: Tr): [string, KvValue][] {
  const { ifd0, exif, gps } = src
  const t = (tag: number) => text(exif, tag) ?? text(ifd0, tag)
  const n = (tag: number) => num(exif, tag) ?? num(ifd0, tag)
  const make = t(271)
  const model = t(272)
  const camera = make && model && !model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? `${make} ${model}` : model ?? make
  const exposure = n(33434)
  const f = n(33437)
  const iso = n(34855)
  const focal = n(37386)
  const f35 = n(41989)
  const bias = n(37380)
  const flash = n(37385)
  const prog = n(34850)
  const meter = n(37383)
  const wb = n(41987)
  const orient = num(ifd0, 274)
  const lens = t(42036) ?? (nums(exif, 42034)?.length === 4 ? lensSpec(nums(exif, 42034)!) : null)
  const rows: [string, KvValue][] = [
    [tr('카메라', 'Camera'), camera],
    [tr('렌즈', 'Lens'), [t(42035), lens].filter(Boolean).join(' ') || null],
    [tr('촬영 일시', 'Date taken'), t(36867) ?? t(306)],
    [tr('노출 시간', 'Exposure'), exposure != null ? fraction(exposure) : null],
    [tr('조리개', 'Aperture'), f ? `f/${+f.toFixed(1)}` : null],
    ['ISO', iso ?? null],
    [tr('초점 거리', 'Focal length'), focal ? `${+focal.toFixed(1)} mm${f35 ? tr(` (35mm 환산 ${f35} mm)`, ` (${f35} mm in 35 mm terms)`) : ''}` : null],
    [tr('노출 보정', 'Exposure bias'), bias ? `${bias > 0 ? '+' : ''}${+bias.toFixed(2)} EV` : null],
    [tr('노출 모드', 'Exposure program'), prog != null ? EXPOSURE_PROGRAM[prog] ?? String(prog) : null],
    [tr('측광', 'Metering'), meter != null ? METERING[meter] ?? String(meter) : null],
    [tr('플래시', 'Flash'), flash != null ? (flash & 1 ? tr('발광', 'fired') : tr('발광 안 함', 'did not fire')) : null],
    [tr('화이트 밸런스', 'White balance'), wb != null ? (wb ? tr('수동', 'manual') : tr('자동', 'auto')) : null],
    [tr('방향', 'Orientation'), orient && orient > 1 ? `${orient} (${ORIENTATION[orient] ?? '?'})` : null],
    [tr('소프트웨어', 'Software'), t(305)],
    [tr('작성자', 'Artist'), t(315)],
    [tr('저작권', 'Copyright'), t(33432)]
  ]
  if (gps) {
    const lat = dms(nums(gps, 2), text(gps, 1), 'S')
    const lon = dms(nums(gps, 4), text(gps, 3), 'W')
    const alt = num(gps, 6)
    if (lat != null && lon != null) rows.push([tr('GPS 위치', 'GPS position'), `${lat.toFixed(6)}, ${lon.toFixed(6)}${alt != null ? ` · ${+(num(gps, 5) === 1 ? -alt : alt).toFixed(1)} m` : ''}`])
    const ds = text(gps, 29)
    const ts = nums(gps, 7)
    if (ds || ts) rows.push([tr('GPS 시각 (UTC)', 'GPS time (UTC)'), [ds, ts ? ts.map((v) => String(Math.floor(v)).padStart(2, '0')).join(':') : null].filter(Boolean).join(' ')])
  }
  return rows
}

function lensSpec(v: number[]): string {
  const [a, b, c, d] = v
  const fl = a === b ? `${a} mm` : `${a}-${b} mm`
  const ap = c ? (c === d || !d ? ` f/${+c.toFixed(1)}` : ` f/${+c.toFixed(1)}-${+d.toFixed(1)}`) : ''
  return fl + ap
}

/** Every tag of a directory as [name, value] rows (long arrays shortened). */
export function tagRows(ifd: Ifd | null, names: Record<number, string> = TAG_NAMES): [string, string][] {
  if (!ifd) return []
  const rows: [string, string][] = []
  for (const [tag, e] of [...ifd.entries].sort((a, b) => a[0] - b[0])) {
    const name = names[tag] ?? `Tag ${tag} (0x${tag.toString(16).padStart(4, '0')})`
    let v: string
    if (e.text != null) v = e.text
    else if (e.values) {
      const vals = e.values.slice(0, 16).map((x) => (Number.isInteger(x) ? String(x) : String(+x.toPrecision(6))))
      v = vals.join(' ') + (e.values.length > 16 ? ` … (${e.values.length})` : '')
      if (tag === 259) v += ` (${compressionName(e.values[0])})`
      if (tag === 262) v += ` (${photometricName(e.values[0])})`
      if (tag === 50778 || tag === 50779) v += ` (${illuminantName(e.values[0])})`
      if (tag === 274) v += ` (${ORIENTATION[e.values[0]] ?? '?'})`
    } else if (e.bytes) v = `${e.bytes.length} bytes`
    else v = ''
    rows.push([name, v])
  }
  return rows
}
