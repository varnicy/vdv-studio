export type IslandId = 'shore-sweeper' | 'untitled-02' | 'pocket-lab' | 'vdv-studio';

export interface IslandSpec {
  id: IslandId;
  name: string;
  shortName: string;
  platform: string;
  status: string;
  summary: string;
  actionLabel: string;
  // 3D archipelago layout
  pos: [number, number]; // [x, z]
  radius: number;
  dockOffset: [number, number]; // where the sailboat parks relative to island center
  cameraOffset: [number, number, number]; // [dx, dy, dz] from island center when focused
  lookOffset: [number, number, number]; // [dx, dy, dz] look target offset
  labelHeight: number;
  isStudioHome?: boolean;
}

export const CONTACT_EMAIL = 'business@vdvgamestudio.com';

export const ISLANDS: IslandSpec[] = [
  {
    id: 'shore-sweeper',
    name: 'SHORE SWEEPER',
    shortName: 'SHORE SWEEPER',
    platform: 'Steam · Mobile',
    status: 'In Development',
    summary:
      'A tactile coastal metal-detecting and scavenging sim built around crisp audio cues, sand excavation, and quiet shoreline atmosphere.',
    actionLabel: 'PING SHORE SONAR',
    pos: [-1.45, 2.75],
    radius: 2.68,
    dockOffset: [3.35, 1.85],
    cameraOffset: [4.3, 3.2, 6.8],
    lookOffset: [0.0, 0.95, 0.0],
    labelHeight: 3.95,
  },
  {
    id: 'untitled-02',
    name: 'PROJECT 02',
    shortName: 'PROJECT 02',
    platform: 'Steam · PC & Deck',
    status: 'Early Prototype',
    summary:
      'Quiet greybox prototyping alongside Shore Sweeper—exploring vertical traversal, readable terrain, and tight controller-first loops.',
    actionLabel: 'PULSE BEACON',
    pos: [-6.8, -1.95],
    radius: 2.48,
    dockOffset: [2.75, 1.75],
    cameraOffset: [4.4, 3.5, 6.5],
    lookOffset: [0.0, 1.15, 0.0],
    labelHeight: 3.55,
  },
  {
    id: 'pocket-lab',
    name: 'POCKET LAB',
    shortName: 'POCKET LAB',
    platform: 'iOS · Android',
    status: 'Mobile R&D',
    summary:
      'Short-session, one-handed mobile prototypes testing touch responsiveness and tactile feel before graduating into full releases.',
    actionLabel: 'BOUNCE BUOYS',
    pos: [6.25, 0.45],
    radius: 2.25,
    dockOffset: [-2.55, 1.85],
    cameraOffset: [3.9, 3.0, 6.2],
    lookOffset: [0.1, 0.65, 0.0],
    labelHeight: 1.95,
  },
  {
    id: 'vdv-studio',
    name: 'VDV STUDIO',
    shortName: 'VDV',
    platform: 'Independent',
    status: 'Steam · Mobile',
    summary:
      'An independent game studio building and self-publishing original games for Steam and mobile. Small scopes, crisp feel, clean craft.',
    actionLabel: 'PING MONOLITH',
    pos: [2.15, -4.9],
    radius: 2.52,
    dockOffset: [-2.35, 2.55],
    cameraOffset: [4.0, 3.2, 6.6],
    lookOffset: [0.0, 0.9, 0.0],
    labelHeight: 2.35,
    isStudioHome: true,
  },
];

export function getIslandById(id: IslandId): IslandSpec {
  return ISLANDS.find((isl) => isl.id === id) ?? ISLANDS[0];
}
