import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { StudioPalette } from '../data/palettes';
import { IS_MOBILE_OR_TOUCH } from './perf';

/* ============================================================================
   SHARED GLSL CHUNKS (Adapted from WaterThreeJS by mohamedachref elouafi, MIT)
   - Analytic-derivative noise & FBM (zero-tiling liquid detail normals)
   - Equirectangular real-HDRI sampling with synchronized sky rotation
   - Multi-layer underwater caustics
   ============================================================================ */
export const COMMON_NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Returns value in .x and analytic 2D gradient in .yz (Inigo Quilez)
vec3 noised(vec2 x) {
  vec2 p = floor(x);
  vec2 f = fract(x);
  vec2 u  = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash21(p + vec2(0.0, 0.0));
  float b = hash21(p + vec2(1.0, 0.0));
  float c = hash21(p + vec2(0.0, 1.0));
  float d = hash21(p + vec2(1.0, 1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  float n  = a + k1 * u.x + k2 * u.y + k3 * u.x * u.y;
  vec2  g  = du * vec2(k1 + k3 * u.y, k2 + k3 * u.x);
  return vec3(n, g);
}

const mat2 FBM_ROT = mat2(1.6, 1.2, -1.2, 1.6);

float fbm(vec2 p, int oct) {
  float amp = 0.5;
  float sum = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    sum += amp * noised(p).x;
    p = FBM_ROT * p;
    amp *= 0.5;
  }
  return sum;
}

// Exact Three.js Equirectangular UV mapping with horizontal azimuth rotation
vec2 sampleEquirectUv(vec3 dir, float rotY) {
  float c = cos(rotY);
  float s = sin(rotY);
  vec3 rd = normalize(vec3(dir.x * c - dir.z * s, dir.y, dir.x * s + dir.z * c));
  float u = atan(rd.z, rd.x) * 0.15915494309189535 + 0.5;
  float v = asin(clamp(rd.y, -1.0, 1.0)) * 0.3183098861837907 + 0.5;
  return vec2(u, v);
}

// Animated sunlit underwater caustic lattice (from WaterThreeJS, MIT)
float underwaterCaustics(vec2 uv, float t) {
  vec2 p = mod(uv * 6.2831853, 6.2831853) - 250.0;
  vec2 i = vec2(p);
  float c = 1.0;
  float inten = 0.0045;
  for (int n = 0; n < 3; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / max(length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten))), 0.0001);
  }
  c /= 3.0;
  c = 1.17 - pow(max(c, 0.0001), 1.4);
  return clamp(pow(abs(c), 8.0), 0.0, 1.0);
}
`;

/* ============================================================================
   REAL PHOTOGRAPHED POLY HAVEN PURE SKY HDRI LOADER + EXACT SUN EXTRACTION
   ============================================================================ */
export interface LoadedSkyHdri {
  texture: THREE.DataTexture;
  pmremRT: THREE.WebGLRenderTarget;
  sunDir: THREE.Vector3;
  rotationY: number;
}

/**
 * Scans the upper hemisphere of an equirectangular Float/HalfFloat HDRI texture
 * to locate the EXACT photographed sun direction, then computes a rotationY
 * so the sun sits right in our hero forward-right coastal vista!
 */
function alignSunFromHdri(
  tex: THREE.DataTexture,
  desiredAzimuthRad: number,
): { sunDir: THREE.Vector3; rotationY: number } {
  const img = tex.image as { width: number; height: number; data: Float32Array | Uint16Array };
  const w = img.width;
  const h = img.height;
  const data = img.data;

  // Helper to read float luminance from Float32 or HalfFloat (IEEE 754 binary16)
  const readVal = (idx: number): number => {
    if (data instanceof Float32Array) return data[idx];
    const bits = data[idx];
    const s = (bits >> 15) & 1;
    const e = (bits >> 10) & 0x1f;
    const m = bits & 0x3ff;
    if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (m / 1024);
    if (e === 31) return 0;
    return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + m / 1024);
  };

  let bestLum = -1;
  let bestU = 0.5;
  let bestV = 0.72;

  // RGBELoader stores Radiance scanline 0 = ZENITH (top of sky) and uploads with flipY = true
  // So upper sky hemisphere is rows [1 .. h * 0.49], and GPU texture v = 1 - (y + 0.5) / h!
  const yEnd = Math.floor(h * 0.49);
  const step = Math.max(1, Math.floor(w / 256));
  for (let y = 2; y < yEnd; y += step) {
    for (let x = 0; x < w; x += step) {
      const base = (y * w + x) * 4;
      const lum = readVal(base) * 0.2126 + readVal(base + 1) * 0.7152 + readVal(base + 2) * 0.0722;
      if (lum > bestLum) {
        bestLum = lum;
        bestU = (x + 0.5) / w;
        bestV = 1.0 - (y + 0.5) / h;
      }
    }
  }

  // Convert (u, v) back to 3D direction in equirectangular space matching Three.js equirectUv:
  // u = atan(z, x) / (2*PI) + 0.5  =>  phi = (u - 0.5) * 2*PI
  // v = asin(y) / PI + 0.5         =>  elev = (v - 0.5) * PI
  const rawPhi = (bestU - 0.5) * Math.PI * 2;
  const elev = Math.max(0.09, Math.min(1.2, (bestV - 0.5) * Math.PI));

  // Choose rotY such that sampling sampleEquirectUv(worldDir, rotY) maps desiredAzimuthRad -> rawPhi:
  // worldDir rotated by +rotY gives phi = worldPhi + rotY => rotY = rawPhi - desiredAzimuthRad
  const rotationY = rawPhi - desiredAzimuthRad;
  const cosE = Math.cos(elev);
  const sunDir = new THREE.Vector3(
    Math.cos(desiredAzimuthRad) * cosE,
    Math.sin(elev),
    Math.sin(desiredAzimuthRad) * cosE,
  ).normalize();

  return { sunDir, rotationY };
}

/** Creates an instant procedural equirectangular HDR fallback texture while the 1K .hdr streams (~150ms) */
export function createFallbackSkyTexture(pal: StudioPalette): THREE.DataTexture {
  const w = 128;
  const h = 64;
  const data = new Float32Array(w * h * 4);
  const cZen = new THREE.Color(pal.skyZenith);
  const cMid = new THREE.Color(pal.skyMid);
  const cHor = new THREE.Color(pal.skyHorizon);
  const cSea = new THREE.Color(pal.oceanMid);
  const tmp = new THREE.Color();

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h; // 0 bottom -> 1 zenith
    const dirY = Math.sin((v - 0.5) * Math.PI);
    if (dirY >= 0) {
      tmp.copy(cHor).lerp(cMid, THREE.MathUtils.smoothstep(dirY, 0, 0.38));
      tmp.lerp(cZen, THREE.MathUtils.smoothstep(dirY, 0.25, 0.92));
    } else {
      tmp.copy(cHor).lerp(cSea, THREE.MathUtils.smoothstep(-dirY, 0, 0.5));
    }
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = tmp.r;
      data[i + 1] = tmp.g;
      data[i + 2] = tmp.b;
      data[i + 3] = 1.0;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Loads a real Poly Haven CC0 .hdr Pure Sky, aligns its photographed sun, and builds matching PMREM IBL */
export async function loadPureSkyHdri(
  renderer: THREE.WebGLRenderer,
  url: string,
  desiredAzimuthRad: number,
): Promise<LoadedSkyHdri> {
  const loader = new RGBELoader();
  loader.setDataType(THREE.FloatType);
  const texture = await loader.loadAsync(url);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  const { sunDir, rotationY } = alignSunFromHdri(texture, desiredAzimuthRad);

  // Build PMREM cube-UV IBL pre-rotated by the EXACT same rotationY so all PBR reflections align with the sky!
  const envScene = new THREE.Scene();
  const sphereGeo = new THREE.SphereGeometry(20, 32, 20);
  const sphereMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    toneMapped: false,
    uniforms: {
      uEnvMap: { value: texture },
      uRotY: { value: rotationY },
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
      uniform sampler2D uEnvMap;
      uniform float uRotY;
      varying vec3 vDir;
      ${COMMON_NOISE_GLSL}
      void main() {
        vec2 uv = sampleEquirectUv(vDir, uRotY);
        vec3 col = texture2D(uEnvMap, uv).rgb;
        // Clamp extreme solar pixel luminance for smooth noise-free IBL diffuse irradiance
        gl_FragColor = vec4(min(col, vec3(12.0)), 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(sphereGeo, sphereMat));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const pmremRT = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  sphereGeo.dispose();
  sphereMat.dispose();

  return { texture, pmremRT, sunDir, rotationY };
}

/* ============================================================================
   REAL PHOTOGRAPHED HDRI SKY DOME (Renders Pure Linear HDR into hdrRT & refractionRT)
   ============================================================================ */
export interface HdrSkyDome {
  mesh: THREE.Mesh;
  setSky: (tex: THREE.DataTexture, rotY: number, gain: number) => void;
  dispose: () => void;
}

export function createHdrSkyDome(initialTex: THREE.DataTexture, initialRotY = 0): HdrSkyDome {
  const geo = new THREE.SphereGeometry(140, 40, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uEnvMap: { value: initialTex },
      uRotY: { value: initialRotY },
      uGain: { value: 1.0 },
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
      uniform sampler2D uEnvMap;
      uniform float uRotY;
      uniform float uGain;
      varying vec3 vDir;
      ${COMMON_NOISE_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        // Smoothly mirror/extend horizon band slightly below 0 so low angles never show harsh seam
        vec3 sampleDir = vec3(d.x, max(d.y, -0.02), d.z);
        vec2 uv = sampleEquirectUv(sampleDir, uRotY);
        vec3 col = texture2D(uEnvMap, uv).rgb * uGain;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  return {
    mesh,
    setSky: (tex, rotY, gain) => {
      mat.uniforms.uEnvMap.value = tex;
      mat.uniforms.uRotY.value = rotY;
      mat.uniforms.uGain.value = gain;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ============================================================================
   ENDLESS SUNLIT UNDERWATER SEABED FLOOR WITH REAL ANIMATED CAUSTICS
   (Rendered in Pass A refractionRT so water refraction ALWAYS sees sunlit sand & caustics!)
   ============================================================================ */
export interface SeabedFloor {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSandColor: { value: THREE.Color };
    uSandColor2: { value: THREE.Color };
    uCausticColor: { value: THREE.Color };
  };
  dispose: () => void;
}

export function createSeabedFloor(sunDir: THREE.Vector3, depth = 4.5): SeabedFloor {
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone() },
    uSandColor: { value: new THREE.Color('#D5BA8A') },
    uSandColor2: { value: new THREE.Color('#8E7A56') },
    uCausticColor: { value: new THREE.Color('#FFF8D4') },
  };

  const mat = new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms,
    vertexShader: /* glsl */ `
      precision highp float;
      ${COMMON_NOISE_GLSL}
      varying vec3 vWorldPos;
      void main() {
        vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
        wp.y += fbm(wp.xz * 0.08, 4) * 0.65;
        vWorldPos = wp;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${COMMON_NOISE_GLSL}
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSandColor;
      uniform vec3 uSandColor2;
      uniform vec3 uCausticColor;
      varying vec3 vWorldPos;

      void main() {
        vec3 L = normalize(uSunDir);
        vec2 xz = vWorldPos.xz;
        float mottle = fbm(xz * 0.22, 4);
        vec3 sand = mix(uSandColor2, uSandColor, smoothstep(0.28, 0.72, mottle));
        sand *= 0.82 + 0.22 * fbm(xz * 1.4, 3);

        // Two counter-scrolling sunlit caustic webs projected onto the underwater floor
        float t = uTime * 0.65;
        vec2 flow = L.xz * uTime * 0.28;
        float c1 = underwaterCaustics(xz * 0.14 + flow, t);
        float c2 = underwaterCaustics(xz * 0.21 - flow * 0.7 + 9.0, t * 1.25);
        float caus = min(c1, c2) + 0.35 * c1 * c2;

        float reach = clamp(L.y * 1.6, 0.2, 1.0);
        vec3 col = sand * (0.42 + 0.58 * reach) + uCausticColor * caus * (0.75 + 1.15 * reach);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const geo = new THREE.PlaneGeometry(240, 240, 64, 64);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -depth;
  mesh.frustumCulled = false;

  return {
    mesh,
    uniforms,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ============================================================================
   PHOTOREALISTIC 2-PASS COASTAL OCEAN (Adapted from WaterThreeJS, MIT License)
   - 20-Wave Spectral Gerstner Swell Field on radial-concentrated high-res mesh
   - 3-Cascade Analytical-Gradient Detail Normals + Interactive Tactile Tap Ripples
   - Hardware Depth-Buffer Refraction + Beer-Lambert Tropical Turquoise->Sapphire Absorption
   - Real-Time Screen-Space Reflections (SSR) mirroring islands, lighthouse, trees & boat!
   - Real Photographed Poly Haven HDRI Sky & Cloud Reflections + Seamless Horizon Merge
   - GGX Physical Sun Specular Glitter + Subsurface Backlit Crest Translucency
   - Real Hardware-Depth Feathered Shoreline Foam hugging every beach, rock & piling!
   ============================================================================ */
export interface PhotorealOcean {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  setSky: (tex: THREE.DataTexture, rotY: number, gain: number, sunDir: THREE.Vector3) => void;
  setThemeColors: (isSunset: boolean) => void;
  setResolution: (w: number, h: number) => void;
  dispose: () => void;
}

function createRadialOceanGeometry(): THREE.BufferGeometry {
  const segs = IS_MOBILE_OR_TOUCH ? 110 : 196;
  const geo = new THREE.PlaneGeometry(2, 2, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uz = pos.getZ(i);
    // Ultra-dense vertex resolution (~0.18u) right across the archipelago, sweeping smoothly out to ±135u!
    const wx = ux * (18.0 + 117.0 * ux * ux);
    const wz = uz * (18.0 + 117.0 * uz * uz);
    pos.setXYZ(i, wx, 0, wz);
  }
  geo.computeBoundingSphere();
  return geo;
}

export function createPhotorealOcean(
  initialSkyTex: THREE.DataTexture,
  initialRotY: number,
  sunDir: THREE.Vector3,
  resolution: THREE.Vector2,
  ripples: THREE.Vector4[],
): PhotorealOcean {
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone() },
    uWindDir: { value: new THREE.Vector2(0.86, 0.51).normalize() },

    // Spectral Gerstner Wave Field (scaled cleanly for coastal archipelago scale)
    uWaveCount: { value: IS_MOBILE_OR_TOUCH ? 14 : 20 },
    uBaseFreq: { value: (2.0 * Math.PI) / 13.5 },
    uAmplitude: { value: 0.044 },
    uChoppy: { value: 0.36 },
    uDirSpread: { value: 0.95 },
    uFreqMul: { value: 1.2 },
    uAmpMul: { value: 0.8 },
    uSpeed: { value: 0.42 },

    // Sky HDRI reflection & horizon matching
    uEnvMap: { value: initialSkyTex },
    uEnvRotY: { value: initialRotY },
    uSkyGain: { value: 1.0 },

    // Pass A pre-water scene color + hardware depth buffer
    uResolution: { value: resolution.clone() },
    uRefractionTex: { value: null },
    uDepthTex: { value: null },
    uNear: { value: 0.25 },
    uFar: { value: 220.0 },
    uProjMatrix: { value: new THREE.Matrix4() },

    // Surface optics & WaterThreeJS shading tuning
    uRefractStrength: { value: 0.026 },
    uDetailScale: { value: 1.55 },
    uDetailStrength: { value: 0.16 },
    uClarity: { value: 1.28 },
    uDepthFalloff: { value: 0.62 },
    uSSSStrength: { value: 0.45 },
    uSSRStrength: { value: IS_MOBILE_OR_TOUCH ? 0.55 : 0.86 },
    uSunGlitter: { value: 0.34 },
    uRoughness: { value: 0.068 },

    // Feathered coastal & wave foam
    uShoreFoamWidth: { value: 0.58 },
    uFoamCoverage: { value: 0.96 },
    uFoamEdge: { value: 0.22 },
    uFoamOpacity: { value: 0.94 },

    // Tropical turquoise-to-sapphire water palette
    uDeepColor: { value: new THREE.Color('#042B49') },
    uShallowColor: { value: new THREE.Color('#27C8BE') },
    uFoamColor: { value: new THREE.Color('#F8FDFF') },
    uSSSColor: { value: new THREE.Color('#1BE0CE') },
    uSunColor: { value: new THREE.Color('#FFF4DA') },

    // Interactive tactile click & sailboat wake ripples
    uRipples: { value: ripples },
  };

  const material = new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms,
    vertexShader: /* glsl */ `
      precision highp float;
      ${COMMON_NOISE_GLSL}

      #define MAX_WAVES 24
      uniform float uTime;
      uniform vec2  uWindDir;
      uniform float uWaveCount;
      uniform float uBaseFreq;
      uniform float uAmplitude;
      uniform float uChoppy;
      uniform float uDirSpread;
      uniform float uFreqMul;
      uniform float uAmpMul;
      uniform float uSpeed;

      varying vec3  vWorldPos;
      varying vec3  vNormal;
      varying float vFold;
      varying float vHeight;
      varying float vViewZ;

      void main() {
        vec3 worldPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vec2 pos = worldPos.xz;
        float distAtten = 1.0 - smoothstep(24.0, 96.0, length(pos));

        vec3 disp = vec3(0.0);
        vec3 nrm  = vec3(0.0, 1.0, 0.0);
        float jxx = 1.0, jzz = 1.0, jxz = 0.0;

        float baseAngle = atan(uWindDir.y, uWindDir.x);
        float freq = uBaseFreq;
        float amp  = uAmplitude * distAtten;
        int count  = int(uWaveCount);

        for (int i = 0; i < MAX_WAVES; i++) {
          if (i >= count) break;
          float fi = float(i);
          float r0 = hash21(vec2(fi, 1.7));
          float r1 = hash21(vec2(fi, 9.1));

          float angle = baseAngle + (r0 * 2.0 - 1.0) * uDirSpread;
          vec2 d = vec2(cos(angle), sin(angle));

          float w = freq;
          float A = amp;
          float phase = sqrt(9.81 * w) * uSpeed;
          float Q = uChoppy / max(w * A * uWaveCount, 0.001);

          float arg = w * dot(d, pos) + uTime * phase + r1 * 6.2831853;
          float s = sin(arg);
          float c = cos(arg);
          float WA = w * A;

          disp.x += Q * A * d.x * c;
          disp.z += Q * A * d.y * c;
          disp.y += A * s;

          nrm.x -= d.x * WA * c;
          nrm.z -= d.y * WA * c;
          nrm.y -= Q * WA * s;

          jxx -= Q * d.x * d.x * WA * s;
          jzz -= Q * d.y * d.y * WA * s;
          jxz -= Q * d.x * d.y * WA * s;

          freq *= uFreqMul;
          amp  *= uAmpMul;
        }

        vec3 displaced = worldPos + disp;
        vWorldPos = displaced;
        vNormal   = normalize(nrm);
        vHeight   = disp.y;
        vFold     = jxx * jzz - jxz * jxz;

        vec4 viewPos = viewMatrix * vec4(displaced, 1.0);
        vViewZ = viewPos.z;
        gl_Position = projectionMatrix * viewPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      #include <packing>

      uniform float uTime;
      uniform vec3  uSunDir;
      uniform vec2  uWindDir;
      uniform sampler2D uEnvMap;
      uniform float uEnvRotY;
      uniform float uSkyGain;

      uniform vec2  uResolution;
      uniform sampler2D uRefractionTex;
      uniform sampler2D uDepthTex;
      uniform float uNear;
      uniform float uFar;
      uniform mat4  uProjMatrix;

      uniform float uRefractStrength;
      uniform float uDetailScale;
      uniform float uDetailStrength;
      uniform float uClarity;
      uniform float uDepthFalloff;
      uniform float uSSSStrength;
      uniform float uSSRStrength;
      uniform float uSunGlitter;
      uniform float uRoughness;

      uniform float uShoreFoamWidth;
      uniform float uFoamCoverage;
      uniform float uFoamEdge;
      uniform float uFoamOpacity;

      uniform vec3  uDeepColor;
      uniform vec3  uShallowColor;
      uniform vec3  uFoamColor;
      uniform vec3  uSSSColor;
      uniform vec3  uSunColor;
      uniform vec4  uRipples[6];

      varying vec3  vWorldPos;
      varying vec3  vNormal;
      varying float vFold;
      varying float vHeight;
      varying float vViewZ;

      ${COMMON_NOISE_GLSL}

      // Physical Beer-Lambert optical absorption (red dies fast -> luminous turquoise shallows -> deep blue)
      const vec3 ABSORB = vec3(1.18, 0.25, 0.11);

      // 6-octave analytic-gradient ripple normal (zero tiling, super liquid!)
      vec3 detailNormal(vec2 p, float t, float strength) {
        vec2 g = vec2(0.0);
        float amp = 1.0;
        mat2 m = mat2(1.7, 1.1, -1.1, 1.7);
        vec2 flow = uWindDir * t * 0.45;
        for (int i = 0; i < 5; i++) {
          vec3 n = noised(p + flow);
          g += amp * n.yz;
          p = m * p;
          flow = -flow * 0.85;
          amp *= 0.55;
        }
        return normalize(vec3(-g.x, 1.0 / max(strength, 0.001), -g.y));
      }

      float fresnelSchlick(float cosTheta, float f0) {
        return f0 + (1.0 - f0) * pow(clamp(1.0 - cosTheta, 0.0001, 1.0), 5.0);
      }

      float dGGX(float NoH, float a) {
        float a2 = a * a;
        float d = (NoH * a2 - NoH) * NoH + 1.0;
        return a2 / max(3.14159265 * d * d, 0.00001);
      }

      float sceneEyeDepth(vec2 uv) {
        float d = texture2D(uDepthTex, uv).x;
        return -perspectiveDepthToViewZ(d, uNear, uFar);
      }

      // Real-time Screen-Space Reflection marching through pre-water color+depth buffer
      // Mirrors EVERY 3D island, lighthouse, cottage, tree & sailboat onto the rippling waves!
      #define SSR_STEPS ${IS_MOBILE_OR_TOUCH ? 18 : 28}
      vec4 traceSSR(vec3 ro, vec3 rd) {
        float stepLen = 0.28;
        float prevDiff = -1.0;
        vec2 prevUV = vec2(0.0);
        for (int i = 1; i <= SSR_STEPS; i++) {
          vec3 p = ro + rd * (stepLen * float(i));
          vec4 clip = uProjMatrix * viewMatrix * vec4(p, 1.0);
          if (clip.w <= 0.0) break;
          vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
          float sceneEye = sceneEyeDepth(uv);
          float rayEye = -(viewMatrix * vec4(p, 1.0)).z;
          float diff = rayEye - sceneEye;
          if (diff > 0.0 && diff < 1.6 && sceneEye < uFar * 0.88) {
            float t = prevDiff < 0.0 ? 1.0 : (-prevDiff / max(diff - prevDiff, 0.0001));
            vec2 hitUV = mix(prevUV, uv, clamp(t, 0.0, 1.0));
            vec2 edge = smoothstep(0.0, 0.12, hitUV) * smoothstep(0.0, 0.12, 1.0 - hitUV);
            float conf = edge.x * edge.y * (1.0 - float(i) / float(SSR_STEPS) * 0.42);
            return vec4(texture2D(uRefractionTex, hitUV).rgb, conf);
          }
          prevDiff = diff;
          prevUV = uv;
          stepLen *= 1.07;
        }
        return vec4(0.0);
      }

      void main() {
        vec3 sunDir = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float sunElev = clamp(sunDir.y, 0.08, 1.0);
        float dist = length(cameraPosition - vWorldPos);
        vec2 screenUV = gl_FragCoord.xy / uResolution;

        // 1. Base Gerstner normal + 3 scrolling detail ripple cascades (coarse -> capillary)
        vec3 N = normalize(vNormal);
        float detFade = exp(-dist * 0.022);
        vec3 dN1 = detailNormal(vWorldPos.xz * uDetailScale, uTime, 1.0);
        vec3 dN2 = detailNormal(vWorldPos.xz * uDetailScale * 3.4 + 11.0, uTime * 1.32, 1.0);
        vec3 dN3 = detailNormal(vWorldPos.xz * uDetailScale * 9.5 + 29.0, uTime * 1.85, 1.0);
        vec2 dsum = dN1.xz * uDetailStrength
                  + dN2.xz * uDetailStrength * 0.52 * mix(0.32, 1.0, detFade)
                  + dN3.xz * uDetailStrength * 0.28 * detFade;

        // Layer interactive tactile click & sailboat wake ripples directly onto the wave normals!
        float tapFoam = 0.0;
        for (int i = 0; i < 6; i++) {
          vec4 rip = uRipples[i];
          float age = uTime - rip.z;
          if (age > 0.0 && age < 2.6 && rip.w > 0.01) {
            float t = age / 2.6;
            float radius = 0.14 + t * (3.5 + rip.w * 1.3);
            vec2 toP = vWorldPos.xz - rip.xy;
            float d = length(toP);
            float band = d - radius;
            float env = exp(-band * band * 18.0) * (1.0 - t) * (1.0 - t) * rip.w;
            if (d > 0.001) {
              dsum += normalize(toP) * sin(band * 18.0) * env * 0.34;
            }
            float ring = smoothstep(0.085, 0.01, abs(band)) * (1.0 - t) * (1.0 - t) * min(1.0, rip.w);
            tapFoam = max(tapFoam, ring);
          }
        }

        N = normalize(vec3(N.x + dsum.x, max(N.y, 0.2), N.z + dsum.y));
        if (dot(N, V) < 0.0) N = normalize(vec3(N.x, abs(N.y), N.z));

        // 2. Real Photographed Poly Haven HDRI Sky Reflection + Screen-Space Island Reflections (SSR)
        vec3 spk = detailNormal(vWorldPos.xz * uDetailScale * 13.0, uTime * 2.2, 1.0);
        vec3 Nr = normalize(N + vec3(spk.x, 0.0, spk.z) * uSunGlitter * detFade);
        vec3 R = reflect(-V, Nr);
        vec3 Rsky = vec3(R.x, max(abs(R.y), 0.015), R.z);
        vec3 reflection = texture2D(uEnvMap, sampleEquirectUv(Rsky, uEnvRotY)).rgb * uSkyGain;

        if (uSSRStrength > 0.001 && dist < 44.0) {
          vec4 s = traceSSR(vWorldPos, R);
          reflection = mix(reflection, s.rgb, clamp(s.a, 0.0, 1.0) * uSSRStrength);
        }

        float fres = fresnelSchlick(max(dot(N, V), 0.0), 0.024);

        // 3. Hardware Depth-Buffer Refraction + Beer-Lambert Tropical Depth Absorption!
        float waterEye = -vViewZ;
        vec2 rUV = clamp(screenUV + N.xz * uRefractStrength, vec2(0.001), vec2(0.999));
        float sceneEye = sceneEyeDepth(rUV);
        if (sceneEye < waterEye) {
          rUV = screenUV;
          sceneEye = sceneEyeDepth(rUV);
        }
        float thickness = max(sceneEye - waterEye, 0.0);

        vec3 sceneCol = texture2D(uRefractionTex, rUV).rgb;
        vec3 T = exp(-(ABSORB / uClarity) * thickness);
        vec3 waterCol = mix(uShallowColor, uDeepColor, 1.0 - exp(-thickness * uDepthFalloff));
        waterCol *= 0.62 + 0.45 * sunElev;
        vec3 transmitted = sceneCol * T + waterCol * (1.0 - T);

        vec3 color = mix(transmitted, reflection, fres);

        // 4. Subsurface Scattering (SSS): warm sunlit turquoise glowing through backlit wave crests!
        float back  = pow(max(dot(V, -sunDir), 0.0001), 3.6);
        float crest = smoothstep(0.01, 0.14, vHeight) * max(N.y, 0.0);
        color += uSSSColor * back * crest * (0.45 + 0.55 * sunElev) * uSSSStrength;

        // 5. Physical GGX Sun Specular Glints (micro-roughness glitter river across the sea!)
        vec3 H = normalize(V + sunDir);
        float rough = clamp(uRoughness + (1.0 - detFade) * 0.08, 0.025, 0.5);
        float D = dGGX(max(dot(N, H), 0.0), rough * rough);
        float fh = fresnelSchlick(max(dot(H, V), 0.0), 0.024);
        float sunNoL = max(dot(N, sunDir), 0.0);
        color += uSunColor * D * fh * sunNoL * 2.2 * (0.45 + 0.65 * sunElev);

        // 6. Layered Feathered Coastal Foam (exact hardware shoreline depth + wind-aligned streaks!)
        float shore = smoothstep(uShoreFoamWidth, 0.04, thickness);
        float sTex = fbm(vWorldPos.xz * 2.1 - uWindDir * uTime * 0.55, 4);
        float shoreFoam = shore * smoothstep(0.16, 0.56, sTex);

        // Gentle rhythmic animated surf ring hugging shallow beaches
        float surfPhase = fract(thickness * 3.2 - uTime * 0.36 + sTex * 0.3);
        float surfCurl = smoothstep(0.14, 0.02, abs(surfPhase - 0.5)) *
                         smoothstep(0.02, 0.14, thickness) *
                         (1.0 - smoothstep(0.32, 0.72, thickness));

        float breakE = smoothstep(0.32, -0.1, vFold) * 0.65;
        float energy = clamp((breakE + shoreFoam * 1.15 + surfCurl * 0.55 + tapFoam * 1.1) * uFoamCoverage, 0.0, 1.25);

        vec2 fp = vWorldPos.xz;
        vec2 flow = uWindDir * uTime * 0.32;
        vec2 wperp = vec2(-uWindDir.y, uWindDir.x);
        vec2 sp = vec2(dot(fp, uWindDir), dot(fp, wperp) * 2.6);
        float tCoarse = fbm(sp * 0.95 + flow, 4);
        float tMid    = fbm(fp * 2.8 - flow * 1.3, 3);
        float tFine   = fbm(fp * 6.5 + flow * 0.7, 3);
        float fTex    = tCoarse * 0.55 + tMid * 0.30 + tFine * 0.15;

        float thr  = 1.0 - clamp(energy, 0.0, 1.0);
        float foam = smoothstep(thr - uFoamEdge, thr + uFoamEdge, fTex);
        foam *= smoothstep(0.0, 0.1, energy);
        foam = max(foam, smoothstep(0.62, 0.92, tMid) * smoothstep(0.45, 0.95, shoreFoam + tapFoam));

        float bubbles = 0.78 + 0.28 * fbm(fp * 9.0 - flow, 3);
        float foamLight = 0.62 + 0.45 * max(dot(N, sunDir), 0.0);
        vec3 foamCol = uFoamColor * bubbles * foamLight;
        float density = smoothstep(0.06, 0.72, foam);
        foamCol = mix(mix(color, uFoamColor, 0.45), foamCol, density);
        color = mix(color, foamCol, clamp(foam, 0.0, 1.0) * uFoamOpacity);

        // 7. Seamless Atmospheric Horizon Blend directly into the Real Photographed HDRI Horizon!
        vec3 horizonDir = normalize(vec3(-V.x, 0.012, -V.z));
        vec3 fogCol = min(texture2D(uEnvMap, sampleEquirectUv(horizonDir, uEnvRotY)).rgb * uSkyGain, vec3(1.85));
        float fogAmt = smoothstep(32.0, 118.0, dist);
        color = mix(color, fogCol, fogAmt);

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  const geo = createRadialOceanGeometry();
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;

  const setSky = (tex: THREE.DataTexture, rotY: number, gain: number, nextSun: THREE.Vector3): void => {
    uniforms.uEnvMap.value = tex;
    uniforms.uEnvRotY.value = rotY;
    uniforms.uSkyGain.value = gain;
    uniforms.uSunDir.value.copy(nextSun);
  };

  const setThemeColors = (isSunset: boolean): void => {
    if (isSunset) {
      uniforms.uDeepColor.value.set('#071B32');
      uniforms.uShallowColor.value.set('#2A8C8D');
      uniforms.uFoamColor.value.set('#FFEBDA');
      uniforms.uSSSColor.value.set('#28B8A8');
      uniforms.uSunColor.value.set('#FFBE73');
      uniforms.uSunGlitter.value = 0.56;
      uniforms.uRoughness.value = 0.085;
      uniforms.uSSSStrength.value = 0.58;
      uniforms.uClarity.value = 1.1;
    } else {
      uniforms.uDeepColor.value.set('#042B49');
      uniforms.uShallowColor.value.set('#27C8BE');
      uniforms.uFoamColor.value.set('#F8FDFF');
      uniforms.uSSSColor.value.set('#1BE0CE');
      uniforms.uSunColor.value.set('#FFF4DA');
      uniforms.uSunGlitter.value = 0.34;
      uniforms.uRoughness.value = 0.068;
      uniforms.uSSSStrength.value = 0.45;
      uniforms.uClarity.value = 1.28;
    }
  };

  return {
    mesh,
    uniforms,
    setSky,
    setThemeColors,
    setResolution: (w: number, h: number) => {
      uniforms.uResolution.value.set(w, h);
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}
