export type ThemeId = 'concrete' | 'carbon';

export interface StudioPalette {
  id: ThemeId;
  name: string;
  shortLabel: string;
  isDark: boolean;

  // UI Surfaces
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
  success: string;

  // 3D Archipelago Atmosphere & Ocean
  skyTop: string;
  skyHorizon: string;
  fog: string;
  oceanDeep: string;
  oceanShallow: string;
  oceanGrid: string;
  oceanFoam: string;
  routeLine: string;

  // 3D Lighting
  hemiSky: string;
  hemiGround: string;
  keyColor: string;
  fillColor: string;
  rimColor: string;
  exposure: number;

  // 3D Island Architecture & Landmarks (Strict Concrete / Grey / Black / Signal Green)
  islandBase: string;
  islandMid: string;
  islandTop: string;
  sandTone: string;
  rockDark: string;
  foliageDark: string;
  foliageMid: string;
  woodDeck: string;
  boatHull: string;
  letterPrimary: string;
  letterAccent: string;

  // Project Card Swatches
  swatches: [string, string, string, string];
  swatchInks: [string, string, string, string];
}

export const PALETTE_ORDER: ThemeId[] = ['concrete', 'carbon'];

export const STUDIO_PALETTES: Record<ThemeId, StudioPalette> = {
  concrete: {
    id: 'concrete',
    name: 'Concrete Signal',
    shortLabel: 'LIGHT',
    isDark: false,

    bg: '#CFD5D1',
    surface: '#ECEFED',
    surface2: '#DFE3E0',
    ink: '#111312',
    inkMuted: '#4E5751',
    lip: '#ADB4AF',
    accent: '#1FD458',
    accentHover: '#33E46B',
    accentBorder: '#13A441',
    accentShadow: '#0D732D',
    accentInk: '#0A160D',
    success: '#16A34A',

    skyTop: '#E2E7E4',
    skyHorizon: '#C9D1CC',
    fog: '#C9D1CC',
    oceanDeep: '#99A59F',
    oceanShallow: '#B7C7BF',
    oceanGrid: '#8E9993',
    oceanFoam: '#F4F7F5',
    routeLine: '#424A45',

    hemiSky: '#F6F9F7',
    hemiGround: '#717B75',
    keyColor: '#FCFEFC',
    fillColor: '#C1CBC5',
    rimColor: '#D6F5E0',
    exposure: 0.98,

    islandBase: '#87918B',
    islandMid: '#B9C0BC',
    islandTop: '#E2E6E3',
    sandTone: '#ECEFE9',
    rockDark: '#232825',
    foliageDark: '#126E35',
    foliageMid: '#1EA84F',
    woodDeck: '#565E59',
    boatHull: '#141715',
    letterPrimary: '#141715',
    letterAccent: '#1FD458',

    swatches: ['#1FD458', '#147A3C', '#5C635E', '#161917'],
    swatchInks: ['#0A160D', '#F2F7F3', '#F2F5F3', '#ECEFED'],
  },

  carbon: {
    id: 'carbon',
    name: 'Carbon Signal',
    shortLabel: 'DARK',
    isDark: true,

    bg: '#0D100F',
    surface: '#161B19',
    surface2: '#1F2623',
    ink: '#EEF2EF',
    inkMuted: '#8D9891',
    lip: '#060807',
    accent: '#23DE60',
    accentHover: '#3BE874',
    accentBorder: '#16A845',
    accentShadow: '#0E6B2B',
    accentInk: '#09140D',
    success: '#23DE60',

    skyTop: '#0A0D0C',
    skyHorizon: '#121815',
    fog: '#101513',
    oceanDeep: '#0D1210',
    oceanShallow: '#161F1B',
    oceanGrid: '#222D27',
    oceanFoam: '#26E064',
    routeLine: '#4F5C54',

    hemiSky: '#A6B8AD',
    hemiGround: '#1B221E',
    keyColor: '#F3F8F5',
    fillColor: '#6D8276',
    rimColor: '#7EF0A6',
    exposure: 1.04,

    islandBase: '#202623',
    islandMid: '#2E3632',
    islandTop: '#45504A',
    sandTone: '#5A6660',
    rockDark: '#121614',
    foliageDark: '#146E38',
    foliageMid: '#23DE60',
    woodDeck: '#363E3A',
    boatHull: '#E6ECE8',
    letterPrimary: '#DEE5E0',
    letterAccent: '#23DE60',

    swatches: ['#23DE60', '#147A3C', '#7C8780', '#2B332F'],
    swatchInks: ['#09140D', '#F0F5F2', '#0D110F', '#E6ECE8'],
  },
};

export function getPalette(theme: ThemeId): StudioPalette {
  return STUDIO_PALETTES[theme];
}

export function getNextTheme(current: ThemeId): ThemeId {
  const idx = PALETTE_ORDER.indexOf(current);
  return PALETTE_ORDER[(idx + 1) % PALETTE_ORDER.length];
}
