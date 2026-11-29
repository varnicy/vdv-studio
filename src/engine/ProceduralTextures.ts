import * as THREE from 'three';

/** Deterministic fast hash for procedural texture pixels */
function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface ProceduralTextureSuite {
  terrainBump: THREE.CanvasTexture;
  terrainRoughness: THREE.CanvasTexture;
  stuccoColor: THREE.CanvasTexture;
  stuccoBump: THREE.CanvasTexture;
  lighthouseStripes: THREE.CanvasTexture;
  terracottaColor: THREE.CanvasTexture;
  terracottaBump: THREE.CanvasTexture;
  woodColor: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  stoneColor: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  sailCloth: THREE.CanvasTexture;
  foliageNoise: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates crisp, painterly PBR texture maps (albedo + bump + roughness)
 * procedurally at startup so every island, roof, plank, stone, and lighthouse
 * has genuine tactile craft instead of smooth untextured plastic surfaces.
 */
export function createProceduralTextures(): ProceduralTextureSuite {
  const all: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture): THREE.CanvasTexture => {
    all.push(t);
    return t;
  };

  // 1. Organic painterly terrain micro-bump + roughness variation (sand ripples + earth grain)
  const [tbCanvas, tbCtx] = makeCanvas(256, 256);
  const [trCanvas, trCtx] = makeCanvas(256, 256);
  tbCtx.fillStyle = '#808080';
  tbCtx.fillRect(0, 0, 256, 256);
  trCtx.fillStyle = '#c8c8c8';
  trCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 4200; i++) {
    const x = hash2(i, 1, 3.1) * 256;
    const y = hash2(i, 2, 7.4) * 256;
    const r = 0.8 + hash2(i, 3, 1.9) * 3.8;
    const v = Math.floor(104 + hash2(i, 4, 5.2) * 52);
    tbCtx.fillStyle = `rgba(${v},${v},${v},0.34)`;
    tbCtx.beginPath();
    tbCtx.arc(x, y, r, 0, Math.PI * 2);
    tbCtx.fill();

    const rv = Math.floor(175 + hash2(i, 5, 9.1) * 65);
    trCtx.fillStyle = `rgba(${rv},${rv},${rv},0.28)`;
    trCtx.beginPath();
    trCtx.arc(x, y, r * 1.4, 0, Math.PI * 2);
    trCtx.fill();
  }
  // Subtle wind-swept painterly contour lines
  tbCtx.strokeStyle = 'rgba(205,205,205,0.14)';
  tbCtx.lineWidth = 2;
  for (let y = 8; y < 256; y += 16) {
    tbCtx.beginPath();
    for (let x = 0; x <= 256; x += 16) {
      const wy = y + Math.sin((x / 256) * Math.PI * 4 + y * 0.1) * 2.5;
      if (x === 0) tbCtx.moveTo(x, wy);
      else tbCtx.lineTo(x, wy);
    }
    tbCtx.stroke();
  }
  const terrainBump = track(finalizeTexture(tbCanvas, 6, 6, false));
  const terrainRoughness = track(finalizeTexture(trCanvas, 5, 5, false));

  // 2. Hand-troweled Mediterranean stucco plaster (albedo + bump)
  const [scCanvas, scCtx] = makeCanvas(256, 256);
  const [sbCanvas, sbCtx] = makeCanvas(256, 256);
  const gradStucco = scCtx.createLinearGradient(0, 0, 0, 256);
  gradStucco.addColorStop(0, '#fcf8f0');
  gradStucco.addColorStop(0.76, '#f6efe2');
  gradStucco.addColorStop(1, '#dfd4c2'); // subtle warm ground-moisture patina near base
  scCtx.fillStyle = gradStucco;
  scCtx.fillRect(0, 0, 256, 256);
  sbCtx.fillStyle = '#808080';
  sbCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 1800; i++) {
    const x = hash2(i, 10, 1.3) * 256;
    const y = hash2(i, 11, 4.7) * 256;
    const r = 2 + hash2(i, 12, 8.2) * 8;
    const warm = hash2(i, 13, 2.5) > 0.5;
    scCtx.fillStyle = warm ? 'rgba(255,250,240,0.11)' : 'rgba(175,158,136,0.08)';
    scCtx.beginPath();
    scCtx.arc(x, y, r, 0, Math.PI * 2);
    scCtx.fill();

    const bv = Math.floor(110 + hash2(i, 14, 6.1) * 38);
    sbCtx.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    sbCtx.beginPath();
    sbCtx.arc(x, y, r * 0.65, 0, Math.PI * 2);
    sbCtx.fill();
  }
  const stuccoColor = track(finalizeTexture(scCanvas, 1, 1, true));
  const stuccoBump = track(finalizeTexture(sbCanvas, 2, 2, false));

  // 3. Classic crisp painted Red & White Striped Lighthouse texture
  const [lhCanvas, lhCtx] = makeCanvas(256, 512);
  lhCtx.fillStyle = '#faf5eb';
  lhCtx.fillRect(0, 0, 256, 512);
  // Two iconic coastal vermilion-red bands
  const bands: [number, number][] = [
    [76, 120],
    [296, 124],
  ];
  for (const [by, bh] of bands) {
    const bg = lhCtx.createLinearGradient(0, by, 0, by + bh);
    bg.addColorStop(0, '#cf4432');
    bg.addColorStop(0.5, '#df503c');
    bg.addColorStop(1, '#c33d2c');
    lhCtx.fillStyle = bg;
    lhCtx.fillRect(0, by, 256, bh);
    // Crisp painted trim edge shadows
    lhCtx.fillStyle = 'rgba(40,20,16,0.16)';
    lhCtx.fillRect(0, by, 256, 3);
    lhCtx.fillRect(0, by + bh - 3, 256, 3);
  }
  // Soft painterly brush grain & base sea-spray patina
  for (let i = 0; i < 1600; i++) {
    const x = hash2(i, 20, 2.2) * 256;
    const y = hash2(i, 21, 5.1) * 512;
    const w = 6 + hash2(i, 22, 1.4) * 18;
    lhCtx.fillStyle = hash2(i, 23, 8.8) > 0.5 ? 'rgba(255,252,244,0.06)' : 'rgba(90,60,48,0.05)';
    lhCtx.fillRect(x, y, w, 2);
  }
  const baseGrad = lhCtx.createLinearGradient(0, 445, 0, 512);
  baseGrad.addColorStop(0, 'rgba(90,82,70,0)');
  baseGrad.addColorStop(1, 'rgba(90,82,70,0.22)');
  lhCtx.fillStyle = baseGrad;
  lhCtx.fillRect(0, 445, 256, 67);
  const lighthouseStripes = track(finalizeTexture(lhCanvas, 1, 1, true));

  // 4. Scalloped Mediterranean Terracotta Roof Tiles (albedo + bump)
  const [tcCanvas, tcCtx] = makeCanvas(256, 256);
  const [tb2Canvas, tb2Ctx] = makeCanvas(256, 256);
  tcCtx.fillStyle = '#994028';
  tcCtx.fillRect(0, 0, 256, 256);
  tb2Ctx.fillStyle = '#404040';
  tb2Ctx.fillRect(0, 0, 256, 256);

  const cols = 8;
  const rows = 8;
  const tw = 256 / cols;
  const th = 256 / rows;
  for (let row = 0; row < rows; row++) {
    const xOff = (row % 2) * (tw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const tx = col * tw + xOff;
      const ty = row * th;
      const tone = hash2(col + 10, row + 10, 3.7);
      const r = Math.floor(194 + tone * 34);
      const g = Math.floor(86 + tone * 28);
      const b = Math.floor(54 + tone * 20);

      // Rounded clay barrel tile gradient
      const tileG = tcCtx.createLinearGradient(tx, ty, tx + tw, ty);
      tileG.addColorStop(0, `rgb(${r - 36},${g - 22},${b - 16})`);
      tileG.addColorStop(0.45, `rgb(${r + 12},${g + 10},${b + 6})`);
      tileG.addColorStop(1, `rgb(${r - 42},${g - 26},${b - 18})`);
      tcCtx.fillStyle = tileG;
      tcCtx.beginPath();
      tcCtx.roundRect(tx + 1.5, ty + 1, tw - 3, th - 1.5, [0, 0, 8, 8]);
      tcCtx.fill();

      // Lip shadow beneath each row
      tcCtx.fillStyle = 'rgba(42, 16, 10, 0.32)';
      tcCtx.fillRect(tx + 1, ty + th - 3, tw - 2, 3);

      const bumpG = tb2Ctx.createLinearGradient(tx, ty, tx + tw, ty);
      bumpG.addColorStop(0, '#5a5a5a');
      bumpG.addColorStop(0.5, '#e6e6e6');
      bumpG.addColorStop(1, '#4a4a4a');
      tb2Ctx.fillStyle = bumpG;
      tb2Ctx.beginPath();
      tb2Ctx.roundRect(tx + 1.5, ty + 1, tw - 3, th - 2, [0, 0, 8, 8]);
      tb2Ctx.fill();
    }
  }
  const terracottaColor = track(finalizeTexture(tcCanvas, 2, 2, true));
  const terracottaBump = track(finalizeTexture(tb2Canvas, 2, 2, false));

  // 5. Warm Weathered Cedar Planks (albedo + bump)
  const [wcCanvas, wcCtx] = makeCanvas(256, 256);
  const [wbCanvas, wbCtx] = makeCanvas(256, 256);
  wcCtx.fillStyle = '#9b6c45';
  wcCtx.fillRect(0, 0, 256, 256);
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 256, 256);

  const plankCount = 6;
  const ph = 256 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const py = p * ph;
    const tone = hash2(p, 3, 9.2);
    const r = Math.floor(142 + tone * 32);
    const g = Math.floor(96 + tone * 24);
    const b = Math.floor(60 + tone * 18);
    wcCtx.fillStyle = `rgb(${r},${g},${b})`;
    wcCtx.fillRect(0, py + 1.5, 256, ph - 3);

    // Longitudinal wood grain streaks
    for (let s = 0; s < 14; s++) {
      const sy = py + 3 + hash2(p * 20 + s, 1, 2.7) * (ph - 6);
      wcCtx.fillStyle = hash2(p, s, 6.3) > 0.5 ? 'rgba(235,200,155,0.12)' : 'rgba(62,36,20,0.16)';
      wcCtx.fillRect(0, sy, 256, 1.5);
      wbCtx.fillStyle = hash2(p, s, 4.1) > 0.5 ? 'rgba(175,175,175,0.22)' : 'rgba(85,85,85,0.25)';
      wbCtx.fillRect(0, sy, 256, 1.4);
    }

    // Plank dark seam
    wcCtx.fillStyle = 'rgba(42,24,14,0.68)';
    wcCtx.fillRect(0, py, 256, 2);
    wbCtx.fillStyle = '#242424';
    wbCtx.fillRect(0, py, 256, 2.5);
  }
  const woodColor = track(finalizeTexture(wcCanvas, 1.5, 1.5, true));
  const woodBump = track(finalizeTexture(wbCanvas, 1.5, 1.5, false));

  // 6. Sun-Bleached Coastal Limestone Cobblestone Masonry (albedo + bump)
  const [stCanvas, stCtx] = makeCanvas(256, 256);
  const [stbCanvas, stbCtx] = makeCanvas(256, 256);
  stCtx.fillStyle = '#8d8478';
  stCtx.fillRect(0, 0, 256, 256);
  stbCtx.fillStyle = '#383838';
  stbCtx.fillRect(0, 0, 256, 256);

  const stoneRows = 6;
  const sRowH = 256 / stoneRows;
  for (let row = 0; row < stoneRows; row++) {
    let x = -((row % 2) * 26);
    while (x < 256) {
      const sw = 38 + Math.floor(hash2(x, row, 4.2) * 32);
      const tone = hash2(x + 3, row + 7, 8.5);
      const r = Math.floor(194 + tone * 32);
      const g = Math.floor(186 + tone * 30);
      const b = Math.floor(170 + tone * 26);
      stCtx.fillStyle = `rgb(${r},${g},${b})`;
      stCtx.beginPath();
      stCtx.roundRect(x + 2, row * sRowH + 2, sw - 4, sRowH - 4, 5);
      stCtx.fill();

      // Sunlit top bevel highlight on each block
      stCtx.fillStyle = 'rgba(255,250,240,0.22)';
      stCtx.fillRect(x + 5, row * sRowH + 3, sw - 10, 3);

      const bv = Math.floor(165 + tone * 55);
      stbCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      stbCtx.beginPath();
      stbCtx.roundRect(x + 2.5, row * sRowH + 2.5, sw - 5, sRowH - 5, 5);
      stbCtx.fill();
      x += sw;
    }
  }
  const stoneColor = track(finalizeTexture(stCanvas, 2, 2, true));
  const stoneBump = track(finalizeTexture(stbCanvas, 2, 2, false));

  // 7. Woven Cream Sailcloth (with subtle nautical seam & coral-red accent stripe)
  const [sailCanvas, sailCtx] = makeCanvas(256, 256);
  sailCtx.fillStyle = '#fbf6ea';
  sailCtx.fillRect(0, 0, 256, 256);
  // Subtle horizontal stitched sail panels
  sailCtx.strokeStyle = 'rgba(160,145,120,0.26)';
  sailCtx.lineWidth = 1.5;
  for (let y = 42; y < 256; y += 42) {
    sailCtx.beginPath();
    sailCtx.moveTo(0, y);
    sailCtx.lineTo(256, y);
    sailCtx.stroke();
  }
  // Crisp coastal red accent band across upper-mid sail
  sailCtx.fillStyle = '#d94b38';
  sailCtx.fillRect(0, 96, 256, 24);
  const sailCloth = track(finalizeTexture(sailCanvas, 1, 1, true));

  // 8. Soft Painterly Foliage Leaf-Dapple Bump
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
  const foliageNoise = track(finalizeTexture(folCanvas, 2, 2, false));

  return {
    terrainBump,
    terrainRoughness,
    stuccoColor,
    stuccoBump,
    lighthouseStripes,
    terracottaColor,
    terracottaBump,
    woodColor,
    woodBump,
    stoneColor,
    stoneBump,
    sailCloth,
    foliageNoise,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
