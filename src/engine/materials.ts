import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ThemeId } from '../data/studioData';
import { IS_MOBILE_OR_TOUCH } from './perf';

let cachedMicroGrain: THREE.CanvasTexture | null = null;
const plinthTextureCache = new Map<ThemeId, THREE.CanvasTexture>();

/**
 * Shared reactive uniform driving optional cel-shading (0.0 in EDDIE painterly pixel mode & CLEAN,
 * 1.0 in CEL mode).
 */
export const PIXEL_CEL_UNIFORM = { value: 0.0 };

export const PIXEL_CEL_LIGHTS_GLSL = /* glsl */ `
if (uPixelCel > 0.01) {
  vec3 celSafeAlb = max(diffuseColor.rgb, vec3(0.035));
  vec3 celLitRatio = reflectedLight.directDiffuse / celSafeAlb;
  float celLum = dot(celLitRatio, vec3(0.299, 0.587, 0.114));

  // 4-step hand-pixeled lighting ramp with cool indigo shadows & warm cream sunlit highlights
  float celBand =
    celLum < 0.08 ? 0.0 :
    celLum < 0.28 ? 0.34 :
    celLum < 0.58 ? 0.72 : 1.06;

  vec3 celTint =
    celLum < 0.08 ? vec3(0.82, 0.90, 1.12) :
    celLum < 0.28 ? vec3(0.88, 0.95, 1.07) :
    celLum < 0.58 ? vec3(1.00, 1.00, 0.98) : vec3(1.08, 1.03, 0.92);

  vec3 celLightHue = celLum > 0.001 ? celLitRatio / celLum : vec3(1.0);
  vec3 celDirect = celSafeAlb * celLightHue * celBand * celTint;
  vec3 celIndirect = reflectedLight.indirectDiffuse * mix(vec3(0.85, 0.93, 1.08), vec3(1.0), smoothstep(0.05, 0.35, celLum));

  // Crisp pixel-art specular shine patch instead of soft CG glare
  float celSpecLum = dot(reflectedLight.directSpecular, vec3(0.299, 0.587, 0.114));
  vec3 celSpec = celSpecLum > 0.14
    ? (reflectedLight.directSpecular / max(0.001, celSpecLum)) * (celSpecLum > 0.42 ? 0.56 : 0.26)
    : vec3(0.0);

  reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, celDirect, uPixelCel);
  reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, celIndirect, uPixelCel);
  reflectedLight.directSpecular = mix(reflectedLight.directSpecular, celSpec, uPixelCel);
}
`;

/** Injects live-toggleable 4-band hue-shifted pixel-art cel shading into any Standard/Physical material */
export function applyPixelCelShading<T extends THREE.MeshStandardMaterial>(mat: T): T {
  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile?.(shader, renderer);
    shader.uniforms.uPixelCel = PIXEL_CEL_UNIFORM;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPixelCel;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${PIXEL_CEL_LIGHTS_GLSL}`);
  };
  mat.customProgramCacheKey = () => 'vdv-pixel-cel-v1';
  return mat;
}

/** Crisp NearestFilter painterly weathering + pixel stipple texture (lived-in surface grain like eddietree dioramas) */
export function getMicroGrainTexture(): THREE.CanvasTexture {
  if (cachedMicroGrain) return cachedMicroGrain;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Deterministic multi-scale painterly weathering + crisp pixel speckle
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const blotch =
        Math.sin(x * 0.14 + Math.cos(y * 0.11) * 1.4) * 0.5 +
        Math.cos(y * 0.19 - Math.sin(x * 0.13) * 1.2) * 0.5;
      // Keep values in 0.80..0.99 so roughness stays matte while giving rich painterly pixel stipple!
      const v = Math.floor(Math.min(253, Math.max(204, 224 + blotch * 14 + (rand() - 0.5) * 28)));
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.repeat.set(2, 2);
  cachedMicroGrain = tex;
  return tex;
}

/** Architectural cutting-mat / studio workbench grid texture */
export function getPlinthGridTexture(theme: ThemeId, maxAnisotropy = 4): THREE.CanvasTexture {
  const existing = plinthTextureCache.get(theme);
  if (existing) return existing;

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const isBone = theme === 'bone';
  ctx.fillStyle = isBone ? '#EAE4DA' : '#19191B';
  ctx.fillRect(0, 0, size, size);

  // Subtle paper/stone mottling
  ctx.fillStyle = isBone ? 'rgba(20,20,19,0.018)' : 'rgba(255,255,255,0.018)';
  for (let i = 0; i < 4200; i++) {
    const x = (i * 197) % size;
    const y = (i * 353) % size;
    ctx.fillRect(x, y, 2, 2);
  }

  // Fine technical grid lines
  const step = 64;
  ctx.strokeStyle = isBone ? 'rgba(20, 20, 19, 0.075)' : 'rgba(255, 255, 255, 0.065)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let p = 0; p <= size; p += step) {
    ctx.moveTo(p + 0.5, 0);
    ctx.lineTo(p + 0.5, size);
    ctx.moveTo(0, p + 0.5);
    ctx.lineTo(size, p + 0.5);
  }
  ctx.stroke();

  // Registration crosshairs at major intersections
  ctx.strokeStyle = isBone ? 'rgba(20, 20, 19, 0.22)' : 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1.5;
  for (let x = step * 2; x < size; x += step * 4) {
    for (let y = step * 2; y < size; y += step * 4) {
      ctx.beginPath();
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x + 7, y);
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x, y + 7);
      ctx.stroke();
    }
  }

  // Outer perimeter architectural frame
  ctx.strokeStyle = isBone ? 'rgba(20, 20, 19, 0.24)' : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, size - 48, size - 48);

  // Subtle industrial stencil legends
  ctx.fillStyle = isBone ? 'rgba(20, 20, 19, 0.34)' : 'rgba(255, 255, 255, 0.32)';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText('VDV // TACTILE CALIBRATION DECK 01', 42, 54);
  ctx.fillText('TOLERANCE: ±0.001 TASTE', 42, size - 38);
  ctx.textAlign = 'right';
  ctx.fillText('GRID 1:1 — TOUCH EVERYTHING', size - 42, size - 38);
  ctx.fillText('ZURICH / EVERYWHERE', size - 42, 54);

  // Small vermilion calibration mark
  ctx.fillStyle = '#FF4200';
  ctx.fillRect(size - 62, 42, 12, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  plinthTextureCache.set(theme, tex);
  return tex;
}

/** Crisp Swiss label texture for project cartridges, 3D buttons, and target blocks */
export function createLabelTexture(options: {
  title: string;
  sublabel?: string;
  code?: string;
  bg: string;
  fg: string;
  accent?: string;
  width?: number;
  height?: number;
  stripe?: boolean;
}): THREE.CanvasTexture {
  const w = options.width ?? 512;
  const h = options.height ?? 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = options.bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle recessed border line
  ctx.strokeStyle = options.fg;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.globalAlpha = 1;

  // Optional diagonal hazard/tactile grip stripes at bottom
  if (options.stripe) {
    ctx.save();
    ctx.fillStyle = options.accent ?? options.fg;
    ctx.globalAlpha = 0.22;
    for (let x = 28; x < w - 28; x += 22) {
      ctx.fillRect(x, h - 54, 8, 22);
    }
    ctx.restore();
  }

  // Code badge in top-left
  if (options.code) {
    ctx.fillStyle = options.fg;
    ctx.font = '700 34px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(options.code, 34, 34);

    // Small hardware dot in top-right
    ctx.beginPath();
    ctx.arc(w - 46, 50, 10, 0, Math.PI * 2);
    ctx.fillStyle = options.accent ?? options.fg;
    ctx.fill();
  }

  // Main multi-line bold title
  const lines = options.title.split('\n');
  const fontSize = lines.length > 1 ? Math.floor(h * 0.145) : Math.floor(h * 0.175);
  ctx.fillStyle = options.fg;
  ctx.font = `700 ${fontSize}px "Space Grotesk", "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const lineHeight = fontSize * 1.08;
  const startY = h * 0.5 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, w / 2, startY + idx * lineHeight);
  });

  if (options.sublabel) {
    ctx.fillStyle = options.fg;
    ctx.globalAlpha = 0.72;
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(options.sublabel, w / 2, h - 76);
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Creates a tactile cel-banded / painterly pixel-art material (avoids wasteful clearcoat BRDF on matte props!) */
export function createTactileMaterial(params: {
  color: string | number;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  map?: THREE.Texture;
  bumpScale?: number;
}): THREE.MeshPhysicalMaterial {
  const grain = getMicroGrainTexture();
  // Keep clearcoat strictly 0 unless explicitly glossy — saves dual-lobe BRDF + 2nd PMREM fetch on every matte prop!
  const cc = params.clearcoat !== undefined && params.clearcoat > 0.06 ? params.clearcoat : 0;
  const mat = new THREE.MeshPhysicalMaterial({
    color: params.color,
    roughness: params.roughness ?? 0.52,
    metalness: params.metalness ?? 0.04,
    clearcoat: IS_MOBILE_OR_TOUCH ? 0 : cc,
    clearcoatRoughness: 0.52,
    map: params.map ?? null,
    bumpMap: IS_MOBILE_OR_TOUCH ? null : grain,
    bumpScale: params.bumpScale ?? 0.006,
    roughnessMap: grain,
  });
  return applyPixelCelShading(mat);
}

/** Rounded box geometry helper */
export function createRoundedBox(
  w: number,
  h: number,
  d: number,
  radius = 0.08,
  segments = 4,
): RoundedBoxGeometry {
  const safeR = Math.min(radius, w * 0.42, h * 0.42, d * 0.42);
  return new RoundedBoxGeometry(w, h, d, segments, safeR);
}

/** Extruded chunky geometric beveled 3D letter geometry for 'V' and 'D' */
export function createBeveledLetterGeometry(letter: 'V' | 'D', depth = 0.68): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();

  if (letter === 'V') {
    // Bold brutalist geometric V (width ~1.7, height ~1.9)
    shape.moveTo(-0.84, 0.95);
    shape.lineTo(-0.34, 0.95);
    shape.lineTo(0.0, -0.24);
    shape.lineTo(0.34, 0.95);
    shape.lineTo(0.84, 0.95);
    shape.lineTo(0.26, -0.95);
    shape.lineTo(-0.26, -0.95);
    shape.closePath();
  } else {
    // Bold geometric D with crisp pill counter
    shape.moveTo(-0.78, -0.95);
    shape.lineTo(0.05, -0.95);
    shape.absarc(0.05, 0.0, 0.95, -Math.PI / 2, Math.PI / 2, false);
    shape.lineTo(-0.78, 0.95);
    shape.closePath();

    const hole = new THREE.Path();
    hole.moveTo(-0.32, -0.49);
    hole.lineTo(0.02, -0.49);
    hole.absarc(0.02, 0.0, 0.49, -Math.PI / 2, Math.PI / 2, false);
    hole.lineTo(-0.32, 0.49);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.055,
    bevelOffset: 0,
    bevelSegments: 4,
    curveSegments: 24,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}
