/** Binary Unity files: SerializedFile (assets saved with Asset Serialization = Force Binary, and the
 *  files inside built players) and the AssetBundle container header (UnityFS / UnityWeb / UnityRaw).
 *
 *  SerializedFile layout (public knowledge, as read by open-source tools such as AssetStudio, MIT):
 *  a big-endian header (metadata size, file size, format version, data offset; from version 9 an
 *  endianness byte; from version 22 64-bit sizes), then the metadata in the file's endianness: the Unity
 *  version string, the target platform, whether type trees are stored, the types (class IDs), the
 *  object table (path ID, data offset, size, type), script types, external references (other files by
 *  GUID) and user information. Object data itself is not decoded; names are read for classes whose
 *  data starts with m_Name. Every count and offset is checked against the file size. */
import { className } from './classes.ts'

export class SerializedError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

export interface SerializedType {
  classId: number
  stripped: boolean
  scriptIndex: number
  /** The type tree's root type name, when stored in the file's own string buffer. */
  typeName?: string
  nodes: number
}

export interface SerializedObject {
  pathId: bigint
  offset: number
  size: number
  classId: number
  name?: string
}

export interface SerializedExternal {
  guid: string
  type: number
  path: string
}

export interface SerializedInfo {
  version: number
  metadataSize: number
  fileSize: number
  dataOffset: number
  bigEndian: boolean
  unityVersion: string
  platform: number
  typeTree: boolean
  types: SerializedType[]
  objects: SerializedObject[]
  externals: SerializedExternal[]
  scriptTypes: number
  userInformation: string
  /** Where reading stopped early, and why (the parts before it are shown). */
  partial?: string
}

export interface BundleInfo {
  signature: string
  formatVersion: number
  playerVersion: string
  engineVersion: string
  size?: bigint
  compressedBlocksInfoSize?: number
  uncompressedBlocksInfoSize?: number
  flags?: number
  compression?: string
}

const MAX_COUNT = 5_000_000

class Reader {
  pos = 0
  le = false
  private readonly dv: DataView
  constructor(readonly b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  need(n: number): void {
    if (n < 0 || this.pos + n > this.b.length) throw new SerializedError('truncated', `the file ends early (at byte ${this.pos}, ${n} more needed)`)
  }
  u8(): number {
    this.need(1)
    return this.b[this.pos++]
  }
  bool(): boolean {
    return this.u8() !== 0
  }
  i16(): number {
    this.need(2)
    const v = this.dv.getInt16(this.pos, this.le)
    this.pos += 2
    return v
  }
  u16(): number {
    this.need(2)
    const v = this.dv.getUint16(this.pos, this.le)
    this.pos += 2
    return v
  }
  i32(): number {
    this.need(4)
    const v = this.dv.getInt32(this.pos, this.le)
    this.pos += 4
    return v
  }
  u32(): number {
    this.need(4)
    const v = this.dv.getUint32(this.pos, this.le)
    this.pos += 4
    return v
  }
  i64(): bigint {
    this.need(8)
    const v = this.dv.getBigInt64(this.pos, this.le)
    this.pos += 8
    return v
  }
  bytes(n: number): Uint8Array {
    this.need(n)
    const v = this.b.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  cstr(max = 4096): string {
    const start = this.pos
    const end = Math.min(this.b.length, start + max)
    let i = start
    while (i < end && this.b[i] !== 0) i++
    if (i >= end) throw new SerializedError('truncated', `an unterminated string at byte ${start}`)
    this.pos = i + 1
    return new TextDecoder().decode(this.b.subarray(start, i))
  }
  align(n = 4): void {
    this.pos = Math.ceil(this.pos / n) * n
  }
  count(what: string, minBytes: number): number {
    const n = this.i32()
    if (n < 0 || n > MAX_COUNT || n * minBytes > this.b.length - this.pos) throw new SerializedError('damaged', `implausible ${what} count ${n}`)
    return n
  }
}

/** True for AssetBundle containers. */
export function bundleSignature(b: Uint8Array): string | null {
  const head = new TextDecoder('latin1').decode(b.subarray(0, 16))
  for (const s of ['UnityFS', 'UnityWeb', 'UnityRaw', 'UnityArchive']) if (head.startsWith(s + '\0')) return s
  return null
}

export function readBundleHeader(b: Uint8Array): BundleInfo {
  const r = new Reader(b)
  const signature = r.cstr(32)
  const formatVersion = r.u32()
  const playerVersion = r.cstr(64)
  const engineVersion = r.cstr(64)
  const info: BundleInfo = { signature, formatVersion, playerVersion, engineVersion }
  if (signature === 'UnityFS') {
    try {
      info.size = r.i64()
      info.compressedBlocksInfoSize = r.u32()
      info.uncompressedBlocksInfoSize = r.u32()
      info.flags = r.u32()
      info.compression = ['none', 'LZMA', 'LZ4', 'LZ4HC', 'LZHAM'][info.flags & 0x3f] ?? `type ${info.flags & 0x3f}`
    } catch {
      // header cut short: keep the strings
    }
  }
  return info
}

/** Quick check that the first bytes look like a SerializedFile header. */
export function looksSerialized(b: Uint8Array): boolean {
  if (b.length < 20) return false
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const version = dv.getUint32(8, false)
  if (version < 5 || version > 50) return false
  if (version >= 22) {
    if (b.length < 48) return false
    const fileSize = dv.getBigInt64(24, false)
    const dataOffset = dv.getBigInt64(32, false)
    return fileSize > 0n && dataOffset > 0n && dataOffset <= fileSize && b[16] <= 1
  }
  const fileSize = dv.getUint32(4, false)
  const dataOffset = dv.getUint32(12, false)
  return fileSize >= 20 && dataOffset <= fileSize && (version < 9 || b[16] <= 1)
}

export function readSerialized(b: Uint8Array): SerializedInfo {
  const r = new Reader(b)
  r.le = false
  if (b.length < 20) throw new SerializedError('format', 'too short for a SerializedFile header')
  let metadataSize = r.u32()
  let fileSize = r.u32()
  const version = r.u32()
  let dataOffset = r.u32()
  if (version < 5 || version > 50) throw new SerializedError('format', `unknown SerializedFile format version ${version}`)
  let bigEndian = true
  if (version >= 9) {
    bigEndian = r.u8() !== 0
    r.bytes(3)
  } else {
    // old layout: metadata at the end, its first byte the endianness
    const at = fileSize - metadataSize
    if (at < 0 || at >= b.length) throw new SerializedError('damaged', 'the metadata position is outside the file')
    r.pos = at
    bigEndian = r.u8() !== 0
  }
  if (version >= 22) {
    metadataSize = r.u32()
    const fs = r.i64()
    const dofs = r.i64()
    r.i64()
    if (fs > BigInt(Number.MAX_SAFE_INTEGER) || dofs > fs || dofs < 0n) throw new SerializedError('damaged', 'implausible file size or data offset')
    fileSize = Number(fs)
    dataOffset = Number(dofs)
  }
  if (dataOffset > fileSize) throw new SerializedError('damaged', `data offset ${dataOffset} is past the file size ${fileSize}`)
  r.le = !bigEndian
  const info: SerializedInfo = {
    version,
    metadataSize,
    fileSize,
    dataOffset,
    bigEndian,
    unityVersion: '',
    platform: -1,
    typeTree: false,
    types: [],
    objects: [],
    externals: [],
    scriptTypes: 0,
    userInformation: ''
  }
  try {
    if (version >= 7) info.unityVersion = r.cstr(64)
    if (version >= 8) info.platform = r.i32()
    if (version >= 13) info.typeTree = r.bool()
    const typeCount = r.count('type', 4)
    for (let i = 0; i < typeCount; i++) info.types.push(readType(r, version, info.typeTree, false))
    let bigIds = 0
    if (version >= 7 && version < 14) bigIds = r.i32()
    const objectCount = r.count('object', 12)
    for (let i = 0; i < objectCount; i++) {
      let pathId: bigint
      if (bigIds) pathId = r.i64()
      else if (version < 14) pathId = BigInt(r.i32())
      else {
        r.align(4)
        pathId = r.i64()
      }
      let start = version >= 22 ? Number(r.i64()) : r.u32()
      start += dataOffset
      const size = r.u32()
      const typeId = r.i32()
      let classId: number
      if (version < 16) classId = r.u16()
      else classId = info.types[typeId]?.classId ?? typeId
      if (version < 11) r.u16()
      if (version >= 11 && version < 17) r.i16()
      if (version === 15 || version === 16) r.u8()
      info.objects.push({ pathId, offset: start, size, classId })
    }
    if (version >= 11) {
      const n = r.count('script type', 8)
      info.scriptTypes = n
      for (let i = 0; i < n; i++) {
        r.i32()
        if (version < 14) r.i32()
        else {
          r.align(4)
          r.i64()
        }
      }
    }
    const ext = r.count('external', 5)
    for (let i = 0; i < ext; i++) {
      if (version >= 6) r.cstr()
      let guid = ''
      let type = 0
      if (version >= 5) {
        guid = unityGuid(r.bytes(16))
        type = r.i32()
      }
      info.externals.push({ guid, type, path: r.cstr() })
    }
    if (version >= 20) {
      const n = r.count('reference type', 4)
      for (let i = 0; i < n; i++) readType(r, version, info.typeTree, true)
    }
    if (version >= 5) info.userInformation = r.cstr(65536)
  } catch (e) {
    if (!(e instanceof SerializedError)) throw e
    info.partial = e.message
  }
  for (const o of info.objects) o.name = objectName(b, o, info)
  return info
}

function readType(r: Reader, version: number, typeTree: boolean, isRef: boolean): SerializedType {
  const t: SerializedType = { classId: r.i32(), stripped: false, scriptIndex: -1, nodes: 0 }
  if (version >= 16) t.stripped = r.bool()
  if (version >= 17) t.scriptIndex = r.i16()
  if (version >= 13) {
    if ((isRef && t.scriptIndex >= 0) || (version < 16 && t.classId < 0) || (version >= 16 && t.classId === 114)) r.bytes(16)
    r.bytes(16)
  }
  if (typeTree) {
    if (version >= 12 || version === 10) {
      const nodes = r.i32()
      const strSize = r.i32()
      const nodeSize = version >= 19 ? 32 : 24
      if (nodes < 0 || strSize < 0 || nodes > 1_000_000 || nodes * nodeSize + strSize > r.b.length - r.pos) throw new SerializedError('damaged', `implausible type tree (${nodes} nodes)`)
      const nodeStart = r.pos
      r.bytes(nodes * nodeSize)
      const strings = r.bytes(strSize)
      t.nodes = nodes
      if (nodes > 0) {
        const dv = new DataView(r.b.buffer, r.b.byteOffset + nodeStart, 8)
        const typeOffset = dv.getUint32(4, r.le)
        if (!(typeOffset & 0x80000000) && typeOffset < strings.length) {
          let e = typeOffset
          while (e < strings.length && strings[e] !== 0) e++
          t.typeName = new TextDecoder().decode(strings.subarray(typeOffset, e))
        }
      }
    } else throw new SerializedError('old-typetree', 'type trees in this old format are not read')
    if (version >= 21) {
      if (isRef) {
        r.cstr()
        r.cstr()
        r.cstr()
      } else {
        const n = r.count('type dependency', 4)
        r.bytes(n * 4)
      }
    }
  }
  return t
}

/** Classes whose serialized data starts with `m_Name` (an aligned string). */
const NAMED = new Set([21, 28, 43, 48, 49, 74, 83, 84, 89, 90, 91, 115, 117, 128, 134, 156, 187, 213, 221, 240, 319, 329])

function objectName(b: Uint8Array, o: SerializedObject, info: SerializedInfo): string | undefined {
  if (!NAMED.has(o.classId) || o.size < 4 || o.offset + 4 > b.length) return undefined
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const n = dv.getInt32(o.offset, !info.bigEndian)
  if (n <= 0 || n > 512 || n + 4 > o.size || o.offset + 4 + n > b.length) return undefined
  const s = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(o.offset + 4, o.offset + 4 + n))
  return /^[\P{C}]+$/u.test(s) ? s : undefined
}

/** Unity writes GUIDs as 16 bytes whose nibbles, swapped per byte, give the 32 hex digits of .meta files. */
export function unityGuid(b: Uint8Array): string {
  let s = ''
  for (const x of b) s += (x & 0x0f).toString(16) + (x >> 4).toString(16)
  return s
}

export function typeLabel(t: SerializedType): string {
  return t.typeName || className(t.classId)
}
