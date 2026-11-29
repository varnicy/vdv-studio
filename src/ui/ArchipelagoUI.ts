import Atropos, { type AtroposInstance } from 'atropos';
import 'atropos/css';
import { getPalette, type ThemeId } from '../data/palettes';
import { CONTACT_EMAIL, ISLANDS, getIslandById, type IslandId, type IslandSpec } from '../data/islands';
import { soundEngine } from '../audio/soundEngine';
import type { IslandScreenPin } from '../engine/IslandWorld';

export interface ArchipelagoUICallbacks {
  onSelectIsland: (id: IslandId) => void;
  onOverview: () => void;
  onTriggerToy: (id: IslandId) => void;
  onToggleTheme: () => ThemeId;
}

/** Procedural topographic contour + subtle halftone stamp rendered onto each Atropos card */
function drawTopographicStamp(canvas: HTMLCanvasElement, spec: IslandSpec, theme: ThemeId): void {
  const pal = getPalette(theme);
  const w = 560;
  const h = 248;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isFlagship = spec.id === 'shore-sweeper';
  ctx.fillStyle = pal.isDark ? '#121715' : '#151917';
  ctx.fillRect(0, 0, w, h);

  // Fine architectural dot-grid background
  ctx.fillStyle = 'rgba(236, 239, 237, 0.08)';
  for (let y = 18; y < h; y += 22) {
    for (let x = 18; x < w; x += 22) {
      ctx.fillRect(x, y, 1.2, 1.2);
    }
  }

  // Deterministic halftone elevation field
  const seedOffset = ISLANDS.findIndex((i) => i.id === spec.id) * 1.9 + 0.7;
  const cx = w * 0.74;
  const cy = h * 0.5;

  for (let y = 12; y < h; y += 11) {
    for (let x = 12; x < w; x += 11) {
      const dx = (x - cx) / 145;
      const dy = (y - cy) / 96;
      const d = Math.hypot(dx, dy);
      const warp = Math.sin(Math.atan2(dy, dx) * 3 + seedOffset) * 0.16;
      const elevation = Math.max(0, 1.12 - (d + warp));
      if (elevation > 0.12) {
        const dotR = Math.min(2.7, elevation * 2.2);
        ctx.fillStyle = elevation > 0.65 ? pal.accent : 'rgba(220, 228, 222, 0.2)';
        ctx.beginPath();
        ctx.arc(x, y, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Crisp topographic elevation contour rings
  for (let rIdx = 0; rIdx < 5; rIdx++) {
    const radX = 34 + rIdx * 25;
    const radY = 24 + rIdx * 17;
    ctx.beginPath();
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const lobe =
        1 +
        Math.sin(a * 3 + seedOffset) * 0.14 +
        Math.cos(a * 5 - seedOffset * 1.3) * 0.06;
      const px = cx + Math.cos(a) * radX * lobe;
      const py = cy + Math.sin(a) * radY * lobe;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const highlightRing = rIdx === 1 || (isFlagship && rIdx === 3);
    ctx.strokeStyle = highlightRing ? pal.accent : 'rgba(236, 239, 237, 0.2)';
    ctx.lineWidth = highlightRing ? 1.6 : 1.0;
    ctx.stroke();
  }

  // Subtle bespoke silhouette detail
  if (spec.id === 'shore-sweeper') {
    for (let k = 1; k <= 3; k++) {
      ctx.beginPath();
      ctx.arc(cx - 24, cy - 16, k * 32, -0.3, 1.2);
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = 0.72 - k * 0.18;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (spec.id === 'pocket-lab') {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx + 68, cy - 18, 22, 0, Math.PI * 2);
    ctx.stroke();
  } else if (spec.id === 'vdv-studio') {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx - 42, cy - 24, 84, 48);
  }
}

export class ArchipelagoUI {
  private root: HTMLElement;
  private callbacks: ArchipelagoUICallbacks;

  private currentTheme: ThemeId = 'concrete';
  private selectedId: IslandId | null = null;
  private atroposInstance: AtroposInstance | null = null;

  // Cached DOM nodes
  private pinLayer!: HTMLElement;
  private pinButtons = new Map<IslandId, HTMLButtonElement>();
  private dossierEl!: HTMLElement;
  private toastRail!: HTMLElement;
  private brandBtn!: HTMLButtonElement;
  private themeBtn!: HTMLButtonElement;
  private soundBtn!: HTMLButtonElement;

  constructor(root: HTMLElement, callbacks: ArchipelagoUICallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.renderShell();
    this.bindGlobalKeys();
  }

  private renderShell(): void {
    const pal = getPalette(this.currentTheme);

    this.root.innerHTML = `
      <header class="arch-header">
        <button class="brand-pill" id="brand-home-btn" title="Overview">
          <span class="led on"></span>
          <span class="brand-mark-text">VDV</span>
        </button>

        <div class="header-controls">
          <button class="tactile-btn compact" id="theme-toggle-btn" title="Switch Concrete / Carbon theme">
            <span class="accent-dot" style="background:${pal.accent};"></span>${pal.shortLabel}
          </button>
          <button class="tactile-btn compact" id="sound-toggle-btn" title="Toggle Sound Effects">
            <span class="led on"></span>SFX
          </button>
        </div>
      </header>

      <div class="pin-layer" id="pin-layer" aria-label="Island markers">
        ${ISLANDS.map(
          (isl) => `
            <button class="island-pin" data-pin-id="${isl.id}">
              <span class="pin-dot"></span>
              <span class="pin-name">${isl.shortName}</span>
            </button>
          `,
        ).join('')}
      </div>

      <div class="toast-rail" id="toast-rail" aria-live="polite"></div>

      <aside class="dossier-panel" id="dossier-panel" aria-label="Selected Island"></aside>
    `;

    this.pinLayer = this.root.querySelector('#pin-layer')!;
    this.dossierEl = this.root.querySelector('#dossier-panel')!;
    this.toastRail = this.root.querySelector('#toast-rail')!;
    this.brandBtn = this.root.querySelector('#brand-home-btn')!;
    this.themeBtn = this.root.querySelector('#theme-toggle-btn')!;
    this.soundBtn = this.root.querySelector('#sound-toggle-btn')!;

    // Brand button -> Overview
    this.brandBtn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(0.95);
      this.setSelectedIsland(null);
      this.callbacks.onOverview();
    });

    // Theme Light / Dark toggle
    this.themeBtn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(0.92);
      this.currentTheme = this.callbacks.onToggleTheme();
      const nextPal = getPalette(this.currentTheme);
      document.body.dataset.theme = this.currentTheme;
      this.themeBtn.innerHTML = `<span class="accent-dot" style="background:${nextPal.accent};"></span>${nextPal.shortLabel}`;
      if (this.selectedId) {
        this.renderDossier(getIslandById(this.selectedId));
      }
    });

    // Audio SFX toggle
    this.soundBtn.addEventListener('click', () => {
      const on = soundEngine.toggle();
      this.soundBtn.innerHTML = `<span class="led ${on ? 'on' : ''}"></span>${on ? 'SFX' : 'MUTE'}`;
    });

    // 3D projected minimal island pins
    this.pinLayer.querySelectorAll<HTMLButtonElement>('[data-pin-id]').forEach((btn) => {
      const id = btn.dataset.pinId as IslandId;
      this.pinButtons.set(id, btn);
      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') soundEngine.tick(1.04);
      });
      btn.addEventListener('click', () => {
        soundEngine.unlock();
        if (this.selectedId === id) {
          this.callbacks.onTriggerToy(id);
        } else {
          this.setSelectedIsland(id);
          this.callbacks.onSelectIsland(id);
        }
      });
    });
  }

  private bindGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.selectedId !== null) {
        soundEngine.thock(0.92);
        this.setSelectedIsland(null);
        this.callbacks.onOverview();
      }
    });
  }

  public updatePinPositions(pins: IslandScreenPin[]): void {
    for (const p of pins) {
      const btn = this.pinButtons.get(p.id);
      if (!btn) continue;
      const isSelected = this.selectedId === p.id;
      const hideOthers = this.selectedId !== null && !isSelected;
      if (!p.visible || hideOthers) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
      } else {
        btn.style.opacity = '1';
        btn.style.pointerEvents = 'auto';
        btn.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
        btn.classList.toggle('is-selected', isSelected);
      }
    }
  }

  public setSelectedIsland(id: IslandId | null): void {
    this.selectedId = id;
    this.brandBtn.classList.toggle('has-back', id !== null);

    if (id === null) {
      this.destroyAtropos();
      this.dossierEl.classList.remove('open');
      return;
    }

    const spec = getIslandById(id);
    this.renderDossier(spec);
    this.dossierEl.classList.add('open');
  }

  private destroyAtropos(): void {
    if (this.atroposInstance) {
      try {
        this.atroposInstance.destroy();
      } catch {
        // ignore cleanup race
      }
      this.atroposInstance = null;
    }
  }

  private renderDossier(spec: IslandSpec): void {
    this.destroyAtropos();
    const isStudio = !!spec.isStudioHome;

    this.dossierEl.innerHTML = `
      <div class="dossier-inner">
        <div class="atropos island-atropos" id="island-atropos">
          <div class="atropos-scale">
            <div class="atropos-rotate">
              <div class="atropos-inner stamp-card">
                <canvas class="stamp-canvas" id="stamp-canvas"></canvas>
                <div class="stamp-overlay">
                  <div class="stamp-status" data-atropos-offset="4">
                    <span class="led on"></span>${spec.status.toUpperCase()}
                  </div>
                  <h2 class="stamp-title" data-atropos-offset="7">${spec.name}</h2>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="dossier-meta">${spec.platform.toUpperCase()}</div>
        <p class="dossier-summary">${spec.summary}</p>

        <div class="dossier-actions">
          ${
            isStudio
              ? `
                <button class="tactile-btn primary flex-1" id="copy-email-btn">COPY EMAIL</button>
                <button class="tactile-btn" id="dossier-toy-btn">PING</button>
                <button class="tactile-btn icon-btn" id="dossier-close-btn" aria-label="Back to map" title="Back to map">×</button>
              `
              : `
                <button class="tactile-btn primary flex-1" id="dossier-toy-btn">${spec.actionLabel}</button>
                <button class="tactile-btn icon-btn" id="dossier-close-btn" aria-label="Back to map" title="Back to map">×</button>
              `
          }
        </div>
        ${isStudio ? `<div class="studio-email-line">${CONTACT_EMAIL}</div>` : ''}
      </div>
    `;

    // Draw crisp procedural topographic stamp
    const canvas = this.dossierEl.querySelector<HTMLCanvasElement>('#stamp-canvas');
    if (canvas) {
      drawTopographicStamp(canvas, spec, this.currentTheme);
    }

    // Mount Atropos 3D tactile tilt card
    const atroposEl = this.dossierEl.querySelector<HTMLElement>('#island-atropos');
    if (atroposEl) {
      this.atroposInstance = Atropos({
        el: atroposEl,
        activeOffset: 22,
        shadow: true,
        shadowScale: 0.98,
        highlight: true,
        rotateXMax: 11,
        rotateYMax: 11,
        duration: 240,
      });
    }

    this.dossierEl.querySelector('#dossier-close-btn')?.addEventListener('click', () => {
      soundEngine.thock(0.92);
      this.setSelectedIsland(null);
      this.callbacks.onOverview();
    });

    this.dossierEl.querySelector('#dossier-toy-btn')?.addEventListener('click', () => {
      soundEngine.unlock();
      this.callbacks.onTriggerToy(spec.id);
    });

    this.dossierEl.querySelector('#copy-email-btn')?.addEventListener('click', async () => {
      soundEngine.unlock();
      soundEngine.keyCascade(3);
      try {
        await navigator.clipboard.writeText(CONTACT_EMAIL);
        this.showToast(`Copied ${CONTACT_EMAIL}`, true);
      } catch {
        this.showToast(CONTACT_EMAIL, false);
      }
    });
  }

  public showToast(message: string, accent = false): void {
    const el = document.createElement('div');
    el.className = `vdv-toast ${accent ? 'accent' : ''}`;
    el.textContent = message;
    this.toastRail.appendChild(el);

    while (this.toastRail.children.length > 1) {
      this.toastRail.firstElementChild?.remove();
    }

    window.setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-6px)';
      el.style.transition = 'opacity 180ms ease, transform 180ms ease';
      window.setTimeout(() => el.remove(), 200);
    }, 2200);
  }
}
