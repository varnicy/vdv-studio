import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { getChapter, type ChapterId } from '../data/islands';
import { getPalette, type StudioPalette, type ThemeId } from '../data/palettes';
import { soundEngine } from '../audio/soundEngine';
import { FilmPost } from './FilmPost';
import { IS_MOBILE_OR_TOUCH } from './perf';

CameraControls.install({ THREE });

export interface RelicInfo {
  id: number;
  name: string;
  found: boolean;
}

export interface WorldCallbacks {
  onChapterChange: (id: ChapterId) => void;
  onDetectorUpdate: (active: boolean, signal: number, foundCount: number, totalCount: number, lastRelic?: string) => void;
}

interface BuriedRelic {
  id: number;
  name: string;
  worldPos: THREE.Vector3;
  found: boolean;
  revealAnim: number;
  mesh: THREE.Group;
  ring: THREE.Mesh;
}

interface ParticleBurst {
  points: THREE.Points;
  velocities: Float32Array;
  life: number;
  maxLife: number;
}

interface Seabird {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
  center: THREE.Vector3;
  rx: number;
  rz: number;
  height: number;
  speed: number;
  phase: number;
  flapRate: number;
}

const MAX_RIPPLES = 12;
const RELIC_NAMES = [
  'BRASS COMPASS',
  'SUNKEN DOUBLOON',
  'SEA-GLASS CORE',
  'SIGNAL KEYCAP',
  "CAPTAIN'S MEDALLION",
];

// Island centers (x, z, radius) for analytical shoreline foam + lagoon glow in the ocean shader
const ISLAND_DEFS: { id: ChapterId; x: number; z: number; r: number }[] = [
  { id: 'shore-sweeper', x: -1.4, z: 3.2, r: 3.35 },
  { id: 'project-02', x: -7.4, z: -2.6, r: 2.85 },
  { id: 'studio', x: 6.4, z: -1.4, r: 2.95 },
  { id: 'studio', x: 9.8, z: -0.2, r: 1.55 }, // Twin side stack connected by cable bridge
];

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function fbm2(x: number, z: number): number {
  const sample = (px: number, pz: number): number => {
    const ix = Math.floor(px);
    const iz = Math.floor(pz);
    const fx = px - ix;
    const fz = pz - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz);
    const b = hash2(ix + 1, iz);
    const c = hash2(ix, iz + 1);
    const d = hash2(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };
  return sample(x, z) * 0.62 + sample(x * 2.07 + 7.3, z * 2.07 - 4.1) * 0.28 + sample(x * 4.13 - 2.9, z * 4.13 + 5.6) * 0.1;
}

export class BasaltWorld {
  private container: HTMLElement;
  private callbacks: WorldCallbacks;

  private renderer: THREE.WebGLRenderer;
  private hdrRT: THREE.WebGLRenderTarget;
  private post: FilmPost;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: CameraControls;
  private raycaster = new THREE.Raycaster();

  private theme: ThemeId = 'dusk';
  private activeChapter: ChapterId = 'overview';

  // Lighting
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private lanternPoint: THREE.PointLight;

  // Shaders & Animated Scene Refs
  private skyMat!: THREE.ShaderMaterial;
  private oceanMat!: THREE.ShaderMaterial;
  private oceanMesh!: THREE.Mesh;
  private waterfallMat!: THREE.ShaderMaterial;
  private beamMat!: THREE.ShaderMaterial;
  private beamPivot!: THREE.Group;
  private turbineBlades!: THREE.Group;
  private turbineBoost = 0;
  private harborPulseRings: { mesh: THREE.Mesh; life: number }[] = [];
  private sonarWaveMesh!: THREE.Mesh;
  private sonarWaveLife = 0;

  // Dynamic materials updated on theme switch
  private archLightMat!: THREE.MeshStandardMaterial;
  private archDarkMat!: THREE.MeshStandardMaterial;
  private vermilionMat!: THREE.MeshStandardMaterial;
  private windowMat!: THREE.MeshStandardMaterial;
  private brassMat!: THREE.MeshStandardMaterial;
  private beachMat!: THREE.MeshStandardMaterial;
  private motesMat!: THREE.ShaderMaterial;
  private basaltMesh!: THREE.InstancedMesh;
  private basaltMeta: { kind: 'wet' | 'mid' | 'top' | 'moss' | 'sand'; shade: number }[] = [];

  // Interactive Shore Sweeper Beach & Relics
  private beachHitMesh!: THREE.Mesh;
  private detectorRing!: THREE.Group;
  private detectorMat!: THREE.MeshBasicMaterial;
  private detectorOuterMat!: THREE.MeshBasicMaterial;
  private relics: BuriedRelic[] = [];
  private bursts: ParticleBurst[] = [];
  private lastPingTime = 0;
  private detectorSignal = 0;
  private detectorActive = false;
  private lastFoundRelicName = '';

  // Island click targets
  private islandHitMeshes: { mesh: THREE.Mesh; chapter: ChapterId }[] = [];
  private buoys: { mesh: THREE.Object3D; baseY: number; phase: number }[] = [];
  private seabirds: Seabird[] = [];

  // Interactive Ocean Ripples (x, z, startTime, strength)
  private ripples: THREE.Vector4[] = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0));
  private rippleCursor = 0;
  private lastTrailRipple = 0;

  // Pointer & Mouse Parallax
  private pointerNdc = new THREE.Vector2(0, 0);
  private pointerDownClient = new THREE.Vector2();
  private pointerDownTime = 0;
  private isDragging = false;

  // Loop
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private tmpColor = new THREE.Color();

  constructor(container: HTMLElement, callbacks: WorldCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const pal = getPalette(this.theme);
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, IS_MOBILE_OR_TOUCH ? 1.25 : 1.5);
    const pw = Math.max(1, Math.floor(w * dpr));
    const ph = Math.max(1, Math.floor(h * dpr));

    // 1. High-Performance Linear HDR Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    container.appendChild(this.renderer.domElement);

    this.hdrRT = new THREE.WebGLRenderTarget(pw, ph, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: 0,
    });
    this.post = new FilmPost(this.renderer, pw, ph);

    // 2. Scene & Atmospheric Exponential Fog
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(pal.fogColor, pal.fogDensity);

    // 3. Camera & Smooth Spring-Damped Controls
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 240);
    this.controls = new CameraControls(this.camera, this.renderer.domElement);
    this.controls.smoothTime = 0.42;
    this.controls.draggingSmoothTime = 0.14;
    this.controls.minDistance = 4.6;
    this.controls.maxDistance = 30;
    this.controls.minPolarAngle = 0.36;
    this.controls.maxPolarAngle = Math.PI * 0.475;
    this.controls.dollySpeed = 0.6;
    this.controls.truckSpeed = 0.8;

    // 4. Sculpted Three-Point Coastal Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, pal.hemiIntensity);
    this.scene.add(this.hemiLight);

    const sunVec = new THREE.Vector3(...pal.sunDir).normalize();
    this.keyLight = new THREE.DirectionalLight(pal.keyColor, pal.keyIntensity);
    this.keyLight.position.copy(sunVec).multiplyScalar(32);
    this.keyLight.position.y = Math.max(8, this.keyLight.position.y);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 64;
    const d = 15;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);

    // Teal/seafoam coastal bounce rim light from the opposite horizon
    this.rimLight = new THREE.DirectionalLight(pal.rimColor, pal.rimIntensity);
    this.rimLight.position.set(-14, 7, 16);
    this.scene.add(this.rimLight);

    // Warm lighthouse lantern glow light
    this.lanternPoint = new THREE.PointLight(pal.windowGlow, 3.2, 11, 1.6);
    this.lanternPoint.position.set(-2.3, 4.15, 2.35);
    this.scene.add(this.lanternPoint);

    // 5. Build Shared Materials & World Geometry
    this.initMaterials(pal);
    this.buildSkyDome(pal);
    this.buildStylizedOcean(pal);
    this.buildBasaltArchipelago(pal);
    this.buildShoreSweeperLandmarks(pal);
    this.buildProject02Landmarks();
    this.buildStudioHarborLandmarks();
    this.buildAtmosphericMotes(pal);
    this.buildSeabirds();

    this.applyTheme(this.theme);
    this.goToChapter('overview', true);
    this.renderer.shadowMap.needsUpdate = true;

    this.bindEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private initMaterials(pal: StudioPalette): void {
    this.archLightMat = new THREE.MeshStandardMaterial({
      color: pal.architectureLight,
      roughness: 0.62,
      metalness: 0.06,
      flatShading: true,
    });
    this.archDarkMat = new THREE.MeshStandardMaterial({
      color: pal.architectureDark,
      roughness: 0.48,
      metalness: 0.35,
      flatShading: true,
    });
    this.vermilionMat = new THREE.MeshStandardMaterial({
      color: pal.accentVermilion,
      roughness: 0.42,
      metalness: 0.08,
      flatShading: true,
    });
    this.windowMat = new THREE.MeshStandardMaterial({
      color: pal.windowGlow,
      emissive: pal.windowGlow,
      emissiveIntensity: pal.windowIntensity,
      roughness: 0.15,
      toneMapped: false,
    });
    this.brassMat = new THREE.MeshStandardMaterial({
      color: '#F2B84B',
      emissive: '#B86A14',
      emissiveIntensity: 0.35,
      roughness: 0.24,
      metalness: 0.85,
    });
    this.beachMat = new THREE.MeshStandardMaterial({
      color: pal.sandLight,
      roughness: 0.86,
      metalness: 0.02,
      flatShading: false,
    });
  }

  /** 1. Monumental Atmospheric Sky Dome + Glowing Sun/Moon Disk + Painterly Clouds + Stars */
  private buildSkyDome(pal: StudioPalette): void {
    const geo = new THREE.SphereGeometry(160, 40, 24);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uZenith: { value: new THREE.Color(pal.skyZenith) },
        uMid: { value: new THREE.Color(pal.skyMid) },
        uHorizon: { value: new THREE.Color(pal.skyHorizon) },
        uSunColor: { value: new THREE.Color(pal.sunColor) },
        uSunCore: { value: new THREE.Color(pal.sunCore) },
        uSunDir: { value: new THREE.Vector3(...pal.sunDir).normalize() },
        uStarOpacity: { value: pal.starOpacity },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uSunCore;
        uniform vec3 uSunDir;
        uniform float uStarOpacity;
        varying vec3 vDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = m * p * 2.05;
            a *= 0.48;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);

          // 3-stop monumental gradient
          vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
          sky = mix(sky, uZenith, smoothstep(0.22, 0.85, h));

          // Sun / Moon atmospheric scattering + crisp iconic disk
          vec3 sDir = normalize(uSunDir);
          float sunDot = max(dot(d, sDir), 0.0);
          float wideGlow = pow(sunDot, 5.0) * 0.42;
          float tightHalo = pow(sunDot, 42.0) * 0.95;
          float disk = smoothstep(0.9942, 0.9958, sunDot);

          sky += uSunColor * wideGlow * (1.0 - h * 0.55);
          sky += uSunColor * tightHalo;
          sky = mix(sky, uSunCore * 2.1, disk);

          // Stylized painterly cloud bands lit by the sun
          if (d.y > 0.015) {
            vec2 cloudUv = d.xz / (d.y + 0.22) * 1.15;
            cloudUv.x += uTime * 0.012;
            float c1 = fbm(cloudUv * vec2(0.85, 1.45));
            float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.008, 0.0));
            float cloudMask = smoothstep(0.47, 0.78, c1 * 0.75 + c2 * 0.25);
            cloudMask *= smoothstep(0.015, 0.16, d.y) * (1.0 - smoothstep(0.45, 0.92, d.y));
            vec3 cloudDark = mix(uMid, uZenith, 0.35);
            vec3 cloudLit = mix(uHorizon, uSunCore, 0.55 + 0.45 * pow(sunDot, 3.0));
            vec3 cloudCol = mix(cloudDark, cloudLit, smoothstep(0.32, 0.72, c2 + pow(sunDot, 2.0) * 0.45));
            sky = mix(sky, cloudCol, cloudMask * 0.52);
          }

          // Crisp twinkling starfield in Dusk & Night
          if (uStarOpacity > 0.01 && d.y > 0.06) {
            vec2 starUv = floor(d.xz / (d.y + 0.18) * 120.0);
            float rnd = hash21(starUv);
            if (rnd > 0.992) {
              float twinkle = 0.55 + 0.45 * sin(uTime * (2.2 + rnd * 4.0) + rnd * 62.8);
              float elevFade = smoothstep(0.08, 0.35, d.y);
              sky += vec3(0.85, 0.94, 1.0) * twinkle * elevFade * uStarOpacity * 1.4;
            }
          }

          // Smooth horizon mist band
          float horBand = 1.0 - smoothstep(0.0, 0.065, abs(d.y));
          sky = mix(sky, mix(uHorizon, uSunColor, pow(sunDot, 4.0) * 0.5), horBand * 0.55);

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    const skyMesh = new THREE.Mesh(geo, this.skyMat);
    skyMesh.frustumCulled = false;
    this.scene.add(skyMesh);
  }

  /** 2. Single-Pass Stylized Voronoi + Concentric Shoreline Foam + Interactive Cursor Ripple Ocean */
  private buildStylizedOcean(pal: StudioPalette): void {
    const geo = new THREE.PlaneGeometry(240, 240, 72, 72);
    geo.rotateX(-Math.PI / 2);

    const islandUniforms = ISLAND_DEFS.map((isl) => new THREE.Vector4(isl.x, isl.z, isl.r, 0));

    this.oceanMat = new THREE.ShaderMaterial({
      toneMapped: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(...pal.sunDir).normalize() },
        uDeepColor: { value: new THREE.Color(pal.oceanDeep) },
        uMidColor: { value: new THREE.Color(pal.oceanMid) },
        uShallowColor: { value: new THREE.Color(pal.oceanShallow) },
        uFoamColor: { value: new THREE.Color(pal.oceanFoam) },
        uGlowColor: { value: new THREE.Color(pal.oceanGlow) },
        uSunSpecColor: { value: new THREE.Color(pal.sunSpecColor) },
        uHorizonColor: { value: new THREE.Color(pal.skyHorizon) },
        uIslands: { value: islandUniforms },
        uRipples: { value: this.ripples },
      },
      vertexShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vWaveH;

        void main() {
          vec3 pos = (modelMatrix * vec4(position, 1.0)).xyz;
          float distAtten = 1.0 - smoothstep(20.0, 95.0, length(pos.xz));
          float w1 = sin(pos.x * 0.42 + pos.z * 0.28 + uTime * 1.25) * 0.095;
          float w2 = cos(pos.x * -0.31 + pos.z * 0.56 - uTime * 0.95) * 0.065;
          float w3 = sin((pos.x + pos.z) * 0.92 + uTime * 1.65) * 0.028;
          float h = (w1 + w2 + w3) * distAtten;
          pos.y += h;
          vWorldPos = pos;
          vWaveH = h;
          gl_Position = projectionMatrix * viewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uDeepColor;
        uniform vec3 uMidColor;
        uniform vec3 uShallowColor;
        uniform vec3 uFoamColor;
        uniform vec3 uGlowColor;
        uniform vec3 uSunSpecColor;
        uniform vec3 uHorizonColor;
        uniform vec4 uIslands[4];
        uniform vec4 uRipples[${MAX_RIPPLES}];

        varying vec3 vWorldPos;
        varying float vWaveH;

        vec2 hash22(vec2 p) {
          p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
          return fract(sin(p) * 43758.5453);
        }

        // Fast stylized Voronoi cellular distance for Wind-Waker / Sable sunlit caustic lace
        float voronoi(vec2 x, float t) {
          vec2 n = floor(x);
          vec2 f = fract(x);
          float md = 8.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 o = hash22(n + g);
              o = 0.5 + 0.45 * sin(t * 0.95 + 6.2831 * o);
              vec2 r = g + o - f;
              float d = dot(r, r);
              md = min(md, d);
            }
          }
          return sqrt(md);
        }

        void main() {
          vec2 p = vWorldPos.xz;
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);
          float dist = length(cameraPosition - vWorldPos);

          // 1. Per-pixel smooth analytic wave normal (zero polygon seams!)
          vec2 grad =
            vec2(0.42, 0.28) * cos(p.x * 0.42 + p.z * 0.28 + uTime * 1.25) * 0.14 +
            vec2(-0.31, 0.56) * -sin(p.x * -0.31 + p.z * 0.56 - uTime * 0.95) * 0.11 +
            vec2(0.85, -0.52) * cos(p.x * 1.35 - p.z * 0.85 + uTime * 1.85) * 0.055;

          // Interactive cursor wake & click ripples
          float rippleGlow = 0.0;
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rip = uRipples[i];
            float age = uTime - rip.z;
            if (age > 0.0 && age < 2.2 && rip.w > 0.01) {
              float t = age / 2.2;
              float radius = 0.18 + t * (2.6 + rip.w * 1.8);
              vec2 toP = p - rip.xy;
              float d = length(toP);
              float band = d - radius;
              float env = exp(-band * band * 14.0) * (1.0 - t) * (1.0 - t) * rip.w;
              if (d > 0.001) {
                grad += normalize(toP) * sin(band * 14.0) * env * 0.35;
              }
              float ring = smoothstep(0.11, 0.015, abs(band)) * (1.0 - t) * (1.0 - t) * rip.w;
              rippleGlow = max(rippleGlow, ring);
            }
          }

          vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
          float NoV = max(dot(N, V), 0.0);
          float fres = 0.04 + 0.96 * pow(1.0 - NoV, 4.2);

          // 2. Analytical Island Distance Field -> Turquoise Lagoons + Concentric Foam Rings!
          float minCoastDist = 99.0;
          for (int i = 0; i < 4; i++) {
            vec2 diff = p - uIslands[i].xy;
            float ang = atan(diff.y, diff.x);
            float organic = 1.0 + sin(ang * 3.0 + float(i) * 2.1) * 0.07 + cos(ang * 5.0 - float(i)) * 0.04;
            float d = length(diff) - uIslands[i].z * organic;
            minCoastDist = min(minCoastDist, d);
          }

          float shallowFactor = 1.0 - smoothstep(-0.2, 2.9, minCoastDist);
          vec3 waterCol = mix(uDeepColor, uMidColor, smoothstep(0.0, 0.55, fres) * 0.65 + 0.25);
          waterCol = mix(waterCol, uShallowColor, shallowFactor * 0.85);

          // Stylized Voronoi sunlit caustic shimmer in near/mid water
          float detailFade = 1.0 - smoothstep(14.0, 52.0, dist);
          if (detailFade > 0.02) {
            float vCell = voronoi(p * 0.65 + vec2(uTime * 0.14, -uTime * 0.09), uTime);
            float caustic = smoothstep(0.46, 0.88, vCell) * detailFade;
            waterCol += mix(uShallowColor, uGlowColor, 0.45) * caustic * (0.14 + shallowFactor * 0.26);
          }

          // 3. Crisp Animated Concentric Shoreline Foam Rings
          float shoreZone = 1.0 - smoothstep(0.0, 1.55, minCoastDist);
          float innerRim = 1.0 - smoothstep(-0.1, 0.26, minCoastDist);
          float ringWave = sin(minCoastDist * 8.5 - uTime * 2.4 + sin(p.x * 1.4 + p.z * 1.1) * 1.2);
          float concentric = smoothstep(0.72, 0.92, ringWave) * shoreZone * (1.0 - innerRim * 0.4);
          float foamMask = clamp(max(innerRim * 0.92, concentric * 0.68), 0.0, 1.0);

          // 4. Dramatic Shimmering Sun/Moon Reflection River + Sky Fresnel
          vec3 H = normalize(V + L);
          float specBroad = pow(max(dot(N, H), 0.0), 48.0) * 0.65;
          float specTight = pow(max(dot(N, H), 0.0), 380.0) * 2.4;
          vec3 skyRefl = mix(uMidColor, uHorizonColor, pow(1.0 - NoV, 2.2));
          waterCol = mix(waterCol, skyRefl, fres * 0.62);
          waterCol += uSunSpecColor * (specBroad + specTight);

          // Apply shoreline foam + glowing interactive cursor wakes
          waterCol = mix(waterCol, uFoamColor, foamMask * 0.88);
          waterCol += uGlowColor * rippleGlow * 1.15;

          // 5. Seamless Atmospheric Horizon Merge (matches SkyDome mist!)
          float fogAmt = smoothstep(26.0, 108.0, dist);
          vec3 sunHor = mix(uHorizonColor, uSunSpecColor, pow(max(dot(-V, L), 0.0), 4.0) * 0.45);
          waterCol = mix(waterCol, sunHor, fogAmt);

          gl_FragColor = vec4(waterCol, 1.0);
        }
      `,
    });

    this.oceanMesh = new THREE.Mesh(geo, this.oceanMat);
    this.oceanMesh.frustumCulled = false;
    this.scene.add(this.oceanMesh);
  }

  /** 3. Monumental Sculpted Hexagonal Basalt Sea-Stack Archipelago (1 InstancedMesh Draw Call!) */
  private buildBasaltArchipelago(pal: StudioPalette): void {
    const hexRadius = 0.295;
    const hexGeo = new THREE.CylinderGeometry(hexRadius * 0.96, hexRadius * 1.02, 1.0, 6);
    hexGeo.translate(0, 0.5, 0); // pivot at y=0 so scale.y sets exact column height

    const basaltMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.14,
      flatShading: true,
    });

    interface ColumnSpec {
      x: number;
      z: number;
      h: number;
      kind: 'wet' | 'mid' | 'top' | 'moss' | 'sand';
      shade: number;
    }

    const columns: ColumnSpec[] = [];
    const dx = hexRadius * 1.54;
    const dz = hexRadius * Math.sqrt(3) * 0.99;

    const addIslandColumns = (
      cx: number,
      cz: number,
      maxR: number,
      heightFn: (lx: number, lz: number, normR: number) => { h: number; kind: ColumnSpec['kind'] } | null,
    ): void => {
      const stepsX = Math.ceil(maxR / dx) + 2;
      const stepsZ = Math.ceil(maxR / dz) + 2;
      for (let ix = -stepsX; ix <= stepsX; ix++) {
        for (let iz = -stepsZ; iz <= stepsZ; iz++) {
          const lx = ix * dx;
          const lz = iz * dz + (Math.abs(ix) % 2 === 1 ? dz * 0.5 : 0);
          const dist = Math.hypot(lx, lz);
          const ang = Math.atan2(lz, lx);
          const organicR = maxR * (1 + Math.sin(ang * 3 + cx) * 0.08 + Math.cos(ang * 5 - cz) * 0.04);
          const normR = dist / organicR;
          if (normR > 1.04) continue;

          const res = heightFn(lx, lz, normR);
          if (!res || res.h <= -0.35) continue;

          // Subtle architectural basalt step quantization
          const stepH = Math.round(res.h * 5.2) / 5.2 + (hash2(ix + cx * 10, iz + cz * 10) - 0.5) * 0.08;
          columns.push({
            x: cx + lx,
            z: cz + lz,
            h: Math.max(0.18, stepH + 0.9), // sink base -0.9 below waterline
            kind: res.kind,
            shade: 0.86 + hash2(ix * 3.1, iz * 2.7) * 0.28,
          });
        }
      }
    };

    // Island 01: SHORE SWEEPER — Dramatic crescent basalt amphitheater wrapping a golden sandy cove
    addIslandColumns(-1.4, 3.2, 3.25, (lx, lz, normR) => {
      // Front-right crescent beach scoop (kept low for the smooth golden beach mesh!)
      const coveDist = Math.hypot(lx - 0.65, lz - 0.72);
      if (coveDist < 1.55 && normR < 0.92) {
        return { h: 0.08 + (1.55 - coveDist) * 0.08, kind: 'sand' };
      }
      // Sweeping basalt cliff ridge behind the beach (supports the lighthouse at [-0.9, -0.85])
      const ridge = Math.exp(-Math.pow(lx + 0.85, 2) * 0.55 - Math.pow(lz + 0.75, 2) * 0.55) * 2.15;
      const shoulder = Math.max(0, 1 - Math.pow(normR, 2.2)) * 0.95;
      const n = (fbm2(lx * 0.9 + 2, lz * 0.9) - 0.5) * 0.45;
      const h = shoulder + ridge + n;
      const kind: ColumnSpec['kind'] = h > 1.75 ? 'moss' : h > 0.95 ? 'top' : h > 0.38 ? 'mid' : 'wet';
      return { h, kind };
    });

    // Island 02: PROJECT 02 (BASALT SPIRE) — Soaring stepped volcanic monolith
    addIslandColumns(-7.4, -2.6, 2.75, (lx, lz, normR) => {
      const spire = Math.exp(-(lx * lx + lz * lz) * 0.42) * 3.35;
      const terrace = Math.max(0, 1 - Math.pow(normR, 1.9)) * 1.15;
      const n = (fbm2(lx * 1.1 + 8, lz * 1.1) - 0.5) * 0.55;
      const h = terrace + spire + n;
      const kind: ColumnSpec['kind'] = h > 2.6 ? 'top' : h > 1.45 ? 'moss' : h > 0.45 ? 'mid' : 'wet';
      return { h, kind };
    });

    // Island 03: VDV STUDIO HARBOR — Stepped architectural basalt amphitheater
    addIslandColumns(6.4, -1.4, 2.8, (lx, lz, normR) => {
      const plateau = normR < 0.62 ? 1.15 : Math.max(0, 1 - Math.pow(normR, 2.5)) * 1.35;
      const backWall = lz < -0.5 ? Math.exp(-Math.pow(lx, 2) * 0.35 - Math.pow(lz + 1.35, 2) * 0.9) * 1.1 : 0;
      const h = plateau + backWall + (fbm2(lx * 0.8 + 4, lz * 0.8) - 0.5) * 0.24;
      const kind: ColumnSpec['kind'] = h > 1.45 ? 'top' : h > 0.85 ? 'mid' : 'wet';
      return { h, kind };
    });

    // Island 03B: Twin Side Sea-Stack (linked by cable bridge!)
    addIslandColumns(9.8, -0.2, 1.45, (lx, lz, normR) => {
      const peak = Math.exp(-(lx * lx + lz * lz) * 0.75) * 1.85;
      const base = Math.max(0, 1 - normR * normR) * 0.75;
      const h = base + peak;
      return { h, kind: h > 1.2 ? 'moss' : h > 0.45 ? 'mid' : 'wet' };
    });

    // Create single InstancedMesh for ALL ~1,200+ sculpted basalt columns!
    this.basaltMesh = new THREE.InstancedMesh(hexGeo, basaltMat, columns.length);
    this.basaltMesh.castShadow = true;
    this.basaltMesh.receiveShadow = true;

    const dummy = new THREE.Object3D();
    this.basaltMeta = [];
    for (let i = 0; i < columns.length; i++) {
      const c = columns[i];
      dummy.position.set(c.x, -0.9, c.z);
      dummy.scale.set(1, c.h, 1);
      dummy.rotation.y = 0;
      dummy.updateMatrix();
      this.basaltMesh.setMatrixAt(i, dummy.matrix);
      this.basaltMeta.push({ kind: c.kind, shade: c.shade });
    }
    this.basaltMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.basaltMesh);

    this.recolorBasaltColumns(pal);

    // Invisible click-target domes for each chapter island
    const hitTargets: { id: ChapterId; x: number; z: number; r: number }[] = [
      { id: 'shore-sweeper', x: -1.4, z: 3.2, r: 3.3 },
      { id: 'project-02', x: -7.4, z: -2.6, r: 2.9 },
      { id: 'studio', x: 6.8, z: -1.2, r: 3.3 },
    ];
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const ht of hitTargets) {
      const hitMesh = new THREE.Mesh(new THREE.CylinderGeometry(ht.r, ht.r, 4.5, 14), hitMat);
      hitMesh.position.set(ht.x, 1.8, ht.z);
      this.scene.add(hitMesh);
      this.islandHitMeshes.push({ mesh: hitMesh, chapter: ht.id });
    }
  }

  private recolorBasaltColumns(pal: StudioPalette): void {
    const cWet = new THREE.Color(pal.basaltWet);
    const cMid = new THREE.Color(pal.basaltMid);
    const cTop = new THREE.Color(pal.basaltTop);
    const cMoss = new THREE.Color(pal.mossColor);
    const cSand = new THREE.Color(pal.sandLight);

    for (let i = 0; i < this.basaltMeta.length; i++) {
      const m = this.basaltMeta[i];
      const base =
        m.kind === 'sand'
          ? cSand
          : m.kind === 'moss'
            ? cMoss
            : m.kind === 'top'
              ? cTop
              : m.kind === 'mid'
                ? cMid
                : cWet;
      this.tmpColor.copy(base).multiplyScalar(m.shade);
      this.basaltMesh.setColorAt(i, this.tmpColor);
    }
    if (this.basaltMesh.instanceColor) {
      this.basaltMesh.instanceColor.needsUpdate = true;
    }
  }

  /** 4. Shore Sweeper: Architectural Lighthouse, Volumetric Sweeping Beam, Golden Beach & Playable Buried Relics */
  private buildShoreSweeperLandmarks(pal: StudioPalette): void {
    const root = new THREE.Group();
    root.position.set(-1.4, 0, 3.2);
    this.scene.add(root);

    // A) Sculpted Smooth Golden Beach Cove (interactive metal-detector sweep surface!)
    const beachGeo = new THREE.CylinderGeometry(1.72, 2.05, 0.44, 32);
    const pos = beachGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const dist = Math.hypot(vx, vz);
        const dome = Math.max(0, 1 - (dist / 1.85) * (dist / 1.85)) * 0.24;
        pos.setY(i, y + dome);
      }
    }
    beachGeo.computeVertexNormals();
    this.beachHitMesh = new THREE.Mesh(beachGeo, this.beachMat);
    this.beachHitMesh.position.set(0.65, 0.04, 0.72);
    this.beachHitMesh.receiveShadow = true;
    root.add(this.beachHitMesh);

    // B) Monumental Architectural Octagonal Signal Lighthouse (at [-0.9, -0.85])
    const lh = new THREE.Group();
    lh.position.set(-0.9, 2.05, -0.85);
    root.add(lh);

    // Stepped plinth
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.4, 8), this.archDarkMat);
    plinth.position.y = 0.2;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    lh.add(plinth);

    // Alternating crisp architectural vermilion & bone bands
    const bandSpecs = [
      { y: 0.65, h: 0.52, rBot: 0.54, rTop: 0.49, mat: this.archLightMat },
      { y: 1.15, h: 0.48, rBot: 0.49, rTop: 0.44, mat: this.vermilionMat },
      { y: 1.61, h: 0.44, rBot: 0.44, rTop: 0.39, mat: this.archLightMat },
      { y: 2.03, h: 0.4, rBot: 0.39, rTop: 0.35, mat: this.vermilionMat },
    ];
    for (const b of bandSpecs) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(b.rTop, b.rBot, b.h, 8), b.mat);
      m.position.y = b.y;
      m.castShadow = true;
      m.receiveShadow = true;
      lh.add(m);
    }

    // Cantilevered gallery ring
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.42, 0.12, 8), this.archDarkMat);
    gallery.position.y = 2.29;
    gallery.castShadow = true;
    lh.add(gallery);

    // Glowing Fresnel lantern core
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.38, 8), this.windowMat);
    lantern.position.y = 2.54;
    lh.add(lantern);

    // Sleek faceted dark-metal cap + spire
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.32, 8), this.archDarkMat);
    cap.position.y = 2.89;
    cap.castShadow = true;
    lh.add(cap);
    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.36, 6), this.brassMat);
    finial.position.y = 3.18;
    lh.add(finial);

    // Volumetric Sweeping Lighthouse Light Beam (soft Fresnel + axial decay shader!)
    this.beamPivot = new THREE.Group();
    this.beamPivot.position.y = 2.54;
    lh.add(this.beamPivot);

    const beamGeo = new THREE.ConeGeometry(1.75, 11.5, 24, 1, true);
    beamGeo.translate(0, -5.75, 0);
    beamGeo.rotateZ(Math.PI / 2);
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        uColor: { value: new THREE.Color(pal.beamColor) },
        uOpacity: { value: pal.beamOpacity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.85);
          float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.65) * smoothstep(1.0, 0.92, vUv.y);
          float alpha = edge * axial * uOpacity;
          gl_FragColor = vec4(uColor * 1.45, alpha);
        }
      `,
    });

    const beamA = new THREE.Mesh(beamGeo, this.beamMat);
    beamA.raycast = () => {};
    const beamB = new THREE.Mesh(beamGeo, this.beamMat);
    beamB.rotation.y = Math.PI;
    beamB.raycast = () => {};
    this.beamPivot.add(beamA, beamB);

    // C) Sleek Cantilevered Timber Pier + Glowing Beacon Lamp
    const pier = new THREE.Group();
    pier.position.set(1.85, 0.24, 1.55);
    pier.rotation.y = -0.52;
    root.add(pier);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 1.75), this.archDarkMat);
    deck.castShadow = true;
    deck.receiveShadow = true;
    pier.add(deck);

    for (const pz of [-0.65, 0, 0.65]) {
      for (const px of [-0.26, 0.26]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.9, 6), this.archDarkMat);
        piling.position.set(px, -0.35, pz);
        pier.add(piling);
      }
    }
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.72, 6), this.archDarkMat);
    post.position.set(0.24, 0.36, 0.72);
    pier.add(post);
    const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), this.windowMat);
    lamp.position.set(0.24, 0.76, 0.72);
    pier.add(lamp);

    // Bobbing Harbor Signal Buoy
    const buoy = this.createSignalBuoy();
    buoy.position.set(-2.55, 0.0, 2.05);
    root.add(buoy);
    this.buoys.push({ mesh: buoy, baseY: 0.0, phase: 0.4 });

    // D) Live 3D Holographic Sonar Ring (tracks cursor across Shore Sweeper's sand!)
    this.detectorRing = new THREE.Group();
    this.detectorRing.visible = false;
    this.detectorMat = new THREE.MeshBasicMaterial({
      color: '#2CEAA3',
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.detectorOuterMat = new THREE.MeshBasicMaterial({
      color: '#2CEAA3',
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const innerGeo = new THREE.RingGeometry(0.18, 0.24, 32);
    innerGeo.rotateX(-Math.PI / 2);
    const outerGeo = new THREE.RingGeometry(0.38, 0.42, 36);
    outerGeo.rotateX(-Math.PI / 2);
    const innerMesh = new THREE.Mesh(innerGeo, this.detectorMat);
    const outerMesh = new THREE.Mesh(outerGeo, this.detectorOuterMat);
    innerMesh.raycast = () => {};
    outerMesh.raycast = () => {};
    this.detectorRing.add(innerMesh, outerMesh);
    this.scene.add(this.detectorRing);

    // Expanding Shore Sonar Pulse Wave (triggered by clicking PING SHORE SONAR)
    const waveGeo = new THREE.RingGeometry(0.88, 1.0, 48);
    waveGeo.rotateX(-Math.PI / 2);
    const waveMat = new THREE.MeshBasicMaterial({
      color: '#2CEAA3',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.sonarWaveMesh = new THREE.Mesh(waveGeo, waveMat);
    this.sonarWaveMesh.position.set(-0.75, 0.56, 3.92);
    this.sonarWaveMesh.raycast = () => {};
    this.scene.add(this.sonarWaveMesh);

    // E) 5 Buried Relics across Shore Sweeper's Golden Beach
    const relicCoords: [number, number][] = [
      [0.25, 0.45],
      [1.15, 0.32],
      [0.85, 1.28],
      [-0.08, 1.08],
      [1.42, 0.98],
    ];
    this.relics = relicCoords.map(([lx, lz], idx) => {
      const worldPos = new THREE.Vector3(-1.4 + lx, 0.48, 3.2 + lz);
      const meshGroup = new THREE.Group();
      meshGroup.position.copy(worldPos);
      meshGroup.visible = false;

      // Crisp sculptural relic gem/medallion
      const core = new THREE.Mesh(
        idx % 2 === 0 ? new THREE.OctahedronGeometry(0.16, 0) : new THREE.TorusGeometry(0.12, 0.045, 8, 18),
        this.brassMat,
      );
      core.castShadow = true;
      const halo = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), this.windowMat);
      meshGroup.add(core, halo);
      this.scene.add(meshGroup);

      const rGeo = new THREE.RingGeometry(0.16, 0.22, 24);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: '#FFB84D',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(rGeo, rMat);
      ring.position.set(worldPos.x, worldPos.y + 0.04, worldPos.z);
      ring.raycast = () => {};
      this.scene.add(ring);

      return {
        id: idx,
        name: RELIC_NAMES[idx],
        worldPos,
        found: false,
        revealAnim: 0,
        mesh: meshGroup,
        ring,
      };
    });
  }

  /** 5. Project 02 (Basalt Spire): Kinetic Wind Observatory + Luminous Cascading Waterfall */
  private buildProject02Landmarks(): void {
    const root = new THREE.Group();
    root.position.set(-7.4, 0, -2.6);
    this.scene.add(root);

    // Sleek hexagonal wind-observatory tower at the basalt summit
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 1.85, 6), this.archDarkMat);
    tower.position.set(0, 4.15, 0);
    tower.castShadow = true;
    root.add(tower);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.22, 6), this.vermilionMat);
    collar.position.set(0, 5.05, 0);
    root.add(collar);

    const dome = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), this.archLightMat);
    dome.position.set(0, 5.32, 0);
    root.add(dome);

    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), this.windowMat);
    beacon.position.set(0, 5.82, 0);
    root.add(beacon);

    // Sweeping 3-blade kinetic wind turbine
    this.turbineBlades = new THREE.Group();
    this.turbineBlades.position.set(0.36, 4.78, 0.22);
    this.turbineBlades.rotation.y = 0.55;
    root.add(this.turbineBlades);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 8), this.brassMat);
    hub.rotation.z = Math.PI / 2;
    this.turbineBlades.add(hub);

    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Group();
      arm.rotation.x = (i * Math.PI * 2) / 3;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.48, 0.14), this.archLightMat);
      blade.position.set(0.08, 0.78, 0);
      blade.castShadow = true;
      arm.add(blade);
      this.turbineBlades.add(arm);
    }

    // Animated Luminous Waterfall Ribbon cascading down the front basalt cliff
    const wfGeo = new THREE.PlaneGeometry(0.58, 3.2, 4, 16);
    const pos = wfGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = (1.6 - y) / 3.2; // 0 at top, 1 at bottom
      pos.setZ(i, Math.pow(t, 1.7) * 0.65);
    }
    wfGeo.computeVertexNormals();

    this.waterfallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#20D4C4') },
        uFoam: { value: new THREE.Color('#FFFFFF') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uFoam;
        varying vec2 vUv;
        void main() {
          float s1 = sin(vUv.x * 26.0 + sin(vUv.y * 12.0 + uTime * 5.0)) * 0.5 + 0.5;
          float s2 = sin(vUv.y * 22.0 + uTime * 7.5 + vUv.x * 8.0) * 0.5 + 0.5;
          float foam = smoothstep(0.45, 0.88, s1 * 0.6 + s2 * 0.4);
          float bottomMist = smoothstep(0.28, 0.0, vUv.y);
          float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
          vec3 col = mix(uColor, uFoam * 1.25, max(foam * 0.65, bottomMist));
          gl_FragColor = vec4(col, edgeFade * 0.88);
        }
      `,
    });

    const wfMesh = new THREE.Mesh(wfGeo, this.waterfallMat);
    wfMesh.position.set(0.95, 1.55, 1.08);
    wfMesh.rotation.y = 0.68;
    root.add(wfMesh);
  }

  /** 6. VDV Studio Harbor: Sculptural Architectural Monolith + 3D V·D·V Crest + Cable Footbridge */
  private buildStudioHarborLandmarks(): void {
    const root = new THREE.Group();
    root.position.set(6.4, 0, -1.4);
    this.scene.add(root);

    // Architectural stepped plinth
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.65, 0.32, 6), this.archDarkMat);
    base.position.set(0, 1.25, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);

    // Bold sculptural 3D V · D · V monolith letters (D in signature Signal Vermilion!)
    const letters = new THREE.Group();
    letters.position.set(0, 1.42, 0);
    letters.rotation.y = -0.45;
    root.add(letters);

    const makeV = (x: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.x = x;
      const left = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.96, 0.22), this.archLightMat);
      left.position.set(-0.2, 0.48, 0);
      left.rotation.z = 0.26;
      left.castShadow = true;
      const right = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.96, 0.22), this.archLightMat);
      right.position.set(0.2, 0.48, 0);
      right.rotation.z = -0.26;
      right.castShadow = true;
      g.add(left, right);
      return g;
    };

    const makeD = (): THREE.Group => {
      const g = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.98, 0.26), this.vermilionMat);
      stem.position.set(-0.22, 0.49, 0);
      stem.castShadow = true;
      const arc = new THREE.Mesh(
        new THREE.TorusGeometry(0.39, 0.105, 8, 16, Math.PI),
        this.vermilionMat,
      );
      arc.rotation.z = -Math.PI / 2;
      arc.position.set(-0.14, 0.49, 0);
      arc.castShadow = true;
      g.add(stem, arc);
      return g;
    };

    letters.add(makeV(-0.88), makeD(), makeV(0.88));

    // Twin harbor signal pillars
    for (const px of [-1.25, 1.25]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.72, 6), this.archDarkMat);
      pillar.position.set(px, 1.75, 0.65);
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), this.windowMat);
      orb.position.set(px, 2.2, 0.65);
      root.add(pillar, orb);
    }

    // Suspended cable-bridge linking main harbor stack to the twin sea-stack at (+3.4, +1.2)
    const bridgeStart = new THREE.Vector3(1.5, 1.0, 0.55);
    const bridgeEnd = new THREE.Vector3(2.85, 1.15, 1.02);
    const plankCount = 9;
    for (let i = 0; i < plankCount; i++) {
      const t = i / (plankCount - 1);
      const p = bridgeStart.clone().lerp(bridgeEnd, t);
      const sag = Math.sin(t * Math.PI) * -0.14;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.46), this.archDarkMat);
      plank.position.set(p.x, p.y + sag, p.z);
      plank.rotation.y = -0.34;
      plank.castShadow = true;
      root.add(plank);
    }

    // Bobbing harbor buoy
    const buoy = this.createSignalBuoy();
    buoy.position.set(-1.95, 0, 2.15);
    root.add(buoy);
    this.buoys.push({ mesh: buoy, baseY: 0, phase: 2.3 });
  }

  private createSignalBuoy(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.28, 8), this.vermilionMat);
    body.position.y = 0.06;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.42, 6), this.archDarkMat);
    mast.position.y = 0.38;
    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), this.windowMat);
    tip.position.y = 0.62;
    g.add(body, mast, tip);
    return g;
  }

  /** 7. Floating Atmospheric Ember / Sea-Mist Motes (1 Points Draw Call!) */
  private buildAtmosphericMotes(pal: StudioPalette): void {
    const count = IS_MOBILE_OR_TOUCH ? 70 : 130;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 26;
      positions[i * 3 + 1] = 0.4 + Math.random() * 6.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 20;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.motesMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(pal.oceanGlow) },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.y += sin(uTime * 0.65 + aPhase) * 0.42;
          p.x += cos(uTime * 0.35 + aPhase * 1.3) * 0.35;
          vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(24.0 / max(-mvPos.z, 1.0), 1.5, 5.5);
          vAlpha = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 1.4 + aPhase * 2.0));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.05, d) * vAlpha * 0.72;
          gl_FragColor = vec4(uColor * 1.35, a);
        }
      `,
    });

    const pts = new THREE.Points(geo, this.motesMat);
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  /** 8. Stylized Soaring Seabirds */
  private buildSeabirds(): void {
    const wingGeo = new THREE.PlaneGeometry(0.32, 0.11);
    const birdMat = new THREE.MeshBasicMaterial({ color: '#FFF7EC', side: THREE.DoubleSide });

    const configs = [
      { cx: -1.4, cy: 5.4, cz: 3.2, rx: 3.8, rz: 2.9, speed: 0.42, phase: 0.2 },
      { cx: -1.4, cy: 5.9, cz: 3.2, rx: 4.3, rz: 3.4, speed: 0.38, phase: 1.1 },
      { cx: -7.4, cy: 6.4, cz: -2.6, rx: 3.2, rz: 2.6, speed: 0.45, phase: 2.7 },
      { cx: 6.4, cy: 4.8, cz: -1.4, rx: 3.6, rz: 2.9, speed: 0.4, phase: 4.4 },
    ];

    for (const c of configs) {
      const group = new THREE.Group();
      const leftPivot = new THREE.Group();
      const rightPivot = new THREE.Group();
      const lw = new THREE.Mesh(wingGeo, birdMat);
      lw.position.x = -0.16;
      lw.rotation.x = -Math.PI / 2;
      const rw = new THREE.Mesh(wingGeo, birdMat);
      rw.position.x = 0.16;
      rw.rotation.x = -Math.PI / 2;
      leftPivot.add(lw);
      rightPivot.add(rw);
      group.add(leftPivot, rightPivot);
      this.scene.add(group);

      this.seabirds.push({
        group,
        leftWing: leftPivot,
        rightWing: rightPivot,
        center: new THREE.Vector3(c.cx, c.cy, c.cz),
        rx: c.rx,
        rz: c.rz,
        height: c.cy,
        speed: c.speed,
        phase: c.phase,
        flapRate: 5.4 + (c.phase % 1.2),
      });
    }
  }

  /* ==========================================================================
     PUBLIC INTERACTION & THEME CONTROLS
     ========================================================================== */

  public setTheme(theme: ThemeId): void {
    this.theme = theme;
    this.applyTheme(theme);
  }

  private applyTheme(theme: ThemeId): void {
    const pal = getPalette(theme);
    const sunDir = new THREE.Vector3(...pal.sunDir).normalize();

    // Fog
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(pal.fogColor);
      this.scene.fog.density = pal.fogDensity;
    }

    // Sky Dome
    this.skyMat.uniforms.uZenith.value.set(pal.skyZenith);
    this.skyMat.uniforms.uMid.value.set(pal.skyMid);
    this.skyMat.uniforms.uHorizon.value.set(pal.skyHorizon);
    this.skyMat.uniforms.uSunColor.value.set(pal.sunColor);
    this.skyMat.uniforms.uSunCore.value.set(pal.sunCore);
    this.skyMat.uniforms.uSunDir.value.copy(sunDir);
    this.skyMat.uniforms.uStarOpacity.value = pal.starOpacity;

    // Ocean
    this.oceanMat.uniforms.uSunDir.value.copy(sunDir);
    this.oceanMat.uniforms.uDeepColor.value.set(pal.oceanDeep);
    this.oceanMat.uniforms.uMidColor.value.set(pal.oceanMid);
    this.oceanMat.uniforms.uShallowColor.value.set(pal.oceanShallow);
    this.oceanMat.uniforms.uFoamColor.value.set(pal.oceanFoam);
    this.oceanMat.uniforms.uGlowColor.value.set(pal.oceanGlow);
    this.oceanMat.uniforms.uSunSpecColor.value.set(pal.sunSpecColor);
    this.oceanMat.uniforms.uHorizonColor.value.set(pal.skyHorizon);

    // Materials & Basalt Columns
    this.archLightMat.color.set(pal.architectureLight);
    this.archDarkMat.color.set(pal.architectureDark);
    this.vermilionMat.color.set(pal.accentVermilion);
    this.windowMat.color.set(pal.windowGlow);
    this.windowMat.emissive.set(pal.windowGlow);
    this.windowMat.emissiveIntensity = pal.windowIntensity;
    this.beachMat.color.set(pal.sandLight);
    this.motesMat.uniforms.uColor.value.set(pal.oceanGlow);
    this.recolorBasaltColumns(pal);

    // Lighthouse volumetric beam (hidden in bright Day, dramatic in Dusk & Night!)
    this.beamMat.uniforms.uColor.value.set(pal.beamColor);
    this.beamMat.uniforms.uOpacity.value = pal.beamOpacity;
    this.beamPivot.visible = pal.beamOpacity > 0.01;

    // Lighting
    this.hemiLight.color.set(pal.hemiSky);
    this.hemiLight.groundColor.set(pal.hemiGround);
    this.hemiLight.intensity = pal.hemiIntensity;
    this.keyLight.color.set(pal.keyColor);
    this.keyLight.intensity = pal.keyIntensity;
    this.keyLight.position.copy(sunDir).multiplyScalar(32);
    this.keyLight.position.y = Math.max(8, this.keyLight.position.y);
    this.rimLight.color.set(pal.rimColor);
    this.rimLight.intensity = pal.rimIntensity;
    this.lanternPoint.color.set(pal.windowGlow);
    this.lanternPoint.intensity = pal.isDark ? 3.6 : 0.4;

    // Post-processing
    this.post.compositeMat.uniforms.uExposure.value = pal.exposure;
    this.post.compositeMat.uniforms.uBloom.value = pal.bloomStrength;
    this.post.compositeMat.uniforms.uSaturation.value = pal.saturation;

    this.renderer.shadowMap.needsUpdate = true;
  }

  public goToChapter(id: ChapterId, instant = false): void {
    this.activeChapter = id;
    const spec = getChapter(id);
    const isPortrait = (this.camera.aspect || 1) < 0.85;
    const distScale = isPortrait ? 1.28 : 1.0;

    const target = new THREE.Vector3(...spec.camTarget);
    const pos = new THREE.Vector3(...spec.camPos);
    if (isPortrait) {
      const offset = pos.clone().sub(target).multiplyScalar(distScale);
      offset.y += 1.2;
      pos.copy(target).add(offset);
    }

    void this.controls.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, !instant);
    this.callbacks.onChapterChange(id);

    if (id === 'shore-sweeper') {
      const found = this.relics.filter((r) => r.found).length;
      this.callbacks.onDetectorUpdate(true, this.detectorSignal, found, this.relics.length, this.lastFoundRelicName);
    } else {
      this.detectorRing.visible = false;
      this.detectorActive = false;
      this.callbacks.onDetectorUpdate(false, 0, this.relics.filter((r) => r.found).length, this.relics.length);
    }
  }

  public triggerChapterAction(id: ChapterId): void {
    if (id === 'overview') {
      soundEngine.islandSelect(0);
      this.goToChapter('shore-sweeper');
    } else if (id === 'shore-sweeper') {
      // Fire sweeping shore sonar wave that briefly highlights all unfound relics!
      soundEngine.sonarPulse();
      this.sonarWaveLife = 1.0;
      this.addRipple(-1.4, 3.2, 1.15);
      for (const r of this.relics) {
        if (!r.found) {
          r.revealAnim = Math.max(r.revealAnim, 1.0);
        }
      }
    } else if (id === 'project-02') {
      soundEngine.thock(1.1);
      this.turbineBoost = 5.5;
      this.addRipple(-7.4, -2.6, 1.15);
    } else if (id === 'studio') {
      soundEngine.keyCascade(3);
      this.spawnHarborPulse(6.4, 1.45, -1.4);
      this.addRipple(6.4, -1.4, 1.2);
    }
  }

  private spawnHarborPulse(x: number, y: number, z: number): void {
    const geo = new THREE.RingGeometry(0.45, 0.56, 36);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: '#FF4D2E',
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.raycast = () => {};
    this.scene.add(mesh);
    this.harborPulseRings.push({ mesh, life: 1.0 });
  }

  private spawnExcavationBurst(origin: THREE.Vector3): void {
    const count = 34;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = origin.x;
      positions[i * 3 + 1] = origin.y + 0.05;
      positions[i * 3 + 2] = origin.z;
      const a = Math.random() * Math.PI * 2;
      const spd = 0.7 + Math.random() * 1.9;
      velocities[i * 3] = Math.cos(a) * spd;
      velocities[i * 3 + 1] = 2.4 + Math.random() * 2.2;
      velocities[i * 3 + 2] = Math.sin(a) * spd;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#FFD270',
      size: 0.14,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.bursts.push({ points, velocities, life: 1.15, maxLife: 1.15 });
  }

  public addRipple(x: number, z: number, strength = 1.0): void {
    this.ripples[this.rippleCursor].set(x, z, this.elapsed, strength);
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
  }

  /* ==========================================================================
     EVENTS: CURSOR RIPPLES, PLAYABLE BEACH SWEEPING, CLICK-TO-EXCAVATE
     ========================================================================== */

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('resize', this.onResize);
  }

  private onPointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    if (this.isDragging) return;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    // 1. Live Playable Shore Sweeper Metal Detector on the Golden Beach!
    const beachHits = this.raycaster.intersectObject(this.beachHitMesh, false);
    if (beachHits.length > 0) {
      const pt = beachHits[0].point;
      this.detectorRing.visible = true;
      this.detectorRing.position.set(pt.x, pt.y + 0.035, pt.z);
      this.detectorActive = true;

      // Find nearest unfound relic
      let bestProx = 0;
      for (const r of this.relics) {
        if (r.found) continue;
        const dist = Math.hypot(pt.x - r.worldPos.x, pt.z - r.worldPos.z);
        const prox = Math.max(0, 1 - dist / 1.45);
        if (prox > bestProx) bestProx = prox;
      }

      this.detectorSignal = bestProx;
      // Color shifts cyan -> amber -> signal vermilion as you zero in!
      if (bestProx > 0.72) {
        this.detectorMat.color.set('#FF4D2E');
        this.detectorOuterMat.color.set('#FF4D2E');
      } else if (bestProx > 0.35) {
        this.detectorMat.color.set('#FFB84D');
        this.detectorOuterMat.color.set('#FFB84D');
      } else {
        this.detectorMat.color.set('#2CEAA3');
        this.detectorOuterMat.color.set('#2CEAA3');
      }

      // Dynamic proximity audio ticks (faster & higher pitch right over a relic!)
      const pingInterval = Math.max(0.11, 0.58 - bestProx * 0.46);
      if (bestProx > 0.14 && this.elapsed - this.lastPingTime > pingInterval) {
        this.lastPingTime = this.elapsed;
        soundEngine.detectorPing(bestProx);
      }

      const found = this.relics.filter((r) => r.found).length;
      this.callbacks.onDetectorUpdate(true, bestProx, found, this.relics.length, this.lastFoundRelicName);
      this.renderer.domElement.style.cursor = bestProx > 0.65 ? 'pointer' : 'crosshair';
      return;
    }

    if (this.detectorActive) {
      this.detectorRing.visible = false;
      this.detectorActive = false;
      this.detectorSignal = 0;
      const found = this.relics.filter((r) => r.found).length;
      this.callbacks.onDetectorUpdate(
        this.activeChapter === 'shore-sweeper',
        0,
        found,
        this.relics.length,
        this.lastFoundRelicName,
      );
    }

    // 2. Smooth Interactive Cursor Wake across the Ocean Surface
    if (this.elapsed - this.lastTrailRipple > 0.16) {
      const oceanHits = this.raycaster.intersectObject(this.oceanMesh, false);
      if (oceanHits.length > 0) {
        const pt = oceanHits[0].point;
        if (pt.length() < 26) {
          this.lastTrailRipple = this.elapsed;
          this.addRipple(pt.x, pt.z, 0.42);
        }
      }
    }

    // Hover cursor feedback over islands
    const islandHits = this.raycaster.intersectObjects(
      this.islandHitMeshes.map((h) => h.mesh),
      false,
    );
    this.renderer.domElement.style.cursor = islandHits.length > 0 ? 'pointer' : 'grab';
  };

  private onPointerDown = (e: PointerEvent): void => {
    soundEngine.unlock();
    this.pointerDownClient.set(e.clientX, e.clientY);
    this.pointerDownTime = performance.now();
    this.isDragging = true;
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.isDragging = false;
    const moveDist = Math.hypot(e.clientX - this.pointerDownClient.x, e.clientY - this.pointerDownClient.y);
    const dt = performance.now() - this.pointerDownTime;
    if (moveDist > 8 || dt > 360) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    // 1. Check Click-to-Excavate on Shore Sweeper's Golden Beach!
    const beachHits = this.raycaster.intersectObject(this.beachHitMesh, false);
    if (beachHits.length > 0) {
      const pt = beachHits[0].point;
      let excavated: BuriedRelic | null = null;
      for (const r of this.relics) {
        if (r.found) continue;
        if (Math.hypot(pt.x - r.worldPos.x, pt.z - r.worldPos.z) < 0.72) {
          excavated = r;
          break;
        }
      }
      if (excavated) {
        excavated.found = true;
        excavated.mesh.visible = true;
        excavated.revealAnim = 1.0;
        this.lastFoundRelicName = excavated.name;
        this.spawnExcavationBurst(excavated.worldPos);
        this.addRipple(excavated.worldPos.x, excavated.worldPos.z, 0.9);
        const foundCount = this.relics.filter((r) => r.found).length;
        soundEngine.relicUnearth(foundCount - 1);
        this.callbacks.onDetectorUpdate(true, 1.0, foundCount, this.relics.length, excavated.name);
        if (this.activeChapter !== 'shore-sweeper') {
          this.goToChapter('shore-sweeper');
        }
        return;
      }
    }

    // 2. Click any Island to fly smoothly to its chapter
    const islandHits = this.raycaster.intersectObjects(
      this.islandHitMeshes.map((h) => h.mesh),
      false,
    );
    if (islandHits.length > 0) {
      const hitEntry = this.islandHitMeshes.find((h) => h.mesh === islandHits[0].object);
      if (hitEntry) {
        soundEngine.islandSelect(1);
        if (this.activeChapter === hitEntry.chapter) {
          this.triggerChapterAction(hitEntry.chapter);
        } else {
          this.goToChapter(hitEntry.chapter);
        }
        return;
      }
    }

    // 3. Click open ocean -> ripple splash + return to overview if zoomed in
    const oceanHits = this.raycaster.intersectObject(this.oceanMesh, false);
    if (oceanHits.length > 0) {
      const pt = oceanHits[0].point;
      if (pt.length() < 34) {
        this.addRipple(pt.x, pt.z, 1.15);
        soundEngine.waterPlop(0.92 + Math.random() * 0.16);
      }
    }
  };

  private onResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, IS_MOBILE_OR_TOUCH ? 1.25 : 1.5);
    const pw = Math.max(1, Math.floor(w * dpr));
    const ph = Math.max(1, Math.floor(h * dpr));

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);

    this.hdrRT.dispose();
    this.hdrRT = new THREE.WebGLRenderTarget(pw, ph, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: 0,
    });
    this.post.setSize(pw, ph);
  };

  /* ==========================================================================
     60-120 FPS ANIMATION LOOP
     ========================================================================== */

  private loop = (now: number): void => {
    this.rafId = window.requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;
    const t = this.elapsed;

    this.controls.update(dt);

    // Shader time uniforms
    this.skyMat.uniforms.uTime.value = t;
    this.oceanMat.uniforms.uTime.value = t;
    this.waterfallMat.uniforms.uTime.value = t;
    this.motesMat.uniforms.uTime.value = t;

    // Sweeping lighthouse volumetric beam
    if (this.beamPivot.visible) {
      this.beamPivot.rotation.y = t * 0.42;
    }

    // Kinetic wind turbine
    this.turbineBoost = Math.max(0, this.turbineBoost - dt * 2.2);
    this.turbineBlades.rotation.x = t * 1.15 + this.turbineBoost * dt * 8.0;

    // Bobbing harbor buoys
    for (const b of this.buoys) {
      b.mesh.position.y = b.baseY + Math.sin(t * 2.1 + b.phase) * 0.055;
      b.mesh.rotation.z = Math.sin(t * 1.6 + b.phase) * 0.12;
      b.mesh.rotation.x = Math.cos(t * 1.3 + b.phase) * 0.09;
    }

    // Soaring seabirds
    for (const b of this.seabirds) {
      const a = t * b.speed + b.phase;
      const nx = b.center.x + Math.cos(a) * b.rx;
      const nz = b.center.z + Math.sin(a) * b.rz;
      const ny = b.height + Math.sin(a * 2.0 + b.phase) * 0.25;
      b.group.position.set(nx, ny, nz);
      b.group.rotation.y = Math.atan2(-Math.sin(a) * b.rx, Math.cos(a) * b.rz);
      b.group.rotation.z = -0.18;
      const flap = Math.sin(t * b.flapRate + b.phase * 3.0) * 0.42 + 0.08;
      b.leftWing.rotation.z = flap;
      b.rightWing.rotation.z = -flap;
    }

    // Pulsing 3D detector ring on Shore Sweeper beach
    if (this.detectorRing.visible) {
      const pulseSpeed = 3.5 + this.detectorSignal * 12.0;
      const pulse = 1.0 + Math.sin(t * pulseSpeed) * (0.06 + this.detectorSignal * 0.14);
      this.detectorRing.scale.setScalar(pulse);
    }

    // Expanding Shore Sonar Wave
    if (this.sonarWaveLife > 0) {
      this.sonarWaveLife = Math.max(0, this.sonarWaveLife - dt * 0.72);
      const prog = 1 - this.sonarWaveLife;
      this.sonarWaveMesh.scale.setScalar(0.2 + prog * 2.6);
      (this.sonarWaveMesh.material as THREE.MeshBasicMaterial).opacity = this.sonarWaveLife * 0.85;
    }

    // Buried Relics (sonar hints & unearthed spinning trophies)
    for (const r of this.relics) {
      if (r.found) {
        r.mesh.visible = true;
        r.mesh.position.y = r.worldPos.y + 0.34 + Math.sin(t * 3.2 + r.id) * 0.06;
        r.mesh.rotation.y += dt * 2.1;
        const rMat = r.ring.material as THREE.MeshBasicMaterial;
        rMat.opacity = 0.45 + Math.sin(t * 4.0 + r.id) * 0.15;
      } else if (r.revealAnim > 0) {
        r.revealAnim = Math.max(0, r.revealAnim - dt * 0.45);
        const rMat = r.ring.material as THREE.MeshBasicMaterial;
        rMat.opacity = r.revealAnim * 0.85;
        r.ring.scale.setScalar(1.0 + (1.0 - r.revealAnim) * 0.85);
      } else {
        (r.ring.material as THREE.MeshBasicMaterial).opacity = 0;
      }
    }

    // Harbor Signal Pulse Rings
    for (let i = this.harborPulseRings.length - 1; i >= 0; i--) {
      const p = this.harborPulseRings[i];
      p.life -= dt * 0.65;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.harborPulseRings.splice(i, 1);
      } else {
        const s = 1 + (1 - p.life) * 8.5;
        p.mesh.scale.setScalar(s);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = p.life * 0.9;
      }
    }

    // Excavation Golden Particle Bursts
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.points);
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
      } else {
        const pos = b.points.geometry.attributes.position as THREE.BufferAttribute;
        for (let j = 0; j < pos.count; j++) {
          b.velocities[j * 3 + 1] -= 6.8 * dt;
          pos.setXYZ(
            j,
            pos.getX(j) + b.velocities[j * 3] * dt,
            pos.getY(j) + b.velocities[j * 3 + 1] * dt,
            pos.getZ(j) + b.velocities[j * 3 + 2] * dt,
          );
        }
        pos.needsUpdate = true;
        (b.points.material as THREE.PointsMaterial).opacity = b.life / b.maxLife;
      }
    }

    // Render linear HDR scene -> quarter-res soft-knee bloom + ACES filmic tone-map
    this.renderer.setRenderTarget(this.hdrRT);
    this.renderer.render(this.scene, this.camera);
    this.post.render(this.hdrRT);
  };

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);
    this.controls.dispose();
    this.hdrRT.dispose();
    this.post.dispose();
    this.renderer.dispose();
  }
}
