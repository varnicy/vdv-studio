import './styles.css';
import { getNextTheme } from './data/palettes';
import { IslandWorld } from './engine/IslandWorld';
import { ArchipelagoUI } from './ui/ArchipelagoUI';

const canvasRoot = document.getElementById('canvas-root');
const uiRoot = document.getElementById('ui-root');

if (!canvasRoot || !uiRoot) {
  throw new Error('VDV archipelago root containers missing.');
}

let world!: IslandWorld;

const ui = new ArchipelagoUI(uiRoot, {
  onSelectIsland: (id) => {
    world.focusIsland(id, true);
  },
  onOverview: () => {
    world.goToOverview(false);
  },
  onTriggerToy: (id) => {
    world.triggerIslandToy(id, true);
  },
  onToggleTheme: () => {
    const next = getNextTheme(world.getTheme());
    world.setTheme(next);
    return next;
  },
});

world = new IslandWorld(canvasRoot, {
  onSelectIsland: (id) => {
    ui.setSelectedIsland(id);
  },
  onPinPositions: (pins) => {
    ui.updatePinPositions(pins);
  },
  onToast: (msg, accent) => {
    ui.showToast(msg, accent);
  },
});
