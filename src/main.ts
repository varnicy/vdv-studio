import './styles.css';
import { BasaltWorld } from './engine/BasaltWorld';
import { StudioHUD } from './ui/StudioHUD';
import type { ChapterId } from './data/islands';
import type { ThemeId } from './data/palettes';

const canvasRoot = document.getElementById('canvas-root');
const uiRoot = document.getElementById('ui-root');

if (!canvasRoot || !uiRoot) {
  throw new Error('Missing #canvas-root or #ui-root mount elements.');
}

let world: BasaltWorld;

const hud = new StudioHUD(uiRoot, {
  onSelectChapter: (id: ChapterId) => {
    world.goToChapter(id);
  },
  onTriggerAction: (id: ChapterId) => {
    world.triggerChapterAction(id);
  },
  onSelectTheme: (theme: ThemeId) => {
    world.setTheme(theme);
  },
});

world = new BasaltWorld(canvasRoot, {
  onChapterChange: (id: ChapterId) => {
    hud.setChapter(id);
  },
  onDetectorUpdate: (active, signal, found, total, lastRelic) => {
    hud.updateDetector(active, signal, found, total, lastRelic);
  },
});
