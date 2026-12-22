/** MuJoCo MJCF models (.mjcf, and .xml files with a <mujoco> root): the body tree drawn in 3D by the
 *  robot scene (urdf.ts mountRobot) after sim/mjcf.ts turned the model into its structure. Joint
 *  sliders move hinge, slide and ball joints; keyframes set the pose (qpos); actuators, sensors,
 *  tendons, equality constraints, contact pairs and assets are listed in the panel. Included files,
 *  meshes (STL, OBJ) and texture images are separate files: the user hands them over with 📁 or a drop
 *  (core/companions.ts). Builtin checker/gradient textures are painted here. */
import { decodeText } from '../core/encoding.ts'
import { formatBytes } from '../core/i18n.ts'
import { companionFiles } from '../core/companions.ts'
import { locateSelf, readRef } from '../core/refs.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { mountRobot, watchCompanions } from './urdf.ts'
import { keyframePose, loadMjcf, MjcfError, type MjTexture } from './sim/mjcf.ts'
import { list, table } from './sim/panel.ts'

const MAX_BYTES = 30 * 1024 * 1024

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr } = ctx
  if (ctx.bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(ctx.bytes.byteLength)}).`, `This file is too large (${formatBytes(ctx.bytes.byteLength)}).`))
  const { text } = decodeText(ctx.bytes)
  const selfPath = companionFiles().length ? await locateSelf(ctx.bytes, /\.(mjcf|xml)$/i) : undefined
  let loaded
  try {
    loaded = await loadMjcf(text, {
      path: selfPath,
      fetch: async (file, from) => {
        const got = await readRef(file, from)
        return got ? { text: decodeText(got.bytes).text, path: got.path } : null
      }
    })
  } catch (e) {
    if (e instanceof MjcfError) {
      watchCompanions(ctx, null, selfPath)
      const hint =
        e.code === 'mjcf-xml'
          ? tr(`XML 형식이 올바르지 않습니다: ${e.message}`, `The XML is not well-formed: ${e.message}`)
          : tr(`MuJoCo 모델(MJCF)이 아닙니다: ${e.message}.`, `This is not a MuJoCo model (MJCF): ${e.message}.`)
      throw new PreviewError(e.code, hint)
    }
    throw e
  }
  if (ctx.signal.aborted) return () => {}
  const { mj, robot } = loaded
  // Builtin textures become small pictures the scene can use (data: URLs, allowed by the frame's CSP).
  const painted = new Map<string, string>()
  for (const l of robot.links)
    for (const s of l.visuals) {
      const t = s.material?.texture
      if (!t?.startsWith('mjtex:')) continue
      let url = painted.get(t)
      if (url == null) {
        const [, name, rx, ry] = t.split(':')
        const tex = mj.textures.find((x) => x.name === name)
        url = tex ? paintTexture(tex, Number(rx) || 1, Number(ry) || 1) : ''
        painted.set(t, url)
      }
      s.material = { ...s.material, texture: url || undefined }
    }

  const fmtNum = (s: string | undefined) => s ?? ''
  return mountRobot(
    ctx,
    { robot, meshes: loaded.meshes, textures: loaded.textures, dof: loaded.dof },
    selfPath,
    {
      reload: () => mj.includes.some((i) => i.state === 'missing') || (!selfPath && companionFiles().some((c) => /\.(xml|mjcf)$/i.test(c.path))),
      format: {
        label: 'MJCF',
        kind: tr('MuJoCo 모델', 'MuJoCo model'),
        counts: { links: mj.bodies, joints: mj.joints },
        rows: [
          ['MuJoCo', tr(`바디 ${mj.bodies} · 지오메트리 ${mj.geoms} · nq ${mj.nq} · nv ${mj.nv}`, `${mj.bodies} bodies · ${mj.geoms} geoms · nq ${mj.nq} · nv ${mj.nv}`)],
          ...mj.rows,
          ...(mj.actuators.length || mj.sensors.length ? [[tr('구동기 · 센서', 'Actuators · sensors'), `${mj.actuators.length} · ${mj.sensors.length}`] as [string, string]] : [])
        ],
        extend({ panel, setPose }) {
          if (mj.keyframes.length) {
            const hd = document.createElement('h3')
            hd.textContent = tr(`키프레임 (${mj.keyframes.length})`, `Keyframes (${mj.keyframes.length})`)
            panel.append(hd)
            const box = document.createElement('div')
            box.className = 'fp-sim-keys'
            const note = document.createElement('div')
            note.className = 'fp-urdf-detail'
            for (const k of mj.keyframes) {
              const b = document.createElement('button')
              b.type = 'button'
              b.textContent = k.name
              b.title = tr(`qpos ${k.qpos.length}개 적용 (t = ${k.time})`, `Apply ${k.qpos.length} qpos values (t = ${k.time})`)
              b.setAttribute('aria-pressed', 'false')
              b.addEventListener('click', () => {
                for (const x of box.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b))
                const { values, skipped } = keyframePose(mj, k.qpos)
                setPose(values)
                note.textContent = skipped.length
                  ? tr(`자유 조인트 ${skipped.join(', ')}의 위치는 적용하지 않았습니다.`, `Free joint positions not applied: ${skipped.join(', ')}.`)
                  : tr(`조인트 ${values.size}개에 적용했습니다.`, `Applied to ${values.size} joints.`)
              })
              box.append(b)
            }
            panel.append(box, note)
          }
          const tgt = (r: Record<string, string>, keys: string[]) => keys.map((k) => (r[k] ? `${k === 'joint' || k === 'objname' ? '' : `${k} `}${r[k]}` : '')).filter(Boolean).join(', ')
          table(
            panel,
            tr(`구동기 (${mj.actuators.length})`, `Actuators (${mj.actuators.length})`),
            [tr('이름', 'Name'), tr('종류', 'Type'), tr('대상', 'Target'), 'gear / ctrl'],
            mj.actuators.map((a) => [a.name || '—', a.type, tgt(a, ['joint', 'tendon', 'site', 'body', 'jointinparent']), [a.gear && `×${a.gear}`, a.ctrlrange && `[${a.ctrlrange}]`, a.kp && `kp ${a.kp}`].filter(Boolean).join(' ')])
          )
          table(
            panel,
            tr(`센서 (${mj.sensors.length})`, `Sensors (${mj.sensors.length})`),
            [tr('이름', 'Name'), tr('종류', 'Type'), tr('대상', 'Target')],
            mj.sensors.map((s) => [s.name || '—', s.type, tgt(s, ['joint', 'site', 'body', 'actuator', 'tendon', 'objname'])])
          )
          table(panel, tr(`텐던 (${mj.tendons.length})`, `Tendons (${mj.tendons.length})`), [tr('이름', 'Name'), tr('종류', 'Type'), tr('경로', 'Path')], mj.tendons.map((t) => [t.name || '—', t.type, t.path ?? '']))
          table(
            panel,
            tr(`등식 구속 (${mj.equality.length})`, `Equality constraints (${mj.equality.length})`),
            [tr('이름', 'Name'), tr('종류', 'Type'), tr('대상', 'Between')],
            mj.equality.map((e) => [e.name || '—', e.type, [e.body1 ?? e.site1 ?? e.joint1 ?? e.tendon1, e.body2 ?? e.site2 ?? e.joint2 ?? e.tendon2].filter(Boolean).join(' ↔ ')])
          )
          table(panel, tr(`접촉 (${mj.contact.length})`, `Contact (${mj.contact.length})`), [tr('종류', 'Type'), tr('대상', 'Between')], mj.contact.map((c) => [c.type, [c.geom1 ?? c.body1, c.geom2 ?? c.body2].filter(Boolean).join(' ↔ ')]))
          list(
            panel,
            tr(`에셋 (${mj.meshes.length + mj.textures.length + mj.materials.length + mj.hfields.length})`, `Assets (${mj.meshes.length + mj.textures.length + mj.materials.length + mj.hfields.length})`),
            [
              ...mj.meshes.map((m) => ({ key: 'mesh', text: `${m.name} — ${m.file}` })),
              ...mj.textures.map((t) => ({ key: 'texture', text: `${t.name} — ${t.type}${t.builtin !== 'none' ? ` · builtin ${t.builtin}` : ''}${t.file ? ` · ${t.file}` : ''}` })),
              ...mj.materials.map((m) => ({ key: 'material', text: `${m.name}${m.texture ? ` · ${m.texture}` : ''} · rgba ${fmtNum(m.rgba)}` })),
              ...mj.hfields.map((x) => ({ key: 'hfield', text: `${x.name} — ${x.file} · size ${x.size}` }))
            ]
          )
          list(
            panel,
            tr(`include (${mj.includes.length})`, `Includes (${mj.includes.length})`),
            mj.includes.map((i) => ({ key: tr(`${i.line}행`, `line ${i.line}`), text: `${i.file}${i.state === 'loaded' ? ` → ${i.path ?? ''}` : tr(' — 없음', ' — not loaded')}`, cls: i.state === 'missing' ? 'error' : undefined }))
          )
        }
      }
    }
  )
}

/** Paints an MJCF builtin texture (checker, gradient, flat; edge/cross marks) as a PNG data URL. `rx` × `ry`
 *  repeats are baked in (a checker texture holds 2 × 2 squares per repeat). */
function paintTexture(t: MjTexture, rx: number, ry: number): string {
  try {
    const cellsX = Math.min(128, rx * 2)
    const cellsY = Math.min(128, ry * 2)
    const cell = Math.max(4, Math.min(32, Math.floor(1024 / Math.max(cellsX, cellsY))))
    const canvas = document.createElement('canvas')
    canvas.width = t.builtin === 'checker' ? cellsX * cell : 256
    canvas.height = t.builtin === 'checker' ? cellsY * cell : 256
    const g = canvas.getContext('2d')
    if (!g) return ''
    const css = (c: [number, number, number]) => `rgb(${c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)).join(',')})`
    if (t.builtin === 'checker') {
      for (let y = 0; y < cellsY; y++)
        for (let x = 0; x < cellsX; x++) {
          g.fillStyle = css((x + y) % 2 ? t.rgb2 : t.rgb1)
          g.fillRect(x * cell, y * cell, cell, cell)
        }
      if (t.mark === 'edge') {
        g.strokeStyle = css(t.markrgb)
        g.lineWidth = 1
        for (let x = 0; x <= cellsX; x += 2) g.strokeRect(x * cell + 0.5, 0.5, 0, canvas.height)
        for (let y = 0; y <= cellsY; y += 2) g.strokeRect(0.5, y * cell + 0.5, canvas.width, 0)
      }
    } else if (t.builtin === 'gradient') {
      const grad = g.createRadialGradient(128, 128, 0, 128, 128, 181)
      grad.addColorStop(0, css(t.rgb1))
      grad.addColorStop(1, css(t.rgb2))
      g.fillStyle = grad
      g.fillRect(0, 0, 256, 256)
    } else {
      g.fillStyle = css(t.rgb1)
      g.fillRect(0, 0, 256, 256)
    }
    return canvas.toDataURL('image/png')
  } catch {
    return ''
  }
}
