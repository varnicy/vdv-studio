import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { getPalette, type StudioPalette, type ThemeId } from '../data/palettes';
import { ISLANDS, getIslandById, type IslandId, type IslandSpec } from '../data/islands';
import { soundEngine } from '../audio/soundEngine';
import { createProceduralTextures, type ProceduralTextureSuite } from './ProceduralTextures';
import {
  buildCoastalEnvironment,
  createAtmosphericSky,
  createBathymetryTexture,
  createCoastalOcean,
  type IslandBathymetrySource,
  type OceanSystem,
  type SkySystem,
} from './SkyAndOcean';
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
  type TerrainHandle,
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

export class IslandWorld {
  private container: HTMLElement;
  private callbacks: IslandWorldCallbacks;

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: CameraControls;
  private raycaster = new THREE.Raycaster();
  private envRT: THREE.WebGLRenderTarget | null = null;

  private textures: ProceduralTextureSuite;
  private mats: CoastalMaterials;
  private terrains: TerrainHandle[] = [];
  private bathySources: IslandBathymetrySource[] = [];
  private bathymetryTex!: THREE.DataTexture;

  private theme: ThemeId = 'day';
  private selectedId: IslandId | null = null;
  private hoveredId: IslandId | null = null;
  private interactionLocked = false;

  // Lighting & Atmospheric Sky / Ocean Systems
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private sky!: SkySystem;
  private ocean!: OceanSystem;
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
    const dpr = Math.min(window.devicePixelRatio || 1, IS_MOBILE_OR_TOUCH ? 1.5 : 2.0);

    // 1. Renderer with ACES Filmic cinematic tone mapping & crisp shadows
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = pal.exposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Fog & Matching Physical Sky PMREM Environment Map
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(pal.fogColor);
    this.scene.fog = new THREE.FogExp2(pal.fogColor, 0.0115);

    this.envRT = buildCoastalEnvironment(this.renderer, pal);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.78;

    // 3. Camera & Smooth Damped Orbit Controls
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.25, 220);
    this.controls = new CameraControls(this.camera, this.renderer.domElement);
    this.controls.smoothTime = 0.28;
    this.controls.draggingSmoothTime = 0.14;
    this.controls.minDistance = 5.4;
    this.controls.maxDistance = 30;
    this.controls.minPolarAngle = 0.34;
    this.controls.maxPolarAngle = Math.PI * 0.485; // allow cinematic low-angle views of sky, clouds & sunset!
    this.controls.dollySpeed = 0.85;
    this.controls.truckSpeed = 1.1;

    // 4. Selective HDR Post-Processing (4x MSAA HalfFloat -> Subtle Bloom -> ACES Output)
    this.setupPostProcessing(w, h, pal);

    // 5. Balanced Sunlit Coastal Lighting Rig (forward-right key sun + warm camera-side sky fill)
    this.hemiLight = new THREE.HemisphereLight(pal.hemiSky, pal.hemiGround, pal.hemiIntensity);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(pal.keyColor, pal.keyIntensity);
    this.keyLight.position.set(pal.sunDir[0], Math.max(7.0, pal.sunDir[1]), pal.sunDir[2]);
    this.keyLight.castShadow = true;
    const shadowRes = IS_MOBILE_OR_TOUCH ? 1024 : 2048;
    this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 54;
    const d = 14.2;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.032;
    this.scene.add(this.keyLight);

    // Soft sky-bounce fill from camera-front-left so lighthouse & cottage facades always read crisp & warm
    this.fillLight = new THREE.DirectionalLight(pal.fillColor, pal.fillIntensity);
    this.fillLight.position.set(-11, 10, 14);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(pal.rimColor, pal.rimIntensity);
    this.rimLight.position.set(6, 7, 15);
    this.scene.add(this.rimLight);

    // 6. Procedural PBR Textures & Shared Coastal Materials
    this.textures = createProceduralTextures();
    this.mats = createCoastalMaterials(this.textures, pal);

    // 7. Build Islands FIRST -> Bake Exact 512x512 Archipelago Bathymetry -> Mount Sky & Ocean!
    this.buildAllIslands(pal);
    this.bathymetryTex = createBathymetryTexture(this.bathySources);

    this.sky = createAtmosphericSky(pal);
    this.scene.add(this.sky.mesh);

    this.ocean = createCoastalOcean(pal, this.bathymetryTex, this.ripples);
    this.scene.add(this.ocean.mesh);

    this.buildSailboat();
    this.buildSeabirds();

    this.goToOverview(true);
    this.bindEvents();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private setupPostProcessing(w: number, h: number, pal: StudioPalette): void {
    try {
      const dpr = this.renderer.getPixelRatio();
      const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.floor(w * dpr)), Math.max(1, Math.floor(h * dpr)), {
        type: THREE.HalfFloatType,
        samples: this.renderer.capabilities.isWebGL2 && !IS_MOBILE_OR_TOUCH ? 4 : 0,
      });
      const composer = new EffectComposer(this.renderer, rt);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);

      const renderPass = new RenderPass(this.scene, this.camera);
      // Selective bloom ONLY on HDR highlights (> 1.06): sun glitter diamonds, sun disc & warm lanterns!
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), pal.bloomStrength, 0.56, 1.06);
      const outputPass = new OutputPass();

      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);

      this.composer = composer;
      this.bloomPass = bloomPass;
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }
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
        this.buildPocketLabIsland(runtime, pal);
      } else {
        this.buildVdvHarborIsland(runtime, pal);
      }

      // Tag all non-ignored meshes for instant raycast island selection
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

  /** Island 01: SHORE SWEEPER — Sunlit golden crescent cove, red-and-white striped lighthouse, keeper's cottage & beach camp */
  private buildShoreSweeperIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createCoastalTerrain({
      radius: 2.68,
      seed: 1.8,
      tex: this.textures,
      pal,
      coveDir: [0.58, 0.81],
      heightFn: (x, z, normR) => {
        const shelf = Math.max(0, 1 - Math.pow(normR, 2.35));
        let h = -0.95 + shelf * 1.32;

        // Sheltered flat golden sand cove in southeast (+x, +z)
        const coveDist = Math.hypot(x - 0.65, z - 0.72);
        const coveScoop = Math.exp(-coveDist * coveDist * 0.75) * 0.34;
        h -= coveScoop;

        // Prominent lush coastal bluff headland on northwest (-x, -z) for lighthouse + keeper's cottage
        const bluffDist = Math.hypot(x + 0.72, z + 0.62);
        const bluff = Math.exp(-bluffDist * bluffDist * 0.58) * 1.24;
        const flatCrown = Math.min(0.86, bluff);
        h += flatCrown;

        const relief = (sampleFbm(x * 1.15, z * 1.15, 3.7) - 0.5) * 0.14 * (1 - normR * 0.55);
        return h + relief;
      },
    });
    this.terrains.push(terrain);
    this.bathySources.push({
      worldX: rt.spec.pos[0],
      worldZ: rt.spec.pos[1],
      maxRadius: 2.68,
      sampleHeight: terrain.sampleHeight,
    });
    rt.root.add(terrain.mesh);

    // 1. Hero Red & White Striped Coastal Lighthouse crowned firmly on the headland
    const lh = createCoastalLighthouse(this.mats);
    const lhX = -0.95;
    const lhZ = -0.58;
    lh.group.position.set(lhX, terrain.sampleHeight(lhX, lhZ) - 0.14, lhZ);
    lh.group.rotation.y = 0.35;
    lh.beamPivot.traverse((o) => {
      o.renderOrder = 2;
    });
    rt.root.add(lh.group);
    rt.lighthouseBeam = lh.beamPivot;

    // 2. Cozy Mediterranean Keeper's Cottage with scalloped terracotta roof & drifting smoke
    const cottage = createKeepersCottage(this.mats);
    const cotX = -0.02;
    const cotZ = -0.88;
    cottage.group.position.set(cotX, terrain.sampleHeight(cotX, cotZ) - 0.08, cotZ);
    cottage.group.rotation.y = -0.24;
    cottage.smokePuffs.forEach((p) => {
      p.mesh.renderOrder = 2;
    });
    rt.root.add(cottage.group);
    rt.smokePuffs = cottage.smokePuffs;

    // 3. Weathered 14-plank Cedar Jetty stretching into the crystal-clear turquoise cove
    const jetty = createCedarJetty(this.mats, 1.48);
    jetty.position.set(1.42, 0.14, 0.75);
    jetty.rotation.y = -0.44;
    rt.root.add(jetty);

    // 4. Sunlit Golden Beach Camp (striped beach umbrella, gear crate & Shore Sweeper metal detector!)
    const camp = createBeachCamp(this.mats);
    const campX = 0.06;
    const campZ = 1.02;
    camp.position.set(campX, terrain.sampleHeight(campX, campZ) - 0.02, campZ);
    camp.rotation.y = 0.42;
    rt.root.add(camp);

    // 5. Lush Painterly Coastal Pines + Slender Mediterranean Cypresses grounded at exact terrain heights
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

    // 6. Sunlit meadow grass tufts & wildflowers dotting the upper headland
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

    // 7. Sun-bleached limestone boulders along headland coast & shallow surf
    for (const [bx, bz, br, seed, mossy] of [
      [-1.88, 0.36, 0.36, 2.1, true],
      [-1.55, 0.68, 0.24, 4.4, false],
      [1.55, -0.82, 0.32, 3.3, true],
      [1.82, -0.52, 0.22, 7.1, false],
      [-0.62, 1.54, 0.28, 8.8, false],
      [0.42, -1.68, 0.3, 9.5, true],
    ] as [number, number, number, number, boolean][]) {
      const b = createCoastalBoulder(br, seed, this.mats.stoneDark, mossy ? this.mats.foliageMid : undefined, 0.65);
      b.position.set(bx, Math.max(-0.08, terrain.sampleHeight(bx, bz) - 0.04), bz);
      rt.root.add(b);
    }

    // 8. Live Golden/Aqua Beach Sonar Sweep + 3 Gleaming Buried Brass Treasure Coins!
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
    sonarRing.renderOrder = 2;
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
      nRing.renderOrder = 2;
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

    // 9. Painted red & white coastal channel buoy bobbing off the southwest surf
    const buoy = createHarborBuoy(this.mats);
    const buoyBase = new THREE.Vector3(-2.22, 0.01, 1.56);
    buoy.position.copy(buoyBase);
    rt.root.add(buoy);
    rt.buoys = [{ mesh: buoy, basePos: buoyBase, phase: 0.6, vel: 0, y: 0 }];
  }

  /** Island 02: PROJECT 02 — Terraced emerald cliff mesa, spinning highland windmill watchtower & sparkling waterfall */
  private buildProject02Island(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createCoastalTerrain({
      radius: 2.48,
      seed: 5.4,
      tex: this.textures,
      pal,
      heightFn: (x, z, normR) => {
        const core = Math.max(0, 1 - Math.pow(normR, 2.05));
        const raw = core * 2.02;
        const stepped = Math.floor(raw * 2.0) / 2.0 + Math.pow((raw * 2.0) % 1, 2.3) / 2.0;
        const summit = Math.exp(-((x + 0.2) * (x + 0.2) + (z + 0.2) * (z + 0.2)) * 0.95) * 0.52;
        const n = (sampleFbm(x * 1.2, z * 1.2, 9.2) - 0.5) * 0.2 * (1 - normR * 0.5);
        return -0.9 + stepped * 1.08 + summit + n;
      },
    });
    this.terrains.push(terrain);
    this.bathySources.push({
      worldX: rt.spec.pos[0],
      worldZ: rt.spec.pos[1],
      maxRadius: 2.48,
      sampleHeight: terrain.sampleHeight,
    });
    rt.root.add(terrain.mesh);

    // 1. Stone & Timber Highland Windmill Watchtower crowning the peak!
    const wt = createHighlandWatchtower(this.mats);
    const wx = -0.22;
    const wz = -0.24;
    const wy = terrain.sampleHeight(wx, wz);
    wt.group.position.set(wx, wy - 0.14, wz);
    wt.group.rotation.y = 0.45;
    rt.root.add(wt.group);
    rt.windmillBlades = wt.windmillBlades;
    rt.beaconOrb = wt.beaconOrb;

    // Expanding summit beacon pulse ring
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
    bRing.renderOrder = 2;
    bRing.raycast = () => {};
    rt.root.add(bRing);
    rt.beaconRing = bRing;

    // 2. Sparkling Animated Cliffside Waterfall grounded cleanly to the cliff ledge!
    const wf = createAnimatedWaterfall();
    const wfTopH = Math.max(0.58, terrain.sampleHeight(0.68, 0.74));
    wf.group.position.set(0.74, 0.0, 0.8);
    wf.group.rotation.y = 0.74;
    wf.group.scale.set(1.0, wfTopH / 1.18, 1.0);
    wf.group.traverse((o) => {
      o.renderOrder = 2;
    });
    rt.root.add(wf.group);
    this.waterfallUniforms = wf.uniforms;

    // 3. Lush Highland Pine Grove + Meadow Wildflowers (trees bounce happily on click!)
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

    // Coastal limestone boulders framing the waterfall splash pool & cliffs
    for (const [bx, bz, br, seed] of [
      [0.42, 1.24, 0.34, 1.8],
      [1.26, 0.72, 0.3, 4.9],
      [-1.58, -0.18, 0.32, 7.5],
    ]) {
      const b = createCoastalBoulder(br, seed, this.mats.stoneDark, this.mats.foliageMid, 0.66);
      b.position.set(bx, Math.max(-0.08, terrain.sampleHeight(bx, bz) - 0.05), bz);
      rt.root.add(b);
    }
  }

  /** Island 03: POCKET LAB — Twin sunlit lagoon atolls joined by arched rope footbridge + stilt boathouse */
  private buildPocketLabIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const mainTerrain = createCoastalTerrain({
      radius: 1.78,
      seed: 8.3,
      tex: this.textures,
      pal,
      coveDir: [0.85, 0.52],
      heightFn: (x, z, normR) => {
        const dome = Math.max(0, 1 - Math.pow(normR, 2.35));
        const plateau = Math.min(0.46, dome * 0.94);
        const n = (sampleFbm(x * 1.3, z * 1.3, 3.3) - 0.5) * 0.08;
        return -0.82 + dome * 0.76 + plateau + n;
      },
    });
    mainTerrain.mesh.position.set(-0.62, 0, 0.12);
    this.terrains.push(mainTerrain);
    this.bathySources.push({
      worldX: rt.spec.pos[0] - 0.62,
      worldZ: rt.spec.pos[1] + 0.12,
      maxRadius: 1.78,
      sampleHeight: mainTerrain.sampleHeight,
    });
    rt.root.add(mainTerrain.mesh);

    const sideTerrain = createCoastalTerrain({
      radius: 1.16,
      seed: 12.1,
      tex: this.textures,
      pal,
      coveDir: [-0.8, 0.6],
      heightFn: (x, z, normR) => {
        const dome = Math.max(0, 1 - Math.pow(normR, 2.25));
        const plateau = Math.min(0.36, dome * 0.85);
        const n = (sampleFbm(x * 1.5, z * 1.5, 7.7) - 0.5) * 0.07;
        return -0.78 + dome * 0.7 + plateau + n;
      },
    });
    sideTerrain.mesh.position.set(1.42, 0, -0.36);
    this.terrains.push(sideTerrain);
    this.bathySources.push({
      worldX: rt.spec.pos[0] + 1.42,
      worldZ: rt.spec.pos[1] - 0.36,
      maxRadius: 1.16,
      sampleHeight: sideTerrain.sampleHeight,
    });
    rt.root.add(sideTerrain.mesh);

    // 1. Arched Cedar & Catenary-Rope Footbridge spanning the crystal turquoise channel!
    const bridge = createRopeFootbridge(this.mats);
    bridge.position.set(0.46, 0.34, -0.14);
    bridge.rotation.y = 0.23;
    rt.root.add(bridge);

    // 2. Charming Seaside Stilt Boathouse Workshop nestled along the western lagoon shore
    const boathouse = createStiltBoathouse(this.mats);
    boathouse.position.set(-0.78, 0.36, -0.05);
    boathouse.rotation.y = 0.42;
    rt.root.add(boathouse);

    // 3. Lush Trees & Wildflowers across both islets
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

    // 4. Two painted Red & White Harbor Buoys bobbing in the turquoise channel
    const b1 = createHarborBuoy(this.mats);
    const b2 = createHarborBuoy(this.mats);
    const p1 = new THREE.Vector3(0.42, 0.01, 1.44);
    const p2 = new THREE.Vector3(2.14, 0.01, 0.72);
    b1.position.copy(p1);
    b2.position.copy(p2);
    rt.root.add(b1, b2);
    rt.buoys = [
      { mesh: b1, basePos: p1, phase: 0.4, vel: 0, y: 0 },
      { mesh: b2, basePos: p2, phase: 2.3, vel: 0, y: 0 },
    ];
  }

  /** Island 04: VDV STUDIO — Mediterranean Stone Harbor Citadel, Cypresses & Monumental V · D · V Letters */
  private buildVdvHarborIsland(rt: IslandRuntime, pal: StudioPalette): void {
    const terrain = createCoastalTerrain({
      radius: 2.52,
      seed: 3.8,
      tex: this.textures,
      pal,
      coveDir: [-0.45, 0.89],
      heightFn: (x, z, normR) => {
        const base = Math.max(0, 1 - Math.pow(normR, 2.45));
        const plateau = Math.min(0.44, base * 0.94);
        const n = (sampleFbm(x * 1.15, z * 1.15, 5.1) - 0.5) * 0.09;
        return -0.88 + base * 0.8 + plateau + n;
      },
    });
    this.terrains.push(terrain);
    this.bathySources.push({
      worldX: rt.spec.pos[0],
      worldZ: rt.spec.pos[1],
      maxRadius: 2.52,
      sampleHeight: terrain.sampleHeight,
    });
    rt.root.add(terrain.mesh);

    // 1. Mediterranean Cobblestone Harbor Citadel + Colonnade Arches + Monumental V·D·V
    const citadel = createHarborCitadel(this.mats);
    citadel.group.position.set(0, 0.12, -0.04);
    rt.root.add(citadel.group);
    rt.hopTargets = citadel.hopTargets;
    rt.beaconOrb = citadel.beaconOrb;

    // 2. Framing Mediterranean Cypresses & Coastal Pines flanking the cobblestone bastion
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

    // Coastal boulders around the harbor seawall edges
    for (const [bx, bz, br, seed] of [
      [1.82, -0.42, 0.34, 1.9],
      [-1.88, -0.36, 0.32, 4.3],
      [1.34, 1.18, 0.24, 6.8],
    ]) {
      const b = createCoastalBoulder(br, seed, this.mats.stoneDark, this.mats.foliageMid, 0.62);
      b.position.set(bx, Math.max(-0.08, terrain.sampleHeight(bx, bz) - 0.04), bz);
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

  /** Gliding white coastal seabirds soaring peacefully above the islands */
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

    this.renderer.toneMappingExposure = pal.exposure;
    if (this.bloomPass) {
      this.bloomPass.strength = pal.bloomStrength;
    }

    this.scene.background = new THREE.Color(pal.fogColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(pal.fogColor);
    }

    // Regenerate matching Day / Golden Sunset PMREM sky environment
    const oldEnv = this.envRT;
    this.envRT = buildCoastalEnvironment(this.renderer, pal);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = pal.isDark ? 0.65 : 0.8;
    oldEnv?.dispose();

    this.hemiLight.color.set(pal.hemiSky);
    this.hemiLight.groundColor.set(pal.hemiGround);
    this.hemiLight.intensity = pal.hemiIntensity;
    this.keyLight.color.set(pal.keyColor);
    this.keyLight.intensity = pal.keyIntensity;
    this.keyLight.position.set(pal.sunDir[0], Math.max(7.0, pal.sunDir[1]), pal.sunDir[2]);
    this.fillLight.color.set(pal.fillColor);
    this.fillLight.intensity = pal.fillIntensity;
    this.rimLight.color.set(pal.rimColor);
    this.rimLight.intensity = pal.rimIntensity;

    this.sky.updatePalette(pal);
    this.ocean.updatePalette(pal);

    if (this.waterfallUniforms) {
      this.waterfallUniforms.uColor.value.set(pal.oceanShallow);
      this.waterfallUniforms.uFoam.value.set(pal.oceanFoam);
    }

    this.mats.updatePalette(pal);
    this.terrains.forEach((t) => t.recolor(pal));
  }

  public goToOverview(instant = false): void {
    this.selectedId = null;
    const aspect = this.camera.aspect || 1;
    const isPortrait = aspect < 0.85;
    // Cinematic coastal vista framing ALL 4 islands below + sweeping sunlit sky, clouds & horizon above!
    const camX = isPortrait ? 0.5 : 0.8;
    const camY = isPortrait ? 8.2 : 4.85;
    const camZ = isPortrait ? 21.5 : 17.6;
    const lookY = isPortrait ? 0.8 : 0.9;
    void this.controls.setLookAt(camX, camY, camZ, 0.0, lookY, -2.2, !instant);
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
    rt.bobVel -= 2.1 * power;
    rt.tiltVelX += (Math.random() - 0.5) * 0.24 * power;
    rt.tiltVelZ += (Math.random() - 0.5) * 0.24 * power;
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
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const dpr = Math.min(window.devicePixelRatio || 1, IS_MOBILE_OR_TOUCH ? 1.5 : 2.0);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
  }

  private updateIslands(dt: number): void {
    const t = this.elapsed;

    this.islands.forEach((rt) => {
      const isHovered = this.hoveredId === rt.spec.id;
      const isSelected = this.selectedId === rt.spec.id;
      rt.hoverAmount = THREE.MathUtils.lerp(rt.hoverAmount, isHovered ? 1 : 0, 1 - Math.exp(-12 * dt));

      const restY = Math.sin(t * 1.0 + rt.phase) * 0.032 + rt.hoverAmount * 0.075 + (isSelected ? 0.03 : 0);
      rt.bobVel += ((restY - rt.bobY) * 24 - rt.bobVel * 5.4) * dt;
      rt.bobY += rt.bobVel * dt;

      const restTiltX = Math.sin(t * 0.78 + rt.phase) * 0.008;
      const restTiltZ = Math.cos(t * 0.68 + rt.phase) * 0.008;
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

    // Gentle breeze sway on the billowing mainsail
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
    this.sky.uniforms.uTime.value = this.elapsed;
    this.ocean.uniforms.uTime.value = this.elapsed;
    if (this.waterfallUniforms) {
      this.waterfallUniforms.uTime.value = this.elapsed;
    }

    this.updateIslands(dt);
    this.updateSailboat(dt);
    this.updateSeabirds();

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.emitProjectedPins();
  };

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    this.controls.dispose();
    this.composer?.dispose();
    this.envRT?.dispose();
    this.sky.dispose();
    this.ocean.dispose();
    this.bathymetryTex.dispose();
    this.textures.dispose();
    this.renderer.dispose();
  }
}
