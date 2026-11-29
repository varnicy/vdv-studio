import type { ThemeId } from './palettes';

export type { ThemeId };
export type ModeId = 'desk' | 'slingshot' | 'stack' | 'detect' | 'jianzhan';

export interface ProjectItem {
  id: string;
  code: string;
  title: string;
  platform: string;
  status: string;
  swatchIndex: 0 | 1 | 2 | 3;
  category: string;
  tagline: string;
  summary: string;
  tags: string[];
  details: { label: string; value: string }[];
  note: string;
  playableMode?: 'slingshot' | 'stack';
}

export const PROJECTS: ProjectItem[] = [
  {
    id: 'untitled-01',
    code: '01',
    title: 'UNTITLED #01',
    platform: 'Steam (PC & Deck)',
    status: 'In Development',
    swatchIndex: 0,
    category: 'Original Release',
    tagline: 'Our first full-length indie game for Steam, focused on tactile mechanics and readable systems.',
    summary:
      'Currently in active production. We are iterating on the core loop, physics feel, and visual language before sharing our first public demo and Steam page.',
    tags: ['Steam', 'PC & Steam Deck', 'Original IP', 'In Development'],
    details: [
      { label: 'PLATFORM', value: 'Steam' },
      { label: 'STAGE', value: 'Prototype' },
      { label: 'SCOPE', value: 'Full Game' },
    ],
    note: 'More details, devlogs, and a Steam page link will go here as soon as the vertical slice is ready.',
  },
  {
    id: 'slingshot-proto',
    code: '02',
    title: 'SLINGSHOT LAB',
    platform: 'Web & Mobile Prototype',
    status: 'Playable Now',
    swatchIndex: 1,
    category: 'Physics Toy',
    tagline: 'A pull-back physics arcade prototype testing impact feel, trajectory aim, and destruction.',
    summary:
      'Built directly in this workbench as a quick R&D experiment for touch and mouse drag controls, hit-stop timing, and chunky rigid-body physics.',
    tags: ['Physics', 'Touch & Mouse', 'Playable', 'Arcade'],
    details: [
      { label: 'CONTROLS', value: 'Drag & Fire' },
      { label: 'STAGES', value: '3 Loops' },
      { label: 'STATUS', value: 'Playable' },
    ],
    note: 'You can play this directly in the 02 SLINGSHOT tab above.',
    playableMode: 'slingshot',
  },
  {
    id: 'stack-proto',
    code: '03',
    title: 'PRECISION STACK',
    platform: 'Mobile & Web Prototype',
    status: 'Playable Now',
    swatchIndex: 2,
    category: 'Timing Prototype',
    tagline: 'One-tap rhythm stacking built to explore audio feedback, streak rewards, and mobile feel.',
    summary:
      'A compact timing prototype testing single-tap input latency, harmonic audio escalation on clean drops, and crisp camera tracking on portrait mobile screens.',
    tags: ['One-Tap', 'Mobile Friendly', 'Sound Design', 'Playable'],
    details: [
      { label: 'INPUT', value: 'Tap / Space' },
      { label: 'TARGETS', value: 'Mobile + PC' },
      { label: 'STATUS', value: 'Playable' },
    ],
    note: 'Jump into 03 STACK anytime to test your best height.',
    playableMode: 'stack',
  },
  {
    id: 'mobile-experiments',
    code: '04',
    title: 'MOBILE R&D',
    platform: 'iOS & Android',
    status: 'Exploring',
    swatchIndex: 3,
    category: 'Pocket Games',
    tagline: 'Short-session, pick-up-and-play concepts designed cleanly for phones and tablets.',
    summary:
      'Alongside our main Steam focus, we build small pocket-sized game prototypes that work comfortably with one hand and run smoothly without draining battery.',
    tags: ['iOS', 'Android', 'Short Sessions', 'Prototyping'],
    details: [
      { label: 'PLATFORMS', value: 'iOS / Android' },
      { label: 'SESSION', value: '2–5 Min' },
      { label: 'STAGE', value: 'R&D' },
    ],
    note: 'Only shipping concepts that stay genuinely fun after a hundred quick rounds.',
  },
];

export const STUDIO_PRINCIPLES = [
  {
    num: '01',
    title: 'GAME FEEL FIRST',
    body: 'Responsive controls, clear weight, and satisfying feedback come before everything else. A simple mechanic that feels great beats a bloated one.',
  },
  {
    num: '02',
    title: 'SMALL & FOCUSED',
    body: 'Keeping scope tight means we can actually finish games and put care into the audio, polish, and small moments players remember.',
  },
  {
    num: '03',
    title: 'RUNS SMOOTH EVERYWHERE',
    body: 'Clean frame rates and quick load times across desktop PCs, handhelds like Steam Deck, and mobile devices.',
  },
  {
    num: '04',
    title: 'INDEPENDENT GAMES ONLY',
    body: 'VDV builds and publishes its own original titles—no contracting or client work, just making games we want to play.',
  },
];

export const STUDIO_PLATFORMS = [
  {
    title: 'Steam & PC',
    items: ['Original Indie Releases', 'Controller & Mouse Support', 'Steam Deck Friendly', 'Playable Demos First'],
  },
  {
    title: 'Mobile',
    items: ['iOS & Android Concepts', 'One-Handed Controls', 'Offline Friendly Play', 'Clean, Uncluttered UI'],
  },
  {
    title: 'In-House Tech',
    items: ['Custom 3D & Physics Toys', 'Procedural Sound Effects', 'Rapid Mechanic Prototypes', 'Web Playtests'],
  },
];

export const SLINGSHOT_BLOCKS = [
  { label: 'CRATE\n01' },
  { label: 'TIMBER\n02' },
  { label: 'STONE\n03' },
  { label: 'BRICK\n04' },
  { label: 'SLAB\n05' },
  { label: 'PILLAR\n06' },
  { label: 'BEAM\n07' },
  { label: 'BLOCK\n08' },
];

export const DESK_SCATTER_NOTES = [
  'Workbench scattered. Hit RESET anytime.',
  'Gravity wins. Letters can be reset whenever.',
  'Everything knocked loose—press R to tidy up.',
];

export const STACK_PERFECT_NOTES = [
  'Clean drop.',
  'Locked in.',
  'Nice rhythm.',
  'Sharp alignment.',
  'Great streak!',
  'Dialed in.',
  'Super clean.',
];

export function getStackGrade(score: number): { grade: string; label: string; verdict: string } {
  if (score >= 22) {
    return {
      grade: 'S',
      label: 'SPOTLESS RUN',
      verdict: 'Steady rhythm all the way up. Tough score to beat.',
    };
  }
  if (score >= 15) {
    return {
      grade: 'A',
      label: 'SOLID STACK',
      verdict: 'Clean timing and tight alignment.',
    };
  }
  if (score >= 9) {
    return {
      grade: 'B',
      label: 'GOOD RUN',
      verdict: 'Nice momentum—a couple more clean drops and you are in A territory.',
    };
  }
  if (score >= 4) {
    return {
      grade: 'C',
      label: 'WARMING UP',
      verdict: 'Getting the feel for the speed. Give it another go.',
    };
  }
  return {
    grade: 'D',
    label: 'QUICK ROUND',
    verdict: 'Tap right as the edges line up to keep the full slab width.',
  };
}

// Preserved types for archived DetectMode.ts (currently unregistered from live site)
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
    name: 'GOLD V-INGOT',
    shape: 'gold_v',
    value: 500,
    isValuable: true,
    metalTag: '24K NON-FERROUS',
    color: '#EAB93E',
    quip: 'A clean gold token.',
  },
  {
    id: 'rotary-knob',
    name: 'ROTARY ENCODER',
    shape: 'rotary_knob',
    value: 350,
    isValuable: true,
    metalTag: 'ANODIZED ALU',
    color: '#D7D4CE',
    quip: 'Crisp knurling.',
  },
  {
    id: 'keycap',
    name: 'COBALT KEYCAP',
    shape: 'keycap',
    value: 300,
    isValuable: true,
    metalTag: 'CERAMIC + BRASS',
    color: '#1D5BFF',
    quip: 'Solid keycap find.',
  },
  {
    id: 'studio-coin',
    name: 'STUDIO TOKEN',
    shape: 'studio_coin',
    value: 250,
    isValuable: true,
    metalTag: 'COPPER',
    color: '#D94A2B',
    quip: 'Mint condition.',
  },
  {
    id: 'steel-orb',
    name: 'STEEL BEARING',
    shape: 'steel_orb',
    value: 200,
    isValuable: true,
    metalTag: 'STEEL',
    color: '#B8BCC2',
    quip: 'Heavy ball bearing.',
  },
  {
    id: 'pull-tab',
    name: 'OLD PULL TAB',
    shape: 'pull_tab',
    value: 50,
    isValuable: false,
    metalTag: 'FERROUS',
    color: '#7C6A5B',
    quip: 'Just a rusty tab.',
  },
];
