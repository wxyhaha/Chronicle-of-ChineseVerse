import type { AmbientPreset } from '../types/poetic';

interface AmbientBus {
  preset: AmbientPreset;
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  timers: number[];
  cleanupTimerId: number | null;
  stopped: boolean;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/**
 * Procedural ambient soundscape engine using filtered pink/brown noise buffers,
 * slow LFO modulation, and sparse organic details (droplets, distant drums, temple bells).
 * Smooth 3–4 second crossfade on preset changes.
 */
export class AmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private currentBus: AmbientBus | null = null;
  private fadingBuses: Set<AmbientBus> = new Set();

  private volume = 0.3;
  private paused = false;
  private activePreset: AmbientPreset | null = null;
  private disposed = false;

  attachContext(ctx: AudioContext): void {
    if (this.disposed) return;
    if (this.ctx === ctx && this.masterGain) return;

    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.paused ? 0.0001 : Math.max(0.0001, this.volume);
    master.connect(ctx.destination);
    this.masterGain = master;

    this.pinkBuffer = this.createPinkNoiseBuffer(ctx, 4.0);
    this.brownBuffer = this.createBrownNoiseBuffer(ctx, 4.0);

    if (this.activePreset && !this.currentBus && !this.paused) {
      this.startPreset(this.activePreset, 2.0);
    }
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const out = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private createBrownNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const out = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      out[i] = last * 2.4;
    }
    return buffer;
  }

  setPreset(preset: AmbientPreset, crossfadeSec = 3.5): void {
    if (this.disposed) return;
    if (this.activePreset === preset && this.currentBus && !this.currentBus.stopped) {
      return;
    }
    this.activePreset = preset;

    if (!this.ctx || !this.masterGain) return;
    const fade = Math.max(0.5, Math.min(8, crossfadeSec));
    this.startPreset(preset, fade);
  }

  private startPreset(preset: AmbientPreset, crossfadeSec: number): void {
    if (!this.ctx || !this.masterGain || !this.pinkBuffer || !this.brownBuffer) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.currentBus) {
      this.fadeOutBus(this.currentBus, crossfadeSec);
      this.currentBus = null;
    }

    const busGain = ctx.createGain();
    busGain.gain.setValueAtTime(0.0001, now);
    busGain.gain.linearRampToValueAtTime(1.0, now + crossfadeSec);
    busGain.connect(this.masterGain);

    const bus: AmbientBus = {
      preset,
      gain: busGain,
      sources: [],
      nodes: [busGain],
      timers: [],
      cleanupTimerId: null,
      stopped: false,
    };

    this.currentBus = bus;
    this.buildPresetGraph(ctx, bus, preset);
  }

  private createNoiseLayer(
    ctx: AudioContext,
    bus: AmbientBus,
    buffer: AudioBuffer,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    gainVal: number,
    lfoRate?: number,
    lfoDepth?: number,
  ): { filter: BiquadFilterNode; gain: GainNode } {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const g = ctx.createGain();
    g.gain.value = gainVal;

    src.connect(filter);
    filter.connect(g);
    g.connect(bus.gain);

    if (lfoRate && lfoDepth) {
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = lfoRate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = lfoDepth;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      bus.sources.push(lfo);
      bus.nodes.push(lfo, lfoGain);
    }

    src.start();
    bus.sources.push(src);
    bus.nodes.push(src, filter, g);

    return { filter, gain: g };
  }

  private buildPresetGraph(ctx: AudioContext, bus: AmbientBus, preset: AmbientPreset): void {
    const pink = this.pinkBuffer!;
    const brown = this.brownBuffer!;

    switch (preset) {
      case 'mountain-wind':
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 320, 0.8, 0.55, 0.09, 140);
        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 580, 1.8, 0.18, 0.13, 240);
        break;

      case 'river':
        this.createNoiseLayer(ctx, bus, brown, 'bandpass', 380, 0.9, 0.42, 0.18, 120);
        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 920, 1.1, 0.18, 0.25, 220);
        this.scheduleLoop(bus, 1800, 4200, () => this.playWaterDroplet(ctx, bus.gain, 0.06));
        break;

      case 'bamboo-breeze':
        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 1450, 1.6, 0.16, 0.14, 520);
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 240, 0.6, 0.22, 0.08, 60);
        this.scheduleLoop(bus, 3800, 7500, () => this.playBambooKnock(ctx, bus.gain, 0.05));
        break;

      case 'rain-eaves':
        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 1200, 0.55, 0.34);
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 420, 0.7, 0.22);
        this.scheduleLoop(bus, 600, 1700, () => this.playWaterDroplet(ctx, bus.gain, 0.055));
        break;

      case 'snow-wind':
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 220, 0.7, 0.5, 0.07, 90);
        this.createNoiseLayer(ctx, bus, pink, 'highpass', 1600, 0.9, 0.07, 0.11, 320);
        break;

      case 'frontier-wind':
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 380, 0.9, 0.62, 0.08, 180);
        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 460, 2.8, 0.2, 0.12, 200);
        break;

      case 'distant-drums':
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 210, 0.6, 0.28, 0.07, 50);
        this.scheduleLoop(bus, 2800, 4800, () => this.playDistantDrum(ctx, bus.gain, 0.14));
        break;

      case 'temple-bell':
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 240, 0.6, 0.22, 0.06, 55);
        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 950, 1.4, 0.06, 0.09, 180);
        this.playTempleBellShimmer(ctx, bus.gain, 0.1);
        this.scheduleLoop(bus, 8500, 14000, () => this.playTempleBellShimmer(ctx, bus.gain, 0.09));
        break;

      case 'city-dusk':
        this.createNoiseLayer(ctx, bus, brown, 'lowpass', 280, 0.7, 0.42, 0.06, 65);
        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 620, 1.2, 0.09, 0.1, 140);
        break;

      case 'dawn-harbor': {
        const layer = this.createNoiseLayer(ctx, bus, brown, 'lowpass', 340, 0.8, 0.36);
        const swellLfo = ctx.createOscillator();
        swellLfo.type = 'sine';
        swellLfo.frequency.value = 0.13;
        const swellGain = ctx.createGain();
        swellGain.gain.value = 0.14;
        swellLfo.connect(swellGain);
        swellGain.connect(layer.gain.gain);
        swellLfo.start();
        bus.sources.push(swellLfo);
        bus.nodes.push(swellLfo, swellGain);

        this.createNoiseLayer(ctx, bus, pink, 'bandpass', 1100, 1.0, 0.08, 0.08, 260);
        break;
      }
    }
  }

  private scheduleLoop(bus: AmbientBus, minMs: number, maxMs: number, fn: () => void): void {
    const step = () => {
      if (bus.stopped || this.disposed) return;
      if (!this.paused && this.ctx?.state === 'running') {
        try {
          fn();
        } catch {
          // Guard against Web Audio transient errors
        }
      }
      const id = window.setTimeout(step, randRange(minMs, maxMs));
      bus.timers.push(id);
    };
    const first = window.setTimeout(step, randRange(800, 2200));
    bus.timers.push(first);
  }

  private playWaterDroplet(ctx: AudioContext, dest: AudioNode, level: number): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const startFreq = randRange(750, 1400);
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 1.45, now + 0.07);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(level, now + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    osc.connect(env);
    env.connect(dest);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  private playBambooKnock(ctx: AudioContext, dest: AudioNode, level: number): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const freq = randRange(290, 420);
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.85, now + 0.08);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq * 1.6;
    bp.Q.value = 3.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(level, now + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    osc.connect(bp);
    bp.connect(env);
    env.connect(dest);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  private playDistantDrum(ctx: AudioContext, dest: AudioNode, level: number): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(84, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.55);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(level, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);

    osc.connect(env);
    env.connect(dest);
    osc.start(now);
    osc.stop(now + 1.3);
  }

  private playTempleBellShimmer(ctx: AudioContext, dest: AudioNode, level: number): void {
    const now = ctx.currentTime;
    const base = 174.61; // warm low F3
    const partials = [
      { ratio: 1.0, amp: 1.0, decay: 6.5 },
      { ratio: 2.0, amp: 0.3, decay: 4.2 },
      { ratio: 2.76, amp: 0.15, decay: 2.8 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = base * p.ratio;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(level * p.amp, now + 0.06);
      env.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);
      osc.connect(env);
      env.connect(dest);
      osc.start(now);
      osc.stop(now + p.decay + 0.1);
    }
  }

  private fadeOutBus(bus: AmbientBus, fadeSec: number): void {
    if (bus.stopped) return;
    bus.stopped = true;
    this.fadingBuses.add(bus);

    bus.timers.forEach((id) => window.clearTimeout(id));
    bus.timers = [];

    if (this.ctx) {
      const now = this.ctx.currentTime;
      const g = bus.gain.gain;
      try {
        g.cancelScheduledValues(now);
        g.setValueAtTime(Math.max(0.0001, g.value), now);
        g.linearRampToValueAtTime(0.0001, now + fadeSec);
      } catch {
        // Ignore closed context
      }
    }

    bus.cleanupTimerId = window.setTimeout(() => {
      this.cleanupBus(bus);
      this.fadingBuses.delete(bus);
    }, Math.ceil((fadeSec + 0.5) * 1000));
  }

  private cleanupBus(bus: AmbientBus): void {
    bus.timers.forEach((id) => window.clearTimeout(id));
    bus.timers = [];
    if (bus.cleanupTimerId !== null) {
      window.clearTimeout(bus.cleanupTimerId);
      bus.cleanupTimerId = null;
    }
    bus.sources.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
    });
    bus.nodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // Already disconnected
      }
    });
    bus.sources = [];
    bus.nodes = [];
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.masterGain && !this.paused) {
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, this.volume), this.ctx.currentTime, 0.08);
    }
  }

  pause(): void {
    this.paused = true;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    }
  }

  resume(): void {
    this.paused = false;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(Math.max(0.0001, this.volume), this.ctx.currentTime, 0.2);
      if (this.activePreset && !this.currentBus) {
        this.startPreset(this.activePreset, 2.0);
      }
    }
  }

  getActivePreset(): AmbientPreset | null {
    return this.activePreset;
  }

  dispose(): void {
    this.disposed = true;
    if (this.currentBus) {
      this.cleanupBus(this.currentBus);
      this.currentBus = null;
    }
    this.fadingBuses.forEach((b) => this.cleanupBus(b));
    this.fadingBuses.clear();
    try {
      this.masterGain?.disconnect();
    } catch {
      // Ignore
    }
    this.masterGain = null;
    this.pinkBuffer = null;
    this.brownBuffer = null;
    this.ctx = null;
  }
}
