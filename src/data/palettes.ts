export type ThemeId = 'fieldwork' | 'cobalt' | 'cartridge' | 'clay';

export interface StudioPalette {
  id: ThemeId;
  name: string;
  shortLabel: string;
  vibe: string;
  isDark: boolean;

  // Core UI & Stage surfaces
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

  // 3D Scene atmosphere & materials
  skyTop: string;
  skyHorizon: string;
  fog: string;
  hemiSky: string;
  hemiGround: string;
  keyColor: string;
  fillColor: string;
  rimColor: string;
  plinthTop: string;
  plinthSide: string;
  plinthGridLine: string;
  plinthCrosshair: string;
  plinthText: string;
  letterPrimary: string;
  letterAccent: string;
  bezel: string;
  hardwareMetal: string;
  exposure: number;

  // Game object swatches (cartridges, toys, stack slabs, slingshot blocks)
  swatches: [string, string, string, string];
  swatchInks: [string, string, string, string];
  stackPalette: string[];
  blockPalette: { bg: string; fg: string }[];
}

export const PALETTE_ORDER: ThemeId[] = ['fieldwork', 'cobalt', 'cartridge', 'clay'];

export const STUDIO_PALETTES: Record<ThemeId, StudioPalette> = {
  fieldwork: {
    id: 'fieldwork',
    name: 'Fieldwork',
    shortLabel: 'FIELDWORK',
    vibe: 'Sage paper, deep pine ink, kiln persimmon & moss',
    isDark: false,

    bg: '#DCE3D6',
    surface: '#F2F5EE',
    surface2: '#E4EADE',
    ink: '#16221C',
    inkMuted: '#516358',
    lip: '#B8C2B0',
    accent: '#D94A2B',
    accentHover: '#E55A3B',
    accentBorder: '#AE361C',
    accentShadow: '#8E2B15',
    accentInk: '#FFFFFF',
    success: '#247A5B',

    skyTop: '#E7EDE2',
    skyHorizon: '#D4DDD0',
    fog: '#DCE3D6',
    hemiSky: '#F3F7EF',
    hemiGround: '#829080',
    keyColor: '#FFF0DB',
    fillColor: '#B8D4CE',
    rimColor: '#FFE0C2',
    plinthTop: '#E7EDE1',
    plinthSide: '#C3CEBC',
    plinthGridLine: 'rgba(22, 34, 28, 0.085)',
    plinthCrosshair: 'rgba(22, 34, 28, 0.24)',
    plinthText: 'rgba(22, 34, 28, 0.36)',
    letterPrimary: '#1A2B22',
    letterAccent: '#D94A2B',
    bezel: '#243029',
    hardwareMetal: '#C9D0C5',
    exposure: 0.96,

    swatches: ['#D94A2B', '#247A5B', '#D99B26', '#355C7D'],
    swatchInks: ['#FFFFFF', '#FFFFFF', '#16221C', '#FFFFFF'],
    stackPalette: ['#D94A2B', '#247A5B', '#F2F5EE', '#D99B26', '#1A2B22', '#355C7D', '#9BB09D'],
    blockPalette: [
      { bg: '#6E7F72', fg: '#F2F5EE' },
      { bg: '#5B6C60', fg: '#F2F5EE' },
      { bg: '#869789', fg: '#16221C' },
      { bg: '#4E5E54', fg: '#F2F5EE' },
      { bg: '#7A8C7D', fg: '#F2F5EE' },
      { bg: '#95A596', fg: '#16221C' },
    ],
  },

  cobalt: {
    id: 'cobalt',
    name: 'Cobalt Press',
    shortLabel: 'COBALT',
    vibe: 'Blueprint cream, Prussian navy, risograph cobalt & chartreuse',
    isDark: false,

    bg: '#E2E7F0',
    surface: '#F5F7FB',
    surface2: '#E7ECF4',
    ink: '#101B33',
    inkMuted: '#4C5E7D',
    lip: '#BCC5D6',
    accent: '#1F4BFF',
    accentHover: '#3660FF',
    accentBorder: '#1335C7',
    accentShadow: '#0D2799',
    accentInk: '#FFFFFF',
    success: '#0F969C',

    skyTop: '#EEF2F8',
    skyHorizon: '#D8E0EE',
    fog: '#E2E7F0',
    hemiSky: '#F4F7FC',
    hemiGround: '#7F8CA3',
    keyColor: '#FFF5E8',
    fillColor: '#BBD0F2',
    rimColor: '#DDE7FF',
    plinthTop: '#EAEFF7',
    plinthSide: '#C3CDDE',
    plinthGridLine: 'rgba(16, 27, 51, 0.08)',
    plinthCrosshair: 'rgba(16, 27, 51, 0.24)',
    plinthText: 'rgba(16, 27, 51, 0.36)',
    letterPrimary: '#13203D',
    letterAccent: '#1F4BFF',
    bezel: '#1D2944',
    hardwareMetal: '#CFD6E3',
    exposure: 0.96,

    swatches: ['#1F4BFF', '#0F969C', '#B8E000', '#E84868'],
    swatchInks: ['#FFFFFF', '#FFFFFF', '#101B33', '#FFFFFF'],
    stackPalette: ['#1F4BFF', '#F5F7FB', '#13203D', '#B8E000', '#0F969C', '#E84868', '#A8B7D1'],
    blockPalette: [
      { bg: '#6D7C99', fg: '#F5F7FB' },
      { bg: '#586784', fg: '#F5F7FB' },
      { bg: '#8493B0', fg: '#101B33' },
      { bg: '#4B5975', fg: '#F5F7FB' },
      { bg: '#7786A3', fg: '#F5F7FB' },
      { bg: '#95A3BD', fg: '#101B33' },
    ],
  },

  cartridge: {
    id: 'cartridge',
    name: 'Cartridge Night',
    shortLabel: 'NIGHT',
    vibe: 'Midnight console slate, phosphor mint, arcade gold & periwinkle',
    isDark: true,

    bg: '#11161E',
    surface: '#1A212D',
    surface2: '#232C3B',
    ink: '#EEF3F9',
    inkMuted: '#8B9BB2',
    lip: '#090C11',
    accent: '#3EE5A8',
    accentHover: '#59EEB7',
    accentBorder: '#23B57F',
    accentShadow: '#157A55',
    accentInk: '#0B1813',
    success: '#3EE5A8',

    skyTop: '#0E131A',
    skyHorizon: '#1A222E',
    fog: '#121821',
    hemiSky: '#8AA4C7',
    hemiGround: '#202836',
    keyColor: '#FFF1DE',
    fillColor: '#6C8FBD',
    rimColor: '#88E8C8',
    plinthTop: '#18202B',
    plinthSide: '#253040',
    plinthGridLine: 'rgba(238, 243, 249, 0.07)',
    plinthCrosshair: 'rgba(62, 229, 168, 0.28)',
    plinthText: 'rgba(238, 243, 249, 0.34)',
    letterPrimary: '#E3EAF2',
    letterAccent: '#3EE5A8',
    bezel: '#0E131B',
    hardwareMetal: '#B9C4D4',
    exposure: 1.02,

    swatches: ['#3EE5A8', '#F4B942', '#6C8CFF', '#F25F73'],
    swatchInks: ['#0B1813', '#14120B', '#FFFFFF', '#FFFFFF'],
    stackPalette: ['#3EE5A8', '#E3EAF2', '#6C8CFF', '#F4B942', '#2B3749', '#F25F73', '#96AAC4'],
    blockPalette: [
      { bg: '#3B485C', fg: '#EEF3F9' },
      { bg: '#48576E', fg: '#EEF3F9' },
      { bg: '#2F3B4D', fg: '#EEF3F9' },
      { bg: '#55657D', fg: '#EEF3F9' },
      { bg: '#364357', fg: '#EEF3F9' },
      { bg: '#62738C', fg: '#EEF3F9' },
    ],
  },

  clay: {
    id: 'clay',
    name: 'Clay & Plum',
    shortLabel: 'CLAY',
    vibe: 'Warm alabaster plaster, deep plum ink, terracotta & celadon',
    isDark: false,

    bg: '#E8DFD6',
    surface: '#F6F0EA',
    surface2: '#ECE2D8',
    ink: '#2A1B2E',
    inkMuted: '#6D5870',
    lip: '#C6B8AD',
    accent: '#C75138',
    accentHover: '#D66147',
    accentBorder: '#9D3B26',
    accentShadow: '#7D2E1D',
    accentInk: '#FFFFFF',
    success: '#46876F',

    skyTop: '#F1E9E2',
    skyHorizon: '#DFD3C8',
    fog: '#E8DFD6',
    hemiSky: '#F7F1EB',
    hemiGround: '#96847C',
    keyColor: '#FFECD4',
    fillColor: '#CFC4DB',
    rimColor: '#FFD6BE',
    plinthTop: '#EFE6DE',
    plinthSide: '#D1C3B8',
    plinthGridLine: 'rgba(42, 27, 46, 0.08)',
    plinthCrosshair: 'rgba(42, 27, 46, 0.23)',
    plinthText: 'rgba(42, 27, 46, 0.36)',
    letterPrimary: '#2D1D31',
    letterAccent: '#C75138',
    bezel: '#332336',
    hardwareMetal: '#D8CFC8',
    exposure: 0.96,

    swatches: ['#C75138', '#6B4E9B', '#46876F', '#D99E38'],
    swatchInks: ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#2A1B2E'],
    stackPalette: ['#C75138', '#F6F0EA', '#2D1D31', '#6B4E9B', '#46876F', '#D99E38', '#C5B5AB'],
    blockPalette: [
      { bg: '#84747A', fg: '#F6F0EA' },
      { bg: '#706068', fg: '#F6F0EA' },
      { bg: '#9B8A8E', fg: '#2A1B2E' },
      { bg: '#62525B', fg: '#F6F0EA' },
      { bg: '#8D7C82', fg: '#F6F0EA' },
      { bg: '#A6969A', fg: '#2A1B2E' },
    ],
  },
};

export function getPalette(theme: ThemeId): StudioPalette {
  return STUDIO_PALETTES[theme];
}

export function getNextTheme(current: ThemeId): ThemeId {
  const idx = PALETTE_ORDER.indexOf(current);
  return PALETTE_ORDER[(idx + 1) % PALETTE_ORDER.length];
}
