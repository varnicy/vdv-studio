import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import CameraControls from 'camera-controls';
import { getPalette, type StudioPalette, type ThemeId } from '../data/palettes';
import { ISLANDS, getIslandById, type IslandId, type IslandSpec } from '../data/islands';
import { soundEngine } from '../audio/soundEngine';
import { createProceduralTextures, type ProceduralTextureSuite } from './ProceduralTextures';
import { FilmPost } from './FilmPost';
import {
  createFallbackSkyTexture,
  createHdrSkyDome,
  createPhotorealOcean,
  createSeabedFloor,
  loadPureSkyHdri,
  type HdrSkyDome,
  type LoadedSkyHdri,
  type PhotorealOcean,
  type SeabedFloor,
} from './PhotorealOcean';
import {
  createAnimatedWaterfall,
  createBeachCamp,
  createCedarJetty,
  createCoastalBoulder,
  createCoastalLighthouse,
  createCoastalMaterials,
  createCoastalSailboat,
  createCoastalTerrain,
  createHarborBuoy,
  createHarborCitadel,
  createHighlandWatchtower,
  createKeepersCottage,
  createMeadowTuft,
  createMediterraneanCypress,
  createRopeFootbridge,
  createSeabird,
  createStiltBoathouse,
  createStylizedPine,
  sampleFbm,
  type CoastalMaterials,
  type TerrainSharedUniforms,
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
  lighthouseBeam?: THREE.Group;
  windmillBlades?: THREE.Group;
  smokePuffs?: { mesh: THREE.Mesh; phase: number }[];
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

interface SeabirdRuntime {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
  center: THREE.Vector3;
  radiusX: number;
  radiusZ: number;
  height: number;
  speed: number;
  phase: number;
  flapRate: number;
}

const MAX_RIPPLES = 6;
const DAY_SUN_AZIMUTH = -Math.PI * 0.36; // forward-right coastal vista over the ocean
const SUNSET_SUN_AZIMUTH = -Math.PI * 0.43; // golden-hour sun resting right over the horizon

export class IslandWorld {
  private container: HTMLElement;
  private callbacks: IslandWorldCallbacks;

  private renderer: THREE.WebGLRenderer;
  private refractionRT: THREE.WebGLRenderTarget;
  private hdrRT: THREE.WebGLRenderTarget;
  private post: FilmPost;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: CameraControls;
  private raycaster = new THREE.Raycaster();

  private textures: ProceduralTextureSuite;
  private mats: CoastalMaterials;
  private terrainUniforms: TerrainSharedUniforms;

  // Real Poly Haven Pure Sky HDRIs (Day + Golden Dusk)
  private fallbackSkyTex: THREE.DataTexture;
  private fallbackPmremRT: THREE.WebGLRenderTarget;
  private skyCache: Partial<Record<ThemeId, LoadedSkyHdri>> = {};
  private skyDome: HdrSkyDome;
  private seabed: SeabedFloor;
  private ocean: PhotorealOcean;

  private theme: ThemeId = 'day';
  private selectedId: IslandId | null = null;
  private hoveredId: IslandId | null = null;
  private interactionLocked = false;

  // Lighting
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private waterfallUniforms?: { uTime: { value: number }; uColor: { value: THREE.Color }; uFoam: { value: THREE.Color } };

  // World entities
  private islands = new Map<IslandId, IslandRuntime>();
  private seabirds: SeabirdRuntime[] = [];

  // Living Coastal Sailboat
  private boatGroup!: THREE.Group;
  private boatSailPivot!: THREE.Group;
  private boatPos = new THREE.Vector3(2.4, 0.02, 4.1);
  private boatStart = new THREE.Vector3(2.4, 0.02, 4.1);
  private boatCtrl = new THREE.Vector3(2.4, 0.02, 4.1);
  private boatTarget = new THREE.Vector3(2.4, 0.02, 4.1);
  private boatProgress = 1;
  private boatYaw = -0.7;
  private boatHopY = 0;
  private boatHopVel = 0;
  private boatWakeAccum = 0;

  // Interactive Ocean Ripples (x, z, startTime, strength)
  private ripples: THREE.Vector4[] = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0));
  private rippleCursor = 0;

  // Pointer & Tap Detection
  private pointerDownClient = new THREE.Vector2();
  private pointerDownTime = 0;
  private isPointerDown = false;
  private activePointers = new Set<number>();

  // Animation Loop
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private tmpVec = new THREE.Vector3();

  constructor(container: HTMLElement, callbacks: IslandWorldCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    const pal = getPalette(this.theme);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    // Cap DPR cleanly at 1.0 for buttery 60+ FPS with crisp native CSS pixels
    const dpr = Math.min(window.devicePixelRatio || 1, 1.0);
    const pw = Math.max(1, Math.floor(w * dpr));
    const ph = Math.max(1, Math.floor(h * dpr));
    const rw = Math.max(1, Math.floor(pw * 0.4));
    const rh = Math.max(1, Math.floor(ph * 0.4));

    // 1. Pure Linear HDR Renderer (ACES filmic tone-mapping + sRGB happens ONCE in FilmPost!)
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
    this.renderer.shadowMap.needsUpdate = true;
    container.appendChild(this.renderer.domElement);

    // 2. Half-Res Refraction+Depth Target (4x fewer Pass A pixels!) + Full-Res Linear HDR Target
    this.refractionRT = new THREE.WebGLRenderTarget(rw, rh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.refractionRT.depthTexture = new THREE.DepthTexture(rw, rh);
    this.refractionRT.depthTexture.type = THREE.UnsignedIntType;

    this.hdrRT = new THREE.WebGLRenderTarget(pw, ph, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: 0,
    });

    this.post = new FilmPost(this.renderer, pw, ph);

    // 3. Scene & Instant Fallback Sky Environment (upgraded seamlessly to real Poly Haven HDRI on load)
    this.scene = new THREE.Scene();
    this.fallbackSkyTex = createFallbackSkyTexture(pal);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.fallbackPmremRT = pmrem.fromEquirectangular(this.fallbackSkyTex);
    pmrem.dispose();
    this.scene.environment = this.fallbackPmremRT.texture;
    this.scene.environmentIntensity = 0.85;

    // 4. Camera & Smooth Damped Orbit Controls
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.25, 220);
    this.controls = new CameraControls(this.camera, this.renderer.domElement);
    this.controls.smoothTime = 0.28;
    this.controls.draggingSmoothTime = 0.14;
    this.controls.minDistance = 5.4;
    this.controls.maxDistance = 30;
    this.controls.minPolarAngle = 0.34;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.dollySpeed = 0.85;
    this.controls.truckSpeed = 1.1;

    // 5. Initial Sun Direction & Balanced Three-Point Coastal Lighting Rig
    const initSun = new THREE.Vector3(...pal.sunDir).normalize();
    this.terrainUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: initSun.clone() },
    };

    this.hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, 0.72);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(pal.keyColor, 2.55);
    this.keyLight.position.copy(initSun).multiplyScalar(28);
    this.keyLight.position.y = Math.max(8.5, this.keyLight.position.y);
    this.keyLight.castShadow = true;
    const shadowRes = 1024;
    this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 58;
    const d = 14.5;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.032;
    this.scene.add(this.keyLight);

    // Subtle warm sky-bounce fill on camera side so front facades read rich & sculpted
    this.fillLight = new THREE.DirectionalLight(pal.fillColor, 0.72);
    this.fillLight.position.set(-11, 10, 14);
    this.scene.add(this.fillLight);

    // 6. Real Photographed Poly Haven CC0 PBR Textures & Shared Coastal Materials
    this.textures = createProceduralTextures();
    this.mats = createCoastalMaterials(this.textures, pal);

    // 7. Mount Real HDRI Sky Dome, Endless Sunlit Caustics Seabed, and Photorealistic SSR/Refraction Ocean
    this.skyDome = createHdrSkyDome(this.fallbackSkyTex, 0);
    this.scene.add(this.skyDome.mesh);

    this.seabed = createSeabedFloor(initSun, 4.6);
    this.scene.add(this.seabed.mesh);

    this.ocean = createPhotorealOcean(
      this.fallbackSkyTex,
      0,
      initSun,
      new THREE.Vector2(pw, ph),
      this.ripples,
    );
    this.ocean.uniforms.uRefractionTex.value = this.refractionRT.texture;
    this.ocean.uniforms.uDepthTex.value = this.refractionRT.depthTexture;
    this.ocean.uniforms.uNear.value = this.camera.near;
    this.ocean.uniforms.uFar.value = this.camera.far;
    this.scene.add(this.ocean.mesh);

    // 8. Build All 4 Handcrafted Coastal Diorama Islands, Sailboat & Seabirds
    this.buildAllIslands(pal);
    this.buildSailboat();
    this.buildSeabirds();
    this.renderer.shadowMap.needsUpdate = true;

    this.goToOverview(true);
    this.bindEvents();

    // 9. Stream Real Photographed Poly Haven Pure Sky 1K HDRIs (Day immediately, Sunset preloaded!)
    this.preloadPureSkies();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private preloadPureSkies(): void {
    void loadPureSkyHdri(this.renderer, './assets/sky/day_puresky_1k.hdr', DAY_SUN_AZIMUTH)
      .then((loaded) => {
        this.skyCache.day = loaded;
        if (this.theme === 'day') {
          this.applySkyHdri(loaded, false);
        }
      })
      .catch(() => {
        // fallback gradient sky stays gracefully active
      });

    void loadPureSkyHdri(this.renderer, './assets/sky/sunset_puresky_1k.hdr', SUNSET_SUN_AZIMUTH)
      .then((loaded) => {
        this.skyCache.sunset = loaded;
        if (this.theme === 'sunset') {
          this.applySkyHdri(loaded, true);
        }
      })
      .catch(() => {
        // fallback gradient sky stays gracefully active
      });
  }

  private applySkyHdri(loaded: LoadedSkyHdri, isSunset: boolean): void {
    // Rich azure sky tint in Day; warm amber-coral-indigo grading in Sunset (never blows out to white!)
    const skyGain = isSunset ? 0.62 : 0.9;
    const skyTint = new THREE.Color(isSunset ? '#FFCAA0' : '#CCE9FF');
    const pitchLift = isSunset ? 0.06 : 0.14;
    const horizonMist = new THREE.Color(isSunset ? '#D8A276' : '#B8D8EC');

    this.scene.environment = loaded.pmremRT.texture;
    this.scene.environmentIntensity = isSunset ? 0.85 : 0.88;

    this.skyDome.setSky(loaded.texture, loaded.rotationY, skyGain, skyTint, pitchLift, horizonMist);
    this.ocean.setSky(loaded.texture, loaded.rotationY, skyGain, skyTint, pitchLift, horizonMist, loaded.sunDir);
    this.ocean.setThemeColors(isSunset);

    this.terrainUniforms.uSunDir.value.copy(loaded.sunDir);
    this.seabed.uniforms.uSunDir.value.copy(loaded.sunDir);

    // Align directional sun shadow light exactly with the photographed sun in the HDRI!
    this.keyLight.position.copy(loaded.sunDir).multiplyScalar(28);
    this.keyLight.position.y = Math.max(7.2, this.keyLight.position.y);
    this.renderer.shadowMap.needsUpdate = true;

    // Only illuminate the lighthouse volumetric light beam during Golden Dusk / Sunset
    this.islands.forEach((rt) => {
      if (rt.lighthouseBeam) rt.lighthouseBeam.visible = isSunset;
    });
  }

  private buildAllIslands(pal: StudioPalette): void {
    for (let i = 0; i < ISLANDS.length; i++) {
      const spec = ISLANDS[i];
      const root = new THREE.Group();
      root.position.set(spec.pos[0], 0, spec.pos[1]);
      this.scene.add(root);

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
        phase: i * 1.55,
        hoverAmount: 0,
        beaconPulse: 0,
        sonarActive: false,
        sonarRadius: 0,
      };

      if (spec.id === 'shore-sweeper') {
        this.buildShoreSweeperIsland(runtime, pal);
      } else if (spec.id === 'untitled-02') {
        this.buildProject02Island(runtime, pal);
      } else if (spec.id === 'pocket-lab') {
        this.buildPocketLabIsland(runtime);
      } else {
        this.buildVdvHarborIsland(runtime);
      }

      // Collapse ~130 static sub-meshes per island into ~10 material-batched meshes (10x fewer draw calls!)
      this.mergeStaticIslandMeshes(runtime);

      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.raycast !== THREE.Mesh.prototype.raycast) return;
        if ((obj as THREE.Mesh).isMesh) {
          obj.userData.islandId = spec.id;
          runtime.hitMeshes.push(obj);
        }
      });

      this.islands.set(spec.id, runtime);
    }
  }

  /** Batch static opaque island sub-meshes by shared Material into one draw call per material */
  private mergeStaticIslandMeshes(rt: IslandRuntime): void {
    const dynamicObjects = new Set<THREE.Object3D>();
    const markSubtree = (obj?: THREE.Object3D): void => {
      if (!obj) return;
      obj.traverse((child) => dynamicObjects.add(child));
    };

    markSubtree(rt.lighthouseBeam);
    markSubtree(rt.windmillBlades);
    markSubtree(rt.sonarRing);
    markSubtree(rt.beaconRing);
    markSubtree(rt.beaconOrb);
    rt.smokePuffs?.forEach((p) => markSubtree(p.mesh));
    rt.buriedNodes?.forEach((n) => {
      markSubtree(n.tokenMesh);
      markSubtree(n.ringMesh);
    });
    rt.hopTargets?.forEach((h) => markSubtree(h.mesh));
    rt.buoys?.forEach((b) => markSubtree(b.mesh));

    rt.root.updateMatrixWorld(true);
    const invRoot = rt.root.matrixWorld.clone().invert();
    const localMat = new THREE.Matrix4();

    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const toRemove: THREE.Mesh[] = [];

    rt.root.traverse((obj) => {
      if (dynamicObjects.has(obj)) return;
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (Array.isArray(mesh.material)) return;
      const mat = mesh.material;
      // Keep custom terrain (aBiome + onBeforeCompile), shader materials, and transparent glass/waterfalls separate
      if (!(mat instanceof THREE.MeshStandardMaterial)) return;
      if (mat.transparent || mat.vertexColors || mesh.geometry.attributes.aBiome) return;

      localMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geo.applyMatrix4(localMat);

      if (!geo.attributes.normal) {
        geo.computeVertexNormals();
      }
      const posAttr = geo.attributes.position;
      if (!geo.attributes.uv) {
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
      }
      for (const attrName of Object.keys(geo.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
          geo.deleteAttribute(attrName);
        }
      }

      let list = buckets.get(mat);
      if (!list) {
        list = [];
        buckets.set(mat, list);
      }
      list.push(geo);
      toRemove.push(mesh);
    });

    for (const [mat, geos] of buckets) {
      if (geos.length === 0) continue;
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mergedMesh = new THREE.Mesh(merged, mat);
      mergedMesh.castShadow = true;
      mergedMesh.receiveShadow = true;
      rt.root.add(mergedMesh);
    }

    for (const mesh of toRemove) {
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();
    }
  }

  /** Island 01: SHORE SWEEPER — Golden crescent cove, striped lighthouse, terracotta keeper's cottage & beach camp */
  private buildShoreSweeperIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createCoastalTerrain({
      radius: 2.68,
      seed: 1.8,
      tex: this.textures,
      sharedUniforms: this.terrainUniforms,
      coveDir: [0.58, 0.81],
      heightFn: (x, z, normR) => {
        const shelf = Math.max(0, 1 - Math.pow(normR, 2.35));
        let h = -0.95 + shelf * 1.32;

        const coveDist = Math.hypot(x - 0.65, z - 0.72);
        const coveScoop = Math.exp(-coveDist * coveDist * 0.75) * 0.34;
        h -= coveScoop;

        const bluffDist = Math.hypot(x + 0.72, z + 0.62);
        const bluff = Math.exp(-bluffDist * bluffDist * 0.58) * 1.24;
        const flatCrown = Math.min(0.86, bluff);
        h += flatCrown;

        const relief = (sampleFbm(x * 1.15, z * 1.15, 3.7) - 0.5) * 0.14 * (1 - normR * 0.55);
        return h + relief;
      },
    });
    rt.root.add(terrain.mesh);

    const lh = createCoastalLighthouse(this.mats);
    const lhX = -0.95;
    const lhZ = -0.58;
    lh.group.position.set(lhX, terrain.sampleHeight(lhX, lhZ) - 0.14, lhZ);
    lh.group.rotation.y = 0.35;
    rt.root.add(lh.group);
    rt.lighthouseBeam = lh.beamPivot;

    const cottage = createKeepersCottage(this.mats);
    const cotX = -0.02;
    const cotZ = -0.88;
    cottage.group.position.set(cotX, terrain.sampleHeight(cotX, cotZ) - 0.08, cotZ);
    cottage.group.rotation.y = -0.24;
    rt.root.add(cottage.group);
    rt.smokePuffs = cottage.smokePuffs;

    const jetty = createCedarJetty(this.mats, 1.48);
    jetty.position.set(1.42, 0.16, 0.75);
    jetty.rotation.y = -0.44;
    rt.root.add(jetty);

    const camp = createBeachCamp(this.mats);
    const campX = 0.06;
    const campZ = 1.02;
    camp.position.set(campX, terrain.sampleHeight(campX, campZ) - 0.02, campZ);
    camp.rotation.y = 0.42;
    rt.root.add(camp);

    for (const [px, pz, s, seed] of [
      [-1.58, -0.08, 0.82, 1.4],
      [-0.78, -1.36, 0.74, 3.8],
      [-1.32, -1.16, 0.62, 6.1],
      [0.72, -1.04, 0.68, 8.9],
    ]) {
      const pine = createStylizedPine(s, seed, this.mats);
      pine.position.set(px, terrain.sampleHeight(px, pz) - 0.05, pz);
      rt.root.add(pine);
    }

    for (const [cx, cz, s, seed] of [
      [-0.48, -0.42, 0.64, 2.2],
      [0.44, -0.74, 0.56, 5.4],
    ]) {
      const cy = createMediterraneanCypress(s, seed, this.mats);
      cy.position.set(cx, terrain.sampleHeight(cx, cz) - 0.04, cz);
      rt.root.add(cy);
    }

    for (const [gx, gz, seed] of [
      [-0.36, -0.05, 1.1],
      [-1.12, 0.22, 2.5],
      [-0.65, -0.96, 3.9],
      [0.34, -0.34, 4.7],
      [-1.38, -0.62, 6.2],
      [0.12, -1.32, 7.8],
      [-0.18, -0.42, 9.1],
    ]) {
      const tuft = createMeadowTuft(seed, this.mats, true);
      tuft.position.set(gx, terrain.sampleHeight(gx, gz) - 0.01, gz);
      rt.root.add(tuft);
    }

    for (const [bx, bz, br, seed, mossy] of [
      [-1.88, 0.36, 0.36, 2.1, true],
      [-1.55, 0.68, 0.24, 4.4, false],
      [1.55, -0.82, 0.32, 3.3, true],
      [1.82, -0.52, 0.22, 7.1, false],
      [-0.84, 1.34, 0.26, 8.8, false],
      [0.42, -1.68, 0.3, 9.5, true],
    ] as [number, number, number, number, boolean][]) {
      const b = createCoastalBoulder(br, seed, this.mats.stoneDark, mossy ? this.mats.foliageMid : undefined, 0.65);
      b.position.set(bx, Math.max(-0.1, terrain.sampleHeight(bx, bz) - 0.04), bz);
      rt.root.add(b);
    }

    const sonarGeo = new THREE.RingGeometry(0.9, 1.0, 56);
    sonarGeo.rotateX(-Math.PI / 2);
    const sonarMat = new THREE.MeshBasicMaterial({
      color: pal.aquaGlow,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);
    sonarRing.position.set(0.55, terrain.sampleHeight(0.55, 0.55) + 0.08, 0.55);
    sonarRing.raycast = () => {};
    rt.root.add(sonarRing);
    rt.sonarRing = sonarRing;

    const coinCoords: [number, number][] = [
      [0.58, 0.92],
      [1.14, 0.08],
      [0.44, 0.14],
    ];
    rt.buriedNodes = coinCoords.map(([nx, nz]) => {
      const ny = terrain.sampleHeight(nx, nz);
      const tokenMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.04, 20), this.mats.brass);
      tokenMesh.rotation.z = Math.PI / 2;
      tokenMesh.position.set(nx, ny, nz);
      tokenMesh.visible = false;
      tokenMesh.castShadow = true;
      rt.root.add(tokenMesh);

      const nRingGeo = new THREE.RingGeometry(0.16, 0.23, 28);
      nRingGeo.rotateX(-Math.PI / 2);
      const nRingMat = new THREE.MeshBasicMaterial({
        color: '#FFE07A',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false,
      });
      const nRing = new THREE.Mesh(nRingGeo, nRingMat);
      nRing.position.set(nx, ny + 0.07, nz);
      nRing.raycast = () => {};
      rt.root.add(nRing);

      return {
        localPos: new THREE.Vector3(nx, ny, nz),
        tokenMesh,
        ringMesh: nRing,
        revealTimer: 0,
        triggered: false,
        distFromOrigin: Math.hypot(nx - 0.55, nz - 0.55),
      };
    });

    const buoy = createHarborBuoy(this.mats);
    const buoyBase = new THREE.Vector3(-2.22, 0.02, 1.56);
    buoy.position.copy(buoyBase);
    rt.root.add(buoy);
    rt.buoys = [{ mesh: buoy, basePos: buoyBase, phase: 0.6, vel: 0, y: 0 }];
  }

  /** Island 02: PROJECT 02 — Terraced cliff mesa, spinning highland windmill watchtower & waterfall */
  private buildProject02Island(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createCoastalTerrain({
      radius: 2.48,
      seed: 5.4,
      tex: this.textures,
      sharedUniforms: this.terrainUniforms,
      heightFn: (x, z, normR) => {
        const core = Math.max(0, 1 - Math.pow(normR, 2.05));
        const raw = core * 2.02;
        const stepped = Math.floor(raw * 2.0) / 2.0 + Math.pow((raw * 2.0) % 1, 2.3) / 2.0;
        const summit = Math.exp(-((x + 0.2) * (x + 0.2) + (z + 0.2) * (z + 0.2)) * 0.95) * 0.52;
        const n = (sampleFbm(x * 1.2, z * 1.2, 9.2) - 0.5) * 0.2 * (1 - normR * 0.5);
        return -0.9 + stepped * 1.08 + summit + n;
      },
    });
    rt.root.add(terrain.mesh);

    const wt = createHighlandWatchtower(this.mats);
    const wx = -0.22;
    const wz = -0.24;
    const wy = terrain.sampleHeight(wx, wz);
    wt.group.position.set(wx, wy - 0.14, wz);
    wt.group.rotation.y = 0.45;
    rt.root.add(wt.group);
    rt.windmillBlades = wt.windmillBlades;
    rt.beaconOrb = wt.beaconOrb;

    const bRingGeo = new THREE.RingGeometry(0.14, 0.22, 36);
    bRingGeo.rotateX(-Math.PI / 2);
    const bRingMat = new THREE.MeshBasicMaterial({
      color: pal.warmGlow,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const bRing = new THREE.Mesh(bRingGeo, bRingMat);
    bRing.position.set(wx, wy + 1.76, wz);
    bRing.raycast = () => {};
    rt.root.add(bRing);
    rt.beaconRing = bRing;

    const wf = createAnimatedWaterfall();
    const wfTopH = Math.max(0.75, terrain.sampleHeight(0.72, 0.82));
    wf.group.position.set(0.88, 0.0, 0.98);
    wf.group.rotation.y = 0.72;
    wf.group.scale.set(1.15, wfTopH / 1.18, 1.15);
    rt.root.add(wf.group);
    this.waterfallUniforms = wf.uniforms;

    rt.hopTargets = [];
    for (const [px, pz, s, seed] of [
      [0.88, -0.35, 0.8, 2.1],
      [0.36, -1.04, 0.72, 4.7],
      [-1.18, 0.48, 0.78, 7.2],
      [-1.08, -0.82, 0.66, 9.5],
      [-0.25, 1.12, 0.64, 11.3],
      [1.18, 0.14, 0.56, 13.7],
    ]) {
      const pine = createStylizedPine(s, seed, this.mats);
      const py = terrain.sampleHeight(px, pz) - 0.05;
      pine.position.set(px, py, pz);
      rt.root.add(pine);
      rt.hopTargets.push({ mesh: pine, baseY: py, vel: 0, y: 0, delay: 0 });
    }

    for (const [gx, gz, seed] of [
      [0.35, 0.35, 1.4],
      [-0.78, 0.24, 3.2],
      [-0.55, -0.88, 5.1],
      [0.52, -0.62, 6.8],
      [-0.12, 0.64, 8.4],
    ]) {
      const tuft = createMeadowTuft(seed, this.mats, true);
      tuft.position.set(gx, terrain.sampleHeight(gx, gz) - 0.01, gz);
      rt.root.add(tuft);
    }

    for (const [bx, bz, br, seed] of [
      [0.42, 1.24, 0.34, 1.8],
      [1.26, 0.72, 0.3, 4.9],
      [-1.58, -0.18, 0.32, 7.5],
    ]) {
      const b = createCoastalBoulder(br, seed, this.mats.stoneDark, this.mats.foliageMid, 0.66);
      b.position.set(bx, Math.max(-0.1, terrain.sampleHeight(bx, bz) - 0.05), bz);
      rt.root.add(b);
    }
  }

  /** Island 03: POCKET LAB — Twin sunlit lagoon atolls joined by arched rope footbridge + stilt boathouse */
  private buildPocketLabIsland(rt: IslandRuntime): void {
    const mainTerrain = createCoastalTerrain({
      radius: 1.78,
      seed: 8.3,
      tex: this.textures,
      sharedUniforms: this.terrainUniforms,
      coveDir: [0.85, 0.52],
      heightFn: (x, z, normR) => {
        const dome = Math.max(0, 1 - Math.pow(normR, 2.35));
        const plateau = Math.min(0.46, dome * 0.94);
        const n = (sampleFbm(x * 1.3, z * 1.3, 3.3) - 0.5) * 0.08;
        return -0.82 + dome * 0.76 + plateau + n;
      },
    });
    mainTerrain.mesh.position.set(-0.62, 0, 0.12);
    rt.root.add(mainTerrain.mesh);

    const sideTerrain = createCoastalTerrain({
      radius: 1.16,
      seed: 12.1,
      tex: this.textures,
      sharedUniforms: this.terrainUniforms,
      coveDir: [-0.8, 0.6],
      heightFn: (x, z, normR) => {
        const dome = Math.max(0, 1 - Math.pow(normR, 2.25));
        const plateau = Math.min(0.36, dome * 0.85);
        const n = (sampleFbm(x * 1.5, z * 1.5, 7.7) - 0.5) * 0.07;
        return -0.78 + dome * 0.7 + plateau + n;
      },
    });
    sideTerrain.mesh.position.set(1.42, 0, -0.36);
    rt.root.add(sideTerrain.mesh);

    const bridge = createRopeFootbridge(this.mats);
    bridge.position.set(0.46, 0.34, -0.14);
    bridge.rotation.y = 0.23;
    rt.root.add(bridge);

    const boathouse = createStiltBoathouse(this.mats);
    boathouse.position.set(-0.78, 0.36, -0.05);
    boathouse.rotation.y = 0.42;
    rt.root.add(boathouse);

    rt.hopTargets = [];
    for (const [lx, lz, s, seed, onSide] of [
      [-1.36, -0.36, 0.72, 2.4, false],
      [-1.12, 0.68, 0.58, 5.9, false],
      [1.56, -0.62, 0.68, 8.2, true],
      [1.18, -0.02, 0.54, 11.1, true],
    ] as [number, number, number, number, boolean][]) {
      const pine = createStylizedPine(s, seed, this.mats);
      const localY = onSide
        ? sideTerrain.sampleHeight(lx - 1.42, lz + 0.36)
        : mainTerrain.sampleHeight(lx + 0.62, lz - 0.12);
      pine.position.set(lx, localY - 0.05, lz);
      rt.root.add(pine);
      rt.hopTargets.push({ mesh: pine, baseY: localY - 0.05, vel: 0, y: 0, delay: 0 });
    }

    const cy = createMediterraneanCypress(0.62, 4.1, this.mats);
    const cyY = mainTerrain.sampleHeight(-0.22 + 0.62, -0.58 - 0.12);
    cy.position.set(-0.22, cyY - 0.04, -0.58);
    rt.root.add(cy);

    for (const [gx, gz, seed, onSide] of [
      [-0.52, 0.55, 2.2, false],
      [-1.08, 0.12, 4.8, false],
      [1.48, -0.18, 7.1, true],
    ] as [number, number, number, boolean][]) {
      const tuft = createMeadowTuft(seed, this.mats, true);
      const localY = onSide
        ? sideTerrain.sampleHeight(gx - 1.42, gz + 0.36)
        : mainTerrain.sampleHeight(gx + 0.62, gz - 0.12);
      tuft.position.set(gx, localY - 0.01, gz);
      rt.root.add(tuft);
    }

    const b1 = createHarborBuoy(this.mats);
    const b2 = createHarborBuoy(this.mats);
    const p1 = new THREE.Vector3(0.42, 0.02, 1.44);
    const p2 = new THREE.Vector3(2.14, 0.02, 0.72);
    b1.position.copy(p1);
    b2.position.copy(p2);
    rt.root.add(b1, b2);
    rt.buoys = [
      { mesh: b1, basePos: p1, phase: 0.4, vel: 0, y: 0 },
      { mesh: b2, basePos: p2, phase: 2.3, vel: 0, y: 0 },
    ];
  }

  /** Island 04: VDV STUDIO — Mediterranean Stone Harbor Citadel, Cypresses & Monumental V · D · V Letters */
  private buildVdvHarborIsland(rt: IslandRuntime): void {
    const terrain = createCoastalTerrain({
      radius: 2.52,
      seed: 3.8,
      tex: this.textures,
      sharedUniforms: this.terrainUniforms,
      coveDir: [-0.45, 0.89],
      heightFn: (x, z, normR) => {
        const base = Math.max(0, 1 - Math.pow(normR, 2.45));
        const plateau = Math.min(0.44, base * 0.94);
        const n = (sampleFbm(x * 1.15, z * 1.15, 5.1) - 0.5) * 0.09;
        return -0.88 + base * 0.8 + plateau + n;
      },
    });
    rt.root.add(terrain.mesh);

    const citadel = createHarborCitadel(this.mats);
    citadel.group.position.set(0, 0.12, -0.04);
    rt.root.add(citadel.group);
    rt.hopTargets = citadel.hopTargets;
    rt.beaconOrb = citadel.beaconOrb;

    for (const [cx, cz, s, seed] of [
      [-1.36, -0.86, 0.82, 1.3],
      [-1.12, -1.16, 0.68, 3.6],
      [1.36, -0.82, 0.8, 5.9],
      [1.14, -1.14, 0.64, 8.2],
    ]) {
      const cy = createMediterraneanCypress(s, seed, this.mats);
      cy.position.set(cx, terrain.sampleHeight(cx, cz) - 0.04, cz);
      rt.root.add(cy);
    }

    for (const [px, pz, s, seed] of [
      [1.64, 0.22, 0.64, 2.7],
      [-1.66, 0.28, 0.62, 6.4],
    ]) {
      const pine = createStylizedPine(s, seed, this.mats);
      pine.position.set(px, terrain.sampleHeight(px, pz) - 0.05, pz);
      rt.root.add(pine);
    }

    for (const [bx, bz, br, seed] of [
      [1.82, -0.42, 0.34, 1.9],
      [-1.88, -0.36, 0.32, 4.3],
      [1.34, 1.18, 0.24, 6.8],
    ]) {
      const b = createCoastalBoulder(br, seed, this.mats.stoneDark, this.mats.foliageMid, 0.62);
      b.position.set(bx, Math.max(-0.1, terrain.sampleHeight(bx, bz) - 0.04), bz);
      rt.root.add(b);
    }
  }

  private buildSailboat(): void {
    const { group, sailPivot } = createCoastalSailboat(this.mats);
    this.boatGroup = group;
    this.boatSailPivot = sailPivot;
    const flagship = getIslandById('shore-sweeper');
    this.boatPos.set(flagship.pos[0] + flagship.dockOffset[0], 0.02, flagship.pos[1] + flagship.dockOffset[1]);
    this.boatStart.copy(this.boatPos);
    this.boatCtrl.copy(this.boatPos);
    this.boatTarget.copy(this.boatPos);
    this.boatGroup.position.copy(this.boatPos);
    this.scene.add(this.boatGroup);
  }

  private buildSeabirds(): void {
    const birdConfigs: { center: [number, number, number]; rx: number; rz: number; speed: number; phase: number }[] = [
      { center: [-0.2, 4.2, 2.7], rx: 3.1, rz: 2.5, speed: 0.42, phase: 0.0 },
      { center: [-0.2, 4.55, 2.7], rx: 3.4, rz: 2.8, speed: 0.39, phase: 0.7 },
      { center: [-6.2, 4.4, -1.7], rx: 2.8, rz: 2.4, speed: 0.46, phase: 2.1 },
      { center: [-6.2, 4.75, -1.7], rx: 3.1, rz: 2.7, speed: 0.43, phase: 2.65 },
      { center: [6.0, 3.6, -1.1], rx: 3.2, rz: 2.5, speed: 0.4, phase: 4.0 },
      { center: [0.4, 3.9, -6.1], rx: 3.0, rz: 2.6, speed: 0.37, phase: 5.2 },
    ];
    for (const cfg of birdConfigs) {
      const { group, leftWing, rightWing } = createSeabird(this.mats);
      this.scene.add(group);
      this.seabirds.push({
        group,
        leftWing,
        rightWing,
        center: new THREE.Vector3(...cfg.center),
        radiusX: cfg.rx,
        radiusZ: cfg.rz,
        height: cfg.center[1],
        speed: cfg.speed,
        phase: cfg.phase,
        flapRate: 5.8 + (cfg.phase % 1.2),
      });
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
    const isSunset = theme === 'sunset';

    // Update cinema post grade (clean controlled bloom & exposure so Sunset never blows out)
    this.post.compositeMat.uniforms.uExposure.value = isSunset ? 0.94 : 0.98;
    this.post.compositeMat.uniforms.uBloom.value = isSunset ? 0.36 : 0.24;
    this.post.compositeMat.uniforms.uSaturation.value = isSunset ? 1.16 : 1.12;
    this.islands.forEach((rt) => {
      if (rt.lighthouseBeam) rt.lighthouseBeam.visible = isSunset;
    });

    this.hemiLight.color.set(pal.hemiSky);
    this.hemiLight.groundColor.set(pal.hemiGround);
    this.hemiLight.intensity = isSunset ? 0.62 : 0.72;
    this.keyLight.color.set(pal.keyColor);
    this.keyLight.intensity = isSunset ? 2.35 : 2.55;
    this.fillLight.color.set(pal.fillColor);
    this.fillLight.intensity = isSunset ? 0.65 : 0.72;

    this.ocean.setThemeColors(isSunset);
    this.mats.updatePalette(pal);

    if (this.waterfallUniforms) {
      this.waterfallUniforms.uColor.value.set(pal.oceanShallow);
      this.waterfallUniforms.uFoam.value.set(pal.oceanFoam);
    }

    const cached = this.skyCache[theme];
    if (cached) {
      this.applySkyHdri(cached, isSunset);
    } else {
      const url = isSunset ? './assets/sky/sunset_puresky_1k.hdr' : './assets/sky/day_puresky_1k.hdr';
      const az = isSunset ? SUNSET_SUN_AZIMUTH : DAY_SUN_AZIMUTH;
      void loadPureSkyHdri(this.renderer, url, az).then((loaded) => {
        this.skyCache[theme] = loaded;
        if (this.theme === theme) {
          this.applySkyHdri(loaded, isSunset);
        }
      });
    }
  }

  public goToOverview(instant = false): void {
    this.selectedId = null;
    const aspect = this.camera.aspect || 1;
    const isPortrait = aspect < 0.85;
    // Balanced cinematic coastal vista: ALL 4 islands separated cleanly below + real sky & clouds above!
    const camX = isPortrait ? 0.6 : 1.1;
    const camY = isPortrait ? 9.5 : 5.8;
    const camZ = isPortrait ? 21.8 : 17.8;
    const lookY = isPortrait ? 0.8 : 0.85;
    void this.controls.setLookAt(camX, camY, camZ, 0.0, lookY, -1.9, !instant);
  }

  public focusIsland(id: IslandId, playFeedback = true): void {
    const spec = getIslandById(id);
    const rt = this.islands.get(id);
    if (!rt) return;

    this.selectedId = id;
    const isDesktop = (this.container.clientWidth || window.innerWidth) > 840;
    const [ix, iz] = spec.pos;
    const [dx, dy, dz] = spec.cameraOffset;
    const [lx, ly, lz] = spec.lookOffset;

    const targetX = ix + lx + (isDesktop ? 0.72 : 0);
    const targetY = ly;
    const targetZ = iz + lz + (isDesktop ? 0.1 : 0.65);

    void this.controls.setLookAt(ix + dx, dy, iz + dz, targetX, targetY, targetZ, true);

    this.bounceIsland(rt, 1.0);
    this.sailBoatToIsland(id);

    if (playFeedback) {
      const idx = ISLANDS.findIndex((item) => item.id === id);
      soundEngine.islandSelect(idx);
    }
    this.triggerIslandToy(id, false);
  }

  public triggerIslandToy(id: IslandId, withSound = true): void {
    const rt = this.islands.get(id);
    if (!rt) return;

    this.bounceIsland(rt, 0.85);

    if (id === 'shore-sweeper') {
      rt.sonarActive = true;
      rt.sonarRadius = 0.06;
      rt.buriedNodes?.forEach((n) => {
        n.triggered = false;
      });
      if (withSound) soundEngine.sonarPulse(1.0);
    } else if (id === 'untitled-02') {
      rt.beaconPulse = 1.0;
      rt.hopTargets?.forEach((h, i) => {
        h.delay = i * 0.045;
        h.vel = 3.2;
      });
      if (withSound) soundEngine.sonarPulse(1.16);
    } else if (id === 'pocket-lab') {
      rt.hopTargets?.forEach((h, i) => {
        h.delay = i * 0.06;
        h.vel = 3.8;
      });
      rt.buoys?.forEach((b) => {
        b.vel = -2.6;
        this.addRipple(rt.spec.pos[0] + b.basePos.x, rt.spec.pos[1] + b.basePos.z, 0.9);
      });
      if (withSound) soundEngine.keyCascade(3);
    } else if (id === 'vdv-studio') {
      rt.hopTargets?.forEach((h, i) => {
        h.delay = i * 0.075;
        h.vel = 4.6;
      });
      if (withSound) soundEngine.keyCascade(3);
    }
  }

  private bounceIsland(rt: IslandRuntime, power = 1.0): void {
    rt.bobVel -= 2.0 * power;
    rt.tiltVelX += (Math.random() - 0.5) * 0.22 * power;
    rt.tiltVelZ += (Math.random() - 0.5) * 0.22 * power;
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

    const oceanHits = this.raycaster.intersectObject(this.ocean.mesh, false);
    if (oceanHits.length > 0) {
      const pt = oceanHits[0].point;
      if (pt.length() < 34) {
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
    const dpr = Math.min(window.devicePixelRatio || 1, 1.0);
    const pw = Math.max(1, Math.floor(w * dpr));
    const ph = Math.max(1, Math.floor(h * dpr));
    const rw = Math.max(1, Math.floor(pw * 0.4));
    const rh = Math.max(1, Math.floor(ph * 0.4));

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);

    this.refractionRT.dispose();
    this.hdrRT.dispose();

    this.refractionRT = new THREE.WebGLRenderTarget(rw, rh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.refractionRT.depthTexture = new THREE.DepthTexture(rw, rh);
    this.refractionRT.depthTexture.type = THREE.UnsignedIntType;

    this.hdrRT = new THREE.WebGLRenderTarget(pw, ph, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: 0,
    });

    this.ocean.uniforms.uRefractionTex.value = this.refractionRT.texture;
    this.ocean.uniforms.uDepthTex.value = this.refractionRT.depthTexture;
    this.ocean.setResolution(pw, ph);
    this.post.setSize(pw, ph);
  }

  private updateIslands(dt: number): void {
    const t = this.elapsed;

    this.islands.forEach((rt) => {
      const isHovered = this.hoveredId === rt.spec.id;
      const isSelected = this.selectedId === rt.spec.id;
      rt.hoverAmount = THREE.MathUtils.lerp(rt.hoverAmount, isHovered ? 1 : 0, 1 - Math.exp(-12 * dt));

      const restY = Math.sin(t * 1.0 + rt.phase) * 0.025 + rt.hoverAmount * 0.065 + (isSelected ? 0.025 : 0);
      rt.bobVel += ((restY - rt.bobY) * 24 - rt.bobVel * 5.6) * dt;
      rt.bobY += rt.bobVel * dt;

      const restTiltX = Math.sin(t * 0.78 + rt.phase) * 0.006;
      const restTiltZ = Math.cos(t * 0.68 + rt.phase) * 0.006;
      rt.tiltVelX += ((restTiltX - rt.tiltX) * 20 - rt.tiltVelX * 4.8) * dt;
      rt.tiltVelZ += ((restTiltZ - rt.tiltZ) * 20 - rt.tiltVelZ * 4.8) * dt;
      rt.tiltX += rt.tiltVelX * dt;
      rt.tiltZ += rt.tiltVelZ * dt;

      rt.root.position.y = rt.bobY;
      rt.root.rotation.x = rt.tiltX;
      rt.root.rotation.z = rt.tiltZ;

      if (rt.lighthouseBeam) {
        rt.lighthouseBeam.rotation.y = t * 0.55;
      }

      if (rt.windmillBlades) {
        rt.windmillBlades.rotation.x = t * 0.95;
      }

      if (rt.smokePuffs) {
        for (const p of rt.smokePuffs) {
          const cycle = (t * 0.34 + p.phase) % 1;
          p.mesh.position.set(
            -0.22 + Math.sin(cycle * 5.0 + p.phase * 6.0) * 0.06 + cycle * 0.16,
            0.96 + cycle * 0.56,
            -0.09 + cycle * 0.08,
          );
          const s = 0.6 + cycle * 1.35;
          p.mesh.scale.setScalar(s);
          (p.mesh.material as THREE.MeshStandardMaterial).opacity = Math.sin(cycle * Math.PI) * 0.58;
        }
      }

      if (rt.beaconRing && rt.beaconPulse > 0.001) {
        rt.beaconPulse = Math.max(0, rt.beaconPulse - dt * 0.85);
        const p = 1 - rt.beaconPulse;
        rt.beaconRing.scale.setScalar(1 + p * 9.0);
        (rt.beaconRing.material as THREE.MeshBasicMaterial).opacity = rt.beaconPulse * 0.86;
      }

      if (rt.sonarRing && rt.sonarActive) {
        rt.sonarRadius += dt * 2.35;
        const maxR = 2.15;
        const progress = Math.min(1, rt.sonarRadius / maxR);
        rt.sonarRing.scale.setScalar(Math.max(0.05, rt.sonarRadius));
        (rt.sonarRing.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.9;

        if (rt.buriedNodes) {
          rt.buriedNodes.forEach((node, idx) => {
            if (!node.triggered && rt.sonarRadius >= node.distFromOrigin) {
              node.triggered = true;
              node.revealTimer = 3.5;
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
            const pop = node.revealTimer > 3.1 ? (3.5 - node.revealTimer) / 0.4 : 1;
            const easedPop = 1 - Math.pow(1 - Math.min(1, pop), 3);

            node.tokenMesh.visible = true;
            node.tokenMesh.position.y = node.localPos.y + 0.16 + easedPop * 0.36 + Math.sin(t * 5.2 + node.distFromOrigin) * 0.04;
            node.tokenMesh.rotation.y += dt * 3.8;
            node.tokenMesh.scale.setScalar(Math.max(0.01, fade * easedPop));

            const rMat = node.ringMesh.material as THREE.MeshBasicMaterial;
            rMat.opacity = fade * 0.85;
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
          const rest = Math.sin(t * 2.0 + b.phase) * 0.038;
          b.vel += ((rest - b.y) * 24 - b.vel * 4.5) * dt;
          b.y += b.vel * dt;
          b.mesh.position.y = b.basePos.y + b.y;
          b.mesh.rotation.z = Math.sin(t * 1.6 + b.phase) * 0.1;
          b.mesh.rotation.x = Math.cos(t * 1.4 + b.phase) * 0.08;
        }
      }
    });
  }

  private updateSailboat(dt: number): void {
    const t = this.elapsed;

    if (this.boatProgress < 1) {
      const dist = Math.max(1.5, this.boatStart.distanceTo(this.boatTarget));
      const speed = 3.0 / dist;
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
      if (this.boatWakeAccum > 0.34) {
        this.boatWakeAccum = 0;
        this.addRipple(nx, nz, 0.44);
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

    const bob = Math.sin(t * 2.1) * 0.04;
    this.boatGroup.position.set(this.boatPos.x, 0.02 + bob + this.boatHopY, this.boatPos.z);
    this.boatGroup.rotation.y = this.boatYaw;
    this.boatGroup.rotation.z = Math.sin(t * 1.75) * 0.068;
    this.boatGroup.rotation.x = Math.cos(t * 1.4) * 0.042 - (this.boatProgress < 1 ? 0.07 : 0);
    this.boatSailPivot.rotation.y = Math.sin(t * 1.35) * 0.14 + (this.boatProgress < 1 ? 0.16 : 0);
  }

  private updateSeabirds(): void {
    const t = this.elapsed;

    for (const b of this.seabirds) {
      const a = t * b.speed + b.phase;
      const nx = b.center.x + Math.cos(a) * b.radiusX;
      const nz = b.center.z + Math.sin(a) * b.radiusZ;
      const ny = b.height + Math.sin(a * 2.0 + b.phase) * 0.24;

      const vx = -Math.sin(a) * b.radiusX;
      const vz = Math.cos(a) * b.radiusZ;
      b.group.position.set(nx, ny, nz);
      b.group.rotation.y = Math.atan2(vx, vz);
      b.group.rotation.z = -0.18;

      const glideWave = Math.sin(t * 0.8 + b.phase);
      const flapAmp = glideWave > 0 ? 0.48 : 0.12;
      const flap = Math.sin(t * b.flapRate + b.phase * 3.0) * flapAmp + 0.08;
      b.leftWing.rotation.z = flap;
      b.rightWing.rotation.z = -flap;
    }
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
    this.terrainUniforms.uTime.value = this.elapsed;
    this.seabed.uniforms.uTime.value = this.elapsed;
    this.ocean.uniforms.uTime.value = this.elapsed;
    this.ocean.uniforms.uProjMatrix.value.copy(this.camera.projectionMatrix);
    if (this.waterfallUniforms) {
      this.waterfallUniforms.uTime.value = this.elapsed;
    }

    this.updateIslands(dt);
    this.updateSailboat(dt);
    this.updateSeabirds();

    // Pass A: Render pre-water scene (islands, submerged beaches & seabed) + hardware depth at 0.4x res
    this.ocean.mesh.visible = false;
    this.skyDome.mesh.visible = false;
    this.renderer.setRenderTarget(this.refractionRT);
    this.renderer.render(this.scene, this.camera);

    // Pass B: Render full scene with HDRI sky + SSR/depth-refraction ocean into linear HDR target
    this.skyDome.mesh.visible = true;
    this.ocean.mesh.visible = true;
    this.renderer.setRenderTarget(this.hdrRT);
    this.renderer.render(this.scene, this.camera);

    // Pass C: Soft-knee selective HDR bloom + ACES filmic tone-map + sRGB output to screen
    this.post.render(this.hdrRT);

    this.emitProjectedPins();
  };

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    this.controls.dispose();
    this.refractionRT.dispose();
    this.hdrRT.dispose();
    this.post.dispose();
    this.skyDome.dispose();
    this.seabed.dispose();
    this.ocean.dispose();
    this.fallbackSkyTex.dispose();
    this.fallbackPmremRT.dispose();
    Object.values(this.skyCache).forEach((s) => {
      s?.texture.dispose();
      s?.pmremRT.dispose();
    });
    this.textures.dispose();
    this.renderer.dispose();
  }
}
