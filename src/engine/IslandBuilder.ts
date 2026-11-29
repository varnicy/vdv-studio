import * as THREE from 'three';
import type { StudioPalette } from '../data/palettes';
import { createBeveledLetterGeometry, createRoundedBox, getMicroGrainTexture } from './materials';
import { IS_MOBILE_OR_TOUCH } from './perf';

export type MaterialRole =
  | 'concreteLight'
  | 'concreteMid'
  | 'concreteDark'
  | 'rockDark'
  | 'metalDark'
  | 'metalBrushed'
  | 'woodPlank'
  | 'foliageDark'
  | 'foliageMid'
  | 'boatHull'
  | 'letterPrimary'
  | 'letterAccent'
  | 'accentGlow'
  | 'warmGlass';

export type MaterialRegistry = Record<MaterialRole, THREE.MeshStandardMaterial[]>;

export function createEmptyRegistry(): MaterialRegistry {
  return {
    concreteLight: [],
    concreteMid: [],
    concreteDark: [],
    rockDark: [],
    metalDark: [],
    metalBrushed: [],
    woodPlank: [],
    foliageDark: [],
    foliageMid: [],
    boatHull: [],
    letterPrimary: [],
    letterAccent: [],
    accentGlow: [],
    warmGlass: [],
  };
}

export function makeMaterial(
  reg: MaterialRegistry,
  role: MaterialRole,
  params: {
    color: string | number;
    roughness?: number;
    metalness?: number;
    emissive?: string | number;
    emissiveIntensity?: number;
    bumpScale?: number;
  },
): THREE.MeshStandardMaterial {
  const grain = getMicroGrainTexture();
  const mat = new THREE.MeshStandardMaterial({
    color: params.color,
    roughness: params.roughness ?? 0.62,
    metalness: params.metalness ?? 0.06,
    emissive: params.emissive !== undefined ? new THREE.Color(params.emissive) : new THREE.Color(0x000000),
    emissiveIntensity: params.emissiveIntensity ?? 0,
    bumpMap: IS_MOBILE_OR_TOUCH ? null : grain,
    bumpScale: params.bumpScale ?? 0.012,
    roughnessMap: grain,
  });
  reg[role].push(mat);
  return mat;
}

/** Deterministic smooth 2D value noise + 3-octave FBM for organic sculpted terrain */
function hash2(x: number, y: number, seed: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number): number {
  let v = 0;
  let amp = 0.52;
  let freq = 1.0;
  for (let i = 0; i < 3; i++) {
    v += noise2(x * freq, y * freq, seed + i * 19.3) * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return v;
}

export interface TerrainMeshHandle {
  mesh: THREE.Mesh;
  heights: Float32Array;
  baseRadii: Float32Array;
  maxRadius: number;
  kind: 'cove' | 'mesa' | 'atoll' | 'harbor';
  recolor: (pal: StudioPalette) => void;
}

/**
 * Builds a high-resolution, continuous sculpted 3D heightfield island mesh
 * sloping smoothly underwater with per-vertex coastal strata, wet shoreline rim, and crevice AO!
 */
export function createSculptedTerrain(options: {
  radius: number;
  seed: number;
  kind: 'cove' | 'mesa' | 'atoll' | 'harbor';
  heightFn: (x: number, z: number, normR: number, angle: number) => number;
  pal: StudioPalette;
}): TerrainMeshHandle {
  const { radius, seed, kind, heightFn, pal } = options;
  const rings = IS_MOBILE_OR_TOUCH ? 32 : 44;
  const segs = IS_MOBILE_OR_TOUCH ? 52 : 72;

  const vertCount = 1 + rings * segs;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const heights = new Float32Array(vertCount);
  const baseRadii = new Float32Array(vertCount);

  // Center vertex
  const h0 = heightFn(0, 0, 0, 0);
  positions[0] = 0;
  positions[1] = h0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5;
  heights[0] = h0;
  baseRadii[0] = 0;

  let vIdx = 1;
  for (let r = 1; r <= rings; r++) {
    // Concentrate rings slightly near shoreline for razor-sharp beaches & cliffs
    const t = r / rings;
    const radialT = Math.pow(t, 1.06);
    for (let s = 0; s < segs; s++) {
      const angle = (s / segs) * Math.PI * 2;
      // Organic warped coastline silhouette
      const warp =
        Math.sin(angle * 3 + seed) * 0.11 +
        Math.cos(angle * 5 - seed * 1.4) * 0.055 +
        (fbm(Math.cos(angle) * 1.6, Math.sin(angle) * 1.6, seed) - 0.5) * 0.16;
      const effR = radialT * radius * (1 + warp * Math.pow(radialT, 0.7));
      const x = Math.cos(angle) * effR;
      const z = Math.sin(angle) * effR;
      const y = heightFn(x, z, radialT, angle);

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = z;
      uvs[vIdx * 2] = 0.5 + (x / (radius * 2.2));
      uvs[vIdx * 2 + 1] = 0.5 + (z / (radius * 2.2));
      heights[vIdx] = y;
      baseRadii[vIdx] = radialT;
      vIdx++;
    }
  }

  const indices: number[] = [];
  // Inner fan
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }
  // Ring quads
  for (let r = 1; r < rings; r++) {
    const rowA = 1 + (r - 1) * segs;
    const rowB = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const a = rowA + s;
      const b = rowA + next;
      const c = rowB + s;
      const d = rowB + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const normals = geo.getAttribute('normal') as THREE.BufferAttribute;

  const recolor = (p: StudioPalette) => {
    const colSubmerged = new THREE.Color(p.isDark ? '#141B18' : '#7E8782');
    const colWetRim = new THREE.Color(p.isDark ? '#27302C' : '#A9B1AC');
    const colSand = new THREE.Color(p.sandTone);
    const colRockMid = new THREE.Color(p.islandMid);
    const colRockCliff = new THREE.Color(p.isDark ? '#1D2320' : '#8A938E');
    const colCrest = new THREE.Color(p.islandTop);
    const colMoss = new THREE.Color(p.isDark ? '#1E3A2A' : '#B7C8BC');
    const tmp = new THREE.Color();

    for (let i = 0; i < vertCount; i++) {
      const y = heights[i];
      const ny = normals.getY(i); // 1 = flat, 0 = vertical cliff
      const steepness = 1 - Math.max(0, Math.min(1, ny));

      if (y < -0.02) {
        const subT = Math.min(1, (-y - 0.02) / 0.85);
        tmp.copy(colWetRim).lerp(colSubmerged, subT);
      } else if (y < 0.13) {
        const wetT = (y + 0.02) / 0.15;
        tmp.copy(colWetRim).lerp(colSand, wetT * wetT);
      } else if (y < 0.52) {
        const beachT = (y - 0.13) / 0.39;
        tmp.copy(colSand).lerp(kind === 'cove' ? colSand : colRockMid, beachT * 0.72);
      } else {
        const hiT = Math.min(1, (y - 0.52) / 1.1);
        tmp.copy(colRockMid).lerp(colCrest, hiT * 0.75);
        // Subtle botanical sage/lichen patina on flat upper terraces
        if (steepness < 0.25 && y > 0.62) {
          tmp.lerp(colMoss, (1 - steepness * 4) * (kind === 'mesa' ? 0.55 : 0.32));
        }
      }

      // Exposed steep cliffs reveal darker carved basalt strata
      if (steepness > 0.22 && y > 0.06) {
        const cliffFactor = Math.min(1, (steepness - 0.22) * 2.1);
        tmp.lerp(colRockCliff, cliffFactor * 0.78);
      }

      // Subtle height & slope AO boost so shadows sit crisp in gullies and cliffs pop
      const ao = 0.86 + Math.min(0.18, Math.max(-0.08, y * 0.09)) - steepness * 0.12;
      colors[i * 3] = Math.min(1, Math.max(0, tmp.r * ao));
      colors[i * 3 + 1] = Math.min(1, Math.max(0, tmp.g * ao));
      colors[i * 3 + 2] = Math.min(1, Math.max(0, tmp.b * ao));
    }

    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  };

  recolor(pal);

  const grain = getMicroGrainTexture();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.76,
    metalness: 0.04,
    bumpMap: IS_MOBILE_OR_TOUCH ? null : grain,
    bumpScale: 0.016,
    roughnessMap: grain,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return { mesh, heights, baseRadii, maxRadius: radius, kind, recolor };
}

/** Sculpted smooth weathered coastal boulder (displaced icosahedron, zero sharp primitive look) */
export function createSculptedBoulder(
  radius: number,
  seed: number,
  mat: THREE.Material,
  flattenY = 0.68,
): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = fbm(vx * 2.1 + seed, vz * 2.1 - seed, seed + vy * 1.4);
    const disp = 0.78 + n * 0.44;
    pos.setXYZ(i, vx * disp, vy * disp * flattenY, vz * disp);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** High-craft wind-sculpted architectural coastal pine (layered organic canopy + curved trunk) */
export function createCoastalPine(
  scale: number,
  seed: number,
  trunkMat: THREE.Material,
  darkFoliage: THREE.Material,
  midFoliage: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();

  // Gently curving segmented trunk
  const leanX = Math.sin(seed * 3.1) * 0.08 * scale;
  const leanZ = Math.cos(seed * 2.7) * 0.08 * scale;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(leanX * 0.5, 0.36 * scale, leanZ * 0.5),
    new THREE.Vector3(leanX, 0.76 * scale, leanZ),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 6, 0.042 * scale, 7, false);
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.castShadow = true;
  g.add(trunk);

  // Clustered sculpted foliage pads (like miniature Japanese black pine / architectural maquette trees!)
  const pads: [number, number, number, number, boolean][] = [
    [leanX * 0.65 - 0.14 * scale, 0.52 * scale, leanZ * 0.65 + 0.08 * scale, 0.28 * scale, false],
    [leanX * 0.8 + 0.15 * scale, 0.62 * scale, leanZ * 0.8 - 0.1 * scale, 0.25 * scale, true],
    [leanX, 0.8 * scale, leanZ, 0.31 * scale, false],
    [leanX * 1.05 + 0.04 * scale, 0.98 * scale, leanZ * 1.05 - 0.03 * scale, 0.21 * scale, true],
  ];
  for (let i = 0; i < pads.length; i++) {
    const [px, py, pz, r, isMid] = pads[i];
    const pad = createSculptedBoulder(r, seed + i * 2.9, isMid ? midFoliage : darkFoliage, 0.56);
    pad.position.set(px, py, pz);
    g.add(pad);
  }

  return g;
}

/** High-craft multi-part architectural Coastal Lighthouse for Shore Sweeper */
export function createDetailedLighthouse(
  reg: MaterialRegistry,
  pal: StudioPalette,
): { group: THREE.Group; beamPivot: THREE.Group; lanternMat: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();

  const concreteLight = makeMaterial(reg, 'concreteLight', { color: pal.islandTop, roughness: 0.54 });
  const concreteMid = makeMaterial(reg, 'concreteMid', { color: pal.islandMid, roughness: 0.66 });
  const metalDark = makeMaterial(reg, 'metalDark', { color: pal.rockDark, roughness: 0.36, metalness: 0.58 });
  const metalBrushed = makeMaterial(reg, 'metalBrushed', { color: '#C8CFCB', roughness: 0.26, metalness: 0.78 });
  const warmGlass = makeMaterial(reg, 'warmGlass', {
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 0.75,
    roughness: 0.18,
  });
  const lanternMat = makeMaterial(reg, 'accentGlow', {
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 1.45,
    roughness: 0.16,
  });

  // 1. Stepped octagonal foundation plinth
  const base1 = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.5, 0.18, 8), concreteMid);
  base1.position.y = 0.09;
  base1.castShadow = true;
  base1.receiveShadow = true;
  g.add(base1);

  const base2 = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.14, 8), concreteLight);
  base2.position.y = 0.24;
  base2.castShadow = true;
  base2.receiveShadow = true;
  g.add(base2);

  // Small concrete entrance vestibule on the cove side
  const entry = new THREE.Mesh(createRoundedBox(0.28, 0.26, 0.24, 0.025, 2), concreteMid);
  entry.position.set(0.28, 0.26, 0.14);
  entry.rotation.y = 0.45;
  entry.castShadow = true;
  g.add(entry);

  const door = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.18, 0.03), metalDark);
  door.position.set(0.38, 0.23, 0.19);
  door.rotation.y = 0.45;
  g.add(door);

  // 2. Main tapered architectural tower shaft (smooth 24-seg cylinder)
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.32, 1.18, 24), concreteLight);
  tower.position.y = 0.88;
  tower.castShadow = true;
  tower.receiveShadow = true;
  g.add(tower);

  // Bold jet-black architectural band + thin brushed steel trim collars
  const darkBand = new THREE.Mesh(new THREE.CylinderGeometry(0.242, 0.266, 0.22, 24), metalDark);
  darkBand.position.y = 0.95;
  g.add(darkBand);

  const collarLow = new THREE.Mesh(new THREE.TorusGeometry(0.292, 0.015, 8, 24), metalBrushed);
  collarLow.rotation.x = Math.PI / 2;
  collarLow.position.y = 0.56;
  const collarHigh = new THREE.Mesh(new THREE.TorusGeometry(0.224, 0.015, 8, 24), metalBrushed);
  collarHigh.rotation.x = Math.PI / 2;
  collarHigh.position.y = 1.32;
  g.add(collarLow, collarHigh);

  // Recessed glowing window slits along tower
  for (const [wy, ang] of [
    [0.68, 0.5],
    [1.18, -0.35],
  ]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.04), warmGlass);
    const r = wy > 0.9 ? 0.23 : 0.28;
    win.position.set(Math.cos(ang) * r, wy, Math.sin(ang) * r);
    win.rotation.y = -ang + Math.PI / 2;
    g.add(win);
  }

  // 3. Cantilevered gallery walkway deck + perimeter railing stanchions + top handrail!
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.24, 0.09, 24), metalDark);
  deck.position.y = 1.48;
  deck.castShadow = true;
  g.add(deck);

  const railRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.012, 8, 24), metalBrushed);
  railRing.rotation.x = Math.PI / 2;
  railRing.position.y = 1.64;
  g.add(railRing);

  const postCount = 10;
  for (let i = 0; i < postCount; i++) {
    const a = (i / postCount) * Math.PI * 2;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 6), metalBrushed);
    post.position.set(Math.cos(a) * 0.32, 1.57, Math.sin(a) * 0.32);
    g.add(post);
  }

  // 4. Glass lantern housing + dark vertical mullions + inner glowing Fresnel core
  const glassRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.185, 0.185, 0.28, 16),
    new THREE.MeshPhysicalMaterial({
      color: '#D8F5E3',
      roughness: 0.12,
      metalness: 0.05,
      transmission: 0.45,
      transparent: true,
      opacity: 0.72,
    }),
  );
  glassRoom.position.y = 1.66;
  g.add(glassRoom);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.21, 14), lanternMat);
  core.position.y = 1.66;
  g.add(core);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const mullion = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.29, 6), metalDark);
    mullion.position.set(Math.cos(a) * 0.19, 1.66, Math.sin(a) * 0.19);
    g.add(mullion);
  }

  // 5. Cupola dome + finial spire
  const eaves = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.04, 20), metalDark);
  eaves.position.y = 1.81;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), metalDark);
  dome.position.y = 1.82;
  dome.castShadow = true;
  const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.014, 0.2, 8), metalBrushed);
  finial.position.y = 2.08;
  const finialTip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), lanternMat);
  finialTip.position.y = 2.18;
  g.add(eaves, dome, finial, finialTip);

  // 6. Soft rotating volumetric signal-green beam (dual-layered soft cone for atmospheric glow)
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 1.66;

  const beamGeo = new THREE.ConeGeometry(0.54, 3.2, 20, 1, true);
  beamGeo.rotateZ(Math.PI / 2);
  beamGeo.translate(1.6, 0, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: pal.accent,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  const beamOuter = new THREE.Mesh(beamGeo, beamMat);
  beamOuter.raycast = () => {};
  beamPivot.add(beamOuter);

  const innerGeo = new THREE.ConeGeometry(0.24, 2.3, 16, 1, true);
  innerGeo.rotateZ(Math.PI / 2);
  innerGeo.translate(1.15, 0, 0);
  const innerMat = new THREE.MeshBasicMaterial({
    color: pal.accent,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamInner = new THREE.Mesh(innerGeo, innerMat);
  beamInner.raycast = () => {};
  beamPivot.add(beamInner);

  g.add(beamPivot);

  return { group: g, beamPivot, lanternMat };
}

/** Detailed planked coastal jetty pier with pilings, crossbeams, bollards & hanging lantern */
export function createDetailedJetty(reg: MaterialRegistry, pal: StudioPalette): THREE.Group {
  const g = new THREE.Group();
  const woodMat = makeMaterial(reg, 'woodPlank', { color: pal.woodDeck, roughness: 0.78 });
  const darkMat = makeMaterial(reg, 'metalDark', { color: pal.rockDark, roughness: 0.52, metalness: 0.35 });
  const glowMat = makeMaterial(reg, 'accentGlow', {
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });

  // Two longitudinal concrete/timber stringers
  for (const sz of [-0.18, 0.18]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.055, 0.055), darkMat);
    beam.position.set(0, -0.02, sz);
    beam.castShadow = true;
    g.add(beam);
  }

  // 13 individual weathered deck planks with crisp gaps!
  const plankCount = 13;
  for (let i = 0; i < plankCount; i++) {
    const px = -0.72 + (i / (plankCount - 1)) * 1.44;
    const jitterW = 0.52 + Math.sin(i * 2.1) * 0.025;
    const plank = new THREE.Mesh(createRoundedBox(0.092, 0.036, jitterW, 0.008, 2), woodMat);
    plank.position.set(px, 0.024, Math.sin(i * 3.7) * 0.008);
    plank.castShadow = true;
    plank.receiveShadow = true;
    g.add(plank);
  }

  // Sturdy round timber pilings rising slightly above the deck as mooring bollards
  for (const px of [-0.56, -0.06, 0.44, 0.74]) {
    for (const pz of [-0.24, 0.24]) {
      const h = px > 0.6 ? 0.68 : 0.56;
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, h, 10), darkMat);
      piling.position.set(px, h * 0.5 - 0.42, pz);
      piling.castShadow = true;
      g.add(piling);
    }
  }

  // Curved steel pier lamp post at far corner with hanging signal-green harbor lantern
  const postV = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.52, 8), darkMat);
  postV.position.set(0.74, 0.44, 0.24);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 8), darkMat);
  arm.rotation.z = Math.PI / 2;
  arm.position.set(0.65, 0.69, 0.24);
  const lanternBulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glowMat);
  lanternBulb.position.set(0.56, 0.64, 0.24);
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.045, 10), darkMat);
  lanternCap.position.set(0.56, 0.69, 0.24);
  g.add(postV, arm, lanternBulb, lanternCap);

  return g;
}

/** Miniature Shore Sweeper metal detector & field crate propped cleanly on the cove sand */
export function createBeachDetectorProp(reg: MaterialRegistry, pal: StudioPalette): THREE.Group {
  const g = new THREE.Group();
  const metalDark = makeMaterial(reg, 'metalDark', { color: pal.rockDark, roughness: 0.35, metalness: 0.65 });
  const brushed = makeMaterial(reg, 'metalBrushed', { color: '#C8CFCB', roughness: 0.25, metalness: 0.8 });
  const accent = makeMaterial(reg, 'accentGlow', {
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });

  // Compact rugged field case sitting on the sand
  const crate = new THREE.Mesh(createRoundedBox(0.28, 0.14, 0.2, 0.02, 2), metalDark);
  crate.position.set(0, 0.07, 0);
  crate.castShadow = true;
  crate.receiveShadow = true;
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.21), accent);
  latch.position.set(0, 0.09, 0);
  g.add(crate, latch);

  // Leaned metal detector shaft + circular search coil + control box
  const det = new THREE.Group();
  det.position.set(-0.22, 0.04, 0.08);
  det.rotation.z = -0.42;
  det.rotation.y = 0.4;

  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 8, 20), metalDark);
  coil.rotation.x = Math.PI / 2;
  const coilRing = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.01, 6, 16), accent);
  coilRing.rotation.x = Math.PI / 2;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.56, 8), brushed);
  shaft.position.set(0, 0.28, 0);
  const ctrl = new THREE.Mesh(createRoundedBox(0.09, 0.06, 0.06, 0.012, 2), metalDark);
  ctrl.position.set(0.02, 0.46, 0);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.064), accent);
  led.position.set(0.02, 0.465, 0);

  det.add(coil, coilRing, shaft, ctrl, led);
  g.add(det);
  return g;
}

/** High-craft coastal launch skiff (flared hull, gunwale rim, teak cockpit bench, angled glass cabin) */
export function createDetailedSkiff(reg: MaterialRegistry, pal: StudioPalette): THREE.Group {
  const g = new THREE.Group();

  const hullMat = makeMaterial(reg, 'boatHull', { color: pal.boatHull, roughness: 0.34, metalness: 0.18 });
  const deckMat = makeMaterial(reg, 'concreteLight', { color: pal.islandTop, roughness: 0.5 });
  const woodMat = makeMaterial(reg, 'woodPlank', { color: pal.woodDeck, roughness: 0.72 });
  const metalBrushed = makeMaterial(reg, 'metalBrushed', { color: '#CBD2CE', roughness: 0.24, metalness: 0.82 });
  const glowMat = makeMaterial(reg, 'accentGlow', {
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 1.2,
    roughness: 0.2,
  });

  // Sculpted streamlined hull
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 0.52);
  hullShape.bezierCurveTo(0.24, 0.28, 0.26, -0.14, 0.21, -0.44);
  hullShape.lineTo(-0.21, -0.44);
  hullShape.bezierCurveTo(-0.26, -0.14, -0.24, 0.28, 0, 0.52);

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.15,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 3,
    curveSegments: 16,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.15, 0);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  g.add(hull);

  // Recessed teak inner deck floor
  const deck = new THREE.Mesh(createRoundedBox(0.32, 0.04, 0.64, 0.015, 2), woodMat);
  deck.position.set(0, 0.17, -0.04);
  g.add(deck);

  // Crisp concrete pilothouse cabin with dark windshield visor
  const cabin = new THREE.Mesh(createRoundedBox(0.28, 0.2, 0.3, 0.035, 3), deckMat);
  cabin.position.set(0, 0.27, -0.02);
  cabin.castShadow = true;
  g.add(cabin);

  const roof = new THREE.Mesh(createRoundedBox(0.32, 0.035, 0.36, 0.012, 2), hullMat);
  roof.position.set(0, 0.38, -0.01);
  roof.castShadow = true;
  g.add(roof);

  const glassVisor = new THREE.Mesh(
    new THREE.BoxGeometry(0.25, 0.085, 0.26),
    new THREE.MeshStandardMaterial({ color: '#0F1512', roughness: 0.12, metalness: 0.85 }),
  );
  glassVisor.position.set(0, 0.295, 0.01);
  g.add(glassVisor);

  // Stainless steel navigation mast + glowing signal-green mast lamp
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.34, 8), metalBrushed);
  mast.position.set(0, 0.54, -0.06);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), glowMat);
  lamp.position.set(0, 0.72, -0.06);
  g.add(mast, lamp);

  g.traverse((c) => {
    if (c instanceof THREE.Mesh) c.userData.isBoat = true;
  });
  return g;
}

/** Detailed channel buoy with cylindrical float + steel lattice tripod + blinking green lamp */
export function createDetailedBuoy(reg: MaterialRegistry, pal: StudioPalette): THREE.Group {
  const g = new THREE.Group();
  const metalDark = makeMaterial(reg, 'metalDark', { color: pal.rockDark, roughness: 0.4, metalness: 0.55 });
  const light = makeMaterial(reg, 'concreteLight', { color: pal.islandTop, roughness: 0.5 });
  const glow = makeMaterial(reg, 'accentGlow', {
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.14, 16), metalDark);
  base.position.y = 0.04;
  base.castShadow = true;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.035, 16), light);
  collar.position.y = 0.09;
  g.add(base, collar);

  // 3 slim angled steel cage legs converging to lamp platform
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.36, 6), metalDark);
    leg.position.set(Math.cos(a) * 0.07, 0.25, Math.sin(a) * 0.07);
    leg.rotation.z = Math.cos(a) * 0.26;
    leg.rotation.x = -Math.sin(a) * 0.26;
    g.add(leg);
  }

  const topPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.025, 12), metalDark);
  topPlate.position.y = 0.41;
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), glow);
  beacon.position.y = 0.46;
  g.add(topPlate, beacon);

  return g;
}

/** Sculpted architectural Concrete Harbor Pavilion + precision-mounted 3D V · D · V monument */
export function buildStudioHarborLandmarks(
  root: THREE.Group,
  reg: MaterialRegistry,
  pal: StudioPalette,
): { hopTargets: { mesh: THREE.Object3D; baseY: number; vel: number; y: number; delay: number }[]; beaconOrb: THREE.Mesh } {
  const concreteLight = makeMaterial(reg, 'concreteLight', { color: pal.islandTop, roughness: 0.54 });
  const concreteMid = makeMaterial(reg, 'concreteMid', { color: pal.islandMid, roughness: 0.65 });
  const metalDark = makeMaterial(reg, 'metalDark', { color: pal.rockDark, roughness: 0.38, metalness: 0.55 });
  const brushed = makeMaterial(reg, 'metalBrushed', { color: '#C5CCC8', roughness: 0.26, metalness: 0.8 });
  const letterPrimary = makeMaterial(reg, 'letterPrimary', { color: pal.letterPrimary, roughness: 0.32, metalness: 0.14 });
  const letterAccent = makeMaterial(reg, 'letterAccent', { color: pal.letterAccent, roughness: 0.28, metalness: 0.1 });
  const glow = makeMaterial(reg, 'accentGlow', {
    color: pal.accent,
    emissive: pal.accent,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });

  // Cantilevered architectural concrete harbor deck
  const deck = new THREE.Mesh(createRoundedBox(3.15, 0.24, 2.05, 0.06, 3), concreteLight);
  deck.position.set(0, 0.46, -0.05);
  deck.castShadow = true;
  deck.receiveShadow = true;
  root.add(deck);

  // Subtle recessed dark steel perimeter edge band
  const trim = new THREE.Mesh(createRoundedBox(3.2, 0.06, 2.1, 0.02, 2), metalDark);
  trim.position.set(0, 0.36, -0.05);
  root.add(trim);

  // Low stepped seawall backrest behind the VDV letters
  const backWall = new THREE.Mesh(createRoundedBox(2.86, 0.28, 0.26, 0.04, 2), concreteMid);
  backWall.position.set(0, 0.72, -0.84);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  root.add(backWall);

  // Glowing subtle green strip light recessed into seawall
  const strip = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.03, 0.04), glow);
  strip.position.set(0, 0.64, -0.7);
  root.add(strip);

  // Compact concrete pier steps descending toward the water
  const jetty = createDetailedJetty(reg, pal);
  jetty.scale.setScalar(0.76);
  jetty.rotation.y = Math.PI * 0.5;
  jetty.position.set(-1.05, 0.22, 1.38);
  root.add(jetty);

  // Brushed-steel harbor mast
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.034, 0.96, 10), brushed);
  mast.position.set(1.32, 1.04, 0.66);
  const beaconOrb = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), glow);
  beaconOrb.position.set(1.32, 1.56, 0.66);
  root.add(mast, beaconOrb);

  // Precision-mounted 3D sculpted V · D · V letters on subtle steel shadow-gap pedestals
  const vGeo = createBeveledLetterGeometry('V', 0.48);
  const dGeo = createBeveledLetterGeometry('D', 0.48);
  const scale = 0.5;
  const baseY = 1.1;

  const hopTargets: { mesh: THREE.Object3D; baseY: number; vel: number; y: number; delay: number }[] = [];
  for (const cfg of [
    { geo: vGeo, mat: letterPrimary, x: -0.94 },
    { geo: dGeo, mat: letterAccent, x: 0 },
    { geo: vGeo, mat: letterPrimary, x: 0.94 },
  ]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.14, 12), metalDark);
    pin.position.set(cfg.x, 0.62, -0.02);
    root.add(pin);

    const mesh = new THREE.Mesh(cfg.geo, cfg.mat);
    mesh.scale.setScalar(scale);
    mesh.position.set(cfg.x, baseY, -0.02);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    hopTargets.push({ mesh, baseY, vel: 0, y: 0, delay: 0 });
  }

  return { hopTargets, beaconOrb };
}

/** Smooth height helper exported so landmarks sit seamlessly flush on sculpted island slopes */
export function sampleFbm(x: number, z: number, seed: number): number {
  return fbm(x, z, seed);
}
