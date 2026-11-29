export type IslandId = 'shore-sweeper' | 'untitled-02' | 'pocket-lab' | 'vdv-studio';

export interface IslandSpec {
  id: IslandId;
  code: string;
  name: string;
  shortName: string;
  coords: string;
  category: string;
  platform: string;
  status: string;
  swatchIndex: 0 | 1 | 2 | 3;
  tagline: string;
  summary: string;
  tags: string[];
  details: { label: string; value: string }[];
  actionLabel: string;
  actionHint: string;
  // 3D archipelago layout
  pos: [number, number]; // [x, z]
  radius: number;
  dockOffset: [number, number]; // where the skiff parks relative to island center
  cameraOffset: [number, number, number]; // [dx, dy, dz] from island center when focused
  lookOffset: [number, number, number]; // [dx, dy, dz] look target offset
  labelHeight: number;
  isStudioHome?: boolean;
}

export const CONTACT_EMAIL = 'business@vdvgamestudio.com';

export const ISLANDS: IslandSpec[] = [
  {
    id: 'shore-sweeper',
    code: '01',
    name: 'SHORE SWEEPER',
    shortName: 'SHORE SWEEPER',
    coords: "33°25'N · 111°56'W",
    category: 'Flagship Game',
    platform: 'Steam · Mobile',
    status: 'In Development',
    swatchIndex: 0,
    tagline: 'Sweep the coast, listen for the signal, and unearth what the tide left behind.',
    summary:
      'Our debut original game—a tactile coastal metal-detecting and scavenging sim focused on audio cues, crisp sand excavation, and quiet shoreline atmosphere. Built for Steam (PC & Deck) and mobile.',
    tags: ['Steam', 'Mobile', 'Coastal Sim', 'Original IP'],
    details: [
      { label: 'PLATFORM', value: 'Steam + Mobile' },
      { label: 'STATUS', value: 'In Dev' },
      { label: 'FOCUS', value: 'Audio & Feel' },
    ],
    actionLabel: 'PING SHORE SONAR',
    actionHint: 'Tap the cove beach or hit PING to scan buried signals.',
    pos: [-0.2, 2.5],
    radius: 2.55,
    dockOffset: [2.45, 1.45],
    cameraOffset: [3.9, 4.9, 6.2],
    lookOffset: [0.0, 0.35, 0.1],
    labelHeight: 2.65,
  },
  {
    id: 'untitled-02',
    code: '02',
    name: 'UNTITLED #02',
    shortName: 'PROJECT 02',
    coords: "33°27'N · 112°02'W",
    category: 'Next Steam Title',
    platform: 'Steam (PC & Deck)',
    status: 'Early Prototype',
    swatchIndex: 1,
    tagline: 'Early greybox mechanics and traversal feel for our second PC release.',
    summary:
      'Currently in quiet prototyping alongside Shore Sweeper. Exploring crisp vertical movement, readable low-poly terrain, and tight arcade loops designed for controller and keyboard.',
    tags: ['Steam', 'PC & Deck', 'Prototype', 'Vertical World'],
    details: [
      { label: 'PLATFORM', value: 'Steam' },
      { label: 'STAGE', value: 'Greybox' },
      { label: 'SCOPE', value: 'Full Game' },
    ],
    actionLabel: 'PULSE SUMMIT BEACON',
    actionHint: 'Tap the cliff island or pulse its summit tower.',
    pos: [-5.6, -1.6],
    radius: 2.2,
    dockOffset: [2.25, 1.55],
    cameraOffset: [4.2, 5.2, 5.8],
    lookOffset: [0.0, 0.9, 0.0],
    labelHeight: 3.1,
  },
  {
    id: 'pocket-lab',
    code: '03',
    name: 'POCKET LAB',
    shortName: 'POCKET LAB',
    coords: "33°26'N · 111°50'W",
    category: 'Mobile R&D',
    platform: 'iOS · Android',
    status: 'Ongoing Experiments',
    swatchIndex: 2,
    tagline: 'Short-session, one-handed game toys built for phones and tablets.',
    summary:
      'Small mobile concepts built to test touch responsiveness, tactile feedback, and pick-up-and-play mechanics before deciding which ideas deserve a full release.',
    tags: ['iOS', 'Android', 'One-Handed', 'R&D'],
    details: [
      { label: 'PLATFORM', value: 'iOS / Android' },
      { label: 'SESSION', value: '2–5 Min' },
      { label: 'STAGE', value: 'R&D' },
    ],
    actionLabel: 'BOUNCE HARBOR BUOYS',
    actionHint: 'Tap the twin atoll islets to ripple the buoys.',
    pos: [5.4, -1.0],
    radius: 2.15,
    dockOffset: [-2.15, 1.55],
    cameraOffset: [3.8, 4.7, 5.9],
    lookOffset: [0.0, 0.45, 0.0],
    labelHeight: 2.15,
  },
  {
    id: 'vdv-studio',
    code: '04',
    name: 'VDV STUDIO',
    shortName: 'STUDIO',
    coords: "33°29'N · 111°55'W",
    category: 'Home Outpost',
    platform: 'Independent',
    status: 'About & Contact',
    swatchIndex: 3,
    tagline: 'An independent game studio building original games for Steam and mobile.',
    summary:
      'We build and publish our own games—no contracting or client work. Small scopes, responsive controls, clean art direction, and smooth frame rates on real hardware.',
    tags: ['Independent', 'Steam', 'Mobile', 'Self-Funded'],
    details: [
      { label: 'FOCUS', value: 'Original IP' },
      { label: 'PLATFORMS', value: 'Steam + Mobile' },
      { label: 'DIRECT', value: 'vdvgamestudio.com' },
    ],
    actionLabel: 'PING MONOLITH',
    actionHint: 'Tap the VDV letters on the harbor pier.',
    pos: [0.4, -5.6],
    radius: 2.3,
    dockOffset: [-1.85, 2.25],
    cameraOffset: [3.8, 5.0, 6.2],
    lookOffset: [0.0, 0.7, 0.0],
    labelHeight: 2.75,
    isStudioHome: true,
  },
];

export const ISLAND_ROUTES: [IslandId, IslandId][] = [
  ['vdv-studio', 'shore-sweeper'],
  ['shore-sweeper', 'untitled-02'],
  ['shore-sweeper', 'pocket-lab'],
  ['untitled-02', 'vdv-studio'],
  ['pocket-lab', 'vdv-studio'],
];

export function getIslandById(id: IslandId): IslandSpec {
  return ISLANDS.find((isl) => isl.id === id) ?? ISLANDS[0];
}
