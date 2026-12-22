/** CoppeliaSim scenes (.ttt) and models (.ttm): the object tree read by sim/coppelia.ts, drawn by the
 *  robot scene (urdf.ts mountRobot) as frames at the stored local poses, with shape meshes where the
 *  shared mesh buffers could be tied to a shape; the embedded thumbnail and the file header in the
 *  panel. CoppeliaSim's binary format is not documented: what is shown follows the open-source
 *  coppeliaSimLib; what cannot be read is said so, and an unreadable file gets the file facts. */
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { mountRobot } from './urdf.ts'
import type { Joint, Link, Robot } from './urdf/model.ts'
import { linkTree } from './urdf/model.ts'
import { toOrigin } from './sim/math.ts'
import { isTtt, OBJECT_TAGS, readTtt, TttError, type TttFile } from './sim/coppelia.ts'
import { list, table } from './sim/panel.ts'

const MAX_BYTES = 200 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<void | (() => void)> {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  if (!isTtt(bytes)) {
    const { renderInspector } = await import('./prop/inspect.ts')
    const head = new TextDecoder().decode(bytes.subarray(0, 512))
    const xml = /<CoppeliaSim[\s>]/.test(head)
    await renderInspector(
      ctx,
      'CoppeliaSim',
      xml
        ? tr('CoppeliaSim XML 형식(.simscene.xml / .simmodel.xml)으로 저장된 파일입니다. 이 미리보기는 바이너리 형식만 읽습니다.', 'This file is in CoppeliaSim XML form (.simscene.xml / .simmodel.xml); this preview reads the binary form only.')
        : tr('"VREP" 머리글이 없습니다.', 'it does not start with the "VREP" header.')
    )
    return
  }
  let file: TttFile
  try {
    file = readTtt(bytes)
  } catch (e) {
    if (!(e instanceof TttError)) throw e
    const { renderInspector } = await import('./prop/inspect.ts')
    await renderInspector(ctx, 'CoppeliaSim', e.message)
    return
  }
  if (!file.objects.length) {
    const { renderInspector } = await import('./prop/inspect.ts')
    const { kvTable } = await import('./prop/view.ts')
    await renderInspector(ctx, 'CoppeliaSim', tr('장면 객체를 찾지 못했습니다.', 'no scene objects were found.'), (panel) => panel.append(kvTable(headerRows(file, tr))))
    return
  }
  return mountScene(ctx, file)
}

function headerRows(file: TttFile, tr: PreviewContext['tr']): [string, string][] {
  const h = file.header
  return [
    [tr('파일 종류', 'File type'), h.fileType === 1 ? tr('장면 (.ttt)', 'scene (.ttt)') : h.fileType === 2 ? tr('모델 (.ttm)', 'model (.ttm)') : `${h.fileType}`],
    [tr('직렬화 버전', 'Serialization version'), `${h.version} (${tr('최소 읽기', 'readable from')} ${h.minVersion})`],
    [tr('프로그램 버전', 'Program version'), `${h.programVersion} rev ${h.revision}`],
    [tr('압축', 'Compression'), h.compression === 1 ? tr('Huffman (BCL)', 'Huffman (BCL)') : h.compression === 0 ? tr('없음', 'none') : String(h.compression)],
    [tr('본문', 'Body'), formatBytes(file.bodyBytes)]
  ]
}

function mountScene(ctx: PreviewContext, file: TttFile): () => void {
  const { tr } = ctx
  const notes: Robot['notes'] = file.notes.map((m) => ({ level: 'warning' as const, message: m }))
  const robot: Robot = { name: file.header.fileType === 2 ? 'CoppeliaSim model' : 'CoppeliaSim scene', links: [], joints: [], linkIndex: new Map(), jointIndex: new Map(), roots: [], materials: new Map(), notes }
  const addLink = (name: string): Link => {
    let n = name
    for (let k = 2; robot.linkIndex.has(n); k++) n = `${name} (${k})`
    const l: Link = { name: n, visuals: [], collisions: [], parentJoint: -1, childJoints: [], gizmos: [] }
    robot.linkIndex.set(n, robot.links.length)
    robot.links.push(l)
    return l
  }
  const root = addLink(file.header.fileType === 2 ? tr('(모델)', '(model)') : tr('(장면)', '(scene)'))
  const byHandle = new Map<number, Link>()
  const linkOf = new Map<(typeof file.objects)[number], Link>()
  for (const o of file.objects) {
    const l = addLink(o.name)
    l.info = [o.type, `handle ${o.handle}`]
    linkOf.set(o, l)
    if (o.handle >= 0) byHandle.set(o.handle, l)
  }
  let meshes = 0
  for (const o of file.objects) {
    const l = linkOf.get(o)!
    const parent = (o.parent >= 0 && byHandle.get(o.parent)) || root
    const pose = { p: o.pos ?? [0, 0, 0], q: o.quat ?? [0, 0, 0, 1] } as const
    const j: Joint = { name: `${l.name} (weld)`, type: 'fixed', parent: parent.name, child: l.name, origin: toOrigin({ p: [...pose.p], q: [...pose.q] }), axis: [1, 0, 0], inTree: false, kind: 'weld' }
    if (o.tag === 'JNT') j.kind = 'weld'
    robot.jointIndex.set(j.name, robot.joints.length)
    robot.joints.push(j)
    if (o.tag === 'SHP') {
      const v = o.vertexBuffer != null ? file.vertexBuffers[o.vertexBuffer] : undefined
      const ix = o.indexBuffer != null ? file.indexBuffers[o.indexBuffer] : undefined
      if (v && ix && v.length >= 9 && ix.length >= 3 && ix.every((k) => k >= 0 && k < v.length / 3)) {
        const lines: string[] = []
        for (let i = 0; i < v.length; i += 3) lines.push(`v ${v[i]} ${v[i + 1]} ${v[i + 2]}`)
        for (let i = 0; i + 2 < ix.length; i += 3) lines.push(`f ${ix[i] + 1} ${ix[i + 1] + 1} ${ix[i + 2] + 1}`)
        l.visuals.push({ origin: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, geometry: { type: 'mesh', filename: `data:model/obj,${encodeURIComponent(lines.join('\n'))}`, scale: [1, 1, 1] }, material: { rgba: [0.72, 0.75, 0.8, 1] } })
        meshes++
      }
    } else if (o.tag === 'LGT') l.gizmos!.push({ kind: 'light', name: o.name, type: 'point', origin: { xyz: [0, 0, 0], rpy: [0, 0, 0] }, color: [1, 1, 0.8] })
    else l.gizmos!.push({ kind: 'sensor', name: o.name, type: o.type, origin: { xyz: [0, 0, 0], rpy: [0, 0, 0] } })
  }
  const shapes = file.objects.filter((o) => o.tag === 'SHP').length
  if (shapes > meshes) notes.push({ level: 'info', message: `${shapes - meshes} of ${shapes} shape(s) have no mesh this reader could tie to the shared buffers: their frames are drawn` })
  notes.push({ level: 'info', message: 'joint types, ranges, scripts and dynamics settings are not read: objects are shown at their stored poses' })
  linkTree(robot, () => {}, false)
  const counts = new Map<string, number>()
  for (const o of file.objects) counts.set(o.type, (counts.get(o.type) ?? 0) + 1)
  return mountRobot(ctx, { robot, meshes: [], textures: [], dof: 0 }, undefined, {
    format: {
      label: file.header.fileType === 2 ? 'CoppeliaSim .ttm' : 'CoppeliaSim .ttt',
      kind: file.header.fileType === 2 ? tr('모델', 'Model') : tr('장면', 'Scene'),
      counts: { links: file.objects.length, joints: counts.get('joint') ?? 0 },
      rows: [...headerRows(file, tr), [tr('객체', 'Objects'), [...counts].map(([k, n]) => `${k} ${n}`).join(', ')], [tr('메시', 'Meshes'), tr(`${meshes}/${shapes} 형상 그림`, `${meshes}/${shapes} shapes drawn`)]],
      extend({ panel }) {
        if (file.thumbnail) {
          const hd = document.createElement('h3')
          hd.textContent = tr('썸네일', 'Thumbnail')
          const canvas = document.createElement('canvas')
          canvas.width = file.thumbnail.width
          canvas.height = file.thumbnail.height
          canvas.className = 'fp-ttt-thumb'
          canvas.style.cssText = 'display:block;margin:4px 10px;border:1px solid var(--orca-border,#ddd);border-radius:4px;image-rendering:pixelated'
          const g = canvas.getContext('2d')
          if (g) {
            const img = g.createImageData(file.thumbnail.width, file.thumbnail.height)
            img.data.set(file.thumbnail.rgba)
            g.putImageData(img, 0, 0)
          }
          panel.append(hd, canvas)
        }
        const name = (h: number) => file.objects.find((o) => o.handle === h)?.name ?? (h < 0 ? '—' : String(h))
        table(panel, tr(`객체 (${file.objects.length})`, `Objects (${file.objects.length})`), [tr('이름', 'Name'), tr('종류', 'Type'), tr('부모', 'Parent')], file.objects.map((o) => [o.name, o.type, name(o.parent)]))
        list(panel, tr('레코드', 'Records'), [...file.tags].map(([k, n]) => ({ key: k, text: `× ${n}${OBJECT_TAGS[k] ? ` (${OBJECT_TAGS[k]})` : ''}` })))
      }
    }
  })
}
