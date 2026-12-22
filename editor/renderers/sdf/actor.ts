/** Where a Gazebo actor is along its scripted trajectories at a given time. No DOM, no three.js. */
import type { ActorInfo } from './parse.ts'
import { normalize, type Pose, type Quat } from './pose.ts'

/** Length of an actor's script (s): its trajectories one after another. */
export function actorDuration(a: ActorInfo): number {
  return a.trajectories.reduce((s, t) => s + (t.waypoints[t.waypoints.length - 1].time - t.waypoints[0].time), 0)
}

/** Spherical interpolation between unit quaternions. */
export function slerp(a: Quat, b: Quat, f: number): Quat {
  let [bx, by, bz, bw] = b
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw
  if (cos < 0) {
    ;[bx, by, bz, bw] = [-bx, -by, -bz, -bw]
    cos = -cos
  }
  if (cos > 0.9995) return normalize([a[0] + (bx - a[0]) * f, a[1] + (by - a[1]) * f, a[2] + (bz - a[2]) * f, a[3] + (bw - a[3]) * f])
  const th = Math.acos(Math.min(1, cos))
  const s = Math.sin(th)
  const k0 = Math.sin((1 - f) * th) / s
  const k1 = Math.sin(f * th) / s
  return [a[0] * k0 + bx * k1, a[1] * k0 + by * k1, a[2] * k0 + bz * k1, a[3] * k0 + bw * k1]
}

/** The actor's pose at time `t` (s): still until its start delay, then its trajectories one after
 *  another (looping when it loops), positions linear and rotations spherical between waypoints. */
export function actorPose(a: ActorInfo, t: number): Pose {
  const d = actorDuration(a)
  const first = a.trajectories[0].waypoints[0].pose
  let u = t - a.delayStart
  if (u <= 0 || d <= 0) return first
  if (a.loop) u %= d
  else if (u >= d) {
    const lt = a.trajectories[a.trajectories.length - 1]
    return lt.waypoints[lt.waypoints.length - 1].pose
  }
  for (const tr of a.trajectories) {
    const w = tr.waypoints
    const len = w[w.length - 1].time - w[0].time
    if (u > len) {
      u -= len
      continue
    }
    const at = w[0].time + u
    for (let i = 0; i + 1 < w.length; i++) {
      if (at > w[i + 1].time) continue
      const span = w[i + 1].time - w[i].time
      const f = span > 0 ? (at - w[i].time) / span : 1
      const p0 = w[i].pose
      const p1 = w[i + 1].pose
      return { p: [p0.p[0] + (p1.p[0] - p0.p[0]) * f, p0.p[1] + (p1.p[1] - p0.p[1]) * f, p0.p[2] + (p1.p[2] - p0.p[2]) * f], q: slerp(p0.q, p1.q, f) }
    }
    return w[w.length - 1].pose
  }
  return first
}
