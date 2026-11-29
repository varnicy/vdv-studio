import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { IS_MOBILE_OR_TOUCH } from './perf';

let cachedMicroGrain: THREE.CanvasTexture | null = null;

/** Subtle deterministic matte ceramic/concrete micro-grain texture */
export function getMicroGrainTexture(): THREE.CanvasTexture {
  if (cachedMicroGrain) return cachedMicroGrain;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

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
      const v = Math.floor(Math.min(252, Math.max(208, 228 + blotch * 12 + (rand() - 0.5) * 24)));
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
  tex.repeat.set(2, 2);
  cachedMicroGrain = tex;
  return tex;
}

/** Crisp tactile matte architectural material (fast on mobile, clean shading) */
export function createMatteMaterial(params: {
  color: string | number;
  roughness?: number;
  metalness?: number;
  emissive?: string | number;
  emissiveIntensity?: number;
  grainRepeat?: number;
}): THREE.MeshStandardMaterial {
  const grain = getMicroGrainTexture();
  const mat = new THREE.MeshStandardMaterial({
    color: params.color,
    roughness: params.roughness ?? 0.68,
    metalness: params.metalness ?? 0.05,
    emissive: params.emissive !== undefined ? new THREE.Color(params.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: params.emissiveIntensity ?? 0,
    bumpMap: IS_MOBILE_OR_TOUCH ? null : grain,
    bumpScale: 0.008,
    roughnessMap: grain,
  });
  return mat;
}

/** Rounded architectural box geometry */
export function createRoundedBox(
  w: number,
  h: number,
  d: number,
  radius = 0.08,
  segments = 3,
): RoundedBoxGeometry {
  const safeR = Math.min(radius, w * 0.42, h * 0.42, d * 0.42);
  return new RoundedBoxGeometry(w, h, d, segments, safeR);
}

/** Sculpted smooth organic topographic terrace (laser-cut architectural contour slab) */
export function createOrganicTerraceGeometry(options: {
  radius: number;
  height: number;
  seed: number;
  lobes?: number;
  irregularity?: number;
  stretchX?: number;
  stretchZ?: number;
  bevel?: number;
  points?: number;
}): THREE.ExtrudeGeometry {
  const {
    radius,
    height,
    seed,
    lobes = 3,
    irregularity = 0.14,
    stretchX = 1,
    stretchZ = 1,
    bevel = 0.055,
    points = 36,
  } = options;

  const pts: THREE.Vector2[] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const wave1 = Math.sin(a * lobes + seed) * irregularity;
    const wave2 = Math.cos(a * (lobes + 2) - seed * 1.7) * (irregularity * 0.48);
    const wave3 = Math.sin(a * 2 + seed * 0.6) * (irregularity * 0.35);
    const r = radius * (1 + wave1 + wave2 + wave3);
    pts.push(new THREE.Vector2(Math.cos(a) * r * stretchX, Math.sin(a) * r * stretchZ));
  }

  const shape = new THREE.Shape(pts);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.06, height - bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: 2,
    curveSegments: 12,
  });

  // Extrude builds along +Z; rotate so flat top faces +Y and bottom sits cleanly at y = 0
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Extruded chunky geometric beveled 3D letter geometry for 'V' and 'D' */
export function createBeveledLetterGeometry(letter: 'V' | 'D', depth = 0.68): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();

  if (letter === 'V') {
    shape.moveTo(-0.84, 0.95);
    shape.lineTo(-0.34, 0.95);
    shape.lineTo(0.0, -0.24);
    shape.lineTo(0.34, 0.95);
    shape.lineTo(0.84, 0.95);
    shape.lineTo(0.26, -0.95);
    shape.lineTo(-0.26, -0.95);
    shape.closePath();
  } else {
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
    bevelSegments: 3,
    curveSegments: 20,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
}
