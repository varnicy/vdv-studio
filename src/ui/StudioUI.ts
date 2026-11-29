import {
  CAPABILITIES,
  MANIFESTO_PRINCIPLES,
  PROJECTS,
  type ModeId,
  type ProjectItem,
  type ThemeId,
} from '../data/studioData';
import { soundEngine } from '../audio/soundEngine';
import {
  SHADER_PRESET_LABELS,
  type ModeHudState,
  type ShaderPreset,
} from '../engine/SceneManager';

export type SheetSection = 'work' | 'studio' | 'contact';

export interface StudioUICallbacks {
  onSelectMode: (mode: ModeId) => void;
  onModeAction: (action: string) => void;
  onToggleTheme: () => ThemeId;
  onCycleShader: () => ShaderPreset;
  onSheetToggle: (open: boolean) => void;
}

const SCOPE_OPTIONS = ['Brand System', 'WebGL / 3D Site', 'Product UI', 'Creative Direction', 'Launch Microsite'];
const BUDGET_OPTIONS = ['$25K–$50K', '$50K–$100K', '$100K+', 'Surprise Us'];

export class StudioUI {
  private root: HTMLElement;
  private callbacks: StudioUICallbacks;

  private activeMode: ModeId = 'desk';
  private sheetOpen = false;
  private selectedProjectId: string | null = null;
  private selectedScopes = new Set<string>(['WebGL / 3D Site']);
  private selectedBudget = '$50K–$100K';
  private briefSubmitted = false;
  private currentTheme: ThemeId = 'bone';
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
    this.root.innerHTML = `
      <header class="vdv-header">
        <div class="header-left">
          <button class="brand-mark" id="vdv-brand-btn" title="Return to VDV Tactile Desk">
            <span class="brand-logo">VDV<sup>®</sup></span>
            <span class="brand-tag">UNREASONABLY GOOD TASTE</span>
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
          <button class="mode-tab" data-mode="detect">
            <span class="led"></span>04 DETECT
          </button>
          <button class="mode-tab" data-mode="jianzhan">
            <span class="led"></span>05 JIANZHAN
          </button>
        </nav>

        <div class="header-right">
          <div class="nav-pill-group">
            <button class="nav-link-btn" data-sheet="work">WORK</button>
            <button class="nav-link-btn" data-sheet="studio">STUDIO</button>
            <button class="nav-link-btn accent-btn" data-sheet="contact">HIRE US</button>
          </div>
          <button class="tactile-btn icon-switch" id="shader-toggle-btn" title="Cycle Style (DIORAMA / LO-FI / CEL / CLEAN)">
            FX: DIORAMA
          </button>
          <button class="tactile-btn icon-switch" id="theme-toggle-btn" title="Switch Studio Material Finish">
            BONE
          </button>
          <button class="tactile-btn icon-switch" id="sound-toggle-btn" title="Toggle Tactile Sound">
            <span class="led green"></span>SFX
          </button>
        </div>
      </header>

      <section class="hero-corner" id="hero-corner">
        <div class="hero-eyebrow"><span class="led on"></span>VDV STUDIO // INTERACTIVE EDITION</div>
        <h1 class="hero-headline">Digital craft you actually want to touch.</h1>
        <p class="hero-sub">
          An opinionated design &amp; WebGL studio. Fling the monogram, click a cartridge, or test all three tactile prototypes.
        </p>
        <div class="hero-cta-row">
          <button class="tactile-btn ink" id="open-site-cta">STUDIO SITE ↗</button>
          <button class="tactile-btn" id="jump-stack-cta">TEST YOUR TASTE</button>
        </div>
      </section>

      <div class="toast-rail" id="toast-rail" aria-live="polite"></div>
      <div class="mode-overlay hidden" id="mode-overlay"></div>

      <footer class="vdv-dock">
        <div class="dock-telemetry" id="dock-telemetry"></div>
        <div class="dock-actions" id="dock-actions"></div>
      </footer>

      <div class="sheet-backdrop" id="sheet-backdrop"></div>
      <aside class="studio-sheet" id="studio-sheet" aria-label="VDV Studio Website">
        <div class="sheet-topbar">
          <div class="sheet-tabs">
            <button class="tactile-btn" data-jump="sec-work">01 WORK</button>
            <button class="tactile-btn" data-jump="sec-studio">02 STUDIO</button>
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
      this.openSheet('work');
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
      this.showToast(`SHADER: ${SHADER_PRESET_LABELS[next]}`, 'default');
    });

    this.themeBtn.addEventListener('click', () => {
      soundEngine.unlock();
      soundEngine.thock(0.9);
      this.currentTheme = this.callbacks.onToggleTheme();
      document.body.dataset.theme = this.currentTheme;
      this.themeBtn.textContent = this.currentTheme === 'bone' ? 'BONE' : 'DARK';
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

    // Mode game-over / stage-fail overlay (only re-render when changed so clicks never drop)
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
              <button class="tactile-btn" id="overlay-hire">HIRE BETTER TASTE ↗</button>
            </div>
          </div>
        `;
        this.overlayEl.querySelector('#overlay-cta')?.addEventListener('click', () => {
          soundEngine.thock(1.12);
          this.callbacks.onModeAction(hud.overlay!.ctaAction);
        });
        this.overlayEl.querySelector('#overlay-hire')?.addEventListener('click', () => {
          soundEngine.thock(1.05);
          this.openSheet('contact');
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
    this.openSheet('work');
  }

  public openSheet(section: SheetSection): void {
    this.sheetOpen = true;
    this.sheetBackdrop.classList.add('open');
    this.sheetEl.classList.add('open');
    this.heroCorner.classList.add('hidden');
    this.callbacks.onSheetToggle(true);

    const targetId = section === 'work' ? 'sec-work' : section === 'studio' ? 'sec-studio' : 'sec-contact';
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
    return `
      <div class="project-detail">
        <div class="detail-banner" style="background:${proj.color};color:${proj.inkColor};">
          <span>CARTRIDGE ${proj.code} // ${proj.client.toUpperCase()}</span>
          <span>${proj.year}</span>
        </div>
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:8px;">
          <div>
            <h3 style="margin:0 0 4px;font-size:28px;letter-spacing:-0.03em;">${proj.title}</h3>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--ink-muted);">${proj.category}</div>
          </div>
          <button class="tactile-btn" id="close-detail-btn">ALL WORK</button>
        </div>
        <p style="font-size:15.5px;font-weight:500;line-height:1.45;margin:12px 0 8px;">${proj.tagline}</p>
        <p style="font-size:14px;line-height:1.6;color:var(--ink-muted);margin:0;">${proj.summary}</p>
        <div class="detail-metrics">
          ${proj.metrics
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
          ${proj.disciplines.map((d) => `<span class="tag-pill">${d}</span>`).join('')}
        </div>
        <div class="vdv-footnote">
          <strong>VDV FOOTNOTE:</strong> ${proj.vdvNote}
        </div>
      </div>
    `;
  }

  private renderSheetContent(): void {
    const activeProject = this.selectedProjectId
      ? PROJECTS.find((p) => p.id === this.selectedProjectId) ?? null
      : null;

    this.sheetBody.innerHTML = `
      <section class="sheet-section" id="sec-work">
        <div class="section-kicker">01 / SELECTED WORK</div>
        <h2 class="section-heading">Built to be poked, bent, and remembered.</h2>
        <p class="section-lead">
          Four recent shipments from the VDV workbench. Every cartridge on the 3D desk corresponds to a real-world obsession with physical feel.
        </p>

        ${activeProject ? this.renderProjectDetail(activeProject) : ''}

        <div class="work-grid">
          ${PROJECTS.map(
            (p) => `
              <button class="project-card" data-project-id="${p.id}">
                <div class="project-swatch" style="background:${p.color};"></div>
                <div class="project-card-top">
                  <span>${p.code} // ${p.client}</span>
                  <span>${p.year} ↗</span>
                </div>
                <h3>${p.title}</h3>
                <p>${p.tagline}</p>
                <div class="tag-row">
                  ${p.disciplines.slice(0, 3).map((d) => `<span class="tag-pill">${d}</span>`).join('')}
                </div>
              </button>
            `,
          ).join('')}
        </div>
      </section>

      <section class="sheet-section" id="sec-studio">
        <div class="section-kicker">02 / STUDIO &amp; MANIFESTO</div>
        <h2 class="section-heading">We don’t do safe. Safe is invisible.</h2>
        <p class="section-lead">
          VDV is a small, dangerously opinionated design and creative engineering studio. We treat websites, brand worlds, and interfaces like milled industrial objects—calibrated down to the click.
        </p>

        <div class="manifesto-grid">
          ${MANIFESTO_PRINCIPLES.map(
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
          ${CAPABILITIES.map(
            (c) => `
              <div class="cap-col">
                <h4>${c.title}</h4>
                <ul>${c.items.map((it) => `<li>${it}</li>`).join('')}</ul>
              </div>
            `,
          ).join('')}
        </div>

        <div class="studio-stats-strip">
          <div class="stat-item">
            <strong>99.8%</strong>
            <span>TASTE CALIBRATION (0.2% HUMILITY)</span>
          </div>
          <div class="stat-item">
            <strong>60 FPS</strong>
            <span>NON-NEGOTIABLE FLOOR</span>
          </div>
          <div class="stat-item">
            <strong>00</strong>
            <span>GENERIC TEMPLATES SHIPPED</span>
          </div>
        </div>
      </section>

      <section class="sheet-section" id="sec-contact">
        <div class="section-kicker">03 / COMMISSION VDV</div>
        <h2 class="section-heading">Bring us something ambitious.</h2>
        <p class="section-lead">
          Currently booking select Q1–Q2 launches. If you want safe corporate wallpaper, there are 40,000 other agencies. If you want people texting your link to their friends, talk to us.
        </p>

        <div class="brief-box">
          ${
            this.briefSubmitted
              ? `
                <div class="brief-receipt">
                  <div class="section-kicker" style="color:var(--mint);">TRANSMISSION LOCKED</div>
                  <h3 style="margin:0 0 8px;font-size:22px;">Brief received. Good instincts already.</h3>
                  <p style="margin:0 0 16px;font-size:14px;color:var(--ink-muted);line-height:1.55;">
                    We read every inquiry directly—no account managers, no 45-minute discovery decks. Expect a sharp reply within 24 hours.
                  </p>
                  <button class="tactile-btn" id="reset-brief-btn">SEND ANOTHER BRIEF</button>
                </div>
              `
              : `
                <form id="vdv-brief-form">
                  <div class="field-group">
                    <span class="field-label">WHAT ARE WE MAKING?</span>
                    <div class="chip-grid">
                      ${SCOPE_OPTIONS.map(
                        (s) => `
                          <button type="button" class="tactile-btn ${this.selectedScopes.has(s) ? 'is-active' : ''}" data-scope="${s}">
                            ${s}
                          </button>
                        `,
                      ).join('')}
                    </div>
                  </div>

                  <div class="field-group">
                    <span class="field-label">ESTIMATED BUDGET</span>
                    <div class="chip-grid">
                      ${BUDGET_OPTIONS.map(
                        (b) => `
                          <button type="button" class="tactile-btn ${this.selectedBudget === b ? 'is-active' : ''}" data-budget="${b}">
                            ${b}
                          </button>
                        `,
                      ).join('')}
                    </div>
                  </div>

                  <div class="field-group form-row-2">
                    <div>
                      <label class="field-label" for="brief-name">YOUR NAME</label>
                      <input class="tactile-input" id="brief-name" required placeholder="Alex Mercer" />
                    </div>
                    <div>
                      <label class="field-label" for="brief-email">WORK EMAIL</label>
                      <input class="tactile-input" id="brief-email" type="email" required placeholder="alex@brand.com" />
                    </div>
                  </div>

                  <div class="field-group">
                    <label class="field-label" for="brief-notes">THE SHORT VERSION</label>
                    <textarea class="tactile-textarea" id="brief-notes" required placeholder="What are you launching, why does it matter, and when do you want to make everyone else nervous?"></textarea>
                  </div>

                  <div class="contact-footer">
                    <button type="button" class="tactile-btn" id="copy-email-btn">COPY HELLO@VDV.STUDIO</button>
                    <button type="submit" class="tactile-btn primary">DISPATCH BRIEF →</button>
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
        this.sheetBody.querySelector('#sec-work')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    this.sheetBody.querySelector('#close-detail-btn')?.addEventListener('click', () => {
      soundEngine.thock(0.95);
      this.selectedProjectId = null;
      this.renderSheetContent();
    });

    this.sheetBody.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.thock(1.12);
        const val = btn.dataset.scope!;
        if (this.selectedScopes.has(val)) {
          this.selectedScopes.delete(val);
        } else {
          this.selectedScopes.add(val);
        }
        btn.classList.toggle('is-active', this.selectedScopes.has(val));
      });
    });

    this.sheetBody.querySelectorAll<HTMLButtonElement>('[data-budget]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundEngine.thock(1.06);
        this.selectedBudget = btn.dataset.budget!;
        this.sheetBody.querySelectorAll<HTMLButtonElement>('[data-budget]').forEach((other) => {
          other.classList.toggle('is-active', other.dataset.budget === this.selectedBudget);
        });
      });
    });

    this.sheetBody.querySelector('#copy-email-btn')?.addEventListener('click', async () => {
      soundEngine.thock(1.15);
      try {
        await navigator.clipboard.writeText('hello@vdv.studio');
        this.showToast('Copied hello@vdv.studio to clipboard.', 'accent');
      } catch {
        this.showToast('Direct line: hello@vdv.studio', 'default');
      }
    });

    this.sheetBody.querySelector('#vdv-brief-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      soundEngine.stageClear();
      this.briefSubmitted = true;
      this.renderSheetContent();
      this.showToast('Brief dispatched to VDV.', 'accent');
    });

    this.sheetBody.querySelector('#reset-brief-btn')?.addEventListener('click', () => {
      soundEngine.thock(1.0);
      this.briefSubmitted = false;
      this.renderSheetContent();
    });
  }
}
