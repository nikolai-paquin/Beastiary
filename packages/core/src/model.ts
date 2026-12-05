// A beast made from a model: a mesh sculpted or generated elsewhere (a GLB from Tripo, Blender, a scan) that this
// kind turns to face the right way, sizes, rigs and moves. The shape is the model's own; the recipe says how it is
// stood, how it moves and what it wears.
//
// Three rigs.
//  spine   for anything that swims with its body. Joints are laid from behind the head to the tail along the body's
//          own middle line (found by slicing the mesh), every vertex is held by the two joints either side of it, and
//          the swim is the travelling wave of a fish that swims with its body (Lighthill, "Note on the swimming of
//          slender fish", J. Fluid Mech. 1960; Videler, "Fish Swimming", 1993): a lateral wave that grows toward the
//          tail and runs backward along the body. A dolphin or whale bends the same way turned on its side: up and
//          down, its flukes level (Fish, "Power output and propulsive efficiency of swimming bottlenose dolphins",
//          J. Exp. Biol. 1993). Thin parts (fins, barbels: found by measuring how thick the mesh is
//          at each vertex) are held by joints a little further back, so they trail the body as a fin does.
//  limbs   for an animal with jointed legs. The model comes with its triangles labelled by limb segment
//          (scripts/limbs.mjs, from a segmented copy of the model); each segment turns as one stiff piece about the
//          joint where it meets the one before it, as a crab's shell does. The walk is the sideways gait of a crab,
//          legs of a side stepping in alternation with their neighbours and with the leg opposite (Blickhan & Full,
//          "Locomotion energetics of the ghost crab", J. Exp. Biol. 1987). A lobster's legs stand out to its sides
//          and swing fore and aft by the same turn, which walks it forward; its tail segments and feelers are
//          limbs too (roles `tail` and `feeler`).
//  wings   for a bird, which is left as it was made: standing, facing +z, its wings (or flippers) out to its sides.
//          bird.ts reads it into a body, a head, two wings and two legs, and writes its flight or its walk.
//  four-legs  for an animal on four legs, left standing as made: quad.ts reads its legs, neck and head from its shape
//          and writes its gaits.
//  bell    for a jellyfish, which is left standing upright as it was made. Joints hang in a chain from the bell down
//          through the arms and tentacles, and the clip is a slow swirl that runs down them, so they trail. The pulse
//          of the bell itself is a change of shape, not a turning of joints, and is drawn by the adapter (pattern.ts)
//          from the coat this rig writes: how far below the top a point is, and how far out from the middle. A
//          jellyfish swims by squeezing its bell quickly and letting it open slowly, the squeeze running down from
//          the crown to the rim (Gladfelter, "Structure and function of the locomotory system of Polyorchis
//          montereyensis", Helgoländer wiss. Meeresunters. 1972; Costello et al., "Medusan morphospace", Invertebrate
//          Biology 2008).
//  rigid   one joint for the whole body: it can be stood, sized, turned and surfaced, and it rocks.
//
// A lighter model for far away is made by vertex clustering (Rossignac & Borrel, "Multi-resolution 3D approximations
// for rendering complex scenes", 1993): vertices that fall in one cell of a grid become one.
//
// Like every beast it ends facing +z with its back to +y, LB model units long, its lowest point on y = 0.
import { MeshBuilder, assemble, type BeastGeometry, type Clip, type Joint, type Skin, type V3 } from './geometry';
import { clamp, quatAxis, quatMul, type Quat } from './kit';
import { birdRig } from './bird';
import { quadRig } from './quad';
import { bool, choice, coatFields, colour, int, num, registerKind, text, type Field, type ModelSource, type Read } from './recipe';
import type { Random } from './random';
import { sampled } from './motion';

const LB = 2;
const SLICES = 48;
/** Texture patches across the picture that the lighter model keeps apart. */
const PATCH = 48;

const MODEL: Field[] = [
  text('model.file', 'File', 'Model', 'model.glb', 'The model\'s file, beside the recipe in the beast\'s folder.'),
  num('size.length', 'Length', 'Model', 0.02, 8, 0.01, 0.5, 'The beast from end to end along its body, in metres.', 'm'),
  choice('model.axis', 'Body lies along', 'Model', ['x', 'z'], 'x', 'Which way the body runs in the file: side to side (x) or front to back (z).'),
  bool('model.flip', 'Head at other end', 'Model', false, 'Turns the model end for end, when its head is where its tail should be.'),
  num('model.tail', 'Tail share', 'Model', 0, 0.8, 0.01, 0, 'How much of the body, from the rear, is a tail to be straightened. 0 leaves the model as it is.'),
  num('model.tailLift', 'Tail lift', 'Model', -90, 90, 1, 0, 'Lifts (or lowers) the tail about the place it joins the body, for a model made with its tail hanging down.', '°'),
  bool('model.ground', 'Stands on the bottom', 'Model', false, 'For a beast that crawls: it is stood on the ground instead of hung in the water.'),
  num('model.roll', 'Roll over', 'Model', -180, 180, 1, 0, 'Rolls the model about its own length, for one that was made lying on its side or its back.', '°'),
  num('model.pitch', 'Tip forward', 'Model', -180, 180, 1, 0, 'Tips the model forward or back about its side-to-side axis, for one that was made standing on end.', '°'),

  choice('rig.type', 'Rig', 'Rig', ['spine', 'limbs', 'wings', 'four-legs', 'bell', 'rigid'], 'spine', 'Four-legs is an animal that stands on four legs (a deer): its legs, neck and head are found from its shape, and it walks, trots, runs and grazes. Spine bends the body from head to tail, for a swimmer. Limbs moves labelled legs and claws (the model needs a limbs.json). Wings is a bird: a head, two legs, and wings or flippers that bend at shoulder, elbow and wrist, to fly, take off and land, or to waddle. Bell is a jellyfish: it stands upright, its bell pulses and what hangs under it trails. Rigid moves the model as one piece.'),
  num('rig.shoulder', 'Shoulder', 'Rig', 0.04, 0.8, 0.01, 0.3, 'For a bird: how far out from the middle its wings begin, as a share of the way to the wing tip. Everything inside is body and stays still.'),
  bool('rig.walks', 'Waddles', 'Rig', false, 'For a bird: on for one that walks and does not fly (a penguin). Its first clip is then a waddle, not a flight.'),
  bool('rig.folds', 'Folds its wings', 'Rig', false, 'For a bird that waddles but has feathered wings: it keeps them folded against its body as it walks. A penguin\'s flippers do not fold.'),
  num('rig.legs', 'Legs', 'Rig', 0, 0.6, 0.01, 0, 'For a bird: how much of its height is leg, from the ground up. At 0 it is found from the shape (where the two legs meet under the belly).'),
  num('rig.neck', 'Neck', 'Rig', 0.4, 0.95, 0.01, 0.74, 'For a bird: how far along the body, from tail to crown, the head begins.'),
  int('rig.joints', 'Spine joints', 'Rig', 3, 40, 12, 'How many joints the spine bends at, behind the head.'),
  num('rig.head', 'Stiff head', 'Rig', 0.05, 0.7, 0.01, 0.26, 'How much of the body, from the nose back, is held stiff as the skull.'),
  num('rig.trail', 'Fins trail', 'Rig', 0, 1, 0.01, 0.5, 'How far the fins and barbels lag behind the body as it bends.'),

  num('motion.amplitude', 'Swim sweep', 'Motion', 0, 1.5, 0.01, 0.5, 'How far the tail sweeps from side to side.'),
  num('motion.wave', 'Body waves', 'Motion', 0.2, 3, 0.01, 0.8, 'How many waves the body holds at once: under 1 for a stiff swimmer, over 1 for an eel.'),
  num('motion.whole', 'Whole-body bend', 'Motion', 0, 1, 0.01, 0.1, 'How much of the body takes part: 0 bends only the tail, 1 from the head back.'),
  choice('motion.plane', 'Swims', 'Motion', ['side', 'up-down'], 'side', 'Which way the body bends: side to side as a fish does, or up and down as a dolphin or a whale does.'),
  num('motion.roll', 'Roll', 'Motion', 0, 1, 0.01, 0.3, 'How much the body rolls from side to side with each beat.'),
  num('motion.flutter', 'Fin flutter', 'Motion', 0, 1, 0.01, 0.35, 'How much the thin edges of the fins ripple on their own.'),
  num('motion.pulse', 'Bell pulse', 'Motion', 0, 1.5, 0.01, 1, 'How hard a jellyfish\'s bell squeezes with each beat.'),
  num('motion.speed', 'Beats', 'Motion', 0.1, 6, 0.05, 1.4, 'Tail beats, steps or sways a second.', 'Hz'),
  num('motion.stride', 'Stride', 'Motion', 0, 1.5, 0.01, 0.7, 'How far the legs reach as a limbed beast walks.'),
  num('motion.sway', 'Sway', 'Motion', 0, 1, 0.01, 0.3, 'How much a rigid model rocks as it idles.'),

  num('surface.roughness', 'Roughness', 'Surface', 0.02, 1, 0.01, 0.5, 'How matt the model\'s own painted surface is: low is wet and shiny.'),
  num('surface.bump', 'Painted relief', 'Surface', 0, 2, 0.01, 0.6, 'Raises the model\'s painted scales and plates into relief, worked out from the light and dark of its texture.'),
  num('surface.saturation', 'Colour strength', 'Surface', 0, 2, 0.01, 1, 'How strong the painted colours are: below 1 greys them, for a model whose texture came out too vivid.'),
  num('surface.crisp', 'Crisp marks', 'Surface', 0, 1, 0.01, 0, 'Sharpens the edge between the painted light and dark (spots, bars), for a texture that came out soft. The edge stays sharp however close the eye comes.'),
  num('surface.crispAt', 'Crisp level', 'Surface', 0.05, 0.95, 0.01, 0.5, 'How light a place must be to count as a light mark when the marks are crisped.'),
  num('surface.grain', 'Skin grain', 'Surface', 0, 1, 0.01, 0, 'A fine grain over the skin, in its colour and its shine, finer than the texture can hold.'),
  num('surface.grainSize', 'Grain size', 'Surface', 0.2, 5, 0.05, 1, 'How coarse the skin grain is.'),
  num('surface.shine', 'Shine', 'Surface', 0, 1, 0.01, 1, 'How strongly the surface mirrors the lights. Wet skin and scales shine; fur, hair and feathers hardly do.'),
  choice('surface.fur', 'Fur', 'Surface', ['none', 'animal/deer-hide', 'animal/wolf-fur', 'animal/fox-fur', 'animal/bear-fur', 'animal/horse-coat', 'animal/rabbit-fur', 'animal/wool-fleece', 'animal/seal-skin'], 'none', 'A coat of real hairs over the body, from a Natural Textures fur: its length, thickness, clumping and banding come from that material, its colour from the model\'s own painted texture. For an animal on the four-legs rig, and as soft plumage for a bird on the wings rig.'),
  num('surface.furLength', 'Fur length', 'Surface', 0.1, 4, 0.05, 1, 'How long the hairs are, against the fur material\'s own.'),
  num('surface.furDensity', 'Fur thickness', 'Surface', 0.3, 4, 0.05, 1, 'How many hairs there are, against the fur material\'s own.'),
  num('surface.furLay', 'Fur lay', 'Surface', 0, 1, 0.01, 0.5, 'How flat the hairs lie, swept back toward the tail: 0 stands them on end.'),
  num('surface.furContrast', 'Fur shading', 'Surface', 0, 1, 0.01, 1, 'How much of the fur material\'s own dark roots and pale tips is kept. Turn it down for plumage, whose colour runs even from root to tip.'),
  colour('surface.furBare', 'Bare colour', 'Surface', '#000000', 'A colour in the model\'s texture that is not fur (a horn, a tusk): where the texture is near it no hair grows.'),
  num('surface.furBareNear', 'Bare match', 'Surface', 0, 0.6, 0.01, 0, 'How near the bare colour a place must be to be left bare. 0 turns it off.'),
  num('surface.finLight', 'Light through fins', 'Surface', 0, 1, 0.01, 0.4, 'How much light the thin parts of the model let through.'),
];

type Mesh = { P: Float32Array; N: Float32Array; UV: Float32Array; I: Uint32Array; seg: Uint8Array | null };

/** The model with fewer triangles: every point in one grid cell is moved to the cell's one place (the mean of the
 * points in it), and triangles that close up are dropped. Because a cell has one place, an edge two triangles shared
 * is still shared after: the lighter model has no more open edges than the model had. Points in a cell are still kept
 * as separate vertices when they face different ways (the two sides of a fin) or read different patches of the
 * texture (a model's texture is cut into many islands; one vertex for two islands would smear the picture between
 * them), each with its own normal and its own place in the picture. */
function lighter(m: Mesh, cell: number): Mesh {
  const count = m.P.length / 3, into = new Uint32Array(count), cellOf = new Uint32Array(count), cells = new Map<string, number>(), groups = new Map<string, number>();
  const place: number[] = [], sum: number[] = [], home: number[] = [], W = 6;
  for (let i = 0; i < count; i++) {
    const x = m.P[i * 3], y = m.P[i * 3 + 1], z = m.P[i * 3 + 2], where = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let c = cells.get(where);
    if (c === undefined) { c = cells.size; cells.set(where, c); place.push(0, 0, 0, 0); }
    place[c * 4] += x; place[c * 4 + 1] += y; place[c * 4 + 2] += z; place[c * 4 + 3]++;
    cellOf[i] = c;
    const key = `${c},${m.N[i * 3] > 0 ? 1 : 0}${m.N[i * 3 + 1] > 0 ? 1 : 0}${m.N[i * 3 + 2] > 0 ? 1 : 0},${Math.floor(m.UV[i * 2] * PATCH)},${Math.floor(m.UV[i * 2 + 1] * PATCH)}`;
    let g = groups.get(key);
    if (g === undefined) { g = groups.size; groups.set(key, g); sum.push(0, 0, 0, 0, 0, 0); home.push(c); }
    into[i] = g;
    sum[g * W] += m.N[i * 3]; sum[g * W + 1] += m.N[i * 3 + 1]; sum[g * W + 2] += m.N[i * 3 + 2]; sum[g * W + 3] += m.UV[i * 2]; sum[g * W + 4] += m.UV[i * 2 + 1]; sum[g * W + 5]++;
  }
  const n = groups.size, P = new Float32Array(n * 3), N = new Float32Array(n * 3), UV = new Float32Array(n * 2);
  for (let g = 0; g < n; g++) {
    const c = home[g], k = place[c * 4 + 3], q = sum[g * W + 5], nl = Math.hypot(sum[g * W], sum[g * W + 1], sum[g * W + 2]) || 1;
    P.set([place[c * 4] / k, place[c * 4 + 1] / k, place[c * 4 + 2] / k], g * 3);
    N.set([sum[g * W] / nl, sum[g * W + 1] / nl, sum[g * W + 2] / nl], g * 3);
    UV.set([sum[g * W + 3] / q, sum[g * W + 4] / q], g * 2);
  }
  const I: number[] = [], seg: number[] = [];
  for (let t = 0; t < m.I.length; t += 3) {
    // (a triangle whose corners fall in fewer than three cells has closed to a line or a point)
    const a = cellOf[m.I[t]], b = cellOf[m.I[t + 1]], c = cellOf[m.I[t + 2]];
    if (a === b || b === c || a === c) continue;
    I.push(into[m.I[t]], into[m.I[t + 1]], into[m.I[t + 2]]); if (m.seg) seg.push(m.seg[t / 3]);
  }
  return { P, N, UV, I: new Uint32Array(I), seg: m.seg ? new Uint8Array(seg) : null };
}

/** How thick the mesh is at each vertex: the distance to the nearest vertex that faces the other way and lies behind
 * it. A fin is a few thousandths of the body's length thick; the trunk is many times that. */
function thickness(P: Float32Array, N: Float32Array, reach: number): Float32Array {
  const count = P.length / 3, grid = new Map<number, number[]>(), out = new Float32Array(count).fill(reach);
  const cellOf = (i: number, dx = 0, dy = 0, dz = 0) => (Math.floor(P[i * 3] / reach) + dx + 512) * 1048576 + (Math.floor(P[i * 3 + 1] / reach) + dy + 512) * 1024 + (Math.floor(P[i * 3 + 2] / reach) + dz + 512);
  for (let i = 0; i < count; i++) { const k = cellOf(i); let list = grid.get(k); if (!list) grid.set(k, (list = [])); list.push(i); }
  for (let i = 0; i < count; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
    let best = reach;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(cellOf(i, dx, dy, dz));
      if (!list) continue;
      for (const j of list) {
        if (nx * N[j * 3] + ny * N[j * 3 + 1] + nz * N[j * 3 + 2] > -0.5) continue;
        const ex = P[j * 3] - P[i * 3], ey = P[j * 3 + 1] - P[i * 3 + 1], ez = P[j * 3 + 2] - P[i * 3 + 2];
        if (ex * nx + ey * ny + ez * nz > 0) continue;
        const d = Math.hypot(ex, ey, ez);
        if (d < best) best = d;
      }
    }
    out[i] = best;
  }
  return out;
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit3 = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0]; };
const smoothstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function growModel(read: Read, _rng: Random, detail: number, source?: ModelSource): BeastGeometry {
  if (!source) throw new Error('A model beast needs its file loaded first (the adapter\'s loadModel reads it)');
  const n = read.n;
  const rig = read.s('rig.type');
  if (rig === 'limbs' && !source.limbs) throw new Error('The limbs rig needs the model\'s limbs.json (node scripts/limbs.mjs beasts/model/<id>)');

  // Turned so the head is at +z: a quarter turn about y for a body that lies along x, a half turn to flip it.
  const roll = (n('model.roll') * Math.PI) / 180, cr = Math.cos(roll), sr = Math.sin(roll);
  const alongX = read.s('model.axis') === 'x', flip = read.b('model.flip'), pitch = (n('model.pitch') * Math.PI) / 180, cp = Math.cos(pitch), sp = Math.sin(pitch);
  const turn = (x: number, y: number, z: number): V3 => {
    // (tipped first, in the file's own frame, about the axis across the body)
    let px = x, py = y, pz = z;
    if (pitch) { if (alongX) { px = x * cp - y * sp; py = x * sp + y * cp; } else { pz = z * cp - y * sp; py = z * sp + y * cp; } }
    const a: V3 = alongX ? [-pz, py, px] : [px, py, pz];
    const b: V3 = flip ? [-a[0], a[1], -a[2]] : a;
    // (rolled last, about the body's own length)
    return roll ? [b[0] * cr - b[1] * sr, b[0] * sr + b[1] * cr, b[2]] : b;
  };
  const all = source.positions.length / 3;
  let mesh: Mesh = { P: new Float32Array(all * 3), N: new Float32Array(all * 3), UV: source.uvs, I: source.indices, seg: rig === 'limbs' ? source.limbs!.triangles : null };
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < all; i++) {
    const p = turn(source.positions[i * 3], source.positions[i * 3 + 1], source.positions[i * 3 + 2]), q = turn(source.normals[i * 3], source.normals[i * 3 + 1], source.normals[i * 3 + 2]);
    mesh.P.set(p, i * 3); mesh.N.set(q, i * 3);
    for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
  }
  // The tail straightened: everything behind the hinge is turned about it, eased in over a short band so the shell
  // does not crease. Done before the model is sized, so its length is its length with the tail where it now lies.
  const tail = n('model.tail'), tailLift = (n('model.tailLift') * Math.PI) / 180;
  if (tail > 0 && tailLift) {
    const long = hi[2] - lo[2], hz = lo[2] + tail * long, band = long * 0.05;
    let hy = 0, near = 0;
    for (let i = 0; i < all; i++) if (Math.abs(mesh.P[i * 3 + 2] - hz) < band) { hy += mesh.P[i * 3 + 1]; near++; }
    hy = near ? hy / near : (lo[1] + hi[1]) / 2;
    for (let k = 0; k < 3; k++) { lo[k] = Infinity; hi[k] = -Infinity; }
    for (let i = 0; i < all; i++) {
      const z = mesh.P[i * 3 + 2];
      if (z < hz) {
        const a = tailLift * smoothstep(0, band, hz - z), c = Math.cos(a), s = Math.sin(a), y0 = mesh.P[i * 3 + 1] - hy, z0 = z - hz, ny = mesh.N[i * 3 + 1], nz = mesh.N[i * 3 + 2];
        mesh.P[i * 3 + 1] = hy + y0 * c - z0 * s; mesh.P[i * 3 + 2] = hz + y0 * s + z0 * c;
        mesh.N[i * 3 + 1] = ny * c - nz * s; mesh.N[i * 3 + 2] = ny * s + nz * c;
      }
      for (let k = 0; k < 3; k++) { const v = mesh.P[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    }
  }
  // Sized to LB along the body, centred on it, its lowest point at y = 0.
  const k = LB / Math.max(hi[2] - lo[2], 1e-6), cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
  for (let i = 0; i < all; i++) { mesh.P[i * 3] = (mesh.P[i * 3] - cx) * k; mesh.P[i * 3 + 1] = (mesh.P[i * 3 + 1] - lo[1]) * k; mesh.P[i * 3 + 2] = (mesh.P[i * 3 + 2] - cz) * k; }
  if (detail < 0.999) mesh = lighter(mesh, LB * 0.011 * (1 / Math.max(detail, 0.1) - 1));
  const { P, N } = mesh, count = P.length / 3;
  const sOf = (z: number) => clamp(0.5 - z / LB), zOf = (s: number) => LB * (0.5 - s);

  // The body's middle line and half-height, slice by slice from nose to tail, smoothed.
  const top = new Float32Array(SLICES).fill(-Infinity), bot = new Float32Array(SLICES).fill(Infinity);
  for (let i = 0; i < count; i++) { const b = Math.min(SLICES - 1, Math.floor(sOf(P[i * 3 + 2]) * SLICES)), y = P[i * 3 + 1]; if (y > top[b]) top[b] = y; if (y < bot[b]) bot[b] = y; }
  for (let b = 0; b < SLICES; b++) if (top[b] < bot[b]) { let near = b; for (let d = 1; d < SLICES; d++) { if (b - d >= 0 && top[b - d] >= bot[b - d]) { near = b - d; break; } if (b + d < SLICES && top[b + d] >= bot[b + d]) { near = b + d; break; } } top[b] = top[near]; bot[b] = bot[near]; }
  const midRaw = Array.from({ length: SLICES }, (_, b) => (top[b] + bot[b]) / 2), halfRaw = Array.from({ length: SLICES }, (_, b) => Math.max((top[b] - bot[b]) / 2, 1e-4));
  const soft = (a: number[]) => a.map((_, b) => { let s = 0, w = 0; for (let d = -3; d <= 3; d++) { const q = b + d; if (q >= 0 && q < SLICES) { const g = 4 - Math.abs(d); s += a[q] * g; w += g; } } return s / w; });
  const mids = soft(midRaw), halves = soft(halfRaw);
  const at = (a: number[], s: number) => { const f = clamp(s) * (SLICES - 1), b = Math.min(SLICES - 2, Math.floor(f)); return a[b] + (a[b + 1] - a[b]) * (f - b); };
  // (a spine is level through the trunk: it does not climb into a tall tail fin)
  const trunk = at(mids, 0.45);
  const mid = (s: number) => trunk + (at(mids, s) - trunk) * 0.35;

  const body = new MeshBuilder(), scale = n('surface.scale');
  const point = (i: number): V3 => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const put = (i: number, thin: number, skin: Skin) => {
    const p = point(i), s = sOf(p[2]);
    // (coat: along the body, height, how thin the mesh is here (1 a fin, 0 the trunk); the model's own UVs are kept
    // as they are at a pattern size of 1, so its painted texture still fits)
    body.vertex(p, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], [mesh.UV[i * 2] * scale, mesh.UV[i * 2 + 1] * scale], [s, clamp((p[1] - at(mids, s)) / at(halves, s), -1, 1), thin, 0], skin);
  };
  const triangles = () => { for (let i = 0; i < mesh.I.length; i += 3) body.triangle(mesh.I[i], mesh.I[i + 1], mesh.I[i + 2]); };
  const Y: V3 = [0, 1, 0], unit = n('size.length') / LB;

  if (rig === 'spine') {
    const K = Math.round(n('rig.joints')), sRoot = n('rig.head'), trail = n('rig.trail');
    const joints: Joint[] = [{ name: 'root', parent: -1, at: [0, mid(sRoot), zOf(sRoot)] }];
    const station = (j: number) => sRoot + ((1 - sRoot) * j) / K;
    for (let j = 1; j <= K; j++) joints.push({ name: j === K ? 'tail' : `spine_${j}`, parent: j - 1, at: [0, mid(station(j)), zOf(station(j))] });
    const hold = (s: number): Skin => {
      if (s <= sRoot) return { j: [0], w: [1] };
      const f = Math.min(((s - sRoot) / (1 - sRoot)) * K, K - 1e-6), j = Math.floor(f);
      return { j: [j, j + 1], w: [1 - (f - j), f - j] };
    };
    const thick = thickness(P, N, LB * 0.05);
    for (let i = 0; i < count; i++) {
      const thin = 1 - smoothstep(LB * 0.008, LB * 0.03, thick[i]), s = sOf(P[i * 3 + 2]);
      // (a fin is held by joints further back the further it stands from the body's middle line, so it trails;
      // nothing in front of the gills is moved, or the snout would wag)
      const away = Math.hypot(P[i * 3], P[i * 3 + 1] - mid(s)) / LB;
      put(i, thin, hold(s <= sRoot ? s : Math.min(1, s + trail * thin * Math.min(0.16, away * 0.9))));
    }
    triangles();
    const amp = n('motion.amplitude'), wave = n('motion.wave'), whole = n('motion.whole');
    // (a fish bends about the upright; a dolphin about the axis across its body, and does not roll with the beat)
    const upDown = read.s('motion.plane') === 'up-down', about: V3 = upDown ? [1, 0, 0] : Y, way = upDown ? -1 : 1, roll = upDown ? 0 : n('motion.roll');
    const swim = (name: string, duration: number, gain: number) => {
      const X = (s: number, ph: number) => {
        const g = clamp((s - sRoot) / (1 - sRoot));
        return gain * amp * LB * 0.12 * (Math.pow(g, 1.7) * (1 - whole) + (0.35 + 0.65 * g) * whole) * Math.sin(2 * Math.PI * (ph - wave * s));
      };
      const heading = (s: number, ph: number) => Math.atan(-(X(s + 0.01, ph) - X(s - 0.01, ph)) / (0.02 * LB));
      const rootTurn = (ph: number) => heading(sRoot, ph) * 0.5 - gain * amp * 0.05 * Math.sin(2 * Math.PI * (ph - wave * sRoot));
      return sampled(name, duration, 24, joints.length, (j, ph): Quat | null => {
        // (the head turns a little against the tail, and the whole body rolls toward the side the tail is leaving)
        if (j === 0) return quatMul(quatAxis(about, way * rootTurn(ph)), quatAxis([0, 0, 1], gain * amp * roll * 0.16 * Math.sin(2 * Math.PI * (ph - wave) + 0.6)));
        return quatAxis(about, way * (heading(Math.min(0.995, station(j) + 0.5 / K), ph) - (j === 1 ? rootTurn(ph) : heading(station(j - 1) + 0.5 / K, ph))));
      });
    };
    return assemble({ body }, joints, [swim('swim', 1, 1), swim('idle', 2.5, 0.22)], unit);
  }

  if (rig === 'limbs') {
    const L = source.limbs!, segs = L.segments, S = segs.length, seg = mesh.seg!;
    // Vertices at one place are one point of the surface (the file splits them along the texture's seams).
    const weld = new Map<string, number>(), ofVertex = new Uint32Array(count), has: Set<number>[] = [], where: V3[] = [];
    for (let i = 0; i < count; i++) {
      const key = `${Math.round(P[i * 3] * 5e3)},${Math.round(P[i * 3 + 1] * 5e3)},${Math.round(P[i * 3 + 2] * 5e3)}`;
      let w = weld.get(key);
      if (w === undefined) { w = has.length; weld.set(key, w); has.push(new Set()); where.push(point(i)); }
      ofVertex[i] = w;
    }
    for (let t = 0; t < seg.length; t++) for (let c = 0; c < 3; c++) has[ofVertex[mesh.I[t * 3 + c]]].add(seg[t]);
    const members: number[][] = segs.map(() => []);
    has.forEach((set, w) => { for (const s of set) members[s].push(w); });
    const mean = (list: number[]): V3 => { const c: V3 = [0, 0, 0]; for (const w of list) for (let q = 0; q < 3; q++) c[q] += where[w][q] / list.length; return c; };
    // A joint sits where its segment meets the one before: the middle of the points the two share or, where the model
    // has them as separate shells, of the points of each that come nearest the other.
    const jointAt = (s: number): V3 => {
      const p = segs[s].parent, shared = members[s].filter((w) => has[w].has(p));
      if (shared.length >= 3) return mean(shared);
      if (!members[s].length || !members[p].length) return members[s].length ? mean(members[s]) : [0, 0, 0];
      const scored = members[s].map((w) => { let d = Infinity; for (const o of members[p]) { const e = Math.hypot(where[w][0] - where[o][0], where[w][1] - where[o][1], where[w][2] - where[o][2]); if (e < d) d = e; } return [d, w] as const; }).sort((a, b) => a[0] - b[0]);
      return mean(scored.slice(0, Math.max(3, Math.ceil(scored.length * 0.06))).map((x) => x[1]));
    };
    const centre = mean(members[0].length ? members[0] : has.map((_, w) => w));
    const joints: Joint[] = segs.map((s, i) => ({ name: s.name, parent: s.parent, at: i === 0 ? [centre[0], centre[1], centre[2]] : jointAt(i) }));
    for (let i = 0; i < count; i++) { const list = [...has[ofVertex[i]]].sort((a, b) => a - b).slice(0, 4); put(i, 0, { j: list, w: list.map(() => 1) }); }
    triangles();

    // The limbs: for each, its joints from the body outward, the way it points, and which side it is on.
    const names = [...new Set(segs.slice(1).map((s) => s.limb))];
    const limbs = names.map((name, order) => {
      const chain = segs.map((s, i) => (s.limb === name ? i : -1)).filter((i) => i > 0), rootAt = joints[chain[0]].at, last = chain[chain.length - 1];
      const far = (s: number, from: V3) => { let best = from, d = -1; for (const w of members[s]) { const e = Math.hypot(where[w][0] - from[0], where[w][1] - from[1], where[w][2] - from[2]); if (e > d) { d = e; best = where[w]; } } return best; };
      const tip = far(last, joints[last].at), out = unit3([tip[0] - rootAt[0], 0, tip[2] - rootAt[2]]);
      const side = rootAt[0] >= centre[0] ? 1 : -1;
      // (turning about the hinge by a positive angle lowers the limb)
      let pinch: V3 = [0, 0, 1];
      if (segs[last].role === 'claw' && chain.length >= 2) { const j = joints[last].at, other = far(chain[chain.length - 2], j); pinch = unit3(cross3(sub3(tip, j), sub3(other, j))); }
      return { name, role: segs[chain[0]].role, chain, out, hinge: unit3(cross3(Y, out)), side, pinch, order };
    });
    const legs = limbs.filter((l) => l.role === 'leg' || l.role === 'paddle');
    // (legs of one side step in turn from front to back; the two sides are half a cycle apart)
    const phaseOf = new Map<string, number>();
    for (const side of [1, -1]) legs.filter((l) => l.side === side).sort((a, b) => joints[b.chain[0]].at[2] - joints[a.chain[0]].at[2]).forEach((l, i) => phaseOf.set(l.name, i * 0.5 + (side > 0 ? 0 : 0.5)));
    const stride = n('motion.stride');
    const pose = (j: number, ph: number, gain: number, claws: (l: (typeof limbs)[number], at: number, ph: number) => Quat | null, tail: (at: number, ph: number) => number): Quat | null => {
      for (const l of limbs) {
        const at = l.chain.indexOf(j);
        if (at < 0) continue;
        if (l.role === 'claw') return claws(l, at, ph);
        // a lobster's tail: every segment flexes a little, a slow wave running back along it; curled under when it
        // threatens. Its feelers sweep from side to side and nod.
        if (l.role === 'tail') return quatAxis(l.hinge, tail(at, ph));
        if (l.role === 'feeler') return at === 0 ? quatMul(quatAxis(Y, 0.13 * Math.sin(2 * Math.PI * ph + l.order)), quatAxis(l.hinge, 0.07 * Math.sin(4 * Math.PI * ph + l.order * 2))) : quatAxis(Y, 0.08 * Math.sin(2 * Math.PI * ph + l.order - 0.9));
        const w = 2 * Math.PI * (ph + (phaseOf.get(l.name) ?? 0)), g = gain * stride;
        if (l.role === 'paddle') {
          // (a swimming crab's paddles scull: a turn about the upright, feathered by a roll)
          if (at === 0) return quatMul(quatAxis(Y, g * 0.22 * Math.sin(w)), quatAxis(l.hinge, -g * 0.1 * Math.max(0, Math.cos(w))));
          if (at === l.chain.length - 1) return quatAxis(l.out, l.side * g * 0.5 * Math.sin(w + 1.1));
          return quatAxis(Y, g * 0.1 * Math.sin(w + 0.5));
        }
        // a leg lifts as it swings and is down as it pushes; the far joints fold a little as it lifts
        if (at === 0) return quatMul(quatAxis(Y, g * 0.2 * Math.sin(w)), quatAxis(l.hinge, -g * 0.22 * Math.max(0, Math.cos(w))));
        if (at === 1) return quatAxis(l.hinge, g * 0.16 * Math.sin(w + 1.2));
        return quatAxis(l.hinge, -g * 0.1 * Math.max(0, Math.cos(w)));
      }
      return null;
    };
    const lastOf = (l: (typeof limbs)[number]) => l.chain.length - 1;
    const flex = (at: number, ph: number) => 0.035 * Math.sin(2 * Math.PI * ph - at * 0.8);
    const clip = (name: string, duration: number, gain: number, rootPose: (ph: number) => Quat, claws: (l: (typeof limbs)[number], at: number, ph: number) => Quat | null, tail: (at: number, ph: number) => number = flex): Clip =>
      sampled(name, duration, 24, S, (j, ph) => (j === 0 ? rootPose(ph) : pose(j, ph, gain, claws, tail)));
    const clips = [
      clip('walk', 1, 1, (ph) => quatAxis([0, 0, 1], 0.025 * stride * Math.sin(4 * Math.PI * ph)),
        (l, at, ph) => (at === lastOf(l) ? quatAxis(l.pinch, -0.05 - 0.04 * Math.sin(2 * Math.PI * ph + l.side)) : at === 0 ? quatAxis(l.hinge, -0.03 * Math.sin(4 * Math.PI * ph)) : quatAxis(Y, 0))),
      clip('idle', 3, 0.1, () => quatAxis(Y, 0),
        (l, at, ph) => (at === lastOf(l) ? quatAxis(l.pinch, -0.16 * Math.max(0, Math.sin(2 * Math.PI * ph + (l.side > 0 ? 0 : 2)))) : at === 0 ? quatAxis(l.hinge, -0.04 * Math.sin(2 * Math.PI * ph + (l.side > 0 ? 0 : 1.5))) : quatAxis(Y, 0))),
      clip('threat', 2, 0.08, () => quatAxis([1, 0, 0], -0.1),
        (l, at, ph) => (at === lastOf(l) ? quatAxis(l.pinch, -0.25 - 0.2 * Math.sin(4 * Math.PI * ph)) : at === 0 ? quatMul(quatAxis(l.hinge, -0.45 - 0.06 * Math.sin(2 * Math.PI * ph)), quatAxis(Y, l.side * 0.18)) : quatAxis(Y, 0)),
        (at, ph) => 0.2 + 0.03 * Math.sin(2 * Math.PI * ph - at)),
    ];
    return assemble({ body }, joints, clips, unit);
  }

  if (rig === 'wings') {
    const bird = birdRig(P, { shoulder: n('rig.shoulder'), walks: read.b('rig.walks'), folds: read.b('rig.folds'), amplitude: n('motion.amplitude'), sway: n('motion.sway'), legs: n('rig.legs'), neck: n('rig.neck') });
    for (let i = 0; i < count; i++) {
      const p = point(i), s = sOf(p[2]);
      body.vertex(p, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], [mesh.UV[i * 2] * scale, mesh.UV[i * 2 + 1] * scale], [s, clamp((p[1] - at(mids, s)) / at(halves, s), -1, 1), 0, bird.fur(i)], bird.skin(i));
    }
    triangles();
    return assemble({ body }, bird.joints, bird.clips, unit);
  }

  if (rig === 'four-legs') {
    const quad = quadRig(P, mesh.I, { stride: n('motion.stride') });
    for (let i = 0; i < count; i++) {
      const p = point(i), s = sOf(p[2]);
      body.vertex(p, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], [mesh.UV[i * 2] * scale, mesh.UV[i * 2 + 1] * scale], [s, clamp((p[1] - at(mids, s)) / at(halves, s), -1, 1), 0, quad.fur(i)], quad.skin(i));
    }
    triangles();
    return assemble({ body }, quad.joints, quad.clips, unit);
  }

  if (rig === 'bell') {
    // Upright: the top of the bell is the model's highest point, and "along the body" is the way down from it.
    let high = 0, wide = 1e-6;
    for (let i = 0; i < count; i++) { if (P[i * 3 + 1] > high) high = P[i * 3 + 1]; const r = Math.hypot(P[i * 3], P[i * 3 + 2]); if (r > wide) wide = r; }
    const K = Math.round(n('rig.joints')), bell = n('rig.head');
    const joints: Joint[] = [{ name: 'bell', parent: -1, at: [0, high * (1 - bell * 0.6), 0] }];
    const station = (j: number) => bell + ((1 - bell) * j) / K;
    for (let j = 1; j <= K; j++) joints.push({ name: `trail_${j}`, parent: j - 1, at: [0, high * (1 - station(j)), 0] });
    for (let i = 0; i < count; i++) {
      const p = point(i), down = clamp(1 - p[1] / high);
      let skin: Skin = { j: [0], w: [1] };
      if (down > bell) { const f = Math.min(((down - bell) / (1 - bell)) * K, K - 1e-6), j = Math.floor(f); skin = { j: [j, j + 1], w: [1 - (f - j), f - j] }; }
      // (coat: how far down from the top, how far out from the middle; nothing is a fin)
      body.vertex(p, [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], [mesh.UV[i * 2] * scale, mesh.UV[i * 2 + 1] * scale], [down, clamp(Math.hypot(p[0], p[2]) / wide), 0, 0], skin);
    }
    triangles();
    const amp = n('motion.amplitude'), wave = n('motion.wave');
    // what hangs below swirls: each joint leans a little, the lean running down the chain and turning as it goes
    const trail = (name: string, duration: number, gain: number) => sampled(name, duration, 24, joints.length, (j, ph): Quat | null => {
      if (j === 0) return quatMul(quatAxis([1, 0, 0], gain * amp * 0.04 * Math.sin(2 * Math.PI * ph)), quatAxis([0, 0, 1], gain * amp * 0.03 * Math.cos(2 * Math.PI * ph)));
      const a = gain * amp * 0.11 * Math.pow(j / K, 0.6), w = 2 * Math.PI * (ph - wave * station(j));
      return quatMul(quatAxis([1, 0, 0], a * Math.sin(w)), quatAxis([0, 0, 1], a * 0.7 * Math.cos(w + 0.6)));
    });
    return assemble({ body }, joints, [trail('swim', 2, 1), trail('idle', 4, 0.5)], unit);
  }

  for (let i = 0; i < count; i++) put(i, 0, { j: [0], w: [1] });
  triangles();
  const sway = n('motion.sway');
  const rock = (name: string, duration: number, gain: number) => sampled(name, duration, 24, 1, (_j, ph) =>
    quatMul(quatAxis(Y, gain * sway * 0.12 * Math.sin(2 * Math.PI * ph)), quatAxis([0, 0, 1], gain * sway * 0.06 * Math.sin(4 * Math.PI * ph + 0.7))));
  return assemble({ body }, [{ name: 'root', parent: -1, at: [0, 0, 0] }], [rock('idle', 3, 1), rock('sway', 1.5, 2)], unit);
}

registerKind('model', 'A beast made from a model file (a GLB from Tripo, Blender or a scan): turned, sized, rigged and moved here.', [
  ...MODEL,
  ...coatFields({ material: 'own' }).map((f) => (f.path === 'surface.material' ? { ...f, help: 'What the body wears: "own" keeps the model\'s painted texture; a Natural Textures preset (animal/shark-skin) replaces it. Scale materials need UVs that run head to tail, which a model\'s do not.' } : f.path === 'surface.gloss' ? { ...f, default: 0.25 } : f)),
], growModel);
