export type ModeId = 'desk' | 'slingshot' | 'stack' | 'detect' | 'jianzhan';
export type ThemeId = 'bone' | 'obsidian';

export interface ProjectItem {
  id: string;
  code: string;
  title: string;
  client: string;
  year: string;
  color: string;
  inkColor: string;
  category: string;
  tagline: string;
  summary: string;
  disciplines: string[];
  metrics: { label: string; value: string }[];
  vdvNote: string;
}

export const PROJECTS: ProjectItem[] = [
  {
    id: 'kinetic',
    code: '01',
    title: 'KINETIC OP-9',
    client: 'Kinetic Audio Stockholm',
    year: '2026',
    color: '#FF4200',
    inkColor: '#FFFFFF',
    category: 'Interactive Instrument & Flagship',
    tagline: 'A browser-native synthesizer that feels milled from a single block of aluminum.',
    summary:
      'We re-engineered Kinetic Audio’s flagship launch into a playable WebGL hardware desk. Visitors turn physical rotary encoders, patch synth cables, and audition studio presets at 60fps before ever hitting "Pre-Order."',
    disciplines: ['WebGL & Shaders', 'Sonic Identity', 'Industrial UI', 'E-Commerce'],
    metrics: [
      { label: 'AVG SESSION', value: '6m 42s' },
      { label: 'PRE-ORDER LIFT', value: '+214%' },
      { label: 'LOAD WEIGHT', value: '380 KB' },
    ],
    vdvNote: 'They originally asked for a 360° product video. We told them videos are for spectators.',
  },
  {
    id: 'forma',
    code: '02',
    title: 'FORMA OBJECTS',
    client: 'Forma Architectural Milan',
    year: '2026',
    color: '#1D5BFF',
    inkColor: '#FFFFFF',
    category: 'Brand System & Spatial Storefront',
    tagline: 'Modular concrete and anodized steel furniture, configured with real weight.',
    summary:
      'Instead of another flat drop-down configurator, Forma lets architects drop, stack, and snap full-scale modular benches under calibrated daylight. Every finish carries tactile micro-grain and acoustic feedback.',
    disciplines: ['Creative Direction', '3D Configurator', 'Brand Identity', 'Design System'],
    metrics: [
      { label: 'SPEC REQUESTS', value: '3.4×' },
      { label: 'MOBILE FPS', value: '60 FPS' },
      { label: 'DESIGN AWARDS', value: '04' },
    ],
    vdvNote: 'Yes, you can throw the €4,200 stool across the showroom floor. We insisted.',
  },
  {
    id: 'mono',
    code: '03',
    title: 'MONO ARCHIVE',
    client: 'Mono Type Foundry Zurich',
    year: '2025',
    color: '#F2B400',
    inkColor: '#141413',
    category: 'Variable Foundry & Playable Specimen',
    tagline: 'Typography treated as machined hardware, not polite vector outlines.',
    summary:
      'A kinetic digital specimen where every glyph has mass, bevel depth, and spring physics. Visitors crush, stretch, and stamp custom posters in real time—turning type licensing into a tactile obsession.',
    disciplines: ['Type Engineering', 'Interactive Editorial', 'Motion Systems', 'WebGL'],
    metrics: [
      { label: 'LICENSE SALES', value: '+168%' },
      { label: 'POSTERS EXPORTED', value: '84K' },
      { label: 'BOUNCE RATE', value: '14%' },
    ],
    vdvNote: 'Half the Swiss design scene tried to inspect-element the kerning. It was spotless.',
  },
  {
    id: 'pulse',
    code: '04',
    title: 'PULSE HAPTIC OS',
    client: 'Pulse Hardware Labs',
    year: '2025',
    color: '#0F9F7B',
    inkColor: '#FFFFFF',
    category: 'Product OS & Interaction Language',
    tagline: 'Designing how a screenless wearable feels before a single PCB existed.',
    summary:
      'VDV defined the physical interaction grammar, micro-acoustic vocabulary, and launch microsite for Pulse’s flagship ceramic wearable. Every tap, hold, and twist was prototyped in code and felt first.',
    disciplines: ['Interaction Design', 'Prototyping', 'Haptic Language', 'Launch Site'],
    metrics: [
      { label: 'WAITLIST SIGNUPS', value: '190K' },
      { label: 'INTERACTION LATENCY', value: '< 8ms' },
      { label: 'PRESS FEATURES', value: '28' },
    ],
    vdvNote: 'Turns out software feels a lot better when you stop pretending screens have no physics.',
  },
];

export const MANIFESTO_PRINCIPLES = [
  {
    num: '01',
    title: 'TASTE IS NOT DEMOCRATIC',
    body: 'Committees sand down everything worth remembering. We make decisive, opinionated work and defend the sharp edges.',
  },
  {
    num: '02',
    title: 'IF IT DOESN’T CLICK, CUT IT',
    body: 'Every button, transition, and 3D object should carry physical intention—weight, snap, resistance, and sound.',
  },
  {
    num: '03',
    title: 'SPEED IS PART OF THE CRAFT',
    body: 'Heavy bloat is lazy engineering. We build bespoke WebGL and interfaces that boot fast and run silky on a three-year-old phone.',
  },
  {
    num: '04',
    title: 'PLAYFULNESS WITH TEETH',
    body: 'Minimalism shouldn’t feel like a dentist’s waiting room. We pair industrial precision with toys people refuse to put down.',
  },
];

export const CAPABILITIES = [
  {
    title: 'Interactive Web & WebGL',
    items: ['Bespoke Three.js Experiences', 'Playable Brand Worlds', 'Custom Shaders & Post-FX', '60fps Mobile Optimization'],
  },
  {
    title: 'Brand & Visual Systems',
    items: ['Identity & Art Direction', 'Industrial & Tactile UI', 'Design Systems at Scale', 'Editorial Typography'],
  },
  {
    title: 'Product & Prototyping',
    items: ['Hardware-Grade Digital Tools', 'Zero-to-One Product Design', 'Interactive R&D Sprints', 'Sonic & Micro-Interaction Craft'],
  },
];

export const BAD_TASTE_BLOCKS = [
  { label: 'STOCK\nGRADIENT', bg: '#7E7A74', fg: '#F4F1EA' },
  { label: 'BAD\nKERNING', bg: '#6F6C66', fg: '#F4F1EA' },
  { label: 'COOKIE\nWALL', bg: '#8B857C', fg: '#1A1918' },
  { label: 'SAFE\nCHOICE', bg: '#74706A', fg: '#F4F1EA' },
  { label: 'LOREM\nIPSUM', bg: '#958F86', fg: '#1A1918' },
  { label: 'POPUP\nMODAL', bg: '#68645E', fg: '#F4F1EA' },
  { label: 'AUTOPLAY\nVIDEO', bg: '#827C74', fg: '#F4F1EA' },
  { label: 'COMMITTEE\nEDITS', bg: '#5E5B56', fg: '#F4F1EA' },
  { label: 'GENERIC\nSAAS', bg: '#8F897F', fg: '#1A1918' },
  { label: 'BLAND\nTEMPLATE', bg: '#77726B', fg: '#F4F1EA' },
];

export const DESK_RUINED_QUIPS = [
  'Congrats. You ruined a perfectly calibrated Swiss grid.',
  'Art director is hyperventilating. Hit RESET whenever.',
  'Honestly? Still looks better than most agency homepages.',
  'Gravity 1, Minimalism 0.',
];

export const STACK_PERFECT_QUIPS = [
  'Clean.',
  'Acceptable.',
  'Sharp eye.',
  'Suspiciously good.',
  'VDV-grade.',
  'Okay, show-off.',
  'Unreasonable precision.',
  'Send us your portfolio.',
];

export function getStackGrade(score: number): { grade: string; label: string; verdict: string } {
  if (score >= 22) {
    return {
      grade: 'S+',
      label: 'UNREASONABLE TASTE',
      verdict: 'Terrifying precision. You might actually survive a VDV critique.',
    };
  }
  if (score >= 15) {
    return {
      grade: 'A',
      label: 'STUDIO GRADE',
      verdict: 'Crisp alignments. Only one or two pixels made us wince.',
    };
  }
  if (score >= 9) {
    return {
      grade: 'B',
      label: 'RESPECTABLE',
      verdict: 'Solid instincts, slightly loose kerning. Try once more.',
    };
  }
  if (score >= 4) {
    return {
      grade: 'C',
      label: 'PASSABLE',
      verdict: 'Not bad, if your benchmark is a free template.',
    };
  }
  return {
    grade: 'D',
    label: 'NEEDS ART DIRECTION',
    verdict: 'Good thing you found our studio. Let us handle the alignment.',
  };
}

export type RelicShape = 'gold_v' | 'rotary_knob' | 'studio_coin' | 'keycap' | 'steel_orb' | 'pull_tab';

export interface RelicSpec {
  id: string;
  name: string;
  shape: RelicShape;
  value: number;
  isValuable: boolean;
  metalTag: string;
  color: string;
  quip: string;
}

export const RELIC_CATALOG: RelicSpec[] = [
  {
    id: 'gold-v',
    name: 'SOLID GOLD V-INGOT',
    shape: 'gold_v',
    value: 500,
    isValuable: true,
    metalTag: '24K NON-FERROUS',
    color: '#EAB93E',
    quip: 'Pure VDV pedigree. Somehow survived intact.',
  },
  {
    id: 'rotary-knob',
    name: 'MILLED ROTARY ENCODER',
    shape: 'rotary_knob',
    value: 350,
    isValuable: true,
    metalTag: 'ANODIZED ALU',
    color: '#D7D4CE',
    quip: 'Unreasonably crisp knurling. 10/10 detent.',
  },
  {
    id: 'keycap',
    name: 'SCULPTED COBALT KEYCAP',
    shape: 'keycap',
    value: 300,
    isValuable: true,
    metalTag: 'CERAMIC + BRASS',
    color: '#1D5BFF',
    quip: 'Still thocks like the day it was cast.',
  },
  {
    id: 'studio-coin',
    name: 'CALIBRATED GRID TOKEN',
    shape: 'studio_coin',
    value: 250,
    isValuable: true,
    metalTag: 'VERMILION COPPER',
    color: '#FF4200',
    quip: 'Mint condition. Kerning still lethal.',
  },
  {
    id: 'steel-orb',
    name: 'STUDIO BALL BEARING',
    shape: 'steel_orb',
    value: 200,
    isValuable: true,
    metalTag: 'HIGH-DENSITY STEEL',
    color: '#B8BCC2',
    quip: 'Heavy, cold, deeply unnecessary. Love it.',
  },
  {
    id: 'pull-tab',
    name: 'RUSTY DESIGN-TREND TAB',
    shape: 'pull_tab',
    value: 50,
    isValuable: false,
    metalTag: 'FERROUS JUNK',
    color: '#7C6A5B',
    quip: 'Low iron grunt. Even our buried trash has patina.',
  },
];
