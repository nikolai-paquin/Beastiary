// A grown beast written as a GLB (glTF 2.0, Khronos Group, 2017): its mesh, its skeleton and skin weights, its clips
// as animations, and its textures. The file is in metres, +y up, the beast facing +z, as glTF asks. Nothing here needs
// three.js or a browser: plain arrays in, bytes out.
//
// What is written:
//  - one mesh per part, with POSITION, NORMAL, TEXCOORD_0, JOINTS_0, WEIGHTS_0 and _COAT (the coat attribute: x along
//    the body, y height, z how thin the mesh is there, for an engine's own fin or pattern shader);
//  - the joints as nodes under an `armature` node, and a skin with inverse bind matrices (every joint's rest rotation
//    is zero, so a joint is only where it is). Points and joints are written in metres, with no scale anywhere in
//    the file, so a viewer that ignores the skin still shows the beast at its true size;
//  - each clip as an animation of joint rotations (and, for a joint the clip moves, translations), linear between keys;
//  - one material: the base colour texture and, where given, a normal map.
// What is not: the coat's colours and marks, the fins' ripple and the water's light, which are drawn by shaders.
import type { BeastGeometry } from '@beastiary/core';

export interface Picture { mime: string; bytes: Uint8Array }
export interface ExportOptions {
  /** The name written on the scene and the armature. */
  name?: string;
  baseColor?: Picture | null;
  normal?: Picture | null;
  /** How strongly the normal map stands (the recipe's painted relief). */
  normalScale?: number;
  roughness?: number;
  /** Anything to carry in the file's `extras` (the recipe, say). */
  extras?: unknown;
}

const FLOAT = 5126, USHORT = 5123, UINT = 5125, ARRAY = 34962, ELEMENTS = 34963;

/** The beast as the bytes of a .glb file. */
export function exportGLB(g: BeastGeometry, o: ExportOptions = {}): Uint8Array {
  const chunks: Uint8Array[] = [], views: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[] = [], accessors: Record<string, unknown>[] = [];
  let size = 0;
  const view = (data: ArrayBufferView, target?: number) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), pad = (4 - (bytes.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target ? { target } : {}) });
    chunks.push(bytes); if (pad) chunks.push(new Uint8Array(pad));
    size += bytes.length + pad;
    return views.length - 1;
  };
  const accessor = (data: ArrayBufferView, componentType: number, type: string, count: number, target?: number, extra: Record<string, unknown> = {}) => accessors.push({ bufferView: view(data, target), componentType, type, count, ...extra }) - 1;
  const name = o.name ?? 'beast';

  // The joints: a node each, placed against its parent, in metres.
  const J = g.joints.length, nodes: Record<string, unknown>[] = [], u = g.unit;
  g.joints.forEach((j, i) => {
    const p = j.parent < 0 ? [0, 0, 0] : g.joints[j.parent].at, children = g.joints.map((c, k) => (c.parent === i ? k : -1)).filter((k) => k >= 0);
    nodes.push({ name: j.name, translation: [(j.at[0] - p[0]) * u, (j.at[1] - p[1]) * u, (j.at[2] - p[2]) * u], ...(children.length ? { children } : {}) });
  });
  const roots = g.joints.map((j, i) => (j.parent < 0 ? i : -1)).filter((i) => i >= 0);
  const armature = nodes.push({ name: `${name}_armature`, children: roots }) - 1;
  // (a joint at rest is only moved to its place, so its inverse bind matrix only moves back)
  const ibm = new Float32Array(J * 16);
  g.joints.forEach((j, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -j.at[0] * u, -j.at[1] * u, -j.at[2] * u, 1], i * 16));
  const skin = { name: `${name}_skin`, joints: g.joints.map((_, i) => i), skeleton: roots[0], inverseBindMatrices: accessor(ibm, FLOAT, 'MAT4', J) };

  // The pictures and the material.
  const images: Record<string, unknown>[] = [], textures: Record<string, unknown>[] = [];
  const picture = (p: Picture) => { images.push({ mimeType: p.mime, bufferView: view(p.bytes) }); return textures.push({ source: images.length - 1, sampler: 0 }) - 1; };
  const material: Record<string, unknown> = { name: `${name}_material`, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: o.roughness ?? 0.5, ...(o.baseColor ? { baseColorTexture: { index: picture(o.baseColor) } } : {}) } };
  if (o.normal) material.normalTexture = { index: picture(o.normal), scale: o.normalScale ?? 1 };

  // The parts: a skinned mesh each.
  const meshes: Record<string, unknown>[] = [], sceneNodes = [armature];
  for (const [part, m] of Object.entries(g.parts)) {
    const count = m.positions.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], metres = new Float32Array(m.positions.length);
    for (let i = 0; i < m.positions.length; i++) { const v = (metres[i] = m.positions[i] * u), k = i % 3; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    const attributes = {
      POSITION: accessor(metres, FLOAT, 'VEC3', count, ARRAY, { min: lo, max: hi }),
      NORMAL: accessor(m.normals, FLOAT, 'VEC3', count, ARRAY),
      TEXCOORD_0: accessor(m.uvs, FLOAT, 'VEC2', count, ARRAY),
      JOINTS_0: accessor(m.joints, USHORT, 'VEC4', count, ARRAY),
      WEIGHTS_0: accessor(m.weights, FLOAT, 'VEC4', count, ARRAY),
      _COAT: accessor(m.coat, FLOAT, 'VEC4', count, ARRAY),
    };
    meshes.push({ name: `${name}_${part}`, primitives: [{ attributes, indices: accessor(m.indices, UINT, 'SCALAR', m.indices.length, ELEMENTS), material: 0, mode: 4 }] });
    sceneNodes.push(nodes.push({ name: `${name}_${part}`, mesh: meshes.length - 1, skin: 0 }) - 1);
  }

  // The clips: a rotation track for every joint a clip moves. The tracks of one clip share its key times.
  const animations = g.clips.map((c) => {
    const samplers: Record<string, unknown>[] = [], channels: Record<string, unknown>[] = [], times = new Map<string, number>();
    for (const t of c.tracks) {
      const key = `${t.times.length}:${t.times[1] ?? 0}`;
      if (!times.has(key)) times.set(key, accessor(t.times, FLOAT, 'SCALAR', t.times.length, undefined, { min: [t.times[0]], max: [t.times[t.times.length - 1]] }));
      samplers.push({ input: times.get(key), output: accessor(t.rotations, FLOAT, 'VEC4', t.times.length), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node: t.joint, path: 'rotation' } });
      if (t.sizes) {
        samplers.push({ input: times.get(key), output: accessor(Float32Array.from({ length: t.sizes.length * 3 }, (_, k) => t.sizes![Math.floor(k / 3)]), FLOAT, 'VEC3', t.times.length), interpolation: 'LINEAR' });
        channels.push({ sampler: samplers.length - 1, target: { node: t.joint, path: 'scale' } });
      }
      if (t.positions) {
        // (a joint the clip moves: its place against its parent at each key, in metres)
        const j = g.joints[t.joint], p = j.parent < 0 ? [0, 0, 0] : g.joints[j.parent].at, placed = new Float32Array(t.positions.length);
        for (let k = 0; k < placed.length; k++) placed[k] = (j.at[k % 3] - p[k % 3] + t.positions[k]) * u;
        samplers.push({ input: times.get(key), output: accessor(placed, FLOAT, 'VEC3', t.times.length), interpolation: 'LINEAR' });
        channels.push({ sampler: samplers.length - 1, target: { node: t.joint, path: 'translation' } });
      }
    }
    return { name: c.name, samplers, channels };
  });

  const json: Record<string, unknown> = {
    asset: { version: '2.0', generator: 'Beastiary' },
    scene: 0, scenes: [{ name, nodes: sceneNodes, ...(o.extras !== undefined ? { extras: o.extras } : {}) }],
    nodes, meshes, skins: [skin], materials: [material], accessors, bufferViews: views, buffers: [{ byteLength: size }],
    ...(animations.length ? { animations } : {}),
    ...(images.length ? { images, textures, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] } : {}),
  };
  let text = new TextEncoder().encode(JSON.stringify(json));
  if (text.length % 4) { const padded = new Uint8Array(text.length + 4 - (text.length % 4)).fill(0x20); padded.set(text); text = padded; }
  const out = new Uint8Array(12 + 8 + text.length + 8 + size), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, text.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  let at = 20 + text.length;
  dv.setUint32(at, size, true); dv.setUint32(at + 4, 0x004e4942, true); at += 8;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** A GLB's two chunks: its JSON, and its binary. */
export function openGLB(bytes: Uint8Array): { json: Record<string, any>; bin: Uint8Array } { // eslint-disable-line @typescript-eslint/no-explicit-any
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file');
  const jl = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jl)));
  const bl = dv.getUint32(20 + jl, true);
  return { json, bin: bytes.subarray(28 + jl, 28 + jl + bl) };
}

/** The pictures a model file carries on its first material, to be written into the beast's own file unchanged. */
export function picturesOf(bytes: Uint8Array): { baseColor: Picture | null; normal: Picture | null } {
  const { json, bin } = openGLB(bytes), m = json.materials?.[0];
  const of = (index: number | undefined): Picture | null => {
    if (index === undefined) return null;
    const image = json.images?.[json.textures?.[index]?.source];
    if (!image || image.bufferView === undefined) return null;
    const v = json.bufferViews[image.bufferView];
    return { mime: image.mimeType, bytes: bin.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) };
  };
  return { baseColor: of(m?.pbrMetallicRoughness?.baseColorTexture?.index), normal: of(m?.normalTexture?.index) };
}

/** A model file's meshes as the plain arrays core rigs, joined into one. For a file whose nodes are not moved,
 * turned or scaled (as Tripo's are): a node's own transform is not applied here. */
export function sourceOf(bytes: Uint8Array): { positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array } {
  const { json, bin } = openGLB(bytes), dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const read = (i: number): Float32Array | Uint32Array => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type], off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const width = ({ 5126: 4, 5125: 4, 5123: 2, 5121: 1 } as Record<number, number>)[a.componentType], stride = v.byteStride ?? width * n;
    const out = a.componentType === FLOAT ? new Float32Array(a.count * n) : new Uint32Array(a.count * n);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { const p = off + k * stride + c * width; out[k * n + c] = a.componentType === FLOAT ? dv.getFloat32(p, true) : a.componentType === UINT ? dv.getUint32(p, true) : a.componentType === USHORT ? dv.getUint16(p, true) : dv.getUint8(p); }
    return out;
  };
  const P: number[] = [], N: number[] = [], UV: number[] = [], I: number[] = [];
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    for (const prim of json.meshes[node.mesh].primitives) {
      const base = P.length / 3, p = read(prim.attributes.POSITION), count = p.length / 3;
      for (const v of p) P.push(v);
      if (prim.attributes.NORMAL !== undefined) for (const v of read(prim.attributes.NORMAL)) N.push(v); else for (let i = 0; i < count; i++) N.push(0, 1, 0);
      if (prim.attributes.TEXCOORD_0 !== undefined) for (const v of read(prim.attributes.TEXCOORD_0)) UV.push(v); else for (let i = 0; i < count; i++) UV.push(0, 0);
      if (prim.indices !== undefined) for (const v of read(prim.indices)) I.push(base + v); else for (let i = 0; i < count; i++) I.push(base + i);
    }
  }
  return { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(UV), indices: new Uint32Array(I) };
}
