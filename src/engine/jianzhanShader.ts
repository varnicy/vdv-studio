import * as THREE from 'three';
import { PIXEL_CEL_LIGHTS_GLSL, PIXEL_CEL_UNIFORM } from './materials';

export interface JianzhanShaderUniforms {
  uJzActive: { value: number };     // 0 = normal clay/raw preview, 1 = procedural fired GLSL glaze
  uJzPattern: { value: number };    // 1..11 pattern id
  uJzGlazeCov: { value: number };   // 0..1 coverage from top rim downward
  uJzHeight: { value: number };     // vessel height in local units
  uJzSeed: { value: number };       // unique per-firing kiln seed ("入窑一色，出窑万彩")
  uJzSilver: { value: number };     // 0 = golden hare's fur, 1 = silver hare's fur
}

export const JIANZHAN_PATTERN_IDS = {
  none: 0,
  haresfur: 1,
  oilspot: 2,
  yohen: 3,
  rainbow_oilspot: 4,
  blue_qilin: 5,
  gold_oilspot: 6,
  rose_aurora: 7,
  starry_sky: 8,
  black: 9,
  underfired: 10,
  overfired: 11,
} as const;

const GLSL_PROCEDURAL_FUNCS = /* glsl */ `
uniform float uJzActive;
uniform float uJzPattern;
uniform float uJzGlazeCov;
uniform float uJzHeight;
uniform float uJzSeed;
uniform float uJzSilver;

varying vec3 vJzLocalPos;
varying vec3 vJzLocalNormal;
varying vec3 vJzWorldPos;
varying vec3 vJzWorldNormal;
varying float vJzHeightNorm;

// Hash helpers (3D seamless object-space — zero UV seams!)
vec3 jzHash3(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453123);
}

float jzHash1(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// Smooth C2 quintic 3D value noise (zero axis-aligned boxy grid artifacts!)
float jzNoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(
      mix(jzHash1(i + vec3(0.0, 0.0, 0.0)), jzHash1(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(jzHash1(i + vec3(0.0, 1.0, 0.0)), jzHash1(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(jzHash1(i + vec3(0.0, 0.0, 1.0)), jzHash1(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(jzHash1(i + vec3(0.0, 1.0, 1.0)), jzHash1(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

// 4-octave 3D FBM with orthogonal octave rotation matrix (100% organic, zero grid lines!)
const mat3 JZ_ROT = mat3(
  0.00,  0.80,  0.60,
 -0.80,  0.36, -0.48,
 -0.60, -0.48,  0.64
);

float jzFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * jzNoise3(p);
    p = JZ_ROT * p * 2.02 + vec3(13.7, 29.3, 19.1);
    a *= 0.5;
  }
  return v;
}

// 3D Domain-Warped Voronoi returning vec3(F1, F2 - F1, cellHash)
// Produces true organic mineral crystal colonies, fused droplets & crystalline plate borders!
vec3 jzVoronoi(vec3 x) {
  vec3 n = floor(x);
  vec3 f = fract(x);
  float d1 = 8.0;
  float d2 = 8.0;
  float cid = 0.0;
  for (int k = -1; k <= 1; k++) {
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec3 g = vec3(float(i), float(j), float(k));
        vec3 o = jzHash3(n + g);
        vec3 r = g + o - f;
        float d = dot(r, r);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          cid = o.x * 0.65 + o.y * 0.35;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
  }
  float f1 = sqrt(d1);
  float f2 = sqrt(d2);
  return vec3(f1, f2 - f1, cid);
}

// Real thin-film light interference spectral palette (phase shifts smoothly with viewing angle!)
vec3 jzThinFilm(float opd) {
  return 0.5 + 0.5 * cos(6.283185 * (opd + vec3(0.0, 0.33, 0.67)));
}

// Vivid sapphire -> cyan -> violet -> gold cosmic palette for Yohen & Blue Qilin
vec3 jzCosmicSpectrum(float t) {
  vec3 a = vec3(0.24, 0.42, 0.65);
  vec3 b = vec3(0.32, 0.44, 0.38);
  vec3 c = vec3(1.0, 1.0, 0.85);
  vec3 d = vec3(0.52, 0.22, 0.02);
  return clamp(a + b * cos(6.283185 * (c * t + d)), 0.0, 1.0);
}
`;

const GLSL_FRAGMENT_EVAL = /* glsl */ `
if (uJzActive > 0.5) {
  vec3 seedOff = vec3(uJzSeed * 7.3, uJzSeed * 3.1, uJzSeed * 11.9);
  vec3 lp = vJzLocalPos;
  float hNorm = clamp(vJzHeightNorm, 0.0, 1.0);
  float ndotv = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);

  // Pure 3D seamless organic molten glaze drip edge (zero atan seams anywhere!)
  vec3 radialDir = vec3(lp.x, 0.0, lp.z);
  float rLenEdge = max(0.001, length(radialDir));
  vec3 unitRing = radialDir / rLenEdge;
  float edgeNoise =
    (jzFbm(unitRing * 3.2 + seedOff) - 0.5) * 0.095 +
    (jzFbm(unitRing * 7.5 + seedOff * 1.6) - 0.5) * 0.032;
  float glazeBottom = clamp(1.0 - uJzGlazeCov + edgeNoise, 0.02, 0.99);

  // Detect interior tea basin vs exterior wall/underside cleanly in 3D local space!
  float radLen = length(lp.xz);
  float radialDot = radLen > 0.02 ? dot(lp.xz / radLen, vJzLocalNormal.xz) : 0.0;
  float isInterior = smoothstep(0.1, -0.15, radialDot) * smoothstep(0.14, 0.22, hNorm);
  float isInnerFloor = smoothstep(0.35, 0.7, vJzLocalNormal.y) * smoothstep(0.16, 0.24, hNorm);
  float insideMask = clamp(max(isInterior, isInnerFloor), 0.0, 1.0);

  // Stage 3 seamless live glaze dip preview (uJzActive > 1.5)
  if (uJzActive > 1.5) {
    float rawEdge = clamp(1.0 - uJzGlazeCov + edgeNoise * 0.45, 0.0, 1.02);
    float rawMask = uJzGlazeCov > 0.005 ? smoothstep(rawEdge - 0.01, rawEdge + 0.01, hNorm) : 0.0;
    rawMask = max(rawMask, insideMask * smoothstep(0.05, 0.35, uJzGlazeCov));

    float bisqueGrain = jzFbm(lp * 26.0 + seedOff);
    vec3 bisqueCol = mix(vec3(0.38, 0.30, 0.25), vec3(0.49, 0.40, 0.34), bisqueGrain);
    vec3 rawGlazeCol = mix(vec3(0.08, 0.075, 0.075), vec3(0.16, 0.145, 0.14), bisqueGrain);
    // Subtle dark capillary moisture line right at glaze boundary
    float capLine = exp(-pow((hNorm - rawEdge) / 0.018, 2.0)) * step(0.01, uJzGlazeCov);
    bisqueCol *= 1.0 - capLine * 0.32;

    diffuseColor.rgb = mix(bisqueCol, rawGlazeCol, rawMask);
    roughnessFactor = mix(0.86, roughnessFactor, rawMask);
    metalnessFactor = mix(0.03, 0.1, rawMask);
  } else {
  float outerGlazeMask = smoothstep(glazeBottom - 0.012, glazeBottom + 0.012, hNorm);
  // Entire inside tea basin pools with thick glossy Jianzhan glaze (*jīyòu* 积釉)!
  float glazeMask = max(outerGlazeMask, insideMask);

  // 1. Bare sintered dark iron-stoneware foot (*Tietai* 铁胎) + authentic *Huǒshíhóng* (火石红) halo
  float clayGrain = jzFbm(lp * 28.0 + seedOff);
  float ironSpecks = smoothstep(0.68, 0.88, jzNoise3(lp * 62.0 + seedOff));
  float wheelRibs = 0.94 + 0.06 * sin(hNorm * 140.0);
  vec3 clayCol = mix(vec3(0.14, 0.11, 0.095), vec3(0.24, 0.19, 0.16), clayGrain) * wheelRibs;
  clayCol = mix(clayCol, vec3(0.06, 0.05, 0.045), ironSpecks * 0.65);

  // Warm terracotta fire-oxide ring kissing just below the molten glaze rim!
  float fireHalo = exp(-pow((hNorm - (glazeBottom - 0.025)) / 0.038, 2.0)) * (1.0 - glazeMask);
  clayCol = mix(clayCol, vec3(0.56, 0.25, 0.13), clamp(fireHalo * 0.85, 0.0, 0.85));

  // 2. Deep wet jet-black obsidian glaze base (low base metalness so bright room env never washes black into milky grey!)
  float lipDrain = smoothstep(0.90, 1.0, hNorm) * (0.7 + 0.3 * jzNoise3(lp * 12.0));
  vec3 glazeCol = mix(vec3(0.006, 0.006, 0.009), vec3(0.32, 0.16, 0.075), lipDrain);
  float glazeRough = 0.06;
  float glazeMetal = 0.04;
  vec3 crystalEmit = vec3(0.0);

  // Gravity-stretched domain warp (simulates viscous molten glass flowing down toward the foot!)
  vec3 warpVec = vec3(
    jzFbm(lp * 3.1 + seedOff) - 0.5,
    (jzFbm(lp * 2.6 + seedOff + vec3(5.2, 1.3, 8.1)) - 0.5) * 1.45,
    jzFbm(lp * 3.1 + seedOff + vec3(9.7, 4.4, 2.8)) - 0.5
  );
  // Vertically compressed coordinate stretches crystals organically along gravity flow!
  vec3 flowP = vec3(lp.x, lp.y * 0.62, lp.z) + warpVec * 0.24;

  // Fade crystals softly near very top drained lip & pool slightly thicker above the glaze tear line
  float crystalBand = smoothstep(0.99, 0.86, hNorm) * smoothstep(glazeBottom, glazeBottom + 0.06, hNorm);

  int pat = int(uJzPattern + 0.5);

  if (pat == 1) {
    // TÙHÁO (兔毫 · HARE'S FUR) — True radial anisotropic ridged-FBM mineral filaments!
    vec3 furP = vec3(lp.x * 16.5, lp.y * 2.2, lp.z * 16.5) + warpVec * vec3(2.8, 1.2, 2.8);
    float n1 = jzFbm(furP + seedOff);
    float n2 = jzFbm(furP * 2.15 + vec3(4.2, -1.9, 6.1) + seedOff);
    float ridge1 = 1.0 - abs(n1 * 2.0 - 1.0);
    float ridge2 = 1.0 - abs(n2 * 2.0 - 1.0);
    float strands = pow(clamp(ridge1 * 0.68 + ridge2 * 0.45, 0.0, 1.0), 3.4);
    // Modulate strand density organically so feathery plumes weave across the dark glaze
    float plumeMask = smoothstep(0.28, 0.78, jzFbm(vec3(lp.x * 4.5, lp.y * 1.6, lp.z * 4.5) + seedOff));
    float fur = strands * (0.45 + 0.85 * plumeMask) * crystalBand;

    vec3 goldFur = mix(vec3(0.68, 0.36, 0.14), vec3(0.96, 0.76, 0.44), clamp(ridge2 * 1.2, 0.0, 1.0));
    vec3 silverFur = mix(vec3(0.42, 0.52, 0.68), vec3(0.88, 0.93, 1.0), clamp(ridge2 * 1.2, 0.0, 1.0));
    vec3 furCol = mix(goldFur, silverFur, uJzSilver);
    // Subtle iridescent blue whisper at grazing angles
    furCol += jzCosmicSpectrum(ndotv * 0.7 + n1) * 0.14 * (1.0 - ndotv);

    glazeCol = mix(glazeCol, furCol, clamp(fur * 1.35, 0.0, 1.0));
    glazeMetal = mix(glazeMetal, 0.76, clamp(fur * 1.2, 0.0, 1.0));
    glazeRough = mix(0.06, 0.18, clamp(fur, 0.0, 1.0));
    crystalEmit = furCol * fur * 0.08;
  } else if (pat == 2) {
    // YÓUDĪ (油滴 · SILVER OIL SPOT) — Domain-warped organic coalescing Voronoi hematite droplets!
    vec3 vBig = jzVoronoi(flowP * 5.6 + seedOff);
    vec3 vMed = jzVoronoi(flowP * 10.5 + seedOff * 1.3);
    float dropA = smoothstep(0.42, 0.16, vBig.x) * smoothstep(0.22, 0.72, vBig.z);
    float dropB = smoothstep(0.38, 0.14, vMed.x) * smoothstep(0.32, 0.82, vMed.z);
    float spot = max(dropA, dropB * 0.82) * crystalBand;
    float rim = (smoothstep(0.45, 0.28, vBig.x) - smoothstep(0.28, 0.15, vBig.x)) * crystalBand;

    vec3 silverCore = mix(vec3(0.64, 0.72, 0.82), vec3(0.95, 0.97, 1.0), smoothstep(0.3, 0.08, min(vBig.x, vMed.x)));
    vec3 bronzeEdge = vec3(0.58, 0.42, 0.28);
    glazeCol = mix(glazeCol, bronzeEdge, clamp(rim * 0.75, 0.0, 0.75));
    glazeCol = mix(glazeCol, silverCore, clamp(spot, 0.0, 1.0));
    glazeMetal = mix(glazeMetal, 0.92, clamp(spot, 0.0, 1.0));
    glazeRough = mix(0.05, 0.14, clamp(spot, 0.0, 1.0));
    crystalEmit = silverCore * spot * 0.09;
  } else if (pat == 3) {
    // YÀOBIÀN (曜变 · NATIONAL TREASURE) — Clustered organic colonies + view-dependent cosmic halos!
    float clusterField = jzFbm(lp * 2.5 + warpVec * 0.65 + seedOff);
    float nebulaHalo = smoothstep(0.44, 0.74, clusterField) * crystalBand;
    float colonyCore = smoothstep(0.54, 0.72, clusterField) * crystalBand;

    vec3 vor = jzVoronoi(flowP * 9.2 + seedOff);
    // Dark crystal eye surrounded by razor-bright electric cyan/violet/gold ring!
    float ringMask = smoothstep(0.44, 0.25, vor.x) * smoothstep(0.05, 0.22, vor.x) * colonyCore;
    float eyeMask = smoothstep(0.18, 0.04, vor.x) * colonyCore;

    // Real view-dependent thin-film phase shift!
    float phase = clusterField * 2.2 + vor.z * 0.55 + (1.0 - ndotv) * 1.15;
    vec3 haloCol = jzCosmicSpectrum(phase);
    vec3 ringCol = mix(vec3(0.28, 0.88, 1.0), vec3(0.96, 0.78, 0.36), smoothstep(0.3, 0.8, vor.z));
    ringCol = mix(ringCol, jzThinFilm(phase * 1.25), 0.45);

    // Subtle starry pinpoints between colonies
    vec3 stars = jzVoronoi(lp * 22.0 + seedOff);
    float starPt = smoothstep(0.16, 0.03, stars.x) * smoothstep(0.62, 0.92, stars.z) * crystalBand;

    glazeCol = mix(glazeCol, haloCol * 0.62, nebulaHalo * 0.82);
    glazeCol = mix(glazeCol, ringCol, clamp(ringMask * 1.45, 0.0, 1.0));
    glazeCol = mix(glazeCol, vec3(0.03, 0.05, 0.12), eyeMask * 0.85);
    glazeCol += vec3(0.55, 0.85, 1.0) * starPt * 0.7;

    glazeMetal = mix(0.22, 0.94, clamp(ringMask + nebulaHalo * 0.45, 0.0, 1.0));
    glazeRough = 0.05;
    crystalEmit = haloCol * nebulaHalo * 0.24 + ringCol * ringMask * 0.46 + vec3(0.5, 0.85, 1.0) * starPt * 0.35;
  } else if (pat == 4) {
    // QĪCǍI YÓUDĪ (七彩油滴 · MORPHO RAINBOW) — Fused organic Voronoi islands with real spectral oil-slick shift!
    vec3 v1 = jzVoronoi(flowP * 5.2 + seedOff);
    vec3 v2 = jzVoronoi(flowP * 9.8 + seedOff * 1.7);
    // Smooth organic fusion between adjacent crystal bubbles
    float cellA = smoothstep(0.46, 0.15, v1.x) * smoothstep(0.12, 0.48, v1.z);
    float cellB = smoothstep(0.42, 0.14, v2.x) * smoothstep(0.26, 0.65, v2.z);
    float island = clamp(max(cellA, cellB * 0.88), 0.0, 1.0) * crystalBand;
    float edgeHighlight = smoothstep(0.22, 0.02, v1.y) * island;
    float darkNucleus = smoothstep(0.16, 0.03, v1.x) * cellA * crystalBand;

    // Varying thin-film optical path difference across every organic crystal island + view angle!
    float opd = v1.z * 1.35 + v1.x * 1.25 + warpVec.y * 0.85 + (1.0 - ndotv) * 1.35;
    vec3 rainbow = jzThinFilm(opd);
    // Boost saturation like real Baidu Morpho-butterfly E-kiln Jianzhan
    rainbow = pow(clamp(rainbow, 0.0, 1.0), vec3(0.75)) * 1.15;

    glazeCol = mix(glazeCol, rainbow, island * 0.94);
    glazeCol = mix(glazeCol, vec3(0.03, 0.04, 0.07), darkNucleus * 0.65);
    glazeCol += rainbow * edgeHighlight * 0.35;

    glazeMetal = mix(0.2, 0.94, island);
    glazeRough = mix(0.04, 0.11, island);
    crystalEmit = rainbow * island * (0.28 + 0.2 * (1.0 - ndotv));
  } else if (pat == 5) {
    // LÁN QÍLÍN (蓝麒麟 · ELECTRIC BLUE QILIN) — Dragon-scale Voronoi plates + dendritic crystalline ridges!
    vec3 v1 = jzVoronoi(flowP * 4.8 + seedOff);
    vec3 v2 = jzVoronoi(flowP * 11.2 + warpVec * 1.4 + seedOff);
    float plate = smoothstep(0.06, 0.32, v1.y) * smoothstep(0.48, 0.18, v1.x) * crystalBand;
    float scaleVeins = smoothstep(0.16, 0.02, v1.y) * smoothstep(0.32, 0.72, jzFbm(lp * 4.5 + seedOff)) * crystalBand;
    float frost = (1.0 - abs(jzFbm(flowP * 14.0 + seedOff) * 2.0 - 1.0)) * plate;

    float shift = v1.z * 0.65 + (1.0 - ndotv) * 0.95 + frost * 0.35;
    vec3 deepSapphire = vec3(0.06, 0.24, 0.92);
    vec3 electricCyan = vec3(0.28, 0.92, 1.0);
    vec3 royalViolet = vec3(0.48, 0.2, 0.96);
    vec3 qilinCol = mix(deepSapphire, electricCyan, smoothstep(0.15, 0.82, frost + (1.0 - v1.x) * 0.5));
    qilinCol = mix(qilinCol, royalViolet, smoothstep(0.5, 1.1, shift) * 0.55);

    vec3 midnightBase = vec3(0.015, 0.035, 0.09);
    glazeCol = mix(midnightBase, glazeCol, lipDrain);
    glazeCol = mix(glazeCol, qilinCol, clamp(plate * 0.92 + scaleVeins * 0.65, 0.0, 1.0));
    glazeCol = mix(glazeCol, electricCyan * 1.1, clamp(smoothstep(0.22, 0.05, v2.x) * plate * 0.65, 0.0, 0.7));

    glazeMetal = mix(0.26, 0.95, clamp(plate + scaleVeins, 0.0, 1.0));
    glazeRough = 0.05;
    crystalEmit = qilinCol * (plate * 0.3 + scaleVeins * 0.35);
  } else if (pat == 6) {
    // CǍIJĪN (彩金油滴 · MOLTEN 24K GOLD) — Fused liquid-gold Voronoi crystals with copper-magenta diffraction!
    vec3 v1 = jzVoronoi(flowP * 5.8 + seedOff);
    vec3 v2 = jzVoronoi(flowP * 11.4 + seedOff * 1.2);
    float drop = clamp(max(smoothstep(0.44, 0.14, v1.x), smoothstep(0.38, 0.14, v2.x) * 0.75), 0.0, 1.0) * crystalBand;
    float rim = smoothstep(0.48, 0.32, v1.x) * (1.0 - smoothstep(0.32, 0.18, v1.x)) * crystalBand;

    vec3 gold24k = mix(vec3(0.86, 0.52, 0.12), vec3(1.0, 0.91, 0.56), smoothstep(0.35, 0.08, v1.x));
    vec3 orchidRim = mix(vec3(0.82, 0.24, 0.56), vec3(0.24, 0.82, 0.85), (1.0 - ndotv));
    glazeCol = mix(glazeCol, orchidRim, clamp(rim * 0.85, 0.0, 0.85));
    glazeCol = mix(glazeCol, gold24k, drop);

    glazeMetal = mix(0.24, 0.98, drop);
    glazeRough = mix(0.04, 0.12, drop);
    crystalEmit = gold24k * drop * 0.22 + orchidRim * rim * 0.2;
  } else if (pat == 7) {
    // XIÁGUĀNG (霞光玫瑰金 · ROSE AURORA) — Double domain-warped FBM aurora ribbons + rose-gold Voronoi!
    vec3 q = vec3(jzFbm(flowP * 2.8 + seedOff), jzFbm(flowP * 2.8 + vec3(5.2, 1.3, 2.7) + seedOff), jzFbm(flowP * 2.8 + vec3(9.1, 3.8, 6.2) + seedOff));
    float aurora = jzFbm(flowP * 3.4 + q * 2.1 + seedOff);
    vec3 v1 = jzVoronoi(flowP * 7.5 + q * 0.85 + seedOff);
    float drops = smoothstep(0.38, 0.13, v1.x) * crystalBand;
    float ribbon = smoothstep(0.36, 0.74, aurora) * crystalBand;

    vec3 roseCol = mix(vec3(0.98, 0.32, 0.62), vec3(0.68, 0.24, 0.98), smoothstep(0.3, 0.75, aurora));
    vec3 sunsetGold = vec3(1.0, 0.72, 0.36);
    vec3 auroraCol = mix(roseCol, sunsetGold, smoothstep(0.45, 0.88, q.y + (1.0 - ndotv) * 0.45));

    glazeCol = mix(glazeCol, auroraCol * 0.85, ribbon * 0.72);
    glazeCol = mix(glazeCol, mix(vec3(1.0, 0.86, 0.92), auroraCol, 0.45), drops * 0.9);

    glazeMetal = mix(0.24, 0.92, clamp(drops + ribbon * 0.5, 0.0, 1.0));
    glazeRough = 0.05;
    crystalEmit = auroraCol * (ribbon * 0.22 + drops * 0.32);
  } else if (pat == 8) {
    // MǍNTIĀNXĪNG (满天星 · STARRY COSMOS) — 3-octave fine crystalline starfield + subtle nebula!
    vec3 s1 = jzVoronoi(lp * 12.5 + warpVec * 0.35 + seedOff);
    vec3 s2 = jzVoronoi(lp * 23.0 + seedOff * 1.4);
    vec3 s3 = jzVoronoi(lp * 38.0 + seedOff * 2.1);
    float neb = smoothstep(0.42, 0.78, jzFbm(lp * 2.6 + warpVec * 0.5 + seedOff)) * crystalBand;

    float star1 = smoothstep(0.24, 0.05, s1.x) * smoothstep(0.35, 0.8, s1.z);
    float star2 = smoothstep(0.22, 0.04, s2.x) * smoothstep(0.28, 0.85, s2.z);
    float star3 = smoothstep(0.2, 0.03, s3.x) * smoothstep(0.4, 0.9, s3.z);
    float stars = clamp(star1 + star2 * 0.85 + star3 * 0.7, 0.0, 1.0) * crystalBand;

    vec3 starTint = jzCosmicSpectrum(s1.z * 0.8 + s2.z * 0.5 + (1.0 - ndotv) * 0.6);
    vec3 starCol = mix(starTint, vec3(0.95, 0.98, 1.0), 0.58);

    glazeCol = mix(glazeCol, vec3(0.08, 0.16, 0.38), neb * 0.55);
    glazeCol = mix(glazeCol, starCol, stars);

    glazeMetal = mix(0.2, 0.94, stars);
    glazeRough = 0.045;
    crystalEmit = starCol * stars * 0.42 + vec3(0.14, 0.32, 0.78) * neb * 0.14;
  } else if (pat == 10) {
    // UNDERFIRED — Matte unmelted rust-iron stoneware
    float rust = jzFbm(lp * 9.0 + seedOff);
    glazeCol = mix(vec3(0.18, 0.12, 0.095), vec3(0.38, 0.22, 0.14), rust);
    glazeRough = 0.78;
    glazeMetal = 0.06;
  } else if (pat == 11) {
    // OVERFIRED — Boiled blister craters
    vec3 bl = jzVoronoi(flowP * 9.0 + seedOff);
    float craterRing = smoothstep(0.35, 0.22, bl.x) * (1.0 - smoothstep(0.22, 0.12, bl.x));
    glazeCol = mix(glazeCol, vec3(0.32, 0.24, 0.19), craterRing * 0.7);
    glazeRough = mix(0.22, 0.62, craterRing);
  }

  // Crisp hi-bit pixel reflection across the curved glossy glaze (skylight panes + bamboo canopy silhouettes!)
  vec3 jzViewW = normalize(cameraPosition - vJzWorldPos);
  vec3 jzNormW = normalize(vJzWorldNormal);
  if (!gl_FrontFacing) jzNormW = -jzNormW;
  vec3 jzRefl = reflect(-jzViewW, jzNormW);
  float rAz = atan(jzRefl.z, jzRefl.x) / 6.2831853 + 0.5;
  float rEl = asin(clamp(jzRefl.y, -1.0, 1.0)) / 3.1415926 + 0.5;
  vec2 rGrid = vec2(44.0, 22.0);
  vec2 rCell = (floor(vec2(rAz, rEl) * rGrid) + 0.5) / rGrid;
  float qAz = (rCell.x - 0.5) * 6.2831853;
  float qEl = (rCell.y - 0.5) * 3.1415926;
  vec3 qR = vec3(cos(qEl) * cos(qAz), sin(qEl), cos(qEl) * sin(qAz));

  // Stylized courtyard sky-window & bamboo-leaf pixel reflections
  float winKey = step(0.76, dot(qR, normalize(vec3(0.62, 0.65, 0.44))));
  float winFill = step(0.80, dot(qR, normalize(vec3(-0.70, 0.45, 0.55))));
  float canopyRim = smoothstep(-0.08, 0.28, qR.y) * step(0.42, sin(qAz * 10.0 + sin(qEl * 9.0)));
  vec3 pixEnv =
    vec3(0.95, 0.87, 0.74) * winKey * 0.52 +
    vec3(0.62, 0.82, 0.84) * winFill * 0.28 +
    vec3(0.18, 0.42, 0.30) * canopyRim * 0.14;
  float glazeGloss = clamp(1.0 - glazeRough * 1.4, 0.0, 1.0);
  float fresnelPix = (0.14 + 0.86 * pow(1.0 - ndotv, 2.5)) * glazeGloss;

  // Blend exposed raw iron foot -> thick glossy crystallized glaze!
  diffuseColor.rgb = mix(clayCol, glazeCol, glazeMask);
  roughnessFactor = mix(0.9, glazeRough, glazeMask);
  metalnessFactor = mix(0.04, glazeMetal, glazeMask);
  totalEmissiveRadiance += (crystalEmit + pixEnv * fresnelPix) * glazeMask;
  }
}
`;

export function createProceduralJianzhanMaterial(): {
  material: THREE.MeshPhysicalMaterial;
  uniforms: JianzhanShaderUniforms;
} {
  const uniforms: JianzhanShaderUniforms = {
    uJzActive: { value: 0 },
    uJzPattern: { value: 0 },
    uJzGlazeCov: { value: 0.78 },
    uJzHeight: { value: 1.85 },
    uJzSeed: { value: 1.0 },
    uJzSilver: { value: 0.5 },
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: '#4E433B',
    roughness: 0.36,
    metalness: 0.05,
    clearcoat: 0.52,
    clearcoatRoughness: 0.22,
    side: THREE.DoubleSide,
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uPixelCel = PIXEL_CEL_UNIFORM;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uJzHeight;
varying vec3 vJzLocalPos;
varying vec3 vJzLocalNormal;
varying vec3 vJzWorldPos;
varying vec3 vJzWorldNormal;
varying float vJzHeightNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vJzLocalPos = position;
vJzLocalNormal = normalize(normal);
vJzWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
vJzWorldNormal = normalize(mat3(modelMatrix) * normal);
vJzHeightNorm = clamp(position.y / max(0.2, uJzHeight), 0.0, 1.0);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uPixelCel;\n${GLSL_PROCEDURAL_FUNCS}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${GLSL_FRAGMENT_EVAL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${PIXEL_CEL_LIGHTS_GLSL}`);
  };

  material.customProgramCacheKey = () => 'vdv-jianzhan-procedural-cel-v3';

  return { material, uniforms };
}
