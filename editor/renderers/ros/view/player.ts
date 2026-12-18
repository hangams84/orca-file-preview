/** The shared bag clock: play / pause, speed, stepping to the previous / next message of any topic, and
 *  the timeline bar (buttons, time readout, a scrubber showing message density). Playback runs on a timer
 *  (not requestAnimationFrame), so it also advances in hidden windows. */
import type { ThemeName } from '../../../core/types.ts'
import { firstAfter, lastAtOrBefore, type Bag, type Tr } from '../model.ts'
import { button, el, FitCanvas, fmtAbs, fmtRel, inks } from './common.ts'

export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8]

export class Player {
  t: number
  speed = 1
  playing = false
  private timer: ReturnType<typeof setInterval> | null = null
  private last = 0
  private listeners = new Set<(t: number) => void>()
  private stateListeners = new Set<() => void>()
  constructor(
    readonly bag: Bag,
    readonly start: number,
    readonly end: number
  ) {
    this.t = start
  }
  onTime(l: (t: number) => void): void {
    this.listeners.add(l)
  }
  onState(l: () => void): void {
    this.stateListeners.add(l)
  }
  private emit(): void {
    for (const l of this.listeners) l(this.t)
  }
  private emitState(): void {
    for (const l of this.stateListeners) l()
  }
  seek(t: number): void {
    this.t = Math.min(this.end, Math.max(this.start, t))
    this.emit()
  }
  play(): void {
    if (this.playing) return
    if (this.t >= this.end) this.t = this.start
    this.playing = true
    this.last = performance.now()
    this.timer = setInterval(() => {
      const now = performance.now()
      const dt = Math.min(0.5, (now - this.last) / 1000)
      this.last = now
      const next = this.t + dt * this.speed
      if (next >= this.end) {
        this.t = this.end
        this.pause()
      } else this.t = next
      this.emit()
    }, 33)
    this.emitState()
  }
  pause(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (!this.playing) return
    this.playing = false
    this.emitState()
  }
  toggle(): void {
    if (this.playing) this.pause()
    else this.play()
  }
  setSpeed(s: number): void {
    this.speed = s
    this.emitState()
  }
  /** Moves to the next (+1) or previous (−1) message time of any topic. */
  step(dir: 1 | -1): void {
    this.pause()
    let best = dir > 0 ? Infinity : -Infinity
    // times are seconds since 1970 in doubles (about 0.2 µs resolution): step past 1 µs
    const eps = 1e-6
    for (const tp of this.bag.topics) {
      if (!tp.count) continue
      if (dir > 0) {
        const i = firstAfter(tp.times, this.t + eps, tp.count)
        if (i < tp.count) best = Math.min(best, tp.times[i])
      } else {
        const i = lastAtOrBefore(tp.times, this.t - eps, tp.count)
        if (i >= 0) best = Math.max(best, tp.times[i])
      }
    }
    if (Number.isFinite(best)) this.seek(best)
  }
  dispose(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.listeners.clear()
    this.stateListeners.clear()
  }
}

/** Message counts in `bins` equal time bins over [start, end]. */
export function density(bag: Bag, start: number, end: number, bins: number): Float64Array {
  const out = new Float64Array(bins)
  const span = end - start || 1
  for (const tp of bag.topics) {
    // large topics: sample positions instead of visiting every message
    const stride = Math.max(1, Math.floor(tp.count / 20000))
    for (let i = 0; i < tp.count; i += stride) {
      const b = Math.min(bins - 1, Math.max(0, Math.floor(((tp.times[i] - start) / span) * bins)))
      out[b] += stride
    }
  }
  return out
}

/** The timeline bar under the panels. */
export function timeline(player: Player, tr: Tr, theme: () => ThemeName, signal: AbortSignal): { el: HTMLElement; repaint(): void } {
  const bar = el('div', 'ros-timeline')
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', tr('재생', 'Playback'))
  const prev = button('⏮', tr('이전 메시지 (←)', 'Previous message (←)'), () => player.step(-1))
  const play = button('▶', tr('재생 (Space)', 'Play (Space)'), () => player.toggle())
  play.classList.add('ros-play')
  const next = button('⏭', tr('다음 메시지 (→)', 'Next message (→)'), () => player.step(1))
  const speed = el('select')
  speed.title = tr('재생 속도', 'Playback speed')
  speed.setAttribute('aria-label', speed.title)
  speed.className = 'ros-speed'
  for (const s of SPEEDS) {
    const o = el('option', undefined, `${s}×`)
    o.value = String(s)
    speed.append(o)
  }
  speed.value = '1'
  speed.addEventListener('change', () => player.setSpeed(Number(speed.value)))
  const time = el('span', 'ros-time')
  const scrub = el('div', 'ros-scrub')
  scrub.setAttribute('role', 'slider')
  scrub.tabIndex = 0
  scrub.setAttribute('aria-label', tr('재생 위치', 'Playback position'))
  scrub.setAttribute('aria-valuemin', '0')
  scrub.setAttribute('aria-valuemax', (player.end - player.start).toFixed(3))
  let bins: Float64Array | null = null
  const fc = new FitCanvas(scrub, (g, w, h) => {
    const ink = inks(theme())
    if (!bins || bins.length !== Math.max(10, Math.floor(w / 3))) bins = density(player.bag, player.start, player.end, Math.max(10, Math.floor(w / 3)))
    const max = Math.max(1, ...bins)
    const bw = w / bins.length
    g.fillStyle = ink.axis
    for (let i = 0; i < bins.length; i++) {
      if (!bins[i]) continue
      const bh = Math.max(1, Math.sqrt(bins[i] / max) * (h - 8))
      g.fillRect(i * bw, h - 2 - bh, Math.max(1, bw - 1), bh)
    }
    g.fillStyle = ink.grid
    g.fillRect(0, h - 2, w, 2)
    const span = player.end - player.start || 1
    const x = ((player.t - player.start) / span) * w
    g.fillStyle = ink.cursor
    g.fillRect(Math.round(x) - 1, 0, 2, h)
    g.beginPath()
    g.moveTo(x - 5, 0)
    g.lineTo(x + 5, 0)
    g.lineTo(x, 6)
    g.fill()
  })
  const seekAt = (clientX: number) => {
    const r = scrub.getBoundingClientRect()
    const f = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)))
    player.seek(player.start + f * (player.end - player.start))
  }
  let dragging = false
  scrub.addEventListener('pointerdown', (e) => {
    dragging = true
    scrub.setPointerCapture?.(e.pointerId)
    seekAt(e.clientX)
  })
  scrub.addEventListener('pointermove', (e) => dragging && seekAt(e.clientX))
  scrub.addEventListener('pointerup', () => (dragging = false))
  scrub.addEventListener('pointercancel', () => (dragging = false))
  scrub.addEventListener('keydown', (e) => {
    const span = player.end - player.start
    if (e.key === 'Home') player.seek(player.start)
    else if (e.key === 'End') player.seek(player.end)
    else if (e.key === 'PageUp') player.seek(player.t - span / 10)
    else if (e.key === 'PageDown') player.seek(player.t + span / 10)
    else return
    e.preventDefault()
  })
  bar.append(prev, play, next, speed, time, scrub)
  const render = () => {
    time.textContent = `${fmtRel(player.t, player.start)} / ${fmtRel(player.end, player.start, 2)}`
    time.title = fmtAbs(player.t)
    scrub.setAttribute('aria-valuenow', (player.t - player.start).toFixed(3))
    scrub.setAttribute('aria-valuetext', fmtRel(player.t, player.start))
    fc.paint()
  }
  player.onTime(render)
  player.onState(() => {
    play.textContent = player.playing ? '⏸' : '▶'
    play.title = player.playing ? tr('일시 정지 (Space)', 'Pause (Space)') : tr('재생 (Space)', 'Play (Space)')
    play.setAttribute('aria-label', play.title)
    play.setAttribute('aria-pressed', String(player.playing))
    speed.value = String(player.speed)
  })
  signal.addEventListener('abort', () => fc.dispose(), { once: true })
  queueMicrotask(render)
  return { el: bar, repaint: render }
}
