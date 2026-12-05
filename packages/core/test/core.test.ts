import { describe, expect, it } from 'vitest';
import { blank, changed, fields, get, grow, kinds, RIG, set, validate, type BeastGeometry } from '@beastiary/core';

const hash = (g: BeastGeometry) => {
  let h = 0;
  for (const m of Object.values(g.parts)) for (const a of [m.positions, m.normals, m.uvs, m.coat, m.weights]) for (let i = 0; i < a.length; i++) h = (Math.imul(h, 31) + Math.round(a[i] * 1e5)) | 0;
  return h;
};

describe('model', () => {
  // a stand-in for a model file: a box four long lying along x, as a Tripo fish does
  const rings = 21, positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let i = 0; i < rings; i++) for (const [y, z] of [[0, -0.1], [0.4, -0.1], [0.4, 0.1], [0, 0.1]]) { positions.push(-2 + (4 * i) / (rings - 1), y, z); normals.push(0, y ? 1 : -1, 0); uvs.push(i / rings, y); }
  for (let i = 0; i < rings - 1; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4); indices.push(a, b, a + 4, b, b + 4, a + 4); }
  const source = { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) };
  const recipe = blank('model', 'box');
  it('will not grow without its file', () => { expect(() => grow(recipe)).toThrow(/file/); });
  it('turns the body to face +z, two units long, standing on y = 0', () => {
    const g = grow(recipe, { source });
    expect(g.bounds.min[2]).toBeCloseTo(-1, 5); expect(g.bounds.max[2]).toBeCloseTo(1, 5); expect(g.bounds.min[1]).toBeCloseTo(0, 5);
    expect(g.unit).toBeCloseTo(0.25, 5);
    expect(hash(grow(recipe, { source }))).toBe(hash(g));
  });
  it('holds the head with the root alone and the tail with the last joints', () => {
    const g = grow(recipe, { source }), m = g.parts.body, tail = g.joints.length - 1;
    for (let v = 0; v < m.positions.length / 3; v++) {
      const z = m.positions[v * 3 + 2];
      if (z > 0.6) { expect(m.joints[v * 4]).toBe(0); expect(m.weights[v * 4]).toBeCloseTo(1, 5); }
      if (z < -0.999) expect(Math.max(m.joints[v * 4], m.joints[v * 4 + 1])).toBe(tail);
    }
    expect(g.clips.map((c) => c.name)).toEqual(['swim', 'idle']);
  });
  it('straightens a hanging tail about its hinge, and keeps the body where it was', () => {
    // the same box with its rear third bent down 30 degrees
    const bent = { ...source, positions: new Float32Array(source.positions) }, c = Math.cos(Math.PI / 6), sn = Math.sin(Math.PI / 6);
    for (let i = 0; i < bent.positions.length / 3; i++) { const x = bent.positions[i * 3] + 0.8, y = bent.positions[i * 3 + 1] - 0.2; if (x < 0) { bent.positions[i * 3] = -0.8 + x * c - y * sn; bent.positions[i * 3 + 1] = 0.2 + x * sn + y * c; } }
    const hung = grow(recipe, { source: bent }), straight = grow(set(set(recipe, 'model.tail', 0.3).recipe, 'model.tailLift', 30).recipe, { source: bent });
    const tall = (g: BeastGeometry) => g.bounds.max[1] - g.bounds.min[1];
    expect(tall(straight)).toBeLessThan(tall(hung) * 0.75);
  });
  it('bends up and down for a dolphin: its joints turn about the axis across the body', () => {
    const side = grow(recipe, { source }).clips[0].tracks[3].rotations, up = grow(set(recipe, 'motion.plane', 'up-down').recipe, { source }).clips[0].tracks[3].rotations;
    let y = 0, x = 0, uy = 0, ux = 0;
    for (let k = 0; k < side.length; k += 4) { x += Math.abs(side[k]); y += Math.abs(side[k + 1]); ux += Math.abs(up[k]); uy += Math.abs(up[k + 1]); }
    expect(y).toBeGreaterThan(0.01); expect(x).toBeCloseTo(0, 6); expect(ux).toBeGreaterThan(0.01); expect(uy).toBeCloseTo(0, 6);
  });
  it('flips end for end, and can be one rigid piece', () => {
    const a = grow(recipe, { source }), b = grow(set(recipe, 'model.flip', true).recipe, { source });
    expect(b.parts.body.positions[2]).toBeCloseTo(-a.parts.body.positions[2], 5);
    const rigid = grow(set(recipe, 'rig.type', 'rigid').recipe, { source });
    expect(rigid.joints).toHaveLength(1);
  });
});

describe('limbs and lighter models', () => {
  // a body box with one two-segment leg out to +x, labelled by triangle
  const P: number[] = [], I: number[] = [], seg: number[] = [];
  const box = (x0: number, x1: number, s: number) => {
    const b = P.length / 3;
    for (const x of [x0, x1]) for (const [y, z] of [[0, -0.1], [0.2, -0.1], [0.2, 0.1], [0, 0.1]]) P.push(x, y, z);
    for (let k = 0; k < 4; k++) { const a = b + k, c = b + ((k + 1) % 4); I.push(a, c, a + 4, c, c + 4, a + 4); seg.push(s, s); }
  };
  box(-1, 0.2, 0); box(0.2, 0.6, 1); box(0.6, 1, 2);
  const n = P.length / 3, normals = new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0));
  const source = { positions: new Float32Array(P), normals, uvs: new Float32Array(n * 2), indices: new Uint32Array(I), limbs: { segments: [{ name: 'body', parent: -1, limb: '', role: 'body' }, { name: 'leg_1', parent: 0, limb: 'leg', role: 'leg' }, { name: 'leg_2', parent: 1, limb: 'leg', role: 'leg' }], triangles: new Uint8Array(seg) } };
  const recipe = set(blank('model', 'legged'), 'rig.type', 'limbs').recipe;
  it('needs the labels', () => { expect(() => grow(recipe, { source: { ...source, limbs: undefined } })).toThrow(/limbs.json/); });
  it('puts a joint where each segment meets the one before', () => {
    const g = grow(recipe, { source });
    expect(g.joints.map((j) => j.name)).toEqual(['body', 'leg_1', 'leg_2']);
    // (the body lies along x in the file, so its +x end is the beast's +z: the leg's joints are at the two cuts)
    expect(g.joints[1].at[2]).toBeCloseTo(0.2, 4); expect(g.joints[2].at[2]).toBeCloseTo(0.6, 4);
    expect(g.clips.map((c) => c.name)).toEqual(['walk', 'idle', 'threat']);
    expect(hash(grow(recipe, { source }))).toBe(hash(g));
  });
  it('shares a cut\'s vertices between the two segments it joins', () => {
    const m = grow(recipe, { source }).parts.body;
    let shared = 0;
    for (let v = 0; v < m.positions.length / 3; v++) if (m.weights[v * 4] > 0.4 && m.weights[v * 4] < 0.6) shared++;
    expect(shared).toBeGreaterThan(0);
  });
  it('makes a lighter model with no more open edges than the model had, though its texture is in islands', () => {
    // a closed tube whose every quad has its own island of the texture, as a generated model's often are
    const rings = 40, around = 12, p: number[] = [], nn: number[] = [], uv: number[] = [], ix: number[] = [];
    const at = (i: number, k: number) => { const a = (k / around) * Math.PI * 2, r = i === 0 || i === rings ? 0 : 0.2; return [-1 + (2 * i) / rings, 0.2 + r * Math.cos(a), r * Math.sin(a)]; };
    for (let i = 0; i < rings; i++) for (let k = 0; k < around; k++) {
      const b = p.length / 3, island = (i * around + k) % 97;
      for (const [di, dk] of [[0, 0], [0, 1], [1, 1], [1, 0]]) { const q = at(i + di, (k + dk) % around); p.push(...q); nn.push(0, q[1] - 0.2, q[2]); uv.push(((island % 10) + 0.5) / 10, (Math.floor(island / 10) + 0.5) / 10); }
      ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const tube = { positions: new Float32Array(p), normals: new Float32Array(nn), uvs: new Float32Array(uv), indices: new Uint32Array(ix) };
    const open = (g: BeastGeometry) => {
      const m = g.parts.body, key = (v: number) => `${Math.round(m.positions[v * 3] * 1e5)},${Math.round(m.positions[v * 3 + 1] * 1e5)},${Math.round(m.positions[v * 3 + 2] * 1e5)}`, edges = new Map<string, number>();
      for (let t = 0; t < m.indices.length; t += 3) for (let e = 0; e < 3; e++) { const a = key(m.indices[t + e]), b = key(m.indices[t + ((e + 1) % 3)]); if (a === b) continue; const k = a < b ? `${a}|${b}` : `${b}|${a}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
      return [...edges.values()].filter((c) => c === 1).length;
    };
    const full = grow(blank('model', 'tube'), { source: tube });
    expect(open(full)).toBe(0);
    for (const detail of [0.5, 0.25]) { const far = grow(blank('model', 'tube'), { source: tube, detail }); expect(far.stats.triangles).toBeLessThan(full.stats.triangles); expect(open(far)).toBe(0); }
  });
  it('makes a lighter model with fewer triangles and the same size', () => {
    const rings = 60, p: number[] = [], nn: number[] = [], ix: number[] = [];
    for (let i = 0; i < rings; i++) for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; p.push(-1 + (2 * i) / (rings - 1), 0.2 + 0.2 * Math.cos(a), 0.2 * Math.sin(a)); nn.push(0, Math.cos(a), Math.sin(a)); }
    for (let i = 0; i < rings - 1; i++) for (let k = 0; k < 16; k++) { const a = i * 16 + k, b = i * 16 + ((k + 1) % 16); ix.push(a, b, a + 16, b, b + 16, a + 16); }
    const tube = { positions: new Float32Array(p), normals: new Float32Array(nn), uvs: new Float32Array((p.length / 3) * 2), indices: new Uint32Array(ix) };
    const full = grow(blank('model', 'tube'), { source: tube }), far = grow(blank('model', 'tube'), { source: tube, detail: 0.25 });
    expect(far.stats.triangles).toBeLessThan(full.stats.triangles * 0.6);
    expect(far.bounds.max[2] - far.bounds.min[2]).toBeGreaterThan(1.9);
  });
});

describe('editing', () => {
  const r = blank('model', 'a');
  it('lists the kind and finds its default recipe sound', () => { expect(kinds()).toEqual(['model']); expect(validate(r)).toEqual([]); expect(fields('model').length).toBeGreaterThan(10); });
  it('clamps, snaps and leaves defaults out', () => {
    const a = set(r, 'size.length', 99);
    expect(a.taken).toBe(8);
    expect(changed(a.recipe)).toEqual({ 'size.length': 8 });
    expect(set(a.recipe, 'size.length', get(r, 'size.length')).recipe).toEqual(r);
  });
  it('names near fields for a wrong path', () => { expect(() => set(r, 'body.flip', true)).toThrow(/Did you mean/); });
  it('rejects a field the kind does not have', () => { expect(validate({ ...r, shell: { teeth: 3 } })).toHaveLength(1); });
});

describe('rig limits', () => {
  it('never passes the joint limit, and weights sum to one', () => {
    const src = { positions: new Float32Array([-1, 0, 0, 1, 0, 0, 0, 0.3, 0.1]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), uvs: new Float32Array(6), indices: new Uint32Array([0, 1, 2]) };
    const g = grow(set(blank('model', 'b'), 'rig.joints', 40).recipe, { source: src });
    expect(g.joints.length).toBeLessThanOrEqual(RIG.joints);
    g.joints.forEach((j, k) => expect(j.parent).toBeLessThan(k));
    const m = g.parts.body;
    for (let v = 0; v < 3; v++) expect(m.weights[v * 4] + m.weights[v * 4 + 1] + m.weights[v * 4 + 2] + m.weights[v * 4 + 3]).toBeCloseTo(1, 5);
  });
});
