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

/** Procedural topographic contour + ordered Bayer halftone artwork rendered onto each Atropos card */
function drawTopographicStamp(canvas: HTMLCanvasElement, spec: IslandSpec, theme: ThemeId): void {
  const pal = getPalette(theme);
  const w = 560;
  const h = 250;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isFlagship = spec.id === 'shore-sweeper';
  const baseBg = pal.isDark ? '#141A17' : '#151917';
  ctx.fillStyle = baseBg;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(236, 239, 237, 0.07)';
  ctx.lineWidth = 1;
  for (let x = 28; x < w; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 28; y < h; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }

  // Deterministic ordered-halftone dot field in signal green / grey
  const seedOffset = ISLANDS.findIndex((i) => i.id === spec.id) * 1.9 + 0.7;
  const cx = w * 0.72;
  const cy = h * 0.54;

  for (let y = 10; y < h; y += 10) {
    for (let x = 10; x < w; x += 10) {
      const dx = (x - cx) / 145;
      const dy = (y - cy) / 96;
      const d = Math.hypot(dx, dy);
      const warp = Math.sin(Math.atan2(dy, dx) * 3 + seedOffset) * 0.16;
      const elevation = Math.max(0, 1.15 - (d + warp));
      if (elevation > 0.08) {
        const dotR = Math.min(3.1, elevation * 2.5);
        ctx.fillStyle = elevation > 0.62 ? pal.accent : 'rgba(220, 228, 222, 0.24)';
        ctx.beginPath();
        ctx.arc(x, y, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Crisp topographic elevation contour rings
  const ringCount = 6;
  for (let rIdx = 0; rIdx < ringCount; rIdx++) {
    const radX = 34 + rIdx * 24;
    const radY = 24 + rIdx * 16;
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
    ctx.strokeStyle = highlightRing ? pal.accent : 'rgba(236, 239, 237, 0.22)';
    ctx.lineWidth = highlightRing ? 1.75 : 1.0;
    ctx.stroke();
  }

  // Bespoke silhouette accents per island
  if (spec.id === 'shore-sweeper') {
    // Sweeping coastal sonar arcs radiating from lighthouse headland
    for (let k = 1; k <= 3; k++) {
      ctx.beginPath();
      ctx.arc(cx - 26, cy - 18, k * 34, -0.35, 1.25);
      ctx.strokeStyle = pal.accent;
      ctx.globalAlpha = 0.75 - k * 0.18;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Pinged target blips along cove
    for (const [bx, by] of [
      [cx + 18, cy + 20],
      [cx + 54, cy - 6],
      [cx - 4, cy - 32],
    ]) {
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (spec.id === 'pocket-lab') {
    // Companion twin atoll rings + bridge connector
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx + 72, cy - 22, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 28, cy - 8);
    ctx.lineTo(cx + 47, cy - 15);
    ctx.stroke();
  } else if (spec.id === 'vdv-studio') {
    // Architectural concrete harbor slip rectangle
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - 46, cy - 28, 92, 56);
  }

  // Subtle radar crosshair at peak
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(cx - 10, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.moveTo(cx, cy - 10);
  ctx.lineTo(cx, cy + 10);
  ctx.stroke();
}

export class ArchipelagoUI {
  private root: HTMLElement;
  private callbacks: ArchipelagoUICallbacks;

  private currentTheme: ThemeId = 'concrete';
  private selectedId: IslandId | null = null;
  private messageSent = false;
  private atroposInstance: AtroposInstance | null = null;

  // Cached DOM nodes
  private pinLayer!: HTMLElement;
  private pinButtons = new Map<IslandId, HTMLButtonElement>();
  private navButtons = new Map<IslandId | 'overview', HTMLButtonElement>();
  private introCorner!: HTMLElement;
  private dossierEl!: HTMLElement;
  private toastRail!: HTMLElement;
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
        <button class="brand-pill" id="brand-home-btn" title="Return to full archipelago map">
          <span class="brand-mark-text">VDV</span>
          <span class="brand-divider"></span>
          <span class="brand-sub">GAME STUDIO</span>
        </button>

        <div class="header-controls">
          <button class="tactile-btn compact" id="theme-toggle-btn" title="Switch Concrete Light / Carbon Dark">
            <span class="accent-dot" style="background:${pal.accent};"></span>${pal.shortLabel}
          </button>
          <button class="tactile-btn compact" id="sound-toggle-btn" title="Toggle Sound Effects">
            <span class="led on"></span>SFX
          </button>
        </div>
      </header>

      <section class="arch-intro" id="arch-intro">
        <div class="intro-kicker"><span class="led on"></span>STEAM &amp; MOBILE · ARCHIPELAGO</div>
        <h1 class="intro-title">Original games, one island at a time.</h1>
        <p class="intro-copy">Drag to explore the map, tap the water, or select an island to inspect each project.</p>
      </section>

      <div class="pin-layer" id="pin-layer" aria-label="Island markers">
        ${ISLANDS.map(
          (isl) => `
            <button class="island-pin" data-pin-id="${isl.id}">
              <span class="pin-dot"></span>
              <span class="pin-code">${isl.code}</span>
              <span class="pin-name">${isl.shortName}</span>
            </button>
          `,
        ).join('')}
      </div>

      <div class="toast-rail" id="toast-rail" aria-live="polite"></div>

      <aside class="dossier-panel" id="dossier-panel" aria-label="Selected Island Details"></aside>

      <nav class="compass-dock" aria-label="Archipelago Navigation">
        <button class="compass-btn active" data-nav="overview">
          <span class="led on"></span>MAP
        </button>
        ${ISLANDS.map(
          (isl) => `
            <button class="compass-btn" data-nav="${isl.id}">
              <span class="led"></span>${isl.code} ${isl.shortName}
            </button>
          `,
        ).join('')}
      </nav>
    `;

    this.pinLayer = this.root.querySelector('#pin-layer')!;
    this.introCorner = this.root.querySelector('#arch-intro')!;
    this.dossierEl = this.root.querySelector('#dossier-panel')!;
    this.toastRail = this.root.querySelector('#toast-rail')!;
    this.themeBtn = this.root.querySelector('#theme-toggle-btn')!;
    this.soundBtn = this.root.querySelector('#sound-toggle-btn')!;

    // Brand button -> Overview
    this.root.querySelector('#brand-home-btn')?.addEventListener('click', () => {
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

    // 3D projected island pins
    this.pinLayer.querySelectorAll<HTMLButtonElement>('[data-pin-id]').forEach((btn) => {
      const id = btn.dataset.pinId as IslandId;
      this.pinButtons.set(id, btn);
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

    // Bottom compass navigation pills
    this.root.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((btn) => {
      const nav = btn.dataset.nav as IslandId | 'overview';
      this.navButtons.set(nav, btn);
      btn.addEventListener('click', () => {
        soundEngine.unlock();
        if (nav === 'overview') {
          soundEngine.thock(0.94);
          this.setSelectedIsland(null);
          this.callbacks.onOverview();
        } else {
          if (this.selectedId === nav) {
            this.callbacks.onTriggerToy(nav);
          } else {
            this.setSelectedIsland(nav);
            this.callbacks.onSelectIsland(nav);
          }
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
    this.introCorner.classList.toggle('is-hidden', id !== null);

    // Update bottom compass rail active state
    this.navButtons.forEach((btn, key) => {
      const active = (id === null && key === 'overview') || key === id;
      btn.classList.toggle('active', active);
      const led = btn.querySelector('.led');
      led?.classList.toggle('on', active);
    });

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
        <div class="dossier-topbar">
          <span class="dossier-coords">ISLAND ${spec.code} · ${spec.coords}</span>
          <button class="tactile-btn compact" id="dossier-close-btn">← MAP</button>
        </div>

        <div class="atropos island-atropos" id="island-atropos">
          <div class="atropos-scale">
            <div class="atropos-rotate">
              <div class="atropos-inner stamp-card">
                <canvas class="stamp-canvas" id="stamp-canvas"></canvas>
                <div class="stamp-overlay">
                  <div class="stamp-top" data-atropos-offset="4">
                    <span class="stamp-chip">${spec.category.toUpperCase()}</span>
                    <span class="stamp-status"><span class="led on"></span>${spec.status.toUpperCase()}</span>
                  </div>
                  <div class="stamp-bottom" data-atropos-offset="7">
                    <div class="stamp-code">${spec.code} // ${spec.platform.toUpperCase()}</div>
                    <h2 class="stamp-title">${spec.name}</h2>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <p class="dossier-tagline">${spec.tagline}</p>
        <p class="dossier-summary">${spec.summary}</p>

        <div class="spec-grid">
          ${spec.details
            .map(
              (d) => `
                <div class="spec-box">
                  <div class="spec-lbl">${d.label}</div>
                  <div class="spec-val">${d.value}</div>
                </div>
              `,
            )
            .join('')}
        </div>

        <div class="tag-row">
          ${spec.tags.map((t) => `<span class="tag-pill">${t}</span>`).join('')}
        </div>

        <div class="dossier-action-row">
          <button class="tactile-btn primary full-btn" id="dossier-toy-btn">${spec.actionLabel}</button>
        </div>
        <div class="dossier-hint">${spec.actionHint}</div>

        ${
          isStudio
            ? `
              <div class="studio-contact-box">
                <div class="spec-lbl" style="margin-bottom:8px;">DIRECT CONTACT</div>
                ${
                  this.messageSent
                    ? `
                      <div class="sent-box">
                        <strong>Note noted.</strong> For a direct reply, email <code>${CONTACT_EMAIL}</code>.
                        <button type="button" class="tactile-btn compact" id="reset-msg-btn" style="margin-top:8px;">NEW NOTE</button>
                      </div>
                    `
                    : `
                      <form id="studio-note-form" class="mini-contact-form">
                        <input class="tactile-input" type="email" required placeholder="Your email" />
                        <textarea class="tactile-textarea" required placeholder="Playtest interest, press, or say hi..."></textarea>
                        <div class="contact-btn-row">
                          <button type="button" class="tactile-btn compact" id="copy-email-btn">COPY EMAIL</button>
                          <button type="submit" class="tactile-btn compact primary">SEND →</button>
                        </div>
                      </form>
                    `
                }
              </div>
            `
            : ''
        }
      </div>
    `;

    // Render crisp procedural topographic halftone stamp
    const canvas = this.dossierEl.querySelector<HTMLCanvasElement>('#stamp-canvas');
    if (canvas) {
      drawTopographicStamp(canvas, spec, this.currentTheme);
    }

    // Mount Atropos 3D tactile parallax tilt card!
    const atroposEl = this.dossierEl.querySelector<HTMLElement>('#island-atropos');
    if (atroposEl) {
      this.atroposInstance = Atropos({
        el: atroposEl,
        activeOffset: 24,
        shadow: true,
        shadowScale: 0.98,
        highlight: true,
        rotateXMax: 12,
        rotateYMax: 12,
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
      soundEngine.thock(1.1);
      try {
        await navigator.clipboard.writeText(CONTACT_EMAIL);
        this.showToast(`Copied ${CONTACT_EMAIL}`, true);
      } catch {
        this.showToast(CONTACT_EMAIL, false);
      }
    });

    this.dossierEl.querySelector('#studio-note-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      soundEngine.stageClear();
      this.messageSent = true;
      this.renderDossier(spec);
      this.showToast('Message received.', true);
    });

    this.dossierEl.querySelector('#reset-msg-btn')?.addEventListener('click', () => {
      soundEngine.thock(1.0);
      this.messageSent = false;
      this.renderDossier(spec);
    });
  }

  public showToast(message: string, accent = false): void {
    const el = document.createElement('div');
    el.className = `vdv-toast ${accent ? 'accent' : ''}`;
    el.textContent = message;
    this.toastRail.appendChild(el);

    while (this.toastRail.children.length > 2) {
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
