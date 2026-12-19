<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import type {
  AudioStatus,
  AudioVolumes,
  EraDefinition,
  EraId,
  EraPalette,
  PlaybackPhase,
  PlayerSettings,
} from './types/poetic';
import { ALL_NODES, ERAS, getEraById, getEraStartNodeIndex } from './data';
import { AudioManager } from './audio/audioManager';
import { getTransitionConfig } from './visuals/transitions';
import InkCanvas from './components/InkCanvas.vue';
import ChapterTransition from './components/ChapterTransition.vue';
import IntroOverlay from './components/IntroOverlay.vue';
import StageContent from './components/StageContent.vue';
import TimelineBar from './components/TimelineBar.vue';
import ControlBar from './components/ControlBar.vue';

const STORAGE_KEY = 'poetic-china:settings:v1';

const DEFAULT_SETTINGS: PlayerSettings = {
  autoPlay: true,
  reducedMotion: false,
  speechRate: 0.85,
  volumes: {
    recitation: 0.9,
    music: 0.45,
    ambient: 0.3,
  },
  muted: false,
};

function loadSettings(): PlayerSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS, volumes: { ...DEFAULT_SETTINGS.volumes } };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        reducedMotion: false,
        volumes: { ...DEFAULT_SETTINGS.volumes },
      };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerSettings>;
    return {
      autoPlay: typeof parsed.autoPlay === 'boolean' ? parsed.autoPlay : DEFAULT_SETTINGS.autoPlay,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : false,
      speechRate:
        typeof parsed.speechRate === 'number'
          ? Math.max(0.6, Math.min(1.25, parsed.speechRate))
          : DEFAULT_SETTINGS.speechRate,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      volumes: {
        recitation: clamp01(parsed.volumes?.recitation ?? DEFAULT_SETTINGS.volumes.recitation),
        music: clamp01(parsed.volumes?.music ?? DEFAULT_SETTINGS.volumes.music),
        ambient: clamp01(parsed.volumes?.ambient ?? DEFAULT_SETTINGS.volumes.ambient),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, volumes: { ...DEFAULT_SETTINGS.volumes } };
  }
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

const settings = reactive<PlayerSettings>(loadSettings());

const hasEntered = ref(false);
const activeNodeIndex = ref(0);
const activePoemIndex = ref(0);
const phase = ref<PlaybackPhase>('intro');
const activeLineIndex = ref(-1);
const lineProgress = ref(0);
const isPlaying = ref(false);

const chapterVeilVisible = ref(false);
const chapterVeilEra = ref<EraDefinition | null>(null);

const controlsIdle = ref(false);

const inkCanvasRef = ref<InstanceType<typeof InkCanvas> | null>(null);
const controlBarRef = ref<InstanceType<typeof ControlBar> | null>(null);

const audioManager = new AudioManager(settings.volumes);
audioManager.setMuted(settings.muted);
audioManager.setSpeechRate(settings.speechRate);

const audioStatus = ref<AudioStatus>(audioManager.getStatus());

let phaseTimer: number | null = null;
let veilTimer: number | null = null;
let idleTimer: number | null = null;
const preloadedUrls = new Set<string>();
let flowToken = 0;
let historyNarrativeComplete = false;

const activeNode = computed(() => ALL_NODES[activeNodeIndex.value] ?? ALL_NODES[0]);
const activeEra = computed(() => getEraById(activeNode.value.eraId));
const activePoem = computed(
  () => activeNode.value.poems[activePoemIndex.value] ?? activeNode.value.poems[0],
);

const activePalette = computed<EraPalette>(() => {
  const base = activeEra.value.palette;
  const override = activeNode.value.paletteOverride;
  return override ? { ...base, ...override } : base;
});

const activeMotif = computed(() => activeNode.value.visualMotif ?? activeEra.value.visualMotif);
const activeSeason = computed(() => activeNode.value.season ?? activeEra.value.season);
const activeMusicPreset = computed(() => activeNode.value.musicPreset ?? activeEra.value.musicPreset);
const activeAmbientPreset = computed(
  () => activeNode.value.ambientPreset ?? activeEra.value.ambientPreset,
);

const canPrev = computed(() => activeNodeIndex.value > 0);
const canNext = computed(() => activeNodeIndex.value < ALL_NODES.length - 1);

function syncAudioStatus() {
  audioStatus.value = audioManager.getStatus();
}

function clearPhaseTimer() {
  if (phaseTimer !== null) {
    window.clearTimeout(phaseTimer);
    phaseTimer = null;
  }
}

function clearVeilTimer() {
  if (veilTimer !== null) {
    window.clearTimeout(veilTimer);
    veilTimer = null;
  }
}

function clearIdleTimer() {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function bumpIdleTimer() {
  controlsIdle.value = false;
  clearIdleTimer();
  if (!hasEntered.value || !isPlaying.value) return;
  idleTimer = window.setTimeout(() => {
    controlsIdle.value = true;
  }, 4600);
}

function applyRootPalette(palette: EraPalette) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--pc-bg-top', palette.bgTop);
  root.style.setProperty('--pc-bg-mid', palette.bgMid);
  root.style.setProperty('--pc-bg-bottom', palette.bgBottom);
  root.style.setProperty('--pc-ink', palette.inkPrimary);
  root.style.setProperty('--pc-ink-secondary', palette.inkSecondary);
  root.style.setProperty('--pc-mist', palette.mistColor);
  root.style.setProperty('--pc-accent', palette.accent);
  root.style.setProperty('--pc-text-primary', palette.textPrimary);
  root.style.setProperty('--pc-text-secondary', palette.textSecondary);
  root.style.setProperty('--pc-text-muted', palette.textMuted);
  root.classList.toggle('theme-dark', Boolean(palette.isDark));
}

function applyReducedMotionClass(enabled: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('reduced-motion', enabled);
}

function persistSettings() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota / privacy mode errors
  }
}

function preloadImageUrl(url?: string) {
  if (!url || preloadedUrls.has(url)) return;
  preloadedUrls.add(url);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
}

function preloadNextNodeImage() {
  preloadImageUrl(ALL_NODES[activeNodeIndex.value + 1]?.backgroundImageUrl);
  preloadImageUrl(ALL_NODES[activeNodeIndex.value - 1]?.backgroundImageUrl);
}

function startHistoryPhase(_token: number) {
  clearPhaseTimer();
  audioManager.stopRecitation();
  activeLineIndex.value = -1;
  lineProgress.value = 0;
  historyNarrativeComplete = false;
  phase.value = 'history';
  syncAudioStatus();
  // Auto-advance waits for @narrative-complete from StageContent
  // so the ink-fade reveal is never cut off mid-sentence.
}

function schedulePostHistoryAdvance(token: number) {
  clearPhaseTimer();
  if (!settings.autoPlay || !isPlaying.value || phase.value !== 'history') return;
  phaseTimer = window.setTimeout(() => {
    if (token !== flowToken || !isPlaying.value || phase.value !== 'history') return;
    void startPoemPhase(token, 0);
  }, 2800);
}

function handleNarrativeComplete() {
  historyNarrativeComplete = true;
  schedulePostHistoryAdvance(flowToken);
}

async function startPoemPhase(token: number, startLine = 0) {
  clearPhaseTimer();
  phase.value = 'poem';
  activeLineIndex.value = startLine;
  lineProgress.value = 0;

  if (!isPlaying.value) {
    syncAudioStatus();
    return;
  }

  await audioManager.playPoem(
    activePoem.value,
    {
      onLineChange: (idx) => {
        if (token !== flowToken) return;
        activeLineIndex.value = idx;
        lineProgress.value = 0;
        syncAudioStatus();
      },
      onLineProgress: (idx, progress) => {
        if (token !== flowToken) return;
        if (idx === activeLineIndex.value) {
          lineProgress.value = progress;
        }
      },
      onModeChange: () => {
        if (token !== flowToken) return;
        syncAudioStatus();
      },
      onComplete: () => {
        if (token !== flowToken) return;
        lineProgress.value = 1;
        syncAudioStatus();
        if (settings.autoPlay && isPlaying.value) {
          phaseTimer = window.setTimeout(() => {
            if (token !== flowToken || !isPlaying.value) return;
            startInsightPhase(token);
          }, 1200);
        } else {
          isPlaying.value = false;
        }
      },
      onError: () => {
        if (token !== flowToken) return;
        syncAudioStatus();
      },
    },
    startLine,
  );

  syncAudioStatus();
}

function startInsightPhase(token: number) {
  clearPhaseTimer();
  audioManager.stopRecitation();
  phase.value = 'insight';
  syncAudioStatus();

  if (settings.autoPlay && isPlaying.value && canNext.value) {
    phaseTimer = window.setTimeout(() => {
      if (token !== flowToken || !isPlaying.value) return;
      goToNode(activeNodeIndex.value + 1);
    }, 9500);
  } else if (settings.autoPlay && !canNext.value) {
    // Reached final node of the journey
    isPlaying.value = false;
  }
}

function goToNode(targetIndex: number, opts: { autoStart?: boolean } = {}) {
  const clamped = Math.max(0, Math.min(ALL_NODES.length - 1, targetIndex));
  const prevEraId = activeNode.value.eraId;
  const nextNode = ALL_NODES[clamped];
  const nextEra = getEraById(nextNode.eraId);
  const eraChanged = nextNode.eraId !== prevEraId;

  const token = ++flowToken;
  clearPhaseTimer();
  clearVeilTimer();
  audioManager.stopRecitation();

  activeNodeIndex.value = clamped;
  activePoemIndex.value = 0;
  activeLineIndex.value = -1;
  lineProgress.value = 0;

  if (opts.autoStart !== undefined) {
    isPlaying.value = opts.autoStart;
  }

  const transitionType = nextNode.transitionType ?? nextEra.defaultTransition;
  const transitionCfg = getTransitionConfig(transitionType);
  const crossfadeSec = eraChanged ? 6.2 : 3.8;

  if (hasEntered.value) {
    audioManager.transitionToScene(
      nextNode.musicPreset ?? nextEra.musicPreset,
      nextNode.ambientPreset ?? nextEra.ambientPreset,
      crossfadeSec,
    );
  }

  inkCanvasRef.value?.triggerTransition(transitionType);
  preloadNextNodeImage();
  bumpIdleTimer();

  if (hasEntered.value && eraChanged && (transitionCfg.showChapterVeil || transitionType === 'chapter-card')) {
    phase.value = 'transition';
    chapterVeilEra.value = nextEra;
    chapterVeilVisible.value = true;

    const veilDuration = settings.reducedMotion
      ? Math.max(380, transitionCfg.reducedDurationMs)
      : Math.max(2200, transitionCfg.durationMs);

    veilTimer = window.setTimeout(() => {
      if (token !== flowToken) return;
      chapterVeilVisible.value = false;
      startHistoryPhase(token);
    }, veilDuration);
  } else {
    chapterVeilVisible.value = false;
    startHistoryPhase(token);
  }
}

async function handleEnter(payload: { muted: boolean }) {
  settings.muted = payload.muted;
  audioManager.setMuted(payload.muted);
  hasEntered.value = true;
  isPlaying.value = true;

  await audioManager.unlock();
  audioManager.transitionToScene(activeMusicPreset.value, activeAmbientPreset.value, 5.2);
  syncAudioStatus();
  preloadNextNodeImage();

  const token = ++flowToken;
  chapterVeilEra.value = activeEra.value;
  chapterVeilVisible.value = true;
  phase.value = 'transition';

  const introVeilMs = settings.reducedMotion ? 400 : 2100;
  veilTimer = window.setTimeout(() => {
    if (token !== flowToken) return;
    chapterVeilVisible.value = false;
    startHistoryPhase(token);
  }, introVeilMs);

  bumpIdleTimer();
}

function handleTogglePlay() {
  if (!hasEntered.value) return;
  bumpIdleTimer();

  if (isPlaying.value) {
    isPlaying.value = false;
    clearPhaseTimer();
    audioManager.pauseAll();
    controlsIdle.value = false;
    clearIdleTimer();
    syncAudioStatus();
    return;
  }

  isPlaying.value = true;
  audioManager.resumeAll();

  const token = ++flowToken;
  if (phase.value === 'poem') {
    const startIdx = activeLineIndex.value >= 0 ? activeLineIndex.value : 0;
    void startPoemPhase(token, startIdx);
  } else if (phase.value === 'history') {
    // StageContent automatically resumes character reveal when paused becomes false.
    if (historyNarrativeComplete) {
      schedulePostHistoryAdvance(token);
    }
  } else if (phase.value === 'insight') {
    startInsightPhase(token);
  } else {
    startHistoryPhase(token);
  }
  syncAudioStatus();
}

function handlePrevNode() {
  if (!canPrev.value) return;
  goToNode(activeNodeIndex.value - 1);
}

function handleNextNode() {
  if (!canNext.value) return;
  goToNode(activeNodeIndex.value + 1);
}

function handleSelectEra(eraId: EraId) {
  const idx = getEraStartNodeIndex(eraId);
  if (idx >= 0) {
    goToNode(idx);
  }
}

function handleSelectPhase(target: 'history' | 'poem' | 'insight') {
  bumpIdleTimer();
  const token = ++flowToken;
  clearPhaseTimer();
  clearVeilTimer();
  chapterVeilVisible.value = false;

  if (target === 'history') {
    startHistoryPhase(token);
  } else if (target === 'poem') {
    void startPoemPhase(token, 0);
  } else {
    startInsightPhase(token);
  }
}

function handleReplayPoem() {
  bumpIdleTimer();
  isPlaying.value = true;
  const token = ++flowToken;
  void startPoemPhase(token, 0);
}

function handleJumpLine(index: number) {
  bumpIdleTimer();
  const token = ++flowToken;
  isPlaying.value = true;
  if (phase.value === 'poem') {
    activeLineIndex.value = index;
    lineProgress.value = 0;
    audioManager.jumpToLine(index);
    syncAudioStatus();
  } else {
    void startPoemPhase(token, index);
  }
}

function handleToggleAutoPlay() {
  settings.autoPlay = !settings.autoPlay;
  bumpIdleTimer();
  if (!settings.autoPlay) {
    clearPhaseTimer();
  }
}

function handleToggleReducedMotion() {
  settings.reducedMotion = !settings.reducedMotion;
  bumpIdleTimer();
}

function handleToggleMute() {
  settings.muted = !settings.muted;
  audioManager.setMuted(settings.muted);
  syncAudioStatus();
  bumpIdleTimer();
}

function handleUpdateVolume(key: keyof AudioVolumes, value: number) {
  settings.volumes[key] = clamp01(value);
  audioManager.setVolumes({ [key]: settings.volumes[key] });
  if (settings.muted && value > 0) {
    settings.muted = false;
    audioManager.setMuted(false);
  }
  syncAudioStatus();
  bumpIdleTimer();
}

function handleUpdateSpeechRate(rate: number) {
  settings.speechRate = Math.max(0.6, Math.min(1.25, rate));
  audioManager.setSpeechRate(settings.speechRate);
  bumpIdleTimer();
}

function handleKeydown(e: KeyboardEvent) {
  if (!hasEntered.value) return;

  const target = e.target as HTMLElement | null;
  const tag = target?.tagName ?? '';
  const isFormEl = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if (e.key === 'Escape') {
    controlBarRef.value?.closeMixer();
    return;
  }

  if (isFormEl) return;

  if (e.code === 'Space') {
    e.preventDefault();
    handleTogglePlay();
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    handlePrevNode();
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    handleNextNode();
  } else if (e.key === 'm' || e.key === 'M') {
    e.preventDefault();
    handleToggleMute();
  }
}

watch(
  activePalette,
  (palette) => {
    applyRootPalette(palette);
  },
  { immediate: true, deep: true },
);

watch(
  () => settings.reducedMotion,
  (val) => {
    applyReducedMotionClass(val);
  },
  { immediate: true },
);

watch(
  () => [
    settings.autoPlay,
    settings.reducedMotion,
    settings.speechRate,
    settings.muted,
    settings.volumes.recitation,
    settings.volumes.music,
    settings.volumes.ambient,
  ],
  () => {
    persistSettings();
  },
);

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('pointermove', bumpIdleTimer, { passive: true });
  window.addEventListener('touchstart', bumpIdleTimer, { passive: true });
});

onBeforeUnmount(() => {
  flowToken++;
  clearPhaseTimer();
  clearVeilTimer();
  clearIdleTimer();
  window.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('pointermove', bumpIdleTimer);
  window.removeEventListener('touchstart', bumpIdleTimer);
  audioManager.dispose();
});
</script>

<template>
  <div class="app-shell">
    <!-- Live generative ink-wash landscape -->
    <InkCanvas
      ref="inkCanvasRef"
      :palette="activePalette"
      :motif="activeMotif"
      :season="activeSeason"
      :scene-motion="phase === 'intro' || phase === 'history' ? 'dynamic' : 'still'"
      :reduced-motion="settings.reducedMotion"
      :paused="false"
      :background-image-url="activeNode.backgroundImageUrl"
      :transition-key="activeNode.id"
    />

    <!-- Opening curtain -->
    <Transition name="curtain-fade">
      <IntroOverlay
        v-if="!hasEntered"
        @enter="handleEnter"
      />
    </Transition>

    <!-- Main documentary stage -->
    <template v-if="hasEntered">
      <StageContent
        :era="activeEra"
        :node="activeNode"
        :poem="activePoem"
        :phase="phase"
        :active-line-index="activeLineIndex"
        :line-progress="lineProgress"
        :node-index="activeNodeIndex"
        :total-nodes="ALL_NODES.length"
        :paused="!isPlaying"
        :reduced-motion="settings.reducedMotion"
        @select-phase="handleSelectPhase"
        @jump-line="handleJumpLine"
        @advance="handleNextNode"
        @narrative-complete="handleNarrativeComplete"
      />

      <!-- Bottom chrome: gently fades when idle -->
      <footer
        class="bottom-chrome"
        :class="{ 'is-idle': controlsIdle }"
        @pointerenter="bumpIdleTimer"
        @focusin="bumpIdleTimer"
      >
        <TimelineBar
          :eras="ERAS"
          :nodes="ALL_NODES"
          :active-node-index="activeNodeIndex"
          :active-era-id="activeEra.id"
          @select-node="goToNode"
          @select-era="handleSelectEra"
        />

        <ControlBar
          ref="controlBarRef"
          :is-playing="isPlaying"
          :can-prev="canPrev"
          :can-next="canNext"
          :auto-play="settings.autoPlay"
          :reduced-motion="settings.reducedMotion"
          :muted="settings.muted"
          :volumes="settings.volumes"
          :speech-rate="settings.speechRate"
          :phase="phase"
          :audio-status="audioStatus"
          @toggle-play="handleTogglePlay"
          @prev-node="handlePrevNode"
          @next-node="handleNextNode"
          @replay-poem="handleReplayPoem"
          @toggle-autoplay="handleToggleAutoPlay"
          @toggle-reduced-motion="handleToggleReducedMotion"
          @toggle-mute="handleToggleMute"
          @update-volume="handleUpdateVolume"
          @update-speech-rate="handleUpdateSpeechRate"
        />
      </footer>
    </template>

    <!-- Cross-era chapter interstitial -->
    <ChapterTransition
      :visible="chapterVeilVisible"
      :era="chapterVeilEra"
      :reduced-motion="settings.reducedMotion"
    />
  </div>
</template>

<style scoped>
.app-shell {
  position: relative;
  width: 100%;
  height: 100dvh;
  overflow: hidden;
}

.bottom-chrome {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding-top: 1.4rem;
  background: linear-gradient(
    to top,
    color-mix(in srgb, var(--pc-bg-bottom, #e2d8c6) 72%, transparent) 0%,
    color-mix(in srgb, var(--pc-bg-bottom, #e2d8c6) 28%, transparent) 60%,
    transparent 100%
  );
  opacity: 1;
  transition: opacity 0.85s ease;
}

.bottom-chrome.is-idle {
  opacity: 0.28;
}

.bottom-chrome:hover,
.bottom-chrome:focus-within {
  opacity: 1;
}

.curtain-fade-leave-active {
  transition: opacity 0.9s cubic-bezier(0.22, 1, 0.36, 1);
}

.curtain-fade-leave-to {
  opacity: 0;
}

:global(.reduced-motion) .bottom-chrome,
:global(.reduced-motion) .curtain-fade-leave-active {
  transition-duration: 0.12s;
}
</style>
