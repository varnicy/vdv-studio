export type ChapterId = 'overview' | 'shore-sweeper' | 'project-02' | 'studio';

export interface ChapterSpec {
  id: ChapterId;
  index: string;
  navLabel: string;
  eyebrow: string;
  title: string;
  platforms: string;
  coords: string;
  description: string;
  actionLabel: string;
  islandPos?: [number, number];
  islandRadius?: number;
  camPos: [number, number, number];
  camTarget: [number, number, number];
}

export const CHAPTERS: ChapterSpec[] = [
  {
    id: 'overview',
    index: '00',
    navLabel: 'ARCHIPELAGO',
    eyebrow: 'INDEPENDENT GAME STUDIO',
    title: 'VDV',
    platforms: 'STEAM · MOBILE',
    coords: "37°48'N · 122°25'W",
    description: 'Original tactile games built around crisp audio, coastal atmosphere, and physical feel.',
    actionLabel: 'EXPLORE SHORE SWEEPER',
    camPos: [0.0, 5.2, 19.5],
    camTarget: [0.0, 1.35, -1.5],
  },
  {
    id: 'shore-sweeper',
    index: '01',
    navLabel: 'SHORE SWEEPER',
    eyebrow: 'IN DEVELOPMENT · FLAGSHIP',
    title: 'SHORE SWEEPER',
    platforms: 'STEAM · iOS · ANDROID',
    coords: "37°48'14\"N · 122°25'08\"W",
    description:
      'A tactile coastal metal-detecting and scavenging sim. Sweep the beach below with your cursor, follow the proximity pings, and click to unearth buried relics.',
    actionLabel: 'PING SHORE SONAR',
    islandPos: [-1.4, 3.2],
    islandRadius: 3.3,
    camPos: [-0.2, 4.4, 9.4],
    camTarget: [-1.35, 0.85, 3.3],
  },
  {
    id: 'project-02',
    index: '02',
    navLabel: 'PROJECT 02',
    eyebrow: 'EARLY PROTOTYPE',
    title: 'BASALT SPIRE',
    platforms: 'STEAM · TBA',
    coords: "37°49'02\"N · 122°26'41\"W",
    description:
      'An unannounced vertical island exploration project built around wind acoustics, kinetic structures, and steep basalt climbs.',
    actionLabel: 'SURGE WIND TURBINE',
    islandPos: [-7.4, -2.6],
    islandRadius: 2.8,
    camPos: [-3.2, 4.9, 4.2],
    camTarget: [-7.3, 1.75, -2.6],
  },
  {
    id: 'studio',
    index: '03',
    navLabel: 'VDV STUDIO',
    eyebrow: 'CRAFT & EXPERIMENTS',
    title: 'THE HARBOR',
    platforms: 'SELF-PUBLISHED · INDIE',
    coords: "37°47'55\"N · 122°24'19\"W",
    description:
      'Small team, original IP only. Every game starts as a physical toy — honed for sound, weight, and replayable quiet joy before we ever ship.',
    actionLabel: 'SEND HARBOR SIGNAL',
    islandPos: [6.4, -1.4],
    islandRadius: 2.9,
    camPos: [9.8, 4.2, 5.4],
    camTarget: [6.3, 1.15, -1.4],
  },
];

export function getChapter(id: ChapterId): ChapterSpec {
  return CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
}
