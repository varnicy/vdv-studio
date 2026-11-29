export type ImpactMaterial = 'ceramic' | 'metal' | 'rubber' | 'wood';

type SampleBankKey =
  | 'switch'
  | 'click'
  | 'tick'
  | 'drop'
  | 'glass'
  | 'bong'
  | 'pluck'
  | 'scratch'
  | 'confirm'
  | 'error'
  | 'open'
  | 'close'
  | 'toggle'
  | 'ceramic'
  | 'wood'
  | 'woodHeavy'
  | 'metalLight'
  | 'metalHeavy'
  | 'metalTink'
  | 'bell'
  | 'clay'
  | 'clayHeavy'
  | 'sandDig'
  | 'dirtPlunge'
  | 'pebble'
  | 'trim'
  | 'fireStoke'
  | 'latch'
  | 'treasure'
  | 'rake';

/**
 * CC0 Public Domain recorded foley & UI sound library sourced from Kenney.nl
 * (Interface Sounds, UI Audio, Impact Sounds, RPG Audio — CC0 1.0 Universal).
 */
const SAMPLE_MANIFEST: Record<SampleBankKey, string[]> = {
  switch: ['/sfx/switch_01.wav', '/sfx/switch_02.wav', '/sfx/switch_03.wav'],
  click: ['/sfx/click_01.wav', '/sfx/click_02.wav'],
  tick: ['/sfx/tick_01.wav', '/sfx/tick_02.wav'],
  drop: ['/sfx/drop_01.wav', '/sfx/drop_02.wav', '/sfx/drop_03.wav'],
  glass: ['/sfx/glass_01.wav', '/sfx/glass_02.wav', '/sfx/glass_03.wav'],
  bong: ['/sfx/bong_01.wav'],
  pluck: ['/sfx/pluck_01.wav', '/sfx/pluck_02.wav'],
  scratch: ['/sfx/scratch_01.wav', '/sfx/scratch_02.wav', '/sfx/scratch_03.wav'],
  confirm: ['/sfx/confirm_01.wav', '/sfx/confirm_02.wav'],
  error: ['/sfx/error_01.wav', '/sfx/error_02.wav'],
  open: ['/sfx/open_01.wav'],
  close: ['/sfx/close_01.wav'],
  toggle: ['/sfx/toggle_01.wav'],
  ceramic: ['/sfx/ceramic_01.ogg', '/sfx/ceramic_02.ogg', '/sfx/ceramic_03.ogg'],
  wood: ['/sfx/wood_01.ogg', '/sfx/wood_02.ogg'],
  woodHeavy: ['/sfx/wood_heavy_01.ogg', '/sfx/wood_heavy_02.ogg'],
  metalLight: ['/sfx/metal_light_01.ogg', '/sfx/metal_light_02.ogg'],
  metalHeavy: ['/sfx/metal_heavy_01.ogg'],
  metalTink: ['/sfx/metal_tink_01.ogg', '/sfx/metal_tink_02.ogg', '/sfx/metal_tink_03.ogg'],
  bell: ['/sfx/bell_01.ogg'],
  clay: ['/sfx/clay_01.ogg', '/sfx/clay_02.ogg'],
  clayHeavy: ['/sfx/clay_heavy_01.ogg'],
  sandDig: ['/sfx/sand_dig_01.ogg', '/sfx/sand_dig_02.ogg', '/sfx/sand_dig_03.ogg'],
  dirtPlunge: ['/sfx/dirt_plunge_01.ogg', '/sfx/dirt_plunge_02.ogg'],
  pebble: ['/sfx/pebble_01.ogg', '/sfx/pebble_02.ogg'],
  trim: ['/sfx/trim_01.ogg', '/sfx/trim_02.ogg'],
  fireStoke: ['/sfx/fire_stoke_01.ogg'],
  latch: ['/sfx/latch_01.ogg', '/sfx/latch_02.ogg'],
  treasure: ['/sfx/treasure_01.ogg'],
  rake: ['/sfx/rake_01.ogg', '/sfx/rake_02.ogg'],
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private banks = new Map<SampleBankKey, AudioBuffer[]>();
  private loadingStarted = false;
  private enabled = true;
  private lastClackTime = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(val: boolean): void {
    this.enabled = val;
    if (val) {
      this.unlock();
      this.thock(1.1);
    }
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAll();
    }
  }

  private async preloadAll(): Promise<void> {
    if (!this.ctx) return;
    const ctx = this.ctx;

    const entries = Object.entries(SAMPLE_MANIFEST) as [SampleBankKey, string[]][];
    await Promise.all(
      entries.map(async ([key, urls]) => {
        const loaded: AudioBuffer[] = [];
        await Promise.all(
          urls.map(async (url) => {
            try {
              const resolvedUrl = new URL(url.replace(/^\//, ''), document.baseURI).href;
              const res = await fetch(resolvedUrl);
              if (!res.ok) return;
              const arr = await res.arrayBuffer();
              const buf = await ctx.decodeAudioData(arr);
              loaded.push(buf);
            } catch {
              // Ignore unsupported codec (e.g. ogg on older Safari) — fallback bank handles it
            }
          }),
        );
        if (loaded.length > 0) {
          this.banks.set(key, loaded);
        }
      }),
    );
  }

  private getReadyCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  /** Play a real recorded CC0 AudioBuffer with optional rate, gain, delay, and lowpass shaping */
  private playSample(
    key: SampleBankKey,
    options: {
      volume?: number;
      rate?: number;
      jitter?: number;
      delay?: number;
      lowpassHz?: number;
      fallbackKey?: SampleBankKey;
    } = {},
  ): boolean {
    const ctx = this.getReadyCtx();
    if (!ctx) return false;

    let list = this.banks.get(key);
    if ((!list || list.length === 0) && options.fallbackKey) {
      list = this.banks.get(options.fallbackKey);
    }
    if (!list || list.length === 0) return false;

    const buf = list[Math.floor(Math.random() * list.length)];
    const src = ctx.createBufferSource();
    src.buffer = buf;

    const jitter = options.jitter ?? 0.06;
    const rate = (options.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter);
    src.playbackRate.value = Math.max(0.4, Math.min(2.6, rate));

    const gain = ctx.createGain();
    gain.gain.value = Math.min(1.1, Math.max(0.02, options.volume ?? 0.5));

    const startTime = ctx.currentTime + (options.delay ?? 0);

    if (options.lowpassHz) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(options.lowpassHz, startTime);
      src.connect(lp);
      lp.connect(gain);
    } else {
      src.connect(gain);
    }
    gain.connect(ctx.destination);
    src.start(startTime);
    return true;
  }

  /** Crisp mechanical hardware switch click (recorded CC0 switch) */
  public thock(pitchScale = 1): void {
    this.playSample('switch', { volume: 0.55, rate: pitchScale, jitter: 0.05, fallbackKey: 'click' });
  }

  /** Subtle tactile detent tick for hovers, ratchets, and small clicks */
  public tick(pitchScale = 1): void {
    this.playSample('tick', { volume: 0.34, rate: pitchScale, jitter: 0.05, fallbackKey: 'click' });
  }

  /** Real recorded collision foley scaled by velocity & physical material */
  public clack(intensity = 0.5, material: ImpactMaterial = 'ceramic'): void {
    const nowMs = performance.now();
    if (nowMs - this.lastClackTime < 42) return;
    this.lastClackTime = nowMs;

    const vol = Math.min(0.85, Math.max(0.12, intensity * 0.8));
    const lowpass = 1200 + intensity * 7200;

    if (material === 'ceramic') {
      this.playSample('ceramic', {
        volume: vol,
        rate: 0.96 + intensity * 0.14,
        lowpassHz: lowpass,
        fallbackKey: 'drop',
      });
    } else if (material === 'metal') {
      this.playSample(intensity > 0.65 ? 'metalHeavy' : 'metalLight', {
        volume: vol,
        rate: 0.94 + intensity * 0.16,
        fallbackKey: 'glass',
      });
    } else if (material === 'wood') {
      this.playSample(intensity > 0.65 ? 'woodHeavy' : 'wood', {
        volume: vol,
        rate: 0.95 + intensity * 0.14,
        fallbackKey: 'drop',
      });
    } else {
      this.playSample('clay', {
        volume: vol,
        rate: 0.92 + intensity * 0.12,
        fallbackKey: 'drop',
      });
    }
  }

  /** Elastic / pneumatic slingshot launch */
  public launch(power = 0.7): void {
    this.playSample('open', { volume: 0.45 + power * 0.25, rate: 0.78 + power * 0.35, fallbackKey: 'pluck' });
    this.playSample('woodHeavy', { volume: 0.35 * power, rate: 1.15, delay: 0.02, fallbackKey: 'drop' });
  }

  /** Tactile stack drop — crisp stoneware/wood thud + ascending crystal glass harmonic on perfect alignment */
  public stackDrop(perfect: boolean, streak: number): void {
    this.playSample(perfect ? 'ceramic' : 'wood', {
      volume: perfect ? 0.62 : 0.52,
      rate: perfect ? 1.06 : 0.88,
      fallbackKey: 'drop',
    });

    if (perfect) {
      // Pentatonic pitch ratio climb using recorded crystal glass sample (no cheesy synth oscillators!)
      const pentatonicSemitones = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
      const semi = pentatonicSemitones[Math.min(pentatonicSemitones.length - 1, Math.max(0, streak - 1))];
      const rate = Math.pow(2, (semi - 5) / 12);
      this.playSample('glass', {
        volume: 0.48,
        rate,
        jitter: 0.01,
        delay: 0.018,
        fallbackKey: 'confirm',
      });
    }
  }

  /** Domino cascade clicks for magnetic grid reset */
  public snapCascade(steps = 6): void {
    if (!this.enabled) return;
    for (let i = 0; i < steps; i++) {
      this.playSample('tick', {
        volume: 0.3,
        rate: 0.88 + i * 0.075,
        jitter: 0.02,
        delay: i * 0.038,
      });
    }
  }

  /** Stage cleared / brief dispatched confirmation */
  public stageClear(): void {
    this.playSample('confirm', { volume: 0.62, rate: 1.0, jitter: 0.02 });
    this.playSample('bell', { volume: 0.3, rate: 1.35, delay: 0.08, fallbackKey: 'glass' });
  }

  /** Dry muted thud on fail/miss */
  public fail(): void {
    this.playSample('error', { volume: 0.5, rate: 0.92, jitter: 0.03 });
  }

  /** VLF metal detector ping — uses crisp glass/latch pulse pitched by proximity & metal type */
  public detectorPing(strength: number, isValuable: boolean): void {
    const s = Math.min(1, Math.max(0.05, strength));
    if (isValuable) {
      this.playSample('glass', {
        volume: 0.16 + s * 0.32,
        rate: 0.95 + s * 0.85,
        jitter: 0.015,
        fallbackKey: 'tick',
      });
    } else {
      this.playSample('latch', {
        volume: 0.2 + s * 0.28,
        rate: 0.56 + s * 0.24,
        lowpassHz: 1100,
        jitter: 0.03,
        fallbackKey: 'error',
      });
    }
  }

  /** Granular sand/soil scoop crunch (real recorded granular foley) */
  public digCrunch(depthRatio = 0.2): void {
    const d = Math.min(1, Math.max(0, depthRatio));
    this.playSample('sandDig', {
      volume: 0.55,
      rate: 1.08 - d * 0.28,
      lowpassHz: 4800 - d * 1800,
      jitter: 0.09,
      fallbackKey: 'scratch',
    });
  }

  /** Heavy trowel plunge into packed earth */
  public digPlunge(): void {
    this.haptic(10);
    this.playSample('dirtPlunge', {
      volume: 0.72,
      rate: 0.92,
      jitter: 0.08,
      fallbackKey: 'drop',
    });
  }

  /** Staggered patter of tossed dirt clods landing on the sand rim */
  public dirtScatter(load = 0.6): void {
    const count = 2 + Math.floor(load * 3);
    for (let i = 0; i < count; i++) {
      this.playSample('sandDig', {
        volume: 0.18 + load * 0.14,
        rate: 1.15 + Math.random() * 0.35,
        delay: 0.05 + i * 0.045,
        fallbackKey: 'scratch',
      });
    }
  }

  /** Hard pebble knocked loose from soil */
  public pebbleKnock(): void {
    this.haptic(6);
    this.playSample('pebble', { volume: 0.45, rate: 1.12, jitter: 0.12, fallbackKey: 'drop' });
  }

  /** Crisp trowel-strikes-buried-metal TINK! */
  public metallicClink(): void {
    this.haptic([12, 16, 10]);
    this.playSample('metalTink', { volume: 0.72, rate: 1.08, jitter: 0.08, fallbackKey: 'glass' });
  }

  /** Loosened buried relic rattling inside mud socket */
  public relicWobble(): void {
    this.haptic(9);
    this.playSample('latch', { volume: 0.48, rate: 0.92, jitter: 0.08, fallbackKey: 'click' });
  }

  /** Suction pry-pop when pulling a buried metal relic free */
  public relicPryPop(): void {
    this.haptic([16, 22, 32]);
    this.playSample('pluck', { volume: 0.65, rate: 1.05, fallbackKey: 'open' });
    this.playSample('metalLight', { volume: 0.45, rate: 1.25, delay: 0.03, fallbackKey: 'glass' });
  }

  /** Discovery flourish when a relic is unearthed */
  public relicUnearthed(isValuable: boolean): void {
    if (isValuable) {
      this.playSample('treasure', { volume: 0.55, rate: 1.02, fallbackKey: 'confirm' });
      this.playSample('bell', { volume: 0.32, rate: 1.45, delay: 0.07, fallbackKey: 'glass' });
    } else {
      this.playSample('metalHeavy', { volume: 0.42, rate: 0.82, fallbackKey: 'error' });
    }
  }

  /** Aluminum Zen screed rake sweeping across kinetic sand */
  public rakeSweep(_durationSec = 0.85): void {
    this.playSample('rake', { volume: 0.58, rate: 0.72, fallbackKey: 'scratch' });
    this.playSample('sandDig', { volume: 0.36, rate: 0.85, delay: 0.16, fallbackKey: 'scratch' });
    this.playSample('sandDig', { volume: 0.32, rate: 0.95, delay: 0.38, fallbackKey: 'scratch' });
  }

  // ============================================
  // JIANZHAN POTTERY & KILN FOLEY
  // ============================================

  /** Soft wet-clay shaping & slip smoothing pat */
  public clayShape(speed = 0.5): void {
    this.playSample('clay', {
      volume: 0.24 + speed * 0.24,
      rate: 0.86 + speed * 0.28,
      lowpassHz: 1800,
      jitter: 0.1,
      fallbackKey: 'drop',
    });
  }

  /** Steel loop trimming leather-hard stoneware ribbons */
  public clayTrim(): void {
    this.haptic(5);
    this.playSample('trim', { volume: 0.45, rate: 0.95, lowpassHz: 3200, jitter: 0.1, fallbackKey: 'scratch' });
  }

  /** Submerging inverted bisque bowl into viscous mineral glaze vat */
  public glazeDip(entering: boolean): void {
    this.haptic(entering ? 10 : 7);
    this.playSample(entering ? 'clayHeavy' : 'open', {
      volume: 0.52,
      rate: entering ? 0.74 : 0.86,
      lowpassHz: 1200,
      fallbackKey: 'drop',
    });
  }

  /** Feeding pinewood billet into the Dragon Kiln firebox */
  public kilnStoke(tempNorm = 0.5): void {
    this.haptic(12);
    this.playSample('fireStoke', {
      volume: 0.6,
      rate: 0.88 + tempNorm * 0.24,
      jitter: 0.08,
      fallbackKey: 'woodHeavy',
    });
  }

  /** Opening/closing heavy iron Dragon Kiln reduction damper */
  public kilnDamper(reduction: boolean): void {
    this.haptic(14);
    this.playSample('latch', {
      volume: 0.65,
      rate: reduction ? 0.78 : 1.06,
      fallbackKey: 'toggle',
    });
  }

  /** Resonant fired stoneware ring when tapping or unveiling a finished Jianzhan bowl! */
  public ceramicChime(quality: 'yohen' | 'oilspot' | 'haresfur' | 'black' | 'flawed'): void {
    this.haptic([12, 18, 22]);
    if (quality === 'yohen') {
      this.playSample('bell', { volume: 0.52, rate: 1.55, fallbackKey: 'glass' });
      this.playSample('glass', { volume: 0.45, rate: 1.35, delay: 0.11 });
      this.playSample('ceramic', { volume: 0.5, rate: 1.15, delay: 0.02 });
    } else if (quality === 'oilspot' || quality === 'haresfur') {
      this.playSample('ceramic', { volume: 0.6, rate: 1.1, fallbackKey: 'glass' });
      this.playSample('bell', { volume: 0.34, rate: 1.32, delay: 0.06, fallbackKey: 'confirm' });
    } else if (quality === 'black') {
      this.playSample('ceramic', { volume: 0.56, rate: 0.96, fallbackKey: 'drop' });
    } else {
      this.playSample('woodHeavy', { volume: 0.5, rate: 0.82, fallbackKey: 'error' });
    }
  }

  /** Subtle matcha/tea pour into finished Jianzhan bowl */
  public teaPour(): void {
    this.playSample('rake', { volume: 0.44, rate: 1.35, lowpassHz: 2600, fallbackKey: 'open' });
    this.playSample('glass', { volume: 0.24, rate: 1.2, delay: 0.14 });
  }

  /** Soft water droplet plop when tapping the ocean surface */
  public waterPlop(pitch = 1.0): void {
    this.haptic(6);
    const ctx = this.getReadyCtx();
    if (ctx) {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(290 * pitch, now);
      osc.frequency.exponentialRampToValueAtTime(590 * pitch, now + 0.085);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    }
    this.playSample('drop', { volume: 0.26, rate: 0.92 * pitch, lowpassHz: 1800, jitter: 0.08 });
  }

  /** Crisp architectural thock + water splash when tapping or focusing an island */
  public islandSelect(index = 0): void {
    this.haptic(10);
    const pitch = 0.92 + index * 0.06;
    this.playSample('wood', { volume: 0.42, rate: pitch, lowpassHz: 2400, fallbackKey: 'switch' });
    this.playSample('drop', { volume: 0.22, rate: 0.84 * pitch, delay: 0.04, lowpassHz: 1500 });
  }

  /** Clean sonar sweep ping (Shore Sweeper beach scan & beacon pulses) */
  public sonarPulse(pitch = 1.0): void {
    this.haptic(8);
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(990 * pitch, now + 0.04);
    osc.frequency.exponentialRampToValueAtTime(880 * pitch, now + 0.26);
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.34);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  /** Bright metallic coin/signal find ping on Shore Sweeper beach */
  public sonarFind(step = 0): void {
    this.haptic([6, 12]);
    const scale = [1.0, 1.189, 1.335, 1.498];
    const mult = scale[step % scale.length];
    this.playSample('metalTink', { volume: 0.36, rate: 1.05 * mult, fallbackKey: 'glass' });
    this.sonarPulse(1.18 * mult);
  }

  /** Playful harbor bell / brass chime when clicking the skiff boat */
  public boatChime(): void {
    this.haptic(9);
    this.playSample('bell', { volume: 0.36, rate: 1.18, fallbackKey: 'glass' });
    this.playSample('pluck', { volume: 0.25, rate: 1.04, delay: 0.07 });
  }

  /** Micro-haptics on supported devices */
  public haptic(pattern: number | number[]): void {
    if (!this.enabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // ignore unsupported
    }
  }
}

export const soundEngine = new SoundEngine();
