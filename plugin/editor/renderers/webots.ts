/** Webots worlds (.wbt) and PROTO files (.proto): the scene drawn in 3D by the robot scene (urdf.ts
 *  mountRobot) after sim/webots.ts read the nodes. Joints start at their stored positions; devices and
 *  lights are icons; PROTO instances are expanded from the .proto files the user hands over (📁 or a
 *  drop), web PROTOs are listed and drawn as labelled boxes. A PROTO file shows its interface fields and
 *  its body with the default values. A .proto that is a Protocol Buffers schema goes to protobuf.ts
 *  through the field menu (core/fields.ts). */
import { decodeText } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { companionFiles } from '../core/companions.ts'
import { locateSelf, readRef } from '../core/refs.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { mountRobot, watchCompanions } from './urdf.ts'
import { loadWebots, WebotsError } from './sim/webots.ts'
import { list, table } from './sim/panel.ts'

const MAX_BYTES = 30 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  if (ctx.bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  const { text } = decodeText(ctx.bytes)
  const isProto = ctx.fileType === 'proto' || (/^\s*PROTO\s+\w/m.test(text) && !/^\s*(WorldInfo|Viewpoint)\s*\{/m.test(text))
  const selfPath = companionFiles().length ? await locateSelf(ctx.bytes, /\.(wbt|proto)$/i) : undefined
  let loaded
  try {
    loaded = await loadWebots(text, {
      kind: isProto ? 'proto' : 'world',
      path: selfPath,
      fetch: async (name, url, from) => {
        // a local EXTERNPROTO path first, then any handed-over file named <Name>.proto
        if (url && !/^(https?|webots):\/\//i.test(url)) {
          const got = await readRef(url, from)
          if (got) return { text: decodeText(got.bytes).text, path: got.path }
        }
        const want = `${name}.proto`.toLowerCase()
        const c = companionFiles().find((f) => (f.path.split('/').pop() ?? '').toLowerCase() === want)
        if (!c) return null
        try {
          return { text: decodeText(new Uint8Array(await c.file.arrayBuffer())).text, path: c.path }
        } catch {
          return null
        }
      }
    })
  } catch (e) {
    if (e instanceof WebotsError) {
      watchCompanions(ctx, null, selfPath)
      const at = e.line ? tr(` (${e.line}행)`, ` (line ${e.line})`) : ''
      throw new PreviewError(e.code, tr(`Webots 파일을 읽을 수 없습니다${at}: ${e.message}`, `This Webots file cannot be read${at}: ${e.message}`))
    }
    throw e
  }
  if (ctx.signal.aborted) return () => {}
  const { wbt, robot } = loaded
  const realLinks = robot.links.filter((l, k) => k > 0 && !l.virtual).length
  return mountRobot(ctx, { robot, meshes: loaded.meshes, textures: [], dof: loaded.dof }, selfPath, {
    reload: () => wbt.instances.some((i) => i.state === 'placeholder') && companionFiles().some((c) => /\.proto$/i.test(c.path)),
    format: {
      label: wbt.kind === 'proto' ? `Webots PROTO ${wbt.version}`.trim() : `Webots ${wbt.version}`.trim(),
      kind: wbt.kind === 'proto' ? 'PROTO' : tr('월드', 'World'),
      counts: { links: realLinks, joints: wbt.joints.length },
      rows: [
        ...wbt.rows,
        [tr('구성', 'Contents'), tr(`장치 ${wbt.devices.length} · PROTO 인스턴스 ${wbt.instances.length}`, `${wbt.devices.length} devices · ${wbt.instances.length} PROTO instances`)],
        ...(wbt.templateBlocks ? [[tr('템플릿', 'Templates'), tr(`${wbt.templateBlocks}개 구간은 실행하지 않음`, `${wbt.templateBlocks} section(s) not evaluated`)] as [string, string]] : [])
      ],
      extend({ panel, setPose }) {
        if (wbt.pose.size) setPose(wbt.pose)
        table(panel, tr(`PROTO 필드 (${wbt.protoFields.length})`, `PROTO fields (${wbt.protoFields.length})`), [tr('종류', 'Kind'), tr('형', 'Type'), tr('이름', 'Name'), tr('기본값', 'Default')], wbt.protoFields.map((f) => [f.keyword, f.type, f.name, f.value]))
        table(
          panel,
          tr(`PROTO 인스턴스 (${wbt.instances.length})`, `PROTO instances (${wbt.instances.length})`),
          [tr('이름', 'Name'), 'PROTO', tr('상태', 'State')],
          wbt.instances.map((i) => [i.name, i.type, i.state === 'expanded' ? tr('펼침', 'expanded') : tr('자리표시 상자', 'placeholder box')])
        )
        list(
          panel,
          `EXTERNPROTO (${wbt.externs.length})`,
          wbt.externs.map((e) => ({
            key: e.name,
            text: `${e.url} — ${e.state === 'expanded' ? tr('펼침', 'expanded') : e.state === 'local' ? tr('읽음', 'read') : e.state === 'web' ? tr('웹 주소, 받지 않음', 'web address, not fetched') : tr('없음', 'not found')}`,
            cls: e.state === 'missing' ? 'error' : undefined
          }))
        )
        table(panel, tr(`조인트 (${wbt.joints.length})`, `Joints (${wbt.joints.length})`), [tr('이름', 'Name'), tr('종류', 'Type'), tr('위치', 'Position'), tr('모터', 'Motor')], wbt.joints.map((j) => [j.name, j.type, String(Number(j.position.toFixed(4))), j.motor ?? '']))
        table(panel, tr(`장치 (${wbt.devices.length})`, `Devices (${wbt.devices.length})`), [tr('이름', 'Name'), tr('종류', 'Type'), tr('소속', 'On')], wbt.devices.map((d) => [d.name, d.type, d.owner]))
      }
    }
  })
}
