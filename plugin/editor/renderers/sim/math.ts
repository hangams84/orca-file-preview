/** Rigid transforms for the simulation formats (MJCF, Adams, Webots): a position and a unit quaternion
 *  [x, y, z, w]. Kept here (not shared with the SDFormat reader) so each format can evolve on its own.
 *  No three.js, no DOM: the unit tests run in Node. */
import type { Origin, Vec3 } from '../urdf/model.ts'

export type Quat = [number, number, number, number]
export interface Pose {
  p: Vec3
  q: Quat
}

export const ID_Q: Quat = [0, 0, 0, 1]
export const identity = (): Pose => ({ p: [0, 0, 0], q: [0, 0, 0, 1] })

export function qnorm(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3])
  return n > 1e-12 && Number.isFinite(n) ? [q[0] / n, q[1] / n, q[2] / n, q[3] / n] : [0, 0, 0, 1]
}

export function qmul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
}

export const qconj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]

/** Rotation of `angle` radians about `axis` (normalised here; a zero axis gives the identity). */
export function axisAngle(axis: Vec3, angle: number): Quat {
  const n = Math.hypot(...axis)
  if (n < 1e-12 || !Number.isFinite(angle)) return [0, 0, 0, 1]
  const s = Math.sin(angle / 2) / n
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)]
}

/** a ∘ b: b expressed in a's parent frame. */
export function mul(a: Pose, b: Pose): Pose {
  const r = rotate(a.q, b.p)
  return { p: [a.p[0] + r[0], a.p[1] + r[1], a.p[2] + r[2]], q: qnorm(qmul(a.q, b.q)) }
}

export function inv(a: Pose): Pose {
  const q = qconj(a.q)
  const p = rotate(q, a.p)
  return { p: [-p[0], -p[1], -p[2]], q }
}

/** Rotation matrix (row-major 3×3) → quaternion. */
export function fromMatrix(m: number[]): Quat {
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = m
  const tr = m00 + m11 + m22
  let q: Quat
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]
  }
  return qnorm(q)
}

/** Columns x, y, z (unit, orthogonal) → quaternion. */
export function fromAxes(x: Vec3, y: Vec3, z: Vec3): Quat {
  return fromMatrix([x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]])
}

export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
export function unit(a: Vec3): Vec3 | null {
  const n = Math.hypot(...a)
  return n > 1e-12 && Number.isFinite(n) ? [a[0] / n, a[1] / n, a[2] / n] : null
}

/** The smallest rotation that takes +Z to `z` (MJCF zaxis, fromto). */
export function zTo(z: Vec3): Quat {
  const u = unit(z)
  if (!u) return [0, 0, 0, 1]
  const d = u[2]
  if (d > 1 - 1e-12) return [0, 0, 0, 1]
  if (d < -1 + 1e-12) return [1, 0, 0, 0]
  return axisAngle(cross([0, 0, 1], u), Math.acos(Math.max(-1, Math.min(1, d))))
}

/** Roll, pitch, yaw (fixed axes X, then Y, then Z, as URDF origins use). */
export function toRpy(q: Quat): Vec3 {
  const [x, y, z, w] = q
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
  const s = Math.max(-1, Math.min(1, 2 * (w * y - z * x)))
  const pitch = Math.asin(s)
  const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
  return [roll, pitch, yaw]
}

export function fromRpy(rpy: Vec3): Quat {
  return qmul(axisAngle([0, 0, 1], rpy[2]), qmul(axisAngle([0, 1, 0], rpy[1]), axisAngle([1, 0, 0], rpy[0])))
}

const clean = (x: number) => (Math.abs(x) < 1e-12 ? 0 : x)

export function toOrigin(a: Pose): Origin {
  return { xyz: a.p.map(clean) as Vec3, rpy: toRpy(a.q).map(clean) as Vec3 }
}

export function fromOrigin(o: Origin): Pose {
  return { p: [...o.xyz] as Vec3, q: fromRpy(o.rpy) }
}

/** Intrinsic X-Y-Z angles (a rotating chain x, then y, then z) of a rotation: q = Rx(a)·Ry(b)·Rz(c). */
export function toIntrinsicXyz(q: Quat): Vec3 {
  const [x, y, z, w] = q
  // Matrix entries of R = Rx(a) Ry(b) Rz(c): r02 = sin b, r12 = -sin a cos b, r22 = cos a cos b,
  // r01 = -cos b sin c, r00 = cos b cos c.
  const r00 = 1 - 2 * (y * y + z * z)
  const r01 = 2 * (x * y - z * w)
  const r02 = 2 * (x * z + y * w)
  const r12 = 2 * (y * z - x * w)
  const r22 = 1 - 2 * (x * x + y * y)
  const b = Math.asin(Math.max(-1, Math.min(1, r02)))
  const a = Math.atan2(-r12, r22)
  const c = Math.atan2(-r01, r00)
  return [a, b, c]
}

/** Body 3-1-3 Euler angles (Adams REULER: psi about z, theta about the new x, phi about the new z). */
export function fromBody313(psi: number, theta: number, phi: number): Quat {
  return qmul(axisAngle([0, 0, 1], psi), qmul(axisAngle([1, 0, 0], theta), axisAngle([0, 0, 1], phi)))
}
