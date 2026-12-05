// The seeded generator every beast is grown from, so the same recipe and seed give the same animal byte for byte.
// The generator is sfc32 (Chris Doty-Humphrey, "Small Fast Counting", PractRand, 2010, public domain), seeded through
// an FNV-1a hash (Fowler, Noll, Vo, 1991, public domain) of the seed and a label. Never Math.random(), never the clock.

export interface Random {
  /** The next float in [0, 1). */
  float(): number;
  range(lo: number, hi: number): number;
  /** An integer in [lo, hi], both ends included. */
  int(lo: number, hi: number): number;
  chance(p: number): boolean;
  pick<T>(list: readonly T[]): T;
  /** A new stream that depends only on the seed and the labels on the way to it, not on what was drawn before. */
  fork(label: string): Random;
}

function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function createRandom(seed: number, path = ''): Random {
  let a = fnv(`a${seed}/${path}`), b = fnv(`b${path}/${seed}`), c = fnv(`c${seed}`) ^ fnv(path), d = 1;
  const next = () => {
    a |= 0; b |= 0; c |= 0; d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next(); // (the first draws of sfc32 are weak)
  const float = () => next();
  return {
    float,
    range: (lo, hi) => lo + (hi - lo) * float(),
    int: (lo, hi) => lo + Math.floor(float() * (hi - lo + 1)),
    chance: (p) => float() < p,
    pick: (list) => list[Math.floor(float() * list.length)],
    fork: (label) => createRandom(seed, `${path}/${label}`),
  };
}
