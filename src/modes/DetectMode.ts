import * as THREE from 'three';
import { getPalette } from '../data/palettes';
import {
  RELIC_CATALOG,
  type ModeId,
  type RelicSpec,
  type ThemeId,
} from '../data/studioData';
import { soundEngine } from '../audio/soundEngine';
import {
  createBeveledLetterGeometry,
  createRoundedBox,
  createTactileMaterial,
  getMicroGrainTexture,
} from '../engine/materials';
import type { SceneManager, TactileMode } from '../engine/SceneManager';

interface BuriedRelic {
  spec: RelicSpec;
  mesh: THREE.Group;
  x: number;
  z: number;
  buriedY: number;
  baseRot: THREE.Euler;
  exposedRatio: number; // 0..1
  wobbleAmp: number;
  state: 'buried' | 'loose' | 'inspecting' | 'extracting' | 'collected';
  stateTimer: number;
  extractStart: THREE.Vector3;
  trayTarget: THREE.Vector3;
  fidgetSpinVel: number;
  fidgetHop: number;
  lastClinkTime: number;
}

interface SoilClod {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  isPebble: boolean;
  bounced: boolean;
  baseScale: number;
}

const BED_W = 9.4;
const BED_D = 6.4;
const SEG_X = 76;
const SEG_Z = 54;
const MAX_DIG_DEPTH = -1.32;
const MAX_BERM_HEIGHT = 0.48;
const RELICS_PER_SITE = 5;

export class DetectMode implements TactileMode {
  public readonly id: ModeId = 'detect';

  private group = new THREE.Group();
  private frameMat!: THREE.MeshPhysicalMaterial;
  private trayMat!: THREE.MeshPhysicalMaterial;
  private sandMesh!: THREE.Mesh;
  private sandGeo!: THREE.PlaneGeometry;
  private sandMat!: THREE.MeshStandardMaterial;

  // Deformable heightmap state
  private baseHeights!: Float32Array;
  private heights!: Float32Array;
  private colors!: Float32Array;
  private dirtyVertices = false;

  // Physical Aluminum Zen Rake Sweeper Bar
  private rakeGroup = new THREE.Group();
  private rakeActive = false;
  private rakeX = -BED_W / 2 - 0.6;
  private pendingNextSite = false;

  // 3D Detector Wand + Weighted Brass Digging Trowel
  private coilGroup = new THREE.Group();
  private coilLedMats: THREE.MeshStandardMaterial[] = [];
  private sonarRing!: THREE.Mesh;
  private reticleRing!: THREE.Mesh;

  private trowelGroup = new THREE.Group();
  private trowelScoopDirt!: THREE.Mesh;
  private trowelScoopMat!: THREE.MeshStandardMaterial;
  private scoopLoad = 0; // 0..1 physical dirt carried inside trowel blade!
  private trowelRecoil = 0; // spring bounce when steel hits buried metal
  private trowelFlickAnim = 0; // upward flick release throw!

  // Heavy spring-coupled cursor for real soil resistance
  private pointerWorld = new THREE.Vector3(0, 0, 0);
  private toolPos = new THREE.Vector3(0, 0, 0);
  private toolVel = new THREE.Vector3(0, 0, 0);
  private strokeDir = new THREE.Vector2(1, 0);
  private pointerOnBed = false;
  private isDigging = false;
  private trowelPlunge = 0;
  private digToolMode: 'auto' | 'scan' | 'dig' = 'auto';

  // Audio, haptics & cadence
  private pingTimer = 0;
  private digSoundTimer = 0;
  private lastDigPos = new THREE.Vector2(999, 999);
  private currentSignal = 0;
  private currentSignalValuable = true;
  private currentDepthCm = 0;
  private hudSyncTimer = 0;

  // Camera focus lean-in during active excavation
  private digZoomBlend = 0;
  private digFocusPt = new THREE.Vector3(0, 0, 0);

  // Site progression & relics
  private siteNumber = 1;
  private totalScore = 0;
  private siteScoops = 0;
  private relics: BuriedRelic[] = [];
  private clods: SoilClod[] = [];
  private clodGeo!: THREE.DodecahedronGeometry;
  private pebbleGeo!: THREE.IcosahedronGeometry;
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  // Soil strata palette
  private colBerm = new THREE.Color('#EFE8DA');
  private colTop = new THREE.Color('#DDD1BC');
  private colMid = new THREE.Color('#AE8B67');
  private colDeep = new THREE.Color('#514033');

  public getCameraPreset(aspect: number): { pos: THREE.Vector3; lookAt: THREE.Vector3 } {
    const narrow = aspect < 0.9 ? 1.52 : aspect < 1.25 ? 1.2 : 1.0;
    return {
      pos: new THREE.Vector3(0.22, 7.65 * narrow, 8.65 * narrow),
      lookAt: new THREE.Vector3(0, -0.15, -0.18),
    };
  }

  public enter(sceneManager: SceneManager): void {
    this.group = new THREE.Group();
    this.clodGeo = new THREE.DodecahedronGeometry(0.09, 0);
    this.pebbleGeo = new THREE.IcosahedronGeometry(0.075, 1);
    this.relics = [];
    this.clods = [];
    this.siteNumber = 1;
    this.totalScore = 0;
    this.isDigging = false;
    this.rakeActive = false;
    this.pendingNextSite = false;
    this.digToolMode = 'auto';
    this.currentSignal = 0;
    this.currentDepthCm = 0;
    this.trowelPlunge = 0;
    this.scoopLoad = 0;
    this.trowelRecoil = 0;
    this.trowelFlickAnim = 0;
    this.digZoomBlend = 0;

    sceneManager.setShadowCenterY(0);
    this.applyThemeColors(sceneManager.getTheme());

    this.buildSandboxFrame(sceneManager);
    this.buildDeformableTerrain();
    this.buildZenRakeBar();
    this.buildDetectorAndTrowel();
    this.spawnSiteRelics();

    sceneManager.scene.add(this.group);
    this.emitHud(sceneManager);
  }

  public exit(sceneManager: SceneManager): void {
    sceneManager.scene.remove(this.group);
    this.disposeGroup(this.group);
    this.relics = [];
    this.clods = [];
    this.coilLedMats = [];
  }

  public onThemeChange(theme: ThemeId, _sceneManager: SceneManager): void {
    this.applyThemeColors(theme);
    const isLight = !getPalette(theme).isDark;
    if (this.frameMat) {
      this.frameMat.color.set(isLight ? '#CFC8BC' : '#26262B');
    }
    if (this.trayMat) {
      this.trayMat.color.set(isLight ? '#222220' : '#313136');
    }
    if (this.trowelScoopMat) {
      this.trowelScoopMat.color.copy(this.colMid);
    }
    this.refreshAllVertexColors();
  }

  private applyThemeColors(theme: ThemeId): void {
    if (!getPalette(theme).isDark) {
      this.colBerm.set('#F0E9DC');
      this.colTop.set('#DDD1BC');
      this.colMid.set('#AE8B67');
      this.colDeep.set('#514033');
    } else {
      this.colBerm.set('#5C554C');
      this.colTop.set('#46413A');
      this.colMid.set('#2E2822');
      this.colDeep.set('#16120F');
    }
  }

  private buildSandboxFrame(sceneManager: SceneManager): void {
    const isLight = !getPalette(sceneManager.getTheme()).isDark;
    this.frameMat = createTactileMaterial({
      color: isLight ? '#CFC8BC' : '#26262B',
      roughness: 0.4,
      metalness: 0.25,
      clearcoat: 0.16,
    });
    this.trayMat = createTactileMaterial({
      color: isLight ? '#222220' : '#313136',
      roughness: 0.34,
      metalness: 0.46,
      clearcoat: 0.2,
    });

    const wallThick = 0.38;
    const wallH = 1.66;
    const wallY = -0.58;

    const north = new THREE.Mesh(createRoundedBox(BED_W + wallThick * 2, wallH, wallThick, 0.08, 3), this.frameMat);
    north.position.set(0, wallY, -BED_D / 2 - wallThick / 2);
    north.castShadow = true;
    north.receiveShadow = true;

    const south = new THREE.Mesh(createRoundedBox(BED_W + wallThick * 2, wallH, wallThick, 0.08, 3), this.frameMat);
    south.position.set(0, wallY, BED_D / 2 + wallThick / 2);
    south.castShadow = true;
    south.receiveShadow = true;

    const west = new THREE.Mesh(createRoundedBox(wallThick, wallH, BED_D, 0.08, 3), this.frameMat);
    west.position.set(-BED_W / 2 - wallThick / 2, wallY, 0);
    west.castShadow = true;
    west.receiveShadow = true;

    const east = new THREE.Mesh(createRoundedBox(wallThick, wallH, BED_D, 0.08, 3), this.frameMat);
    east.position.set(BED_W / 2 + wallThick / 2, wallY, 0);
    east.castShadow = true;
    east.receiveShadow = true;

    // Machined depth ruler ticks along the front inner bevel
    const tickMat = new THREE.MeshBasicMaterial({ color: '#FF4200', transparent: true, opacity: 0.65 });
    for (let x = -4; x <= 4; x += 1) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.015, x % 2 === 0 ? 0.22 : 0.12), tickMat);
      tick.position.set(x, 0.255, BED_D / 2 + wallThick / 2);
      this.group.add(tick);
    }

    // Dark bedrock floor beneath deepest pit
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(BED_W + 0.1, 0.24, BED_D + 0.1),
      new THREE.MeshStandardMaterial({ color: '#261F1A', roughness: 0.94 }),
    );
    floor.position.set(0, MAX_DIG_DEPTH - 0.14, 0);
    floor.receiveShadow = true;

    this.group.add(north, south, west, east, floor);

    // Machined 5-slot Specimen Display Rail along back edge
    const railW = 6.9;
    const railD = 1.12;
    const railZ = -BED_D / 2 - 0.96;
    const rail = new THREE.Mesh(createRoundedBox(railW, 0.34, railD, 0.08, 3), this.trayMat);
    rail.position.set(0, 0.05, railZ);
    rail.castShadow = true;
    rail.receiveShadow = true;
    this.group.add(rail);

    const dockRingMat = new THREE.MeshBasicMaterial({ color: '#FF4200', transparent: true, opacity: 0.6 });
    for (let i = 0; i < RELICS_PER_SITE; i++) {
      const slotX = this.getSpecimenSlotX(i);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.38, 28), dockRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(slotX, 0.225, railZ);
      this.group.add(ring);
    }
  }

  private getSpecimenSlotX(index: number): number {
    const spacing = 1.24;
    return -((RELICS_PER_SITE - 1) * spacing) / 2 + index * spacing;
  }

  private buildDeformableTerrain(): void {
    this.sandGeo = new THREE.PlaneGeometry(BED_W, BED_D, SEG_X, SEG_Z);
    this.sandGeo.rotateX(-Math.PI / 2);

    const vertCount = this.sandGeo.attributes.position.count;
    this.baseHeights = new Float32Array(vertCount);
    this.heights = new Float32Array(vertCount);
    this.colors = new Float32Array(vertCount * 3);

    const posAttr = this.sandGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < vertCount; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      // Crisp Zen kinetic sand grooves + gentle dune contour
      const groove = Math.sin(z * 5.2) * 0.024 + Math.sin(x * 0.95 + z * 0.5) * 0.032;
      this.baseHeights[i] = groove;
      this.heights[i] = groove;
      posAttr.setY(i, groove);
    }

    this.sandGeo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.refreshAllVertexColors();
    this.sandGeo.computeVertexNormals();

    const grain = getMicroGrainTexture();
    grain.repeat.set(9, 6);
    this.sandMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.03,
      bumpMap: grain,
      bumpScale: 0.032,
    });

    this.sandMesh = new THREE.Mesh(this.sandGeo, this.sandMat);
    this.sandMesh.receiveShadow = true;
    this.sandMesh.castShadow = true;
    this.group.add(this.sandMesh);
  }

  /** Physical Dieter-Rams Aluminum Screed / Zen Comb Bar that sweeps across the tray on SMOOTH SAND */
  private buildZenRakeBar(): void {
    this.rakeGroup = new THREE.Group();
    const aluMat = createTactileMaterial({ color: '#DCD7CE', roughness: 0.22, metalness: 0.82, clearcoat: 0.15 });
    const gripMat = createTactileMaterial({ color: '#FF4200', roughness: 0.36, metalness: 0.1 });

    // Main horizontal milled beam spanning BED_D + frame rails
    const beam = new THREE.Mesh(createRoundedBox(0.28, 0.24, BED_D + 0.9, 0.05, 3), aluMat);
    beam.position.set(0, 0.36, 0);
    beam.castShadow = true;
    this.rakeGroup.add(beam);

    // Tactile vermilion end-carriages riding the north & south frame rails
    for (const zSign of [-1, 1]) {
      const cap = new THREE.Mesh(createRoundedBox(0.46, 0.34, 0.42, 0.06, 3), gripMat);
      cap.position.set(0, 0.36, zSign * (BED_D / 2 + 0.24));
      cap.castShadow = true;
      this.rakeGroup.add(cap);
    }

    // Precision comb teeth hanging down into the sand surface
    const toothGeo = new THREE.BoxGeometry(0.1, 0.32, 0.12);
    for (let z = -BED_D / 2 + 0.22; z <= BED_D / 2 - 0.22; z += 0.36) {
      const tooth = new THREE.Mesh(toothGeo, aluMat);
      tooth.position.set(0, 0.14, z);
      tooth.castShadow = true;
      this.rakeGroup.add(tooth);
    }

    this.rakeGroup.position.set(-BED_W / 2 - 0.6, 0, 0);
    this.rakeGroup.visible = false;
    this.group.add(this.rakeGroup);
  }

  private refreshAllVertexColors(): void {
    const vertCount = this.heights.length;
    const tmp = new THREE.Color();
    for (let i = 0; i < vertCount; i++) {
      this.computeStrataColor(this.heights[i], tmp);
      this.colors[i * 3] = tmp.r;
      this.colors[i * 3 + 1] = tmp.g;
      this.colors[i * 3 + 2] = tmp.b;
    }
    const colorAttr = this.sandGeo.attributes.color as THREE.BufferAttribute;
    if (colorAttr) colorAttr.needsUpdate = true;
  }

  private computeStrataColor(h: number, out: THREE.Color): void {
    if (h > 0.055) {
      const t = Math.min(1, (h - 0.055) / 0.24);
      out.copy(this.colTop).lerp(this.colBerm, t);
    } else if (h >= -0.44) {
      const t = Math.min(1, Math.max(0, (0.055 - h) / 0.495));
      out.copy(this.colTop).lerp(this.colMid, t);
    } else {
      const t = Math.min(1, Math.max(0, (-0.44 - h) / 0.72));
      out.copy(this.colMid).lerp(this.colDeep, t);
    }
  }

  private buildDetectorAndTrowel(): void {
    // 1. VDV Industrial Search Coil
    this.coilGroup = new THREE.Group();
    const carbonMat = createTactileMaterial({ color: '#1C1C1B', roughness: 0.34, metalness: 0.22, clearcoat: 0.2 });
    const copperMat = createTactileMaterial({ color: '#D9753B', roughness: 0.24, metalness: 0.84 });
    const aluMat = createTactileMaterial({ color: '#DCD8D0', roughness: 0.22, metalness: 0.8 });

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.068, 16, 40), carbonMat);
    outerRing.rotation.x = Math.PI / 2;
    outerRing.castShadow = true;
    this.coilGroup.add(outerRing);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 12, 32), copperMat);
    innerRing.rotation.x = Math.PI / 2;
    this.coilGroup.add(innerRing);

    const bridge = new THREE.Mesh(createRoundedBox(1.3, 0.08, 0.22, 0.03, 2), carbonMat);
    bridge.castShadow = true;
    this.coilGroup.add(bridge);

    const pod = new THREE.Mesh(createRoundedBox(0.58, 0.15, 0.34, 0.04, 3), aluMat);
    pod.position.set(0, 0.08, 0);
    pod.castShadow = true;
    this.coilGroup.add(pod);

    this.coilLedMats = [];
    for (let i = 0; i < 5; i++) {
      const ledMat = new THREE.MeshStandardMaterial({
        color: '#3A3A38',
        emissive: '#000000',
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      this.coilLedMats.push(ledMat);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.038, 0.15), ledMat);
      led.position.set(-0.18 + i * 0.09, 0.16, 0);
      this.coilGroup.add(led);
    }

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.046, 2.25, 14), aluMat);
    shaft.position.set(0, 1.05, 0.58);
    shaft.rotation.x = 0.48;
    shaft.castShadow = true;
    this.coilGroup.add(shaft);

    this.coilGroup.position.set(0, 0.34, 0);
    this.group.add(this.coilGroup);

    // Expanding sonar wave ring
    this.sonarRing = new THREE.Mesh(
      new THREE.RingGeometry(0.52, 0.62, 40),
      new THREE.MeshBasicMaterial({
        color: '#FF4200',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.sonarRing.rotation.x = -Math.PI / 2;
    this.group.add(this.sonarRing);

    // Tight contracting pinpointer bullseye reticle (locks down when signal is hot!)
    this.reticleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.22, 32),
      new THREE.MeshBasicMaterial({
        color: '#FF4200',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.reticleRing.rotation.x = -Math.PI / 2;
    this.group.add(this.reticleRing);

    // 2. Heavy Machined Brass & Knurled Vermilion Tactile Digging Trowel
    this.trowelGroup = new THREE.Group();
    const brassMat = createTactileMaterial({ color: '#E2AC3E', roughness: 0.22, metalness: 0.88, clearcoat: 0.18 });
    const gripMat = createTactileMaterial({ color: '#FF4200', roughness: 0.44, metalness: 0.08 });

    // Curved brass scoop blade
    const blade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.27, 0.12, 0.84, 18, 1, true, -Math.PI * 0.44, Math.PI * 0.88),
      brassMat,
    );
    blade.rotation.x = Math.PI * 0.2;
    blade.position.set(0, 0.34, 0.06);
    blade.castShadow = true;
    this.trowelGroup.add(blade);

    // Visible 3D dirt mound that physically fills the brass scoop as you carve!
    this.trowelScoopMat = new THREE.MeshStandardMaterial({
      color: this.colMid.clone(),
      roughness: 0.94,
    });
    this.trowelScoopDirt = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 1), this.trowelScoopMat);
    this.trowelScoopDirt.position.set(0, 0.28, 0.16);
    this.trowelScoopDirt.scale.setScalar(0.001);
    this.trowelScoopDirt.castShadow = true;
    this.trowelGroup.add(this.trowelScoopDirt);

    // Ferrule collar + tactile ribbed orange handle
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.14, 16), carbonMat);
    collar.position.set(0, 0.72, 0.18);
    collar.rotation.x = 0.28;
    this.trowelGroup.add(collar);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.098, 0.72, 16), gripMat);
    handle.position.set(0, 1.08, 0.29);
    handle.rotation.x = 0.28;
    handle.castShadow = true;
    this.trowelGroup.add(handle);

    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.098, 0.1, 16), carbonMat);
    pommel.position.set(0, 1.44, 0.39);
    pommel.rotation.x = 0.28;
    this.trowelGroup.add(pommel);

    this.trowelGroup.visible = false;
    this.group.add(this.trowelGroup);
  }

  private buildRelicMesh(spec: RelicSpec): THREE.Group {
    const root = new THREE.Group();

    if (spec.shape === 'gold_v') {
      const mat = createTactileMaterial({ color: spec.color, roughness: 0.16, metalness: 0.94, clearcoat: 0.3 });
      const geo = createBeveledLetterGeometry('V', 0.28);
      geo.scale(0.35, 0.35, 0.35);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    } else if (spec.shape === 'rotary_knob') {
      const bodyMat = createTactileMaterial({ color: spec.color, roughness: 0.18, metalness: 0.88 });
      const markerMat = createTactileMaterial({ color: '#FF4200', roughness: 0.32, metalness: 0.1 });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.34, 24), bodyMat);
      cyl.castShadow = true;
      const notch = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.045, 0.2), markerMat);
      notch.position.set(0, 0.175, -0.1);
      root.add(cyl, notch);
    } else if (spec.shape === 'keycap') {
      const mat = createTactileMaterial({ color: spec.color, roughness: 0.26, metalness: 0.14, clearcoat: 0.38 });
      const cap = new THREE.Mesh(createRoundedBox(0.58, 0.3, 0.58, 0.08, 3), mat);
      cap.castShadow = true;
      const dot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.085, 0.035, 16),
        createTactileMaterial({ color: '#FFFFFF', roughness: 0.28 }),
      );
      dot.position.y = 0.15;
      root.add(cap, dot);
    } else if (spec.shape === 'studio_coin') {
      const mat = createTactileMaterial({ color: spec.color, roughness: 0.22, metalness: 0.68, clearcoat: 0.28 });
      const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 28), mat);
      coin.castShadow = true;
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(0.25, 0.028, 10, 24),
        createTactileMaterial({ color: '#F5E7C4', metalness: 0.88, roughness: 0.18 }),
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.06;
      root.add(coin, rim);
    } else if (spec.shape === 'steel_orb') {
      const mat = createTactileMaterial({ color: spec.color, roughness: 0.08, metalness: 0.96, bumpScale: 0.002 });
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 18), mat);
      orb.castShadow = true;
      root.add(orb);
    } else {
      const mat = createTactileMaterial({ color: spec.color, roughness: 0.7, metalness: 0.58 });
      const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.048, 10, 18), mat);
      ring1.rotation.x = Math.PI / 2;
      ring1.position.x = -0.14;
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.042, 10, 18), mat);
      ring2.rotation.x = Math.PI / 2;
      ring2.position.x = 0.14;
      ring1.castShadow = true;
      ring2.castShadow = true;
      root.add(ring1, ring2);
    }

    return root;
  }

  private clearSiteRelics(): void {
    for (const r of this.relics) {
      this.group.remove(r.mesh);
      r.mesh.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) m.dispose();
        }
      });
    }
    this.relics = [];
  }

  private spawnSiteRelics(): void {
    this.clearSiteRelics();
    this.siteScoops = 0;

    const valuables = RELIC_CATALOG.filter((r) => r.isValuable).sort(() => Math.random() - 0.5);
    const junk = RELIC_CATALOG.find((r) => !r.isValuable)!;
    const chosen: RelicSpec[] = [...valuables.slice(0, RELICS_PER_SITE - 1), junk].sort(() => Math.random() - 0.5);

    const placedCoords: { x: number; z: number }[] = [];
    const marginX = BED_W / 2 - 1.15;
    const marginZ = BED_D / 2 - 1.05;

    chosen.forEach((spec, idx) => {
      let rx = 0;
      let rz = 0;
      for (let attempt = 0; attempt < 40; attempt++) {
        rx = (Math.random() * 2 - 1) * marginX;
        rz = (Math.random() * 2 - 1) * marginZ;
        if (!placedCoords.some((p) => Math.hypot(p.x - rx, p.z - rz) < 2.0)) break;
      }
      placedCoords.push({ x: rx, z: rz });

      const buriedY = -(0.34 + (idx % 3) * 0.16 + Math.random() * 0.08);
      const mesh = this.buildRelicMesh(spec);
      mesh.position.set(rx, buriedY, rz);
      const baseRot = new THREE.Euler(
        (Math.random() - 0.5) * 0.35,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.35,
      );
      mesh.rotation.copy(baseRot);
      mesh.userData = { relicIndex: idx };
      this.group.add(mesh);

      this.relics.push({
        spec,
        mesh,
        x: rx,
        z: rz,
        buriedY,
        baseRot,
        exposedRatio: 0,
        wobbleAmp: 0,
        state: 'buried',
        stateTimer: 0,
        extractStart: new THREE.Vector3(),
        trayTarget: new THREE.Vector3(this.getSpecimenSlotX(idx), 0.44, -BED_D / 2 - 0.96),
        fidgetSpinVel: 0,
        fidgetHop: 0,
        lastClinkTime: 0,
      });
    });
  }

  private sampleHeightAt(wx: number, wz: number): number {
    const u = THREE.MathUtils.clamp((wx + BED_W / 2) / BED_W, 0, 1);
    const v = THREE.MathUtils.clamp((wz + BED_D / 2) / BED_D, 0, 1);
    const gx = Math.round(u * SEG_X);
    const gz = Math.round(v * SEG_Z);
    return this.heights[gz * (SEG_X + 1) + gx] ?? 0;
  }

  /** Directional volume-conserving excavation brush: plows a wave ahead of the blade & loads scoop dirt! */
  private carveAt(wx: number, wz: number, strength: number, sceneManager: SceneManager): void {
    const digRadius = 0.74;
    const outerRadius = 1.38;
    const posAttr = this.sandGeo.attributes.position as THREE.BufferAttribute;
    const colorAttr = this.sandGeo.attributes.color as THREE.BufferAttribute;
    const tmp = new THREE.Color();

    const minGx = Math.max(1, Math.floor(((wx - outerRadius + BED_W / 2) / BED_W) * SEG_X));
    const maxGx = Math.min(SEG_X - 1, Math.ceil(((wx + outerRadius + BED_W / 2) / BED_W) * SEG_X));
    const minGz = Math.max(1, Math.floor(((wz - outerRadius + BED_D / 2) / BED_D) * SEG_Z));
    const maxGz = Math.min(SEG_Z - 1, Math.ceil(((wz + outerRadius + BED_D / 2) / BED_D) * SEG_Z));

    let excavatedAmount = 0;

    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const idx = gz * (SEG_X + 1) + gx;
        const vx = posAttr.getX(idx);
        const vz = posAttr.getZ(idx);
        const dx = vx - wx;
        const dz = vz - wz;
        const dist = Math.hypot(dx, dz);
        if (dist > outerRadius) continue;

        let h = this.heights[idx];
        if (dist < digRadius) {
          // Crisp bowl carve with subtle organic lump texture so walls look genuinely dug by hand
          const falloff = Math.cos((dist / digRadius) * (Math.PI / 2));
          const lump = 0.88 + 0.24 * Math.sin(vx * 11 + vz * 9);
          const delta = falloff * falloff * strength * lump;
          const nextH = Math.max(MAX_DIG_DEPTH, h - delta);
          excavatedAmount += h - nextH;
          h = nextH;
        } else {
          // DIRECTIONAL PLOWED BERM! Pushes a bolder crest ahead/beside your stroke direction
          const rimT = (dist - digRadius) / (outerRadius - digRadius);
          const rimBell = Math.sin(rimT * Math.PI);
          const invD = dist > 0.001 ? 1 / dist : 0;
          const align = (dx * invD) * this.strokeDir.x + (dz * invD) * this.strokeDir.y;
          const directionalBoost = 1.0 + Math.max(-0.35, align * 0.85);
          h = Math.min(MAX_BERM_HEIGHT, h + rimBell * strength * 0.25 * directionalBoost);
        }

        this.heights[idx] = h;
        posAttr.setY(idx, h);

        this.computeStrataColor(h, tmp);
        colorAttr.setXYZ(idx, tmp.r, tmp.g, tmp.b);
      }
    }

    if (excavatedAmount > 0.002) {
      posAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
      this.dirtyVertices = true;

      const surfaceH = this.sampleHeightAt(wx, wz);
      this.currentDepthCm = Math.max(0, Math.round(-surfaceH * 100));

      // Fill the brass trowel blade with visible scooped dirt!
      this.scoopLoad = Math.min(1, this.scoopLoad + excavatedAmount * 0.085);
      this.trowelScoopMat.color.copy(surfaceH < -0.44 ? this.colDeep : this.colMid);

      // Launch chunky dirt clods along the stroke direction!
      this.spawnSoilClods(wx, surfaceH + 0.08, wz, surfaceH < -0.42 ? this.colDeep : this.colMid, 3, false);

      // Occasional buried river pebble pops out with a crisp tactile knock!
      if (Math.random() < 0.09) {
        this.spawnSoilClods(wx, surfaceH + 0.12, wz, new THREE.Color('#9A938A'), 1, true);
        soundEngine.pebbleKnock();
      }

      if (this.digSoundTimer <= 0) {
        const depthRatio = Math.min(1, Math.max(0, -surfaceH / Math.abs(MAX_DIG_DEPTH)));
        soundEngine.digCrunch(depthRatio);
        soundEngine.haptic(6);
        sceneManager.addShake(0.018 + depthRatio * 0.012);
        this.digSoundTimer = 0.08;
        this.siteScoops++;
      }

      this.checkRelicExposure(wx, wz, sceneManager);
    }
  }

  private spawnSoilClods(
    x: number,
    y: number,
    z: number,
    color: THREE.Color,
    count: number,
    isPebble: boolean,
    throwSpeedBoost = 1,
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.clods.length > 68) break;
      const mat = new THREE.MeshStandardMaterial({
        color: color.clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.09),
        roughness: isPebble ? 0.45 : 0.94,
        metalness: isPebble ? 0.08 : 0.01,
      });
      const mesh = new THREE.Mesh(isPebble ? this.pebbleGeo : this.clodGeo, mat);
      const baseScale = isPebble ? 0.7 + Math.random() * 0.65 : 0.55 + Math.random() * 1.1;
      mesh.scale.setScalar(baseScale);
      mesh.position.set(x + (Math.random() - 0.5) * 0.24, y, z + (Math.random() - 0.5) * 0.24);
      mesh.castShadow = true;
      this.group.add(mesh);

      const spreadAngle = Math.atan2(this.strokeDir.y, this.strokeDir.x) + (Math.random() - 0.5) * 2.1;
      const speed = (1.5 + Math.random() * 2.9) * throwSpeedBoost;
      this.clods.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(spreadAngle) * speed,
          (2.6 + Math.random() * 2.7) * throwSpeedBoost,
          Math.sin(spreadAngle) * speed,
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
        ),
        life: 0,
        maxLife: isPebble ? 2.4 : 1.7 + Math.random() * 0.7,
        isPebble,
        bounced: false,
        baseScale,
      });
    }
  }

  /** Flick out the loaded mound of dirt when the user lifts the trowel! */
  private flickOutScoop(sceneManager: SceneManager): void {
    if (this.scoopLoad < 0.14) return;
    const count = Math.min(10, 3 + Math.round(this.scoopLoad * 7));
    const surfaceH = this.sampleHeightAt(this.toolPos.x, this.toolPos.z);
    this.spawnSoilClods(
      this.toolPos.x,
      surfaceH + 0.22,
      this.toolPos.z,
      this.trowelScoopMat.color,
      count,
      false,
      1.28,
    );
    soundEngine.dirtScatter(this.scoopLoad);
    sceneManager.addShake(0.025 * this.scoopLoad);
    this.trowelFlickAnim = 1.0;
    this.scoopLoad = 0;
  }

  private checkRelicExposure(digX: number, digZ: number, sceneManager: SceneManager): void {
    const now = performance.now();

    for (const r of this.relics) {
      if (r.state !== 'buried' && r.state !== 'loose') continue;

      const dist = Math.hypot(digX - r.x, digZ - r.z);
      if (dist > 1.38) continue;

      const sampleOffsets = [
        [0, 0],
        [0.27, 0],
        [-0.27, 0],
        [0, 0.27],
        [0, -0.27],
      ];
      let cleared = 0;
      let grazed = false;
      for (const [ox, oz] of sampleOffsets) {
        const sandY = this.sampleHeightAt(r.x + ox, r.z + oz);
        if (sandY <= r.buriedY + 0.16) cleared++;
        if (sandY <= r.buriedY + 0.28) grazed = true;
      }

      r.exposedRatio = cleared / sampleOffsets.length;

      // STAGE 1: Trowel physically hits buried metal -> Steel recoil + sharp TINK! + micro hit-stop!
      if (grazed && r.exposedRatio < 0.6 && now - r.lastClinkTime > 230) {
        r.lastClinkTime = now;
        this.trowelRecoil = 1.0;
        r.wobbleAmp = Math.max(r.wobbleAmp, 0.35);
        soundEngine.metallicClink();
        soundEngine.haptic([12, 16, 10]);
        sceneManager.addShake(0.085);
        sceneManager.triggerHitStop(0.028, 0.25);
        sceneManager.spawnBurst(new THREE.Vector3(r.x, r.buriedY + 0.2, r.z), '#FFF3C4', 8, 4.2);
      }

      // STAGE 2: Loosened in earth socket -> Relic visibly wobbles & rattles waiting to pry free!
      if (r.exposedRatio >= 0.55 && r.exposedRatio < 0.85 && r.state === 'buried') {
        r.state = 'loose';
        r.wobbleAmp = 1.0;
        soundEngine.relicWobble();
        sceneManager.callbacks.onToast('METAL EXPOSED! KEEP DIGGING OR CLICK IT TO PRY FREE.', 'default');
      } else if (r.state === 'loose' && now - r.lastClinkTime > 190) {
        r.lastClinkTime = now;
        r.wobbleAmp = 1.0;
        this.trowelRecoil = 0.7;
        soundEngine.relicWobble();
      }

      // STAGE 3: Fully cleared -> Suction PRY-POP! + Hero inspection spin!
      if (r.exposedRatio >= 0.85) {
        this.pryFreeRelic(r, sceneManager);
      }
    }
  }

  private pryFreeRelic(r: BuriedRelic, sceneManager: SceneManager): void {
    r.state = 'inspecting';
    r.stateTimer = 0;
    r.extractStart.copy(r.mesh.position);
    this.totalScore += r.spec.value;
    this.trowelRecoil = 1.0;

    soundEngine.relicPryPop();
    window.setTimeout(() => soundEngine.relicUnearthed(r.spec.isValuable), 75);
    sceneManager.addShake(r.spec.isValuable ? 0.2 : 0.1);
    sceneManager.triggerHitStop(0.06, 0.18);
    sceneManager.spawnBurst(new THREE.Vector3(r.x, r.buriedY + 0.28, r.z), r.spec.color, 22, 6.0);
    sceneManager.spawnShockRing(new THREE.Vector3(r.x, Math.max(-0.18, r.buriedY + 0.22), r.z), r.spec.color, 3.2);

    sceneManager.callbacks.onToast(
      `PRIED FREE: ${r.spec.name} (+$${r.spec.value}) — ${r.spec.quip}`,
      r.spec.isValuable ? 'accent' : 'smug',
    );

    const remaining = this.relics.filter((item) => item.state === 'buried' || item.state === 'loose').length;
    if (remaining === 0) {
      window.setTimeout(() => {
        soundEngine.stageClear();
        sceneManager.callbacks.onToast(`SITE ${String(this.siteNumber).padStart(2, '0')} CLEARED. CLICK RACKED RELICS TO FIDGET.`, 'accent');
      }, 950);
    }

    this.emitHud(sceneManager);
  }

  private startZenRakeSweep(nextSite: boolean, sceneManager: SceneManager): void {
    if (this.rakeActive) return;
    this.rakeActive = true;
    this.pendingNextSite = nextSite;
    this.rakeX = -BED_W / 2 - 0.55;
    this.rakeGroup.position.set(this.rakeX, 0, 0);
    this.rakeGroup.visible = true;
    this.isDigging = false;
    this.scoopLoad = 0;

    soundEngine.rakeSweep(0.88);
    soundEngine.haptic([12, 30, 12, 30, 12]);
    sceneManager.callbacks.onToast(
      nextSite
        ? `SWEEPING & SEEDING SITE ${String(this.siteNumber + 1).padStart(2, '0')}...`
        : 'Aluminum screed bar leveling kinetic sand...',
      'default',
    );
  }

  public onAction(action: string, sceneManager: SceneManager): void {
    if (action === 'toggle_tool') {
      this.digToolMode = this.digToolMode === 'dig' ? 'scan' : 'dig';
      soundEngine.thock(this.digToolMode === 'dig' ? 0.9 : 1.2);
      this.emitHud(sceneManager);
    } else if (action === 'smooth') {
      this.startZenRakeSweep(false, sceneManager);
    } else if (action === 'new_site') {
      this.startZenRakeSweep(true, sceneManager);
    }
  }

  private raycastToSand(ndc: THREE.Vector2, sceneManager: SceneManager): boolean {
    sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);
    const hit = new THREE.Vector3();
    if (!sceneManager.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      this.pointerOnBed = false;
      return false;
    }
    const halfW = BED_W / 2 - 0.15;
    const halfD = BED_D / 2 - 0.15;
    const inside = Math.abs(hit.x) <= halfW && Math.abs(hit.z) <= halfD;
    this.pointerWorld.set(
      THREE.MathUtils.clamp(hit.x, -halfW, halfW),
      0,
      THREE.MathUtils.clamp(hit.z, -halfD, halfD),
    );
    this.pointerOnBed = inside;
    return inside;
  }

  public onPointerDown(e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    if (this.rakeActive) return;

    // 1. Check if clicking a LOOSE relic in a hole (instant pry!) OR a COLLECTED relic on the specimen rail (tactile fidget spin!)
    sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);
    const interactiveRelics = this.relics.filter((r) => r.state === 'loose' || r.state === 'collected');
    if (interactiveRelics.length > 0) {
      const hits = sceneManager.raycaster.intersectObjects(
        interactiveRelics.map((r) => r.mesh),
        true,
      );
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && obj.userData.relicIndex === undefined) obj = obj.parent;
        if (obj && typeof obj.userData.relicIndex === 'number') {
          const relic = this.relics[obj.userData.relicIndex];
          if (relic.state === 'loose') {
            this.pryFreeRelic(relic, sceneManager);
            return;
          }
          if (relic.state === 'collected') {
            relic.fidgetSpinVel = 16;
            relic.fidgetHop = 1.0;
            soundEngine.clack(0.75, relic.spec.isValuable ? 'metal' : 'ceramic');
            soundEngine.haptic(8);
            sceneManager.spawnBurst(relic.trayTarget.clone().add(new THREE.Vector3(0, 0.15, 0)), relic.spec.color, 7, 3.0);
            return;
          }
        }
      }
    }

    // 2. Normal sand bed plunge & dig
    const inside = this.raycastToSand(ndc, sceneManager);
    if (!inside) return;

    const shouldDig =
      e.pointerType === 'mouse'
        ? this.digToolMode !== 'scan'
        : this.digToolMode === 'dig' || this.digToolMode === 'auto';

    if (shouldDig) {
      this.isDigging = true;
      this.digFocusPt.copy(this.pointerWorld);
      this.lastDigPos.set(this.pointerWorld.x, this.pointerWorld.z);
      soundEngine.digPlunge();
      sceneManager.addShake(0.05);
      this.carveAt(this.pointerWorld.x, this.pointerWorld.z, 0.3, sceneManager);
      sceneManager.setCursor('crosshair');
    } else {
      this.isDigging = false;
      sceneManager.setCursor('grabbing');
    }
  }

  public onPointerMove(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    const inside = this.raycastToSand(ndc, sceneManager);
    if (!inside && !this.isDigging) {
      // Check hover over racked relics for tactile pointer feedback
      sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);
      const racked = this.relics.filter((r) => r.state === 'collected').map((r) => r.mesh);
      const hitRacked = racked.length > 0 && sceneManager.raycaster.intersectObjects(racked, true).length > 0;
      sceneManager.setCursor(hitRacked ? 'pointer' : 'default');
      return;
    }

    if (this.isDigging) {
      this.digFocusPt.lerp(this.pointerWorld, 0.35);
      const dx = this.toolPos.x - this.lastDigPos.x;
      const dz = this.toolPos.z - this.lastDigPos.y;
      const moved = Math.hypot(dx, dz);
      if (moved > 0.1) {
        this.strokeDir.set(dx / moved, dz / moved);
        this.carveAt(this.toolPos.x, this.toolPos.z, 0.18, sceneManager);
        this.lastDigPos.set(this.toolPos.x, this.toolPos.z);
      }
      sceneManager.setCursor('crosshair');
    } else {
      sceneManager.setCursor(this.digToolMode === 'dig' ? 'crosshair' : 'none');
    }
  }

  public onPointerUp(_e: PointerEvent, _ndc: THREE.Vector2, sceneManager: SceneManager): void {
    if (this.isDigging) {
      this.flickOutScoop(sceneManager);
    }
    this.isDigging = false;
    sceneManager.setCursor(this.pointerOnBed ? (this.digToolMode === 'dig' ? 'crosshair' : 'none') : 'default');
  }

  public onKeyDown(e: KeyboardEvent, sceneManager: SceneManager): void {
    if (e.key.toLowerCase() === 'r') {
      this.startZenRakeSweep(false, sceneManager);
    } else if (e.key.toLowerCase() === 'n') {
      this.startZenRakeSweep(true, sceneManager);
    } else if (e.code === 'Space' && this.pointerOnBed && !this.rakeActive) {
      e.preventDefault();
      soundEngine.digPlunge();
      this.carveAt(this.toolPos.x, this.toolPos.z, 0.32, sceneManager);
      this.flickOutScoop(sceneManager);
    }
  }

  public update(dt: number, elapsed: number, sceneManager: SceneManager): void {
    // 1. Animate Physical Aluminum Zen Rake Bar leveling vertices column-by-column as it glides!
    if (this.rakeActive) {
      const prevRakeX = this.rakeX;
      this.rakeX += dt * 11.8;
      this.rakeGroup.position.x = this.rakeX;

      const posAttr = this.sandGeo.attributes.position as THREE.BufferAttribute;
      const colorAttr = this.sandGeo.attributes.color as THREE.BufferAttribute;
      const tmp = new THREE.Color();
      let changed = false;

      for (let i = 0; i < this.heights.length; i++) {
        const vx = posAttr.getX(i);
        if (vx >= prevRakeX - 0.4 && vx <= this.rakeX + 0.18) {
          const targetH = this.baseHeights[i];
          if (Math.abs(this.heights[i] - targetH) > 0.001) {
            this.heights[i] = targetH;
            posAttr.setY(i, targetH);
            this.computeStrataColor(targetH, tmp);
            colorAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
            changed = true;
          }
        }
      }

      if (changed) {
        posAttr.needsUpdate = true;
        colorAttr.needsUpdate = true;
        this.dirtyVertices = true;
      }

      // Little puff of fine sand along the leading edge of the rake
      if (Math.abs(this.rakeX) < BED_W / 2 - 0.3 && Math.random() < 0.45) {
        this.spawnSoilClods(
          this.rakeX + 0.14,
          0.08,
          (Math.random() - 0.5) * (BED_D - 0.8),
          this.colTop,
          1,
          false,
          0.55,
        );
      }

      if (this.rakeX > BED_W / 2 + 0.65) {
        this.rakeActive = false;
        this.rakeGroup.visible = false;
        if (this.pendingNextSite) {
          this.pendingNextSite = false;
          this.siteNumber++;
          this.spawnSiteRelics();
        }
        this.emitHud(sceneManager);
      }
    }

    if (this.dirtyVertices) {
      this.sandGeo.computeVertexNormals();
      this.dirtyVertices = false;
    }

    // 2. Spring-Coupled Tool Physics (gives genuine heavy resistance in deep wet soil!)
    const surfaceUnderTool = this.sampleHeightAt(this.toolPos.x, this.toolPos.z);
    const depthFactor = Math.min(1, Math.max(0, -surfaceUnderTool / Math.abs(MAX_DIG_DEPTH)));
    // Lighter/snappier when sweeping air, heavier & stickier when plunging deep through packed clay!
    const stiffness = this.isDigging ? THREE.MathUtils.lerp(135, 72, depthFactor) : 260;
    const damping = this.isDigging ? THREE.MathUtils.lerp(17, 13, depthFactor) : 22;

    const ax = (this.pointerWorld.x - this.toolPos.x) * stiffness - this.toolVel.x * damping;
    const az = (this.pointerWorld.z - this.toolPos.z) * stiffness - this.toolVel.z * damping;
    this.toolVel.x += ax * dt;
    this.toolVel.z += az * dt;
    this.toolPos.x += this.toolVel.x * dt;
    this.toolPos.z += this.toolVel.z * dt;

    // Continuous hold-to-dig deeper
    this.digSoundTimer = Math.max(0, this.digSoundTimer - dt);
    if (this.isDigging && !this.rakeActive) {
      this.carveAt(this.toolPos.x, this.toolPos.z, dt * 0.96, sceneManager);
    }

    const surfaceY = this.sampleHeightAt(this.toolPos.x, this.toolPos.z);
    this.currentDepthCm = Math.max(0, Math.round(-surfaceY * 100));

    // Smoothly lean camera closer into the crater while actively digging!
    const targetZoom = this.isDigging ? 1 : 0;
    this.digZoomBlend = THREE.MathUtils.lerp(this.digZoomBlend, targetZoom, 1 - Math.exp(-5.5 * dt));
    const basePreset = this.getCameraPreset(sceneManager.getAspect());
    const leanPos = basePreset.pos.clone().lerp(
      new THREE.Vector3(this.digFocusPt.x * 0.42, basePreset.pos.y * 0.84, this.digFocusPt.z * 0.35 + basePreset.pos.z * 0.86),
      this.digZoomBlend,
    );
    const leanLook = basePreset.lookAt.clone().lerp(
      new THREE.Vector3(this.digFocusPt.x * 0.45, Math.min(-0.1, surfaceY * 0.6), this.digFocusPt.z * 0.45),
      this.digZoomBlend,
    );
    sceneManager.setCameraGoal(leanPos, leanLook);

    // 3. Detector Signal Calculation
    let strongestSignal = 0;
    let strongestValuable = true;
    for (const r of this.relics) {
      if (r.state !== 'buried' && r.state !== 'loose') continue;
      const dist2D = Math.hypot(this.toolPos.x - r.x, this.toolPos.z - r.z);
      const detectRadius = 2.45;
      if (dist2D < detectRadius) {
        const raw = 1 - dist2D / detectRadius;
        const shaped = Math.pow(raw, 1.5);
        if (shaped > strongestSignal) {
          strongestSignal = shaped;
          strongestValuable = r.spec.isValuable;
        }
      }
    }
    this.currentSignal = THREE.MathUtils.lerp(this.currentSignal, strongestSignal, 1 - Math.exp(-16 * dt));
    this.currentSignalValuable = strongestValuable;

    // 4. Position & Vibrate Search Coil + Brass Trowel
    this.trowelRecoil = Math.max(0, this.trowelRecoil - dt * 6.5);
    this.trowelFlickAnim = Math.max(0, this.trowelFlickAnim - dt * 5.2);

    const targetPlunge = this.isDigging || this.digToolMode === 'dig' || this.trowelFlickAnim > 0.05 ? 1 : 0;
    this.trowelPlunge = THREE.MathUtils.lerp(this.trowelPlunge, targetPlunge, 1 - Math.exp(-18 * dt));

    // Tactile vibration buzz in the detector wand when hovering right over hot metal!
    const buzz = this.currentSignal > 0.45 && !this.isDigging ? (this.currentSignal - 0.45) * 0.045 : 0;
    const buzzX = buzz > 0 ? Math.sin(elapsed * 95) * buzz : 0;
    const buzzZ = buzz > 0 ? Math.cos(elapsed * 83) * buzz : 0;

    this.coilGroup.visible = this.trowelPlunge < 0.85 && !this.rakeActive;
    this.coilGroup.position.set(
      this.toolPos.x + buzzX - this.trowelPlunge * 0.75,
      Math.max(0.24, surfaceY + 0.34) + this.trowelPlunge * 0.9,
      this.toolPos.z + buzzZ + this.trowelPlunge * 0.4,
    );
    this.coilGroup.rotation.z = THREE.MathUtils.clamp(-this.toolVel.x * 0.036, -0.32, 0.32);
    this.coilGroup.rotation.x = THREE.MathUtils.clamp(this.toolVel.z * 0.028, -0.24, 0.24);

    // Weighted brass trowel with recoil bounce on metal strikes & upward flick throw on release!
    this.trowelGroup.visible = this.trowelPlunge > 0.12 && !this.rakeActive;
    const recoilLift = Math.sin(this.trowelRecoil * Math.PI) * 0.28;
    const flickLift = Math.sin(this.trowelFlickAnim * Math.PI) * 0.42;
    const scoopChug = this.isDigging ? Math.sin(elapsed * 28) * 0.075 : 0;
    this.trowelGroup.position.set(
      this.toolPos.x,
      surfaceY + (1 - this.trowelPlunge) * 0.95 - (this.isDigging ? 0.16 : -0.18) + recoilLift + flickLift + scoopChug,
      this.toolPos.z,
    );
    this.trowelGroup.rotation.z =
      THREE.MathUtils.clamp(-this.toolVel.x * 0.05, -0.5, 0.5) +
      (this.isDigging ? Math.sin(elapsed * 24) * 0.15 : 0) +
      this.trowelRecoil * 0.22;
    this.trowelGroup.rotation.x =
      (this.isDigging ? -0.28 + Math.cos(elapsed * 24) * 0.16 : 0) - this.trowelFlickAnim * 0.72;

    // Scale visible scooped dirt mound inside trowel blade
    const dirtScale = this.scoopLoad > 0.05 ? 0.35 + this.scoopLoad * 0.85 : 0.001;
    this.trowelScoopDirt.scale.set(dirtScale, dirtScale * 0.78, dirtScale);

    // Physical 5-LED bar on coil housing
    const activeLeds = Math.round(this.currentSignal * 5);
    this.coilLedMats.forEach((mat, i) => {
      if (i >= activeLeds) {
        mat.color.set('#3A3A38');
        mat.emissive.set('#000000');
        mat.emissiveIntensity = 0;
      } else {
        const col = !this.currentSignalValuable
          ? '#B98A5B'
          : i >= 4
            ? '#FF4200'
            : i >= 2
              ? '#F2B400'
              : '#0F9F7B';
        mat.color.set(col);
        mat.emissive.set(col);
        mat.emissiveIntensity = 1.8;
      }
    });

    // Sonar wave + tight contracting pinpoint crosshair when locked onto a strong signal
    const pulseSpeed = 2.6 + this.currentSignal * 12;
    const pulsePhase = (elapsed * pulseSpeed) % 1;
    this.sonarRing.visible = !this.rakeActive;
    this.sonarRing.position.set(this.toolPos.x, surfaceY + 0.06, this.toolPos.z);
    this.sonarRing.scale.setScalar(this.isDigging ? 1.08 : 0.42 + pulsePhase * (1.05 - this.currentSignal * 0.48));
    const sMat = this.sonarRing.material as THREE.MeshBasicMaterial;
    sMat.color.set(
      this.currentSignal > 0.7
        ? this.currentSignalValuable
          ? '#FF4200'
          : '#8E735B'
        : this.currentSignal > 0.25
          ? '#F2B400'
          : '#141413',
    );
    sMat.opacity = this.isDigging ? 0.55 : (1 - pulsePhase) * (0.25 + this.currentSignal * 0.68);

    // Pinpoint inner lock reticle tightens as you zero in on exact metal center
    const rMat = this.reticleRing.material as THREE.MeshBasicMaterial;
    if (this.currentSignal > 0.55 && !this.isDigging && !this.rakeActive) {
      const lock = (this.currentSignal - 0.55) / 0.45;
      this.reticleRing.visible = true;
      this.reticleRing.position.set(this.toolPos.x, surfaceY + 0.065, this.toolPos.z);
      this.reticleRing.scale.setScalar(1.6 - lock * 0.9 + Math.sin(elapsed * 26) * 0.08);
      rMat.color.set(this.currentSignalValuable ? '#FF4200' : '#A47B52');
      rMat.opacity = lock * 0.9;
    } else {
      this.reticleRing.visible = false;
    }

    // VLF cadenced audio pings
    this.pingTimer -= dt;
    if (this.currentSignal > 0.14 && !this.isDigging && !this.rakeActive && this.pointerOnBed && this.pingTimer <= 0) {
      soundEngine.detectorPing(this.currentSignal, this.currentSignalValuable);
      if (this.currentSignal > 0.82) soundEngine.haptic(4);
      this.pingTimer = THREE.MathUtils.lerp(0.4, 0.068, this.currentSignal);
    }

    // 5. Animate Relics (loose socket rattle, hero close-up inspection spin, arc to tray, tray fidget spin!)
    for (const r of this.relics) {
      if (r.state === 'buried' || r.state === 'loose') {
        if (r.wobbleAmp > 0.005) {
          r.wobbleAmp *= Math.exp(-9 * dt);
          r.mesh.rotation.x = r.baseRot.x + Math.sin(elapsed * 55) * 0.26 * r.wobbleAmp;
          r.mesh.rotation.z = r.baseRot.z + Math.cos(elapsed * 48) * 0.26 * r.wobbleAmp;
          r.mesh.position.y = r.buriedY + (r.state === 'loose' ? 0.06 : 0) + Math.abs(Math.sin(elapsed * 40)) * 0.05 * r.wobbleAmp;
        } else {
          r.mesh.rotation.copy(r.baseRot);
          r.mesh.position.y = r.buriedY + (r.state === 'loose' ? 0.06 : 0);
        }
      } else if (r.state === 'inspecting') {
        // Hero pop-up inspection pause right above the crater!
        r.stateTimer += dt;
        const riseT = Math.min(1, r.stateTimer / 0.28);
        const eased = 1 - Math.pow(1 - riseT, 3);
        const inspectPos = new THREE.Vector3(r.x * 0.7, 2.05, r.z * 0.7);
        r.mesh.position.lerpVectors(r.extractStart, inspectPos, eased);
        r.mesh.rotation.y += dt * 6.5;
        r.mesh.rotation.x = THREE.MathUtils.lerp(r.mesh.rotation.x, 0.25, eased);
        r.mesh.rotation.z = THREE.MathUtils.lerp(r.mesh.rotation.z, 0, eased);
        r.mesh.scale.setScalar(1 + eased * 0.35);

        if (r.stateTimer >= 0.72) {
          r.state = 'extracting';
          r.stateTimer = 0;
          r.extractStart.copy(r.mesh.position);
        }
      } else if (r.state === 'extracting') {
        r.stateTimer = Math.min(1, r.stateTimer + dt * 2.2);
        const t = 1 - Math.pow(1 - r.stateTimer, 3);
        r.mesh.position.lerpVectors(r.extractStart, r.trayTarget, t);
        r.mesh.position.y += Math.sin(r.stateTimer * Math.PI) * 1.1;
        r.mesh.scale.setScalar(1.35 - t * 0.35);
        r.mesh.rotation.x = THREE.MathUtils.lerp(r.mesh.rotation.x, 0, t);
        r.mesh.rotation.y += dt * 4.5;

        if (r.stateTimer >= 1) {
          r.state = 'collected';
          r.mesh.position.copy(r.trayTarget);
          r.mesh.scale.setScalar(1);
          soundEngine.clack(0.75, 'metal');
          soundEngine.haptic(10);
          sceneManager.spawnShockRing(r.trayTarget.clone().add(new THREE.Vector3(0, -0.2, 0)), r.spec.color, 1.1);
        }
      } else if (r.state === 'collected') {
        r.fidgetSpinVel *= Math.exp(-3.5 * dt);
        r.mesh.rotation.y += (0.75 + r.fidgetSpinVel) * dt;
        if (r.fidgetHop > 0.005) {
          r.fidgetHop = Math.max(0, r.fidgetHop - dt * 4.5);
          r.mesh.position.y = r.trayTarget.y + Math.sin(r.fidgetHop * Math.PI) * 0.38;
        } else {
          r.mesh.position.y = r.trayTarget.y;
        }
      }
    }

    // 6. Persistent Tumbling Soil Clods & River Pebbles (bounce & settle on crater rims!)
    for (let i = this.clods.length - 1; i >= 0; i--) {
      const c = this.clods[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        this.group.remove(c.mesh);
        (c.mesh.material as THREE.Material).dispose();
        this.clods.splice(i, 1);
        continue;
      }
      c.vel.y -= 16 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.rotVel.x * dt;
      c.mesh.rotation.y += c.rotVel.y * dt;

      const floorH = this.sampleHeightAt(c.mesh.position.x, c.mesh.position.z) + 0.055;
      if (c.mesh.position.y < floorH && c.vel.y < 0) {
        c.mesh.position.y = floorH;
        c.vel.y *= c.isPebble ? -0.44 : -0.24;
        c.vel.x *= 0.52;
        c.vel.z *= 0.52;
        c.rotVel.multiplyScalar(0.5);
        if (!c.bounced && c.isPebble) {
          c.bounced = true;
          soundEngine.tick(1.3 + Math.random() * 0.3);
        }
      }

      // Settle on the sand rim, then gently melt back into the sand near end of life
      const shrinkPhase = Math.max(0, (c.life - c.maxLife * 0.72) / (c.maxLife * 0.28));
      c.mesh.scale.setScalar(Math.max(0.01, c.baseScale * (1 - shrinkPhase)));
    }

    // 7. Throttled HUD update
    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.065) {
      this.hudSyncTimer = 0;
      this.emitHud(sceneManager);
    }
  }

  private emitHud(sceneManager: SceneManager): void {
    const foundCount = this.relics.filter((r) => r.state !== 'buried' && r.state !== 'loose').length;
    const allFound = foundCount >= this.relics.length && this.relics.length > 0;
    const pct = Math.round(this.currentSignal * 100);
    const tone: 'normal' | 'hot' | 'iron' =
      this.currentSignal < 0.16 ? 'normal' : this.currentSignalValuable ? 'hot' : 'iron';
    const readout =
      this.currentSignal < 0.16
        ? 'CLEAR'
        : this.currentSignalValuable
          ? `${pct}% HI-TONE`
          : `${pct}% IRON`;

    sceneManager.callbacks.onHudUpdate({
      mode: 'detect',
      badge: `04 / TACTILE DETECT — SITE ${String(this.siteNumber).padStart(2, '0')}`,
      hint:
        this.digToolMode === 'scan'
          ? 'SWEEP TO PINPOINT · SWITCH TO SHOVEL TO DIG & PRY'
          : 'SWEEP UNTIL WAND BUZZES · HOLD & DRAG TO PLOW SAND, RELEASE TO FLICK DIRT · CLICK EXPOSED METAL TO PRY FREE',
      meter: {
        label: 'SIGNAL',
        value: this.currentSignal,
        readout,
        tone,
      },
      metrics: [
        { label: 'FOUND', value: `${foundCount}/${this.relics.length}`, accent: allFound },
        { label: 'DEPTH', value: `${String(this.currentDepthCm).padStart(2, '0')}CM` },
        { label: 'APPRAISAL', value: `$${this.totalScore}` },
      ],
      actions: [
        {
          id: 'toggle_tool',
          label: this.digToolMode === 'dig' ? 'TOOL: SHOVEL' : this.digToolMode === 'scan' ? 'TOOL: SCANNER' : 'TOOL: AUTO',
        },
        { id: 'smooth', label: 'RAKE SAND' },
        { id: 'new_site', label: allFound ? 'NEXT SITE →' : 'NEW SITE', primary: allFound },
      ],
      overlay: allFound
        ? {
            title: 'SITE EXCAVATED',
            grade: `$${this.totalScore}`,
            subtitle: `SITE ${String(this.siteNumber).padStart(2, '0')} CLEARED IN ${this.siteScoops} SCOOPS`,
            body: 'Every buried relic pried loose and racked on the specimen rail. Click them to spin, or rake a fresh site.',
            ctaLabel: 'RAKE NEXT SITE',
            ctaAction: 'new_site',
          }
        : null,
    });
  }

  private disposeGroup(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        if (child.geometry !== this.clodGeo && child.geometry !== this.pebbleGeo) {
          child.geometry.dispose();
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
    this.clodGeo?.dispose();
    this.pebbleGeo?.dispose();
  }
}
