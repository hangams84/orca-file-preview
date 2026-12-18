// The plugin's worker (trusted-worker): it reads large files and runs engines outside Orca's
// renderer, writes derivatives into <workspace>/.orca-preview-cache/ and opens them with
// editor.open. Panels and the Large Text viewer reach it through plugin.request.
import type { OrcaWorkerApi } from 'orca/worker'
import { randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { open as fsOpen } from 'node:fs/promises'
import { freemem } from 'node:os'
import { dirname, isAbsolute, join, normalize, relative, resolve } from 'node:path'
import './protocol.ts'
import type { FileRow, JobRow, StateOut, TextInfo, ToolRow, WorkspaceRow } from './protocol.ts'
import { PreviewCache, type SourceStamp } from './lib/cache.ts'
import { derive, inspectRos, type DeriveResult } from './lib/derive.ts'
import { hasBagFolder, isRosFileName, isRosMetadata } from './lib/ros/inputs.ts'
import type { RosFacts, RosOptions } from './lib/ros/rosbag.ts'
import { looksBinary } from './lib/encoding.ts'
import { detectTools, engineById, TOOL_IDS, TOOL_SETTING, type DetectEnv, type EngineId, type ToolSet } from './lib/engines.ts'
import { plan } from './lib/planner.ts'
import { firstLine } from './lib/proc.ts'
import { scanLarge, type ScanResult } from './lib/scan.ts'
import { TextDoc } from './lib/textdoc.ts'
import { CancelledError, MB, UserError } from './lib/util.ts'

interface Settings {
  thresholdMB: number
  targetMB: number
  cacheMaxMB: number
  maxTriangles: number
  engineTimeoutSec: number
  scanMaxFiles: number
  [k: string]: unknown
}

const DEFAULTS: Settings = { thresholdMB: 50, targetMB: 45, cacheMaxMB: 4096, maxTriangles: 1500000, engineTimeoutSec: 1800, scanMaxFiles: 200000 }

interface Job extends JobRow {
  abort: AbortController
  done: Promise<void>
}

interface Pointer extends SourceStamp {
  mode: 'text' | 'hex'
  t: number
}

/** Files with these extensions run code when "opened": the Open externally button refuses them. */
const RUNNABLE = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|pif|lnk|url|reg|hta|cpl|jar|app|command|sh|bash|zsh|csh|run|desktop|appimage|py|pyw|pl|rb|scpt|workflow|action|terminal|dmg|pkg|deb|rpm)$/i

/** Every running job's controller: deactivate stops them, which kills engine process trees. */
const running = new Set<AbortController>()

/** Orca refuses an answer or post that is not plain JSON, and an `undefined` field counts: drop them. */
const plain = <T>(v: T): T => (v === undefined ? (null as T) : (JSON.parse(JSON.stringify(v)) as T))

export default function activate(orca: OrcaWorkerApi): void {
  // every handler answers plain JSON (see `plain`)
  const handle = ((name: string, fn: (input: unknown, ctx: never) => unknown) =>
    orca.panels.handle(name as never, (async (input: unknown, ctx: never) => plain(await fn(input, ctx))) as never)) as typeof orca.panels.handle
  const jobs = new Map<string, Job>()
  const docs = new Map<string, { doc: TextDoc; used: number }>()
  const searches = new Map<string, AbortController>()
  let tools: ToolSet | null = null
  let lastScan: (ScanResult & { at: number; wsId: string; rows: FileRow[] }) | null = null

  const settings = async (): Promise<Settings> => {
    const s = (await orca.settings.get()) as Record<string, unknown>
    const num = (k: keyof typeof DEFAULTS): number => { const v = s[k]; return typeof v === 'number' && Number.isFinite(v) ? v : (DEFAULTS[k] as number) }
    return { ...s, thresholdMB: Math.max(1, num('thresholdMB')), targetMB: Math.max(5, Math.min(49, num('targetMB'))), cacheMaxMB: Math.max(100, num('cacheMaxMB')), maxTriangles: Math.max(10000, num('maxTriangles')), engineTimeoutSec: Math.max(30, num('engineTimeoutSec')), scanMaxFiles: Math.max(1000, num('scanMaxFiles')) }
  }

  const detectEnv: DetectEnv = {
    platform: process.platform,
    env: process.env,
    isFile: (p) => {
      try {
        return statSync(p).isFile()
      } catch {
        return false
      }
    },
    listDirs: (d) => {
      try {
        return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
      } catch {
        return []
      }
    },
    version: async (p, args) => {
      // soffice.exe on Windows is a GUI launcher that prints nothing: read program/version.ini
      if (/soffice\.exe$/i.test(p)) {
        try {
          const ini = readFileSync(join(dirname(p), 'version.ini'), 'utf8')
          return `LibreOffice ${/^UpdateID=LibreOffice_(\d+)/m.exec(ini)?.[1] ?? ''}`.trim()
        } catch {
          return 'LibreOffice'
        }
      }
      return firstLine(p, args, 30000)
    }
  }

  const getTools = async (force = false): Promise<ToolSet> => {
    if (tools && !force) return tools
    const s = await settings()
    const overrides = Object.fromEntries(TOOL_IDS.map((id) => [id, typeof s[TOOL_SETTING[id]] === 'string' ? (s[TOOL_SETTING[id]] as string) : ''])) as Record<string, string>
    tools = await detectTools(detectEnv, overrides)
    orca.log(`engines: ${Object.values(tools).map((t) => `${t!.id}=${t!.version ?? '?'}`).join(', ') || 'none'}`)
    return tools
  }
  orca.settings.onDidChange(({ key }) => {
    if (Object.values(TOOL_SETTING).includes(key)) tools = null
  })

  /** The focused workspace, with its path; refuses remote hosts. */
  /** The workspace a request names (`workspaceId`, from `workspace.list`), else the focused one.
   *  Naming it keeps a request on its workspace when the person switches to another meanwhile. */
  const workspace = async (id?: string): Promise<(WorkspaceRow & { path: string }) | null> => {
    const wid = typeof id === 'string' && id ? id : (await orca.host.call('workspace.readContext', {}))?.workspaceId
    if (!wid) return null
    const list = await orca.host.call('workspace.list', {})
    const w = list.workspaces.find((x) => x.id === wid)
    if (!w) return null
    return { id: w.id, name: w.name, path: w.path, hostId: w.hostId, local: w.hostId === 'local' || w.hostId === null }
  }
  const localWorkspace = async (id?: string): Promise<WorkspaceRow & { path: string }> => {
    const w = await workspace(id)
    if (!w) throw new UserError(id ? 'No such workspace.' : 'No workspace is focused. Open a workspace first.', id ? 'invalid_params' : 'not_permitted')
    if (!w.local) throw new UserError('Remote (SSH) workspaces are not supported yet: the worker can only read files on this computer.', 'not_permitted')
    return w
  }
  const cacheFor = async (root: string): Promise<PreviewCache> => new PreviewCache(root, (await settings()).cacheMaxMB * MB)

  /** Resolves a path from the panel: absolute (any local file), or relative to the workspace. */
  const resolvePath = (ws: { path: string }, p: string): string => {
    const abs = isAbsolute(p) ? normalize(p) : resolve(ws.path, p)
    if (!isAbsolute(p)) {
      const rel = relative(ws.path, abs)
      if (rel.startsWith('..') || isAbsolute(rel)) throw new UserError('A relative path must stay inside the workspace.', 'invalid_params')
    }
    return abs
  }

  const row = (j: Job): JobRow => {
    const { abort: _a, done: _d, ...rest } = j
    return rest
  }
  const post = (j: Job): void => orca.panels.post('lf.job', plain(row(j)))

  const newJob = (kind: JobRow['kind'], name: string, engine?: string): Job => {
    const id = randomBytes(6).toString('hex')
    const j = { id, kind, name, engine, state: 'running', progress: 0, started: Date.now(), abort: new AbortController(), done: Promise.resolve() } as Job
    jobs.set(id, j)
    running.add(j.abort)
    // keep the last 20 jobs
    const old = [...jobs.values()].filter((x) => x.state !== 'running').sort((a, b) => a.started - b.started)
    while (jobs.size > 20 && old.length) jobs.delete(old.shift()!.id)
    return j
  }
  let lastPost = 0
  const progressOf = (j: Job) => (f: number, message?: string): void => {
    j.progress = Math.max(0, Math.min(1, f))
    if (message) j.message = message
    const now = Date.now()
    if (now - lastPost > 250) {
      // posts are limited to 200 per 10 s
      lastPost = now
      post(j)
    }
  }
  const finish = (j: Job, err?: unknown): void => {
    running.delete(j.abort)
    if (err instanceof CancelledError || (err as { code?: string })?.code === 'cancelled') j.state = 'cancelled'
    else if (err) {
      j.state = 'failed'
      j.error = (err as Error).message ?? String(err)
      orca.log(`job ${j.name} failed: ${j.error}`)
    } else {
      j.state = 'done'
      j.progress = 1
    }
    post(j)
  }

  const pointers = async (): Promise<Record<string, Pointer>> => ((await orca.storage.get('pointers')) as Record<string, Pointer> | null) ?? {}
  const registerPointer = async (src: SourceStamp, mode: 'text' | 'hex'): Promise<string> => {
    const all = await pointers()
    const token = randomBytes(16).toString('hex')
    all[token] = { ...src, mode, t: Date.now() }
    const keys = Object.keys(all).sort((a, b) => all[a].t - all[b].t)
    while (keys.length > 300) delete all[keys.shift()!]
    await orca.storage.set('pointers', all as never)
    return token
  }

  const rowFor = async (abs: string, shown: string, size: number): Promise<FileRow> => {
    let binary: boolean | undefined
    try {
      const fh = await fsOpen(abs, 'r')
      const b = Buffer.alloc(8192)
      const { bytesRead } = await fh.read(b, 0, b.length, 0)
      await fh.close()
      binary = looksBinary(b.subarray(0, bytesRead))
    } catch {
      binary = undefined
    }
    const bagFolder = isRosFileName(abs) || isRosMetadata(abs) ? hasBagFolder(abs) : false
    const p = plan({ name: abs, size, tools: await getTools(), binary, freeMem: freemem(), bagFolder })
    return {
      path: shown,
      name: shown.split(/[\\/]/).pop() ?? shown,
      size,
      ext: p.ext,
      engine: p.engine,
      engines: p.choices.map((c) => ({ ...c, en: engineById(c.id)!.en, ko: engineById(c.id)!.ko }))
    }
  }

  // ---------------------------------------------------------------------------------------------
  // panel requests

  const wsIdOf = (input: unknown): string | undefined => {
    const id = (input as { workspaceId?: unknown } | null)?.workspaceId
    return typeof id === 'string' ? id : undefined
  }

  handle('lf.state', async (input) => {
    const ws = await workspace(wsIdOf(input))
    const s = await settings()
    const t = await getTools(!!(input as { rescanTools?: boolean } | undefined)?.rescanTools)
    const out: StateOut = {
      workspace: ws ? { id: ws.id, name: ws.name, local: ws.local, hostId: ws.hostId } : null,
      tools: Object.values(t).map((x) => ({ id: x!.id, path: x!.path, version: x!.version, source: x!.source }) as ToolRow),
      cache: ws?.local ? (await cacheFor(ws.path)).stats() : null,
      thresholdMB: s.thresholdMB,
      targetMB: s.targetMB,
      jobs: [...jobs.values()].map(row).sort((a, b) => b.started - a.started),
      scan: lastScan && ws && lastScan.wsId === ws.id ? { files: lastScan.rows, visited: lastScan.visited, partial: lastScan.partial, ms: lastScan.ms, at: lastScan.at } : null
    }
    return out
  })

  const startScan = async (wsId?: string): Promise<Job> => {
    const ws = await localWorkspace(wsId)
    const s = await settings()
    const j = newJob('scan', ws.name)
    j.done = (async () => {
      try {
        const r = await scanLarge(ws.path, {
          threshold: s.thresholdMB * MB,
          maxFiles: s.scanMaxFiles,
          maxMs: 120000,
          signal: j.abort.signal,
          onProgress: (visited, found) => progressOf(j)(0, `${visited.toLocaleString('en')} files, ${found} large`)
        })
        const rows: FileRow[] = []
        for (const f of r.files.slice(0, 500)) rows.push(await rowFor(join(ws.path, f.rel), f.rel, f.size))
        lastScan = { ...r, at: Date.now(), wsId: ws.id, rows }
        j.message = `${r.visited.toLocaleString('en')} files, ${r.files.length} large${r.partial ? ' (partial)' : ''}`
        j.info = { found: r.files.length, visited: r.visited, partial: r.partial, ms: r.ms }
        finish(j)
      } catch (e) {
        finish(j, e)
      }
    })()
    post(j)
    return j
  }
  handle('lf.scan', async (input) => ({ jobId: (await startScan(wsIdOf(input))).id }))

  handle('lf.plan', async (input) => {
    const { path } = input as { path: string }
    const ws = await localWorkspace(wsIdOf(input))
    const abs = resolvePath(ws, path)
    const st = statSync(abs, { throwIfNoEntry: false })
    if (!st?.isFile()) throw new UserError('No such file.', 'invalid_params')
    return rowFor(abs, path, st.size)
  })

  const startOpen = async (path: string, engineIn?: string, from?: number, wsId?: string, ros?: RosOptions): Promise<Job> => {
    const ws = await localWorkspace(wsId)
    const abs = resolvePath(ws, path)
    const st = statSync(abs, { throwIfNoEntry: false })
    if (!st?.isFile()) throw new UserError('No such file.', 'invalid_params')
    const r = await rowFor(abs, path, st.size)
    const choice = engineIn ? r.engines.find((e) => e.id === engineIn) : r.engines.find((e) => e.id === r.engine)
    if (!choice) throw new UserError(`Engine ${engineIn} does not apply to .${r.ext} files.`, 'invalid_params')
    if (!choice.available) throw new UserError(`Engine ${choice.en} is not available here (${choice.reason}).`, 'invalid_params')
    const s = await settings()
    const t = await getTools()
    const j = newJob('derive', r.name, choice.id)
    const cache = await cacheFor(ws.path)
    j.done = (async () => {
      try {
        const res: DeriveResult = await derive(abs, choice.id as EngineId, { from, ros }, {
          cache,
          tools: t,
          settings: { budget: s.targetMB * MB, maxTriangles: s.maxTriangles, timeoutMs: s.engineTimeoutSec * 1000 },
          signal: j.abort.signal,
          progress: progressOf(j),
          pointer: registerPointer
        })
        j.open = res.open
        j.cached = res.cached
        j.outputBytes = res.entry.bytes
        j.info = res.entry.info
        j.ms = Date.now() - j.started
        j.message = res.cached ? 'from cache' : undefined
        await orca.host.call('editor.open', { workspaceId: ws.id, path: res.open })
        finish(j)
      } catch (e) {
        finish(j, e)
      }
    })()
    post(j)
    return j
  }
  handle('lf.open', async (input) => {
    const { path, engine, from, ros } = input as { path: string; engine?: string; from?: number; ros?: RosOptions }
    if (ros !== undefined && (typeof ros !== 'object' || ros === null || !['overview', 'window'].includes((ros as RosOptions).mode))) throw new UserError('ros.mode must be overview or window.', 'invalid_params')
    return { jobId: (await startOpen(path, engine, from, wsIdOf(input), ros)).id }
  })

  // ROS bags: the source facts (duration, topics with type, count, rate, bytes) before a mode is chosen.
  // Reading the index is quick for indexed bags; an unindexed bag is scanned, so this is a job too.
  const factsMemo = new Map<string, RosFacts>()
  handle('lf.ros.inspect', async (input) => {
    const { path, engine } = input as { path: string; engine?: string }
    const ws = await localWorkspace(wsIdOf(input))
    const abs = resolvePath(ws, path)
    const st = statSync(abs, { throwIfNoEntry: false })
    if (!st?.isFile()) throw new UserError('No such file.', 'invalid_params')
    const r = await rowFor(abs, path, st.size)
    const id = engine ?? r.engine
    const choice = r.engines.find((e) => e.id === id)
    if (!choice || (id !== 'rosbag' && id !== 'rosbag-folder')) throw new UserError('Not a ROS bag engine for this file.', 'invalid_params')
    const j = newJob('inspect', r.name, id)
    const memoKey = JSON.stringify([abs, st.size, st.mtimeMs, id])
    const cache = await cacheFor(ws.path)
    j.done = (async () => {
      try {
        let facts = factsMemo.get(memoKey)
        if (!facts) {
          facts = await inspectRos(abs, id as EngineId, cache, progressOf(j), j.abort.signal)
          factsMemo.set(memoKey, facts)
          while (factsMemo.size > 16) factsMemo.delete(factsMemo.keys().next().value as string)
        }
        j.info = { ros: facts }
        j.ms = Date.now() - j.started
        finish(j)
      } catch (e) {
        finish(j, e)
      }
    })()
    post(j)
    return { jobId: j.id }
  })

  handle('lf.wait', async (input, { signal }) => {
    const { jobId, timeoutMs } = input as { jobId: string; timeoutMs?: number }
    const j = jobs.get(jobId)
    if (!j) return null
    let timer: ReturnType<typeof setTimeout> | undefined
    let onAbort: (() => void) | undefined
    await Promise.race([
      j.done,
      new Promise<void>((r) => (timer = setTimeout(r, Math.min(timeoutMs ?? 100000, 110000)))),
      new Promise<void>((r) => signal.addEventListener('abort', (onAbort = () => r()), { once: true }))
    ])
    // a finished job must not leave a 100 s timer behind (it would keep the worker busy)
    clearTimeout(timer)
    if (onAbort) signal.removeEventListener('abort', onAbort)
    return row(j)
  })

  handle('lf.cancel', async (input) => {
    const j = jobs.get((input as { jobId: string }).jobId)
    if (!j || j.state !== 'running') return { ok: false }
    j.abort.abort()
    return { ok: true }
  })

  handle('lf.cache.clear', async (input) => {
    const ws = await localWorkspace(wsIdOf(input))
    return (await cacheFor(ws.path)).clear()
  })

  handle('lf.external', async (input) => {
    const ws = await localWorkspace(wsIdOf(input))
    const abs = resolvePath(ws, (input as { path: string }).path)
    if (!statSync(abs, { throwIfNoEntry: false })?.isFile()) throw new UserError('No such file.', 'invalid_params')
    if (RUNNABLE.test(abs)) throw new UserError('This file type can run code, so it is not opened from here.', 'not_permitted')
    // No shell: explorer.exe / open / xdg-open take the path as one argument. (`cmd /c start` would
    // parse the path again and expand %VARIABLES% in it.)
    const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [abs]] : process.platform === 'darwin' ? ['open', [abs]] : ['xdg-open', [abs]]
    await new Promise<void>((res) => execFile(cmd, args as string[], { windowsHide: true, timeout: 15000 }, () => res()))
    return { ok: true }
  })

  // ---------------------------------------------------------------------------------------------
  // Large Text viewer

  const docFor = async (token: string): Promise<{ doc: TextDoc; ptr: Pointer }> => {
    if (!/^[0-9a-f]{32}$/.test(token)) throw new UserError('This is not a Large File pointer.', 'invalid_params')
    const ptr = (await pointers())[token]
    if (!ptr) throw new UserError('This pointer is not registered on this computer. Open the file again from the Large Files panel.', 'not_permitted')
    let d = docs.get(token)
    if (!d) {
      const st = statSync(ptr.path, { throwIfNoEntry: false })
      if (!st?.isFile()) throw new UserError('The file this pointer names is gone.', 'action_failed')
      d = { doc: await TextDoc.open(ptr.path), used: Date.now() }
      docs.set(token, d)
      // keep at most 8 files open
      const lru = [...docs.entries()].sort((a, b) => a[1].used - b[1].used)
      while (docs.size > 8) {
        const [k, v] = lru.shift()!
        docs.delete(k)
        void v.doc.close()
      }
    }
    d.used = Date.now()
    return { doc: d.doc, ptr }
  }
  const info = (doc: TextDoc, ptr: Pointer): TextInfo => ({
    name: ptr.path.split(/[\\/]/).pop() ?? '',
    size: doc.size,
    encoding: doc.encoding,
    binary: doc.sniff.binary,
    mode: ptr.mode === 'hex' || doc.sniff.binary ? 'hex' : 'text',
    lines: doc.lineCount(),
    indexed: doc.state().indexed,
    done: doc.done
  })

  handle('lf.text.open', async (input, { panel }) => {
    const { token } = input as { token: string }
    const { doc, ptr } = await docFor(token)
    if (!doc.sniff.binary && ptr.mode === 'text') {
      // index in the background; the viewer hears progress
      let last = 0
      void doc
        .indexAll((s) => {
          const now = Date.now()
          if (now - last > 300 || s.done) {
            last = now
            orca.panels.post('lf.text.indexed', { token, lines: s.lines, indexed: s.indexed, done: s.done }, { panel: panel.id })
          }
        })
        .catch(() => {})
      await doc.indexMore(4 * MB)
    }
    return info(doc, ptr)
  })

  handle('lf.text.index', async (input) => {
    const { token, waitMs } = input as { token: string; waitMs?: number }
    const { doc, ptr } = await docFor(token)
    if (waitMs) await Promise.race([doc.indexAll(), new Promise((r) => setTimeout(r, Math.min(waitMs, 100000)))])
    return info(doc, ptr)
  })

  handle('lf.text.lines', async (input) => {
    const { token, start, count } = input as { token: string; start: number; count: number }
    const { doc } = await docFor(token)
    const lines = await doc.lines(Math.max(0, Math.floor(start)), Math.max(1, Math.min(2000, Math.floor(count))))
    return { lines, total: doc.lineCount(), done: doc.done }
  })

  handle('lf.text.search', async (input, { panel, signal }) => {
    const q = input as { token: string; searchId: string; text: string; regex?: boolean; caseSensitive?: boolean; from?: number; max?: number }
    const { doc } = await docFor(q.token)
    if (q.regex) {
      try {
        new RegExp(q.text)
      } catch (e) {
        throw new UserError(`Invalid regular expression: ${(e as Error).message}`, 'invalid_params')
      }
    }
    const ac = new AbortController()
    searches.set(q.searchId, ac)
    signal.addEventListener('abort', () => ac.abort(), { once: true })
    let lastPost = 0
    let pending: { n: number; text: string }[] = []
    try {
      const r = await doc.search(
        { text: q.text, regex: q.regex, caseSensitive: q.caseSensitive },
        q.from ?? 0,
        Math.min(q.max ?? 1000, 5000),
        (hits, scanned) => {
          pending.push(...hits)
          const now = Date.now()
          if (now - lastPost > 400 || pending.length > 200) {
            lastPost = now
            orca.panels.post('lf.text.hits', { searchId: q.searchId, hits: pending, scanned }, { panel: panel.id })
            pending = []
          }
        },
        ac.signal
      )
      if (pending.length) orca.panels.post('lf.text.hits', { searchId: q.searchId, hits: pending, scanned: r.scanned }, { panel: panel.id })
      return r
    } finally {
      searches.delete(q.searchId)
    }
  })

  handle('lf.text.cancel', async (input) => {
    const ac = searches.get((input as { searchId: string }).searchId)
    ac?.abort()
    return { ok: !!ac }
  })

  handle('lf.hex', async (input) => {
    const { token, offset, length } = input as { token: string; offset: number; length: number }
    const { doc } = await docFor(token)
    const off = Math.max(0, Math.min(doc.size, Math.floor(offset)))
    const b = await doc.bytes(off, Math.min(65536, Math.max(0, Math.floor(length))))
    return { offset: off, base64: b.toString('base64') }
  })

  // ---------------------------------------------------------------------------------------------
  // command: open the largest file of the focused workspace with its default engine

  orca.commands.register('largefile.openLargest', async (_args, { signal }) => {
    const scan = await startScan()
    signal.addEventListener('abort', () => scan.abort.abort(), { once: true })
    await scan.done
    if (scan.state !== 'done' || !lastScan) return `Large Files: the scan ${scan.state}${scan.error ? `: ${scan.error}` : ''}.`
    const first = lastScan.rows[0]
    if (!first) return `Large Files: nothing over ${(await settings()).thresholdMB} MB in this workspace. Open the Large Files panel to pick any file.`
    const j = await startOpen(first.path, first.engine)
    signal.addEventListener('abort', () => j.abort.abort(), { once: true })
    await j.done
    if (j.state === 'done') return `Large Files: opened ${first.name} (${engineById(first.engine)?.en}) → ${j.open}`
    return `Large Files: ${first.name} ${j.state}${j.error ? `: ${j.error}` : ''}`
  })
}

export function deactivate(): void {
  for (const a of running) a.abort()
  running.clear()
}
