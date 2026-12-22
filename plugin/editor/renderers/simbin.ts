/** File facts for simulation files whose layout is not published: RecurDyn models (.rdyn), Adams View
 *  binary databases (.bin, from the File Preview panel) and .mdl files that are not Simulink (Quake,
 *  Half-Life/Source engine models and others). What is honestly recoverable without the vendor
 *  software is shown: the container (OLE compound file, zip, raw), version and product strings,
 *  embedded pictures (PNG, JPEG, BMP: often the model preview), zlib streams that inflate, and the
 *  generic inspector (size, entropy, hex, strings). Nothing is presented as a model structure. */
import { formatBytes } from '../core/i18n.ts'
import type { PreviewContext } from '../core/types.ts'
import { h, objectUrl } from '../core/ui.ts'
import { isCfb, readCfb } from './legacy/cfb.ts'
import { isZip, listZip } from './legacy/zip.ts'
import { unzlibSync } from '../../vendor/zip.js'
import { mdlEngineMagic } from './sim/sniff.ts'

const MAX_READ = 64 * 1024 * 1024

export interface FoundImage {
  offset: number
  mime: string
  bytes: Uint8Array
  where: string
}

/** PNG, JPEG and BMP pictures stored as plain bytes inside `b`. */
export function findImages(b: Uint8Array, where = '', max = 8): FoundImage[] {
  const out: FoundImage[] = []
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let i = 0; i + 8 < b.length && out.length < max; i++) {
    const c = b[i]
    if (c === 0x89 && b[i + 1] === 0x50 && b[i + 2] === 0x4e && b[i + 3] === 0x47 && b[i + 4] === 0x0d && b[i + 5] === 0x0a) {
      // walk the chunks to IEND
      let p = i + 8
      let ok = false
      for (let guard = 0; p + 12 <= b.length && guard < 100000; guard++) {
        const len = dv.getUint32(p)
        const type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7])
        p += 12 + len
        if (type === 'IEND') {
          ok = p <= b.length
          break
        }
        if (len > b.length) break
      }
      if (ok) {
        out.push({ offset: i, mime: 'image/png', bytes: b.subarray(i, p), where })
        i = p - 1
      }
    } else if (c === 0xff && b[i + 1] === 0xd8 && b[i + 2] === 0xff && (b[i + 3] & 0xf0) === 0xe0) {
      let end = -1
      for (let k = i + 4; k + 1 < b.length && k < i + 32 * 1024 * 1024; k++)
        if (b[k] === 0xff && b[k + 1] === 0xd9) {
          end = k + 2
          break
        }
      if (end > i + 64) {
        out.push({ offset: i, mime: 'image/jpeg', bytes: b.subarray(i, end), where })
        i = end - 1
      }
    } else if (c === 0x42 && b[i + 1] === 0x4d && i + 54 <= b.length) {
      const size = dv.getUint32(i + 2, true)
      const dib = dv.getUint32(i + 14, true)
      const w = dv.getInt32(i + 18, true)
      const hgt = dv.getInt32(i + 22, true)
      const bpp = dv.getUint16(i + 28, true)
      if ((dib === 40 || dib === 108 || dib === 124) && size > 54 && i + size <= b.length && w > 0 && w <= 4096 && hgt !== 0 && Math.abs(hgt) <= 4096 && [1, 4, 8, 16, 24, 32].includes(bpp)) {
        out.push({ offset: i, mime: 'image/bmp', bytes: b.subarray(i, i + size), where })
        i += size - 1
      }
    }
  }
  return out
}

/** Product and version strings: "RecurDyn V9R5", "Adams View 2023", "MSC Software" … */
export function versionStrings(b: Uint8Array, kind: string): string[] {
  const s = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 8 * 1024 * 1024)))
  const u16 = new TextDecoder('utf-16le').decode(b.subarray(0, Math.min(b.length, 4 * 1024 * 1024)))
  const re =
    kind === 'rdyn'
      ? /(RecurDyn|FunctionBay)[^\x00-\x1f\x7f-\xff]{0,48}/g
      : kind === 'adams'
        ? /(Adams|ADAMS|MSC[. ]Software|Hexagon)[^\x00-\x1f\x7f-\xff]{0,48}/g
        : /(Version|version|VERSION)[^\x00-\x1f\x7f-\xff]{1,40}/g
  const out = new Set<string>()
  for (const src of [s, u16]) for (const m of src.matchAll(re)) if (out.size < 20) out.add(m[0].trim())
  return [...out]
}

/** zlib streams (78 01/5E/9C/DA with a valid check) that inflate: offset, sizes, and whether the
 *  result is text. At most `max` are tried. */
export function zlibStreams(b: Uint8Array, max = 12): { offset: number; inflated: number; text: string | null }[] {
  const out: { offset: number; inflated: number; text: string | null }[] = []
  let tried = 0
  for (let i = 0; i + 2 < b.length && tried < max * 8 && out.length < max; i++) {
    if (b[i] !== 0x78 || ![0x01, 0x5e, 0x9c, 0xda].includes(b[i + 1]) || ((b[i] << 8) | b[i + 1]) % 31 !== 0) continue
    tried++
    try {
      const data = unzlibSync(b.subarray(i, Math.min(b.length, i + 16 * 1024 * 1024)))
      if (data.length < 16) continue
      let printable = 0
      const n = Math.min(data.length, 2048)
      for (let k = 0; k < n; k++) if ((data[k] >= 32 && data[k] < 127) || data[k] === 9 || data[k] === 10 || data[k] === 13) printable++
      out.push({ offset: i, inflated: data.length, text: printable > n * 0.95 ? new TextDecoder().decode(data.subarray(0, 300)) : null })
    } catch {
      // not a stream
    }
  }
  return out
}

export async function render(ctx: PreviewContext): Promise<void> {
  const { tr } = ctx
  let bytes = ctx.bytes
  if (ctx.source) bytes = await ctx.source.read(0, Math.min(ctx.source.size, MAX_READ))
  const size = ctx.source ? ctx.source.size : bytes.byteLength
  const kind = ctx.fileType === 'rdyn' ? 'rdyn' : ctx.fileType === 'bin' ? 'adams' : 'mdl'
  const magic = kind === 'mdl' ? mdlEngineMagic(bytes) : null
  const formatName =
    kind === 'rdyn'
      ? 'RecurDyn (.rdyn)'
      : kind === 'adams'
        ? 'Adams View binary (.bin)'
        : magic === 'IDST'
          ? tr('Half-Life/Source 엔진 모델 (.mdl)', 'Half-Life/Source engine model (.mdl)')
          : magic === 'IDSQ'
            ? tr('Half-Life 시퀀스 그룹 (.mdl)', 'Half-Life sequence group (.mdl)')
            : magic === 'IDPO' || magic === 'RAPO'
              ? tr('Quake 모델 (.mdl)', 'Quake model (.mdl)')
              : tr('Simulink가 아닌 .mdl', 'an .mdl that is not Simulink')
  const reason =
    kind === 'rdyn'
      ? tr('RecurDyn 모델 파일의 구조는 공개되어 있지 않습니다. 컨테이너, 버전 문자열, 들어 있는 그림만 찾아 보여 줍니다.', 'The layout of RecurDyn model files is not published: only the container, version strings and embedded pictures are looked for.')
      : kind === 'adams'
        ? tr('Adams View 바이너리 데이터베이스의 구조는 공개되어 있지 않습니다. 모델은 Adams에서 .adm(Adams/Solver 데이터셋)이나 .cmd로 내보내면 미리 볼 수 있습니다.', 'The Adams View binary database layout is not published. Export the model from Adams as .adm (Adams/Solver dataset) or .cmd to preview it.')
        : magic
          ? tr('게임 엔진 모델은 이 미리보기가 그리지 않습니다. 머리글 정보만 보여 줍니다.', 'Game-engine models are not drawn by this preview: only header facts are shown.')
          : tr('Simulink 모델로 읽히지 않는 .mdl 파일입니다.', 'This .mdl file does not read as a Simulink model.')
  const { renderInspector } = await import('./prop/inspect.ts')
  const { heading, kvTable, note } = await import('./prop/view.ts')
  const sub: PreviewContext = { ...ctx, bytes }
  await renderInspector(sub, formatName, reason, (panel) => {
    const rows: [string, string][] = []
    if (size > bytes.byteLength) rows.push([tr('읽은 범위', 'Read'), tr(`처음 ${formatBytes(bytes.byteLength)} / ${formatBytes(size)}`, `first ${formatBytes(bytes.byteLength)} of ${formatBytes(size)}`)])
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (magic === 'IDST' && bytes.length >= 80) {
      rows.push([tr('모델 버전', 'Model version'), String(dv.getInt32(4, true))], [tr('내부 이름', 'Internal name'), new TextDecoder('latin1').decode(bytes.subarray(12, 76)).replace(/\0[\s\S]*$/, '')], [tr('데이터 길이', 'Data length'), formatBytes(dv.getInt32(76, true))])
    } else if ((magic === 'IDPO' || magic === 'RAPO') && bytes.length >= 8) rows.push([tr('모델 버전', 'Model version'), String(dv.getInt32(4, true))])
    const container = isCfb(bytes) ? tr('OLE 복합 파일 (CFB)', 'OLE compound file (CFB)') : isZip(bytes) ? 'ZIP' : tr('알 수 없는 바이너리', 'unknown binary')
    rows.push([tr('컨테이너', 'Container'), container])
    const versions = versionStrings(bytes, kind)
    if (versions.length) rows.push([tr('제품·버전 문자열', 'Product and version strings'), versions.join(' · ')])
    panel.append(heading(tr('알아낸 것', 'What could be found')), kvTable(rows))
    // embedded pictures: in the streams of a compound file, else in the bytes themselves
    let images: FoundImage[] = []
    if (isCfb(bytes)) {
      try {
        const cfb = readCfb(bytes)
        const walk = (path: string, depth: number) => {
          if (depth > 8 || images.length >= 8) return
          for (const name of cfb.list?.(path) ?? []) {
            const full = path ? `${path}/${name}` : name
            const s = cfb.open?.(full)
            if (s) images.push(...findImages(s, full, 8 - images.length))
            else walk(full, depth + 1)
          }
        }
        walk('', 0)
      } catch {
        // the inspector reports the damaged structure
      }
    } else if (isZip(bytes)) {
      try {
        const entries = listZip(bytes)
        panel.append(heading(tr(`ZIP 항목 (${entries.length})`, `ZIP entries (${entries.length})`)))
        const pre = h('pre', 'fp-prop-hex', entries.slice(0, 500).map((e) => `${e.name}  (${formatBytes(e.compSize)})`).join('\n'))
        panel.append(pre)
      } catch {
        // listed by the inspector as a damaged archive
      }
    }
    if (!images.length) images = findImages(bytes)
    if (images.length) {
      panel.append(heading(tr(`들어 있는 그림 (${images.length})`, `Embedded pictures (${images.length})`)))
      panel.append(note(tr('파일 안에 그대로 저장된 그림입니다. 모델 미리보기(썸네일)일 수 있습니다.', 'Pictures stored as plain bytes inside the file; they may be the model preview (thumbnail).')))
      const box = h('div')
      box.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;margin:6px 0'
      for (const im of images) {
        const fig = h('figure')
        fig.style.cssText = 'margin:0;font-size:11px;color:var(--orca-muted-foreground,#666)'
        const img = h('img')
        img.alt = `${im.mime} @ 0x${im.offset.toString(16)}`
        img.src = objectUrl(im.bytes, im.mime, ctx.signal)
        img.style.cssText = 'display:block;max-width:240px;max-height:240px;border:1px solid var(--orca-border,#ddd);border-radius:4px'
        img.className = 'fp-simbin-img'
        fig.append(img, h('figcaption', undefined, `${im.mime.replace('image/', '').toUpperCase()} · ${formatBytes(im.bytes.length)} · ${im.where ? `${im.where} ` : ''}@0x${im.offset.toString(16)}`))
        box.append(fig)
      }
      panel.append(box)
    }
    const z = magic ? [] : zlibStreams(bytes)
    if (z.length) {
      panel.append(heading(tr(`풀리는 zlib 스트림 (${z.length})`, `zlib streams that inflate (${z.length})`)))
      panel.append(h('pre', 'fp-prop-hex', z.map((s) => `@0x${s.offset.toString(16)}  → ${formatBytes(s.inflated)}${s.text ? `  text: ${s.text.replace(/\s+/g, ' ').slice(0, 120)}` : ''}`).join('\n')))
    }
  })
}
