/** External engines: FreeCAD, Blender, LibreOffice, ffmpeg and kicad-cli, each run headless with an
 *  argument array. Paths and numbers reach the Python scripts through environment variables, never
 *  through a command line, so no quoting or shell is involved. */
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { run } from './proc.ts'
import { UserError, type Progress } from './util.ts'

export interface ExtCtx {
  tool: string
  timeoutMs: number
  signal?: AbortSignal
  progress: Progress
  /** A scratch folder for scripts and intermediate files (inside the cache entry). */
  work: string
}

const fail = (what: string, out: string): never => {
  const tail = out.trim().split(/\r?\n/).slice(-6).join('\n')
  throw new UserError(`${what} failed${tail ? `:\n${tail}` : '.'}`)
}

// ---------------------------------------------------------------------------------------------
// FreeCAD: STEP/IGES/BREP → binary STL, tessellated with a deflection relative to the model size

const FREECAD_PY = `
import os, sys
import FreeCAD, Part, MeshPart
src = os.environ['LFX_SRC']; dst = os.environ['LFX_DST']
rel = float(os.environ.get('LFX_REL', '0.001')); ang = float(os.environ.get('LFX_ANG', '0.5'))
shape = Part.Shape()
shape.read(src)
diag = shape.BoundBox.DiagonalLength or 1.0
print('LFX_SHAPE solids=%d faces=%d diag=%g' % (len(shape.Solids), len(shape.Faces), diag), flush=True)
mesh = MeshPart.meshFromShape(Shape=shape, LinearDeflection=max(diag * rel, 1e-6), AngularDeflection=ang, Relative=False)
mesh.write(dst)
print('LFX_DONE facets=%d' % mesh.CountFacets, flush=True)
`

export async function freecadToStl(ctx: ExtCtx, src: string, dst: string, relDeflection: number): Promise<{ facets: number; ms: number }> {
  const script = join(ctx.work, 'lfx-freecad.py')
  writeFileSync(script, FREECAD_PY)
  ctx.progress(0.05, 'FreeCAD: reading the model')
  let facets = 0
  const r = await run(ctx.tool, [script], {
    timeoutMs: ctx.timeoutMs,
    signal: ctx.signal,
    cwd: ctx.work,
    env: { LFX_SRC: src, LFX_DST: dst, LFX_REL: String(relDeflection), LFX_ANG: '0.6' },
    onLine: (l) => {
      if (l.startsWith('LFX_SHAPE')) ctx.progress(0.4, `FreeCAD: tessellating (${l.slice(10)})`)
      const m = /LFX_DONE facets=(\d+)/.exec(l)
      if (m) facets = +m[1]
    }
  })
  if (!facets) fail('FreeCAD', r.output)
  return { facets, ms: r.ms }
}

// ---------------------------------------------------------------------------------------------
// Blender: any format its importers read → GLB, decimated to a triangle budget

const BLENDER_PY = `
import os, sys, bpy
src = os.environ['LFX_SRC']; dst = os.environ['LFX_DST']; maxt = int(os.environ['LFX_MAXTRIS'])
ext = src.lower().rsplit('.', 1)[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
ops = {
  'fbx': ('import_scene', 'fbx'), 'dae': ('wm', 'collada_import'), 'glb': ('import_scene', 'gltf'), 'gltf': ('import_scene', 'gltf'),
  'obj': ('wm', 'obj_import'), 'ply': ('wm', 'ply_import'), 'stl': ('wm', 'stl_import'), 'abc': ('wm', 'alembic_import'),
  'usd': ('wm', 'usd_import'), 'usdc': ('wm', 'usd_import'), 'usdz': ('wm', 'usd_import'), 'x3d': ('import_scene', 'x3d'),
}
mod, name = ops.get(ext, (None, None))
op = getattr(getattr(bpy.ops, mod), name, None) if mod else None
if op is None or not op.poll():
    print('LFX_ERROR this Blender has no importer for .' + ext, flush=True); sys.exit(3)
op(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
tris = 0
for o in meshes:
    o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
print('LFX_TRIS %d' % tris, flush=True)
if tris > maxt:
    ratio = max(0.001, maxt / tris)
    for o in meshes:
        m = o.modifiers.new('lfx', 'DECIMATE'); m.ratio = ratio
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_apply=True, export_animations=False, export_draco_mesh_compression_enable=False)
print('LFX_DONE', flush=True)
`

export async function blenderToGlb(ctx: ExtCtx, src: string, dst: string, maxTriangles: number): Promise<{ triangles: number; ms: number }> {
  const script = join(ctx.work, 'lfx-blender.py')
  writeFileSync(script, BLENDER_PY)
  ctx.progress(0.05, 'Blender: importing')
  let tris = 0
  let done = false
  const r = await run(ctx.tool, ['--background', '--factory-startup', '--python', script], {
    timeoutMs: ctx.timeoutMs,
    signal: ctx.signal,
    cwd: ctx.work,
    env: { LFX_SRC: src, LFX_DST: dst, LFX_MAXTRIS: String(maxTriangles) },
    onLine: (l) => {
      const m = /LFX_TRIS (\d+)/.exec(l)
      if (m) {
        tris = +m[1]
        ctx.progress(0.5, `Blender: ${tris.toLocaleString('en')} triangles, exporting GLB`)
      }
      if (l.startsWith('LFX_DONE')) done = true
    }
  })
  const err = /LFX_ERROR (.*)/.exec(r.output)
  if (err) throw new UserError(`Blender: ${err[1]}`)
  if (!done) fail('Blender', r.output)
  return { triangles: tris, ms: r.ms }
}

// ---------------------------------------------------------------------------------------------
// LibreOffice → PDF, with its own throw-away profile so a running LibreOffice is not disturbed

export async function libreofficeToPdf(ctx: ExtCtx, src: string, outDir: string): Promise<{ pdf: string; ms: number }> {
  const profile = join(tmpdir(), `lfx-lo-${process.pid}-${Date.now()}`)
  mkdirSync(profile, { recursive: true })
  ctx.progress(0.1, 'LibreOffice: converting to PDF')
  try {
    const r = await run(ctx.tool, ['--headless', '--norestore', '--nolockcheck', '--nodefault', '--nofirststartwizard', `-env:UserInstallation=${pathToFileURL(profile).href}`, '--convert-to', 'pdf', '--outdir', outDir, src], {
      timeoutMs: ctx.timeoutMs,
      signal: ctx.signal,
      cwd: outDir
    })
    const pdf = readdirSync(outDir).find((f) => f.toLowerCase().endsWith('.pdf'))
    if (!pdf) fail('LibreOffice', r.output)
    return { pdf: join(outDir, pdf!), ms: r.ms }
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------------------------
// ffmpeg

/** Duration in seconds and the video size, from `ffmpeg -i` (no ffprobe needed). */
export async function ffmpegProbe(ctx: ExtCtx, src: string): Promise<{ duration: number; width: number; height: number; hasVideo: boolean; hasAudio: boolean }> {
  const r = await run(ctx.tool, ['-hide_banner', '-nostdin', '-i', src], { timeoutMs: 60000, signal: ctx.signal })
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.output)
  const v = /Stream #[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})/.exec(r.output)
  return {
    duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
    width: v ? +v[1] : 0,
    height: v ? +v[2] : 0,
    hasVideo: /Stream #[^\n]*Video:/.test(r.output),
    hasAudio: /Stream #[^\n]*Audio:/.test(r.output)
  }
}

const timeOf = (line: string): number | null => {
  const m = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(line)
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null
}

export async function ffmpegVideo(ctx: ExtCtx, src: string, dstMp4: string, dstSheet: string, budget: number): Promise<{ duration: number; kbps: number; width: number; ms: number; sheet: boolean }> {
  const probe = await ffmpegProbe(ctx, src)
  const dur = probe.duration || 60
  const audioK = probe.hasAudio ? 96 : 0
  // bits for the whole clip, 8% for the container and rate control
  const totalK = Math.floor((budget * 8 * 0.92) / dur / 1000)
  const videoK = Math.max(64, Math.min(4000, totalK - audioK))
  const width = videoK > 2500 ? 1280 : videoK > 900 ? 854 : videoK > 300 ? 640 : 426
  const t0 = Date.now()
  const onLine = (l: string): void => {
    const t = timeOf(l)
    if (t !== null) ctx.progress(0.1 + 0.75 * Math.min(1, t / dur), `ffmpeg: ${Math.round(t)} / ${Math.round(dur)} s`)
  }
  const args = (codec: string[]): string[] => [
    '-hide_banner', '-nostdin', '-y', '-i', src,
    '-vf', `scale='min(${width},iw)':-2`,
    ...codec,
    '-b:v', `${videoK}k`, '-maxrate', `${Math.floor(videoK * 1.3)}k`, '-bufsize', `${videoK * 2}k`,
    ...(probe.hasAudio ? ['-c:a', 'aac', '-b:a', `${audioK}k`, '-ac', '2'] : ['-an']),
    '-movflags', '+faststart', dstMp4
  ]
  let r = await run(ctx.tool, args(['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p']), { timeoutMs: ctx.timeoutMs, signal: ctx.signal, onLine })
  if (r.code !== 0 && /Unknown encoder|libx264/.test(r.output)) r = await run(ctx.tool, args(['-c:v', 'mpeg4']), { timeoutMs: ctx.timeoutMs, signal: ctx.signal, onLine })
  if (r.code !== 0) fail('ffmpeg', r.output)
  ctx.progress(0.88, 'ffmpeg: contact sheet')
  // 5×5 thumbnails spread over the clip, decoding key frames only (fast on long videos)
  const s = await run(ctx.tool, ['-hide_banner', '-nostdin', '-y', '-skip_frame', 'nokey', '-i', src, '-vf', `fps=25/${Math.max(1, dur).toFixed(3)},scale=320:-2,tile=5x5:padding=4:margin=4`, '-frames:v', '1', '-fps_mode', 'vfr', dstSheet], { timeoutMs: Math.min(ctx.timeoutMs, 600000), signal: ctx.signal })
  return { duration: dur, kbps: videoK, width, ms: Date.now() - t0, sheet: s.code === 0 }
}

export async function ffmpegAudio(ctx: ExtCtx, src: string, dstM4a: string, dstWave: string, budget: number): Promise<{ duration: number; kbps: number; ms: number; wave: boolean }> {
  const probe = await ffmpegProbe(ctx, src)
  const dur = probe.duration || 60
  const kbps = Math.max(32, Math.min(192, Math.floor((budget * 8 * 0.92) / dur / 1000)))
  const t0 = Date.now()
  const r = await run(ctx.tool, ['-hide_banner', '-nostdin', '-y', '-i', src, '-vn', '-c:a', 'aac', '-b:a', `${kbps}k`, dstM4a], {
    timeoutMs: ctx.timeoutMs,
    signal: ctx.signal,
    onLine: (l) => {
      const t = timeOf(l)
      if (t !== null) ctx.progress(0.1 + 0.75 * Math.min(1, t / dur), `ffmpeg: ${Math.round(t)} / ${Math.round(dur)} s`)
    }
  })
  if (r.code !== 0) fail('ffmpeg', r.output)
  const w = await run(ctx.tool, ['-hide_banner', '-nostdin', '-y', '-i', src, '-filter_complex', 'showwavespic=s=1600x400:split_channels=1', '-frames:v', '1', dstWave], { timeoutMs: Math.min(ctx.timeoutMs, 600000), signal: ctx.signal })
  return { duration: dur, kbps, ms: Date.now() - t0, wave: w.code === 0 }
}

/** Downscales any image ffmpeg reads; JPEG for photographic sources, PNG for PNG/BMP/GIF. */
export async function ffmpegImage(ctx: ExtCtx, src: string, dst: string, maxSide: number, budget: number): Promise<{ side: number; bytes: number; ms: number }> {
  let side = maxSide
  const t0 = Date.now()
  for (;;) {
    ctx.progress(0.2, `ffmpeg: scaling to ${side} px`)
    const r = await run(ctx.tool, ['-hide_banner', '-nostdin', '-y', '-i', src, '-vf', `scale='min(${side},iw)':'min(${side},ih)':force_original_aspect_ratio=decrease`, '-frames:v', '1', ...(dst.endsWith('.jpg') ? ['-q:v', '3'] : []), dst], { timeoutMs: ctx.timeoutMs, signal: ctx.signal })
    if (r.code !== 0) fail('ffmpeg', r.output)
    const bytes = statSync(dst).size
    if (bytes <= budget || side <= 256) return { side, bytes, ms: Date.now() - t0 }
    side = Math.floor(side * Math.sqrt(budget / bytes) * 0.9)
  }
}

// ---------------------------------------------------------------------------------------------
// KiCad

export async function kicadToPdf(ctx: ExtCtx, src: string, dst: string, ext: string): Promise<{ ms: number }> {
  ctx.progress(0.2, 'kicad-cli: exporting PDF')
  const args = ext === 'kicad_sch'
    ? ['sch', 'export', 'pdf', '--output', dst, src]
    : ['pcb', 'export', 'pdf', '--output', dst, '--layers', 'F.Cu,B.Cu,F.Silkscreen,B.Silkscreen,F.Fab,Edge.Cuts', '--mode-single', src]
  let r = await run(ctx.tool, args, { timeoutMs: ctx.timeoutMs, signal: ctx.signal })
  if (r.code !== 0 && ext !== 'kicad_sch' && /mode-single|unknown|Unknown/.test(r.output)) {
    // older kicad-cli: no --mode-single (it always wrote one file)
    r = await run(ctx.tool, args.filter((a) => a !== '--mode-single'), { timeoutMs: ctx.timeoutMs, signal: ctx.signal })
  }
  if (r.code !== 0) fail('kicad-cli', r.output)
  return { ms: r.ms }
}
