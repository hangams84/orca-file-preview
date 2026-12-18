/** The tf frame tree at the current time: every tf_static transform plus the latest /tf transform of each
 *  child frame up to now (the last 400 messages are searched), drawn as an indented tree with the
 *  translation and roll/pitch/yaw of each frame relative to its parent. */
import { isRaw } from '../decode.ts'
import type { Msg } from '../deserialize.ts'
import { lastAtOrBefore, type Topic } from '../model.ts'
import { el, fmtNum, fmtRel } from './common.ts'
import type { PanelEnv, PanelImpl } from './panels.ts'

export const TF_KEYS = new Set(['tf2_msgs/TFMessage', 'tf/tfMessage'])

interface Edge {
  parent: string
  child: string
  t: [number, number, number]
  q: [number, number, number, number]
  time: number
  isStatic: boolean
}

const rpy = ([x, y, z, w]: [number, number, number, number]) => {
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
  const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x))))
  const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
  return [roll, pitch, yaw].map((a) => (a * 180) / Math.PI)
}

export function tfPanel(env: PanelEnv): PanelImpl {
  const { ctx, body, foot } = env
  const { tr, bag, player } = ctx
  const box = el('div', 'ros-tf')
  body.append(box)
  const tfTopics = (): Topic[] => {
    const all = bag.topics.filter((t) => TF_KEYS.has(t.key) && t.count)
    // the chosen topic first; /tf_static always joins
    return [env.topic, ...all.filter((t) => t !== env.topic)]
  }
  let seq = 0
  let shownAt = NaN
  const update = async (now: number) => {
    const my = ++seq
    const edges = new Map<string, Edge>()
    for (const tp of tfTopics()) {
      const isStatic = /static/.test(tp.name)
      const end = lastAtOrBefore(tp.times, now, tp.count)
      const from = isStatic ? 0 : Math.max(0, end - 400)
      // static transforms apply from their first message; read all (normally few)
      const last = isStatic ? tp.count - 1 : end
      for (let i = last; i >= from; i--) {
        if (!isStatic && i > end) continue
        let m: Msg
        try {
          m = await ctx.decode(tp, i)
        } catch {
          continue
        }
        if (my !== seq) return
        if (isRaw(m)) continue
        for (const tr0 of (m.transforms as Msg[]) ?? []) {
          const child = String(tr0.child_frame_id ?? '').replace(/^\//, '')
          if (!child || (edges.has(child) && !(isStatic && !edges.get(child)!.isStatic))) continue
          const h = tr0.header as Msg
          const tf = tr0.transform as Msg
          const tt = tf?.translation as Msg
          const q = tf?.rotation as Msg
          edges.set(child, {
            parent: String(h?.frame_id ?? '').replace(/^\//, ''),
            child,
            t: [Number(tt?.x), Number(tt?.y), Number(tt?.z)],
            q: [Number(q?.x), Number(q?.y), Number(q?.z), Number(q?.w)],
            time: tp.times[i],
            isStatic
          })
        }
      }
    }
    if (my !== seq) return
    const kids = new Map<string, Edge[]>()
    for (const e of edges.values()) kids.set(e.parent, [...(kids.get(e.parent) ?? []), e])
    const roots = [...new Set([...edges.values()].map((e) => e.parent))].filter((p) => !edges.has(p)).sort()
    const lines: string[] = []
    const walk = (frame: string, depth: number, seen: Set<string>) => {
      for (const e of (kids.get(frame) ?? []).sort((a, b) => a.child.localeCompare(b.child))) {
        if (seen.has(e.child)) continue
        seen.add(e.child)
        const [r, p, y] = rpy(e.q)
        lines.push(
          `${'  '.repeat(depth)}└ ${e.child}${e.isStatic ? ' (static)' : ''}   xyz ${e.t.map((v) => fmtNum(v)).join(', ')}   rpy ${[r, p, y].map((v) => fmtNum(Number(v.toFixed(2)))).join(', ')}°${e.isStatic ? '' : `   @ ${fmtRel(e.time, player.start)}`}`
        )
        walk(e.child, depth + 1, seen)
      }
    }
    for (const r of roots) {
      lines.push(r || '(empty frame id)')
      walk(r, 1, new Set())
    }
    box.textContent = lines.length ? lines.join('\n') : tr('이 시각까지의 변환이 없습니다', 'No transforms up to this time')
    foot.textContent = `${edges.size} ${tr('개 프레임', 'frames')} · ${tfTopics()
      .map((t) => t.name)
      .join(', ')}`
    body.dataset.frames = String(edges.size)
    shownAt = now
  }
  let timer = 0
  return {
    update: (t) => {
      // the tree changes slowly: refresh at most every 200 ms of wall time while playing
      if (timer) return
      if (Math.abs(t - shownAt) < 1e-9) return
      timer = window.setTimeout(() => {
        timer = 0
        void update(player.t)
      }, 120)
    },
    dispose: () => {
      seq++
      if (timer) clearTimeout(timer)
    }
  }
}
