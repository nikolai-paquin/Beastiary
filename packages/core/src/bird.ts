// The bird rig. A bird is left as it was made: standing, facing +z, its wings (or flippers) out to its sides. It is
// read into a body, a head, two wings of three joints (shoulder, elbow, wrist) and two legs of four (hip, ankle and
// two along the toes), with
// nothing but its shape to go by:
//  wings  everything further out than the shoulder line;
//  legs   what is under the belly and apart from its twin: going up from the feet, the legs end at the height where
//         the two sides meet in the middle. A tail that hangs behind the feet is not a leg;
//  head   the far end of the body's own long axis (found as the direction the body is longest in, seen from the side).
// That long axis is how reared-up the bird stands, and it is what makes flight possible from a standing model: to fly,
// the whole bird is tipped forward until the axis is level, the head is turned back up, and the legs are laid back
// under the tail.
//
// The wing beat follows what high-speed film of birds shows (Tobalske, "Biomechanics of bird flight", Journal of
// Experimental Biology 210, 2007; the owner's reference recordings of 2026-12-04): the downstroke is made with the
// wing stretched out, sweeping from high over the back to below and ahead of the body, its leading edge turned down;
// on the upstroke the wing folds at elbow and wrist and is drawn up close to the body, tip trailing. The body rises
// on each downstroke. A take-off is a crouch, the wings thrown up, a leap from the legs and a few deep beats with the
// body reared and the legs hanging before they tuck; a landing is the same backward: the body rears, the wings beat
// against the way it is going, the legs reach down and take the ground.
//
// A penguin walks by rocking: its legs are too short to swing far, so it tips its whole body over the standing foot
// to lift the other clear, and swings like an upside-down pendulum from side to side (Griffin and Kram, "Penguin
// waddling is not wasteful", Nature 408, 2000). The feet take short flat steps, the flippers are held out and a
// little back for balance, and the head stays level while the body rocks under it.
import type { Clip, Joint, Skin, V3 } from './geometry';
import { clamp, quatAxis, quatMul, type Quat } from './kit';
import { sampled } from './motion';

export interface BirdOptions {
  /** How far out from the middle the wings begin, as a share of the way to the wing tip. */
  shoulder: number;
  /** A bird that walks and does not fly (a penguin). */
  walks: boolean;
  /** A walker with feathered wings, which it keeps folded as it walks (a penguin's flippers do not fold). */
  folds: boolean;
  /** How deep the wing beats. */
  amplitude: number;
  /** How far a walker rocks. */
  sway: number;
  /** The share of the bird's height that is leg; 0 to find it from the shape. */
  legs: number;
  /** How far along the body, tail to crown, the neck is. */
  neck: number;
}
export interface BirdRig {
  joints: Joint[]; skin(i: number): Skin; clips: Clip[];
  /** How much soft plumage a point carries, 0 to 1: none on the bill, the legs and the feet, little on the flight
   * feathers of wing and tail (which are flat blades, not down), short on the head, full on the body. */
  fur(i: number): number;
}

const DEG = Math.PI / 180, X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mul = (...q: Quat[]) => q.reduce(quatMul);
const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
const turn = (q: Quat, v: V3): V3 => { const r = quatMul(quatMul(q, [v[0], v[1], v[2], 0]), conj(q)); return [r[0], r[1], r[2]]; };
const blend = (a: Quat, b: Quat, t: number): Quat => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = [0, 1, 2, 3].map((k) => a[k] * (1 - t) + b[k] * s * t), l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};

// How a bird is held at one moment, as plain numbers, so that two moments can be mixed number by number.
//  theta, roll, yaw   the body tipped nose-down, rolled (left side up) and turned, in radians; at: where it is moved to
//  head               nod, turn, tilt
//  wl, wr             a wing: [raise, sweep back, elbow raise, elbow sweep, wrist raise, wrist sweep, elbow twist,
//                     wrist twist (leading edge down), raise about the bird's front-to-back line, swing about upright, size,
//                     tip forward about the side-to-side line]
//  ll, lr             a leg: [planted (1: the foot stays where it is on the ground whatever the body does), hip back,
//                     ankle, the planted foot's own step x y z, toes curled]
interface Hold { theta: number; roll: number; yaw: number; at: number[]; head: number[]; wl: number[]; wr: number[]; ll: number[]; lr: number[] }
const mix = (a: Hold, b: Hold, t: number): Hold => {
  const m = (p: number[], q: number[]) => p.map((v, i) => v + (q[i] - v) * t);
  return { theta: a.theta + (b.theta - a.theta) * t, roll: a.roll + (b.roll - a.roll) * t, yaw: a.yaw + (b.yaw - a.yaw) * t, at: m(a.at, b.at), head: m(a.head, b.head), wl: m(a.wl, b.wl), wr: m(a.wr, b.wr), ll: m(a.ll, b.ll), lr: m(a.lr, b.lr) };
};

interface Pose { q: Quat[]; d: V3[]; s: number[] }

export function birdRig(P: Float32Array, o: BirdOptions): BirdRig {
  const count = P.length / 3;
  let span = 1e-6, tall = 1e-6;
  for (let i = 0; i < count; i++) span = Math.max(span, Math.abs(P[i * 3]));
  const shoulder = o.shoulder * span, reach = Math.max(span - shoulder, 1e-6), K = 3, STEPS = 16, station = [0, 0.42, 0.76];
  const trunk = (i: number) => Math.abs(P[i * 3]) < shoulder;
  for (let i = 0; i < count; i++) if (trunk(i)) tall = Math.max(tall, P[i * 3 + 1]);

  // The feet: the lowest of the trunk, away from the middle (a tail tip that touches the ground is in the middle).
  const low: number[] = [];
  for (let i = 0; i < count; i++) if (trunk(i) && P[i * 3 + 1] < tall * 0.05) low.push(i);
  const wide = low.map((i) => Math.abs(P[i * 3])).sort((a, b) => a - b), legX = wide[Math.floor(wide.length / 2)] ?? shoulder * 0.4;
  const footZ = low.filter((i) => Math.abs(P[i * 3]) > legX * 0.5).map((i) => P[i * 3 + 2]).sort((a, b) => a - b);
  const behind = (footZ[Math.floor(footZ.length * 0.03)] ?? 0) - tall * 0.03;
  // (the hind toe reaches further back than that, but only down at the ground)
  const heel = (footZ[0] ?? 0) - tall * 0.01;
  // The legs end where the two sides meet: the lowest height at which there is body in the middle.
  const SL = 60, inner = new Float32Array(SL).fill(Infinity);
  for (let i = 0; i < count; i++) {
    if (!trunk(i) || P[i * 3 + 2] < behind || P[i * 3 + 1] >= tall * 0.6) continue;
    const b = Math.min(SL - 1, Math.floor((P[i * 3 + 1] / (tall * 0.6)) * SL));
    inner[b] = Math.min(inner[b], Math.abs(P[i * 3]));
  }
  let hip = tall * 0.6;
  for (let b = 0; b < SL; b++) if (inner[b] < legX * 0.25) { hip = (b / SL) * tall * 0.6; break; }
  hip = o.legs > 0 ? o.legs * tall : Math.max(hip, tall * 0.04);
  const band = hip * 0.3, ankle = hip * 0.45;
  // (a webbed foot can spread wider than the shoulder line: what is that low and that near the legs is foot, not wing)
  const under = (i: number) => trunk(i) || (P[i * 3 + 1] < hip * 0.5 && Math.abs(P[i * 3]) < legX * 3.2);
  const leg = (i: number) => under(i) && P[i * 3 + 1] < hip + band && (P[i * 3 + 2] >= behind || (P[i * 3 + 1] < tall * 0.05 && P[i * 3 + 2] >= heel && Math.abs(P[i * 3]) > legX * 0.5));

  // The body's long axis, seen from the side: the direction its points are most spread in (the first principal axis).
  let my = 0, mz = 0, nb = 0;
  for (let i = 0; i < count; i++) if (trunk(i) && P[i * 3 + 1] >= hip) { my += P[i * 3 + 1]; mz += P[i * 3 + 2]; nb++; }
  my /= nb || 1; mz /= nb || 1;
  let syy = 0, szz = 0, syz = 0;
  for (let i = 0; i < count; i++) if (trunk(i) && P[i * 3 + 1] >= hip) { const y = P[i * 3 + 1] - my, z = P[i * 3 + 2] - mz; syy += y * y; szz += z * z; syz += y * z; }
  let lean = 0.5 * Math.atan2(2 * syz, szz - syy);
  // (toward the head: the end that is up, or for a level body the end that is forward)
  if (Math.sin(lean) < -0.3 || (Math.abs(Math.sin(lean)) <= 0.3 && Math.cos(lean) < 0)) lean += Math.PI;
  if (lean > Math.PI) lean -= 2 * Math.PI;
  const A: V3 = [0, Math.sin(lean), Math.cos(lean)], U: V3 = [0, Math.cos(lean), -Math.sin(lean)];
  const along = (i: number) => (P[i * 3 + 1] - my) * A[1] + (P[i * 3 + 2] - mz) * A[2];
  let t0 = Infinity, t1 = -Infinity;
  for (let i = 0; i < count; i++) if (trunk(i) && P[i * 3 + 1] >= hip) { const t = along(i); if (t < t0) t0 = t; if (t > t1) t1 = t; }
  const neck = t0 + o.neck * (t1 - t0), collar = (t1 - t0) * 0.07;
  let ny = 0, nz = 0, nn = 0;
  for (let i = 0; i < count; i++) if (trunk(i) && P[i * 3 + 1] >= hip && Math.abs(along(i) - neck) < collar) { ny += P[i * 3 + 1]; nz += P[i * 3 + 2]; nn++; }

  // What is wing and what is body beside it. Being further out than the shoulder line is not enough: a penguin's
  // flank runs the whole height of its body along that line, and its belly can be wider than its shoulders, and none
  // of that may move with the flipper. So a wing is also known by where it is: a little way out it is clear of the
  // body, and there its middle and its thickness are measured, slice by slice; that shape is carried back in along
  // the wing's own line to the shoulder, and only what is inside it (or near it, fading) is wing.
  const rootOf: Record<number, (f: number, y: number, z: number) => number> = {}, rootLine: Record<number, (f: number) => number[] | null> = {};
  for (const side of [1, -1]) {
    const box = Array.from({ length: STEPS }, () => ({ y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity }));
    for (let i = 0; i < count; i++) { const x = P[i * 3] * side - shoulder; if (x < 0) continue; const q = box[Math.min(STEPS - 1, Math.floor((x / reach) * STEPS))], y = P[i * 3 + 1], z = P[i * 3 + 2]; q.y0 = Math.min(q.y0, y); q.y1 = Math.max(q.y1, y); q.z0 = Math.min(q.z0, z); q.z1 = Math.max(q.z1, z); }
    const A0 = 3, B0 = 6, mid = (q: typeof box[0]) => [(q.y0 + q.y1) / 2, (q.z0 + q.z1) / 2], a = mid(box[A0]), c = mid(box[B0]), fa = (A0 + 0.5) / STEPS, fc = (B0 + 0.5) / STEPS;
    let hy = 0, hz = 0;
    for (let k = A0; k <= B0; k++) { hy = Math.max(hy, (box[k].y1 - box[k].y0) / 2); hz = Math.max(hz, (box[k].z1 - box[k].z0) / 2); }
    const ok = [a, c].flat().every(Number.isFinite), fade = reach * 0.08;
    rootLine[side] = (f) => (ok && f <= fa ? [a[0] + ((c[0] - a[0]) * (f - fa)) / (fc - fa), a[1] + ((c[1] - a[1]) * (f - fa)) / (fc - fa)] : null);
    rootOf[side] = (f, y, z) => {
      if (!ok || f > fa) return 1;
      const t = (f - fa) / (fc - fa), dy = Math.max(0, Math.abs(y - (a[0] + (c[0] - a[0]) * t)) - hy * 1.15), dz = Math.max(0, Math.abs(z - (a[1] + (c[1] - a[1]) * t)) - hz * 1.15);
      return 1 - smooth(0, fade, Math.hypot(dy, dz));
    };
  }
  // The joints: body, head, then each wing from the shoulder out, then each leg from the hip down.
  const joints: Joint[] = [{ name: 'body', parent: -1, at: [0, my, mz] }, { name: 'head', parent: 0, at: [0, nn ? ny / nn : my, nn ? nz / nn : mz] }];
  const wingAt: Record<number, number> = {}, legAt: Record<number, number> = {}, shank: Record<number, number> = {}, knuckle: Record<number, number> = {}, toeLong: Record<number, number> = {};
  const toeTop = ankle * 0.5, toeNear = tall * 0.015, toeFar = tall * 0.05;
  for (const side of [1, -1]) {
    // (the line a wing runs along: its middle height and depth, slice by slice out from the shoulder)
    const sum = Array.from({ length: STEPS }, () => [0, 0, 0]);
    for (let i = 0; i < count; i++) { const x = P[i * 3] * side; if (x < shoulder) continue; const b = Math.min(STEPS - 1, Math.floor(((x - shoulder) / reach) * STEPS)); sum[b][0] += P[i * 3 + 1]; sum[b][1] += P[i * 3 + 2]; sum[b][2]++; }
    let last = [my, mz];
    const line = sum.map((q) => (q[2] ? (last = [q[0] / q[2], q[1] / q[2]]) : last));
    wingAt[side] = joints.length;
    // (the shoulder is on the wing's own line carried in to the body, not in the middle of whatever body is beside it)
    for (let k = 0; k < K; k++) { const q = rootLine[side](station[k]) ?? line[Math.min(STEPS - 1, Math.floor(station[k] * STEPS))]; joints.push({ name: `wing_${side > 0 ? 'l' : 'r'}_${k + 1}`, parent: k === 0 ? 0 : joints.length - 1, at: [side * (shoulder + station[k] * reach), q[0], q[1]] }); }
  }
  for (const side of [1, -1]) {
    let x = 0, z = 0, m = 0;
    for (let i = 0; i < count; i++) if (leg(i) && P[i * 3] * side > 0 && P[i * 3 + 1] < hip && P[i * 3 + 1] > ankle) { x += P[i * 3]; z += P[i * 3 + 2]; m++; }
    const lx = m ? x / m : side * legX, lz = m ? z / m : mz;
    // (the toes: what is low and ahead of the shank, on two joints so that they can curl)
    let tip = lz + toeFar;
    for (let i = 0; i < count; i++) if (leg(i) && P[i * 3] * side > 0 && P[i * 3 + 1] < toeTop) tip = Math.max(tip, P[i * 3 + 2]);
    const base = joints.length, name = `leg_${side > 0 ? 'l' : 'r'}`;
    legAt[side] = base; shank[side] = lz; knuckle[side] = lz + toeFar + (tip - lz - toeFar) * 0.45; toeLong[side] = Math.max(tip - lz, 1e-6);
    joints.push({ name: `${name}_1`, parent: 0, at: [lx, hip, lz] }, { name: `${name}_2`, parent: base, at: [lx, ankle, lz] },
      { name: `${name}_3`, parent: base + 1, at: [lx, toeTop * 0.4, lz + toeNear] }, { name: `${name}_4`, parent: base + 2, at: [lx, toeTop * 0.4, knuckle[side]] });
  }

  const edge = reach * 0.14;
  const skin = (i: number): Skin => {
    const x = P[i * 3], y = P[i * 3 + 1], side = x >= 0 ? 1 : -1, out = Math.abs(x) - shoulder;
    const core = (): Skin => {
      if (leg(i)) {
        const base = legAt[side], t = smooth(hip + band, hip - band * 0.4, y);
        if (y < toeTop && P[i * 3 + 2] > shank[side] + toeNear) {
          const z = P[i * 3 + 2], soft = toeLong[side] * 0.15, v = smooth(knuckle[side] - soft, knuckle[side] + soft, z);
          if (v > 0) return { j: [base + 2, base + 3], w: [1 - v, v] };
          const u = smooth(shank[side] + toeNear, shank[side] + toeFar, z);
          return { j: [base + 1, base + 2], w: [1 - u, u] };
        }
        if (y < ankle + band * 0.5) { const u = smooth(ankle + band * 0.5, ankle - band * 0.5, y); return { j: [base, base + 1], w: [1 - u, u] }; }
        return { j: [0, base], w: [1 - t, t] };
      }
      const t = smooth(neck - collar, neck + collar, along(i));
      return t > 0 ? { j: [0, 1], w: [1 - t, t] } : { j: [0], w: [1] };
    };
    // (a foot is never part wing, however near the shoulder line its toes spread)
    if (out <= -edge || leg(i)) return core();
    // (round the shoulder line the body hands over to the wing gradually, so the skin there does not tear)
    const share = smooth(-edge, edge, out) * rootOf[side](out / reach, y, P[i * 3 + 2]);
    if (share <= 0) return core();
    const f = Math.max(0, out / reach), base = wingAt[side];
    let k = 0;
    while (k < K - 1 && f >= station[k + 1]) k++;
    // (a joint's bend is spread over the stretch just inside it)
    const t = k < K - 1 ? smooth(station[k + 1] - 0.1, station[k + 1], f) : 0, wing: Skin = t > 0 ? { j: [base + k, base + k + 1], w: [1 - t, t] } : { j: [base + k], w: [1] };
    if (share >= 1) return wing;
    const rest = core();
    return { j: [...wing.j, ...rest.j], w: [...wing.w.map((v) => v * share), ...rest.w.map((v) => v * (1 - share))] };
  };

  // Where soft plumage grows. The head is taken as a ball (its middle, and how far its points mostly are from it); the
  // bill is what stands out of that ball to the front.
  const headAt = [0, 0, 0], reachOf: number[] = [];
  let headCount = 0;
  for (let i = 0; i < count; i++) if (trunk(i) && P[i * 3 + 1] >= hip && along(i) > neck) { headAt[0] += P[i * 3]; headAt[1] += P[i * 3 + 1]; headAt[2] += P[i * 3 + 2]; headCount++; }
  for (let k = 0; k < 3; k++) headAt[k] /= headCount || 1;
  const far = (i: number) => Math.hypot(P[i * 3] - headAt[0], P[i * 3 + 1] - headAt[1], P[i * 3 + 2] - headAt[2]);
  for (let i = 0; i < count; i++) if (trunk(i) && P[i * 3 + 1] >= hip && along(i) > neck) reachOf.push(far(i));
  reachOf.sort((a, b) => a - b);
  const ball = reachOf[Math.floor(reachOf.length * 0.5)] ?? tall * 0.1;
  const fur = (i: number): number => {
    const y = P[i * 3 + 1], out = Math.abs(P[i * 3]) - shoulder, t = (along(i) - t0) / Math.max(t1 - t0, 1e-6);
    // (legs and feet bare, feathered from the thigh up)
    const up = leg(i) ? smooth(hip * 0.8, hip * 1.15, y) : 1;
    // (a flipper is close-feathered all over; a flying wing is flight feathers, with down only at its root)
    const wing = 1 - (o.walks && !o.folds ? 0.45 : 0.88) * smooth(0, edge * 1.6, out);
    const head = trunk(i) && along(i) > neck - collar ? smooth(neck + collar, neck - collar, along(i)) * 0.45 + 0.55 : 1;
    // (the bill stands out ahead of the head at the head's own height; the throat and breast below it are feathered)
    const bill = trunk(i) && along(i) > neck && P[i * 3 + 2] > headAt[2] && Math.abs(y - headAt[1]) < ball * 0.85 ? 1 - smooth(ball * 1.05, ball * 1.3, far(i)) : 1;
    const tail = 0.2 + 0.8 * smooth(0.08, 0.24, t);
    return clamp(up * wing * head * bill * (trunk(i) ? tail : 1));
  };

  // From a hold to every joint's turn and move.
  const rest = (j: number): V3 => joints[j].at, hipRel = (side: number): V3 => { const h = rest(legAt[side]), b = rest(0); return [h[0] - b[0], h[1] - b[1], h[2] - b[2]]; };
  const solve = (h: Hold): Pose => {
    const q: Quat[] = joints.map(() => [0, 0, 0, 1]), d: V3[] = joints.map(() => [0, 0, 0]), s = joints.map(() => 1);
    const body = mul(quatAxis(Z, h.roll), quatAxis(Y, h.yaw), quatAxis(X, h.theta)), back = conj(body);
    q[0] = body; d[0] = [h.at[0], h.at[1], h.at[2]];
    q[1] = mul(quatAxis(Y, h.head[1]), quatAxis(X, h.head[0]), quatAxis(Z, h.head[2]));
    for (const side of [1, -1]) {
      const w = side > 0 ? h.wl : h.wr, b = wingAt[side];
      q[b] = mul(quatAxis(X, w[11]), quatAxis(Z, w[8]), quatAxis(Y, w[9]), quatAxis(A, side * w[0]), quatAxis(U, side * w[1]));
      s[b] = w[10];
      q[b + 1] = mul(quatAxis(A, side * w[2]), quatAxis(U, side * w[3]), quatAxis(X, w[6]));
      q[b + 2] = mul(quatAxis(A, side * w[4]), quatAxis(U, side * w[5]), quatAxis(X, w[7]));
      // A planted foot is held where it is on the ground: the leg undoes the body's turn and its move.
      const l = side > 0 ? h.ll : h.lr, g = legAt[side], rel = hipRel(side), kept = turn(back, [rel[0] + l[3] - h.at[0], rel[1] + l[4] - h.at[1], rel[2] + l[5] - h.at[2]]);
      q[g] = blend(quatAxis(X, l[1]), back, l[0]);
      d[g] = [(kept[0] - rel[0]) * l[0], (kept[1] - rel[1]) * l[0], (kept[2] - rel[2]) * l[0]];
      q[g + 1] = quatAxis(X, l[2] * (1 - l[0]));
      q[g + 2] = q[g + 3] = quatAxis(X, l[6] * (1 - l[0]));
    }
    return { q, d, s };
  };
  let memo: { key: string; pose: Pose } | null = null;
  const clip = (name: string, beats: number, keys: number, hold: (u: number) => Hold, once = false): Clip => {
    const at = (ph: number) => { const key = `${name}:${ph}`; if (!memo || memo.key !== key) memo = { key, pose: solve(hold(ph * beats)) }; return memo.pose; };
    return sampled(name, beats, keys, joints.length, (j, ph) => at(ph).q[j], (j, ph) => (j === 0 || joints[j].name.endsWith('_1') && joints[j].name.startsWith('leg') ? at(ph).d[j] : null), once, (j, ph) => (joints[j].name.startsWith('wing') && joints[j].name.endsWith('_1') ? at(ph).s[j] : null));
  };

  const g0 = clamp(o.amplitude * 1.25, 0, 1.6), air = tall * 0.7;
  // The wings folded against the body. A real wing closes like a fan, its feathers sliding over each other until it
  // is a narrow blade along the flank; a mesh cannot slide over itself, so the folded wing is swept back to lie along
  // the body (and no steeper than a resting wing lies), bent a little at elbow and wrist, rolled down onto the flank,
  // and drawn in smaller.
  const FOLD = [-38 * DEG, 84 * DEG, 0, -14 * DEG, 0, 16 * DEG, 0, 0, 0, 0, 0.56, clamp(lean - 40 * DEG, 0, 30 * DEG)], OPEN = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0];
  // The wing at a point in its beat (0 at the top of the stroke). `down` and `up` are how far through each stroke.
  const D = 0.52;
  const beat = (p: number, g: number): number[] => {
    const f = p - Math.floor(p), dn = f < D ? Math.sin((Math.PI * f) / D) : 0, up = f >= D ? Math.sin((Math.PI * (f - D)) / (1 - D)) : 0;
    const c = f < D ? Math.cos((Math.PI * f) / D) : -Math.cos((Math.PI * (f - D)) / (1 - D)), e = (12 + 52 * c) * g * DEG;
    return [e * 0.72, (-2 + 10 * c + 12 * up) * DEG, e * 0.28 + (10 * dn - 34 * up) * g * DEG, 28 * up * g * DEG, (12 * dn - 30 * up) * g * DEG, (4 + 36 * up * g) * DEG, (8 * dn - 14 * up) * g * DEG, (10 * dn - 22 * up) * g * DEG, 0, 0, 1, 0];
  };
  const stroke = (p: number) => { const f = p - Math.floor(p); return f < D ? Math.cos((Math.PI * f) / D) : -Math.cos((Math.PI * (f - D)) / (1 - D)); };
  const GLIDE = [7 * DEG, 5 * DEG, 2 * DEG, 8 * DEG, -1 * DEG, 13 * DEG, -2 * DEG, -3 * DEG, 0, 0, 1, 0];
  // (tucked, the legs lie back along the belly, pressed up under the tail)
  const tucked = Math.PI / 2 - lean + 0.6;
  // The head in flight. A standing bird holds its head up over a reared body; a flying one carries it low, in line
  // with the body and stretched out ahead, its bill pointing a little below the way it is going. So when the body
  // tips forward the head goes with it, and is turned back up only by what the tip is past that downward look.
  const headFor = (theta: number) => -0.6 * Math.max(0, theta - 35 * DEG);
  // In the air: the body's long axis `nose` radians above level, `lift` above the ground, the legs hanging (0) or
  // tucked (1).
  const flying = (p: number, g: number, nose: number, lift: number, tuck: number, wings = beat(p, g), curl = 1): Hold => {
    const theta = lean - nose + 0.03 * stroke(p) * g, hang = -theta, hipTurn = hang + (tucked - hang) * tuck;
    // (a foot off the ground is not held flat: the toes curl under, clenched once the legs are tucked)
    const l = [0, hipTurn, 0.1 * tuck, 0, 0, 0, curl * (50 + 35 * tuck) * DEG];
    return { theta, roll: 0, yaw: 0, at: [0, lift - tall * 0.03 * g * stroke(p), 0], head: [headFor(theta), 0, 0], wl: wings, wr: wings, ll: l, lr: l };
  };
  const gliding = (u: number): Hold => {
    const s = Math.sin((Math.PI * u) / 2), h = flying(0.26, 0, 5 * DEG, air + tall * 0.02 * s, 1, GLIDE);
    return { ...h, roll: 0.05 * s, wl: GLIDE.map((v, i) => v + (i === 0 ? 0.03 * s : 0)), wr: GLIDE.map((v, i) => v - (i === 0 ? 0.03 * s : 0)) };
  };
  // On the ground. `life` is how much it looks about and breathes; a flyer stands with its wings folded.
  const standing = (u: number, life: number, wings: number[]): Hold => {
    const w = (Math.PI * 2 * u) / 12, shift = wings.map((v, i) => v + (i === 0 ? life * 1.5 * DEG * Math.sin(4 * w) : 0)), foot = [1, 0, 0, 0, 0, 0, 0];
    return { theta: life * 0.012 * Math.sin(2 * w), roll: 0, yaw: 0, at: [0, life * tall * 0.004 * Math.sin(4 * w), 0], head: [life * 0.07 * Math.sin(2 * w + 1), life * (0.34 * Math.sin(w) + 0.1 * Math.sin(3 * w)), life * 0.05 * Math.sin(3 * w + 2)], wl: shift, wr: shift, ll: foot, lr: foot };
  };
  // Leaving the ground, over five beats: crouch and throw the wings up (the first), then leap and climb.
  const takeoff = (u: number): Hold => {
    const crouch = tall * 0.07 * smooth(0, 0.8, u), start = standing(0, 0, FOLD);
    if (u < 1) {
      const h = mix(start, { ...start, theta: 0.15, at: [0, -crouch, 0], head: [-0.1, 0, 0] }, smooth(0, 0.8, u)), w = FOLD.map((v, i) => v + (beat(0, 1.25)[i] - v) * smooth(0.2, 0.98, u));
      return { ...h, wl: w, wr: w };
    }
    const k = (u - 1) / 4, rise = 1 - (1 - k) * (1 - k), g = 1.25 - 0.25 * k, nose = (42 - 36 * smooth(0.35, 1, k)) * DEG;
    const h = flying(u - 1, g, nose, -crouch + (air + crouch) * rise, smooth(0.3, 0.8, k));
    // (the body swings from its crouch to its climb as the legs push off, and the feet leave the ground)
    const push = smooth(0, 0.5, u - 1), on = 1 - smooth(0, 0.3, u - 1), theta = 0.15 + (h.theta - 0.15) * push;
    return { ...h, theta, head: [headFor(theta) * push - 0.1 * (1 - push), 0, 0], ll: [on, h.ll[1], h.ll[2], 0, 0, 0, h.ll[6]], lr: [on, h.lr[1], h.lr[2], 0, 0, 0, h.lr[6]] };
  };
  // Coming down, over five beats: rear up and brake, reach with the legs, take the ground, fold.
  const landing = (u: number): Hold => {
    const k = u / 5, nose = (6 + 52 * smooth(0.08, 0.55, k)) * DEG, g = 1 + 0.35 * smooth(0.1, 0.5, k), down = smooth(0, 0.8, k), on = smooth(0.74, 0.8, k);
    const h = flying(u, g, nose, air * (1 - down), 1 - smooth(0.1, 0.45, k)), end = standing(0, 0, FOLD), settle = smooth(0.8, 0.97, k);
    // (the legs reach forward for the ground, and give as they take the weight)
    const give = tall * 0.06 * Math.sin(Math.PI * clamp((k - 0.78) / 0.22)), reachOut = -0.3 * smooth(0.3, 0.6, k) * (1 - on);
    // (the toes open as the legs reach)
    const legs = [on, h.ll[1] + reachOut, h.ll[2], 0, 0, 0, h.ll[6] * (1 - smooth(0.3, 0.6, k))], fold = smooth(0.84, 1, k), w = h.wl.map((v, i) => v + (FOLD[i] - v) * fold);
    const flown: Hold = { ...h, at: [0, h.at[1] * (1 - on) - give, 0], ll: legs, lr: legs, wl: w, wr: w };
    return mix(flown, { ...end, wl: w, wr: w, ll: legs, lr: legs, at: [0, -give, 0] }, settle);
  };

  // On the ground. The body turns about its hips, not its middle, so that a bird bending down keeps its legs.
  const hips: V3 = [0, hip - joints[0].at[1], (joints[legAt[1]].at[2] + joints[legAt[-1]].at[2]) / 2 - joints[0].at[2]];
  const about = (theta: number, drop = 0): number[] => { const t = turn(quatAxis(X, theta), hips); return [0, hips[1] - t[1] - drop, hips[2] - t[2]]; };
  if (!o.walks) {
    const fly = (u: number) => flying(u, g0, 6 * DEG, air, 1);
    // The whole of it in one loop, to watch: stand, take off, fly, glide, fly, land, stand.
    const flight = (u: number): Hold => {
      if (u < 3) return standing(u, Math.sin((Math.PI * u) / 3) ** 2, FOLD);
      if (u < 8) { const h = takeoff(u - 3), k = smooth(6.5, 8, u); return mix(h, fly(u - 4), k * smooth(7, 8, u)); }
      if (u < 14) return fly(u - 4);
      if (u < 19) return mix(fly(u - 4), gliding(u - 14), smooth(14, 15, u) * (1 - smooth(18, 19, u)));
      if (u < 22) return fly(u - 4);
      if (u < 27) return landing(u - 22);
      return standing(0, 0, FOLD);
    };
    // Walking, two steps to the cycle. A leg swings from the hip; the foot stays flat while it carries the bird and is
    // picked up, toes closing, as it comes forward. The head nods once a step, as a walking bird's does to keep its
    // eye still between steps (Frost, "The optokinetic basis of head-bobbing in the pigeon", J. Exp. Biol. 74, 1978).
    const walk = (u: number): Hold => {
      const w = Math.PI * u, swing = 0.38, h = standing(0, 0, FOLD);
      const one = (side: number) => { const s = side > 0 ? w : w + Math.PI, up = Math.max(0, Math.sin(s)), turnAt = swing * Math.cos(s); return [0, turnAt, -turnAt + 0.9 * up, 0, 0, 0, 0.7 * up]; };
      // (the body sinks a little when the legs are apart and rises as one passes under it)
      return { ...h, theta: 0.07, roll: 0.035 * Math.sin(w), yaw: 0.05 * Math.cos(w), at: about(0.07, tall * (0.012 + 0.012 * Math.cos(2 * w))), head: [0.1 * Math.sin(2 * w + 0.6) - 0.04, -0.03 * Math.cos(w), -0.03 * Math.sin(w)], ll: one(1), lr: one(-1) };
    };
    // A hop, both feet together: sink, spring, the feet drawn up and the wings flicked half open for balance, land
    // and sink again.
    const hop = (u: number): Hold => {
      const f = u / 2 - Math.floor(u / 2), h = standing(0, 0, FOLD), sink = tall * 0.07 * (smooth(0, 0.22, f) * (1 - smooth(0.22, 0.32, f)) + smooth(0.62, 0.74, f) * (1 - smooth(0.74, 1, f)));
      const airborne = f > 0.3 && f < 0.66 ? Math.sin((Math.PI * (f - 0.3)) / 0.36) : 0, on = 1 - smooth(0.3, 0.34, f) * (1 - smooth(0.62, 0.66, f)), lean0 = 0.16 * smooth(0, 0.25, f) * (1 - smooth(0.4, 0.7, f));
      const flick = 0.4 * airborne, w = FOLD.map((v, i) => v + (beat(0.2, 0.6)[i] - v) * flick), l = [on, 0.5 * airborne, 0.9 * airborne, 0, 0, 0, 0.9 * airborne];
      const at = about(lean0, sink);
      return { ...h, theta: lean0, at: [0, at[1] + tall * 0.2 * airborne, at[2]], head: [-lean0 * 0.7 + 0.08 * airborne, 0, 0], wl: w, wr: w, ll: l, lr: l };
    };
    // Bending down to pick something up: look, tip forward from the hips until the bill is at the ground, the tail
    // going up as the head goes down, jab twice, and come back up.
    const reachDown = clamp(lean + 6 * DEG, 0.5, 1.3);
    const peck = (u: number): Hold => {
      const h = standing(u, 0.3, FOLD), down = smooth(2, 3.4, u) * (1 - smooth(6.6, 8.2, u)), jab = down > 0.98 ? Math.max(0, Math.sin(Math.PI * (u - 3.6))) ** 2 * (u < 5.6 ? 1 : 0) : 0;
      const theta = reachDown * down + 0.05 * jab, look = 0.3 * smooth(0.6, 1.4, u) * (1 - smooth(1.6, 2.4, u));
      // (bent over, the folded wings lie flat along the back, not tilted up as they sit on a standing bird)
      const w = h.wl.map((v, i) => (i === 11 ? v * (1 - down) : v));
      return { ...h, wl: w, wr: w, theta, at: about(theta, tall * (0.07 * down + 0.015 * jab)), head: [h.head[0] * (1 - down) + 0.45 * down + 0.3 * jab + 0.25 * look, h.head[1] * (1 - down), look * 0.6] };
    };
    return { joints, skin, fur, clips: [
      clip('flight', 29, 29 * 16, flight),
      clip('fly', 1, 24, fly),
      clip('glide', 4, 32, gliding),
      clip('takeoff', 5, 80, (u) => { const h = takeoff(u); return mix(h, fly(u - 1), smooth(4, 5, u)); }, true),
      clip('land', 5, 80, (u) => { const h = landing(u); return mix(fly(u), h, smooth(0, 0.6, u)); }, true),
      clip('idle', 12, 96, (u) => standing(u, 1, FOLD)),
      clip('walk', 2, 48, walk),
      clip('hop', 2, 48, hop),
      clip('peck', 10, 120, peck),
    ] };
  }

  // The walker (the owner's reference recordings of penguins, 2026-12-04). A flipper at rest hangs down the side;
  // walking, it is held a little out and back for balance; running, both are thrown out and back and the body leans
  // into it.
  const high = joints[0].at[1], HANG = 0.42;
  // (a flipper: lowered by `down` from how it was made, swung `back`, its tip trailing by `lag`)
  const flipperAt = (side: number, down: number, back: number, lag = 0): number[] => (o.folds ? FOLD : [0, 0, lag, 0, 0, 0, 0, 0, -side * down, side * back, 1, 0]);
  const gait = (u: number, rock: number, stride: number, clear: number, lean0: number, out: number, back: number): Hold => {
    const w = 2 * Math.PI * u, roll = rock * Math.sin(w), yaw = 0.09 * Math.cos(w), late = rock * Math.sin(w - 0.5);
    // (an upside-down pendulum: the body turns about the ground under it, so its middle swings over the standing foot)
    // (and it leans from the hips, so that leaning into a run does not leave the legs behind)
    const tip = about(lean0), at = [-high * Math.sin(roll), high * (Math.cos(roll) - 1) + tall * 0.012 * Math.sin(w) ** 2 + tip[1], tip[2]];
    // (the flippers swing against the rock to keep the balance)
    const flipper = (side: number) => { const f = flipperAt(side, HANG - out, back + 0.1 * Math.sin(w + (side > 0 ? 0 : Math.PI)), -side * 0.2 * late); if (!o.folds) f[8] -= 0.6 * roll; return f; };
    const foot = (side: number) => { const s = side > 0 ? w : w + Math.PI; return [1, 0, 0, 0, clear * Math.max(0, Math.sin(s)), -stride * Math.cos(s), 0]; };
    return { theta: lean0 + 0.02 * Math.cos(2 * w), roll, yaw, at, head: [-lean0 * 0.8 + 0.03 * Math.cos(2 * w), -yaw * 0.6, -roll * 0.75], wl: flipper(1), wr: flipper(-1), ll: foot(1), lr: foot(-1) };
  };
  const sway = o.sway / 0.3;
  const waddle = (u: number) => gait(u, 0.17 * sway, tall * 0.1, tall * 0.04, 0.06, 0.12, 0.3);
  // (running: quicker, longer steps, less rock, leaning forward, the flippers out and back)
  const run = (u: number) => gait(u, 0.1 * sway, tall * 0.16, tall * 0.06, 0.26, 0.75, 0.55);
  const still = (u: number, life: number): Hold => {
    const w = (Math.PI * 2 * u) / 12, h = standing(u, life, o.folds ? FOLD : OPEN), f = (side: number) => flipperAt(side, HANG - life * 0.05 * Math.sin(2 * w + side), 0.15);
    return { ...h, roll: life * 0.03 * Math.sin(w), wl: f(1), wr: f(-1) };
  };
  // Flapping, standing: it draws itself up, throws its flippers out level and beats them fast and shallow, eight
  // beats, then lets them down.
  const flap = (u: number): Hold => {
    const on = smooth(0, 0.5, u) * (1 - smooth(2.4, 3, u)), beats = Math.sin(2 * Math.PI * 4.5 * (u - 0.4)) * smooth(0.3, 0.6, u) * (1 - smooth(2.2, 2.6, u)), h = still(0, 0);
    const f = (side: number) => { const v = flipperAt(side, HANG * (1 - on) - 0.5 * on - 0.3 * beats, 0.15 + 0.2 * on, side * 0.25 * beats); return v; };
    return { ...h, theta: -0.07 * on, at: [0, tall * (0.012 * on + 0.006 * beats), 0], head: [0.06 * on, 0, 0], wl: o.folds ? h.wl : f(1), wr: o.folds ? h.wr : f(-1) };
  };
  // Shaking its head: a quick turn from side to side, a dozen times, the head rolling a little with each turn and the
  // shake running down into the shoulders.
  const shake = (u: number): Hold => {
    const on = smooth(0.4, 0.6, u) * (1 - smooth(1.5, 2, u)), turnBy = Math.sin(2 * Math.PI * 6 * (u - 0.4)) * on, h = still(u, 0.2);
    const f = (side: number) => flipperAt(side, HANG - 0.12 * on - side * 0.05 * turnBy, 0.15 + 0.1 * on);
    return { ...h, yaw: -0.05 * turnBy, head: [-0.08 * on, 0.55 * turnBy, 0.16 * Math.sin(2 * Math.PI * 6 * (u - 0.4) + 1) * on], wl: o.folds ? h.wl : f(1), wr: o.folds ? h.wr : f(-1) };
  };
  return { joints, skin, fur, clips: [clip('waddle', 1, 32, waddle), clip('run', 0.6, 32, (u) => run(u / 0.6)), clip('idle', 12, 96, (u) => still(u, 1)), clip('flap', 3, 144, flap), clip('shake', 3, 144, shake)] };
}
