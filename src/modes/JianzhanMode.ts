import * as THREE from 'three';
import type { ModeId, ThemeId } from '../data/studioData';
import { soundEngine } from '../audio/soundEngine';
import {
  applyPixelCelShading,
  createRoundedBox,
  createTactileMaterial,
  getMicroGrainTexture,
} from '../engine/materials';
import { CourtyardScene } from '../engine/CourtyardScene';
import { PixelPlanarReflection } from '../engine/PixelReflector';
import { IS_MOBILE_OR_TOUCH } from '../engine/perf';
import {
  createProceduralJianzhanMaterial,
  JIANZHAN_PATTERN_IDS,
  type JianzhanShaderUniforms,
} from '../engine/jianzhanShader';
import type { SceneManager, TactileMode } from '../engine/SceneManager';

type CraftStage = 'throw' | 'trim' | 'glaze' | 'fire' | 'reveal';
type KilnType = 'electric' | 'dragon';
type MineralFormula = 'prismatic' | 'cobalt' | 'rosegold' | 'iron';
type GlazeOutcome =
  | 'yohen'
  | 'blue_qilin'
  | 'rainbow_oilspot'
  | 'gold_oilspot'
  | 'starry_sky'
  | 'rose_aurora'
  | 'oilspot'
  | 'haresfur'
  | 'black'
  | 'underfired'
  | 'overfired';
type SculptBrush = 'palm' | 'pinch';

const MINERAL_META: Record<
  MineralFormula,
  { name: string; tag: string; powderColor: string; slurryColor: string; desc: string }
> = {
  prismatic: {
    name: 'PRISM Ti/Cu',
    tag: '七彩矿釉',
    powderColor: '#12D6B0',
    slurryColor: '#1F2B2B',
    desc: 'Titanium + Copper: blooms wild 7-color Morpho Rainbow Oil Spot & Yohen!',
  },
  cobalt: {
    name: 'COBALT CoO',
    tag: '蓝麒麟矿',
    powderColor: '#2474FF',
    slurryColor: '#1E2534',
    desc: 'Cobalt + Iron: crystallizes electric Blue Qilin scales & Starry Cosmos!',
  },
  rosegold: {
    name: 'GOLD/MnO₂',
    tag: '彩金霞光',
    powderColor: '#F5B526',
    slurryColor: '#302521',
    desc: 'Manganese + Gold-Iron: blooms Molten 24K Gold & Rose Aurora halos!',
  },
  iron: {
    name: 'SONG IRON',
    tag: '古法铁釉',
    powderColor: '#5C4A3F',
    slurryColor: '#2B2826',
    desc: 'Pure Jianyang Iron Ore: authentic Song Hare’s Fur, Silver Oil Spot & Yohen.',
  },
};

interface ClayShaving {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface KilnEmber {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface FlyingLog {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  progress: number;
}

const RINGS = 28;
const RADIAL_SEGS = IS_MOBILE_OR_TOUCH ? 36 : 48;

// Classic Song Dynasty Shùkǒu (束口) Jianzhan silhouette (28 stations from foot ring to pinched lip)
const SONG_SHUKOU_TEMPLATE: number[] = [
  0.54, 0.54, 0.56, 0.61, 0.68, 0.76, 0.85, 0.94, 1.03, 1.11, 1.19, 1.26, 1.33, 1.39,
  1.45, 1.50, 1.54, 1.57, 1.59, 1.61, 1.62, 1.60, 1.56, 1.52, 1.54, 1.59, 1.62, 1.61,
];

export class JianzhanMode implements TactileMode {
  public readonly id: ModeId = 'jianzhan';

  private group = new THREE.Group();
  private stage: CraftStage = 'throw';

  // Stylized Jianyang Bamboo-Valley Courtyard backdrop (stream, bamboo, grass, wildflowers)
  private courtyard!: CourtyardScene;
  private wheelGroup = new THREE.Group();
  private wheelHead!: THREE.Mesh;
  private trimChuck!: THREE.Mesh;
  private wheelAngle = 0;
  private wheelSpeed = 5.6;

  // Sculptable double-walled stoneware vessel
  private vesselPivot = new THREE.Group();
  private bowlMesh!: THREE.Mesh;
  private bowlMat!: THREE.MeshPhysicalMaterial;
  private jzUniforms!: JianzhanShaderUniforms;
  private guideContoursGroup = new THREE.Group();
  private contactBandRing!: THREE.Mesh;
  private outerR = new Float32Array(RINGS);
  private bowlHeight = 1.68;
  private wobbleAmt = 0.03;
  private formScore = 0;
  private footTrimmed = 0;
  private vesselShapeName = 'SHÙKǑU 束口';
  private showGuide = true;
  private sculptBrush: SculptBrush = 'palm';

  // Sculpting & trimming tactile 3D tools
  private handRig = new THREE.Group();
  private leftRib!: THREE.Group;
  private rightRib!: THREE.Group;
  private trimToolGroup = new THREE.Group();
  private sculptPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

  // Stage 3 — Iron-Hooped Glaze Vat, Mineral Oxide Jars & Scissor Tongs
  private glazeGroup = new THREE.Group();
  private glazeSurface!: THREE.Mesh;
  private glazeLiquidMat!: THREE.MeshPhysicalMaterial;
  private glazeRipple!: THREE.Mesh;
  private tongsGroup = new THREE.Group();
  private dipGuideRing!: THREE.Mesh;
  private mineralFormula: MineralFormula = 'prismatic';
  private mineralJarMeshes: { formula: MineralFormula; group: THREE.Group; ring: THREE.Mesh }[] = [];
  private dipDepth = 0;
  private autoDipTarget: number | null = null;
  private glazeCoverage = 0;
  private glazeThickness = 0;
  private inGlazePrev = false;
  private glazeRipplePhase = 0;
  private glazeTearsGroup = new THREE.Group();
  private dipPreviewCanvas: HTMLCanvasElement | null = null;
  private dipPreviewTex: THREE.CanvasTexture | null = null;

  // Stage 4 — Dual Kilns: Song Dragon Kiln (龙窑) + Precision E-Kiln (电窑)!
  private kilnType: KilnType = 'electric';
  private kilnGroup = new THREE.Group();
  private electricKilnGroup = new THREE.Group();
  private eKilnCoilMat!: THREE.MeshStandardMaterial;
  private eKilnWallMat!: THREE.MeshStandardMaterial;
  private eKilnLight!: THREE.PointLight;
  private pidCanvas!: HTMLCanvasElement;
  private pidTex!: THREE.CanvasTexture;
  private pidHoldLock = false;
  private kilnGlowLight!: THREE.PointLight;
  private fireboxLight!: THREE.PointLight;
  private kilnInteriorMat!: THREE.MeshStandardMaterial;
  private firebedMat!: THREE.MeshStandardMaterial;
  private damperPlate!: THREE.Mesh;
  private damperLever!: THREE.Group;
  private pyrometerNeedle!: THREE.Group;
  private witnessCones: { group: THREE.Group; meltTemp: number; bend: number }[] = [];
  private flameMeshes: { mesh: THREE.Mesh; baseScale: number; phase: number }[] = [];
  private flyingLogs: FlyingLog[] = [];
  private kilnTemp = 720;
  private peakTemp = 720;
  private reductionMode = false;
  private firingTime = 0;
  private readonly firingDuration = 18.0;
  private peakWindowSec = 0;
  private reductionAtPeakSec = 0;
  private isStoking = false;
  private stokeCooldown = 0;
  private embers: KilnEmber[] = [];

  // Stage 5 — Song Tea Stand, Bamboo Whisk, Iron Teapot Pour & Reveal
  private revealPropsGroup = new THREE.Group();
  private standReflector: PixelPlanarReflection | null = null;
  private teaMesh!: THREE.Mesh;
  private teaMat!: THREE.MeshPhysicalMaterial;
  private teaStreamMesh!: THREE.Mesh;
  private steamWisps: { mesh: THREE.Mesh; velY: number; phase: number; life: number; maxLife: number }[] = [];
  private steamGeo!: THREE.PlaneGeometry;
  private steamTex!: THREE.CanvasTexture;
  private steamSpawnTimer = 0;
  private teaFill = 0;
  private teaPouring = false;
  private revealOutcome: GlazeOutcome = 'haresfur';
  private inspectRotY = 0;
  private inspectTiltX = 0.3;
  private inspectVelY = 0;
  private inspectVelX = 0;
  private revealTextures: THREE.Texture[] = [];
  private staticTextures: THREE.Texture[] = [];

  // Pointer & particle pools
  private isDragging = false;
  private prevPointer = new THREE.Vector2();
  private downPointer = new THREE.Vector2();
  private hoverSculptY = 0.9;
  private hoverSculptR = 1.2;
  private pointerOverClay = false;
  private clayFoleyTimer = 0;
  private bowlRebuildAccum = 0;
  private lastBowlRebuildMs = 0;
  private hudTimer = 0;
  private shavings: ClayShaving[] = [];
  private shavingGeo!: THREE.BoxGeometry;
  private emberGeo!: THREE.SphereGeometry;
  private logGeo!: THREE.CylinderGeometry;

  public getCameraPreset(aspect: number): { pos: THREE.Vector3; lookAt: THREE.Vector3 } {
    const narrow = aspect < 0.9 ? 1.48 : aspect < 1.25 ? 1.18 : 1.0;
    if (this.stage === 'throw') {
      // High 3/4 isometric diorama angle showing the floating cutaway island, stream, lantern & sakura canopy
      return {
        pos: new THREE.Vector3(3.9 * narrow, 7.85 * narrow, 8.65 * narrow),
        lookAt: new THREE.Vector3(0, 0.55, -1.2),
      };
    }
    if (this.stage === 'trim') {
      return {
        pos: new THREE.Vector3(3.5 * narrow, 7.6 * narrow, 7.8 * narrow),
        lookAt: new THREE.Vector3(0, 0.78, -0.9),
      };
    }
    if (this.stage === 'glaze') {
      return {
        pos: new THREE.Vector3(3.7 * narrow, 8.0 * narrow, 8.95 * narrow),
        lookAt: new THREE.Vector3(0, 0.95, -0.95),
      };
    }
    if (this.stage === 'fire') {
      return {
        pos: new THREE.Vector3(3.3 * narrow, 7.05 * narrow, 9.05 * narrow),
        lookAt: new THREE.Vector3(0, 1.0, -0.9),
      };
    }
    return {
      pos: new THREE.Vector3(2.8 * narrow, 6.15 * narrow, 6.75 * narrow),
      lookAt: new THREE.Vector3(0, 0.85, -0.5),
    };
  }

  public enter(sceneManager: SceneManager): void {
    this.group = new THREE.Group();
    this.shavingGeo = new THREE.BoxGeometry(0.14, 0.036, 0.065);
    this.emberGeo = new THREE.SphereGeometry(0.055, 8, 6);
    this.logGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.85, 8);
    this.steamGeo = new THREE.PlaneGeometry(0.95, 0.95);
    this.steamWisps = [];
    this.shavings = [];
    this.embers = [];
    this.flyingLogs = [];
    this.witnessCones = [];
    this.flameMeshes = [];
    this.revealTextures = [];
    this.staticTextures = [];

    sceneManager.setShadowCenterY(0.9);

    this.buildWorkbench(sceneManager);
    this.buildWheelWorkshop();
    this.buildVessel();
    this.buildHandAndTrimTools();
    this.buildGlazeStation();
    this.buildSongDragonKiln();
    this.buildElectricKiln();
    this.buildTeaHouseRevealProps();

    sceneManager.scene.add(this.group);
    this.resetCraft(sceneManager);
  }

  public exit(sceneManager: SceneManager): void {
    sceneManager.scene.remove(this.group);
    this.courtyard?.dispose();
    this.standReflector?.dispose();
    this.standReflector = null;
    this.disposeGroup(this.group);
    this.clearRevealTextures();
    for (const tex of this.staticTextures) tex.dispose();
    this.staticTextures = [];
    this.shavings = [];
    this.embers = [];
    this.flyingLogs = [];
    this.witnessCones = [];
    this.flameMeshes = [];
  }

  public onThemeChange(theme: ThemeId, _sceneManager: SceneManager): void {
    const mood = this.stage === 'fire' ? 'kiln' : this.stage === 'reveal' ? 'gallery' : 'courtyard';
    this.courtyard?.setThemeAndMood(theme, mood);
  }

  private clearRevealTextures(): void {
    for (const tex of this.revealTextures) tex.dispose();
    this.revealTextures = [];
    this.dipPreviewTex?.dispose();
    this.dipPreviewTex = null;
    this.dipPreviewCanvas = null;
  }

  private buildWorkbench(sceneManager: SceneManager): void {
    this.courtyard = new CourtyardScene(sceneManager.getTheme());
    this.group.add(this.courtyard.group);
  }

  /** Detailed Potter's Wheel Workshop: timber table, splash basin, machined brass-ring wheel, water slip bowl & sponge */
  private buildWheelWorkshop(): void {
    this.wheelGroup = new THREE.Group();
    const oakMat = createTactileMaterial({ color: '#635041', roughness: 0.78, metalness: 0.03 });
    const slateMat = createTactileMaterial({ color: '#2F393D', roughness: 0.78, metalness: 0.1 });
    const aluMat = createTactileMaterial({ color: '#C2BEB5', roughness: 0.34, metalness: 0.68 });
    const brassMat = createTactileMaterial({ color: '#C69B4E', roughness: 0.3, metalness: 0.78 });

    // Thick mortised hardwood workshop bench plinth
    const benchTop = new THREE.Mesh(createRoundedBox(7.8, 0.34, 4.8, 0.07, 3), oakMat);
    benchTop.position.set(0, 0.17, 0);
    benchTop.receiveShadow = true;
    benchTop.castShadow = true;
    this.wheelGroup.add(benchTop);

    // Raised stoneware splash pan collar
    const panOuter = new THREE.Mesh(new THREE.CylinderGeometry(2.48, 2.58, 0.32, 48), slateMat);
    panOuter.position.set(0, 0.44, 0);
    panOuter.receiveShadow = true;
    panOuter.castShadow = true;
    this.wheelGroup.add(panOuter);

    const panLip = new THREE.Mesh(new THREE.TorusGeometry(2.46, 0.08, 12, 48), slateMat);
    panLip.rotation.x = Math.PI / 2;
    panLip.position.set(0, 0.6, 0);
    this.wheelGroup.add(panLip);

    // Machined spinning wheel head with concentric inlaid brass centering grooves
    this.wheelHead = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.18, 48), aluMat);
    this.wheelHead.position.set(0, 0.56, 0);
    this.wheelHead.receiveShadow = true;
    this.wheelHead.castShadow = true;

    for (const r of [0.56, 1.08, 1.58]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.015, 8, 48), brassMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.095;
      this.wheelHead.add(ring);
    }
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), brassMat);
      pin.position.set(Math.cos(ang) * 1.82, 0.1, Math.sin(ang) * 1.82);
      this.wheelHead.add(pin);
    }
    this.wheelGroup.add(this.wheelHead);

    // Turned wood trimming chuck (visible only in Stage 2)
    this.trimChuck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.88, 1.02, 0.28, 36),
      createTactileMaterial({ color: '#9D7750', roughness: 0.55 }),
    );
    this.trimChuck.position.set(0, 0.76, 0);
    this.trimChuck.visible = false;
    this.wheelGroup.add(this.trimChuck);

    // Studio prop 1: Stoneware water-slip bucket on right side of bench
    const waterBowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.36, 0.42, 24, 1, true),
      createTactileMaterial({ color: '#4B453F', roughness: 0.55 }),
    );
    waterBowl.position.set(3.05, 0.55, 0.72);
    waterBowl.castShadow = true;
    const slipWater = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 24),
      new THREE.MeshPhysicalMaterial({ color: '#7D6D5E', roughness: 0.12, clearcoat: 0.9 }),
    );
    slipWater.rotation.x = -Math.PI / 2;
    slipWater.position.set(3.05, 0.7, 0.72);

    // Natural potter's sea sponge sitting beside the slip bowl
    const sponge = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.22, 1),
      createTactileMaterial({ color: '#D7B06B', roughness: 0.94, bumpScale: 0.035 }),
    );
    sponge.scale.set(1.15, 0.72, 1.0);
    sponge.position.set(2.92, 0.47, 1.42);
    sponge.castShadow = true;

    // Studio prop 2: Spare raw iron-clay lump + wooden rib tool on left side of bench
    const spareClay = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.44, 0.52, 20),
      createTactileMaterial({ color: '#4A3F38', roughness: 0.48, clearcoat: 0.25 }),
    );
    spareClay.position.set(-3.08, 0.6, 0.55);
    spareClay.castShadow = true;

    const benchRib = new THREE.Mesh(
      createRoundedBox(0.55, 0.05, 0.34, 0.02, 2),
      createTactileMaterial({ color: '#C89B62', roughness: 0.5 }),
    );
    benchRib.position.set(-2.95, 0.37, 1.38);
    benchRib.rotation.y = 0.42;
    benchRib.castShadow = true;

    this.wheelGroup.add(waterBowl, slipWater, sponge, spareClay, benchRib);
    this.group.add(this.wheelGroup);
  }

  private buildVessel(): void {
    this.vesselPivot = new THREE.Group();
    this.vesselPivot.position.set(0, 0.65, 0);

    const created = createProceduralJianzhanMaterial();
    this.bowlMat = created.material;
    this.jzUniforms = created.uniforms;
    this.bowlMat.bumpMap = getMicroGrainTexture();
    this.bowlMat.bumpScale = 0.014;

    this.bowlMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.bowlMat);
    this.bowlMesh.castShadow = true;
    this.bowlMesh.receiveShadow = true;
    this.vesselPivot.add(this.bowlMesh);

    // Clean crisp dual-sided 3D Song Shùkǒu CAD silhouette contour tubes (super legible target to pull clay into!)
    this.guideContoursGroup = new THREE.Group();
    const contourMat = new THREE.MeshBasicMaterial({
      color: '#FF4200',
      transparent: true,
      opacity: 0.72,
    });
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < RINGS; i++) {
        const y = (i / (RINGS - 1)) * 1.88;
        pts.push(new THREE.Vector3(side * SONG_SHUKOU_TEMPLATE[i], y, 0.02));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.018, 8, false), contourMat);
      this.guideContoursGroup.add(tube);
    }
    // Subtle rim height target ring
    const rimGuide = new THREE.Mesh(
      new THREE.TorusGeometry(SONG_SHUKOU_TEMPLATE[RINGS - 1], 0.012, 8, 56),
      new THREE.MeshBasicMaterial({ color: '#FF4200', transparent: true, opacity: 0.35 }),
    );
    rimGuide.rotation.x = Math.PI / 2;
    rimGuide.position.y = 1.88;
    this.guideContoursGroup.add(rimGuide);
    this.guideContoursGroup.position.set(0, 0.65, 0);
    this.guideContoursGroup.traverse((c) => { c.userData.skipPixelOutline = true; });
    this.group.add(this.guideContoursGroup);

    // Glowing horizontal contact ring hugging the exact clay height under your cursor!
    this.contactBandRing = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.024, 10, 56),
      new THREE.MeshBasicMaterial({ color: '#F2B400', transparent: true, opacity: 0.85 }),
    );
    this.contactBandRing.rotation.x = Math.PI / 2;
    this.contactBandRing.visible = false;
    this.contactBandRing.userData.skipPixelOutline = true;
    this.group.add(this.contactBandRing);

    this.glazeTearsGroup = new THREE.Group();
    this.vesselPivot.add(this.glazeTearsGroup);

    this.group.add(this.vesselPivot);
  }

  private createLatheGeometryFromProfile(
    radii: Float32Array,
    height: number,
    trimFactor: number,
    wobblePhase: number,
  ): THREE.BufferGeometry {
    const pts: THREE.Vector2[] = [];
    const baseFootR = Math.max(0.42, radii[0] * (1 - trimFactor * 0.12));
    const recessDepth = 0.03 + trimFactor * 0.14;
    const footWall = 0.11;

    // 1. Underside center of carved recessed foot ring (quānzú)
    pts.push(new THREE.Vector2(0.001, recessDepth));
    pts.push(new THREE.Vector2(Math.max(0.24, baseFootR - footWall), recessDepth));
    pts.push(new THREE.Vector2(Math.max(0.26, baseFootR - footWall * 0.7), 0.0));
    pts.push(new THREE.Vector2(baseFootR, 0.0));

    // 2. Outer stoneware wall
    for (let i = 0; i < RINGS; i++) {
      const t = i / (RINGS - 1);
      const y = t * height;
      const rib = Math.sin(t * Math.PI * 19) * 0.0065 * (1 - trimFactor * 0.5);
      const trimCut = i < 4 ? (1 - i / 4) * trimFactor * 0.07 : 0;
      const r = Math.max(0.32, radii[i] - trimCut + rib);
      pts.push(new THREE.Vector2(r, y));
    }

    // 3. Rounded lip crest
    const rimR = radii[RINGS - 1];
    const rimThick = 0.11;
    pts.push(new THREE.Vector2(rimR - rimThick * 0.48, height + 0.038));
    pts.push(new THREE.Vector2(Math.max(0.2, rimR - rimThick), height));

    // 4. Inner tea basin tapering into thick base
    const innerFloorY = Math.max(0.32, height * 0.24);
    for (let i = RINGS - 2; i >= 3; i--) {
      const t = i / (RINGS - 1);
      const y = THREE.MathUtils.lerp(innerFloorY, height, (t - 3 / (RINGS - 1)) / (1 - 3 / (RINGS - 1)));
      const wallThick = THREE.MathUtils.lerp(0.26, rimThick, t);
      const innerR = Math.max(0.08, radii[i] - wallThick);
      pts.push(new THREE.Vector2(innerR, y));
    }
    pts.push(new THREE.Vector2(0.001, innerFloorY - 0.04));

    const geo = new THREE.LatheGeometry(pts, RADIAL_SEGS);

    if (this.wobbleAmt > 0.004 && this.stage === 'throw') {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const hRatio = Math.max(0, y / height);
        const shift = this.wobbleAmt * hRatio * hRatio;
        pos.setX(i, pos.getX(i) + Math.cos(wobblePhase) * shift);
        pos.setZ(i, pos.getZ(i) + Math.sin(wobblePhase) * shift);
      }
      pos.needsUpdate = true;
    }

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const y = posAttr.getY(i);
      uvAttr.setY(i, THREE.MathUtils.clamp(y / Math.max(0.2, height), 0, 1));
    }
    uvAttr.needsUpdate = true;
    geo.computeVertexNormals();

    // WELD LATHE SEAM NORMALS: LatheGeometry duplicates vertices at phi=0 and phi=2π;
    // averaging their normals eliminates the vertical specular/lighting seam completely!
    const normAttr = geo.attributes.normal as THREE.BufferAttribute;
    const profileCount = pts.length;
    const n0 = new THREE.Vector3();
    const n1 = new THREE.Vector3();
    for (let i = 0; i < profileCount; i++) {
      const idxA = i;
      const idxB = RADIAL_SEGS * profileCount + i;
      if (idxB < normAttr.count) {
        n0.fromBufferAttribute(normAttr, idxA);
        n1.fromBufferAttribute(normAttr, idxB);
        n0.add(n1).normalize();
        normAttr.setXYZ(idxA, n0.x, n0.y, n0.z);
        normAttr.setXYZ(idxB, n0.x, n0.y, n0.z);
      }
    }
    normAttr.needsUpdate = true;
    return geo;
  }

  private rebuildBowlGeometry(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastBowlRebuildMs < 36) return;
    this.lastBowlRebuildMs = now;
    const nextGeo = this.createLatheGeometryFromProfile(
      this.outerR,
      this.bowlHeight,
      this.footTrimmed,
      this.wheelAngle * 0.5,
    );
    this.bowlMesh.geometry.dispose();
    this.bowlMesh.geometry = nextGeo;
  }

  private buildHandAndTrimTools(): void {
    // Twin sculpted hardwood potter's shaping ribs that hug the clay wall symmetrically!
    this.handRig = new THREE.Group();
    const woodMat = createTactileMaterial({ color: '#D1A067', roughness: 0.42, metalness: 0.04, clearcoat: 0.15 });
    const brassMat = createTactileMaterial({ color: '#D3A348', roughness: 0.25, metalness: 0.82 });

    const makeRib = () => {
      const g = new THREE.Group();
      const pad = new THREE.Mesh(createRoundedBox(0.11, 0.44, 0.34, 0.04, 3), woodMat);
      pad.castShadow = true;
      const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.13, 12), brassMat);
      rivet.rotation.z = Math.PI / 2;
      g.add(pad, rivet);
      return g;
    };
    this.leftRib = makeRib();
    this.rightRib = makeRib();
    this.handRig.add(this.leftRib, this.rightRib);
    this.handRig.visible = false;
    this.group.add(this.handRig);

    // Forged steel trimming loop tool with turned walnut handle
    this.trimToolGroup = new THREE.Group();
    const handleMat = createTactileMaterial({ color: '#5D3E28', roughness: 0.52 });
    const steelMat = createTactileMaterial({ color: '#DDE0E4', roughness: 0.16, metalness: 0.94 });
    const ferruleMat = createTactileMaterial({ color: '#D4A146', roughness: 0.24, metalness: 0.88 });

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.08, 1.5, 16), handleMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.set(1.02, 0, 0);
    handle.castShadow = true;

    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.18, 16), ferruleMat);
    ferrule.rotation.z = Math.PI / 2;
    ferrule.position.set(0.28, 0, 0);

    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 10, 26, Math.PI * 1.45), steelMat);
    loop.position.set(0.08, 0, 0);
    loop.rotation.z = Math.PI * 0.25;
    loop.castShadow = true;

    this.trimToolGroup.add(handle, ferrule, loop);
    this.trimToolGroup.visible = false;
    this.group.add(this.trimToolGroup);
  }

  /** Stage 3: Iron-hooped stoneware mineral glaze barrel vat + wooden stirring paddle + scissor tongs */
  private buildGlazeStation(): void {
    this.glazeGroup = new THREE.Group();

    const cedarMat = createTactileMaterial({ color: '#6E523A', roughness: 0.68, metalness: 0.04 });
    const ironMat = createTactileMaterial({ color: '#272625', roughness: 0.45, metalness: 0.72 });
    const brassMat = createTactileMaterial({ color: '#D3A246', roughness: 0.28, metalness: 0.85 });

    // Wooden stave barrel tub bound with 2 forged dark-iron hoops
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.15, 2.25, 32, 1, true), cedarMat);
    barrel.position.y = 1.12;
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    this.glazeGroup.add(barrel);

    const topRim = new THREE.Mesh(new THREE.TorusGeometry(2.36, 0.09, 12, 36), cedarMat);
    topRim.rotation.x = Math.PI / 2;
    topRim.position.y = 2.22;
    this.glazeGroup.add(topRim);

    for (const hy of [0.68, 1.72]) {
      const r = THREE.MathUtils.lerp(2.18, 2.38, hy / 2.25);
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(r + 0.03, 0.055, 10, 40), ironMat);
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = hy;
      this.glazeGroup.add(hoop);
    }

    // Wooden stirring paddle leaning against barrel side
    const paddle = new THREE.Mesh(createRoundedBox(0.18, 2.6, 0.07, 0.02, 2), createTactileMaterial({ color: '#A98156', roughness: 0.58 }));
    paddle.position.set(2.32, 1.38, -0.5);
    paddle.rotation.z = -0.22;
    paddle.castShadow = true;
    this.glazeGroup.add(paddle);

    // Rich glossy iron-mineral glaze slurry surface (tints live when adding mineral oxides!)
    this.glazeLiquidMat = new THREE.MeshPhysicalMaterial({
      color: MINERAL_META[this.mineralFormula].slurryColor,
      roughness: 0.12,
      metalness: 0.28,
      clearcoat: 0.92,
      clearcoatRoughness: 0.14,
      iridescence: this.mineralFormula === 'prismatic' ? 0.5 : 0.15,
    });
    this.glazeSurface = new THREE.Mesh(new THREE.CircleGeometry(2.26, 48), this.glazeLiquidMat);
    this.glazeSurface.rotation.x = -Math.PI / 2;
    this.glazeSurface.position.y = 2.02;
    this.glazeSurface.receiveShadow = true;

    // 4 Physical Clickable Mineral Oxide Pigment Jars on a wooden shelf to the left of the glaze vat!
    const jarShelf = new THREE.Mesh(createRoundedBox(1.5, 0.22, 3.5, 0.05, 2), cedarMat);
    jarShelf.position.set(-3.45, 0.95, 0);
    jarShelf.castShadow = true;
    jarShelf.receiveShadow = true;
    this.glazeGroup.add(jarShelf);

    const jarFormulas: MineralFormula[] = ['prismatic', 'cobalt', 'rosegold', 'iron'];
    this.mineralJarMeshes = [];
    const jarBodyMat = createTactileMaterial({ color: '#EAE4DA', roughness: 0.42, clearcoat: 0.2 });

    jarFormulas.forEach((formula, idx) => {
      const meta = MINERAL_META[formula];
      const zPos = -1.2 + idx * 0.8;
      const jarGroup = new THREE.Group();
      jarGroup.position.set(-3.45, 1.06, zPos);
      jarGroup.userData = { mineralFormula: formula };

      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, 0.44, 20), jarBodyMat);
      pot.position.y = 0.22;
      pot.castShadow = true;
      pot.userData = { mineralFormula: formula };

      // Vibrant raw mineral oxide powder mound brimming inside the jar!
      const powder = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
        createTactileMaterial({ color: meta.powderColor, roughness: 0.72, metalness: 0.25 }),
      );
      powder.position.y = 0.4;
      powder.userData = { mineralFormula: formula };

      // Active selection ring around jar base
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.29, 0.36, 28),
        new THREE.MeshBasicMaterial({
          color: meta.powderColor,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: formula === this.mineralFormula ? 0.95 : 0.15,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.015;

      jarGroup.add(pot, powder, ring);
      this.glazeGroup.add(jarGroup);
      this.mineralJarMeshes.push({ formula, group: jarGroup, ring });
    });

    this.glazeRipple = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.78, 48),
      new THREE.MeshBasicMaterial({
        color: '#9C9288',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.glazeRipple.rotation.x = -Math.PI / 2;
    this.glazeRipple.position.y = 2.035;

    // Articulated brass & oak dipping tongs gripping the bowl's foot ring
    this.tongsGroup = new THREE.Group();
    const oakTongMat = createTactileMaterial({ color: '#B48858', roughness: 0.5 });
    for (const sign of [-1, 1]) {
      const arm = new THREE.Mesh(createRoundedBox(0.085, 1.45, 0.11, 0.02, 2), oakTongMat);
      arm.position.set(sign * 0.44, 0.72, 0);
      arm.rotation.z = sign * 0.13;
      arm.castShadow = true;
      const jaw = new THREE.Mesh(createRoundedBox(0.16, 0.12, 0.16, 0.02, 2), brassMat);
      jaw.position.set(sign * 0.54, 0.04, 0);
      this.tongsGroup.add(arm, jaw);
    }
    const pivotBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 16), brassMat);
    pivotBolt.rotation.x = Math.PI / 2;
    pivotBolt.position.set(0, 1.4, 0);
    this.tongsGroup.add(pivotBolt);

    // Subtle floating target ring marking ideal 75% dip line above the bare iron foot!
    this.dipGuideRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.018, 8, 48),
      new THREE.MeshBasicMaterial({ color: '#F2B400', transparent: true, opacity: 0.75 }),
    );
    this.dipGuideRing.rotation.x = Math.PI / 2;
    this.dipGuideRing.userData.skipPixelOutline = true;
    this.glazeRipple.userData.skipPixelOutline = true;
    this.glazeGroup.add(this.dipGuideRing);

    this.glazeGroup.add(this.glazeSurface, this.glazeRipple, this.tongsGroup);
    this.glazeGroup.visible = false;
    this.group.add(this.glazeGroup);
  }

  /**
   * Stage 4 Showpiece: Architectural Cutaway Song Dynasty Brick Dragon Kiln (龙窑)!
   * Features individual staggered masonry arch bricks, iron tie-rods, chimney with sliding cast-iron damper,
   * firebox grate with live flames & flying pinewood logs, refractory saggar ring, 3 physically melting
   * Pyrometric Witness Cones (1280°C / 1310°C / 1340°C), and a brass analog pyrometer dial!
   */
  private buildSongDragonKiln(): void {
    this.kilnGroup = new THREE.Group();

    const brickExteriorMat = createTactileMaterial({ color: '#5B3D30', roughness: 0.88, metalness: 0.04 });
    const brickDarkMat = createTactileMaterial({ color: '#473026', roughness: 0.9, metalness: 0.04 });
    const ironMat = createTactileMaterial({ color: '#242322', roughness: 0.42, metalness: 0.78 });
    const brassMat = createTactileMaterial({ color: '#D4A146', roughness: 0.24, metalness: 0.88 });
    const saggarMat = createTactileMaterial({ color: '#8A735E', roughness: 0.9, metalness: 0.03 });

    this.kilnInteriorMat = applyPixelCelShading(
      new THREE.MeshStandardMaterial({
        color: '#3D2218',
        emissive: '#FF4400',
        emissiveIntensity: 0.3,
        roughness: 0.88,
        side: THREE.DoubleSide,
      }),
    );

    // 1. Stepped Stone Masonry Base & Lower Firebox Cavity (火膛)
    const leftPier = new THREE.Mesh(createRoundedBox(1.15, 2.1, 3.8, 0.06, 3), brickExteriorMat);
    leftPier.position.set(-2.55, 1.05, -0.45);
    leftPier.castShadow = true;
    leftPier.receiveShadow = true;

    const rightPier = new THREE.Mesh(createRoundedBox(1.15, 2.1, 3.8, 0.06, 3), brickExteriorMat);
    rightPier.position.set(2.55, 1.05, -0.45);
    rightPier.castShadow = true;
    rightPier.receiveShadow = true;

    const hearthSlab = new THREE.Mesh(createRoundedBox(4.3, 0.3, 3.5, 0.05, 2), brickDarkMat);
    hearthSlab.position.set(0, 0.86, -0.4);
    hearthSlab.castShadow = true;
    hearthSlab.receiveShadow = true;

    // Glowing coal & ember bed right underneath the hearth opening!
    this.firebedMat = new THREE.MeshStandardMaterial({
      color: '#2A1208',
      emissive: '#FF3B00',
      emissiveIntensity: 0.7,
      roughness: 0.92,
    });
    const firebed = new THREE.Mesh(createRoundedBox(3.8, 0.22, 3.1, 0.04, 2), this.firebedMat);
    firebed.position.set(0, 0.12, -0.4);

    // Iron firebox grate bars across the lower combustion slot
    for (let gx = -1.5; gx <= 1.5; gx += 0.5) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 8), ironMat);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(gx, 0.3, -0.2);
      this.kilnGroup.add(bar);
    }

    // Stacked charred pine logs resting inside firebox
    const charredMat = createTactileMaterial({ color: '#2B1F19', roughness: 0.95 });
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(this.logGeo, charredMat);
      log.position.set(-0.9 + i * 0.62, 0.4, -0.15 + (i % 2) * 0.25);
      log.rotation.set(Math.PI / 2 + (i - 1.5) * 0.1, (i - 1.5) * 0.22, 0.2);
      this.kilnGroup.add(log);
    }

    this.kilnGroup.add(leftPier, rightPier, hearthSlab, firebed);

    // 2. Individual Staggered Kiln Arch Voussoir Bricks (True Dragon Kiln Vault!)
    const archCenterY = 1.75;
    const archR = 2.42;
    const brickGeo = createRoundedBox(0.56, 0.34, 0.72, 0.035, 2);
    const courses = 13;
    for (let zRow = 0; zRow < 5; zRow++) {
      const zPos = 1.0 - zRow * 0.74;
      for (let i = 0; i < courses; i++) {
        const t = i / (courses - 1);
        const angle = THREE.MathUtils.lerp(Math.PI * 0.08, Math.PI * 0.92, t);
        const stagger = (zRow % 2) * 0.035;
        const a = angle + stagger;
        const bx = Math.cos(a) * archR;
        const by = archCenterY + Math.sin(a) * (archR * 0.82);
        const bMat = (i + zRow) % 2 === 0 ? brickExteriorMat : brickDarkMat;
        const brick = new THREE.Mesh(brickGeo, bMat);
        brick.position.set(bx, by, zPos);
        brick.rotation.z = a - Math.PI / 2;
        brick.castShadow = true;
        brick.receiveShadow = true;
        this.kilnGroup.add(brick);
      }
    }

    // Glowing inner refractory dome lining + rear kiln brick wall
    const innerVault = new THREE.Mesh(
      new THREE.CylinderGeometry(2.16, 2.16, 3.65, 28, 1, true, 0, Math.PI),
      this.kilnInteriorMat,
    );
    innerVault.rotation.z = Math.PI / 2;
    innerVault.rotation.y = Math.PI / 2;
    innerVault.scale.set(1, 0.84, 1);
    innerVault.position.set(0, archCenterY, -0.45);

    const backWall = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32, 0, Math.PI), this.kilnInteriorMat);
    backWall.scale.set(1, 0.84, 1);
    backWall.position.set(0, archCenterY, -2.22);

    const backLower = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.85), this.kilnInteriorMat);
    backLower.position.set(0, 0.92, -2.22);

    this.kilnGroup.add(innerVault, backWall, backLower);

    // Structural forged-iron thermal expansion buckstays & tie-rods
    for (const side of [-1, 1]) {
      const stay = new THREE.Mesh(createRoundedBox(0.14, 3.6, 0.18, 0.02, 2), ironMat);
      stay.position.set(side * 3.16, 1.85, 1.15);
      stay.castShadow = true;
      this.kilnGroup.add(stay);
    }
    const tieRod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 6.5, 10), ironMat);
    tieRod.rotation.z = Math.PI / 2;
    tieRod.position.set(0, 3.55, 1.15);
    this.kilnGroup.add(tieRod);

    // 3. Stepped Brick Chimney Stack + Animated Cast-Iron Reduction Damper Slide & Lever!
    const chimney = new THREE.Mesh(createRoundedBox(1.32, 1.45, 1.25, 0.05, 2), brickDarkMat);
    chimney.position.set(0, 4.18, -1.25);
    chimney.castShadow = true;
    const chimneyCap = new THREE.Mesh(createRoundedBox(1.5, 0.16, 1.42, 0.04, 2), brickExteriorMat);
    chimneyCap.position.set(0, 4.92, -1.25);
    this.kilnGroup.add(chimney, chimneyCap);

    // Sliding iron damper plate cutting through chimney throat
    this.damperPlate = new THREE.Mesh(createRoundedBox(1.55, 0.08, 1.1, 0.02, 2), ironMat);
    this.damperPlate.position.set(0.95, 4.25, -1.25); // slides left into chimney when Reduction is ON
    this.kilnGroup.add(this.damperPlate);

    // Tactile cast-iron Damper Lever right on the right brick pier (flips physically on toggle!)
    this.damperLever = new THREE.Group();
    this.damperLever.position.set(2.55, 1.75, 1.5);
    const leverHub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.14, 18), ironMat);
    leverHub.rotation.x = Math.PI / 2;
    const leverArm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.72, 10), ironMat);
    leverArm.position.set(0, 0.34, 0.06);
    const leverKnob = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), createTactileMaterial({ color: '#FF4200', roughness: 0.32 }));
    leverKnob.position.set(0, 0.72, 0.06);
    this.damperLever.add(leverHub, leverArm, leverKnob);
    this.damperLever.rotation.z = -0.45;
    this.kilnGroup.add(this.damperLever);

    // 4. Cast-Iron Brass-Bezel Analog Pyrometer Dial mounted on the left brick pier!
    const dialGroup = new THREE.Group();
    dialGroup.position.set(-2.55, 1.78, 1.48);

    const dialCanvas = document.createElement('canvas');
    dialCanvas.width = 256;
    dialCanvas.height = 256;
    const dCtx = dialCanvas.getContext('2d')!;
    dCtx.fillStyle = '#F2ECE0';
    dCtx.beginPath();
    dCtx.arc(128, 128, 120, 0, Math.PI * 2);
    dCtx.fill();

    // Temperature zone arcs: Cool gray -> Heating amber -> ★ 1300-1330°C GOLD/MINT -> Danger vermilion
    const drawArc = (startDeg: number, endDeg: number, color: string, width: number) => {
      dCtx.strokeStyle = color;
      dCtx.lineWidth = width;
      dCtx.beginPath();
      dCtx.arc(128, 128, 94, (startDeg * Math.PI) / 180, (endDeg * Math.PI) / 180);
      dCtx.stroke();
    };
    drawArc(140, 295, '#B7AEA0', 18);
    drawArc(295, 345, '#F2B400', 18);
    drawArc(345, 376, '#0F9F7B', 22); // Sacred 1300-1330°C Crystal Window!
    drawArc(376, 400, '#FF4200', 20); // Danger Overfire > 1340°C!

    dCtx.fillStyle = '#181817';
    dCtx.font = '700 22px "JetBrains Mono", monospace';
    dCtx.textAlign = 'center';
    dCtx.fillText('°C', 128, 188);
    dCtx.font = '600 15px "JetBrains Mono", monospace';
    dCtx.fillText('1315★', 186, 120);

    const dialTex = new THREE.CanvasTexture(dialCanvas);
    dialTex.colorSpace = THREE.SRGBColorSpace;
    this.staticTextures.push(dialTex);

    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.14, 32), brassMat);
    bezel.rotation.x = Math.PI / 2;
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.41, 32), new THREE.MeshBasicMaterial({ map: dialTex }));
    face.position.z = 0.075;

    this.pyrometerNeedle = new THREE.Group();
    this.pyrometerNeedle.position.z = 0.095;
    const needleBar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.34, 0.015), new THREE.MeshBasicMaterial({ color: '#FF4200' }));
    needleBar.position.y = 0.13;
    const centerPin = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 14), ironMat);
    centerPin.rotation.x = Math.PI / 2;
    this.pyrometerNeedle.add(needleBar, centerPin);

    dialGroup.add(bezel, face, this.pyrometerNeedle);
    this.kilnGroup.add(dialGroup);

    // 5. Cutaway Protective Refractory Saggar (匣钵) + Clay Pad (垫饼) cradling the Jianzhan!
    const saggarHalf = new THREE.Mesh(
      new THREE.CylinderGeometry(1.88, 1.88, 2.05, 36, 1, true, Math.PI * 0.72, Math.PI * 1.56),
      saggarMat,
    );
    saggarHalf.position.set(0, 2.02, 0);
    saggarHalf.castShadow = true;
    saggarHalf.receiveShadow = true;

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, 0.16, 32), saggarMat);
    pad.position.set(0, 1.08, 0);
    pad.receiveShadow = true;
    this.kilnGroup.add(saggarHalf, pad);

    // 6. THREE REAL PYROMETRIC WITNESS CONES (测温锥) right beside the bowl — physically melt & bend at 1280 / 1310 / 1340°C!
    const conePlaque = new THREE.Mesh(createRoundedBox(0.78, 0.12, 0.34, 0.03, 2), saggarMat);
    conePlaque.position.set(1.38, 1.06, 0.65);
    this.kilnGroup.add(conePlaque);

    const coneSpecs = [
      { x: -0.22, meltTemp: 1280, color: '#D8CDBB' }, // Cone 9: Glaze melting
      { x: 0.0, meltTemp: 1310, color: '#E8B84B' },   // Cone 10: ★ Crystal Window!
      { x: 0.22, meltTemp: 1340, color: '#FF5522' },  // Cone 11: Overfire warning!
    ];
    this.witnessCones = [];
    for (const cs of coneSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(1.38 + cs.x, 1.12, 0.65);
      const coneMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.052, 0.44, 6),
        createTactileMaterial({ color: cs.color, roughness: 0.72 }),
      );
      coneMesh.position.y = 0.22;
      coneMesh.rotation.z = -0.08;
      pivot.add(coneMesh);
      this.kilnGroup.add(pivot);
      this.witnessCones.push({ group: pivot, meltTemp: cs.meltTemp, bend: 0 });
    }

    // 7. Animated Volumetric Kiln Flame Tongues rising around the firebox & chamber sides
    this.flameMeshes = [];
    const flameGeo = new THREE.ConeGeometry(0.28, 1.05, 8);
    const flamePositions = [
      [-1.1, 0.65, -0.2],
      [0.0, 0.62, -0.5],
      [1.1, 0.65, -0.2],
      [-1.55, 1.35, -0.8],
      [1.55, 1.35, -0.8],
    ];
    flamePositions.forEach(([fx, fy, fz], idx) => {
      const mat = new THREE.MeshBasicMaterial({
        color: '#FF7A1A',
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      });
      const fm = new THREE.Mesh(flameGeo, mat);
      fm.position.set(fx, fy, fz);
      fm.userData.skipPixelOutline = true;
      this.kilnGroup.add(fm);
      this.flameMeshes.push({ mesh: fm, baseScale: 0.75 + (idx % 2) * 0.3, phase: idx * 1.37 });
    });

    // Dynamic Blackbody Lights
    this.kilnGlowLight = new THREE.PointLight('#FF5500', 0, 15, 1.5);
    this.kilnGlowLight.position.set(0, 2.35, 0.4);
    this.fireboxLight = new THREE.PointLight('#FF3A00', 0, 10, 1.7);
    this.fireboxLight.position.set(0, 0.55, 0.7);
    this.kilnGroup.add(this.kilnGlowLight, this.fireboxLight);

    this.kilnGroup.visible = false;
    this.group.add(this.kilnGroup);
  }

  /**
   * Stage 4 Modern Showpiece: Jianyang Precision Electric Kiln (电窑 E-Kiln)!
   * Brushed stainless-steel octagonal cutaway shell, bright white refractory fiber walls,
   * 6 glowing helical Kanthal resistance coils, live digital PID controller screen, and ceramic shelf!
   */
  private buildElectricKiln(): void {
    this.electricKilnGroup = new THREE.Group();

    const steelMat = createTactileMaterial({ color: '#BFC3C9', roughness: 0.24, metalness: 0.86, clearcoat: 0.15 });
    const darkTrimMat = createTactileMaterial({ color: '#222326', roughness: 0.4, metalness: 0.55 });
    const shelfMat = createTactileMaterial({ color: '#DDD6CA', roughness: 0.85, metalness: 0.04 });

    this.eKilnWallMat = applyPixelCelShading(
      new THREE.MeshStandardMaterial({
        color: '#ECE7DF',
        emissive: '#FF5500',
        emissiveIntensity: 0.2,
        roughness: 0.9,
        side: THREE.DoubleSide,
      }),
    );

    this.eKilnCoilMat = new THREE.MeshStandardMaterial({
      color: '#3B3B40',
      emissive: '#FF6A00',
      emissiveIntensity: 0.6,
      roughness: 0.32,
      metalness: 0.72,
    });

    // Heavy industrial rubber-footed steel base deck
    const basePlinth = new THREE.Mesh(createRoundedBox(5.4, 0.42, 4.4, 0.08, 3), darkTrimMat);
    basePlinth.position.set(0, 0.21, -0.35);
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    this.electricKilnGroup.add(basePlinth);

    // Octagonal brushed-steel outer kiln casing (cutaway front 140° so you watch the bowl glow!)
    const outerShell = new THREE.Mesh(
      new THREE.CylinderGeometry(2.58, 2.58, 3.65, 8, 1, true, Math.PI * 0.4, Math.PI * 1.2),
      steelMat,
    );
    outerShell.position.set(0, 2.24, -0.2);
    outerShell.castShadow = true;
    outerShell.receiveShadow = true;

    // Thick white ceramic-fiber insulating inner liner
    const innerLiner = new THREE.Mesh(
      new THREE.CylinderGeometry(2.26, 2.26, 3.52, 8, 1, true, Math.PI * 0.4, Math.PI * 1.2),
      this.eKilnWallMat,
    );
    innerLiner.position.set(0, 2.22, -0.2);

    // Top & bottom stainless clamping bands + insulated kiln lid crown
    for (const bandY of [0.58, 2.22, 3.92]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.055, 8, 8, Math.PI * 1.2), darkTrimMat);
      band.rotation.x = Math.PI / 2;
      band.rotation.z = -Math.PI * 0.1;
      band.position.set(0, bandY, -0.2);
      this.electricKilnGroup.add(band);
    }

    const lidTop = new THREE.Mesh(new THREE.CylinderGeometry(2.62, 2.62, 0.24, 8), steelMat);
    lidTop.position.set(0, 4.12, -0.2);
    lidTop.castShadow = true;

    // 6 Glowing Kanthal Resistance Heating Element Coils lining the recessed grooves!
    for (let i = 0; i < 6; i++) {
      const cy = 0.92 + i * 0.54;
      const coilArc = new THREE.Mesh(
        new THREE.TorusGeometry(2.14, 0.048, 10, 44, Math.PI * 1.15),
        this.eKilnCoilMat,
      );
      coilArc.rotation.x = Math.PI / 2;
      coilArc.rotation.z = -Math.PI * 0.075;
      coilArc.position.set(0, cy, -0.2);
      this.electricKilnGroup.add(coilArc);
    }

    // Cordierite kiln stilts & circular ceramic firing shelf holding the bowl at y = 1.16!
    for (const [sx, sz] of [[-0.95, -0.55], [0.95, -0.55], [0, 0.85]]) {
      const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.62, 12), shelfMat);
      stilt.position.set(sx, 0.72, sz);
      this.electricKilnGroup.add(stilt);
    }
    const kilnShelf = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.14, 36), shelfMat);
    kilnShelf.position.set(0, 1.09, 0);
    kilnShelf.receiveShadow = true;
    kilnShelf.castShadow = true;
    this.electricKilnGroup.add(outerShell, innerLiner, lidTop, kilnShelf);

    // Side-mounted VDV Digital PID Controller Console Box with live canvas LED readout!
    const pidBox = new THREE.Group();
    pidBox.position.set(-2.68, 2.05, 1.12);
    pidBox.rotation.y = 0.34;

    const chassis = new THREE.Mesh(createRoundedBox(1.18, 1.56, 0.42, 0.06, 3), darkTrimMat);
    chassis.castShadow = true;
    pidBox.add(chassis);

    this.pidCanvas = document.createElement('canvas');
    this.pidCanvas.width = 256;
    this.pidCanvas.height = 256;
    this.pidTex = new THREE.CanvasTexture(this.pidCanvas);
    this.pidTex.colorSpace = THREE.SRGBColorSpace;
    this.staticTextures.push(this.pidTex);

    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.96, 0.96),
      new THREE.MeshBasicMaterial({ map: this.pidTex }),
    );
    screenMesh.position.set(0, 0.18, 0.22);
    pidBox.add(screenMesh);

    // Tactile vermilion & mint hardware control buttons below PID display
    const btnColors = ['#FF4200', '#0F9F7B', '#F2B400'];
    btnColors.forEach((col, i) => {
      const b = new THREE.Mesh(createRoundedBox(0.24, 0.16, 0.08, 0.02, 2), createTactileMaterial({ color: col, roughness: 0.32 }));
      b.position.set(-0.32 + i * 0.32, -0.5, 0.22);
      pidBox.add(b);
    });

    this.electricKilnGroup.add(pidBox);

    this.eKilnLight = new THREE.PointLight('#FF8A2B', 0, 14, 1.5);
    this.eKilnLight.position.set(0, 2.4, 0.4);
    this.electricKilnGroup.add(this.eKilnLight);

    this.electricKilnGroup.visible = false;
    this.group.add(this.electricKilnGroup);
    this.drawPidDisplay();
  }

  private drawPidDisplay(): void {
    if (!this.pidCanvas || !this.pidTex) return;
    const ctx = this.pidCanvas.getContext('2d')!;
    ctx.fillStyle = '#0D0E10';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#2A2D33';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 240, 240);

    ctx.fillStyle = '#8A919C';
    ctx.font = '700 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('VDV PID-1320', 22, 38);

    const inWin = this.kilnTemp >= 1285 && this.kilnTemp <= 1342;
    const hot = this.kilnTemp > 1352;
    ctx.fillStyle = hot ? '#FF4200' : inWin ? '#18E0A8' : '#FFAA33';
    ctx.font = '700 54px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(this.kilnTemp)}°`, 128, 114);

    ctx.fillStyle = this.pidHoldLock ? '#18E0A8' : '#6B7280';
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.fillText(this.pidHoldLock ? '● PID HOLD ON' : '○ MANUAL RAMP', 128, 162);

    ctx.fillStyle = this.reductionMode ? '#60A5FA' : '#9CA3AF';
    ctx.fillText(this.reductionMode ? '★ REDUCTION' : 'OXIDATION', 128, 198);

    const meta = MINERAL_META[this.mineralFormula];
    ctx.fillStyle = meta.powderColor;
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.fillText(meta.name, 128, 232);

    this.pidTex.needsUpdate = true;
  }

  /** Stage 5: Carved dark walnut Song Tea Stand + Bamboo Matcha Whisk (Chasen) + Tea Scoop + Pouring Stream */
  private buildTeaHouseRevealProps(): void {
    this.revealPropsGroup = new THREE.Group();
    const walnutMat = createTactileMaterial({ color: '#281F1B', roughness: 0.36, metalness: 0.1, clearcoat: 0.28 });
    const bambooMat = createTactileMaterial({ color: '#D3B277', roughness: 0.55 });

    // Tiered carved dark-walnut display stand (Chájī 茶几)
    const topDeck = new THREE.Mesh(createRoundedBox(4.4, 0.16, 2.8, 0.04, 3), walnutMat);
    topDeck.position.set(0, 0.32, 0);
    topDeck.receiveShadow = true;
    topDeck.castShadow = true;
    this.revealPropsGroup.add(topDeck);

    // Subtle real-time pixelated lacquer reflection across the polished dark-walnut stand top!
    this.standReflector = new PixelPlanarReflection(
      IS_MOBILE_OR_TOUCH ? 120 : 180,
      IS_MOBILE_OR_TOUCH ? 72 : 108,
    );
    const lacquerReflectGeo = new THREE.PlaneGeometry(4.24, 2.64);
    lacquerReflectGeo.rotateX(-Math.PI / 2);
    const lacquerReflectMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uReflectMap: { value: this.standReflector.renderTarget.texture },
        uTextureMatrix: { value: this.standReflector.textureMatrix },
        uReflectRes: { value: this.standReflector.resolution },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uTextureMatrix;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec4 vReflectUv;
        void main() {
          vUv = uv;
          vReflectUv = uTextureMatrix * vec4(position, 1.0);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uReflectMap;
        uniform vec2 uReflectRes;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec4 vReflectUv;
        void main() {
          vec2 projUv = clamp(vReflectUv.xy / max(0.0001, vReflectUv.w), vec2(0.002), vec2(0.998));
          vec2 pixUv = (floor(projUv * uReflectRes) + 0.5) / uReflectRes;
          vec3 refl = texture2D(uReflectMap, pixUv).rgb;
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = mix(0.2, 0.52, pow(1.0 - max(0.0, V.y), 2.2));
          // Soft edge fade inside the chamfered walnut border
          vec2 edge = smoothstep(0.0, 0.08, vUv) * smoothstep(1.0, 0.92, vUv);
          float mask = edge.x * edge.y;
          gl_FragColor = vec4(refl * vec3(1.0, 0.94, 0.88), fresnel * mask * 0.62);
        }
      `,
    });
    const lacquerOverlay = new THREE.Mesh(lacquerReflectGeo, lacquerReflectMat);
    lacquerOverlay.position.set(0, 0.404, 0);
    lacquerOverlay.raycast = () => {};
    lacquerOverlay.userData.skipPixelOutline = true;
    lacquerOverlay.onBeforeRender = (renderer, scene, camera) => {
      this.standReflector?.update(renderer, scene, camera, 0.404, lacquerOverlay, 0.003);
    };
    this.revealPropsGroup.add(lacquerOverlay);

    for (const [lx, lz] of [[-1.85, -1.05], [1.85, -1.05], [-1.85, 1.05], [1.85, 1.05]]) {
      const leg = new THREE.Mesh(createRoundedBox(0.24, 0.32, 0.24, 0.03, 2), walnutMat);
      leg.position.set(lx, 0.16, lz);
      leg.castShadow = true;
      this.revealPropsGroup.add(leg);
    }

    // Center dark slate coaster disc
    const coaster = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.16, 0.05, 44),
      createTactileMaterial({ color: '#171717', roughness: 0.48, metalness: 0.18 }),
    );
    coaster.position.set(0, 0.42, 0);
    coaster.receiveShadow = true;
    this.revealPropsGroup.add(coaster);

    // Song Bamboo Tea Whisk (茶筅 Chasen) standing beside the bowl
    const whisk = new THREE.Group();
    whisk.position.set(1.62, 0.4, 0.48);
    const whiskHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.34, 16), bambooMat);
    whiskHandle.position.y = 0.17;
    const whiskCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.11, 0.48, 20, 1, true), bambooMat);
    whiskCrown.position.y = 0.56;
    const blackThread = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.015, 8, 20),
      createTactileMaterial({ color: '#181818', roughness: 0.7 }),
    );
    blackThread.rotation.x = Math.PI / 2;
    blackThread.position.y = 0.35;
    whisk.add(whiskHandle, whiskCrown, blackThread);
    whisk.traverse((c) => { if (c instanceof THREE.Mesh) c.castShadow = true; });
    this.revealPropsGroup.add(whisk);

    // Carved Bamboo Chashaku Tea Scoop resting across the front-left corner
    const scoop = new THREE.Mesh(createRoundedBox(1.15, 0.03, 0.09, 0.015, 2), bambooMat);
    scoop.position.set(-1.42, 0.42, 0.72);
    scoop.rotation.y = 0.32;
    scoop.castShadow = true;
    this.revealPropsGroup.add(scoop);

    // Animated emerald matcha pour stream descending into the bowl!
    this.teaStreamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.065, 2.2, 14),
      new THREE.MeshPhysicalMaterial({ color: '#64B872', roughness: 0.1, clearcoat: 0.95, transparent: true, opacity: 0.88 }),
    );
    this.teaStreamMesh.position.set(0, 2.4, 0);
    this.teaStreamMesh.visible = false;
    this.revealPropsGroup.add(this.teaStreamMesh);

    // Soft museum key & rim accents so finished Jianzhan crystals gleam without harsh glare
    const museumRim = new THREE.PointLight('#CFE4FF', 1.8, 10, 1.6);
    museumRim.position.set(-2.4, 3.2, -1.8);
    const museumWarm = new THREE.PointLight('#FFE8C8', 1.6, 10, 1.6);
    museumWarm.position.set(2.5, 2.8, 2.2);
    this.revealPropsGroup.add(museumRim, museumWarm);

    this.revealPropsGroup.visible = false;
    this.group.add(this.revealPropsGroup);

    // Whisked Song Diǎnchá (点茶) emerald-jade matcha with creamy swirled micro-foam crema texture!
    const teaCanvas = document.createElement('canvas');
    teaCanvas.width = 512;
    teaCanvas.height = 512;
    const tCtx = teaCanvas.getContext('2d')!;
    const tg = tCtx.createRadialGradient(256, 256, 12, 256, 256, 256);
    tg.addColorStop(0, '#E9F2DC');
    tg.addColorStop(0.28, '#B8D9A2');
    tg.addColorStop(0.65, '#68A86C');
    tg.addColorStop(1, '#3D7847');
    tCtx.fillStyle = tg;
    tCtx.fillRect(0, 0, 512, 512);
    // Swirled whisk crema ribbons
    for (let i = 0; i < 48; i++) {
      const a0 = (i / 48) * Math.PI * 2;
      tCtx.strokeStyle = i % 2 === 0 ? 'rgba(244, 249, 232, 0.34)' : 'rgba(130, 188, 122, 0.28)';
      tCtx.lineWidth = 3 + (i % 4) * 1.5;
      tCtx.beginPath();
      tCtx.arc(256, 256, 36 + (i * 4.1), a0, a0 + 1.6);
      tCtx.stroke();
    }
    const teaTex = new THREE.CanvasTexture(teaCanvas);
    teaTex.colorSpace = THREE.SRGBColorSpace;
    this.staticTextures.push(teaTex);

    this.teaMat = new THREE.MeshPhysicalMaterial({
      color: '#FFFFFF',
      map: teaTex,
      roughness: 0.22,
      metalness: 0.01,
      clearcoat: 0.78,
      clearcoatRoughness: 0.14,
      transparent: true,
      opacity: 0.96,
    });
    this.teaMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 48), this.teaMat);
    this.teaMesh.rotation.x = -Math.PI / 2;
    this.teaMesh.visible = false;
    this.vesselPivot.add(this.teaMesh);

    // Soft radial wispy steam puff texture for freshly poured hot Song matcha!
    const stCanvas = document.createElement('canvas');
    stCanvas.width = 128;
    stCanvas.height = 128;
    const sCtx = stCanvas.getContext('2d')!;
    const sg = sCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
    sg.addColorStop(0, 'rgba(255, 250, 240, 0.55)');
    sg.addColorStop(0.45, 'rgba(245, 240, 232, 0.22)');
    sg.addColorStop(1, 'rgba(245, 240, 232, 0)');
    sCtx.fillStyle = sg;
    sCtx.fillRect(0, 0, 128, 128);
    this.steamTex = new THREE.CanvasTexture(stCanvas);
    this.staticTextures.push(this.steamTex);
  }

  private resetCraft(sceneManager: SceneManager): void {
    this.clearRevealTextures();
    this.clearGlazeTears();

    // Fresh wet raw Jianyang clay blank ready to shape intuitively!
    this.bowlHeight = 1.66;
    for (let i = 0; i < RINGS; i++) {
      const t = i / (RINGS - 1);
      this.outerR[i] = 0.85 + Math.sin(t * Math.PI) * 0.16 - t * 0.05;
    }
    this.wobbleAmt = 0.025;
    this.footTrimmed = 0;
    this.glazeCoverage = 0;
    this.glazeThickness = 0;
    this.dipDepth = 0;
    this.kilnTemp = 720;
    this.peakTemp = 720;
    this.reductionMode = false;
    this.firingTime = 0;
    this.peakWindowSec = 0;
    this.reductionAtPeakSec = 0;
    this.isStoking = false;
    this.teaFill = 0;
    this.teaPouring = false;
    this.teaMesh.visible = false;
    this.teaStreamMesh.visible = false;
    for (const wc of this.witnessCones) {
      wc.bend = 0;
      wc.group.rotation.z = 0;
    }

    this.enterStage('throw', sceneManager);
  }

  private enterStage(next: CraftStage, sceneManager: SceneManager): void {
    this.stage = next;
    this.isDragging = false;
    this.isStoking = false;

    this.wheelGroup.visible = next === 'throw' || next === 'trim';
    this.trimChuck.visible = next === 'trim';
    this.guideContoursGroup.visible = next === 'throw' && this.showGuide;
    this.contactBandRing.visible = false;
    this.handRig.visible = false;
    this.trimToolGroup.visible = next === 'trim';
    this.glazeGroup.visible = next === 'glaze';
    this.kilnGroup.visible = next === 'fire' && this.kilnType === 'dragon';
    this.electricKilnGroup.visible = next === 'fire' && this.kilnType === 'electric';
    this.revealPropsGroup.visible = next === 'reveal';
    this.glazeTearsGroup.visible = next === 'reveal';
    this.teaMesh.visible = next === 'reveal' && this.teaFill > 0.02;

    if (next === 'throw') {
      sceneManager.setMood('courtyard');
      this.courtyard?.setThemeAndMood(sceneManager.getTheme(), 'courtyard');
      this.vesselPivot.position.set(0, 0.65, 0);
      this.vesselPivot.rotation.set(0, 0, 0);
      this.applyRawWetClayMaterial();
      this.evaluateForm();
      this.rebuildBowlGeometry();
      sceneManager.callbacks.onToast('STAGE 1: Touch & pull the clay walls directly out to the orange Song guide lines.', 'default');
    } else if (next === 'trim') {
      this.wobbleAmt = 0;
      this.vesselPivot.position.set(0, 0.88 + this.bowlHeight, 0);
      this.vesselPivot.rotation.set(Math.PI, 0, 0);
      this.applyLeatherHardMaterial();
      this.rebuildBowlGeometry();
      this.trimToolGroup.position.set(this.outerR[0] + 0.14, 0.88 + this.bowlHeight + 0.06, 0);
      soundEngine.thock(1.0);
      sceneManager.callbacks.onToast('STAGE 2: Drag across the upturned spinning base to shave the recessed foot ring (圈足).', 'default');
    } else if (next === 'glaze') {
      this.dipDepth = 0;
      this.glazeCoverage = 0;
      this.glazeThickness = 0;
      this.inGlazePrev = false;
      this.vesselPivot.rotation.set(Math.PI, 0, 0);
      this.updateGlazeDipTransform();
      this.applyBisqueGlazePreviewMaterial();
      this.rebuildBowlGeometry();
      soundEngine.thock(1.05);
      sceneManager.callbacks.onToast('STAGE 3: Click a mineral jar (left) for crazy E-kiln colors, then pull DOWN to dip!', 'accent');
    } else if (next === 'fire') {
      sceneManager.setMood('kiln');
      this.courtyard?.setThemeAndMood(sceneManager.getTheme(), 'kiln');
      this.vesselPivot.position.set(0, 1.16, 0);
      this.vesselPivot.rotation.set(0, 0, 0);
      this.kilnTemp = 980;
      this.peakTemp = 980;
      this.firingTime = 0;
      this.peakWindowSec = 0;
      this.reductionAtPeakSec = 0;
      this.reductionMode = false;
      this.pidHoldLock = false;
      this.damperPlate.position.x = 0.95;
      this.damperLever.rotation.z = -0.45;
      for (const wc of this.witnessCones) {
        wc.bend = 0;
        wc.group.rotation.z = 0;
      }
      this.applyBisqueGlazePreviewMaterial();
      this.drawPidDisplay();
      soundEngine.kilnDamper(false);
      sceneManager.callbacks.onToast(
        this.kilnType === 'electric'
          ? 'E-KILN (电窑): Ramp to ~1315°C, hit [H] PID HOLD + [R] REDUCTION for wild chromatic crystals!'
          : 'DRAGON KILN (龙窑): Stoke to ~1315°C and flip Damper [R] at peak!',
        'accent',
      );
    } else if (next === 'reveal') {
      sceneManager.setMood('gallery');
      this.courtyard?.setThemeAndMood(sceneManager.getTheme(), 'gallery');
      this.vesselPivot.position.set(0, 0.45, 0);
      this.inspectRotY = 0;
      this.inspectTiltX = 0.28;
      this.inspectVelY = 0.85;
      this.inspectVelX = 0;
      this.vesselPivot.rotation.set(this.inspectTiltX, this.inspectRotY, 0);
      this.kilnGlowLight.intensity = 0;
      this.fireboxLight.intensity = 0;
      this.eKilnLight.intensity = 0;
      this.computeAndApplyFiredGlaze(sceneManager);
    }

    const preset = this.getCameraPreset(sceneManager.getAspect());
    sceneManager.setCameraGoal(preset.pos, preset.lookAt);
    this.emitHud(sceneManager);
  }

  private applyRawWetClayMaterial(): void {
    this.jzUniforms.uJzActive.value = 0;
    this.bowlMat.map = null;
    this.bowlMat.roughnessMap = null;
    this.bowlMat.metalnessMap = null;
    this.bowlMat.emissiveMap = null;
    this.bowlMat.bumpMap = getMicroGrainTexture();
    this.bowlMat.bumpScale = 0.014;
    this.bowlMat.color.set('#4D4139');
    this.bowlMat.roughness = 0.34;
    this.bowlMat.metalness = 0.06;
    this.bowlMat.clearcoat = 0.56;
    this.bowlMat.clearcoatRoughness = 0.22;
    this.bowlMat.iridescence = 0;
    this.bowlMat.emissive.set('#000000');
    this.bowlMat.emissiveIntensity = 0;
    this.bowlMat.needsUpdate = true;
  }

  private applyLeatherHardMaterial(): void {
    this.jzUniforms.uJzActive.value = 0;
    this.bowlMat.map = null;
    this.bowlMat.roughnessMap = null;
    this.bowlMat.metalnessMap = null;
    this.bowlMat.emissiveMap = null;
    this.bowlMat.bumpMap = getMicroGrainTexture();
    this.bowlMat.bumpScale = 0.018;
    this.bowlMat.color.set('#68594E');
    this.bowlMat.roughness = 0.86;
    this.bowlMat.metalness = 0.02;
    this.bowlMat.clearcoat = 0.02;
    this.bowlMat.iridescence = 0;
    this.bowlMat.emissive.set('#000000');
    this.bowlMat.emissiveIntensity = 0;
    this.bowlMat.needsUpdate = true;
  }

  /** Real-time 3D seamless GLSL waterline glaze coating preview (zero UV seams, zero bottom stretching!) */
  private applyBisqueGlazePreviewMaterial(): void {
    this.jzUniforms.uJzActive.value = 2;
    this.jzUniforms.uJzGlazeCov.value = this.glazeCoverage;
    this.jzUniforms.uJzHeight.value = this.bowlHeight;

    this.bowlMat.map = null;
    this.bowlMat.roughnessMap = null;
    this.bowlMat.metalnessMap = null;
    this.bowlMat.emissiveMap = null;
    this.bowlMat.bumpMap = null;
    this.bowlMat.color.set('#FFFFFF');
    this.bowlMat.roughness = this.inGlazePrev ? 0.2 : 0.65;
    this.bowlMat.metalness = 0.08;
    this.bowlMat.clearcoat = this.glazeCoverage > 0.02 ? (this.inGlazePrev ? 0.78 : 0.28) : 0.02;
    this.bowlMat.iridescence = 0;
    this.bowlMat.emissive.set('#000000');
    this.bowlMat.emissiveIntensity = 0;
    this.bowlMat.needsUpdate = true;
  }

  /**
   * True 3D Object-Space Procedural GLSL Jianzhan Crystal Pipeline:
   * Zero UV seams, zero bottom polar stretching, 100% glazed interior tea basin,
   * domain-warped gravity-flowing Voronoi & ridged-FBM crystals + real view-angle thin-film interference!
   */
  private computeAndApplyFiredGlaze(sceneManager: SceneManager): void {
    const thickOk = this.glazeThickness >= 0.85;
    const ranToFoot = this.glazeCoverage > 0.94 || this.peakTemp > 1365;
    const inCrystalPeak = this.peakTemp >= 1275 && this.peakTemp <= 1350 && this.peakWindowSec >= 0.9;
    const strongReduction = this.reductionAtPeakSec >= 1.1;
    const anyReduction = this.reductionAtPeakSec >= 0.4;

    if (this.peakTemp < 1230) {
      this.revealOutcome = 'underfired';
    } else if (ranToFoot) {
      this.revealOutcome = 'overfired';
    } else if (this.kilnType === 'electric' && inCrystalPeak && thickOk) {
      if (this.mineralFormula === 'prismatic') {
        this.revealOutcome = strongReduction && this.peakWindowSec >= 2.0 ? 'yohen' : 'rainbow_oilspot';
      } else if (this.mineralFormula === 'cobalt') {
        this.revealOutcome = anyReduction ? 'blue_qilin' : 'starry_sky';
      } else if (this.mineralFormula === 'rosegold') {
        this.revealOutcome = anyReduction ? 'rose_aurora' : 'gold_oilspot';
      } else {
        this.revealOutcome = strongReduction ? 'yohen' : anyReduction ? 'oilspot' : 'haresfur';
      }
    } else if (
      this.peakTemp >= 1295 &&
      this.peakTemp <= 1344 &&
      this.reductionAtPeakSec >= 1.4 &&
      this.peakWindowSec >= 2.2 &&
      this.glazeThickness >= 1.05 &&
      this.glazeCoverage >= 0.52
    ) {
      this.revealOutcome = this.mineralFormula === 'cobalt' ? 'blue_qilin' : 'yohen';
    } else if (this.reductionAtPeakSec >= 0.6 && this.peakTemp >= 1275 && thickOk) {
      this.revealOutcome =
        this.mineralFormula === 'prismatic'
          ? 'rainbow_oilspot'
          : this.mineralFormula === 'rosegold'
            ? 'gold_oilspot'
            : this.mineralFormula === 'cobalt'
              ? 'blue_qilin'
              : 'oilspot';
    } else if (this.peakWindowSec >= 0.8 && this.glazeCoverage >= 0.4) {
      this.revealOutcome = this.mineralFormula === 'cobalt' ? 'starry_sky' : 'haresfur';
    } else {
      this.revealOutcome = 'black';
    }

    const flowStretch = this.revealOutcome === 'overfired' ? 0.14 : 0.055;
    const effectiveCov = Math.min(0.98, Math.max(0.35, this.glazeCoverage + flowStretch));

    const isChromatic =
      this.revealOutcome === 'yohen' ||
      this.revealOutcome === 'rainbow_oilspot' ||
      this.revealOutcome === 'blue_qilin' ||
      this.revealOutcome === 'gold_oilspot' ||
      this.revealOutcome === 'rose_aurora' ||
      this.revealOutcome === 'starry_sky';

    // Drive GPU 3D procedural crystal shader directly — unique kiln seed per firing!
    this.jzUniforms.uJzActive.value = 1;
    this.jzUniforms.uJzPattern.value = JIANZHAN_PATTERN_IDS[this.revealOutcome];
    this.jzUniforms.uJzGlazeCov.value = effectiveCov;
    this.jzUniforms.uJzHeight.value = this.bowlHeight;
    this.jzUniforms.uJzSeed.value = 1.0 + Math.random() * 47.0;
    this.jzUniforms.uJzSilver.value = this.reductionAtPeakSec > 0.35 ? 1.0 : 0.0;

    this.bowlMat.map = null;
    this.bowlMat.roughnessMap = null;
    this.bowlMat.metalnessMap = null;
    this.bowlMat.emissiveMap = null;
    this.bowlMat.bumpMap = null;
    this.bowlMat.color.set('#FFFFFF');
    this.bowlMat.roughness = 0.06;
    this.bowlMat.metalness = 0.1;
    this.bowlMat.clearcoat = this.revealOutcome === 'underfired' ? 0.08 : 0.56;
    this.bowlMat.clearcoatRoughness = this.revealOutcome === 'underfired' ? 0.58 : 0.05;
    this.bowlMat.iridescence = isChromatic ? 0.82 : this.revealOutcome === 'oilspot' ? 0.42 : 0.12;
    this.bowlMat.iridescenceIOR = this.revealOutcome === 'rainbow_oilspot' ? 1.62 : 1.48;
    this.bowlMat.iridescenceThicknessRange = this.revealOutcome === 'rainbow_oilspot' ? [140, 740] : [180, 600];
    this.bowlMat.emissive.set('#000000');
    this.bowlMat.emissiveIntensity = 0;
    this.bowlMat.needsUpdate = true;

    const qualitySound: 'yohen' | 'oilspot' | 'haresfur' | 'black' | 'flawed' =
      this.revealOutcome === 'underfired' || this.revealOutcome === 'overfired'
        ? 'flawed'
        : isChromatic
          ? 'yohen'
          : this.revealOutcome === 'oilspot' || this.revealOutcome === 'haresfur' || this.revealOutcome === 'black'
            ? this.revealOutcome
            : 'yohen';
    soundEngine.ceramicChime(qualitySound);
    const ringCol =
      this.revealOutcome === 'blue_qilin' || this.revealOutcome === 'yohen'
        ? '#36B8FF'
        : this.revealOutcome === 'rainbow_oilspot'
          ? '#E63BFF'
          : this.revealOutcome === 'gold_oilspot'
            ? '#FFCA3A'
            : this.revealOutcome === 'rose_aurora'
              ? '#FF5AA5'
              : '#FF4200';
    sceneManager.spawnShockRing(new THREE.Vector3(0, 0.45, 0), ringCol, 3.6);
  }

  private buildGlazeTeardrops(): void {
    this.clearGlazeTears();
    if (this.glazeThickness < 0.7 || this.revealOutcome === 'underfired') return;

    const effectiveCov = Math.min(0.95, Math.max(0.35, this.glazeCoverage + 0.055));
    const vPos = 1 - effectiveCov;
    const ringIdx = Math.min(RINGS - 2, Math.max(1, Math.round(vPos * (RINGS - 1))));
    const tearY = (ringIdx / (RINGS - 1)) * this.bowlHeight;
    const tearR = this.outerR[ringIdx];

    const tearMat = new THREE.MeshPhysicalMaterial({
      color: '#111012',
      roughness: 0.08,
      metalness: 0.25,
      clearcoat: 1.0,
      iridescence: this.revealOutcome === 'yohen' ? 0.8 : 0.1,
    });

    const tearCount = Math.min(11, 4 + Math.round(this.glazeThickness * 3));
    const geo = new THREE.SphereGeometry(0.065, 14, 12);
    for (let i = 0; i < tearCount; i++) {
      const ang = (i / tearCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.32;
      const drop = new THREE.Mesh(geo, tearMat);
      drop.position.set(Math.cos(ang) * (tearR + 0.01), tearY - Math.random() * 0.05, Math.sin(ang) * (tearR + 0.01));
      drop.scale.set(0.85 + Math.random() * 0.4, 1.35 + Math.random() * 0.7, 0.58);
      drop.lookAt(0, tearY, 0);
      this.glazeTearsGroup.add(drop);
    }
  }

  private clearGlazeTears(): void {
    while (this.glazeTearsGroup.children.length > 0) {
      const child = this.glazeTearsGroup.children[0];
      this.glazeTearsGroup.remove(child);
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }
  }

  private evaluateForm(): void {
    let diffSum = 0;
    for (let i = 0; i < RINGS; i++) {
      diffSum += Math.abs(this.outerR[i] - SONG_SHUKOU_TEMPLATE[i]);
    }
    const avgErr = diffSum / RINGS;
    const heightErr = Math.abs(this.bowlHeight - 1.88) * 0.25;
    this.formScore = Math.round(THREE.MathUtils.clamp(100 - (avgErr + heightErr) * 138, 20, 99));

    const rim = this.outerR[RINGS - 1];
    const pinch = this.outerR[RINGS - 5];
    const belly = this.outerR[Math.floor(RINGS * 0.62)];
    if (rim < belly - 0.06) {
      this.vesselShapeName = 'LIǍNKǑU 敛口';
    } else if (pinch < rim - 0.03 && pinch < belly) {
      this.vesselShapeName = 'SHÙKǑU 束口';
    } else if (rim > belly + 0.2) {
      this.vesselShapeName = 'PIĚKǑU 撇口';
    } else {
      this.vesselShapeName = 'CHǍNGKǑU 敞口';
    }
  }

  private updateGlazeDipTransform(): void {
    // At dipDepth = 0, bowl rim hovers cleanly 0.42m above the liquid surface (y = 2.02)
    // At dipDepth = 1, bowl foot descends right to the liquid surface (100% submerged!)
    const liquidY = 2.02;
    const hoverTopY = liquidY + this.bowlHeight + 0.42;
    const fullDipTopY = liquidY - 0.02;
    const topPivotY = THREE.MathUtils.lerp(hoverTopY, fullDipTopY, this.dipDepth);
    this.vesselPivot.position.set(0, topPivotY, 0);
    this.tongsGroup.position.set(0, topPivotY + 0.04, 0);

    // Floating gold ring sits at local y = 0.25 * bowlHeight (exact 75% dip line above the bare iron foot!)
    const idealRingY = topPivotY - this.bowlHeight * 0.25;
    const rIdx = Math.floor(RINGS * 0.25);
    this.dipGuideRing.position.set(0, idealRingY, 0);
    this.dipGuideRing.scale.setScalar((this.outerR[rIdx] + 0.14) / 1.15);
  }

  /** Direct 3D cross-section raycast aligned to camera yaw so elevated 3/4 sculpting aligns 1:1 with cursor! */
  private sampleSculptPoint(ndc: THREE.Vector2, sceneManager: SceneManager): boolean {
    const camPos = sceneManager.camera.position;
    const planeNormal = new THREE.Vector3(camPos.x, 0, camPos.z);
    if (planeNormal.lengthSq() < 1e-4) planeNormal.set(0, 0, 1);
    else planeNormal.normalize();
    this.sculptPlane.setFromNormalAndCoplanarPoint(planeNormal, new THREE.Vector3(0, 0, 0));

    sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);
    const hit = new THREE.Vector3();
    if (!sceneManager.raycaster.ray.intersectPlane(this.sculptPlane, hit)) {
      this.pointerOverClay = false;
      return false;
    }
    const localY = hit.y - 0.65; // wheel surface sits at y = 0.65
    const distR = Math.hypot(hit.x, hit.z);
    this.hoverSculptY = localY;
    this.hoverSculptR = distR;
    this.pointerOverClay = localY >= -0.35 && localY <= this.bowlHeight + 0.8 && distR <= 3.15;
    return this.pointerOverClay;
  }

  private applyDirectClaySculpt(sceneManager: SceneManager, dy: number): void {
    // 1. If dragging near or slightly above the top rim, smoothly pull height taller or press shorter!
    if (this.hoverSculptY > this.bowlHeight * 0.78) {
      const targetH = THREE.MathUtils.clamp(this.hoverSculptY, 1.35, 2.24);
      const hBlend = this.hoverSculptY > this.bowlHeight - 0.08 ? 0.24 : 0.08;
      this.bowlHeight = THREE.MathUtils.lerp(this.bowlHeight, targetH, hBlend);
      if (Math.abs(dy) > 0.002) {
        this.bowlHeight = THREE.MathUtils.clamp(this.bowlHeight + dy * 0.55, 1.35, 2.24);
      }
    }

    // 2. Pull the spinning clay wall smoothly right toward the exact 3D radius under your cursor!
    const normY = THREE.MathUtils.clamp(this.hoverSculptY / Math.max(0.5, this.bowlHeight), 0, 1);
    const centerIdx = normY * (RINGS - 1);
    const brushSpread = this.sculptBrush === 'palm' ? 4.8 : 2.1;
    const pullStrength = this.sculptBrush === 'palm' ? 0.38 : 0.45;

    const clampedTargetR = THREE.MathUtils.clamp(this.hoverSculptR, 0.48, 1.92);
    let maxChange = 0;

    for (let i = 1; i < RINGS; i++) {
      const dist = Math.abs(i - centerIdx);
      if (dist > brushSpread * 2.2) continue;
      const w = Math.exp(-(dist * dist) / (2 * brushSpread * brushSpread * 0.44));
      const minR = i < 4 ? 0.48 : 0.52;
      const maxR = i < 4 ? 1.05 : 1.92;
      const desired = THREE.MathUtils.clamp(clampedTargetR, minR, maxR);
      const next = THREE.MathUtils.lerp(this.outerR[i], desired, w * pullStrength);
      maxChange = Math.max(maxChange, Math.abs(next - this.outerR[i]));
      this.outerR[i] = next;
    }

    // Elastic clay cohesion pass (smooths kinks cleanly like real wet stoneware!)
    const smoothPasses = this.sculptBrush === 'palm' ? 2 : 1;
    for (let pass = 0; pass < smoothPasses; pass++) {
      for (let i = 1; i < RINGS - 1; i++) {
        this.outerR[i] = this.outerR[i] * 0.78 + (this.outerR[i - 1] + this.outerR[i + 1]) * 0.11;
      }
    }

    // Gentle steady sculpting naturally centers the clay with forgiving wobble
    if (maxChange > 0.14) {
      this.wobbleAmt = Math.min(0.045, this.wobbleAmt + maxChange * 0.08);
    } else {
      this.wobbleAmt = Math.max(0, this.wobbleAmt - 0.012);
    }

    if (this.clayFoleyTimer <= 0 && maxChange > 0.003) {
      soundEngine.clayShape(Math.min(1, maxChange * 16));
      soundEngine.haptic(4);
      this.clayFoleyTimer = 0.11;
      const rIdx = Math.min(RINGS - 1, Math.max(1, Math.round(centerIdx)));
      if (maxChange > 0.012) {
        this.spawnShaving(
          new THREE.Vector3(this.outerR[rIdx], 0.65 + (rIdx / (RINGS - 1)) * this.bowlHeight, 0),
          '#5B4D42',
          2.2,
        );
      }
    }

    this.evaluateForm();
    this.rebuildBowlGeometry();
  }

  private spawnShaving(pos: THREE.Vector3, color: string, tangentialSpeed: number): void {
    if (this.shavings.length > 36) return;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    const mesh = new THREE.Mesh(this.shavingGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.set(0.6 + Math.random() * 0.9, 0.8, 0.7 + Math.random() * 0.7);
    mesh.castShadow = true;
    this.group.add(mesh);

    const ang = Math.atan2(pos.z, pos.x) + Math.PI * 0.5 + (Math.random() - 0.5) * 0.4;
    this.shavings.push({
      mesh,
      vel: new THREE.Vector3(
        Math.cos(ang) * tangentialSpeed + (Math.random() - 0.5) * 0.8,
        1.1 + Math.random() * 1.6,
        Math.sin(ang) * tangentialSpeed + (Math.random() - 0.5) * 0.8,
      ),
      rotVel: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14),
      life: 0,
      maxLife: 0.75 + Math.random() * 0.35,
    });
  }

  private spawnKilnEmbers(count: number, hotColor: string): void {
    for (let i = 0; i < count; i++) {
      if (this.embers.length > 52) break;
      const mat = new THREE.MeshBasicMaterial({ color: hotColor });
      const mesh = new THREE.Mesh(this.emberGeo, mat);
      mesh.position.set((Math.random() - 0.5) * 3.0, 0.5 + Math.random() * 0.5, (Math.random() - 0.5) * 1.6);
      mesh.scale.setScalar(0.42 + Math.random() * 0.85);
      this.group.add(mesh);
      this.embers.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 2.3 + Math.random() * 3.0, (Math.random() - 0.5) * 0.9),
        life: 0,
        maxLife: 0.65 + Math.random() * 0.6,
      });
    }
  }

  private launchPinewoodBillet(): void {
    const logMat = createTactileMaterial({ color: '#9C7148', roughness: 0.82 });
    const mesh = new THREE.Mesh(this.logGeo, logMat);
    const start = new THREE.Vector3((Math.random() - 0.5) * 2.2, 0.5, 3.6);
    const end = new THREE.Vector3((Math.random() - 0.5) * 1.6, 0.42, -0.15);
    mesh.position.copy(start);
    mesh.rotation.set(Math.PI / 2, (Math.random() - 0.5) * 0.8, 0.3);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.flyingLogs.push({ mesh, start, end, progress: 0 });
  }

  public onAction(action: string, sceneManager: SceneManager): void {
    if (action === 'toggle_brush' && this.stage === 'throw') {
      this.sculptBrush = this.sculptBrush === 'palm' ? 'pinch' : 'palm';
      soundEngine.thock(this.sculptBrush === 'pinch' ? 1.18 : 0.92);
      sceneManager.callbacks.onToast(
        this.sculptBrush === 'pinch'
          ? 'PINCH TOOL: Tight surgical brush — ideal for the Shùkǒu lip groove!'
          : 'WIDE PALM: Smooth sweeping curve across the bowl belly.',
        'default',
      );
      this.emitHud(sceneManager);
    } else if (action === 'toggle_guide') {
      this.showGuide = !this.showGuide;
      this.guideContoursGroup.visible = this.stage === 'throw' && this.showGuide;
      soundEngine.thock(1.08);
      this.emitHud(sceneManager);
    } else if (action === 'snap_shukou' && this.stage === 'throw') {
      for (let i = 0; i < RINGS; i++) {
        this.outerR[i] = THREE.MathUtils.lerp(this.outerR[i], SONG_SHUKOU_TEMPLATE[i], 0.82);
      }
      this.bowlHeight = THREE.MathUtils.lerp(this.bowlHeight, 1.88, 0.82);
      this.wobbleAmt = 0;
      this.evaluateForm();
      this.rebuildBowlGeometry();
      soundEngine.clayShape(0.6);
      this.emitHud(sceneManager);
    } else if (action === 'to_trim') {
      this.enterStage('trim', sceneManager);
    } else if (action === 'to_glaze') {
      this.footTrimmed = Math.max(this.footTrimmed, 0.45);
      this.enterStage('glaze', sceneManager);
    } else if (action === 'to_fire') {
      if (this.glazeCoverage < 0.25) {
        this.glazeCoverage = 0.74;
        this.glazeThickness = 1.55;
      }
      this.enterStage('fire', sceneManager);
    } else if (action === 'cycle_mineral' && this.stage === 'glaze') {
      const order: MineralFormula[] = ['prismatic', 'cobalt', 'rosegold', 'iron'];
      const next = order[(order.indexOf(this.mineralFormula) + 1) % order.length];
      this.selectMineralFormula(next, sceneManager);
    } else if (action === 'toggle_dip' && this.stage === 'glaze') {
      this.autoDipTarget = this.dipDepth < 0.45 ? 0.72 : 0.0;
      soundEngine.thock(this.autoDipTarget > 0 ? 0.92 : 1.15);
      this.emitHud(sceneManager);
    } else if (action === 'switch_kiln' && this.stage === 'fire') {
      this.kilnType = this.kilnType === 'electric' ? 'dragon' : 'electric';
      this.kilnGroup.visible = this.kilnType === 'dragon';
      this.electricKilnGroup.visible = this.kilnType === 'electric';
      this.pidHoldLock = false;
      soundEngine.kilnDamper(this.kilnType === 'electric');
      sceneManager.callbacks.onToast(
        this.kilnType === 'electric'
          ? 'SWITCHED TO PRECISION E-KILN (电窑) — PID HOLD + WILD CHROMATIC GLAZES!'
          : 'SWITCHED TO SONG DRAGON KILN (龙窑) — WOOD-FIRED PINE + WITNESS CONES!',
        'accent',
      );
      this.emitHud(sceneManager);
    } else if (action === 'toggle_pid_hold' && this.stage === 'fire' && this.kilnType === 'electric') {
      this.pidHoldLock = !this.pidHoldLock;
      soundEngine.thock(this.pidHoldLock ? 1.22 : 0.9);
      this.drawPidDisplay();
      sceneManager.callbacks.onToast(
        this.pidHoldLock ? `PID SOAK LOCKED AT ${Math.round(this.kilnTemp)}°C` : 'PID HOLD RELEASED — MANUAL RAMP',
        this.pidHoldLock ? 'accent' : 'default',
      );
      this.emitHud(sceneManager);
    } else if (action === 'stoke' && this.stage === 'fire') {
      this.pulseStoke(sceneManager);
    } else if (action === 'toggle_damper' && this.stage === 'fire') {
      this.reductionMode = !this.reductionMode;
      soundEngine.kilnDamper(this.reductionMode);
      this.drawPidDisplay();
      sceneManager.callbacks.onToast(
        this.reductionMode
          ? this.kilnType === 'electric'
            ? 'CARBON REDUCTION CAPSULE DROPPED — BLOOMING PRISM / QILIN / AURORA CRYSTALS!'
            : 'IRON DAMPER CLOSED: REDUCTION ATMOSPHERE (BLOOMS OIL SPOT & YÀOBIÀN!)'
          : 'OXIDATION ATMOSPHERE RESTORED',
        this.reductionMode ? 'accent' : 'default',
      );
      this.emitHud(sceneManager);
    } else if (action === 'pour_tea' && this.stage === 'reveal') {
      this.teaPouring = true;
      this.teaMesh.visible = true;
      this.teaStreamMesh.visible = true;
      soundEngine.teaPour();
      sceneManager.callbacks.onToast('Whisked emerald Song tea poured into the crystalline basin.', 'accent');
      this.emitHud(sceneManager);
    } else if (action === 'new_bowl') {
      soundEngine.thock(1.05);
      this.resetCraft(sceneManager);
    }
  }

  private selectMineralFormula(formula: MineralFormula, sceneManager: SceneManager): void {
    this.mineralFormula = formula;
    const meta = MINERAL_META[formula];
    this.glazeLiquidMat.color.set(meta.slurryColor);
    this.glazeLiquidMat.iridescence = formula === 'prismatic' ? 0.65 : formula === 'cobalt' ? 0.4 : 0.25;
    this.glazeLiquidMat.needsUpdate = true;

    for (const j of this.mineralJarMeshes) {
      const m = j.ring.material as THREE.MeshBasicMaterial;
      m.opacity = j.formula === formula ? 0.95 : 0.14;
    }

    soundEngine.clack(0.6, 'ceramic');
    sceneManager.spawnBurst(new THREE.Vector3(0, 2.08, 0), meta.powderColor, 16, 3.8);
    this.glazeRipplePhase = 0.01;
    sceneManager.callbacks.onToast(`${meta.name} (${meta.tag}) — ${meta.desc}`, 'accent');
    this.emitHud(sceneManager);
  }

  private pulseStoke(sceneManager: SceneManager): void {
    const heatPhase = this.firingTime < this.firingDuration - 2.6;
    if (!heatPhase) return;
    this.pidHoldLock = false;
    const boost = this.kilnTemp < 1265 ? 64 : this.kilnTemp < 1318 ? 34 : 18;
    this.kilnTemp = Math.min(1385, this.kilnTemp + boost);
    this.peakTemp = Math.max(this.peakTemp, this.kilnTemp);
    if (this.kilnType === 'dragon') {
      soundEngine.kilnStoke((this.kilnTemp - 720) / 650);
      sceneManager.addShake(0.036);
      this.launchPinewoodBillet();
      this.spawnKilnEmbers(12, this.reductionMode ? '#FF9A38' : '#FFE07A');
    } else {
      soundEngine.tick(0.95 + ((this.kilnTemp - 900) / 500) * 0.4);
      this.drawPidDisplay();
      this.spawnKilnEmbers(6, this.reductionMode ? '#60A5FA' : '#FFD472');
    }
    this.emitHud(sceneManager);
  }

  public onPointerDown(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    this.isDragging = true;
    this.prevPointer.copy(ndc);
    this.downPointer.copy(ndc);

    if (this.stage === 'throw') {
      if (this.sampleSculptPoint(ndc, sceneManager)) {
        this.handRig.visible = true;
        this.applyDirectClaySculpt(sceneManager, 0);
        this.rebuildBowlGeometry(true);
        soundEngine.clayShape(0.45);
      }
      sceneManager.setCursor('ew-resize');
    } else if (this.stage === 'trim') {
      // Allow single-tap trimming on touch/iPad in addition to dragging!
      this.footTrimmed = Math.min(1, this.footTrimmed + 0.22);
      const footY = 0.88 + this.bowlHeight + 0.04;
      const footR = this.outerR[0] * (1 - this.footTrimmed * 0.1);
      this.trimToolGroup.position.set(footR + 0.06, footY, Math.sin(this.wheelAngle) * 0.05);
      this.rebuildBowlGeometry(true);
      this.spawnShaving(new THREE.Vector3(footR, footY, 0), '#7D6A5B', 3.4);
      soundEngine.clayTrim();
      if (this.footTrimmed >= 0.98) {
        soundEngine.stageClear();
        sceneManager.callbacks.onToast('Foot ring (圈足) crisp and beveled! Ready for glaze vat.', 'accent');
      }
      this.emitHud(sceneManager);
      sceneManager.setCursor('grabbing');
    } else if (this.stage === 'glaze') {
      this.autoDipTarget = null;
      // Check if clicking one of the 4 physical 3D Mineral Oxide Jars on the left shelf!
      sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);
      const jarHits = sceneManager.raycaster.intersectObjects(
        this.mineralJarMeshes.map((j) => j.group),
        true,
      );
      if (jarHits.length > 0) {
        const f = jarHits[0].object.userData.mineralFormula as MineralFormula | undefined;
        if (f) {
          this.isDragging = false;
          this.selectMineralFormula(f, sceneManager);
          return;
        }
      }
      sceneManager.setCursor('ns-resize');
    } else if (this.stage === 'fire') {
      this.isStoking = true;
      this.pulseStoke(sceneManager);
    } else if (this.stage === 'reveal') {
      sceneManager.setCursor('grabbing');
    }
  }

  public onPointerMove(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    const dx = ndc.x - this.prevPointer.x;
    const dy = ndc.y - this.prevPointer.y;
    this.prevPointer.copy(ndc);

    if (this.stage === 'throw') {
      const over = this.sampleSculptPoint(ndc, sceneManager);
      if (over || this.isDragging) {
        const normY = THREE.MathUtils.clamp(this.hoverSculptY / Math.max(0.5, this.bowlHeight), 0, 1);
        const rIdx = Math.min(RINGS - 1, Math.max(1, Math.round(normY * (RINGS - 1))));
        const yWorld = 0.65 + (rIdx / (RINGS - 1)) * this.bowlHeight;
        const rWall = this.outerR[rIdx];

        // Live glowing contact ring + wooden shaping ribs hovering right on the clay height!
        this.contactBandRing.visible = true;
        this.contactBandRing.position.set(0, yWorld, 0);
        this.contactBandRing.scale.setScalar(rWall + 0.02);

        this.handRig.visible = true;
        const gap = this.isDragging ? 0.09 : 0.24;
        const ribScale = this.sculptBrush === 'palm' ? 1.0 : 0.55;
        this.leftRib.position.set(-(rWall + gap), yWorld, 0);
        this.rightRib.position.set(rWall + gap, yWorld, 0);
        this.leftRib.scale.set(1, ribScale, ribScale);
        this.rightRib.scale.set(1, ribScale, ribScale);

        if (this.isDragging) {
          this.applyDirectClaySculpt(sceneManager, dy);
        }
        sceneManager.setCursor('ew-resize');
      } else {
        this.contactBandRing.visible = false;
        this.handRig.visible = false;
        sceneManager.setCursor('default');
      }
      return;
    }

    if (!this.isDragging) {
      if (this.stage === 'glaze') sceneManager.setCursor('ns-resize');
      else if (this.stage === 'fire') sceneManager.setCursor('pointer');
      else sceneManager.setCursor('grab');
      return;
    }

    if (this.stage === 'trim') {
      const motion = Math.hypot(dx, dy);
      if (motion > 0.003) {
        this.footTrimmed = Math.min(1, this.footTrimmed + motion * 2.25);
        const footY = 0.88 + this.bowlHeight + 0.04;
        const footR = this.outerR[0] * (1 - this.footTrimmed * 0.1);
        this.trimToolGroup.position.set(footR + 0.06, footY, Math.sin(this.wheelAngle) * 0.05);
        this.rebuildBowlGeometry();

        if (this.clayFoleyTimer <= 0) {
          soundEngine.clayTrim();
          this.clayFoleyTimer = 0.095;
          this.spawnShaving(new THREE.Vector3(footR, footY, 0), '#7D6A5B', 3.4);
          sceneManager.addShake(0.016);
        }

        if (this.footTrimmed >= 0.98) {
          soundEngine.stageClear();
          sceneManager.callbacks.onToast('Foot ring (圈足) crisp and beveled! Ready for glaze vat.', 'accent');
          this.emitHud(sceneManager);
        }
      }
    } else if (this.stage === 'glaze') {
      this.dipDepth = THREE.MathUtils.clamp(this.dipDepth - dy * 1.18, 0, 1);
      this.updateGlazeDipTransform();
    } else if (this.stage === 'reveal') {
      this.inspectVelY = dx * 22;
      this.inspectVelX = -dy * 14;
      this.inspectRotY += dx * 4.5;
      this.inspectTiltX = THREE.MathUtils.clamp(this.inspectTiltX - dy * 2.4, -0.55, 1.15);
    }
  }

  public onPointerUp(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    const moved = ndc.distanceTo(this.downPointer);
    const wasDragging = this.isDragging;
    this.isDragging = false;
    this.isStoking = false;
    if (wasDragging && (this.stage === 'throw' || this.stage === 'trim')) {
      this.rebuildBowlGeometry(true);
    }

    if (this.stage === 'reveal' && moved < 0.02) {
      const q =
        this.revealOutcome === 'underfired' || this.revealOutcome === 'overfired'
          ? 'flawed'
          : this.revealOutcome === 'oilspot' || this.revealOutcome === 'haresfur' || this.revealOutcome === 'black'
            ? this.revealOutcome
            : 'yohen';
      soundEngine.ceramicChime(q);
      sceneManager.spawnShockRing(new THREE.Vector3(0, 0.45, 0), '#FF4200', 2.0);
    }

    if (this.stage === 'glaze') {
      this.emitHud(sceneManager);
    }
  }

  public onKeyDown(e: KeyboardEvent, sceneManager: SceneManager): void {
    if (this.stage === 'fire') {
      if (e.code === 'Space') {
        e.preventDefault();
        this.pulseStoke(sceneManager);
      } else if (e.key.toLowerCase() === 'r' || e.key.toLowerCase() === 'd') {
        this.onAction('toggle_damper', sceneManager);
      } else if (e.key.toLowerCase() === 'h' && this.kilnType === 'electric') {
        this.onAction('toggle_pid_hold', sceneManager);
      }
    } else if (this.stage === 'reveal' && e.key.toLowerCase() === 't') {
      this.onAction('pour_tea', sceneManager);
    } else if (this.stage === 'throw' && e.key.toLowerCase() === 'b') {
      this.onAction('toggle_brush', sceneManager);
    }
  }

  public update(dt: number, elapsed: number, sceneManager: SceneManager): void {
    this.clayFoleyTimer = Math.max(0, this.clayFoleyTimer - dt);
    this.courtyard?.update(dt, elapsed);

    // 1. Potter's wheel spin + continuous hold-sculpting if holding steady on clay!
    if (this.stage === 'throw' || this.stage === 'trim') {
      const targetSpd = this.isDragging ? 4.5 : 6.4;
      this.wheelSpeed = THREE.MathUtils.lerp(this.wheelSpeed, targetSpd, 1 - Math.exp(-5 * dt));
      this.wheelAngle += this.wheelSpeed * dt;
      this.wheelHead.rotation.y = this.wheelAngle;
      this.trimChuck.rotation.y = this.wheelAngle;
      this.vesselPivot.rotation.y = this.wheelAngle;

      if (this.stage === 'throw') {
        const camYaw = Math.atan2(sceneManager.camera.position.x, sceneManager.camera.position.z);
        this.guideContoursGroup.rotation.y = camYaw;
        this.handRig.rotation.y = camYaw;
        this.bowlRebuildAccum += dt;
        const rebuildInterval = IS_MOBILE_OR_TOUCH ? 0.05 : 0.036;
        if (this.isDragging && this.pointerOverClay && this.bowlRebuildAccum >= rebuildInterval) {
          this.bowlRebuildAccum = 0;
          this.applyDirectClaySculpt(sceneManager, 0);
        } else if (!this.isDragging && this.wobbleAmt > 0.004 && this.bowlRebuildAccum >= 0.065) {
          this.bowlRebuildAccum = 0;
          this.rebuildBowlGeometry();
        }
      }
    }

    // 2. Stage 3 Glaze Immersion — exact physical waterline sync!
    if (this.stage === 'glaze') {
      const liquidY = 2.02;
      const rimWorldY = this.vesselPivot.position.y - this.bowlHeight;
      const exactSubmerged = THREE.MathUtils.clamp((liquidY - rimWorldY) / Math.max(0.2, this.bowlHeight), 0, 1);
      const inGlaze = exactSubmerged > 0.005;

      if (inGlaze !== this.inGlazePrev) {
        this.inGlazePrev = inGlaze;
        soundEngine.glazeDip(inGlaze);
        this.glazeRipplePhase = 0.01;
        this.applyBisqueGlazePreviewMaterial();
      }

      if (inGlaze) {
        const grew = exactSubmerged > this.glazeCoverage + 0.004;
        if (exactSubmerged > this.glazeCoverage) {
          this.glazeCoverage = exactSubmerged;
        }
        this.glazeThickness = Math.min(2.6, this.glazeThickness + dt * 0.96);
        if (grew) {
          this.applyBisqueGlazePreviewMaterial();
        }
        this.glazeRipplePhase = (this.glazeRipplePhase + dt * 1.45) % 1;
      }
      if (this.autoDipTarget !== null && !this.isDragging) {
        this.dipDepth = THREE.MathUtils.lerp(this.dipDepth, this.autoDipTarget, 1 - Math.exp(-5.0 * dt));
        this.updateGlazeDipTransform();
        if (Math.abs(this.dipDepth - this.autoDipTarget) < 0.01 && this.autoDipTarget === 0) {
          this.autoDipTarget = null;
        }
      } else if (!inGlaze && !this.isDragging && this.dipDepth > 0.005) {
        this.dipDepth = THREE.MathUtils.lerp(this.dipDepth, 0, 1 - Math.exp(-5.5 * dt));
        this.updateGlazeDipTransform();
      }

      const rMat = this.glazeRipple.material as THREE.MeshBasicMaterial;
      if (this.glazeRipplePhase > 0) {
        if (!inGlaze) this.glazeRipplePhase = Math.min(1, this.glazeRipplePhase + dt * 1.5);
        this.glazeRipple.scale.setScalar(0.8 + this.glazeRipplePhase * 2.2);
        rMat.opacity = (1 - this.glazeRipplePhase) * 0.58;
        if (!inGlaze && this.glazeRipplePhase >= 1) this.glazeRipplePhase = 0;
      } else {
        rMat.opacity = 0;
      }
    }

    // 3. Stage 4 Song Dragon Kiln Physics, Flames, Damper, Analog Pyrometer & Melting Witness Cones!
    if (this.stage === 'fire') {
      this.firingTime += dt;
      const isCooling = this.firingTime >= this.firingDuration - 2.8;

      this.stokeCooldown = Math.max(0, this.stokeCooldown - dt);
      if (this.isStoking && !isCooling && this.stokeCooldown <= 0) {
        this.stokeCooldown = 0.24;
        this.pulseStoke(sceneManager);
      }

      if (isCooling) {
        this.kilnTemp = THREE.MathUtils.lerp(this.kilnTemp, 640, dt * 1.0);
      } else if (this.kilnType === 'electric' && this.pidHoldLock) {
        // Digital PID soak holds rock-steady right at target temp!
        this.kilnTemp += Math.sin(elapsed * 5) * 0.12;
      } else {
        const coolRate = this.kilnType === 'electric' ? 11 : this.reductionMode ? 14 : 22;
        this.kilnTemp = Math.max(880, this.kilnTemp - coolRate * dt);
      }

      this.peakTemp = Math.max(this.peakTemp, this.kilnTemp);

      if (this.kilnTemp >= 1285 && this.kilnTemp <= 1342) {
        this.peakWindowSec += dt;
        if (this.reductionMode) this.reductionAtPeakSec += dt;
      }

      const heatT = THREE.MathUtils.clamp((this.kilnTemp - 720) / 620, 0, 1);
      const flicker = this.kilnType === 'electric' ? 0.98 + Math.sin(elapsed * 8) * 0.02 : 0.92 + Math.sin(elapsed * 24) * 0.05 + Math.cos(elapsed * 37) * 0.03;
      const glowColor = new THREE.Color('#7A1500')
        .lerp(new THREE.Color('#FF5A00'), Math.min(1, heatT * 1.3))
        .lerp(
          new THREE.Color(
            this.kilnType === 'electric' && this.reductionMode
              ? '#9E96FF'
              : this.reductionMode
                ? '#FFB44C'
                : '#FFE4A2',
          ),
          Math.max(0, (heatT - 0.52) * 2.1),
        );

      this.bowlMat.emissive.copy(glowColor);
      this.bowlMat.emissiveIntensity = Math.max(0, (heatT - 0.15) * 1.15) * flicker;

      if (this.kilnType === 'electric') {
        this.kilnGlowLight.intensity = 0;
        this.fireboxLight.intensity = 0;
        this.eKilnLight.color.copy(glowColor);
        this.eKilnLight.intensity = (1.6 + heatT * 7.2) * flicker;
        this.eKilnCoilMat.emissive.copy(glowColor);
        this.eKilnCoilMat.emissiveIntensity = (0.45 + heatT * 1.75) * flicker;
        this.eKilnWallMat.emissive.copy(glowColor);
        this.eKilnWallMat.emissiveIntensity = (0.08 + heatT * 0.62) * flicker;
        if (Math.random() < 0.25) this.drawPidDisplay();
      } else {
        this.eKilnLight.intensity = 0;
        const targetDamperX = this.reductionMode ? 0.05 : 0.95;
        this.damperPlate.position.x = THREE.MathUtils.lerp(this.damperPlate.position.x, targetDamperX, 1 - Math.exp(-10 * dt));
        const targetLeverZ = this.reductionMode ? 0.55 : -0.45;
        this.damperLever.rotation.z = THREE.MathUtils.lerp(this.damperLever.rotation.z, targetLeverZ, 1 - Math.exp(-10 * dt));

        const needleT = THREE.MathUtils.clamp((this.kilnTemp - 700) / 680, 0, 1);
        this.pyrometerNeedle.rotation.z = THREE.MathUtils.lerp(2.25, -2.25, needleT);

        for (const wc of this.witnessCones) {
          if (this.kilnTemp >= wc.meltTemp) {
            wc.bend = Math.min(1, wc.bend + dt * 0.65);
          }
          wc.group.rotation.z = -wc.bend * 1.15;
        }

        this.kilnGlowLight.color.copy(glowColor);
        this.kilnGlowLight.intensity = (1.4 + heatT * 7.0) * flicker;
        this.fireboxLight.color.copy(glowColor);
        this.fireboxLight.intensity = (1.5 + heatT * 5.0) * flicker;

        this.kilnInteriorMat.emissive.copy(glowColor);
        this.kilnInteriorMat.emissiveIntensity = (0.14 + heatT * 0.95) * flicker;
        this.firebedMat.emissive.copy(glowColor);
        this.firebedMat.emissiveIntensity = (0.38 + heatT * 1.25) * flicker;

        const flameCol = this.reductionMode ? '#FF8E3C' : '#FFD36B';
        for (const f of this.flameMeshes) {
          const stretch = isCooling ? 0.15 : f.baseScale * (0.55 + heatT * 0.95) * (0.85 + Math.sin(elapsed * 18 + f.phase) * 0.22);
          f.mesh.scale.set(0.8 + heatT * 0.4, Math.max(0.05, stretch), 0.8 + heatT * 0.4);
          const fMat = f.mesh.material as THREE.MeshBasicMaterial;
          fMat.color.set(flameCol);
          fMat.opacity = isCooling ? 0.1 : 0.45 + heatT * 0.4;
        }
      }

      // Animate flying pinewood logs tossed into the firebox
      for (let i = this.flyingLogs.length - 1; i >= 0; i--) {
        const fl = this.flyingLogs[i];
        fl.progress += dt * 3.8;
        if (fl.progress >= 1) {
          this.group.remove(fl.mesh);
          (fl.mesh.material as THREE.Material).dispose();
          this.flyingLogs.splice(i, 1);
          continue;
        }
        fl.mesh.position.lerpVectors(fl.start, fl.end, fl.progress);
        fl.mesh.position.y += Math.sin(fl.progress * Math.PI) * 0.55;
        fl.mesh.rotation.x += dt * 6;
      }

      if (!isCooling && Math.random() < 0.28 + heatT * 0.42) {
        this.spawnKilnEmbers(1, glowColor.getStyle());
      }

      if (this.firingTime >= this.firingDuration) {
        this.enterStage('reveal', sceneManager);
      }
    }

    // 4. Stage 5 Reveal Spin & Matcha Stream Pour
    if (this.stage === 'reveal') {
      if (!this.isDragging) {
        this.inspectRotY += (0.28 + this.inspectVelY) * dt;
        this.inspectVelY *= Math.exp(-3.5 * dt);
        this.inspectVelX *= Math.exp(-4.5 * dt);
        this.inspectTiltX = THREE.MathUtils.clamp(this.inspectTiltX + this.inspectVelX * dt, -0.45, 1.05);
      }
      this.vesselPivot.rotation.set(this.inspectTiltX, this.inspectRotY, 0);

      if (this.teaPouring && this.teaFill < 1) {
        this.teaFill = Math.min(1, this.teaFill + dt * 0.78);
        const teaY = THREE.MathUtils.lerp(this.bowlHeight * 0.3, this.bowlHeight * 0.78, this.teaFill);
        const ringIdx = Math.min(RINGS - 2, Math.max(2, Math.round((teaY / this.bowlHeight) * (RINGS - 1))));
        const innerR = Math.max(0.2, this.outerR[ringIdx] - 0.18);
        this.teaMesh.position.set(0, teaY, 0);
        this.teaMesh.scale.setScalar(innerR);
        this.teaStreamMesh.visible = this.teaFill < 0.96;
        this.teaStreamMesh.scale.x = 0.85 + Math.sin(elapsed * 30) * 0.12;
        this.teaStreamMesh.scale.z = 0.85 + Math.cos(elapsed * 28) * 0.12;
      } else {
        this.teaStreamMesh.visible = false;
      }
      if (this.teaMesh.visible) {
        this.teaMesh.position.y += Math.sin(elapsed * 3.2) * 0.0012;
        // Delicate procedural curling hot tea steam wisps rising from the emerald matcha!
        this.steamSpawnTimer -= dt;
        if (this.teaFill > 0.35 && this.steamSpawnTimer <= 0 && this.steamWisps.length < 18) {
          this.steamSpawnTimer = 0.22;
          const sm = new THREE.MeshBasicMaterial({
            map: this.steamTex,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          });
          const puff = new THREE.Mesh(this.steamGeo, sm);
          puff.position.set((Math.random() - 0.5) * 0.7, 0.45 + this.bowlHeight * 0.85, (Math.random() - 0.5) * 0.5);
          puff.scale.setScalar(0.45 + Math.random() * 0.4);
          this.group.add(puff);
          this.steamWisps.push({
            mesh: puff,
            velY: 0.42 + Math.random() * 0.35,
            phase: Math.random() * Math.PI * 2,
            life: 0,
            maxLife: 2.2 + Math.random() * 1.1,
          });
        }
      }
    }

    // Animate rising tea steam wisps facing the camera smoothly
    for (let i = this.steamWisps.length - 1; i >= 0; i--) {
      const w = this.steamWisps[i];
      w.life += dt;
      if (w.life >= w.maxLife || this.stage !== 'reveal') {
        this.group.remove(w.mesh);
        (w.mesh.material as THREE.Material).dispose();
        this.steamWisps.splice(i, 1);
        continue;
      }
      const t = w.life / w.maxLife;
      w.mesh.position.y += w.velY * dt;
      w.mesh.position.x += Math.sin(elapsed * 1.4 + w.phase) * 0.14 * dt;
      w.mesh.scale.setScalar(0.45 + t * 1.35);
      w.mesh.lookAt(sceneManager.camera.position);
      const alpha = Math.sin(t * Math.PI) * 0.38;
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = alpha;
    }

    // 5. Shavings & Embers
    for (let i = this.shavings.length - 1; i >= 0; i--) {
      const s = this.shavings[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.group.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.shavings.splice(i, 1);
        continue;
      }
      s.vel.y -= 13 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      if (s.mesh.position.y < 0.36) {
        s.mesh.position.y = 0.36;
        s.vel.multiplyScalar(0.35);
      }
      s.mesh.scale.setScalar(Math.max(0.01, 1 - s.life / s.maxLife));
    }

    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.life += dt;
      if (e.life >= e.maxLife) {
        this.group.remove(e.mesh);
        (e.mesh.material as THREE.Material).dispose();
        this.embers.splice(i, 1);
        continue;
      }
      e.mesh.position.addScaledVector(e.vel, dt);
      e.mesh.position.x += Math.sin(elapsed * 14 + i) * 0.015;
      e.mesh.scale.setScalar(Math.max(0.01, 1 - e.life / e.maxLife));
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.08) {
      this.hudTimer = 0;
      this.emitHud(sceneManager);
    }
  }

  private getOutcomeAppraisal(): { grade: string; title: string; verdict: string } {
    switch (this.revealOutcome) {
      case 'yohen':
        return {
          grade: 'S+',
          title: 'YÀOBIÀN 曜变 · COSMIC STARFIELD',
          verdict:
            'Museum-grade electric sapphire, violet, and gold thin-film crystal nebulae. Unreasonably rare.',
        };
      case 'rainbow_oilspot':
        return {
          grade: 'S+',
          title: 'QĪCǍI YÓUDĪ 七彩油滴 · MORPHO RAINBOW',
          verdict:
            'Signature Jianyang E-Kiln prismatic diffraction! Cyan, magenta, emerald, and gold shift across every oil drop as you tilt.',
        };
      case 'blue_qilin':
        return {
          grade: 'S+',
          title: 'LÁN QÍLÍN 蓝麒麟 · ELECTRIC BLUE QILIN',
          verdict:
            'Cobalt-iron crystal scales blazing in sapphire and glacial cyan across midnight obsidian. Pure collector heat.',
        };
      case 'gold_oilspot':
        return {
          grade: 'S',
          title: 'CǍIJĪN 彩金油滴 · MOLTEN 24K GOLD',
          verdict:
            'Blinding metallic liquid-gold crystal droplets ringed in fiery copper and orchid sheen.',
        };
      case 'rose_aurora':
        return {
          grade: 'S+',
          title: 'XIÁGUĀNG 霞光玫瑰金 · ROSE AURORA',
          verdict:
            'Velvet midnight obsidian blooming with iridescent rose-gold, violet, and warm sunset crystal halos.',
        };
      case 'starry_sky':
        return {
          grade: 'S',
          title: 'MǍNTIĀNXĪNG 满天星 · STARRY COSMOS',
          verdict:
            'Thousands of razor-sharp icy cyan, silver, and stardust-violet crystal pinpoints suspended in mirror black glass.',
        };
      case 'oilspot':
        return {
          grade: 'S',
          title: 'YÓUDĪ 油滴 · SILVER OIL SPOT',
          verdict:
            'Lush iron reduction crystallized into gleaming metallic oil drops above crisp glaze tears. Sovereign tea-room grade.',
        };
      case 'haresfur':
        return {
          grade: 'A+',
          title: 'TÙHÁO 兔毫 · HARE’S FUR',
          verdict:
            'Silky vertical iron hairlines streaming cleanly from the toasted lip toward the bare tietai foot. Classic Jianyang craft.',
        };
      case 'black':
        return {
          grade: 'A',
          title: 'WŪJĪN 乌金 · MIRROR BLACK',
          verdict:
            'Deep obsidian lacquer sheen. Next time, soak in the 1285–1342°C gold zone with E-Kiln PID Hold to bloom vibrant crystals.',
        };
      case 'overfired':
        return {
          grade: 'C',
          title: 'ZHĀNDǏ 粘底 · OVERFIRED / GLAZE RUN',
          verdict:
            'Glaze ran too low or boiled past 1365°C. Leave ~20% raw iron foot and engage PID Hold inside the gold zone.',
        };
      default:
        return {
          grade: 'C',
          title: 'SHĒNGSHĀO 生烧 · UNDERFIRED',
          verdict:
            'Peak stayed below 1230°C, leaving dry unmelted glaze. Ramp higher into the 1285–1342°C gold crystal bracket!',
        };
    }
  }

  private emitHud(sceneManager: SceneManager): void {
    if (this.stage === 'throw') {
      const sym = Math.round(THREE.MathUtils.clamp(100 - this.wobbleAmt * 700, 35, 100));
      sceneManager.callbacks.onHudUpdate({
        mode: 'jianzhan',
        badge: '05 / JIANZHAN — 1/5 THROWING (拉坯)',
        hint: 'CLICK & DRAG DIRECTLY TO WHERE YOU WANT THE WALL · PULL OUT TO THE ORANGE SONG LINES · DRAG RIM UP TO RAISE HEIGHT',
        metrics: [
          { label: 'SILHOUETTE', value: this.vesselShapeName },
          { label: 'SYMMETRY', value: `${sym}%`, accent: sym >= 92 },
          { label: 'SONG MATCH', value: `${this.formScore}%`, accent: this.formScore >= 85 },
        ],
        actions: [
          { id: 'toggle_brush', label: this.sculptBrush === 'palm' ? 'BRUSH: WIDE PALM (B)' : 'BRUSH: PINCH (B)' },
          { id: 'toggle_guide', label: this.showGuide ? 'GUIDE: ON' : 'GUIDE: OFF' },
          { id: 'snap_shukou', label: 'CENTER CLAY' },
          { id: 'to_trim', label: 'NEXT: TRIM FOOT →', primary: true },
        ],
        overlay: null,
      });
    } else if (this.stage === 'trim') {
      const pct = Math.round(this.footTrimmed * 100);
      sceneManager.callbacks.onHudUpdate({
        mode: 'jianzhan',
        badge: '05 / JIANZHAN — 2/5 TRIMMING FOOT (修坯)',
        hint: 'DRAG THE STEEL LOOP ACROSS THE UPTURNED BASE TO CARVE THE EXPOSED IRON FOOT RING (圈足)',
        meter: {
          label: 'FOOT RING',
          value: this.footTrimmed,
          readout: pct >= 90 ? 'CRISP 圈足' : `${pct}% CARVED`,
          tone: pct >= 85 ? 'hot' : 'normal',
          targetRange: [0.85, 1.0],
        },
        metrics: [{ label: 'CLAY STATE', value: 'LEATHER-HARD 铁胎' }],
        actions: [{ id: 'to_glaze', label: 'NEXT: DIP GLAZE →', primary: pct >= 60 }],
        overlay: null,
      });
    } else if (this.stage === 'glaze') {
      const covPct = Math.round(this.glazeCoverage * 100);
      const risk = covPct > 93;
      const sweet = covPct >= 55 && covPct <= 90 && this.glazeThickness >= 1.0;
      const meta = MINERAL_META[this.mineralFormula];
      sceneManager.callbacks.onHudUpdate({
        mode: 'jianzhan',
        badge: `05 / JIANZHAN — 3/5 MINERAL GLAZE (${meta.tag})`,
        hint: 'CLICK A COLORED MINERAL JAR ON THE LEFT FOR WILD E-KILN COLORS · DRAG DOWN TO DIP TO THE GOLD RING (~75%)',
        meter: {
          label: 'COAT',
          value: Math.min(1, this.glazeThickness / 2.2),
          readout: risk ? 'TOO DEEP!' : sweet ? `${this.glazeThickness.toFixed(1)}MM ★ READY` : `${this.glazeThickness.toFixed(1)}MM`,
          tone: risk ? 'iron' : sweet ? 'hot' : 'normal',
          targetRange: [0.46, 0.92],
        },
        metrics: [
          { label: 'OXIDE', value: meta.name, accent: this.mineralFormula !== 'iron' },
          { label: 'COVERAGE', value: `${covPct}%`, accent: risk || sweet },
        ],
        actions: [
          { id: 'cycle_mineral', label: `OXIDE: ${meta.name}` },
          { id: 'toggle_dip', label: this.dipDepth > 0.4 ? 'LIFT BOWL ↑' : 'DIP BOWL ↓' },
          { id: 'to_fire', label: 'LOAD KILN →', primary: this.glazeCoverage >= 0.4 },
        ],
        overlay: null,
      });
    } else if (this.stage === 'fire') {
      const timeLeft = Math.max(0, this.firingDuration - this.firingTime);
      const isCooling = timeLeft <= 2.6;
      const inWindow = this.kilnTemp >= 1285 && this.kilnTemp <= 1342;
      const tooHot = this.kilnTemp > 1352;
      const tempNorm = THREE.MathUtils.clamp((this.kilnTemp - 700) / 680, 0, 1);
      const isElec = this.kilnType === 'electric';
      const readout = isCooling
        ? `${Math.round(this.kilnTemp)}°C COOLING`
        : tooHot
          ? `${Math.round(this.kilnTemp)}°C ⚠ TOO HOT`
          : inWindow
            ? `${Math.round(this.kilnTemp)}°C ★ CRYSTAL ZONE`
            : `${Math.round(this.kilnTemp)}°C → TARGET 1315°C`;

      sceneManager.callbacks.onHudUpdate({
        mode: 'jianzhan',
        badge: `05 / JIANZHAN — 4/5 ${isElec ? 'E-KILN (电窑)' : 'DRAGON KILN (龙窑)'} · ${timeLeft.toFixed(1)}S`,
        hint: isElec
          ? 'HOLD CANVAS OR SPACE TO RAMP TO 1315°C · PRESS [H] TO LOCK PID HOLD · PRESS [R] FOR REDUCTION CHROMATIC BLOOM!'
          : 'HOLD CANVAS OR SPACE TO STOKE INTO GOLD ZONE (1285–1342°C) · CLOSE DAMPER [R] AT PEAK FOR CRYSTALS',
        meter: {
          label: 'KILN °C',
          value: tempNorm,
          readout,
          tone: tooHot ? 'iron' : inWindow ? 'hot' : 'normal',
          targetRange: [(1285 - 700) / 680, (1342 - 700) / 680],
        },
        metrics: [
          { label: 'OXIDE', value: MINERAL_META[this.mineralFormula].name },
          {
            label: 'ATMOSPHERE',
            value: this.reductionMode ? 'REDUCTION' : 'OXIDATION',
            accent: this.reductionMode,
          },
          { label: 'SOAK', value: `${this.peakWindowSec.toFixed(1)}S`, accent: this.peakWindowSec >= 1.5 },
        ],
        actions: [
          { id: 'switch_kiln', label: isElec ? 'KILN: E-KILN 电窑' : 'KILN: DRAGON 龙窑' },
          { id: 'stoke', label: isElec ? 'RAMP POWER [SPACE]' : 'STOKE PINE [SPACE]', primary: !inWindow && !tooHot && !isCooling },
          ...(isElec ? [{ id: 'toggle_pid_hold', label: this.pidHoldLock ? 'PID HOLD: ON (H)' : 'PID HOLD (H)', primary: inWindow && !this.pidHoldLock }] : []),
          { id: 'toggle_damper', label: this.reductionMode ? 'REDUCTION: ON (R)' : 'REDUCTION (R)', primary: inWindow && !this.reductionMode },
        ],
        overlay: null,
      });
    } else {
      const appraisal = this.getOutcomeAppraisal();
      sceneManager.callbacks.onHudUpdate({
        mode: 'jianzhan',
        badge: `05 / JIANZHAN — ${appraisal.grade} · ${appraisal.title}`,
        hint: `DRAG TO TILT & CATCH IRIDESCENT GLAZE · TAP BOWL TO RING STONEWARE · ${appraisal.verdict}`,
        metrics: [
          { label: 'PEAK', value: `${Math.round(this.peakTemp)}°C` },
          { label: 'GLAZE', value: `${this.glazeThickness.toFixed(1)}MM` },
          { label: 'SHAPE', value: this.vesselShapeName, accent: this.revealOutcome === 'yohen' },
        ],
        actions: [
          { id: 'pour_tea', label: this.teaPouring ? 'TEA POURED ✓' : 'POUR SONG TEA [T]', primary: !this.teaPouring },
          { id: 'new_bowl', label: 'THROW NEW BOWL' },
        ],
        overlay: null,
      });
    }
  }

  private disposeGroup(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        if (
          child.geometry !== this.shavingGeo &&
          child.geometry !== this.emberGeo &&
          child.geometry !== this.logGeo &&
          child.geometry !== this.steamGeo
        ) {
          child.geometry.dispose();
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
    this.shavingGeo?.dispose();
    this.emberGeo?.dispose();
    this.logGeo?.dispose();
    this.steamGeo?.dispose();
  }
}
