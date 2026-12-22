/** Content tests for the simulation and dynamics formats. Text documents reach the viewer without their
 *  suffix (Orca), so `simTextType` names the type from the first bytes; the field menu (core/fields.ts)
 *  uses the other tests to tell apart suffixes that several fields share (.xml .proto .mdl .bin).
 *  Small and dependency-free: app.ts imports it on every text document. */

/** The root element name of an XML document (after the declaration, comments and a doctype), or null. */
export function xmlRoot(start: string): string | null {
  return /^(?:<\?xml[\s\S]*?\?>\s*)?(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\?[\s\S]*?\?>)\s*)*<([A-Za-z_][\w:.-]*)/.exec(start)?.[1] ?? null
}

/** Roots the robot preview reads itself (URDF, xacro, SDFormat). */
const ROBOT_ROOTS = new Set(['robot', 'sdf', 'gazebo', 'world', 'model'])

export const isWebots = (start: string): boolean => /^#VRML_SIM\b/.test(start) || /^#VRML V2\.0 utf8\b/.test(start)

/** A Webots PROTO definition (a .proto file) rather than a world. */
export const isWebotsProto = (head: string): boolean => /^\s*PROTO\s+[A-Za-z_][\w-]*\s*\[/m.test(head)

/** A Protocol Buffers schema: syntax/edition, package or import lines, and messages, enums or services. */
export function isProtobuf(head: string): boolean {
  const body = head.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
  if (/^\s*(syntax|edition)\s*=\s*["'][\w.]+["']\s*;/m.test(body)) return true
  return /^\s*(message|enum|service)\s+[A-Za-z_]\w*\s*\{/m.test(body) && /^\s*(package\s+[\w.]+\s*;|import\s+(public\s+|weak\s+)?["'][^"']+["']\s*;|option\s+[\w.()]+\s*=|message\s+\w+\s*\{\s*$)/m.test(body)
}

/** Simulink text model (.mdl): `Model {` or `Library {` after optional `#` comments. */
export const isSimulinkMdl = (start: string): boolean => /^(?:#[^\n]*\n\s*)*(Model|Library)\s*\{/.test(start)

/** Adams/Solver dataset (.adm): statement lines such as `PART/1, …`, `MARKER/2, …`, `UNITS/ …`. */
export function isAdamsAdm(head: string): boolean {
  const n = head.match(/^\s*(PART|MARKER|JOINT|UNITS|ACCGRAV|GRAPHICS|MOTION|SFORCE|VFORCE|GFORCE|BUSHING|SPRINGDAMPER|REQUEST|OUTPUT|JPRIM|VARIABLE|SPLINE|RESULTS)\s*\/\s*\d*\s*(,|$)/gim)
  return (n?.length ?? 0) >= 2 && /^\s*(PART|MARKER)\s*\/\s*\d+/im.test(head)
}

/** The type of a text document in the robot family that is one of the simulation formats, else null. */
export function simTextType(start: string, head: string): string | null {
  if (isWebots(start)) return isWebotsProto(head) ? 'proto' : 'wbt'
  if (isSimulinkMdl(start) || /^__MWOPC_PACKAGE_BEGIN__/m.test(start.slice(0, 4096))) return 'mdl'
  if (start.startsWith('<')) {
    return xmlRoot(start) === 'mujoco' ? 'mjcf' : null
  }
  if (isProtobuf(head)) return 'proto'
  if (isAdamsAdm(head)) return 'adm'
  return null
}

/** Other XML than the robot formats (URDF, xacro, SDFormat): the generic XML view, whose field menu offers
 *  the robot readers. Asked last, after the other readers of the family had their say. */
export function genericXmlType(start: string, head: string): string | null {
  const root = start.startsWith('<') ? xmlRoot(start) : null
  return root && !ROBOT_ROOTS.has(root) && !/xmlns:xacro\s*=|<xacro:/.test(head) ? 'xml' : null
}

const text = (b: Uint8Array, n = 65536): string => new TextDecoder().decode(b.subarray(0, n)).replace(/^\uFEFF/, '')

/** UTF-16 XML (a NUL byte makes Orca hand it over as bytes): decoded for the root test. */
function xmlText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2, 65536))
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2, 65536))
  return text(b)
}

/** Field of an .xml file: MuJoCo, URDF, SDFormat or plain XML. */
export function xmlField(b: Uint8Array): string {
  const s = xmlText(b).trimStart()
  const root = xmlRoot(s)
  if (root === 'mujoco') return 'mjcf'
  if (root === 'robot') return 'urdf'
  if (root === 'sdf' || root === 'gazebo' || root === 'world') return 'sdf'
  return 'xml'
}

/** Field of a .proto file: a Webots PROTO or a Protocol Buffers schema. */
export function protoField(b: Uint8Array): string {
  const s = text(b).trimStart()
  return isWebots(s) || (isWebotsProto(s) && !isProtobuf(s)) ? 'webots' : 'protobuf'
}

/** Field of a .bin file (the File Preview panel only): AI model weights unless the content names Adams.
 *  The Adams View binary database has no published layout or signature, so only its strings can tell it:
 *  the product and vendor names an Adams database carries ("Adams View", "MSC.ADAMS", "MSC Software"). */
export function binField(b: Uint8Array): string {
  const at = (sig: number[], o = 0) => sig.every((v, i) => b[o + i] === v)
  // AI containers first: zip (PyTorch), pickle, GGUF, safetensors (u64 length + '{'), HDF5, NumPy
  if (at([0x50, 0x4b]) || at([0x80]) || at([0x47, 0x47, 0x55, 0x46]) || (b.length > 9 && b[8] === 0x7b && b[6] === 0 && b[7] === 0) || at([0x89, 0x48, 0x44, 0x46]) || at([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59])) return 'ai'
  const s = new TextDecoder('latin1').decode(b.subarray(0, 65536))
  return /\b(Adams[ /]?View|MSC[. ]?ADAMS|ADAMS\/View|MSC Software|Adams (Car|Solver|Machinery))\b/i.test(s) ? 'adams' : 'ai'
}

/** Binary game-engine models that also use .mdl: Quake (IDPO), Half-Life/Source (IDST, IDSQ sequence groups). */
export function mdlEngineMagic(b: Uint8Array): string | null {
  const m = String.fromCharCode(...b.subarray(0, 4))
  return m === 'IDST' || m === 'IDSQ' || m === 'IDPO' || m === 'RAPO' ? m : null
}

/** Field of an .mdl file: a Simulink model (text or a zip saved with .mdl), or another program's model. */
export function mdlField(b: Uint8Array): string {
  if (mdlEngineMagic(b)) return 'other'
  const s = text(b, 8192).trimStart()
  if (isSimulinkMdl(s) || /__MWOPC_PACKAGE_BEGIN__/.test(text(b, 1 << 20))) return 'simulink'
  if (b[0] === 0x50 && b[1] === 0x4b) return 'simulink'
  // Any other text with `Model {`-like blocks is still most likely Simulink; binary data is not.
  let ctl = 0
  const n = Math.min(b.length, 4096)
  for (let i = 0; i < n; i++) if (b[i] < 9 || (b[i] > 13 && b[i] < 32)) ctl++
  return ctl > n * 0.02 ? 'other' : 'simulink'
}
