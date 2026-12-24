import type {
  AmbientPreset,
  AudioStatus,
  AudioVolumes,
  MusicPreset,
  PoemEntry,
} from '../types/poetic';
import { AmbientEngine } from './ambientEngine';
import { MusicEngine } from './musicEngine';
import {
  RecitationEngine,
  type NarrativeCallbacks,
  type RecitationCallbacks,
} from './recitationEngine';

/**
 * Unified audio coordinator managing:
 * - Lazy AudioContext creation & safe unlock on first user gesture
 * - Era procedural music (MusicEngine) with smooth crossfades
 * - Environmental soundscapes (AmbientEngine) with smooth crossfades
 * - Synchronized poem recitation (RecitationEngine) with 3-tier fallback
 * - Independent per-track volume & mute controls
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private readonly music = new MusicEngine();
  private readonly ambient = new AmbientEngine();
  private readonly recitation = new RecitationEngine();

  private volumes: AudioVolumes = {
    recitation: 0.9,
    music: 0.45,
    ambient: 0.3,
  };
  private muted = false;
  private unlocked = false;
  private lastError: string | undefined;

  constructor(initialVolumes?: Partial<AudioVolumes>) {
    if (initialVolumes) {
      this.volumes = { ...this.volumes, ...initialVolumes };
    }
    this.applyVolumes();
  }

  /**
   * Lazily create and resume the shared AudioContext on user interaction.
   * Safe against browser autoplay restrictions (never throws unhandled errors).
   */
  async unlock(): Promise<boolean> {
    if (typeof window === 'undefined') return false;

    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          this.lastError = 'Web Audio API is not supported in this browser.';
          return false;
        }
        this.ctx = new AudioCtx();
        this.music.attachContext(this.ctx);
        this.ambient.attachContext(this.ctx);
      }

      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      this.unlocked = this.ctx.state === 'running';
      if (this.unlocked) {
        this.lastError = undefined;
      }
      return this.unlocked;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Unable to unlock audio context.';
      return false;
    }
  }

  transitionToScene(
    musicPreset: MusicPreset,
    ambientPreset: AmbientPreset,
    crossfadeSec?: number,
    musicUrl?: string,
  ): void {
    const musicFade = crossfadeSec ?? 6.0;
    const ambientFade = crossfadeSec !== undefined ? Math.max(2.0, crossfadeSec * 0.6) : 3.5;

    this.music.setPreset(musicPreset, musicFade, musicUrl);
    this.ambient.setPreset(ambientPreset, ambientFade);
  }

  preloadPoemAudio(url?: string): void {
    this.recitation.preloadAudio(url);
  }

  preloadAudio(url?: string): void {
    this.recitation.preloadAudio(url);
  }

  async playNarrative(
    audioUrl: string,
    paragraphTimings: Array<{ startSec: number; endSec: number }>,
    callbacks: NarrativeCallbacks = {},
  ): Promise<boolean> {
    await this.unlock();
    this.applyVolumes();
    return this.recitation.playNarrative(audioUrl, paragraphTimings, {
      ...callbacks,
      onError: (msg) => {
        this.lastError = msg;
        callbacks.onError?.(msg);
      },
    });
  }

  async playPoem(
    poem: PoemEntry,
    callbacks: RecitationCallbacks = {},
    startIndex = 0,
  ): Promise<void> {
    await this.unlock();
    this.applyVolumes();
    await this.recitation.play(
      poem,
      {
        ...callbacks,
        onError: (msg) => {
          this.lastError = msg;
          callbacks.onError?.(msg);
        },
      },
      startIndex,
    );
  }

  pauseAll(): void {
    this.music.pause();
    this.ambient.pause();
    this.recitation.pause();
  }

  resumeAll(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.music.resume();
    this.ambient.resume();
    this.recitation.resume();
  }

  stopRecitation(): void {
    this.recitation.stop();
  }

  canResumePoem(poemId: string): boolean {
    return this.recitation.canResumePoem(poemId);
  }

  jumpToLine(index: number): void {
    this.recitation.jumpToLine(index);
  }

  setVolumes(volumes: Partial<AudioVolumes>): void {
    this.volumes = {
      recitation: volumes.recitation !== undefined ? clamp01(volumes.recitation) : this.volumes.recitation,
      music: volumes.music !== undefined ? clamp01(volumes.music) : this.volumes.music,
      ambient: volumes.ambient !== undefined ? clamp01(volumes.ambient) : this.volumes.ambient,
    };
    this.applyVolumes();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumes();
  }

  setSpeechRate(rate: number): void {
    this.recitation.setRate(rate);
  }

  private applyVolumes(): void {
    const scale = this.muted ? 0 : 1;
    this.music.setVolume(this.volumes.music * scale);
    this.ambient.setVolume(this.volumes.ambient * scale);
    this.recitation.setVolume(this.volumes.recitation * scale);
  }

  getStatus(): AudioStatus {
    return {
      unlocked: this.unlocked && this.ctx?.state === 'running',
      recitationAvailable: this.recitation.isSpeechAvailable(),
      recitationMode: this.recitation.getMode(),
      activeEraMusic: this.music.getActivePreset(),
      activeAmbient: this.ambient.getActivePreset(),
      error: this.lastError,
    };
  }

  dispose(): void {
    this.recitation.dispose();
    this.music.dispose();
    this.ambient.dispose();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.unlocked = false;
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
