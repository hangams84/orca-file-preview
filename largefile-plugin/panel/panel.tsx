// The "Large Files" sidebar panel: lists files over the threshold in the focused workspace, opens
// any file through an engine (the worker derives a preview and opens it in a tab), shows jobs with
// progress and cancel, the detected engines and the preview cache.
import {
  atom,
  Badge,
  Button,
  Callout,
  Card,
  Collapsible,
  EmptyState,
  env,
  Heading,
  IconButton,
  Input,
  KeyValue,
  plugin,
  Progress,
  RadioGroup,
  read,
  Row,
  Select,
  Separator,
  set,
  Spinner,
  Stack,
  Table,
  Text,
  update,
  type PanelContext
} from 'orca'
import '../worker/protocol.ts'
import type { FileRow, JobRow, RosFactsOut, RosOptionsIn, StateOut } from '../worker/protocol.ts'
import { formatBytes, isKo, strings } from './i18n.ts'

const state = atom<StateOut | null>(null)
const loadError = atom<string | null>(null)
const jobs = atom<Record<string, JobRow>>({})
const selected = atom<FileRow | null>(null)
const engine = atom<string>('')
const pathText = atom('largefile.path', '', { persist: 'workspace' })
const notice = atom<{ tone: 'danger' | 'success' | 'neutral'; text: string } | null>(null)

// ROS bags: the facts of the selected bag, then mode, topics and window
const rosFacts = atom<{ key: string; facts: RosFactsOut } | null>(null)
const rosJob = atom<string | null>(null)
const rosMode = atom<'overview' | 'window'>('overview')
const rosTopics = atom<string[]>([])
const rosUnit = atom<'s' | '%'>('s')
const rosStart = atom('0')
const rosEnd = atom('')
const isRosEngine = (e: string): boolean => e === 'rosbag' || e === 'rosbag-folder'

/** The workspace this panel shows: requests name it, so a job stays there if the person switches. */
const ws = (): { workspaceId: string } | Record<string, never> => {
  const id = read(state)?.workspace?.id
  return id ? { workspaceId: id } : {}
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

async function refresh(rescanTools = false): Promise<void> {
  try {
    const s = await plugin.request('lf.state', { rescanTools }, { timeoutMs: 60000 })
    set(state, s)
    set(loadError, null)
    update(jobs, (j) => {
      const next = { ...j }
      for (const r of s.jobs) next[r.id] = r
      return next
    })
  } catch (e) {
    set(loadError, msg(e))
  }
}

/** Follows a job until it ends; each wait keeps the worker busy so it is not stopped as idle. */
async function follow(jobId: string): Promise<JobRow | null> {
  for (;;) {
    let r: JobRow | null
    try {
      r = await plugin.request('lf.wait', { jobId, timeoutMs: 100000 }, { timeoutMs: 120000 })
    } catch (e) {
      if ((e as { code?: string }).code === 'timeout') continue
      set(notice, { tone: 'danger', text: msg(e) })
      return null
    }
    if (!r) return null
    update(jobs, (j) => ({ ...j, [r!.id]: r! }))
    if (r.state !== 'running') return r
  }
}

async function scan(): Promise<void> {
  set(notice, null)
  try {
    const { jobId } = await plugin.request('lf.scan', ws())
    await follow(jobId)
    await refresh()
  } catch (e) {
    set(notice, { tone: 'danger', text: msg(e) })
  }
}

async function choose(row: FileRow): Promise<void> {
  set(selected, row)
  set(engine, row.engine)
  if (isRosEngine(row.engine)) void inspectRos()
}

async function pickEngine(v: string): Promise<void> {
  set(engine, v)
  if (isRosEngine(v)) void inspectRos()
}

/** Reads the selected bag's facts (a job: unindexed bags are scanned) unless they are shown already. */
async function inspectRos(): Promise<void> {
  const row = read(selected)
  const eng = read(engine) || row?.engine || ''
  if (!row || !isRosEngine(eng)) return
  const key = `${row.path}\u0000${eng}`
  if (read(rosFacts)?.key === key) return
  set(rosFacts, null)
  try {
    const { jobId } = await plugin.request('lf.ros.inspect', { ...ws(), path: row.path, engine: eng })
    set(rosJob, jobId)
    const r = await follow(jobId)
    if (read(rosJob) !== jobId) return
    set(rosJob, null)
    if (r?.state === 'failed') set(notice, { tone: 'danger', text: r.error ?? 'failed' })
    const facts = r?.info?.['ros'] as RosFactsOut | undefined
    if (r?.state === 'done' && facts) {
      set(rosFacts, { key, facts })
      set(rosTopics, facts.topics.filter((x) => x.count > 0).map((x) => x.name))
      set(rosStart, '0')
      set(rosEnd, read(rosUnit) === '%' ? '10' : String(Math.min(Math.round(facts.duration * 10) / 10, 60)))
    }
  } catch (e) {
    set(rosJob, null)
    set(notice, { tone: 'danger', text: msg(e) })
  }
}

/** The window in seconds from the bag start, from the inputs and their unit. */
function rosWindow(f: RosFactsOut): [number, number] {
  const k = read(rosUnit) === '%' ? f.duration / 100 : 1
  const a = Number(read(rosStart).replace(',', '.'))
  const b = Number(read(rosEnd).replace(',', '.'))
  const s = Math.max(0, Math.min(f.duration, (Number.isFinite(a) ? a : 0) * k))
  const e = Math.max(0, Math.min(f.duration, (Number.isFinite(b) && read(rosEnd).trim() ? b : f.duration / k) * k))
  return [Math.round(s * 10) / 10, Math.round(e * 10) / 10]
}

/** Data bytes of the checked topics within [a, b] seconds (each topic at its average rate). */
function windowBytes(f: RosFactsOut, topics: string[], a: number, b: number): number {
  let est = 0
  for (const t of f.topics) {
    if (!topics.includes(t.name) || !t.count) continue
    const span = t.end - t.start
    const overlap = Math.max(0, Math.min(b, t.end) - Math.max(a, t.start))
    est += span > 0 ? (t.bytes * overlap) / span : t.start >= a && t.start <= b ? t.bytes : 0
  }
  return est
}

function rosOptions(): RosOptionsIn | undefined {
  const f = read(rosFacts)?.facts
  if (!f) return undefined
  const all = f.topics.filter((x) => x.count > 0).map((x) => x.name)
  const sel = read(rosTopics)
  const base: RosOptionsIn = { mode: read(rosMode) }
  if (sel.length < all.length) base.topics = [...sel]
  if (base.mode === 'window') {
    const [a, b] = rosWindow(f)
    base.start = a
    base.end = b
  }
  return base
}

async function inspect(): Promise<void> {
  const p = read(pathText).trim().replace(/^"(.*)"$/, '$1')
  if (!p) return
  set(notice, null)
  try {
    await choose(await plugin.request('lf.plan', { ...ws(), path: p }, { timeoutMs: 60000 }))
  } catch (e) {
    set(notice, { tone: 'danger', text: msg(e) })
  }
}

async function openSelected(from?: number): Promise<void> {
  const row = read(selected)
  if (!row) return
  set(notice, null)
  try {
    // undefined is not JSON: leave `from` out unless a range is asked for
    const eng = read(engine) || row.engine
    const ros = isRosEngine(eng) ? rosOptions() : undefined
    const base = { ...ws(), path: row.path, engine: eng, ...(ros ? { ros } : {}) }
    const input = from === undefined ? base : { ...base, from }
    const { jobId } = await plugin.request('lf.open', input)
    const r = await follow(jobId)
    if (r?.state === 'failed') set(notice, { tone: 'danger', text: r.error ?? 'failed' })
    await refresh()
  } catch (e) {
    set(notice, { tone: 'danger', text: msg(e) })
  }
}

async function openExternal(): Promise<void> {
  const row = read(selected)
  if (!row) return
  try {
    await plugin.request('lf.external', { ...ws(), path: row.path })
  } catch (e) {
    set(notice, { tone: 'danger', text: msg(e) })
  }
}

async function cancel(jobId: string): Promise<void> {
  await plugin.request('lf.cancel', { jobId }).catch(() => {})
}

async function clearCache(): Promise<void> {
  try {
    const r = await plugin.request('lf.cache.clear', ws())
    set(notice, { tone: 'success', text: strings(env.locale).cleared(r.removed) })
    await refresh()
  } catch (e) {
    set(notice, { tone: 'danger', text: msg(e) })
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('lf.job', (j) => update(jobs, (all) => ({ ...all, [j.id]: j }))))
  void refresh()
}

const fmtS = (x: number): string => (Number.isInteger(x) ? String(x) : x.toFixed(1))

interface RosTopicReport {
  name: string
  outType?: string
  kept: number
  of: number
  srcHz: number
  outHz: number
  all: boolean
  from?: string
  to?: string
  failed?: number
}

/** The overview report: per topic what was kept and how it was changed. */
function RosReport({ info }: { info: Record<string, unknown> }) {
  const t = strings(env.locale)
  const r = info['ros'] as { mode: string; window?: [number, number]; topics: RosTopicReport[]; compression: string } | undefined
  if (!r) return null
  return (
    <Collapsible title={t.rosReport} description={r.window ? t.rosWindowDone(fmtS(r.window[0]), fmtS(r.window[1])) : `${r.topics.length} · ${r.compression}`}>
      <Stack gap="xs">
        {r.topics.map((x) => (
          <Text size="xs">
            {[
              x.name,
              x.all ? t.rosAllKept : t.rosKept(x.kept, x.of),
              !x.all && x.srcHz ? `${x.srcHz.toFixed(x.srcHz < 10 ? 1 : 0)} → ${x.outHz.toFixed(x.outHz < 10 ? 2 : 0)} Hz` : '',
              x.to ? `${x.from ?? ''} → ${x.to}` : '',
              x.outType ? x.outType : '',
              x.failed ? t.rosFailed(x.failed) : ''
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ))}
      </Stack>
    </Collapsible>
  )
}

/** The ROS bag part of the selected file's card: facts, topics, mode and window. */
function RosSection({ budgetMB }: { budgetMB: number }) {
  const t = strings(env.locale)
  const job = read(rosJob)
  const all = read(jobs)
  const f = read(rosFacts)?.facts
  if (!f) {
    const j = job ? all[job] : undefined
    return job ? (
      <Progress label={j?.message ?? t.rosReading} value={j ? Math.round(j.progress * 100) : undefined} />
    ) : (
      <Button size="sm" variant="outline" icon="search" onPress={inspectRos}>
        {t.rosRead}
      </Button>
    )
  }
  const sel = read(rosTopics)
  const mode = read(rosMode)
  const budget = budgetMB * 1024 * 1024
  const selBytes = f.topics.filter((x) => sel.includes(x.name)).reduce((a, x) => a + x.bytes, 0)
  const [a, b] = rosWindow(f)
  const est = windowBytes(f, sel, a, b)
  const rate = est / Math.max(1e-6, b - a)
  return (
    <Stack gap="sm">
      <KeyValue
        items={[
          { label: t.rosFormat, value: f.format },
          ...(f.files > 1 ? [{ label: t.rosFiles, value: String(f.files) }] : []),
          { label: t.rosDuration, value: `${f.duration.toFixed(1)} s` },
          { label: t.rosMessages, value: f.messages.toLocaleString('en') },
          { label: t.rosSize, value: formatBytes(f.size) },
          { label: t.rosCompression, value: f.compression },
          { label: t.rosIndex, value: f.indexed ? t.rosIndexed : t.rosScanned }
        ]}
      />
      {f.notes.map((n) => (
        <Text size="xs" muted>
          {n}
        </Text>
      ))}
      <Table
        label={t.rosTopics}
        columns={[
          { key: 'topic', label: t.colTopic },
          { key: 'type', label: t.colMsgType, hideBelow: 'sm' },
          { key: 'count', label: t.colCount, align: 'end' },
          { key: 'rate', label: t.colRate, align: 'end', hideBelow: 'md' },
          { key: 'bytes', label: t.colBytes, align: 'end' }
        ]}
        rows={f.topics.map((x) => ({
          key: x.name,
          disabled: x.count === 0,
          cells: { topic: x.name, type: x.type, count: x.count.toLocaleString('en'), rate: x.hz ? `${x.hz.toFixed(x.hz < 10 ? 1 : 0)} Hz` : '—', bytes: formatBytes(x.bytes) }
        }))}
        selectionMode="multiple"
        selected={sel}
        onSelectionChange={({ keys }) => set(rosTopics, keys)}
        maxHeight="md"
      />
      <Text size="xs" muted>
        {t.rosChecked(sel.length, f.topics.length, formatBytes(selBytes))}
      </Text>
      <RadioGroup
        label={t.rosMode}
        value={mode}
        options={[
          { value: 'overview', label: t.rosOverview, description: t.rosOverviewHint },
          { value: 'window', label: t.rosWindow, description: t.rosWindowHint }
        ]}
        onChange={(v) => set(rosMode, v === 'window' ? 'window' : 'overview')}
      />
      {mode === 'window' ? (
        <Stack gap="xs">
          <Row gap="xs" align="end" wrap>
            <Input label={t.rosStart} value={read(rosStart)} onChange={(v) => set(rosStart, v)} />
            <Input label={t.rosEnd} value={read(rosEnd)} onChange={(v) => set(rosEnd, v)} />
            <Select
              label={t.rosUnit}
              value={read(rosUnit)}
              options={[
                { value: 's', label: t.rosSeconds },
                { value: '%', label: t.rosPercent }
              ]}
              onChange={(v) => set(rosUnit, v === '%' ? '%' : 's')}
            />
          </Row>
          <Text size="xs" muted>
            {t.rosWindowEst(fmtS(a), fmtS(b), formatBytes(est))}
          </Text>
          {est > budget ? (
            <Callout tone="warning" icon="warning">
              {t.rosWindowOver(budgetMB, (budget / Math.max(1, rate)).toFixed(1))}
            </Callout>
          ) : null}
        </Stack>
      ) : (
        <Text size="xs" muted>
          {selBytes <= budget * 0.9 ? t.rosFits(budgetMB) : t.rosReduce(budgetMB)}
        </Text>
      )}
    </Stack>
  )
}

function JobLine({ j }: { j: JobRow }) {
  const t = strings(env.locale)
  const pages = j.info && typeof j.info['pages'] === 'number' ? (j.info as { pages: number; from: number; to: number }) : null
  return (
    <Stack gap="xs">
      <Row justify="between" gap="xs">
        <Text size="sm" weight="medium" truncate>
          {j.kind === 'scan' ? `${t.scan}: ${j.name}` : j.name}
        </Text>
        {j.state === 'running' ? (
          <IconButton icon="stop" label={t.cancel} size="xs" variant="ghost" onPress={() => cancel(j.id)} />
        ) : (
          <Badge tone={j.state === 'done' ? 'success' : j.state === 'failed' ? 'danger' : 'neutral'}>
            {j.state === 'done' ? (j.kind === 'scan' ? '✓' : t.opened) : j.state === 'failed' ? t.failed : t.cancelled}
          </Badge>
        )}
      </Row>
      {j.state === 'running' ? <Progress label={j.message ?? j.name} value={j.kind === 'scan' ? undefined : Math.round(j.progress * 100)} /> : null}
      {j.state === 'done' && j.kind === 'derive' ? (
        <Text size="xs" muted>
          {[j.open, j.outputBytes ? formatBytes(j.outputBytes) : '', j.ms !== undefined ? `${(j.ms / 1000).toFixed(1)} s` : '', j.cached ? t.fromCache : ''].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
      {j.state === 'done' && j.kind === 'scan' && j.message ? (
        <Text size="xs" muted>
          {j.message}
        </Text>
      ) : null}
      {j.state === 'done' && j.kind === 'derive' && j.info?.['ros'] ? <RosReport info={j.info} /> : null}
      {pages && j.state === 'done' ? (
        <Text size="xs" muted>
          {t.pages(pages.from + 1, pages.to, pages.pages)}
        </Text>
      ) : null}
      {j.state === 'failed' && j.error ? (
        <Text size="xs" tone="danger">
          {j.error}
        </Text>
      ) : null}
    </Stack>
  )
}

export default function Panel() {
  const t = strings(env.locale)
  const ko = isKo(env.locale)
  const s = read(state)
  const err = read(loadError)
  const sel = read(selected)
  const eng = read(engine)
  const note = read(notice)
  const allJobs = Object.values(read(jobs)).filter((j) => j.kind !== 'inspect').sort((a, b) => b.started - a.started).slice(0, 6)
  const scanning = allJobs.some((j) => j.kind === 'scan' && j.state === 'running')
  if (!s)
    return err ? (
      <Callout tone="danger" title={t.error}>
        {err}
      </Callout>
    ) : (
      <Spinner label={t.title} />
    )
  if (!s.workspace) return <EmptyState icon="folder" title={t.noWorkspace} description={t.noWorkspaceHint} />
  const ws = s.workspace
  const lastDone = sel ? allJobs.find((j) => j.kind === 'derive' && j.name === sel.name && j.state === 'done' && j.info && typeof j.info['pages'] === 'number') : undefined
  const pages = lastDone?.info as { pages: number; from: number; to: number } | undefined
  return (
    <Stack gap="md">
      <Row justify="between">
        <Heading level={2}>{t.title}</Heading>
        <Badge tone="neutral">{ws.name}</Badge>
      </Row>
      {!ws.local ? (
        <Callout tone="warning" title={t.remote} icon="warning">
          {t.remoteHint}
        </Callout>
      ) : null}
      {note ? (
        <Callout tone={note.tone === 'neutral' ? 'neutral' : note.tone} icon={note.tone === 'danger' ? 'error' : 'info'}>
          {note.text}
        </Callout>
      ) : null}
      {ws.local ? (
        <Stack gap="sm">
          <Row justify="between" gap="sm">
            <Text weight="semibold">{t.over(s.thresholdMB)}</Text>
            <Button size="sm" icon="search" disabled={scanning} onPress={scan}>
              {scanning ? t.scanning : s.scan ? t.rescan : t.scan}
            </Button>
          </Row>
          {s.scan && s.scan.partial ? <Text size="xs" tone="warning">{t.partial}</Text> : null}
          {!s.scan ? (
            <EmptyState icon="search" title={t.notScanned} description={t.notScannedHint} />
          ) : s.scan.files.length === 0 ? (
            <EmptyState icon="check" title={t.noneFound(s.thresholdMB)} description={t.noneFoundHint} />
          ) : (
            <Table
              label={t.over(s.thresholdMB)}
              columns={[
                { key: 'name', label: t.colName },
                { key: 'size', label: t.colSize, align: 'end' },
                { key: 'type', label: t.colType, hideBelow: 'sm' },
                { key: 'engine', label: t.colEngine, hideBelow: 'md' }
              ]}
              rows={s.scan.files.map((f) => {
                const e = f.engines.find((x) => x.id === f.engine)
                return { key: f.path, cells: { name: f.path, size: formatBytes(f.size), type: f.ext ? `.${f.ext}` : '—', engine: e ? (ko ? e.ko : e.en) : f.engine } }
              })}
              selectionMode="single"
              selected={sel ? [sel.path] : []}
              onSelectionChange={({ keys }) => {
                const f = s.scan?.files.find((x) => x.path === keys[0])
                if (f) void choose(f)
              }}
              onRowAction={({ key }) => {
                const f = s.scan?.files.find((x) => x.path === key)
                if (f) void choose(f).then(() => openSelected())
              }}
              maxHeight="md"
            />
          )}
          <Row gap="xs" align="end">
            <Input label={t.pathLabel} placeholder={t.pathHint} value={read(pathText)} onChange={(v) => set(pathText, v)} onSubmit={() => void inspect()} />
            <Button size="sm" variant="outline" onPress={inspect}>
              {t.inspect}
            </Button>
          </Row>
          {sel ? (
            <Card title={sel.name} description={`${formatBytes(sel.size)} · ${sel.path}`}>
              <Stack gap="sm">
                <Select
                  label={t.engine}
                  value={eng || sel.engine}
                  options={sel.engines.map((e) => ({ value: e.id, label: `${ko ? e.ko : e.en}${e.available ? '' : ` (${t.unavailable}: ${e.reason})`}`, disabled: !e.available }))}
                  onChange={(v) => void pickEngine(v)}
                />
                {isRosEngine(eng || sel.engine) ? <RosSection budgetMB={s.targetMB} /> : null}
                <Row gap="xs" wrap>
                  <Button size="sm" icon="play" disabled={isRosEngine(eng || sel.engine) && (!read(rosFacts) || !read(rosTopics).length)} onPress={() => openSelected()}>
                    {t.open}
                  </Button>
                  <Button size="sm" variant="outline" icon="open-external" tooltip={t.externalHint} onPress={openExternal}>
                    {t.external}
                  </Button>
                </Row>
                {pages && (eng === 'pdf-split' || eng === 'libreoffice') ? (
                  <Row gap="xs" wrap>
                    <Text size="xs" muted>
                      {t.pages(pages.from + 1, pages.to, pages.pages)}
                    </Text>
                    <Button size="xs" variant="ghost" disabled={pages.from <= 0} onPress={() => openSelected(Math.max(0, pages.from - (pages.to - pages.from)))}>
                      {t.prevRange}
                    </Button>
                    <Button size="xs" variant="ghost" disabled={pages.to >= pages.pages} onPress={() => openSelected(pages.to)}>
                      {t.nextRange}
                    </Button>
                  </Row>
                ) : null}
              </Stack>
            </Card>
          ) : null}
        </Stack>
      ) : null}
      {allJobs.length ? (
        <Stack gap="sm">
          <Separator />
          <Text weight="semibold">{t.jobs}</Text>
          {allJobs.map((j) => (
            <JobLine j={j} />
          ))}
        </Stack>
      ) : null}
      <Separator />
      <Collapsible title={t.engines} description={s.tools.map((x) => x.id).join(', ') || '—'}>
        <Stack gap="sm">
          {s.tools.length ? (
            <KeyValue items={s.tools.map((x) => ({ label: x.id, value: `${x.version ?? ''} — ${x.path}` }))} />
          ) : (
            <Text size="sm" muted>
              {t.enginesNone}
            </Text>
          )}
          <Button size="xs" variant="ghost" icon="refresh" onPress={() => refresh(true)}>
            {t.redetect}
          </Button>
        </Stack>
      </Collapsible>
      {s.cache ? (
        <Row justify="between" gap="sm" wrap>
          <Text size="xs" muted>
            {t.cacheLine(s.cache.entries, formatBytes(s.cache.bytes), formatBytes(s.cache.maxBytes))}
          </Text>
          <Button size="xs" variant="outline" icon="delete" disabled={!s.cache.entries} onPress={clearCache}>
            {t.clear}
          </Button>
        </Row>
      ) : null}
      <Text size="xs" muted>
        {t.trust}
      </Text>
    </Stack>
  )
}
