export type ThemeId = 'day' | 'sunset';

export interface StudioPalette {
  id: ThemeId;
  name: string;
  shortLabel: string;
  isDark: boolean;

  // UI Surfaces (Warm Coastal Paper / Twilight Navy)
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  inkMuted: string;
  lip: string;
  accent: string;
  accentHover: string;
  accentBorder: string;
  accentShadow: string;
  accentInk: string;
  gold: string;

  // 3D Sky, Sun & Atmospheric Haze
  skyZenith: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunDir: [number, number, number];
  fogColor: string;
  cloudTop: string;
  cloudShadow: string;

  // 3D Ocean Shader
  oceanDeep: string;
  oceanMid: string;
  oceanShallow: string;
  oceanFoam: string;
  oceanSpecColor: string;

  // 3D Lighting
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  fillColor: string;
  fillIntensity: number;
  rimColor: string;
  rimIntensity: number;
  exposure: number;
  bloomStrength: number;
  windowGlowIntensity: number;

  // Natural Terrain Biomes
  submergedSand: string;
  wetSand: string;
  drySand: string;
  cliffLight: string;
  cliffDark: string;
  grassShadow: string;
  grassMid: string;
  grassSunlit: string;

  // Architecture & Props
  plaster: string;
  stripeRed: string;
  terracotta: string;
  woodWarm: string;
  woodDark: string;
  copper: string;
  stoneLight: string;
  stoneDark: string;
  ironDark: string;
  foliageDeep: string;
  foliageMid: string;
  foliageCrown: string;
  warmGlow: string;
  aquaGlow: string;
}

export const PALETTE_ORDER: ThemeId[] = ['day', 'sunset'];

export const STUDIO_PALETTES: Record<ThemeId, StudioPalette> = {
  day: {
    id: 'day',
    name: 'Sunlit Coast',
    shortLabel: 'DAY',
    isDark: false,

    bg: '#55A8D8',
    surface: '#FAF6EE',
    surface2: '#EFE8DA',
    ink: '#1A242D',
    inkMuted: '#5C6B76',
    lip: '#D6CCB8',
    accent: '#DF553B',
    accentHover: '#ED654B',
    accentBorder: '#B93E27',
    accentShadow: '#8B2C1B',
    accentInk: '#FFFBF5',
    gold: '#F2B84B',

    skyZenith: '#217AC4',
    skyMid: '#64BDE9',
    skyHorizon: '#E4F4F6',
    sunColor: '#FFF2CC',
    sunDir: [16, 15, 10],
    fogColor: '#CBEAF0',
    cloudTop: '#FFFDF8',
    cloudShadow: '#BDD6E8',

    oceanDeep: '#0D5A92',
    oceanMid: '#1583B0',
    oceanShallow: '#3AD4C0',
    oceanFoam: '#FAFEFF',
    oceanSpecColor: '#FFF5D6',

    hemiSky: '#CBEBFF',
    hemiGround: '#C4A87E',
    hemiIntensity: 1.05,
    keyColor: '#FFF3D6',
    keyIntensity: 2.55,
    fillColor: '#7DC3F0',
    fillIntensity: 0.72,
    rimColor: '#FFE5AD',
    rimIntensity: 0.55,
    exposure: 1.06,
    bloomStrength: 0.22,
    windowGlowIntensity: 1.15,

    submergedSand: '#C9A86A',
    wetSand: '#BD965A',
    drySand: '#F2DBA8',
    cliffLight: '#BBA992',
    cliffDark: '#7C7066',
    grassShadow: '#3D7E3F',
    grassMid: '#5EA246',
    grassSunlit: '#92C755',

    plaster: '#FAF4E8',
    stripeRed: '#D94B38',
    terracotta: '#CC6242',
    woodWarm: '#9F6D44',
    woodDark: '#6A472C',
    copper: '#4DA390',
    stoneLight: '#CBC1B1',
    stoneDark: '#8A8075',
    ironDark: '#263038',
    foliageDeep: '#245F3F',
    foliageMid: '#3C874B',
    foliageCrown: '#7AB852',
    warmGlow: '#FFCF6E',
    aquaGlow: '#52F2DC',
  },

  sunset: {
    id: 'sunset',
    name: 'Golden Dusk',
    shortLabel: 'SUNSET',
    isDark: true,

    bg: '#151E36',
    surface: '#192236',
    surface2: '#232F48',
    ink: '#F8F1E5',
    inkMuted: '#A8B1C6',
    lip: '#0B101C',
    accent: '#F59D4B',
    accentHover: '#FFAE61',
    accentBorder: '#C7742B',
    accentShadow: '#8B4C16',
    accentInk: '#1A120A',
    gold: '#FFD074',

    skyZenith: '#131D3F',
    skyMid: '#5E4673',
    skyHorizon: '#F49360',
    sunColor: '#FFC875',
    sunDir: [18, 6.2, -11],
    fogColor: '#BA7466',
    cloudTop: '#FFCAA0',
    cloudShadow: '#58436A',

    oceanDeep: '#10244A',
    oceanMid: '#1C476B',
    oceanShallow: '#2D858E',
    oceanFoam: '#FFD6B5',
    oceanSpecColor: '#FFBB6E',

    hemiSky: '#7C6FA6',
    hemiGround: '#543A40',
    hemiIntensity: 0.92,
    keyColor: '#FFA866',
    keyIntensity: 2.35,
    fillColor: '#566EB0',
    fillIntensity: 0.78,
    rimColor: '#FFC985',
    rimIntensity: 0.85,
    exposure: 1.02,
    bloomStrength: 0.42,
    windowGlowIntensity: 2.85,

    submergedSand: '#7A6355',
    wetSand: '#8F6A52',
    drySand: '#DFB68A',
    cliffLight: '#998276',
    cliffDark: '#594C57',
    grassShadow: '#264E46',
    grassMid: '#44764B',
    grassSunlit: '#7CA354',

    plaster: '#EFE1CF',
    stripeRed: '#D4493B',
    terracotta: '#C15B3E',
    woodWarm: '#8C5B3B',
    woodDark: '#543525',
    copper: '#3C887E',
    stoneLight: '#A89A90',
    stoneDark: '#6A6064',
    ironDark: '#1E2534',
    foliageDeep: '#1A443E',
    foliageMid: '#2D664B',
    foliageCrown: '#638F4D',
    warmGlow: '#FFCA64',
    aquaGlow: '#61F0D8',
  },
};

export function getPalette(theme: ThemeId): StudioPalette {
  return STUDIO_PALETTES[theme];
}

export function getNextTheme(current: ThemeId): ThemeId {
  const idx = PALETTE_ORDER.indexOf(current);
  return PALETTE_ORDER[(idx + 1) % PALETTE_ORDER.length];
}
