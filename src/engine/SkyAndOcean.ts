import * as THREE from 'three';
import type { StudioPalette } from '../data/palettes';
import { IS_MOBILE_OR_TOUCH } from './perf';

export const BATHYMETRY_HALF_EXTENT = 14.5; // covers [-14.5, +14.5] for ultra-crisp 5cm coastline resolution
export const BATHYMETRY_MIN_H = -2.0;
export const BATHYMETRY_MAX_H = 2.6;

/* ============================================================================
   SHARED GLSL: NOISE, VORONOI, PHYSICAL ATMOSPHERIC SKY & VOLUMETRIC CLOUDS
   (Shared identically by the Sky Dome, PMREM IBL & Ocean Fresnel Reflections!)
   ============================================================================ */
const SKY_AND_NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

float fbm5(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(11.4, 23.8);
    a *= 0.5;
  }
  return v;
}

// Domain-warped billowy cumulus cloud density on planetary dome
float cumulusDensity(vec2 uv, float t) {
  vec2 drift = vec2(t * 0.014, t * 0.0045);
  vec2 q = uv + drift;
  float warp = fbm4(q * 0.55 + vec2(3.1, 7.4));
  float base = fbm5(q * 0.92 + vec2(warp * 0.65, -warp * 0.45));
  float billow = fbm4(q * 2.25 - drift * 0.6);
  float d = base * 0.78 + billow * 0.26;
  return smoothstep(0.46, 0.77, d);
}

// Delicate high-altitude wispy cirrus streaks
float cirrusDensity(vec2 uv, float t) {
  vec2 p = uv * vec2(0.42, 1.35) + vec2(t * 0.008, -t * 0.002);
  float w = fbm4(p * 1.4);
  float streak = fbm4(p * 2.1 + vec2(w * 1.35, -w * 0.5));
  return smoothstep(0.54, 0.84, streak);
}

/**
 * Evaluates physical-inspired Rayleigh/Mie coastal sky + backlit volumetric cumulus clouds
 * + high cirrus + radiant sun corona + twilight stars/crescent moon.
 * Used identically for the Sky Dome AND Ocean Reflections!
 */
vec3 evaluateCoastalSky(
  vec3 dir,
  vec3 sunDir,
  vec3 zenithCol,
  vec3 midCol,
  vec3 horizonCol,
  vec3 sunCol,
  vec3 cloudLitCol,
  vec3 cloudShadowCol,
  float time,
  float isSunset,
  bool includeStarsAndDisc
) {
  vec3 d = normalize(dir);
  vec3 s = normalize(sunDir);
  float y = max(d.y, 0.0);

  // 1. Atmospheric optical-depth horizon scattering curve
  float horizonCurve = pow(max(1.0 - y, 0.0001), 3.6);
  float midCurve = smoothstep(0.0, 0.42, y);
  float zenithCurve = smoothstep(0.18, 0.88, y);

  vec3 sky = mix(horizonCol, midCol, midCurve);
  sky = mix(sky, zenithCol, zenithCurve);

  // Warm sunlit horizon scatter belt (gives that luminous coastal air feel)
  float sunAzimuth = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z) + vec3(0.0001)), normalize(vec3(s.x, 0.0, s.z) + vec3(0.0001))));
  vec3 warmHorizonGlow = mix(horizonCol, sunCol, isSunset > 0.5 ? 0.78 : 0.34);
  sky = mix(sky, warmHorizonGlow, horizonCurve * (0.38 + 0.55 * pow(max(sunAzimuth, 0.0001), 2.2)));

  // Extra rose-violet twilight band at mid-low elevation during Golden Dusk
  if (isSunset > 0.5) {
    float tb = (y - 0.16) * 5.2;
    float twilightBand = exp(-(tb * tb));
    sky += vec3(0.24, 0.09, 0.14) * twilightBand * (0.45 + 0.55 * sunAzimuth);
  }

  // 2. Mie forward-scattering solar aureole & sun disc
  float sunDot = max(0.0001, dot(d, s));
  float mieWide = pow(sunDot, 5.0) * (isSunset > 0.5 ? 0.48 : 0.24);
  float mieTight = pow(sunDot, 36.0) * (isSunset > 0.5 ? 0.68 : 0.36);
  float mieCore = pow(sunDot, 260.0) * (isSunset > 0.5 ? 1.15 : 0.75);
  sky += sunCol * (mieWide + mieTight + mieCore);

  if (includeStarsAndDisc) {
    float disc = smoothstep(0.9974, 0.9991, sunDot);
    sky += sunCol * disc * (isSunset > 0.5 ? 2.1 : 1.75);

    // Subtle crisp twilight stars & soft crescent moon opposite the sunset
    if (isSunset > 0.5 && y > 0.14) {
      vec2 starUv = d.xz / (y + 0.35) * 85.0;
      vec2 sid = floor(starUv);
      vec2 sf = fract(starUv) - 0.5;
      float rnd = hash21(sid);
      if (rnd > 0.978) {
        vec2 off = (hash22(sid) - 0.5) * 0.62;
        float dist = length(sf - off);
        float twinkle = 0.65 + 0.35 * sin(time * (2.2 + rnd * 4.0) + rnd * 60.0);
        float star = smoothstep(0.11, 0.015, dist) * twinkle * smoothstep(0.14, 0.52, y);
        sky += vec3(0.95, 0.92, 1.0) * star * 1.15;
      }

      // Delicate glowing crescent moon high opposite the setting sun
      vec3 moonDir = normalize(vec3(-s.x * 0.85, 0.54, -s.z * 0.75));
      float mDot = dot(d, moonDir);
      if (mDot > 0.9985) {
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
        vec3 up = cross(moonDir, right);
        vec2 mp = vec2(dot(d - moonDir, right), dot(d - moonDir, up)) * 42.0;
        float disk = smoothstep(1.0, 0.82, length(mp));
        float bite = smoothstep(0.88, 0.68, length(mp - vec2(0.42, 0.18)));
        float crescent = clamp(disk - bite, 0.0, 1.0);
        sky += vec3(1.0, 0.95, 0.84) * crescent * 1.45;
      }
    }
  }

  // 3. Curved planetary cloud shell (high cirrus + directional-lit billowy cumulus!)
  if (d.y > 0.012) {
    // Curved earth-shell projection prevents clouds from stretching infinitely at the horizon
    float shellT = 1.0 / (d.y + 0.135);
    vec2 cloudUv = d.xz * shellT * 0.72;
    float horizonFade = smoothstep(0.015, 0.21, d.y);

    if (includeStarsAndDisc) {
      // Full-craft sky dome: upper cirrus wisps + 2-tap directional sun-marched volumetric cumulus!
      float cir = cirrusDensity(cloudUv * 1.25, time) * horizonFade * smoothstep(0.06, 0.34, d.y);
      vec3 cirCol = mix(cloudLitCol, sunCol, isSunset > 0.5 ? 0.52 : 0.22);
      sky = mix(sky, cirCol, cir * (isSunset > 0.5 ? 0.34 : 0.26));

      float dens = cumulusDensity(cloudUv, time);
      if (dens > 0.005) {
        vec2 sunStep = normalize(s.xz + vec2(0.0001)) * 0.14;
        float densTowardSun = cumulusDensity(cloudUv + sunStep, time);
        float densFarSun = cumulusDensity(cloudUv + sunStep * 2.4, time);

        float opticalDepth = densTowardSun * 0.72 + densFarSun * 0.45;
        float directLight = exp(-opticalDepth * 2.15);
        float silverLining = pow(sunDot, 5.5) * (1.0 - dens * 0.62) * (isSunset > 0.5 ? 1.35 : 0.85);
        float powder = 1.0 - exp(-dens * 3.5);

        vec3 cloudBase = mix(cloudShadowCol, cloudLitCol, clamp(directLight * 1.28 + 0.14, 0.0, 1.0));
        cloudBase += sunCol * silverLining * powder * 0.72;

        if (isSunset > 0.5) {
          cloudBase += vec3(0.95, 0.42, 0.24) * pow(max(sunAzimuth, 0.0001), 1.8) * (1.0 - directLight) * 0.36;
        }

        vec3 mistyCloud = mix(horizonCol, cloudBase, smoothstep(0.02, 0.26, d.y));
        float alpha = clamp(dens * horizonFade * 0.94, 0.0, 0.94);
        sky = mix(sky, mistyCloud, alpha);
      }
    } else {
      // Fast single-pass cloud reflection for rippling ocean water (60 FPS on mobile & desktop!)
      vec2 drift = vec2(time * 0.014, time * 0.0045);
      float reflDens = smoothstep(0.47, 0.76, fbm4((cloudUv + drift) * 0.92));
      vec3 reflCloud = mix(cloudShadowCol, cloudLitCol, 0.65 + 0.35 * sunAzimuth);
      reflCloud += sunCol * pow(sunDot, 5.0) * 0.45;
      sky = mix(sky, mix(horizonCol, reflCloud, smoothstep(0.02, 0.25, d.y)), reflDens * horizonFade * 0.78);
    }
  }

  return sky;
}
`;

/* ============================================================================
   SKY DOME + MATCHING DYNAMIC PMREM ENVIRONMENT
   ============================================================================ */
export interface SkySystem {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uZenith: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunCol: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uCloudLit: { value: THREE.Color };
    uCloudShadow: { value: THREE.Color };
    uIsSunset: { value: number };
  };
  updatePalette: (pal: StudioPalette) => void;
  dispose: () => void;
}

export function createAtmosphericSky(pal: StudioPalette): SkySystem {
  const uniforms = {
    uTime: { value: 0 },
    uZenith: { value: new THREE.Color(pal.skyZenith) },
    uMid: { value: new THREE.Color(pal.skyMid) },
    uHorizon: { value: new THREE.Color(pal.skyHorizon) },
    uSunCol: { value: new THREE.Color(pal.sunColor) },
    uSunDir: { value: new THREE.Vector3(...pal.sunDir).normalize() },
    uCloudLit: { value: new THREE.Color(pal.cloudTop) },
    uCloudShadow: { value: new THREE.Color(pal.cloudShadow) },
    uIsSunset: { value: pal.isDark ? 1.0 : 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunCol;
      uniform vec3 uSunDir;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudShadow;
      uniform float uIsSunset;
      varying vec3 vDir;

      ${SKY_AND_NOISE_GLSL}

      void main() {
        vec3 col = evaluateCoastalSky(
          vDir, uSunDir, uZenith, uMid, uHorizon, uSunCol,
          uCloudLit, uCloudShadow, uTime, uIsSunset, true
        );
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const geo = new THREE.SphereGeometry(125, 40, 24);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const updatePalette = (next: StudioPalette): void => {
    uniforms.uZenith.value.set(next.skyZenith);
    uniforms.uMid.value.set(next.skyMid);
    uniforms.uHorizon.value.set(next.skyHorizon);
    uniforms.uSunCol.value.set(next.sunColor);
    uniforms.uSunDir.value.set(...next.sunDir).normalize();
    uniforms.uCloudLit.value.set(next.cloudTop);
    uniforms.uCloudShadow.value.set(next.cloudShadow);
    uniforms.uIsSunset.value = next.isDark ? 1.0 : 0.0;
  };

  return {
    mesh,
    uniforms,
    updatePalette,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** Generates matching PMREM HDR IBL texture from the exact same coastal sky shader */
export function buildCoastalEnvironment(renderer: THREE.WebGLRenderer, pal: StudioPalette): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const sky = createAtmosphericSky(pal);
  envScene.add(sky.mesh);

  // Subtle turquoise ocean bounce hemisphere underneath so shiny surfaces reflect sea color below
  const floorGeo = new THREE.SphereGeometry(118, 20, 12, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
  const floorMat = new THREE.MeshBasicMaterial({ color: pal.oceanMid, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(floorGeo, floorMat));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  sky.dispose();
  floorGeo.dispose();
  floorMat.dispose();
  return rt;
}

/* ============================================================================
   EXACT ARCHIPELAGO BATHYMETRY TEXTURE (512x512 RGBA8 — 100% GPU COMPATIBLE!)
   ============================================================================ */
export interface IslandBathymetrySource {
  worldX: number;
  worldZ: number;
  maxRadius: number;
  sampleHeight: (localX: number, localZ: number) => number;
}

/**
 * Bakes exact terrain elevation of every island + islet into a 512x512 hardware-filtered texture:
 * - R: exact terrain height mapped [-2.0, +2.6] -> [0, 255]
 * - G: wide reef/shoal shelf factor (smooth blurred proximity to islands for lush turquoise lagoons)
 */
export function createBathymetryTexture(sources: IslandBathymetrySource[]): THREE.DataTexture {
  const size = IS_MOBILE_OR_TOUCH ? 256 : 512;
  const data = new Uint8Array(size * size * 4);
  const span = BATHYMETRY_HALF_EXTENT * 2;
  const heightRange = BATHYMETRY_MAX_H - BATHYMETRY_MIN_H;

  for (let iz = 0; iz < size; iz++) {
    const wz = -BATHYMETRY_HALF_EXTENT + ((iz + 0.5) / size) * span;
    for (let ix = 0; ix < size; ix++) {
      const wx = -BATHYMETRY_HALF_EXTENT + ((ix + 0.5) / size) * span;

      let bestH = BATHYMETRY_MIN_H;
      let reefShelf = 0;

      for (let s = 0; s < sources.length; s++) {
        const src = sources[s];
        const lx = wx - src.worldX;
        const lz = wz - src.worldZ;
        const dist = Math.hypot(lx, lz);

        if (dist < src.maxRadius * 1.38) {
          const h = src.sampleHeight(lx, lz);
          if (h > bestH) bestH = h;
        }
        // Wide luminous coastal reef/shoal falloff around each island & cove
        const reefT = Math.max(0, 1 - Math.max(0, dist - src.maxRadius * 0.72) / (src.maxRadius * 1.55));
        if (reefT > reefShelf) reefShelf = reefT;
      }

      const hNorm = THREE.MathUtils.clamp((bestH - BATHYMETRY_MIN_H) / heightRange, 0, 1);
      const idx = (iz * size + ix) * 4;
      data[idx] = Math.round(hNorm * 255);
      data[idx + 1] = Math.round(THREE.MathUtils.clamp(reefShelf * reefShelf, 0, 1) * 255);
      data[idx + 2] = 0;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* ============================================================================
   NON-UNIFORM RADIAL OCEAN MESH (ULTRA-DENSE NEAR ISLANDS, WIDE TO HORIZON)
   ============================================================================ */
function createConcentratedOceanGeometry(): THREE.BufferGeometry {
  const segs = IS_MOBILE_OR_TOUCH ? 96 : 168;
  const geo = new THREE.PlaneGeometry(2, 2, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i); // [-1, 1]
    const uz = pos.getZ(i); // [-1, 1]
    // Cubic-blended non-uniform stretch: tight ~0.22u vertex spacing around islands, sweeping to ±115u horizon!
    const wx = ux * (20.0 + 95.0 * ux * ux);
    const wz = uz * (20.0 + 95.0 * uz * uz);
    pos.setXYZ(i, wx, 0, wz);
  }
  geo.computeBoundingSphere();
  return geo;
}

/* ============================================================================
   AAA STYLIZED COASTAL OCEAN SHADER
   - 5 Directional Gerstner Trochoidal Swells
   - Exact Bathymetry Depth -> True Crystal-Clear Transparent Shallows + Beer-Lambert Absorption
   - Dual-Layer Voronoi Caustic Webs on Submerged Golden Sandbars
   - Exact Coastline-Hugging Cellular Sea-Foam Lace & Breaking Shore Wash
   - Subsurface Backlit Turquoise Wave Crest Translucency (SSS!)
   - True Sky + Backlit Cloud + Sun Corona Fresnel Reflection
   - Dynamic Silhouette Island Contact Shadows + Interactive Dispersive Ripples
   ============================================================================ */
export interface OceanSystem {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uBathymetry: { value: THREE.DataTexture };
    uDeep: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uShallow: { value: THREE.Color };
    uSssColor: { value: THREE.Color };
    uFoam: { value: THREE.Color };
    uSpec: { value: THREE.Color };
    uZenith: { value: THREE.Color };
    uSkyMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunCol: { value: THREE.Color };
    uCloudLit: { value: THREE.Color };
    uCloudShadow: { value: THREE.Color };
    uFog: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uIsSunset: { value: number };
    uRipples: { value: THREE.Vector4[] };
  };
  updatePalette: (pal: StudioPalette) => void;
  dispose: () => void;
}

export function createCoastalOcean(
  pal: StudioPalette,
  bathymetry: THREE.DataTexture,
  ripples: THREE.Vector4[],
): OceanSystem {
  const uniforms = {
    uTime: { value: 0 },
    uBathymetry: { value: bathymetry },
    uDeep: { value: new THREE.Color(pal.oceanDeep) },
    uMid: { value: new THREE.Color(pal.oceanMid) },
    uShallow: { value: new THREE.Color(pal.oceanShallow) },
    uSssColor: { value: new THREE.Color(pal.isDark ? '#27A59D' : '#32F0D4') },
    uFoam: { value: new THREE.Color(pal.oceanFoam) },
    uSpec: { value: new THREE.Color(pal.oceanSpecColor) },
    uZenith: { value: new THREE.Color(pal.skyZenith) },
    uSkyMid: { value: new THREE.Color(pal.skyMid) },
    uHorizon: { value: new THREE.Color(pal.skyHorizon) },
    uSunCol: { value: new THREE.Color(pal.sunColor) },
    uCloudLit: { value: new THREE.Color(pal.cloudTop) },
    uCloudShadow: { value: new THREE.Color(pal.cloudShadow) },
    uFog: { value: new THREE.Color(pal.fogColor) },
    uSunDir: { value: new THREE.Vector3(...pal.sunDir).normalize() },
    uIsSunset: { value: pal.isDark ? 1.0 : 0.0 },
    uRipples: { value: ripples },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uBathymetry;

      varying vec3 vWorldPos;
      varying float vWaveCrest;
      varying vec3 vGerstnerNormal;

      // Single Gerstner trochoidal wave (pinches crests sharply & widens troughs)
      void addGerstner(
        vec2 p, vec2 dir, float steepness, float wavelength, float speed, float t,
        inout vec3 disp, inout vec3 tangent, inout vec3 binormal
      ) {
        vec2 d = normalize(dir);
        float k = 6.2831853 / wavelength;
        float f = k * (dot(d, p) - speed * t);
        float a = steepness / k;

        float cf = cos(f);
        float sf = sin(f);

        disp.x += d.x * (a * cf);
        disp.y += a * sf;
        disp.z += d.y * (a * cf);

        tangent += vec3(
          -d.x * d.x * (steepness * sf),
          d.x * (steepness * cf),
          -d.x * d.y * (steepness * sf)
        );
        binormal += vec3(
          -d.x * d.y * (steepness * sf),
          d.y * (steepness * cf),
          -d.y * d.y * (steepness * sf)
        );
      }

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 xz = wp.xz;

        // Dampen swell slightly right at the sandy beach edge & far horizon
        vec2 bathyUv = (xz / ${BATHYMETRY_HALF_EXTENT.toFixed(1)}) * 0.5 + 0.5;
        float insideMap = step(0.0, bathyUv.x) * step(bathyUv.x, 1.0) * step(0.0, bathyUv.y) * step(bathyUv.y, 1.0);
        float bedH = mix(${BATHYMETRY_MIN_H.toFixed(2)}, ${BATHYMETRY_MAX_H.toFixed(2)}, texture2D(uBathymetry, clamp(bathyUv, 0.0, 1.0)).r);
        float approxDepth = insideMap > 0.5 ? max(0.0, -bedH) : 2.5;
        float shoreDamp = mix(0.28, 1.0, smoothstep(0.0, 0.95, approxDepth));
        float distFade = 1.0 - smoothstep(26.0, 92.0, length(xz));
        float ampScale = shoreDamp * distFade;

        vec3 disp = vec3(0.0);
        vec3 tangent = vec3(1.0, 0.0, 0.0);
        vec3 binormal = vec3(0.0, 0.0, 1.0);

        addGerstner(xz, vec2(0.86, 0.51),  0.075 * ampScale, 9.2, 1.55, uTime, disp, tangent, binormal);
        addGerstner(xz, vec2(-0.55, 0.83), 0.062 * ampScale, 6.4, 1.32, uTime, disp, tangent, binormal);
        addGerstner(xz, vec2(0.32, -0.94), 0.048 * ampScale, 4.1, 1.18, uTime, disp, tangent, binormal);
        addGerstner(xz, vec2(-0.91, -0.41),0.036 * ampScale, 2.7, 1.05, uTime, disp, tangent, binormal);
        addGerstner(xz, vec2(0.74, -0.67), 0.024 * ampScale, 1.8, 0.92, uTime, disp, tangent, binormal);

        wp.xyz += disp;
        vWorldPos = wp.xyz;
        vWaveCrest = clamp(disp.y * 5.2 + 0.38, 0.0, 1.0);
        vGerstnerNormal = normalize(cross(binormal, tangent));

        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uBathymetry;
      uniform vec3 uDeep;
      uniform vec3 uMid;
      uniform vec3 uShallow;
      uniform vec3 uSssColor;
      uniform vec3 uFoam;
      uniform vec3 uSpec;
      uniform vec3 uZenith;
      uniform vec3 uSkyMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunCol;
      uniform vec3 uCloudLit;
      uniform vec3 uCloudShadow;
      uniform vec3 uFog;
      uniform vec3 uSunDir;
      uniform float uIsSunset;
      uniform vec4 uRipples[6];

      varying vec3 vWorldPos;
      varying float vWaveCrest;
      varying vec3 vGerstnerNormal;

      ${SKY_AND_NOISE_GLSL}

      // Crisp cellular Voronoi edge metric for sunlit underwater caustics & lacy sea-foam webs!
      float voronoiEdge(vec2 x, float t) {
        vec2 n = floor(x);
        vec2 f = fract(x);
        float md = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash22(n + g);
            o = 0.5 + 0.44 * sin(t + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) {
              md2 = md;
              md = d;
            } else if (d < md2) {
              md2 = d;
            }
          }
        }
        return sqrt(md2) - sqrt(md);
      }

      // Multi-octave liquid micro-ripple surface height for crisp animated water facets
      float rippleDetail(vec2 p, float t) {
        vec2 a = p * 1.15 + vec2(t * 0.42, t * 0.24);
        vec2 b = p * 2.15 + vec2(-t * 0.34, t * 0.52);
        vec2 c = p * 4.20 + vec2(t * 0.65, -t * 0.48);
        return vnoise(a) * 0.52 + vnoise(b) * 0.32 + vnoise(c) * 0.16;
      }

      // Sample exact seabed height & coastal reef shelf from baked bathymetry texture
      vec2 sampleBathy(vec2 xz) {
        vec2 uv = (xz / ${BATHYMETRY_HALF_EXTENT.toFixed(1)}) * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
          return vec2(${BATHYMETRY_MIN_H.toFixed(2)}, 0.0);
        }
        vec4 s = texture2D(uBathymetry, uv);
        float h = mix(${BATHYMETRY_MIN_H.toFixed(2)}, ${BATHYMETRY_MAX_H.toFixed(2)}, s.r);
        return vec2(h, s.g);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float distFromCenter = length(p);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        // 1. Exact water column depth over the sculpted island seabed!
        vec2 bathy = sampleBathy(p);
        float seabedH = bathy.x;
        float reefShelf = bathy.y;
        float waterDepth = vWorldPos.y - seabedH;

        // Smooth shoreline feathering right where water meets dry beach sand
        if (waterDepth < -0.22) discard;
        float depthClamped = max(waterDepth, 0.0);

        // 2. High-frequency liquid ripple normal + interactive tap/sailboat dispersive ripples!
        float distDetailFade = 1.0 - smoothstep(18.0, 70.0, distFromCenter);
        float eps = 0.07;
        float rC = rippleDetail(p, uTime);
        float rX = rippleDetail(p + vec2(eps, 0.0), uTime);
        float rZ = rippleDetail(p + vec2(0.0, eps), uTime);
        vec2 microGrad = vec2(rX - rC, rZ - rC) / eps * (0.14 * distDetailFade);

        float rippleFoam = 0.0;
        for (int i = 0; i < 6; i++) {
          vec4 rip = uRipples[i];
          float age = uTime - rip.z;
          if (age > 0.0 && age < 2.6 && rip.w > 0.01) {
            float t = age / 2.6;
            float radius = 0.14 + t * (3.4 + rip.w * 1.4);
            vec2 toP = p - rip.xy;
            float d = length(toP);
            float band = d - radius;
            float env = exp(-band * band * 20.0) * (1.0 - t) * (1.0 - t) * rip.w;
            if (d > 0.001) {
              microGrad += normalize(toP) * sin(band * 18.0) * env * 0.42;
            }
            float ring = smoothstep(0.085, 0.01, abs(band)) * (1.0 - t) * (1.0 - t) * min(1.0, rip.w);
            rippleFoam = max(rippleFoam, ring);
          }
        }

        vec3 N = normalize(vGerstnerNormal + vec3(-microGrad.x, 0.0, -microGrad.y));
        vec3 H = normalize(L + V);

        // 3. True Beer-Lambert optical water depth color (crystal shallows -> turquoise -> cerulean -> cobalt)
        float shallowT = exp(-depthClamped * 1.85);
        float midT = exp(-depthClamped * 0.58);
        vec3 bodyCol = mix(uDeep, uMid, clamp(midT * 0.72 + reefShelf * 0.55 + (1.0 - smoothstep(5.0, 28.0, distFromCenter)) * 0.28, 0.0, 1.0));
        bodyCol = mix(bodyCol, uShallow, clamp(shallowT * 0.92 + reefShelf * 0.24, 0.0, 1.0));

        // 4. Shimmering dual-layer Voronoi underwater caustics on sunlit shallow reefs & sandbars!
        if (depthClamped < 1.9 && distDetailFade > 0.05) {
          vec2 refractP = p + N.xz * (depthClamped * 0.35);
          float c1 = 1.0 - smoothstep(0.0, 0.24, voronoiEdge(refractP * 1.35 + vec2(uTime * 0.16, uTime * 0.09), uTime * 1.35));
          float c2 = 1.0 - smoothstep(0.0, 0.28, voronoiEdge(refractP * 2.05 - vec2(uTime * 0.12, -uTime * 0.14), uTime * 1.15));
          float causticWeb = pow(clamp(c1 * 0.7 + c2 * 0.55, 0.0001, 1.0), 1.6);
          float causticMask = smoothstep(0.02, 0.22, depthClamped) * (1.0 - smoothstep(0.55, 1.85, depthClamped));
          vec3 causticTint = mix(uShallow, uSpec, 0.58);
          bodyCol += causticTint * causticWeb * causticMask * (uIsSunset > 0.5 ? 0.28 : 0.48) * distDetailFade;
        }

        // 5. Subsurface Scattering (SSS): sunlight glowing luminous turquoise through translucent wave crests!
        float sssBack = pow(clamp(dot(V, -L + N * 0.52), 0.0001, 1.0), 3.2);
        float ndl = max(0.0, dot(N, L));
        float sssUp = ndl * ndl * 0.22;
        float sssIntensity = (sssBack * 0.78 + sssUp) * (0.45 + vWaveCrest * 0.85) * (0.55 + shallowT * 0.55);
        bodyCol += uSssColor * sssIntensity * (uIsSunset > 0.5 ? 0.26 : 0.42);

        // 6. True Sky + Backlit Cloud + Sun Corona Fresnel Reflection!
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(max(1.0 - ndotv, 0.0001), 4.2);
        vec3 reflDir = reflect(-V, N);
        reflDir.y = max(reflDir.y, 0.025);
        vec3 skyRefl = evaluateCoastalSky(
          reflDir, L, uZenith, uSkyMid, uHorizon, uSunCol,
          uCloudLit, uCloudShadow, uTime, uIsSunset, false
        );

        vec3 waterCol = mix(bodyCol, skyRefl, clamp(fresnel * (uIsSunset > 0.5 ? 0.86 : 0.76), 0.0, 0.92));

        // 7. Dual-scale sun glitter path (silky broad sheen + sparkling HDR diamonds that bloom softly!)
        float ndh = max(0.0001, dot(N, H));
        float specSheen = pow(ndh, 48.0) * (uIsSunset > 0.5 ? 0.58 : 0.34);
        float specSparkle = pow(ndh, 260.0) * (uIsSunset > 0.5 ? 2.6 : 2.15);
        waterCol += uSpec * (specSheen + specSparkle) * (0.35 + 0.65 * distDetailFade);

        // 8. Exact-silhouette dynamic island water shadow (samples real bathymetry toward uSunDir!)
        vec2 sunStepXZ = normalize(L.xz + vec2(0.0001));
        float occ1 = sampleBathy(p + sunStepXZ * 0.55).x;
        float occ2 = sampleBathy(p + sunStepXZ * 1.15).x;
        float occ = max(smoothstep(0.08, 0.68, occ1), smoothstep(0.28, 1.15, occ2) * 0.75);
        float shadowAmt = occ * smoothstep(0.02, 0.24, depthClamped);
        waterCol *= 1.0 - shadowAmt * (uIsSunset > 0.5 ? 0.42 : 0.25);

        // 9. Exact Coastline-Hugging Cellular Sea-Foam Lace & Animated Breaking Shore Wash!
        float foamMask = 0.0;
        if (depthClamped < 0.72) {
          // Organic cellular bubbly web
          float cellWeb = 1.0 - smoothstep(0.04, 0.26, voronoiEdge(p * 3.1 + vec2(uTime * 0.22, -uTime * 0.18), uTime * 1.1));
          float foamNoise = fbm4(p * 2.4 + vec2(uTime * 0.3, -uTime * 0.2));

          // Crisp primary shoreline lapping foam right at exact depth = 0
          float shoreEdge = 1.0 - smoothstep(0.01, 0.24, depthClamped + (foamNoise - 0.5) * 0.09);
          float shoreLace = shoreEdge * smoothstep(0.18, 0.62, cellWeb + shoreEdge * 0.68);

          // Rhythmic animated incoming shore-wash curls hugging every cove & islet contour!
          float wavePhase = fract(depthClamped * 3.8 - uTime * 0.42 + foamNoise * 0.32);
          float surfCurl = smoothstep(0.18, 0.02, abs(wavePhase - 0.5)) *
                           smoothstep(0.04, 0.16, depthClamped) *
                           (1.0 - smoothstep(0.32, 0.68, depthClamped)) *
                           (0.45 + 0.55 * cellWeb);

          foamMask = max(shoreLace * 0.96, surfCurl * 0.68);
        }

        // Subtle wind-blown whitecap wisps on tallest open-sea wave crests
        float crestFoam = smoothstep(0.76, 0.96, vWaveCrest) * smoothstep(0.54, 0.78, fbm4(p * 1.9 + uTime * 0.35)) * 0.32 * distDetailFade;
        foamMask = clamp(max(foamMask, max(crestFoam, rippleFoam * 0.9)), 0.0, 0.96);

        waterCol = mix(waterCol, uFoam, foamMask);

        // 10. Seamless horizon atmospheric mist merge into sky horizon
        float fogT = smoothstep(32.0, 96.0, distFromCenter);
        vec3 horizonSky = evaluateCoastalSky(
          normalize(vec3(p.x, 0.025 * distFromCenter, p.y)),
          L, uZenith, uSkyMid, uHorizon, uSunCol, uCloudLit, uCloudShadow, uTime, uIsSunset, false
        );
        waterCol = mix(waterCol, mix(uFog, horizonSky, 0.68), fogT);

        // True physical shallow-water transparency! Right at the golden beach edge, crystal-clear
        // water reveals the sculpted wet sand & submerged pilings smoothly with zero harsh seam!
        float alpha = clamp(smoothstep(0.0, 0.24, depthClamped) * 0.84 + smoothstep(0.2, 0.85, depthClamped) * 0.16 + foamMask * 0.9 + fresnel * 0.45, 0.0, 1.0);
        alpha = mix(alpha, 1.0, fogT);

        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
  });

  const geo = createConcentratedOceanGeometry();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.renderOrder = 1;

  const updatePalette = (next: StudioPalette): void => {
    uniforms.uDeep.value.set(next.oceanDeep);
    uniforms.uMid.value.set(next.oceanMid);
    uniforms.uShallow.value.set(next.oceanShallow);
    uniforms.uSssColor.value.set(next.isDark ? '#27A59D' : '#32F0D4');
    uniforms.uFoam.value.set(next.oceanFoam);
    uniforms.uSpec.value.set(next.oceanSpecColor);
    uniforms.uZenith.value.set(next.skyZenith);
    uniforms.uSkyMid.value.set(next.skyMid);
    uniforms.uHorizon.value.set(next.skyHorizon);
    uniforms.uSunCol.value.set(next.sunColor);
    uniforms.uCloudLit.value.set(next.cloudTop);
    uniforms.uCloudShadow.value.set(next.cloudShadow);
    uniforms.uFog.value.set(next.fogColor);
    uniforms.uSunDir.value.set(...next.sunDir).normalize();
    uniforms.uIsSunset.value = next.isDark ? 1.0 : 0.0;
  };

  return {
    mesh,
    uniforms,
    updatePalette,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
