import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { getPalette, type StudioPalette, type ThemeId } from '../data/palettes';
import {
  ISLANDS,
  getIslandById,
  type IslandId,
  type IslandSpec,
} from '../data/islands';
import { soundEngine } from '../audio/soundEngine';
import { createRoundedBox } from './materials';
import {
  buildStudioHarborLandmarks,
  createBeachDetectorProp,
  createCoastalPine,
  createDetailedBuoy,
  createDetailedJetty,
  createDetailedLighthouse,
  createDetailedSkiff,
  createEmptyRegistry,
  createSculptedBoulder,
  createSculptedTerrain,
  makeMaterial,
  sampleFbm,
  type MaterialRegistry,
  type TerrainMeshHandle,
} from './IslandBuilder';
import { IS_MOBILE_OR_TOUCH } from './perf';

CameraControls.install({ THREE });

export interface IslandScreenPin {
  id: IslandId;
  x: number;
  y: number;
  visible: boolean;
}

export interface IslandWorldCallbacks {
  onSelectIsland: (id: IslandId | null) => void;
  onPinPositions: (pins: IslandScreenPin[]) => void;
}

interface BuriedNode {
  localPos: THREE.Vector3;
  tokenMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  revealTimer: number;
  triggered: boolean;
  distFromOrigin: number;
}

interface IslandRuntime {
  spec: IslandSpec;
  root: THREE.Group;
  hitMeshes: THREE.Object3D[];
  bobY: number;
  bobVel: number;
  tiltX: number;
  tiltZ: number;
  tiltVelX: number;
  tiltVelZ: number;
  phase: number;
  hoverAmount: number;
  // Landmark animatables
  lighthouseBeam?: THREE.Group;
  radarDish?: THREE.Object3D;
  beaconOrb?: THREE.Mesh;
  beaconRing?: THREE.Mesh;
  beaconPulse: number;
  sonarRing?: THREE.Mesh;
  sonarActive: boolean;
  sonarRadius: number;
  buriedNodes?: BuriedNode[];
  hopTargets?: { mesh: THREE.Object3D; baseY: number; vel: number; y: number; delay: number }[];
  buoys?: { mesh: THREE.Object3D; basePos: THREE.Vector3; phase: number; vel: number; y: number }[];
}

const MAX_RIPPLES = 6;

export class IslandWorld {
  private container: HTMLElement;
  private callbacks: IslandWorldCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: CameraControls;
  private raycaster = new THREE.Raycaster();
  private envRT: THREE.WebGLRenderTarget;

  private theme: ThemeId = 'concrete';
  private selectedId: IslandId | null = null;
  private hoveredId: IslandId | null = null;
  private interactionLocked = false;

  // Lighting & Atmosphere
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private skyMat!: THREE.ShaderMaterial;
  private oceanMat!: THREE.ShaderMaterial;
  private oceanMesh!: THREE.Mesh;

  // Theme-reactive registries
  private matReg: MaterialRegistry = createEmptyRegistry();
  private terrains: TerrainMeshHandle[] = [];
  private accentBasicMats: THREE.MeshBasicMaterial[] = [];

  // World entities
  private islands = new Map<IslandId, IslandRuntime>();

  // Sailing VDV skiff
  private boatGroup!: THREE.Group;
  private boatPos = new THREE.Vector3(2.2, 0.02, 3.9);
  private boatStart = new THREE.Vector3(2.2, 0.02, 3.9);
  private boatCtrl = new THREE.Vector3(2.2, 0.02, 3.9);
  private boatTarget = new THREE.Vector3(2.2, 0.02, 3.9);
  private boatProgress = 1;
  private boatYaw = -0.6;
  private boatHopY = 0;
  private boatHopVel = 0;
  private boatWakeAccum = 0;

  // Water shader ripple ring buffer
  private ripples: THREE.Vector4[] = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0));
  private rippleCursor = 0;

  // Pointer tap vs drag tracking
  private pointerDownClient = new THREE.Vector2();
  private pointerDownTime = 0;
  private isPointerDown = false;
  private activePointers = new Set<number>();

  // Loop
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private tmpVec = new THREE.Vector3();

  constructor(container: HTMLElement, callbacks: IslandWorldCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    const pal = getPalette(this.theme);
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(pal.fog);
    this.scene.fog = new THREE.Fog(pal.fog, 28, 76);

    this.camera = new THREE.PerspectiveCamera(27, width / height, 0.5, 160);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, IS_MOBILE_OR_TOUCH ? 1.5 : 2.0);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = pal.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Studio HDR PMREM environment dome (gives real specular catchlights & silky IBL reflections!)
    this.envRT = this.buildStudioEnvironment();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.85;

    // Damped inertial camera-controls (desktop + native touch pinch/orbit/pan)
    this.controls = new CameraControls(this.camera, this.renderer.domElement);
    this.controls.smoothTime = 0.26;
    this.controls.draggingSmoothTime = 0.14;
    this.controls.minPolarAngle = 0.44;
    this.controls.maxPolarAngle = 1.15;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 31.0;
    this.controls.dollySpeed = 0.62;
    this.controls.truckSpeed = 1.05;
    this.controls.polarRotateSpeed = 0.62;
    this.controls.azimuthRotateSpeed = 0.62;
    this.controls.setBoundary(new THREE.Box3(new THREE.Vector3(-10, -1, -10), new THREE.Vector3(10, 4, 10)));

    // Sculpted architectural raking 3-point sunlight rig
    this.hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 0.78);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(pal.keyColor, 1.55);
    this.keyLight.position.set(13.5, 14.5, 9.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(IS_MOBILE_OR_TOUCH ? 1024 : 2048, IS_MOBILE_OR_TOUCH ? 1024 : 2048);
    this.keyLight.shadow.camera.near = 4;
    this.keyLight.shadow.camera.far = 50;
    const sb = 14.5;
    this.keyLight.shadow.camera.left = -sb;
    this.keyLight.shadow.camera.right = sb;
    this.keyLight.shadow.camera.top = sb;
    this.keyLight.shadow.camera.bottom = -sb;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.028;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(pal.fillColor, 0.48);
    this.fillLight.position.set(-13, 8.5, -5);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(pal.rimColor, 0.42);
    this.rimLight.position.set(-5, 7.5, -14);
    this.scene.add(this.rimLight);

    this.buildSkyDome(pal);
    this.buildOcean(pal);
    this.buildAllIslands(pal);

    this.boatGroup = createDetailedSkiff(this.matReg, pal);
    this.scene.add(this.boatGroup);
    const shore = getIslandById('shore-sweeper');
    this.boatPos.set(shore.pos[0] + shore.dockOffset[0], 0.02, shore.pos[1] + shore.dockOffset[1]);
    this.boatTarget.copy(this.boatPos);
    this.boatGroup.position.copy(this.boatPos);

    this.goToOverview(true);
    this.bindEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  /** Soft architectural studio skylight HDR environment map (replaces flat unlit shadows with glossy IBL) */
  private buildStudioEnvironment(): THREE.WebGLRenderTarget {
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(22, 32, 20);
    const domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 zenith = vec3(0.84, 0.88, 0.86);
          vec3 horizon = vec3(0.62, 0.66, 0.64);
          vec3 ground = vec3(0.22, 0.25, 0.24);
          vec3 col = y >= 0.0
            ? mix(horizon, zenith, pow(y, 0.65))
            : mix(horizon, ground, pow(-y, 0.6));

          float sun = pow(max(0.0, dot(vDir, normalize(vec3(0.68, 0.62, 0.46)))), 14.0);
          float fill = pow(max(0.0, dot(vDir, normalize(vec3(-0.72, 0.44, -0.35)))), 6.0);
          float rim = pow(max(0.0, dot(vDir, normalize(vec3(-0.25, 0.42, -0.86)))), 10.0);
          col += vec3(1.15, 1.18, 1.14) * sun * 1.45;
          col += vec3(0.62, 0.72, 0.68) * fill * 0.48;
          col += vec3(0.55, 0.95, 0.72) * rim * 0.35;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(domeGeo, domeMat));

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const rt = pmrem.fromScene(envScene, 0.045);
    pmrem.dispose();
    domeGeo.dispose();
    domeMat.dispose();
    return rt;
  }

  private buildSkyDome(pal: StudioPalette): void {
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(pal.skyTop) },
        uHorizon: { value: new THREE.Color(pal.skyHorizon) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        varying vec3 vPos;
        void main() {
          float h = clamp(normalize(vPos).y * 1.9 + 0.05, 0.0, 1.0);
          vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 1.0, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(90, 28, 16), this.skyMat);
    this.scene.add(dome);
  }

  /**
   * High-craft glassy stylized ocean:
   * - Analytical 3-layer wave surface normals + Fresnel sky reflection + crisp sun glints
   * - Shallow turquoise-concrete depth absorption & gentle underwater caustics hugging each island
   * - Soft leeward island contact shadows + clean shoreline foam contour
   * - Interactive ripples that physically tilt water normals & refract light!
   */
  private buildOcean(pal: StudioPalette): void {
    const islandVecs = ISLANDS.map((isl, idx) => new THREE.Vector4(isl.pos[0], isl.pos[1], isl.radius * 0.94, idx * 1.4));

    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(pal.oceanDeep) },
        uShallow: { value: new THREE.Color(pal.oceanShallow) },
        uSkyTop: { value: new THREE.Color(pal.skyTop) },
        uSkyHorizon: { value: new THREE.Color(pal.skyHorizon) },
        uFoam: { value: new THREE.Color(pal.oceanFoam) },
        uAccent: { value: new THREE.Color(pal.accent) },
        uFog: { value: new THREE.Color(pal.fog) },
        uIsDark: { value: pal.isDark ? 1.0 : 0.0 },
        uIslands: { value: islandVecs },
        uRipples: { value: this.ripples },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uSkyTop;
        uniform vec3 uSkyHorizon;
        uniform vec3 uFoam;
        uniform vec3 uAccent;
        uniform vec3 uFog;
        uniform float uIsDark;
        uniform vec4 uIslands[4];
        uniform vec4 uRipples[6];
        varying vec3 vWorldPos;

        // Smooth multi-directional analytical ocean wave height
        float waveHeight(vec2 p, float t) {
          float w1 = sin(p.x * 1.15 + p.y * 0.55 + t * 0.95) * 0.045;
          float w2 = cos(p.x * 0.72 - p.y * 1.38 + t * 0.78) * 0.035;
          float w3 = sin(p.x * 2.45 - p.y * 1.95 - t * 1.35) * 0.014;
          return w1 + w2 + w3;
        }

        // Subtle animated coastal caustic lattice
        float causticPattern(vec2 p, float t) {
          vec2 uv = p * 1.75;
          float a = sin(uv.x + sin(uv.y * 1.2 + t * 0.9)) * cos(uv.y - cos(uv.x * 1.1 - t * 0.8));
          float b = sin(uv.x * 1.4 - t * 0.7 + uv.y * 0.9) * sin(uv.y * 1.5 + t * 0.6);
          return smoothstep(0.32, 0.88, abs(a + b) * 0.58);
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float distFromCenter = length(p);

          // 1. Compute analytical wave normal via central differences
          float eps = 0.08;
          float hC = waveHeight(p, uTime);
          float hX = waveHeight(p + vec2(eps, 0.0), uTime);
          float hZ = waveHeight(p + vec2(0.0, eps), uTime);
          vec2 grad = vec2(hX - hC, hZ - hC) / eps;

          // Inject interactive tactile ripples right into the surface normal gradient!
          float rippleRingVis = 0.0;
          for (int i = 0; i < 6; i++) {
            vec4 rip = uRipples[i];
            float age = uTime - rip.z;
            if (age > 0.0 && age < 2.2 && rip.w > 0.01) {
              float t = age / 2.2;
              float radius = 0.18 + t * (2.8 + rip.w * 1.4);
              vec2 toP = p - rip.xy;
              float d = length(toP);
              float band = d - radius;
              float env = exp(-band * band * 26.0) * (1.0 - t) * (1.0 - t) * rip.w;
              if (d > 0.001) {
                grad += normalize(toP) * sin(band * 15.0) * env * 0.34;
              }
              float crispRing = smoothstep(0.06, 0.008, abs(band)) * (1.0 - t) * (1.0 - t) * min(1.0, rip.w);
              rippleRingVis = max(rippleRingVis, crispRing);
            }
          }

          vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(vec3(13.5, 14.5, 9.5));
          vec3 H = normalize(L + V);

          // 2. Depth & coastal shelf gradient around every island
          float shallowMix = 0.0;
          float foamAccum = 0.0;
          float shadowAccum = 0.0;
          vec2 shadowDir = normalize(vec2(-13.5, -9.5));

          for (int i = 0; i < 4; i++) {
            vec4 isl = uIslands[i];
            vec2 rel = p - isl.xy;
            float d = length(rel) - isl.z;

            // Soft leeward contact shadow cast across water
            float ds = length(p - (isl.xy + shadowDir * 0.48)) - isl.z * 0.96;
            shadowAccum = max(shadowAccum, (1.0 - smoothstep(-0.15, 0.72, ds)) * smoothstep(-0.18, 0.14, d));

            if (d > -0.4 && d < 2.6) {
              float sMask = 1.0 - smoothstep(-0.15, 2.2, d);
              shallowMix = max(shallowMix, sMask * sMask);

              // Subtle animated lacy foam lapping against the island coast
              float waveLace = sin(atan(rel.y, rel.x) * 9.0 + uTime * 1.3 + isl.w) * 0.045;
              float shoreFoam = smoothstep(0.14, 0.015, abs(d - 0.05 + waveLace));
              float phase = fract(uTime * 0.19 + isl.w * 0.25);
              float outerR = 0.1 + phase * 0.95;
              float outerFoam = smoothstep(0.055, 0.01, abs(d - outerR + waveLace * 0.7)) * (1.0 - phase) * smoothstep(0.0, 0.15, phase);
              foamAccum = max(foamAccum, max(shoreFoam * 0.74, outerFoam * 0.42));
            }
          }

          // Base sea color + luminous coastal shallow tint + gentle underwater caustics
          vec3 coastalTint = mix(uShallow, uAccent, uIsDark > 0.5 ? 0.14 : 0.11);
          vec3 waterCol = mix(uDeep, coastalTint, clamp(shallowMix * 0.85, 0.0, 1.0));
          float caustics = causticPattern(p, uTime) * shallowMix * (1.0 - shallowMix * 0.35);
          waterCol += mix(uFoam, uAccent, 0.35) * caustics * (uIsDark > 0.5 ? 0.08 : 0.12);

          // 3. Physical Fresnel sky reflection + crisp specular sunlight glints
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
          vec3 reflDir = reflect(-V, N);
          vec3 skyRefl = mix(uSkyHorizon, uSkyTop, clamp(reflDir.y * 1.4, 0.0, 1.0));
          waterCol = mix(waterCol, skyRefl, fresnel * (uIsDark > 0.5 ? 0.42 : 0.58));

          float specBroad = pow(max(dot(N, H), 0.0), 36.0) * (uIsDark > 0.5 ? 0.16 : 0.2);
          float specSparkle = pow(max(dot(N, H), 0.0), 160.0) * (uIsDark > 0.5 ? 0.55 : 0.72);
          waterCol += vec3(0.95, 1.0, 0.97) * (specBroad + specSparkle);

          // 4. Soft leeward shadow + crisp shoreline foam + interactive signal-green tap ripple
          waterCol *= 1.0 - shadowAccum * (uIsDark > 0.5 ? 0.38 : 0.17);
          vec3 foamCol = uIsDark > 0.5 ? mix(uSkyHorizon, uFoam, 0.58) : uFoam;
          waterCol = mix(waterCol, foamCol, clamp(foamAccum, 0.0, 0.82));
          waterCol = mix(waterCol, mix(uFoam, uAccent, 0.75), clamp(rippleRingVis * 0.82, 0.0, 0.85));

          // 5. Seamless architectural horizon mist blend
          float fogFactor = smoothstep(23.0, 58.0, distFromCenter);
          waterCol = mix(waterCol, uFog, fogFactor);

          gl_FragColor = vec4(waterCol, 1.0);
        }
      `,
    });

    const geo = new THREE.PlaneGeometry(144, 144, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(geo, this.oceanMat);
    this.oceanMesh.position.y = 0;
    this.scene.add(this.oceanMesh);
  }

  private buildAllIslands(pal: StudioPalette): void {
    ISLANDS.forEach((spec, idx) => {
      const root = new THREE.Group();
      root.position.set(spec.pos[0], 0, spec.pos[1]);

      const runtime: IslandRuntime = {
        spec,
        root,
        hitMeshes: [],
        bobY: 0,
        bobVel: 0,
        tiltX: 0,
        tiltZ: 0,
        tiltVelX: 0,
        tiltVelZ: 0,
        phase: idx * 1.65,
        hoverAmount: 0,
        beaconPulse: 0,
        sonarActive: false,
        sonarRadius: 0,
      };

      if (spec.id === 'shore-sweeper') {
        this.buildShoreSweeperIsland(runtime, pal);
      } else if (spec.id === 'untitled-02') {
        this.buildMesaIsland(runtime, pal);
      } else if (spec.id === 'pocket-lab') {
        this.buildPocketLabIsland(runtime, pal);
      } else {
        this.buildStudioOutpostIsland(runtime, pal);
      }

      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.userData.islandId = spec.id;
          runtime.hitMeshes.push(obj);
        }
      });

      this.scene.add(root);
      this.islands.set(spec.id, runtime);
    });
  }

  /** Island 01: SHORE SWEEPER — sculpted crescent beach cove, detailed lighthouse, plank jetty, boulders & live beach sonar */
  private buildShoreSweeperIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createSculptedTerrain({
      radius: 2.62,
      seed: 1.7,
      kind: 'cove',
      pal,
      heightFn: (x, z, normR) => {
        // Gentle submerged sandy shelf tapering down underwater
        const shelf = 1 - Math.pow(normR, 2.35);
        let h = -0.85 + shelf * 1.24;

        // Carved crescent sandy beach cove on the southeast (+x, +z)
        const coveDist = Math.hypot(x - 0.72, z - 0.65);
        h -= Math.exp(-coveDist * coveDist * 0.75) * 0.14;

        // Sculpted coastal headland cliff rising smoothly on the northwest (-1.02, -0.58)
        const cliffDist = Math.hypot(x + 1.02, z + 0.58);
        const cliffBump = Math.exp(-cliffDist * cliffDist * 0.92) * 0.92;
        // Flat crown plateau for the lighthouse plinth
        const flatCrown = cliffBump > 0.7 ? 0.7 + (cliffBump - 0.7) * 0.25 : cliffBump;
        h += flatCrown;

        // Subtle organic dune/rock relief
        const relief = (sampleFbm(x * 1.25, z * 1.25, 4.1) - 0.5) * 0.16 * (1 - normR * 0.6);
        return h + relief;
      },
    });
    this.terrains.push(terrain);
    rt.root.add(terrain.mesh);

    const rockMat = makeMaterial(this.matReg, 'concreteDark', { color: pal.islandBase, roughness: 0.72 });
    const trunkMat = makeMaterial(this.matReg, 'rockDark', { color: pal.rockDark, roughness: 0.78 });
    const fDark = makeMaterial(this.matReg, 'foliageDark', { color: pal.foliageDark, roughness: 0.66 });
    const fMid = makeMaterial(this.matReg, 'foliageMid', { color: pal.foliageMid, roughness: 0.64 });

    // Multi-part architectural coastal lighthouse on the headland
    const lh = createDetailedLighthouse(this.matReg, pal);
    lh.group.position.set(-1.02, 0.92, -0.58);
    rt.root.add(lh.group);
    rt.lighthouseBeam = lh.beamPivot;

    // Weathered coastal basalt boulder clusters along headland & shoreline
    const boulders: [number, number, number, number, number][] = [
      [-1.72, 0.14, 0.35, 0.34, 2.1],
      [-1.45, 0.28, 0.62, 0.22, 4.4],
      [-0.36, 0.42, -1.24, 0.32, 6.2],
      [0.08, 0.24, -1.48, 0.24, 8.9],
      [1.48, 0.12, -0.88, 0.26, 3.3],
      [-0.58, 0.18, 1.38, 0.22, 7.1],
    ];
    for (const [bx, by, bz, br, seed] of boulders) {
      const b = createSculptedBoulder(br, seed, rockMat, 0.62);
      b.position.set(bx, by, bz);
      rt.root.add(b);
    }

    // Wind-sculpted coastal pines tucked behind the lighthouse ridge
    for (const [px, py, pz, s, seed] of [
      [-0.42, 0.56, -0.82, 0.68, 1.4],
      [-1.56, 0.38, -0.02, 0.56, 3.9],
      [-0.95, 0.48, -1.28, 0.52, 6.1],
    ]) {
      const pine = createCoastalPine(s, seed, trunkMat, fDark, fMid);
      pine.position.set(px, py, pz);
      rt.root.add(pine);
    }

    // 13-plank timber jetty with pilings & hanging green harbor lantern
    const jetty = createDetailedJetty(this.matReg, pal);
    jetty.position.set(1.52, 0.22, 0.88);
    jetty.rotation.y = -0.44;
    rt.root.add(jetty);

    // Miniature Shore Sweeper metal detector + field crate resting on the cove beach
    const detector = createBeachDetectorProp(this.matReg, pal);
    detector.position.set(-0.24, 0.36, 0.85);
    detector.rotation.y = 0.55;
    rt.root.add(detector);

    // Live beach sonar ring + 3 hidden metallic tokens buried beneath the cove sand!
    const sonarGeo = new THREE.RingGeometry(0.9, 1.0, 56);
    sonarGeo.rotateX(-Math.PI / 2);
    const sonarMat = new THREE.MeshBasicMaterial({
      color: pal.accent,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.accentBasicMats.push(sonarMat);
    const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
    sonarRing.position.set(0.42, 0.36, 0.35);
    sonarRing.raycast = () => {};
    rt.root.add(sonarRing);
    rt.sonarRing = sonarRing;

    const tokenMat = makeMaterial(this.matReg, 'letterAccent', {
      color: pal.accent,
      roughness: 0.2,
      metalness: 0.72,
    });

    const nodeCoords: [number, number, number][] = [
      [0.38, 0.3, 0.78],
      [1.05, 0.28, -0.04],
      [0.14, 0.38, -0.36],
    ];
    rt.buriedNodes = nodeCoords.map(([nx, ny, nz]) => {
      // Sculpted bevel-rimmed finder coin token
      const tokenMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 18), tokenMat);
      tokenMesh.rotation.z = Math.PI / 2;
      tokenMesh.position.set(nx, ny, nz);
      tokenMesh.visible = false;
      tokenMesh.castShadow = true;
      rt.root.add(tokenMesh);

      const nRingGeo = new THREE.RingGeometry(0.15, 0.21, 28);
      nRingGeo.rotateX(-Math.PI / 2);
      const nRingMat = new THREE.MeshBasicMaterial({
        color: pal.accent,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.accentBasicMats.push(nRingMat);
      const nRing = new THREE.Mesh(nRingGeo, nRingMat);
      nRing.position.set(nx, ny + 0.08, nz);
      nRing.raycast = () => {};
      rt.root.add(nRing);

      return {
        localPos: new THREE.Vector3(nx, ny, nz),
        tokenMesh,
        ringMesh: nRing,
        revealTimer: 0,
        triggered: false,
        distFromOrigin: Math.hypot(nx - 0.42, nz - 0.35),
      };
    });

    // Detailed coastal marker buoy bobbing off southwest shore
    const buoy = createDetailedBuoy(this.matReg, pal);
    const buoyBase = new THREE.Vector3(-2.05, 0.01, 1.55);
    buoy.position.copy(buoyBase);
    rt.root.add(buoy);
    rt.buoys = [{ mesh: buoy, basePos: buoyBase, phase: 0.6, vel: 0, y: 0 }];
  }

  /** Island 02: UNTITLED #02 — sculpted basalt cliff ridge, wind-sculpted coastal pines & cantilevered lookout */
  private buildMesaIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createSculptedTerrain({
      radius: 2.35,
      seed: 5.4,
      kind: 'mesa',
      pal,
      heightFn: (x, z, normR) => {
        const core = Math.max(0, 1 - Math.pow(normR, 2.0));
        // Terraced basalt steps via smooth stepped elevation curve
        const raw = core * 1.92;
        const stepped = Math.floor(raw * 2.2) / 2.2 + Math.pow((raw * 2.2) % 1, 2.4) / 2.2;
        const ridge = Math.exp(-((x + 0.25) * (x + 0.25) + (z + 0.2) * (z + 0.2)) * 1.1) * 0.58;
        const n = (sampleFbm(x * 1.35, z * 1.35, 9.2) - 0.5) * 0.22 * (1 - normR * 0.5);
        return -0.82 + stepped * 1.1 + ridge + n;
      },
    });
    this.terrains.push(terrain);
    rt.root.add(terrain.mesh);

    const concreteLight = makeMaterial(this.matReg, 'concreteLight', { color: pal.islandTop, roughness: 0.55 });
    const metalDark = makeMaterial(this.matReg, 'metalDark', { color: pal.rockDark, roughness: 0.38, metalness: 0.58 });
    const brushed = makeMaterial(this.matReg, 'metalBrushed', { color: '#C8CFCB', roughness: 0.26, metalness: 0.8 });
    const trunkMat = makeMaterial(this.matReg, 'rockDark', { color: pal.rockDark, roughness: 0.78 });
    const fDark = makeMaterial(this.matReg, 'foliageDark', { color: pal.foliageDark, roughness: 0.66 });
    const fMid = makeMaterial(this.matReg, 'foliageMid', { color: pal.foliageMid, roughness: 0.64 });
    const accentGlow = makeMaterial(this.matReg, 'accentGlow', {
      color: pal.accent,
      emissive: pal.accent,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });

    // Cantilevered brutalist concrete lookout bunker embedded into the upper ridge
    const bunker = new THREE.Mesh(createRoundedBox(0.95, 0.36, 0.72, 0.04, 2), concreteLight);
    bunker.position.set(-0.22, 1.48, -0.18);
    bunker.rotation.y = 0.35;
    bunker.castShadow = true;
    bunker.receiveShadow = true;
    rt.root.add(bunker);

    // Panoramic dark glass slit + glowing inner green telemetry bar
    const windowSlit = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.11, 0.74), metalDark);
    windowSlit.position.set(-0.22, 1.5, -0.18);
    windowSlit.rotation.y = 0.35;
    const innerGlow = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.75), accentGlow);
    innerGlow.position.set(-0.22, 1.5, -0.18);
    innerGlow.rotation.y = 0.35;
    rt.root.add(windowSlit, innerGlow);

    // Slim steel telemetry mast + slowly rotating radar dish + summit green beacon
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.036, 0.92, 10), brushed);
    mast.position.set(-0.28, 2.08, -0.22);
    mast.castShadow = true;
    rt.root.add(mast);

    const dishPivot = new THREE.Group();
    dishPivot.position.set(-0.28, 2.26, -0.22);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.38), concreteLight);
    dish.rotation.z = -Math.PI * 0.42;
    dish.position.x = 0.06;
    const dishTip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), metalDark);
    dishTip.rotation.z = -Math.PI * 0.42;
    dishTip.position.x = 0.14;
    dishPivot.add(dish, dishTip);
    rt.root.add(dishPivot);
    rt.radarDish = dishPivot;

    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), accentGlow);
    orb.position.set(-0.28, 2.56, -0.22);
    rt.root.add(orb);
    rt.beaconOrb = orb;

    const bRingGeo = new THREE.RingGeometry(0.14, 0.21, 36);
    bRingGeo.rotateX(-Math.PI / 2);
    const bRingMat = new THREE.MeshBasicMaterial({
      color: pal.accent,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.accentBasicMats.push(bRingMat);
    const bRing = new THREE.Mesh(bRingGeo, bRingMat);
    bRing.position.set(-0.28, 2.56, -0.22);
    bRing.raycast = () => {};
    rt.root.add(bRing);
    rt.beaconRing = bRing;

    // 5 wind-sculpted layered coastal pines along the mid-cliffs
    rt.hopTargets = [];
    for (const [px, py, pz, s, seed] of [
      [0.86, 0.56, 0.45, 0.72, 2.1],
      [0.48, 0.88, -0.78, 0.64, 4.7],
      [-1.12, 0.62, 0.52, 0.68, 7.2],
      [-0.95, 0.84, -0.82, 0.56, 9.5],
      [0.24, 0.48, 1.12, 0.52, 11.3],
    ]) {
      const pine = createCoastalPine(s, seed, trunkMat, fDark, fMid);
      pine.position.set(px, py, pz);
      rt.root.add(pine);
      rt.hopTargets.push({ mesh: pine, baseY: py, vel: 0, y: 0, delay: 0 });
    }
  }

  /** Island 03: POCKET LAB — twin sculpted atolls joined by a cable-stayed suspension footbridge + machined hardware totems */
  private buildPocketLabIsland(rt: IslandRuntime, pal: StudioPalette): void {
    // Main western sculpted atoll
    const mainTerrain = createSculptedTerrain({
      radius: 1.72,
      seed: 8.3,
      kind: 'atoll',
      pal,
      heightFn: (x, z, normR) => {
        const dome = Math.max(0, 1 - Math.pow(normR, 2.4));
        const flatTop = Math.min(0.46, dome * 0.92);
        const n = (sampleFbm(x * 1.4, z * 1.4, 3.3) - 0.5) * 0.08;
        return -0.78 + dome * 0.72 + flatTop + n;
      },
    });
    mainTerrain.mesh.position.set(-0.62, 0, 0.1);
    this.terrains.push(mainTerrain);
    rt.root.add(mainTerrain.mesh);

    // Companion eastern islet
    const sideTerrain = createSculptedTerrain({
      radius: 1.08,
      seed: 12.1,
      kind: 'atoll',
      pal,
      heightFn: (x, z, normR) => {
        const dome = Math.max(0, 1 - Math.pow(normR, 2.3));
        const flatTop = Math.min(0.36, dome * 0.84);
        const n = (sampleFbm(x * 1.6, z * 1.6, 7.7) - 0.5) * 0.07;
        return -0.72 + dome * 0.68 + flatTop + n;
      },
    });
    sideTerrain.mesh.position.set(1.36, 0, -0.34);
    this.terrains.push(sideTerrain);
    rt.root.add(sideTerrain.mesh);

    const metalDark = makeMaterial(this.matReg, 'metalDark', { color: pal.rockDark, roughness: 0.34, metalness: 0.62 });
    const brushed = makeMaterial(this.matReg, 'metalBrushed', { color: '#C8CFCB', roughness: 0.24, metalness: 0.82 });
    const woodMat = makeMaterial(this.matReg, 'woodPlank', { color: pal.woodDeck, roughness: 0.76 });
    const accentMat = makeMaterial(this.matReg, 'letterAccent', { color: pal.accent, roughness: 0.28, metalness: 0.14 });

    // Minimalist cable-stayed suspension footbridge linking the twin islets!
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0.46, 0.44, -0.14);
    bridgeGroup.rotation.y = 0.22;

    // 10 curved wooden deck slats
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const bx = -0.62 + t * 1.24;
      const archY = Math.sin(t * Math.PI) * 0.12;
      const slat = new THREE.Mesh(createRoundedBox(0.1, 0.032, 0.36, 0.008, 2), woodMat);
      slat.position.set(bx, archY, 0);
      slat.castShadow = true;
      bridgeGroup.add(slat);
    }

    // Twin slim steel pylons + diagonal stay cables
    for (const px of [-0.46, 0.46]) {
      for (const pz of [-0.18, 0.18]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.62, 8), metalDark);
        pylon.position.set(px, 0.32, pz);
        pylon.castShadow = true;
        bridgeGroup.add(pylon);
      }
      const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.38, 8), brushed);
      crossbar.rotation.x = Math.PI / 2;
      crossbar.position.set(px, 0.56, 0);
      bridgeGroup.add(crossbar);
    }
    rt.root.add(bridgeGroup);

    // Sculpted precision hardware totems (stacked rounded chamfered modules with brushed metal collars)
    const totemSpecs: { pos: [number, number, number]; size: [number, number, number]; mat: THREE.Material; rotY: number }[] = [
      { pos: [-0.92, 0.62, -0.14], size: [0.48, 0.42, 0.48], mat: metalDark, rotY: 0.24 },
      { pos: [-0.32, 0.58, 0.32], size: [0.42, 0.34, 0.42], mat: accentMat, rotY: -0.28 },
      { pos: [-0.6, 0.55, -0.64], size: [0.36, 0.26, 0.36], mat: brushed, rotY: 0.48 },
      { pos: [1.38, 0.52, -0.34], size: [0.42, 0.38, 0.42], mat: metalDark, rotY: 0.18 },
    ];
    rt.hopTargets = [];
    for (const ts of totemSpecs) {
      const m = new THREE.Mesh(createRoundedBox(ts.size[0], ts.size[1], ts.size[2], 0.065, 3), ts.mat);
      m.position.set(ts.pos[0], ts.pos[1], ts.pos[2]);
      m.rotation.y = ts.rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      rt.root.add(m);
      rt.hopTargets.push({ mesh: m, baseY: ts.pos[1], vel: 0, y: 0, delay: 0 });
    }

    // Two detailed steel-cage channel buoys
    const buoy1 = createDetailedBuoy(this.matReg, pal);
    const buoy2 = createDetailedBuoy(this.matReg, pal);
    const bPos1 = new THREE.Vector3(0.42, 0.01, 1.48);
    const bPos2 = new THREE.Vector3(2.05, 0.01, 0.68);
    buoy1.position.copy(bPos1);
    buoy2.position.copy(bPos2);
    rt.root.add(buoy1, buoy2);
    rt.buoys = [
      { mesh: buoy1, basePos: bPos1, phase: 0.4, vel: 0, y: 0 },
      { mesh: buoy2, basePos: bPos2, phase: 2.3, vel: 0, y: 0 },
    ];
  }

  /** Island 04: VDV STUDIO — sculpted coastal rock shelf + cantilevered concrete harbor & sculpted 3D V · D · V monument */
  private buildStudioOutpostIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createSculptedTerrain({
      radius: 2.48,
      seed: 3.8,
      kind: 'harbor',
      pal,
      heightFn: (x, z, normR) => {
        const base = Math.max(0, 1 - Math.pow(normR, 2.5));
        const plateau = Math.min(0.42, base * 0.92);
        const n = (sampleFbm(x * 1.2, z * 1.2, 5.1) - 0.5) * 0.1;
        return -0.82 + base * 0.78 + plateau + n;
      },
    });
    this.terrains.push(terrain);
    rt.root.add(terrain.mesh);

    const { hopTargets, beaconOrb } = buildStudioHarborLandmarks(rt.root, this.matReg, pal);
    rt.hopTargets = hopTargets;
    rt.beaconOrb = beaconOrb;

    // A couple of coastal rocks framing the concrete deck edge
    const rockMat = makeMaterial(this.matReg, 'concreteDark', { color: pal.islandBase, roughness: 0.74 });
    for (const [bx, by, bz, br, seed] of [
      [1.76, 0.22, -0.58, 0.34, 1.9],
      [-1.82, 0.18, -0.45, 0.3, 4.3],
      [1.45, 0.14, 1.15, 0.22, 6.8],
    ]) {
      const b = createSculptedBoulder(br, seed, rockMat, 0.6);
      b.position.set(bx, by, bz);
      rt.root.add(b);
    }
  }

  public addRipple(x: number, z: number, strength = 1.0): void {
    this.ripples[this.rippleCursor].set(x, z, this.elapsed, strength);
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
  }

  public sailBoatToIsland(id: IslandId): void {
    const spec = getIslandById(id);
    const dest = new THREE.Vector3(spec.pos[0] + spec.dockOffset[0], 0.02, spec.pos[1] + spec.dockOffset[1]);
    if (this.boatPos.distanceTo(dest) < 0.25) return;

    this.boatStart.copy(this.boatPos);
    this.boatTarget.copy(dest);
    const mid = this.boatStart.clone().add(this.boatTarget).multiplyScalar(0.5);
    const dir = this.boatTarget.clone().sub(this.boatStart);
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    mid.addScaledVector(perp, Math.min(2.4, dir.length() * 0.22));
    this.boatCtrl.copy(mid);
    this.boatProgress = 0;
  }

  public getTheme(): ThemeId {
    return this.theme;
  }

  public setTheme(theme: ThemeId): void {
    this.theme = theme;
    const pal = getPalette(theme);

    this.renderer.toneMappingExposure = pal.exposure;
    this.scene.environmentIntensity = pal.isDark ? 0.62 : 0.88;
    this.scene.background = new THREE.Color(pal.fog);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(pal.fog);
    }

    this.hemiLight.color.set(pal.hemiSky);
    this.hemiLight.groundColor.set(pal.hemiGround);
    this.keyLight.color.set(pal.keyColor);
    this.fillLight.color.set(pal.fillColor);
    this.rimLight.color.set(pal.rimColor);

    this.skyMat.uniforms.uTop.value.set(pal.skyTop);
    this.skyMat.uniforms.uHorizon.value.set(pal.skyHorizon);

    this.oceanMat.uniforms.uDeep.value.set(pal.oceanDeep);
    this.oceanMat.uniforms.uShallow.value.set(pal.oceanShallow);
    this.oceanMat.uniforms.uSkyTop.value.set(pal.skyTop);
    this.oceanMat.uniforms.uSkyHorizon.value.set(pal.skyHorizon);
    this.oceanMat.uniforms.uFoam.value.set(pal.oceanFoam);
    this.oceanMat.uniforms.uAccent.value.set(pal.accent);
    this.oceanMat.uniforms.uFog.value.set(pal.fog);
    this.oceanMat.uniforms.uIsDark.value = pal.isDark ? 1.0 : 0.0;

    for (const t of this.terrains) t.recolor(pal);
    for (const m of this.matReg.concreteLight) m.color.set(pal.islandTop);
    for (const m of this.matReg.concreteMid) m.color.set(pal.islandMid);
    for (const m of this.matReg.concreteDark) m.color.set(pal.islandBase);
    for (const m of this.matReg.rockDark) m.color.set(pal.rockDark);
    for (const m of this.matReg.metalDark) m.color.set(pal.rockDark);
    for (const m of this.matReg.woodPlank) m.color.set(pal.woodDeck);
    for (const m of this.matReg.foliageDark) m.color.set(pal.foliageDark);
    for (const m of this.matReg.foliageMid) m.color.set(pal.foliageMid);
    for (const m of this.matReg.boatHull) m.color.set(pal.boatHull);
    for (const m of this.matReg.letterPrimary) m.color.set(pal.letterPrimary);
    for (const m of this.matReg.letterAccent) m.color.set(pal.letterAccent);
    for (const m of this.matReg.accentGlow) {
      m.color.set(pal.accent);
      m.emissive.set(pal.accent);
    }
    for (const m of this.matReg.warmGlass) {
      m.color.set(pal.accent);
      m.emissive.set(pal.accent);
    }
    for (const m of this.accentBasicMats) m.color.set(pal.accent);
  }

  public setInteractionLocked(locked: boolean): void {
    this.interactionLocked = locked;
    this.controls.enabled = !locked;
  }

  public goToOverview(immediate = false): void {
    this.selectedId = null;

    const aspect = this.camera.aspect;
    const scale = aspect < 0.75 ? 1.54 : aspect < 1.05 ? 1.28 : 1.04;
    const camX = 1.6 * scale;
    const camY = 13.4 * scale;
    const camZ = 17.6 * scale;
    void this.controls.setLookAt(camX, camY, camZ, 0.0, 0.15, -0.7, !immediate);
  }

  public focusIsland(id: IslandId, playSound = true): void {
    const rt = this.islands.get(id);
    if (!rt) return;

    const idx = ISLANDS.findIndex((i) => i.id === id);
    this.selectedId = id;
    this.bounceIsland(rt, 1.0);
    this.triggerIslandToy(id, false);
    this.sailBoatToIsland(id);

    if (playSound) {
      soundEngine.islandSelect(idx);
    }

    const spec = rt.spec;
    const aspect = this.camera.aspect;
    const isNarrow = aspect < 0.9;
    const distScale = isNarrow ? 1.28 : 1.0;

    const sideShift = isNarrow ? 0 : 0.95;
    const zShift = isNarrow ? 0.55 : 0;

    const lookX = spec.pos[0] + spec.lookOffset[0] + sideShift;
    const lookY = spec.lookOffset[1];
    const lookZ = spec.pos[1] + spec.lookOffset[2] + zShift;

    const camX = spec.pos[0] + spec.cameraOffset[0] * distScale + sideShift * 0.62;
    const camY = spec.cameraOffset[1] * distScale;
    const camZ = spec.pos[1] + spec.cameraOffset[2] * distScale + zShift * 0.62;

    void this.controls.setLookAt(camX, camY, camZ, lookX, lookY, lookZ, true);
  }

  public triggerIslandToy(id: IslandId, withSound = true): void {
    const rt = this.islands.get(id);
    if (!rt) return;

    this.bounceIsland(rt, 0.85);

    if (id === 'shore-sweeper') {
      rt.sonarActive = true;
      rt.sonarRadius = 0.12;
      if (rt.buriedNodes) {
        for (const n of rt.buriedNodes) n.triggered = false;
      }
      if (withSound) soundEngine.sonarPulse(1.0);
    } else if (id === 'untitled-02') {
      rt.beaconPulse = 1.0;
      if (rt.hopTargets) {
        rt.hopTargets.forEach((h, i) => {
          h.delay = i * 0.045;
          h.vel = 3.0;
        });
      }
      if (withSound) soundEngine.sonarPulse(1.16);
    } else if (id === 'pocket-lab') {
      if (rt.hopTargets) {
        rt.hopTargets.forEach((h, i) => {
          h.delay = i * 0.06;
          h.vel = 4.0;
        });
      }
      if (rt.buoys) {
        rt.buoys.forEach((b) => {
          b.vel = -2.6;
          this.addRipple(rt.spec.pos[0] + b.basePos.x, rt.spec.pos[1] + b.basePos.z, 0.9);
        });
      }
      if (withSound) soundEngine.keyCascade(3);
    } else if (id === 'vdv-studio') {
      if (rt.hopTargets) {
        rt.hopTargets.forEach((h, i) => {
          h.delay = i * 0.075;
          h.vel = 4.6;
        });
      }
      if (withSound) soundEngine.keyCascade(3);
    }
  }

  private bounceIsland(rt: IslandRuntime, power = 1.0): void {
    rt.bobVel -= 2.2 * power;
    rt.tiltVelX += (Math.random() - 0.5) * 0.28 * power;
    rt.tiltVelZ += (Math.random() - 0.5) * 0.28 * power;
    this.addRipple(rt.spec.pos[0], rt.spec.pos[1], 1.15 * power);
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      if (this.interactionLocked) return;
      soundEngine.unlock();
      this.activePointers.add(e.pointerId);
      if (this.activePointers.size === 1) {
        this.isPointerDown = true;
        this.pointerDownClient.set(e.clientX, e.clientY);
        this.pointerDownTime = performance.now();
      } else {
        this.isPointerDown = false;
      }
    });

    dom.addEventListener('pointermove', (e) => {
      if (this.interactionLocked || IS_MOBILE_OR_TOUCH) return;
      if (this.activePointers.size > 0) return;

      const ndc = this.clientToNdc(e.clientX, e.clientY);
      this.raycaster.setFromCamera(ndc, this.camera);

      const boatHits = this.raycaster.intersectObject(this.boatGroup, true);
      if (boatHits.length > 0) {
        this.hoveredId = null;
        dom.style.cursor = 'pointer';
        return;
      }

      const islandHit = this.raycastIslands();
      if (islandHit !== this.hoveredId) {
        this.hoveredId = islandHit;
        if (islandHit) soundEngine.tick(1.0);
      }
      dom.style.cursor = islandHit ? 'pointer' : 'grab';
    });

    const handleUp = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      if (!this.isPointerDown || this.interactionLocked) return;
      this.isPointerDown = false;

      const moved = Math.hypot(e.clientX - this.pointerDownClient.x, e.clientY - this.pointerDownClient.y);
      const elapsedMs = performance.now() - this.pointerDownTime;
      if (moved > 9 || elapsedMs > 420) return;

      this.handleTap(e.clientX, e.clientY);
    };

    dom.addEventListener('pointerup', handleUp);
    dom.addEventListener('pointercancel', (e) => {
      this.activePointers.delete(e.pointerId);
      this.isPointerDown = false;
    });

    window.addEventListener('resize', () => this.onResize());
  }

  private clientToNdc(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
  }

  private raycastIslands(): IslandId | null {
    const meshes: THREE.Object3D[] = [];
    this.islands.forEach((rt) => meshes.push(...rt.hitMeshes));
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length > 0) {
      return (hits[0].object.userData.islandId as IslandId) ?? null;
    }
    return null;
  }

  private handleTap(clientX: number, clientY: number): void {
    const ndc = this.clientToNdc(clientX, clientY);
    this.raycaster.setFromCamera(ndc, this.camera);

    const boatHits = this.raycaster.intersectObject(this.boatGroup, true);
    if (boatHits.length > 0) {
      this.boatHopVel = 3.8;
      this.addRipple(this.boatPos.x, this.boatPos.z, 1.0);
      soundEngine.boatChime();
      return;
    }

    const islandId = this.raycastIslands();
    if (islandId) {
      if (this.selectedId === islandId) {
        this.triggerIslandToy(islandId, true);
      } else {
        this.focusIsland(islandId, true);
        this.callbacks.onSelectIsland(islandId);
      }
      return;
    }

    const oceanHits = this.raycaster.intersectObject(this.oceanMesh, false);
    if (oceanHits.length > 0) {
      const pt = oceanHits[0].point;
      if (pt.length() < 28) {
        this.addRipple(pt.x, pt.z, 1.0);
        soundEngine.waterPlop(0.94 + Math.random() * 0.16);
        if (this.selectedId !== null) {
          this.goToOverview(false);
          this.callbacks.onSelectIsland(null);
        }
      }
    }
  }

  private onResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const dpr = Math.min(window.devicePixelRatio || 1, IS_MOBILE_OR_TOUCH ? 1.5 : 2.0);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
  }

  private updateIslands(dt: number): void {
    const t = this.elapsed;

    this.islands.forEach((rt) => {
      const isHovered = this.hoveredId === rt.spec.id;
      const isSelected = this.selectedId === rt.spec.id;
      rt.hoverAmount = THREE.MathUtils.lerp(rt.hoverAmount, isHovered ? 1 : 0, 1 - Math.exp(-12 * dt));

      const restY = Math.sin(t * 1.05 + rt.phase) * 0.038 + rt.hoverAmount * 0.08 + (isSelected ? 0.035 : 0);
      rt.bobVel += ((restY - rt.bobY) * 26 - rt.bobVel * 5.6) * dt;
      rt.bobY += rt.bobVel * dt;

      const restTiltX = Math.sin(t * 0.8 + rt.phase) * 0.01;
      const restTiltZ = Math.cos(t * 0.7 + rt.phase) * 0.01;
      rt.tiltVelX += ((restTiltX - rt.tiltX) * 22 - rt.tiltVelX * 4.8) * dt;
      rt.tiltVelZ += ((restTiltZ - rt.tiltZ) * 22 - rt.tiltVelZ * 4.8) * dt;
      rt.tiltX += rt.tiltVelX * dt;
      rt.tiltZ += rt.tiltVelZ * dt;

      rt.root.position.y = rt.bobY;
      rt.root.rotation.x = rt.tiltX;
      rt.root.rotation.z = rt.tiltZ;

      if (rt.lighthouseBeam) {
        rt.lighthouseBeam.rotation.y = t * 0.52;
      }

      if (rt.radarDish) {
        rt.radarDish.rotation.y = t * 0.75;
      }

      if (rt.beaconOrb) {
        const pulse = 0.65 + 0.35 * Math.sin(t * 2.4 + rt.phase);
        (rt.beaconOrb.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.7 + pulse * 0.8;
      }

      if (rt.beaconRing && rt.beaconPulse > 0.001) {
        rt.beaconPulse = Math.max(0, rt.beaconPulse - dt * 0.9);
        const p = 1 - rt.beaconPulse;
        rt.beaconRing.scale.setScalar(1 + p * 8.5);
        (rt.beaconRing.material as THREE.MeshBasicMaterial).opacity = rt.beaconPulse * 0.82;
      }

      if (rt.sonarRing && rt.sonarActive) {
        rt.sonarRadius += dt * 2.3;
        const maxR = 2.05;
        const progress = Math.min(1, rt.sonarRadius / maxR);
        rt.sonarRing.scale.setScalar(Math.max(0.05, rt.sonarRadius));
        (rt.sonarRing.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.88;

        if (rt.buriedNodes) {
          rt.buriedNodes.forEach((node, idx) => {
            if (!node.triggered && rt.sonarRadius >= node.distFromOrigin) {
              node.triggered = true;
              node.revealTimer = 3.4;
              soundEngine.sonarFind(idx);
            }
          });
        }

        if (rt.sonarRadius >= maxR) {
          rt.sonarActive = false;
          (rt.sonarRing.material as THREE.MeshBasicMaterial).opacity = 0;
        }
      }

      if (rt.buriedNodes) {
        for (const node of rt.buriedNodes) {
          if (node.revealTimer > 0) {
            node.revealTimer = Math.max(0, node.revealTimer - dt);
            const fade = Math.min(1, node.revealTimer / 0.6);
            const pop = node.revealTimer > 3.0 ? (3.4 - node.revealTimer) / 0.4 : 1;
            const easedPop = 1 - Math.pow(1 - Math.min(1, pop), 3);

            node.tokenMesh.visible = true;
            node.tokenMesh.position.y = node.localPos.y + 0.16 + easedPop * 0.34 + Math.sin(t * 5.0 + node.distFromOrigin) * 0.04;
            node.tokenMesh.rotation.y += dt * 3.4;
            node.tokenMesh.scale.setScalar(Math.max(0.01, fade * easedPop));

            const rMat = node.ringMesh.material as THREE.MeshBasicMaterial;
            rMat.opacity = fade * 0.82;
            node.ringMesh.scale.setScalar(1 + (1 - fade) * 0.55 + Math.sin(t * 6.0) * 0.06);
          } else {
            node.tokenMesh.visible = false;
            (node.ringMesh.material as THREE.MeshBasicMaterial).opacity = 0;
          }
        }
      }

      if (rt.hopTargets) {
        for (const h of rt.hopTargets) {
          if (h.delay > 0) {
            h.delay = Math.max(0, h.delay - dt);
            continue;
          }
          if (Math.abs(h.y) > 0.0005 || Math.abs(h.vel) > 0.005) {
            h.vel -= 19.5 * dt;
            h.y += h.vel * dt;
            if (h.y <= 0) {
              h.y = 0;
              h.vel = Math.abs(h.vel) > 1.2 ? -h.vel * 0.26 : 0;
            }
            h.mesh.position.y = h.baseY + h.y;
          }
        }
      }

      if (rt.buoys) {
        for (const b of rt.buoys) {
          const rest = Math.sin(t * 2.0 + b.phase) * 0.035;
          b.vel += ((rest - b.y) * 24 - b.vel * 4.5) * dt;
          b.y += b.vel * dt;
          b.mesh.position.y = b.basePos.y + b.y;
          b.mesh.rotation.z = Math.sin(t * 1.6 + b.phase) * 0.09;
          b.mesh.rotation.x = Math.cos(t * 1.4 + b.phase) * 0.07;
        }
      }
    });
  }

  private updateSkiff(dt: number): void {
    const t = this.elapsed;

    if (this.boatProgress < 1) {
      const dist = Math.max(1.5, this.boatStart.distanceTo(this.boatTarget));
      const speed = 2.9 / dist;
      this.boatProgress = Math.min(1, this.boatProgress + dt * speed);
      const s =
        this.boatProgress < 0.5
          ? 4 * this.boatProgress * this.boatProgress * this.boatProgress
          : 1 - Math.pow(-2 * this.boatProgress + 2, 3) / 2;

      const inv = 1 - s;
      const nx = inv * inv * this.boatStart.x + 2 * inv * s * this.boatCtrl.x + s * s * this.boatTarget.x;
      const nz = inv * inv * this.boatStart.z + 2 * inv * s * this.boatCtrl.z + s * s * this.boatTarget.z;

      const dx = nx - this.boatPos.x;
      const dz = nz - this.boatPos.z;
      if (Math.hypot(dx, dz) > 0.001) {
        const targetYaw = Math.atan2(dx, dz);
        let diff = targetYaw - this.boatYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.boatYaw += diff * (1 - Math.exp(-8 * dt));
      }

      this.boatPos.set(nx, 0.02, nz);
      this.boatWakeAccum += dt;
      if (this.boatWakeAccum > 0.36) {
        this.boatWakeAccum = 0;
        this.addRipple(nx, nz, 0.38);
      }
    }

    if (Math.abs(this.boatHopY) > 0.001 || Math.abs(this.boatHopVel) > 0.01) {
      this.boatHopVel -= 18 * dt;
      this.boatHopY += this.boatHopVel * dt;
      if (this.boatHopY <= 0) {
        this.boatHopY = 0;
        this.boatHopVel = 0;
      }
    }

    const bob = Math.sin(t * 2.1) * 0.03;
    this.boatGroup.position.set(this.boatPos.x, 0.01 + bob + this.boatHopY, this.boatPos.z);
    this.boatGroup.rotation.y = this.boatYaw;
    this.boatGroup.rotation.z = Math.sin(t * 1.8) * 0.055;
    this.boatGroup.rotation.x = Math.cos(t * 1.4) * 0.035 - (this.boatProgress < 1 ? 0.075 : 0);
  }

  private emitProjectedPins(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const pins: IslandScreenPin[] = [];

    for (const spec of ISLANDS) {
      const rt = this.islands.get(spec.id);
      const bobY = rt ? rt.bobY : 0;
      this.tmpVec.set(spec.pos[0], spec.labelHeight + bobY, spec.pos[1]);
      this.tmpVec.project(this.camera);

      const inFront = this.tmpVec.z < 1.0 && this.tmpVec.z > -1.0;
      const sx = (this.tmpVec.x * 0.5 + 0.5) * w;
      const sy = (-this.tmpVec.y * 0.5 + 0.5) * h;

      pins.push({
        id: spec.id,
        x: sx,
        y: sy,
        visible: inFront && sx > -60 && sx < w + 60 && sy > 50 && sy < h - 40,
      });
    }

    this.callbacks.onPinPositions(pins);
  }

  private loop = (now: number): void => {
    this.rafId = window.requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.controls.update(dt);
    this.oceanMat.uniforms.uTime.value = this.elapsed;

    this.updateIslands(dt);
    this.updateSkiff(dt);

    this.renderer.render(this.scene, this.camera);
    this.emitProjectedPins();
  };

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    this.controls.dispose();
    this.envRT.dispose();
    this.renderer.dispose();
  }
}
