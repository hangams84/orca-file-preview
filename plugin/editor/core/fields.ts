/** One suffix, several fields: `.sdf` is a Gazebo SDFormat robot/world (XML) and also a chemistry MDL SD
 *  file. The viewer opens the field the content suggests and offers the others in a toolbar menu ("Field");
 *  the person's choice is remembered for that file (by content) in this frame's localStorage. */
import type { Renderer } from './types.ts'
import { binField, mdlField, protoField, xmlField } from '../renderers/sim/sniff.ts'

export interface FieldOption {
  id: string
  ko: string
  en: string
  load: () => Promise<{ render: Renderer }>
}

export interface FieldSet {
  options: FieldOption[]
  /** The field the content suggests (an option id). */
  detect(bytes: Uint8Array): string
}

/** Chemistry MDL molfile / SD file: a V2000/V3000 counts line, `M  END`, or `$$$$` record separators. */
export function looksMdl(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 65536))
  if (/^\s*</.test(head)) return false
  return /^M {2}END\s*$/m.test(head) || /^\$\$\$\$\s*$/m.test(head) || /^.{30,39}V[23]000\s*$/m.test(head)
}

const robot = (): Promise<{ render: Renderer }> => import('../renderers/sdf.ts')
const chem = (): Promise<{ render: Renderer }> => import('../renderers/chem.ts')
// Simulation and dynamics (renderers/sim): .xml, .proto, .mdl and the panel-only .bin
const mjcf = (): Promise<{ render: Renderer }> => import('../renderers/mjcf.ts')
const urdf = (): Promise<{ render: Renderer }> => import('../renderers/urdf.ts')
const xmltree = (): Promise<{ render: Renderer }> => import('../renderers/xmltree.ts')
const webots = (): Promise<{ render: Renderer }> => import('../renderers/webots.ts')
const protobuf = (): Promise<{ render: Renderer }> => import('../renderers/protobuf.ts')
const simulink = (): Promise<{ render: Renderer }> => import('../renderers/simulink.ts')
const simbin = (): Promise<{ render: Renderer }> => import('../renderers/simbin.ts')
const aimodel = (): Promise<{ render: Renderer }> => import('../renderers/aimodel.ts')

export const FIELDS: Record<string, FieldSet> = {
  sdf: {
    options: [
      { id: 'robot', ko: '로봇 · Gazebo SDFormat', en: 'Robotics · Gazebo SDFormat', load: robot },
      { id: 'chem', ko: '화학 · MDL SD 파일', en: 'Chemistry · MDL SD file', load: chem }
    ],
    detect: (b) => (looksMdl(b) ? 'chem' : 'robot')
  },
  xml: {
    options: [
      { id: 'mjcf', ko: '시뮬레이션 · MuJoCo MJCF', en: 'Simulation · MuJoCo MJCF', load: mjcf },
      { id: 'urdf', ko: '로봇 · URDF', en: 'Robotics · URDF', load: urdf },
      { id: 'sdf', ko: '로봇 · Gazebo SDFormat', en: 'Robotics · Gazebo SDFormat', load: robot },
      { id: 'xml', ko: '일반 · XML 트리', en: 'General · XML tree', load: xmltree }
    ],
    detect: xmlField
  },
  proto: {
    options: [
      { id: 'webots', ko: '시뮬레이션 · Webots PROTO', en: 'Simulation · Webots PROTO', load: webots },
      { id: 'protobuf', ko: '소프트웨어 · Protocol Buffers 스키마', en: 'Software · Protocol Buffers schema', load: protobuf }
    ],
    detect: protoField
  },
  mdl: {
    options: [
      { id: 'simulink', ko: '동역학 · Simulink 모델', en: 'Dynamics · Simulink model', load: simulink },
      { id: 'other', ko: '기타 · 게임 엔진 모델 등 (파일 정보)', en: 'Other · game-engine model etc. (file facts)', load: simbin }
    ],
    detect: mdlField
  },
  bin: {
    options: [
      { id: 'ai', ko: 'AI · 모델 가중치', en: 'AI · model weights', load: aimodel },
      { id: 'adams', ko: '동역학 · Adams View 바이너리', en: 'Dynamics · Adams View binary', load: simbin }
    ],
    detect: binField
  }
}

/** A short content key: length + FNV-1a of the first and last 64 KB. */
function contentKey(fileType: string, bytes: Uint8Array): string {
  let h = 2166136261
  const mix = (from: number, to: number): void => {
    for (let i = from; i < to; i++) h = Math.imul(h ^ bytes[i], 16777619)
  }
  mix(0, Math.min(bytes.length, 65536))
  mix(Math.max(65536, bytes.length - 65536), bytes.length)
  return `fp.field.${fileType}.${bytes.length}.${(h >>> 0).toString(36)}`
}

const memory = new Map<string, string>()

export function chosenField(fileType: string, bytes: Uint8Array): string | undefined {
  const key = contentKey(fileType, bytes)
  let v = memory.get(key)
  if (v === undefined) {
    try {
      v = localStorage.getItem(key) ?? undefined
    } catch {
      // no storage in this frame
    }
  }
  return v && FIELDS[fileType]?.options.some((o) => o.id === v) ? v : undefined
}

export function rememberField(fileType: string, bytes: Uint8Array, id: string): void {
  const key = contentKey(fileType, bytes)
  memory.set(key, id)
  try {
    localStorage.setItem(key, id)
  } catch {
    // no storage: kept for this session
  }
}
