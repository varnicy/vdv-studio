import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { getPalette, type StudioPalette, type ThemeId } from '../data/palettes';
import {
  ISLANDS,
  ISLAND_ROUTES,
  getIslandById,
  type IslandId,
  type IslandSpec,
} from '../data/islands';
import { soundEngine } from '../audio/soundEngine';
import {
  createBeveledLetterGeometry,
  createMatteMaterial,
  createOrganicTerraceGeometry,
  createRoundedBox,
} from './materials';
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
  onToast: (message: string, accent?: boolean) => void;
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
  // Landmark-specific animatables
  lighthouseBeam?: THREE.Group;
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

interface RouteRuntime {
  from: IslandId;
  to: IslandId;
  line: THREE.Line;
  mat: THREE.LineDashedMaterial;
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

  // Theme-reactive shared material buckets
  private matRoles: Record<string, THREE.MeshStandardMaterial[]> = {
    islandBase: [],
    islandMid: [],
    islandTop: [],
    sandTone: [],
    rockDark: [],
    foliageDark: [],
    foliageMid: [],
    woodDeck: [],
    boatHull: [],
    letterPrimary: [],
    letterAccent: [],
    accentGlow: [],
  };

  // World entities
  private islands = new Map<IslandId, IslandRuntime>();
  private routes: RouteRuntime[] = [];

  // Sailing VDV skiff
  private boatGroup = new THREE.Group();
  private boatPos = new THREE.Vector3(2.2, 0.04, 3.9);
  private boatStart = new THREE.Vector3(2.2, 0.04, 3.9);
  private boatCtrl = new THREE.Vector3(2.2, 0.04, 3.9);
  private boatTarget = new THREE.Vector3(2.2, 0.04, 3.9);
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
    this.scene.fog = new THREE.Fog(pal.fog, 28, 72);

    this.camera = new THREE.PerspectiveCamera(28, width / height, 0.5, 160);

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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = pal.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Smooth damped camera-controls (desktop orbit/pan/zoom + native mobile touch)
    this.controls = new CameraControls(this.camera, this.renderer.domElement);
    this.controls.smoothTime = 0.28;
    this.controls.draggingSmoothTime = 0.14;
    this.controls.minPolarAngle = 0.42;
    this.controls.maxPolarAngle = 1.16;
    this.controls.minDistance = 6.2;
    this.controls.maxDistance = 30.0;
    this.controls.dollySpeed = 0.65;
    this.controls.truckSpeed = 1.1;
    this.controls.polarRotateSpeed = 0.65;
    this.controls.azimuthRotateSpeed = 0.65;
    this.controls.setBoundary(new THREE.Box3(new THREE.Vector3(-9, -1, -9), new THREE.Vector3(9, 4, 9)));

    // Architectural daylight rig
    this.hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 0.92);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(pal.keyColor, 1.32);
    this.keyLight.position.set(11, 16, 9);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(IS_MOBILE_OR_TOUCH ? 1024 : 2048, IS_MOBILE_OR_TOUCH ? 1024 : 2048);
    this.keyLight.shadow.camera.near = 3;
    this.keyLight.shadow.camera.far = 48;
    const sb = 13.5;
    this.keyLight.shadow.camera.left = -sb;
    this.keyLight.shadow.camera.right = sb;
    this.keyLight.shadow.camera.top = sb;
    this.keyLight.shadow.camera.bottom = -sb;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.032;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(pal.fillColor, 0.56);
    this.fillLight.position.set(-12, 8, 6);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(pal.rimColor, 0.34);
    this.rimLight.position.set(-4, 7, -14);
    this.scene.add(this.rimLight);

    this.buildSkyDome(pal);
    this.buildOcean(pal);
    this.buildAllIslands(pal);
    this.buildRoutes(pal);
    this.buildSkiff(pal);

    // Dock skiff initially at Shore Sweeper
    const shore = getIslandById('shore-sweeper');
    this.boatPos.set(shore.pos[0] + shore.dockOffset[0], 0.04, shore.pos[1] + shore.dockOffset[1]);
    this.boatTarget.copy(this.boatPos);
    this.boatGroup.position.copy(this.boatPos);

    this.goToOverview(true);
    this.bindEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private registerRole(role: keyof IslandWorld['matRoles'], mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    this.matRoles[role].push(mat);
    return mat;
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
          float h = clamp(normalize(vPos).y * 1.8 + 0.08, 0.0, 1.0);
          vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 1.0, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(88, 28, 16), this.skyMat);
    this.scene.add(dome);
  }

  /** Stylized hydrographic Concrete Signal ocean with analytical shoreline foam contours & interactive ripples */
  private buildOcean(pal: StudioPalette): void {
    const islandVecs = ISLANDS.map((isl, idx) => new THREE.Vector4(isl.pos[0], isl.pos[1], isl.radius, idx * 1.35));

    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(pal.oceanDeep) },
        uShallow: { value: new THREE.Color(pal.oceanShallow) },
        uGrid: { value: new THREE.Color(pal.oceanGrid) },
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
        uniform vec3 uGrid;
        uniform vec3 uFoam;
        uniform vec3 uAccent;
        uniform vec3 uFog;
        uniform float uIsDark;
        uniform vec4 uIslands[4];
        uniform vec4 uRipples[6];
        varying vec3 vWorldPos;

        void main() {
          vec2 p = vWorldPos.xz;
          float distFromCenter = length(p);

          // Gentle stylized architectural sea swell
          float swell = sin(p.x * 0.55 + uTime * 0.55) * cos(p.y * 0.48 - uTime * 0.42);
          vec3 col = mix(uDeep, uShallow, 0.35 + 0.16 * swell);

          // Hydrographic nautical chart coordinate grid
          vec2 cell = abs(fract(p * 0.5 - 0.5) - 0.5) / fwidth(p * 0.5);
          float gridLine = 1.0 - min(min(cell.x, cell.y), 1.0);
          float gridFade = 1.0 - smoothstep(14.0, 34.0, distFromCenter);
          col = mix(col, uGrid, gridLine * (uIsDark > 0.5 ? 0.28 : 0.34) * gridFade);

          // Subtle registration crosshairs every 4 units
          vec2 crossCell = fract(p * 0.25 + 0.5) - 0.5;
          float crossH = smoothstep(0.018, 0.004, abs(crossCell.y)) * step(abs(crossCell.x), 0.045);
          float crossV = smoothstep(0.018, 0.004, abs(crossCell.x)) * step(abs(crossCell.y), 0.045);
          float crossMark = max(crossH, crossV) * gridFade;
          col = mix(col, uGrid, crossMark * 0.55);

          // Analytical shoreline shallows, architectural leeward contact shadow & animated contour rings
          float minEdge = 99.0;
          float foamAccum = 0.0;
          float shadowAccum = 0.0;
          vec2 shadowDir = normalize(vec2(-11.0, -9.0));
          for (int i = 0; i < 4; i++) {
            vec4 isl = uIslands[i];
            vec2 rel = p - isl.xy;
            float d = length(rel) - isl.z;
            minEdge = min(minEdge, d);

            // Soft architectural contact shadow cast onto the water away from the key light
            vec2 shadowRel = p - (isl.xy + shadowDir * 0.42);
            float ds = length(shadowRel) - isl.z * 0.96;
            float castMask = (1.0 - smoothstep(-0.1, 0.55, ds)) * smoothstep(-0.2, 0.15, d);
            shadowAccum = max(shadowAccum, castMask);

            if (d > -0.25 && d < 2.1) {
              // Shallow coastal halo
              float shallowMask = 1.0 - smoothstep(-0.1, 1.8, d);
              col = mix(col, uShallow, shallowMask * 0.55);

              // Inner crisp shoreline contour
              float shoreLine = smoothstep(0.11, 0.02, abs(d - 0.06));
              // Two gentle animated outward-breathing tide rings
              float tidePhase1 = fract(uTime * 0.18 + isl.w * 0.25);
              float ringR1 = 0.12 + tidePhase1 * 1.15;
              float ring1 = smoothstep(0.065, 0.012, abs(d - ringR1)) * (1.0 - tidePhase1) * smoothstep(0.0, 0.15, tidePhase1);

              float tidePhase2 = fract(uTime * 0.18 + isl.w * 0.25 + 0.5);
              float ringR2 = 0.12 + tidePhase2 * 1.15;
              float ring2 = smoothstep(0.055, 0.012, abs(d - ringR2)) * (1.0 - tidePhase2) * smoothstep(0.0, 0.15, tidePhase2);

              foamAccum = max(foamAccum, max(shoreLine * 0.72, max(ring1 * 0.52, ring2 * 0.42)));
            }
          }

          col *= 1.0 - shadowAccum * (uIsDark > 0.5 ? 0.34 : 0.14);
          vec3 foamCol = uIsDark > 0.5 ? mix(uGrid, uFoam, 0.52) : uFoam;
          col = mix(col, foamCol, clamp(foamAccum, 0.0, 0.85));

          // Interactive tap & boat wake ripples (crisp signal-green / foam expansion rings)
          for (int i = 0; i < 6; i++) {
            vec4 rip = uRipples[i];
            float age = uTime - rip.z;
            if (age > 0.0 && age < 2.2 && rip.w > 0.01) {
              float t = age / 2.2;
              float radius = 0.18 + t * (2.6 + rip.w * 1.4);
              float d = length(p - rip.xy);
              float thickness = mix(0.08, 0.028, t);
              float ring = smoothstep(thickness, 0.008, abs(d - radius));
              float ring2 = smoothstep(thickness * 0.8, 0.008, abs(d - max(0.0, radius - 0.36))) * 0.45;
              float alpha = max(ring, ring2) * (1.0 - t) * (1.0 - t) * min(1.0, rip.w);
              vec3 ripColor = mix(uFoam, uAccent, 0.72);
              col = mix(col, ripColor, clamp(alpha * 0.88, 0.0, 0.9));
            }
          }

          // Subtle calm wave dashes across open water
          float dashWave = sin(p.x * 2.1 + p.y * 0.7 + uTime * 0.85) * sin(p.y * 1.6 - uTime * 0.4);
          float sparkle = smoothstep(0.92, 0.99, dashWave) * smoothstep(0.4, 2.2, minEdge) * gridFade;
          col = mix(col, uFoam, sparkle * (uIsDark > 0.5 ? 0.12 : 0.25));

          // Smooth architectural horizon fog blend
          float fogFactor = smoothstep(22.0, 56.0, distFromCenter);
          col = mix(col, uFog, fogFactor);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const geo = new THREE.PlaneGeometry(140, 140, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.oceanMesh = new THREE.Mesh(geo, this.oceanMat);
    this.oceanMesh.position.y = 0;
    this.oceanMesh.receiveShadow = true;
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

      // Tag every mesh in this island with its islandId for instant raycast picking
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

  /** Island 01: SHORE SWEEPER — crescent cove beach, coastal lighthouse, jetty & live buried sonar signals */
  private buildShoreSweeperIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const baseMat = this.registerRole('islandBase', createMatteMaterial({ color: pal.islandBase, roughness: 0.78 }));
    const sandMat = this.registerRole('sandTone', createMatteMaterial({ color: pal.sandTone, roughness: 0.85 }));
    const midMat = this.registerRole('islandMid', createMatteMaterial({ color: pal.islandMid, roughness: 0.72 }));
    const topMat = this.registerRole('islandTop', createMatteMaterial({ color: pal.islandTop, roughness: 0.65 }));
    const darkMat = this.registerRole('rockDark', createMatteMaterial({ color: pal.rockDark, roughness: 0.5 }));
    const woodMat = this.registerRole('woodDeck', createMatteMaterial({ color: pal.woodDeck, roughness: 0.76 }));
    const foliageMat = this.registerRole('foliageDark', createMatteMaterial({ color: pal.foliageDark, roughness: 0.68 }));
    const accentGlowMat = this.registerRole(
      'accentGlow',
      createMatteMaterial({
        color: pal.accent,
        emissive: pal.accent,
        emissiveIntensity: 0.9,
        roughness: 0.25,
      }),
    );

    // 1. Wide submerged coastal plinth
    const tier0 = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 2.38, height: 0.34, seed: 1.2, lobes: 3, irregularity: 0.14, stretchX: 1.12, stretchZ: 0.95 }),
      baseMat,
    );
    tier0.position.y = -0.14;
    tier0.castShadow = true;
    tier0.receiveShadow = true;
    rt.root.add(tier0);

    // 2. Pale sandy cove terrace (main sweeping beach!)
    const beach = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 1.98, height: 0.26, seed: 1.2, lobes: 3, irregularity: 0.13, stretchX: 1.1, stretchZ: 0.92 }),
      sandMat,
    );
    beach.position.set(0.12, 0.16, 0.08);
    beach.castShadow = true;
    beach.receiveShadow = true;
    rt.root.add(beach);

    // 3. Raised northwest headland cliff for the coastal lighthouse
    const cliff1 = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 1.05, height: 0.42, seed: 3.1, lobes: 4, irregularity: 0.12, stretchX: 1.06 }),
      midMat,
    );
    cliff1.position.set(-0.98, 0.38, -0.58);
    cliff1.castShadow = true;
    cliff1.receiveShadow = true;
    rt.root.add(cliff1);

    const cliff2 = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 0.68, height: 0.32, seed: 5.4, lobes: 3, irregularity: 0.1 }),
      topMat,
    );
    cliff2.position.set(-1.05, 0.76, -0.62);
    cliff2.castShadow = true;
    cliff2.receiveShadow = true;
    rt.root.add(cliff2);

    // 4. Minimalist Coastal Lighthouse on the headland
    const lhX = -1.06;
    const lhZ = -0.62;
    const lhBaseY = 1.06;

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.28, 1.05, 16), topMat);
    tower.position.set(lhX, lhBaseY + 0.52, lhZ);
    tower.castShadow = true;
    tower.receiveShadow = true;
    rt.root.add(tower);

    // Crisp jet-black stripe ring around tower
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.245, 0.2, 16), darkMat);
    stripe.position.set(lhX, lhBaseY + 0.56, lhZ);
    rt.root.add(stripe);

    // Gallery ring
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 0.08, 16), darkMat);
    gallery.position.set(lhX, lhBaseY + 1.06, lhZ);
    gallery.castShadow = true;
    rt.root.add(gallery);

    // Glowing signal-green lantern glass
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 14), accentGlowMat);
    lantern.position.set(lhX, lhBaseY + 1.2, lhZ);
    rt.root.add(lantern);

    // Lighthouse cap roof
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.22, 16), darkMat);
    cap.position.set(lhX, lhBaseY + 1.4, lhZ);
    cap.castShadow = true;
    rt.root.add(cap);

    // Sweeping translucent signal-green lighthouse beam cone
    const beamPivot = new THREE.Group();
    beamPivot.position.set(lhX, lhBaseY + 1.2, lhZ);
    const beamGeo = new THREE.ConeGeometry(0.52, 3.0, 16, 1, true);
    beamGeo.rotateZ(Math.PI / 2);
    beamGeo.translate(1.5, 0, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: pal.accent,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.raycast = () => {};
    beamPivot.add(beamMesh);
    rt.root.add(beamPivot);
    rt.lighthouseBeam = beamPivot;

    // 5. Minimalist coastal scrub / cypress accents beside headland
    const treePositions: [number, number, number, number][] = [
      [-0.36, 0.42, -1.05, 0.48],
      [-1.55, 0.42, 0.08, 0.42],
      [-0.58, 0.78, -0.18, 0.36],
    ];
    for (const [tx, ty, tz, s] of treePositions) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.25 * s, 8), darkMat);
      trunk.position.set(tx, ty + 0.12 * s, tz);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.22 * s, 0.62 * s, 7), foliageMat);
      crown.position.set(tx, ty + 0.48 * s, tz);
      crown.castShadow = true;
      rt.root.add(trunk, crown);
    }

    // 6. Timber / concrete jetty pier jutting out into southeast cove
    const pierGroup = new THREE.Group();
    pierGroup.position.set(1.55, 0.22, 0.78);
    pierGroup.rotation.y = -0.42;
    const deck = new THREE.Mesh(createRoundedBox(1.35, 0.09, 0.46, 0.025, 2), woodMat);
    deck.castShadow = true;
    deck.receiveShadow = true;
    pierGroup.add(deck);

    for (const px of [-0.45, 0.05, 0.55]) {
      for (const pz of [-0.17, 0.17]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.42, 8), darkMat);
        piling.position.set(px, -0.14, pz);
        pierGroup.add(piling);
      }
    }
    // Tiny glowing pier end bollard
    const pierLed = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), accentGlowMat);
    pierLed.position.set(0.62, 0.11, 0.17);
    pierGroup.add(pierLed);
    rt.root.add(pierGroup);

    // 7. Buried Shore Sweeper signal nodes & live beach sonar sweep ring!
    const sonarGeo = new THREE.RingGeometry(0.88, 1.0, 48);
    sonarGeo.rotateX(-Math.PI / 2);
    const sonarMat = new THREE.MeshBasicMaterial({
      color: pal.accent,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
    sonarRing.position.set(0.45, 0.445, 0.35);
    sonarRing.raycast = () => {};
    rt.root.add(sonarRing);
    rt.sonarRing = sonarRing;

    const nodeCoords: [number, number][] = [
      [0.35, 0.65],
      [1.08, -0.08],
      [0.12, -0.45],
    ];
    const tokenMat = this.registerRole(
      'letterAccent',
      createMatteMaterial({ color: pal.accent, roughness: 0.22, metalness: 0.55 }),
    );
    const ringMatBase = new THREE.MeshBasicMaterial({
      color: pal.accent,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    rt.buriedNodes = nodeCoords.map(([nx, nz]) => {
      const tokenMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), tokenMat);
      tokenMesh.position.set(nx, 0.3, nz);
      tokenMesh.visible = false;
      tokenMesh.castShadow = true;
      rt.root.add(tokenMesh);

      const nRingGeo = new THREE.RingGeometry(0.14, 0.2, 24);
      nRingGeo.rotateX(-Math.PI / 2);
      const nRing = new THREE.Mesh(nRingGeo, ringMatBase.clone());
      nRing.position.set(nx, 0.442, nz);
      nRing.raycast = () => {};
      rt.root.add(nRing);

      const dist = Math.hypot(nx - 0.45, nz - 0.35);
      return {
        localPos: new THREE.Vector3(nx, 0.44, nz),
        tokenMesh,
        ringMesh: nRing,
        revealTimer: 0,
        triggered: false,
        distFromOrigin: dist,
      };
    });

    // 8. Bobbing coastal marker buoy off the southwest shore
    const buoy = this.createBuoyMesh(darkMat, topMat, accentGlowMat);
    const buoyBase = new THREE.Vector3(-1.82, 0.02, 1.38);
    buoy.position.copy(buoyBase);
    rt.root.add(buoy);
    rt.buoys = [{ mesh: buoy, basePos: buoyBase, phase: 0.6, vel: 0, y: 0 }];
  }

  /** Island 02: UNTITLED #02 — dramatic stepped concrete mountain mesa with emerald pines & summit beacon */
  private buildMesaIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const baseMat = this.registerRole('islandBase', createMatteMaterial({ color: pal.islandBase, roughness: 0.78 }));
    const midMat = this.registerRole('islandMid', createMatteMaterial({ color: pal.islandMid, roughness: 0.72 }));
    const topMat = this.registerRole('islandTop', createMatteMaterial({ color: pal.islandTop, roughness: 0.64 }));
    const darkMat = this.registerRole('rockDark', createMatteMaterial({ color: pal.rockDark, roughness: 0.48 }));
    const foliageDark = this.registerRole('foliageDark', createMatteMaterial({ color: pal.foliageDark, roughness: 0.68 }));
    const foliageMid = this.registerRole('foliageMid', createMatteMaterial({ color: pal.foliageMid, roughness: 0.65 }));
    const accentGlow = this.registerRole(
      'accentGlow',
      createMatteMaterial({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.95, roughness: 0.25 }),
    );

    const tiers = [
      { r: 2.05, h: 0.36, y: -0.12, x: 0, z: 0, seed: 2.4, mat: baseMat },
      { r: 1.62, h: 0.46, y: 0.22, x: -0.1, z: -0.06, seed: 4.1, mat: midMat },
      { r: 1.15, h: 0.52, y: 0.64, x: -0.18, z: -0.14, seed: 6.2, mat: topMat },
      { r: 0.68, h: 0.44, y: 1.12, x: -0.22, z: -0.18, seed: 8.5, mat: midMat },
    ];
    for (const t of tiers) {
      const m = new THREE.Mesh(
        createOrganicTerraceGeometry({ radius: t.r, height: t.h, seed: t.seed, lobes: 4, irregularity: 0.13 }),
        t.mat,
      );
      m.position.set(t.x, t.y, t.z);
      m.castShadow = true;
      m.receiveShadow = true;
      rt.root.add(m);
    }

    // Minimalist faceted pine trees perched on terraces
    const pines: [number, number, number, number, boolean][] = [
      [0.85, 0.66, 0.48, 0.72, false],
      [0.52, 1.14, -0.68, 0.62, true],
      [-1.08, 0.66, 0.55, 0.66, false],
      [-0.85, 1.14, -0.78, 0.55, true],
      [0.18, 0.66, 1.1, 0.5, false],
    ];
    rt.hopTargets = [];
    for (const [px, py, pz, s, bright] of pines) {
      const tree = new THREE.Group();
      tree.position.set(px, py, pz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.28 * s, 7), darkMat);
      trunk.position.y = 0.14 * s;
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.28 * s, 0.56 * s, 6), bright ? foliageMid : foliageDark);
      c1.position.y = 0.48 * s;
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.46 * s, 6), bright ? foliageDark : foliageMid);
      c2.position.y = 0.78 * s;
      c2.castShadow = true;
      tree.add(trunk, c1, c2);
      rt.root.add(tree);
      rt.hopTargets.push({ mesh: tree, baseY: py, vel: 0, y: 0, delay: 0 });
    }

    // Summit radio beacon mast
    const mastX = -0.22;
    const mastZ = -0.18;
    const mastBaseY = 1.56;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.92, 10), darkMat);
    mast.position.set(mastX, mastBaseY + 0.46, mastZ);
    mast.castShadow = true;
    rt.root.add(mast);

    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), accentGlow);
    orb.position.set(mastX, mastBaseY + 0.96, mastZ);
    rt.root.add(orb);
    rt.beaconOrb = orb;

    const bRingGeo = new THREE.RingGeometry(0.16, 0.24, 32);
    bRingGeo.rotateX(-Math.PI / 2);
    const bRingMat = new THREE.MeshBasicMaterial({
      color: pal.accent,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bRing = new THREE.Mesh(bRingGeo, bRingMat);
    bRing.position.set(mastX, mastBaseY + 0.96, mastZ);
    bRing.raycast = () => {};
    rt.root.add(bRing);
    rt.beaconRing = bRing;
  }

  /** Island 03: POCKET LAB — twin concrete atolls linked by minimalist footbridge + tactile signal cubes & buoys */
  private buildPocketLabIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const baseMat = this.registerRole('islandBase', createMatteMaterial({ color: pal.islandBase, roughness: 0.78 }));
    const midMat = this.registerRole('islandMid', createMatteMaterial({ color: pal.islandMid, roughness: 0.72 }));
    const topMat = this.registerRole('islandTop', createMatteMaterial({ color: pal.islandTop, roughness: 0.64 }));
    const darkMat = this.registerRole('rockDark', createMatteMaterial({ color: pal.rockDark, roughness: 0.48 }));
    const woodMat = this.registerRole('woodDeck', createMatteMaterial({ color: pal.woodDeck, roughness: 0.75 }));
    const accentMat = this.registerRole('letterAccent', createMatteMaterial({ color: pal.accent, roughness: 0.34, metalness: 0.1 }));
    const accentGlow = this.registerRole(
      'accentGlow',
      createMatteMaterial({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.9, roughness: 0.25 }),
    );

    // Main western islet
    const mainBase = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 1.55, height: 0.32, seed: 7.3, lobes: 3, irregularity: 0.1 }),
      baseMat,
    );
    mainBase.position.set(-0.55, -0.1, 0.08);
    mainBase.castShadow = true;
    mainBase.receiveShadow = true;
    rt.root.add(mainBase);

    const mainTop = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 1.24, height: 0.28, seed: 7.3, lobes: 3, irregularity: 0.09 }),
      topMat,
    );
    mainTop.position.set(-0.55, 0.2, 0.08);
    mainTop.castShadow = true;
    mainTop.receiveShadow = true;
    rt.root.add(mainTop);

    // Companion eastern islet
    const sideBase = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 0.96, height: 0.28, seed: 9.8, lobes: 3, irregularity: 0.11 }),
      baseMat,
    );
    sideBase.position.set(1.28, -0.1, -0.35);
    sideBase.castShadow = true;
    sideBase.receiveShadow = true;
    rt.root.add(sideBase);

    const sideTop = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 0.72, height: 0.24, seed: 9.8, lobes: 3, irregularity: 0.09 }),
      midMat,
    );
    sideTop.position.set(1.28, 0.16, -0.35);
    sideTop.castShadow = true;
    sideTop.receiveShadow = true;
    rt.root.add(sideTop);

    // Minimalist arched concrete/timber bridge linking the twin islets
    const bridge = new THREE.Mesh(createRoundedBox(1.15, 0.09, 0.34, 0.03, 2), woodMat);
    bridge.position.set(0.42, 0.38, -0.14);
    bridge.rotation.y = 0.24;
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    rt.root.add(bridge);

    // Playful tactile stacked prototype blocks on the main atoll (hop in sequence when tapped!)
    const blockSpecs: { pos: [number, number, number]; size: [number, number, number]; mat: THREE.Material; rotY: number }[] = [
      { pos: [-0.88, 0.68, -0.15], size: [0.52, 0.44, 0.52], mat: darkMat, rotY: 0.2 },
      { pos: [-0.25, 0.64, 0.25], size: [0.46, 0.36, 0.46], mat: accentMat, rotY: -0.3 },
      { pos: [-0.55, 0.59, -0.68], size: [0.38, 0.26, 0.38], mat: midMat, rotY: 0.45 },
      { pos: [1.28, 0.58, -0.35], size: [0.44, 0.38, 0.44], mat: darkMat, rotY: 0.15 },
    ];
    rt.hopTargets = [];
    for (const bs of blockSpecs) {
      const m = new THREE.Mesh(createRoundedBox(bs.size[0], bs.size[1], bs.size[2], 0.06, 3), bs.mat);
      m.position.set(bs.pos[0], bs.pos[1], bs.pos[2]);
      m.rotation.y = bs.rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      rt.root.add(m);
      rt.hopTargets.push({ mesh: m, baseY: bs.pos[1], vel: 0, y: 0, delay: 0 });
    }

    // Two floating tethered signal buoys around the atoll
    const buoy1 = this.createBuoyMesh(darkMat, topMat, accentGlow);
    const buoy2 = this.createBuoyMesh(darkMat, topMat, accentGlow);
    const bPos1 = new THREE.Vector3(0.42, 0.02, 1.32);
    const bPos2 = new THREE.Vector3(1.88, 0.02, 0.72);
    buoy1.position.copy(bPos1);
    buoy2.position.copy(bPos2);
    rt.root.add(buoy1, buoy2);
    rt.buoys = [
      { mesh: buoy1, basePos: bPos1, phase: 0.4, vel: 0, y: 0 },
      { mesh: buoy2, basePos: bPos2, phase: 2.3, vel: 0, y: 0 },
    ];
  }

  /** Island 04: VDV STUDIO — architectural harbor outpost with sculpted 3D V · D · V coastal monument */
  private buildStudioOutpostIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const baseMat = this.registerRole('islandBase', createMatteMaterial({ color: pal.islandBase, roughness: 0.78 }));
    const midMat = this.registerRole('islandMid', createMatteMaterial({ color: pal.islandMid, roughness: 0.7 }));
    const topMat = this.registerRole('islandTop', createMatteMaterial({ color: pal.islandTop, roughness: 0.62 }));
    const woodMat = this.registerRole('woodDeck', createMatteMaterial({ color: pal.woodDeck, roughness: 0.75 }));
    const darkMat = this.registerRole('rockDark', createMatteMaterial({ color: pal.rockDark, roughness: 0.48 }));
    const letterPrimary = this.registerRole(
      'letterPrimary',
      createMatteMaterial({ color: pal.letterPrimary, roughness: 0.36, metalness: 0.1 }),
    );
    const letterAccent = this.registerRole(
      'letterAccent',
      createMatteMaterial({ color: pal.letterAccent, roughness: 0.32, metalness: 0.08 }),
    );
    const accentGlow = this.registerRole(
      'accentGlow',
      createMatteMaterial({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.9, roughness: 0.25 }),
    );

    // Organic outer harbor rock shelf
    const rockBase = new THREE.Mesh(
      createOrganicTerraceGeometry({ radius: 2.18, height: 0.34, seed: 4.9, lobes: 4, irregularity: 0.11, stretchX: 1.15, stretchZ: 0.92 }),
      baseMat,
    );
    rockBase.position.y = -0.12;
    rockBase.castShadow = true;
    rockBase.receiveShadow = true;
    rt.root.add(rockBase);

    // Architectural concrete harbor slab mounted cleanly atop the rock
    const plinth = new THREE.Mesh(createRoundedBox(3.25, 0.32, 2.2, 0.09, 3), topMat);
    plinth.position.set(0, 0.34, -0.05);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    rt.root.add(plinth);

    // Back breakwater ridge
    const ridge = new THREE.Mesh(createRoundedBox(3.0, 0.22, 0.34, 0.06, 2), midMat);
    ridge.position.set(0, 0.6, -0.92);
    ridge.castShadow = true;
    ridge.receiveShadow = true;
    rt.root.add(ridge);

    // Harbor timber pier extending south
    const pier = new THREE.Mesh(createRoundedBox(0.56, 0.1, 1.15, 0.03, 2), woodMat);
    pier.position.set(-1.1, 0.22, 1.45);
    pier.castShadow = true;
    pier.receiveShadow = true;
    rt.root.add(pier);

    // Harbor signal mast on the eastern corner
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.85, 10), darkMat);
    post.position.set(1.38, 0.9, 0.72);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), accentGlow);
    beacon.position.set(1.38, 1.36, 0.72);
    rt.root.add(post, beacon);
    rt.beaconOrb = beacon;

    // Sculpted 3D V · D · V Harbor Monument Letters
    const vGeo = createBeveledLetterGeometry('V', 0.54);
    const dGeo = createBeveledLetterGeometry('D', 0.54);
    const letterScale = 0.52;
    const baseLetterY = 1.01;

    const specs = [
      { geo: vGeo, mat: letterPrimary, x: -0.98 },
      { geo: dGeo, mat: letterAccent, x: 0.0 },
      { geo: vGeo, mat: letterPrimary, x: 0.98 },
    ];
    rt.hopTargets = [];
    for (const s of specs) {
      const m = new THREE.Mesh(s.geo, s.mat);
      m.scale.setScalar(letterScale);
      m.position.set(s.x, baseLetterY, -0.02);
      m.castShadow = true;
      m.receiveShadow = true;
      rt.root.add(m);
      rt.hopTargets.push({ mesh: m, baseY: baseLetterY, vel: 0, y: 0, delay: 0 });
    }
  }

  private createBuoyMesh(
    darkMat: THREE.Material,
    topMat: THREE.Material,
    glowMat: THREE.Material,
  ): THREE.Group {
    const g = new THREE.Group();
    const floatRing = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.14, 14), darkMat);
    floatRing.position.y = 0.04;
    floatRing.castShadow = true;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.34, 8), topMat);
    mast.position.y = 0.24;
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), glowMat);
    light.position.y = 0.44;
    g.add(floatRing, mast, light);
    return g;
  }

  /** Minimalist sailing VDV studio skiff */
  private buildSkiff(pal: StudioPalette): void {
    const hullMat = this.registerRole('boatHull', createMatteMaterial({ color: pal.boatHull, roughness: 0.42, metalness: 0.12 }));
    const cabinMat = this.registerRole('islandTop', createMatteMaterial({ color: pal.islandTop, roughness: 0.6 }));
    const glowMat = this.registerRole(
      'accentGlow',
      createMatteMaterial({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.95, roughness: 0.25 }),
    );

    // Tapered sleek skiff hull
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, 0.42);
    hullShape.quadraticCurveTo(0.22, 0.18, 0.19, -0.34);
    hullShape.lineTo(-0.19, -0.34);
    hullShape.quadraticCurveTo(-0.22, 0.18, 0, 0.42);
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    hullGeo.rotateX(Math.PI / 2);
    hullGeo.translate(0, 0.14, 0);

    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.castShadow = true;
    hull.receiveShadow = true;
    hull.userData.isBoat = true;

    const cabin = new THREE.Mesh(createRoundedBox(0.24, 0.16, 0.26, 0.04, 2), cabinMat);
    cabin.position.set(0, 0.22, -0.06);
    cabin.castShadow = true;
    cabin.userData.isBoat = true;

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.34, 8), hullMat);
    mast.position.set(0, 0.44, -0.06);
    mast.userData.isBoat = true;

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), glowMat);
    beacon.position.set(0, 0.62, -0.06);
    beacon.userData.isBoat = true;

    this.boatGroup.add(hull, cabin, mast, beacon);
    this.scene.add(this.boatGroup);
  }

  /** Subtle dashed nautical sea-lanes connecting the archipelago */
  private buildRoutes(pal: StudioPalette): void {
    for (const [fromId, toId] of ISLAND_ROUTES) {
      const a = getIslandById(fromId);
      const b = getIslandById(toId);
      const p0 = new THREE.Vector3(a.pos[0], 0.035, a.pos[1]);
      const p2 = new THREE.Vector3(b.pos[0], 0.035, b.pos[1]);
      const mid = p0.clone().add(p2).multiplyScalar(0.5);
      // Slight perpendicular nautical arc curve
      const dir = p2.clone().sub(p0);
      const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      mid.addScaledVector(perp, dir.length() * 0.1);

      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
      const pts = curve.getPoints(32);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineDashedMaterial({
        color: pal.routeLine,
        dashSize: 0.24,
        gapSize: 0.22,
        transparent: true,
        opacity: 0.42,
      });
      const line = new THREE.Line(geo, mat);
      line.computeLineDistances();
      line.raycast = () => {};
      this.scene.add(line);
      this.routes.push({ from: fromId, to: toId, line, mat });
    }
  }

  private updateRouteHighlights(): void {
    const pal = getPalette(this.theme);
    for (const r of this.routes) {
      const active = this.selectedId !== null && (r.from === this.selectedId || r.to === this.selectedId);
      r.mat.color.set(active ? pal.accent : pal.routeLine);
      r.mat.opacity = active ? 0.85 : 0.36;
    }
  }

  public addRipple(x: number, z: number, strength = 1.0): void {
    this.ripples[this.rippleCursor].set(x, z, this.elapsed, strength);
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
  }

  public sailBoatToIsland(id: IslandId): void {
    const spec = getIslandById(id);
    const dest = new THREE.Vector3(spec.pos[0] + spec.dockOffset[0], 0.04, spec.pos[1] + spec.dockOffset[1]);
    if (this.boatPos.distanceTo(dest) < 0.25) return;

    this.boatStart.copy(this.boatPos);
    this.boatTarget.copy(dest);
    const mid = this.boatStart.clone().add(this.boatTarget).multiplyScalar(0.5);
    const dir = this.boatTarget.clone().sub(this.boatStart);
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    mid.addScaledVector(perp, Math.min(2.2, dir.length() * 0.22));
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
    this.oceanMat.uniforms.uGrid.value.set(pal.oceanGrid);
    this.oceanMat.uniforms.uFoam.value.set(pal.oceanFoam);
    this.oceanMat.uniforms.uAccent.value.set(pal.accent);
    this.oceanMat.uniforms.uFog.value.set(pal.fog);
    this.oceanMat.uniforms.uIsDark.value = pal.isDark ? 1.0 : 0.0;

    for (const m of this.matRoles.islandBase) m.color.set(pal.islandBase);
    for (const m of this.matRoles.islandMid) m.color.set(pal.islandMid);
    for (const m of this.matRoles.islandTop) m.color.set(pal.islandTop);
    for (const m of this.matRoles.sandTone) m.color.set(pal.sandTone);
    for (const m of this.matRoles.rockDark) m.color.set(pal.rockDark);
    for (const m of this.matRoles.foliageDark) m.color.set(pal.foliageDark);
    for (const m of this.matRoles.foliageMid) m.color.set(pal.foliageMid);
    for (const m of this.matRoles.woodDeck) m.color.set(pal.woodDeck);
    for (const m of this.matRoles.boatHull) m.color.set(pal.boatHull);
    for (const m of this.matRoles.letterPrimary) m.color.set(pal.letterPrimary);
    for (const m of this.matRoles.letterAccent) m.color.set(pal.letterAccent);
    for (const m of this.matRoles.accentGlow) {
      m.color.set(pal.accent);
      m.emissive.set(pal.accent);
    }

    this.updateRouteHighlights();
  }

  public setInteractionLocked(locked: boolean): void {
    this.interactionLocked = locked;
    this.controls.enabled = !locked;
  }

  public goToOverview(immediate = false): void {
    this.selectedId = null;
    this.updateRouteHighlights();

    const aspect = this.camera.aspect;
    const scale = aspect < 0.75 ? 1.48 : aspect < 1.05 ? 1.24 : 1.0;
    const camX = 1.6 * scale;
    const camY = 12.6 * scale;
    const camZ = 16.4 * scale;
    const lookX = 0.0;
    const lookY = 0.1;
    const lookZ = -0.8;

    void this.controls.setLookAt(camX, camY, camZ, lookX, lookY, lookZ, !immediate);
  }

  public focusIsland(id: IslandId, playSound = true): void {
    const rt = this.islands.get(id);
    if (!rt) return;

    const idx = ISLANDS.findIndex((i) => i.id === id);
    this.selectedId = id;
    this.updateRouteHighlights();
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

    // Offset look target slightly so the 3D island frames cleanly beside the desktop dossier or above the mobile sheet!
    const sideShift = isNarrow ? 0 : 1.15;
    const zShift = isNarrow ? 0.65 : 0;

    const lookX = spec.pos[0] + spec.lookOffset[0] + sideShift;
    const lookY = spec.lookOffset[1];
    const lookZ = spec.pos[1] + spec.lookOffset[2] + zShift;

    const camX = spec.pos[0] + spec.cameraOffset[0] * distScale + sideShift * 0.65;
    const camY = spec.cameraOffset[1] * distScale;
    const camZ = spec.pos[1] + spec.cameraOffset[2] * distScale + zShift * 0.65;

    void this.controls.setLookAt(camX, camY, camZ, lookX, lookY, lookZ, true);
  }

  public triggerIslandToy(id: IslandId, withSound = true): void {
    const rt = this.islands.get(id);
    if (!rt) return;

    this.bounceIsland(rt, 0.85);

    if (id === 'shore-sweeper') {
      // Launch live sonar sweep ring across the cove beach!
      rt.sonarActive = true;
      rt.sonarRadius = 0.12;
      if (rt.buriedNodes) {
        for (const n of rt.buriedNodes) {
          n.triggered = false;
        }
      }
      if (withSound) soundEngine.sonarPulse(1.0);
      this.callbacks.onToast('Sonar sweep across Shore Sweeper cove.', true);
    } else if (id === 'untitled-02') {
      rt.beaconPulse = 1.0;
      if (rt.hopTargets) {
        rt.hopTargets.forEach((h, i) => {
          h.delay = i * 0.045;
          h.vel = 3.2;
        });
      }
      if (withSound) soundEngine.sonarPulse(1.28);
      this.callbacks.onToast('Summit beacon pulsed.', true);
    } else if (id === 'pocket-lab') {
      if (rt.hopTargets) {
        rt.hopTargets.forEach((h, i) => {
          h.delay = i * 0.06;
          h.vel = 4.2;
        });
      }
      if (rt.buoys) {
        rt.buoys.forEach((b) => {
          b.vel = -2.8;
          this.addRipple(rt.spec.pos[0] + b.basePos.x, rt.spec.pos[1] + b.basePos.z, 0.9);
        });
      }
      if (withSound) soundEngine.waterPlop(1.22);
      this.callbacks.onToast('Pocket Lab harbor buoys bounced.', true);
    } else if (id === 'vdv-studio') {
      if (rt.hopTargets) {
        rt.hopTargets.forEach((h, i) => {
          h.delay = i * 0.075;
          h.vel = 4.8;
        });
      }
      if (withSound) {
        soundEngine.clack(0.75, 'ceramic');
      }
      this.callbacks.onToast('VDV Outpost monolith pinged.', true);
    }
  }

  private bounceIsland(rt: IslandRuntime, power = 1.0): void {
    rt.bobVel -= 2.35 * power;
    rt.tiltVelX += (Math.random() - 0.5) * 0.32 * power;
    rt.tiltVelZ += (Math.random() - 0.5) * 0.32 * power;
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

      // Check boat hover
      const boatHits = this.raycaster.intersectObject(this.boatGroup, true);
      if (boatHits.length > 0) {
        this.hoveredId = null;
        dom.style.cursor = 'pointer';
        return;
      }

      const islandHit = this.raycastIslands();
      if (islandHit !== this.hoveredId) {
        this.hoveredId = islandHit;
        if (islandHit) {
          soundEngine.tick(1.18);
        }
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

    // 1. Tap the sailing VDV skiff for a playful chime & hop!
    const boatHits = this.raycaster.intersectObject(this.boatGroup, true);
    if (boatHits.length > 0) {
      this.boatHopVel = 3.8;
      this.addRipple(this.boatPos.x, this.boatPos.z, 1.0);
      soundEngine.boatChime();
      this.callbacks.onToast('VDV Skiff — ready to sail.', false);
      return;
    }

    // 2. Tap an island
    const islandId = this.raycastIslands();
    if (islandId) {
      if (this.selectedId === islandId) {
        // Already focused on this island → trigger its tactile toy directly!
        this.triggerIslandToy(islandId, true);
      } else {
        this.focusIsland(islandId, true);
        this.callbacks.onSelectIsland(islandId);
      }
      return;
    }

    // 3. Tap open ocean → spawn tactile water ripple + water plop!
    const oceanHits = this.raycaster.intersectObject(this.oceanMesh, false);
    if (oceanHits.length > 0) {
      const pt = oceanHits[0].point;
      if (pt.length() < 26) {
        this.addRipple(pt.x, pt.z, 1.0);
        soundEngine.waterPlop(0.92 + Math.random() * 0.22);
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
      // Spring ocean buoyancy physics
      const isHovered = this.hoveredId === rt.spec.id;
      const isSelected = this.selectedId === rt.spec.id;
      rt.hoverAmount = THREE.MathUtils.lerp(rt.hoverAmount, isHovered ? 1 : 0, 1 - Math.exp(-12 * dt));

      const restY = Math.sin(t * 1.15 + rt.phase) * 0.045 + rt.hoverAmount * 0.09 + (isSelected ? 0.04 : 0);
      const springK = 26;
      const damping = 5.4;
      rt.bobVel += ((restY - rt.bobY) * springK - rt.bobVel * damping) * dt;
      rt.bobY += rt.bobVel * dt;

      const restTiltX = Math.sin(t * 0.85 + rt.phase) * 0.012;
      const restTiltZ = Math.cos(t * 0.72 + rt.phase) * 0.012;
      rt.tiltVelX += ((restTiltX - rt.tiltX) * 22 - rt.tiltVelX * 4.8) * dt;
      rt.tiltVelZ += ((restTiltZ - rt.tiltZ) * 22 - rt.tiltVelZ * 4.8) * dt;
      rt.tiltX += rt.tiltVelX * dt;
      rt.tiltZ += rt.tiltVelZ * dt;

      rt.root.position.y = rt.bobY;
      rt.root.rotation.x = rt.tiltX;
      rt.root.rotation.z = rt.tiltZ;

      // Lighthouse slowly sweeping beam
      if (rt.lighthouseBeam) {
        rt.lighthouseBeam.rotation.y = t * 0.55;
      }

      // Beacon orb calm pulse
      if (rt.beaconOrb) {
        const pulse = 0.65 + 0.35 * Math.sin(t * 2.6 + rt.phase);
        const mat = rt.beaconOrb.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.6 + pulse * 0.7;
      }

      // Summit expanding beacon ring
      if (rt.beaconRing && rt.beaconPulse > 0.001) {
        rt.beaconPulse = Math.max(0, rt.beaconPulse - dt * 0.9);
        const p = 1 - rt.beaconPulse;
        rt.beaconRing.scale.setScalar(1 + p * 8.5);
        (rt.beaconRing.material as THREE.MeshBasicMaterial).opacity = rt.beaconPulse * 0.85;
      }

      // Shore Sweeper live beach sonar sweep & hidden signal nodes!
      if (rt.sonarRing && rt.sonarActive) {
        rt.sonarRadius += dt * 2.35;
        const maxR = 2.05;
        const progress = Math.min(1, rt.sonarRadius / maxR);
        rt.sonarRing.scale.setScalar(Math.max(0.05, rt.sonarRadius));
        (rt.sonarRing.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.9;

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
            node.tokenMesh.position.y = 0.48 + easedPop * 0.34 + Math.sin(t * 5.2 + node.distFromOrigin) * 0.04;
            node.tokenMesh.rotation.y += dt * 3.2;
            node.tokenMesh.scale.setScalar(Math.max(0.01, fade * easedPop));

            const rMat = node.ringMesh.material as THREE.MeshBasicMaterial;
            rMat.opacity = fade * 0.85;
            node.ringMesh.scale.setScalar(1 + (1 - fade) * 0.6 + Math.sin(t * 6.0) * 0.08);
          } else {
            node.tokenMesh.visible = false;
            (node.ringMesh.material as THREE.MeshBasicMaterial).opacity = 0;
          }
        }
      }

      // Cascading hop targets (VDV letters, Pocket Lab blocks, Mesa pines)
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
              h.vel = Math.abs(h.vel) > 1.2 ? -h.vel * 0.28 : 0;
            }
            h.mesh.position.y = h.baseY + h.y;
          }
        }
      }

      // Floating buoys
      if (rt.buoys) {
        for (const b of rt.buoys) {
          const rest = Math.sin(t * 2.1 + b.phase) * 0.04;
          b.vel += ((rest - b.y) * 24 - b.vel * 4.5) * dt;
          b.y += b.vel * dt;
          b.mesh.position.y = b.basePos.y + b.y;
          b.mesh.rotation.z = Math.sin(t * 1.6 + b.phase) * 0.1;
          b.mesh.rotation.x = Math.cos(t * 1.4 + b.phase) * 0.08;
        }
      }
    });
  }

  private updateSkiff(dt: number): void {
    const t = this.elapsed;

    if (this.boatProgress < 1) {
      const dist = Math.max(1.5, this.boatStart.distanceTo(this.boatTarget));
      const speed = 2.8 / dist;
      this.boatProgress = Math.min(1, this.boatProgress + dt * speed);
      // Smooth cubic ease-in-out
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

      this.boatPos.set(nx, 0.04, nz);
      this.boatWakeAccum += dt;
      if (this.boatWakeAccum > 0.34) {
        this.boatWakeAccum = 0;
        this.addRipple(nx, nz, 0.42);
      }
    }

    // Boat hop physics
    if (Math.abs(this.boatHopY) > 0.001 || Math.abs(this.boatHopVel) > 0.01) {
      this.boatHopVel -= 18 * dt;
      this.boatHopY += this.boatHopVel * dt;
      if (this.boatHopY <= 0) {
        this.boatHopY = 0;
        this.boatHopVel = 0;
      }
    }

    const bob = Math.sin(t * 2.2) * 0.035;
    this.boatGroup.position.set(this.boatPos.x, 0.03 + bob + this.boatHopY, this.boatPos.z);
    this.boatGroup.rotation.y = this.boatYaw;
    this.boatGroup.rotation.z = Math.sin(t * 1.9) * 0.06;
    this.boatGroup.rotation.x = Math.cos(t * 1.5) * 0.04 - (this.boatProgress < 1 ? 0.08 : 0);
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
        visible: inFront && sx > -80 && sx < w + 80 && sy > 52 && sy < h - 68,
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
    this.renderer.dispose();
  }
}
