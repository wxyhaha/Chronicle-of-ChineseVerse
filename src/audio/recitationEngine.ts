import type { PoemEntry } from '../types/poetic';

export interface RecitationCallbacks {
  onLineChange?: (index: number) => void;
  onLineProgress?: (lineIndex: number, progress: number) => void;
  onComplete?: () => void;
  onModeChange?: (mode: 'audio' | 'speech' | 'timer') => void;
  onError?: (message: string) => void;
}

export interface NarrativeCallbacks {
  onProgress?: (paragraphIndex: number, paragraphProgress: number) => void;
  onComplete?: () => void;
  onError?: (msg: string) => void;
}

type RecitationMode = 'audio' | 'speech' | 'timer';

function estimateLineDurationMs(text: string, rate: number): number {
  const safeRate = Math.max(0.5, Math.min(2.0, rate));
  const cjkChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const puncts = (text.match(/[，。；：！？、—…]/g) ?? []).length;
  const otherChars = Math.max(0, text.trim().length - cjkChars - puncts);
  const baseMs = Math.max(900, cjkChars * 420 + puncts * 240 + otherChars * 110);
  return Math.round(baseMs / safeRate);
}

const PRELOAD_CACHE_LIMIT = 6

/**
 * Synchronized poem recitation engine with 3-tier priority:
 * 1. Real HTMLAudioElement playback when `poem.audioUrl` loads cleanly
 * 2. Browser Web Speech API (`speechSynthesis`) with best Mandarin voice
 * 3. Graceful timer-based line-by-line fallback when speech is unavailable/fails
 */
export class RecitationEngine {
  private poem: PoemEntry | null = null;
  private callbacks: RecitationCallbacks = {};
  private mode: RecitationMode = 'timer';
  private volume = 0.9;
  private rate = 0.85;
  private currentIndex = 0;
  private paused = false;
  private playing = false;
  private generation = 0; // Prevents stale callbacks from bleeding across poems

  // HTMLAudio state
  private audioEl: HTMLAudioElement | null = null;
  private rafId: number | null = null;
  private isNarrativeActive = false;
  private narrativeTimings: Array<{ startSec: number; endSec: number }> = [];
  private narrativeCallbacks: NarrativeCallbacks = {};
  private preloadedUrls: Set<string> = new Set();
  private preloadCache: Map<string, HTMLAudioElement> = new Map();

  /**
   * Bounded LRU metadata preload for upcoming poem recitation / narrative MP3s.
   */
  preloadAudio(url?: string): void {
    if (!url || typeof window === 'undefined') return
    if (this.preloadCache.has(url)) {
      const existing = this.preloadCache.get(url)!
      this.preloadCache.delete(url)
      this.preloadCache.set(url, existing)
      return
    }
    while (this.preloadCache.size >= PRELOAD_CACHE_LIMIT) {
      const oldestKey = this.preloadCache.keys().next().value
      if (oldestKey === undefined) break
      const oldest = this.preloadCache.get(oldestKey)
      this.preloadCache.delete(oldestKey)
      this.preloadedUrls.delete(oldestKey)
      if (oldest) {
        try {
          oldest.pause()
          oldest.src = ''
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    this.preloadedUrls.add(url)
    try {
      const audio = new Audio()
      audio.preload = 'metadata'
      audio.src = url
      this.preloadCache.set(url, audio)
    } catch {
      this.preloadedUrls.delete(url)
      // Ignore preload errors in restricted environments
    }
  }

  private acquireAudioElement(url: string): { audio: HTMLAudioElement; reused: boolean } {
    const cached = this.preloadCache.get(url)
    if (cached) {
      this.preloadCache.delete(url)
      this.preloadedUrls.delete(url)
      try {
        cached.onended = null
        cached.onerror = null
        cached.pause()
        cached.currentTime = 0
      } catch {
        // Ignore reset errors before playback
      }
      return { audio: cached, reused: true }
    }
    return { audio: new Audio(), reused: false }
  }

  canResumePoem(poemId: string): boolean {
    return this.paused && !this.isNarrativeActive && this.poem?.id === poemId
  }

  // Speech / Timer state
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private speakDelayTimerId: number | null = null;
  private timerId: number | null = null;
  private progressIntervalId: number | null = null;
  private lineStartTs = 0;
  private lineDurationMs = 2000;
  private lineElapsedBeforePauseMs = 0;

  isSpeechAvailable(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  }

  getMode(): RecitationMode {
    return this.mode;
  }

  getCurrentLineIndex(): number {
    return this.currentIndex;
  }

  private setMode(next: RecitationMode): void {
    if (this.mode !== next) {
      this.mode = next;
      this.callbacks.onModeChange?.(next);
    }
  }

  private pickBestMandarinVoice(): SpeechSynthesisVoice | null {
    if (!this.isSpeechAvailable()) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;

    const preferredHints = [
      'xiaoxiao', 'yunxi', 'yunjian', 'xiaoyi', 'tingting', 'meijia', 'sinji', 'natural', 'online',
    ];

    const scoreVoice = (v: SpeechSynthesisVoice): number => {
      const lang = v.lang.toLowerCase();
      const name = v.name.toLowerCase();
      let score = 0;
      if (lang === 'zh-cn' || lang === 'zh_cn') score += 100;
      else if (lang.startsWith('zh-hans') || lang === 'cmn-hans-cn') score += 90;
      else if (lang.startsWith('zh')) score += 60;
      else return -1;

      if (v.localService) score += 8;
      if (preferredHints.some((h) => name.includes(h))) score += 25;
      return score;
    };

    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -1;
    for (const v of voices) {
      const s = scoreVoice(v);
      if (s > bestScore) {
        bestScore = s;
        best = v;
      }
    }
    return best;
  }

  async play(poem: PoemEntry, callbacks: RecitationCallbacks = {}, startIndex = 0): Promise<void> {
    this.stop();
    this.poem = poem;
    this.callbacks = callbacks;
    this.playing = true;
    this.paused = false;
    this.currentIndex = Math.max(0, Math.min(startIndex, Math.max(0, poem.lines.length - 1)));
    const gen = ++this.generation;

    if (!poem.lines.length) {
      this.playing = false;
      this.callbacks.onComplete?.();
      return;
    }

    // Priority 1: HTMLAudioElement when audioUrl is provided
    if (poem.audioUrl) {
      const started = await this.tryPlayAudioUrl(poem, gen, this.currentIndex);
      if (gen !== this.generation || started) return;
    }

    // Priority 2: Web Speech API
    if (this.isSpeechAvailable()) {
      this.setMode('speech');
      this.playSpeechLine(this.currentIndex, gen);
      return;
    }

    // Priority 3: Timer-based fallback
    this.setMode('timer');
    this.playTimerLine(this.currentIndex, gen);
  }

  private tryPlayAudioUrl(poem: PoemEntry, gen: number, startIndex: number): Promise<boolean> {
    return new Promise((resolve) => {
      const { audio, reused } = this.acquireAudioElement(poem.audioUrl!);
      audio.preload = 'auto';
      audio.volume = this.volume;
      // Pre-rendered recitations are already paced calmly; map default 0.85 -> 1.0x native speed
      audio.playbackRate = Math.max(0.7, Math.min(1.45, this.rate / 0.85));
      if (!reused) {
        audio.src = poem.audioUrl!;
      }

      let settled = false;
      const fail = () => {
        if (settled) return;
        settled = true;
        cleanupListeners();
        try {
          audio.pause();
          audio.src = '';
        } catch {
          // Ignore
        }
        resolve(false);
      };

      const onCanPlay = () => {
        if (settled || gen !== this.generation) {
          fail();
          return;
        }
        settled = true;
        cleanupListeners();
        this.audioEl = audio;
        this.setMode('audio');

        const introSec = (poem as PoemEntry & { introDurationSec?: number }).introDurationSec ?? 0;
        const targetStart = poem.lines[startIndex]?.startSec;
        if (startIndex > 0 && typeof targetStart === 'number' && Number.isFinite(targetStart)) {
          try {
            audio.currentTime = Math.max(0, targetStart);
          } catch {
            // Ignore seek failure before metadata ready
          }
        } else if (startIndex === 0 && introSec > 0) {
          this.currentIndex = -1;
        }

        audio.onended = () => {
          if (gen !== this.generation) return;
          this.cancelRaf();
          this.playing = false;
          this.callbacks.onComplete?.();
        };

        audio.onerror = () => {
          if (gen !== this.generation) return;
          this.callbacks.onError?.('Audio playback failed, falling back to speech/timer.');
          this.cleanupAudioEl();
          if (this.isSpeechAvailable()) {
            this.setMode('speech');
            this.playSpeechLine(this.currentIndex, gen);
          } else {
            this.setMode('timer');
            this.playTimerLine(this.currentIndex, gen);
          }
        };

        audio.play().then(() => {
          if (gen !== this.generation) return;
          this.callbacks.onLineChange?.(this.currentIndex);
          this.startAudioSyncLoop(gen);
          resolve(true);
        }).catch(() => {
          this.cleanupAudioEl();
          resolve(false);
        });
      };

      const cleanupListeners = () => {
        audio.removeEventListener('canplay', onCanPlay);
        audio.removeEventListener('error', fail);
      };

      if (reused && audio.readyState >= 2) {
        onCanPlay();
        return;
      }

      audio.addEventListener('canplay', onCanPlay, { once: true });
      audio.addEventListener('error', fail, { once: true });
      if (!reused) {
        audio.load();
      }
    });
  }

  private startAudioSyncLoop(gen: number): void {
    this.cancelRaf();
    const tick = () => {
      if (gen !== this.generation || !this.audioEl || !this.poem) return;
      const lines = this.poem.lines;
      const t = this.audioEl.currentTime;
      const totalDur = Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
        ? this.audioEl.duration
        : lines.length * 3.5;

      let idx = 0;
      let start = 0;
      let end = totalDur;

      const introSec = (this.poem as PoemEntry & { introDurationSec?: number }).introDurationSec ?? 0;
      const firstLineStart = lines[0]?.startSec ?? introSec;

      if (introSec > 0 && t < firstLineStart) {
        idx = -1;
        start = 0;
        end = Math.max(0.05, firstLineStart);
      } else {
        const hasTimestamps = lines.some((l) => typeof l.startSec === 'number');
        if (hasTimestamps) {
          for (let i = 0; i < lines.length; i++) {
            const s = lines[i].startSec ?? (i / lines.length) * totalDur;
            const e = lines[i].endSec ?? lines[i + 1]?.startSec ?? totalDur;
            if (t >= s && t < e) {
              idx = i;
              start = s;
              end = e;
              break;
            }
            if (t >= s) {
              idx = i;
              start = s;
              end = e;
            }
          }
        } else {
          const seg = totalDur / Math.max(1, lines.length);
          idx = Math.min(lines.length - 1, Math.floor(t / seg));
          start = idx * seg;
          end = start + seg;
        }
      }

      if (idx !== this.currentIndex) {
        this.currentIndex = idx;
        this.callbacks.onLineChange?.(idx);
      }

      const progress = Math.max(0, Math.min(1, (t - start) / Math.max(0.05, end - start)));
      this.callbacks.onLineProgress?.(idx, progress);

      if (this.playing && !this.paused) {
        this.rafId = window.requestAnimationFrame(tick);
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private playSpeechLine(index: number, gen: number): void {
    if (gen !== this.generation || !this.poem) return;
    this.clearTimers();

    if (index >= this.poem.lines.length) {
      this.playing = false;
      this.callbacks.onComplete?.();
      return;
    }

    const line = this.poem.lines[index];
    this.currentIndex = index;
    this.callbacks.onLineChange?.(index);
    this.callbacks.onLineProgress?.(index, 0);

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {
      // Ignore cancel/resume errors
    }

    const text = line.text.trim();
    if (!text) {
      this.timerId = window.setTimeout(() => this.playSpeechLine(index + 1, gen), 450);
      return;
    }

    this.lineDurationMs = estimateLineDurationMs(text, this.rate);
    this.lineStartTs = performance.now();
    this.lineElapsedBeforePauseMs = 0;

    // Smooth visual progress estimate while SpeechSynthesis speaks
    this.progressIntervalId = window.setInterval(() => {
      if (gen !== this.generation || this.paused) return;
      const elapsed = performance.now() - this.lineStartTs + this.lineElapsedBeforePauseMs;
      const p = Math.min(0.96, elapsed / Math.max(200, this.lineDurationMs));
      this.callbacks.onLineProgress?.(index, p);
    }, 60);

    let utterance: SpeechSynthesisUtterance;
    try {
      utterance = new SpeechSynthesisUtterance(text);
    } catch {
      this.setMode('timer');
      this.playTimerLine(index, gen);
      return;
    }

    this.currentUtterance = utterance;
    const voice = this.pickBestMandarinVoice();
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'zh-CN';
    }
    utterance.rate = Math.max(0.5, Math.min(1.6, this.rate));
    utterance.pitch = 0.96;
    utterance.volume = Math.max(0, Math.min(1, this.volume));

    let finished = false;
    let speechActuallyStarted = false;
    let speakInvokedAt = performance.now();

    utterance.onstart = () => {
      if (gen !== this.generation) return;
      speechActuallyStarted = true;
      this.lineStartTs = performance.now();
    };

    const advance = () => {
      if (finished || gen !== this.generation) return;
      const elapsedSinceSpeak = performance.now() - speakInvokedAt;
      // If SpeechSynthesis silently swallows audio and fires onend almost immediately
      // (common in embedded webviews without a live speech backend), fall back cleanly
      // to calm timer-based highlighting instead of racing through the poem.
      if (!speechActuallyStarted && elapsedSinceSpeak < 260 && text.length >= 2) {
        finished = true;
        this.currentUtterance = null;
        this.clearTimers();
        this.callbacks.onError?.('Speech synthesis returned immediately without audio; using timer mode.');
        this.setMode('timer');
        this.playTimerLine(index, gen);
        return;
      }

      finished = true;
      this.currentUtterance = null;
      this.clearTimers();
      this.callbacks.onLineProgress?.(index, 1);
      // Gentle contemplative breath between lines
      this.timerId = window.setTimeout(() => {
        if (gen === this.generation && !this.paused && this.playing) {
          this.playSpeechLine(index + 1, gen);
        }
      }, 620);
    };

    utterance.onend = advance;
    utterance.onerror = (ev) => {
      if (finished || gen !== this.generation) return;
      // Ignore intentional cancellation
      if (ev.error === 'canceled' || ev.error === 'interrupted') return;
      finished = true;
      this.currentUtterance = null;
      this.clearTimers();
      this.callbacks.onError?.(`Speech error (${ev.error}), switching to timer mode.`);
      this.setMode('timer');
      this.playTimerLine(index, gen);
    };

    // Delay speak() briefly after cancel() so Chromium/Edge on Windows does not
    // silently swallow the newly queued utterance in the same tick.
    this.speakDelayTimerId = window.setTimeout(() => {
      this.speakDelayTimerId = null;
      if (finished || gen !== this.generation || this.paused || !this.playing) return;
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        // Re-pick voice in case voices loaded asynchronously after the initial call
        if (!utterance.voice) {
          const lateVoice = this.pickBestMandarinVoice();
          if (lateVoice) {
            utterance.voice = lateVoice;
            utterance.lang = lateVoice.lang;
          }
        }
        this.lineStartTs = performance.now();
        speakInvokedAt = this.lineStartTs;
        window.speechSynthesis.speak(utterance);
        // Safety net in case a browser silently swallows speechSynthesis.onend
        this.timerId = window.setTimeout(() => {
          if (
            !finished &&
            gen === this.generation &&
            !this.paused &&
            this.playing &&
            this.currentUtterance === utterance
          ) {
            if (!window.speechSynthesis.speaking) {
              advance();
            }
          }
        }, this.lineDurationMs + 2800);
      } catch {
        this.currentUtterance = null;
        this.clearTimers();
        this.setMode('timer');
        this.playTimerLine(index, gen);
      }
    }, 65);
  }

  private playTimerLine(index: number, gen: number, resumeElapsedMs = 0): void {
    if (gen !== this.generation || !this.poem) return;
    this.clearTimers();

    if (index >= this.poem.lines.length) {
      this.playing = false;
      this.callbacks.onComplete?.();
      return;
    }

    const line = this.poem.lines[index];
    this.currentIndex = index;
    if (resumeElapsedMs === 0) {
      this.callbacks.onLineChange?.(index);
    }

    this.lineDurationMs = estimateLineDurationMs(line.text, this.rate);
    this.lineStartTs = performance.now();
    this.lineElapsedBeforePauseMs = resumeElapsedMs;

    const remainingMs = Math.max(120, this.lineDurationMs - resumeElapsedMs);

    this.progressIntervalId = window.setInterval(() => {
      if (gen !== this.generation || this.paused) return;
      const elapsed = performance.now() - this.lineStartTs + this.lineElapsedBeforePauseMs;
      const p = Math.min(1, elapsed / Math.max(200, this.lineDurationMs));
      this.callbacks.onLineProgress?.(index, p);
    }, 50);

    this.timerId = window.setTimeout(() => {
      if (gen !== this.generation || this.paused || !this.playing) return;
      this.clearTimers();
      this.callbacks.onLineProgress?.(index, 1);
      this.timerId = window.setTimeout(() => {
        if (gen === this.generation && !this.paused && this.playing) {
          this.playTimerLine(index + 1, gen);
        }
      }, 650);
    }, remainingMs);
  }

  /**
   * Play voiced historical background narration synced across paragraphs.
   * Stops any active poem recitation or previous narration first so tracks never overlap.
   * Returns true if audio started cleanly, or false if unavailable/failed.
   */
  playNarrative(
    audioUrl: string,
    paragraphTimings: Array<{ startSec: number; endSec: number }>,
    callbacks: NarrativeCallbacks = {},
  ): Promise<boolean> {
    this.stop();
    if (!audioUrl || typeof window === 'undefined') {
      return Promise.resolve(false);
    }

    this.poem = null;
    this.isNarrativeActive = true;
    this.narrativeTimings = paragraphTimings ?? [];
    this.narrativeCallbacks = callbacks;
    this.playing = true;
    this.paused = false;
    const gen = ++this.generation;

    return new Promise((resolve) => {
      const { audio, reused } = this.acquireAudioElement(audioUrl);
      audio.preload = 'auto';
      audio.volume = this.volume;
      audio.playbackRate = Math.max(0.7, Math.min(1.45, this.rate / 0.85));
      if (!reused) {
        audio.src = audioUrl;
      }

      let settled = false;
      const cleanupListeners = () => {
        audio.removeEventListener('canplay', onCanPlay);
        audio.removeEventListener('error', onLoadError);
      };

      const fail = (errMsg?: string) => {
        if (settled) return;
        settled = true;
        cleanupListeners();
        try {
          audio.pause();
          audio.src = '';
        } catch {
          // Ignore
        }
        if (gen === this.generation) {
          this.isNarrativeActive = false;
          this.playing = false;
          if (errMsg) {
            this.narrativeCallbacks.onError?.(errMsg);
          }
        }
        resolve(false);
      };

      const onLoadError = () => fail('Narrative audio failed to load.');

      const onCanPlay = () => {
        if (settled || gen !== this.generation) {
          fail();
          return;
        }
        settled = true;
        cleanupListeners();
        this.audioEl = audio;
        this.setMode('audio');

        audio.onended = () => {
          if (gen !== this.generation) return;
          this.cancelRaf();
          const lastIdx = Math.max(0, this.narrativeTimings.length - 1);
          this.narrativeCallbacks.onProgress?.(lastIdx, 1);
          this.playing = false;
          this.isNarrativeActive = false;
          this.narrativeCallbacks.onComplete?.();
        };

        audio.onerror = () => {
          if (gen !== this.generation) return;
          this.cancelRaf();
          this.cleanupAudioEl();
          this.playing = false;
          this.isNarrativeActive = false;
          this.narrativeCallbacks.onError?.('Narrative audio playback failed.');
        };

        audio.play().then(() => {
          if (gen !== this.generation) return;
          this.startNarrativeSyncLoop(gen);
          resolve(true);
        }).catch(() => {
          if (gen === this.generation) {
            this.cleanupAudioEl();
            this.playing = false;
            this.isNarrativeActive = false;
          }
          resolve(false);
        });
      };

      if (reused && audio.readyState >= 2) {
        onCanPlay();
        return;
      }

      audio.addEventListener('canplay', onCanPlay, { once: true });
      audio.addEventListener('error', onLoadError, { once: true });
      if (!reused) {
        audio.load();
      }
    });
  }

  private startNarrativeSyncLoop(gen: number): void {
    this.cancelRaf();
    const tick = () => {
      if (gen !== this.generation || !this.audioEl || !this.isNarrativeActive) return;

      const t = this.audioEl.currentTime;
      const timings = this.narrativeTimings;
      const totalDur = Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
        ? this.audioEl.duration
        : timings.length
          ? timings[timings.length - 1].endSec
          : 1;

      let paragraphIdx = -1;
      let paragraphProgress = 0;

      if (timings.length > 0) {
        const count = timings.length;
        let found = false;
        for (let i = 0; i < count; i++) {
          const seg = timings[i];
          const dur = Math.max(0.05, seg.endSec - seg.startSec);
          if (t < seg.startSec) {
            paragraphIdx = i;
            paragraphProgress = 0;
            found = true;
            break;
          }
          if (t >= seg.startSec && t < seg.endSec) {
            paragraphIdx = i;
            paragraphProgress = Math.max(0, Math.min(1, (t - seg.startSec) / dur));
            found = true;
            break;
          }
        }
        if (!found) {
          paragraphIdx = count - 1;
          paragraphProgress = 1;
        }
      } else {
        paragraphIdx = -1;
        paragraphProgress = Math.max(0, Math.min(1, t / Math.max(0.05, totalDur)));
      }

      this.narrativeCallbacks.onProgress?.(paragraphIdx, paragraphProgress);

      if (this.playing && !this.paused && this.isNarrativeActive) {
        this.rafId = window.requestAnimationFrame(tick);
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  pause(): void {
    if (!this.playing || this.paused) return;
    this.paused = true;

    if (this.mode === 'audio' && this.audioEl) {
      this.audioEl.pause();
      this.cancelRaf();
      return;
    }

    this.lineElapsedBeforePauseMs += Math.max(0, performance.now() - this.lineStartTs);
    this.clearTimers();

    if (this.mode === 'speech' && this.isSpeechAvailable()) {
      try {
        window.speechSynthesis.pause();
      } catch {
        // Ignore
      }
    }
  }

  resume(): void {
    if (!this.paused) return;
    if (this.isNarrativeActive && this.audioEl) {
      this.paused = false;
      this.playing = true;
      const gen = this.generation;
      this.audioEl.play().catch(() => {});
      this.startNarrativeSyncLoop(gen);
      return;
    }
    if (!this.poem) return;
    this.paused = false;
    this.playing = true;
    const gen = this.generation;

    if (this.mode === 'audio' && this.audioEl) {
      this.audioEl.play().catch(() => {});
      this.startAudioSyncLoop(gen);
      return;
    }

    if (this.mode === 'speech' && this.isSpeechAvailable()) {
      try {
        if (window.speechSynthesis.paused) {
          this.lineStartTs = performance.now();
          window.speechSynthesis.resume();
          this.progressIntervalId = window.setInterval(() => {
            if (gen !== this.generation || this.paused) return;
            const elapsed = performance.now() - this.lineStartTs + this.lineElapsedBeforePauseMs;
            const p = Math.min(0.96, elapsed / Math.max(200, this.lineDurationMs));
            this.callbacks.onLineProgress?.(this.currentIndex, p);
          }, 60);
          return;
        }
      } catch {
        // Fall through to re-speaking current line
      }
      this.playSpeechLine(this.currentIndex, gen);
      return;
    }

    this.playTimerLine(this.currentIndex, gen, this.lineElapsedBeforePauseMs);
  }

  stop(): void {
    this.generation++;
    this.playing = false;
    this.paused = false;
    this.isNarrativeActive = false;
    this.narrativeCallbacks = {};
    this.currentUtterance = null;
    this.clearTimers();
    this.cancelRaf();
    this.cleanupAudioEl();

    if (this.isSpeechAvailable()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  jumpToLine(index: number): void {
    if (!this.poem || !this.poem.lines.length) return;
    const clamped = Math.max(0, Math.min(index, this.poem.lines.length - 1));
    this.currentIndex = clamped;

    if (this.mode === 'audio' && this.audioEl) {
      const targetStart = this.poem.lines[clamped].startSec;
      if (typeof targetStart === 'number' && Number.isFinite(targetStart)) {
        this.audioEl.currentTime = Math.max(0, targetStart);
      } else if (Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
        this.audioEl.currentTime = (clamped / this.poem.lines.length) * this.audioEl.duration;
      }
      this.callbacks.onLineChange?.(clamped);
      this.callbacks.onLineProgress?.(clamped, 0);
      return;
    }

    const gen = ++this.generation;
    this.clearTimers();
    if (this.isSpeechAvailable()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }

    if (!this.playing) {
      this.callbacks.onLineChange?.(clamped);
      this.callbacks.onLineProgress?.(clamped, 0);
      return;
    }

    this.paused = false;
    if (this.mode === 'speech' && this.isSpeechAvailable()) {
      this.playSpeechLine(clamped, gen);
    } else {
      this.playTimerLine(clamped, gen);
    }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.audioEl) {
      this.audioEl.volume = this.volume;
    }
  }

  setRate(r: number): void {
    this.rate = Math.max(0.5, Math.min(1.6, r));
    if (this.audioEl) {
      this.audioEl.playbackRate = Math.max(0.7, Math.min(1.45, this.rate / 0.85));
    }
  }

  private clearTimers(): void {
    if (this.speakDelayTimerId !== null) {
      window.clearTimeout(this.speakDelayTimerId);
      this.speakDelayTimerId = null;
    }
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.progressIntervalId !== null) {
      window.clearInterval(this.progressIntervalId);
      this.progressIntervalId = null;
    }
  }

  private cancelRaf(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private cleanupAudioEl(): void {
    if (this.audioEl) {
      try {
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.pause();
        this.audioEl.src = '';
      } catch {
        // Ignore
      }
      this.audioEl = null;
    }
  }

  dispose(): void {
    this.stop();
    this.preloadCache.forEach((audio) => {
      try {
        audio.src = '';
      } catch {
        // Ignore
      }
    });
    this.preloadCache.clear();
    this.preloadedUrls.clear();
    this.poem = null;
    this.callbacks = {};
  }
}
