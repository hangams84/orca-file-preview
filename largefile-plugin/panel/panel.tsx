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
import type { FileRow, JobRow, StateOut } from '../worker/protocol.ts'
import { formatBytes, isKo, strings } from './i18n.ts'

const state = atom<StateOut | null>(null)
const loadError = atom<string | null>(null)
const jobs = atom<Record<string, JobRow>>({})
const selected = atom<FileRow | null>(null)
const engine = atom<string>('')
const pathText = atom('largefile.path', '', { persist: 'workspace' })
const notice = atom<{ tone: 'danger' | 'success' | 'neutral'; text: string } | null>(null)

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
    const base = { ...ws(), path: row.path, engine: read(engine) || row.engine }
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
  const allJobs = Object.values(read(jobs)).sort((a, b) => b.started - a.started).slice(0, 6)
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
                  onChange={(v) => set(engine, v)}
                />
                <Row gap="xs" wrap>
                  <Button size="sm" icon="play" onPress={() => openSelected()}>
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
