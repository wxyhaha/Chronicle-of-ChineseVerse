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
import { formatHashRoute, parseHashRoute } from './utils/hashRoute';
import {
  assetPreloader,
  collectAllAssetUrls,
  collectNodeAssetUrls,
  collectSceneImageUrls,
  registerAssetServiceWorker,
} from './utils/assetPreloader';
import InkCanvas from './components/InkCanvas.vue';
import ChapterTransition from './components/ChapterTransition.vue';
import IntroOverlay from './components/IntroOverlay.vue';
import StageContent from './components/StageContent.vue';
import TimelineBar from './components/TimelineBar.vue';
import ControlBar from './components/ControlBar.vue';
import IndexDrawer from './components/IndexDrawer.vue';
import EraOverviewDrawer from './components/EraOverviewDrawer.vue';
import FinaleCurtain from './components/FinaleCurtain.vue';
import LoadingOverlay from './components/LoadingOverlay.vue';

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

function getSystemReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function loadSettings(): PlayerSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS, volumes: { ...DEFAULT_SETTINGS.volumes } };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        reducedMotion: getSystemReducedMotion(),
        volumes: { ...DEFAULT_SETTINGS.volumes },
      };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerSettings>;
    return {
      autoPlay: typeof parsed.autoPlay === 'boolean' ? parsed.autoPlay : DEFAULT_SETTINGS.autoPlay,
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : getSystemReducedMotion(),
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

function resolveHashIndices(hash: string): { nodeIndex: number; poemIndex: number } | null {
  const parsed = parseHashRoute(hash);
  if (!parsed) return null;
  const nodeIndex = ALL_NODES.findIndex((n) => n.id === parsed.nodeId);
  if (nodeIndex < 0) return null;
  const node = ALL_NODES[nodeIndex];
  const poemIndex = parsed.poemId
    ? Math.max(0, node.poems.findIndex((p) => p.id === parsed.poemId))
    : 0;
  return { nodeIndex, poemIndex };
}

const initialHashTarget =
  typeof window !== 'undefined' ? resolveHashIndices(window.location.hash) : null;

const totalPoemsCount = computed(() =>
  ALL_NODES.reduce((sum, node) => sum + node.poems.length, 0),
);

const hasEntered = ref(false);
const activeNodeIndex = ref(initialHashTarget?.nodeIndex ?? 0);
const activePoemIndex = ref(initialHashTarget?.poemIndex ?? 0);
const enteredFromDeepLink = ref(Boolean(initialHashTarget));
const phase = ref<PlaybackPhase>('intro');
const activeLineIndex = ref(-1);
const lineProgress = ref(0);
const isPlaying = ref(false);

const introTargetHint = computed(() => {
  if (!enteredFromDeepLink.value) return '';
  const node = ALL_NODES[activeNodeIndex.value];
  if (!node) return '';
  const era = getEraById(node.eraId);
  const poem = node.poems[activePoemIndex.value];
  return poem ? `${era.name} · ${node.title}《${poem.title}》` : `${era.name} · ${node.title}`;
});

const chapterVeilVisible = ref(false);
const chapterVeilEra = ref<EraDefinition | null>(null);

const showIndexDrawer = ref(false);
const showEraOverview = ref(false);
const showFinale = ref(false);
const seenHistoryNodeIds = reactive(new Set<string>());

const narrativeVoiceActive = ref(false);
const narrativeVoicePending = ref(false);
const narrativeSync = ref<{ paragraphIndex: number; paragraphProgress: number } | null>(null);
const narrativeSessionKey = ref(0);

const controlsIdle = ref(false);

const loadingOverlay = reactive({
  visible: false,
  title: '展卷备墨',
  subtitle: '正在载入山河画卷与首章吟诵',
  loaded: 0,
  total: 0,
});
let loadingSessionToken = 0;
let activeLoadingSkipResolve: (() => void) | null = null;

function handleSkipLoading() {
  loadingSessionToken += 1;
  loadingOverlay.visible = false;
  if (activeLoadingSkipResolve) {
    const resolve = activeLoadingSkipResolve;
    activeLoadingSkipResolve = null;
    resolve();
  }
}

async function waitWithLoadingOverlay(
  urls: string[],
  title: string,
  subtitle: string,
): Promise<boolean> {
  if (!assetPreloader.isSupported() || assetPreloader.areUrlsCached(urls)) {
    return true;
  }

  const session = ++loadingSessionToken;
  loadingOverlay.title = title;
  loadingOverlay.subtitle = subtitle;
  loadingOverlay.loaded = 0;
  loadingOverlay.total = urls.length;
  loadingOverlay.visible = true;

  let skipped = false;
  const skipPromise = new Promise<void>((resolve) => {
    activeLoadingSkipResolve = () => {
      skipped = true;
      resolve();
    };
  });

  const loadPromise = assetPreloader.ensureAssetsLoaded(urls, (progress) => {
    if (session !== loadingSessionToken) return;
    loadingOverlay.loaded = progress.loaded;
    loadingOverlay.total = progress.total;
  });

  await Promise.race([loadPromise, skipPromise]);

  if (session === loadingSessionToken) {
    activeLoadingSkipResolve = null;
    loadingOverlay.visible = false;
  }
  return !skipped;
}

const inkCanvasRef = ref<InstanceType<typeof InkCanvas> | null>(null);
const controlBarRef = ref<InstanceType<typeof ControlBar> | null>(null);

const audioManager = new AudioManager(settings.volumes);
audioManager.setMuted(settings.muted);
audioManager.setSpeechRate(settings.speechRate);

const audioStatus = ref<AudioStatus>(audioManager.getStatus());

let phaseTimer: number | null = null;
let veilTimer: number | null = null;
let idleTimer: number | null = null;
let narrativePendingTimer: number | null = null;
const preloadedUrls = new Set<string>();
let flowToken = 0;
let historyNarrativeComplete = false;

const activeNode = computed(() => ALL_NODES[activeNodeIndex.value] ?? ALL_NODES[0]);
const activeEra = computed(() => getEraById(activeNode.value.eraId));
const activePoem = computed(
  () => activeNode.value.poems[activePoemIndex.value] ?? activeNode.value.poems[0],
);
const activeBackgroundImageUrl = computed(() =>
  phase.value === 'poem' || phase.value === 'insight'
    ? activePoem.value.backgroundImageUrl ?? activeNode.value.backgroundImageUrl
    : activeNode.value.backgroundImageUrl,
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

function clearNarrativePendingTimer() {
  if (narrativePendingTimer !== null) {
    window.clearTimeout(narrativePendingTimer);
    narrativePendingTimer = null;
  }
}

function clearPhaseTimer() {
  if (phaseTimer !== null) {
    window.clearTimeout(phaseTimer);
    phaseTimer = null;
  }
  clearNarrativePendingTimer();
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
  preloadImageUrl(activePoem.value?.backgroundImageUrl);
  // Preload current & next node narration + poem MP3 metadata cleanly
  audioManager.preloadPoemAudio(activeNode.value.narrativeAudioUrl);
  audioManager.preloadPoemAudio(activeNode.value.poems[activePoemIndex.value]?.audioUrl);
  const nextPoem = activeNode.value.poems[activePoemIndex.value + 1] ?? ALL_NODES[activeNodeIndex.value + 1]?.poems[0];
  preloadImageUrl(nextPoem?.backgroundImageUrl);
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
  narrativeVoicePending.value = false;
  narrativeSync.value = null;
  narrativeSessionKey.value += 1;
  phase.value = 'history';
  syncAudioStatus();

  const node = activeNode.value;
  const shouldSpeakHistory =
    Boolean(node.narrativeAudioUrl) &&
    !settings.muted &&
    isPlaying.value &&
    !seenHistoryNodeIds.has(node.id);

  if (shouldSpeakHistory && node.narrativeAudioUrl) {
    narrativeVoicePending.value = true;
    narrativePendingTimer = window.setTimeout(() => {
      narrativePendingTimer = null;
      if (token === flowToken && phase.value === 'history' && !narrativeVoiceActive.value) {
        narrativeVoicePending.value = false;
      }
    }, 3500);

    const started = await audioManager.playNarrative(
      node.narrativeAudioUrl,
      node.narrativeTimings ?? [],
      {
        onProgress: (paragraphIndex, paragraphProgress) => {
          if (token !== flowToken || phase.value !== 'history') return;
          clearNarrativePendingTimer();
          narrativeVoicePending.value = false;
          narrativeVoiceActive.value = true;
          narrativeSync.value = { paragraphIndex, paragraphProgress };
        },
        onComplete: () => {
          if (token !== flowToken || phase.value !== 'history') return;
          clearNarrativePendingTimer();
          narrativeVoicePending.value = false;
          const lastIdx = Math.max(0, (node.narrativeTimings?.length ?? node.narrative.length) - 1);
          narrativeSync.value = { paragraphIndex: lastIdx, paragraphProgress: 1 };
          narrativeVoiceActive.value = false;
          historyNarrativeComplete = true;
          seenHistoryNodeIds.add(node.id);
          syncAudioStatus();
          schedulePostHistoryAdvance(token, 1800);
        },
        onError: () => {
          if (token !== flowToken) return;
          clearNarrativePendingTimer();
          narrativeVoicePending.value = false;
          narrativeVoiceActive.value = false;
          syncAudioStatus();
        },
      },
    );
    clearNarrativePendingTimer();
    if (token !== flowToken || phase.value !== 'history') {
      narrativeVoicePending.value = false;
      if (started) audioManager.stopRecitation();
      return;
    }
    narrativeVoicePending.value = false;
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
  clearNarrativePendingTimer();
  narrativeVoicePending.value = false;
  if (narrativeVoiceActive.value) {
    audioManager.stopRecitation();
    narrativeVoiceActive.value = false;
    const lastIdx = Math.max(0, (activeNode.value.narrativeTimings?.length ?? activeNode.value.narrative.length) - 1);
    narrativeSync.value = { paragraphIndex: lastIdx, paragraphProgress: 1 };
  }
  historyNarrativeComplete = true;
  seenHistoryNodeIds.add(activeNode.value.id);
  schedulePostHistoryAdvance(flowToken, 1800);
}

function handleReplayNarrative() {
  bumpIdleTimer();
  const node = activeNode.value;
  if (!node.narrativeAudioUrl) return;
  if (settings.muted) {
    settings.muted = false;
    audioManager.setMuted(false);
  }
  seenHistoryNodeIds.delete(node.id);
  isPlaying.value = true;
  const token = ++flowToken;
  void startHistoryPhase(token);
}

async function startPoemPhase(token: number, startLine = 0) {
  clearPhaseTimer();
  narrativeVoicePending.value = false;
  narrativeVoiceActive.value = false;
  narrativeSync.value = null;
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
  narrativeVoicePending.value = false;
  narrativeVoiceActive.value = false;
  narrativeSync.value = null;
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

  const proceedAfterAssetsReady = () => {
    if (token !== flowToken) return;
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
  };

  const targetUrls = collectNodeAssetUrls(nextNode);
  if (hasEntered.value && assetPreloader.isSupported() && !assetPreloader.areUrlsCached(targetUrls)) {
    chapterVeilVisible.value = false;
    void waitWithLoadingOverlay(targetUrls, nextNode.title, '正在备齐本章画卷与吟诵').then(() => {
      proceedAfterAssetsReady();
    });
    return;
  }

  proceedAfterAssetsReady();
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

  if (phase.value === 'poem') {
    if (audioManager.canResumePoem(activePoem.value.id)) {
      syncAudioStatus();
      return;
    }
    const token = ++flowToken;
    const startIdx = activeLineIndex.value >= 0 ? activeLineIndex.value : 0;
    void startPoemPhase(token, startIdx);
  } else if (phase.value === 'history') {
    const token = ++flowToken;
    // StageContent automatically resumes character reveal when paused becomes false.
    if (historyNarrativeComplete) {
      schedulePostHistoryAdvance(token);
    }
  } else if (phase.value === 'insight') {
    const token = ++flowToken;
    startInsightPhase(token);
  } else {
    const token = ++flowToken;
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

  const targetPoem = activeNode.value.poems[pIdx];
  const proceed = () => {
    if (token !== flowToken) return;
    if (phase.value === 'insight') {
      audioManager.stopRecitation();
      return;
    }
    isPlaying.value = true;
    void startPoemPhase(token, 0);
  };

  const poemBgUrl = targetPoem?.backgroundImageUrl;
  if (poemBgUrl && assetPreloader.isSupported() && !assetPreloader.areUrlsCached([poemBgUrl])) {
    void waitWithLoadingOverlay([poemBgUrl], targetPoem.title, '正在展开本诗画卷').then(() => {
      proceed();
    });
    return;
  }

  proceed();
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

function syncUrlHash() {
  if (typeof window === 'undefined' || !hasEntered.value) return;
  const node = activeNode.value;
  if (!node) return;
  const poem = activePoem.value;
  const nextHash = formatHashRoute(node.id, phase.value === 'poem' ? poem?.id : undefined);
  if (window.location.hash !== nextHash) {
    window.history.replaceState(null, '', nextHash);
  }
}

function handleHashChange() {
  const target = resolveHashIndices(window.location.hash);
  if (!target) return;
  if (target.nodeIndex === activeNodeIndex.value && target.poemIndex === activePoemIndex.value) {
    return;
  }
  if (!hasEntered.value) {
    activeNodeIndex.value = target.nodeIndex;
    activePoemIndex.value = target.poemIndex;
    enteredFromDeepLink.value = true;
    return;
  }
  goToNode(target.nodeIndex, target.poemIndex > 0 ? { poemIndex: target.poemIndex } : {});
}

// Mobile horizontal swipe gesture for chapter navigation
let touchStartX: number | null = null;
let touchStartY: number | null = null;

function isInteractiveTouchTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
    return true;
  }
  return Boolean(target.closest('button, input, textarea, select, [role="dialog"]'));
}

function handleTouchStart(e: TouchEvent) {
  if (!hasEntered.value || showIndexDrawer.value || showEraOverview.value || showFinale.value) {
    touchStartX = null;
    touchStartY = null;
    return;
  }
  if (e.touches.length !== 1 || isInteractiveTouchTarget(e.target)) {
    touchStartX = null;
    touchStartY = null;
    return;
  }
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
}

function handleTouchEnd(e: TouchEvent) {
  if (touchStartX === null || touchStartY === null || e.changedTouches.length !== 1) return;
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;
  touchStartX = null;
  touchStartY = null;
  if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.6) {
    if (dx < 0) handleNextNode();
    else handlePrevNode();
  }
}

watch(
  [hasEntered, activeNodeIndex, activePoemIndex, phase],
  () => {
    syncUrlHash();
  },
);

onMounted(async () => {
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('hashchange', handleHashChange);
  window.addEventListener('pointermove', bumpIdleTimer, { passive: true });
  window.addEventListener('touchstart', bumpIdleTimer, { passive: true });

  registerAssetServiceWorker();
  await assetPreloader.init();
  const initialUrls = [
    ...collectSceneImageUrls(ALL_NODES),
    ...collectNodeAssetUrls(activeNode.value),
  ];
  await waitWithLoadingOverlay(initialUrls, '展卷备墨', '正在载入山河画卷与首章吟诵');
  assetPreloader.startBackgroundCaching(collectAllAssetUrls(ALL_NODES));
});

onBeforeUnmount(() => {
  flowToken++;
  loadingSessionToken++;
  activeLoadingSkipResolve = null;
  clearPhaseTimer();
  clearVeilTimer();
  clearIdleTimer();
  window.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('hashchange', handleHashChange);
  window.removeEventListener('pointermove', bumpIdleTimer);
  window.removeEventListener('touchstart', bumpIdleTimer);
  audioManager.dispose();
});
</script>

<template>
  <div
    class="app-shell"
    @touchstart.passive="handleTouchStart"
    @touchend.passive="handleTouchEnd"
  >
    <!-- Live generative ink-wash landscape -->
    <InkCanvas
      ref="inkCanvasRef"
      :palette="activePalette"
      :motif="activeMotif"
      :season="activeSeason"
      :scene-motion="phase === 'intro' || phase === 'history' ? 'dynamic' : 'still'"
      :reduced-motion="settings.reducedMotion"
      :paused="false"
      :background-image-url="activeBackgroundImageUrl"
    />

    <!-- Opening curtain -->
    <Transition name="curtain-fade">
      <IntroOverlay
        v-if="!hasEntered"
        :era-count="ERAS.length"
        :node-count="ALL_NODES.length"
        :poem-count="totalPoemsCount"
        :target-hint="introTargetHint"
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
        :narrative-sync="narrativeVoiceActive ? narrativeSync : null"
        :narrative-pending="narrativeVoicePending"
        :narrative-session-key="narrativeSessionKey"
        @select-phase="handleSelectPhase"
        @select-poem="handleSelectPoem"
        @jump-line="handleJumpLine"
        @advance="handleAdvanceFromInsight"
        @narrative-complete="handleNarrativeComplete"
        @replay-narrative="handleReplayNarrative"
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
          @toggle-mute="handleToggleMute"
          @update-volume="handleUpdateVolume"
          @update-speech-rate="handleUpdateSpeechRate"
        />
      </footer>

      <!-- Full-Scroll Chapter Index Drawer -->
      <IndexDrawer
        :visible="showIndexDrawer"
        :eras="ERAS"
        :nodes="ALL_NODES"
        :active-node-index="activeNodeIndex"
        :active-poem-index="activePoemIndex"
        @close="showIndexDrawer = false"
        @select-node="(idx, pIdx) => goToNode(idx, pIdx !== undefined ? { poemIndex: pIdx } : {})"
      />

      <!-- Era Overview & Key Events Drawer -->
      <EraOverviewDrawer
        :visible="showEraOverview"
        :era="activeEra"
        @close="showEraOverview = false"
      />

      <!-- Poetic Finale Curtain -->
      <FinaleCurtain
        :visible="showFinale"
        @restart="handleRestartJourney"
        @stay="handleStayOnFinal"
      />
    </template>

    <!-- Cross-era chapter interstitial -->
    <ChapterTransition
      :visible="chapterVeilVisible"
      :era="chapterVeilEra"
      :reduced-motion="settings.reducedMotion"
    />

    <!-- Fullscreen asset preloading overlay -->
    <LoadingOverlay
      :visible="loadingOverlay.visible"
      :title="loadingOverlay.title"
      :subtitle="loadingOverlay.subtitle"
      :loaded="loadingOverlay.loaded"
      :total="loadingOverlay.total"
      :reduced-motion="settings.reducedMotion"
      @skip="handleSkipLoading"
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
  opacity: 1;
  transition: opacity 0.85s ease;
}

.bottom-chrome::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: linear-gradient(
    to top,
    color-mix(in srgb, var(--pc-bg-bottom, #e2d8c6) 92%, transparent) 0%,
    color-mix(in srgb, var(--pc-bg-bottom, #e2d8c6) 66%, transparent) 58%,
    transparent 100%
  );
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 1.4rem, #000 100%);
  mask-image: linear-gradient(to bottom, transparent 0%, #000 1.4rem, #000 100%);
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

:global(.reduced-motion) .bottom-chrome,
:global(.reduced-motion) .curtain-fade-enter-active,
:global(.reduced-motion) .curtain-fade-leave-active {
  transition-duration: 0.12s;
}
</style>
