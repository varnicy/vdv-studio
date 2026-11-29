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

    skyZenith: '#1B6EC2',
    skyMid: '#55B4EA',
    skyHorizon: '#DFF3F8',
    sunColor: '#FFF3CF',
    sunDir: [14, 7.2, -22],
    fogColor: '#C5E8F2',
    cloudTop: '#FFFDF8',
    cloudShadow: '#9CBFD9',

    oceanDeep: '#094E8A',
    oceanMid: '#0F7BAE',
    oceanShallow: '#28D9C5',
    oceanFoam: '#FCFFFF',
    oceanSpecColor: '#FFF5D6',

    hemiSky: '#C7EAFF',
    hemiGround: '#C9AE84',
    hemiIntensity: 1.1,
    keyColor: '#FFF2D4',
    keyIntensity: 2.6,
    fillColor: '#A8DAFA',
    fillIntensity: 1.05,
    rimColor: '#FFE5AD',
    rimIntensity: 0.65,
    exposure: 1.05,
    bloomStrength: 0.24,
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

    skyZenith: '#101838',
    skyMid: '#5A4172',
    skyHorizon: '#F68D58',
    sunColor: '#FFC970',
    sunDir: [13, 3.6, -24],
    fogColor: '#B87266',
    cloudTop: '#FFD2A6',
    cloudShadow: '#4D3D66',

    oceanDeep: '#0D2148',
    oceanMid: '#18446C',
    oceanShallow: '#288992',
    oceanFoam: '#FFE0C4',
    oceanSpecColor: '#FFC273',

    hemiSky: '#8070AA',
    hemiGround: '#593D44',
    hemiIntensity: 0.96,
    keyColor: '#FFA966',
    keyIntensity: 2.45,
    fillColor: '#6980C2',
    fillIntensity: 0.95,
    rimColor: '#FFC985',
    rimIntensity: 0.9,
    exposure: 1.04,
    bloomStrength: 0.44,
    windowGlowIntensity: 2.95,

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
