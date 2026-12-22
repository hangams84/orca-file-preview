/** One suffix, several fields: `.sdf` is a Gazebo SDFormat robot/world (XML) and also a chemistry MDL SD
 *  file. The viewer opens the field the content suggests and offers the others in a toolbar menu ("Field");
 *  the person's choice is remembered for that file (by content) in this frame's localStorage. */
import type { Renderer } from './types.ts'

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

export const FIELDS: Record<string, FieldSet> = {
  sdf: {
    options: [
      { id: 'robot', ko: '로봇 · Gazebo SDFormat', en: 'Robotics · Gazebo SDFormat', load: robot },
      { id: 'chem', ko: '화학 · MDL SD 파일', en: 'Chemistry · MDL SD file', load: chem }
    ],
    detect: (b) => (looksMdl(b) ? 'chem' : 'robot')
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
