/** sensor_msgs/LaserScan as a 2D polar plot seen from above: the sensor at the centre, forward (+x) up,
 *  range rings in metres, returns as dots coloured by nothing but the series colour (intensity is in the
 *  tooltip-free footer). */
import { isRaw } from '../decode.ts'
import type { Msg } from '../deserialize.ts'
import { el, FitCanvas, fmtNum, Follower, inks, seriesColor } from './common.ts'
import type { PanelEnv, PanelImpl } from './panels.ts'

export function scanPanel(env: PanelEnv): PanelImpl {
  const { ctx, body, foot } = env
  const { tr } = ctx
  let scan: Msg | null = null
  let zoom = 1
  const empty = el('div', 'ros-empty', tr('이 시각 이전의 스캔이 없습니다', 'No scan at or before this time'))
  const fc = new FitCanvas(body, (g, w, h) => {
    const ink = inks(ctx.theme())
    const cx = w / 2
    const cy = h / 2
    if (!scan) return
    const ranges = scan.ranges as ArrayLike<number>
    const a0 = Number(scan.angle_min)
    const da = Number(scan.angle_increment)
    const rmin = Number(scan.range_min) || 0
    const rmax = Number(scan.range_max) || Infinity
    let far = 0
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i]
      if (Number.isFinite(r) && r >= rmin && r <= rmax && r > far) far = r
    }
    far = (far || 1) / zoom
    const scale = (Math.min(w, h) / 2 - 16) / far
    if (!(scale > 0)) return
    // rings
    const step = far > 20 ? 5 : far > 8 ? 2 : far > 3 ? 1 : 0.5
    g.strokeStyle = ink.grid
    g.fillStyle = ink.muted
    g.lineWidth = 1
    g.font = '10px system-ui, sans-serif'
    g.textAlign = 'left'
    for (let r = step; r <= far * 1.05; r += step) {
      g.beginPath()
      g.arc(cx, cy, r * scale, 0, Math.PI * 2)
      g.stroke()
      g.fillText(`${r} m`, cx + 3, cy - r * scale - 2)
    }
    g.strokeStyle = ink.axis
    g.beginPath()
    g.moveTo(cx, cy - 8)
    g.lineTo(cx, cy + 8)
    g.moveTo(cx - 8, cy)
    g.lineTo(cx + 8, cy)
    g.stroke()
    // forward arrow
    g.fillStyle = ink.text
    g.beginPath()
    g.moveTo(cx, cy - 12)
    g.lineTo(cx - 4, cy - 5)
    g.lineTo(cx + 4, cy - 5)
    g.fill()
    g.fillStyle = seriesColor(ctx.theme(), 0)
    const s = Math.max(1.5, Math.min(3, 600 / Math.max(1, ranges.length)))
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i]
      if (!Number.isFinite(r) || r < rmin || r > rmax) continue
      const a = a0 + i * da
      // x forward → up, y left → left
      const x = cx - Math.sin(a) * r * scale
      const y = cy - Math.cos(a) * r * scale
      g.fillRect(x - s / 2, y - s / 2, s, s)
    }
  })
  body.append(empty)
  fc.canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoom = Math.min(50, Math.max(0.2, zoom * Math.exp(-Math.sign(e.deltaY) * 0.15)))
      fc.paint()
    },
    { passive: false }
  )
  fc.canvas.addEventListener('dblclick', () => {
    zoom = 1
    fc.paint()
  })
  const follower = new Follower(
    ctx,
    env.topic,
    (m, i) => {
      if (m && isRaw(m)) throw new Error(tr('메시지 정의가 없습니다', 'no message definition'))
      scan = m
      empty.hidden = !!m
      if (m) {
        const n = (m.ranges as ArrayLike<number>)?.length ?? 0
        foot.textContent = `#${i + 1}/${env.topic.count} · ${n} ${tr('빔', 'beams')} · ${fmtNum((Number(m.angle_min) * 180) / Math.PI)}°…${fmtNum((Number(m.angle_max) * 180) / Math.PI)}° · ${tr('최대', 'max')} ${fmtNum(Number(m.range_max))} m`
      }
      body.dataset.index = String(i)
      fc.paint()
    },
    (e) => {
      scan = null
      empty.textContent = String((e as Error)?.message ?? e)
      empty.hidden = false
      fc.paint()
    }
  )
  return { update: (t) => follower.update(t), theme: () => fc.paint(), dispose: () => fc.dispose() }
}
