<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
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
    phase: PlaybackPhase;
    activeLineIndex: number;
    lineProgress: number;
    nodeIndex: number;
    totalNodes: number;
    paused?: boolean;
    reducedMotion?: boolean;
  }>(),
  {
    paused: false,
    reducedMotion: false,
  },
);

const emit = defineEmits<{
  (e: 'select-phase', phase: 'history' | 'poem' | 'insight'): void;
  (e: 'jump-line', index: number): void;
  (e: 'advance'): void;
  (e: 'narrative-complete'): void;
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

// ---------------------------------------------------------------------------
// Ink-fade character-by-character narrative reveal (History phase)
// ---------------------------------------------------------------------------
const CHAR_INTERVAL_MS = 65;
const PARAGRAPH_PAUSE_MS = 420;

const narrativeChars = computed(() =>
  props.node.narrative.map((para) => Array.from(para)),
);

const paragraphOffsets = computed(() => {
  const offsets: number[] = [];
  let acc = 0;
  for (const chars of narrativeChars.value) {
    offsets.push(acc);
    acc += chars.length;
  }
  return offsets;
});

const totalNarrativeChars = computed(() =>
  narrativeChars.value.reduce((sum, chars) => sum + chars.length, 0),
);

const revealedCount = ref(0);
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
  revealedCount.value = totalNarrativeChars.value;
  isNarrativeComplete.value = true;
  const key = props.node.id;
  if (effectiveTab.value === 'history' && emittedForNodeKey !== key) {
    emittedForNodeKey = key;
    emit('narrative-complete');
  }
}

function isEndOfParagraph(count: number): boolean {
  for (let i = 0; i < narrativeChars.value.length - 1; i++) {
    const endIdx = paragraphOffsets.value[i] + narrativeChars.value[i].length;
    if (count === endIdx) return true;
  }
  return false;
}

function scheduleNextChar() {
  clearRevealTimer();
  if (effectiveTab.value !== 'history') return;
  if (isNarrativeComplete.value) return;
  if (props.reducedMotion || totalNarrativeChars.value === 0) {
    finishNarrativeReveal();
    return;
  }
  if (props.paused) return;

  if (revealedCount.value >= totalNarrativeChars.value) {
    finishNarrativeReveal();
    return;
  }

  const delay =
    revealedCount.value > 0 && isEndOfParagraph(revealedCount.value)
      ? PARAGRAPH_PAUSE_MS
      : CHAR_INTERVAL_MS;

  revealTimer = window.setTimeout(() => {
    revealedCount.value += 1;
    if (revealedCount.value >= totalNarrativeChars.value) {
      finishNarrativeReveal();
    } else {
      scheduleNextChar();
    }
  }, delay);
}

function resetAndStartReveal() {
  clearRevealTimer();
  emittedForNodeKey = '';
  if (effectiveTab.value !== 'history') return;

  if (props.reducedMotion || totalNarrativeChars.value === 0) {
    finishNarrativeReveal();
    return;
  }

  revealedCount.value = 0;
  isNarrativeComplete.value = false;
  scheduleNextChar();
}

function handleRevealAllClick() {
  if (isNarrativeComplete.value) return;
  finishNarrativeReveal();
}

watch(
  () => [props.node.id, effectiveTab.value] as const,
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
      scheduleNextChar();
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

onBeforeUnmount(() => {
  clearRevealTimer();
});

function handleLineClick(idx: number) {
  emit('jump-line', idx);
}
</script>

<template>
  <main class="stage" aria-live="polite">
    <!-- Top metadata hairline strip -->
    <header class="stage-meta">
      <div class="meta-left">
        <span class="meta-era">{{ era.name }}</span>
        <span class="meta-sep" aria-hidden="true">·</span>
        <span class="meta-year">{{ node.yearRange }}</span>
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
        <span class="meta-ordinal" aria-hidden="true">{{ nodeOrdinal }}</span>
      </div>
    </header>

    <!-- Main editorial breathing room -->
    <div class="stage-body">
      <Transition name="phase-fade" mode="out-in">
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
            :title="!isNarrativeComplete ? '轻点展开全文' : undefined"
            @click="handleRevealAllClick"
          >
            <p
              v-for="(chars, pIdx) in narrativeChars"
              :key="`${node.id}-p-${pIdx}`"
              class="narrative-para"
            >
              <span
                v-for="(ch, cIdx) in chars"
                :key="cIdx"
                class="ink-char"
                :class="{
                  'is-shown': paragraphOffsets[pIdx] + cIdx < revealedCount,
                }"
              >{{ ch }}</span>
            </p>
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
          </div>
        </section>

        <!-- POEM -->
        <section
          v-else-if="effectiveTab === 'poem'"
          :key="`poem-${node.id}-${poem.id}`"
          class="panel panel-poem"
          :class="{ 'is-long': isLongPoem }"
        >
          <header class="poem-header">
            <div class="poem-title-row">
              <h2 class="poem-title">{{ poem.title }}</h2>
              <span class="seal-mark seal-inline" aria-hidden="true">诗</span>
            </div>

            <p v-if="poem.subtitle" class="poem-subtitle">{{ poem.subtitle }}</p>

            <div class="poem-byline">
              <span class="poem-dynasty">{{ poem.dynasty }}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span class="poem-author">{{ poem.author }}</span>
              <span v-if="poem.authorDates" class="poem-dates">
                （{{ poem.authorDates }}）
              </span>
            </div>

            <div class="poem-dating">
              <span class="dating-item">
                <em class="dating-label">创作</em>
                {{ poem.compositionYear }}
              </span>
              <span v-if="showDepictedBadge" class="dating-item dating-depicted">
                <em class="dating-label">描写</em>
                {{ poem.depictedPeriod }}
              </span>
            </div>

            <p v-if="poem.certaintyNote" class="certainty-note">
              注：{{ poem.certaintyNote }}
            </p>
          </header>

          <div class="hairline hairline-center" aria-hidden="true" />

          <div class="poem-lines" role="list" aria-label="诗句">
            <div
              v-for="(line, idx) in poem.lines"
              :key="`${poem.id}-${idx}`"
              role="listitem"
              class="poem-line-wrap"
            >
              <button
                type="button"
                class="poem-line"
                :class="{
                  'is-active': idx === activeLineIndex,
                  'is-past': activeLineIndex >= 0 && idx < activeLineIndex,
                }"
                :aria-current="idx === activeLineIndex ? 'true' : undefined"
                :title="`跳至第 ${idx + 1} 句`"
                @click="handleLineClick(idx)"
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
              </button>
            </div>
          </div>

          <p class="poem-hint">轻点任意诗句可跳转朗诵</p>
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

          <h2 class="insight-heading">山河与诗心</h2>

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
              下一章山河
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
  padding: clamp(1rem, 2.5vw, 1.75rem) clamp(1.25rem, 4.5vw, 4rem) clamp(5.8rem, 11vh, 7.2rem);
  color: var(--pc-text-primary, #1f1c18);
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

.meta-era {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-weight: 500;
  color: var(--pc-text-primary, #1f1c18);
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
  gap: 1.2rem;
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
.ghost-link:focus-visible,
.poem-line:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 3px;
}

.meta-ordinal {
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: 0.86rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-muted, #6f685d);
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

.seal-inline {
  width: 1.4rem;
  height: 1.4rem;
  font-size: 0.72rem;
  margin-left: 0.55rem;
  vertical-align: middle;
}

.event-tag {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.78rem;
  letter-spacing: 0.16em;
  color: var(--pc-text-muted, #6f685d);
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
  font-style: normal;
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
}

.ink-char {
  opacity: 0;
  filter: blur(2px);
  transition:
    opacity 0.26s ease-out,
    filter 0.28s ease-out;
}

.ink-char.is-shown {
  opacity: 0.94;
  filter: blur(0);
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
  padding: 0.25rem 0.1rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.74rem;
  letter-spacing: 0.16em;
  color: var(--pc-text-muted, #6f685d);
  opacity: 0.78;
  cursor: pointer;
  transition: opacity 0.25s ease, color 0.25s ease;
}

.reveal-hint-btn:hover {
  opacity: 1;
  color: var(--pc-text-primary, #1f1c18);
}

.reveal-hint-btn:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 3px;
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
}

.poem-subtitle {
  margin: 0.35rem 0 0;
  font-size: 0.86rem;
  letter-spacing: 0.12em;
  color: var(--pc-text-secondary, #4a453c);
}

.poem-byline {
  margin-top: 0.7rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.92rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-secondary, #4a453c);
}

.poem-dates {
  font-size: 0.82rem;
  color: var(--pc-text-muted, #6f685d);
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
  appearance: none;
  background: transparent;
  border: none;
  padding: 0.2rem 0.65rem 0.42rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.08rem, 2.25vw, 1.5rem);
  font-weight: 300;
  line-height: 1.65;
  letter-spacing: 0.14em;
  color: var(--pc-text-secondary, #4a453c);
  opacity: 0.64;
  cursor: pointer;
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
  opacity: 0.52;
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

.poem-hint {
  margin: 1.35rem 0 0;
  font-size: 0.7rem;
  letter-spacing: 0.18em;
  color: var(--pc-text-muted, #6f685d);
  opacity: 0.65;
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
.phase-fade-enter-active,
.phase-fade-leave-active {
  transition: opacity 0.52s cubic-bezier(0.22, 1, 0.36, 1), transform 0.52s cubic-bezier(0.22, 1, 0.36, 1);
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
:global(.reduced-motion) .ink-char {
  transition-duration: 0.08s;
  transform: none !important;
  filter: none !important;
}

@media (max-width: 768px) {
  .meta-hide-sm {
    display: none;
  }

  .meta-ordinal {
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
</style>
