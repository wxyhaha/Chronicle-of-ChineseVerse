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
  verticalPoem: false,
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
      verticalPoem:
        typeof parsed.verticalPoem === 'boolean' ? parsed.verticalPoem : false,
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

const showIndexDrawer = ref(false);
const showEraOverview = ref(false);
const showFinale = ref(false);
const seenHistoryNodeIds = reactive(new Set<string>());

const narrativeVoiceActive = ref(false);
const narrativeVoiceProgress = ref(0);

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
  // Preload current & next node narration + poem MP3 metadata cleanly
  audioManager.preloadPoemAudio(activeNode.value.narrativeAudioUrl);
  audioManager.preloadPoemAudio(activeNode.value.poems[activePoemIndex.value]?.audioUrl);
  const nextPoem = activeNode.value.poems[activePoemIndex.value + 1] ?? ALL_NODES[activeNodeIndex.value + 1]?.poems[0];
  audioManager.preloadPoemAudio(nextPoem?.audioUrl);
  audioManager.preloadPoemAudio(ALL_NODES[activeNodeIndex.value + 1]?.narrativeAudioUrl);
}

async function startHistoryPhase(token: number) {
  clearPhaseTimer();
  audioManager.stopRecitation();
  activeLineIndex.value = -1;
  lineProgress.value = 0;
  historyNarrativeComplete = false;
  narrativeVoiceActive.value = false;
  narrativeVoiceProgress.value = 0;
  phase.value = 'history';
  syncAudioStatus();

  const node = activeNode.value;
  const shouldSpeakHistory =
    Boolean(node.narrativeAudioUrl) &&
    !settings.muted &&
    isPlaying.value &&
    !seenHistoryNodeIds.has(node.id);

  if (shouldSpeakHistory && node.narrativeAudioUrl) {
    const started = await audioManager.playNarrative(
      node.narrativeAudioUrl,
      node.narrativeTimings ?? [],
      {
        onProgress: (progress01) => {
          if (token !== flowToken || phase.value !== 'history') return;
          narrativeVoiceActive.value = true;
          narrativeVoiceProgress.value = progress01;
        },
        onComplete: () => {
          if (token !== flowToken || phase.value !== 'history') return;
          narrativeVoiceProgress.value = 1;
          narrativeVoiceActive.value = false;
          historyNarrativeComplete = true;
          seenHistoryNodeIds.add(node.id);
          syncAudioStatus();
          schedulePostHistoryAdvance(token, 1800);
        },
        onError: () => {
          if (token !== flowToken) return;
          narrativeVoiceActive.value = false;
          syncAudioStatus();
        },
      },
    );
    if (token !== flowToken || phase.value !== 'history') {
      if (started) audioManager.stopRecitation();
      return;
    }
    if (started) {
      narrativeVoiceActive.value = true;
    }
    syncAudioStatus();
  }
}

function schedulePostHistoryAdvance(token: number, delayMs = 2800) {
  clearPhaseTimer();
  if (!settings.autoPlay || !isPlaying.value || phase.value !== 'history') return;
  phaseTimer = window.setTimeout(() => {
    if (token !== flowToken || !isPlaying.value || phase.value !== 'history') return;
    void startPoemPhase(token, 0);
  }, delayMs);
}

function handleNarrativeComplete() {
  if (narrativeVoiceActive.value) {
    audioManager.stopRecitation();
    narrativeVoiceActive.value = false;
    narrativeVoiceProgress.value = 1;
  }
  historyNarrativeComplete = true;
  seenHistoryNodeIds.add(activeNode.value.id);
  schedulePostHistoryAdvance(flowToken, 1800);
}

async function startPoemPhase(token: number, startLine = 0) {
  clearPhaseTimer();
  narrativeVoiceActive.value = false;
  narrativeVoiceProgress.value = 0;
  seenHistoryNodeIds.add(activeNode.value.id);
  showFinale.value = false;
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
            if (activePoemIndex.value < activeNode.value.poems.length - 1) {
              activePoemIndex.value += 1;
              preloadNextNodeImage();
              void startPoemPhase(token, 0);
            } else {
              startInsightPhase(token);
            }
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

  if (settings.autoPlay && isPlaying.value) {
    phaseTimer = window.setTimeout(() => {
      if (token !== flowToken || !isPlaying.value) return;
      if (canNext.value) {
        goToNode(activeNodeIndex.value + 1);
      } else {
        isPlaying.value = false;
        showFinale.value = true;
      }
    }, 9500);
  }
}

function goToNode(targetIndex: number, opts: { autoStart?: boolean; poemIndex?: number } = {}) {
  const clamped = Math.max(0, Math.min(ALL_NODES.length - 1, targetIndex));
  const prevEraId = activeNode.value.eraId;
  const nextNode = ALL_NODES[clamped];
  const nextEra = getEraById(nextNode.eraId);
  const eraChanged = nextNode.eraId !== prevEraId;
  const targetPoemIndex =
    opts.poemIndex !== undefined
      ? Math.max(0, Math.min(nextNode.poems.length - 1, opts.poemIndex))
      : 0;

  const token = ++flowToken;
  clearPhaseTimer();
  clearVeilTimer();
  audioManager.stopRecitation();
  narrativeVoiceActive.value = false;
  narrativeVoiceProgress.value = 0;
  showIndexDrawer.value = false;
  showEraOverview.value = false;
  showFinale.value = false;

  activeNodeIndex.value = clamped;
  activePoemIndex.value = targetPoemIndex;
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
      nextEra.musicUrl,
    );
  }

  inkCanvasRef.value?.triggerTransition(transitionType);
  preloadNextNodeImage();
  bumpIdleTimer();

  if (opts.poemIndex !== undefined) {
    chapterVeilVisible.value = false;
    isPlaying.value = true;
    void startPoemPhase(token, 0);
  } else if (hasEntered.value && eraChanged && (transitionCfg.showChapterVeil || transitionType === 'chapter-card')) {
    phase.value = 'transition';
    chapterVeilEra.value = nextEra;
    chapterVeilVisible.value = true;

    const veilDuration = settings.reducedMotion
      ? Math.max(380, transitionCfg.reducedDurationMs)
      : Math.max(2200, transitionCfg.durationMs);

    veilTimer = window.setTimeout(() => {
      if (token !== flowToken) return;
      chapterVeilVisible.value = false;
      void startHistoryPhase(token);
    }, veilDuration);
  } else {
    chapterVeilVisible.value = false;
    void startHistoryPhase(token);
  }
}

async function handleEnter(payload: { muted: boolean }) {
  settings.muted = payload.muted;
  audioManager.setMuted(payload.muted);
  hasEntered.value = true;
  isPlaying.value = true;

  await audioManager.unlock();
  audioManager.transitionToScene(
    activeMusicPreset.value,
    activeAmbientPreset.value,
    5.2,
    activeEra.value.musicUrl,
  );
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

function handleSelectPoem(pIdx: number) {
  if (pIdx < 0 || pIdx >= activeNode.value.poems.length) return;
  bumpIdleTimer();
  const token = ++flowToken;
  clearPhaseTimer();
  clearVeilTimer();
  chapterVeilVisible.value = false;
  activePoemIndex.value = pIdx;
  preloadNextNodeImage();

  if (phase.value === 'insight') {
    audioManager.stopRecitation();
    return;
  }
  isPlaying.value = true;
  void startPoemPhase(token, 0);
}

function handleSelectPhase(target: 'history' | 'poem' | 'insight') {
  bumpIdleTimer();
  const token = ++flowToken;
  clearPhaseTimer();
  clearVeilTimer();
  chapterVeilVisible.value = false;
  narrativeVoiceActive.value = false;

  if (target === 'history') {
    void startHistoryPhase(token);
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

function handleAdvanceFromInsight() {
  if (canNext.value) {
    goToNode(activeNodeIndex.value + 1);
  } else {
    clearPhaseTimer();
    isPlaying.value = false;
    showFinale.value = true;
  }
}

function handleRestartJourney() {
  showFinale.value = false;
  goToNode(0, { autoStart: true });
}

function handleStayOnFinal() {
  showFinale.value = false;
}

function handleToggleVerticalPoem() {
  settings.verticalPoem = !settings.verticalPoem;
  bumpIdleTimer();
}

function handleKeydown(e: KeyboardEvent) {
  if (!hasEntered.value) return;

  const target = e.target as HTMLElement | null;
  const tag = target?.tagName ?? '';
  const isFormEl = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if (e.key === 'Escape') {
    if (showEraOverview.value) {
      showEraOverview.value = false;
      return;
    }
    if (showIndexDrawer.value) {
      showIndexDrawer.value = false;
      return;
    }
    if (showFinale.value) {
      showFinale.value = false;
      return;
    }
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
    settings.verticalPoem,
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
        :active-poem-index="activePoemIndex"
        :phase="phase"
        :active-line-index="activeLineIndex"
        :line-progress="lineProgress"
        :node-index="activeNodeIndex"
        :total-nodes="ALL_NODES.length"
        :paused="!isPlaying"
        :reduced-motion="settings.reducedMotion"
        :already-seen-history="seenHistoryNodeIds.has(activeNode.id)"
        :vertical-poem="settings.verticalPoem"
        :narrative-progress="narrativeVoiceActive ? narrativeVoiceProgress : undefined"
        @select-phase="handleSelectPhase"
        @select-poem="handleSelectPoem"
        @jump-line="handleJumpLine"
        @advance="handleAdvanceFromInsight"
        @narrative-complete="handleNarrativeComplete"
        @open-index="showIndexDrawer = true"
        @open-era-overview="showEraOverview = true"
      />

      <!-- Bottom chrome: gently fades when idle -->
      <footer
        class="bottom-chrome"
        :class="{ 'is-idle': controlsIdle && !showIndexDrawer && !showEraOverview && !showFinale }"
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
          :vertical-poem="settings.verticalPoem"
          :line-index="activeLineIndex"
          :total-lines="activePoem.lines.length"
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
          @toggle-vertical-poem="handleToggleVerticalPoem"
          @toggle-mute="handleToggleMute"
          @update-volume="handleUpdateVolume"
          @update-speech-rate="handleUpdateSpeechRate"
        />
      </footer>

      <!-- Full-Scroll Chapter Index Drawer -->
      <Transition name="drawer-fade">
        <div
          v-if="showIndexDrawer"
          class="index-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="全卷目录"
          @click.self="showIndexDrawer = false"
        >
          <aside class="index-drawer pc-scroll">
            <header class="index-header">
              <div>
                <p class="index-eyebrow">Poetic China · Index</p>
                <h2 class="index-title">全卷目录</h2>
              </div>
              <button
                type="button"
                class="index-close"
                aria-label="关闭目录"
                @click="showIndexDrawer = false"
              >
                关闭
              </button>
            </header>

            <div class="index-body">
              <section
                v-for="era in ERAS"
                :key="era.id"
                class="index-era-group"
              >
                <h3 class="index-era-title">
                  <span>{{ era.name }}</span>
                  <span class="index-era-years">{{ era.yearRange }}</span>
                </h3>

                <ul class="index-node-list">
                  <li
                    v-for="(node, idx) in ALL_NODES"
                    v-show="node.eraId === era.id"
                    :key="node.id"
                  >
                    <button
                      type="button"
                      class="index-node-btn"
                      :class="{ 'is-active': idx === activeNodeIndex }"
                      @click="goToNode(idx)"
                    >
                      <span class="index-node-order">{{ String(idx + 1).padStart(2, '0') }}</span>
                      <span class="index-node-main">
                        <strong>{{ node.title }}</strong>
                      </span>
                      <span class="index-node-year">{{ node.yearRange }}</span>
                    </button>

                    <div v-if="node.poems.length > 0" class="index-node-poems">
                      <button
                        v-for="(p, pIdx) in node.poems"
                        :key="p.id"
                        type="button"
                        class="index-poem-chip"
                        :class="{
                          'is-active': idx === activeNodeIndex && pIdx === activePoemIndex,
                        }"
                        @click="goToNode(idx, { poemIndex: pIdx })"
                      >
                        《{{ p.title }}》 · {{ p.author }}
                      </button>
                    </div>
                  </li>
                </ul>
              </section>
            </div>
          </aside>
        </div>
      </Transition>

      <!-- Era Overview & Key Events Drawer -->
      <Transition name="drawer-fade">
        <div
          v-if="showEraOverview"
          class="index-backdrop"
          role="dialog"
          aria-modal="true"
          :aria-label="`${activeEra.name} 脉络与大事记`"
          @click.self="showEraOverview = false"
        >
          <aside class="index-drawer pc-scroll">
            <header class="index-header">
              <div>
                <p class="index-eyebrow">{{ activeEra.englishName }} · {{ activeEra.yearRange }}</p>
                <h2 class="index-title">{{ activeEra.name }}</h2>
              </div>
              <button
                type="button"
                class="index-close"
                aria-label="关闭本朝脉络"
                @click="showEraOverview = false"
              >
                关闭
              </button>
            </header>

            <div class="era-overview-body">
              <p class="era-overview-summary">{{ activeEra.summary }}</p>

              <section v-if="activeEra.eraComparison" class="era-comparison-box">
                <h3 class="era-section-label">时代转向对比</h3>
                <p class="era-comparison-text">{{ activeEra.eraComparison }}</p>
              </section>

              <section v-if="activeEra.keyEvents && activeEra.keyEvents.length > 0">
                <h3 class="era-section-label">大事记</h3>
                <ol class="era-timeline-list">
                  <li
                    v-for="(ev, eIdx) in activeEra.keyEvents"
                    :key="eIdx"
                    class="era-timeline-item"
                  >
                    <span class="era-ev-year">{{ ev.year }}</span>
                    <div class="era-ev-content">
                      <strong class="era-ev-title">{{ ev.title }}</strong>
                      <p class="era-ev-detail">{{ ev.detail }}</p>
                    </div>
                  </li>
                </ol>
              </section>
            </div>
          </aside>
        </div>
      </Transition>

      <!-- Poetic Finale Curtain -->
      <Transition name="curtain-fade">
        <section
          v-if="showFinale"
          class="finale-curtain"
          role="dialog"
          aria-modal="true"
          aria-label="全卷终"
        >
          <div class="finale-inner">
            <div class="finale-seal" aria-hidden="true">终</div>
            <p class="finale-en">Finis · Poetic China</p>
            <h2 class="finale-title">全卷终 · 诗与山河</h2>
            <div class="finale-rule" aria-hidden="true" />
            <p class="finale-tagline">以诗为舟，已渡千年山河</p>
            <div class="finale-actions">
              <button
                type="button"
                class="finale-btn-primary"
                @click="handleRestartJourney"
              >
                重游山河（从先秦再启）
              </button>
              <button
                type="button"
                class="finale-btn-secondary"
                @click="handleStayOnFinal"
              >
                停驻此篇
              </button>
            </div>
          </div>
        </section>
      </Transition>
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

.curtain-fade-enter-active,
.curtain-fade-leave-active {
  transition: opacity 0.9s cubic-bezier(0.22, 1, 0.36, 1);
}

.curtain-fade-enter-from,
.curtain-fade-leave-to {
  opacity: 0;
}

/* Full-scroll Chapter Index Drawer */
.index-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  justify-content: flex-end;
  background: color-mix(in srgb, var(--pc-ink, #23201c) 38%, transparent);
}

.index-drawer {
  width: min(30rem, 92vw);
  height: 100dvh;
  padding: clamp(1.25rem, 3vw, 2rem);
  background: color-mix(in srgb, var(--pc-bg-mid, #ece4d6) 96%, transparent);
  border-left: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 18%, transparent);
  color: var(--pc-text-primary, #1f1c18);
  display: flex;
  flex-direction: column;
}

.index-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding-bottom: 1rem;
  margin-bottom: 1.25rem;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 16%, transparent);
  flex-shrink: 0;
}

.index-eyebrow {
  margin: 0 0 0.25rem;
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: 0.72rem;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--pc-text-muted, #6f685d);
}

.index-title {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 1.4rem;
  font-weight: 400;
  letter-spacing: 0.18em;
}

.index-close {
  appearance: none;
  background: transparent;
  border: none;
  padding: 0.25rem 0.3rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.8rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
}

.index-close:hover {
  color: var(--pc-accent, #9a3b2e);
}

.index-body {
  display: flex;
  flex-direction: column;
  gap: 1.4rem;
}

.index-era-title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin: 0 0 0.5rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.86rem;
  font-weight: 500;
  letter-spacing: 0.14em;
  color: var(--pc-accent, #9a3b2e);
}

.index-era-years {
  font-size: 0.7rem;
  font-weight: 400;
  color: var(--pc-text-muted, #6f685d);
}

.index-node-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.index-node-btn {
  width: 100%;
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 8%, transparent);
  padding: 0.62rem 0.35rem;
  display: grid;
  grid-template-columns: 1.8rem 1fr auto;
  align-items: baseline;
  gap: 0.55rem;
  text-align: left;
  color: var(--pc-text-primary, #1f1c18);
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease;
}

.index-node-btn:hover {
  background: color-mix(in srgb, var(--pc-accent, #9a3b2e) 8%, transparent);
}

.index-node-btn.is-active {
  color: var(--pc-accent, #9a3b2e);
  background: color-mix(in srgb, var(--pc-accent, #9a3b2e) 10%, transparent);
}

.index-node-order {
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: 0.8rem;
  color: var(--pc-text-muted, #6f685d);
}

.index-node-main {
  display: flex;
  flex-direction: column;
  gap: 0.14rem;
  min-width: 0;
}

.index-node-main strong {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.88rem;
  font-weight: 400;
  letter-spacing: 0.06em;
}

.index-node-poem {
  font-size: 0.72rem;
  color: var(--pc-text-muted, #6f685d);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.index-node-year {
  font-size: 0.68rem;
  color: var(--pc-text-muted, #6f685d);
  white-space: nowrap;
}

.index-node-poems {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.65rem;
  padding: 0.35rem 0.35rem 0.65rem 2.15rem;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 8%, transparent);
}

.index-poem-chip {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  padding: 0.08rem 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.72rem;
  color: var(--pc-text-secondary, #4a453c);
  cursor: pointer;
  transition: color 0.2s ease, border-color 0.2s ease;
}

.index-poem-chip:hover {
  color: var(--pc-text-primary, #1f1c18);
  border-bottom-color: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 32%, transparent);
}

.index-poem-chip.is-active {
  color: var(--pc-accent, #9a3b2e);
  border-bottom-color: var(--pc-accent, #9a3b2e);
}

/* Era Overview Drawer */
.era-overview-body {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.era-overview-summary {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.94rem;
  font-weight: 300;
  line-height: 1.95;
  color: var(--pc-text-primary, #1f1c18);
}

.era-section-label {
  margin: 0 0 0.65rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.78rem;
  font-weight: 500;
  letter-spacing: 0.2em;
  color: var(--pc-accent, #9a3b2e);
}

.era-comparison-box {
  padding: 0.85rem 1rem;
  border-left: 2px solid color-mix(in srgb, var(--pc-accent, #9a3b2e) 68%, transparent);
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 4%, transparent);
}

.era-comparison-text {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.86rem;
  line-height: 1.85;
  color: var(--pc-text-primary, #1f1c18);
}

.era-timeline-list {
  list-style: none;
  margin: 0;
  padding: 0 0 0 0.6rem;
  border-left: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 18%, transparent);
  display: flex;
  flex-direction: column;
  gap: 1.05rem;
}

.era-timeline-item {
  position: relative;
  padding-left: 0.9rem;
}

.era-timeline-item::before {
  content: '';
  position: absolute;
  left: -0.9rem;
  top: 0.42rem;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--pc-accent, #9a3b2e);
  transform: translateX(-50%);
}

.era-ev-year {
  display: inline-block;
  margin-bottom: 0.18rem;
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: 0.8rem;
  letter-spacing: 0.08em;
  color: var(--pc-text-muted, #6f685d);
}

.era-ev-content {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.era-ev-title {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.88rem;
  font-weight: 500;
  color: var(--pc-text-primary, #1f1c18);
}

.era-ev-detail {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.72;
  color: var(--pc-text-secondary, #4a453c);
}

/* Poetic Finale Curtain */
.finale-curtain {
  position: fixed;
  inset: 0;
  z-index: 48;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  text-align: center;
  color: var(--pc-text-primary, #1f1c18);
  background: radial-gradient(
    ellipse at center,
    color-mix(in srgb, var(--pc-bg-mid, #eae4d8) 92%, transparent) 0%,
    color-mix(in srgb, var(--pc-bg-bottom, #d7d0c2) 90%, transparent) 100%
  );
}

.finale-inner {
  max-width: 32rem;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.finale-seal {
  width: 2rem;
  height: 2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 1.4rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.92rem;
  color: var(--pc-accent, #9a3b2e);
  border: 1px solid color-mix(in srgb, var(--pc-accent, #9a3b2e) 72%, transparent);
}

.finale-en {
  margin: 0 0 0.65rem;
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: 0.85rem;
  letter-spacing: 0.34em;
  text-transform: uppercase;
  color: var(--pc-text-secondary, #4a453c);
}

.finale-title {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.85rem, 4.2vw, 2.85rem);
  font-weight: 300;
  letter-spacing: 0.22em;
}

.finale-rule {
  width: 2.6rem;
  height: 1px;
  margin: 1.65rem 0 1.4rem;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 28%, transparent);
}

.finale-tagline {
  margin: 0 0 2.35rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 1.05rem;
  letter-spacing: 0.2em;
  color: var(--pc-text-secondary, #4a453c);
}

.finale-actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.9rem;
}

.finale-btn-primary {
  appearance: none;
  background: transparent;
  color: var(--pc-text-primary, #1f1c18);
  border: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 46%, transparent);
  padding: 0.78rem 2.2rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.92rem;
  letter-spacing: 0.2em;
  cursor: pointer;
  transition: background-color 0.3s ease, color 0.3s ease, border-color 0.3s ease;
}

.finale-btn-primary:hover {
  background: var(--pc-text-primary, #1f1c18);
  border-color: var(--pc-text-primary, #1f1c18);
  color: var(--pc-bg-mid, #eae4d8);
}

.finale-btn-secondary {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  padding: 0.3rem 0.5rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.8rem;
  letter-spacing: 0.18em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
}

.finale-btn-secondary:hover {
  color: var(--pc-text-primary, #1f1c18);
  border-bottom-color: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 32%, transparent);
}

:global(.reduced-motion) .bottom-chrome,
:global(.reduced-motion) .curtain-fade-enter-active,
:global(.reduced-motion) .curtain-fade-leave-active {
  transition-duration: 0.12s;
}
</style>
