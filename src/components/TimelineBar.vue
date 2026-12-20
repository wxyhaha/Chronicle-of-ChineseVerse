<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { EraDefinition, EraId, HistoricalNode } from '../types/poetic';

const props = defineProps<{
  eras: EraDefinition[];
  nodes: HistoricalNode[];
  activeNodeIndex: number;
  activeEraId: EraId;
}>();

const emit = defineEmits<{
  (e: 'select-node', index: number): void;
  (e: 'select-era', eraId: EraId): void;
}>();

interface EraSegment {
  era: EraDefinition;
  items: Array<{ node: HistoricalNode; globalIndex: number }>;
  isActive: boolean;
}

const trackRef = ref<HTMLElement | null>(null);
const dotRefs = new Map<number, HTMLElement>();
const progressPx = ref<number | null>(null);
let resizeObserver: ResizeObserver | null = null;

function setDotRef(globalIndex: number, el: unknown) {
  if (el instanceof HTMLElement) {
    dotRefs.set(globalIndex, el);
  } else {
    dotRefs.delete(globalIndex);
  }
}

const segments = computed<EraSegment[]>(() => {
  return props.eras.map((era) => {
    const items = props.nodes
      .map((node, globalIndex) => ({ node, globalIndex }))
      .filter((entry) => entry.node.eraId === era.id);
    return {
      era,
      items,
      isActive: era.id === props.activeEraId,
    };
  });
});

const fallbackProgressPct = computed(() => {
  if (props.nodes.length <= 1) return 100;
  return (props.activeNodeIndex / (props.nodes.length - 1)) * 100;
});

const progressStyle = computed(() => {
  if (progressPx.value !== null) {
    return { width: `${progressPx.value}px` };
  }
  return { width: `${fallbackProgressPct.value}%` };
});

function measureProgressLine() {
  const track = trackRef.value;
  const dot = dotRefs.get(props.activeNodeIndex);
  if (!track || !dot) return;

  const trackRect = track.getBoundingClientRect();
  const dotRect = dot.getBoundingClientRect();
  if (trackRect.width <= 0) return;

  const centerX = dotRect.left + dotRect.width / 2 - trackRect.left;
  progressPx.value = Math.max(0, Math.min(trackRect.width, centerX));
}

function handleDotClick(globalIndex: number, e: MouseEvent) {
  (e.currentTarget as HTMLElement | null)?.blur();
  emit('select-node', globalIndex);
}

watch(
  () => [props.activeNodeIndex, props.nodes.length],
  async () => {
    await nextTick();
    measureProgressLine();
  },
);

onMounted(() => {
  nextTick(() => measureProgressLine());
  if (trackRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      measureProgressLine();
    });
    resizeObserver.observe(trackRef.value);
  }
  window.addEventListener('resize', measureProgressLine, { passive: true });
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  window.removeEventListener('resize', measureProgressLine);
});
</script>

<template>
  <nav class="timeline-bar" aria-label="历史时间轴">
    <div class="timeline-scroll">
      <div ref="trackRef" class="timeline-track">
        <!-- Base hairline & pixel-exact active progress line -->
        <div class="track-line" aria-hidden="true">
          <div class="track-progress" :style="progressStyle" />
        </div>

        <!-- 9 Era segments -->
        <div class="era-segments">
          <div
            v-for="seg in segments"
            :key="seg.era.id"
            class="era-segment"
            :class="{ 'is-active': seg.isActive }"
          >
            <div class="node-dots">
              <button
                v-for="item in seg.items"
                :key="item.node.id"
                :ref="(el) => setDotRef(item.globalIndex, el)"
                type="button"
                class="node-dot"
                :class="{
                  'is-current': item.globalIndex === activeNodeIndex,
                  'is-passed': item.globalIndex < activeNodeIndex,
                }"
                :aria-label="`${seg.era.name}：${item.node.title}（${item.node.yearRange}）`"
                :aria-current="item.globalIndex === activeNodeIndex ? 'step' : undefined"
                @click="handleDotClick(item.globalIndex, $event)"
              >
                <span class="dot-core" aria-hidden="true" />
                <span class="node-tooltip" role="tooltip">
                  <strong>{{ item.node.title }}</strong>
                  <span>{{ item.node.yearRange }}</span>
                </span>
              </button>
            </div>

            <button
              type="button"
              class="era-label"
              :title="`${seg.era.name}（${seg.era.yearRange}）`"
              @click="emit('select-era', seg.era.id)"
            >
              {{ seg.era.shortLabel }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </nav>
</template>

<style scoped>
.timeline-bar {
  width: 100%;
  padding: 0 clamp(1rem, 3.8vw, 3.5rem);
}

.timeline-scroll {
  width: 100%;
  overflow-x: visible;
  overflow-y: visible;
  scrollbar-width: none;
  padding-top: 2.3rem;
  margin-top: -2.3rem;
}

.timeline-scroll::-webkit-scrollbar {
  display: none;
}

.timeline-track {
  position: relative;
  width: 100%;
  display: flex;
  flex-direction: column;
}

.track-line {
  position: absolute;
  top: 0.42rem;
  left: 0;
  right: 0;
  height: 1px;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 18%, transparent);
  pointer-events: none;
}

.track-progress {
  height: 100%;
  background: color-mix(in srgb, var(--pc-accent, #9a3b2e) 76%, transparent);
  transition: width 0.55s cubic-bezier(0.22, 1, 0.36, 1);
}

.era-segments {
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr));
  gap: 0.25rem;
  width: 100%;
}

.era-segment {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.32rem;
  min-width: 0;
}

.node-dots {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: clamp(0.28rem, 0.65vw, 0.52rem);
  height: 0.9rem;
  position: relative;
  z-index: 2;
}

.node-dot {
  position: relative;
  appearance: none;
  background: transparent;
  border: none;
  padding: 0.24rem;
  margin: -0.24rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.dot-core {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 32%, transparent);
  transition: transform 0.25s ease, background-color 0.25s ease, box-shadow 0.25s ease;
}

.node-dot.is-passed .dot-core {
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 58%, transparent);
}

.node-dot:hover .dot-core,
.node-dot:focus-visible .dot-core {
  transform: scale(1.45);
  background: var(--pc-text-primary, #1f1c18);
}

.node-dot.is-current .dot-core {
  width: 7px;
  height: 7px;
  background: var(--pc-accent, #9a3b2e);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pc-accent, #9a3b2e) 22%, transparent);
}

.node-dot:focus-visible,
.era-label:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 2px;
}

/* Crisp floating tooltip (hover or keyboard focus-visible only) */
.node-tooltip {
  position: absolute;
  bottom: calc(100% + 0.55rem);
  left: 50%;
  transform: translate(-50%, 4px);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.14rem;
  padding: 0.34rem 0.6rem;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  background: color-mix(in srgb, var(--pc-bg-mid, #eae4d8) 94%, transparent);
  border: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 18%, transparent);
  color: var(--pc-text-primary, #1f1c18);
  transition: opacity 0.2s ease, transform 0.2s ease;
  z-index: 20;
}

.node-tooltip strong {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.72rem;
  font-weight: 500;
  letter-spacing: 0.06em;
}

.node-tooltip span {
  font-size: 0.64rem;
  color: var(--pc-text-muted, #6f685d);
  letter-spacing: 0.06em;
}

.node-dot:hover .node-tooltip,
.node-dot:focus-visible .node-tooltip {
  opacity: 1;
  transform: translate(-50%, 0);
}

.era-label {
  appearance: none;
  background: transparent;
  border: none;
  padding: 0.05rem 0.15rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(0.66rem, 0.9vw, 0.74rem);
  letter-spacing: 0.08em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.25s ease;
}

.era-segment.is-active .era-label {
  color: var(--pc-text-primary, #1f1c18);
  font-weight: 500;
}

.era-label:hover {
  color: var(--pc-text-primary, #1f1c18);
}

@media (max-width: 639px) {
  .timeline-scroll {
    overflow-x: auto;
  }

  .timeline-track {
    min-width: 100%;
    width: max-content;
  }

  .era-segments {
    grid-template-columns: repeat(9, minmax(3.5rem, 1fr));
  }

  .node-tooltip {
    display: none;
  }
}
</style>
