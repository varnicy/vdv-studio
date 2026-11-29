import {
  PALETTE_ORDER,
  STUDIO_PALETTES,
  getPalette,
  type ThemeId,
} from '../data/palettes';
import {
  PROJECTS,
  STUDIO_PLATFORMS,
  STUDIO_PRINCIPLES,
  type ModeId,
  type ProjectItem,
} from '../data/studioData';
import { soundEngine } from '../audio/soundEngine';
import {
  SHADER_PRESET_LABELS,
  type ModeHudState,
  type ShaderPreset,
} from '../engine/SceneManager';

export type SheetSection = 'games' | 'about' | 'contact';

export interface StudioUICallbacks {
  onSelectMode: (mode: ModeId) => void;
  onModeAction: (action: string) => void;
  onToggleTheme: () => ThemeId;
  onSelectTheme: (theme: ThemeId) => ThemeId;
  onCycleShader: () => ShaderPreset;
  onSheetToggle: (open: boolean) => void;
}

const CONTACT_EMAIL = 'business@vdvgamestudio.com';

export class StudioUI {
  private root: HTMLElement;
  private callbacks: StudioUICallbacks;

  private activeMode: ModeId = 'desk';
  private sheetOpen = false;
  private selectedProjectId: string | null = null;
  private messageSubmitted = false;
  private currentTheme: ThemeId = 'fieldwork';
  private lastActionsKey = '';
  private lastOverlayKey = '';

  // Cached DOM nodes
  private modeButtons = new Map<ModeId, HTMLButtonElement>();
  private heroCorner!: HTMLElement;
  private dockTelemetry!: HTMLElement;
  private dockActions!: HTMLElement;
  private overlayEl!: HTMLElement;
  private toastRail!: HTMLElement;
  private soundBtn!: HTMLButtonElement;
  private themeBtn!: HTMLButtonElement;
  private shaderBtn!: HTMLButtonElement;
  private sheetBackdrop!: HTMLElement;
  private sheetEl!: HTMLElement;
  private sheetBody!: HTMLElement;

  constructor(root: HTMLElement, callbacks: StudioUICallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.renderShell();
    this.bindGlobalKeys();
  }

  private renderShell(): void {
    const pal = getPalette(this.currentTheme);

    this.root.innerHTML = `
      <header class="vdv-header">
        <div class="header-left">
          <button class="brand-mark" id="vdv-brand-btn" title="Return to VDV Workbench">
            <span class="brand-logo">VDV</span>
            <span class="brand-tag">GAME STUDIO</span>
          </button>
        </div>

        <nav class="mode-rail" aria-label="Interactive 3D Modes">
          <button class="mode-tab active" data-mode="desk">
            <span class="led on"></span>01 DESK
          </button>
          <button class="mode-tab" data-mode="slingshot">
            <span class="led"></span>02 SLINGSHOT
          </button>
          <button class="mode-tab" data-mode="stack">
            <span class="led"></span>03 STACK
          </button>
        </nav>

        <div class="header-right">
          <div class="nav-pill-group">
            <button class="nav-link-btn" data-sheet="games">GAMES</button>
            <button class="nav-link-btn" data-sheet="about">ABOUT</button>
            <button class="nav-link-btn accent-btn" data-sheet="contact">CONTACT</button>
          </div>
          <button class="tactile-btn icon-switch" id="theme-toggle-btn" title="Cycle Studio Color Palette">
            <span class="palette-dot" style="background:${pal.accent};"></span>${pal.shortLabel}
          </button>
          <button class="tactile-btn icon-switch" id="shader-toggle-btn" title="Cycle Render Style (CLEAN / DIORAMA / LO-FI / CEL)">
            FX: CLEAN
          </button>
          <button class="tactile-btn icon-switch" id="sound-toggle-btn" title="Toggle Sound Effects">
            <span class="led green"></span>SFX
          </button>
        </div>
      </header>

      <section class="hero-corner" id="hero-corner">
        <div class="hero-eyebrow"><span class="led on"></span>VDV GAME STUDIO // STEAM &amp; MOBILE</div>
        <h1 class="hero-headline">Small games built to feel good in your hands.</h1>
        <p class="hero-sub">
          An independent studio making original games for Steam and mobile. Toss the letters, click a cartridge, or try a prototype.
        </p>
        <div class="hero-cta-row">
          <button class="tactile-btn ink" id="open-site-cta">GAMES &amp; INFO ↗</button>
          <button class="tactile-btn" id="jump-stack-cta">PLAY STACK</button>
        </div>
      </section>

      <div class="toast-rail" id="toast-rail" aria-live="polite"></div>
      <div class="mode-overlay hidden" id="mode-overlay"></div>

      <footer class="vdv-dock">
        <div class="dock-telemetry" id="dock-telemetry"></div>
        <div class="dock-actions" id="dock-actions"></div>
      </footer>

      <div class="sheet-backdrop" id="sheet-backdrop"></div>
      <aside class="studio-sheet" id="studio-sheet" aria-label="VDV Game Studio">
        <div class="sheet-topbar">
          <div class="sheet-tabs">
            <button class="tactile-btn" data-jump="sec-games">01 GAMES</button>
            <button class="tactile-btn" data-jump="sec-about">02 ABOUT</button>
            <button class="tactile-btn" data-jump="sec-contact">03 CONTACT</button>
          </div>
          <button class="tactile-btn primary" id="sheet-close-btn">× BACK TO 3D</button>
        </div>
        <div class="sheet-body" id="sheet-body"></div>
      </aside>
    `;

    this.heroCorner = this.root.querySelector('#hero-corner')!;
    this.dockTelemetry = this.root.querySelector('#dock-telemetry')!;
    this.dockActions = this.root.querySelector('#dock-actions')!;
    this.overlayEl = this.root.querySelector('#mode-overlay')!;
    this.toastRail = this.root.querySelector('#toast-rail')!;
    this.soundBtn = this.root.querySelector('#sound-toggle-btn')!;
    this.themeBtn = this.root.querySelector('#theme-toggle-btn')!;
    this.shaderBtn = this.root.querySelector('#shader-toggle-btn')!;
    this.sheetBackdrop = this.root.querySelector('#sheet-backdrop')!;
    this.sheetEl = this.root.querySelector('#studio-sheet')!;
    this.sheetBody = this.root.querySelector('#sheet-body')!;

    this.root.querySelectorAll<HTMLButtonElement>('.mode-tab').forEach((btn) => {
      const mode = btn.dataset.mode as ModeId;
      this.modeButtons.set(mode, btn);
      btn.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.thock(1.12);
        this.setActiveMode(mode);
        this.callbacks.onSelectMode(mode);
      });
    });

    this.root.querySelector('#vdv-brand-btn')?.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(0.95);
      this.closeSheet();
      if (this.activeMode !== 'desk') {
        this.setActiveMode('desk');
        this.callbacks.onSelectMode('desk');
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.thock(1.05);
        this.openSheet(btn.dataset.sheet as SheetSection);
      });
    });

    this.root.querySelector('#open-site-cta')?.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(1.08);
      this.openSheet('games');
    });

    this.root.querySelector('#jump-stack-cta')?.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(1.15);
      this.setActiveMode('stack');
      this.callbacks.onSelectMode('stack');
    });

    this.shaderBtn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(1.14);
      const next = this.callbacks.onCycleShader();
      this.shaderBtn.textContent = `FX: ${SHADER_PRESET_LABELS[next]}`;
      this.showToast(`STYLE: ${SHADER_PRESET_LABELS[next]}`, 'default');
    });

    this.themeBtn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(0.92);
      this.applyThemeUI(this.callbacks.onToggleTheme(), true);
    });

    this.soundBtn.addEventListener('click', () => {
      const on = soundEngine.toggle();
      this.soundBtn.innerHTML = `<span class="led ${on ? 'green' : ''}"></span>${on ? 'SFX' : 'MUTE'}`;
    });

    this.sheetBackdrop.addEventListener('click', () => this.closeSheet());
    this.root.querySelector('#sheet-close-btn')?.addEventListener('click', () => {
      soundEngine.thock(0.92);
      this.closeSheet();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.thock(1.05);
        const target = this.sheetBody.querySelector(`#${btn.dataset.jump}`);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    this.renderSheetContent();
  }

  private applyThemeUI(theme: ThemeId, announce = false): void {
    this.currentTheme = theme;
    const pal = getPalette(theme);
    document.body.dataset.theme = theme;
    this.themeBtn.innerHTML = `<span class="palette-dot" style="background:${pal.accent};"></span>${pal.shortLabel}`;
    this.renderSheetContent();
    if (announce) {
      this.showToast(`PALETTE: ${pal.name.toUpperCase()} — ${pal.vibe}`, 'default');
    }
  }

  private bindGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.sheetOpen) {
        soundEngine.thock(0.9);
        this.closeSheet();
      }
    });
  }

  public setActiveMode(mode: ModeId): void {
    this.activeMode = mode;
    this.modeButtons.forEach((btn, id) => {
      const active = id === mode;
      btn.classList.toggle('active', active);
      const led = btn.querySelector('.led');
      led?.classList.toggle('on', active);
    });
    this.heroCorner.classList.toggle('hidden', mode !== 'desk' || this.sheetOpen);
  }

  public updateHud(hud: ModeHudState): void {
    const metricsHtml = (hud.metrics ?? [])
      .map(
        (m) => `
          <div class="metric-chip">
            <span class="metric-label">${m.label}</span>
            <span class="metric-val ${m.accent ? 'accent' : ''}">${m.value}</span>
          </div>
        `,
      )
      .join('');

    let meterHtml = '';
    if (hud.meter) {
      const litCount = Math.round(Math.min(1, Math.max(0, hud.meter.value)) * 12);
      const tone = hud.meter.tone ?? 'normal';
      const target = hud.meter.targetRange;
      const segs = Array.from({ length: 12 }, (_, idx) => {
        const pos = (idx + 0.5) / 12;
        const inTarget = target ? pos >= target[0] && pos <= target[1] : false;
        const isLit = idx < litCount;
        const segClass = [
          isLit ? `lit ${tone}` : '',
          isLit && idx >= 9 ? 'peak' : '',
          inTarget ? 'in-target' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return `<span class="vu-seg ${segClass}"></span>`;
      }).join('');
      meterHtml = `
        <div class="vu-row">
          <span class="metric-label">${hud.meter.label}</span>
          <div class="vu-bar">${segs}</div>
          <span class="vu-readout ${tone}">${hud.meter.readout}</span>
        </div>
      `;
    }

    this.dockTelemetry.innerHTML = `
      <div class="telemetry-top">
        <span class="mode-badge">${hud.badge}</span>
        ${metricsHtml}
      </div>
      ${meterHtml}
      <div class="dock-hint">${hud.hint}</div>
    `;

    const actionsKey = JSON.stringify(hud.actions ?? []);
    if (actionsKey !== this.lastActionsKey) {
      this.lastActionsKey = actionsKey;
      this.dockActions.innerHTML = (hud.actions ?? [])
        .map(
          (a) => `
            <button class="tactile-btn ${a.primary ? 'primary' : ''}" data-mode-action="${a.id}">
              ${a.label}
            </button>
          `,
        )
        .join('');

      this.dockActions.querySelectorAll<HTMLButtonElement>('[data-mode-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          soundEngine.unlock();
          soundEngine.thock(1.08);
          this.callbacks.onModeAction(btn.dataset.modeAction!);
        });
      });
    }

    const overlayKey = JSON.stringify(hud.overlay ?? null);
    if (overlayKey !== this.lastOverlayKey) {
      this.lastOverlayKey = overlayKey;
      if (hud.overlay) {
        this.overlayEl.classList.remove('hidden');
        this.overlayEl.innerHTML = `
          <div class="scorecard">
            <div class="scorecard-top">
              <div>
                <div class="scorecard-meta">${hud.overlay.subtitle}</div>
                <h2 class="scorecard-title">${hud.overlay.title}</h2>
              </div>
              ${hud.overlay.grade ? `<div class="scorecard-grade">${hud.overlay.grade}</div>` : ''}
            </div>
            <p class="scorecard-body">${hud.overlay.body}</p>
            <div class="scorecard-actions">
              <button class="tactile-btn primary" id="overlay-cta">${hud.overlay.ctaLabel}</button>
              <button class="tactile-btn" id="overlay-desk">BACK TO DESK</button>
            </div>
          </div>
        `;
        this.overlayEl.querySelector('#overlay-cta')?.addEventListener('click', () => {
          soundEngine.thock(1.12);
          this.callbacks.onModeAction(hud.overlay!.ctaAction);
        });
        this.overlayEl.querySelector('#overlay-desk')?.addEventListener('click', () => {
          soundEngine.thock(1.0);
          this.setActiveMode('desk');
          this.callbacks.onSelectMode('desk');
        });
      } else {
        this.overlayEl.classList.add('hidden');
        this.overlayEl.innerHTML = '';
      }
    }
  }

  public showToast(message: string, tone: 'default' | 'accent' | 'smug' = 'default'): void {
    const el = document.createElement('div');
    el.className = `vdv-toast ${tone}`;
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
    }, 2600);
  }

  public openProject(projectId: string): void {
    this.selectedProjectId = projectId;
    this.renderSheetContent();
    this.openSheet('games');
  }

  public openSheet(section: SheetSection): void {
    this.sheetOpen = true;
    this.sheetBackdrop.classList.add('open');
    this.sheetEl.classList.add('open');
    this.heroCorner.classList.add('hidden');
    this.callbacks.onSheetToggle(true);

    const targetId = section === 'games' ? 'sec-games' : section === 'about' ? 'sec-about' : 'sec-contact';
    window.setTimeout(() => {
      const target = this.sheetBody.querySelector(`#${targetId}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  public closeSheet(): void {
    if (!this.sheetOpen) return;
    this.sheetOpen = false;
    this.sheetBackdrop.classList.remove('open');
    this.sheetEl.classList.remove('open');
    this.heroCorner.classList.toggle('hidden', this.activeMode !== 'desk');
    this.callbacks.onSheetToggle(false);
  }

  private renderProjectDetail(proj: ProjectItem): string {
    const pal = getPalette(this.currentTheme);
    const swatchColor = pal.swatches[proj.swatchIndex];
    const swatchInk = pal.swatchInks[proj.swatchIndex];

    return `
      <div class="project-detail">
        <div class="detail-banner" style="background:${swatchColor};color:${swatchInk};">
          <span>CARTRIDGE ${proj.code} // ${proj.platform.toUpperCase()}</span>
          <span>${proj.status.toUpperCase()}</span>
        </div>
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:8px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0 0 4px;font-size:26px;letter-spacing:-0.03em;">${proj.title}</h3>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">${proj.category}</div>
          </div>
          <div style="display:flex;gap:8px;">
            ${
              proj.playableMode
                ? `<button class="tactile-btn primary" data-launch-mode="${proj.playableMode}">PLAY NOW →</button>`
                : ''
            }
            <button class="tactile-btn" id="close-detail-btn">ALL GAMES</button>
          </div>
        </div>
        <p style="font-size:15px;font-weight:500;line-height:1.45;margin:12px 0 8px;">${proj.tagline}</p>
        <p style="font-size:14px;line-height:1.6;color:var(--ink-muted);margin:0;">${proj.summary}</p>
        <div class="detail-metrics">
          ${proj.details
            .map(
              (m) => `
                <div class="detail-metric-box">
                  <div class="dm-val">${m.value}</div>
                  <div class="dm-lbl">${m.label}</div>
                </div>
              `,
            )
            .join('')}
        </div>
        <div class="tag-row">
          ${proj.tags.map((d) => `<span class="tag-pill">${d}</span>`).join('')}
        </div>
        <div class="vdv-footnote">
          <strong>NOTE:</strong> ${proj.note}
        </div>
      </div>
    `;
  }

  private renderSheetContent(): void {
    const pal = getPalette(this.currentTheme);
    const activeProject = this.selectedProjectId
      ? PROJECTS.find((p) => p.id === this.selectedProjectId) ?? null
      : null;

    this.sheetBody.innerHTML = `
      <section class="sheet-section" id="sec-games">
        <div class="section-kicker">01 / GAMES &amp; PROTOTYPES</div>
        <h2 class="section-heading">Original games for Steam &amp; mobile.</h2>
        <p class="section-lead">
          Everything we build at VDV is an in-house project—from full-length PC releases in development to small playable prototypes on this desk.
        </p>

        ${activeProject ? this.renderProjectDetail(activeProject) : ''}

        <div class="work-grid">
          ${PROJECTS.map((p) => {
            const swatch = pal.swatches[p.swatchIndex];
            return `
              <button class="project-card" data-project-id="${p.id}">
                <div class="project-swatch" style="background:${swatch};"></div>
                <div class="project-card-top">
                  <span>${p.code} // ${p.platform}</span>
                  <span>${p.status} ↗</span>
                </div>
                <h3>${p.title}</h3>
                <p>${p.tagline}</p>
                <div class="tag-row">
                  ${p.tags.slice(0, 3).map((d) => `<span class="tag-pill">${d}</span>`).join('')}
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </section>

      <section class="sheet-section" id="sec-about">
        <div class="section-kicker">02 / ABOUT VDV</div>
        <h2 class="section-heading">Independent games, built from scratch.</h2>
        <p class="section-lead">
          VDV Game Studio is a small independent studio focused on making original games for Steam and mobile. We care about responsive controls, clear visual identity, and shipping things that feel great to play.
        </p>

        <div class="manifesto-grid">
          ${STUDIO_PRINCIPLES.map(
            (m) => `
              <div class="manifesto-card">
                <div class="manifesto-num">${m.num}</div>
                <h4>${m.title}</h4>
                <p>${m.body}</p>
              </div>
            `,
          ).join('')}
        </div>

        <div class="cap-grid">
          ${STUDIO_PLATFORMS.map(
            (c) => `
              <div class="cap-col">
                <h4>${c.title}</h4>
                <ul>${c.items.map((it) => `<li>${it}</li>`).join('')}</ul>
              </div>
            `,
          ).join('')}
        </div>

        <div class="palette-picker-block">
          <div class="field-label">STUDIO PALETTE PREVIEW</div>
          <div class="palette-picker-grid">
            ${PALETTE_ORDER.map((id) => {
              const p = STUDIO_PALETTES[id];
              const active = id === this.currentTheme;
              return `
                <button type="button" class="palette-option ${active ? 'active' : ''}" data-pick-theme="${id}">
                  <span class="palette-swatches">
                    <span style="background:${p.bg};"></span>
                    <span style="background:${p.ink};"></span>
                    <span style="background:${p.accent};"></span>
                    <span style="background:${p.swatches[1]};"></span>
                  </span>
                  <span class="palette-meta">
                    <strong>${p.name}</strong>
                    <span>${p.isDark ? 'Dark' : 'Light'}</span>
                  </span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </section>

      <section class="sheet-section" id="sec-contact">
        <div class="section-kicker">03 / CONTACT</div>
        <h2 class="section-heading">Say hello.</h2>
        <p class="section-lead">
          Interested in future Steam playtests, press coverage, or just want to reach out? Send a note below or email directly.
        </p>

        <div class="brief-box">
          ${
            this.messageSubmitted
              ? `
                <div class="brief-receipt">
                  <div class="section-kicker" style="color:var(--mint);">MESSAGE NOTED</div>
                  <h3 style="margin:0 0 8px;font-size:21px;">Thanks for reaching out.</h3>
                  <p style="margin:0 0 16px;font-size:14px;color:var(--ink-muted);line-height:1.55;">
                    For a direct reply right away, you can also email us at <strong>${CONTACT_EMAIL}</strong>.
                  </p>
                  <button class="tactile-btn" id="reset-brief-btn">SEND ANOTHER NOTE</button>
                </div>
              `
              : `
                <form id="vdv-brief-form">
                  <div class="field-group form-row-2">
                    <div>
                      <label class="field-label" for="brief-name">YOUR NAME</label>
                      <input class="tactile-input" id="brief-name" required placeholder="Your name" />
                    </div>
                    <div>
                      <label class="field-label" for="brief-email">EMAIL</label>
                      <input class="tactile-input" id="brief-email" type="email" required placeholder="you@example.com" />
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label" for="brief-notes">MESSAGE</label>
                    <textarea class="tactile-textarea" id="brief-notes" required placeholder="Playtest interest, press inquiry, or just saying hi..."></textarea>
                  </div>

                  <div class="contact-footer">
                    <button type="button" class="tactile-btn" id="copy-email-btn">COPY ${CONTACT_EMAIL.toUpperCase()}</button>
                    <button type="submit" class="tactile-btn primary">SEND NOTE →</button>
                  </div>
                </form>
              `
          }
        </div>
      </section>
    `;

    this.bindSheetListeners();
  }

  private bindSheetListeners(): void {
    this.sheetBody.querySelectorAll<HTMLButtonElement>('[data-project-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.thock(1.1);
        this.selectedProjectId = btn.dataset.projectId!;
        this.renderSheetContent();
        this.sheetBody.querySelector('#sec-games')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    this.sheetBody.querySelectorAll<HTMLButtonElement>('[data-launch-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.thock(1.14);
        const mode = btn.dataset.launchMode as ModeId;
        this.closeSheet();
        this.setActiveMode(mode);
        this.callbacks.onSelectMode(mode);
      });
    });

    this.sheetBody.querySelector('#close-detail-btn')?.addEventListener('click', () => {
      soundEngine.thock(0.95);
      this.selectedProjectId = null;
      this.renderSheetContent();
    });

    this.sheetBody.querySelectorAll<HTMLButtonElement>('[data-pick-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.unlock();
        soundEngine.thock(1.0);
        const id = btn.dataset.pickTheme as ThemeId;
        this.applyThemeUI(this.callbacks.onSelectTheme(id), true);
      });
    });

    this.sheetBody.querySelector('#copy-email-btn')?.addEventListener('click', async () => {
      soundEngine.thock(1.15);
      try {
        await navigator.clipboard.writeText(CONTACT_EMAIL);
        this.showToast(`Copied ${CONTACT_EMAIL} to clipboard.`, 'accent');
      } catch {
        this.showToast(`Email: ${CONTACT_EMAIL}`, 'default');
      }
    });

    this.sheetBody.querySelector('#vdv-brief-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      soundEngine.stageClear();
      this.messageSubmitted = true;
      this.renderSheetContent();
      this.showToast('Message received.', 'accent');
    });

    this.sheetBody.querySelector('#reset-brief-btn')?.addEventListener('click', () => {
      soundEngine.thock(1.0);
      this.messageSubmitted = false;
      this.renderSheetContent();
    });
  }
}
