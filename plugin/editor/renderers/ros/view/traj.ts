/** Trajectories seen from above (x right, y up, equal scale): nav_msgs/Odometry, geometry_msgs/PoseStamped
 *  and PoseWithCovarianceStamped draw the whole recorded path (sampled), the travelled part highlighted
 *  and the pose at the current time as an arrow; nav_msgs/Path draws the latest planned path. Wheel to
 *  zoom, drag to pan, double-click to fit. */
import { isRaw } from '../decode.ts'
import type { Msg } from '../deserialize.ts'
import type { Columns } from './common.ts'
import { el, FitCanvas, fmtNum, Follower, inks, seriesColor } from './common.ts'
import type { PanelEnv, PanelImpl } from './panels.ts'

export const TRAJ_KEYS = new Set(['nav_msgs/Odometry', 'geometry_msgs/PoseStamped', 'geometry_msgs/PoseWithCovarianceStamped', 'nav_msgs/Path'])

/** Where position and orientation sit in each type. */
function posePaths(key: string): string {
  if (key === 'nav_msgs/Odometry' || key === 'geometry_msgs/PoseWithCovarianceStamped') return 'pose.pose'
  return 'pose'
}

const yawOf = (q: { x: number; y: number; z: number; w: number }) => Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))

export function trajPanel(env: PanelEnv): PanelImpl {
  const { ctx, body, foot, topic } = env
  const { tr, player } = ctx
  const isPath = topic.key === 'nav_msgs/Path'
  const base = posePaths(topic.key)
  let cols: Columns | null = null
  let pathMsg: Msg | null = null
  let view: { cx: number; cy: number; scale: number } | null = null
  const empty = el('div', 'ros-empty', tr('궤적을 읽는 중…', 'Reading the trajectory…'))
  const prog = el('div', 'ros-progress')
  const progBar = el('i')
  prog.append(progBar)

  const pts = (): { x: Float64Array; y: Float64Array } | null => {
    if (isPath) {
      const poses = (pathMsg?.poses as Msg[]) ?? []
      const x = new Float64Array(poses.length)
      const y = new Float64Array(poses.length)
      poses.forEach((p, k) => {
        const pos = (p.pose as Msg)?.position as Msg
        x[k] = Number(pos?.x)
        y[k] = Number(pos?.y)
      })
      return { x, y }
    }
    if (!cols) return null
    const x = cols.data.get(`${base}.position.x`)
    const y = cols.data.get(`${base}.position.y`)
    return x && y ? { x, y } : null
  }

  const fit = (w: number, h: number) => {
    const p = pts()
    if (!p || !p.x.length) return null
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    for (let i = 0; i < p.x.length; i++) {
      if (!Number.isFinite(p.x[i]) || !Number.isFinite(p.y[i])) continue
      x0 = Math.min(x0, p.x[i])
      x1 = Math.max(x1, p.x[i])
      y0 = Math.min(y0, p.y[i])
      y1 = Math.max(y1, p.y[i])
    }
    if (!Number.isFinite(x0)) return null
    const span = Math.max(x1 - x0, y1 - y0, 0.5)
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: Math.max(1e-6, Math.min(w, h) - 40) / span }
  }

  const fc = new FitCanvas(body, (g, w, h) => {
    const ink = inks(ctx.theme())
    const p = pts()
    if (!p || !p.x.length || w < 48 || h < 48) return
    view ??= fit(w, h)
    if (!view) return
    const v = view
    const X = (x: number) => w / 2 + (x - v.cx) * v.scale
    const Y = (y: number) => h / 2 - (y - v.cy) * v.scale
    // metre grid
    const span = Math.max(w, h) / v.scale
    const step = Math.pow(10, Math.floor(Math.log10(span / 4)))
    const gs = span / step > 20 ? step * 5 : span / step > 8 ? step * 2 : step
    g.strokeStyle = ink.grid
    g.fillStyle = ink.muted
    g.font = '10px system-ui, sans-serif'
    g.lineWidth = 1
    const wx0 = v.cx - w / 2 / v.scale
    const wy0 = v.cy - h / 2 / v.scale
    for (let x = Math.ceil(wx0 / gs) * gs; X(x) < w; x += gs) {
      g.beginPath()
      g.moveTo(Math.round(X(x)) + 0.5, 0)
      g.lineTo(Math.round(X(x)) + 0.5, h)
      g.stroke()
      g.fillText(`${fmtNum(x)}`, X(x) + 2, h - 4)
    }
    for (let y = Math.ceil(wy0 / gs) * gs; Y(y) > 0; y += gs) {
      g.beginPath()
      g.moveTo(0, Math.round(Y(y)) + 0.5)
      g.lineTo(w, Math.round(Y(y)) + 0.5)
      g.stroke()
      g.fillText(`${fmtNum(y)}`, 2, Y(y) - 2)
    }
    g.fillText(`x, y [m] · ${tr('격자', 'grid')} ${fmtNum(gs)} m`, 4, 12)
    const color = seriesColor(ctx.theme(), 0)
    g.lineJoin = 'round'
    g.lineCap = 'round'
    // the whole path faint, the travelled part strong
    let upto = p.x.length - 1
    if (!isPath && cols) {
      let lo = 0
      let hi = cols.times.length
      while (lo < hi) {
        const m = (lo + hi) >>> 1
        if (cols.times[m] <= player.t) lo = m + 1
        else hi = m
      }
      upto = lo - 1
    }
    const line = (from: number, to: number) => {
      g.beginPath()
      let pen = false
      for (let i = from; i <= to; i++) {
        if (!Number.isFinite(p.x[i]) || !Number.isFinite(p.y[i])) {
          pen = false
          continue
        }
        if (pen) g.lineTo(X(p.x[i]), Y(p.y[i]))
        else g.moveTo(X(p.x[i]), Y(p.y[i]))
        pen = true
      }
      g.stroke()
    }
    g.strokeStyle = color
    g.globalAlpha = 0.3
    g.lineWidth = 2
    line(0, p.x.length - 1)
    g.globalAlpha = 1
    if (upto >= 0) line(0, upto)
    if (isPath) {
      g.fillStyle = color
      for (const i of [0, p.x.length - 1]) {
        g.beginPath()
        g.arc(X(p.x[i]), Y(p.y[i]), i ? 5 : 3, 0, Math.PI * 2)
        g.fill()
      }
    }
    // current pose
    if (!isPath && cols && upto >= 0) {
      const get = (s: string) => cols!.data.get(`${base}.orientation.${s}`)?.[upto] ?? 0
      const yaw = yawOf({ x: get('x'), y: get('y'), z: get('z'), w: get('w') || 1 })
      const px = X(p.x[upto])
      const py = Y(p.y[upto])
      g.save()
      g.translate(px, py)
      g.rotate(-yaw)
      g.fillStyle = color
      g.strokeStyle = ink.surface
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(12, 0)
      g.lineTo(-7, 7)
      g.lineTo(-3, 0)
      g.lineTo(-7, -7)
      g.closePath()
      g.fill()
      g.stroke()
      g.restore()
      foot.textContent = `${topic.name} · x ${fmtNum(p.x[upto])} m, y ${fmtNum(p.y[upto])} m, ${tr('방위', 'yaw')} ${fmtNum((yaw * 180) / Math.PI)}° · ${cols.times.length.toLocaleString()} ${tr('표본', 'samples')}`
      body.dataset.index = String(cols.index[upto])
    }
  })
  body.append(empty, prog)

  // pan and zoom
  const cv = fc.canvas
  let drag: { x: number; y: number; cx: number; cy: number } | null = null
  cv.addEventListener('pointerdown', (e) => {
    if (!view) return
    drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy }
    cv.setPointerCapture?.(e.pointerId)
  })
  cv.addEventListener('pointermove', (e) => {
    if (!drag || !view) return
    view.cx = drag.cx - (e.clientX - drag.x) / view.scale
    view.cy = drag.cy + (e.clientY - drag.y) / view.scale
    fc.paint()
  })
  cv.addEventListener('pointerup', () => (drag = null))
  cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (!view) return
      view.scale *= Math.exp(-Math.sign(e.deltaY) * 0.15)
      fc.paint()
    },
    { passive: false }
  )
  cv.addEventListener('dblclick', () => {
    view = null
    fc.paint()
  })

  let follower: Follower | null = null
  if (isPath) {
    prog.remove()
    follower = new Follower(
      ctx,
      topic,
      (m, i) => {
        if (m && isRaw(m)) throw new Error(tr('메시지 정의가 없습니다', 'no message definition'))
        const first = !pathMsg
        pathMsg = m
        if (first) view = null
        empty.hidden = !!(m && (m.poses as unknown[])?.length)
        empty.textContent = m ? tr('빈 경로입니다', 'An empty path') : tr('이 시각 이전의 경로가 없습니다', 'No path at or before this time')
        foot.textContent = m ? `#${i + 1}/${topic.count} · ${(m.poses as unknown[]).length} ${tr('개 자세', 'poses')}` : ''
        body.dataset.index = String(i)
        fc.paint()
      },
      (e) => {
        empty.textContent = String((e as Error)?.message ?? e)
        empty.hidden = false
      }
    )
  } else {
    void ctx
      .columns(topic, (f) => (progBar.style.width = `${Math.round(f * 100)}%`))
      .then((c) => {
        prog.remove()
        cols = c
        const ok = !!pts()
        empty.hidden = ok
        if (!ok) empty.textContent = tr('위치 필드를 찾지 못했습니다', 'No position fields found')
        body.dataset.ready = '1'
        fc.paint()
      })
      .catch((e: unknown) => {
        if ((e as Error)?.name === 'AbortError') return
        prog.remove()
        empty.textContent = String((e as Error)?.message ?? e)
      })
  }
  return {
    update: (t) => {
      if (follower) follower.update(t)
      else fc.paint()
    },
    theme: () => fc.paint(),
    dispose: () => fc.dispose()
  }
}
