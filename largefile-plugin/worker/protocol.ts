// The panel/viewer ↔ worker contract, declared once: panel/panel.tsx, viewer/main.ts and
// worker/main.ts all read it.
export {}

/** ROS bag engines: what the preview keeps (worker/lib/ros/rosbag.ts). */
export interface RosOptionsIn {
  mode: 'overview' | 'window'
  /** Topic names to keep; absent: all. */
  topics?: string[]
  /** Window in seconds from the bag start. */
  start?: number
  end?: number
}

export interface RosTopicRow {
  name: string
  type: string
  kind: 'image' | 'compressed' | 'cloud' | 'other'
  encoding: string
  count: number
  bytes: number
  hz: number
  start: number
  end: number
}

/** Source facts of a bag, shown before choosing a mode. */
export interface RosFactsOut {
  format: string
  files: number
  size: number
  compression: string
  indexed: boolean
  start: number
  end: number
  duration: number
  messages: number
  bytes: number
  notes: string[]
  topics: RosTopicRow[]
}

export interface ToolRow {
  id: string
  path: string
  version?: string
  source: 'setting' | 'path' | 'known'
}

export interface EngineRow {
  id: string
  available: boolean
  reason?: string
  en: string
  ko: string
}

export interface WorkspaceRow {
  id: string
  name: string
  /** False for SSH and other remote hosts: not supported yet. */
  local: boolean
  hostId: string | null
}

export interface FileRow {
  /** Workspace-relative path (scan results) or absolute path (path box). */
  path: string
  name: string
  size: number
  ext: string
  engines: EngineRow[]
  engine: string
}

export interface JobRow {
  id: string
  kind: 'scan' | 'derive' | 'inspect'
  name: string
  engine?: string
  state: 'running' | 'done' | 'failed' | 'cancelled'
  progress: number
  message?: string
  error?: string
  /** Done derive jobs: what was opened and facts about it. */
  open?: string
  cached?: boolean
  outputBytes?: number
  ms?: number
  info?: Record<string, unknown>
  started: number
}

export interface StateOut {
  workspace: WorkspaceRow | null
  tools: ToolRow[]
  cache: { entries: number; bytes: number; maxBytes: number } | null
  thresholdMB: number
  targetMB: number
  jobs: JobRow[]
  scan: { files: FileRow[]; visited: number; partial: boolean; ms: number; at: number } | null
}

export interface TextInfo {
  name: string
  size: number
  encoding: string
  binary: boolean
  mode: 'text' | 'hex'
  lines: number
  indexed: number
  done: boolean
}

export interface TextLineOut {
  n: number
  text: string
  cut?: number
}

declare module 'orca' {
  interface PluginRequests {
    // workspaceId (optional): a workspace from workspace.list; without it the focused one
    'lf.state': { input: { rescanTools?: boolean; workspaceId?: string }; output: StateOut }
    'lf.scan': { input: { workspaceId?: string }; output: { jobId: string } }
    'lf.plan': { input: { path: string; workspaceId?: string }; output: FileRow }
    'lf.open': { input: { path: string; engine?: string; from?: number; ros?: RosOptionsIn; workspaceId?: string }; output: { jobId: string } }
    // ROS bag engines: reads the bag's index and answers a job whose info.ros holds RosFactsOut
    'lf.ros.inspect': { input: { path: string; engine?: string; workspaceId?: string }; output: { jobId: string } }
    'lf.wait': { input: { jobId: string; timeoutMs?: number }; output: JobRow | null }
    'lf.cancel': { input: { jobId: string }; output: { ok: boolean } }
    'lf.external': { input: { path: string; workspaceId?: string }; output: { ok: boolean } }
    'lf.cache.clear': { input: { workspaceId?: string }; output: { removed: number; bytes: number } }
    'lf.text.open': { input: { token: string }; output: TextInfo }
    'lf.text.lines': { input: { token: string; start: number; count: number }; output: { lines: TextLineOut[]; total: number; done: boolean } }
    'lf.text.index': { input: { token: string; waitMs?: number }; output: TextInfo }
    'lf.text.search': { input: { token: string; searchId: string; text: string; regex?: boolean; caseSensitive?: boolean; from?: number; max?: number }; output: { hits: number; scanned: number; complete: boolean } }
    'lf.text.cancel': { input: { searchId: string }; output: { ok: boolean } }
    'lf.hex': { input: { token: string; offset: number; length: number }; output: { offset: number; base64: string } }
  }
  interface PluginPanelEvents {
    'lf.job': JobRow
    'lf.text.hits': { searchId: string; hits: TextLineOut[]; scanned: number }
    'lf.text.indexed': { token: string; lines: number; indexed: number; done: boolean }
  }
}
