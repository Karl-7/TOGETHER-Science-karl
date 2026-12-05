// The titration bench in plain three.js: a clamp stand, a 50 mL burette over a 100 mL conical flask on a white tile.
// The clamp stand and its clamp are Poly Haven's "Chemistry Set" (CC0, polyhaven.com/a/chemistry_set), taken out
// with scripts/polyhaven-parts.mjs; the burette and the flask are built here to their real sizes.
// A pipette runs the acid into the flask, a dropper lets the indicator fall, the burette fills; then drops fall from
// its tip, a pink cloud spreads where they land and spins away with a swirl. Plain materials and plain light, no glow.
// No simulation of the liquid: the chemistry and the mixing live in titrationModel.ts, this only draws them.
// Units: centimetres. `run(on)` pauses the loop; `calm` (reduced motion) holds the camera still; `inset` is the room
// the lesson's panels take off each side of the picture (px), and the bench is framed in what is left.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { framing, type Inset } from '../_shared/lesson';
import standUrl from './stand.glb?url';
import { BURETTE_ML, type Linear } from './titrationModel';
import { addBlueprintStage } from '../_shared/blueprint';

/** What the scene draws this frame. */
export interface SceneView {
  /** Where the liquid stands in the burette, on its scale (mL); null: the burette is empty. */
  meniscus: number | null;
  /** mL of liquid in the flask. */
  flaskMl: number;
  /** The pipette over the flask: share of its acid still in it; null: it is not there. */
  pipette: number | null;
  /** The indicator's dropper is over the flask. */
  dropper: boolean;
  /** Progress 0..1 of each indicator drop in the air. */
  dropperFalling: number[];
  /** Colour of the mixed flask and of the cloud, linear light. */
  flask: Linear;
  cloudColour: Linear;
  /** How strongly the cloud shows, 0..1. */
  cloud: number;
  /** Swirl 0..1. */
  swirl: number;
  /** Progress 0..1 of each drop in the air. */
  falling: number[];
  /** The tap is open (a drop is being let go). */
  tap: boolean;
}

// The flask's inside wall, (radius, height) from the bottom up: a 100 mL Erlenmeyer shape.
const INNER: [number, number][] = [
  [3.05, 0.15],
  [3.1, 0.45],
  [3.1, 0.8],
  [1.22, 7.0],
  [1.03, 7.6],
  [1.03, 10.3],
];
// The flask's outside wall; its flat bottom is a disc of radius OUTER[0].
const OUTER: [number, number][] = [
  [3.0, 0],
  [3.22, 0.3],
  [3.22, 0.8],
  [1.34, 7.0],
  [1.15, 7.6],
  [1.15, 10.2],
  [1.42, 10.45],
  [1.42, 10.6],
  [1.05, 10.6],
];
const innerR = (y: number) => {
  for (let i = 1; i < INNER.length; i++) {
    const [r1, y1] = INNER[i]!;
    const [r0, y0] = INNER[i - 1]!;
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return INNER[INNER.length - 1]![0];
};
// Volume (mL = cm^3) held up to each height, by integrating the inside wall: the liquid's level from its volume.
const DY = 0.005;
const LEVELS: number[] = [];
for (let y = INNER[0]![1], v = 0; y < INNER[INNER.length - 1]![1]; y += DY) {
  LEVELS.push(v);
  v += Math.PI * innerR(y + DY / 2) ** 2 * DY;
}
export function levelOf(ml: number): number {
  let lo = 0;
  let hi = LEVELS.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (LEVELS[mid]! <= ml) lo = mid;
    else hi = mid - 1;
  }
  return INNER[0]![1] + lo * DY;
}

// A 25 mL bulb pipette, (radius, distance from the tip) along its axis, and its inside a little narrower. It is held
// slanting into the flask's neck, its tip at PIPETTE_TIP, leaning PIPETTE_LEAN from upright, away from the burette.
const PIPETTE: [number, number][] = [
  [0.07, 0],
  [0.28, 3],
  [0.28, 9],
  [1.05, 10.5],
  [1.05, 15.5],
  [0.28, 17],
  [0.28, 30],
];
const PIPETTE_WALL = 0.06;
const PIPETTE_MARK = 24; // the graduation mark the pipette is filled to, from the tip
const PIPETTE_TIP = new THREE.Vector3(0.35, 8.6, 0.25);
const PIPETTE_LEAN = 0.42;
/** Radius of the pipette's inside at a distance along it. */
const pipetteR = (y: number) => {
  for (let i = 1; i < PIPETTE.length; i++) {
    const [r1, y1] = PIPETTE[i]!;
    const [r0, y0] = PIPETTE[i - 1]!;
    if (y <= y1) return Math.max(0.01, r0 + ((r1 - r0) * (y - y0)) / (y1 - y0) - PIPETTE_WALL);
  }
  return PIPETTE[PIPETTE.length - 1]![0] - PIPETTE_WALL;
};
// volume held from the tip up to each distance, to place the liquid's top from the share left in it
const PIPETTE_VOL: number[] = [0];
for (let y = 0; y < PIPETTE_MARK; y += DY) PIPETTE_VOL.push(PIPETTE_VOL[PIPETTE_VOL.length - 1]! + Math.PI * pipetteR(y + DY / 2) ** 2 * DY);
function pipetteLevel(share: number): number {
  const want = share * PIPETTE_VOL[PIPETTE_VOL.length - 1]!;
  let i = 0;
  while (i < PIPETTE_VOL.length - 1 && PIPETTE_VOL[i + 1]! <= want) i++;
  return i * DY;
}
// The dropper: a glass tube with a rubber bulb, its tip just over the flask's mouth, in front of the burette's tip.
const DROPPER_TIP = new THREE.Vector3(0.62, 11.1, 0.62);
const DROPPER_LEN = 6;

// The burette: graduated from 0 mL at the top to 50 mL at the bottom over SCALE cm, its tip TIP cm above the tile.
const TIP = 11.6;
const COCK = 14.2;
const SCALE_LO = 16;
const SCALE = 20;
const TUBE_TOP = SCALE_LO + SCALE + 1.6;
const BORE = 0.55;
const SCALE_W = 2.4; // the printed scale: ticks over the tube, numbers beside it
/** Seen from above, the way from the stand's rod to the burette: the rod stands behind it and to its left. */
const ROD_TO_BURETTE = new THREE.Vector2(7.5, 3).normalize();
const TILE_BOTTOM = -0.4;

/** How long a drop falls from the tip to the liquid (s): free fall, g = 9.81 m/s^2. */
export function fallSeconds(ml: number): number {
  return Math.sqrt((2 * (TIP - levelOf(ml))) / 100 / 9.81);
}

function scaleTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 2048;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#ffffff';
  c.font = 'bold 64px ui-monospace, Menlo, Consolas, monospace';
  c.textBaseline = 'middle';
  for (let ml = 0; ml <= BURETTE_ML; ml++) {
    const y = 8 + ((H - 16) * ml) / BURETTE_ML;
    const long = ml % 5 === 0;
    c.fillRect(0, y - 3, long ? 90 : 50, 6);
    if (ml % 10 === 0) c.fillText(String(ml), 130, y);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class TitrationScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 1, 500);
  private flask = new THREE.Group();
  private liquid = new THREE.Group();
  private wall: THREE.Mesh;
  private surface: THREE.Mesh;
  private liquidMat: THREE.MeshStandardMaterial;
  private buretteLiquid: THREE.Mesh;
  private handle: THREE.Mesh;
  private drops: THREE.Mesh[] = [];
  private indicatorDrops: THREE.Mesh[] = [];
  private pipette = new THREE.Group();
  private pipetteLiquid: THREE.Mesh;
  private pipetteTop = -1;
  private dropper = new THREE.Group();
  private cloud: THREE.Mesh;
  private cloudMat: THREE.MeshBasicMaterial;
  private level = -1;
  private phase = 0;
  private time = 0;
  private raf = 0;
  private last = 0;
  private ro: ResizeObserver;
  /** Reduced motion: the camera holds still. */
  calm = false;
  /** Room the panels over the picture take off each side, px. */
  inset: Inset = { left: 0, right: 0, top: 0, bottom: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private onFrame: (dt: number) => SceneView,
  ) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.6;
    pmrem.dispose();
    const key = new THREE.DirectionalLight('#ffffff', 1.2);
    key.position.set(-20, 40, 30);
    this.scene.add(key);

    // the labs' blueprint stage, sized to the burette, on the tile's bottom until the stand shows where its base is
    const stage = addBlueprintStage(this.scene, { size: TUBE_TOP - TILE_BOTTOM, floorY: TILE_BOTTOM });
    // the tile; the clamp stand comes in when its model has loaded
    const tile = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 10), new THREE.MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.35 }));
    tile.position.set(0, TILE_BOTTOM + 0.2, 0);
    this.scene.add(tile);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    loader.load(standUrl, (g) => {
      if (this.disposed) return;
      const { stand, floor } = placeStand(g.scene, SCALE_LO + SCALE * 0.55);
      stage.setFloor(floor); // the stand's base stands on the stage floor
      this.scene.add(stand);
    });

    // glass
    const glass = new THREE.MeshPhysicalMaterial({ color: '#dfeaff', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2 });
    const flaskGlass = new THREE.Mesh(new THREE.LatheGeometry(OUTER.map(([x, y]) => new THREE.Vector2(x, y)), 48), glass);
    const glassBottom = new THREE.Mesh(new THREE.CircleGeometry(OUTER[0]![0], 48), glass);
    glassBottom.rotation.x = -Math.PI / 2;
    glassBottom.position.y = 0.01;
    flaskGlass.renderOrder = glassBottom.renderOrder = 3;
    this.liquidMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.15, transparent: true, opacity: 0.4, depthWrite: false });
    // the liquid: its wall a lathe, its bottom and surface flat discs (one lathe would blend their normals into a star)
    this.wall = new THREE.Mesh(new THREE.BufferGeometry(), this.liquidMat);
    this.surface = new THREE.Mesh(new THREE.CircleGeometry(1, 48), this.liquidMat);
    this.surface.rotation.x = -Math.PI / 2;
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(INNER[0]![0], 48), this.liquidMat);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = INNER[0]![1];
    this.wall.renderOrder = this.surface.renderOrder = bottom.renderOrder = 1;
    this.liquid.add(this.wall, this.surface, bottom);
    this.cloudMat = new THREE.MeshBasicMaterial({ color: '#ff2d95', transparent: true, opacity: 0, depthWrite: false });
    this.cloud = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), this.cloudMat);
    this.cloud.renderOrder = 2;
    this.flask.add(this.liquid, this.cloud, flaskGlass, glassBottom);
    this.scene.add(this.flask);

    // burette: tube, liquid, scale, stopcock and tip
    const tubeH = TUBE_TOP - COCK - 0.6;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(BORE + 0.1, BORE + 0.1, tubeH, 32, 1, true), glass);
    tube.position.y = COCK + 0.6 + tubeH / 2;
    tube.renderOrder = 3;
    const water = new THREE.MeshStandardMaterial({ color: '#e8f1ff', roughness: 0.1, transparent: true, opacity: 0.45, depthWrite: false });
    this.buretteLiquid = new THREE.Mesh(new THREE.CylinderGeometry(BORE, BORE, 1, 24), water);
    const scale = new THREE.Mesh(
      new THREE.PlaneGeometry(SCALE_W, SCALE * (2048 / (2048 - 16))),
      new THREE.MeshBasicMaterial({ map: scaleTexture(), transparent: true, opacity: 0.9, depthWrite: false }),
    );
    scale.position.set(SCALE_W / 2 - BORE, SCALE_LO + SCALE / 2, BORE + 0.12);
    scale.renderOrder = 4;
    const ptfe = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.2, 20), glass);
    body.position.y = COCK;
    this.handle = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 0.35), ptfe);
    this.handle.position.set(0, COCK, 0.6);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.1, COCK - 0.6 - TIP, 16, 1, true), glass);
    tip.position.y = (COCK - 0.6 + TIP) / 2;
    this.scene.add(tube, this.buretteLiquid, scale, body, this.handle, tip);

    const dropGeo = new THREE.SphereGeometry(0.23, 14, 10);
    for (let i = 0; i < 8; i++) {
      const d = new THREE.Mesh(dropGeo, water);
      d.visible = false;
      this.drops.push(d);
      const k = new THREE.Mesh(dropGeo, water);
      k.visible = false;
      this.indicatorDrops.push(k);
      this.scene.add(d, k);
    }

    // the pipette, slanting into the neck, and the acid in it
    const pip = new THREE.Mesh(new THREE.LatheGeometry(PIPETTE.map(([x, y]) => new THREE.Vector2(x, y)), 32), glass);
    pip.renderOrder = 3;
    const mark = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.06, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    mark.position.y = PIPETTE_MARK;
    this.pipetteLiquid = new THREE.Mesh(new THREE.BufferGeometry(), water);
    this.pipette.add(pip, mark, this.pipetteLiquid);
    this.pipette.position.copy(PIPETTE_TIP);
    this.pipette.rotation.set(PIPETTE_LEAN * 0.45, 0, -PIPETTE_LEAN);
    this.pipette.visible = false;
    this.scene.add(this.pipette);

    // the dropper: a glass tube and a rubber bulb
    const dTube = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.08, DROPPER_LEN, 20, 1, true), glass);
    dTube.position.y = DROPPER_LEN / 2;
    dTube.renderOrder = 3;
    const rubber = new THREE.MeshStandardMaterial({ color: '#5a1f1a', roughness: 0.7 });
    const bulb = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 1.4, 6, 20), rubber);
    bulb.position.y = DROPPER_LEN + 1.1;
    this.dropper.add(dTube, bulb);
    this.dropper.position.copy(DROPPER_TIP);
    this.dropper.visible = false;
    this.scene.add(this.dropper);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** The acid in the pipette, from its tip up to the share of it still there. */
  private setPipette(share: number) {
    const top = pipetteLevel(share);
    if (Math.abs(top - this.pipetteTop) < 1e-3) return;
    this.pipetteTop = top;
    const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)];
    for (let y = 0; y < top; y += 0.25) pts.push(new THREE.Vector2(pipetteR(y), y));
    pts.push(new THREE.Vector2(pipetteR(top), top), new THREE.Vector2(0, top));
    this.pipetteLiquid.geometry.dispose();
    this.pipetteLiquid.geometry = new THREE.LatheGeometry(pts, 24);
    this.pipetteLiquid.visible = top > 0.05;
  }

  private setLevel(y: number) {
    if (Math.abs(y - this.level) < 1e-4) return;
    this.level = y;
    const pts: THREE.Vector2[] = [];
    for (const [r, h] of INNER) if (h < y) pts.push(new THREE.Vector2(r, h));
    pts.push(new THREE.Vector2(innerR(y), y));
    this.wall.geometry.dispose();
    this.wall.geometry = new THREE.LatheGeometry(pts, 48);
    this.surface.position.y = y;
    this.surface.scale.setScalar(innerR(y));
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    const v = this.onFrame(dt);

    // the flask: liquid as high as its volume, in its colour; swirled in small circles on the tile
    const y = levelOf(v.flaskMl);
    this.liquid.visible = y > INNER[0]![1]; // anything to draw above the flask's floor
    if (this.liquid.visible) this.setLevel(y);
    const [fr, fg, fb] = v.flask;
    this.liquidMat.color.setRGB(fr * 0.8, fg * 0.9, fb);
    this.liquidMat.opacity = 0.55 + 0.35 * (1 - Math.min(fr, fg, fb));
    this.phase += dt * 2 * Math.PI * 2.2 * Math.min(1, v.swirl * 4);
    const s = v.swirl;
    this.flask.position.set(0.45 * s * Math.cos(this.phase), 0, 0.45 * s * Math.sin(this.phase));
    this.liquid.rotation.set(0.1 * s * Math.sin(this.phase), 0, -0.1 * s * Math.cos(this.phase));

    // the cloud: a lens of pink under the surface, spreading and spun round as it mixes
    const k = v.cloud;
    this.cloudMat.color.setRGB(...v.cloudColour);
    this.cloudMat.opacity = 0.85 * k;
    this.cloud.visible = k > 0.002 && v.flaskMl > 0;
    const depth = y - INNER[0]![1];
    const rad = Math.min(innerR(y) * 0.8, 0.5 + 2.2 * (1 - k));
    this.cloud.scale.set(rad, Math.max(0.05, depth * 0.45), rad * (1 - 0.4 * s));
    this.cloud.position.set(1.2 * s * Math.cos(this.phase * 0.8), y - depth * 0.45, 1.2 * s * Math.sin(this.phase * 0.8));

    // the burette: liquid from the tip up to the meniscus, the tap turned while a drop is let go
    this.buretteLiquid.visible = v.meniscus !== null;
    if (v.meniscus !== null) {
      const top = SCALE_LO + SCALE * (1 - v.meniscus / BURETTE_ML);
      const bottom = TIP + 0.2;
      this.buretteLiquid.scale.y = top - bottom;
      this.buretteLiquid.position.y = (top + bottom) / 2;
    }
    this.handle.rotation.y = v.tap ? 0.5 : 0;

    // the pipette while it runs out, the dropper and its drops while the indicator goes in
    this.pipette.visible = v.pipette !== null;
    if (v.pipette !== null) this.setPipette(v.pipette);
    this.dropper.visible = v.dropper;
    for (let i = 0; i < this.indicatorDrops.length; i++) {
      const p = v.dropperFalling[i];
      const d = this.indicatorDrops[i]!;
      d.visible = p !== undefined;
      if (p !== undefined) d.position.set(DROPPER_TIP.x, DROPPER_TIP.y - (DROPPER_TIP.y - y) * p * p, DROPPER_TIP.z);
    }

    // falling drops: free fall from the tip to the surface
    for (let i = 0; i < this.drops.length; i++) {
      const p = v.falling[i];
      const d = this.drops[i]!;
      d.visible = p !== undefined;
      if (p !== undefined) d.position.set(0, TIP - 0.2 - (TIP - 0.2 - y) * p * p, 0);
    }

    // camera: in front, a little above, framing the whole stand in the room the panels leave; a slow drift unless calm
    // the subject: the stand from the bench to the burette's top, with room for the view from a little above
    const H = TUBE_TOP + 8;
    const W = 22;
    const pw = this.canvas.clientWidth || 1;
    const ph = this.canvas.clientHeight || 1;
    const { dist, dx, dy } = framing(pw, ph, this.inset, this.camera.fov, W, H);
    this.camera.setViewOffset(pw, ph, -dx, -dy, pw, ph);
    const az = this.calm ? 0.25 : 0.25 + Math.sin(this.time * 0.15) * 0.12;
    const el = 0.2;
    const cy = TUBE_TOP / 2 + 0.5;
    this.camera.position.set(Math.sin(az) * Math.cos(el) * dist, cy + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist);
    this.camera.lookAt(-0.5, cy, 0);
    this.renderer.render(this.scene, this.camera);
  };

  /** Starts or pauses the loop (the page is paused while the experiment is). */
  run(on: boolean) {
    cancelAnimationFrame(this.raf);
    if (on) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private disposed = false;

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.renderer.dispose();
  }
}

/** The box round the points of `root`'s meshes (world space) that `keep` accepts. */
function pointsBox(root: THREE.Object3D, keep: (v: THREE.Vector3) => boolean = () => true): THREE.Box3 {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      if (keep(v)) box.expandByPoint(v);
    }
  });
  return box;
}

/**
 * Stands the clamp stand model (metres) in the scene (centimetres): its rod as far behind the burette as the clamp
 * reaches, the clamp turned towards the burette and raised to `clampY`, the base under the tile. Where the rod, the
 * base top and the clamp's jaw are is read from the model's own points. Returns the stand and the height of the
 * base's underside, where the bench is.
 */
function placeStand(model: THREE.Object3D, clampY: number): { stand: THREE.Object3D; floor: number } {
  const stand = model.getObjectByName('chemistry_set_clamp_stand')!;
  const clamp = model.getObjectByName('chemistry_set_clamp')!;
  const all = pointsBox(stand);
  // the rod: what stands above half the height; the base: what lies outside the rod's footprint
  const rodBox = pointsBox(stand, (v) => v.y > (all.min.y + all.max.y) / 2);
  const rod = rodBox.getCenter(new THREE.Vector3());
  const baseTop = pointsBox(stand, (v) => v.x < rodBox.min.x || v.x > rodBox.max.x || v.z < rodBox.min.z || v.z > rodBox.max.z).max.y;
  // the clamp's jaw: its end farther from the rod, in by half the clamp's width
  const cb = pointsBox(clamp);
  const size = cb.getSize(new THREE.Vector3());
  const c = cb.getCenter(new THREE.Vector3());
  const alongX = size.x >= size.z;
  const ends = alongX
    ? [new THREE.Vector2(cb.min.x + size.z / 2, c.z), new THREE.Vector2(cb.max.x - size.z / 2, c.z)]
    : [new THREE.Vector2(c.x, cb.min.z + size.x / 2), new THREE.Vector2(c.x, cb.max.z - size.x / 2)];
  const rod2 = new THREE.Vector2(rod.x, rod.z);
  const jaw = ends[0]!.distanceTo(rod2) > ends[1]!.distanceTo(rod2) ? ends[0]! : ends[1]!;
  const reach = jaw.distanceTo(rod2) * 100;
  const out = jaw.clone().sub(rod2);
  // raise the clamp to the burette's height (model metres, measured from the base's underside)
  clamp.position.y += (clampY - TILE_BOTTOM) / 100 + (baseTop - all.min.y) - (c.y - all.min.y);
  model.position.set(-rod.x, -all.min.y, -rod.z);
  const holder = new THREE.Group();
  holder.add(model);
  holder.scale.setScalar(100);
  holder.rotation.y = Math.atan2(-ROD_TO_BURETTE.y, ROD_TO_BURETTE.x) - Math.atan2(-out.y, out.x);
  holder.position.set(-ROD_TO_BURETTE.x * reach, TILE_BOTTOM - (baseTop - all.min.y) * 100, -ROD_TO_BURETTE.y * reach);
  return { stand: holder, floor: holder.position.y };
}
