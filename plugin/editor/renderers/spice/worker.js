// SPICE simulation off the main thread: ngspice 46 compiled to WebAssembly (vendor/ngspice/, BSD-3-Clause with
// LGPL parts, see its README) runs the prepared netlist in batch mode (`ngspice -b -r out.raw`), with PSpice
// compatibility (`set ngbehavior=psa`). ngspice keeps global state, so every run gets a fresh instance of the
// compiled module. Module worker; plain JavaScript, no transpile step.
//
// in:  { runs: [{ text, label }], files: [{ path, bytes: Uint8Array }], base: URL of vendor/ngspice/ }
// out: { progress: { run, of } }, then per run { result: { index, label, ok, raw: ArrayBuffer | null, log } },
//      then { done: true, engineMs } | { error: message }
import createNgspice from '../../../vendor/ngspice/ngspice.js'

const MAX_LOG_LINES = 4000
// ngspice probes the host's memory and process statistics, which WebAssembly does not have.
const NOISE = /^(fopen\("\/proc|Warning: can't find the initialization file spinit|Total DRAM available|DRAM currently available|Maximum ngspice program size|Current ngspice program size|Shared ngspice pages|Text \(code\) pages|Stack = |Library pages = |\s*$)/

let compiled = null

self.onmessage = async (e) => {
  const { runs, files, base } = e.data
  try {
    const t0 = Date.now()
    if (!compiled) {
      const res = await fetch(base + 'ngspice.wasm')
      if (!res.ok) throw new Error(`engine download failed: HTTP ${res.status}`)
      compiled = await WebAssembly.compile(await res.arrayBuffer())
    }
    const engineMs = Date.now() - t0
    for (let i = 0; i < runs.length; i++) {
      self.postMessage({ progress: { run: i, of: runs.length } })
      const r = await runOnce(runs[i].text, files)
      const transfer = r.raw ? [r.raw] : []
      self.postMessage({ result: { index: i, label: runs[i].label, ...r } }, transfer)
    }
    self.postMessage({ done: true, engineMs })
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) })
  }
}

async function runOnce(text, files) {
  const log = []
  let dropped = 0
  let skipNext = false
  const out = (s) => {
    if (skipNext) {
      skipNext = false
      return
    }
    // the echoed command line names the program file
    if (/^Note: ngspice start command line:/.test(s)) {
      skipNext = true
      return
    }
    if (NOISE.test(s)) return
    if (log.length < MAX_LOG_LINES) log.push(s)
    else dropped++
  }
  const ng = await createNgspice({
    instantiateWasm: (imports, ok) => {
      WebAssembly.instantiate(compiled, imports).then((inst) => ok(inst))
      return {}
    },
    print: out,
    printErr: out,
    noExitRuntime: true
  })
  const FS = ng.FS
  mkdirs(FS, '/fp/inc')
  // ngspice sizes in-memory results against the free memory it reads from /proc/meminfo (absent here);
  // report WebAssembly's 2 GB so .control scripts can keep their vectors
  try {
    mkdirs(FS, '/proc')
    FS.writeFile('/proc/meminfo', 'MemTotal:        2097152 kB\nMemFree:         2097152 kB\nMemAvailable:    2097152 kB\n')
  } catch {
    // read-only /proc: ngspice then works without the estimate
  }
  FS.chdir('/fp')
  FS.writeFile('/fp/.spiceinit', 'set ngbehavior=psa\nset filetype=binary\nset ngdebug=0\n')
  for (const f of files) {
    mkdirs(FS, f.path.slice(0, f.path.lastIndexOf('/')))
    FS.writeFile(f.path, f.bytes)
  }
  FS.writeFile('/fp/circuit.cir', text)
  let rc = 0
  try {
    // a .control script writes the raw file itself (prepareRuns adds `write` after each analysis); ngspice
    // refuses -r together with a script
    const script = /^\s*\.control\b/im.test(text)
    rc = ng.callMain(script ? ['-b', '/fp/circuit.cir'] : ['-b', '-r', '/fp/out.raw', '/fp/circuit.cir'])
  } catch (err) {
    // exit() inside ngspice, or an abort: the log says what happened
    const msg = String((err && err.message) || err)
    if (!/ExitStatus|exit\(/i.test(msg)) out(`(engine) ${msg}`)
    if (err && typeof err.status === 'number') rc = err.status
  }
  if (dropped) log.push(`… ${dropped} more lines`)
  let raw = null
  try {
    const b = FS.readFile('/fp/out.raw')
    raw = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
  } catch {
    raw = null
  }
  return { ok: rc === 0 && !!raw, raw, log: log.join('\n'), rc }
}

function mkdirs(FS, path) {
  let cur = ''
  for (const seg of path.split('/').filter(Boolean)) {
    cur += '/' + seg
    try {
      FS.mkdir(cur)
    } catch {
      // exists
    }
  }
}
