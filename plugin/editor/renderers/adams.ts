/** Adams/Solver datasets (.adm): parts with their GRAPHICS drawn in 3D by the robot scene
 *  (urdf.ts mountRobot), markers as small icons, joints as sliders (revolute, translational,
 *  cylindrical, spherical, universal, planar, screw), and tables of parts, markers, joints, joint
 *  primitives, motions, forces, graphics and output requests. Read by sim/adams.ts; no expression
 *  (FUNCTION=) is evaluated. */
import { decodeText } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { mountRobot } from './urdf.ts'
import { AdmError, loadAdm } from './sim/adams.ts'
import { list, table } from './sim/panel.ts'

const MAX_BYTES = 30 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  if (ctx.bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  const { text } = decodeText(ctx.bytes)
  let loaded
  try {
    loaded = loadAdm(text)
  } catch (e) {
    if (e instanceof AdmError) throw new PreviewError(e.code, tr('Adams/Solver 데이터셋이 아닙니다: PART 문이 없습니다.', 'This is not an Adams/Solver dataset: it has no PART statements.'))
    throw e
  }
  const { adm, robot } = loaded
  const tree = adm.joints.filter((j) => j.inTree).length
  return mountRobot(ctx, { robot, meshes: [], textures: [], dof: loaded.dof }, undefined, {
    format: {
      label: 'Adams',
      kind: tr('Adams 모델', 'Adams model'),
      counts: { links: adm.parts.length, joints: adm.joints.length },
      rows: [
        [tr('제목', 'Title'), adm.title || '—'],
        [tr('단위', 'Units'), adm.units.length ? adm.units.map(([k, v]) => `${k}=${v}`).join(', ') : tr('(지정 안 됨)', '(not given)')],
        ...(adm.lengthScale !== 1 ? [[tr('표시', 'Display'), tr(`길이를 미터로 환산 (×${adm.lengthScale})`, `lengths converted to metres (×${adm.lengthScale})`)] as [string, string]] : []),
        ...(adm.gravity ? [[tr('중력', 'Gravity'), adm.gravity] as [string, string]] : []),
        [tr('구성', 'Statements'), tr(`마커 ${adm.markers.length} · 운동 ${adm.motions.length} · 힘 ${adm.forces.length} · 그래픽 ${adm.graphics.length}`, `${adm.markers.length} markers · ${adm.motions.length} motions · ${adm.forces.length} forces · ${adm.graphics.length} graphics`)],
        ...(tree < adm.joints.length ? [[tr('폐루프', 'Loops'), tr(`조인트 ${adm.joints.length - tree}개는 고리를 닫아 목록에만 둡니다`, `${adm.joints.length - tree} joint(s) close a loop: listed, not enforced`)] as [string, string]] : [])
      ],
      extend({ panel }) {
        table(panel, tr(`파트 (${adm.parts.length})`, `Parts (${adm.parts.length})`), ['ID', tr('이름', 'Name'), tr('질량', 'Mass'), 'CM · IP'], adm.parts.map((p) => [p.id, p.name + (p.ground ? ' (ground)' : ''), p.mass, [p.cm && `CM ${p.cm}`, p.ip && `IP ${p.ip}`].filter(Boolean).join(' · ')]))
        table(panel, tr(`조인트 (${adm.joints.length})`, `Joints (${adm.joints.length})`), ['ID', tr('이름', 'Name'), tr('종류', 'Type'), 'I / J'], adm.joints.map((j) => [j.id, j.name + (j.inTree ? '' : tr(' (폐루프)', ' (loop)')), j.type, `${j.i} / ${j.j}`]))
        table(panel, tr(`조인트 프리미티브 (${adm.jprims.length})`, `Joint primitives (${adm.jprims.length})`), ['ID', tr('이름', 'Name'), tr('종류', 'Type'), 'I / J'], adm.jprims.map((j) => [j.id, j.name, j.type, `${j.i} / ${j.j}`]))
        table(panel, tr(`운동 (${adm.motions.length})`, `Motions (${adm.motions.length})`), ['ID', tr('대상', 'Joint'), tr('종류', 'Type'), 'FUNCTION'], adm.motions.map((m) => [m.id, m.joint, m.type, m.fn]))
        table(panel, tr(`힘 요소 (${adm.forces.length})`, `Force elements (${adm.forces.length})`), [tr('문', 'Statement'), tr('종류', 'Type'), 'I / J', tr('값', 'Values')], adm.forces.map((f) => [`${f.kind}/${f.id}`, f.type, `${f.i} / ${f.j}`, f.detail]))
        table(panel, tr(`마커 (${adm.markers.length})`, `Markers (${adm.markers.length})`), ['ID', tr('파트', 'Part'), 'QP', 'REULER'], adm.markers.map((m) => [m.id, m.part, m.qp, m.reuler]))
        table(panel, tr(`그래픽 (${adm.graphics.length})`, `Graphics (${adm.graphics.length})`), ['ID', tr('종류', 'Type'), tr('기준', 'Reference'), tr('그림', 'Drawn')], adm.graphics.map((g) => [g.id, g.type, g.ref, g.drawn ? '✓' : tr('아니요', 'no')]))
        table(panel, tr(`출력 (${adm.requests.length})`, `Output (${adm.requests.length})`), [tr('문', 'Statement'), tr('내용', 'Content')], adm.requests.map((r) => [`${r.kind}/${r.id}`, r.detail]))
        list(panel, tr('기타 문', 'Other statements'), [...adm.other].map(([k, n]) => ({ text: `${k} × ${n}` })))
        if (adm.graphics.some((g) => g.type === 'frustum')) list(panel, tr('그리기 참고', 'Drawing notes'), [{ text: tr('FRUSTUM은 위·아래 반지름의 평균인 원기둥으로 그립니다.', 'FRUSTUM is drawn as a cylinder of the mean of its top and bottom radii.') }])
      }
    }
  })
}
