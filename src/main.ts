import './styles.css';
import { getNextTheme } from './data/palettes';
import { SceneManager } from './engine/SceneManager';
import { DeskMode } from './modes/DeskMode';
import { SlingshotMode } from './modes/SlingshotMode';
import { StackMode } from './modes/StackMode';
import { StudioUI } from './ui/StudioUI';

const canvasRoot = document.getElementById('canvas-root');
const uiRoot = document.getElementById('ui-root');

if (!canvasRoot || !uiRoot) {
  throw new Error('VDV workbench root containers missing.');
}

let sceneManager!: SceneManager;

const ui = new StudioUI(uiRoot, {
  onSelectMode: (mode) => {
    sceneManager.switchMode(mode);
  },
  onModeAction: (action) => {
    sceneManager.triggerModeAction(action);
  },
  onToggleTheme: () => {
    const next = getNextTheme(sceneManager.getTheme());
    sceneManager.setTheme(next);
    return next;
  },
  onSelectTheme: (theme) => {
    sceneManager.setTheme(theme);
    return theme;
  },
  onCycleShader: () => sceneManager.cycleShaderPreset(),
  onSheetToggle: (open) => {
    sceneManager.setInteractionLocked(open);
  },
});

sceneManager = new SceneManager(canvasRoot, {
  onToast: (msg, tone) => ui.showToast(msg, tone),
  onOpenProject: (projectId) => ui.openProject(projectId),
  onHudUpdate: (hud) => ui.updateHud(hud),
});

sceneManager.registerMode(new DeskMode());
sceneManager.registerMode(new SlingshotMode());
sceneManager.registerMode(new StackMode());

sceneManager.switchMode('desk');
ui.setActiveMode('desk');
