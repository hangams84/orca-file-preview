/** Time-series chart of numeric fields of one topic: thin 2 px lines in fixed-order categorical colours,
 *  one y axis, a recessive grid, a legend for two or more series, a crosshair with a tooltip, wheel zoom
 *  and drag pan on time (double-click resets), a click seeks the shared clock, and the playback cursor. */
import type { Columns } from './common.ts'
import { el, FitCanvas, fmtNum, fmtRel, inks, seriesColor } from './common.ts'
import { defaultFields } from './extract.ts'
import type { PanelEnv, PanelImpl } from './panels.ts'

function niceStep(span: number, target: number): number {
  const raw = span / Math.max(1, target)
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / p
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p
}

function lowerIndex(a: Float64Array, t: number): number {
  let lo = 0
  let hi = a.length
  while (lo < hi) {
    const m = (lo + hi) >>> 1
    if (a[m] < t) lo = m + 1
    else hi = m
  }
  return lo
}

export function plotPanel(env: PanelEnv): PanelImpl {
  const { ctx, topic, body, tools, foot } = env
  const { tr, player } = ctx
  let cols: Columns | null = null
  let selected: string[] = env.fields?.slice() ?? []
  const slot = new Map<string, number>() // colour follows the field, never its rank
  let nextSlot = 0
  const slotOf = (p: string) => {
    if (!slot.has(p)) slot.set(p, nextSlot++)
    return slot.get(p)!
  }
  let x0 = player.start
  let x1 = player.end > player.start ? player.end : player.start + 1
  let hoverX: number | null = null
  const M = { l: 54, r: 10, t: 22, b: 20 }

  const legend = el('div', 'ros-legend')
  const tip = el('div', 'ros-tip')
  tip.hidden = true
  const empty = el('div', 'ros-empty', tr('값을 읽는 중…', 'Reading values…'))
  const prog = el('div', 'ros-progress')
  const progBar = el('i')
  prog.append(progBar)

  // field picker
  const picker = el('details', 'ros-fields')
  const pickSum = el('summary')
  const list = el('div', 'ros-fields-list')
  picker.append(pickSum, list)
  tools.append(picker)
  const close = (e: Event) => {
    if (picker.open && !picker.contains(e.target as Node)) picker.open = false
  }
  document.addEventListener('pointerdown', close)

  const fc = new FitCanvas(body, draw)
  body.append(legend, tip, empty, prog)

  const xOf = (t: number, w: number) => M.l + ((t - x0) / (x1 - x0)) * (w - M.l - M.r)
  const tOf = (x: number, w: number) => x0 + ((x - M.l) / Math.max(1, w - M.l - M.r)) * (x1 - x0)

  function draw(g: CanvasRenderingContext2D, w: number, h: number): void {
    const ink = inks(ctx.theme())
    const theme = ctx.theme()
    const pw = w - M.l - M.r
    const ph = h - M.t - M.b
    if (pw < 20 || ph < 20) return
    g.font = '11px system-ui, sans-serif'
    // y range over the visible part of the selected series
    let lo = Infinity
    let hi = -Infinity
    if (cols) {
      const a = Math.max(0, lowerIndex(cols.times, x0) - 1)
      const b = Math.min(cols.times.length, lowerIndex(cols.times, x1) + 1)
      for (const p of selected) {
        const d = cols.data.get(p)
        if (!d) continue
        for (let i = a; i < b; i++) {
          const v = d[i]
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
      }
    }
    if (!Number.isFinite(lo)) {
      lo = 0
      hi = 1
    }
    if (hi - lo < 1e-12) {
      const c = lo
      lo = c - (Math.abs(c) || 1) * 0.5
      hi = c + (Math.abs(c) || 1) * 0.5
    }
    const pad = (hi - lo) * 0.06
    lo -= pad
    hi += pad
    const yOf = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * ph
    // grid and axes
    g.lineWidth = 1
    g.strokeStyle = ink.grid
    g.fillStyle = ink.muted
    const ys = niceStep(hi - lo, Math.max(2, Math.floor(ph / 40)))
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (let v = Math.ceil(lo / ys) * ys; v <= hi; v += ys) {
      const y = Math.round(yOf(v)) + 0.5
      g.beginPath()
      g.moveTo(M.l, y)
      g.lineTo(w - M.r, y)
      g.stroke()
      g.fillText(fmtNum(Math.abs(v) < ys * 1e-6 ? 0 : v), M.l - 6, y)
    }
    const xs = niceStep(x1 - x0, Math.max(2, Math.floor(pw / 90)))
    g.textAlign = 'center'
    g.textBaseline = 'top'
    const base = player.start
    for (let r = Math.ceil((x0 - base) / xs) * xs; base + r <= x1; r += xs) {
      const x = Math.round(xOf(base + r, w)) + 0.5
      g.beginPath()
      g.moveTo(x, M.t)
      g.lineTo(x, M.t + ph)
      g.stroke()
      g.fillText(`${Number(r.toPrecision(6))} s`, x, M.t + ph + 4)
    }
    g.strokeStyle = ink.axis
    g.beginPath()
    g.moveTo(M.l + 0.5, M.t)
    g.lineTo(M.l + 0.5, M.t + ph + 0.5)
    g.lineTo(w - M.r, M.t + ph + 0.5)
    g.stroke()
    // series
    g.save()
    g.beginPath()
    g.rect(M.l, M.t - 2, pw, ph + 4)
    g.clip()
    if (cols) {
      const a = Math.max(0, lowerIndex(cols.times, x0) - 1)
      const b = Math.min(cols.times.length, lowerIndex(cols.times, x1) + 1)
      g.lineWidth = 2
      g.lineJoin = 'round'
      g.lineCap = 'round'
      for (const p of selected) {
        const d = cols.data.get(p)
        if (!d) continue
        g.strokeStyle = seriesColor(theme, slotOf(p))
        g.beginPath()
        let pen = false
        for (let i = a; i < b; i++) {
          const v = d[i]
          if (!Number.isFinite(v)) {
            pen = false
            continue
          }
          const x = xOf(cols.times[i], w)
          const y = yOf(v)
          if (pen) g.lineTo(x, y)
          else g.moveTo(x, y)
          pen = true
        }
        if (b - a === 1) g.arc(xOf(cols.times[a], w), yOf(d[a]), 2, 0, Math.PI * 2)
        g.stroke()
      }
    }
    g.restore()
    // playback cursor and the values under it
    const cx = xOf(player.t, w)
    if (cx >= M.l - 1 && cx <= w - M.r + 1) {
      g.fillStyle = ink.cursor
      g.globalAlpha = 0.85
      g.fillRect(Math.round(cx) - 1, M.t, 2, ph)
      g.globalAlpha = 1
      if (cols) {
        const i = lowerIndex(cols.times, player.t + 1e-9) - 1
        if (i >= 0)
          for (const p of selected) {
            const v = cols.data.get(p)?.[i]
            if (v == null || !Number.isFinite(v)) continue
            g.fillStyle = seriesColor(theme, slotOf(p))
            g.strokeStyle = ink.surface
            g.lineWidth = 2
            g.beginPath()
            g.arc(cx, yOf(v), 4, 0, Math.PI * 2)
            g.fill()
            g.stroke()
          }
      }
    }
    body.dataset.cursor = player.t.toFixed(3)
    // hover crosshair
    if (hoverX != null && cols) {
      g.strokeStyle = ink.axis
      g.setLineDash([3, 3])
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(Math.round(hoverX) + 0.5, M.t)
      g.lineTo(Math.round(hoverX) + 0.5, M.t + ph)
      g.stroke()
      g.setLineDash([])
    }
  }

  function renderTip(): void {
    if (hoverX == null || !cols || !cols.times.length) {
      tip.hidden = true
      return
    }
    const t = tOf(hoverX, fc.w)
    let i = lowerIndex(cols.times, t)
    if (i >= cols.times.length || (i > 0 && t - cols.times[i - 1] < cols.times[i] - t)) i--
    i = Math.max(0, i)
    tip.replaceChildren(el('div', undefined, `${fmtRel(cols.times[i], player.start)}  #${cols.index[i]}`))
    for (const p of selected) {
      const row = el('div')
      const sw = el('i')
      sw.style.background = seriesColor(ctx.theme(), slotOf(p))
      row.append(sw, `${p}: ${fmtNum(cols.data.get(p)?.[i] ?? NaN)}`)
      tip.append(row)
    }
    tip.hidden = false
    const left = hoverX + 12
    tip.style.left = `${Math.min(left, Math.max(4, fc.w - tip.offsetWidth - 4))}px`
    tip.style.top = `${M.t + 4}px`
  }

  function renderLegend(): void {
    legend.replaceChildren()
    legend.hidden = selected.length < 2
    for (const p of selected) {
      const s = el('span')
      const sw = el('i')
      sw.style.background = seriesColor(ctx.theme(), slotOf(p))
      s.append(sw, `${topic.name}.${p}`)
      legend.append(s)
    }
  }

  function renderPicker(): void {
    pickSum.textContent = tr(`필드 ${selected.length}`, `Fields ${selected.length}`)
    pickSum.title = tr('차트에 그릴 숫자 필드', 'Numeric fields to chart')
    list.replaceChildren()
    for (const p of cols?.paths ?? []) {
      const lab = el('label')
      const cb = el('input')
      cb.type = 'checkbox'
      cb.checked = selected.includes(p)
      cb.value = p
      cb.addEventListener('change', () => {
        selected = cb.checked ? [...selected, p] : selected.filter((x) => x !== p)
        if (cb.checked) slotOf(p)
        refresh()
      })
      lab.append(cb, `${topic.name}.${p}`)
      list.append(lab)
    }
    if (!cols?.paths.length) list.append(el('div', 'ros-tree-note', tr('숫자 필드가 없습니다', 'No numeric fields')))
  }

  function refresh(): void {
    renderPicker()
    renderLegend()
    body.dataset.series = String(selected.length)
    foot.textContent = cols ? `${selected.length === 1 ? `${topic.name}.${selected[0]} · ` : ''}${cols.times.length.toLocaleString()} ${tr('표본', 'samples')}${cols.complete ? '' : tr(` (전체 ${topic.count.toLocaleString()}개 중 고르게 추림)`, ` (evenly sampled from ${topic.count.toLocaleString()})`)}` : ''
    fc.paint()
  }

  // interaction: hover, wheel zoom, drag pan, click seek
  const cv = fc.canvas
  let down: { x: number; x0: number; x1: number; moved: boolean } | null = null
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect()
    const x = e.clientX - r.left
    if (down) {
      const dx = x - down.x
      if (Math.abs(dx) > 3) down.moved = true
      if (down.moved) {
        const dt = (dx / Math.max(1, fc.w - M.l - M.r)) * (down.x1 - down.x0)
        x0 = down.x0 - dt
        x1 = down.x1 - dt
      }
    }
    hoverX = x >= M.l && x <= fc.w - M.r ? x : null
    fc.paint()
    renderTip()
  })
  cv.addEventListener('pointerleave', () => {
    hoverX = null
    tip.hidden = true
    fc.paint()
  })
  cv.addEventListener('pointerdown', (e) => {
    const r = cv.getBoundingClientRect()
    down = { x: e.clientX - r.left, x0, x1, moved: false }
    cv.setPointerCapture?.(e.pointerId)
  })
  cv.addEventListener('pointerup', (e) => {
    const d = down
    down = null
    if (d && !d.moved) {
      const r = cv.getBoundingClientRect()
      const x = e.clientX - r.left
      if (x >= M.l && x <= fc.w - M.r) player.seek(tOf(x, fc.w))
    }
  })
  cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const r = cv.getBoundingClientRect()
      const t = tOf(e.clientX - r.left, fc.w)
      const k = Math.exp(Math.sign(e.deltaY) * Math.min(1, Math.abs(e.deltaY) / 100) * 0.25)
      const span = Math.max(1e-4, (x1 - x0) * k)
      const f = (t - x0) / (x1 - x0)
      x0 = t - f * span
      x1 = x0 + span
      fc.paint()
      renderTip()
    },
    { passive: false }
  )
  cv.addEventListener('dblclick', () => {
    x0 = player.start
    x1 = player.end > player.start ? player.end : player.start + 1
    fc.paint()
  })

  renderPicker()
  void ctx
    .columns(topic, (f) => (progBar.style.width = `${Math.round(f * 100)}%`))
    .then((c) => {
      cols = c
      prog.remove()
      if (!selected.length || !selected.some((p) => c.paths.includes(p))) selected = defaultFields(topic.key, c.paths)
      selected = selected.filter((p) => c.paths.includes(p))
      for (const p of selected) slotOf(p)
      empty.textContent = c.paths.length ? '' : tr('이 토픽에는 숫자 필드가 없습니다.', 'This topic has no numeric fields.')
      empty.hidden = !!c.paths.length
      body.dataset.ready = '1'
      refresh()
    })
    .catch((e: unknown) => {
      if ((e as Error)?.name === 'AbortError') return
      prog.remove()
      empty.textContent = tr(`값을 읽지 못했습니다: ${(e as Error)?.message ?? e}`, `Could not read values: ${(e as Error)?.message ?? e}`)
      body.dataset.ready = 'error'
    })

  return {
    update: () => fc.paint(),
    theme: () => refresh(),
    fields: () => selected.slice(),
    dispose: () => {
      fc.dispose()
      document.removeEventListener('pointerdown', close)
    }
  }
}
