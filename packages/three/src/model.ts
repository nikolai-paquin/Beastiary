// Reading a model file for a `model` beast: the GLB's meshes joined into one set of plain arrays for core to rig, and
// its painted textures kept for the material. The file is fetched from the address the page gives; nothing else is.
import { BufferAttribute, CanvasTexture, Matrix3, Matrix4, Vector3, type BufferGeometry, type Mesh, type MeshStandardMaterial, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ModelSource } from '@beastiary/core';

/** The most texels across that a model's picture is kept at. */
const MOST = 4096;

export interface ModelAsset {
  source: ModelSource;
  /** The model's own painted surface, where the file has one. */
  map: Texture | null; normalMap: Texture | null; roughnessMap: Texture | null; metalnessMap: Texture | null;
  /** How many meshes the file held. They are joined; where they brought pictures of their own, those are packed into
   * one (`packed` is then its canvas, for an export to carry). */
  meshes: number;
  packed: HTMLCanvasElement | null;
}

/** Loads a GLB and joins everything in it into one mesh, each piece moved to where the file stands it. */
/** The limbs.json a model may come with (scripts/limbs.mjs): segments, and a base64 byte per triangle. */
export interface LimbsFile { version: number; segments: { name: string; parent: number; limb: string; role: string }[]; triangles: string }

export interface LoadOptions {
  /** The most texels across that the model's pictures are kept at (default 4096). A game drawing many kinds of beast
   * at once wants less: at 1024 a picture takes a sixteenth of the graphics card's memory. */
  most?: number;
}

export async function loadModel(url: string, limbs?: LimbsFile, options: LoadOptions = {}): Promise<ModelAsset> {
  const most = Math.min(MOST, Math.max(64, options.most ?? MOST));
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const found: Mesh[] = [];
  gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) found.push(o as Mesh); });
  if (!found.length) throw new Error('The model file holds no mesh');
  let vertices = 0, corners = 0;
  for (const m of found) { const g = m.geometry as BufferGeometry; if (!g.attributes.normal) g.computeVertexNormals(); vertices += g.attributes.position.count; corners += g.index ? g.index.count : g.attributes.position.count; }
  const positions = new Float32Array(vertices * 3), normals = new Float32Array(vertices * 3), uvs = new Float32Array(vertices * 2), indices = new Uint32Array(corners);
  const v = new Vector3(), nm = new Matrix3();
  let at = 0, ia = 0;
  for (const m of found) {
    const g = m.geometry as BufferGeometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv as BufferAttribute | undefined, world: Matrix4 = m.matrixWorld;
    nm.getNormalMatrix(world);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(world); positions.set([v.x, v.y, v.z], (at + i) * 3);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); normals.set([v.x, v.y, v.z], (at + i) * 3);
      if (uv) uvs.set([uv.getX(i), uv.getY(i)], (at + i) * 2);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) indices[ia++] = at + g.index.getX(i);
    else for (let i = 0; i < p.count; i++) indices[ia++] = at + i;
    at += p.count;
  }
  const first = (Array.isArray(found[0].material) ? found[0].material[0] : found[0].material) as MeshStandardMaterial;
  // A model cut into pieces (Tripo's part segmentation) comes with a small picture for every piece. They are packed
  // into one, a tile each with a margin of its own edge colours round it so that the tiles do not bleed into each
  // other when the picture is read small, and each piece's UVs are moved into its tile: one material, one draw call.
  const materialOf = (m: Mesh) => (Array.isArray(m.material) ? m.material[0] : m.material) as MeshStandardMaterial;
  const pictures = [...new Set(found.map((m) => materialOf(m).map).filter((t): t is Texture => !!t))];
  let packed: HTMLCanvasElement | null = null;
  if (pictures.length > 1 && typeof document !== 'undefined') {
    const cols = Math.ceil(Math.sqrt(found.length)), rows = Math.ceil(found.length / cols), tile = Math.floor(most / Math.max(cols, rows)), margin = Math.max(2, Math.round(tile * 0.03));
    packed = document.createElement('canvas'); packed.width = cols * tile; packed.height = rows * tile;
    const ctx = packed.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    let start = 0;
    found.forEach((m, i) => {
      const mat = materialOf(m), x = (i % cols) * tile, y = Math.floor(i / cols) * tile, inner = tile - 2 * margin, count = (m.geometry as BufferGeometry).attributes.position.count;
      if (mat.map?.image) { ctx.drawImage(mat.map.image as CanvasImageSource, x, y, tile, tile); ctx.drawImage(mat.map.image as CanvasImageSource, x + margin, y + margin, inner, inner); }
      else { ctx.fillStyle = `#${mat.color.getHexString()}`; ctx.fillRect(x, y, tile, tile); }
      for (let v = start; v < start + count; v++) {
        uvs[v * 2] = (x + margin + Math.min(1, Math.max(0, uvs[v * 2])) * inner) / packed!.width;
        uvs[v * 2 + 1] = (y + margin + Math.min(1, Math.max(0, uvs[v * 2 + 1])) * inner) / packed!.height;
      }
      start += count;
    });
    const sheet = new CanvasTexture(packed);
    sheet.colorSpace = pictures[0].colorSpace; sheet.flipY = false;
    for (const t of pictures) t.dispose();
    first.map = sheet;
  }
  // The pictures: read sharply at a slant, and never larger than 4096 across. (A generated model's 8192 picture holds
  // no more than a 4096 one does: it was made small and enlarged. At 8192 it takes a third of a gigabyte on the card.)
  const tidy = (t: Texture | null): Texture | null => {
    if (!t) return null;
    const image = t.image as { width?: number; height?: number } | undefined;
    let out = t;
    if (image?.width && image.height && Math.max(image.width, image.height) > most && typeof document !== 'undefined') {
      const k = most / Math.max(image.width, image.height), canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * k); canvas.height = Math.round(image.height * k);
      const ctx = canvas.getContext('2d');
      if (ctx) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image as CanvasImageSource, 0, 0, canvas.width, canvas.height); out = new CanvasTexture(canvas); out.colorSpace = t.colorSpace; out.flipY = t.flipY; out.wrapS = t.wrapS; out.wrapT = t.wrapT; t.dispose(); }
    }
    out.anisotropy = 16;
    return out;
  };
  if (first.map) first.map = tidy(first.map); if (first.normalMap) first.normalMap = tidy(first.normalMap);
  const shared = first.metalnessMap === first.roughnessMap;
  if (first.roughnessMap) first.roughnessMap = tidy(first.roughnessMap);
  first.metalnessMap = shared ? first.roughnessMap : tidy(first.metalnessMap);
  const source: ModelSource = { positions, normals, uvs, indices };
  if (limbs) {
    const raw = atob(limbs.triangles), triangles = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) triangles[i] = raw.charCodeAt(i);
    if (triangles.length !== indices.length / 3) throw new Error(`limbs.json labels ${triangles.length} triangles but the model has ${indices.length / 3}: run scripts/limbs.mjs again`);
    source.limbs = { segments: limbs.segments, triangles };
  }
  return { source, map: first.map ?? null, normalMap: first.normalMap ?? null, roughnessMap: first.roughnessMap ?? null, metalnessMap: first.metalnessMap ?? null, meshes: found.length, packed };
}
