// Large Text viewer: a custom editor on a pointer file (.lfview) the worker wrote. The file itself
// never enters this frame: the worker serves pages of lines (or bytes for the hex view) on request,
// so a 5 GB log scrolls like a small one. Read-only.
import '../worker/protocol.ts'
import type { TextInfo, TextLineOut } from '../worker/protocol.ts'
import { parseCsvLine, sniffDelimiter } from './csv.ts'

const ko = /^ko\b/i.test(orca.locale ?? '')
const T = ko
  ? { lines: '줄', indexing: '색인 중', search: '검색', regex: '정규식', match: '대소문자', go: '이동', goHint: '줄 번호 또는 50%', cancel: '취소', text: '텍스트', table: '표', hex: '16진수', hits: '결과', none: '결과 없음', bad: '대용량 파일 포인터가 아닙니다.', cut: '바이트 생략', searching: '검색 중', more: '첫 결과만 표시' }
  : { lines: 'lines', indexing: 'indexing', search: 'Search', regex: 'Regex', match: 'Match case', go: 'Go', goHint: 'Line number or 50%', cancel: 'Cancel', text: 'Text', table: 'Table', hex: 'Hex', hits: 'hits', none: 'No match', bad: 'This is not a Large File pointer.', cut: 'bytes not shown', searching: 'Searching', more: 'showing the first hits' }

const LH = 18
const PAGE = 200
const HEX_ROWS_PER_CHUNK = 4096

const css = `
:root { color-scheme: light dark; }
html, body { margin: 0; height: 100%; background: var(--orca-background, #fff); color: var(--orca-foreground, #222); font-family: var(--orca-font-sans, system-ui, sans-serif); font-size: 13px; overflow: hidden; }
.bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #ddd); background: var(--orca-card, #fafafa); }
.bar .name { font-weight: 600; max-width: 30ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar .meta { color: var(--orca-muted-foreground, #777); font-size: 12px; }
.bar .grow { flex: 1; }
input, button, select { font: inherit; font-size: 12px; color: inherit; background: var(--orca-background, #fff); border: 1px solid var(--orca-input, #ccc); border-radius: calc(var(--orca-radius, 6px) - 2px); padding: 3px 6px; }
button { cursor: pointer; background: var(--orca-secondary, #eee); color: var(--orca-secondary-foreground, inherit); }
button.on { background: var(--orca-primary, #333); color: var(--orca-primary-foreground, #fff); }
input:focus, button:focus-visible { outline: 2px solid var(--orca-ring, #69f); outline-offset: -1px; }
label { display: inline-flex; gap: 3px; align-items: center; font-size: 12px; }
.main { position: absolute; top: var(--bar, 40px); left: 0; right: 0; bottom: 0; display: flex; }
.view { position: relative; flex: 1; overflow-x: auto; overflow-y: hidden; font-family: var(--orca-font-mono, ui-monospace, monospace); font-size: 12px; }
.rows { position: absolute; top: 0; left: 0; min-width: 100%; }
.row { height: ${LH}px; line-height: ${LH}px; white-space: pre; display: flex; }
.row .n { position: sticky; left: 0; flex: none; width: var(--gutter, 7ch); padding-right: 8px; text-align: right; color: var(--orca-muted-foreground, #999); background: var(--orca-background, #fff); user-select: none; }
.row .t { padding-left: 6px; }
.row.hit .t { background: color-mix(in srgb, var(--orca-primary, #fc0) 18%, transparent); }
.row .cut { color: var(--orca-muted-foreground, #999); font-style: italic; }
.row.head { position: sticky; top: 0; z-index: 2; font-weight: 600; background: var(--orca-card, #f4f4f4); border-bottom: 1px solid var(--orca-border, #ddd); }
.cell { flex: none; width: var(--cw, 160px); overflow: hidden; text-overflow: ellipsis; padding: 0 6px; border-right: 1px solid var(--orca-border, #e3e3e3); }
.track { position: relative; width: 14px; flex: none; background: var(--orca-muted, #f0f0f0); border-left: 1px solid var(--orca-border, #ddd); }
.thumb { position: absolute; left: 2px; right: 2px; min-height: 24px; border-radius: 5px; background: var(--orca-muted-foreground, #aaa); opacity: .55; }
.thumb:hover, .thumb.drag { opacity: .85; }
.hits { width: min(40%, 420px); flex: none; overflow: auto; border-left: 1px solid var(--orca-border, #ddd); background: var(--orca-card, #fafafa); font-family: var(--orca-font-mono, monospace); font-size: 12px; display: none; }
.hits.show { display: block; }
.hits .h { padding: 2px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.hits .h:hover { background: var(--orca-accent, #eef); }
.hits .h b { color: var(--orca-muted-foreground, #888); font-weight: normal; margin-right: 6px; }
.hits .sum { padding: 6px 8px; font-family: var(--orca-font-sans, sans-serif); color: var(--orca-muted-foreground, #777); position: sticky; top: 0; background: var(--orca-card, #fafafa); border-bottom: 1px solid var(--orca-border, #ddd); }
.msg { padding: 24px; color: var(--orca-muted-foreground, #777); }
.hx .o { color: var(--orca-muted-foreground, #999); margin-right: 12px; }
.hx .a { margin-left: 12px; color: var(--orca-muted-foreground, #777); }
`

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  if (text !== undefined) e.textContent = text
  return e
}

const fmt = (n: number): string => n.toLocaleString(ko ? 'ko-KR' : 'en-US')
const bytes = (n: number): string => (n >= 1 << 30 ? `${(n / 2 ** 30).toFixed(2)} GB` : n >= 1 << 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : `${fmt(n)} B`)

async function main(): Promise<void> {
  const style = el('style')
  style.textContent = css
  document.head.appendChild(style)
  const doc = await orca.document!.get()
  let ptr: { token?: string; mode?: string } = {}
  try {
    ptr = JSON.parse(doc.content.kind === 'text' ? doc.content.text : '{}')
  } catch {
    // not JSON
  }
  if (!ptr.token) {
    document.body.appendChild(el('div', { class: 'msg' }, T.bad))
    return
  }
  const token = ptr.token
  let info: TextInfo
  try {
    info = await orca.plugin.request('lf.text.open', { token }, { timeoutMs: 120000 })
  } catch (e) {
    document.body.appendChild(el('div', { class: 'msg' }, (e as Error).message))
    return
  }
  new Viewer(token, info)
}

type Mode = 'text' | 'table' | 'hex'

class Viewer {
  top = 0
  total: number
  done: boolean
  mode: Mode
  pages = new Map<number, Promise<TextLineOut[]> | TextLineOut[]>()
  hexChunks = new Map<number, Promise<Uint8Array> | Uint8Array>()
  hits = new Set<number>()
  searchId = ''
  delimiter = ','
  header: string[] | null = null
  rendering = false
  bar = el('div', { class: 'bar' })
  meta = el('span', { class: 'meta' })
  view = el('div', { class: 'view', tabindex: '0' })
  rows = el('div', { class: 'rows' })
  track = el('div', { class: 'track' })
  thumb = el('div', { class: 'thumb' })
  hitsBox = el('div', { class: 'hits' })

  constructor(readonly token: string, readonly info: TextInfo) {
    this.total = info.lines
    this.done = info.done
    this.mode = info.mode === 'hex' ? 'hex' : /\.(csv|tsv|psv)$/i.test(info.name) ? 'table' : 'text'
    this.build()
    orca.plugin.on('lf.text.indexed', (p) => {
      if (p.token !== this.token) return
      this.total = p.lines
      this.done = p.done
      this.updateMeta()
      this.render()
    })
    orca.plugin.on('lf.text.hits', (p) => {
      if (p.searchId !== this.searchId) return
      this.addHits(p.hits, p.scanned)
    })
    new ResizeObserver(() => this.render()).observe(this.view)
    if (this.mode === 'table') void this.initTable()
    this.render()
  }

  get rowCount(): number {
    return this.mode === 'hex' ? Math.ceil(this.info.size / 16) : this.total
  }
  get visible(): number {
    return Math.max(1, Math.floor(this.view.clientHeight / LH) - (this.mode === 'table' ? 1 : 0))
  }

  build(): void {
    const name = el('span', { class: 'name', title: this.info.name }, this.info.name)
    this.bar.append(name, this.meta, el('span', { class: 'grow' }))
    const modes: Mode[] = this.info.binary ? ['hex'] : ['text', 'table', 'hex']
    const modeBtns = modes.map((m) => {
      const b = el('button', { type: 'button' }, m === 'text' ? T.text : m === 'table' ? T.table : T.hex)
      b.onclick = () => {
        this.mode = m
        this.top = 0
        modeBtns.forEach((x, i) => x.classList.toggle('on', modes[i] === m))
        if (m === 'table') void this.initTable()
        this.render()
      }
      b.classList.toggle('on', m === this.mode)
      return b
    })
    const go = el('input', { type: 'text', placeholder: T.goHint, size: '12', 'aria-label': T.go })
    go.onkeydown = (e) => {
      if (e.key !== 'Enter') return
      const v = go.value.trim()
      const pct = /^(\d+(?:\.\d+)?)\s*%$/.exec(v)
      if (pct) this.scrollTo(Math.floor((this.rowCount * Math.min(100, +pct[1])) / 100))
      else if (/^\d+$/.test(v)) this.scrollTo(this.mode === 'hex' ? Math.floor(+v / 16) : Math.max(0, +v - 1))
      else if (/^0x[0-9a-f]+$/i.test(v)) this.scrollTo(Math.floor(parseInt(v, 16) / 16))
    }
    const q = el('input', { type: 'search', placeholder: T.search, size: '18', 'aria-label': T.search })
    const re = el('input', { type: 'checkbox' })
    const cs = el('input', { type: 'checkbox' })
    const reL = el('label')
    reL.append(re, T.regex)
    const csL = el('label')
    csL.append(cs, T.match)
    const stop = el('button', { type: 'button' }, T.cancel)
    stop.onclick = () => this.cancelSearch()
    q.onkeydown = (e) => {
      if (e.key === 'Enter' && q.value) void this.search(q.value, re.checked, cs.checked)
      if (e.key === 'Escape') this.cancelSearch()
    }
    if (!this.info.binary) this.bar.append(go, q, reL, csL, stop)
    else this.bar.append(go)
    this.bar.append(...modeBtns)
    document.body.append(this.bar)
    const mainEl = el('div', { class: 'main' })
    this.view.append(this.rows)
    this.track.append(this.thumb)
    mainEl.append(this.view, this.track, this.hitsBox)
    document.body.append(mainEl)
    new ResizeObserver(() => document.documentElement.style.setProperty('--bar', `${this.bar.offsetHeight}px`)).observe(this.bar)
    this.updateMeta()
    this.view.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return
      e.preventDefault()
      this.scrollTo(this.top + Math.round(e.deltaY / (e.deltaMode === 1 ? 1 : LH)) * (e.deltaMode === 1 ? 1 : 1))
    }, { passive: false })
    this.view.addEventListener('keydown', (e) => {
      const k: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: this.visible - 1, PageUp: -(this.visible - 1) }
      if (k[e.key]) this.scrollTo(this.top + k[e.key])
      else if (e.key === 'Home') this.scrollTo(0)
      else if (e.key === 'End') this.scrollTo(this.rowCount)
      else if ((e.ctrlKey || e.metaKey) && e.key === 'f') q.focus()
      else if ((e.ctrlKey || e.metaKey) && e.key === 'g') go.focus()
      else return
      e.preventDefault()
    })
    // scrollbar: drag the thumb or click the track
    let drag: { y: number; top: number } | null = null
    this.thumb.addEventListener('pointerdown', (e) => {
      drag = { y: e.clientY, top: this.top }
      this.thumb.setPointerCapture(e.pointerId)
      this.thumb.classList.add('drag')
      e.stopPropagation()
    })
    this.thumb.addEventListener('pointermove', (e) => {
      if (!drag) return
      const span = this.track.clientHeight - this.thumb.offsetHeight
      const max = Math.max(0, this.rowCount - this.visible)
      this.scrollTo(drag.top + Math.round(((e.clientY - drag.y) / Math.max(1, span)) * max))
    })
    this.thumb.addEventListener('pointerup', () => {
      drag = null
      this.thumb.classList.remove('drag')
    })
    this.track.addEventListener('pointerdown', (e) => {
      const r = this.track.getBoundingClientRect()
      this.scrollTo(Math.floor(((e.clientY - r.top) / r.height) * this.rowCount) - Math.floor(this.visible / 2))
    })
  }

  updateMeta(): void {
    const parts = [bytes(this.info.size), this.info.encoding.toUpperCase()]
    if (this.mode !== 'hex' || !this.info.binary) parts.push(`${fmt(this.total)} ${T.lines}${this.done ? '' : `+ (${T.indexing})`}`)
    this.meta.textContent = parts.join(' · ')
  }

  scrollTo(line: number): void {
    const max = Math.max(0, this.rowCount - this.visible)
    this.top = Math.max(0, Math.min(max, Math.floor(line)))
    this.render()
  }

  page(p: number): Promise<TextLineOut[]> | TextLineOut[] {
    let v = this.pages.get(p)
    if (!v) {
      v = orca.plugin.request('lf.text.lines', { token: this.token, start: p * PAGE, count: PAGE }, { timeoutMs: 120000 }).then((r) => {
        this.pages.set(p, r.lines)
        if (this.pages.size > 64) this.pages.delete(this.pages.keys().next().value!)
        return r.lines
      })
      this.pages.set(p, v)
    }
    return v
  }

  hexChunk(c: number): Promise<Uint8Array> | Uint8Array {
    let v = this.hexChunks.get(c)
    if (!v) {
      v = orca.plugin.request('lf.hex', { token: this.token, offset: c * HEX_ROWS_PER_CHUNK * 16, length: HEX_ROWS_PER_CHUNK * 16 }, { timeoutMs: 60000 }).then((r) => {
        const bin = atob(r.base64)
        const u = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
        this.hexChunks.set(c, u)
        if (this.hexChunks.size > 16) this.hexChunks.delete(this.hexChunks.keys().next().value!)
        return u
      })
      this.hexChunks.set(c, v)
    }
    return v
  }

  async initTable(): Promise<void> {
    const first = await this.page(0)
    const line = first[0]?.text ?? ''
    this.delimiter = sniffDelimiter(first.slice(0, 20).map((l) => l.text), this.info.name)
    this.header = parseCsvLine(line, this.delimiter)
    this.render()
  }

  render(): void {
    if (this.rendering) return
    this.rendering = true
    requestAnimationFrame(() => {
      this.rendering = false
      void this.draw()
    })
  }

  async draw(): Promise<void> {
    const n = this.visible + 1
    const top = this.top
    const count = this.rowCount
    // scrollbar
    const th = Math.max(24, (this.track.clientHeight * Math.min(1, n / Math.max(1, count))) | 0)
    this.thumb.style.height = `${th}px`
    const max = Math.max(1, count - this.visible)
    this.thumb.style.top = `${((this.track.clientHeight - th) * Math.min(1, top / max)) | 0}px`
    this.view.style.setProperty('--gutter', `${Math.max(4, String(count).length + 1)}ch`)
    const frag = document.createDocumentFragment()
    if (this.mode === 'hex') {
      const first = Math.floor(top / HEX_ROWS_PER_CHUNK)
      const last = Math.floor((top + n) / HEX_ROWS_PER_CHUNK)
      const chunks: Uint8Array[] = []
      for (let c = first; c <= last; c++) chunks.push(await this.hexChunk(c))
      if (top !== this.top || this.mode !== 'hex') return this.render()
      for (let r = top; r < Math.min(count, top + n); r++) {
        const c = Math.floor(r / HEX_ROWS_PER_CHUNK) - first
        const off = (r % HEX_ROWS_PER_CHUNK) * 16
        const b = chunks[c].subarray(off, off + 16)
        let hex = ''
        let asc = ''
        for (let i = 0; i < 16; i++) {
          hex += i < b.length ? b[i].toString(16).padStart(2, '0') + (i === 7 ? '  ' : ' ') : i === 7 ? '    ' : '   '
          asc += i < b.length ? (b[i] >= 32 && b[i] < 127 ? String.fromCharCode(b[i]) : '.') : ''
        }
        const row = el('div', { class: 'row hx' })
        row.append(el('span', { class: 'o' }, (r * 16).toString(16).padStart(10, '0')), el('span', {}, hex), el('span', { class: 'a' }, asc))
        frag.append(row)
      }
    } else {
      const firstP = Math.floor(top / PAGE)
      const lastP = Math.floor((top + n) / PAGE)
      const lines: TextLineOut[] = []
      for (let p = firstP; p <= lastP; p++) lines.push(...(await this.page(p)))
      if (top !== this.top || (this.mode as Mode) === 'hex') return this.render()
      const vis = lines.filter((l) => l.n >= top && l.n < top + n)
      if (this.mode === 'table' && this.header) {
        const head = el('div', { class: 'row head' })
        head.append(el('span', { class: 'n' }, ''))
        for (const h of this.header) head.append(el('span', { class: 'cell', title: h }, h))
        frag.append(head)
      }
      for (const l of vis) {
        if (this.mode === 'table' && this.header && l.n === 0) continue
        const row = el('div', { class: this.hits.has(l.n) ? 'row hit' : 'row' })
        row.append(el('span', { class: 'n' }, String(l.n + 1)))
        if (this.mode === 'table') for (const c of parseCsvLine(l.text, this.delimiter)) row.append(el('span', { class: 'cell', title: c.length > 40 ? c.slice(0, 500) : '' }, c))
        else {
          const t = el('span', { class: 't' }, l.text)
          if (l.cut) t.append(el('span', { class: 'cut' }, ` … ${fmt(l.cut)} ${T.cut}`))
          row.append(t)
        }
        frag.append(row)
      }
    }
    this.rows.replaceChildren(frag)
    this.updateMeta()
  }

  cancelSearch(): void {
    if (this.searchId) void orca.plugin.request('lf.text.cancel', { searchId: this.searchId }).catch(() => {})
    this.searchId = ''
  }

  async search(text: string, regex: boolean, caseSensitive: boolean): Promise<void> {
    this.cancelSearch()
    const id = Math.random().toString(36).slice(2)
    this.searchId = id
    this.hits.clear()
    this.hitsBox.replaceChildren(el('div', { class: 'sum' }, `${T.searching}…`))
    this.hitsBox.classList.add('show')
    this.render()
    try {
      const r = await orca.plugin.request('lf.text.search', { token: this.token, searchId: id, text, regex, caseSensitive, max: 2000 }, { timeoutMs: 120000 })
      if (this.searchId !== id) return
      const sum = this.hitsBox.querySelector('.sum')!
      sum.textContent = r.hits ? `${fmt(r.hits)} ${T.hits}${r.complete ? '' : ` (${T.more})`}` : T.none
      this.searchId = ''
    } catch (e) {
      const sum = this.hitsBox.querySelector('.sum')
      if (sum && this.searchId === id) sum.textContent = (e as Error).message
    }
  }

  addHits(hits: TextLineOut[], scanned: number): void {
    const sum = this.hitsBox.querySelector('.sum')
    if (sum) sum.textContent = `${T.searching}… ${fmt(this.hits.size + hits.length)} ${T.hits} · ${Math.round((scanned / Math.max(1, this.total)) * 100)}%`
    for (const h of hits) {
      this.hits.add(h.n)
      const d = el('div', { class: 'h', title: h.text.slice(0, 300) })
      d.append(el('b', {}, String(h.n + 1)), h.text.slice(0, 200))
      d.onclick = () => this.scrollTo(h.n - Math.floor(this.visible / 3))
      this.hitsBox.append(d)
    }
    if (hits.length && this.hits.size === hits.length) this.scrollTo(hits[0].n - Math.floor(this.visible / 3))
    this.render()
  }
}

void main()
