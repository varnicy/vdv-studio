import * as THREE from 'three';
import type { ModeId, ThemeId } from '../data/studioData';
import { soundEngine } from '../audio/soundEngine';
import { PixelArtDirectRenderer } from './PixelArtPass';
import { PIXEL_CEL_UNIFORM } from './materials';
import { IS_MOBILE_OR_TOUCH } from './perf';

export type AtmosphereMood = 'studio' | 'courtyard' | 'kiln' | 'gallery';
export type ShaderPreset = 'eddie' | 'lofi' | 'cel' | 'clean';

export const SHADER_PRESET_LABELS: Record<ShaderPreset, string> = {
  eddie: 'DIORAMA',
  lofi: 'LO-FI',
  cel: 'CEL/INK',
  clean: 'CLEAN',
};

export interface ModeHudState {
  mode: ModeId;
  badge: string;
  hint: string;
  meter?: {
    label: string;
    value: number; // 0..1
    readout: string;
    tone?: 'normal' | 'hot' | 'iron';
    targetRange?: [number, number];
  };
  metrics?: { label: string; value: string; accent?: boolean }[];
  actions?: { id: string; label: string; primary?: boolean }[];
  overlay?: {
    title: string;
    grade?: string;
    subtitle: string;
    body: string;
    ctaLabel: string;
    ctaAction: string;
  } | null;
}

export interface SceneCallbacks {
  onToast: (message: string, tone?: 'default' | 'accent' | 'smug') => void;
  onOpenProject: (projectId: string) => void;
  onHudUpdate: (hud: ModeHudState) => void;
}

export interface TactileMode {
  readonly id: ModeId;
  enter(scene: SceneManager): void;
  exit(scene: SceneManager): void;
  update(dt: number, elapsed: number, scene: SceneManager): void;
  onPointerDown(e: PointerEvent, ndc: THREE.Vector2, scene: SceneManager): void;
  onPointerMove(e: PointerEvent, ndc: THREE.Vector2, scene: SceneManager): void;
  onPointerUp(e: PointerEvent, ndc: THREE.Vector2, scene: SceneManager): void;
  onKeyDown?(e: KeyboardEvent, scene: SceneManager): void;
  onAction?(action: string, scene: SceneManager): void;
  onThemeChange?(theme: ThemeId, scene: SceneManager): void;
  getCameraPreset(aspect: number): { pos: THREE.Vector3; lookAt: THREE.Vector3 };
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ShockRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface MoodTarget {
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  keyColor: THREE.Color;
  fillColor: THREE.Color;
  rimColor: THREE.Color;
  hemiIntensity: number;
  keyIntensity: number;
  fillIntensity: number;
  rimIntensity: number;
  envIntensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  vignette: number;
  shaftOpacity: number;
  moteColor: THREE.Color;
  moteSpeed: number;
}

export class SceneManager {
  public readonly container: HTMLElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly callbacks: SceneCallbacks;
  public readonly raycaster = new THREE.Raycaster();

  private theme: ThemeId = 'bone';
  private mood: AtmosphereMood = 'studio';
  private shaderPreset: ShaderPreset = 'eddie';
  private modes = new Map<ModeId, TactileMode>();
  private activeMode: TactileMode | null = null;
  private interactionLocked = false;

  // Single-pass direct pixel-art renderer (zero EffectComposer ping-pong overhead!)
  private pixelRenderer: PixelArtDirectRenderer;

  // Lighting refs
  private keyLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private envRT: THREE.WebGLRenderTarget;

  // Procedural stylized atmosphere layers
  private skyDomeMat!: THREE.ShaderMaterial;
  private lightShaftMats: THREE.ShaderMaterial[] = [];
  private dustPoints!: THREE.Points;
  private dustMat!: THREE.ShaderMaterial;
  private dustBasePositions!: Float32Array;
  private dustPhases!: Float32Array;
  private currentMood!: MoodTarget;
  private targetMood!: MoodTarget;

  // Camera spring rig
  private targetCamPos = new THREE.Vector3(0, 7.5, 10.5);
  private targetLookAt = new THREE.Vector3(0, 0.5, 0);
  private currentLookAt = new THREE.Vector3(0, 0.5, 0);
  private pointerParallax = new THREE.Vector2(0, 0);
  private shakeIntensity = 0;
  private timeScale = 1;
  private hitStopTimer = 0;

  // FX pools
  private fxGroup = new THREE.Group();
  private particles: BurstParticle[] = [];
  private rings: ShockRing[] = [];
  private particleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  private ringGeo = new THREE.RingGeometry(0.75, 0.92, 48);

  // Loop
  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private frameIndex = 0;
  private dustUpdateAccum = 0;
  private ndc = new THREE.Vector2();

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#E6E0D6');
    this.scene.fog = new THREE.Fog('#E6E0D6', 18, 46);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    // Telephoto diorama FOV (26° + near 0.5): mimics orthographic pixel-art projection with 5x sharper depth outlines!
    this.camera = new THREE.PerspectiveCamera(26, width / height, 0.5, 160);
    this.camera.position.copy(this.applyDioramaCameraPos(this.targetCamPos, this.targetLookAt));
    this.camera.lookAt(this.targetLookAt);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const dpr = this.getEffectiveDpr();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    // Custom silky overcast-skylight PMREM dome (zero harsh white softbox glare boxes!)
    this.envRT = this.buildSoftStudioEnvironment();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.65;

    // Balanced soft daylight three-point lighting (gentle key-to-fill ratio, velvety shadows)
    this.hemiLight = new THREE.HemisphereLight('#F4EFE6', '#7F786C', 0.86);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#FFEAD2', 1.18);
    this.keyLight.position.set(9.5, 11.5, 6.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 42;
    const shadowBound = 11.5;
    this.keyLight.shadow.camera.left = -shadowBound;
    this.keyLight.shadow.camera.right = shadowBound;
    this.keyLight.shadow.camera.top = shadowBound;
    this.keyLight.shadow.camera.bottom = -shadowBound;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.038;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.fillLight = new THREE.DirectionalLight('#C2D6E6', 0.56);
    this.fillLight.position.set(-10, 6.5, 5.5);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight('#FFD8B8', 0.28);
    this.rimLight.position.set(-3, 7.5, -10);
    this.scene.add(this.rimLight);

    // Procedural Stylized Atmosphere Layers (Sky Cyclorama + Volumetric Sunbeams + Illuminated Dust Motes)
    this.buildSkyCyclorama();
    this.buildVolumetricLightShafts();
    this.buildAtmosphericDustMotes();

    this.scene.add(this.fxGroup);

    // Single-pass direct pixel-art renderer (no EffectComposer ping-pong targets, no 12-pass Bloom!)
    this.pixelRenderer = new PixelArtDirectRenderer(this.renderer);
    this.pixelRenderer.setCssSize(width, height);

    this.setShaderPreset('eddie');
    this.currentMood = this.computeMoodTarget(this.theme, this.mood);
    this.targetMood = this.cloneMood(this.currentMood);
    this.applyMoodImmediately(this.currentMood);

    this.bindEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  /** Soft diffused skylight + warm architectural bounce PMREM (replaces harsh RoomEnvironment specular glare) */
  private buildSoftStudioEnvironment(): THREE.WebGLRenderTarget {
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(20, 32, 20);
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
          vec3 zenith = vec3(0.76, 0.80, 0.78);
          vec3 horizon = vec3(0.56, 0.54, 0.48);
          vec3 ground = vec3(0.16, 0.17, 0.14);
          vec3 col = y >= 0.0
            ? mix(horizon, zenith, pow(y, 0.6))
            : mix(horizon, ground, pow(-y, 0.55));
          // Broad velvety window softboxes + subtle hi-bit pixel-stepped catchlights for glossy surfaces
          float az = atan(vDir.z, vDir.x) / 6.2831853 + 0.5;
          float el = asin(clamp(vDir.y, -1.0, 1.0)) / 3.1415926 + 0.5;
          vec2 cell = (floor(vec2(az, el) * vec2(40.0, 20.0)) + 0.5) / vec2(40.0, 20.0);
          float qAz = (cell.x - 0.5) * 6.2831853;
          float qEl = (cell.y - 0.5) * 3.1415926;
          vec3 qDir = vec3(cos(qEl) * cos(qAz), sin(qEl), cos(qEl) * sin(qAz));

          float keySoft = pow(max(0.0, dot(qDir, normalize(vec3(0.65, 0.62, 0.44)))), 6.0);
          float fillSoft = pow(max(0.0, dot(qDir, normalize(vec3(-0.72, 0.42, 0.54)))), 5.0);
          float rimSoft = pow(max(0.0, dot(qDir, normalize(vec3(-0.2, 0.52, -0.82)))), 8.0);
          col += vec3(0.95, 0.84, 0.70) * keySoft * 1.12;
          col += vec3(0.58, 0.74, 0.78) * fillSoft * 0.52;
          col += vec3(0.88, 0.74, 0.60) * rimSoft * 0.40;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(domeGeo, domeMat));

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const rt = pmrem.fromScene(envScene, 0.06);
    pmrem.dispose();
    domeGeo.dispose();
    domeMat.dispose();
    return rt;
  }

  /** Painterly curved studio cyclorama sky dome with ordered-Bayer pixel-art horizon bands */
  private buildSkyCyclorama(): void {
    this.skyDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color('#EFEAE0') },
        uHorizonColor: { value: new THREE.Color('#DDD5C8') },
        uPixelCel: PIXEL_CEL_UNIFORM,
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
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform float uPixelCel;
        varying vec3 vWorldPos;

        float bayer2(vec2 a) {
          a = mod(floor(a), 2.0);
          return fract(dot(a, vec2(0.5, a.y * 0.75)));
        }

        void main() {
          float h = clamp(normalize(vWorldPos).y * 1.45 + 0.15, 0.0, 1.0);
          float smoothT = smoothstep(0.0, 1.0, h);
          // Classic pixel-art ordered-dithered sky horizon bands (7 bands) in PIXEL/RETRO/HD-2D!
          float d = (bayer2(floor(gl_FragCoord.xy) * 0.5) * 0.25 + bayer2(gl_FragCoord.xy)) - 0.46875;
          float bandedT = floor(clamp(smoothT * 7.0 + d * 0.75, 0.0, 6.99)) / 6.0;
          vec3 col = mix(uHorizonColor, uTopColor, mix(smoothT, bandedT, uPixelCel));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(78, 32, 20), this.skyDomeMat);
    dome.userData.skipPixelOutline = true;
    this.scene.add(dome);
  }

  /** Soft Fresnel-faded slanting gallery daylight beams (zero hard edges!) */
  private buildVolumetricLightShafts(): void {
    const shaftGeo = new THREE.CylinderGeometry(1.1, 3.6, 19, 28, 1, true);
    const configs = [
      { pos: [3.2, 7.2, 2.2], rot: [-0.32, 0.15, 0.42], scale: 1.0 },
      { pos: [0.4, 7.6, -1.4], rot: [-0.28, -0.1, 0.44], scale: 1.15 },
    ];
    this.lightShaftMats = [];
    for (const c of configs) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color('#FFF3DA') },
          uOpacity: { value: 0.065 },
          uTime: { value: 0 },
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
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform float uTime;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewDir;
          void main() {
            float edge = pow(abs(dot(vNormalV, vViewDir)), 2.2);
            float vertical = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
            float shimmer = 0.88 + 0.12 * sin(vUv.x * 18.0 + uTime * 0.45);
            float alpha = edge * vertical * shimmer * uOpacity;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      });
      const mesh = new THREE.Mesh(shaftGeo, mat);
      mesh.position.set(c.pos[0], c.pos[1], c.pos[2]);
      mesh.rotation.set(c.rot[0], c.rot[1], c.rot[2]);
      mesh.scale.setScalar(c.scale);
      mesh.raycast = () => {}; // never block clicks!
      mesh.userData.skipPixelOutline = true;
      this.scene.add(mesh);
      this.lightShaftMats.push(mat);
    }
  }

  /** Floating illuminated dust / clay / ash motes drifting lazily through studio sunbeams */
  private buildAtmosphericDustMotes(): void {
    const count = IS_MOBILE_OR_TOUCH ? 42 : 95;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    this.dustBasePositions = new Float32Array(count * 3);
    this.dustPhases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 18;
      const y = 0.3 + Math.random() * 8.5;
      const z = (Math.random() - 0.5) * 14;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      this.dustBasePositions[i * 3] = x;
      this.dustBasePositions[i * 3 + 1] = y;
      this.dustBasePositions[i * 3 + 2] = z;
      sizes[i] = 3.5 + Math.random() * 4.5;
      this.dustPhases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#FFF5DF') },
        uOpacity: { value: 0.22 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (10.0 / max(2.0, -mv.z));
          vAlpha = smoothstep(24.0, 6.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float soft = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(uColor, soft * soft * uOpacity * vAlpha);
        }
      `,
    });

    this.dustPoints = new THREE.Points(geo, this.dustMat);
    this.dustPoints.raycast = () => {};
    this.dustPoints.userData.skipPixelOutline = true;
    this.scene.add(this.dustPoints);
  }

  private computeMoodTarget(theme: ThemeId, mood: AtmosphereMood): MoodTarget {
    const isBone = theme === 'bone';

    if (mood === 'kiln') {
      // Cozy nocturnal kiln diorama floating in quiet deep charcoal-slate void
      return {
        skyTop: new THREE.Color('#14191C'),
        skyHorizon: new THREE.Color('#191B1E'),
        fogColor: new THREE.Color('#16191C'),
        fogNear: 48,
        fogFar: 95,
        hemiSky: new THREE.Color('#4B636E'),
        hemiGround: new THREE.Color('#231C18'),
        keyColor: new THREE.Color('#FFCA94'),
        fillColor: new THREE.Color('#5A7A8C'),
        rimColor: new THREE.Color('#FF9F5A'),
        hemiIntensity: 0.46,
        keyIntensity: 0.45,
        fillIntensity: 0.34,
        rimIntensity: 0.2,
        envIntensity: 0.4,
        bloomStrength: 0.24,
        bloomThreshold: 0.86,
        vignette: 0.32,
        shaftOpacity: 0.0,
        moteColor: new THREE.Color('#FFB26B'),
        moteSpeed: 1.5,
      };
    }

    if (mood === 'courtyard') {
      // Signature @eddietree floating diorama mood: quiet deep muted slate-teal void (#1B2B30),
      // raking warm creamy sunlight against deep cool blue-slate shadows!
      return {
        skyTop: new THREE.Color(isBone ? '#1B2B30' : '#131D22'),
        skyHorizon: new THREE.Color(isBone ? '#1F3136' : '#162329'),
        fogColor: new THREE.Color(isBone ? '#1D2E33' : '#142026'),
        fogNear: 52,
        fogFar: 110,
        hemiSky: new THREE.Color(isBone ? '#6D929E' : '#4E6D7A'),
        hemiGround: new THREE.Color(isBone ? '#243330' : '#182426'),
        keyColor: new THREE.Color('#FFE0B8'),
        fillColor: new THREE.Color('#5C8799'),
        rimColor: new THREE.Color('#F2D2B2'),
        hemiIntensity: isBone ? 0.72 : 0.56,
        keyIntensity: isBone ? 1.42 : 1.24,
        fillIntensity: 0.46,
        rimIntensity: 0.22,
        envIntensity: 0.52,
        bloomStrength: 0.06,
        bloomThreshold: 0.94,
        vignette: 0.22,
        shaftOpacity: 0.0,
        moteColor: new THREE.Color('#F6E6D6'),
        moteSpeed: 0.45,
      };
    }

    if (mood === 'gallery') {
      // Quiet nocturnal @eddietree tea-table showcase over deep slate-teal void so iridescent Jianzhan gems glow!
      return {
        skyTop: new THREE.Color('#132126'),
        skyHorizon: new THREE.Color('#17282E'),
        fogColor: new THREE.Color('#15242A'),
        fogNear: 50,
        fogFar: 105,
        hemiSky: new THREE.Color('#668B96'),
        hemiGround: new THREE.Color('#1F2B2A'),
        keyColor: new THREE.Color('#FFE2BE'),
        fillColor: new THREE.Color('#5B8394'),
        rimColor: new THREE.Color('#F5CCA4'),
        hemiIntensity: 0.56,
        keyIntensity: 1.18,
        fillIntensity: 0.44,
        rimIntensity: 0.28,
        envIntensity: 0.62,
        bloomStrength: 0.14,
        bloomThreshold: 0.88,
        vignette: 0.26,
        shaftOpacity: 0.0,
        moteColor: new THREE.Color('#F7E8D8'),
        moteSpeed: 0.38,
      };
    }

    // Default diffused architectural daylight studio / obsidian gallery
    return {
      skyTop: new THREE.Color(isBone ? '#EFEAE1' : '#101116'),
      skyHorizon: new THREE.Color(isBone ? '#DCD4C6' : '#1D1E26'),
      fogColor: new THREE.Color(isBone ? '#E3DCD0' : '#15161B'),
      fogNear: 23,
      fogFar: 54,
      hemiSky: new THREE.Color(isBone ? '#F7F3EA' : '#9EB0CC'),
      hemiGround: new THREE.Color(isBone ? '#9C9486' : '#282A33'),
      keyColor: new THREE.Color(isBone ? '#FFECD6' : '#FFE8D2'),
      fillColor: new THREE.Color(isBone ? '#C2D5E8' : '#8BA4CC'),
      rimColor: new THREE.Color('#FFD9B8'),
      hemiIntensity: isBone ? 0.88 : 0.62,
      keyIntensity: isBone ? 1.18 : 1.28,
      fillIntensity: isBone ? 0.56 : 0.48,
      rimIntensity: isBone ? 0.26 : 0.34,
      envIntensity: isBone ? 0.72 : 0.8,
      bloomStrength: isBone ? 0.14 : 0.22,
      bloomThreshold: 0.94,
      vignette: isBone ? 0.2 : 0.32,
      shaftOpacity: isBone ? 0.028 : 0.04,
      moteColor: new THREE.Color(isBone ? '#FFF4DE' : '#B9CEFF'),
      moteSpeed: 0.8,
    };
  }

  private cloneMood(m: MoodTarget): MoodTarget {
    return {
      ...m,
      skyTop: m.skyTop.clone(),
      skyHorizon: m.skyHorizon.clone(),
      fogColor: m.fogColor.clone(),
      hemiSky: m.hemiSky.clone(),
      hemiGround: m.hemiGround.clone(),
      keyColor: m.keyColor.clone(),
      fillColor: m.fillColor.clone(),
      rimColor: m.rimColor.clone(),
      moteColor: m.moteColor.clone(),
    };
  }

  private applyMoodImmediately(m: MoodTarget): void {
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(m.fogColor);
    } else {
      this.scene.background = m.fogColor.clone();
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(m.fogColor);
      this.scene.fog.near = m.fogNear;
      this.scene.fog.far = m.fogFar;
    }
    this.skyDomeMat.uniforms.uTopColor.value.copy(m.skyTop);
    this.skyDomeMat.uniforms.uHorizonColor.value.copy(m.skyHorizon);
    this.hemiLight.color.copy(m.hemiSky);
    this.hemiLight.groundColor.copy(m.hemiGround);
    this.hemiLight.intensity = m.hemiIntensity;
    this.keyLight.color.copy(m.keyColor);
    this.keyLight.intensity = m.keyIntensity;
    this.fillLight.color.copy(m.fillColor);
    this.fillLight.intensity = m.fillIntensity;
    this.rimLight.color.copy(m.rimColor);
    this.rimLight.intensity = m.rimIntensity;
    this.scene.environmentIntensity = m.envIntensity;
    this.pixelRenderer.vignette = m.vignette;
    for (const s of this.lightShaftMats) {
      s.uniforms.uOpacity.value = m.shaftOpacity;
    }
    this.dustMat.uniforms.uColor.value.copy(m.moteColor);
    // Hide generic dust snowballs in courtyard/gallery (CourtyardScene renders crisp 1px drifting petals!)
    this.dustPoints.visible = this.mood === 'kiln' || this.mood === 'studio';
  }

  public setMood(mood: AtmosphereMood): void {
    this.mood = mood;
    this.targetMood = this.computeMoodTarget(this.theme, mood);
  }

  public getShaderPreset(): ShaderPreset {
    return this.shaderPreset;
  }

  private getEffectiveDpr(): number {
    const raw = window.devicePixelRatio || 1;
    // Pixel-art modes upscale from ~380x240 anyway, so DPR=1 cuts Retina GPU fill-rate by 75%!
    if (this.shaderPreset !== 'clean') return 1;
    return Math.min(raw, IS_MOBILE_OR_TOUCH ? 1.25 : 1.75);
  }

  public setShaderPreset(preset: ShaderPreset): void {
    this.shaderPreset = preset;
    if (preset === 'eddie') {
      this.pixelRenderer.setPixelSize(IS_MOBILE_OR_TOUCH ? 3.2 : 3.0);
      this.pixelRenderer.setEdgeStrengths(0.0, 0.0);
      this.pixelRenderer.mode = 0;
      PIXEL_CEL_UNIFORM.value = 0.0;
    } else if (preset === 'lofi') {
      this.pixelRenderer.setPixelSize(4.4);
      this.pixelRenderer.setEdgeStrengths(0.0, 0.0);
      this.pixelRenderer.mode = 1;
      PIXEL_CEL_UNIFORM.value = 0.0;
    } else if (preset === 'cel') {
      this.pixelRenderer.setPixelSize(3.5);
      this.pixelRenderer.setEdgeStrengths(0.48, 0.34);
      this.pixelRenderer.mode = 2;
      PIXEL_CEL_UNIFORM.value = 1.0;
    } else {
      this.pixelRenderer.setPixelSize(1.0);
      this.pixelRenderer.setEdgeStrengths(0.0, 0.0);
      this.pixelRenderer.mode = 3;
      PIXEL_CEL_UNIFORM.value = 0.0;
    }
    this.renderer.setPixelRatio(this.getEffectiveDpr());
  }

  public cycleShaderPreset(): ShaderPreset {
    const order: ShaderPreset[] = ['eddie', 'lofi', 'cel', 'clean'];
    const next = order[(order.indexOf(this.shaderPreset) + 1) % order.length];
    this.setShaderPreset(next);
    return next;
  }

  /** Scales camera distance smoothly for our 26° diorama telephoto FOV so framing stays identical across all 5 modes */
  private applyDioramaCameraPos(pos: THREE.Vector3, lookAt: THREE.Vector3): THREE.Vector3 {
    const dioramaScale = Math.tan(THREE.MathUtils.degToRad(38 / 2)) / Math.tan(THREE.MathUtils.degToRad(26 / 2));
    return lookAt.clone().add(pos.clone().sub(lookAt).multiplyScalar(dioramaScale));
  }

  public getTheme(): ThemeId {
    return this.theme;
  }

  public getMaxAnisotropy(): number {
    return Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
  }

  public getAspect(): number {
    return this.camera.aspect;
  }

  public setTheme(theme: ThemeId): void {
    this.theme = theme;
    const isBone = theme === 'bone';
    this.renderer.toneMappingExposure = isBone ? 0.96 : 1.02;
    this.targetMood = this.computeMoodTarget(theme, this.mood);

    this.activeMode?.onThemeChange?.(theme, this);
  }

  public setInteractionLocked(locked: boolean): void {
    this.interactionLocked = locked;
    if (locked) {
      this.setCursor('default');
    }
  }

  public setCursor(cursor: string): void {
    this.renderer.domElement.style.cursor = cursor;
  }

  public registerMode(mode: TactileMode): void {
    this.modes.set(mode.id, mode);
  }

  public switchMode(id: ModeId): void {
    const next = this.modes.get(id);
    if (!next) return;
    if (this.activeMode?.id === id) return;

    this.clearFx();
    this.setMood('studio');
    if (this.activeMode) {
      this.activeMode.exit(this);
    }
    this.activeMode = next;
    this.setCursor('default');
    this.activeMode.enter(this);

    const preset = this.activeMode.getCameraPreset(this.camera.aspect);
    this.targetCamPos.copy(this.applyDioramaCameraPos(preset.pos, preset.lookAt));
    this.targetLookAt.copy(preset.lookAt);
  }

  public getActiveModeId(): ModeId | null {
    return this.activeMode?.id ?? null;
  }

  public triggerModeAction(action: string): void {
    this.activeMode?.onAction?.(action, this);
  }

  public setCameraGoal(pos: THREE.Vector3, lookAt: THREE.Vector3, immediate = false): void {
    const dioramaPos = this.applyDioramaCameraPos(pos, lookAt);
    this.targetCamPos.copy(dioramaPos);
    this.targetLookAt.copy(lookAt);
    if (immediate) {
      this.camera.position.copy(dioramaPos);
      this.currentLookAt.copy(lookAt);
      this.camera.lookAt(this.currentLookAt);
    }
  }

  public setShadowCenterY(y: number): void {
    this.keyLight.position.set(9.5, 11.5 + y, 6.5);
    this.keyLight.target.position.set(0, y, 0);
    this.keyLight.target.updateMatrixWorld();
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(0.45, this.shakeIntensity + amount);
  }

  public triggerHitStop(durationSec = 0.075, slowScale = 0.2): void {
    this.hitStopTimer = Math.max(this.hitStopTimer, durationSec);
    this.timeScale = slowScale;
  }

  public spawnBurst(pos: THREE.Vector3, color: string | number, count = 12, speed = 4.5): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.35,
        metalness: 0.1,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      const scale = 0.55 + Math.random() * 0.9;
      mesh.scale.setScalar(scale);
      mesh.position.copy(pos);
      mesh.castShadow = false;
      this.fxGroup.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const up = 0.4 + Math.random() * 1.1;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, up * spd, Math.sin(angle) * spd),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        ),
        life: 0,
        maxLife: 0.45 + Math.random() * 0.35,
      });
    }
  }

  public spawnShockRing(pos: THREE.Vector3, color: string | number, maxScale = 2.8): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(pos);
    mesh.position.y += 0.04;
    mesh.scale.setScalar(0.35);
    this.fxGroup.add(mesh);

    this.rings.push({
      mesh,
      life: 0,
      maxLife: 0.46,
      maxScale,
    });
  }

  private clearFx(): void {
    for (const p of this.particles) {
      this.fxGroup.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];

    for (const r of this.rings) {
      this.fxGroup.remove(r.mesh);
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings = [];
  }

  private updateAtmosphere(dt: number, elapsed: number): void {
    const blend = 1 - Math.exp(-3.2 * dt);
    const c = this.currentMood;
    const t = this.targetMood;

    c.skyTop.lerp(t.skyTop, blend);
    c.skyHorizon.lerp(t.skyHorizon, blend);
    c.fogColor.lerp(t.fogColor, blend);
    c.hemiSky.lerp(t.hemiSky, blend);
    c.hemiGround.lerp(t.hemiGround, blend);
    c.keyColor.lerp(t.keyColor, blend);
    c.fillColor.lerp(t.fillColor, blend);
    c.rimColor.lerp(t.rimColor, blend);
    c.moteColor.lerp(t.moteColor, blend);
    c.fogNear = THREE.MathUtils.lerp(c.fogNear, t.fogNear, blend);
    c.fogFar = THREE.MathUtils.lerp(c.fogFar, t.fogFar, blend);
    c.hemiIntensity = THREE.MathUtils.lerp(c.hemiIntensity, t.hemiIntensity, blend);
    c.keyIntensity = THREE.MathUtils.lerp(c.keyIntensity, t.keyIntensity, blend);
    c.fillIntensity = THREE.MathUtils.lerp(c.fillIntensity, t.fillIntensity, blend);
    c.rimIntensity = THREE.MathUtils.lerp(c.rimIntensity, t.rimIntensity, blend);
    c.envIntensity = THREE.MathUtils.lerp(c.envIntensity, t.envIntensity, blend);
    c.bloomStrength = THREE.MathUtils.lerp(c.bloomStrength, t.bloomStrength, blend);
    c.bloomThreshold = THREE.MathUtils.lerp(c.bloomThreshold, t.bloomThreshold, blend);
    c.vignette = THREE.MathUtils.lerp(c.vignette, t.vignette, blend);
    c.shaftOpacity = THREE.MathUtils.lerp(c.shaftOpacity, t.shaftOpacity, blend);
    c.moteSpeed = THREE.MathUtils.lerp(c.moteSpeed, t.moteSpeed, blend);

    this.applyMoodImmediately(c);

    // Animate volumetric sunbeams (only when visible)
    for (const s of this.lightShaftMats) {
      if (s.uniforms.uOpacity.value > 0.001) {
        s.uniforms.uTime.value = elapsed;
      }
    }

    // Drift atmospheric dust / kiln ash motes smoothly (only when visible, throttled to ~20fps)
    if (!this.dustPoints.visible) return;
    this.dustUpdateAccum += dt;
    if (this.dustUpdateAccum >= 0.05) {
      this.dustUpdateAccum = 0;
      const posAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
      const count = this.dustPhases.length;
      const spd = c.moteSpeed;
      for (let i = 0; i < count; i++) {
        const ph = this.dustPhases[i];
        const bx = this.dustBasePositions[i * 3];
        const by = this.dustBasePositions[i * 3 + 1];
        const bz = this.dustBasePositions[i * 3 + 2];
        const rise = ((by + elapsed * 0.24 * spd) % 8.6) + 0.2;
        posAttr.setXYZ(
          i,
          bx + Math.sin(elapsed * 0.45 * spd + ph) * 0.48,
          rise,
          bz + Math.cos(elapsed * 0.38 * spd + ph * 1.3) * 0.42,
        );
      }
      posAttr.needsUpdate = true;
    }
  }

  private updateFx(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.fxGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 16 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;
      const t = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.01, t));
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.fxGroup.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const p = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - p, 3);
      r.mesh.scale.setScalar(0.35 + eased * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
    }
  }

  private getClientNdc(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    return this.ndc;
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    let lastPointerEventMs = 0;

    dom.addEventListener('pointerdown', (e) => {
      lastPointerEventMs = performance.now();
      soundEngine.unlock();
      if (this.interactionLocked) return;
      try {
        dom.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic / forwarded remote touch pointerIds that reject capture
      }
      const ndc = this.getClientNdc(e.clientX, e.clientY);
      this.activeMode?.onPointerDown(e, ndc, this);
    });

    window.addEventListener('pointermove', (e) => {
      lastPointerEventMs = performance.now();
      const ndc = this.getClientNdc(e.clientX, e.clientY);
      this.pointerParallax.set(ndc.x, ndc.y);
      if (this.interactionLocked) return;
      this.activeMode?.onPointerMove(e, ndc, this);
    });

    const handlePointerEnd = (e: PointerEvent) => {
      lastPointerEventMs = performance.now();
      if (this.interactionLocked) return;
      const ndc = this.getClientNdc(e.clientX, e.clientY);
      this.activeMode?.onPointerUp(e, ndc, this);
    };
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);

    // Direct TouchEvent fallback (covers iPadOS Safari / remote touch environments where PointerEvents drop!)
    dom.addEventListener('touchstart', (e) => {
      if (performance.now() - lastPointerEventMs < 60) return;
      soundEngine.unlock();
      if (this.interactionLocked || e.touches.length === 0) return;
      e.preventDefault();
      const t = e.touches[0];
      const ndc = this.getClientNdc(t.clientX, t.clientY);
      this.activeMode?.onPointerDown(e as unknown as PointerEvent, ndc, this);
    }, { passive: false });

    dom.addEventListener('touchmove', (e) => {
      if (!this.interactionLocked) e.preventDefault();
      if (performance.now() - lastPointerEventMs < 60 || this.interactionLocked || e.touches.length === 0) return;
      const t = e.touches[0];
      const ndc = this.getClientNdc(t.clientX, t.clientY);
      this.pointerParallax.set(ndc.x, ndc.y);
      this.activeMode?.onPointerMove(e as unknown as PointerEvent, ndc, this);
    }, { passive: false });

    const handleTouchEnd = (e: TouchEvent) => {
      if (performance.now() - lastPointerEventMs < 60 || this.interactionLocked) return;
      const t = e.changedTouches[0];
      const ndc = t ? this.getClientNdc(t.clientX, t.clientY) : this.ndc;
      this.activeMode?.onPointerUp(e as unknown as PointerEvent, ndc, this);
    };
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchEnd);

    window.addEventListener('keydown', (e) => {
      soundEngine.unlock();
      if (this.interactionLocked) return;
      this.activeMode?.onKeyDown?.(e, this);
    });

    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dpr = this.getEffectiveDpr();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(dpr);
    this.pixelRenderer.setCssSize(w, h);

    if (this.activeMode) {
      const preset = this.activeMode.getCameraPreset(this.camera.aspect);
      this.targetCamPos.copy(this.applyDioramaCameraPos(preset.pos, preset.lookAt));
      this.targetLookAt.copy(preset.lookAt);
    }
  };

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDt;
      if (this.hitStopTimer <= 0) {
        this.timeScale = 1;
      }
    }

    const dt = rawDt * this.timeScale;
    this.elapsed += dt;

    if (this.activeMode) {
      this.activeMode.update(dt, this.elapsed, this);
    }

    this.updateAtmosphere(rawDt, this.elapsed);
    this.updateFx(rawDt);

    // Smoothly damp camera + calm diorama parallax (keeps pixel edges rock-steady!) + punchy shake
    const parallaxStrength = this.interactionLocked ? 0.08 : 0.16;
    const desiredPos = this.targetCamPos.clone();
    desiredPos.x += this.pointerParallax.x * parallaxStrength;
    desiredPos.y += this.pointerParallax.y * (parallaxStrength * 0.55);

    const damp = 1 - Math.exp(-6.5 * rawDt);
    this.camera.position.lerp(desiredPos, damp);
    this.currentLookAt.lerp(this.targetLookAt, damp);

    if (this.shakeIntensity > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.exp(-14 * rawDt);
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.lookAt(this.currentLookAt);

    // Refresh shadow map every 2nd frame universally (cuts shadow pass cost 50% with zero visible lag!)
    this.frameIndex++;
    if (this.frameIndex % 2 === 1) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.pixelRenderer.render(this.renderer, this.scene, this.camera, this.renderer.toneMappingExposure);
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.activeMode?.exit(this);
    this.clearFx();
    this.pixelRenderer.dispose();
    this.envRT.dispose();
    this.renderer.dispose();
  }
}
