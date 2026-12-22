/** SDFormat (.sdf, .world): Gazebo robots and worlds, drawn by the robot preview (urdf.ts) after
 *  sdf/parse.ts turned them into its model. `.sdf` is also used by chemistry (MDL structure-data files,
 *  shown as text with a record list) and by SQL Server Compact (binary databases, file facts only):
 *  the content decides (sdf/sniff.ts). A model.config (opened from the File Preview panel) shows its
 *  metadata and, when its folder was handed over, the model it names.
 *
 *  Includes and meshes are separate files: `model://name/…`, relative and `file://` URIs resolve
 *  against the files the user hands over with 📁 or a drop (core/companions.ts), by folder name, by
 *  model.config, or by path tail, the same way URDF `package://` does. Web URIs (Gazebo Fuel) are
 *  listed and never fetched. */
import { decodeText } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { companionFiles } from '../core/companions.ts'
import { locateSelf } from '../core/refs.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h } from '../core/ui.ts'
import { mountRobot, watchCompanions } from './urdf.ts'
import { byPath, dirOf, fetchInclude, readModelDir, siblingPath } from './sdf/include.ts'
import { loadSdf, parseModelConfig, SdfError } from './sdf/parse.ts'
import { sdfScene } from './sdf/scene.ts'
import { chemRecords, sniffSdf } from './sdf/sniff.ts'

const MAX_BYTES = 30 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<(() => void) | void> {
  const { tr } = ctx
  const kind = sniffSdf(ctx.bytes)
  if (kind === 'binary') return showBinary(ctx)
  if (kind === 'chemical') return showChemical(ctx, ctx.field === 'robot')
  if (kind === 'text' || kind === 'xml') return showPlainText(ctx, kind)
  if (ctx.bytes.byteLength > MAX_BYTES) {
    throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  }
  const { text } = decodeText(ctx.bytes)
  if (kind === 'modelconfig') return showModelConfig(ctx, text)
  const selfPath = companionFiles().length ? await locateSelf(ctx.bytes, /\.(sdf|world)$/i) : undefined
  return showSdf(ctx, text, selfPath)
}

async function showSdf(ctx: PreviewContext, text: string, selfPath: string | undefined, configPath?: string): Promise<() => void> {
  const { tr } = ctx
  let loaded
  try {
    loaded = await loadSdf(text, { fetch: fetchInclude, path: selfPath })
  } catch (e) {
    if (e instanceof SdfError) {
      watchCompanions(ctx, null, selfPath)
      throw new PreviewError(e.code, errorHint(e, ctx))
    }
    throw e
  }
  if (ctx.signal.aborted) return () => {}
  // The model.config beside the file, when the folder was handed over.
  const cfgPath = configPath ?? (selfPath ? siblingPath(selfPath, 'model.config') : undefined)
  const cfgFile = cfgPath ? byPath(cfgPath) : undefined
  if (cfgFile) {
    const cfg = parseModelConfig(decodeText(new Uint8Array(await cfgFile.file.arrayBuffer())).text)
    if (cfg) loaded.sdf.config = { ...cfg, path: cfgFile.path }
  }
  const sdf = loaded.sdf
  return mountRobot(ctx, { ...loaded, xacro: undefined }, selfPath, {
    // New files may complete an include (or show where the opened file lives): read the file again.
    reload: () => sdf.includes.some((i) => i.state === 'missing') || (!selfPath && companionFiles().some((c) => /\.(sdf|world)$/i.test(c.path))),
    extend: sdfScene(ctx, sdf)
  })
}

function errorHint(e: SdfError, ctx: PreviewContext): string {
  const { tr } = ctx
  switch (e.code) {
    case 'sdf-xml':
      return tr(`XML 형식이 올바르지 않습니다: ${e.message}`, `The XML is not well-formed: ${e.message}`)
    case 'sdf-root':
      return tr(`SDFormat 파일이 아닙니다: ${e.message}.`, `This is not an SDFormat file: ${e.message}.`)
    case 'sdf-empty':
      return tr(`그릴 것이 없습니다: ${e.message}.`, `Nothing to draw: ${e.message}.`)
  }
  return e.message
}

// ---------------------------------------------------------------------------------------------
// model.config, chemical SD files, binary .sdf, other text

async function showModelConfig(ctx: PreviewContext, text: string): Promise<(() => void) | void> {
  const { tr, root } = ctx
  const cfg = parseModelConfig(text)
  if (!cfg) return showPlainText(ctx, 'xml')
  const self = companionFiles().length ? await locateSelf(ctx.bytes, /model\.config$/i) : undefined
  if (self) {
    const sdfFile = await readModelDir(dirOf(self))
    if (sdfFile) return showSdf(ctx, sdfFile.text, sdfFile.path, self)
  }
  watchCompanions(ctx, null, self)
  root.replaceChildren()
  const page = h('div', 'fp-sdf-page')
  page.style.cssText = 'max-width:760px;margin:0 auto;padding:16px;box-sizing:border-box'
  page.append(h('style', undefined, PAGE_STYLE), h('h2', undefined, `model.config: ${cfg.name || tr('(이름 없음)', '(unnamed)')}`))
  const dl = h('dl')
  const row = (k: string, v: string) => dl.append(h('dt', undefined, k), h('dd', undefined, v))
  if (cfg.version) row(tr('버전', 'Version'), cfg.version)
  if (cfg.description) row(tr('설명', 'Description'), cfg.description)
  for (const s of cfg.sdf) row(`SDF ${s.version}`, s.file)
  if (cfg.authors.length) row(tr('작성자', 'Authors'), cfg.authors.join(', '))
  page.append(dl)
  page.append(
    h(
      'p',
      undefined,
      tr(
        '📁 버튼으로 이 모델 폴더를 고르거나 끌어다 놓으면 model.config가 가리키는 SDF 모델을 3D로 보여 줍니다.',
        'Pick this model folder with 📁 (or drop it here) to show the SDF model that model.config names in 3D.'
      )
    )
  )
  root.append(page)
  ctx.toolbar.info(['model.config', cfg.name, formatBytes(ctx.bytes.byteLength)].filter(Boolean).join(' · '))
}

const PAGE_STYLE = `.fp-sdf-page h2{font-size:15px;margin:0 0 10px}.fp-sdf-page p{color:var(--orca-muted-foreground,#666);margin:8px 0}
.fp-sdf-page dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:0}.fp-sdf-page dt{color:var(--orca-muted-foreground,#666)}
.fp-sdf-page dd{margin:0;word-break:break-word}.fp-sdf-page pre{font:12px/1.5 ui-monospace,Consolas,monospace;overflow:auto;padding:8px;border:1px solid var(--orca-border,#ddd);border-radius:6px}
.fp-sdf-note{margin:0;padding:8px 12px;border-bottom:1px solid var(--orca-border,#ddd);background:var(--orca-card,#fafafa);color:var(--orca-card-foreground,inherit);font-size:12px}
.fp-sdf-note b{font-weight:600}.fp-sdf-note details{margin-top:4px}.fp-sdf-note ul{margin:4px 0 0;padding-left:20px;max-height:160px;overflow:auto}
.fp-sdf-note .k{color:var(--orca-muted-foreground,#666)}`

/** MDL SD file (chemistry): the text, under a note listing its records. `pickedRobot`: the person chose
 *  the robotics field in the toolbar's Field menu for a file that is chemistry: say so, and point back. */
async function showChemical(ctx: PreviewContext, pickedRobot = false): Promise<void> {
  const { tr } = ctx
  const { text } = decodeText(ctx.bytes)
  const { records, truncated } = chemRecords(text)
  const text$ = await import('./text.ts')
  await text$.render(ctx)
  const formats = [...new Set(records.map((r) => r.format).filter((f) => f !== '?'))].join('/') || 'MDL'
  const note = h('div', 'fp-sdf-note')
  note.setAttribute('role', 'note')
  if (pickedRobot) {
    note.classList.add('fp-sdf-field')
    note.append(
      h('b', undefined, tr('Gazebo SDFormat이 아닙니다.', 'This is not Gazebo SDFormat.')),
      document.createTextNode(
        ' ' +
          tr(
            '이 .sdf 파일은 화학 구조 데이터(MDL SD 파일)입니다. 도구 막대의 «분야» 메뉴에서 «화학 · MDL SD 파일»을 고르면 분자로 볼 수 있습니다. 아래는 파일의 텍스트입니다.',
            'This .sdf file holds chemical structure data (an MDL SD file). Pick “Chemistry · MDL SD file” in the Field menu of the toolbar to view its molecules. Below is the text of the file.'
          )
      ),
      h('br')
    )
  }
  note.append(
    h('b', undefined, tr('화학 구조 데이터 (MDL SD 파일)', 'Chemical structure data (MDL SD file)')),
    document.createTextNode(
      ' · ' +
        tr(
          `레코드 ${records.length}${truncated ? '+' : ''}개 · ${formats}. Gazebo SDFormat이 아니어서 텍스트로 보여 줍니다.`,
          `${records.length}${truncated ? '+' : ''} record${records.length === 1 ? '' : 's'} · ${formats}. Not Gazebo SDFormat, so it is shown as text.`
        )
    )
  )
  if (records.length) {
    const det = h('details')
    det.append(h('summary', undefined, tr('레코드 목록', 'Records')))
    const ul = h('ul')
    for (const r of records.slice(0, 300)) {
      const li = h('li')
      li.append(document.createTextNode(r.name || tr('(이름 없음)', '(unnamed)')), h('span', 'k', ` · ${tr(`원자 ${r.atoms} · 결합 ${r.bonds}`, `${r.atoms} atoms · ${r.bonds} bonds`)}${r.fields.length ? ` · ${r.fields.slice(0, 6).join(', ')}` : ''}`))
      ul.append(li)
    }
    if (records.length > 300) ul.append(h('li', undefined, tr(`… 외 ${records.length - 300}개`, `… and ${records.length - 300} more`)))
    det.append(ul)
    note.append(det)
  }
  ctx.root.prepend(h('style', undefined, PAGE_STYLE), note)
  ctx.toolbar.info([tr('화학 SDF', 'Chemical SDF'), tr(`레코드 ${records.length}`, `${records.length} records`), formatBytes(ctx.bytes.byteLength)].join(' · '))
}

/** A .sdf/.world that is neither SDFormat nor chemistry: the text, with a note saying so. */
async function showPlainText(ctx: PreviewContext, kind: 'text' | 'xml'): Promise<void> {
  const { tr } = ctx
  const text$ = await import('./text.ts')
  await text$.render(ctx)
  const root = /^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<([\w:.-]+)/.exec(decodeText(ctx.bytes.subarray(0, 4096)).text)?.[1]
  const note = h(
    'div',
    'fp-sdf-note',
    kind === 'xml'
      ? tr(`SDFormat(<sdf>)이 아닌 XML입니다 (루트 <${root ?? '?'}>). 텍스트로 보여 줍니다.`, `XML that is not SDFormat (root <${root ?? '?'}>, not <sdf>): shown as text.`)
      : tr('SDFormat도 화학 구조 데이터도 아닙니다. 텍스트로 보여 줍니다.', 'Neither SDFormat nor chemical structure data: shown as text.')
  )
  note.setAttribute('role', 'note')
  ctx.root.prepend(h('style', undefined, PAGE_STYLE), note)
}

/** Binary .sdf: most likely a SQL Server Compact database. File facts and the first bytes, never a parse. */
function showBinary(ctx: PreviewContext): void {
  const { tr, root, bytes } = ctx
  root.replaceChildren()
  const page = h('div', 'fp-sdf-page')
  page.style.cssText = 'max-width:760px;margin:0 auto;padding:16px;box-sizing:border-box'
  page.append(h('style', undefined, PAGE_STYLE), h('h2', undefined, tr('바이너리 .sdf 파일', 'Binary .sdf file')))
  page.append(
    h(
      'p',
      undefined,
      tr(
        'Gazebo SDFormat(XML)이나 화학 구조 데이터(텍스트)가 아닌 바이너리 파일입니다. 이런 .sdf는 대개 SQL Server Compact 데이터베이스이며, 미리보기는 내용을 해석하지 않습니다.',
        'A binary file, not Gazebo SDFormat (XML) or chemical structure data (text). Binary .sdf files are usually SQL Server Compact databases; the preview does not read their contents.'
      )
    )
  )
  const dl = h('dl')
  const row = (k: string, v: string) => dl.append(h('dt', undefined, k), h('dd', undefined, v))
  row(tr('크기', 'Size'), `${formatBytes(bytes.byteLength)} (${bytes.byteLength.toLocaleString()} B)`)
  if (bytes.byteLength >= 4096 && bytes.byteLength % 4096 === 0) row(tr('페이지', 'Pages'), tr(`4 KB 페이지 ${bytes.byteLength / 4096}개 (SQL Server Compact 방식)`, `${bytes.byteLength / 4096} pages of 4 KB (as SQL Server Compact stores them)`))
  page.append(dl)
  const n = Math.min(bytes.byteLength, 256)
  const lines: string[] = []
  for (let i = 0; i < n; i += 16) {
    const chunk = [...bytes.subarray(i, Math.min(n, i + 16))]
    lines.push(`${i.toString(16).padStart(6, '0')}  ${chunk.map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${chunk.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}`)
  }
  page.append(h('h3', undefined, tr(`처음 ${n}바이트`, `First ${n} bytes`)), h('pre', undefined, lines.join('\n')))
  root.append(page)
  ctx.toolbar.info([tr('바이너리 .sdf', 'Binary .sdf'), formatBytes(bytes.byteLength)].join(' · '))
}
