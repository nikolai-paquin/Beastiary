// The coat: what a recipe paints over the surface its body wears, whether that is the model's own painted texture or
// a Natural Textures material. It can turn the whole body toward a colour, lay a dark back over a pale belly, and add
// bands, stripes, blotches, spots or marbling. It is joined after the material's own colour, so every material takes
// it alike, and every number is a uniform, so a slider moves it without the shader being built again. Only the kind
// of mark is built in.
//
// The coat reads the `coat` attribute core writes (geometry.ts): x along the body, y the height. Marks are placed in
// the model's rest position, so they stay put as the beast moves.
// The noise is three's own MaterialX noise (mx_noise.js, after the MaterialX standard library's Perlin and Worley).
import { Color, Vector4 } from 'three';
import type { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { abs, attribute, clamp, diffuseColor, dot, float, materialRoughness, max, mix, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_float, normalWorld, positionGeometry, positionLocal, positionWorld, pow, sin, smoothstep, sqrt, uniform, vec3, vec4 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Read = { n(path: string): number; s(path: string): string };

const colourOf = (hex: string) => uniform(new Color(hex));

/** The water every beast on the page is in: how strongly its light ripples over them (0 in air), and the time. The
 * stage sets both; a game sets them from its own sea. */
export const water = { amount: uniform(0), time: uniform(0) };
/** The bright net of light a rippled surface throws on what is under it: two sets of lines, each bent by the other,
 * bright where they cross. `at` is a place on the level, in metres. */
export const caustics = (at: N): N => {
  const t = water.time;
  const a = sin(at.x.mul(3.1).add(sin(at.y.mul(2.3).add(t.mul(0.9))).mul(1.4)).add(t.mul(0.6)));
  const b = sin(at.y.mul(3.7).add(sin(at.x.mul(2.9).sub(t.mul(0.7))).mul(1.3)).sub(t.mul(0.5)));
  return pow(clamp(float(1).sub(abs(a.add(b)).mul(0.5)), 0, 1), 7);
};
/** The coat's uniforms, kept on the material (`userData.coat`) so a later recipe can be poured into them. */
export interface Coat { mark: string; u: Record<string, N> }

/** Pours a recipe's coat into the uniforms. */
export function setCoat(coat: Coat, r: Read) {
  const u = coat.u;
  u.tint.value.set(r.s('pattern.tint')); u.back.value.set(r.s('pattern.back')); u.belly.value.set(r.s('pattern.belly')); u.markColor.value.set(r.s('pattern.markColor'));
  u.a.value.set(r.n('pattern.tintAmount'), r.n('pattern.backAmount'), r.n('pattern.bellyAmount'), r.n('pattern.markAmount'));
  u.b.value.set(r.n('pattern.line'), r.n('pattern.lineSoft'), r.n('pattern.markScale'), r.n('pattern.markCover'));
  u.c.value.set(r.n('pattern.markSoft'), r.n('pattern.markFade'), r.n('surface.finLight'), r.n('motion.flutter'));
  u.d.value.set(r.n('motion.speed'), r.n('surface.grain'), r.n('surface.grainSize'), 0);
  u.e.value.set(r.n('surface.saturation'), r.n('surface.crisp'), r.n('surface.crispAt'), 0);
  // (a jellyfish's bell: how hard it squeezes, and how much of the body from the top down is bell)
  const bell = r.s('rig.type') === 'bell';
  u.f.value.set(bell ? r.n('motion.pulse') : 0, r.n('rig.head'), 0, 0);
}

const lum = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722));
/** A colour turned to another, keeping its own light and dark. */
const turned = (c: N, to: N): N => to.mul(clamp(lum(c).mul(2.2), 0.15, 1.8));

/** Joins the coat to a node material that sets its colour in setupDiffuseColor (three's own, and Natural Textures'). */
export function joinCoat(m: MeshPhysicalNodeMaterial, mark: string): Coat {
  const u: Coat['u'] = {
    tint: colourOf('#808080'), back: colourOf('#202020'), belly: colourOf('#e0e0e0'), markColor: colourOf('#101010'),
    a: uniform(new Vector4()), // tintAmount, backAmount, bellyAmount, markAmount
    b: uniform(new Vector4()), // line, lineSoft, markScale, markCover
    c: uniform(new Vector4()), // markSoft, markFade, finLight, flutter
    d: uniform(new Vector4()), // beats a second, grain, grain size
    e: uniform(new Vector4(1, 0, 0.5, 0)), // saturation, crisp, crisp level
    f: uniform(new Vector4(0, 0.3, 0, 0)), // bell pulse, bell share
    time: uniform(0),
  };
  const coat: Coat = { mark, u };
  const paint = (base: N): N => {
    const at: N = attribute('coat', 'vec4'), s = at.x, h = at.y;
    // The surface's own colours put right first. Their strength: toward grey, or away from it.
    let g: N = mix(vec3(lum(base)), base, u.e.x);
    // Crisp marks: the light and dark of a soft texture pulled apart about one level. A texture's blur is a smooth
    // ramp between a spot and its ground, and the place the ramp crosses the level is a clean curve between the
    // texels, so the edge drawn there is sharp at any distance (the way a distance-field glyph is drawn: Green,
    // "Improved alpha-tested magnification for vector textures and special effects", SIGGRAPH 2007 course notes).
    const light = sqrt(max(lum(g), 0.0001)), width = max(light.fwidth().mul(1.5), 0.04);
    const pulled = mix(light.mul(0.72), light.mul(1.12).add(0.1), smoothstep(u.e.z.sub(width), u.e.z.add(width), light));
    g = g.mul(mix(float(1), pulled.div(light).pow2(), u.e.y));
    // Skin grain: finer than the texture, in the model's own place so it does not swim.
    const grain: N = mx_noise_float((positionGeometry as N).mul(float(260).div(u.d.z)));
    g = g.mul(float(1).add(grain.mul(u.d.y).mul(0.22)));
    let c: N = mix(g, turned(g, u.tint), u.a.x);
    // back over belly
    const upper = smoothstep(u.b.x.sub(u.b.y), u.b.x.add(u.b.y), h);
    c = mix(c, u.back, upper.mul(u.a.y));
    // (the belly's colour is the trunk's: a fin that hangs below the line keeps the back's colour, as a shark's does)
    c = mix(c, u.belly, upper.oneMinus().mul(u.a.z).mul(float(1).sub(at.z.mul(0.9))));
    if (mark !== 'none') {
      const q = (positionGeometry as N).mul(u.b.z);
      let v: N;
      if (mark === 'bands') v = sin(s.mul(u.b.z).mul(18.85).add(mx_noise_float(q.mul(0.6)).mul(1.6)));
      else if (mark === 'stripes') v = sin(h.mul(u.b.z).mul(4.2).add(mx_noise_float(q.mul(0.5)).mul(1.4)));
      else if (mark === 'spots') v = float(1).sub(mx_worley_noise_float(q.mul(2.2)).mul(2.4));
      else if (mark === 'marble') v = float(1).sub(abs(mx_fractal_noise_float(q.mul(0.9), 3, 2, 0.5)).mul(5));
      else v = mx_fractal_noise_float(q.mul(1.1), 3, 2, 0.55).mul(1.9);
      const th = float(1).sub(u.b.w.mul(2));
      // (the marks can fade toward the belly, as most animals' do)
      const mask = smoothstep(th.sub(u.c.x), th.add(u.c.x), v).mul(mix(float(1), smoothstep(-0.95, 0.35, h), u.c.y));
      c = mix(c, u.markColor, mask.mul(u.a.w));
    }
    // thin parts (coat.z: fins, barbels) let light through: they are a little brighter than the trunk
    c = c.mul(float(1).add(at.z.mul(u.c.z).mul(0.45)));
    // under water, the rippling light from above
    return c.mul(float(1).add(caustics((positionWorld as N).xz.mul(1.3)).mul(water.amount).mul(max((normalWorld as N).y, 0.0)).mul(1.6)));
  };
  // The fins' own ripple: their thin edges wave from side to side, a wave running back along the body. It is added
  // after the skeleton has moved the vertex, so it rides on the swim.
  const thin: N = (attribute('coat', 'vec4') as N).z, along: N = (attribute('coat', 'vec4') as N).x;
  const ripple: N = sin(u.time.mul(u.d.x).mul(6.283).mul(1.7).sub(along.mul(34.0)).add((positionGeometry as N).y.mul(9.0)));
  // A jellyfish's pulse (the `bell` rig; coat.x is how far down from the top a point is). Each beat the bell squeezes
  // quickly and opens slowly; the squeeze starts at the crown and reaches the rim a moment later, and what hangs
  // below is drawn in after it, less and less. As it squeezes the bell also lengthens, and the whole animal rises
  // and sinks back with each beat.
  const down: N = along, share: N = u.f.y, beat: N = u.time.mul(u.d.x);
  const squeeze = (at: N): N => { const t: N = beat.sub(at).fract(); return smoothstep(0.0, 0.2, t).mul(smoothstep(1.0, 0.25, t)); };
  const inBell = smoothstep(0.0, share, down), below = smoothstep(share, share.add(0.5), down);
  const now = squeeze(down.mul(0.35));
  const narrow = float(1).sub(u.f.x.mul(now).mul(inBell.mul(0.42)).mul(mix(float(1), float(0.3), below)));
  const longer = u.f.x.mul(now).mul(inBell).mul(-0.16), rise = u.f.x.mul(sin(beat.sub(0.18).mul(6.2832))).mul(0.07);
  const pulsed: N = vec3((positionLocal as N).x.mul(narrow), (positionLocal as N).y.add(longer).add(rise), (positionLocal as N).z.mul(narrow));
  m.positionNode = pulsed.add(vec3(ripple.mul(thin).mul(thin).mul(u.c.w).mul(0.028), 0, 0));
  // (the grain is in the shine too: where it is a touch rougher the highlight breaks up, as on real skin. Only where
  // the material has no roughness of its own worked out, which Natural Textures' materials have.)
  if (!m.roughnessNode) m.roughnessNode = clamp((materialRoughness as N).mul(float(1).add(mx_noise_float((positionGeometry as N).mul(float(410).div(u.d.z))).mul(u.d.y).mul(0.9))), 0.04, 1);
  const before = m.setupDiffuseColor;
  m.setupDiffuseColor = function (this: N, builder: N) { before.call(this, builder); diffuseColor.assign(vec4(paint(diffuseColor.rgb), diffuseColor.a)); } as N;
  m.userData.coat = coat;
  return coat;
}
