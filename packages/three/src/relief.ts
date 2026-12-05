// A normal map worked out from a painted texture, for a model that came with colour alone: the picture's light and
// dark are read as height (a scale's pale middle stands proud of the dark line round it) and the slope of that height
// is the normal. It is a guess, and it reads painted shadows as hollows; a model exported with its own normal map
// does not use it. The slope is the Sobel operator's (Sobel & Feldman, "A 3x3 isotropic gradient operator for image
// processing", 1968).
import { CanvasTexture, LinearSRGBColorSpace, RepeatWrapping, type Texture } from 'three';

const made = new WeakMap<Texture, Texture>();
/** The normal map for a colour texture, made once per texture. Null where there is no canvas to work on. */
export function reliefFrom(map: Texture, size = 1024): Texture | null {
  const before = made.get(map);
  if (before) return before;
  if (typeof document === 'undefined' || !map.image) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(map.image as CanvasImageSource, 0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size), d = img.data, h = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) h[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
    const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
    const nx = -gx * 2.5, ny = -gy * 2.5, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4;
    d[i] = (nx / l * 0.5 + 0.5) * 255; d[i + 1] = (ny / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const out = new CanvasTexture(canvas);
  out.colorSpace = LinearSRGBColorSpace; out.flipY = map.flipY; out.wrapS = out.wrapT = RepeatWrapping; out.anisotropy = 4;
  made.set(map, out);
  return out;
}
