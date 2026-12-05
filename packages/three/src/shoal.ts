// A shoal: many of one swimmer in a single draw call. Each fish is an instance of the model's lighter mesh; its swim
// is worked out in the vertex shader from the same travelling wave the skeleton plays (core's model.ts), so a hundred
// fish cost no bones. Each has its own size and its own beat. Two formations:
//  wheel   each fish has its own place in a slow wheel round the middle: a shoal milling about one spot.
//  school  the fish swim packed close, all the same way, along one long looping road (a figure of eight) that takes
//          them far from where they started and back. Each keeps its own place in the pack and follows the road a
//          little behind or ahead of the middle, so the school bends through a turn as a real one does, nose to tail.
//          (Fish in a school keep about a body length apart and line up with their neighbours: Partridge, "The
//          structure and function of fish schools", Scientific American 1982.)
// The number of fish can be changed while it runs. Made for the distance: the fish cast no shadows on each other and
// carry no coat.
import { BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh } from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { attribute, clamp, cos, mix, normalLocal, positionGeometry, pow, sin, step, transformNormalToView, uniform, vec3 } from 'three/tsl';
import { createRandom, get, grow, type Recipe } from '@beastiary/core';
import type { ModelAsset } from './model';
import { reliefFrom } from './relief';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export interface ShoalOptions {
  /** How many fish to begin with (default 60). */
  count?: number;
  /** The most fish it can ever hold: room is kept for them so the number can be changed as it runs. Left out, it is
   * `count`, and the shoal holds exactly what it began with. */
  capacity?: number;
  /** 'wheel' (default) mills round one spot; 'school' swims packed together along a long looping road. */
  form?: 'wheel' | 'school';
  /** How wide the wheel is, in body lengths. */
  spread?: number;
  /** A school's road: how far it reaches from where the school is put, in body lengths (default 14). */
  range?: number;
  /** A school's packing: the gap between neighbours, in body lengths (default 0.9). */
  gap?: number;
  /** How finely each fish is drawn. */
  detail?: number;
  /** The lowest and highest a fish keeps, in body lengths from where the shoal is put. */
  rise?: [number, number];
}
export interface Shoal {
  readonly object: Mesh; readonly triangles: number; readonly form: 'wheel' | 'school';
  /** How many fish are swimming now, and the most there can be. */
  readonly count: number; readonly capacity: number;
  /** Changes the number of fish. A school draws in or spreads to keep its packing. */
  setCount(count: number): void;
  update(dt: number): void; dispose(): void;
}

export function createShoal(recipe: Recipe, model: ModelAsset, options: ShoalOptions = {}): Shoal {
  const capacity = Math.max(1, Math.round(options.capacity ?? options.count ?? 60)), form = options.form ?? 'wheel', n = (p: string) => Number(get(recipe, p));
  let count = Math.min(capacity, Math.max(1, Math.round(options.count ?? 60)));
  if (String(get(recipe, 'rig.type')) !== 'spine') throw new Error('A shoal is of swimmers: this beast has no spine rig');
  const g = grow(recipe, { detail: options.detail ?? 0.5, source: model.source }), body = g.parts.body, length = n('size.length');
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(body.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(body.normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(body.uvs, 2));
  geometry.setAttribute('coat', new BufferAttribute(body.coat, 4));
  geometry.setIndex(new BufferAttribute(body.indices, 1));
  geometry.instanceCount = count;
  // per fish: where it is (metres), and its heading, beat phase, size and beat rate
  const place = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3), way = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
  place.setUsage(DynamicDrawUsage); way.setUsage(DynamicDrawUsage);
  geometry.setAttribute('place', place); geometry.setAttribute('way', way);

  const rng = createRandom(recipe.seed).fork('shoal'), spread = (options.spread ?? 4) * length;
  const fish = Array.from({ length: capacity }, () => ({ angle: rng.range(0, Math.PI * 2), radius: spread * (0.35 + 0.65 * Math.sqrt(rng.float())), height: rng.range(options.rise?.[0] ?? -0.8, options.rise?.[1] ?? 1.44) * length, speed: rng.range(0.75, 1.25), size: rng.range(0.7, 1.1), phase: rng.float(), bob: rng.range(0, 6.28) }));
  // A school: each fish's own place in the pack, as a point in a ball (ahead or behind, to the side, above or below).
  // The ball is drawn out along the way they swim and pressed a little flat, and grows with the number of fish so
  // that the gap between neighbours stays the same.
  const pick = createRandom(recipe.seed).fork('school'), packed = fish.map(() => { for (;;) { const a = pick.range(-1, 1), b = pick.range(-1, 1), c = pick.range(-1, 1); if (a * a + b * b + c * c <= 1) return [a, b, c]; } });
  const gap = (options.gap ?? 0.9) * length, range = (options.range ?? 14) * length, swell = ((options.rise?.[1] ?? 0.6) - (options.rise?.[0] ?? -0.6)) * 0.5 * length, level = ((options.rise?.[1] ?? 0.6) + (options.rise?.[0] ?? -0.6)) * 0.5 * length;
  // (the road: a figure of eight, rising and falling gently along its length)
  const road = (t: number): [number, number, number] => [range * Math.sin(t), level + swell * Math.sin(3 * t + 1), range * 0.55 * Math.sin(2 * t)];
  let along = 0;

  const time = uniform(0), sRoot = n('rig.head'), amp = n('motion.amplitude'), wave = n('motion.wave'), whole = n('motion.whole'), beats = n('motion.speed');
  const m = new MeshPhysicalNodeMaterial({ map: model.map, normalMap: model.normalMap ?? (model.map ? reliefFrom(model.map) : null), roughness: n('surface.roughness'), metalness: 0 });
  m.normalScale.setScalar(n('surface.bump'));
  const coat: N = attribute('coat', 'vec4'), at: N = attribute('place', 'vec3'), w: N = attribute('way', 'vec4'), p: N = positionGeometry;
  const back = clamp(coat.x.sub(sRoot).div(1 - sRoot), 0, 1);
  // (the wave, as in core: nothing at the head, growing to the tail, running backward)
  const reach = mix(pow(back, 1.7), back.mul(0.65).add(0.35).mul(step(0.0001, back)), whole).mul(amp * 2 * 0.12);
  const swing = reach.mul(sin(time.mul(beats).mul(w.w).add(w.y).sub(coat.x.mul(wave)).mul(6.2832)));
  // (side to side for a fish, up and down for a dolphin)
  const bent = String(get(recipe, 'motion.plane')) === 'up-down' ? vec3(p.x, p.y.add(swing), p.z) : vec3(p.x.add(swing), p.y, p.z);
  const c = cos(w.x), s = sin(w.x), turned = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  m.positionNode = turned(bent).mul(w.z.mul(g.unit)).add(at);
  m.normalNode = transformNormalToView(turned(normalLocal as N));
  const object = new Mesh(geometry, m);
  object.frustumCulled = false; object.name = `${recipe.id}-shoal`;

  let clock = 0;
  const update = (dt: number) => {
    clock += dt; time.value = clock;
    const P = place.array as Float32Array, W = way.array as Float32Array;
    if (form === 'school') {
      // The middle of the school moves along the road at a swimming pace (about four fifths of a body length a beat).
      const pace = Math.hypot(range * Math.cos(along), range * 1.1 * Math.cos(2 * along)) || 1e-6;
      along += (dt * length * beats * 0.8) / pace;
      const ball = gap * 0.62 * Math.cbrt(count);
      for (let i = 0; i < count; i++) {
        // each fish is where the road was a moment ago or will be in a moment, by its place ahead or behind
        const f = fish[i], o = packed[i], t = along + (o[0] * ball * 1.7) / pace, c = road(t), tx = range * Math.cos(t), tz = range * 1.1 * Math.cos(2 * t), tl = Math.hypot(tx, tz) || 1;
        const side = o[1] * ball + Math.sin(clock * 0.7 + f.bob) * length * 0.08, up = o[2] * ball * 0.6 + Math.sin(clock * 0.5 + f.bob * 2) * length * 0.06;
        P[i * 3] = c[0] + (tz / tl) * side; P[i * 3 + 1] = c[1] + up; P[i * 3 + 2] = c[2] - (tx / tl) * side;
        W[i * 4] = Math.atan2(tx, tz); W[i * 4 + 1] = f.phase; W[i * 4 + 2] = f.size; W[i * 4 + 3] = 0.9 + (f.speed - 1) * 0.3;
      }
      place.needsUpdate = true; way.needsUpdate = true;
      return;
    }
    fish.slice(0, count).forEach((f, i) => {
      // (a slow wheel: the inner fish lap the outer ones, and each rises and falls a little)
      f.angle += (dt * f.speed * length * 0.9) / f.radius;
      const x = Math.sin(f.angle) * f.radius, z = Math.cos(f.angle) * f.radius;
      P[i * 3] = x; P[i * 3 + 1] = f.height + Math.sin(clock * 0.4 + f.bob) * length * 0.25; P[i * 3 + 2] = z;
      W[i * 4] = f.angle + Math.PI / 2; W[i * 4 + 1] = f.phase; W[i * 4 + 2] = f.size; W[i * 4 + 3] = f.speed;
    });
    place.needsUpdate = true; way.needsUpdate = true;
  };
  update(0);
  return {
    object, form, capacity, update,
    get count() { return count; },
    get triangles() { return (body.indices.length / 3) * count; },
    setCount(next) { count = Math.min(capacity, Math.max(1, Math.round(next))); geometry.instanceCount = count; update(0); },
    dispose() { object.removeFromParent(); geometry.dispose(); m.dispose(); },
  };
}
