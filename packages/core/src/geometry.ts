// What a grown beast is: plain typed arrays, a skeleton and clips. Nothing here knows of three.js.

/** One drawn part of a beast: one draw call. */
export interface MeshData {
  positions: Float32Array; // 3 per vertex, in model units, the rest pose
  normals: Float32Array; //   3 per vertex, unit length
  uvs: Float32Array; //       2 per vertex
  indices: Uint32Array; //    3 per triangle, counter-clockwise seen from outside
  /** 4 per vertex, what the coat pattern reads: x the way along the body (0 nose, 1 tail), y the height (-1 belly,
   * 1 back); z and w are spare. */
  coat: Float32Array;
  joints: Uint16Array; //     4 per vertex, indices into the skeleton
  weights: Float32Array; //   4 per vertex, summing to 1
}

/** A joint of the rig. The rest pose has every rotation at zero, so a joint is only where it is. */
export interface Joint {
  name: string;
  /** Index of the parent joint, -1 for the root. A parent always comes before its children. */
  parent: number;
  /** Where the joint is in the rest pose, in model units. */
  at: [number, number, number];
}

export interface Track {
  joint: number;
  times: Float32Array;
  /** 4 per key, x y z w. */
  rotations: Float32Array;
  /** For a joint the clip also moves: how far it is from its rest place at each key, in model units, 3 per key. */
  positions?: Float32Array;
  /** For a joint the clip also grows or shrinks (with all that hangs from it): its size at each key, 1 at rest. */
  sizes?: Float32Array;
}
/** `once` marks a clip that is played through and held (a take-off, a landing), not looped. */
export interface Clip { name: string; duration: number; tracks: Track[]; once?: boolean }

export interface BeastGeometry {
  parts: Record<string, MeshData>;
  joints: Joint[];
  clips: Clip[];
  /** Metres to a model unit: the adapter scales the beast by it. */
  unit: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  stats: { triangles: number; vertices: number; joints: number };
}

/** The limits of the rig, shared with anything that reads a beast: joints in one skin, weights on one vertex. */
export const RIG = { joints: 64, weights: 4 } as const;

export type V3 = [number, number, number];
/** Which joints hold a vertex, and how much each. */
export interface Skin { j: number[]; w: number[] }

export class MeshBuilder {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private coat: number[] = [];
  private jnt: number[] = []; private wgt: number[] = []; private idx: number[] = [];
  get count() { return this.pos.length / 3; }
  vertex(p: V3, n: V3, uv: readonly [number, number], coat: readonly [number, number, number, number], skin: Skin): number {
    const i = this.count;
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(uv[0], uv[1]); this.coat.push(coat[0], coat[1], coat[2], coat[3]);
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += skin.w[k] ?? 0;
    for (let k = 0; k < 4; k++) { this.jnt.push(skin.j[k] ?? 0); this.wgt.push(sum > 0 ? (skin.w[k] ?? 0) / sum : k === 0 ? 1 : 0); }
    return i;
  }
  triangle(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  build(): MeshData {
    return {
      positions: new Float32Array(this.pos), normals: new Float32Array(this.nor), uvs: new Float32Array(this.uv), indices: new Uint32Array(this.idx),
      coat: new Float32Array(this.coat), joints: new Uint16Array(this.jnt), weights: new Float32Array(this.wgt),
    };
  }
}

/** The parts, joints and clips made into a beast: empty parts dropped, bounds and counts worked out. */
export function assemble(parts: Record<string, MeshBuilder>, joints: Joint[], clips: Clip[], unit: number): BeastGeometry {
  const out: Record<string, MeshData> = {};
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  let triangles = 0, vertices = 0;
  for (const [name, b] of Object.entries(parts)) {
    if (!b.count) continue;
    const m = (out[name] = b.build());
    triangles += m.indices.length / 3; vertices += m.positions.length / 3;
    for (let i = 0; i < m.positions.length; i += 3) for (let k = 0; k < 3; k++) { const v = m.positions[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
  }
  return { parts: out, joints, clips, unit, bounds: { min, max }, stats: { triangles, vertices, joints: joints.length } };
}
