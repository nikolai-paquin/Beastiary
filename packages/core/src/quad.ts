// The four-legged rig. An animal that stands on four legs (a deer) is left as it was made: standing, facing +z. It is
// read into a trunk of two joints (hindquarters and chest, so the back can bend), a neck of two and a head, and four
// legs of three (the upper leg from inside the body down, the lower leg below knee or hock, and the pastern and
// hoof), with nothing but its shape to go by:
//  feet   the lowest of it, in two groups, fore and hind;
//  belly  the lowest height at which there is body midway between the fore and the hind feet. What is below that
//         and out to one side is a leg;
//  knee   where a leg's own line bends most (a hind leg's hock is a clear corner), or about half way up it;
//  neck   what is ahead of and above the shoulders, measured along the line from the shoulder to the nose. Antlers,
//         which sweep back over the neck, are told from it by the gap of air between them and are part of the head.
//
// The legs are placed, not swung: each foot is given a place to be (on the ground and moving back under the body
// while it carries weight, lifted and brought forward while it does not), and the two long bones of the leg are
// turned to reach it (the two-bone solution by the law of cosines). So a foot on the ground stays on the ground
// whatever the body above it does.
//
// The gaits are the footfall patterns of Hildebrand ("Symmetrical gaits of horses", Science 150, 1965, and "The
// quadrupedal gaits of vertebrates", BioScience 39, 1989): the walk is a lateral sequence with each foot on the
// ground more than half the time (hind, fore of the same side, other hind, other fore); the trot moves the
// diagonal pairs together; the gallop lands the hind feet one after the other, then the fore feet, then leaves the
// ground altogether, the back bending to gather the legs under and stretching to throw them out.
import type { Clip, Joint, Skin, V3 } from './geometry';
import { clamp, quatAxis, quatMul, type Quat } from './kit';
import { sampled } from './motion';

export interface QuadOptions {
  /** How long the steps are, against the animal's own (1 as made). */
  stride: number;
}
export interface QuadRig {
  joints: Joint[]; skin(i: number): Skin; clips: Clip[];
  /** How much of a coat of fur a point carries, 0 to 1: none on a hoof, an antler or the tip of the nose, short on the
   * lower legs and the face, full on the body. */
  fur(i: number): number;
}

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0];
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
type P2 = [number, number]; // seen from the side: [y, z]
/** A side-on vector turned by an angle about the side-to-side line (as a joint's turn about x turns it). */
const spin = (v: P2, a: number): P2 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const angle = (v: P2) => Math.atan2(v[1], v[0]);

export function quadRig(P: Float32Array, I: Uint32Array | Uint16Array | number[], o: QuadOptions): QuadRig {
  const count = P.length / 3;
  let z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < count; i++) { z0 = Math.min(z0, P[i * 3 + 2]); z1 = Math.max(z1, P[i * 3 + 2]); }
  const S = z1 - z0;

  // The feet, fore and hind, and how far apart the legs of a pair stand.
  // (the middle, side to side, is midway between the feet: a head turned to one side or a lopsided antler moves the
  // middle of the whole, but not that)
  let zf = 0, nf = 0, zh = 0, nh = 0, xl = Infinity, xr = -Infinity;
  for (let i = 0; i < count; i++) if (P[i * 3 + 1] < S * 0.035) { xl = Math.min(xl, P[i * 3]); xr = Math.max(xr, P[i * 3]); }
  const xc = (xl + xr) / 2, wide: number[] = [];
  for (let i = 0; i < count; i++) if (P[i * 3 + 1] < S * 0.035) { const z = P[i * 3 + 2]; if (z > (z0 + z1) / 2) { zf += z; nf++; } else { zh += z; nh++; } wide.push(Math.abs(P[i * 3] - xc)); }
  zf /= nf || 1; zh /= nh || 1;
  wide.sort((a, b) => a - b);
  const legX = wide[Math.floor(wide.length / 2)] ?? S * 0.08, span = zf - zh, zMid = (zf + zh) / 2, between = (z: number) => Math.abs(z - zMid) < span * 0.2;
  // The belly and the back, midway along.
  let belly = Infinity, back = -Infinity;
  for (let i = 0; i < count; i++) if (between(P[i * 3 + 2])) { const y = P[i * 3 + 1]; if (y < belly) belly = y; if (y > back) back = y; }
  const deep = back - belly, middle = (back + belly) / 2;

  // Each leg: its line (its middle, slice by slice up from the ground) and its joints.
  const SL = 24, LEGS = [{ name: 'fl', side: 1, fore: true }, { name: 'fr', side: -1, fore: true }, { name: 'hl', side: 1, fore: false }, { name: 'hr', side: -1, fore: false }];
  const inLeg = (i: number, side: number, fore: boolean) => (P[i * 3] - xc) * side > legX * 0.45 && (P[i * 3 + 2] > zMid) === fore;
  const legs = LEGS.map((l) => {
    const sum = Array.from({ length: SL }, () => [0, 0, 0, Infinity, -Infinity]);
    for (let i = 0; i < count; i++) {
      const y = P[i * 3 + 1];
      if (y >= belly || !inLeg(i, l.side, l.fore)) continue;
      const q = sum[Math.min(SL - 1, Math.floor((y / belly) * SL))];
      q[0] += P[i * 3]; q[1] += P[i * 3 + 2]; q[2]++; q[3] = Math.min(q[3], P[i * 3 + 2]); q[4] = Math.max(q[4], P[i * 3 + 2]);
    }
    let last = [xc + l.side * legX, l.fore ? zf : zh, 0.02 * S];
    const line = sum.map((q) => (q[2] ? (last = [q[0] / q[2], q[1] / q[2], (q[4] - q[3]) / 2]) : last));
    const at = (y: number) => line[clamp(Math.floor((y / belly) * SL), 0, SL - 1)];
    // (the knee or hock: where the leg's line stands furthest off the straight between its ends)
    const lo = Math.floor(SL * 0.3), hi = Math.floor(SL * 0.8), a = line[Math.floor(SL * 0.15)], b = line[SL - 2];
    let kink = Math.floor(SL * 0.5), off = S * 0.012;
    for (let k = lo; k <= hi; k++) { const t = (k - SL * 0.15) / (SL - 2 - SL * 0.15), d = Math.abs(line[k][1] - (a[1] + (b[1] - a[1]) * t)); if (d > off) { off = d; kink = k; } }
    const kneeY = ((kink + 0.5) / SL) * belly, footY = belly * 0.15, top = at(belly * 0.95);
    return { ...l, top: [top[0], belly + deep * 0.3, top[1]] as V3, knee: [at(kneeY)[0], kneeY, at(kneeY)[1]] as V3, foot: [at(footY)[0], footY, at(footY)[1]] as V3, half: Math.max(top[2], S * 0.02), kneeY, footY };
  });

  // (a pair of legs bends at one height: the knees are found leg by leg, and a pose with one leg forward can put them
  // at different heights, so each pair takes the mean of its two)
  for (let k = 0; k < legs.length; k += 2) {
    const y = (legs[k].kneeY + legs[k + 1].kneeY) / 2;
    for (const l of [legs[k], legs[k + 1]]) { l.kneeY = y; l.knee = [l.knee[0], y, l.knee[2]]; }
  }

  // The neck: from the top of the shoulders to the nose.
  const fore = legs[0], base: P2 = [middle + deep * 0.2, fore.top[2] + fore.half];
  let ny = 0, nz = 0, nn = 0;
  for (let i = 0; i < count; i++) if (P[i * 3 + 2] > z1 - S * 0.02) { ny += P[i * 3 + 1]; nz += P[i * 3 + 2]; nn++; }
  const nose: P2 = [ny / (nn || 1), nz / (nn || 1)], long = Math.hypot(nose[0] - base[0], nose[1] - base[1]) || 1, ax: P2 = [(nose[0] - base[0]) / long, (nose[1] - base[1]) / long];
  let up: P2 = [ax[1], -ax[0]];
  if (up[0] < 0) up = [-up[0], -up[1]];
  const along = (i: number) => ((P[i * 3 + 1] - base[0]) * ax[0] + (P[i * 3 + 2] - base[1]) * ax[1]) / long, above = (i: number) => (P[i * 3 + 1] - base[0]) * up[0] + (P[i * 3 + 2] - base[1]) * up[1];
  // (antlers: in each stretch of the neck, what stands clear of it across a gap of air)
  const BINS = 10, T0 = 0.15, T1 = 1.15, heights: number[][] = Array.from({ length: BINS }, () => []);
  const bin = (t: number) => clamp(Math.floor(((t - T0) / (T1 - T0)) * BINS), 0, BINS - 1);
  for (let i = 0; i < count; i++) { const t = along(i); if (t > T0 && t < T1 && P[i * 3 + 2] > fore.top[2] - fore.half * 2 && above(i) > -S * 0.2) heights[bin(t)].push(above(i)); }
  const clear = heights.map((h) => { h.sort((a, b) => a - b); for (let k = Math.floor(h.length / 2); k < h.length - 1; k++) if (h[k + 1] - h[k] > S * 0.025) return (h[k] + h[k + 1]) / 2; return Infinity; });
  // (and antlers are over the neck, never beside its root: only from a third of the way up it, and above its line)
  const antler = (i: number) => { const t = along(i); return t > 0.33 && t < T1 && above(i) > Math.max(clear[bin(t)], S * 0.07); };
  const NECK = [0.02, 0.4, 0.66], centre = (t: number): P2 => {
    let y = 0, z = 0, n = 0;
    for (let i = 0; i < count; i++) if (Math.abs(along(i) - t) < 0.05 && !antler(i) && P[i * 3 + 1] > belly) { y += P[i * 3 + 1]; z += P[i * 3 + 2]; n++; }
    return n ? [y / n, z / n] : [base[0] + ax[0] * long * t, base[1] + ax[1] * long * t];
  };

  // The joints.
  const joints: Joint[] = [{ name: 'body', parent: -1, at: [xc, middle, zMid] }, { name: 'chest', parent: 0, at: [xc, middle, zMid + span * 0.25] }];
  NECK.forEach((t, k) => { const c = centre(t); joints.push({ name: k < 2 ? `neck_${k + 1}` : 'head', parent: joints.length - 1, at: [xc, c[0], c[1]] }); });
  const legAt: number[] = [];
  for (const l of legs) { legAt.push(joints.length); joints.push({ name: `leg_${l.name}_1`, parent: l.fore ? 1 : 0, at: l.top }, { name: `leg_${l.name}_2`, parent: joints.length, at: l.knee }, { name: `leg_${l.name}_3`, parent: joints.length + 1, at: l.foot }); }

  // The skin. Each point is first given to one joint outright, by where it is. Those hard edges would tear and crease
  // the skin wherever a joint turns, so the shares are then spread along the surface itself: each point's shares are
  // averaged with its neighbours' on the mesh, over and over, until every edge has become a soft band a few
  // triangles wide (the smoothing of skin weights over the mesh, as in Baran and Popović, "Automatic rigging and
  // animation of 3D characters", SIGGRAPH 2007, which spreads them by heat over the surface). Because it follows the
  // surface and not the air, an antler lying close over the neck takes nothing from the neck, and the inside of one
  // leg nothing from the other.
  const TRUNK = 0, label = (i: number): number => {
    const x = P[i * 3] - xc, y = P[i * 3 + 1], z = P[i * 3 + 2], t = along(i);
    if (y < belly + deep * 0.1) {
      // (under the belly it is leg, but for what hangs in the middle of it and for a tail behind the hind legs)
      const fore0 = z > zMid, k = legs.findIndex((l) => l.fore === fore0 && l.side === (x >= 0 ? 1 : -1)), l = legs[k];
      const hangs = Math.abs(x) < legX * 0.3 && y > belly * 0.7, tail = !fore0 && z < l.top[2] - l.half * 2.2, under = y < belly || Math.abs(z - l.top[2]) < l.half * 1.3;
      if (!hangs && !tail && under && Math.abs(x) > legX * 0.15) return y < l.footY ? legAt[k] + 2 : y < l.kneeY ? legAt[k] + 1 : legAt[k];
    }
    if (z > fore.top[2] - fore.half && t > 0.02 && above(i) > -S * 0.16) return antler(i) || t >= NECK[2] ? 4 : t >= NECK[1] ? 3 : 2;
    return TRUNK;
  };
  // (points that share a place are one point: a model's texture seams cut its surface there, and the skin must not)
  const same = new Map<string, number>(), at0 = new Int32Array(count), grid = S * 2e-4;
  let welded = 0;
  for (let i = 0; i < count; i++) { const key = `${Math.round(P[i * 3] / grid)},${Math.round(P[i * 3 + 1] / grid)},${Math.round(P[i * 3 + 2] / grid)}`; let w = same.get(key); if (w === undefined) { w = welded++; same.set(key, w); } at0[i] = w; }
  const near: Set<number>[] = Array.from({ length: welded }, () => new Set<number>());
  for (let t = 0; t + 2 < I.length; t += 3) { const a = at0[I[t]], b = at0[I[t + 1]], c = at0[I[t + 2]]; if (a !== b) { near[a].add(b); near[b].add(a); } if (b !== c) { near[b].add(c); near[c].add(b); } if (a !== c) { near[a].add(c); near[c].add(a); } }
  const J = joints.length;
  let shares = new Float32Array(welded * J), next = new Float32Array(welded * J);
  for (let i = 0; i < count; i++) shares[at0[i] * J + label(i)] = 1;
  for (let v = 0; v < welded; v++) { let sum = 0; for (let j = 0; j < J; j++) sum += shares[v * J + j]; if (sum > 1) for (let j = 0; j < J; j++) shares[v * J + j] /= sum; }
  for (let round = 0; round < 20; round++) {
    for (let v = 0; v < welded; v++) {
      const n = near[v].size;
      for (let j = 0; j < J; j++) next[v * J + j] = shares[v * J + j] * (n ? 0.4 : 1);
      if (n) for (const q of near[v]) for (let j = 0; j < J; j++) next[v * J + j] += (shares[q * J + j] * 0.6) / n;
    }
    [shares, next] = [next, shares];
  }
  const skin = (i: number): Skin => {
    const v = at0[i], z = P[i * 3 + 2], w = Array.from({ length: J }, (_, j) => shares[v * J + j]);
    // (the trunk's own share is divided between the hindquarters and the chest along its length, a long soft bend)
    const chest = smooth(zMid - span * 0.2, zMid + span * 0.35, z);
    w[1] = w[TRUNK] * chest; w[TRUNK] *= 1 - chest;
    const order = w.map((x, j) => [x, j]).sort((p, q) => q[0] - p[0]).slice(0, 4).filter((e) => e[0] > 0.004), sum = order.reduce((a, e) => a + e[0], 0) || 1;
    return { j: order.map((e) => e[1]), w: order.map((e) => e[0] / sum) };
  };

  // Where the coat grows, and how long. First each point by where it is on the animal:
  const low = Math.min(...legs.map((l) => l.footY)), knee = Math.max(...legs.map((l) => l.kneeY)), hd = joints[4].at;
  const onHead = (i: number) => P[i * 3 + 2] > fore.top[2] - fore.half && above(i) > -S * 0.16;
  const grows = (i: number): number => {
    const y = P[i * 3 + 1], t = along(i), front = onHead(i);
    if (antler(i)) return 0;
    // (and whatever stands far out from the head is antler or horn, not coat)
    const out = Math.hypot(P[i * 3] - hd[0], P[i * 3 + 1] - hd[1], P[i * 3 + 2] - hd[2]);
    const over = front && t > NECK[1] && above(i) > 0;
    if (over && out > S * 0.19) return 0;
    // (and so is what rises well clear of the line of the neck, as antlers swept back over it do)
    const horn = (over ? 1 - smooth(S * 0.13, S * 0.19, out) : 1) * (front && t > 0.05 ? 1 - smooth(S * 0.1, S * 0.15, above(i)) : 1);
    // (hooves bare, the pasterns and cannons short-haired, the full coat from above the knee)
    const up = y < belly ? smooth(low * 0.55, low * 1.1, y) * (0.4 + 0.6 * smooth(knee * 0.8, belly, y)) : 1;
    // (the coat shortens little by little from the middle of the neck to the muzzle and ends at the tip of the nose,
    // with no edge anywhere: a coat that stopped at a line behind the eyes showed that line, the owner's report of
    // 2026-12-06)
    const face = front ? (1 - 0.68 * smooth(NECK[1], NECK[2], t)) * (1 - 0.55 * smooth(NECK[2], 0.95, t)) * (1 - smooth(0.9, 1, t)) : 1;
    return clamp(up * face * horn);
  };
  const coat = new Float32Array(welded).fill(1);
  for (let i = 0; i < count; i++) coat[at0[i]] = Math.min(coat[at0[i]], grows(i));
  // Then the thin things of the head: an antler, a horn's end, a tusk and the blade of an ear are a few centimetres
  // through where the skull and the neck are many, and none of them wears the coat (an ear's own short hair is in the
  // model's painting). How thick the animal is at a point is how far in, against the surface's normal, the far side
  // lies (the shape diameter of Shapira, Shamir and Cohen-Or, "Consistent mesh partitioning and skeletonisation
  // using the shape diameter function", The Visual Computer 2008, here from the mesh's own points and not from rays).
  const nrm = new Float32Array(welded * 3), spot = new Float32Array(welded * 3);
  for (let i = 0; i < count; i++) { spot[at0[i] * 3] = P[i * 3]; spot[at0[i] * 3 + 1] = P[i * 3 + 1]; spot[at0[i] * 3 + 2] = P[i * 3 + 2]; }
  for (let f = 0; f + 2 < I.length; f += 3) {
    const a = I[f] * 3, b = I[f + 1] * 3, c = I[f + 2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [I[f], I[f + 1], I[f + 2]]) { nrm[at0[k] * 3] += nx; nrm[at0[k] * 3 + 1] += ny; nrm[at0[k] * 3 + 2] += nz; }
  }
  for (let v = 0; v < welded; v++) { const l = Math.hypot(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]) || 1; nrm[v * 3] /= l; nrm[v * 3 + 1] /= l; nrm[v * 3 + 2] /= l; }
  const head = new Uint8Array(welded);
  for (let i = 0; i < count; i++) if (onHead(i) && along(i) > NECK[1] - 0.05) head[at0[i]] = 1;
  const REACH = S * 0.05, cell = REACH / 2, cells = new Map<string, number[]>(), ck = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (let v = 0; v < welded; v++) if (head[v]) { const k = ck(Math.floor(spot[v * 3] / cell), Math.floor(spot[v * 3 + 1] / cell), Math.floor(spot[v * 3 + 2] / cell)); const c = cells.get(k); if (c) c.push(v); else cells.set(k, [v]); }
  for (let v = 0; v < welded; v++) {
    if (!head[v] || coat[v] === 0) continue;
    const px = spot[v * 3], py = spot[v * 3 + 1], pz = spot[v * 3 + 2], nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
    // (only the cells that lie inward of the point need looking in)
    let thick = REACH;
    for (let step = 1; step <= 4; step++) {
      const mx = px - nx * cell * (step - 0.5), my = py - ny * cell * (step - 0.5), mz = pz - nz * cell * (step - 0.5), cx = Math.floor(mx / cell), cy = Math.floor(my / cell), cz = Math.floor(mz / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const c = cells.get(ck(cx + dx, cy + dy, cz + dz));
        if (!c) continue;
        for (const q of c) {
          if (nrm[q * 3] * nx + nrm[q * 3 + 1] * ny + nrm[q * 3 + 2] * nz > -0.3) continue;
          const ex = spot[q * 3] - px, ey = spot[q * 3 + 1] - py, ez = spot[q * 3 + 2] - pz, d = Math.hypot(ex, ey, ez);
          if (d < thick && -(ex * nx + ey * ny + ez * nz) > d * 0.8) thick = d;
        }
      }
      if (thick < cell * step) break;
    }
    coat[v] *= smooth(S * 0.022, S * 0.04, thick);
  }
  // And last the edges are softened along the surface, toward the bare side only: the coat round a bare place is
  // shorter, never a bare place furred.
  let soft = new Float32Array(coat), softer = new Float32Array(welded);
  for (let round = 0; round < 5; round++) {
    for (let v = 0; v < welded; v++) { let sum = 0; for (const q of near[v]) sum += soft[q]; softer[v] = Math.min(soft[v], near[v].size ? 0.4 * soft[v] + (0.6 * sum) / near[v].size : soft[v]); }
    [soft, softer] = [softer, soft];
  }
  const fur = (i: number): number => soft[at0[i]];

  // From a hold to every joint's turn. A hold is the body's place and pitch, the chest's pitch against it (the bend
  // of the back), the neck's and head's turns, and where each foot is against where it stands at rest.
  interface Foot { lift: number; fwd: number; flex: number }
  interface Hold { at: P2; pitch: number; bend: number; neck: [number, number, number]; look: [number, number, number]; tilt: number; feet: Foot[] }
  const side2 = (v: V3): P2 => [v[1], v[2]];
  const solve = (h: Hold): { q: Quat[]; d: V3 } => {
    const q: Quat[] = joints.map(() => [0, 0, 0, 1]);
    q[0] = quatAxis(X, h.pitch); q[1] = quatAxis(X, h.bend);
    h.neck.forEach((a, k) => { q[2 + k] = quatMul(quatAxis(Y, h.look[k]), quatMul(quatAxis(X, a), quatAxis([0, 0, 1], k === 2 ? h.tilt : 0))); });
    const home = legs.map((l, k) => { const twin = legs[k ^ 1]; return l.foot[2] + ((l.foot[2] + twin.foot[2]) / 2 - l.foot[2]) * square; });
    const root: P2 = [joints[0].at[1] + h.at[0], joints[0].at[2] + h.at[1]], off = (a: number, b: number): P2 => [joints[a].at[1] - joints[b].at[1], joints[a].at[2] - joints[b].at[2]];
    const chestAt: P2 = (() => { const v = spin(off(1, 0), h.pitch); return [root[0] + v[0], root[1] + v[1]]; })();
    legs.forEach((l, k) => {
      const g = legAt[k], parent = l.fore ? 1 : 0, pa = l.fore ? h.pitch + h.bend : h.pitch, from = l.fore ? chestAt : root, hv = spin(off(g, parent), pa), hipAt: P2 = [from[0] + hv[0], from[1] + hv[1]];
      const v1 = off(g + 1, g), v2 = off(g + 2, g + 1), L1 = Math.hypot(v1[0], v1[1]), L2 = Math.hypot(v2[0], v2[1]), f = h.feet[k];
      const to: P2 = [side2(l.foot)[0] + f.lift - hipAt[0], home[k] + f.fwd - hipAt[1]], far = clamp(Math.hypot(to[0], to[1]), Math.abs(L1 - L2) + 1e-4, (L1 + L2) * 0.992), dir = angle(to);
      // (the knee is kept on the side of the leg it was made on: a fore knee ahead of the line from hip to foot, a hock behind)
      const rest = wrap(angle(v1) - angle([v1[0] + v2[0], v1[1] + v2[1]])), way = Math.abs(rest) > 0.03 ? Math.sign(rest) : l.fore ? -1 : 1;
      const a1 = dir + way * Math.acos(clamp((L1 * L1 + far * far - L2 * L2) / (2 * L1 * far), -1, 1)), kneeAt: P2 = [L1 * Math.cos(a1), L1 * Math.sin(a1)];
      const reach = far / (Math.hypot(to[0], to[1]) || 1), a2 = angle([to[0] * reach - kneeAt[0], to[1] * reach - kneeAt[1]]);
      const t1 = wrap(a1 - angle(v1)), t2 = wrap(a2 - angle(v2));
      q[g] = quatAxis(X, t1 - pa); q[g + 1] = quatAxis(X, wrap(t2 - t1)); // (the pastern goes most of the way with the leg above it, so the heel lifts as the leg trails and the hoof
      // does not stay flat like a plate on the ground)
      q[g + 2] = quatAxis(X, wrap(f.flex - 0.35 * t2));
    });
    return { q, d: [0, h.at[0], h.at[1]] };
  };
  let memo: { key: string; pose: { q: Quat[]; d: V3 } } | null = null;
  // How much of the way each foot is brought from where it was made to where its pair's middle is: all the way for a
  // gait, so that both legs of a pair step about the same place however the model was posed; not at all standing.
  let square = 0;
  const clip = (name: string, seconds: number, keys: number, hold: (u: number) => Hold, squared = 0): Clip => {
    const at = (ph: number) => { const key = `${name}:${ph}`; if (!memo || memo.key !== key) { square = squared; memo = { key, pose: solve(hold(ph * seconds)) }; } return memo.pose; };
    return sampled(name, seconds, keys, joints.length, (j, ph) => at(ph).q[j], (j, ph) => (j === 0 ? at(ph).d : null));
  };

  const still = (): Hold => ({ at: [0, 0], pitch: 0, bend: 0, neck: [0, 0, 0], look: [0, 0, 0], tilt: 0, feet: legs.map(() => ({ lift: 0, fwd: 0, flex: 0 })) });
  // A foot through one cycle: on the ground for `duty` of it, moving back; then lifted and brought forward, the hoof
  // folding back as it leaves and reaching as it lands.
  const step = (p: number, duty: number, reach: number, high: number, fold: number): Foot => {
    const f = p - Math.floor(p);
    if (f < duty) return { lift: 0, fwd: reach * (0.5 - f / duty), flex: 0 };
    const s = (f - duty) / (1 - duty), e = s * s * (3 - 2 * s);
    return { lift: high * Math.sin(Math.PI * s) ** 1.2, fwd: reach * (e - 0.5), flex: fold * Math.sin(Math.PI * Math.min(1, s * 1.25)) };
  };
  // (when in the cycle each foot lands: fore left, fore right, hind left, hind right)
  const gait = (u: number, when: number[], duty: number, reach: number, high: number, fold: number) => legs.map((l, k) => step(u - when[k], duty, reach * o.stride, high * (l.fore ? 1 : 0.85), fold));
  const leg = belly;
  const walk = (u: number): Hold => {
    const w = 2 * Math.PI * u, h = still();
    return { ...h, at: [-S * 0.006 + S * 0.006 * Math.cos(2 * w), 0], pitch: 0.012 * Math.sin(2 * w), neck: [0.05 * Math.sin(2 * w + 0.4), 0.03 * Math.sin(2 * w + 1), -0.06 * Math.sin(2 * w + 0.6)], feet: gait(u, [0.25, 0.75, 0, 0.5], 0.62, leg * 0.42, leg * 0.09, 0.5) };
  };
  const trot = (u: number): Hold => {
    const w = 2 * Math.PI * u, h = still();
    return { ...h, at: [-S * 0.012 + S * 0.014 * Math.cos(2 * w + 0.5), 0], pitch: 0.015 * Math.sin(2 * w), neck: [0.03 * Math.sin(2 * w), 0, -0.03 * Math.sin(2 * w)], feet: gait(u, [0.5, 0, 0, 0.5], 0.44, leg * 0.6, leg * 0.16, 0.75) };
  };
  const run = (u: number): Hold => {
    const w = 2 * Math.PI * u, h = still();
    // (the back gathers as the hind feet come under and stretches as they push off; the body is highest in the air)
    const gather = Math.sin(w + 1.9), rise = Math.max(0, Math.sin(w - 2.2));
    return { ...h, at: [-S * 0.03 + S * 0.05 * rise, 0], pitch: -0.05 * Math.sin(w + 0.4), bend: 0.1 * gather, neck: [0.1 - 0.08 * gather, 0.05, 0.1 + 0.05 * gather], feet: gait(u, [0.5, 0.4, 0, 0.1], 0.28, leg * 0.9, leg * 0.2, 0.95) };
  };
  const idle = (u: number): Hold => {
    const w = (2 * Math.PI * u) / 12, h = still(), look = 0.3 * Math.sin(w) + 0.12 * Math.sin(3 * w);
    return { ...h, at: [S * 0.002 * Math.sin(4 * w), 0], neck: [0.03 * Math.sin(2 * w), 0.02 * Math.sin(2 * w + 1), 0.05 * Math.sin(2 * w + 2)], look: [look * 0.35, look * 0.35, look * 0.5], tilt: 0.05 * Math.sin(3 * w + 1) };
  };
  // Grazing: the head goes down to the ground, one fore foot set a little ahead of the other, the shoulders dipping;
  // it crops for a while, the head working from side to side, then comes up and looks about.
  // (how far the neck must swing down from the shoulders for the nose to reach the ground, the shoulders dipped)
  const [reachDown, short] = (() => {
    const n1 = joints[2].at, rel: P2 = [nose[0] - n1[1], nose[1] - n1[2]], lowAt = (a: number) => n1[1] - S * 0.07 + rel[0] * Math.cos(a) - rel[1] * Math.sin(a);
    // (never past about sixty degrees down: a grazing deer's nose is ahead of its fore feet, not between them. Where
    // a short, level neck does not reach at that, the rest is made up by letting the whole forehand down: `short` is
    // how much of that is wanted, 0 to 1.)
    const most = Math.atan2(rel[0], rel[1]) + 1.0;
    for (let a = 0; a <= most; a += 0.02) if (lowAt(a) <= S * 0.035) return [a, 0];
    return [most, clamp((lowAt(most) - S * 0.035) / (belly * 0.45))];
  })();
  const graze = (u: number): Hold => {
    const down = smooth(1, 3, u) * (1 - smooth(8, 10, u)), crop = down > 0.97 ? 1 : 0, w = 2 * Math.PI * u, h = still(), up = smooth(10, 10.6, u) * (1 - smooth(11.2, 12, u));
    // (the fore feet are set apart, one ahead and one behind, which lets the shoulders down without bending the knees)
    const feet = legs.map((l) => ({ lift: 0, fwd: l.fore ? l.side * leg * (0.3 + 0.4 * short) * down : 0, flex: 0 }));
    // (a deer lowers its neck from the shoulders, the neck itself staying nearly straight)
    return { ...h, at: [-S * 0.012 * down, S * 0.01 * down], pitch: (0.04 + 0.07 * short) * down, bend: (0.13 + 0.12 * short) * down, neck: [(reachDown - 0.17) * down + 0.03 * crop * Math.sin(2.2 * w), 0.12 * down, 0.22 * down + 0.07 * crop * Math.sin(4.4 * w)], look: [0.1 * crop * Math.sin(0.5 * w), 0.08 * crop * Math.sin(0.5 * w), 0.3 * up * Math.sin(1.2 * w)], feet };
  };
  return { joints, skin, fur, clips: [clip('walk', 1.15, 46, (u) => walk(u / 1.15), 1), clip('trot', 0.68, 34, (u) => trot(u / 0.68), 1), clip('run', 0.48, 32, (u) => run(u / 0.48), 1), clip('graze', 12, 144, graze), clip('idle', 12, 96, idle)] };
}
