/** Unreal Engine editor packages (.uasset, .umap): FPackageFileSummary and the tables it points to,
 *  for UE4 (4.0 – 4.27) and UE5 saves.
 *
 *  Layout from public format knowledge (as documented by open-source readers such as UAssetAPI and
 *  CUE4Parse, MIT); this is an independent implementation. The summary starts with the tag 0x9E2A83C1,
 *  a negative legacy file version, the UE4 (and from legacy version −8 the UE5) object version and the
 *  licensee version, custom versions, the header size, the package name and flags, then offsets and
 *  counts of the name map, soft object paths, gatherable text, exports, imports, depends, soft package
 *  references, searchable names, thumbnails, asset registry data and more; which fields exist depends
 *  on those versions. Every count and offset is checked against the file size.
 *
 *  Cooked packages with unversioned properties (no versions in the summary) and IoStore containers
 *  (.utoc/.ucas, Zen packages) are not read: their layout depends on the engine build. */

export const PACKAGE_TAG = 0x9e2a83c1
export const PACKAGE_TAG_SWAPPED = 0xc1832a9e

/** Object versions (EUnrealEngineObjectUE4Version) that change the layout. */
export const UE4 = {
  OLDEST_LOADABLE_PACKAGE: 214,
  WORLD_LEVEL_INFO: 224,
  ADDED_CHUNKID_TO_ASSETDATA_AND_UPACKAGE: 278,
  CHANGED_CHUNKID_TO_BE_AN_ARRAY_OF_CHUNKIDS: 326,
  ENGINE_VERSION_OBJECT: 336,
  LOAD_FOR_EDITOR_GAME: 365,
  ADD_STRING_ASSET_REFERENCES_MAP: 384,
  PACKAGE_SUMMARY_HAS_COMPATIBLE_ENGINE_VERSION: 444,
  SERIALIZE_TEXT_IN_PACKAGES: 459,
  COOKED_ASSETS_IN_EDITOR_SUPPORT: 485,
  NAME_HASHES_SERIALIZED: 504,
  PRELOAD_DEPENDENCIES_IN_COOKED_EXPORTS: 507,
  TEMPLATE_INDEX_IN_COOKED_EXPORTS: 508,
  ADDED_SEARCHABLE_NAMES: 510,
  EXPORTMAP_64BIT_SERIALSIZES: 511,
  ADDED_SOFT_OBJECT_PATH: 514,
  ADDED_PACKAGE_SUMMARY_LOCALIZATION_ID: 516,
  ADDED_PACKAGE_OWNER: 518,
  NON_OUTER_PACKAGE_IMPORT: 520,
  CORRECT_LICENSEE_FLAG: 522
} as const

/** EUnrealEngineObjectUE5Version */
export const UE5 = {
  INITIAL_VERSION: 1000,
  NAMES_REFERENCED_FROM_EXPORT_DATA: 1001,
  PAYLOAD_TOC: 1002,
  OPTIONAL_RESOURCES: 1003,
  LARGE_WORLD_COORDINATES: 1004,
  REMOVE_OBJECT_EXPORT_PACKAGE_GUID: 1005,
  TRACK_OBJECT_EXPORT_IS_INHERITED: 1006,
  FSOFTOBJECTPATH_REMOVE_ASSET_PATH_FNAMES: 1007,
  ADD_SOFTOBJECTPATH_LIST: 1008,
  DATA_RESOURCES: 1009,
  SCRIPT_SERIALIZATION_OFFSET: 1010,
  PROPERTY_TAG_EXTENSION_AND_OVERRIDABLE_SERIALIZATION: 1011,
  PROPERTY_TAG_COMPLETE_TYPE_NAME: 1012,
  ASSETREGISTRY_PACKAGEBUILDDEPENDENCIES: 1013,
  METADATA_SERIALIZATION_OFFSET: 1014,
  VERSE_CELLS: 1015,
  PACKAGE_SAVED_HASH: 1016
} as const

/** EPackageFlags */
export const PACKAGE_FLAGS: [number, string][] = [
  [0x00000001, 'NewlyCreated'],
  [0x00000002, 'ClientOptional'],
  [0x00000004, 'ServerSideOnly'],
  [0x00000010, 'CompiledIn'],
  [0x00000020, 'ForDiffing'],
  [0x00000040, 'EditorOnly'],
  [0x00000080, 'Developer'],
  [0x00000100, 'UncookedOnly'],
  [0x00000200, 'Cooked'],
  [0x00000400, 'ContainsNoAsset'],
  [0x00000800, 'NotExternallyReferenceable'],
  [0x00002000, 'UnversionedProperties'],
  [0x00004000, 'ContainsMapData'],
  [0x00008000, 'IsSaving'],
  [0x00010000, 'Compiling'],
  [0x00020000, 'ContainsMap'],
  [0x00040000, 'RequiresLocalizationGather'],
  [0x00100000, 'PlayInEditor'],
  [0x00200000, 'ContainsScript'],
  [0x00400000, 'DisallowExport'],
  [0x10000000, 'DynamicImports'],
  [0x20000000, 'RuntimeGenerated'],
  [0x40000000, 'ReloadingForCooker'],
  [0x80000000, 'FilterEditorOnly']
]
export const PKG_COOKED = 0x200
export const PKG_UNVERSIONED = 0x2000
export const PKG_FILTER_EDITOR_ONLY = 0x80000000
export const PKG_CONTAINS_MAP = 0x20000

export class UnrealError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

export interface EngineVersion {
  major: number
  minor: number
  patch: number
  changelist: number
  branch: string
}

export interface CustomVersion {
  guid: string
  version: number
  name?: string
}

export interface FName {
  index: number
  number: number
}

export interface ImportEntry {
  classPackage: string
  className: string
  outer: number
  objectName: string
  packageName?: string
  optional?: boolean
}

export interface ExportEntry {
  classIndex: number
  superIndex: number
  templateIndex: number
  outer: number
  objectName: string
  objectFlags: number
  serialSize: number
  serialOffset: number
  forcedExport: boolean
  notForClient: boolean
  notForServer: boolean
  isAsset: boolean
  isInherited?: boolean
}

export interface Thumbnail {
  className: string
  objectPath: string
  width: number
  height: number
  format: 'png' | 'jpeg' | 'raw' | 'empty'
  data: Uint8Array
}

export interface RegistryObject {
  path: string
  className: string
  tags: [string, string][]
}

export interface Summary {
  legacyFileVersion: number
  legacyUE3Version: number
  fileVersionUE4: number
  fileVersionUE5: number
  fileVersionLicensee: number
  savedHash?: string
  customVersions: CustomVersion[]
  totalHeaderSize: number
  packageName: string
  packageFlags: number
  nameCount: number
  nameOffset: number
  softObjectPathsCount: number
  softObjectPathsOffset: number
  localizationId: string
  gatherableTextCount: number
  gatherableTextOffset: number
  metaDataOffset: number
  exportCount: number
  exportOffset: number
  importCount: number
  importOffset: number
  cellExportCount: number
  cellImportCount: number
  dependsOffset: number
  softPackageRefsCount: number
  softPackageRefsOffset: number
  searchableNamesOffset: number
  thumbnailTableOffset: number
  guid: string
  persistentGuid: string
  generations: { exports: number; names: number }[]
  savedBy: EngineVersion | null
  compatibleWith: EngineVersion | null
  compressionFlags: number
  packageSource: number
  additionalPackagesToCook: string[]
  assetRegistryOffset: number
  bulkDataStartOffset: bigint
  worldTileInfoOffset: number
  chunkIds: number[]
  preloadDependencyCount: number
  preloadDependencyOffset: number
  namesReferencedFromExportData: number
  payloadTocOffset: bigint
  dataResourceOffset: number
  /** Byte where the summary ended. */
  end: number
}

export interface UnrealPackage {
  summary: Summary
  names: string[]
  imports: ImportEntry[]
  exports: ExportEntry[]
  softObjectPaths: string[]
  softPackageRefs: string[]
  thumbnails: Thumbnail[]
  registry: RegistryObject[]
  /** Parts that could not be read (the rest is shown). */
  problems: string[]
  unversioned: boolean
  cooked: boolean
}

const MAX_COUNT = 2_000_000
const MAX_STRING = 1 << 20

export class Archive {
  pos = 0
  readonly dv: DataView
  constructor(readonly b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  get size(): number {
    return this.b.length
  }
  need(n: number): void {
    if (n < 0 || this.pos + n > this.b.length) throw new UnrealError('truncated', `the file ends early (at byte ${this.pos}, ${n} more needed)`)
  }
  seek(p: number, what: string): void {
    if (!Number.isFinite(p) || p < 0 || p > this.b.length) throw new UnrealError('damaged', `${what} offset ${p} is outside the file`)
    this.pos = p
  }
  i32(): number {
    this.need(4)
    const v = this.dv.getInt32(this.pos, true)
    this.pos += 4
    return v
  }
  u32(): number {
    this.need(4)
    const v = this.dv.getUint32(this.pos, true)
    this.pos += 4
    return v
  }
  u16(): number {
    this.need(2)
    const v = this.dv.getUint16(this.pos, true)
    this.pos += 2
    return v
  }
  i64(): bigint {
    this.need(8)
    const v = this.dv.getBigInt64(this.pos, true)
    this.pos += 8
    return v
  }
  /** int64 that must fit a file offset. */
  off64(what: string): number {
    const v = this.i64()
    if (v < -1n || v > BigInt(Number.MAX_SAFE_INTEGER)) throw new UnrealError('damaged', `implausible ${what} ${v}`)
    return Number(v)
  }
  bool32(): boolean {
    return this.i32() !== 0
  }
  bytes(n: number): Uint8Array {
    this.need(n)
    const v = this.b.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  guid(): string {
    const parts = [this.u32(), this.u32(), this.u32(), this.u32()]
    return parts.map((x) => x.toString(16).toUpperCase().padStart(8, '0')).join('')
  }
  /** FString: int32 length with the terminator; negative = UTF-16LE. */
  fstring(): string {
    const n = this.i32()
    if (n === 0) return ''
    if (n > 0) {
      if (n > MAX_STRING) throw new UnrealError('damaged', `implausible string length ${n} at byte ${this.pos - 4}`)
      const raw = this.bytes(n)
      const end = raw[n - 1] === 0 ? n - 1 : n
      let s = ''
      for (let i = 0; i < end; i++) s += String.fromCharCode(raw[i])
      return s
    }
    if (n === -0x80000000 || -n > MAX_STRING) throw new UnrealError('damaged', `implausible string length ${n} at byte ${this.pos - 4}`)
    const len = -n
    const raw = this.bytes(len * 2)
    let s = ''
    for (let i = 0; i < len; i++) {
      const c = raw[i * 2] | (raw[i * 2 + 1] << 8)
      if (c === 0 && i === len - 1) break
      s += String.fromCharCode(c)
    }
    return s
  }
  /** A count followed by elements of at least `minBytes`; refuses counts that cannot fit. */
  count(what: string, minBytes: number): number {
    const n = this.i32()
    if (n < 0 || n > MAX_COUNT || n * minBytes > this.b.length - this.pos) throw new UnrealError('damaged', `implausible ${what} count ${n}`)
    return n
  }
}

/** Custom version GUIDs with well-known names. */
const CUSTOM_NAMES: Record<string, string> = {
  E4B068EDF49442E9A231DA0B2E46BB41: 'FEditorObjectVersion',
  '9C54D522A8264FBE9421074661B482D0': 'FReleaseObjectVersion',
  CFFC743F43B04480939114DF171D2073: 'FFrameworkObjectVersion',
  '375EC13C06E448FBB50084F0262A717E': 'FCoreObjectVersion'
}

export function isPackage(b: Uint8Array): boolean {
  return b.length >= 4 && new DataView(b.buffer, b.byteOffset, 4).getUint32(0, true) === PACKAGE_TAG
}

function engineVersion(ar: Archive): EngineVersion {
  return { major: ar.u16(), minor: ar.u16(), patch: ar.u16(), changelist: ar.u32(), branch: ar.fstring() }
}

export function readSummary(b: Uint8Array): Summary {
  const ar = new Archive(b)
  if (b.length < 32) throw new UnrealError('format', 'too short for an Unreal package')
  const tag = ar.u32()
  if (tag === PACKAGE_TAG_SWAPPED) throw new UnrealError('big-endian', 'a big-endian (console) package')
  if (tag !== PACKAGE_TAG) throw new UnrealError('format', 'no Unreal package tag')
  const legacy = ar.i32()
  if (legacy >= 0 || legacy < -9) throw new UnrealError('version', `unsupported legacy file version ${legacy}`)
  const s = {} as Summary
  s.legacyFileVersion = legacy
  s.legacyUE3Version = legacy !== -4 ? ar.i32() : 0
  s.fileVersionUE4 = ar.i32()
  s.fileVersionUE5 = legacy <= -8 ? ar.i32() : 0
  s.fileVersionLicensee = ar.i32()
  const ue4 = s.fileVersionUE4
  const ue5 = s.fileVersionUE5
  if (ue5 >= UE5.PACKAGE_SAVED_HASH) {
    s.savedHash = [...ar.bytes(20)].map((x) => x.toString(16).padStart(2, '0')).join('')
    s.totalHeaderSize = ar.i32()
  }
  s.customVersions = []
  if (legacy <= -2) {
    const n = ar.count('custom version', 8)
    for (let i = 0; i < n; i++) {
      if (legacy === -2) {
        const t = ar.i32()
        s.customVersions.push({ guid: `enum ${t}`, version: ar.i32() })
      } else if (legacy >= -5) {
        const guid = ar.guid()
        const version = ar.i32()
        const name = ar.fstring()
        s.customVersions.push({ guid, version, name: name || CUSTOM_NAMES[guid] })
      } else {
        const guid = ar.guid()
        s.customVersions.push({ guid, version: ar.i32(), name: CUSTOM_NAMES[guid] })
      }
    }
  }
  if (ue5 < UE5.PACKAGE_SAVED_HASH) s.totalHeaderSize = ar.i32()
  s.packageName = ar.fstring()
  s.packageFlags = ar.u32()
  const filterEditorOnly = (s.packageFlags & PKG_FILTER_EDITOR_ONLY) !== 0
  s.nameCount = ar.i32()
  s.nameOffset = ar.i32()
  s.softObjectPathsCount = 0
  s.softObjectPathsOffset = 0
  if (ue5 >= UE5.ADD_SOFTOBJECTPATH_LIST) {
    s.softObjectPathsCount = ar.i32()
    s.softObjectPathsOffset = ar.i32()
  }
  s.localizationId = !filterEditorOnly && ue4 >= UE4.ADDED_PACKAGE_SUMMARY_LOCALIZATION_ID ? ar.fstring() : ''
  s.gatherableTextCount = 0
  s.gatherableTextOffset = 0
  if (ue4 >= UE4.SERIALIZE_TEXT_IN_PACKAGES) {
    s.gatherableTextCount = ar.i32()
    s.gatherableTextOffset = ar.i32()
  }
  s.metaDataOffset = ue5 >= UE5.METADATA_SERIALIZATION_OFFSET ? ar.i32() : 0
  s.exportCount = ar.i32()
  s.exportOffset = ar.i32()
  s.importCount = ar.i32()
  s.importOffset = ar.i32()
  s.cellExportCount = 0
  s.cellImportCount = 0
  if (ue5 >= UE5.VERSE_CELLS) {
    s.cellExportCount = ar.i32()
    ar.i32()
    s.cellImportCount = ar.i32()
    ar.i32()
  }
  s.dependsOffset = ar.i32()
  s.softPackageRefsCount = 0
  s.softPackageRefsOffset = 0
  if (ue4 >= UE4.ADD_STRING_ASSET_REFERENCES_MAP) {
    s.softPackageRefsCount = ar.i32()
    s.softPackageRefsOffset = ar.i32()
  }
  s.searchableNamesOffset = ue4 >= UE4.ADDED_SEARCHABLE_NAMES ? ar.i32() : 0
  s.thumbnailTableOffset = ar.i32()
  s.guid = ue5 < UE5.PACKAGE_SAVED_HASH ? ar.guid() : ''
  s.persistentGuid = ''
  if (!filterEditorOnly && ue4 >= UE4.ADDED_PACKAGE_OWNER) {
    s.persistentGuid = ar.guid()
    if (ue4 < UE4.NON_OUTER_PACKAGE_IMPORT) ar.guid() // owner persistent guid
  }
  const gens = ar.count('generation', 8)
  s.generations = []
  for (let i = 0; i < gens; i++) {
    const exports = ar.i32()
    const names = ar.i32()
    s.generations.push({ exports, names })
  }
  s.savedBy = null
  if (ue4 >= UE4.ENGINE_VERSION_OBJECT) s.savedBy = engineVersion(ar)
  else {
    const cl = ar.i32()
    s.savedBy = { major: 4, minor: 0, patch: 0, changelist: cl, branch: '' }
  }
  s.compatibleWith = ue4 >= UE4.PACKAGE_SUMMARY_HAS_COMPATIBLE_ENGINE_VERSION ? engineVersion(ar) : s.savedBy
  s.compressionFlags = ar.u32()
  const chunks = ar.count('compressed chunk', 16)
  if (chunks) throw new UnrealError('compressed', 'a package with compressed chunks (an old cooked format)')
  s.packageSource = ar.u32()
  const extra = ar.count('additional package', 4)
  s.additionalPackagesToCook = []
  for (let i = 0; i < extra; i++) s.additionalPackagesToCook.push(ar.fstring())
  if (legacy > -7) {
    const tex = ar.i32()
    if (tex !== 0) throw new UnrealError('damaged', 'texture allocation info is not empty')
  }
  s.assetRegistryOffset = ar.i32()
  s.bulkDataStartOffset = ar.i64()
  s.worldTileInfoOffset = ue4 >= UE4.WORLD_LEVEL_INFO ? ar.i32() : 0
  s.chunkIds = []
  if (ue4 >= UE4.CHANGED_CHUNKID_TO_BE_AN_ARRAY_OF_CHUNKIDS) {
    const n = ar.count('chunk ID', 4)
    for (let i = 0; i < n; i++) s.chunkIds.push(ar.i32())
  } else if (ue4 >= UE4.ADDED_CHUNKID_TO_ASSETDATA_AND_UPACKAGE) {
    const id = ar.i32()
    if (id >= 0) s.chunkIds.push(id)
  }
  s.preloadDependencyCount = 0
  s.preloadDependencyOffset = 0
  if (ue4 >= UE4.PRELOAD_DEPENDENCIES_IN_COOKED_EXPORTS) {
    s.preloadDependencyCount = ar.i32()
    s.preloadDependencyOffset = ar.i32()
  }
  s.namesReferencedFromExportData = ue5 >= UE5.NAMES_REFERENCED_FROM_EXPORT_DATA ? ar.i32() : s.nameCount
  s.payloadTocOffset = ue5 >= UE5.PAYLOAD_TOC ? ar.i64() : -1n
  s.dataResourceOffset = ue5 >= UE5.DATA_RESOURCES ? ar.i32() : -1
  s.end = ar.pos
  return s
}

/** Reads the whole header: summary, names, imports, exports, thumbnails, asset registry data. */
export function readPackage(b: Uint8Array): UnrealPackage {
  const s = readSummary(b)
  const ue4 = s.fileVersionUE4
  const ue5 = s.fileVersionUE5
  const unversioned = ue4 === 0 && ue5 === 0 && s.fileVersionLicensee === 0
  const cooked = (s.packageFlags & PKG_COOKED) !== 0
  const pkg: UnrealPackage = { summary: s, names: [], imports: [], exports: [], softObjectPaths: [], softPackageRefs: [], thumbnails: [], registry: [], problems: [], unversioned, cooked }
  if (unversioned) return pkg
  if (ue4 < UE4.OLDEST_LOADABLE_PACKAGE) throw new UnrealError('version', `object version ${ue4} is older than UE4 can load`)
  const filterEditorOnly = (s.packageFlags & PKG_FILTER_EDITOR_ONLY) !== 0
  const ar = new Archive(b)
  const attempt = (what: string, fn: () => void) => {
    try {
      fn()
    } catch (e) {
      if (!(e instanceof UnrealError)) throw e
      pkg.problems.push(`${what}: ${e.message}`)
    }
  }
  attempt('names', () => {
    if (!s.nameCount) return
    ar.seek(s.nameOffset, 'name map')
    if (s.nameCount < 0 || s.nameCount > MAX_COUNT || s.nameCount * 5 > b.length - ar.pos) throw new UnrealError('damaged', `implausible name count ${s.nameCount}`)
    for (let i = 0; i < s.nameCount; i++) {
      pkg.names.push(ar.fstring())
      if (ue4 >= UE4.NAME_HASHES_SERIALIZED) ar.u32()
    }
  })
  const fname = (): string => {
    const index = ar.i32()
    const number = ar.i32()
    const base = pkg.names[index]
    if (base == null) throw new UnrealError('damaged', `name index ${index} is outside the name map`)
    return number > 0 ? `${base}_${number - 1}` : base
  }
  attempt('imports', () => {
    if (!s.importCount) return
    ar.seek(s.importOffset, 'import map')
    const size = 28 + (!filterEditorOnly && ue4 >= UE4.NON_OUTER_PACKAGE_IMPORT ? 8 : 0) + (ue5 >= UE5.OPTIONAL_RESOURCES ? 4 : 0)
    if (s.importCount < 0 || s.importCount > MAX_COUNT || s.importCount * size > b.length - ar.pos) throw new UnrealError('damaged', `implausible import count ${s.importCount}`)
    for (let i = 0; i < s.importCount; i++) {
      const e: ImportEntry = { classPackage: fname(), className: fname(), outer: ar.i32(), objectName: fname() }
      if (!filterEditorOnly && ue4 >= UE4.NON_OUTER_PACKAGE_IMPORT) e.packageName = fname()
      if (ue5 >= UE5.OPTIONAL_RESOURCES) e.optional = ar.bool32()
      pkg.imports.push(e)
    }
  })
  attempt('exports', () => {
    if (!s.exportCount) return
    ar.seek(s.exportOffset, 'export map')
    const size = exportEntrySize(ue4, ue5)
    if (s.exportCount < 0 || s.exportCount > MAX_COUNT || s.exportCount * size > b.length - ar.pos) throw new UnrealError('damaged', `implausible export count ${s.exportCount}`)
    for (let i = 0; i < s.exportCount; i++) {
      const e = {} as ExportEntry
      e.classIndex = ar.i32()
      e.superIndex = ar.i32()
      e.templateIndex = ue4 >= UE4.TEMPLATE_INDEX_IN_COOKED_EXPORTS ? ar.i32() : 0
      e.outer = ar.i32()
      e.objectName = fname()
      e.objectFlags = ar.u32()
      if (ue4 < UE4.EXPORTMAP_64BIT_SERIALSIZES) {
        e.serialSize = ar.i32()
        e.serialOffset = ar.i32()
      } else {
        e.serialSize = ar.off64('serial size')
        e.serialOffset = ar.off64('serial offset')
      }
      e.forcedExport = ar.bool32()
      e.notForClient = ar.bool32()
      e.notForServer = ar.bool32()
      if (ue5 < UE5.REMOVE_OBJECT_EXPORT_PACKAGE_GUID) ar.guid()
      if (ue5 >= UE5.TRACK_OBJECT_EXPORT_IS_INHERITED) e.isInherited = ar.bool32()
      ar.u32() // package flags
      if (ue4 >= UE4.LOAD_FOR_EDITOR_GAME) ar.bool32()
      e.isAsset = ue4 >= UE4.COOKED_ASSETS_IN_EDITOR_SUPPORT ? ar.bool32() : false
      if (ue5 >= UE5.OPTIONAL_RESOURCES) ar.bool32()
      if (ue4 >= UE4.PRELOAD_DEPENDENCIES_IN_COOKED_EXPORTS) ar.bytes(20)
      if (ue5 >= UE5.SCRIPT_SERIALIZATION_OFFSET) ar.bytes(16)
      pkg.exports.push(e)
    }
  })
  attempt('soft object paths', () => {
    if (!s.softObjectPathsCount || s.softObjectPathsOffset <= 0) return
    ar.seek(s.softObjectPathsOffset, 'soft object paths')
    if (s.softObjectPathsCount < 0 || s.softObjectPathsCount * 20 > b.length - ar.pos) throw new UnrealError('damaged', `implausible soft object path count ${s.softObjectPathsCount}`)
    for (let i = 0; i < s.softObjectPathsCount; i++) {
      const pkgName = fname()
      const asset = fname()
      const sub = ar.fstring()
      pkg.softObjectPaths.push(`${pkgName}.${asset}${sub ? `:${sub}` : ''}`)
    }
  })
  attempt('soft package references', () => {
    if (!s.softPackageRefsCount || s.softPackageRefsOffset <= 0) return
    ar.seek(s.softPackageRefsOffset, 'soft package references')
    if (s.softPackageRefsCount < 0 || s.softPackageRefsCount * 4 > b.length - ar.pos) throw new UnrealError('damaged', `implausible soft package reference count ${s.softPackageRefsCount}`)
    for (let i = 0; i < s.softPackageRefsCount; i++) pkg.softPackageRefs.push(ue4 >= UE4.ADDED_SOFT_OBJECT_PATH ? fname() : ar.fstring())
  })
  attempt('thumbnails', () => {
    if (s.thumbnailTableOffset <= 0) return
    ar.seek(s.thumbnailTableOffset, 'thumbnail table')
    const n = ar.count('thumbnail', 12)
    const entries: { className: string; objectPath: string; offset: number }[] = []
    for (let i = 0; i < n; i++) entries.push({ className: ar.fstring(), objectPath: ar.fstring(), offset: ar.i32() })
    for (const e of entries.slice(0, 256)) {
      ar.seek(e.offset, 'thumbnail')
      const width = ar.i32()
      let height = ar.i32()
      let jpeg = false
      if (height < 0) {
        jpeg = true
        height = -height
      }
      const size = ar.i32()
      if (size < 0 || size > b.length - ar.pos) throw new UnrealError('damaged', `implausible thumbnail size ${size}`)
      const data = ar.bytes(size)
      let format: Thumbnail['format'] = 'raw'
      if (!size || !width || !height) format = 'empty'
      else if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) format = 'png'
      else if (data[0] === 0xff && data[1] === 0xd8) format = 'jpeg'
      else if (jpeg) format = 'jpeg'
      pkg.thumbnails.push({ className: e.className, objectPath: e.objectPath, width, height, format, data })
    }
  })
  attempt('asset registry data', () => {
    if (s.assetRegistryOffset <= 0 || s.assetRegistryOffset >= b.length) return
    pkg.registry = readRegistry(ar, s.assetRegistryOffset, filterEditorOnly, ue4)
  })
  return pkg
}

/** Bytes of one export map entry for these versions. */
export function exportEntrySize(ue4: number, ue5: number): number {
  let n = 4 + 4 + (ue4 >= UE4.TEMPLATE_INDEX_IN_COOKED_EXPORTS ? 4 : 0) + 4 + 8 + 4
  n += ue4 < UE4.EXPORTMAP_64BIT_SERIALSIZES ? 8 : 16
  n += 12
  if (ue5 < UE5.REMOVE_OBJECT_EXPORT_PACKAGE_GUID) n += 16
  if (ue5 >= UE5.TRACK_OBJECT_EXPORT_IS_INHERITED) n += 4
  n += 4
  if (ue4 >= UE4.LOAD_FOR_EDITOR_GAME) n += 4
  if (ue4 >= UE4.COOKED_ASSETS_IN_EDITOR_SUPPORT) n += 4
  if (ue5 >= UE5.OPTIONAL_RESOURCES) n += 4
  if (ue4 >= UE4.PRELOAD_DEPENDENCIES_IN_COOKED_EXPORTS) n += 20
  if (ue5 >= UE5.SCRIPT_SERIALIZATION_OFFSET) n += 16
  return n
}

/** Asset registry data written into the package: (editor packages: an int64 offset of the dependency
 *  data), the object count, then per object its path, class and tag/value pairs. Both forms are tried. */
function readRegistry(ar: Archive, offset: number, filterEditorOnly: boolean, ue4: number): RegistryObject[] {
  const tryRead = (withDeps: boolean): RegistryObject[] | null => {
    try {
      ar.seek(offset, 'asset registry')
      if (withDeps) {
        const dep = ar.i64()
        if (dep < 0n || dep > BigInt(ar.size)) return null
      }
      const n = ar.count('asset registry object', 12)
      if (n > 10000) return null
      const out: RegistryObject[] = []
      for (let i = 0; i < n; i++) {
        const path = ar.fstring()
        const className = ar.fstring()
        const tags = ar.count('asset registry tag', 8)
        const pairs: [string, string][] = []
        for (let j = 0; j < tags; j++) pairs.push([ar.fstring(), ar.fstring()])
        out.push({ path, className, tags: pairs })
      }
      return out
    } catch (e) {
      if (e instanceof UnrealError) return null
      throw e
    }
  }
  const first = !filterEditorOnly && ue4 >= UE4.NON_OUTER_PACKAGE_IMPORT
  return tryRead(first) ?? tryRead(!first) ?? []
}

/** Name of the object an FPackageIndex points to (0 = none, < 0 import, > 0 export). */
export function indexName(pkg: UnrealPackage, i: number): string {
  if (i === 0) return ''
  if (i < 0) return pkg.imports[-i - 1]?.objectName ?? `import ${-i}?`
  return pkg.exports[i - 1]?.objectName ?? `export ${i}?`
}

/** Class of an export: its class import's name, or `Class` for UClass objects (index 0). */
export function exportClass(pkg: UnrealPackage, e: ExportEntry): string {
  return e.classIndex === 0 ? 'Class' : indexName(pkg, e.classIndex)
}

/** Full path of an object (`Outer.Name`) through its outers, guarded against cycles. */
export function objectPath(pkg: UnrealPackage, i: number): string {
  const parts: string[] = []
  const seen = new Set<number>()
  let cur = i
  while (cur !== 0 && !seen.has(cur) && parts.length < 64) {
    seen.add(cur)
    parts.unshift(indexName(pkg, cur))
    cur = cur < 0 ? (pkg.imports[-cur - 1]?.outer ?? 0) : (pkg.exports[cur - 1]?.outer ?? 0)
  }
  return parts.join('.')
}

export function flagNames(flags: number): string[] {
  return PACKAGE_FLAGS.filter(([bit]) => (flags & bit) >>> 0 === bit).map(([, name]) => name)
}

export function formatEngine(v: EngineVersion | null): string {
  if (!v) return ''
  if (!v.major && !v.minor && !v.patch) return v.changelist ? `changelist ${v.changelist}` : ''
  return `${v.major}.${v.minor}.${v.patch}${v.changelist ? `-${v.changelist}` : ''}${v.branch ? ` (${v.branch})` : ''}`
}
