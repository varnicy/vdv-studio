export type ThemeId = 'concrete' | 'carbon';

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

export const PALETTE_ORDER: ThemeId[] = ['concrete', 'carbon'];

export const STUDIO_PALETTES: Record<ThemeId, StudioPalette> = {
  concrete: {
    id: 'concrete',
    name: 'Concrete Signal',
    shortLabel: 'LIGHT',
    vibe: 'Architectural concrete grey, jet black & signal green',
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

  carbon: {
    id: 'carbon',
    name: 'Carbon Signal',
    shortLabel: 'DARK',
    vibe: 'Deep carbon black, gunmetal grey & signal green',
    isDark: true,

    bg: '#0E1110',
    surface: '#171B19',
    surface2: '#202623',
    ink: '#EEF2EF',
    inkMuted: '#8E9992',
    lip: '#070908',
    accent: '#23DE60',
    accentHover: '#3BE874',
    accentBorder: '#16A845',
    accentShadow: '#0E6B2B',
    accentInk: '#09140D',
    success: '#23DE60',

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
    plinthCrosshair: 'rgba(35, 222, 96, 0.3)',
    plinthText: 'rgba(232, 240, 234, 0.34)',
    letterPrimary: '#D8DFDA',
    letterAccent: '#23DE60',
    bezel: '#0C0F0E',
    hardwareMetal: '#8F9993',
    exposure: 1.02,

    swatches: ['#23DE60', '#147A3C', '#7C8780', '#2C3330'],
    swatchInks: ['#09140D', '#F0F5F2', '#0D110F', '#E6ECE8'],
    stackPalette: ['#23DE60', '#D8DFDA', '#252C28', '#147A3C', '#6D7771', '#8BF0A9', '#3B443F'],
    blockPalette: [
      { bg: '#323935', fg: '#EEF2EF' },
      { bg: '#444D48', fg: '#EEF2EF' },
      { bg: '#282E2B', fg: '#EEF2EF' },
      { bg: '#57625C', fg: '#EEF2EF' },
      { bg: '#3B433E', fg: '#EEF2EF' },
      { bg: '#6B7670', fg: '#0E1110' },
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
