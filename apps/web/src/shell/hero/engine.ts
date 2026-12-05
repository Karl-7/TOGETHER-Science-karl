import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CAMERA_FOV, FieldTracer, LINE_COUNT, MAGNET, MAGNET_A, MAGNET_B, MAX_POINTS, START_ANGLE_B, heroView } from './field';

/**
 * The home hero: two bar magnets on a table with their live magnetic field. Plain three.js (no React
 * renderer) so every frame is allocation-free and every GPU resource is ours to dispose.
 *
 * - Field lines are traced on the CPU each time a magnet turns (see field.ts) into a float texture; one
 *   ribbon mesh reads it in the vertex shader, so a frame uploads ~100 KB and builds no geometry.
 * - Colour along a line is the magnetic scalar potential (warm near north poles, cool near south), and
 *   brightness follows |B|, both evaluated per vertex from the same four poles.
 * - Iron filings on the table are instanced needles turned to the horizontal field in their shader.
 * - Contact shadows are rendered from below into a small target and blurred, only when a magnet moves.
 */

export type HeroTheme = 'light' | 'dark' | 'contrast';

interface Palette {
  lineN: string;
  lineS: string;
  lineMid: string;
  hot: string;
  baseAlpha: number;
  pulseAlpha: number;
  glow: number;
  additive: boolean;
  filings: string;
  filingsAlpha: number;
  shadow: number;
  env: number;
  key: number;
  exposure: number;
}

const PALETTES: Record<HeroTheme, Palette> = {
  light: {
    lineN: '#d4361c', lineS: '#1f4fd6', lineMid: '#6e5f86', hot: '#000000',
    baseAlpha: 0.78, pulseAlpha: 1, glow: 0.12, additive: false,
    filings: '#33302b', filingsAlpha: 0.36, shadow: 0.72,
    env: 0.75, key: 2.6, exposure: 1.0,
  },
  dark: {
    lineN: '#ff6a45', lineS: '#5b8cff', lineMid: '#b7a6dc', hot: '#ffffff',
    baseAlpha: 0.55, pulseAlpha: 1.0, glow: 0.55, additive: true,
    filings: '#c3c7d1', filingsAlpha: 0.3, shadow: 0.85,
    env: 0.5, key: 2.6, exposure: 1.05,
  },
  contrast: {
    lineN: '#b3200b', lineS: '#0b3cc4', lineMid: '#222222', hot: '#000000',
    baseAlpha: 0.9, pulseAlpha: 1, glow: 0.04, additive: false,
    filings: '#000000', filingsAlpha: 0.6, shadow: 0.6,
    env: 0.8, key: 2.6, exposure: 1.0,
  },
};

const LINE_VERT = /* glsl */ `
uniform sampler2D uPts;
uniform vec4 uCharges[4];
uniform vec2 uRes;
uniform float uHalfWidth;
uniform float uMinPx;
varying float vSide;
varying float vS;
varying float vSeed;
varying float vPot;
varying float vStr;
varying float vFade;

vec4 pt(int i, int l) { return texelFetch(uPts, ivec2(i, l), 0); }

void main() {
  int i = int(position.x);
  int l = int(position.y);
  float side = position.z;
  vec4 c = pt(i, l);
  vec4 p = pt(max(i - 1, 0), l);
  vec4 n = pt(min(i + 1, ${MAX_POINTS - 1}), l);
  if (i == 0) p = vec4(2.0 * c.xyz - n.xyz, 0.0);
  if (n.w < 0.0) n = vec4(2.0 * c.xyz - p.xyz, 0.0);
  bool dead = c.w < 0.0;

  mat4 mvp = projectionMatrix * modelViewMatrix;
  vec4 cc = mvp * vec4(c.xyz, 1.0);
  vec4 pc = mvp * vec4(p.xyz, 1.0);
  vec4 nc = mvp * vec4(n.xyz, 1.0);
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 d = (nc.xy / nc.w - pc.xy / pc.w) * asp;
  float dl = length(d);
  vec2 dir = dl > 1e-6 ? d / dl : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float hw = uHalfWidth * projectionMatrix[1][1] / cc.w;
  float minHw = uMinPx * 2.0 / uRes.y;
  float thin = clamp(hw / minHw, 0.35, 1.0);
  hw = max(hw, minHw);
  cc.xy += nrm / asp * hw * side * cc.w;
  gl_Position = cc;

  vec3 B = vec3(0.0);
  float pot = 0.0;
  for (int k = 0; k < 4; k++) {
    vec3 r = c.xyz - uCharges[k].xyz;
    float inv = inversesqrt(dot(r, r) + 1e-3);
    pot += uCharges[k].w * inv;
    B += uCharges[k].w * r * inv * inv * inv;
  }
  vSide = side;
  vS = dead ? -1.0 - c.w : c.w;
  vSeed = fract(sin(float(l) * 12.9898) * 43758.5453);
  vPot = pot;
  vStr = length(B);
  float r = length(c.xz);
  vFade = (dead ? 0.0 : 1.0) * thin * (1.0 - smoothstep(2.0, 3.7, r)) * (1.0 - smoothstep(1.05, 2.2, c.y));
}
`;

const LINE_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColN;
uniform vec3 uColS;
uniform vec3 uColMid;
uniform vec3 uHot;
uniform float uBaseAlpha;
uniform float uPulseAlpha;
uniform float uGlow;
uniform float uCore;
varying float vSide;
varying float vS;
varying float vSeed;
varying float vPot;
varying float vStr;
varying float vFade;

void main() {
  float x = abs(vSide);
  float aa = fwidth(vSide) * 1.2;
  float core = 1.0 - smoothstep(uCore - aa, uCore + aa, x);
  float cx = clamp(vSide / uCore, -1.0, 1.0);
  float shade = sqrt(max(0.0, 1.0 - cx * cx));
  float spec = pow(max(0.0, 1.0 - abs(cx + 0.38) * 2.4), 5.0);
  float glow = exp(-x * x * 9.0) * (1.0 - core);

  float t = tanh(vPot * 1.1);
  vec3 col = t > 0.0 ? mix(uColMid, uColN, t) : mix(uColMid, uColS, -t);
  // lines fade as the field weakens, so the strong field near the poles reads first
  float s = smoothstep(0.06, 0.9, vStr);

  // flux streaming from north to south: comets travel along the line in the field direction
  float g = fract(vS * 0.5 - uTime * 0.3 + vSeed);
  float head = smoothstep(0.0, 0.94, g) * (1.0 - smoothstep(0.97, 1.0, g));
  float pulse = pow(head, 14.0);

  pulse *= step(0.001, uPulseAlpha);
  vec3 c = col * (0.62 + 0.45 * shade) + spec * 0.28 + uHot * pulse * 0.35;
  float a = (core * (uBaseAlpha + pulse * uPulseAlpha) + glow * uGlow * (0.3 + 1.6 * pulse)) * (0.1 + 0.9 * s);
  gl_FragColor = vec4(c, clamp(a, 0.0, 1.0) * vFade);
  #include <colorspace_fragment>
}
`;

const FILING_VERT = /* glsl */ `
attribute vec3 aOff;
uniform vec4 uCharges[4];
uniform float uLen;
uniform float uWid;
varying vec2 vUv;
varying float vA;
void main() {
  vec3 wp = vec3(aOff.x, 0.003, aOff.y);
  vec3 B = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    vec3 r = wp - uCharges[k].xyz;
    float inv = inversesqrt(dot(r, r) + 1e-3);
    B += uCharges[k].w * r * inv * inv * inv;
  }
  vec2 b = B.xz;
  float m = length(b);
  vec2 dir = m > 1e-6 ? b / m : vec2(1.0, 0.0);
  float str = smoothstep(0.05, 1.1, m);
  float len = uLen * (0.45 + 0.55 * str) * (0.75 + 0.5 * aOff.z);
  vec2 perp = vec2(-dir.y, dir.x);
  wp.xz += dir * position.x * len + perp * position.y * uWid;
  vUv = position.xy * 2.0;
  float r = length(aOff.xy);
  vA = (0.18 + 0.82 * str) * (1.0 - smoothstep(1.4, 3.3, r));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FILING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
varying float vA;
void main() {
  float a = (1.0 - smoothstep(0.55, 1.0, abs(vUv.y))) * (1.0 - smoothstep(0.7, 1.0, abs(vUv.x)));
  gl_FragColor = vec4(uColor, a * vA * uAlpha);
  #include <colorspace_fragment>
}
`;

const SHADOW_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uWide;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float contact = texture2D(uMap, uv).a;
  float wide = texture2D(uWide, uv + vec2(-0.006, -0.01)).a;
  float a = 1.0 - (1.0 - contact * 0.9) * (1.0 - wide * 0.8);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * uOpacity);
}
`;

const UV_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DEPTH_VERT = /* glsl */ `
varying float vDepth;
uniform float uFar;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z / uFar;
  gl_Position = projectionMatrix * mv;
}
`;

const DEPTH_FRAG = /* glsl */ `
varying float vDepth;
void main() {
  float a = 1.0 - clamp(vDepth, 0.0, 1.0);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * a);
}
`;

const BLUR_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec4 s = texture2D(uMap, vUv) * 0.2270270;
  s += texture2D(uMap, vUv + uDir * 1.3846154) * 0.3162162;
  s += texture2D(uMap, vUv - uDir * 1.3846154) * 0.3162162;
  s += texture2D(uMap, vUv + uDir * 3.2307692) * 0.0702703;
  s += texture2D(uMap, vUv - uDir * 3.2307692) * 0.0702703;
  gl_FragColor = s;
}
`;

/** Streaked grey texture for brushed steel: drives roughness and a whisper of bump along the brushing. */
function brushedTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.fillStyle = 'rgb(96,96,96)';
  g.fillRect(0, 0, w, h);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    const y = rnd() * h;
    const v = 70 + rnd() * 70;
    g.strokeStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.5})`;
    g.lineWidth = 0.5 + rnd() * 1.2;
    g.beginPath();
    const x = rnd() * w;
    g.moveTo(x - 200, y);
    g.lineTo(x + 200 + rnd() * 300, y + (rnd() - 0.5) * 0.6);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** A pole letter (N or S) for the top face, white on transparent. */
function letterTexture(letter: string): THREE.CanvasTexture {
  const s = 128;
  const cv = document.createElement('canvas');
  cv.width = s;
  cv.height = s;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.font = '600 96px Inter, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, s / 2, s / 2 + 6);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface HeroEngineOptions {
  canvas: HTMLCanvasElement;
  /** Element that receives pointer input (the hero wrapper). */
  input: HTMLElement;
  theme: HeroTheme;
  reducedMotion: boolean;
  /** Called once, after the first frame is on screen. */
  onReady: () => void;
  /** Called if the GPU context is lost for good. */
  onLost: () => void;
}

const BASE_SPIN = 0.17; // rad/s: the right magnet turns slowly on its own
const TAU = Math.PI * 2;

export class HeroEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 40);
  private readonly target = new THREE.Vector3(0, 0.32, 0);
  private readonly tracer = new FieldTracer();
  private readonly ptsTex: THREE.DataTexture;
  private readonly lineMat: THREE.ShaderMaterial;
  private readonly filingMat: THREE.ShaderMaterial;
  private readonly shadowMat: THREE.ShaderMaterial;
  private readonly depthMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly blurScene = new THREE.Scene();
  private readonly blurCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly shadowCam: THREE.OrthographicCamera;
  private readonly rtA: THREE.WebGLRenderTarget;
  private readonly rtB: THREE.WebGLRenderTarget;
  private readonly rtC: THREE.WebGLRenderTarget;
  private readonly key: THREE.DirectionalLight;
  private readonly magnetA = new THREE.Group();
  private readonly magnetB = new THREE.Group();
  private readonly chargeUniform: THREE.Vector4[] = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly opts: HeroEngineOptions;

  private width = 1;
  private height = 1;
  private dpr = 1;
  private readonly dprCap: number;
  private raf = 0;
  private running = false;
  private visible = true;
  private reduced: boolean;
  private lastT = 0;
  private time = 0;
  private ready = false;
  private shadowDirty = true;
  private disposed = false;
  private pulseAlpha = 1;

  // interaction state
  private angA = 0;
  private angB = START_ANGLE_B;
  private velB = BASE_SPIN;
  private dragging = false;
  private dragId = -1;
  private dragX = 0;
  private dragT = 0;
  private yaw = 0;
  private pitch = 0;
  private yawGoal = 0;
  private pitchGoal = 0;
  private hoverYaw = 0;
  private hoverPitch = 0;
  private tiltYaw = 0;
  private tiltPitch = 0;
  private tiltBase: [number, number] | null = null;
  private baseAz = -0.24;
  private baseEl = 0.52;
  private baseDist = 7;

  // frame-time watchdog for adaptive resolution
  private slowFrames = 0;
  private sampleFrames = 0;

  constructor(opts: HeroEngineOptions) {
    this.opts = opts;
    this.reduced = opts.reducedMotion;
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.dprCap = coarse ? 1.5 : 2;

    const renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: true, alpha: true, powerPreference: 'high-performance', premultipliedAlpha: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer = renderer;

    // --- lighting: a soft studio room for reflections plus one crisp key light
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const envRT = pmrem.fromScene(room, 0.035);
    room.dispose();
    pmrem.dispose();
    this.scene.environment = envRT.texture;
    this.disposables.push(envRT);
    this.key = new THREE.DirectionalLight(0xffffff, 2.2);
    this.key.position.set(-2.5, 6, 3.5);
    this.scene.add(this.key);
    const rim = new THREE.DirectionalLight(0xdfe8ff, 0.9);
    rim.position.set(4, 2.5, -4);
    this.scene.add(rim);

    // --- magnets
    this.buildMagnet(this.magnetA);
    this.buildMagnet(this.magnetB);
    this.magnetA.position.set(MAGNET_A.x, 0, MAGNET_A.z);
    this.magnetB.position.set(MAGNET_B.x, 0, MAGNET_B.z);
    this.scene.add(this.magnetA, this.magnetB);

    // --- floor: the contact shadow and iron filings
    const SH = coarse ? 256 : 512;
    const SW = 6; // world size covered by the shadow map
    const SHADOW_FAR = 0.55;
    const rtOpts = { type: THREE.HalfFloatType, depthBuffer: true } as const;
    this.rtA = new THREE.WebGLRenderTarget(SH, SH, rtOpts);
    this.rtB = new THREE.WebGLRenderTarget(SH, SH, { ...rtOpts, depthBuffer: false });
    this.rtC = new THREE.WebGLRenderTarget(SH, SH, { ...rtOpts, depthBuffer: false });
    this.disposables.push(this.rtA, this.rtB, this.rtC);
    this.shadowCam = new THREE.OrthographicCamera(-SW / 2, SW / 2, SW / 2, -SW / 2, 0, SHADOW_FAR);
    this.shadowCam.rotation.x = Math.PI / 2;
    this.shadowCam.position.set(0, -0.002, 0);
    this.shadowCam.layers.set(1);
    this.depthMat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VERT, fragmentShader: DEPTH_FRAG, uniforms: { uFar: { value: SHADOW_FAR } }, side: THREE.DoubleSide });
    this.blurMat = new THREE.ShaderMaterial({ vertexShader: BLUR_VERT, fragmentShader: BLUR_FRAG, uniforms: { uMap: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blurMat);
    quad.frustumCulled = false;
    this.blurScene.add(quad);
    this.disposables.push(this.depthMat, this.blurMat, quad.geometry);
    this.shadowMat = new THREE.ShaderMaterial({
      vertexShader: UV_VERT, fragmentShader: SHADOW_FRAG, transparent: true, depthWrite: false,
      uniforms: { uMap: { value: this.rtA.texture }, uWide: { value: this.rtC.texture }, uOpacity: { value: 0.5 } },
    });
    this.disposables.push(this.shadowMat);
    const shadowGeo = new THREE.PlaneGeometry(SW, SW).rotateX(-Math.PI / 2);
    this.disposables.push(shadowGeo);
    const shadow = new THREE.Mesh(shadowGeo, this.shadowMat);
    shadow.position.y = 0.001;
    shadow.renderOrder = -2;
    this.scene.add(shadow);

    // iron filings: jittered grid inside a disc
    const offs: number[] = [];
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const SP = coarse ? 0.085 : 0.07;
    for (let gx = -3.4; gx <= 3.4; gx += SP) {
      for (let gz = -3.4; gz <= 3.4; gz += SP) {
        const x = gx + (rnd() - 0.5) * SP * 0.9;
        const z = gz + (rnd() - 0.5) * SP * 0.9;
        if (x * x + z * z > 3.4 * 3.4) continue;
        offs.push(x, z, rnd());
      }
    }
    const filingGeo = new THREE.InstancedBufferGeometry();
    filingGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    filingGeo.setIndex([0, 1, 2, 0, 2, 3]);
    filingGeo.setAttribute('aOff', new THREE.InstancedBufferAttribute(new Float32Array(offs), 3));
    filingGeo.instanceCount = offs.length / 3;
    this.disposables.push(filingGeo);
    this.filingMat = new THREE.ShaderMaterial({
      vertexShader: FILING_VERT, fragmentShader: FILING_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uCharges: { value: this.chargeUniform }, uLen: { value: 0.062 }, uWid: { value: 0.0085 }, uColor: { value: new THREE.Color() }, uAlpha: { value: 0.5 } },
    });
    this.disposables.push(this.filingMat);
    const filings = new THREE.Mesh(filingGeo, this.filingMat);
    filings.frustumCulled = false;
    filings.renderOrder = -1;
    this.scene.add(filings);

    // --- field lines: one ribbon mesh reading traced points from a float texture
    this.ptsTex = new THREE.DataTexture(this.tracer.out, MAX_POINTS, LINE_COUNT, THREE.RGBAFormat, THREE.FloatType);
    this.ptsTex.minFilter = THREE.NearestFilter;
    this.ptsTex.magFilter = THREE.NearestFilter;
    this.ptsTex.generateMipmaps = false;
    this.disposables.push(this.ptsTex);
    const refs = new Float32Array(LINE_COUNT * MAX_POINTS * 2 * 3);
    const idx = new Uint32Array(LINE_COUNT * (MAX_POINTS - 1) * 6);
    let r = 0;
    let q = 0;
    for (let l = 0; l < LINE_COUNT; l++) {
      for (let i = 0; i < MAX_POINTS; i++) {
        refs.set([i, l, -1, i, l, 1], r);
        r += 6;
        if (i < MAX_POINTS - 1) {
          const v = (l * MAX_POINTS + i) * 2;
          idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], q);
          q += 6;
        }
      }
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(refs, 3));
    lineGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.disposables.push(lineGeo);
    this.lineMat = new THREE.ShaderMaterial({
      vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: {
        uPts: { value: this.ptsTex }, uCharges: { value: this.chargeUniform }, uRes: { value: new THREE.Vector2(1, 1) },
        uHalfWidth: { value: 0.036 }, uMinPx: { value: 3.4 }, uTime: { value: 0 }, uCore: { value: 0.3 },
        uColN: { value: new THREE.Color() }, uColS: { value: new THREE.Color() }, uColMid: { value: new THREE.Color() }, uHot: { value: new THREE.Color() },
        uBaseAlpha: { value: 0.5 }, uPulseAlpha: { value: 1 }, uGlow: { value: 0.3 },
      },
    });
    this.disposables.push(this.lineMat);
    const lines = new THREE.Mesh(lineGeo, this.lineMat);
    lines.frustumCulled = false;
    lines.renderOrder = 2;
    this.scene.add(lines);

    this.setTheme(opts.theme);
    this.updateField(true);
    if (import.meta.env.DEV) (window as unknown as { __hero?: HeroEngine }).__hero = this;

    const input = opts.input;
    input.addEventListener('pointerdown', this.onDown);
    input.addEventListener('pointermove', this.onMove);
    input.addEventListener('pointerup', this.onUp);
    input.addEventListener('pointercancel', this.onUp);
    input.addEventListener('pointerleave', this.onLeave);
    opts.canvas.addEventListener('webglcontextlost', this.onContextLost);
  }

  private buildMagnet(group: THREE.Group) {
    const { length: L, width: W, height: H } = MAGNET;
    const band = 0.1;
    const half = (L - band) / 2;
    const paint = (color: string) =>
      new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.14 });
    const red = paint('#b8231b');
    const blue = paint('#1a3eae');
    const brushed = brushedTexture();
    const steel = new THREE.MeshPhysicalMaterial({
      color: '#d9dce1', metalness: 1, roughness: 0.3, roughnessMap: brushed, bumpMap: brushed, bumpScale: 0.6,
      anisotropy: 0.85, anisotropyRotation: 0, clearcoat: 0.3, clearcoatRoughness: 0.2,
    });
    const halfGeo = new RoundedBoxGeometry(half, H, W, 3, 0.028);
    const bandGeo = new RoundedBoxGeometry(band + 0.02, H - 0.012, W - 0.012, 2, 0.02);
    this.disposables.push(red, blue, steel, brushed, halfGeo, bandGeo);
    const n = new THREE.Mesh(halfGeo, red);
    n.position.set(band / 2 + half / 2, H / 2, 0);
    const s = new THREE.Mesh(halfGeo, blue);
    s.position.set(-band / 2 - half / 2, H / 2, 0);
    const b = new THREE.Mesh(bandGeo, steel);
    b.position.set(0, H / 2, 0);
    for (const m of [n, s, b]) {
      m.layers.enable(1);
      group.add(m);
    }
    for (const [letter, x] of [['N', L / 2 - 0.2], ['S', -L / 2 + 0.2]] as const) {
      const tex = letterTexture(letter);
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, metalness: 0, color: '#f4f1ea', depthWrite: false });
      const geo = new THREE.PlaneGeometry(0.2, 0.2);
      this.disposables.push(tex, mat, geo);
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, H + 0.0015, 0);
      m.renderOrder = 1;
      group.add(m);
    }
  }

  // --- public API ------------------------------------------------------------------------------

  setTheme(name: HeroTheme) {
    const p = PALETTES[name];
    const u = this.lineMat.uniforms;
    (u.uColN!.value as THREE.Color).set(p.lineN);
    (u.uColS!.value as THREE.Color).set(p.lineS);
    (u.uColMid!.value as THREE.Color).set(p.lineMid);
    (u.uHot!.value as THREE.Color).set(p.hot);
    u.uBaseAlpha!.value = p.baseAlpha;
    this.pulseAlpha = p.pulseAlpha;
    u.uPulseAlpha!.value = this.reduced ? 0 : p.pulseAlpha;
    u.uGlow!.value = p.glow;
    this.lineMat.blending = p.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    (this.filingMat.uniforms.uColor!.value as THREE.Color).set(p.filings);
    this.filingMat.uniforms.uAlpha!.value = p.filingsAlpha;
    this.shadowMat.uniforms.uOpacity!.value = p.shadow;
    this.scene.environmentIntensity = p.env;
    this.key.intensity = p.key;
    this.renderer.toneMappingExposure = p.exposure;
    this.requestRender();
  }

  setReducedMotion(reduced: boolean) {
    this.reduced = reduced;
    if (reduced) this.velB = 0;
    this.sync();
  }

  /** Whether the hero is on screen and the tab is visible. */
  setVisible(visible: boolean) {
    this.visible = visible;
    this.sync();
  }

  setSize(width: number, height: number) {
    if (width < 1 || height < 1) return;
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(width, height, false);
    (this.lineMat.uniforms.uRes!.value as THREE.Vector2).set(width, height);
    this.fitCamera();
    this.requestRender();
  }

  /** Device tilt in degrees (DeviceOrientationEvent beta and gamma). */
  setTilt(beta: number, gamma: number) {
    if (!this.tiltBase) this.tiltBase = [beta, gamma];
    const base = this.tiltBase;
    // drift the rest pose slowly so the phone can be held at any angle
    base[0] += (beta - base[0]) * 0.008;
    base[1] += (gamma - base[1]) * 0.008;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    this.tiltYaw = clamp((gamma - base[1]) / 25) * 0.42;
    this.tiltPitch = clamp((beta - base[0]) / 25) * 0.16;
    this.requestRender();
  }

  dispose() {
    this.disposed = true;
    this.running = false;
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.pendingRender);
    const input = this.opts.input;
    input.removeEventListener('pointerdown', this.onDown);
    input.removeEventListener('pointermove', this.onMove);
    input.removeEventListener('pointerup', this.onUp);
    input.removeEventListener('pointercancel', this.onUp);
    input.removeEventListener('pointerleave', this.onLeave);
    this.opts.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    for (const d of this.disposables) d.dispose();
    this.scene.environment = null;
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // --- input -----------------------------------------------------------------------------------

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.dragging = true;
    this.dragId = e.pointerId;
    this.dragX = e.clientX;
    this.dragT = e.timeStamp;
    this.velB = 0;
    try {
      this.opts.input.setPointerCapture(e.pointerId);
    } catch {
      /* capture is a nicety */
    }
  };

  private onMove = (e: PointerEvent) => {
    if (this.dragging && e.pointerId === this.dragId) {
      const dx = e.clientX - this.dragX;
      const dt = Math.max(1, e.timeStamp - this.dragT) / 1000;
      const dAng = -dx * (3.2 / Math.max(320, this.width));
      this.angB += dAng;
      // velocity follows the drag, smoothed, so letting go flicks the magnet with inertia
      this.velB = this.velB * 0.6 + (dAng / dt) * 0.4;
      this.dragX = e.clientX;
      this.dragT = e.timeStamp;
      this.requestRender();
    }
    if (e.pointerType === 'mouse' && !this.dragging) {
      const rect = this.opts.input.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.hoverYaw = nx * 0.16;
      this.hoverPitch = ny * 0.07;
      this.requestRender();
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    this.dragging = false;
    this.dragId = -1;
    if (e.timeStamp - this.dragT > 80) this.velB = 0; // held still before letting go
    const max = 6;
    this.velB = Math.max(-max, Math.min(max, this.velB));
    if (this.reduced) this.velB = 0;
    this.sync();
  };

  private onLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    this.hoverYaw = 0;
    this.hoverPitch = 0;
    this.requestRender();
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.opts.onLost();
  };

  // --- loop ------------------------------------------------------------------------------------

  /** Starts or stops the animation loop to match visibility and motion preference. */
  private sync() {
    const shouldRun = this.visible && !this.reduced && !this.disposed;
    if (shouldRun && !this.running) {
      this.running = true;
      this.lastT = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    } else if (!shouldRun && this.running) {
      this.running = false;
      cancelAnimationFrame(this.raf);
    }
    if (!shouldRun) this.requestRender();
  }

  private pendingRender = 0;
  /** One frame on demand (used while the loop is stopped). */
  private requestRender() {
    if (this.running || this.pendingRender || !this.visible || this.disposed) return;
    this.pendingRender = requestAnimationFrame(() => {
      this.pendingRender = 0;
      if (this.running) return;
      this.step(0);
      this.draw();
    });
  }

  private tick = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, Math.max(0, (now - this.lastT) / 1000));
    this.lastT = now;
    this.watchFrameTime(dt);
    this.step(dt);
    this.draw();
  };

  private watchFrameTime(dt: number) {
    if (dt <= 0) return;
    this.sampleFrames++;
    if (dt > 0.024) this.slowFrames++;
    if (this.sampleFrames >= 90) {
      if (this.slowFrames > 45 && this.dpr > 1) {
        this.dpr = Math.max(1, this.dpr - 0.25);
        this.renderer.setPixelRatio(this.dpr);
        this.renderer.setSize(this.width, this.height, false);
      }
      this.sampleFrames = 0;
      this.slowFrames = 0;
    }
  }

  private step(dt: number) {
    this.time += dt;
    if (!this.reduced) {
      if (!this.dragging) {
        // ease back to the slow idle spin after a flick
        this.velB += (BASE_SPIN - this.velB) * (1 - Math.exp(-dt * 0.9));
        this.angB += this.velB * dt;
      }
    }
    if (this.angB > TAU) this.angB -= TAU;
    else if (this.angB < -TAU) this.angB += TAU;
    this.updateField(false);

    this.yawGoal = this.hoverYaw + this.tiltYaw;
    this.pitchGoal = this.hoverPitch + this.tiltPitch;
    if (this.reduced || dt === 0) {
      this.yaw = this.yawGoal;
      this.pitch = this.pitchGoal;
    } else {
      const k = 1 - Math.exp(-dt * 3.2);
      this.yaw += (this.yawGoal - this.yaw) * k;
      this.pitch += (this.pitchGoal - this.pitch) * k;
    }
    this.placeCamera();
    this.lineMat.uniforms.uTime!.value = this.time;
    this.lineMat.uniforms.uPulseAlpha!.value = this.reduced ? 0 : this.pulseAlpha;
  }

  private updateField(force: boolean) {
    const moved = this.tracer.setAngles(this.angA, this.angB);
    if (!moved && !force) return;
    this.magnetA.rotation.y = this.angA;
    this.magnetB.rotation.y = this.angB;
    const c = this.tracer.charges;
    for (let k = 0; k < 4; k++) this.chargeUniform[k]!.set(c[k * 4]!, c[k * 4 + 1]!, c[k * 4 + 2]!, c[k * 4 + 3]!);
    this.tracer.trace();
    this.ptsTex.needsUpdate = true;
    this.shadowDirty = true;
  }

  private fitCamera() {
    const aspect = this.width / this.height;
    const v = heroView(aspect);
    this.baseAz = v.azimuth;
    this.baseEl = v.elevation;
    this.baseDist = v.distance;
    this.target.set(v.target[0], v.target[1], v.target[2]);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  private placeCamera() {
    const az = this.baseAz + this.yaw;
    const el = Math.max(0.2, Math.min(1.1, this.baseEl + this.pitch));
    const d = this.baseDist;
    const t = this.target;
    this.camera.position.set(t.x + Math.sin(az) * Math.cos(el) * d, t.y + Math.sin(el) * d, t.z + Math.cos(az) * Math.cos(el) * d);
    this.camera.lookAt(t);
  }

  private renderShadow() {
    const r = this.renderer;
    this.scene.overrideMaterial = this.depthMat;
    r.setRenderTarget(this.rtA);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.shadowCam);
    this.scene.overrideMaterial = null;
    // tight contact shadow in rtA, then a wide soft one in rtC
    const px = 1 / this.rtA.width;
    this.blur(this.rtA, this.rtB, 1.6 * px, 0);
    this.blur(this.rtB, this.rtA, 0, 1.6 * px);
    this.blur(this.rtA, this.rtB, 7 * px, 0);
    this.blur(this.rtB, this.rtC, 0, 7 * px);
    this.blur(this.rtC, this.rtB, 4 * px, 0);
    this.blur(this.rtB, this.rtC, 0, 4 * px);
    r.setRenderTarget(null);
    this.shadowDirty = false;
  }

  private blur(src: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget, x: number, y: number) {
    this.blurMat.uniforms.uMap!.value = src.texture;
    (this.blurMat.uniforms.uDir!.value as THREE.Vector2).set(x, y);
    this.renderer.setRenderTarget(dst);
    this.renderer.render(this.blurScene, this.blurCam);
  }

  private draw() {
    if (this.shadowDirty) this.renderShadow();
    this.renderer.render(this.scene, this.camera);
    if (!this.ready) {
      this.ready = true;
      this.opts.onReady();
    }
  }
}

/** True when this browser can create a WebGL2 context (three.js needs WebGL2). */
export function canUseWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

