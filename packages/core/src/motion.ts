// Clips: a beast's motion as keys on its joints. A clip is sampled from a function of the joint and the phase of the
// cycle, so a grower writes its gait as arithmetic and gets plain tracks any engine can play.
import type { Clip, Track, V3 } from './geometry';
import type { Quat } from './kit';

/** A clip of `keys` evenly spaced keys. `pose` gives a joint's rotation at a phase 0..1 of the clip, or null for a
 * joint the clip leaves alone. `move`, where given, says how far a joint is from its rest place (null for one that
 * stays), and `size` how big one is against its rest size (null for one that keeps it). A looping clip's last key repeats its first; one played `once` ends on its own last pose. */
export function sampled(name: string, duration: number, keys: number, joints: number, pose: (joint: number, phase: number) => Quat | null, move?: (joint: number, phase: number) => V3 | null, once = false, size?: (joint: number, phase: number) => number | null): Clip {
  const tracks: Track[] = [];
  const phase = (k: number) => (once ? k / keys : (k % keys) / keys);
  for (let j = 0; j < joints; j++) {
    if (!pose(j, 0)) continue;
    const times = new Float32Array(keys + 1), rotations = new Float32Array((keys + 1) * 4), moved = move?.(j, 0) ? new Float32Array((keys + 1) * 3) : undefined, sized = size?.(j, 0) != null ? new Float32Array(keys + 1) : undefined;
    for (let k = 0; k <= keys; k++) {
      times[k] = (duration * k) / keys;
      rotations.set(pose(j, phase(k))!, k * 4);
      if (moved) moved.set(move!(j, phase(k))!, k * 3);
      if (sized) sized[k] = size!(j, phase(k))!;
    }
    tracks.push({ joint: j, times, rotations, ...(moved ? { positions: moved } : {}), ...(sized ? { sizes: sized } : {}) });
  }
  return { name, duration, tracks, ...(once ? { once: true } : {}) };
}
