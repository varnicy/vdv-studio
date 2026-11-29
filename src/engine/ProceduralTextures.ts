import * as THREE from 'three';

function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')!];
}

export interface PbrMapSet {
  diff: THREE.Texture;
  nor: THREE.Texture;
  rough: THREE.Texture;
}

export interface ProceduralTextureSuite {
  // Real photographed Poly Haven CC0 512x512 PBR Texture Sets
  sand: PbrMapSet;
  rock: PbrMapSet;
  grass: PbrMapSet;
  terracotta: PbrMapSet;
  cobble: PbrMapSet;
  plaster: PbrMapSet;
  wood: PbrMapSet;

  // Bespoke nautical graphics (lighthouse stripes, woven sailcloth, soft foliage bump)
  lighthouseStripes: THREE.CanvasTexture;
  sailCloth: THREE.CanvasTexture;
  foliageNoise: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Loads all 7 real photographed Poly Haven CC0 PBR texture packs (diffuse, GL normal, roughness)
 * from local public/assets/textures/ alongside crisp bespoke nautical maps.
 */
export function createProceduralTextures(): ProceduralTextureSuite {
  const loader = new THREE.TextureLoader();
  const all: THREE.Texture[] = [];

  const loadTex = (url: string, repX: number, repY: number, isColor: boolean): THREE.Texture => {
    const t = loader.load(url);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.anisotropy = 8;
    t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    all.push(t);
    return t;
  };

  const loadSet = (name: string, repX = 2, repY = 2): PbrMapSet => ({
    diff: loadTex(`./assets/textures/${name}_diff.jpg`, repX, repY, true),
    nor: loadTex(`./assets/textures/${name}_nor.jpg`, repX, repY, false),
    rough: loadTex(`./assets/textures/${name}_rough.jpg`, repX, repY, false),
  });

  const sand = loadSet('coast_sand_01', 1, 1);
  const rock = loadSet('coast_land_rocks_01', 1, 1);
  const grass = loadSet('aerial_grass_rock', 1, 1);
  const terracotta = loadSet('clay_roof_tiles_02', 1.8, 1.8);
  const cobble = loadSet('cobblestone_02', 2.2, 2.2);
  const plaster = loadSet('plastered_wall', 1.4, 1.4);
  const wood = loadSet('weathered_brown_planks', 1.6, 1.6);

  // Classic crisp painted Red & White Striped Lighthouse wrap
  const [lhCanvas, lhCtx] = makeCanvas(256, 512);
  lhCtx.fillStyle = '#faf5eb';
  lhCtx.fillRect(0, 0, 256, 512);
  for (const [by, bh] of [
    [76, 120],
    [296, 124],
  ] as [number, number][]) {
    const bg = lhCtx.createLinearGradient(0, by, 0, by + bh);
    bg.addColorStop(0, '#c63d2c');
    bg.addColorStop(0.5, '#d84a37');
    bg.addColorStop(1, '#ba3626');
    lhCtx.fillStyle = bg;
    lhCtx.fillRect(0, by, 256, bh);
    lhCtx.fillStyle = 'rgba(35,16,12,0.18)';
    lhCtx.fillRect(0, by, 256, 3);
    lhCtx.fillRect(0, by + bh - 3, 256, 3);
  }
  const baseGrad = lhCtx.createLinearGradient(0, 440, 0, 512);
  baseGrad.addColorStop(0, 'rgba(85,78,66,0)');
  baseGrad.addColorStop(1, 'rgba(85,78,66,0.28)');
  lhCtx.fillStyle = baseGrad;
  lhCtx.fillRect(0, 440, 256, 72);
  const lighthouseStripes = new THREE.CanvasTexture(lhCanvas);
  lighthouseStripes.wrapS = THREE.RepeatWrapping;
  lighthouseStripes.wrapT = THREE.RepeatWrapping;
  lighthouseStripes.colorSpace = THREE.SRGBColorSpace;
  lighthouseStripes.anisotropy = 4;
  all.push(lighthouseStripes);

  // Woven Cream Sailcloth with coral coastal stripe
  const [sailCanvas, sailCtx] = makeCanvas(256, 256);
  sailCtx.fillStyle = '#fbf6ea';
  sailCtx.fillRect(0, 0, 256, 256);
  sailCtx.strokeStyle = 'rgba(155,140,115,0.25)';
  sailCtx.lineWidth = 1.5;
  for (let y = 42; y < 256; y += 42) {
    sailCtx.beginPath();
    sailCtx.moveTo(0, y);
    sailCtx.lineTo(256, y);
    sailCtx.stroke();
  }
  sailCtx.fillStyle = '#d34735';
  sailCtx.fillRect(0, 96, 256, 24);
  const sailCloth = new THREE.CanvasTexture(sailCanvas);
  sailCloth.colorSpace = THREE.SRGBColorSpace;
  sailCloth.anisotropy = 4;
  all.push(sailCloth);

  // Soft Painterly Foliage Leaf-Dapple Bump
  const [folCanvas, folCtx] = makeCanvas(128, 128);
  folCtx.fillStyle = '#808080';
  folCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 650; i++) {
    const x = hash2(i, 31, 1.7) * 128;
    const y = hash2(i, 32, 6.4) * 128;
    const r = 3 + hash2(i, 33, 3.8) * 6;
    const v = Math.floor(82 + hash2(i, 34, 9.1) * 125);
    folCtx.fillStyle = `rgba(${v},${v},${v},0.42)`;
    folCtx.beginPath();
    folCtx.arc(x, y, r, 0, Math.PI * 2);
    folCtx.fill();
  }
  const foliageNoise = new THREE.CanvasTexture(folCanvas);
  foliageNoise.wrapS = THREE.RepeatWrapping;
  foliageNoise.wrapT = THREE.RepeatWrapping;
  foliageNoise.repeat.set(2, 2);
  foliageNoise.colorSpace = THREE.NoColorSpace;
  all.push(foliageNoise);

  return {
    sand,
    rock,
    grass,
    terracotta,
    cobble,
    plaster,
    wood,
    lighthouseStripes,
    sailCloth,
    foliageNoise,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
