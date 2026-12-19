import type { MusicPreset } from '../types/poetic';

interface NoteSchedule {
  intervalMinMs: number;
  intervalMaxMs: number;
  playNote: (ctx: AudioContext, bus: GainNode, wetSend: GainNode, step: number) => void;
}

interface EraBus {
  preset: MusicPreset;
  gain: GainNode;
  wetSend: GainNode;
  timerId: number | null;
  cleanupTimerId: number | null;
  activeNodes: Set<AudioNode>;
  stopped: boolean;
  step: number;
}

// D/C/G/A/E/F pentatonic frequencies in Hz
const FREQ = {
  C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98.0, A2: 110.0,
  C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0,
  D6: 1174.66, E6: 1318.51, G6: 1567.98, A6: 1760.0,
} as const;

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Procedural Chinese pentatonic music generator built on Web Audio API.
 * Features warm envelope shaping, low-pass filtering, subtle feedback-delay
 * acoustic resonance, and smooth 5–7s crossfades between era presets.
 */
export class MusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private reverbInput: GainNode | null = null;
  private currentBus: EraBus | null = null;
  private fadingBuses: Set<EraBus> = new Set();
  private noiseBuffer: AudioBuffer | null = null;

  private volume = 0.45;
  private paused = false;
  private activePreset: MusicPreset | null = null;
  private disposed = false;

  attachContext(ctx: AudioContext): void {
    if (this.disposed) return;
    if (this.ctx === ctx && this.masterGain) return;

    this.ctx = ctx;

    // Gentle master low-pass to prevent any digital harshness
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3200;
    filter.Q.value = 0.5;

    const master = ctx.createGain();
    master.gain.value = this.paused ? 0.0001 : Math.max(0.0001, this.volume);

    filter.connect(master);
    master.connect(ctx.destination);

    this.masterFilter = filter;
    this.masterGain = master;

    this.buildReverbNetwork(ctx, filter);
    this.noiseBuffer = this.createSoftNoiseBuffer(ctx, 1.5);

    // If a preset was requested before context attached, start it now
    if (this.activePreset && !this.currentBus && !this.paused) {
      this.startPreset(this.activePreset, 2.0);
    }
  }

  /**
   * Cross-fed feedback delay network giving a warm hall / courtyard resonance
   * without external impulse response files.
   */
  private buildReverbNetwork(ctx: AudioContext, destination: AudioNode): void {
    const input = ctx.createGain();
    input.gain.value = 0.55;

    const wetOut = ctx.createGain();
    wetOut.gain.value = 0.42;

    const delayL = ctx.createDelay(2.0);
    const delayR = ctx.createDelay(2.0);
    delayL.delayTime.value = 0.37;
    delayR.delayTime.value = 0.53;

    const dampL = ctx.createBiquadFilter();
    const dampR = ctx.createBiquadFilter();
    dampL.type = 'lowpass';
    dampR.type = 'lowpass';
    dampL.frequency.value = 1800;
    dampR.frequency.value = 1450;

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.46;
    fbR.gain.value = 0.44;

    input.connect(delayL);
    input.connect(delayR);

    delayL.connect(dampL);
    delayR.connect(dampR);

    // Cross-feed for wide gentle shimmer
    dampL.connect(fbL);
    fbL.connect(delayR);
    dampR.connect(fbR);
    fbR.connect(delayL);

    dampL.connect(wetOut);
    dampR.connect(wetOut);

    if (typeof ctx.createStereoPanner === 'function') {
      const panL = ctx.createStereoPanner();
      const panR = ctx.createStereoPanner();
      panL.pan.value = -0.35;
      panR.pan.value = 0.35;
      dampL.connect(panL);
      dampR.connect(panR);
      panL.connect(wetOut);
      panR.connect(wetOut);
    }

    wetOut.connect(destination);
    this.reverbInput = input;
  }

  private createSoftNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.08 * white) / 1.08;
      data[i] = last * 1.8;
    }
    return buffer;
  }

  setPreset(preset: MusicPreset, crossfadeSec = 6.0): void {
    if (this.disposed) return;
    if (this.activePreset === preset && this.currentBus && !this.currentBus.stopped) {
      return;
    }
    this.activePreset = preset;

    if (!this.ctx || !this.masterFilter || !this.reverbInput) {
      return;
    }

    const fade = Math.max(0.5, Math.min(10, crossfadeSec));
    this.startPreset(preset, fade);
  }

  private startPreset(preset: MusicPreset, crossfadeSec: number): void {
    if (!this.ctx || !this.masterFilter || !this.reverbInput) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Fade out current bus gracefully
    if (this.currentBus) {
      this.fadeOutBus(this.currentBus, crossfadeSec);
      this.currentBus = null;
    }

    // Create new era bus
    const busGain = ctx.createGain();
    busGain.gain.setValueAtTime(0.0001, now);
    busGain.gain.linearRampToValueAtTime(1.0, now + crossfadeSec);

    const wetSend = ctx.createGain();
    wetSend.gain.value = this.getWetLevel(preset);

    busGain.connect(this.masterFilter);
    wetSend.connect(this.reverbInput);
    busGain.connect(wetSend);

    const bus: EraBus = {
      preset,
      gain: busGain,
      wetSend,
      timerId: null,
      cleanupTimerId: null,
      activeNodes: new Set(),
      stopped: false,
      step: 0,
    };

    this.currentBus = bus;
    const schedule = this.getScheduleForPreset(preset);

    const tick = () => {
      if (bus.stopped || this.disposed || !this.ctx) return;
      if (!this.paused && this.ctx.state === 'running') {
        try {
          schedule.playNote(this.ctx, bus.gain, bus.wetSend, bus.step++);
        } catch {
          // Guard against transient Web Audio scheduling errors
        }
      }
      const nextDelay = randRange(schedule.intervalMinMs, schedule.intervalMaxMs);
      bus.timerId = window.setTimeout(tick, nextDelay);
    };

    // Play the opening note almost immediately so the crossfade reveals the new mood
    bus.timerId = window.setTimeout(tick, 180);
  }

  private fadeOutBus(bus: EraBus, fadeSec: number): void {
    if (bus.stopped) return;
    bus.stopped = true;
    this.fadingBuses.add(bus);

    if (bus.timerId !== null) {
      window.clearTimeout(bus.timerId);
      bus.timerId = null;
    }

    if (this.ctx) {
      const now = this.ctx.currentTime;
      const g = bus.gain.gain;
      try {
        g.cancelScheduledValues(now);
        g.setValueAtTime(Math.max(0.0001, g.value), now);
        g.linearRampToValueAtTime(0.0001, now + fadeSec);
      } catch {
        // Ignore if context already closed
      }
    }

    bus.cleanupTimerId = window.setTimeout(() => {
      this.disconnectBus(bus);
      this.fadingBuses.delete(bus);
    }, Math.ceil((fadeSec + 0.8) * 1000));
  }

  private disconnectBus(bus: EraBus): void {
    if (bus.timerId !== null) {
      window.clearTimeout(bus.timerId);
      bus.timerId = null;
    }
    if (bus.cleanupTimerId !== null) {
      window.clearTimeout(bus.cleanupTimerId);
      bus.cleanupTimerId = null;
    }
    bus.activeNodes.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    });
    bus.activeNodes.clear();
    try {
      bus.gain.disconnect();
      bus.wetSend.disconnect();
    } catch {
      // Already disconnected
    }
  }

  private getWetLevel(preset: MusicPreset): number {
    switch (preset) {
      case 'bianzhong':
      case 'wei-jin':
        return 0.65;
      case 'song':
      case 'yuan':
        return 0.58;
      case 'sui-tang':
      case 'modern':
        return 0.45;
      default:
        return 0.48;
    }
  }

  private getScheduleForPreset(preset: MusicPreset): NoteSchedule {
    switch (preset) {
      case 'bianzhong':
        // Ancient bronze bells: solemn D-pentatonic harmonics, generous silence
        return {
          intervalMinMs: 3600,
          intervalMaxMs: 5600,
          playNote: (ctx, bus, _wet, step) => {
            const notes = [FREQ.D3, FREQ.E3, FREQ.G3, FREQ.A3, FREQ.B3, FREQ.D4, FREQ.A4];
            const freq = step % 4 === 0 ? pick([FREQ.D3, FREQ.A3, FREQ.G3]) : pick(notes);
            this.playBronzeBell(ctx, bus, freq, 5.2, 0.22);
          },
        };

      case 'qin-han':
        // Deep frame drum pulse & low solemn guqin plucks
        return {
          intervalMinMs: 2200,
          intervalMaxMs: 3600,
          playNote: (ctx, bus, _wet, step) => {
            if (step % 3 === 0) {
              this.playFrameDrum(ctx, bus, 0.22);
            }
            const lowQin = [FREQ.C3, FREQ.D3, FREQ.G3, FREQ.A3, FREQ.C4, FREQ.D4];
            this.playQinPluck(ctx, bus, pick(lowQin), 3.4, 0.2, true);
          },
        };

      case 'wei-jin':
        // Airy high harmonics (guqin fan-yin + faint xiao breath), contemplative
        return {
          intervalMinMs: 2800,
          intervalMaxMs: 4600,
          playNote: (ctx, bus) => {
            const harmonics = [FREQ.A4, FREQ.B4, FREQ.D5, FREQ.E5, FREQ.G5, FREQ.A5];
            const freq = pick(harmonics);
            this.playAiryHarmonic(ctx, bus, freq, 4.2, 0.14);
            if (Math.random() > 0.55) {
              this.playAiryHarmonic(ctx, bus, freq * 0.5, 5.0, 0.08);
            }
          },
        };

      case 'sui-tang':
        // Bright open pentatonic arpeggios, graceful silk-string vitality
        return {
          intervalMinMs: 1100,
          intervalMaxMs: 2000,
          playNote: (ctx, bus, _wet, step) => {
            const phrase = [FREQ.D4, FREQ.E4, FREQ.G4, FREQ.A4, FREQ.B4, FREQ.D5, FREQ.E5];
            const baseIdx = step % 5 === 0 ? 0 : Math.floor(Math.random() * 4);
            const count = Math.random() > 0.45 ? 3 : 2;
            for (let i = 0; i < count; i++) {
              const freq = phrase[Math.min(phrase.length - 1, baseIdx + i)];
              this.playSilkPluck(ctx, bus, freq, i * 0.19, 2.2, 0.15 - i * 0.02);
            }
            if (step % 4 === 0) {
              this.playWarmSine(ctx, bus, pick([FREQ.D3, FREQ.A3, FREQ.G3]), 3.8, 0.11);
            }
          },
        };

      case 'song':
        // Delicate sparse rain-like guqin plucks with intimate stillness
        return {
          intervalMinMs: 2400,
          intervalMaxMs: 4200,
          playNote: (ctx, bus) => {
            const notes = [FREQ.F4, FREQ.G4, FREQ.A4, FREQ.C5, FREQ.D5, FREQ.F5, FREQ.C4];
            const f1 = pick(notes);
            this.playQinPluck(ctx, bus, f1, 2.8, 0.15, Math.random() > 0.6);
            if (Math.random() > 0.65) {
              window.setTimeout(() => {
                if (this.ctx && !this.paused && !this.disposed) {
                  this.playQinPluck(this.ctx, bus, pick(notes), 2.3, 0.1, false);
                }
              }, randRange(380, 680));
            }
          },
        };

      case 'yuan':
        // Hollow wide fifths + sparse mournful upper tone
        return {
          intervalMinMs: 3400,
          intervalMaxMs: 5200,
          playNote: (ctx, bus, _wet, step) => {
            const root = step % 2 === 0 ? FREQ.D3 : FREQ.C3;
            this.playHollowDroneFifth(ctx, bus, root, 5.2, 0.11);
            if (Math.random() > 0.3) {
              const upper = [FREQ.A4, FREQ.C5, FREQ.D5, FREQ.E5, FREQ.G4];
              this.playAiryHarmonic(ctx, bus, pick(upper), 3.6, 0.12);
            }
          },
        };

      case 'ming':
        // Measured, poised plucked strings in warm G-pentatonic
        return {
          intervalMinMs: 1700,
          intervalMaxMs: 2900,
          playNote: (ctx, bus, _wet, step) => {
            const scale = [FREQ.G3, FREQ.A3, FREQ.B3, FREQ.D4, FREQ.E4, FREQ.G4, FREQ.A4, FREQ.B4];
            const freq = scale[(step * 2 + Math.floor(Math.random() * 2)) % scale.length];
            this.playSilkPluck(ctx, bus, freq, 0, 2.8, 0.16);
            if (step % 3 === 0) {
              this.playWarmSine(ctx, bus, FREQ.G3, 3.6, 0.09);
            }
          },
        };

      case 'qing':
        // Soft refined evening chamber plucks, gentle nostalgic E-pentatonic
        return {
          intervalMinMs: 2000,
          intervalMaxMs: 3300,
          playNote: (ctx, bus, _wet, step) => {
            const scale = [FREQ.E3, FREQ.G3, FREQ.A3, FREQ.B3, FREQ.D4, FREQ.E4, FREQ.G4, FREQ.A4];
            const freq = pick(scale);
            this.playQinPluck(ctx, bus, freq, 3.1, 0.15, true);
            if (step % 2 === 0) {
              this.playWarmSine(ctx, bus, pick([FREQ.E3, FREQ.B3, FREQ.A3]), 3.5, 0.09);
            }
          },
        };

      case 'modern':
        // Warm felt-piano-like sine+triangle chords
        return {
          intervalMinMs: 3800,
          intervalMaxMs: 5600,
          playNote: (ctx, bus, _wet, step) => {
            const chords = [
              [FREQ.C3, FREQ.G3, FREQ.D4, FREQ.E4],
              [FREQ.A2, FREQ.E3, FREQ.B3, FREQ.C4],
              [FREQ.F2, FREQ.C3, FREQ.G3, FREQ.A3],
              [FREQ.G2, FREQ.D3, FREQ.A3, FREQ.B3],
            ];
            const chord = chords[step % chords.length];
            chord.forEach((f, idx) => {
              this.playFeltPianoNote(ctx, bus, f, idx * 0.14, 4.6, 0.09);
            });
          },
        };
    }
  }

  private playBronzeBell(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    duration: number,
    gainLevel: number,
  ): void {
    const now = ctx.currentTime;
    const partials = [
      { ratio: 1.0, amp: 1.0, decay: duration },
      { ratio: 1.5, amp: 0.25, decay: duration * 0.7 },
      { ratio: 2.756, amp: 0.16, decay: duration * 0.45 },
      { ratio: 2.01, amp: 0.22, decay: duration * 0.6 },
    ];

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1900, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + duration);
    filter.connect(dest);

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * p.ratio;

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gainLevel * p.amp, now + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

      osc.connect(env);
      env.connect(filter);
      osc.start(now);
      osc.stop(now + p.decay + 0.08);
    }
  }

  private playFrameDrum(ctx: AudioContext, dest: AudioNode, gainLevel: number): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.42);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainLevel, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

    osc.connect(env);
    env.connect(dest);
    osc.start(now);
    osc.stop(now + 1.05);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, now);
      nEnv.gain.linearRampToValueAtTime(gainLevel * 0.35, now + 0.01);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      src.connect(lp);
      lp.connect(nEnv);
      nEnv.connect(dest);
      src.start(now);
      src.stop(now + 0.3);
    }
  }

  private playQinPluck(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    duration: number,
    gainLevel: number,
    withSlide: boolean,
  ): void {
    const now = ctx.currentTime;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc2.type = 'sine';

    if (withSlide) {
      osc1.frequency.setValueAtTime(freq * 0.975, now);
      osc1.frequency.exponentialRampToValueAtTime(freq, now + 0.14);
      osc2.frequency.setValueAtTime(freq * 1.95, now);
      osc2.frequency.exponentialRampToValueAtTime(freq * 2, now + 0.14);
    } else {
      osc1.frequency.value = freq;
      osc2.frequency.value = freq * 2;
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4.2, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 1.3), now + duration * 0.8);

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(gainLevel, now + 0.018);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now);
    g2.gain.linearRampToValueAtTime(gainLevel * 0.28, now + 0.015);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.65);

    osc1.connect(g1);
    osc2.connect(g2);
    g1.connect(filter);
    g2.connect(filter);
    filter.connect(dest);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.08);
    osc2.stop(now + duration + 0.08);
  }

  private playSilkPluck(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    delaySec: number,
    duration: number,
    gainLevel: number,
  ): void {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;

    const overtone = ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.value = freq * 2.002;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(2800, freq * 5), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(300, freq * 1.5), start + duration * 0.75);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gainLevel, start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    const oEnv = ctx.createGain();
    oEnv.gain.setValueAtTime(0.0001, start);
    oEnv.gain.linearRampToValueAtTime(gainLevel * 0.24, start + 0.01);
    oEnv.gain.exponentialRampToValueAtTime(0.0001, start + duration * 0.55);

    osc.connect(env);
    overtone.connect(oEnv);
    env.connect(filter);
    oEnv.connect(filter);
    filter.connect(dest);

    osc.start(start);
    overtone.start(start);
    osc.stop(start + duration + 0.08);
    overtone.stop(start + duration + 0.08);
  }

  private playAiryHarmonic(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    duration: number,
    gainLevel: number,
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainLevel, now + 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.08);
  }

  private playHollowDroneFifth(
    ctx: AudioContext,
    dest: AudioNode,
    rootFreq: number,
    duration: number,
    gainLevel: number,
  ): void {
    const now = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 680;
    filter.connect(dest);

    [rootFreq, rootFreq * 1.498].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.value = f;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gainLevel * (idx === 0 ? 1 : 0.72), now + 1.4);
      env.gain.linearRampToValueAtTime(gainLevel * 0.55, now + duration * 0.65);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(env);
      env.connect(filter);
      osc.start(now);
      osc.stop(now + duration + 0.1);
    });
  }

  private playWarmSine(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    duration: number,
    gainLevel: number,
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainLevel, now + 0.4);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.08);
  }

  private playFeltPianoNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    delaySec: number,
    duration: number,
    gainLevel: number,
  ): void {
    const start = ctx.currentTime + delaySec;
    const sine = ctx.createOscillator();
    const tri = ctx.createOscillator();
    sine.type = 'sine';
    tri.type = 'triangle';
    sine.frequency.value = freq;
    tri.frequency.value = freq;
    tri.detune.value = 3; // subtle warm felt detune

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, start);
    filter.frequency.exponentialRampToValueAtTime(340, start + duration);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gainLevel, start + 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    const triGain = ctx.createGain();
    triGain.gain.value = 0.25;

    sine.connect(env);
    tri.connect(triGain);
    triGain.connect(env);
    env.connect(filter);
    filter.connect(dest);

    sine.start(start);
    tri.start(start);
    sine.stop(start + duration + 0.1);
    tri.stop(start + duration + 0.1);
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
        this.startPreset(this.activePreset, 2.5);
      }
    }
  }

  getActivePreset(): MusicPreset | null {
    return this.activePreset;
  }

  dispose(): void {
    this.disposed = true;
    if (this.currentBus) {
      this.disconnectBus(this.currentBus);
      this.currentBus = null;
    }
    this.fadingBuses.forEach((b) => this.disconnectBus(b));
    this.fadingBuses.clear();
    try {
      this.masterFilter?.disconnect();
      this.masterGain?.disconnect();
      this.reverbInput?.disconnect();
    } catch {
      // Ignore cleanup errors
    }
    this.masterFilter = null;
    this.masterGain = null;
    this.reverbInput = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }
}
