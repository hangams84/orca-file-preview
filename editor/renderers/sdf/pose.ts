/** Rigid transforms for SDFormat frames: a position and a unit quaternion (x, y, z, w). Roll-pitch-yaw
 *  angles follow SDFormat and URDF: fixed axes X, then Y, then Z (R = Rz(yaw) · Ry(pitch) · Rx(roll)).
 *  No three.js here, so the unit tests run in Node. */
import type { Origin, Vec3 } from '../urdf/model.ts'

export type Quat = [number, number, number, number]
export interface Pose {
  p: Vec3
  q: Quat
}

export const identity = (): Pose => ({ p: [0, 0, 0], q: [0, 0, 0, 1] })

export function fromRpy(p: Vec3, rpy: Vec3): Pose {
  const [r, pi, y] = rpy
  const cr = Math.cos(r / 2)
  const sr = Math.sin(r / 2)
  const cp = Math.cos(pi / 2)
  const sp = Math.sin(pi / 2)
  const cy = Math.cos(y / 2)
  const sy = Math.sin(y / 2)
  return {
    p: [...p] as Vec3,
    q: [sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy]
  }
}

export function normalize(q: Quat): Quat {
  const n = Math.hypot(...q)
  return n > 1e-12 ? (q.map((x) => x / n) as Quat) : [0, 0, 0, 1]
}

export function qmul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
}

export const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

/** `v` rotated by `q`. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q
  // t = 2 q.xyz × v; v' = v + w t + q.xyz × t
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)]
}

/** a ∘ b: b expressed in a's parent frame. */
export function mul(a: Pose, b: Pose): Pose {
  const r = rotate(a.q, b.p)
  return { p: [a.p[0] + r[0], a.p[1] + r[1], a.p[2] + r[2]], q: normalize(qmul(a.q, b.q)) }
}

export function inv(a: Pose): Pose {
  const q = conj(a.q)
  const p = rotate(q, a.p)
  return { p: [-p[0], -p[1], -p[2]], q }
}

/** Roll, pitch, yaw of a rotation (fixed axes X, Y, Z). */
export function toRpy(q: Quat): Vec3 {
  const [x, y, z, w] = q
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
  const s = Math.max(-1, Math.min(1, 2 * (w * y - z * x)))
  const pitch = Math.asin(s)
  const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
  return [roll, pitch, yaw]
}

const clean = (x: number) => (Math.abs(x) < 1e-12 ? 0 : x)

/** A pose as a URDF-style origin (xyz + rpy). */
export function toOrigin(a: Pose): Origin {
  return { xyz: a.p.map(clean) as Vec3, rpy: toRpy(a.q).map(clean) as Vec3 }
}

export function fromOrigin(o: Origin): Pose {
  return fromRpy(o.xyz, o.rpy)
}

export function isIdentity(a: Pose, eps = 1e-9): boolean {
  return Math.hypot(...a.p) < eps && Math.abs(Math.abs(a.q[3]) - 1) < eps
}
