/**
 * Tactile Web Audio synthesizer modeled after well-lubricated PBT keycaps
 * on a gasket-mounted polycarbonate plate + PE foam ("creamy / marbly thock").
 * Zero external samples needed — instant zero-latency playback across desktop & iOS.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;
  private lastTickTime = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(val: boolean): void {
    this.enabled = val;
    if (val) {
      this.unlock();
      this.thock(1.0);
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
    if (!this.noiseBuffer && this.ctx) {
      // Pre-generate 120ms of soft pink-ish filtered noise for PE-foam transient pops
      const length = Math.floor(this.ctx.sampleRate * 0.12);
      const buf = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        ch[i] = (b0 + b1 + b2 + white * 0.18) * 1.4;
      }
      this.noiseBuffer = buf;
    }
  }

  private getReadyCtx(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  /**
   * Core lubed mechanical keyboard thock:
   * - Layer 1: Deep resonant bottom-out cavity thump (pitch-dropped triangle/sine, low-passed)
   * - Layer 2: Creamy PE-foam mid-pop (tightly bandpassed pink noise burst, zero harsh fizz)
   * - Layer 3: Optional subtle lubricated upstroke top-out return
   */
  private triggerLubedKey(options: {
    pitch?: number;
    gain?: number;
    bodyStartHz?: number;
    bodyEndHz?: number;
    foamHz?: number;
    bodyMs?: number;
    withUpstroke?: boolean;
    delay?: number;
  } = {}): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;

    const jitter = 1 + (Math.random() - 0.5) * 0.05;
    const p = (options.pitch ?? 1.0) * jitter;
    const vol = options.gain ?? 0.55;
    const now = ctx.currentTime + (options.delay ?? 0);

    const bodyStart = (options.bodyStartHz ?? 168) * p;
    const bodyEnd = (options.bodyEndHz ?? 64) * p;
    const foamHz = (options.foamHz ?? 520) * p;
    const bodySec = (options.bodyMs ?? 54) / 1000;

    // Master warm low-pass bus so nothing ever sounds sharp, brittle, or clicky
    const masterLp = ctx.createBiquadFilter();
    masterLp.type = 'lowpass';
    masterLp.frequency.setValueAtTime(Math.min(1800, 1250 * p), now);
    masterLp.Q.setValueAtTime(0.7, now);
    masterLp.connect(ctx.destination);

    // 1. Deep woody PBT bottom-out thump
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(bodyStart, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(Math.max(32, bodyEnd), now + bodySec * 0.72);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(vol * 0.78, now + 0.0035);
    bodyGain.gain.exponentialRampToValueAtTime(0.0008, now + bodySec);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(masterLp);
    bodyOsc.start(now);
    bodyOsc.stop(now + bodySec + 0.01);

    // Sub-cavity warmth sine (gives that heavy gasket-mount desk resonance)
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(bodyStart * 0.62, now);
    subOsc.frequency.exponentialRampToValueAtTime(Math.max(28, bodyEnd * 0.75), now + bodySec * 0.9);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(vol * 0.48, now + 0.005);
    subGain.gain.exponentialRampToValueAtTime(0.0008, now + bodySec * 1.15);
    subOsc.connect(subGain);
    subGain.connect(masterLp);
    subOsc.start(now);
    subOsc.stop(now + bodySec * 1.2 + 0.01);

    // 2. Creamy PE-foam "marble" pop transient
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(foamHz, now);
      bp.Q.setValueAtTime(2.6, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(vol * 0.62, now + 0.0022);
      nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.024);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(masterLp);
      noise.start(now);
      noise.stop(now + 0.032);
    }

    // 3. Soft lubed stem upstroke ("-ock")
    if (options.withUpstroke) {
      const upTime = now + 0.048;
      const upOsc = ctx.createOscillator();
      const upGain = ctx.createGain();
      upOsc.type = 'sine';
      upOsc.frequency.setValueAtTime(bodyStart * 1.38, upTime);
      upOsc.frequency.exponentialRampToValueAtTime(bodyEnd * 1.35, upTime + 0.026);
      upGain.gain.setValueAtTime(0.0001, upTime);
      upGain.gain.linearRampToValueAtTime(vol * 0.22, upTime + 0.0025);
      upGain.gain.exponentialRampToValueAtTime(0.0008, upTime + 0.03);
      upOsc.connect(upGain);
      upGain.connect(masterLp);
      upOsc.start(upTime);
      upOsc.stop(upTime + 0.035);
    }
  }

  /** Standard crisp lubed alpha-key thock for UI buttons & toggles */
  public thock(pitch = 1.0): void {
    this.haptic(7);
    this.triggerLubedKey({
      pitch,
      gain: 0.56,
      bodyStartHz: 172,
      bodyEndHz: 68,
      foamHz: 540,
      bodyMs: 48,
      withUpstroke: true,
    });
  }

  /** Ultra-soft lubed stem graze on hover (throttled so it never chatters) */
  public tick(pitch = 1.0): void {
    const nowMs = performance.now();
    if (nowMs - this.lastTickTime < 70) return;
    this.lastTickTime = nowMs;
    this.triggerLubedKey({
      pitch: pitch * 1.15,
      gain: 0.16,
      bodyStartHz: 215,
      bodyEndHz: 112,
      foamHz: 640,
      bodyMs: 26,
      withUpstroke: false,
    });
  }

  /** Deep, heavy lubed spacebar thock when selecting / focusing an island */
  public islandSelect(index = 0): void {
    this.haptic(11);
    const pitch = 0.88 + index * 0.055;
    this.triggerLubedKey({
      pitch,
      gain: 0.72,
      bodyStartHz: 132,
      bodyEndHz: 50,
      foamHz: 420,
      bodyMs: 74,
      withUpstroke: true,
    });
  }

  /** Soft marbly water-drop thock when tapping open sea */
  public waterPlop(pitch = 1.0): void {
    this.haptic(5);
    const ctx = this.getReadyCtx();
    if (!ctx) return;

    // Gentle pebble-thock transient + soft hollow pitch rise
    this.triggerLubedKey({
      pitch: pitch * 0.92,
      gain: 0.28,
      bodyStartHz: 145,
      bodyEndHz: 78,
      foamHz: 390,
      bodyMs: 42,
      withUpstroke: false,
    });

    const now = ctx.currentTime + 0.008;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(340 * pitch, now + 0.07);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(760, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.11);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** Warm woody marbly pulse for Shore Sweeper sonar & Summit Beacon (no shrill beeps!) */
  public sonarPulse(pitch = 1.0): void {
    this.haptic(8);
    this.triggerLubedKey({
      pitch: pitch * 0.94,
      gain: 0.58,
      bodyStartHz: 148,
      bodyEndHz: 58,
      foamHz: 460,
      bodyMs: 62,
      withUpstroke: false,
    });
    // Warm damped resonant wood/kalimba harmonic tail
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime + 0.006;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(310 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(295 * pitch, now + 0.22);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  /** Ascending creamy thock-chord hits as Shore Sweeper sonar discovers buried tokens */
  public sonarFind(step = 0): void {
    this.haptic(6);
    const scale = [1.0, 1.122, 1.26, 1.498];
    const mult = scale[step % scale.length];
    this.triggerLubedKey({
      pitch: 1.05 * mult,
      gain: 0.5,
      bodyStartHz: 195,
      bodyEndHz: 88,
      foamHz: 620,
      bodyMs: 46,
      withUpstroke: false,
    });
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1100, now);
    osc.frequency.setValueAtTime(392 * mult, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.16);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  /** Double creamy lubed key-tap for tapping the sailing skiff */
  public boatChime(): void {
    this.haptic(8);
    this.triggerLubedKey({ pitch: 1.04, gain: 0.46, bodyStartHz: 175, bodyEndHz: 76, foamHz: 540, bodyMs: 44 });
    this.triggerLubedKey({ pitch: 1.24, gain: 0.36, bodyStartHz: 175, bodyEndHz: 76, foamHz: 580, bodyMs: 42, delay: 0.075 });
  }

  /** Cascading creamy key-roll for VDV Studio monolith letters & confirmations */
  public keyCascade(count = 3): void {
    this.haptic([8, 12]);
    const steps = [0.92, 1.06, 1.22, 1.36];
    for (let i = 0; i < Math.min(count, steps.length); i++) {
      this.triggerLubedKey({
        pitch: steps[i],
        gain: 0.48 - i * 0.05,
        bodyStartHz: 158,
        bodyEndHz: 62,
        foamHz: 490,
        bodyMs: 52,
        delay: i * 0.068,
      });
    }
  }

  /** Tactile proximity metal-detector tick as the cursor sweeps near a buried relic */
  public detectorPing(proximity01: number): void {
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0, Math.min(1, proximity01));
    const freq = 340 + p * 640;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045 + p * 0.075, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.068);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  /** Deep lubed thock + warm brass chime when excavating a buried relic on Shore Sweeper */
  public relicUnearth(index: number): void {
    this.haptic([12, 22, 16]);
    this.triggerLubedKey({
      pitch: 0.94,
      gain: 0.65,
      bodyStartHz: 150,
      bodyEndHz: 52,
      foamHz: 460,
      bodyMs: 68,
      withUpstroke: true,
    });
    const ctx = this.getReadyCtx();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 880.0, 1046.5];
    const base = notes[index % notes.length];
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now + i * 0.055);
      osc.frequency.setValueAtTime(base * (i === 0 ? 1 : 1.5), now + i * 0.055);
      gain.gain.setValueAtTime(0.0001, now + i * 0.055);
      gain.gain.linearRampToValueAtTime(0.095 - i * 0.02, now + i * 0.055 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0006, now + i * 0.055 + 0.34);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.36);
    }
  }

  /** Micro-haptics on supported touch devices */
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
