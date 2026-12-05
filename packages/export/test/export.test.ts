import { describe, expect, it } from 'vitest';
import { blank, grow, set } from '@beastiary/core';
import { exportGLB, openGLB, picturesOf, sourceOf } from '../src/index';

// a stand-in model: a tube lying along x
const rings = 24, p: number[] = [], nn: number[] = [], ix: number[] = [];
for (let i = 0; i < rings; i++) for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; p.push(-1 + (2 * i) / (rings - 1), 0.2 + 0.2 * Math.cos(a), 0.2 * Math.sin(a)); nn.push(0, Math.cos(a), Math.sin(a)); }
for (let i = 0; i < rings - 1; i++) for (let k = 0; k < 8; k++) { const a = i * 8 + k, b = i * 8 + ((k + 1) % 8); ix.push(a, b, a + 8, b, b + 8, a + 8); }
const source = { positions: new Float32Array(p), normals: new Float32Array(nn), uvs: new Float32Array((p.length / 3) * 2), indices: new Uint32Array(ix) };
const recipe = set(blank('model', 'tube'), 'size.length', 0.5).recipe, g = grow(recipe, { source });
const jpeg = { mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 1]) };
const bytes = exportGLB(g, { name: 'tube', baseColor: jpeg, roughness: 0.4, extras: { recipe } });
const { json, bin } = openGLB(bytes);

describe('exportGLB', () => {
  it('is a well-formed GLB, every length a multiple of four', () => {
    const dv = new DataView(bytes.buffer);
    expect(dv.getUint32(8, true)).toBe(bytes.length);
    expect(bytes.length % 4).toBe(0); expect(dv.getUint32(12, true) % 4).toBe(0);
    expect(json.asset.version).toBe('2.0'); expect(json.buffers[0].byteLength).toBe(bin.length);
    for (const v of json.bufferViews) { expect(v.byteOffset % 4).toBe(0); expect(v.byteOffset + v.byteLength).toBeLessThanOrEqual(bin.length); }
  });
  it('gives every accessor the bytes it claims', () => {
    const width: Record<number, number> = { 5126: 4, 5125: 4, 5123: 2 }, comps: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    for (const a of json.accessors) expect(json.bufferViews[a.bufferView].byteLength).toBe(a.count * width[a.componentType] * comps[a.type]);
  });
  it('writes the skeleton, the skin and the clips', () => {
    expect(json.skins[0].joints).toHaveLength(g.joints.length);
    expect(json.animations.map((a: { name: string }) => a.name)).toEqual(['swim', 'idle']);
    expect(json.animations[0].channels).toHaveLength(g.clips[0].tracks.length);
    for (const c of json.animations[0].channels) expect(c.target.path).toBe('rotation');
    const mesh = json.nodes.find((n: { mesh?: number }) => n.mesh !== undefined);
    expect(mesh.skin).toBe(0);
    expect(Object.keys(json.meshes[0].primitives[0].attributes)).toEqual(['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0', '_COAT']);
  });
  it('is in metres, with no scale in the file', () => {
    for (const n of json.nodes) expect(n.scale).toBeUndefined();
    const pos = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
    expect(pos.max[2] - pos.min[2]).toBeCloseTo(0.5, 5);
    // a joint's inverse bind matrix moves a point back from where the joint rests
    const v = json.bufferViews[json.accessors[json.skins[0].inverseBindMatrices].bufferView], m = new Float32Array(bin.slice(v.byteOffset, v.byteOffset + 64).buffer);
    expect(m[0]).toBe(1); expect(m[14]).toBeCloseTo(-g.joints[0].at[2] * g.unit, 6);
    // and each joint node sits against its parent in metres: the chain adds up to the last joint's place
    let z = 0; for (let j = g.joints.length - 1; j >= 0; j = g.joints[j].parent) z += json.nodes[j].translation[2];
    expect(z).toBeCloseTo(g.joints[g.joints.length - 1].at[2] * g.unit, 5);
  });
  it('carries the picture through unchanged, and reads a model back', () => {
    expect(picturesOf(bytes).baseColor?.bytes).toEqual(jpeg.bytes);
    const back = sourceOf(bytes);
    expect(back.positions.length).toBe(g.parts.body.positions.length); expect(back.indices.length).toBe(g.parts.body.indices.length);
    expect(json.scenes[0].extras.recipe.id).toBe('tube');
  });
  it('writes the same bytes twice', () => { expect(exportGLB(g, { name: 'tube', baseColor: jpeg, roughness: 0.4, extras: { recipe } })).toEqual(bytes); });
});
