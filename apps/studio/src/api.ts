// window.beastiary: the studio as a script sees it. An agent driving a browser uses this instead of the mouse; every
// call goes the same way a slider does, so the panel, the stage, the label, the address and the undo history follow.
import type { Field, Recipe, Value } from '@beastiary/core';

export interface StudioApi {
  /** Every beast: id, name, kind, and the shelf it is kept on (Fish, Birds ...; set it with set('group', name)). */
  list(): { id: string; name: string; kind: string; group: string; edited: boolean }[];
  /** Chooses a beast by id; resolves when it has been drawn. */
  select(id: string): Promise<void>;
  /** The recipe on the stage now, with the edits made so far. */
  recipe(): Recipe;
  /** The recipe as it is saved on disk. */
  saved(): Recipe;
  /** Every field of the chosen beast's kind: path, label, group, type, range, default, help. */
  fields(): Field[];
  get(path: string): Value;
  /** Sets one value; gives back what was taken after clamping to the field's range. */
  set(path: string, value: Value): Value;
  /** Sets several values as one undo step. */
  patch(values: Record<string, Value>): Record<string, Value>;
  /** One path back to its default, or with no path the whole recipe back to the saved one. */
  reset(path?: string): void;
  undo(): void; redo(): void;
  /** The paths that differ from the kind's defaults. */
  changed(): Record<string, Value>;
  /** Makes a new beast by copying another's recipe and model (`from`) and chooses it. Not saved until save(). */
  create(kind: string, id: string, options?: { name?: string; from?: string; group?: string }): Promise<void>;
  /** 'shape' or 'rig' (bones drawn over the beast). */
  setView(view: 'shape' | 'rig'): void;
  setLight(light: string): void;
  /** How finely the beast is drawn: 1, 0.5 or 0.25. */
  setDetail(detail: number): void;
  /** Many of the chosen swimmer round it, in one draw call: 'wheel' (or true) mills about one spot, 'school' swims
   * packed together along a long road; false takes them away. `count` is how many (kept from last time if left out). */
  setShoal(on: boolean | 'wheel' | 'school', count?: number): void;
  /** Drives a swimmer by hand: pace 0 (idle) to 1 (full swim), turn -1 to 1. Null hands back to the clip. */
  swim(drive: { pace: number; turn: number } | null): void;
  /** The clips the beast can play, and playing one (null holds still). */
  clips(): string[];
  play(clip: string | null): void;
  /** Ids of the Natural Textures presets a body can wear. */
  materials(): string[];
  /** The beast as the bytes of a GLB: mesh, skeleton, skin, clips and textures, at the detail shown. */
  exportGLB(): Promise<Uint8Array>;
  /** The stage as a PNG data URL. */
  screenshot(): string;
  /** Triangles, vertices, joints, and the size in metres. */
  stats(): Record<string, number>;
  /** Writes the recipe to beasts/<kind>/<id>/recipe.json (the dev server only). */
  save(): Promise<{ ok: boolean; file?: string; error?: string }>;
  on(event: 'change', fn: (e: { id: string; recipe: Recipe; edited: boolean }) => void): () => void;
}
declare global { interface Window { beastiary: StudioApi; __ready: boolean; __backend: string } }
