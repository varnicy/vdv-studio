import * as THREE from 'three';
import type { StudioPalette } from '../data/palettes';
import type { ProceduralTextureSuite } from './ProceduralTextures';
import { COMMON_NOISE_GLSL } from './PhotorealOcean';
import { createRoundedBox } from './materials';
import { IS_MOBILE_OR_TOUCH } from './perf';

/* ============================================================================
   DETERMINISTIC 2D VALUE NOISE & FBM FOR NATURAL COASTAL TERRAIN
   ============================================================================ */
function hash2(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function sampleNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function sampleFbm(x: number, z: number, seed: number): number {
  let v = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    v += sampleNoise2D(x * freq, z * freq, seed + i * 19.3) * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return v;
}

/* ============================================================================
   SHARED TEXTURED COASTAL MATERIAL LIBRARY (DAY / SUNSET REACTIVE)
   ============================================================================ */
export interface CoastalMaterials {
  plaster: THREE.MeshStandardMaterial;
  lighthouseTower: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  woodWarm: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  stoneDark: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  ironDark: THREE.MeshStandardMaterial;
  stripeRed: THREE.MeshStandardMaterial;
  sailCloth: THREE.MeshStandardMaterial;
  glassLantern: THREE.MeshPhysicalMaterial;
  warmWindow: THREE.MeshStandardMaterial;
  lanternCore: THREE.MeshStandardMaterial;
  foliageDeep: THREE.MeshStandardMaterial;
  foliageMid: THREE.MeshStandardMaterial;
  foliageCrown: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  cloudMat: THREE.MeshStandardMaterial;
  seagullMat: THREE.MeshStandardMaterial;
  flowerYellow: THREE.MeshStandardMaterial;
  flowerWhite: THREE.MeshStandardMaterial;
  flowerCoral: THREE.MeshStandardMaterial;
  updatePalette: (pal: StudioPalette) => void;
}

export function createCoastalMaterials(tex: ProceduralTextureSuite, pal: StudioPalette): CoastalMaterials {
  const plaster = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: tex.plaster.diff,
    normalMap: tex.plaster.nor,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: tex.plaster.rough,
    roughness: 0.9,
    metalness: 0.02,
  });

  const lighthouseTower = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: tex.lighthouseStripes,
    normalMap: tex.plaster.nor,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: tex.plaster.rough,
    roughness: 0.75,
    metalness: 0.04,
  });

  const terracotta = new THREE.MeshStandardMaterial({
    color: '#f2d9cb',
    map: tex.terracotta.diff,
    normalMap: tex.terracotta.nor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: tex.terracotta.rough,
    roughness: 0.85,
    metalness: 0.04,
  });

  const woodWarm = new THREE.MeshStandardMaterial({
    color: '#d8c5b4',
    map: tex.wood.diff,
    normalMap: tex.wood.nor,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: tex.wood.rough,
    roughness: 0.9,
    metalness: 0.03,
  });

  const woodDark = new THREE.MeshStandardMaterial({
    color: '#8f7560',
    map: tex.wood.diff,
    normalMap: tex.wood.nor,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: tex.wood.rough,
    roughness: 0.92,
    metalness: 0.04,
  });

  const stone = new THREE.MeshStandardMaterial({
    color: '#efeae2',
    map: tex.cobble.diff,
    normalMap: tex.cobble.nor,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: tex.cobble.rough,
    roughness: 0.92,
    metalness: 0.03,
  });

  const stoneDark = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: tex.rock.diff,
    normalMap: tex.rock.nor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: tex.rock.rough,
    roughness: 0.88,
    metalness: 0.03,
  });

  const copper = new THREE.MeshStandardMaterial({
    color: pal.copper,
    normalMap: tex.plaster.nor,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.36,
    metalness: 0.6,
  });

  const brass = new THREE.MeshStandardMaterial({
    color: '#E7BD64',
    roughness: 0.22,
    metalness: 0.88,
  });

  const ironDark = new THREE.MeshStandardMaterial({
    color: pal.ironDark,
    roughness: 0.38,
    metalness: 0.76,
  });

  const stripeRed = new THREE.MeshStandardMaterial({
    color: pal.stripeRed,
    normalMap: tex.plaster.nor,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.55,
    metalness: 0.05,
  });

  const sailCloth = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: tex.sailCloth,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const glassLantern = new THREE.MeshPhysicalMaterial({
    color: '#FFFDF5',
    roughness: 0.06,
    metalness: 0.12,
    transparent: true,
    opacity: 0.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });

  const warmWindow = new THREE.MeshStandardMaterial({
    color: pal.warmGlow,
    emissive: pal.warmGlow,
    emissiveIntensity: pal.windowGlowIntensity,
    roughness: 0.22,
    toneMapped: false,
  });

  const lanternCore = new THREE.MeshStandardMaterial({
    color: '#FFF3C4',
    emissive: pal.warmGlow,
    emissiveIntensity: 3.4,
    roughness: 0.1,
    toneMapped: false,
  });

  const foliageDeep = new THREE.MeshStandardMaterial({
    color: pal.foliageDeep,
    bumpMap: tex.foliageNoise,
    bumpScale: 0.05,
    roughness: 0.82,
    metalness: 0.02,
  });

  const foliageMid = new THREE.MeshStandardMaterial({
    color: pal.foliageMid,
    bumpMap: tex.foliageNoise,
    bumpScale: 0.05,
    roughness: 0.78,
    metalness: 0.02,
  });

  const foliageCrown = new THREE.MeshStandardMaterial({
    color: pal.foliageCrown,
    bumpMap: tex.foliageNoise,
    bumpScale: 0.045,
    roughness: 0.74,
    metalness: 0.02,
  });

  const bark = new THREE.MeshStandardMaterial({
    color: '#7f624c',
    map: tex.wood.diff,
    normalMap: tex.wood.nor,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.94,
  });

  const cloudMat = new THREE.MeshStandardMaterial({
    color: pal.cloudTop,
    roughness: 0.95,
    metalness: 0.0,
  });

  const seagullMat = new THREE.MeshStandardMaterial({
    color: '#FFFDF8',
    roughness: 0.65,
    side: THREE.DoubleSide,
  });

  const flowerYellow = new THREE.MeshStandardMaterial({
    color: '#F7D252',
    roughness: 0.55,
  });
  const flowerWhite = new THREE.MeshStandardMaterial({
    color: '#FFF9EC',
    roughness: 0.55,
  });
  const flowerCoral = new THREE.MeshStandardMaterial({
    color: '#EF6D56',
    roughness: 0.55,
  });

  const updatePalette = (next: StudioPalette): void => {
    copper.color.set(next.copper);
    ironDark.color.set(next.ironDark);
    stripeRed.color.set(next.stripeRed);
    foliageDeep.color.set(next.foliageDeep);
    foliageMid.color.set(next.foliageMid);
    foliageCrown.color.set(next.foliageCrown);
    cloudMat.color.set(next.cloudTop);
    warmWindow.color.set(next.warmGlow);
    warmWindow.emissive.set(next.warmGlow);
    warmWindow.emissiveIntensity = next.windowGlowIntensity;
    lanternCore.emissive.set(next.warmGlow);
    lanternCore.emissiveIntensity = next.isDark ? 4.2 : 3.1;
  };

  return {
    plaster,
    lighthouseTower,
    terracotta,
    woodWarm,
    woodDark,
    stone,
    stoneDark,
    copper,
    brass,
    ironDark,
    stripeRed,
    sailCloth,
    glassLantern,
    warmWindow,
    lanternCore,
    foliageDeep,
    foliageMid,
    foliageCrown,
    bark,
    cloudMat,
    seagullMat,
    flowerYellow,
    flowerWhite,
    flowerCoral,
    updatePalette,
  };
}

/* ============================================================================
   SCULPTED COASTAL TERRAIN WITH EXACT HEIGHT SAMPLING & BIOME STRATA
   ============================================================================ */
export interface TerrainSharedUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
}

export interface TerrainHandle {
  mesh: THREE.Mesh;
  sampleHeight: (x: number, z: number) => number;
}

export interface CoastalTerrainOptions {
  radius: number;
  seed: number;
  tex: ProceduralTextureSuite;
  sharedUniforms: TerrainSharedUniforms;
  coveDir?: [number, number]; // normalized direction where beach sand extends higher
  heightFn: (x: number, z: number, normR: number, angle: number) => number;
}

export function createCoastalTerrain(opts: CoastalTerrainOptions): TerrainHandle {
  const rings = IS_MOBILE_OR_TOUCH ? 36 : 56;
  const segs = IS_MOBILE_OR_TOUCH ? 56 : 84;
  const { radius, seed, heightFn, tex, sharedUniforms } = opts;

  const coastScaleAt = (angle: number): number =>
    1 +
    Math.sin(angle * 2 + seed) * 0.1 +
    Math.cos(angle * 3 - seed * 1.4) * 0.08 +
    Math.sin(angle * 5 + seed * 0.7) * 0.04;

  const evalHeight = (x: number, z: number): number => {
    const r = Math.hypot(x, z);
    const angle = Math.atan2(z, x);
    const localMaxR = radius * coastScaleAt(angle);
    const normR = Math.min(1.45, r / Math.max(0.001, localMaxR));
    return heightFn(x, z, normR, angle);
  };

  const vertCount = 1 + rings * segs;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const biomes = new Float32Array(vertCount * 3); // x: grassWeight, y: rockWeight, z: ambientOcclusion

  // Center vertex
  const h0 = evalHeight(0, 0);
  positions[0] = 0;
  positions[1] = h0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5;

  let ptr = 1;
  for (let ri = 1; ri <= rings; ri++) {
    const t = ri / rings;
    const radialT = Math.pow(t, 0.94);
    for (let si = 0; si < segs; si++) {
      const angle = (si / segs) * Math.PI * 2;
      const localMaxR = radius * coastScaleAt(angle);
      // Drop underwater apron cleanly near the coast so no sprawling dark skirt shows through clear water
      const r = radialT * localMaxR * 1.16;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const normR = r / localMaxR;
      const y = heightFn(x, z, normR, angle) - Math.max(0, normR - 0.9) * 5.2;

      positions[ptr * 3] = x;
      positions[ptr * 3 + 1] = y;
      positions[ptr * 3 + 2] = z;

      uvs[ptr * 2] = x * 0.45 + 0.5;
      uvs[ptr * 2 + 1] = z * 0.45 + 0.5;
      ptr++;
    }
  }

  const indices: number[] = [];
  for (let si = 0; si < segs; si++) {
    const next = (si + 1) % segs;
    indices.push(0, 1 + next, 1 + si);
  }
  for (let ri = 0; ri < rings - 1; ri++) {
    const baseA = 1 + ri * segs;
    const baseB = 1 + (ri + 1) * segs;
    for (let si = 0; si < segs; si++) {
      const next = (si + 1) % segs;
      const a0 = baseA + si;
      const a1 = baseA + next;
      const b0 = baseB + si;
      const b1 = baseB + next;
      indices.push(a0, a1, b1);
      indices.push(a0, b1, b0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const normals = geo.getAttribute('normal') as THREE.BufferAttribute;

  for (let i = 0; i < vertCount; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const ny = normals.getY(i);
    const slope = 1 - Math.max(0, ny);
    const nMacro = sampleFbm(x * 0.9, z * 0.9, seed + 4.3);

    let coveBoost = 0;
    if (opts.coveDir) {
      const len = Math.max(0.01, Math.hypot(x, z));
      const dot = (x * opts.coveDir[0] + z * opts.coveDir[1]) / len;
      coveBoost = Math.max(0, dot) * 0.24;
    }

    const sandHeight = 0.34 + coveBoost + (nMacro - 0.5) * 0.14;
    const grassWeight = y > 0.14 ? THREE.MathUtils.smoothstep(y, sandHeight - 0.1, sandHeight + 0.22) : 0;
    const rockWeight = y > 0.12 ? THREE.MathUtils.smoothstep(slope, 0.14, 0.38) : THREE.MathUtils.smoothstep(slope, 0.28, 0.55) * 0.5;
    const ao = THREE.MathUtils.clamp(0.84 + Math.min(0.18, Math.max(0, y) * 0.1) - slope * 0.14, 0.72, 1.04);

    biomes[i * 3] = grassWeight;
    biomes[i * 3 + 1] = rockWeight;
    biomes[i * 3 + 2] = ao;
  }
  geo.setAttribute('aBiome', new THREE.BufferAttribute(biomes, 3));

  // Real Photographed Poly Haven PBR Terrain Material: blends Sand, Coastal Rock & Lush Meadow
  // + glistening wet tidal shoreline + live shimmering underwater caustics!
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    normalMap: tex.sand.nor,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.9,
    metalness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSandMap = { value: tex.sand.diff };
    shader.uniforms.uRockMap = { value: tex.rock.diff };
    shader.uniforms.uGrassMap = { value: tex.grass.diff };
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uSunDir = sharedUniforms.uSunDir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aBiome;
        varying vec3 vBiome;
        varying vec3 vWorldPosT;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBiome = aBiome;
        vWorldPosT = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uSandMap;
        uniform sampler2D uRockMap;
        uniform sampler2D uGrassMap;
        uniform float uTime;
        uniform vec3 uSunDir;
        varying vec3 vBiome;
        varying vec3 vWorldPosT;
        ${COMMON_NOISE_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 tUv = vWorldPosT.xz * 0.45;
        vec3 sandTex  = texture2D(uSandMap, tUv).rgb * vec3(1.26, 1.18, 1.02);
        vec3 rockTex  = texture2D(uRockMap, tUv * 0.85).rgb * vec3(1.18, 1.14, 1.06);
        vec3 grassTex = texture2D(uGrassMap, tUv * 0.88).rgb * vec3(0.95, 1.22, 0.76);
        vec3 biomeAlbedo = mix(sandTex, grassTex, vBiome.x);
        biomeAlbedo = mix(biomeAlbedo, rockTex, vBiome.y);
        float tidalWet = smoothstep(0.11, -0.05, vWorldPosT.y);
        biomeAlbedo *= mix(1.0, 0.62, tidalWet);
        biomeAlbedo *= vBiome.z;
        diffuseColor.rgb *= biomeAlbedo;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wetGloss = smoothstep(0.24, -0.02, vWorldPosT.y) * smoothstep(-0.5, -0.02, vWorldPosT.y);
        roughnessFactor = mix(roughnessFactor, 0.22, wetGloss * 0.85);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float subDepth = 0.05 - vWorldPosT.y;
        if (subDepth > 0.0) {
          vec2 cFlow = normalize(uSunDir.xz + vec2(0.0001)) * uTime * 0.25;
          float c1 = underwaterCaustics(vWorldPosT.xz * 0.16 + cFlow, uTime * 0.65);
          float c2 = underwaterCaustics(vWorldPosT.xz * 0.24 - cFlow * 0.7 + 11.0, uTime * 0.82);
          float caus = min(c1, c2) + 0.35 * c1 * c2;
          float edgeFade = smoothstep(0.0, 0.12, subDepth) * exp(-subDepth * 0.38);
          totalEmissiveRadiance += vec3(1.0, 0.96, 0.82) * caus * edgeFade * (0.45 + 0.85 * max(uSunDir.y, 0.15));
        }`,
      );
  };

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return { mesh, sampleHeight: evalHeight };
}

/* ============================================================================
   SCULPTED COASTAL LIMESTONE BOULDERS & LUSH PAINTERLY TREES
   ============================================================================ */
export function createCoastalBoulder(
  radius: number,
  seed: number,
  mat: THREE.Material,
  mossMat?: THREE.Material,
  squashY = 0.65,
): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = sampleFbm(vx * 2.1 + seed, vz * 2.1 - seed, seed + vy * 1.4);
    const scale = 0.78 + n * 0.44;
    pos.setXYZ(i, vx * scale, vy * scale * squashY, vz * scale);
  }
  geo.computeVertexNormals();
  const rock = new THREE.Mesh(geo, mat);
  rock.castShadow = true;
  rock.receiveShadow = true;
  group.add(rock);

  if (mossMat) {
    const moss = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.58, 10, 7), mossMat);
    moss.scale.set(1.05, 0.36, 0.95);
    moss.position.set(0, radius * squashY * 0.68, 0);
    moss.receiveShadow = true;
    group.add(moss);
  }
  return group;
}

/**
 * Lush Ghibli / Wind Waker style multi-puff coastal pine with curved bark trunk
 * and sunlit 3-tier painterly canopy clusters!
 */
export function createStylizedPine(scale: number, seed: number, mats: CoastalMaterials): THREE.Group {
  const g = new THREE.Group();
  const leanX = (hash2(seed, 1, 2.2) - 0.5) * 0.22;
  const leanZ = (hash2(seed, 2, 5.1) - 0.5) * 0.22;

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.06, 0),
    new THREE.Vector3(leanX * 0.45, 0.26, leanZ * 0.45),
    new THREE.Vector3(leanX * 0.85, 0.58, leanZ * 0.85),
    new THREE.Vector3(leanX * 1.0, 0.84, leanZ * 1.0),
  ]);
  const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.056, 7, false), mats.bark);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Soft overlapping organic canopy puffs: deep shadow under-tufts -> vibrant mid -> sunlit crown
  const puffs: [number, number, number, number, THREE.Material][] = [
    [leanX * 0.8 - 0.16, 0.58, leanZ * 0.8 + 0.12, 0.25, mats.foliageDeep],
    [leanX * 0.8 + 0.17, 0.6, leanZ * 0.8 - 0.1, 0.24, mats.foliageDeep],
    [leanX * 0.85 - 0.04, 0.64, leanZ * 0.85 - 0.16, 0.23, mats.foliageDeep],
    [leanX * 0.92 + 0.14, 0.76, leanZ * 0.92 + 0.12, 0.24, mats.foliageMid],
    [leanX * 0.92 - 0.15, 0.78, leanZ * 0.92 - 0.05, 0.23, mats.foliageMid],
    [leanX * 0.95 + 0.0, 0.82, leanZ * 0.95 - 0.12, 0.22, mats.foliageMid],
    [leanX * 1.02 + 0.06, 0.94, leanZ * 1.02 + 0.05, 0.22, mats.foliageCrown],
    [leanX * 1.0 - 0.07, 0.98, leanZ * 1.0 + 0.02, 0.17, mats.foliageCrown],
  ];

  for (let i = 0; i < puffs.length; i++) {
    const [px, py, pz, r, mat] = puffs[i];
    const geo = new THREE.IcosahedronGeometry(r, 2);
    const pos = geo.getAttribute('position');
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v);
      const vy = pos.getY(v);
      const vz = pos.getZ(v);
      const bump = 0.88 + sampleNoise2D(vx * 5 + seed + i, vz * 5 - i, seed) * 0.26;
      pos.setXYZ(v, vx * bump * 1.08, vy * bump * 0.82, vz * bump * 1.08);
    }
    geo.computeVertexNormals();
    const puff = new THREE.Mesh(geo, mat);
    puff.position.set(px, py, pz);
    puff.castShadow = true;
    puff.receiveShadow = true;
    g.add(puff);
  }

  g.scale.setScalar(scale);
  return g;
}

/** Tall slender Mediterranean Cypress tree (gorgeous around plaster villas & harbors!) */
export function createMediterraneanCypress(scale: number, seed: number, mats: CoastalMaterials): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.048, 0.35, 7), mats.bark);
  trunk.position.y = 0.12;
  trunk.castShadow = true;
  g.add(trunk);

  const layers: [number, number, THREE.Material][] = [
    [0.34, 0.19, mats.foliageDeep],
    [0.54, 0.21, mats.foliageDeep],
    [0.76, 0.18, mats.foliageMid],
    [0.98, 0.145, mats.foliageMid],
    [1.18, 0.105, mats.foliageCrown],
    [1.34, 0.065, mats.foliageCrown],
  ];
  layers.forEach(([y, r, mat], idx) => {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), mat);
    m.scale.set(1.0, 1.38, 1.0);
    m.position.set(
      (hash2(seed, idx, 1.1) - 0.5) * 0.03,
      y,
      (hash2(seed, idx, 4.3) - 0.5) * 0.03,
    );
    m.rotation.y = seed + idx * 1.2;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  });

  g.scale.setScalar(scale);
  return g;
}

/** Sunlit coastal meadow tuft with grass blades & occasional colorful coastal wildflowers */
export function createMeadowTuft(seed: number, mats: CoastalMaterials, withFlowers = true): THREE.Group {
  const g = new THREE.Group();
  const bladeGeo = new THREE.ConeGeometry(0.025, 0.15, 4);
  bladeGeo.translate(0, 0.075, 0);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + seed;
    const b = new THREE.Mesh(bladeGeo, i % 2 === 0 ? mats.foliageMid : mats.foliageCrown);
    b.position.set(Math.cos(a) * 0.035, -0.02, Math.sin(a) * 0.035);
    b.rotation.z = Math.cos(a) * 0.28;
    b.rotation.x = Math.sin(a) * 0.28;
    b.scale.setScalar(0.8 + hash2(seed, i, 2.7) * 0.5);
    g.add(b);
  }

  if (withFlowers) {
    const fMats = [mats.flowerYellow, mats.flowerWhite, mats.flowerCoral];
    const fMat = fMats[Math.floor(hash2(seed, 9, 3.1) * fMats.length)];
    for (let k = 0; k < 2; k++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 5), fMat);
      f.position.set(
        (hash2(seed, k, 5.5) - 0.5) * 0.12,
        0.11 + hash2(seed, k, 7.2) * 0.05,
        (hash2(seed, k, 9.8) - 0.5) * 0.12,
      );
      g.add(f);
    }
  }
  return g;
}

/* ============================================================================
   HERO LANDMARK 1 (SHORE SWEEPER): STRIPED LIGHTHOUSE, KEEPER'S COTTAGE & CAMP
   ============================================================================ */
export function createCoastalLighthouse(mats: CoastalMaterials): {
  group: THREE.Group;
  beamPivot: THREE.Group;
} {
  const g = new THREE.Group();

  // Heavy octagonal cobblestone bastion foundation
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.36, 8), mats.stone);
  plinth.position.y = 0.14;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  const plinthCap = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.49, 0.055, 8), mats.plaster);
  plinthCap.position.y = 0.33;
  plinthCap.castShadow = true;
  g.add(plinthCap);

  // Iconic crisp Red & White Striped Tapered Lighthouse Tower
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.37, 1.48, 28, 1, false), mats.lighthouseTower);
  tower.position.y = 1.07;
  tower.castShadow = true;
  tower.receiveShadow = true;
  g.add(tower);

  // Stone arched doorway vestibule facing the cove
  const entryBox = new THREE.Mesh(createRoundedBox(0.22, 0.32, 0.24, 0.025, 2), mats.plaster);
  entryBox.position.set(0.32, 0.49, 0.08);
  entryBox.rotation.y = -0.25;
  entryBox.castShadow = true;
  const door = new THREE.Mesh(createRoundedBox(0.05, 0.22, 0.12, 0.01, 2), mats.stripeRed);
  door.position.set(0.42, 0.46, 0.11);
  door.rotation.y = -0.25;
  const entryRoof = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.11, 4), mats.terracotta);
  entryRoof.position.set(0.32, 0.7, 0.08);
  entryRoof.rotation.y = Math.PI / 4 - 0.25;
  g.add(entryBox, door, entryRoof);

  // Two brass-rimmed glowing staircase porthole windows
  for (const [wy, ang] of [
    [0.86, 0.4],
    [1.36, -0.75],
  ]) {
    const rAtY = 0.35 - (wy - 0.34) * 0.08;
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 8, 14), mats.brass);
    frame.position.set(Math.cos(ang) * rAtY, wy, Math.sin(ang) * rAtY);
    frame.rotation.y = -ang + Math.PI / 2;
    const pane = new THREE.Mesh(new THREE.CircleGeometry(0.048, 12), mats.warmWindow);
    pane.position.set(Math.cos(ang) * (rAtY + 0.004), wy, Math.sin(ang) * (rAtY + 0.004));
    pane.rotation.y = -ang + Math.PI / 2;
    g.add(frame, pane);
  }

  // Cantilevered stone gallery deck + wrought-iron railing & stanchions
  const galleryDeck = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.27, 0.1, 20), mats.stone);
  galleryDeck.position.y = 1.84;
  galleryDeck.castShadow = true;
  g.add(galleryDeck);

  const railRing = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.012, 8, 24), mats.ironDark);
  railRing.rotation.x = Math.PI / 2;
  railRing.position.y = 2.02;
  g.add(railRing);

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6), mats.ironDark);
    post.position.set(Math.cos(a) * 0.33, 1.95, Math.sin(a) * 0.33);
    g.add(post);
  }

  // Lantern room: warm stone parapet + crystal glass + iron mullions + bright HDR Fresnel lens!
  const parapet = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.23, 0.12, 18), mats.stripeRed);
  parapet.position.y = 1.94;
  g.add(parapet);

  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.28, 18), mats.glassLantern);
  glass.position.y = 2.13;
  g.add(glass);

  const core = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), mats.lanternCore);
  core.position.y = 2.13;
  g.add(core);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const mullion = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.3, 6), mats.ironDark);
    mullion.position.set(Math.cos(a) * 0.212, 2.13, Math.sin(a) * 0.212);
    g.add(mullion);
  }

  // Oxidized verdigris copper dome + golden brass weathervane finial
  const cornice = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.04, 18), mats.ironDark);
  cornice.position.y = 2.28;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.215, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), mats.copper);
  dome.position.y = 2.29;
  dome.castShadow = true;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), mats.brass);
  ball.position.y = 2.52;
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.19, 8), mats.brass);
  spire.position.y = 2.62;
  g.add(cornice, dome, ball, spire);

  // Soft volumetric distance-faded lighthouse beam (shown only at Sunset/Dusk — zero hard cone edges!)
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 2.13;
  beamPivot.visible = false;
  const beamGeo = new THREE.ConeGeometry(0.56, 2.8, 20, 1, true);
  beamGeo.translate(0, -1.4, 0);
  beamGeo.rotateZ(Math.PI / 2);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNorm = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        // vUv.y = 1 near lantern tip, 0 at far open mouth -> smooth falloff with zero circular edge!
        float axial = smoothstep(0.0, 0.65, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
        float edge = pow(abs(dot(normalize(vNorm), normalize(vView))), 1.8);
        float alpha = axial * edge * 0.28;
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.55) * alpha, alpha);
      }
    `,
  });
  const beam1 = new THREE.Mesh(beamGeo, beamMat);
  const beam2 = new THREE.Mesh(beamGeo, beamMat);
  beam2.rotation.y = Math.PI;
  beam1.raycast = () => {};
  beam2.raycast = () => {};
  beamPivot.add(beam1, beam2);
  g.add(beamPivot);

  return { group: g, beamPivot };
}

/** Cozy Mediterranean whitewashed keeper's cottage with scalloped terracotta roof & glowing windows */
export function createKeepersCottage(mats: CoastalMaterials): {
  group: THREE.Group;
  smokePuffs: { mesh: THREE.Mesh; phase: number }[];
} {
  const g = new THREE.Group();

  // Cobblestone base foundation
  const base = new THREE.Mesh(createRoundedBox(0.78, 0.18, 0.58, 0.02, 2), mats.stone);
  base.position.y = 0.04;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  // Stucco plaster house body
  const body = new THREE.Mesh(createRoundedBox(0.72, 0.42, 0.52, 0.025, 2), mats.plaster);
  body.position.y = 0.32;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Pitched gabled scalloped terracotta roof (2 sloped roof slabs + timber ridge beam)
  const roofPitch = 0.52;
  const slopeGeo = createRoundedBox(0.84, 0.055, 0.39, 0.012, 2);
  const roofL = new THREE.Mesh(slopeGeo, mats.terracotta);
  roofL.position.set(0, 0.61, -0.155);
  roofL.rotation.x = -roofPitch;
  roofL.castShadow = true;
  roofL.receiveShadow = true;

  const roofR = new THREE.Mesh(slopeGeo, mats.terracotta);
  roofR.position.set(0, 0.61, 0.155);
  roofR.rotation.x = roofPitch;
  roofR.castShadow = true;
  roofR.receiveShadow = true;

  // Triangular gable end walls filling under the pitched roof
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.26, 0);
  gableShape.lineTo(0.26, 0);
  gableShape.lineTo(0, 0.19);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.71, bevelEnabled: false });
  gableGeo.rotateY(Math.PI / 2);
  gableGeo.translate(-0.355, 0.52, 0);
  const gable = new THREE.Mesh(gableGeo, mats.plaster);
  gable.castShadow = true;

  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.85, 8), mats.terracotta);
  ridge.rotation.z = Math.PI / 2;
  ridge.position.y = 0.715;
  g.add(gable, roofL, roofR, ridge);

  // Warm glowing cottage windows + painted timber shutters on front & back
  for (const wx of [-0.18, 0.18]) {
    for (const wz of [0.262, -0.262]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.15, 0.018), mats.warmWindow);
      win.position.set(wx, 0.33, wz);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.025, 0.045), mats.woodWarm);
      sill.position.set(wx, 0.245, wz);
      const shutL = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.155, 0.022), mats.copper);
      shutL.position.set(wx - 0.095, 0.33, wz);
      const shutR = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.155, 0.022), mats.copper);
      shutR.position.set(wx + 0.095, 0.33, wz);
      g.add(win, sill, shutL, shutR);
    }
  }

  // Wooden cottage door on side end
  const door = new THREE.Mesh(createRoundedBox(0.03, 0.24, 0.15, 0.01, 2), mats.woodDark);
  door.position.set(0.36, 0.24, 0);
  g.add(door);

  // Stone chimney + 3 drifting animated white chimney smoke puffs
  const chimney = new THREE.Mesh(createRoundedBox(0.12, 0.36, 0.12, 0.015, 2), mats.stone);
  chimney.position.set(-0.22, 0.76, -0.09);
  chimney.castShadow = true;
  g.add(chimney);

  const smokePuffs: { mesh: THREE.Mesh; phase: number }[] = [];
  const puffMat = new THREE.MeshStandardMaterial({
    color: '#FFFDF8',
    transparent: true,
    opacity: 0.62,
    roughness: 1.0,
    depthWrite: false,
  });
  for (let i = 0; i < 3; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), puffMat);
    puff.position.set(-0.22, 0.98, -0.09);
    puff.raycast = () => {};
    g.add(puff);
    smokePuffs.push({ mesh: puff, phase: i * 0.33 });
  }

  return { group: g, smokePuffs };
}

/** Sunlit striped beach umbrella, wooden gear crate & Shore Sweeper miniature metal detector */
export function createBeachCamp(mats: CoastalMaterials): THREE.Group {
  const g = new THREE.Group();

  // Tilted red-and-cream striped coastal beach umbrella!
  const umb = new THREE.Group();
  umb.position.set(-0.28, 0, -0.14);
  umb.rotation.set(0.12, 0.3, -0.16);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.54, 8), mats.woodWarm);
  pole.position.y = 0.24;
  pole.castShadow = true;
  umb.add(pole);

  // 8 alternating coral-red & warm cream umbrella gores
  const goreCount = 8;
  for (let i = 0; i < goreCount; i++) {
    const a0 = (i / goreCount) * Math.PI * 2;
    const goreGeo = new THREE.ConeGeometry(0.32, 0.12, 2, 1, false, a0, (Math.PI * 2) / goreCount + 0.02);
    const gore = new THREE.Mesh(goreGeo, i % 2 === 0 ? mats.stripeRed : mats.plaster);
    gore.position.y = 0.49;
    gore.castShadow = true;
    gore.receiveShadow = true;
    umb.add(gore);
  }
  const umbTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), mats.brass);
  umbTip.position.y = 0.56;
  umb.add(umbTip);
  g.add(umb);

  // Weathered wooden scavenging crate
  const crate = new THREE.Mesh(createRoundedBox(0.24, 0.16, 0.18, 0.016, 2), mats.woodWarm);
  crate.position.set(0.12, 0.07, 0.06);
  crate.rotation.y = 0.25;
  crate.castShadow = true;
  crate.receiveShadow = true;
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.032, 0.19), mats.ironDark);
  strap.position.set(0.12, 0.07, 0.06);
  strap.rotation.y = 0.25;
  g.add(crate, strap);

  // Miniature Shore Sweeper metal detector leaned against the crate
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.48, 8), mats.ironDark);
  shaft.position.set(0.26, 0.18, 0.16);
  shaft.rotation.z = -0.34;
  shaft.rotation.x = 0.16;
  shaft.castShadow = true;
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.015, 8, 18), mats.brass);
  coil.rotation.x = Math.PI / 2;
  coil.position.set(0.35, 0.025, 0.21);
  const ctrl = new THREE.Mesh(createRoundedBox(0.06, 0.04, 0.08, 0.008, 2), mats.stripeRed);
  ctrl.position.set(0.21, 0.34, 0.13);
  g.add(shaft, coil, ctrl);

  return g;
}

/** Weathered 14-plank cedar jetty with mooring bollards & glowing brass pier lamp */
export function createCedarJetty(mats: CoastalMaterials, length = 1.45): THREE.Group {
  const g = new THREE.Group();

  // Longitudinal timber stringers
  for (const sz of [-0.2, 0.2]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(length, 0.055, 0.06), mats.woodDark);
    beam.position.set(length * 0.46, 0.02, sz);
    beam.castShadow = true;
    g.add(beam);
  }

  // Hand-laid individual cedar planks with subtle organic spacing & tilt
  const planks = Math.round(length * 9.5);
  for (let i = 0; i < planks; i++) {
    const t = i / Math.max(1, planks - 1);
    const px = 0.04 + t * (length - 0.08);
    const plank = new THREE.Mesh(createRoundedBox(0.088, 0.032, 0.56, 0.007, 2), i % 3 === 0 ? mats.woodDark : mats.woodWarm);
    plank.position.set(px, 0.062 + (hash2(i, 1, 3.2) - 0.5) * 0.006, (hash2(i, 2, 7.1) - 0.5) * 0.015);
    plank.rotation.y = (hash2(i, 3, 5.4) - 0.5) * 0.04;
    plank.castShadow = true;
    plank.receiveShadow = true;
    g.add(plank);
  }

  // Mooring pilings dipping cleanly into the water
  const pilingXs = [0.22, length * 0.55, length - 0.06];
  for (const px of pilingXs) {
    for (const pz of [-0.28, 0.28]) {
      const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.85, 9), mats.woodDark);
      pile.position.set(px, -0.18, pz);
      pile.castShadow = true;
      g.add(pile);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.025, 9), mats.brass);
      cap.position.set(px, 0.25, pz);
      g.add(cap);
    }
  }

  // Curved iron pier lamppost + glowing warm glass lantern at dock end
  const lampX = length - 0.06;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.54, 8), mats.ironDark);
  post.position.set(lampX, 0.48, -0.28);
  post.castShadow = true;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.018, 0.018), mats.ironDark);
  arm.position.set(lampX - 0.06, 0.74, -0.28);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.055, 8), mats.copper);
  hood.position.set(lampX - 0.12, 0.72, -0.28);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), mats.warmWindow);
  bulb.position.set(lampX - 0.12, 0.67, -0.28);
  g.add(post, arm, hood, bulb);

  return g;
}

/* ============================================================================
   HERO LANDMARK 2 (PROJECT 02): HIGHLAND WINDMILL WATCHTOWER & WATERFALL
   ============================================================================ */
export function createHighlandWatchtower(mats: CoastalMaterials): {
  group: THREE.Group;
  windmillBlades: THREE.Group;
  beaconOrb: THREE.Mesh;
} {
  const g = new THREE.Group();

  // Tapering cobblestone circular tower base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.5, 0.82, 14), mats.stone);
  base.position.y = 0.36;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  // Cantilevered warm timber gallery collar + wooden support brackets
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.09, 14), mats.woodWarm);
  deck.position.y = 0.8;
  deck.castShadow = true;
  g.add(deck);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.22, 0.045), mats.woodDark);
    strut.position.set(Math.cos(a) * 0.4, 0.68, Math.sin(a) * 0.4);
    strut.rotation.z = -Math.cos(a) * 0.45;
    strut.rotation.x = Math.sin(a) * 0.45;
    g.add(strut);
  }

  // Upper stucco observatory room with glowing warm arched windows
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.36, 0.42, 14), mats.plaster);
  upper.position.y = 1.04;
  upper.castShadow = true;
  g.add(upper);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, 0.04), mats.warmWindow);
    win.position.set(Math.cos(a) * 0.34, 1.04, Math.sin(a) * 0.34);
    win.rotation.y = -a + Math.PI / 2;
    g.add(win);
  }

  // Oxidized verdigris copper dome + brass finial + warm beacon orb
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), mats.copper);
  dome.position.y = 1.24;
  dome.castShadow = true;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.022, 0.32, 8), mats.brass);
  mast.position.y = 1.72;
  const beaconOrb = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), mats.lanternCore);
  beaconOrb.position.y = 1.9;
  g.add(dome, mast, beaconOrb);

  // Iconic 4-blade coastal wooden & cream-canvas windmill sails!
  const windmillBlades = new THREE.Group();
  windmillBlades.position.set(0.38, 1.02, 0.08);
  windmillBlades.rotation.y = 0.2;

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 10), mats.woodDark);
  hub.rotation.z = Math.PI / 2;
  windmillBlades.add(hub);

  for (let i = 0; i < 4; i++) {
    const armGroup = new THREE.Group();
    armGroup.rotation.x = (i / 4) * Math.PI * 2;
    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.68, 0.032), mats.woodDark);
    spar.position.set(0.04, 0.34, 0);
    spar.castShadow = true;
    const sail = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.52, 0.16), mats.sailCloth);
    sail.position.set(0.045, 0.4, 0.085);
    sail.rotation.y = 0.22; // angled slightly to catch the sea breeze
    sail.castShadow = true;
    armGroup.add(spar, sail);
    windmillBlades.add(armGroup);
  }
  g.add(windmillBlades);

  return { group: g, windmillBlades, beaconOrb };
}

/** Sparkling animated waterfall shader ribbon plunging down a coastal cliff into foaming surf */
export function createAnimatedWaterfall(): {
  group: THREE.Group;
  uniforms: { uTime: { value: number }; uColor: { value: THREE.Color }; uFoam: { value: THREE.Color } };
} {
  const g = new THREE.Group();
  const uniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color('#47D8CC') },
    uFoam: { value: new THREE.Color('#FAFEFF') },
  };

  // Gently curving ribbon geometry plunging from cliff ledge (y=1.18) down into sea (y=-0.05)
  const geo = new THREE.PlaneGeometry(0.36, 1.32, 6, 18);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i); // +0.66 top to -0.66 bottom
    const t = 1 - (vy + 0.66) / 1.32; // 0 at top -> 1 at water
    const curveOut = Math.sin(t * Math.PI * 0.5) * 0.38;
    const flare = 1 + t * 0.35;
    pos.setXYZ(i, vx * flare, (1 - t) * 1.18 - 0.04, curveOut);
  }
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uFoam;
      varying vec2 vUv;
      void main() {
        float edgeFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
        float streak1 = sin(vUv.x * 26.0 + sin(vUv.y * 8.0 + uTime * 3.5)) * 0.5 + 0.5;
        float streak2 = sin(vUv.x * 42.0 - uTime * 2.0 + vUv.y * 18.0 + uTime * 6.0) * 0.5 + 0.5;
        float flow = smoothstep(0.32, 0.92, streak1 * 0.55 + streak2 * 0.45);
        float lipFoam = smoothstep(0.82, 0.98, vUv.y) + smoothstep(0.22, 0.0, vUv.y);
        vec3 col = mix(uColor, uFoam, clamp(flow * 0.65 + lipFoam * 0.85, 0.0, 1.0));
        gl_FragColor = vec4(col, edgeFade * 0.88);
      }
    `,
  });

  const ribbon = new THREE.Mesh(geo, mat);
  ribbon.raycast = () => {};
  g.add(ribbon);

  // Foaming plunge splash ring at the base of the waterfall
  const poolGeo = new THREE.CircleGeometry(0.42, 20);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uFoam;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float ring = sin(d * 18.0 - uTime * 5.2) * 0.5 + 0.5;
        float alpha = (1.0 - smoothstep(0.25, 1.0, d)) * (0.45 + ring * 0.55);
        gl_FragColor = vec4(uFoam, alpha * 0.85);
      }
    `,
  });
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.position.set(0, 0.04, 0.4);
  pool.raycast = () => {};
  g.add(pool);

  return { group: g, uniforms };
}

/* ============================================================================
   HERO LANDMARK 3 (POCKET LAB): STILT BOATHOUSE & ARCHED ROPE FOOTBRIDGE
   ============================================================================ */
export function createStiltBoathouse(mats: CoastalMaterials): THREE.Group {
  const g = new THREE.Group();

  // Wooden stilt deck resting over sandy shallow beach
  const deck = new THREE.Mesh(createRoundedBox(0.96, 0.06, 0.86, 0.015, 2), mats.woodWarm);
  deck.position.y = 0.24;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  for (const px of [-0.4, 0.4]) {
    for (const pz of [-0.36, 0.36]) {
      const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.72, 8), mats.woodDark);
      pile.position.set(px, -0.1, pz);
      pile.castShadow = true;
      g.add(pile);
    }
  }

  // Cozy whitewashed workshop house sitting on back half of deck
  const body = new THREE.Mesh(createRoundedBox(0.68, 0.42, 0.56, 0.025, 2), mats.plaster);
  body.position.set(-0.08, 0.48, -0.06);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Terracotta gable roof with overhanging front veranda awning!
  const roofGeo = createRoundedBox(0.84, 0.055, 0.42, 0.012, 2);
  const roofL = new THREE.Mesh(roofGeo, mats.terracotta);
  roofL.position.set(-0.06, 0.78, -0.22);
  roofL.rotation.x = -0.48;
  roofL.castShadow = true;
  const roofR = new THREE.Mesh(roofGeo, mats.terracotta);
  roofR.position.set(-0.06, 0.78, 0.11);
  roofR.rotation.x = 0.48;
  roofR.castShadow = true;
  g.add(roofL, roofR);

  // Warm glowing workshop windows + wide wooden boat-bay doorway
  const win1 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.15, 0.025), mats.warmWindow);
  win1.position.set(-0.18, 0.5, 0.225);
  const win2 = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.15, 0.18), mats.warmWindow);
  win2.position.set(0.265, 0.5, -0.06);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.05), mats.copper);
  frame.position.set(-0.18, 0.41, 0.225);
  g.add(win1, win2, frame);

  // Painted red life-preserver ring hanging on the workshop wall!
  const lifeRing = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.022, 8, 16), mats.stripeRed);
  lifeRing.position.set(0.12, 0.48, 0.23);
  g.add(lifeRing);

  // Tiny brass lamp post on deck corner
  const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.42, 7), mats.ironDark);
  lPost.position.set(0.38, 0.45, 0.32);
  const lBulb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), mats.warmWindow);
  lBulb.position.set(0.38, 0.67, 0.32);
  g.add(lPost, lBulb);

  return g;
}

/** Gracefully arched cedar plank & curved catenary-rope suspension bridge */
export function createRopeFootbridge(mats: CoastalMaterials): THREE.Group {
  const g = new THREE.Group();
  const span = 1.56;

  // 12 arched wooden deck planks
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const x = -span * 0.5 + t * span;
    const archY = Math.sin(t * Math.PI) * 0.16;
    const plank = new THREE.Mesh(createRoundedBox(0.1, 0.032, 0.38, 0.007, 2), i % 2 === 0 ? mats.woodWarm : mats.woodDark);
    plank.position.set(x, archY, 0);
    plank.rotation.z = Math.cos(t * Math.PI) * 0.2;
    plank.castShadow = true;
    plank.receiveShadow = true;
    g.add(plank);
  }

  // Timber anchor posts + curved rope handrails on both sides
  for (const sz of [-0.2, 0.2]) {
    for (const px of [-span * 0.46, 0, span * 0.46]) {
      const h = px === 0 ? 0.56 : 0.46;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, h, 7), mats.woodDark);
      post.position.set(px, h * 0.5 - 0.04, sz);
      post.castShadow = true;
      g.add(post);
    }

    const ropeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-span * 0.46, 0.36, sz),
      new THREE.Vector3(-span * 0.23, 0.34, sz),
      new THREE.Vector3(0, 0.46, sz),
      new THREE.Vector3(span * 0.23, 0.34, sz),
      new THREE.Vector3(span * 0.46, 0.36, sz),
    ]);
    const rope = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 20, 0.012, 6, false), mats.plaster);
    g.add(rope);
  }

  return g;
}

/* ============================================================================
   HERO LANDMARK 4 (VDV STUDIO): MEDITERRANEAN STONE HARBOR CITADEL & V·D·V
   ============================================================================ */
export function createHarborCitadel(
  mats: CoastalMaterials,
): {
  group: THREE.Group;
  hopTargets: { mesh: THREE.Object3D; baseY: number; vel: number; y: number; delay: number }[];
  beaconOrb: THREE.Mesh;
} {
  const g = new THREE.Group();

  // Circular terraced cobblestone harbor bastion plaza
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.66, 0.44, 24), mats.stone);
  plaza.position.y = 0.28;
  plaza.castShadow = true;
  plaza.receiveShadow = true;
  g.add(plaza);

  const upperTerrace = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.24, 0.2, 24), mats.plaster);
  upperTerrace.position.y = 0.56;
  upperTerrace.castShadow = true;
  upperTerrace.receiveShadow = true;
  g.add(upperTerrace);

  // Curved whitewashed colonnade backdrop wall with terracotta coping behind the VDV letters
  const archWall = new THREE.Group();
  archWall.position.set(0, 0.66, -0.68);
  for (const px of [-0.72, -0.24, 0.24, 0.72]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.52, 10), mats.plaster);
    col.position.set(px, 0.26, 0);
    col.castShadow = true;
    archWall.add(col);
  }
  const lintel = new THREE.Mesh(createRoundedBox(1.62, 0.1, 0.18, 0.02, 2), mats.plaster);
  lintel.position.set(0, 0.54, 0);
  lintel.castShadow = true;
  const coping = new THREE.Mesh(createRoundedBox(1.7, 0.06, 0.24, 0.015, 2), mats.terracotta);
  coping.position.set(0, 0.61, 0);
  coping.castShadow = true;
  archWall.add(lintel, coping);
  g.add(archWall);

  // Warm brass harbor lantern bollards flanking the terrace entrance
  let beaconOrb!: THREE.Mesh;
  for (const lx of [-0.95, 0.95]) {
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.44, 10), mats.stone);
    bollard.position.set(lx, 0.68, 0.76);
    bollard.castShadow = true;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), mats.warmWindow);
    orb.position.set(lx, 0.95, 0.76);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.05, 8), mats.copper);
    cap.position.set(lx, 1.02, 0.76);
    g.add(bollard, orb, cap);
    beaconOrb = orb;
  }

  // Cedar harbor landing pier extending forward from the cobblestone plaza
  const pier = createCedarJetty(mats, 1.32);
  pier.position.set(-0.55, 0.14, 1.18);
  pier.rotation.y = -Math.PI * 0.68;
  g.add(pier);

  // Sculpted monumental V · D · V architectural letters on brass shadow-gap pedestals
  const makeLetter = (kind: 'V' | 'D', mat: THREE.Material): THREE.Group => {
    const lg = new THREE.Group();
    const ped = new THREE.Mesh(createRoundedBox(0.5, 0.06, 0.24, 0.012, 2), mats.brass);
    ped.position.y = -0.34;
    ped.castShadow = true;
    lg.add(ped);

    if (kind === 'V') {
      const barGeo = createRoundedBox(0.125, 0.68, 0.16, 0.025, 2);
      const l = new THREE.Mesh(barGeo, mat);
      l.position.set(-0.135, 0.03, 0);
      l.rotation.z = 0.25;
      l.castShadow = true;
      const r = new THREE.Mesh(barGeo, mat);
      r.position.set(0.135, 0.03, 0);
      r.rotation.z = -0.25;
      r.castShadow = true;
      lg.add(l, r);
    } else {
      const s = new THREE.Shape();
      s.moveTo(-0.22, -0.33);
      s.lineTo(0.02, -0.33);
      s.absarc(0.02, 0, 0.33, -Math.PI / 2, Math.PI / 2, false);
      s.lineTo(-0.22, 0.33);
      s.closePath();

      const hole = new THREE.Path();
      hole.moveTo(-0.08, -0.19);
      hole.lineTo(0.01, -0.19);
      hole.absarc(0.01, 0, 0.19, -Math.PI / 2, Math.PI / 2, false);
      hole.lineTo(-0.08, 0.19);
      hole.closePath();
      s.holes.push(hole);

      const dGeo = new THREE.ExtrudeGeometry(s, {
        depth: 0.15,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.016,
        bevelSegments: 2,
        curveSegments: 16,
      });
      dGeo.translate(0, 0, -0.075);
      const mesh = new THREE.Mesh(dGeo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      lg.add(mesh);
    }
    return lg;
  };

  const hopTargets: { mesh: THREE.Object3D; baseY: number; vel: number; y: number; delay: number }[] = [];
  const letters: { kind: 'V' | 'D'; x: number; mat: THREE.Material }[] = [
    { kind: 'V', x: -0.62, mat: mats.plaster },
    { kind: 'D', x: 0.02, mat: mats.stripeRed },
    { kind: 'V', x: 0.66, mat: mats.plaster },
  ];
  for (const l of letters) {
    const lg = makeLetter(l.kind, l.mat);
    lg.position.set(l.x, 1.03, 0.04);
    g.add(lg);
    hopTargets.push({ mesh: lg, baseY: 1.03, vel: 0, y: 0, delay: 0 });
  }

  return { group: g, hopTargets, beaconOrb };
}

/* ============================================================================
   SAILING BOAT, CHANNEL BUOYS, DRIFTING CLOUDS & GLIDING SEABIRDS
   ============================================================================ */
/** Hand-crafted mahogany & white coastal sailboat with billowing woven linen sails */
export function createCoastalSailboat(mats: CoastalMaterials): {
  group: THREE.Group;
  sailPivot: THREE.Group;
} {
  const g = new THREE.Group();

  // Streamlined curved coastal sailboat hull
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 0.62);
  hullShape.bezierCurveTo(0.28, 0.36, 0.3, -0.26, 0.22, -0.52);
  hullShape.lineTo(-0.22, -0.52);
  hullShape.bezierCurveTo(-0.3, -0.26, -0.28, 0.36, 0, 0.62);

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.028,
    bevelSegments: 2,
    curveSegments: 16,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.14, 0);
  const hull = new THREE.Mesh(hullGeo, mats.plaster);
  hull.castShadow = true;
  hull.receiveShadow = true;
  g.add(hull);

  // Red coastal waterline stripe + warm mahogany deck & gunwale
  const deck = new THREE.Mesh(createRoundedBox(0.36, 0.04, 0.72, 0.015, 2), mats.woodWarm);
  deck.position.set(0, 0.16, -0.05);
  const keelBand = new THREE.Mesh(createRoundedBox(0.46, 0.045, 0.84, 0.02, 2), mats.stripeRed);
  keelBand.position.set(0, 0.05, -0.02);
  const cabin = new THREE.Mesh(createRoundedBox(0.24, 0.12, 0.32, 0.03, 2), mats.woodDark);
  cabin.position.set(0, 0.22, -0.14);
  cabin.castShadow = true;
  g.add(deck, keelBand, cabin);

  // Warm glowing brass bow lantern
  const bowLamp = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), mats.warmWindow);
  bowLamp.position.set(0, 0.24, 0.42);
  g.add(bowLamp);

  // Cedar mast + billowing woven linen mainsail & jib!
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 1.05, 8), mats.woodWarm);
  mast.position.set(0, 0.66, 0.06);
  mast.castShadow = true;
  g.add(mast);

  const sailPivot = new THREE.Group();
  sailPivot.position.set(0, 0.26, 0.06);

  // Gently curved 3D billowing mainsail mesh
  const mainGeo = new THREE.PlaneGeometry(0.46, 0.78, 6, 8);
  const mPos = mainGeo.getAttribute('position');
  for (let i = 0; i < mPos.count; i++) {
    const ux = (mPos.getX(i) + 0.23) / 0.46; // 0 at mast -> 1 at leech
    const uy = (mPos.getY(i) + 0.39) / 0.78; // 0 bottom -> 1 top
    // Taper to triangular Bermudan sail profile
    const maxW = (1 - uy * 0.88) * 0.46;
    const zPos = -ux * maxW;
    const billow = Math.sin(ux * Math.PI) * Math.sin(uy * Math.PI * 0.85) * 0.11;
    mPos.setXYZ(i, billow, uy * 0.82, zPos);
  }
  mainGeo.computeVertexNormals();
  const mainSail = new THREE.Mesh(mainGeo, mats.sailCloth);
  mainSail.castShadow = true;
  sailPivot.add(mainSail);

  // Boom & pennant
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.48, 6), mats.woodDark);
  boom.rotation.x = Math.PI / 2;
  boom.position.set(0, 0.03, -0.24);
  sailPivot.add(boom);

  // Forward jib sail
  const jibGeo = new THREE.PlaneGeometry(0.32, 0.62, 4, 6);
  const jPos = jibGeo.getAttribute('position');
  for (let i = 0; i < jPos.count; i++) {
    const ux = (jPos.getX(i) + 0.16) / 0.32;
    const uy = (jPos.getY(i) + 0.31) / 0.62;
    const zPos = 0.05 + (1 - uy) * ux * 0.38;
    const billow = Math.sin(ux * Math.PI) * Math.sin(uy * Math.PI * 0.9) * 0.065;
    jPos.setXYZ(i, billow, 0.06 + uy * 0.68, zPos);
  }
  jibGeo.computeVertexNormals();
  const jibSail = new THREE.Mesh(jibGeo, mats.plaster);
  jibSail.castShadow = true;
  sailPivot.add(jibSail);

  g.add(sailPivot);

  return { group: g, sailPivot };
}

/** Painted red & white marine harbor bell buoy with glowing beacon */
export function createHarborBuoy(mats: CoastalMaterials): THREE.Group {
  const g = new THREE.Group();
  const floatBody = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.17, 0.16, 14), mats.stripeRed);
  floatBody.position.y = 0.04;
  floatBody.castShadow = true;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.156, 0.045, 14), mats.plaster);
  band.position.y = 0.06;
  g.add(floatBody, band);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.3, 6), mats.ironDark);
    leg.position.set(Math.cos(a) * 0.065, 0.24, Math.sin(a) * 0.065);
    leg.rotation.z = Math.cos(a) * 0.26;
    leg.rotation.x = -Math.sin(a) * 0.26;
    g.add(leg);
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), mats.warmWindow);
  lamp.position.y = 0.4;
  g.add(lamp);

  return g;
}

/** Fluffy stylized Ghibli cloud cluster drifting high above the sunlit sea */
export function createCloudCluster(seed: number, mats: CoastalMaterials): THREE.Group {
  const g = new THREE.Group();
  const puffs: [number, number, number, number][] = [
    [0, 0.08, 0, 0.92],
    [-0.78, -0.05, 0.12, 0.66],
    [0.82, -0.06, -0.08, 0.68],
    [0.34, 0.24, 0.22, 0.56],
    [-0.36, 0.18, -0.24, 0.54],
    [1.32, -0.14, 0.08, 0.44],
  ];
  puffs.forEach(([x, y, z, r], i) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mats.cloudMat);
    const jitter = 0.88 + hash2(seed, i, 4.4) * 0.24;
    s.scale.set(1.18 * jitter, 0.62 * jitter, 0.92 * jitter);
    s.position.set(x, y, z);
    s.raycast = () => {};
    g.add(s);
  });
  return g;
}

/** Graceful white coastal seabird (gull) with hinged flapping wings */
export function createSeabird(mats: CoastalMaterials): {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
} {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.18, 6), mats.seagullMat);
  body.rotation.x = Math.PI / 2;
  g.add(body);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.04);
  wingShape.quadraticCurveTo(0.14, 0.06, 0.28, -0.02);
  wingShape.quadraticCurveTo(0.14, -0.05, 0, -0.04);
  wingShape.closePath();
  const wingGeo = new THREE.ShapeGeometry(wingShape);
  wingGeo.rotateX(-Math.PI / 2);

  const leftWing = new THREE.Mesh(wingGeo, mats.seagullMat);
  leftWing.raycast = () => {};
  const rightWing = new THREE.Mesh(wingGeo, mats.seagullMat);
  rightWing.scale.x = -1;
  rightWing.raycast = () => {};

  body.raycast = () => {};
  g.add(leftWing, rightWing);
  return { group: g, leftWing, rightWing };
}
