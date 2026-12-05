// Growing: a recipe in, a beast out. The same recipe and seed always give the same arrays.
import type { BeastGeometry } from './geometry';
import { createRandom } from './random';
import { growerOf, kinds, reader, validate, type ModelSource, type Recipe } from './recipe';

export interface GrowOptions {
  /** How finely the beast is drawn: 1 is the full model, 0.5 about a quarter of the triangles. */
  detail?: number;
  /** The mesh a `model` beast is made from, read from its file by whoever calls (core reads no files). */
  source?: ModelSource;
}
/** Grows a beast from its recipe. Throws, in plain English, when the recipe is not sound. */
export function grow(recipe: Recipe, options: GrowOptions = {}): BeastGeometry {
  const errors = validate(recipe);
  if (errors.length) throw new Error(`Recipe "${recipe?.id ?? '?'}": ${errors.join('; ')}`);
  const grower = growerOf(recipe.kind);
  if (!grower) throw new Error(`Unknown kind "${recipe.kind}". Kinds: ${kinds().join(', ')}`);
  const detail = Math.min(2, Math.max(0.2, options.detail ?? 1));
  return grower(reader(recipe), createRandom(recipe.seed).fork(recipe.kind), detail, options.source);
}
