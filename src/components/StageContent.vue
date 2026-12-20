<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type {
  EraDefinition,
  HistoricalNode,
  PlaybackPhase,
  PoemAnnotation,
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
    verticalPoem?: boolean;
    narrativeProgress?: number;
  }>(),
  {
    activePoemIndex: 0,
    paused: false,
    reducedMotion: false,
    alreadySeenHistory: false,
    verticalPoem: false,
    narrativeProgress: undefined,
  },
);

const emit = defineEmits<{
  (e: 'select-phase', phase: 'history' | 'poem' | 'insight'): void;
  (e: 'select-poem', index: number): void;
  (e: 'jump-line', index: number): void;
  (e: 'advance'): void;
  (e: 'narrative-complete'): void;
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

const useVerticalLayout = computed(
  () => props.verticalPoem && props.poem.lines.length > 0 && props.poem.lines.length <= 8,
);

const isSpokenIntro = computed(
  () => props.phase === 'poem' && props.activeLineIndex === -1,
);

// ---------------------------------------------------------------------------
// Micro-annotations (longest-term-first non-overlapping split)
// ---------------------------------------------------------------------------
interface LineSegment {
  text: string;
  annotation?: PoemAnnotation;
}

const activeAnnotationKey = ref<string | null>(null);
const activeAnnotation = ref<PoemAnnotation | null>(null);
const poemLinesRef = ref<HTMLElement | null>(null);

function splitLineByAnnotations(text: string, annotations?: PoemAnnotation[]): LineSegment[] {
  if (!annotations || annotations.length === 0) {
    return [{ text }];
  }
  const sorted = [...annotations]
    .filter((a) => a.term && a.term.trim().length > 0)
    .sort((a, b) => b.term.length - a.term.length);

  if (sorted.length === 0) return [{ text }];

  const segments: LineSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let bestIdx = -1;
    let bestAnnot: PoemAnnotation | null = null;

    for (const annot of sorted) {
      const idx = text.indexOf(annot.term, cursor);
      if (idx === -1) continue;
      if (
        bestIdx === -1 ||
        idx < bestIdx ||
        (idx === bestIdx && bestAnnot && annot.term.length > bestAnnot.term.length)
      ) {
        bestIdx = idx;
        bestAnnot = annot;
      }
    }

    if (bestIdx === -1 || !bestAnnot) {
      segments.push({ text: text.slice(cursor) });
      break;
    }

    if (bestIdx > cursor) {
      segments.push({ text: text.slice(cursor, bestIdx) });
    }

    segments.push({
      text: bestAnnot.term,
      annotation: bestAnnot,
    });
    cursor = bestIdx + bestAnnot.term.length;
  }

  return segments;
}

const parsedPoemLines = computed(() =>
  props.poem.lines.map((line) => ({
    raw: line.text,
    segments: splitLineByAnnotations(line.text, props.poem.annotations),
  })),
);

function closeAnnotation() {
  activeAnnotationKey.value = null;
  activeAnnotation.value = null;
}

function handleAnnotClick(lineIdx: number, segIdx: number, annot: PoemAnnotation, e: MouseEvent) {
  e.stopPropagation();
  const key = `${props.poem.id}-${lineIdx}-${segIdx}`;
  if (activeAnnotationKey.value === key) {
    closeAnnotation();
  } else {
    activeAnnotationKey.value = key;
    activeAnnotation.value = annot;
  }
}

function handleLineClick(idx: number) {
  closeAnnotation();
  emit('jump-line', idx);
}

function handleDocumentClick(e: MouseEvent) {
  if (!activeAnnotation.value) return;
  const target = e.target as Node | null;
  if (poemLinesRef.value && target && !poemLinesRef.value.contains(target)) {
    closeAnnotation();
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && activeAnnotation.value) {
    closeAnnotation();
  }
}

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
  if (props.reducedMotion || props.alreadySeenHistory || totalNarrativeChars.value === 0) {
    finishNarrativeReveal();
    return;
  }
  // When voiced narration audio drives progress, do not run the timer.
  if (props.narrativeProgress !== undefined) return;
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

  if (props.reducedMotion || props.alreadySeenHistory || totalNarrativeChars.value === 0) {
    finishNarrativeReveal();
    return;
  }

  if (props.narrativeProgress !== undefined) {
    revealedCount.value = Math.round(
      Math.max(0, Math.min(1, props.narrativeProgress)) * totalNarrativeChars.value,
    );
    isNarrativeComplete.value = props.narrativeProgress >= 1;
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
  () => props.narrativeProgress,
  (prog) => {
    if (effectiveTab.value !== 'history') return;
    if (props.alreadySeenHistory || props.reducedMotion) return;
    if (prog === undefined) {
      if (!isNarrativeComplete.value && !props.paused) {
        scheduleNextChar();
      }
      return;
    }
    clearRevealTimer();
    const clamped = Math.max(0, Math.min(1, prog));
    revealedCount.value = Math.max(
      revealedCount.value,
      Math.round(clamped * totalNarrativeChars.value),
    );
    if (clamped >= 1 && !isNarrativeComplete.value) {
      isNarrativeComplete.value = true;
    }
  },
);

watch(
  () => [props.node.id, effectiveTab.value] as const,
  ([, tab]) => {
    closeAnnotation();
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

onMounted(() => {
  document.addEventListener('click', handleDocumentClick);
  window.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount(() => {
  clearRevealTimer();
  document.removeEventListener('click', handleDocumentClick);
  window.removeEventListener('keydown', handleKeydown);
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
          :class="{
            'is-long': isLongPoem,
            'is-vertical': useVerticalLayout,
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

          <div ref="poemLinesRef" class="poem-lines-shell">
            <div
              class="poem-lines"
              :class="{ 'vertical-columns': useVerticalLayout }"
              role="list"
              aria-label="诗句"
            >
              <div
                v-for="(parsed, idx) in parsedPoemLines"
                :key="`${poem.id}-${idx}`"
                role="listitem"
                class="poem-line-wrap"
              >
                <div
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
                  <span class="poem-line-text">
                    <template v-for="(seg, sIdx) in parsed.segments" :key="sIdx">
                      <span
                        v-if="seg.annotation"
                        class="pc-annot-term"
                        :class="{
                          'is-open': activeAnnotationKey === `${poem.id}-${idx}-${sIdx}`,
                        }"
                        role="button"
                        tabindex="0"
                        :aria-label="`注释：${seg.annotation.term}`"
                        :title="seg.annotation.reading ? `${seg.annotation.term}（${seg.annotation.reading}）` : seg.annotation.term"
                        @click="handleAnnotClick(idx, sIdx, seg.annotation, $event)"
                        @keydown.enter.stop.prevent="handleAnnotClick(idx, sIdx, seg.annotation, $event as unknown as MouseEvent)"
                      >{{ seg.text }}</span>
                      <template v-else>{{ seg.text }}</template>
                    </template>
                  </span>

                  <span
                    v-if="idx === activeLineIndex && !useVerticalLayout"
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

            <!-- Restrained floating gloss popover -->
            <Transition name="gloss-fade">
              <aside
                v-if="activeAnnotation"
                class="gloss-bar"
                role="note"
                aria-label="词句注释"
              >
                <div class="gloss-head">
                  <strong class="gloss-term">{{ activeAnnotation.term }}</strong>
                  <span v-if="activeAnnotation.reading" class="gloss-reading">
                    {{ activeAnnotation.reading }}
                  </span>
                  <button
                    type="button"
                    class="gloss-close"
                    aria-label="关闭注释"
                    @click="closeAnnotation"
                  >
                    ×
                  </button>
                </div>
                <p class="gloss-note">{{ activeAnnotation.note }}</p>
              </aside>
            </Transition>
          </div>

          <p class="poem-hint">
            {{
              poem.annotations && poem.annotations.length > 0
                ? '轻点虚线词句可看简注 · 轻点诗行跳转朗诵'
                : '轻点任意诗句可跳转朗诵'
            }}
          </p>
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
.poem-line:focus-visible,
.pc-annot-term:focus-visible {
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
  color: var(--pc-text-muted, #6f685d);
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
  transition: color 0.55s ease;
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

.poem-lines.vertical-columns {
  flex-direction: row-reverse;
  justify-content: center;
  align-items: flex-start;
  gap: clamp(1rem, 2.2vw, 1.85rem);
  padding: 0.6rem 0;
  min-height: 13rem;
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
  opacity: 0.64;
  cursor: pointer;
  user-select: none;
  transition:
    opacity 0.45s ease,
    color 0.45s ease,
    transform 0.45s ease;
}

.vertical-columns .poem-line {
  writing-mode: vertical-rl;
  text-orientation: upright;
  padding: 0.35rem 0.22rem;
  font-size: clamp(1.1rem, 2.1vw, 1.48rem);
  letter-spacing: 0.22em;
  line-height: 1.5;
  max-height: 22rem;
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

.vertical-columns .poem-line.is-active {
  border-right: 1px solid var(--pc-accent, #9a3b2e);
  transform: none;
}

.pc-annot-term {
  border-bottom: 1px dotted color-mix(in srgb, var(--pc-accent, #9a3b2e) 65%, transparent);
  cursor: help;
  transition: color 0.2s ease, border-color 0.2s ease;
}

.vertical-columns .pc-annot-term {
  border-bottom: none;
  border-left: 1px dotted color-mix(in srgb, var(--pc-accent, #9a3b2e) 65%, transparent);
}

.pc-annot-term:hover,
.pc-annot-term.is-open {
  color: var(--pc-accent, #9a3b2e);
  border-color: var(--pc-accent, #9a3b2e);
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

/* Floating gloss note */
.gloss-bar {
  margin: 1.05rem auto 0;
  max-width: 30rem;
  padding: 0.7rem 0.95rem;
  text-align: left;
  background: color-mix(in srgb, var(--pc-bg-mid, #eae4d8) 92%, transparent);
  border: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 18%, transparent);
  color: var(--pc-text-primary, #1f1c18);
}

.gloss-head {
  display: flex;
  align-items: baseline;
  gap: 0.55rem;
  margin-bottom: 0.28rem;
}

.gloss-term {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.88rem;
  font-weight: 500;
  color: var(--pc-accent, #9a3b2e);
  letter-spacing: 0.08em;
}

.gloss-reading {
  font-size: 0.76rem;
  color: var(--pc-text-muted, #6f685d);
  letter-spacing: 0.04em;
}

.gloss-close {
  margin-left: auto;
  appearance: none;
  background: transparent;
  border: none;
  color: var(--pc-text-muted, #6f685d);
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
}

.gloss-close:hover {
  color: var(--pc-text-primary, #1f1c18);
}

.gloss-note {
  margin: 0;
  font-size: 0.82rem;
  line-height: 1.72;
  color: var(--pc-text-secondary, #4a453c);
}

.gloss-fade-enter-active,
.gloss-fade-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}

.gloss-fade-enter-from,
.gloss-fade-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

.poem-hint {
  margin: 1.25rem 0 0;
  font-size: 0.7rem;
  letter-spacing: 0.16em;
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

/* Graceful fallback to horizontal on narrow mobile */
@media (max-width: 559px) {
  .poem-lines.vertical-columns {
    flex-direction: column;
    align-items: center;
    gap: 0.45rem;
    min-height: 0;
  }

  .vertical-columns .poem-line {
    writing-mode: horizontal-tb;
    text-orientation: mixed;
    max-height: none;
    letter-spacing: 0.08em;
  }

  .vertical-columns .poem-line.is-active {
    border-right: none;
  }
}
</style>
