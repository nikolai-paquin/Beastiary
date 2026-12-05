// A recipe made into something three.js can draw with the WebGPU renderer: a skinned mesh on a skeleton, wearing its
// model's own painted texture or a Natural Textures material, the recipe's coat joined over it, the clips ready to play.
// The beast can be given a new recipe of the same kind and regrows in place: its geometries and materials are kept
// where they can be, so dragging a slider does not build a shader or bake a relief map again.
import { AnimationClip, AnimationMixer, Bone, BufferAttribute, BufferGeometry, Group, LoopRepeat, Quaternion, QuaternionKeyframeTrack, Skeleton, SkeletonHelper, SkinnedMesh, VectorKeyframeTrack, type AnimationAction, type Material } from 'three';
import { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { createMaterial, type MaterialPreset } from '@natural-textures/core';
import { get, grow, type BeastGeometry, type MeshData, type Recipe } from '@beastiary/core';
import type { ModelAsset } from './model';
import { joinCoat, setCoat, type Coat } from './pattern';
import { reliefFrom } from './relief';
import type { FurCoat, FurLook, FurMaker, FurSettings } from './fur';

export interface BeastOptions {
  /** The Natural Textures preset for an id such as 'fish/koi-scales', or nothing when there is none by that name.
   * The page must have imported the families its presets use (`@natural-textures/core/all` has every one). */
  preset(id: string): MaterialPreset | null | undefined;
  /** How finely the beast is drawn: 1 is the full model. */
  detail?: number;
  /** For a `model` beast: its file, already read with loadModel. */
  model?: ModelAsset;
  /** `createFurCoat` from `@beastiary/three/fur`, for beasts whose recipe names a fur (`surface.fur`). Left out, a
   * beast is drawn without its fur: the fur is Natural Textures' shell fur and costs a draw of the body per shell. */
  fur?: FurMaker;
}
export interface Beast {
  /** Add this to the scene. It is scaled to the recipe's true size, in metres. */
  readonly object: Group;
  readonly recipe: Recipe;
  readonly geometry: BeastGeometry;
  /** The names of the clips this beast can play. */
  readonly clips: string[];
  /** Plays a clip by name, looping; `speed` is cycles a second against the clip's own. Nothing by that name stops the motion. */
  play(name: string | null, speed?: number): void;
  readonly playing: string | null;
  /** For a swimmer: how hard it is swimming (0 hangs idle, 1 the full swim) and how tightly it is turning (-1 hard
   * to its left, 1 hard to its right; the spine bends into the turn). A game calls this as the fish follows its path.
   * Null hands the motion back to play(). */
  swim(drive: { pace: number; turn: number } | null): void;
  /** How finely it is drawn: 1 the whole model, 0.5 and 0.25 lighter ones for further away. */
  setDetail(detail: number): void;
  /** Moves the motion on by dt seconds. */
  update(dt: number): void;
  /** Call before each frame is drawn: the Natural Textures relief is measured and baked here. */
  prepare(renderer: unknown): void;
  /** Regrows the beast from a changed recipe of the same kind. */
  set(recipe: Recipe): void;
  /** Lines along the bones, for looking at the rig. */
  bones(): SkeletonHelper;
  /** A note for the label when the recipe names a material that is not there. */
  readonly missing: string | null;
  /** Whether it stands on the ground (a rigid model) or hangs in the water (one with a spine). */
  readonly grounded: boolean;
  dispose(): void;
}

const TURN = new Quaternion();
const fill = (g: BufferGeometry, m: MeshData) => {
  g.dispose(); // (the old buffers are let go; three makes the new ones when the part is next drawn)
  g.setAttribute('position', new BufferAttribute(m.positions, 3));
  g.setAttribute('normal', new BufferAttribute(m.normals, 3));
  g.setAttribute('uv', new BufferAttribute(m.uvs, 2));
  g.setAttribute('coat', new BufferAttribute(m.coat, 4));
  g.setAttribute('skinIndex', new BufferAttribute(m.joints, 4));
  g.setAttribute('skinWeight', new BufferAttribute(m.weights, 4));
  g.setIndex(new BufferAttribute(m.indices, 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
};

export function createBeast(first: Recipe, options: BeastOptions): Beast {
  const object = new Group();
  object.name = first.id;
  const meshes = new Map<string, SkinnedMesh>();
  let recipe = first, geometry!: BeastGeometry, skeleton: Skeleton | null = null, root: Bone | null = null, helper: SkeletonHelper | null = null;
  let mixer: AnimationMixer | null = null, clips: AnimationClip[] = [], action: AnimationAction | null = null, playing: string | null = null, rate = 1;
  let boneCount = 0, detail = options.detail ?? 1, drive: { pace: number; turn: number } | null = null, idleAction: AnimationAction | null = null, clock = 0;
  let bodyKey = '', bodyMaterial: MeshPhysicalNodeMaterial | null = null, missing: string | null = null;
  const read = { n: (p: string) => Number(get(recipe, p)), s: (p: string) => String(get(recipe, p)) };

  /** The body's material: made again only when the preset, the relief or the kind of mark changes. */
  const body = (): Material => {
    const id = read.s('surface.material'), mark = read.s('pattern.mark'), relief = read.n('surface.relief');
    const key = `${id}|${mark}|${relief}`;
    if (key !== bodyKey || !bodyMaterial) {
      bodyMaterial?.dispose();
      const own = id === 'own' && options.model;
      const found = own ? null : options.preset(id);
      missing = found || own ? null : id;
      // (a recipe that names no known material still draws: plain skin in the body colour)
      const preset: MaterialPreset = JSON.parse(JSON.stringify(found ?? { version: 1, id: 'plain', name: 'Plain', family: 'animal', description: 'Plain skin', technique: 'None', surface: { color: '#8a8a86', roughness: 0.5 }, behaviour: { type: 'rigid' }, response: { type: 'light' } }));
      // (the relief is shaded, never moved: moving the vertices would undo the skeleton's own)
      const depth = (preset as { depth?: { amount?: number; mode?: string } }).depth;
      if (depth) { depth.mode = 'parallax'; depth.amount = Math.min(1, (depth.amount ?? 0.5) * relief); }
      // (a model keeps its own painted surface unless the recipe names a material to wear instead)
      const a = options.model;
      // (one that came with colour alone gets a normal map worked out from that colour: relief.ts)
      const m = own && a ? new MeshPhysicalNodeMaterial({ map: a.map, normalMap: a.normalMap ?? (a.map ? reliefFrom(a.map) : null), roughnessMap: a.roughnessMap, metalnessMap: a.metalnessMap, metalness: a.metalnessMap ? 1 : 0 }) : createMaterial(preset);
      m.userData.guessed = !!(own && a && !a.normalMap);
      m.userData.own = !!own;
      if (m.positionNode) m.positionNode = null;
      joinCoat(m, mark);
      bodyMaterial = m; bodyKey = key;
    }
    const m = bodyMaterial!;
    setCoat(m.userData.coat as Coat, read);
    if (m.userData.own) { m.roughness = read.n('surface.roughness'); m.specularIntensity = read.n('surface.shine'); }
    if (m.userData.guessed) m.normalScale.setScalar(read.n('surface.bump'));
    const gloss = read.n('surface.gloss');
    m.clearcoat = Math.max(m.userData.ownCoat ?? (m.userData.ownCoat = m.clearcoat), gloss);
    if (gloss > 0) m.clearcoatRoughness = m.userData.own ? 0.22 : 0.08;
    return m;
  };

  // The fur, for a recipe that names one: made once for a fur material, put on again each time the body is grown.
  let fur: FurCoat | null = null, furKey = '';
  const wearFur = () => {
    const id = read.s('surface.fur'), found = id === 'none' || !options.fur ? null : (options.preset(id.replace(/^animal\//, '')) ?? options.preset(id));
    const look = (found as { structure?: FurLook & { type?: string } } | null | undefined)?.structure, mesh = meshes.get('body');
    if (!look || look.type !== 'fur' || !mesh || !skeleton) { fur?.dispose(); fur = null; furKey = ''; return; }
    const settings: FurSettings = { length: read.n('surface.furLength'), density: read.n('surface.furDensity'), lay: read.n('surface.furLay'), bare: read.s('surface.furBare'), bareNear: read.n('surface.furBareNear'), roughness: Math.max(0.6, read.n('surface.roughness')), contrast: read.n('surface.furContrast') };
    if (id !== furKey) { fur?.dispose(); fur = options.fur!(look, options.model?.map ?? null, settings); furKey = id; } else fur!.set(settings);
    fur!.wear(mesh, skeleton);
  };

  const build = () => {
    geometry = grow(recipe, { detail, source: options.model?.source });
    // the skeleton, every joint at rest with no rotation
    const at = action?.time ?? 0;
    if (root) object.remove(root);
    helper?.removeFromParent(); helper?.dispose(); helper = null;
    skeleton?.dispose();
    const made = geometry.joints.map((j) => { const b = new Bone(); b.name = j.name; return b; });
    geometry.joints.forEach((j, i) => {
      const p = j.parent < 0 ? [0, 0, 0] : geometry.joints[j.parent].at;
      made[i].position.set(j.at[0] - p[0], j.at[1] - p[1], j.at[2] - p[2]);
      made[i].userData.home = made[i].position.clone();
      if (j.parent >= 0) made[j.parent].add(made[i]);
    });
    root = made[0];
    object.add(root);
    object.scale.setScalar(geometry.unit);
    // the parts
    for (const [name, mesh] of meshes) if (!geometry.parts[name]) { object.remove(mesh); mesh.geometry.dispose(); meshes.delete(name); }
    // (a skeleton with a different number of bones needs a new mesh object: the renderer sizes a mesh's bone buffer
    // once, when it first draws it. The geometry and the material are kept.)
    if (boneCount && boneCount !== made.length) for (const [name, mesh] of meshes) {
      const fresh = new SkinnedMesh(mesh.geometry);
      fresh.name = name; fresh.frustumCulled = false; fresh.castShadow = true; fresh.receiveShadow = true;
      object.remove(mesh); object.add(fresh); meshes.set(name, fresh);
    }
    boneCount = made.length;
    for (const [name, data] of Object.entries(geometry.parts)) {
      let mesh = meshes.get(name);
      if (!mesh) {
        mesh = new SkinnedMesh(new BufferGeometry());
        mesh.name = name; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
        meshes.set(name, mesh); object.add(mesh);
      }
      fill(mesh.geometry, data);
      mesh.material = body();
    }
    // (bound where the beast stands now: the bones' rest and the meshes' own place are read at the same moment)
    object.updateMatrixWorld(true);
    skeleton = new Skeleton(made);
    for (const mesh of meshes.values()) mesh.bind(skeleton, mesh.matrixWorld);
    wearFur();
    // the clips
    mixer?.stopAllAction();
    mixer = new AnimationMixer(object);
    // (a joint a clip moves is keyed where it is: its rest place among its parent's, and how far the clip takes it)
    clips = geometry.clips.map((c) => new AnimationClip(c.name, c.duration, c.tracks.flatMap((t) => {
      const name = geometry.joints[t.joint].name, turned = new QuaternionKeyframeTrack(`${name}.quaternion`, t.times, t.rotations);
      const sized = t.sizes ? [new VectorKeyframeTrack(`${name}.scale`, t.times, Float32Array.from({ length: t.sizes.length * 3 }, (_, k) => t.sizes![Math.floor(k / 3)]))] : [];
      if (!t.positions) return [turned, ...sized];
      const home = made[t.joint].position, placed = new Float32Array(t.positions.length);
      for (let k = 0; k < placed.length; k += 3) { placed[k] = home.x + t.positions[k]; placed[k + 1] = home.y + t.positions[k + 1]; placed[k + 2] = home.z + t.positions[k + 2]; }
      return [turned, new VectorKeyframeTrack(`${name}.position`, t.times, placed), ...sized];
    })));
    action = null; idleAction = null;
    if (playing) start(playing, at);
  };
  const start = (name: string, at = 0) => {
    const clip = clips.find((c) => c.name === name);
    if (!clip || !mixer) { playing = null; return; }
    action = mixer.clipAction(clip);
    action.setLoop(LoopRepeat, Infinity).play();
    action.time = at % clip.duration;
    playing = name;
  };
  build();

  return {
    object,
    get recipe() { return recipe; },
    get geometry() { return geometry; },
    get clips() { return clips.map((c) => c.name); },
    get playing() { return playing; },
    get missing() { return missing; },
    get grounded() { return read.s('rig.type') === 'limbs' || get(recipe, 'model.ground') === true; },
    play(name, speed = 1) {
      rate = speed;
      if (name === playing) return;
      mixer?.stopAllAction(); action = null; playing = null;
      for (const b of skeleton?.bones ?? []) { b.quaternion.identity(); b.scale.setScalar(1); if (b.userData.home) b.position.copy(b.userData.home); }
      if (name) start(name);
    },
    swim(next) { drive = next; if (!next) { idleAction?.stop(); idleAction = null; action?.setEffectiveWeight(1); } },
    setDetail(d) { if (d !== detail) { detail = d; build(); } },
    update(dt) {
      let k = rate;
      if (drive && mixer) {
        // (the swim and the idle run together, mixed by the pace; a faster fish also beats faster)
        const swim = clips.find((c) => c.name === 'swim'), idle = clips.find((c) => c.name === 'idle'), pace = Math.min(1, Math.max(0, drive.pace));
        if (swim && idle) {
          if (playing !== 'swim') { mixer.stopAllAction(); action = null; start('swim'); idleAction = null; }
          if (!idleAction) { idleAction = mixer.clipAction(idle); idleAction.setLoop(LoopRepeat, Infinity).play(); }
          action?.setEffectiveWeight(pace); idleAction.setEffectiveWeight(1 - pace);
          k = rate * (0.55 + 0.6 * pace);
        }
      }
      mixer?.update(dt * k);
      fur?.update(dt);
      // (the shaders' clock is in seconds: they have the beat rate themselves)
      clock += dt;
      if (bodyMaterial) (bodyMaterial.userData.coat as Coat).u.time.value = clock;
      if (drive && drive.turn && skeleton) {
        // the turn: every spine joint bends a little more toward the side it is turning to
        const spine = skeleton.bones.filter((b) => b.name.startsWith('spine_') || b.name === 'tail'), each = (-drive.turn * 1.1) / Math.max(1, spine.length), half = each / 2;
        for (const b of spine) b.quaternion.multiply(TURN.set(0, Math.sin(half), 0, Math.cos(half)));
      }
    },
    prepare(renderer) { for (const mesh of meshes.values()) (mesh.material as Material).userData.depth?.prepare?.(mesh, renderer); },
    set(next) {
      if (next.kind !== recipe.kind) throw new Error(`This beast is a ${recipe.kind}; make a new one for a ${next.kind}`);
      recipe = next; object.name = next.id;
      build();
    },
    bones() {
      if (!helper) { helper = new SkeletonHelper(root!); helper.frustumCulled = false; helper.renderOrder = 10; const lm = helper.material as Material; lm.depthTest = false; lm.transparent = true; }
      return helper;
    },
    dispose() {
      mixer?.stopAllAction(); helper?.removeFromParent(); helper?.dispose(); skeleton?.dispose();
      for (const mesh of meshes.values()) mesh.geometry.dispose();
      bodyMaterial?.dispose(); fur?.dispose();
      object.removeFromParent();
    },
  };
}
