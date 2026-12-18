/** The derivation planner: for one file, which engines can show it, in which order, and which one
 *  runs by default. Pure: the caller passes the detected tools and what it sniffed. */
import { ENGINES, TEXT_EXTS, type EngineDef, type EngineId, type ToolSet } from './engines.ts'

export interface PlanInput {
  name: string
  size: number
  tools: ToolSet
  /** From sniffing the first bytes; undefined when not sniffed (then the extension decides). */
  binary?: boolean
  /** Free memory in bytes, for engines that load the whole file. */
  freeMem?: number
  /** Engine the person picked; honoured when it applies to the file. */
  prefer?: EngineId
  /** The file is part of a ROS bag folder (metadata.yaml or numbered splits): offer the folder. */
  bagFolder?: boolean
}

export interface EngineChoice {
  id: EngineId
  available: boolean
  /** Why it is not available (missing tool, not enough memory). */
  reason?: string
}

export interface Plan {
  ext: string
  choices: EngineChoice[]
  /** The engine that runs: the preferred one when available, else the first available. */
  engine: EngineId
}

/** Engines that load the whole file into memory, with their memory need as a multiple of its size. */
const MEMORY_FACTOR: Partial<Record<EngineId, number>> = { occt: 12, 'pdf-split': 4 }

/** Formats with an engine that are text underneath: their fallback is the Large Text viewer. */
const TEXT_FORMATS = new Set(['step', 'stp', 'iges', 'igs', 'obj', 'dae', 'gltf', 'x3d', 'kicad_pcb', 'kicad_sch'])

/** Built-in first, except where the external engine is the better one and the built-in is its fallback. */
const ORDER: Partial<Record<string, EngineId[]>> = {
  step: ['freecad', 'occt'],
  stp: ['freecad', 'occt'],
  iges: ['freecad', 'occt'],
  igs: ['freecad', 'occt'],
  brep: ['freecad', 'occt'],
  brp: ['freecad', 'occt'],
  // PNG/BMP stream through the built-in engine; the other images need ffmpeg's decoders.
  png: ['image', 'ffmpeg-image'],
  bmp: ['image', 'ffmpeg-image']
}

function extOfName(name: string): string {
  const m = /\.([^./\\]+)$/.exec(name)
  return m ? m[1].toLowerCase() : ''
}

export function plan(input: PlanInput): Plan {
  const ext = extOfName(input.name)
  const matching = ENGINES.filter((e) => e.exts.includes(ext) && (!e.match || e.match(input.name)) && (e.id !== 'rosbag-folder' || input.bagFolder))
  // a bag folder (metadata.yaml or numbered splits) opens as a whole by default
  const order = input.bagFolder && matching.some((e) => e.id === 'rosbag-folder') ? (['rosbag-folder', 'rosbag'] as EngineId[]) : ORDER[ext]
  const sorted = order
    ? [...order.map((id) => matching.find((e) => e.id === id)).filter((e): e is EngineDef => !!e), ...matching.filter((e) => !order.includes(e.id))]
    : [...matching.filter((e) => !e.tool), ...matching.filter((e) => e.tool)]
  const choices: EngineChoice[] = sorted.map((e) => {
    if (e.tool && !input.tools[e.tool]) return { id: e.id, available: false, reason: `needs ${e.tool}` }
    const f = MEMORY_FACTOR[e.id]
    if (f && input.freeMem !== undefined && input.size * f > input.freeMem) return { id: e.id, available: false, reason: 'not enough free memory' }
    return { id: e.id, available: true }
  })
  // The text or hex viewer is always last, so every file opens somehow: text first for text
  // formats (also STEP, OBJ, KiCad...) and files that sniff as text, hex first for binary data.
  const textual = input.binary === false || (input.binary === undefined && (TEXT_EXTS.has(ext) || TEXT_FORMATS.has(ext) || !matching.length))
  const viewer: EngineChoice[] = textual ? [{ id: 'text', available: true }, { id: 'hex', available: true }] : [{ id: 'hex', available: true }, { id: 'text', available: true }]
  const all = [...choices, ...viewer]
  const preferred = input.prefer && all.find((c) => c.id === input.prefer && c.available)
  const engine = (preferred || all.find((c) => c.available) || viewer[0]).id
  return { ext, choices: all, engine }
}
