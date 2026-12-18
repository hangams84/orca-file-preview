/** One derivation: reads the chosen file (or runs an engine on it) and writes a derivative under
 *  Orca's limit into the workspace cache. Answers the cache entry and the path to open. */
import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { blenderToGlb, ffmpegAudio, ffmpegImage, ffmpegVideo, freecadToStl, kicadToPdf, libreofficeToPdf, type ExtCtx } from './external.ts'
import { writeSkeleton } from './ai.ts'
import { cacheKey, type CacheEntry, type PreviewCache, type SourceStamp } from './cache.ts'
import { engineById, type EngineId, type ToolSet } from './engines.ts'
import { downscaleImageFile } from './image.ts'
import { decimate, meshSource, stlSource, trianglesFor, writeGlb, type TriangleSource } from './mesh.ts'
import { occtSource } from './occt.ts'
import { slimOffice } from './office.ts'
import { pdfRange } from './pdf.ts'
import { resolveRosInput, stampOf, unzstdToCache } from './ros/inputs.ts'
import { deriveRosBag, factsOf, openBag, type RosFacts, type RosOptions } from './ros/rosbag.ts'
import { extOf, MB, safeName, stemOf, UserError, type Progress } from './util.ts'

/** Orca's first-read limit for editors (MAX_BINARY_BYTES); a derivative must stay under it. */
export const ORCA_LIMIT = 50 * MB

export interface DeriveSettings {
  budget: number
  maxTriangles: number
  timeoutMs: number
}

export interface DeriveOptions {
  /** PDF engines: first page of the range (0-based). */
  from?: number
  /** ROS bag engines: overview or time window, and the topics to keep. */
  ros?: RosOptions
}

const isRos = (engine: EngineId): boolean => engine === 'rosbag' || engine === 'rosbag-folder'

/** The bag files of a ROS engine, whole-file zstd ones decompressed into the cache first. */
async function rosFiles(path: string, engine: EngineId, cache: PreviewCache, progress: Progress, signal?: AbortSignal): Promise<{ files: string[]; label: string }> {
  const inp = resolveRosInput(path, engine === 'rosbag-folder')
  const files: string[] = []
  for (let i = 0; i < inp.files.length; i++) {
    const f = inp.files[i]
    files.push(/\.zstd$/i.test(f) ? await unzstdToCache(f, cache, (x, m) => progress((i + x) / inp.files.length, m), signal) : f)
  }
  return { files, label: inp.label }
}

/** Source facts of a ROS bag (or bag folder) for the panel: duration, topics with type, count, rate, bytes. */
export async function inspectRos(input: string, engine: EngineId, cache: PreviewCache, progress: Progress, signal?: AbortSignal): Promise<RosFacts> {
  const r = await rosFiles(resolve(input), engine, cache, (f, m) => progress(0.5 * f, m), signal)
  const bag = await openBag(r.files, (f, m) => progress(0.5 + 0.5 * f, m), signal)
  try {
    return factsOf(bag)
  } finally {
    await bag.close()
  }
}

export interface DeriveCtx {
  cache: PreviewCache
  tools: ToolSet
  settings: DeriveSettings
  signal?: AbortSignal
  progress: Progress
  /** Registers a file for the Large Text viewer and answers its token. */
  pointer: (src: SourceStamp, mode: 'text' | 'hex') => Promise<string>
}

export interface DeriveResult {
  entry: CacheEntry
  /** Workspace-relative path of the file to open. */
  open: string
  cached: boolean
}

/** Engines that write their result as File Preview opens it best when it shows video and audio. */
const VIDEO_OPENS: 'mp4' | 'sheet' = 'mp4'

export async function derive(input: string, engine: EngineId, opts: DeriveOptions, ctx: DeriveCtx): Promise<DeriveResult> {
  // engines run in the cache folder, so a relative path would point elsewhere
  const path = resolve(input)
  const st = statSync(path)
  if (!st.isFile()) throw new UserError('Not a file.')
  const src: SourceStamp = { path, size: st.size, mtimeMs: st.mtimeMs }
  const ext = extOf(path)
  const def = engineById(engine)
  if (!def) throw new UserError(`Unknown engine ${engine}.`)
  if (def.tool && !ctx.tools[def.tool]) throw new UserError(`${def.en} needs ${def.tool}, which was not found on this computer.`)
  const { budget } = ctx.settings
  // ROS: every bag file of a folder counts, and the mode, window and topics
  const rosInput = isRos(engine) ? resolveRosInput(path, engine === 'rosbag-folder') : null
  const ros = rosInput ? { ...normalizeRos(opts.ros), files: rosInput.files.map((f) => { const s = stampOf(f); return [s.path, s.size, Math.round(s.mtimeMs)] }) } : undefined
  const variant = JSON.stringify({ b: budget, t: ctx.settings.maxTriangles, f: opts.from ?? 0, ros })
  const key = cacheKey(src, engine, variant)
  // text and hex pointers are tiny and carry a fresh token each time
  const hit = engine === 'text' || engine === 'hex' ? null : ctx.cache.lookup(key)
  if (hit) return { entry: hit, open: ctx.cache.relPath(join(ctx.cache.dirFor(key), hit.primary)), cached: true }

  // whole-file zstd bags are decompressed (and committed to the cache) before this derivative's
  // folder exists: a commit sweeps folders the cache index does not know yet
  const rosIn = rosInput ? await rosFiles(path, engine, ctx.cache, (f, m) => ctx.progress(0.3 * f, m), ctx.signal) : null
  const dir = ctx.cache.prepare(key)
  const stem = safeName(stemOf(path))
  const files: string[] = []
  let primary = ''
  const info: Record<string, unknown> = { sourceBytes: src.size, ext }
  const t0 = Date.now()
  const ext$: ExtCtx = { tool: def.tool ? ctx.tools[def.tool]!.path : '', timeoutMs: ctx.settings.timeoutMs, signal: ctx.signal, progress: ctx.progress, work: dir }
  const out = (name: string): string => {
    files.push(name)
    return join(dir, name)
  }
  const meshToGlb = async (source: TriangleSource, zUp: boolean, from: number): Promise<void> => {
    let maxT = Math.min(ctx.settings.maxTriangles, trianglesFor(budget))
    for (;;) {
      const d = await decimate(source, { maxTriangles: maxT, signal: ctx.signal, progress: (f, m) => ctx.progress(from + (1 - from) * f * 0.95, m) })
      const name = `${stem}.preview.glb`
      const bytes = await writeGlb(join(dir, name), d.positions, d.indices, { source: `${stem}.${ext}`, engine, inputTriangles: d.inputTriangles, outputTriangles: d.outputTriangles }, zUp)
      Object.assign(info, { inputTriangles: d.inputTriangles, outputTriangles: d.outputTriangles, grid: d.grid, passes: d.passes })
      if (bytes <= budget || maxT <= 1000) {
        primary = name
        files.push(name)
        return
      }
      maxT = Math.floor(maxT * (budget / bytes) * 0.9)
    }
  }
  try {
    switch (engine) {
      case 'mesh':
        await meshToGlb(await meshSource(path, ext, ctx.signal), ext !== 'obj', 0.05)
        break
      case 'freecad': {
        const tmp = join(dir, 'freecad-tess.stl')
        const r = await freecadToStl(ext$, path, tmp, 0.0005)
        info.freecadFacets = r.facets
        info.freecadMs = r.ms
        await meshToGlb(await stlSource(tmp), true, 0.7)
        rmSync(tmp, { force: true })
        break
      }
      case 'occt': {
        ctx.progress(0.05, 'OpenCascade: tessellating')
        const s = await occtSource(path, ext, 0.001)
        info.meshes = s.meshes
        await meshToGlb(s, true, 0.6)
        break
      }
      case 'blender': {
        let maxT = Math.min(ctx.settings.maxTriangles, trianglesFor(budget))
        primary = `${stem}.preview.glb`
        for (let i = 0; ; i++) {
          const r = await blenderToGlb(ext$, path, join(dir, primary), maxT)
          info.inputTriangles = r.triangles
          const bytes = statSync(join(dir, primary)).size
          if (bytes <= budget || i >= 2) break
          maxT = Math.floor(maxT * (budget / bytes) * 0.85)
        }
        files.push(primary)
        break
      }
      case 'office': {
        primary = `${stem}.preview.${ext}`
        Object.assign(info, await slimOffice(path, out(primary), budget, ctx.progress, ctx.signal))
        break
      }
      case 'libreoffice': {
        const r = await libreofficeToPdf(ext$, path, dir)
        info.libreofficeMs = r.ms
        const pdfName = r.pdf.slice(dir.length + 1)
        if (statSync(r.pdf).size <= budget) {
          primary = pdfName
          files.push(pdfName)
        } else {
          // the PDF is itself too large: keep a page range of it
          const rr = await pdfRange(r.pdf, join(dir, `${stem}.pages.pdf`), budget, opts.from ?? 0, (f, m) => ctx.progress(0.6 + 0.4 * f, m), ctx.signal)
          rmSync(r.pdf, { force: true })
          const name = `${stem}.p${rr.from + 1}-${rr.to}.pdf`
          rmSync(join(dir, name), { force: true })
          const { renameSync } = await import('node:fs')
          renameSync(join(dir, `${stem}.pages.pdf`), join(dir, name))
          primary = name
          files.push(name)
          Object.assign(info, { pages: rr.pages, from: rr.from, to: rr.to })
        }
        break
      }
      case 'pdf-split': {
        const tmp = join(dir, `${stem}.range.pdf`)
        const r = await pdfRange(path, tmp, budget, opts.from ?? 0, ctx.progress, ctx.signal)
        const name = `${stem}.p${r.from + 1}-${r.to}.pdf`
        const { renameSync } = await import('node:fs')
        renameSync(tmp, join(dir, name))
        primary = name
        files.push(name)
        Object.assign(info, { pages: r.pages, from: r.from, to: r.to })
        break
      }
      case 'image': {
        primary = `${stem}.preview.png`
        const r = await downscaleImageFile(path, ext === 'bmp' ? 'bmp' : 'png', 8192, budget, ctx.signal, (side) => ctx.progress(0.3, `downscaling to ≤ ${side} px`))
        writeFileSync(out(primary), r.png)
        Object.assign(info, { width: r.width, height: r.height, sourceWidth: r.source.width, sourceHeight: r.source.height })
        break
      }
      case 'ffmpeg-image': {
        primary = `${stem}.preview.${['png', 'bmp', 'gif'].includes(ext) ? 'png' : 'jpg'}`
        Object.assign(info, await ffmpegImage(ext$, path, out(primary), 8192, budget))
        break
      }
      case 'ffmpeg-video': {
        const mp4 = `${stem}.preview.mp4`
        const sheet = `${stem}.contact-sheet.png`
        const r = await ffmpegVideo(ext$, path, join(dir, mp4), join(dir, sheet), budget)
        files.push(mp4)
        if (r.sheet && existsSync(join(dir, sheet))) files.push(sheet)
        primary = VIDEO_OPENS === 'sheet' && files.includes(sheet) ? sheet : mp4
        Object.assign(info, r)
        break
      }
      case 'ffmpeg-audio': {
        const m4a = `${stem}.preview.m4a`
        const wave = `${stem}.waveform.png`
        const r = await ffmpegAudio(ext$, path, join(dir, m4a), join(dir, wave), budget)
        files.push(m4a)
        if (r.wave && existsSync(join(dir, wave))) files.push(wave)
        primary = m4a
        Object.assign(info, r)
        break
      }
      case 'ai-skeleton': {
        ctx.progress(0.1, 'reading the model structure')
        const r = await writeSkeleton(path, join(dir, `${stem}.skeleton`), ext, ctx.signal)
        primary = r.path.slice(dir.length + 1)
        files.push(primary)
        Object.assign(info, { tensors: r.tensors, droppedBytes: r.dropped, format: r.format })
        break
      }
      case 'rosbag':
      case 'rosbag-folder': {
        const from = rosIn!.files.some((f, i) => f !== rosInput!.files[i]) ? 0.3 : 0
        const r = await deriveRosBag(rosIn!.files, safeName(rosIn!.label), normalizeRos(opts.ros), dir, budget, (f, m) => ctx.progress(from + (1 - from) * f, m), ctx.signal)
        primary = r.name
        files.push(r.name)
        Object.assign(info, { ros: r.report, files: r.facts.files, duration: r.facts.duration })
        break
      }
      case 'kicad': {
        primary = `${stem}.preview.pdf`
        Object.assign(info, await kicadToPdf(ext$, path, out(primary), ext))
        break
      }
      case 'text':
      case 'hex': {
        const token = await ctx.pointer(src, engine)
        primary = `${safeName(stemOf(path) + (ext ? `.${ext}` : ''))}.lfview`
        writeFileSync(out(primary), JSON.stringify({ lfview: 1, token, name: `${stemOf(path)}${ext ? `.${ext}` : ''}`, size: src.size, mode: engine }, null, 1) + '\n')
        break
      }
    }
    if (!primary || !existsSync(join(dir, primary))) throw new UserError('The engine wrote no file.')
    const bytes = statSync(join(dir, primary)).size
    if (bytes > ORCA_LIMIT) throw new UserError(`The derivative is still ${(bytes / MB).toFixed(1)} MB, over Orca's 50 MiB limit. Try another engine.`)
    info.ms = Date.now() - t0
    info.outputBytes = bytes
    ctx.progress(1)
    const entry = ctx.cache.commit({ key, source: src, engine, files, primary, info })
    return { entry, open: ctx.cache.relPath(join(dir, primary)), cached: false }
  } catch (e) {
    rmSync(dir, { recursive: true, force: true })
    throw e
  }
}

/** ROS options with defaults and sane values (they come from the panel). */
export function normalizeRos(o: RosOptions | undefined): RosOptions {
  const mode = o?.mode === 'window' ? 'window' : 'overview'
  const out: RosOptions = { mode }
  if (Array.isArray(o?.topics)) out.topics = [...new Set(o!.topics.filter((t) => typeof t === 'string'))].sort()
  if (mode === 'window') {
    const a = Number(o?.start)
    const b = Number(o?.end)
    out.start = Number.isFinite(a) ? Math.max(0, Math.round(a * 10) / 10) : 0
    if (Number.isFinite(b)) out.end = Math.max(0, Math.round(b * 10) / 10)
  }
  return out
}
