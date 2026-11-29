export type ThemeId = 'carbon' | 'moss' | 'concrete' | 'sage';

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

export const PALETTE_ORDER: ThemeId[] = ['carbon', 'moss', 'concrete', 'sage'];

export const STUDIO_PALETTES: Record<ThemeId, StudioPalette> = {
  carbon: {
    id: 'carbon',
    name: 'Carbon Phosphor',
    shortLabel: 'CARBON',
    vibe: 'Deep carbon black, gunmetal grey & crisp phosphor green',
    isDark: true,

    bg: '#0E1110',
    surface: '#171B19',
    surface2: '#202623',
    ink: '#EEF2EF',
    inkMuted: '#8E9992',
    lip: '#070908',
    accent: '#2BE06E',
    accentHover: '#43EC82',
    accentBorder: '#1CAD53',
    accentShadow: '#116E34',
    accentInk: '#09140D',
    success: '#2BE06E',

    skyTop: '#0B0E0D',
    skyHorizon: '#151A18',
    fog: '#0F1311',
    hemiSky: '#A8B8AE',
    hemiGround: '#1E2421',
    keyColor: '#F4F8F5',
    fillColor: '#7A8C82',
    rimColor: '#9AF0BA',
    plinthTop: '#191F1C',
    plinthSide: '#28302C',
    plinthGridLine: 'rgba(232, 240, 234, 0.075)',
    plinthCrosshair: 'rgba(43, 224, 110, 0.3)',
    plinthText: 'rgba(232, 240, 234, 0.34)',
    letterPrimary: '#D8DFDA',
    letterAccent: '#2BE06E',
    bezel: '#0C0F0E',
    hardwareMetal: '#8F9993',
    exposure: 1.02,

    swatches: ['#2BE06E', '#1A8F4A', '#7C8780', '#2C3330'],
    swatchInks: ['#09140D', '#F0F5F2', '#0D110F', '#E6ECE8'],
    stackPalette: ['#2BE06E', '#D8DFDA', '#252C28', '#1A8F4A', '#6D7771', '#8EF2B2', '#3B443F'],
    blockPalette: [
      { bg: '#323935', fg: '#EEF2EF' },
      { bg: '#444D48', fg: '#EEF2EF' },
      { bg: '#282E2B', fg: '#EEF2EF' },
      { bg: '#57625C', fg: '#EEF2EF' },
      { bg: '#3B433E', fg: '#EEF2EF' },
      { bg: '#6B7670', fg: '#0E1110' },
    ],
  },

  moss: {
    id: 'moss',
    name: 'Stealth Moss',
    shortLabel: 'MOSS',
    vibe: 'Matte black, smoked charcoal grey & muted lichen green',
    isDark: true,

    bg: '#131514',
    surface: '#1C1F1D',
    surface2: '#262A28',
    ink: '#E6EAE7',
    inkMuted: '#929A95',
    lip: '#090B0A',
    accent: '#6EA37B',
    accentHover: '#81B48E',
    accentBorder: '#4F7B5A',
    accentShadow: '#34543C',
    accentInk: '#0D140F',
    success: '#6EA37B',

    skyTop: '#101211',
    skyHorizon: '#1B1E1C',
    fog: '#141715',
    hemiSky: '#A4AEA8',
    hemiGround: '#202422',
    keyColor: '#F3F5F2',
    fillColor: '#7D8781',
    rimColor: '#B8D1BE',
    plinthTop: '#1D211F',
    plinthSide: '#2D322F',
    plinthGridLine: 'rgba(230, 234, 231, 0.07)',
    plinthCrosshair: 'rgba(110, 163, 123, 0.28)',
    plinthText: 'rgba(230, 234, 231, 0.34)',
    letterPrimary: '#C7CEC9',
    letterAccent: '#6EA37B',
    bezel: '#111312',
    hardwareMetal: '#89918C',
    exposure: 1.02,

    swatches: ['#6EA37B', '#466B50', '#757C77', '#303532'],
    swatchInks: ['#0D140F', '#EDF2EE', '#111412', '#E6EAE7'],
    stackPalette: ['#6EA37B', '#C7CEC9', '#252927', '#466B50', '#636B66', '#9ABEA2', '#3A403C'],
    blockPalette: [
      { bg: '#363B38', fg: '#E6EAE7' },
      { bg: '#484E4A', fg: '#E6EAE7' },
      { bg: '#2B2F2D', fg: '#E6EAE7' },
      { bg: '#59605B', fg: '#E6EAE7' },
      { bg: '#3E4440', fg: '#E6EAE7' },
      { bg: '#6C736E', fg: '#131514' },
    ],
  },

  concrete: {
    id: 'concrete',
    name: 'Concrete Signal',
    shortLabel: 'CONCRETE',
    vibe: 'Architectural grey, jet black & high-saturation signal green',
    isDark: false,

    bg: '#D6DAD7',
    surface: '#ECEFED',
    surface2: '#DFE3E0',
    ink: '#111312',
    inkMuted: '#525A55',
    lip: '#B0B6B2',
    accent: '#1FD458',
    accentHover: '#33E46B',
    accentBorder: '#13A441',
    accentShadow: '#0D732D',
    accentInk: '#0A160D',
    success: '#16A34A',

    skyTop: '#E4E8E5',
    skyHorizon: '#CCD2CE',
    fog: '#D6DAD7',
    hemiSky: '#F3F6F4',
    hemiGround: '#7F8782',
    keyColor: '#FAFCFA',
    fillColor: '#C5CFC9',
    rimColor: '#DDF7E4',
    plinthTop: '#E2E6E3',
    plinthSide: '#B8BEB9',
    plinthGridLine: 'rgba(17, 19, 18, 0.085)',
    plinthCrosshair: 'rgba(17, 19, 18, 0.25)',
    plinthText: 'rgba(17, 19, 18, 0.38)',
    letterPrimary: '#141715',
    letterAccent: '#1FD458',
    bezel: '#181C1A',
    hardwareMetal: '#ADB4AF',
    exposure: 0.96,

    swatches: ['#1FD458', '#147A3C', '#5C635E', '#161917'],
    swatchInks: ['#0A160D', '#F2F7F3', '#F2F5F3', '#ECEFED'],
    stackPalette: ['#1FD458', '#161917', '#ECEFED', '#147A3C', '#69706B', '#8BF0A9', '#A8B0AA'],
    blockPalette: [
      { bg: '#6D7470', fg: '#ECEFED' },
      { bg: '#585F5B', fg: '#ECEFED' },
      { bg: '#868D88', fg: '#111312' },
      { bg: '#464C48', fg: '#ECEFED' },
      { bg: '#79807B', fg: '#ECEFED' },
      { bg: '#9AA19C', fg: '#111312' },
    ],
  },

  sage: {
    id: 'sage',
    name: 'Sage Graphite',
    shortLabel: 'SAGE',
    vibe: 'Cool mineral grey, charcoal black & muted botanical sage',
    isDark: false,

    bg: '#CFD5D0',
    surface: '#E9ECE9',
    surface2: '#DBE0DC',
    ink: '#181C1A',
    inkMuted: '#57615A',
    lip: '#AAB2AC',
    accent: '#3D7A53',
    accentHover: '#498E62',
    accentBorder: '#2D5D3E',
    accentShadow: '#1F422C',
    accentInk: '#F4F8F5',
    success: '#3D7A53',

    skyTop: '#DFE4E0',
    skyHorizon: '#C5CCC6',
    fog: '#CFD5D0',
    hemiSky: '#F1F4F1',
    hemiGround: '#828B85',
    keyColor: '#F7FAF7',
    fillColor: '#C5D0C8',
    rimColor: '#DCE8DF',
    plinthTop: '#DDE2DE',
    plinthSide: '#B4BCB6',
    plinthGridLine: 'rgba(24, 28, 26, 0.08)',
    plinthCrosshair: 'rgba(24, 28, 26, 0.24)',
    plinthText: 'rgba(24, 28, 26, 0.36)',
    letterPrimary: '#1E2320',
    letterAccent: '#3D7A53',
    bezel: '#222724',
    hardwareMetal: '#A6B0A9',
    exposure: 0.96,

    swatches: ['#3D7A53', '#6B9477', '#636B65', '#202522'],
    swatchInks: ['#F4F8F5', '#111813', '#F0F3F1', '#E9ECE9'],
    stackPalette: ['#3D7A53', '#202522', '#E9ECE9', '#6B9477', '#6E7771', '#9EBAA6', '#A7B0A9'],
    blockPalette: [
      { bg: '#727A74', fg: '#E9ECE9' },
      { bg: '#5E6660', fg: '#E9ECE9' },
      { bg: '#8B938D', fg: '#181C1A' },
      { bg: '#4E5550', fg: '#E9ECE9' },
      { bg: '#7E8680', fg: '#E9ECE9' },
      { bg: '#9EA6A0', fg: '#181C1A' },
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
