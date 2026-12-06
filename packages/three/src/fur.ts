/// <reference path="./nt.d.ts" />
// A coat of fur on a moving beast. The fur is Natural Textures' own (its shell fur: the body drawn again and again,
// each copy pushed out along the normal and keeping only the pixels that fall inside a hair at that height; Lengyel,
// Praun, Finkelstein and Hoppe, "Real-Time Fur over Arbitrary Surfaces", I3D 2001), with its hairs, their taper,
// clumps, guard hairs and banding, and its hair lighting (Kajiya and Kay 1989; Marschner et al. 2003), all computed by
// that project's shading functions, which are called here as they stand. What this file adds is the joining to a beast:
//  the skeleton  the shells are a skinned mesh on the beast's own bones, and each shell is pushed out after the bones
//                have moved the body, so the coat goes where the animal goes;
//  the colour    a Natural Textures fur has its own colours; here each hair takes the colour of the model's painted
//                texture where it grows, and the fur material only says how much darker the roots are than the tips,
//                how pale the guard hairs and the band below the tip, so a spotted deer keeps its spots;
//  the lay       the hairs are swept back toward the tail and down, as an animal's coat lies, not combed by hand;
//  where it grows  the rig says how much coat each point carries (the `coat` attribute's fourth number: none on hoof
//                or antler, short on the face and lower legs), and a colour of the texture can be named bare (a horn).
// The cost is the body drawn once for each shell, so the number of shells is the thing to turn down for the distance.
import { InstancedBufferGeometry, SkinnedMesh, Vector3, Vector4, Color, type Material, type Skeleton, type Texture } from 'three';
import { MeshStandardNodeMaterial, PhysicalLightingModel } from 'three/webgpu';
import { attribute, diffuseColor, diffuseContribution, Discard, dot, float, instanceIndex, length, mix, normalLocal, normalView, normalize, positionLocal, positionViewDirection, roughness, smoothstep, texture, transformNormalToView, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { furShell, furStrand, furLight } from '@natural-textures/core/tsl/fur';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** A Natural Textures fur structure, as far as it is read here (its fur.ts has the whole of it). */
export interface FurLook {
  length?: number; density?: number; thickness?: number; curl?: number; clumping?: number; stiffness?: number;
  rootColor?: string; tipColor?: string; guard?: number; guardColor?: string; bands?: number; bandColor?: string;
}
export interface FurSettings {
  /** The hairs' length and number against the material's own, and how flat they lie (0 to 1). */
  length: number; density: number; lay: number;
  /** A colour of the texture that is not fur, and how near it a place must be to be bare (0: off). */
  bare: string; bareNear: number;
  /** How matt the coat is. */
  roughness: number;
  /** How much of the material's own light and dark along a hair (dark roots, pale tips, the band) is kept: 1 all of
   * it, 0 none, each hair then one colour from root to tip, as a feather's barbs are. */
  contrast: number;
}
export interface FurCoat {
  readonly object: SkinnedMesh;
  /** Puts the coat on a body: the shells are drawn from that mesh's own points, on its skeleton. Call it again when
   * the body has been grown again. */
  wear(body: SkinnedMesh, skeleton: Skeleton): void;
  set(settings: FurSettings): void;
  update(dt: number): void;
  dispose(): void;
}
export type FurMaker = (look: FurLook, map: Texture | null, settings: FurSettings, layers?: number) => FurCoat;

const light = (hex: string | undefined, or: number) => { if (!hex) return or; const c = new Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; };
// A Natural Textures fur is sized for its studio's specimen, a ball of radius 1 whose UVs run about twice round a unit;
// a beast is two units long with a body about a third of that through, and its UVs are one sheet for the whole
// animal. These carry the material's hair length and hairs-per-UV-unit across.
const LENGTH = 0.24, DENSITY = 9;

export const createFurCoat: FurMaker = (look, map, first, layers = 20) => {
  const mid = Math.max((light(look.rootColor, 0.3) + light(look.tipColor, 0.3)) / 2, 0.02), ratio = (hex: string | undefined) => Math.min(1.9, Math.max(0.35, light(hex, mid) / mid));
  const A: N = uniform(new Vector4(0, 0, look.thickness ?? 0.7, look.curl ?? 0)), B: N = uniform(new Vector4(look.clumping ?? 0.2, look.stiffness ?? 0.5, 0, 1)), C: N = uniform(new Vector4(0, 1, look.guard ?? 0.1, 0));
  const own = [ratio(look.rootColor), ratio(look.tipColor), ratio(look.guardColor ?? look.tipColor), ratio(look.bandColor)], tones: N = uniform(new Vector4(...(own as [number, number, number, number])));
  const bands: N = uniform(look.bands ?? 0), lay: N = uniform(0.5), bare: N = uniform(new Color('#000000')), bareNear: N = uniform(0), down: N = uniform(new Vector3(0, -1, 0));

  const amount: N = (attribute('coat', 'vec4') as N).w, h: N = float(1).sub(float(instanceIndex).div(float(Math.max(layers - 1, 1)))).toVar('furH');
  // (the lay: back toward the tail and a little down, flattened onto the surface)
  const n: N = normalLocal, back: N = (normalize as N)(vec3(0, -0.3, -1)), along: N = back.sub(n.mul((dot as N)(back, n))), flat: N = along.div((length as N)(along).max(0.05));
  const grown: N = (vec4 as N)(A.x.mul(amount), A.y, A.z, A.w);
  const shell: N = furShell(positionLocal, n, vec4(flat, 1), vec2(lay, 0), down, h, grown, B, C).toVar('furBent');
  const vH: N = varying(h, 'vFurH'), vT: N = varying(normalize(transformNormalToView(shell.get('t'))), 'vFurT'), vAmount: N = varying(amount, 'vFurAmount');

  const material = new MeshStandardNodeMaterial({ roughness: first.roughness, metalness: 0 });
  material.positionNode = shell.get('p');
  const paint: N = map ? (texture(map, uv()) as N).rgb : vec3(0.5);
  const strand: N = furStrand(normalView, positionViewDirection, uv(), vH, vT, A, B, C, paint.mul(tones.x), paint.mul(tones.y), paint.mul(tones.z), paint, vec4(paint.mul(tones.w), bands)).toVar('furS');
  const hair: N = strand.get('c'), margin: N = strand.get('cut'), hairWay: N = strand.get('t');
  const before = material.setupDiffuseColor;
  (material as N).setupDiffuseColor = function (this: N, builder: N) {
    before.call(this, builder);
    // (between hairs, past a hair's tip, where no coat grows and on what is named bare, a shell shows nothing; the
    // body itself is drawn under them all)
    // (the bare colour is matched against the texture seen coarsely, so that the streaks and specks in a horn do not
    // each count as coat)
    const coarse: N = map ? (texture(map, uv()) as N).level(float(4)).rgb : paint;
    // (and on the head, where the rig has the coat short, a colour need not be as near it: a horn is streaked with
    // the coat's own browns, and each streak grew a tuft)
    const isBare: N = bareNear.greaterThan(0).and(length(coarse.sub(bare)).lessThan(bareNear.mul((mix as N)(1.7, 1.0, (smoothstep as N)(0.3, 0.6, vAmount)))));
    // (the innermost shell is the dark skin at the hairs' roots: where there is no coat it must not be drawn either,
    // or the bare place would be dark)
    Discard(vAmount.lessThan(0.04).or(isBare).or(vH.greaterThan(0.0).and(margin.y.lessThanEqual(0.0).or(margin.x.lessThan(0.0)))));
    // (and a short coat is nearer the painted colour, so that it comes in out of the bare skin without an edge)
    const full: N = (smoothstep as N)(0.04, 0.5, vAmount);
    diffuseColor.assign(vec4((mix as N)(paint, hair.rgb.mul(hair.a), full), diffuseColor.a));
  };
  class FurLighting extends PhysicalLightingModel {
    direct({ lightDirection, lightColor, reflectedLight }: N) {
      const L: N = furLight(lightDirection, normalView, positionViewDirection, diffuseContribution, roughness, hairWay, hair.a, vH);
      reflectedLight.directDiffuse.addAssign(lightColor.mul(L.get('diffuse')));
      reflectedLight.directSpecular.addAssign(lightColor.mul(L.get('specular')));
    }
  }
  (material as N).setupLightingModel = () => new FurLighting();

  const geometry = new InstancedBufferGeometry();
  geometry.instanceCount = layers;
  const object = new SkinnedMesh(geometry, material as unknown as Material);
  object.name = 'fur'; object.frustumCulled = false; object.castShadow = false; object.receiveShadow = false;
  const set = (s: FurSettings) => {
    A.value.x = (look.length ?? 0.2) * LENGTH * s.length; A.value.y = (look.density ?? 60) * DENSITY * s.density;
    tones.value.set(...(own.map((v) => 1 + (v - 1) * s.contrast) as [number, number, number, number]));
    lay.value = s.lay; bare.value.set(s.bare); bareNear.value = s.bareNear; material.roughness = s.roughness;
  };
  set(first);
  return {
    object, set,
    wear(body, skeleton) {
      const g = body.geometry;
      for (const name of ['position', 'normal', 'uv', 'coat', 'skinIndex', 'skinWeight']) geometry.setAttribute(name, g.getAttribute(name));
      geometry.setIndex(g.index);
      body.parent?.add(object);
      object.position.copy(body.position); object.quaternion.copy(body.quaternion); object.scale.copy(body.scale); object.updateMatrixWorld(true);
      object.bind(skeleton, object.matrixWorld);
    },
    update(dt) { C.value.w += dt; },
    dispose() { object.removeFromParent(); geometry.dispose(); material.dispose(); },
  };
};
