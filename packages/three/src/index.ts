// @beastiary/three: beasts for three.js's WebGPU renderer. three.js and @natural-textures/core are peers, never bundled.
export { createBeast, type Beast, type BeastOptions } from './beast';
export { createStage, LIGHTINGS, type Stage, type StageOptions, type Lighting } from './stage';
export { loadModel, type ModelAsset, type LoadOptions } from './model';
export { createShoal, type Shoal, type ShoalOptions } from './shoal';
export { water } from './pattern';
export { reliefFrom } from './relief';
// (the fur is its own door, `@beastiary/three/fur`: it reads one of Natural Textures' files that a page must be set up
// to find, so a page that draws no fur does not have to)
export type { FurCoat, FurLook, FurMaker, FurSettings } from './fur';
