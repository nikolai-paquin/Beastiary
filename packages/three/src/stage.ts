// The museum stage: one beast, lit, on three.js's WebGPU renderer. It turns with a drag, comes closer with the wheel,
// and can be shown in clear air or under water. Returns null where there is no WebGPU; makes no network calls; caps
// the pixel ratio at 2; stops drawing while it is off screen; and holds still for visitors who ask for reduced motion.
import { ACESFilmicToneMapping, CircleGeometry, Color, DirectionalLight, Fog, Group, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, Scene, Vector3, type Object3D } from 'three';
import { MeshStandardNodeMaterial, PMREMGenerator, WebGPURenderer } from 'three/webgpu';
import { float, positionWorld, vec4, uniform } from 'three/tsl';
import { Color as Colour } from 'three';
import { caustics, water } from './pattern';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Beast } from './beast';

export type Lighting = 'studio' | 'water' | 'dusk';
export const LIGHTINGS: readonly Lighting[] = ['studio', 'water', 'dusk'];
export interface StageOptions {
  lighting?: Lighting;
  /** Draw one still frame at this time in the clip and stop: for screenshots that must not move. */
  still?: number;
}
export interface Stage {
  setBeast(beast: Beast | null, keepView?: boolean): void;
  setLighting(l: Lighting): void;
  /** Stands something else beside the beast, in the beast's own metres (a shoal of its kind), or takes it away. */
  setCompany(object: Object3D | null): void;
  /** Shows the bones as lines over the beast. */
  showBones(on: boolean): void;
  /** Stops and starts the motion (the stage still turns to the pointer). */
  setPaused(on: boolean): void;
  /** Called every frame before it is drawn. */
  onFrame(fn: (dt: number, t: number) => void): void;
  /** Draws a frame now, whether or not the stage is on screen. */
  render(): void;
  /** Draws a frame now and gives it back as a PNG data URL. */
  screenshot(): string;
  /** Frames drawn so far. */
  readonly drawn: number;
  readonly renderer: WebGPURenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  dispose(): void;
}

const LOOKS: Record<Lighting, { bg: number; fog: [number, number]; key: [number, number]; sky: [number, number, number]; env: number; floor: number }> = {
  studio: { bg: 0x101114, fog: [9, 26], key: [0xfff4e6, 2.6], sky: [0xdfe6ff, 0x24201c, 0.7], env: 0.75, floor: 0x1a1b1e },
  water: { bg: 0x0a3340, fog: [4.5, 15], key: [0xbfe8ff, 2.2], sky: [0x6fc4d8, 0x0c2a30, 1.1], env: 0.5, floor: 0x1d3a3c },
  dusk: { bg: 0x08080a, fog: [9, 24], key: [0xffb27a, 2.0], sky: [0x3a4a78, 0x100c0a, 0.45], env: 0.3, floor: 0x121214 },
};

export async function createStage(container: HTMLElement, options: StageOptions = {}): Promise<Stage | null> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) return null;
  let renderer: WebGPURenderer;
  try {
    renderer = new WebGPURenderer({ antialias: true });
    await renderer.init();
  } catch { return null; }
  // (three falls back to WebGL 2 without saying so; the Natural Textures materials need the real thing)
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) { renderer.dispose(); return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  container.append(renderer.domElement);
  renderer.domElement.style.cssText = 'position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none';

  const scene = new Scene(), camera = new PerspectiveCamera(26, 1, 0.05, 80);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const hemi = new HemisphereLight(), key = new DirectionalLight(), rim = new DirectionalLight(0xffffff, 1.2);
  key.position.set(2.4, 4.2, 3.2); rim.position.set(-3, 2, -3.5);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 0.5, far: 14 });
  // (the floor takes the water's rippling light too, when the stage is under water)
  const floorColour = uniform(new Colour(0x1a1b1e)), floorMaterial = new MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  floorMaterial.colorNode = vec4((floorColour as any).mul(float(1).add(caustics((positionWorld as any).xz.mul(1.3)).mul(water.amount).mul(2.2))) as any, 1);
  const floor = new Mesh(new CircleGeometry(30, 48), floorMaterial);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(hemi, key, rim, floor);
  scene.fog = new Fog(0, 1, 2);
  const setLighting = (l: Lighting) => {
    const k = LOOKS[l];
    scene.background = new Color(k.bg); (scene.fog as Fog).color.set(k.bg); (scene.fog as Fog).near = k.fog[0]; (scene.fog as Fog).far = k.fog[1];
    key.color.set(k.key[0]); key.intensity = k.key[1];
    hemi.color.set(k.sky[0]); hemi.groundColor.set(k.sky[1]); hemi.intensity = k.sky[2];
    scene.environmentIntensity = k.env;
    floorColour.value.set(k.floor);
    water.amount.value = l === 'water' ? 1 : 0;
  };
  setLighting(options.lighting ?? 'studio');

  // The beast stands in a holder scaled so it is about two units across whatever its true size: a shrimp and a
  // sturgeon are lit and framed alike, and the materials' relief is seen at the size it was tuned for.
  const holder = new Group();
  scene.add(holder);
  let beast: Beast | null = null, bones = false, paused = false, company: Object3D | null = null;
  const view = { yaw: -0.9, pitch: 0.16, dist: 6.2, target: new Vector3(0, 1, 0) };
  const place = () => {
    const d = view.dist, cp = Math.cos(view.pitch);
    camera.position.set(view.target.x + d * Math.sin(view.yaw) * cp, view.target.y + d * Math.sin(view.pitch), view.target.z + d * Math.cos(view.yaw) * cp);
    camera.lookAt(view.target);
  };
  const setBeast = (next: Beast | null, keepView = false) => {
    if (beast && beast !== next) { holder.remove(beast.object); if (bones) beast.bones().removeFromParent(); }
    beast = next;
    if (!beast) return;
    const { min, max } = beast.geometry.bounds, size = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
    const k = 2.4 / size;
    holder.scale.setScalar(k / beast.geometry.unit);
    // (a swimmer hangs over the floor; a walker stands on it)
    const walker = beast.grounded, lift = walker ? 0 : 0.7;
    holder.position.set(-((min[0] + max[0]) / 2) * k, -min[1] * k + lift, -((min[2] + max[2]) / 2) * k);
    holder.add(beast.object);
    if (bones) scene.add(beast.bones()); // (the helper reads the bones' places in the world, so it is not put in the holder)
    if (!keepView) { view.target.set(0, ((max[1] - min[1]) * k) / 2 + lift, 0); view.dist = 6.4; view.yaw = walker ? -0.5 : -1.15; view.pitch = walker ? 0.5 : 0.12; }
    place();
  };

  // Turning and coming closer.
  const el = renderer.domElement;
  let drag: { x: number; y: number } | null = null;
  el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.yaw -= (e.clientX - drag.x) * 0.007; view.pitch = Math.min(1.45, Math.max(-0.35, view.pitch + (e.clientY - drag.y) * 0.006));
    drag = { x: e.clientX, y: e.clientY }; place();
  });
  const drop = () => { drag = null; };
  el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop);
  el.addEventListener('wheel', (e) => { e.preventDefault(); view.dist = Math.min(16, Math.max(1.2, view.dist * Math.exp(e.deltaY * 0.0012))); place(); }, { passive: false });

  const resize = () => {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const watcher = new ResizeObserver(resize); watcher.observe(container); resize();
  let seen = true;
  const eye = new IntersectionObserver(([e]) => { seen = e.isIntersecting; }); eye.observe(container);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  const listeners: ((dt: number, t: number) => void)[] = [];
  let last = 0, clock = 0, drawn = 0, stilled = false;
  const draw = (dt: number) => {
    if (beast) {
      if (options.still !== undefined) { if (!stilled) { beast.update(options.still); stilled = true; } }
      else if (!paused && !calm.matches) beast.update(dt);
      beast.prepare(renderer);
    }
    water.time.value = clock;
    for (const fn of listeners) fn(dt, clock);
    renderer.render(scene, camera);
    drawn++;
  };
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0); last = now;
    if (!seen || document.hidden) return;
    clock += dt;
    draw(dt);
  });

  return {
    setBeast, setLighting,
    setCompany(object) { if (company) holder.remove(company); company = object; if (object) holder.add(object); },
    showBones(on) { bones = on; if (!beast) return; if (on) scene.add(beast.bones()); else beast.bones().removeFromParent(); },
    setPaused(on) { paused = on; },
    onFrame(fn) { listeners.push(fn); },
    render() { draw(0); },
    screenshot() { draw(0); return el.toDataURL('image/png'); },
    get drawn() { return drawn; },
    renderer, scene, camera,
    dispose() { renderer.setAnimationLoop(null); watcher.disconnect(); eye.disconnect(); pmrem.dispose(); renderer.dispose(); el.remove(); },
  };
}
