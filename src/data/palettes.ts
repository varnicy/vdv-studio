export type ThemeId = 'dusk' | 'night' | 'day';

export interface StudioPalette {
  id: ThemeId;
  label: string;
  isDark: boolean;

  // Sky & Atmospheric Gradient
  skyZenith: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunCore: string;
  sunDir: [number, number, number];
  fogColor: string;
  fogDensity: number;
  starOpacity: number;

  // Stylized Ocean
  oceanDeep: string;
  oceanMid: string;
  oceanShallow: string;
  oceanFoam: string;
  oceanGlow: string; // bioluminescent / sunlit ripple accent
  sunSpecColor: string;

  // Basalt Columns & Island Materials
  basaltWet: string;
  basaltMid: string;
  basaltTop: string;
  sandLight: string;
  sandWet: string;
  mossColor: string;
  accentVermilion: string;
  architectureLight: string;
  architectureDark: string;
  windowGlow: string;
  windowIntensity: number;
  beamColor: string;
  beamOpacity: number;

  // Lighting
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
  rimColor: string;
  rimIntensity: number;

  // Post-processing
  exposure: number;
  bloomStrength: number;
  saturation: number;
}

export const PALETTES: Record<ThemeId, StudioPalette> = {
  dusk: {
    id: 'dusk',
    label: 'DUSK',
    isDark: true,

    skyZenith: '#091121',
    skyMid: '#243454',
    skyHorizon: '#E97542',
    sunColor: '#FFB35C',
    sunCore: '#FFF3D6',
    sunDir: [0.34, 0.145, -0.93],
    fogColor: '#5C3B47',
    fogDensity: 0.0155,
    starOpacity: 0.32,

    oceanDeep: '#09192B',
    oceanMid: '#12334C',
    oceanShallow: '#1AC6B8',
    oceanFoam: '#FFE5C8',
    oceanGlow: '#FF9A56',
    sunSpecColor: '#FFC478',

    basaltWet: '#161E2B',
    basaltMid: '#2A3548',
    basaltTop: '#4A566B',
    sandLight: '#E8BC8B',
    sandWet: '#8C6A4E',
    mossColor: '#3C6E58',
    accentVermilion: '#FF4D2E',
    architectureLight: '#F3E7D3',
    architectureDark: '#1C2433',
    windowGlow: '#FFC168',
    windowIntensity: 3.4,
    beamColor: '#FFD68A',
    beamOpacity: 0.24,

    hemiSky: '#FFAE75',
    hemiGround: '#16283D',
    hemiIntensity: 0.85,
    keyColor: '#FFA45B',
    keyIntensity: 2.6,
    rimColor: '#48D6D2',
    rimIntensity: 1.1,

    exposure: 1.06,
    bloomStrength: 0.42,
    saturation: 1.14,
  },

  night: {
    id: 'night',
    label: 'NIGHT',
    isDark: true,

    skyZenith: '#03060E',
    skyMid: '#0A182B',
    skyHorizon: '#123A4F',
    sunColor: '#9CEBFF',
    sunCore: '#F0FCFF',
    sunDir: [0.28, 0.22, -0.93],
    fogColor: '#0A2133',
    fogDensity: 0.0165,
    starOpacity: 0.95,

    oceanDeep: '#040B16',
    oceanMid: '#092236',
    oceanShallow: '#14E6C8',
    oceanFoam: '#79FFF0',
    oceanGlow: '#2CEAA3',
    sunSpecColor: '#A0F4FF',

    basaltWet: '#0B131E',
    basaltMid: '#182436',
    basaltTop: '#293B52',
    sandLight: '#6B7E8C',
    sandWet: '#2B3E4D',
    mossColor: '#1E524E',
    accentVermilion: '#FF4D2E',
    architectureLight: '#C5D8E6',
    architectureDark: '#101824',
    windowGlow: '#FFB84D',
    windowIntensity: 4.5,
    beamColor: '#FFE19E',
    beamOpacity: 0.36,

    hemiSky: '#3CA4C7',
    hemiGround: '#07121F',
    hemiIntensity: 0.72,
    keyColor: '#8EDBFF',
    keyIntensity: 1.65,
    rimColor: '#2CEAA3',
    rimIntensity: 1.35,

    exposure: 1.08,
    bloomStrength: 0.56,
    saturation: 1.18,
  },

  day: {
    id: 'day',
    label: 'DAY',
    isDark: false,

    skyZenith: '#184F82',
    skyMid: '#599EC9',
    skyHorizon: '#EDE6D8',
    sunColor: '#FFF0C8',
    sunCore: '#FFFFFF',
    sunDir: [0.42, 0.42, -0.8],
    fogColor: '#B8D4E0',
    fogDensity: 0.0115,
    starOpacity: 0.0,

    oceanDeep: '#0B355C',
    oceanMid: '#14628A',
    oceanShallow: '#21D4C4',
    oceanFoam: '#FFFFFF',
    oceanGlow: '#6DF7E8',
    sunSpecColor: '#FFF7E0',

    basaltWet: '#24313D',
    basaltMid: '#465666',
    basaltTop: '#6C7D8C',
    sandLight: '#F0D5A8',
    sandWet: '#B09268',
    mossColor: '#4A8C5E',
    accentVermilion: '#E83E25',
    architectureLight: '#FAF5EB',
    architectureDark: '#232F3D',
    windowGlow: '#FFD580',
    windowIntensity: 1.2,
    beamColor: '#FFF0C4',
    beamOpacity: 0.0,

    hemiSky: '#D6EEFF',
    hemiGround: '#3E5B6B',
    hemiIntensity: 1.05,
    keyColor: '#FFF2DC',
    keyIntensity: 2.75,
    rimColor: '#7BE8DF',
    rimIntensity: 0.75,

    exposure: 1.0,
    bloomStrength: 0.24,
    saturation: 1.08,
  },
};

export function getPalette(id: ThemeId): StudioPalette {
  return PALETTES[id];
}
