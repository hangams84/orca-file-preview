/** Runs an external engine: an argument array (never a shell string), a time limit, cancellation,
 *  and on either the whole process tree is killed (taskkill /T on Windows, the process group
 *  elsewhere), so a LibreOffice or Blender child never outlives the job. */
import { execFile, spawn } from 'node:child_process'
import { CancelledError, UserError } from './util.ts'

export interface RunOptions {
  cwd?: string
  timeoutMs: number
  signal?: AbortSignal
  env?: Record<string, string | undefined>
  /** Each line the program prints (stdout and stderr), for progress parsing. */
  onLine?: (line: string) => void
}

export interface RunResult {
  code: number | null
  /** The last 64 KiB of output, for error messages. */
  output: string
  ms: number
}

export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {})
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // already gone
      }
    }
  }
}

export function run(file: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new CancelledError())
    const t0 = Date.now()
    const child = spawn(file, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      windowsHide: true,
      shell: false,
      // own process group on POSIX so the whole tree can be killed
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let out = ''
    let partial = ''
    const take = (b: Buffer): void => {
      const s = b.toString('utf8')
      out = (out + s).slice(-65536)
      if (opts.onLine) {
        const lines = (partial + s).split(/\r?\n|\r/)
        partial = lines.pop() ?? ''
        for (const l of lines) if (l) opts.onLine(l)
      }
    }
    child.stdout?.on('data', take)
    child.stderr?.on('data', take)
    let why: 'timeout' | 'cancel' | null = null
    const stop = (reason: 'timeout' | 'cancel'): void => {
      why ??= reason
      if (child.pid) killTree(child.pid)
    }
    const timer = setTimeout(() => stop('timeout'), opts.timeoutMs)
    const onAbort = (): void => stop('cancel')
    opts.signal?.addEventListener('abort', onAbort, { once: true })
    child.on('error', (e) => {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      reject(new UserError(`${file} could not start: ${e.message}`))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      if (why === 'cancel') return reject(new CancelledError())
      if (why === 'timeout') return reject(new UserError(`The engine took longer than ${Math.round(opts.timeoutMs / 1000)} s and was stopped.`, 'timeout'))
      resolve({ code, output: out, ms: Date.now() - t0 })
    })
  })
}

/** First line of `file args` output, or null when it does not run within `timeoutMs`. */
export function firstLine(file: string, args: string[], timeoutMs = 20000): Promise<string | null> {
  return run(file, args, { timeoutMs })
    .then((r) => (r.code === 0 || r.output.trim() ? r.output.trim().split(/\r?\n/).find((l) => l.trim()) ?? '' : null))
    .catch(() => null)
}
