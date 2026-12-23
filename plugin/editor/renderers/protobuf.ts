/** Protocol Buffers schemas (.proto that is not a Webots PROTO): a readable tree of the package,
 *  imports, options, messages with their fields (type, name, number, options), nested types, oneofs,
 *  enums with their values and services with their rpcs. Read by sim/protobuf.ts. */
import { decodeText } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { countItems, parseProtobuf, type PbMessage } from './sim/protobuf.ts'

const MAX_BYTES = 20 * 1024 * 1024

const STYLE = `.fp-pb{max-width:980px;margin:0 auto;padding:14px 16px;box-sizing:border-box;font-size:13px}
.fp-pb h2{font-size:15px;margin:0 0 6px}.fp-pb .k{color:var(--orca-muted-foreground,#666)}
.fp-pb dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:0 0 10px}.fp-pb dt{color:var(--orca-muted-foreground,#666)}.fp-pb dd{margin:0;word-break:break-word}
.fp-pb details{margin:2px 0 2px 14px}.fp-pb>details{margin-left:0}
.fp-pb summary{cursor:pointer;padding:2px 0}.fp-pb summary b{font-weight:600}
.fp-pb .tag{display:inline-block;font-size:10px;padding:0 5px;margin-right:6px;border-radius:4px;background:var(--orca-secondary,#eee);color:var(--orca-secondary-foreground,inherit)}
.fp-pb table{border-collapse:collapse;margin:2px 0 6px 14px;font:12px ui-monospace,Consolas,monospace}
.fp-pb td{padding:1px 10px 1px 0;vertical-align:top}.fp-pb td.n{color:var(--orca-muted-foreground,#666);text-align:right}
.fp-pb td.t{color:#3b82f6}.fp-pb td.o{color:var(--orca-muted-foreground,#666)}`

export async function render(ctx: PreviewContext): Promise<void> {
  const { tr, root } = ctx
  if (ctx.bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  // A damaged file can hold runs of NUL or other control characters: each run becomes one U+FFFD, so the
  // damage stays visible without turning into an unbreakable gap that widens the page on phones.
  const text = decodeText(ctx.bytes).text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+/g, '\uFFFD')
  const file = parseProtobuf(text)
  const c = countItems(file)
  if (!file.items.length && !file.package && !file.imports.length) {
    throw new PreviewError('proto-empty', tr('Protocol Buffers 스키마로 읽을 내용이 없습니다 (message · enum · service 없음).', 'Nothing to read as a Protocol Buffers schema (no message, enum or service).'))
  }
  root.replaceChildren()
  const page = h('div', 'fp-pb')
  page.append(h('style', undefined, STYLE), h('h2', undefined, `Protocol Buffers${file.package ? ` · ${file.package}` : ''}`))
  const dl = h('dl')
  const row = (k: string, v: string) => dl.append(h('dt', undefined, k), h('dd', undefined, v))
  row('syntax', file.syntax)
  if (file.package) row('package', file.package)
  for (const im of file.imports) row('import', im)
  for (const [k, v] of file.options) row(`option ${k}`, v)
  row(tr('구성', 'Contents'), tr(`메시지 ${c.messages} · 필드 ${c.fields} · 열거형 ${c.enums} · 서비스 ${c.services} · rpc ${c.rpcs}`, `${c.messages} messages · ${c.fields} fields · ${c.enums} enums · ${c.services} services · ${c.rpcs} rpcs`))
  page.append(dl)
  const item = (m: PbMessage, depth: number): HTMLElement => {
    const det = document.createElement('details')
    det.open = depth < 2
    const sum = document.createElement('summary')
    sum.append(h('span', 'tag', m.kind), h('b', undefined, m.name), h('span', 'k', `  ${m.fields.length ? `${m.fields.length}` : ''}`))
    det.append(sum)
    if (m.fields.length) {
      const t = h('table')
      for (const f of m.fields) {
        const r = h('tr')
        if (m.kind === 'enum') r.append(h('td', undefined, f.name), h('td', 'n', f.number), h('td', 'o', f.options))
        else if (f.label === 'rpc') r.append(h('td', 'k', 'rpc'), h('td', undefined, f.name), h('td', 't', f.type))
        else r.append(h('td', 'k', f.label), h('td', 't', f.type), h('td', undefined, f.name), h('td', 'n', f.number), h('td', 'o', f.options))
        t.append(r)
      }
      det.append(t)
    }
    for (const k of m.children) det.append(item(k, depth + 1))
    return det
  }
  for (const m of file.items) page.append(item(m, 0))
  root.append(page)
  ctx.toolbar.info(['Protocol Buffers', file.syntax, tr(`메시지 ${c.messages}`, `${c.messages} messages`), formatBytes(ctx.bytes.byteLength)].join(' · '))
}
