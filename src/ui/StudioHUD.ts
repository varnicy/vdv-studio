import { CHAPTERS, getChapter, type ChapterId } from '../data/islands';
import type { ThemeId } from '../data/palettes';
import { soundEngine } from '../audio/soundEngine';

export interface StudioHUDCallbacks {
  onSelectChapter: (id: ChapterId) => void;
  onTriggerAction: (id: ChapterId) => void;
  onSelectTheme: (theme: ThemeId) => void;
}

export class StudioHUD {
  private root: HTMLElement;
  private callbacks: StudioHUDCallbacks;

  private activeChapter: ChapterId = 'overview';
  private theme: ThemeId = 'dusk';

  private heroEl!: HTMLElement;
  private heroTitleEl!: HTMLElement;
  private coordsEl!: HTMLElement;
  private railButtons = new Map<ChapterId, HTMLButtonElement>();
  private themeButtons = new Map<ThemeId, HTMLButtonElement>();
  private sfxBtn!: HTMLButtonElement;

  private panelEl!: HTMLElement;
  private panelEyebrowEl!: HTMLElement;
  private panelTitleEl!: HTMLElement;
  private panelMetaEl!: HTMLElement;
  private panelDescEl!: HTMLElement;
  private panelActionBtn!: HTMLButtonElement;
  private detectorBoxEl!: HTMLElement;
  private signalFillEl!: HTMLElement;
  private signalPctEl!: HTMLElement;
  private relicCountEl!: HTMLElement;
  private relicToastEl!: HTMLElement;

  constructor(root: HTMLElement, callbacks: StudioHUDCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.render();
    this.bindEvents();
  }

  private render(): void {
    this.root.innerHTML = `
      <div class="hud-vignette" aria-hidden="true"></div>
      <div class="hud-grain" aria-hidden="true"></div>

      <header class="hud-topbar">
        <button class="brand-btn" data-action="home" aria-label="VDV Overview">
          <span class="brand-pip"></span>
          <span class="brand-word">VDV</span>
          <span class="brand-sep">/</span>
          <span class="brand-coords">37°48'N · 122°25'W</span>
        </button>

        <div class="hud-controls">
          <div class="theme-dial" role="group" aria-label="Atmosphere">
            <button class="dial-btn is-active" data-theme-btn="dusk">DUSK</button>
            <button class="dial-btn" data-theme-btn="night">NIGHT</button>
            <button class="dial-btn" data-theme-btn="day">DAY</button>
          </div>
          <button class="sfx-btn is-on" data-action="sfx" aria-label="Toggle sound effects">
            <span class="sfx-dot"></span>
            <span>SFX</span>
          </button>
        </div>
      </header>

      <section class="hero-stage" aria-label="VDV Studio Hero">
        <div class="hero-eyebrow">INDEPENDENT GAME STUDIO · STEAM &amp; MOBILE</div>
        <h1 class="hero-title">VDV</h1>
        <p class="hero-sub">Tactile worlds built around physical feel, crisp audio, and coastal atmosphere.</p>
        <div class="hero-actions">
          <button class="cta-primary" data-action="enter">
            <span>EXPLORE SHORE SWEEPER</span>
            <span class="cta-arrow">→</span>
          </button>
        </div>
      </section>

      <nav class="chapter-rail" aria-label="Archipelago Chapters">
        ${CHAPTERS.map(
          (ch) => `
          <button class="rail-item ${ch.id === 'overview' ? 'is-active' : ''}" data-chapter="${ch.id}">
            <span class="rail-bar"></span>
            <span class="rail-idx">${ch.index}</span>
            <span class="rail-label">${ch.navLabel}</span>
          </button>
        `,
        ).join('')}
      </nav>

      <aside class="island-panel" aria-label="Selected Island" aria-hidden="true">
        <div class="panel-header">
          <span class="panel-eyebrow">IN DEVELOPMENT</span>
          <button class="panel-back" data-action="home" aria-label="Return to overview">← MAP</button>
        </div>
        <h2 class="panel-title">SHORE SWEEPER</h2>
        <div class="panel-meta">STEAM · iOS · ANDROID</div>
        <p class="panel-desc"></p>

        <div class="detector-hud" hidden>
          <div class="detector-row">
            <span class="detector-label">BEACH SONAR</span>
            <span class="detector-relics">0 / 5 RELICS</span>
          </div>
          <div class="signal-track">
            <div class="signal-fill"></div>
          </div>
          <div class="detector-row detector-foot">
            <span class="detector-hint">SWEEP SAND · CLICK TO DIG</span>
            <span class="signal-pct">0%</span>
          </div>
          <div class="relic-toast" hidden></div>
        </div>

        <div class="panel-actions">
          <button class="cta-primary cta-full" data-action="chapter-act">PING SHORE SONAR</button>
        </div>
      </aside>

      <footer class="hud-footer">
        <span class="footer-hint">DRAG TO ORBIT · CLICK ISLANDS · SWEEP THE BEACH</span>
      </footer>
    `;

    this.heroEl = this.root.querySelector('.hero-stage') as HTMLElement;
    this.heroTitleEl = this.root.querySelector('.hero-title') as HTMLElement;
    this.coordsEl = this.root.querySelector('.brand-coords') as HTMLElement;
    this.sfxBtn = this.root.querySelector('[data-action="sfx"]') as HTMLButtonElement;

    this.panelEl = this.root.querySelector('.island-panel') as HTMLElement;
    this.panelEyebrowEl = this.root.querySelector('.panel-eyebrow') as HTMLElement;
    this.panelTitleEl = this.root.querySelector('.panel-title') as HTMLElement;
    this.panelMetaEl = this.root.querySelector('.panel-meta') as HTMLElement;
    this.panelDescEl = this.root.querySelector('.panel-desc') as HTMLElement;
    this.panelActionBtn = this.root.querySelector('[data-action="chapter-act"]') as HTMLButtonElement;
    this.detectorBoxEl = this.root.querySelector('.detector-hud') as HTMLElement;
    this.signalFillEl = this.root.querySelector('.signal-fill') as HTMLElement;
    this.signalPctEl = this.root.querySelector('.signal-pct') as HTMLElement;
    this.relicCountEl = this.root.querySelector('.detector-relics') as HTMLElement;
    this.relicToastEl = this.root.querySelector('.relic-toast') as HTMLElement;

    this.root.querySelectorAll<HTMLButtonElement>('[data-chapter]').forEach((btn) => {
      const id = btn.dataset.chapter as ChapterId;
      this.railButtons.set(id, btn);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-theme-btn]').forEach((btn) => {
      const id = btn.dataset.themeBtn as ThemeId;
      this.themeButtons.set(id, btn);
    });
  }

  private bindEvents(): void {
    // Home / Overview triggers
    this.root.querySelectorAll('[data-action="home"]').forEach((el) => {
      el.addEventListener('click', () => {
        soundEngine.thock(0.86);
        this.callbacks.onSelectChapter('overview');
      });
    });

    // Hero CTA
    const enterBtn = this.root.querySelector('[data-action="enter"]');
    enterBtn?.addEventListener('click', () => {
      soundEngine.islandSelect(0);
      this.callbacks.onSelectChapter('shore-sweeper');
    });

    // Panel Action CTA
    this.panelActionBtn.addEventListener('click', () => {
      this.callbacks.onTriggerAction(this.activeChapter);
    });

    // Chapter Rail
    this.railButtons.forEach((btn, id) => {
      btn.addEventListener('mouseenter', () => soundEngine.tick());
      btn.addEventListener('click', () => {
        soundEngine.islandSelect(CHAPTERS.findIndex((c) => c.id === id));
        this.callbacks.onSelectChapter(id);
      });
    });

    // 3-Way Atmosphere Dial
    this.themeButtons.forEach((btn, id) => {
      btn.addEventListener('mouseenter', () => soundEngine.tick(1.08));
      btn.addEventListener('click', () => {
        if (this.theme === id) return;
        soundEngine.thock(id === 'night' ? 0.85 : id === 'dusk' ? 0.96 : 1.12);
        this.setTheme(id);
        this.callbacks.onSelectTheme(id);
      });
    });

    // SFX toggle
    this.sfxBtn.addEventListener('click', () => {
      const enabled = soundEngine.toggle();
      this.sfxBtn.classList.toggle('is-on', enabled);
    });

    // Subtle mouse parallax on Hero typography
    window.addEventListener('pointermove', (e) => {
      if (this.activeChapter !== 'overview') return;
      const nx = (e.clientX / window.innerWidth - 0.5) * 2;
      const ny = (e.clientY / window.innerHeight - 0.5) * 2;
      this.heroTitleEl.style.transform = `translate3d(${(-nx * 14).toFixed(1)}px, ${(-ny * 8).toFixed(1)}px, 0)`;
    });

    // Keyboard shortcuts: 1-4 chapters, Escape -> overview
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        soundEngine.thock(0.86);
        this.callbacks.onSelectChapter('overview');
      } else if (e.key === '1') {
        soundEngine.islandSelect(0);
        this.callbacks.onSelectChapter('overview');
      } else if (e.key === '2') {
        soundEngine.islandSelect(1);
        this.callbacks.onSelectChapter('shore-sweeper');
      } else if (e.key === '3') {
        soundEngine.islandSelect(2);
        this.callbacks.onSelectChapter('project-02');
      } else if (e.key === '4') {
        soundEngine.islandSelect(3);
        this.callbacks.onSelectChapter('studio');
      }
    });
  }

  public setTheme(theme: ThemeId): void {
    this.theme = theme;
    document.body.dataset.theme = theme;
    this.themeButtons.forEach((btn, id) => {
      btn.classList.toggle('is-active', id === theme);
    });
  }

  public setChapter(id: ChapterId): void {
    this.activeChapter = id;
    const spec = getChapter(id);

    this.coordsEl.textContent = spec.coords;
    this.railButtons.forEach((btn, chId) => {
      btn.classList.toggle('is-active', chId === id);
    });

    const isOverview = id === 'overview';
    this.heroEl.classList.toggle('is-hidden', !isOverview);
    this.panelEl.classList.toggle('is-open', !isOverview);
    this.panelEl.setAttribute('aria-hidden', String(isOverview));

    if (!isOverview) {
      this.panelEyebrowEl.textContent = spec.eyebrow;
      this.panelTitleEl.textContent = spec.title;
      this.panelMetaEl.textContent = spec.platforms;
      this.panelDescEl.textContent = spec.description;
      this.panelActionBtn.textContent = spec.actionLabel;
      this.detectorBoxEl.hidden = id !== 'shore-sweeper';
    }
  }

  public updateDetector(
    active: boolean,
    signal: number,
    foundCount: number,
    totalCount: number,
    lastRelic?: string,
  ): void {
    if (this.activeChapter === 'shore-sweeper' || active) {
      this.detectorBoxEl.hidden = false;
    }
    const pct = Math.round(signal * 100);
    this.signalFillEl.style.width = `${pct}%`;
    this.signalFillEl.style.background =
      signal > 0.72 ? '#FF4D2E' : signal > 0.35 ? '#FFB84D' : '#2CEAA3';
    this.signalPctEl.textContent = `${pct}%`;
    this.relicCountEl.textContent = `${foundCount} / ${totalCount} RELICS`;

    if (lastRelic) {
      this.relicToastEl.hidden = false;
      this.relicToastEl.textContent = `UNEARTHED · ${lastRelic}`;
    }
  }
}
