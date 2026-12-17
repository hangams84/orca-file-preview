/** Subset of ag-psd 34.2.6 (MIT) used by editor/renderers/adobe (reading only, `useImageData`). */
export interface PixelData {
  width: number
  height: number
  /** 8-bit: Uint8ClampedArray, 16-bit: Uint16Array, 32-bit: Float32Array (RGBA, 4 values per pixel). */
  data: Uint8ClampedArray | Uint8Array | Uint16Array | Float32Array
}
export interface LayerMaskData {
  top?: number
  left?: number
  bottom?: number
  right?: number
  defaultColor?: number
  disabled?: boolean
  positionRelativeToLayer?: boolean
  imageData?: PixelData
}
export interface LayerTextData {
  text: string
  style?: { font?: { name?: string }; fontSize?: number }
}
export interface Layer {
  name?: string
  id?: number
  top?: number
  left?: number
  bottom?: number
  right?: number
  blendMode?: string
  opacity?: number
  fillOpacity?: number
  hidden?: boolean
  clipping?: boolean
  opened?: boolean
  imageData?: PixelData
  mask?: LayerMaskData
  children?: Layer[]
  text?: LayerTextData
  adjustment?: { type?: string }
  placedLayer?: { type?: string; id?: string }
  vectorFill?: { type?: string }
  vectorMask?: unknown
  vectorOrigination?: unknown
  vectorStroke?: unknown
  effects?: Record<string, unknown>
  artboard?: unknown
  sectionDivider?: { type: number }
}
export interface ImageResources {
  resolutionInfo?: { horizontalResolution: number; horizontalResolutionUnit: string; verticalResolution: number; verticalResolutionUnit: string }
  iccProfile?: Uint8Array
  iccUntaggedProfile?: boolean
  versionInfo?: { hasRealMergedData: boolean; writerName: string; readerName: string; fileVersion: number }
  xmpMetadata?: string
  thumbnailRaw?: { width: number; height: number; data: Uint8Array }
  alphaChannelNames?: string[]
  layerComps?: { list?: { name?: string }[] }
}
export interface Psd {
  width: number
  height: number
  channels?: number
  bitsPerChannel?: number
  colorMode?: number
  children?: Layer[]
  imageData?: PixelData
  imageResources?: ImageResources
  linkedFiles?: { name?: string; type?: string }[]
  artboards?: { count: number }
}
export interface ReadOptions {
  skipLayerImageData?: boolean
  skipCompositeImageData?: boolean
  skipThumbnail?: boolean
  skipLinkedFilesData?: boolean
  totalMemoryLimit?: number
  useImageData?: boolean
  useRawThumbnail?: boolean
  throwForMissingFeatures?: boolean
  logMissingFeatures?: boolean
}
export function readPsd(buffer: ArrayBuffer | ArrayBufferView, options?: ReadOptions): Psd
export function initializeCanvas(createCanvas: (w: number, h: number) => unknown, createImageData?: (w: number, h: number) => unknown): void
