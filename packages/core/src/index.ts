// @beastiary/core: animals grown from a small recipe. Pure TypeScript: no three.js, no DOM, nothing random but the seed.
import './model';

export { grow, type GrowOptions } from './grow';
export { RIG, type BeastGeometry, type MeshData, type Joint, type Clip, type Track } from './geometry';
export { createRandom, type Random } from './random';
export {
  fields, groups, kinds, aboutKind, fieldFor, get, set, reset, blank, changed, validate, coerce, registerKind, MARKS, GROUPS,
  type Field, type Recipe, type Value, type ModelSource,
} from './recipe';
