/**
 * Pouring liquids of different density: a 400 mL borosilicate beaker on the bench and a 250 mL flask held above it
 * that tips with the pour angle. Honey, water and vegetable oil stack in density order however they are poured.
 * Everything is in real metres. The liquids use transmission (refraction and Beer-Lambert absorption through
 * attenuation), and the glass is a thin Fresnel shell drawn over them, because three.js transmission only sees
 * opaque objects: transmissive glass would hide the liquids it holds.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import {
  AdditiveBlending,
  CanvasTexture,
  MeshBasicMaterial,
  PlaneGeometry,
  Color,
  CustomBlending,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Plane,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type IUniform,
} from 'three';
import { HoloRing, RimLight, Stage } from '../Stage';
import type { Lab3DProps } from '../types';

// ---- Dimensions (metres) ----
const RO = 0.0365; // beaker outer radius
const RI = 0.0342; // beaker inner radius
const H = 0.11; // beaker height
const BASE = 0.005; // inside floor height
const AREA_CM2 = 35.26; // must match the lab's height expressions (cm² cross-section)
const ML_TO_M = 1 / AREA_CM2 / 100; // metres of height per mL
const LIQ_R = RI - 0.0003;

// Pouring beaker (250 mL), held at its middle by a clamp that turns in the boss on the stand rod.
const PC = new Vector3(-0.05, 0.185, 0); // pivot: centre of the pouring beaker
const PRO = 0.0335; // outer radius
const PH = 0.09; // height
const STAND_Z = -0.11; // stand rod sits behind the pivot
const ARM_END = -(PRO + 0.006); // the arm stops at the clamp band on the back of the glass

interface LiquidLook {
  name: string;
  density: number;
  color: string;
  attenuation: string;
  distance: number;
  ior: number;
  roughness: number;
  label: string;
}

const LIQUIDS: LiquidLook[] = [
  { name: 'Honey', density: 1420, color: '#f3c04f', attenuation: '#eaa52b', distance: 0.14, ior: 1.49, roughness: 0.15, label: '#c47a12' },
  { name: 'Water', density: 1000, color: '#f8fcff', attenuation: '#cfe9f2', distance: 0.5, ior: 1.333, roughness: 0.02, label: '#3a9ad9' },
  { name: 'Vegetable oil', density: 920, color: '#fff6d6', attenuation: '#e8d27a', distance: 0.16, ior: 1.47, roughness: 0.03, label: '#c9a227' },
];

// ---- Geometry helpers ----
function beakerProfile(RO: number, RI: number, H: number, BASE: number): Vector2[] {
  const p: [number, number][] = [
    [0, 0],
    [RO - 0.003, 0],
    [RO - 0.0008, 0.0006],
    [RO, 0.003],
    [RO, H - 0.004],
    [RO + 0.0012, H - 0.0012],
    [RO + 0.0016, H],
    [RO + 0.0008, H + 0.0012],
    [RI + 0.0004, H + 0.0008],
    [RI, H - 0.002],
    [RI, BASE + 0.002],
    [RI - 0.0025, BASE],
    [0, BASE],
  ];
  return p.map(([x, y]) => new Vector2(x, y));
}

/** White printed graduations for the beaker, drawn once at runtime. */
function graduationTexture(): CanvasTexture {
  const w = 1024;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.97)';
  g.strokeStyle = 'rgba(255,255,255,0.97)';
  const yOf = (ml: number) => h * (1 - (BASE + ml * ML_TO_M) / H);
  const cx = w * 0.5;
  for (let ml = 25; ml <= 400; ml += 25) {
    const major = ml % 100 === 0;
    const mid = ml % 50 === 0;
    const len = major ? 150 : mid ? 104 : 60;
    g.fillRect(cx - 40, yOf(ml) - 2.5, len, major ? 6 : 4.5);
    if (major || mid) {
      g.font = `600 ${major ? 40 : 32}px "Helvetica Neue", Arial, sans-serif`;
      g.textBaseline = 'middle';
      g.fillText(String(ml), cx + len - 24, yOf(ml) - 26);
    }
  }
  g.font = '700 46px "Helvetica Neue", Arial, sans-serif';
  g.fillText('400 mL', cx - 300, yOf(330));
  g.font = '500 26px "Helvetica Neue", Arial, sans-serif';
  g.fillText('Boro 3.3', cx - 296, yOf(330) + 50);
  g.fillText('± 5%', cx - 296, yOf(330) + 86);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Soft light pattern a filled beaker throws on the bench: a dim shadow with a bright focused core. */
function causticTexture(): CanvasTexture {
  const n = 512;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(n * 0.5, n * 0.42, 0, n * 0.5, n * 0.5, n * 0.5);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.42, 'rgba(255,255,255,0.25)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, n, n);
  // a few bright filaments, like light focused by the curved glass
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 6;
    g.beginPath();
    g.ellipse(n / 2, n / 2, n * (0.16 + 0.02 * Math.sin(i * 3)), n * 0.1, a, 0, Math.PI * 1.2);
    g.stroke();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

// ---- Materials ----
/** Thin clear glass: full-strength reflections added on top, darker greenish edges where the wall is seen edge on. */
function glassMaterial(): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({
    color: new Color('#0a1410'),
    roughness: 0.02,
    metalness: 0,
    ior: 1.47,
    specularIntensity: 1,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.6,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  m.blending = CustomBlending;
  m.blendSrc = OneFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
       float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);
       gl_FragColor.rgb += vec3(0.010, 0.030, 0.022) * fres;
       gl_FragColor.a = mix(0.035, 0.6, fres);`,
    );
  };
  m.customProgramCacheKey = () => 'pour-glass';
  return m;
}

function liquidMaterial(l: LiquidLook, thickness: number): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: new Color(l.color),
    transmission: 1,
    thickness,
    ior: l.ior,
    roughness: l.roughness,
    attenuationColor: new Color(l.attenuation),
    attenuationDistance: l.distance,
    // Dense, strongly coloured honey would read as near-black against the dark stage, so it carries a faint amber glow.
    emissive: new Color(l.density > 1200 ? l.attenuation : '#000000').multiplyScalar(0.32),
    specularIntensity: 1,
    envMapIntensity: 1.2,
  });
}

interface SurfaceUniforms {
  uTime: IUniform<number>;
  uAmp: IUniform<number>;
  uImpact: IUniform<Vector2>;
  uMen: IUniform<number>;
}

/** A liquid's top surface: a meniscus that climbs the glass, and rings spreading from where the stream lands. */
function surfaceMaterial(l: LiquidLook, u: SurfaceUniforms): MeshPhysicalMaterial {
  const m = liquidMaterial(l, 0.02);
  // The top surface glows faintly in the liquid's own colour so each layer's meniscus reads against the navy.
  m.emissive = new Color(l.color);
  m.emissiveIntensity = 0.45;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime; uniform float uAmp; uniform vec2 uImpact; uniform float uMen;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float rr = length(position.xz);
         vec2 dd = position.xz - uImpact;
         float rd = length(dd) + 1e-5;
         float ph = 700.0 * rd - 26.0 * uTime;
         float env = exp(-rd * 45.0);
         float wv = uAmp * sin(ph) * env;
         float dw = uAmp * (700.0 * cos(ph) - 45.0 * sin(ph)) * env;
         float sl = uAmp * 0.35 * sin(position.x * 140.0 + uTime * 4.0) * cos(position.z * 120.0 - uTime * 3.1);
         float me = uMen * exp(-(${RI.toFixed(4)} - rr) / 0.0016);
         vec2 gm = me / 0.0016 * position.xz / max(rr, 1e-5);
         vec2 gw = dw * dd / rd;
         float hDisp = wv + me + sl;
         vec3 objectNormal = normalize(vec3(-(gw.x + gm.x), 1.0, -(gw.y + gm.y)));`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.x, position.y + hDisp, position.z);');
  };
  m.customProgramCacheKey = () => 'pour-surface';
  return m;
}

interface StreamUniforms {
  uP0: IUniform<Vector3>;
  uP1: IUniform<Vector3>;
  uP2: IUniform<Vector3>;
  uR0: IUniform<number>;
  uTime: IUniform<number>;
}

/** The falling stream: a tube bent along a curve, narrowing as it speeds up, with a slight travelling wobble. */
function streamMaterial(u: StreamUniforms): MeshPhysicalMaterial {
  const m = liquidMaterial(LIQUIDS[1]!, 0.004);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uP0; uniform vec3 uP1; uniform vec3 uP2; uniform float uR0; uniform float uTime;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float sv = clamp(0.5 - position.y, 0.0, 1.0);
         vec3 cen = mix(mix(uP0, uP1, sv), mix(uP1, uP2, sv), sv);
         vec3 tg = normalize(2.0 * (1.0 - sv) * (uP1 - uP0) + 2.0 * sv * (uP2 - uP1));
         vec3 nA = normalize(cross(tg, vec3(0.0, 0.0, 1.0)));
         vec3 nB = cross(tg, nA);
         float an = atan(position.z, position.x);
         float drop = length(uP0 - uP2);
         float rad = uR0 * pow(1.0 + 22.0 * sv * drop / 0.1, -0.25);
         rad *= 1.0 + 0.07 * sin(sv * 46.0 - uTime * 24.0) + 0.03 * sin(an * 2.0 + sv * 30.0 - uTime * 17.0);
         cen += nA * 0.0006 * sin(sv * 13.0 - uTime * 9.0) * sv;
         vec3 objectNormal = cos(an) * nA + sin(an) * nB;
         vec3 offs = objectNormal * rad;`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = cen + offs;');
  };
  m.customProgramCacheKey = () => 'pour-stream';
  return m;
}

// ---- The scene ----
const LAYER_ORDER = [0, 1, 2]; // honey (densest) at the bottom, then water, then oil

function PourRig({ frame, reducedMotion }: Pick<Lab3DProps, 'frame' | 'reducedMotion'>) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    gl.localClippingEnabled = true;
    const exposure = gl.toneMappingExposure;
    gl.toneMappingExposure = 1.0;
    return () => {
      gl.toneMappingExposure = exposure;
    };
  }, [gl]);

  const res = useMemo(() => {
    const beakerGeo = new LatheGeometry(beakerProfile(RO, RI, H, BASE), 96);
    const flaskGeo = new LatheGeometry(beakerProfile(PRO, PRO - 0.0022, PH, 0.004), 80);
    flaskGeo.translate(0, -PH / 2, 0);
    const flaskLiquidGeo = new CylinderGeometry(PRO - 0.0026, PRO - 0.0026, PH - 0.006, 48);
    flaskLiquidGeo.translate(0, 0.0005, 0);
    const gradGeo = new CylinderGeometry(RO + 0.00015, RO + 0.00015, H, 64, 1, true, -0.75, 1.5);
    gradGeo.translate(0, H / 2, 0);
    const sideGeo = new CylinderGeometry(LIQ_R, LIQ_R, 1, 72, 1, true);
    sideGeo.translate(0, 0.5, 0);
    const topGeo = new RingGeometry(0.0004, LIQ_R, 96, 28);
    topGeo.rotateX(-Math.PI / 2);
    const streamGeo = new CylinderGeometry(1, 1, 1, 18, 64, true);
    const bubbleGeo = new SphereGeometry(1, 12, 8);
    const glass = glassMaterial();
    const gradTex = graduationTexture();
    const grad = new MeshStandardMaterial({ map: gradTex, transparent: true, roughness: 0.55, depthWrite: false, alphaTest: 0.02 });
    const sideMats = LIQUIDS.map((l) => liquidMaterial(l, LIQ_R * 2));
    const surfU: SurfaceUniforms[] = LIQUIDS.map(() => ({
      uTime: { value: 0 },
      uAmp: { value: 0 },
      uImpact: { value: new Vector2() },
      uMen: { value: 0.0016 },
    }));
    const topMats = LIQUIDS.map((l, i) => surfaceMaterial(l, surfU[i]!));
    const streamU: StreamUniforms = {
      uP0: { value: new Vector3() },
      uP1: { value: new Vector3() },
      uP2: { value: new Vector3() },
      uR0: { value: 0.003 },
      uTime: { value: 0 },
    };
    const streamMat = streamMaterial(streamU);
    const clip = new Plane(new Vector3(0, -1, 0), 0.1);
    const flaskLiquidMats = LIQUIDS.map((l) => {
      const m = liquidMaterial(l, 0.05);
      m.clippingPlanes = [clip];
      m.side = DoubleSide;
      return m;
    });
    const bubbleMat = new MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0,
      transparent: true,
      opacity: 0.55,
      envMapIntensity: 2.2,
      clearcoat: 1,
    });
    const ringGeo = new TorusGeometry(LIQ_R - 0.0004, 0.00045, 8, 120);
    const ringMat = new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.55, envMapIntensity: 2.5, depthWrite: false });
    const splashGeo = new TorusGeometry(0.0042, 0.0011, 10, 40);
    const causticTex = causticTexture();
    const causticGeo = new PlaneGeometry(1, 1);
    causticGeo.rotateX(-Math.PI / 2);
    const caustic = new MeshBasicMaterial({ map: causticTex, color: '#ffb340', transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.5 });
    const steel = new MeshStandardMaterial({ color: '#b9bec6', metalness: 1, roughness: 0.28 });
    const castIron = new MeshStandardMaterial({ color: '#2c3036', metalness: 0.4, roughness: 0.55 });
    const rubber = new MeshStandardMaterial({ color: '#1d1f22', roughness: 0.85 });
    const cork = new MeshStandardMaterial({ color: '#b08a5a', roughness: 0.95, side: DoubleSide });
    return {
      beakerGeo, flaskGeo, flaskLiquidGeo, gradGeo, sideGeo, topGeo, streamGeo, bubbleGeo,
      glass, grad, gradTex, sideMats, topMats, surfU, streamU, streamMat, clip, flaskLiquidMats, bubbleMat,
      steel, castIron, rubber, cork, ringGeo, ringMat, splashGeo, causticTex, causticGeo, caustic,
    };
  }, []);

  useEffect(
    () => () => {
      for (const v of Object.values(res)) {
        if (Array.isArray(v)) v.forEach((x) => (x as { dispose?: () => void }).dispose?.());
        else (v as { dispose?: () => void }).dispose?.();
      }
    },
    [res],
  );

  const sides = useRef<(Mesh | null)[]>([]);
  const tops = useRef<(Mesh | null)[]>([]);
  const labels = useRef<(Group | null)[]>([]);
  const labelEls = useRef<(HTMLDivElement | null)[]>([]);
  const flask = useRef<Group>(null);
  const flaskLiquid = useRef<(Mesh | null)[]>([]);
  const stream = useRef<Mesh>(null);
  const bubbles = useRef<InstancedMesh>(null);
  const causticMesh = useRef<Mesh>(null);
  const rings = useRef<(Mesh | null)[]>([]);
  const splash = useRef<Mesh>(null);
  const tmp = useMemo(() => ({ o: new Object3D(), v: new Vector3(), lip: new Vector3(), base: new Vector3() }), []);
  const smooth = useRef({ beta: 40, amp: 0 });

  const BUBBLES = 48;
  const seeds = useMemo(() => {
    const a = new Float32Array(BUBBLES * 4);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < BUBBLES; i++) {
      a[i * 4] = rnd();
      a[i * 4 + 1] = rnd();
      a[i * 4 + 2] = rnd();
      a[i * 4 + 3] = rnd();
    }
    return a;
  }, []);

  useFrame((_, dt) => {
    const { t, input, vars } = frame();
    const time = reducedMotion ? 0 : t;
    const vol = [vars.vHoney ?? 0, vars.vWater ?? 0, vars.vOil ?? 0];
    const rate = vars.rate ?? 0;
    const pouring = Math.round(vars.pouring ?? -1);
    const poured = vars.poured ?? 0;

    // Stack the layers densest first.
    let y = BASE;
    let topIndex = -1;
    let labelY = -1;
    for (const i of LAYER_ORDER) {
      const h = vol[i]! * ML_TO_M;
      const side = sides.current[i];
      const top = tops.current[i];
      const on = h > 0.0002;
      if (side) {
        side.visible = on;
        side.position.y = y;
        side.scale.y = Math.max(h, 1e-4);
      }
      if (top) {
        top.visible = on;
        top.position.y = y + h;
      }
      const lab = labels.current[i];
      const el = labelEls.current[i];
      labelY = Math.max(y + h / 2, labelY + 0.011);
      if (lab) lab.position.set(RO + 0.012, labelY, 0.004);
      const ring = rings.current[i];
      if (ring) {
        ring.visible = on;
        ring.position.y = y + h + 0.0012;
      }
      if (el) el.style.opacity = on ? '1' : '0';
      if (on) topIndex = i;
      y += h;
    }
    const surfaceY = y;
    if (causticMesh.current) {
      const fillH = surfaceY - BASE;
      res.caustic.opacity = Math.min(1, fillH / 0.03) * 0.55;
      res.caustic.color.set(vol[0]! > 0 ? '#ffa733' : vol[2]! > 0 ? '#ffd65a' : '#cfe9ff');
      causticMesh.current.visible = fillH > 0.001;
    }

    // Pouring beaker tilt: 25 degrees from vertical when the phone is level, about 86 degrees at full tilt.
    const target = 25 + Math.max(input, -15) * 1.35;
    const sm = smooth.current;
    sm.beta += (target - sm.beta) * Math.min(1, dt * 6);
    if (dt === 0 || reducedMotion) sm.beta = target;
    const beta = (sm.beta * Math.PI) / 180;
    if (flask.current) {
      flask.current.position.copy(PC);
      flask.current.rotation.set(0, 0, -beta);
    }
    const cb = Math.cos(beta);
    const sb = Math.sin(beta);
    // world position of a point (x, y) in the pouring beaker's frame
    const wx = (x: number, y: number) => PC.x + x * cb + y * sb;
    const wy = (x: number, y: number) => PC.y - x * sb + y * cb;
    const lipX = wx(PRO + 0.0015, PH / 2);
    const lipY = wy(PRO + 0.0015, PH / 2);

    // Liquid left in the flask: the portion of the liquid now pouring (or next in line), level kept horizontal.
    const portion = poured >= 300 ? -1 : (Math.round(vars.first ?? 0) + Math.floor(poured / 100)) % 3;
    const remain = poured >= 300 ? 0 : 1 - (poured % 100) / 100;
    // Lowest point of the flask interior in world space.
    const lowY = Math.min(wy(PRO, -PH / 2), wy(-PRO, -PH / 2), wy(PRO, PH / 2), wy(-PRO, PH / 2));
    // While pouring the surface sits at the lip; it sinks towards the lowest corner as the portion drains.
    const cap = rate > 0 ? lipY + 0.0015 : lipY - 0.004;
    const level = Math.min(cap, lowY + 0.002 + remain * Math.max(0.004, cap - lowY) * 1.15);
    res.clip.constant = level;
    for (let i = 0; i < 3; i++) {
      const m = flaskLiquid.current[i];
      if (m) m.visible = i === portion && remain > 0.01;
    }

    // Stream from the lip to the surface.
    const st = stream.current;
    if (st) {
      const on = pouring >= 0 && rate > 0;
      st.visible = on;
      if (on) {
        const q = rate * 1e-6; // m³/s
        const v0 = 0.25;
        const r0 = Math.min(0.0045, Math.sqrt(q / (Math.PI * v0)));
        const u = res.streamU;
        tmp.lip.set(lipX + 0.001, lipY - 0.001, 0);
        u.uP0.value.copy(tmp.lip);
        u.uP1.value.set(tmp.lip.x + 0.006, tmp.lip.y - 0.012, 0);
        u.uP2.value.set(tmp.lip.x + 0.008, surfaceY - 0.002, 0);
        u.uR0.value = r0;
        u.uTime.value = time;
        const lm = LIQUIDS[pouring]!;
        const sm2 = res.streamMat;
        sm2.color.set(lm.color);
        sm2.attenuationColor.set(lm.attenuation);
        sm2.attenuationDistance = lm.distance * 0.3;
        sm2.emissive.set(lm.density > 1200 ? lm.attenuation : '#000000').multiplyScalar(0.4);
        sm2.ior = lm.ior;
      }
    }

    const sp = splash.current;
    if (sp) {
      const on = pouring >= 0 && rate > 0 && st?.visible === true;
      sp.visible = on;
      if (on) {
        const k = 1 + 0.18 * Math.sin(time * 31) + 0.1 * Math.sin(time * 17.3);
        sp.position.set(lipX + 0.009, surfaceY + 0.0006, 0);
        sp.scale.set(k, k, 1 + 0.5 * Math.sin(time * 23));
      }
    }

    // Ripples where the stream lands.
    const ampTarget = pouring >= 0 && rate > 0 ? Math.min(0.0007, 0.00012 + rate * 0.00002) * (pouring === 0 ? 0.35 : 1) : 0;
    sm.amp += (ampTarget - sm.amp) * Math.min(1, dt * 3);
    if (dt === 0) sm.amp = ampTarget;
    for (let i = 0; i < 3; i++) {
      const u = res.surfU[i]!;
      u.uTime.value = time;
      u.uAmp.value = i === topIndex ? sm.amp : 0;
      u.uImpact.value.set(lipX + 0.009, 0);
      u.uMen.value = i === topIndex ? 0.0018 : 0.0009;
    }

    // Bubbles: air dragged down by the stream, rising briefly after the pour.
    const bm = bubbles.current;
    if (bm) {
      const sinceFull = rate > 0 ? t - 300 / rate : 1e9;
      const active = pouring >= 0 ? 1 : sinceFull >= 0 && sinceFull < 6 ? 1 - sinceFull / 6 : 0;
      const depth = surfaceY - BASE;
      for (let i = 0; i < BUBBLES; i++) {
        const a = seeds[i * 4]!;
        const b = seeds[i * 4 + 1]!;
        const c = seeds[i * 4 + 2]!;
        const d = seeds[i * 4 + 3]!;
        const show = active > 0 && depth > 0.004 && d < active;
        if (!show) {
          tmp.o.scale.setScalar(0);
        } else {
          const speed = 0.012 + 0.02 * c;
          const ph = (time * speed + a * depth) % depth;
          const yy = BASE + ph;
          // honey traps bubbles: they rise slowly and only above it
          const rr = Math.sqrt(b) * (LIQ_R - 0.004);
          const th = d * 40 + time * 0.3;
          tmp.o.position.set(Math.cos(th) * rr * 0.6 + lipX * 0.4, yy, Math.sin(th) * rr);
          tmp.o.scale.setScalar(0.00035 + 0.0008 * c);
        }
        tmp.o.updateMatrix();
        bm.setMatrixAt(i, tmp.o.matrix);
      }
      bm.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Beaker */}
      <mesh geometry={res.beakerGeo} material={res.glass} renderOrder={5} />
      {/* A faint blue glow on the rim of the glass and a holographic ring on the floor under the beaker. */}
      <mesh position={[0, H, 0]} rotation-x={Math.PI / 2} renderOrder={6}>
        <torusGeometry args={[RO - 0.0011, 0.00045, 8, 96]} />
        <meshBasicMaterial color={[0.7, 1.1, 2.8]} toneMapped={false} transparent opacity={0.8} />
      </mesh>
      <HoloRing position={[0, 0.0006, 0]} radius={RO * 1.55} width={0.0012} color="#5b8cff" intensity={1.2} pulse reducedMotion={reducedMotion} />
      <mesh geometry={res.gradGeo} material={res.grad} renderOrder={6} />

      {/* Liquid layers */}
      {LIQUIDS.map((l, i) => (
        <group key={l.name}>
          <mesh ref={(m) => (sides.current[i] = m)} geometry={res.sideGeo} material={res.sideMats[i]} visible={false} />
          <mesh ref={(m) => (tops.current[i] = m)} geometry={res.topGeo} material={res.topMats[i]} visible={false} />
          <group ref={(g) => (labels.current[i] = g)}>
            <Html center={false} style={{ pointerEvents: 'none', transform: 'translate(0, -50%)' }} zIndexRange={[10, 0]}>
              <div
                ref={(el) => (labelEls.current[i] = el)}
                style={{
                  opacity: 0,
                  transition: 'opacity 0.3s',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  whiteSpace: 'nowrap',
                  font: '500 12px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif',
                  color: '#e6eeff',
                }}
              >
                <span style={{ width: 28, height: 1, background: 'rgba(160,190,255,0.55)' }} />
                <span
                  style={{
                    padding: '4px 8px',
                    borderRadius: 999,
                    background: 'rgba(8,14,32,0.72)',
                    border: '1px solid rgba(120,160,255,0.28)',
                    borderLeft: `3px solid ${l.label}`,
                  }}
                >
                  <b style={{ fontWeight: 600 }}>{l.name}</b>
                  <span style={{ color: '#a9b8d6' }}> {l.density} kg/m³</span>
                </span>
              </div>
            </Html>
          </group>
        </group>
      ))}

      {/* Meniscus highlight where each layer meets the glass */}
      {LIQUIDS.map((l, i) => (
        <mesh key={l.name} ref={(m) => (rings.current[i] = m)} geometry={res.ringGeo} material={res.ringMat} rotation={[Math.PI / 2, 0, 0]} visible={false} />
      ))}
      <mesh ref={splash} geometry={res.splashGeo} material={res.streamMat} rotation={[Math.PI / 2, 0, 0]} visible={false} />

      {/* Stream */}
      <mesh ref={stream} geometry={res.streamGeo} material={res.streamMat} frustumCulled={false} visible={false} />

      {/* Bubbles */}
      <instancedMesh ref={bubbles} args={[res.bubbleGeo, res.bubbleMat, BUBBLES]} frustumCulled={false} />

      {/* Pouring beaker, turning with its clamp about the clamp arm */}
      <group ref={flask} position={PC.toArray()}>
        <mesh geometry={res.flaskGeo} material={res.glass} renderOrder={5} />
        {LIQUIDS.map((l, i) => (
          <mesh key={l.name} ref={(m) => (flaskLiquid.current[i] = m)} geometry={res.flaskLiquidGeo} material={res.flaskLiquidMats[i]} visible={false} />
        ))}
        {/* ring clamp around the outside of the wall: a cork lining inside a steel band */}
        <mesh material={res.cork}>
          <cylinderGeometry args={[PRO + 0.0009, PRO + 0.0009, 0.014, 64, 1, true]} />
        </mesh>
        <mesh material={res.steel} castShadow>
          <cylinderGeometry args={[PRO + 0.0022, PRO + 0.0022, 0.01, 64, 1, true]} />
        </mesh>
        <mesh position={[0, 0, -(PRO + 0.0045)]} material={res.steel}>
          <boxGeometry args={[0.012, 0.012, 0.005]} />
        </mesh>
      </group>
      {/* Clamp arm along the pivot axis, into the boss on the stand rod */}
      <mesh position={[PC.x, PC.y, (STAND_Z - ARM_END) / 2]} rotation={[Math.PI / 2, 0, 0]} material={res.steel} castShadow>
        <cylinderGeometry args={[0.0042, 0.0042, ARM_END - STAND_Z, 16]} />
      </mesh>
      <group position={[PC.x, 0, STAND_Z]}>
        <mesh position={[0, 0.19, 0]} material={res.steel} castShadow>
          <cylinderGeometry args={[0.006, 0.006, 0.38, 24]} />
        </mesh>
        <mesh position={[0, PC.y, 0]} material={res.castIron} castShadow>
          <boxGeometry args={[0.026, 0.026, 0.026]} />
        </mesh>
        <mesh position={[-0.075, 0.006, -0.03]} material={res.castIron} castShadow receiveShadow>
          <boxGeometry args={[0.11, 0.012, 0.16]} />
        </mesh>
      </group>

      {/* Light focused by the filled beaker onto the bench */}
      <mesh ref={causticMesh} geometry={res.causticGeo} material={res.caustic} position={[-0.05, 0.0012, -0.055]} rotation={[0, Math.atan2(-0.65, -0.76), 0]} scale={[0.07, 1, 0.12]} />

    </group>
  );
}

export default function PourScene({ frame, reducedMotion }: Lab3DProps) {
  return (
    <Stage camera={[0.075, 0.15, 0.49]} target={[-0.02, 0.118, 0]} fov={29} reducedMotion={reducedMotion} floorY={0} gridCell={0.02}>
      <RimLight />
      <PourRig frame={frame} reducedMotion={reducedMotion} />
    </Stage>
  );
}
