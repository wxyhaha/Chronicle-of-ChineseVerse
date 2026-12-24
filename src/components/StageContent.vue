<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type {
  EraDefinition,
  HistoricalNode,
  PlaybackPhase,
  PoemEntry,
} from '../types/poetic';

const props = withDefaults(
  defineProps<{
    era: EraDefinition;
    node: HistoricalNode;
    poem: PoemEntry;
    activePoemIndex?: number;
    phase: PlaybackPhase;
    activeLineIndex: number;
    lineProgress: number;
    nodeIndex: number;
    totalNodes: number;
    paused?: boolean;
    reducedMotion?: boolean;
    alreadySeenHistory?: boolean;
    narrativeSync?: { paragraphIndex: number; paragraphProgress: number } | null;
    narrativePending?: boolean;
    narrativeSessionKey?: number;
  }>(),
  {
    activePoemIndex: 0,
    paused: false,
    reducedMotion: false,
    alreadySeenHistory: false,
    narrativeSync: null,
    narrativePending: false,
    narrativeSessionKey: 0,
  },
);

const emit = defineEmits<{
  (e: 'select-phase', phase: 'history' | 'poem' | 'insight'): void;
  (e: 'select-poem', index: number): void;
  (e: 'jump-line', index: number): void;
  (e: 'advance'): void;
  (e: 'narrative-complete'): void;
  (e: 'replay-narrative'): void;
  (e: 'open-index'): void;
  (e: 'open-era-overview'): void;
}>();

const effectiveTab = computed<'history' | 'poem' | 'insight'>(() => {
  if (props.phase === 'poem') return 'poem';
  if (props.phase === 'insight') return 'insight';
  return 'history';
});

const sealChar = computed(() => {
  const short = props.era.shortLabel?.trim() || '诗';
  return short.slice(0, 1);
});

const showDepictedBadge = computed(() => {
  return Boolean(props.poem.depictedPeriod && props.poem.depictedPeriod.trim().length > 0);
});

const nodeOrdinal = computed(() => {
  const cur = String(props.nodeIndex + 1).padStart(2, '0');
  const total = String(props.totalNodes).padStart(2, '0');
  return `${cur} / ${total}`;
});

const clampedProgress = computed(() => {
  const p = Number.isFinite(props.lineProgress) ? props.lineProgress : 0;
  return Math.max(0, Math.min(1, p));
});

const isLongPoem = computed(() => props.poem.lines.length >= 10);

const isSpokenIntro = computed(
  () => props.phase === 'poem' && props.activeLineIndex === -1,
);

// ---------------------------------------------------------------------------
// Long-poem centered auto-scroll (respects user manual scroll for 4s)
// ---------------------------------------------------------------------------
const stageBodyRef = ref<HTMLElement | null>(null);
const canScrollTop = ref(false);
const canScrollBottom = ref(false);
const poemLineEls = new Map<number, HTMLElement>();
let userScrollHoldUntil = 0;

function updateScrollFade() {
  const body = stageBodyRef.value;
  if (!body) {
    canScrollTop.value = false;
    canScrollBottom.value = false;
    return;
  }
  const maxScroll = body.scrollHeight - body.clientHeight;
  if (maxScroll <= 4) {
    canScrollTop.value = false;
    canScrollBottom.value = false;
    return;
  }
  canScrollTop.value = body.scrollTop > 4;
  canScrollBottom.value = body.scrollTop < maxScroll - 4;
}

const stageBodyClasses = computed(() => ({
  'fade-top': canScrollTop.value,
  'fade-bottom': canScrollBottom.value,
}));

function setPoemLineRef(idx: number, el: unknown) {
  if (el instanceof HTMLElement) {
    poemLineEls.set(idx, el);
  } else {
    poemLineEls.delete(idx);
  }
}

function markUserScroll() {
  userScrollHoldUntil = Date.now() + 4000;
}

function scrollActiveLineIntoView(force = false) {
  if (effectiveTab.value !== 'poem' || props.activeLineIndex < 0) return;
  const body = stageBodyRef.value;
  const lineEl = poemLineEls.get(props.activeLineIndex);
  if (!body || !lineEl) return;
  if (body.scrollHeight <= body.clientHeight + 4) return;
  if (!force && Date.now() < userScrollHoldUntil) return;

  const bodyRect = body.getBoundingClientRect();
  const lineRect = lineEl.getBoundingClientRect();
  const rawTarget =
    body.scrollTop + (lineRect.top - bodyRect.top) - (bodyRect.height - lineRect.height) / 2;
  const maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
  const targetTop = Math.max(0, Math.min(maxScroll, rawTarget));

  body.scrollTo({
    top: targetTop,
    behavior: props.reducedMotion ? 'auto' : 'smooth',
  });
}

function handleLineClick(idx: number) {
  userScrollHoldUntil = 0;
  emit('jump-line', idx);
  void nextTick(() => scrollActiveLineIntoView(true));
}

watch(
  () => props.activeLineIndex,
  async () => {
    await nextTick();
    scrollActiveLineIntoView(false);
  },
);

watch(
  () => [props.node.id, props.poem.id, effectiveTab.value] as const,
  async () => {
    userScrollHoldUntil = 0;
    await nextTick();
    if (stageBodyRef.value) {
      stageBodyRef.value.scrollTop = 0;
    }
    updateScrollFade();
    if (effectiveTab.value === 'poem' && props.activeLineIndex >= 0) {
      scrollActiveLineIntoView(true);
    }
  },
);

// ---------------------------------------------------------------------------
// Paragraph-synced narrative reveal (History phase · exact paragraph timing)
// ---------------------------------------------------------------------------
const revealedParagraphCount = ref(0);
const activeParagraphIndex = ref(-1);
const isNarrativeComplete = ref(false);
let revealTimer: number | null = null;
let emittedForNodeKey = '';

function clearRevealTimer() {
  if (revealTimer !== null) {
    window.clearTimeout(revealTimer);
    revealTimer = null;
  }
}

function finishNarrativeReveal() {
  clearRevealTimer();
  revealedParagraphCount.value = props.node.narrative.length;
  activeParagraphIndex.value = -1;
  isNarrativeComplete.value = true;
  const key = `${props.node.id}#${props.narrativeSessionKey}`;
  if (effectiveTab.value === 'history' && emittedForNodeKey !== key) {
    emittedForNodeKey = key;
    emit('narrative-complete');
  }
}

function scheduleNextParagraph() {
  clearRevealTimer();
  if (effectiveTab.value !== 'history') return;
  if (isNarrativeComplete.value) return;
  const total = props.node.narrative.length;
  if (props.reducedMotion || props.alreadySeenHistory || total === 0) {
    finishNarrativeReveal();
    return;
  }
  // When voiced narration audio is buffering or driving progress, do not run the timer.
  if (props.narrativePending || props.narrativeSync !== null) return;
  if (props.paused) return;

  if (revealedParagraphCount.value === 0) {
    revealedParagraphCount.value = 1;
    activeParagraphIndex.value = 0;
  }

  const currentIdx = Math.max(0, Math.min(total - 1, revealedParagraphCount.value - 1));
  const paraLen = (props.node.narrative[currentIdx] ?? '').length;
  const delayMs = Math.max(2400, paraLen * 140);

  revealTimer = window.setTimeout(() => {
    if (revealedParagraphCount.value >= total) {
      finishNarrativeReveal();
    } else {
      revealedParagraphCount.value += 1;
      activeParagraphIndex.value = revealedParagraphCount.value - 1;
      scheduleNextParagraph();
    }
  }, delayMs);
}

function applyNarrativeSync(sync: { paragraphIndex: number; paragraphProgress: number }) {
  const total = props.node.narrative.length;
  if (total === 0) {
    finishNarrativeReveal();
    return;
  }
  const idx =
    sync.paragraphIndex >= 0
      ? Math.min(total - 1, sync.paragraphIndex)
      : Math.min(total - 1, Math.floor(Math.max(0, Math.min(0.9999, sync.paragraphProgress)) * total));

  if (idx >= total - 1 && sync.paragraphProgress >= 1) {
    revealedParagraphCount.value = total;
    activeParagraphIndex.value = -1;
    isNarrativeComplete.value = true;
    return;
  }

  revealedParagraphCount.value = Math.max(revealedParagraphCount.value, idx + 1);
  activeParagraphIndex.value = idx;
}

function resetAndStartReveal() {
  clearRevealTimer();
  emittedForNodeKey = '';
  if (effectiveTab.value !== 'history') return;

  if (props.reducedMotion || props.alreadySeenHistory || props.node.narrative.length === 0) {
    finishNarrativeReveal();
    return;
  }

  if (props.narrativeSync !== null) {
    revealedParagraphCount.value = 0;
    activeParagraphIndex.value = -1;
    isNarrativeComplete.value = false;
    applyNarrativeSync(props.narrativeSync);
    return;
  }

  revealedParagraphCount.value = 0;
  activeParagraphIndex.value = -1;
  isNarrativeComplete.value = false;
  if (!props.narrativePending) {
    scheduleNextParagraph();
  }
}

function handleRevealAllClick() {
  if (isNarrativeComplete.value) return;
  finishNarrativeReveal();
}

watch(
  () => props.narrativeSync,
  (sync) => {
    if (effectiveTab.value !== 'history') return;
    if (props.alreadySeenHistory || props.reducedMotion) return;
    if (!sync) {
      if (!props.narrativePending && !isNarrativeComplete.value && !props.paused) {
        scheduleNextParagraph();
      }
      return;
    }
    clearRevealTimer();
    applyNarrativeSync(sync);
  },
);

watch(
  () => props.narrativePending,
  (pending, prevPending) => {
    if (effectiveTab.value !== 'history') return;
    if (pending) {
      clearRevealTimer();
    } else if (prevPending && props.narrativeSync === null && !isNarrativeComplete.value && !props.paused) {
      scheduleNextParagraph();
    }
  },
);

watch(
  () => [props.node.id, effectiveTab.value, props.narrativeSessionKey] as const,
  ([, tab]) => {
    if (tab === 'history') {
      resetAndStartReveal();
    } else {
      clearRevealTimer();
    }
  },
  { immediate: true },
);

watch(
  () => props.paused,
  (isPaused) => {
    if (effectiveTab.value !== 'history') return;
    if (isPaused) {
      clearRevealTimer();
    } else if (!isNarrativeComplete.value) {
      scheduleNextParagraph();
    }
  },
);

watch(
  () => props.reducedMotion,
  (reduced) => {
    if (reduced && effectiveTab.value === 'history' && !isNarrativeComplete.value) {
      finishNarrativeReveal();
    }
  },
);

onMounted(() => {
  window.addEventListener('resize', updateScrollFade, { passive: true });
  void nextTick(updateScrollFade);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateScrollFade);
  clearRevealTimer();
  poemLineEls.clear();
});
</script>

<template>
  <main class="stage" aria-live="polite">
    <!-- Top metadata hairline strip -->
    <header class="stage-meta">
      <div class="meta-left">
        <button
          type="button"
          class="meta-era-btn"
          title="本朝脉络与大事记"
          aria-label="查看本朝脉络与大事记"
          @click="emit('open-era-overview')"
        >
          <span class="meta-era-dot" aria-hidden="true" />
          <span class="meta-era">{{ era.name }}</span>
        </button>
        <span class="meta-sep meta-hide-xs" aria-hidden="true">·</span>
        <span class="meta-year meta-hide-xs">{{ node.yearRange }}</span>
        <span class="meta-sep meta-hide-sm" aria-hidden="true">·</span>
        <span class="meta-node meta-hide-sm">{{ node.title }}</span>
        <span class="meta-sep meta-hide-sm" aria-hidden="true">·</span>
        <span class="meta-genre meta-hide-sm">{{ poem.genre }}</span>
      </div>

      <div class="meta-right">
        <nav class="phase-tabs" aria-label="篇章视图切换">
          <button
            type="button"
            class="phase-tab"
            :class="{ active: effectiveTab === 'history' }"
            @click="emit('select-phase', 'history')"
          >
            历史
          </button>
          <button
            type="button"
            class="phase-tab"
            :class="{ active: effectiveTab === 'poem' }"
            @click="emit('select-phase', 'poem')"
          >
            诗歌
          </button>
          <button
            type="button"
            class="phase-tab"
            :class="{ active: effectiveTab === 'insight' }"
            @click="emit('select-phase', 'insight')"
          >
            解读
          </button>
        </nav>

        <button
          type="button"
          class="meta-ordinal-btn"
          title="全卷目录"
          aria-label="打开全卷目录"
          @click="emit('open-index')"
        >
          {{ nodeOrdinal }}
        </button>
      </div>
    </header>

    <!-- Main editorial breathing room -->
    <div
      ref="stageBodyRef"
      class="stage-body"
      :class="stageBodyClasses"
      @scroll.passive="updateScrollFade"
      @wheel.passive="markUserScroll"
      @touchmove.passive="markUserScroll"
    >
      <Transition name="phase-fade" mode="out-in" @after-enter="updateScrollFade">
        <!-- HISTORY / INTRO -->
        <section
          v-if="effectiveTab === 'history'"
          :key="`history-${node.id}`"
          class="panel panel-history"
        >
          <div class="seal-row">
            <span class="seal-mark" aria-hidden="true">{{ sealChar }}</span>
            <span v-if="node.historicalEvent" class="event-tag">
              {{ node.historicalEvent }}
            </span>
          </div>

          <h2 class="node-title">{{ node.title }}</h2>
          <p class="node-atmosphere">{{ node.atmosphere }}</p>

          <div class="hairline" aria-hidden="true" />

          <div
            class="narrative-group"
            :class="{ 'is-revealing': !isNarrativeComplete }"
            @click="handleRevealAllClick"
          >
            <p
              v-for="(para, pIdx) in node.narrative"
              :key="`${node.id}-p-${pIdx}`"
              class="narrative-para"
              :class="{
                'is-hidden': !isNarrativeComplete && pIdx >= revealedParagraphCount,
                'is-past': !isNarrativeComplete && activeParagraphIndex >= 0 && pIdx < activeParagraphIndex,
                'is-active': !isNarrativeComplete && pIdx === activeParagraphIndex,
                'is-done': isNarrativeComplete,
              }"
            >{{ para }}</p>
          </div>

          <div class="inline-action">
            <button
              type="button"
              class="ghost-link"
              @click="emit('select-phase', 'poem')"
            >
              聆听此篇 · 《{{ poem.title }}》
              <span aria-hidden="true">→</span>
            </button>

            <button
              v-if="!isNarrativeComplete"
              type="button"
              class="reveal-hint-btn"
              @click="handleRevealAllClick"
            >
              轻点展开全文
            </button>
            <button
              v-else-if="node.narrativeAudioUrl"
              type="button"
              class="reveal-hint-btn"
              @click="emit('replay-narrative')"
            >
              重听旁白
            </button>
          </div>
        </section>

        <!-- POEM -->
        <section
          v-else-if="effectiveTab === 'poem'"
          :key="`poem-${node.id}-${poem.id}`"
          class="panel panel-poem"
          :class="{
            'is-long': isLongPoem,
          }"
        >
          <header
            class="poem-header"
            :class="{ 'is-spoken-intro': isSpokenIntro }"
          >
            <nav
              v-if="node.poems.length > 1"
              class="poem-switcher"
              aria-label="本章篇目切换"
            >
              <button
                v-for="(p, pIdx) in node.poems"
                :key="p.id"
                type="button"
                class="poem-switch-btn"
                :class="{ active: pIdx === activePoemIndex }"
                @click="emit('select-poem', pIdx)"
              >
                《{{ p.title }}》
              </button>
            </nav>

            <div class="poem-title-row">
              <h2 class="poem-title">{{ poem.title }}</h2>
            </div>

            <div class="poem-byline">
              <span class="poem-dynasty">{{ poem.dynasty }}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span class="poem-author">{{ poem.author }}</span>
            </div>
          </header>

          <div class="hairline hairline-center" aria-hidden="true" />

          <div class="poem-lines-shell">
            <div
              class="poem-lines"
              role="list"
              aria-label="诗句"
            >
              <div
                v-for="(line, idx) in poem.lines"
                :key="`${poem.id}-${idx}`"
                role="listitem"
                class="poem-line-wrap"
              >
                <div
                  :ref="(el) => setPoemLineRef(idx, el)"
                  role="button"
                  tabindex="0"
                  class="poem-line"
                  :class="{
                    'is-active': idx === activeLineIndex,
                    'is-past': activeLineIndex >= 0 && idx < activeLineIndex,
                  }"
                  :aria-current="idx === activeLineIndex ? 'true' : undefined"
                  :title="`跳至第 ${idx + 1} 句`"
                  @click="handleLineClick(idx)"
                  @keydown.enter.prevent="handleLineClick(idx)"
                  @keydown.space.prevent="handleLineClick(idx)"
                >
                  <span class="poem-line-text">{{ line.text }}</span>

                  <span
                    v-if="idx === activeLineIndex"
                    class="line-progress-track"
                    aria-hidden="true"
                  >
                    <span
                      class="line-progress-fill"
                      :style="{ transform: `scaleX(${clampedProgress})` }"
                    />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- INSIGHT -->
        <section
          v-else
          :key="`insight-${node.id}-${poem.id}`"
          class="panel panel-insight"
        >
          <div class="seal-row">
            <span class="seal-mark" aria-hidden="true">{{ sealChar }}</span>
            <span class="event-tag">《{{ poem.title }}》 · {{ poem.author }}</span>
          </div>

          <nav
            v-if="node.poems.length > 1"
            class="poem-switcher poem-switcher-left"
            aria-label="本章篇目切换"
          >
            <button
              v-for="(p, pIdx) in node.poems"
              :key="p.id"
              type="button"
              class="poem-switch-btn"
              :class="{ active: pIdx === activePoemIndex }"
              @click="emit('select-poem', pIdx)"
            >
              《{{ p.title }}》
            </button>
          </nav>

          <h2 class="insight-heading">山河与诗心</h2>

          <div class="poem-dating poem-dating-left">
            <span class="dating-item">
              <em class="dating-label">创作</em>
              {{ poem.compositionYear }}
            </span>
            <span v-if="showDepictedBadge" class="dating-item dating-depicted">
              <em class="dating-label">描写</em>
              {{ poem.depictedPeriod }}
            </span>
          </div>
          <p v-if="poem.certaintyNote" class="certainty-note certainty-note-left">
            注：{{ poem.certaintyNote }}
          </p>

          <div class="insight-grid">
            <article class="insight-block">
              <h3 class="insight-label">历史经纬</h3>
              <p class="insight-text">{{ poem.historicalLink }}</p>
            </article>

            <div class="insight-divider" aria-hidden="true" />

            <article class="insight-block">
              <h3 class="insight-label">文本品读</h3>
              <p class="insight-text">{{ poem.appreciation }}</p>
            </article>
          </div>

          <div class="insight-footer">
            <p class="copyright-note">{{ poem.copyrightNote }}</p>
            <button
              type="button"
              class="ghost-link"
              @click="emit('advance')"
            >
              {{ nodeIndex >= totalNodes - 1 ? '全卷终 · 回望' : '下一章山河' }}
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </section>
      </Transition>
    </div>
  </main>
</template>

<style scoped>
.stage {
  position: relative;
  z-index: 10;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: clamp(1rem, 2.5vw, 1.75rem) clamp(1.25rem, 4.5vw, 4rem) clamp(7.8rem, 15vh, 8.8rem);
  color: var(--pc-text-primary, #1f1c18);
  text-shadow: var(--pc-text-halo, none);
  overflow: hidden;
}

/* Top metadata strip */
.stage-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding-bottom: 0.7rem;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 14%, transparent);
  font-size: 0.78rem;
  letter-spacing: 0.12em;
  color: var(--pc-text-secondary, #4a453c);
  flex-shrink: 0;
}

.meta-left {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-era-btn {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  padding: 0.08rem 0.1rem;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  cursor: pointer;
  transition: border-color 0.25s ease, color 0.25s ease;
}

.meta-era-btn:hover {
  border-bottom-color: color-mix(in srgb, var(--pc-accent, #9a3b2e) 65%, transparent);
}

.meta-era-btn:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 3px;
}

.meta-era-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--pc-accent, #9a3b2e);
  opacity: 0.78;
}

.meta-era {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-weight: 500;
  color: var(--pc-text-primary, #1f1c18);
}

.poem-switcher {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.4rem 1.1rem;
  margin-bottom: 0.95rem;
}

.poem-switcher-left {
  justify-content: flex-start;
  margin-bottom: 0.85rem;
}

.poem-switch-btn {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  padding: 0.16rem 0.1rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.78rem;
  letter-spacing: 0.1em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
  transition: color 0.22s ease, border-color 0.22s ease;
}

.poem-switch-btn:hover {
  color: var(--pc-text-primary, #1f1c18);
}

.poem-switch-btn.active {
  color: var(--pc-accent, #9a3b2e);
  border-bottom-color: var(--pc-accent, #9a3b2e);
}

.poem-switch-btn:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 3px;
}

.meta-year {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  color: var(--pc-text-muted, #6f685d);
}

.meta-node,
.meta-genre {
  color: var(--pc-text-secondary, #4a453c);
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-sep {
  opacity: 0.4;
}

.meta-right {
  display: flex;
  align-items: center;
  gap: 1.1rem;
  flex-shrink: 0;
}

.phase-tabs {
  display: inline-flex;
  align-items: center;
  gap: 0.85rem;
}

.phase-tab {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  padding: 0.18rem 0.1rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.78rem;
  letter-spacing: 0.16em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
  transition: color 0.25s ease, border-color 0.25s ease;
}

.phase-tab:hover {
  color: var(--pc-text-primary, #1f1c18);
}

.phase-tab.active {
  color: var(--pc-text-primary, #1f1c18);
  border-bottom-color: var(--pc-accent, #9a3b2e);
}

.phase-tab:focus-visible,
.meta-ordinal-btn:focus-visible,
.ghost-link:focus-visible,
.poem-line:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 3px;
}

.meta-ordinal-btn {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  padding: 0.12rem 0.2rem;
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: 0.88rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-secondary, #4a453c);
  cursor: pointer;
  transition: color 0.25s ease, border-color 0.25s ease;
}

.meta-ordinal-btn:hover {
  color: var(--pc-text-primary, #1f1c18);
  border-bottom-color: color-mix(in srgb, var(--pc-accent, #9a3b2e) 65%, transparent);
}

/* Main stage body */
.stage-body {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow-y: auto;
  padding: clamp(1rem, 3vh, 2.2rem) 0;
  scrollbar-width: none;
}

.stage-body::-webkit-scrollbar {
  display: none;
}

.stage-body.fade-top {
  -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 1.75rem, #000 100%);
  mask-image: linear-gradient(to bottom, transparent 0%, #000 1.75rem, #000 100%);
}

.stage-body.fade-bottom {
  -webkit-mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 2rem), transparent 100%);
  mask-image: linear-gradient(to bottom, #000 0%, #000 calc(100% - 2rem), transparent 100%);
}

.stage-body.fade-top.fade-bottom {
  -webkit-mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    #000 1.75rem,
    #000 calc(100% - 2rem),
    transparent 100%
  );
  mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    #000 1.75rem,
    #000 calc(100% - 2rem),
    transparent 100%
  );
}

.panel {
  width: 100%;
  max-width: 46rem;
  margin: auto;
}

.panel-history {
  max-width: 42rem;
}

.panel-insight {
  max-width: 50rem;
}

/* Seal stamp accent */
.seal-row {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  margin-bottom: 1.15rem;
}

.seal-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.55rem;
  height: 1.55rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.76rem;
  font-weight: 500;
  line-height: 1;
  color: var(--pc-accent, #9a3b2e);
  border: 1px solid color-mix(in srgb, var(--pc-accent, #9a3b2e) 72%, transparent);
  flex-shrink: 0;
}

.event-tag {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.78rem;
  letter-spacing: 0.16em;
  color: var(--pc-text-secondary, #4a453c);
}

.hairline {
  width: 2.6rem;
  height: 1px;
  margin: 1.35rem 0 1.45rem;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 28%, transparent);
}

.hairline-center {
  margin: 1.15rem auto 1.35rem;
}

/* History view */
.node-title {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.65rem, 3.6vw, 2.5rem);
  font-weight: 400;
  line-height: 1.35;
  letter-spacing: 0.08em;
  color: var(--pc-text-primary, #1f1c18);
}

.node-atmosphere {
  margin: 0.8rem 0 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(0.92rem, 1.5vw, 1.05rem);
  line-height: 1.7;
  letter-spacing: 0.12em;
  color: var(--pc-text-secondary, #4a453c);
}

.narrative-group {
  display: flex;
  flex-direction: column;
  gap: 0.95rem;
}

.narrative-group.is-revealing {
  cursor: pointer;
}

.narrative-para {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(0.92rem, 1.35vw, 1.02rem);
  font-weight: 300;
  line-height: 1.95;
  letter-spacing: 0.04em;
  color: var(--pc-text-primary, #1f1c18);
  text-align: justify;
  opacity: 0.95;
  transform: translateY(0);
  transition:
    opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
}

.narrative-para.is-hidden {
  opacity: 0;
  transform: translateY(8px);
}

.narrative-para.is-past {
  opacity: 0.66;
}

.narrative-para.is-active,
.narrative-para.is-done {
  opacity: 0.98;
}

.inline-action {
  margin-top: 1.7rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.reveal-hint-btn {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-secondary, #4a453c) 38%, transparent);
  padding: 0.25rem 0.12rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.76rem;
  letter-spacing: 0.16em;
  color: var(--pc-text-secondary, #4a453c);
  text-shadow: var(--pc-text-halo, none);
  cursor: pointer;
  transition: color 0.25s ease, border-color 0.25s ease;
}

.reveal-hint-btn:hover {
  color: var(--pc-accent, #9a3b2e);
  border-bottom-color: var(--pc-accent, #9a3b2e);
}

.ghost-link {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 28%, transparent);
  padding: 0.3rem 0.1rem;
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.86rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-primary, #1f1c18);
  cursor: pointer;
  transition: color 0.25s ease, border-color 0.25s ease, gap 0.25s ease;
}

.ghost-link:hover {
  color: var(--pc-accent, #9a3b2e);
  border-bottom-color: var(--pc-accent, #9a3b2e);
  gap: 0.85rem;
}

/* Poem view */
.panel-poem {
  text-align: center;
  max-width: 48rem;
  padding-block: 0.5rem 1.5rem;
}

.poem-header {
  transition: transform 0.6s ease, opacity 0.6s ease;
}

.poem-header.is-spoken-intro .poem-title {
  color: var(--pc-accent, #9a3b2e);
  text-shadow: 0 0 18px color-mix(in srgb, var(--pc-accent, #9a3b2e) 18%, transparent);
}

.poem-header.is-spoken-intro .poem-byline {
  color: var(--pc-text-primary, #1f1c18);
}

.poem-title-row {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.poem-title {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.55rem, 3.2vw, 2.25rem);
  font-weight: 400;
  letter-spacing: 0.16em;
  color: var(--pc-text-primary, #1f1c18);
  transition: color 0.55s ease, text-shadow 0.55s ease;
}

.poem-byline {
  margin-top: 0.7rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.92rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-secondary, #4a453c);
  transition: color 0.55s ease;
}

.poem-dating {
  margin-top: 0.65rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.45rem 1.15rem;
  font-size: 0.74rem;
  letter-spacing: 0.08em;
  color: var(--pc-text-muted, #6f685d);
}

.dating-item {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

.dating-label {
  font-style: normal;
  padding: 0.05rem 0.32rem;
  border: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 22%, transparent);
  color: var(--pc-text-secondary, #4a453c);
  font-size: 0.68rem;
  letter-spacing: 0.1em;
}

.dating-depicted .dating-label {
  border-color: color-mix(in srgb, var(--pc-accent, #9a3b2e) 55%, transparent);
  color: var(--pc-accent, #9a3b2e);
}

.certainty-note {
  margin: 0.45rem auto 0;
  max-width: 34rem;
  font-size: 0.72rem;
  line-height: 1.6;
  color: var(--pc-text-muted, #6f685d);
  opacity: 0.85;
}

.poem-lines-shell {
  position: relative;
}

.poem-lines {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(0.45rem, 1.3vh, 0.88rem);
}

.panel-poem.is-long .poem-lines {
  gap: clamp(0.28rem, 0.85vh, 0.56rem);
}

.poem-line-wrap {
  max-width: 100%;
}

.poem-line {
  position: relative;
  display: inline-block;
  padding: 0.2rem 0.65rem 0.42rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.08rem, 2.25vw, 1.5rem);
  font-weight: 300;
  line-height: 1.65;
  letter-spacing: 0.14em;
  color: var(--pc-text-secondary, #4a453c);
  opacity: 0.82;
  cursor: pointer;
  user-select: none;
  transition:
    opacity 0.45s ease,
    color 0.45s ease,
    transform 0.45s ease;
}

.panel-poem.is-long .poem-line {
  font-size: clamp(0.95rem, 1.75vw, 1.24rem);
  line-height: 1.5;
  letter-spacing: 0.1em;
}

.poem-line:hover {
  opacity: 0.92;
  color: var(--pc-text-primary, #1f1c18);
}

.poem-line.is-past {
  opacity: 0.66;
}

.poem-line.is-active {
  opacity: 1;
  font-weight: 400;
  color: var(--pc-text-primary, #1f1c18);
  transform: scale(1.02);
}

.line-progress-track {
  position: absolute;
  left: 0.65rem;
  right: 0.65rem;
  bottom: 0.12rem;
  height: 1px;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 16%, transparent);
  overflow: hidden;
}

.line-progress-fill {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--pc-accent, #9a3b2e);
  transform-origin: left center;
  transition: transform 0.14s linear;
}

/* Insight view */
.insight-heading {
  margin: 0 0 1.6rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.5rem, 3vw, 2.05rem);
  font-weight: 400;
  letter-spacing: 0.16em;
  color: var(--pc-text-primary, #1f1c18);
}

.poem-dating-left {
  justify-content: flex-start;
  margin-top: -0.65rem;
  margin-bottom: 1.15rem;
}

.certainty-note-left {
  margin: -0.65rem 0 1.35rem;
  max-width: none;
  text-align: left;
}

.insight-grid {
  display: grid;
  grid-template-columns: 1fr 1px 1fr;
  gap: 0 clamp(1.5rem, 3.5vw, 2.6rem);
  align-items: start;
}

.insight-divider {
  width: 1px;
  height: 100%;
  min-height: 7rem;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 15%, transparent);
}

.insight-label {
  margin: 0 0 0.75rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.84rem;
  font-weight: 500;
  letter-spacing: 0.2em;
  color: var(--pc-accent, #9a3b2e);
}

.insight-text {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(0.9rem, 1.3vw, 0.98rem);
  font-weight: 300;
  line-height: 1.98;
  letter-spacing: 0.03em;
  color: var(--pc-text-primary, #1f1c18);
  opacity: 0.92;
  text-align: justify;
}

.insight-footer {
  margin-top: 2rem;
  padding-top: 1rem;
  border-top: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 12%, transparent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.copyright-note {
  margin: 0;
  font-size: 0.72rem;
  line-height: 1.5;
  letter-spacing: 0.04em;
  color: var(--pc-text-muted, #6f685d);
}

/* Phase fade transitions */
.phase-fade-enter-active {
  transition: opacity 0.36s cubic-bezier(0.22, 1, 0.36, 1), transform 0.36s cubic-bezier(0.22, 1, 0.36, 1);
}

.phase-fade-leave-active {
  transition: opacity 0.24s cubic-bezier(0.4, 0, 1, 1), transform 0.24s cubic-bezier(0.4, 0, 1, 1);
}

.phase-fade-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.phase-fade-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

:global(.reduced-motion) .phase-fade-enter-active,
:global(.reduced-motion) .phase-fade-leave-active,
:global(.reduced-motion) .poem-line,
:global(.reduced-motion) .narrative-para {
  transition-duration: 0.08s;
  transform: none !important;
  filter: none !important;
}

@media (max-height: 700px) {
  .stage {
    padding-top: 0.75rem;
  }

  .stage-meta {
    padding-bottom: 0.5rem;
  }

  .stage-body {
    padding-block: 0.5rem;
  }

  .seal-row {
    margin-bottom: 0.65rem;
  }

  .node-title {
    font-size: clamp(1.45rem, 3vw, 2.05rem);
    line-height: 1.28;
  }

  .node-atmosphere {
    margin-top: 0.45rem;
    font-size: 0.92rem;
    line-height: 1.5;
  }

  .hairline {
    margin: 0.85rem 0 0.95rem;
  }

  .narrative-group {
    gap: 0.6rem;
  }

  .narrative-para {
    font-size: 0.92rem;
    line-height: 1.72;
  }

  .inline-action {
    margin-top: 1.05rem;
  }
}

@media (max-width: 768px) {
  .meta-hide-sm {
    display: none;
  }

  .insight-grid {
    grid-template-columns: 1fr;
    gap: 1.4rem;
  }

  .insight-divider {
    width: 100%;
    height: 1px;
    min-height: 0;
  }

  .poem-line {
    letter-spacing: 0.08em;
    padding-inline: 0.25rem;
  }

  .panel-poem.is-long .poem-line {
    font-size: 0.92rem;
    letter-spacing: 0.05em;
  }
}

@media (max-width: 480px) {
  .meta-hide-xs {
    display: none;
  }

  .stage-meta {
    gap: 0.6rem;
  }

  .meta-right {
    gap: 0.7rem;
  }

  .phase-tabs {
    gap: 0.65rem;
  }
}
</style>
