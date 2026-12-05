// The small arithmetic a beast's rig and clips need. Nothing here is random.
import type { V3 } from './geometry';

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

// Quaternions for the clips: x y z w.
export type Quat = [number, number, number, number];
export const quatAxis = (axis: V3, angle: number): Quat => { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; };
export const quatMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
