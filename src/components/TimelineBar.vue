<script setup lang="ts">
import { computed } from 'vue';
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

const overallProgress = computed(() => {
  if (props.nodes.length <= 1) return 100;
  return (props.activeNodeIndex / (props.nodes.length - 1)) * 100;
});
</script>

<template>
  <nav class="timeline-bar" aria-label="历史时间轴">
    <div class="timeline-scroll">
      <div class="timeline-track">
        <!-- Base hairline & active progress line -->
        <div class="track-line" aria-hidden="true">
          <div
            class="track-progress"
            :style="{ width: `${overallProgress}%` }"
          />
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
                type="button"
                class="node-dot"
                :class="{
                  'is-current': item.globalIndex === activeNodeIndex,
                  'is-passed': item.globalIndex < activeNodeIndex,
                }"
                :aria-label="`${seg.era.name}：${item.node.title}（${item.node.yearRange}）`"
                :aria-current="item.globalIndex === activeNodeIndex ? 'step' : undefined"
                @click="emit('select-node', item.globalIndex)"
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
  padding: 0 clamp(1.25rem, 4.5vw, 4rem);
}

.timeline-scroll {
  width: 100%;
  overflow-x: auto;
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
  min-width: 100%;
  width: max-content;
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
  transition: width 0.65s cubic-bezier(0.22, 1, 0.36, 1);
}

.era-segments {
  display: grid;
  grid-template-columns: repeat(9, minmax(3.9rem, 1fr));
  gap: 0.4rem;
  width: 100%;
}

.era-segment {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.32rem;
}

.node-dots {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  height: 0.9rem;
  position: relative;
  z-index: 2;
}

.node-dot {
  position: relative;
  appearance: none;
  background: transparent;
  border: none;
  padding: 0.25rem;
  margin: -0.25rem;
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

/* Crisp floating tooltip */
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
  background: color-mix(in srgb, var(--pc-bg-mid, #eae4d8) 92%, transparent);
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
  padding: 0.05rem 0.2rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.72rem;
  letter-spacing: 0.1em;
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

@media (max-width: 768px) {
  .era-segments {
    grid-template-columns: repeat(9, minmax(3.4rem, 1fr));
  }

  .node-tooltip {
    display: none;
  }

  .era-label {
    font-size: 0.68rem;
  }
}
</style>
