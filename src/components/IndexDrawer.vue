<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { EraDefinition, HistoricalNode } from '../types/poetic';

const props = defineProps<{
  visible: boolean;
  eras: EraDefinition[];
  nodes: HistoricalNode[];
  activeNodeIndex: number;
  activePoemIndex: number;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'select-node', index: number, poemIndex?: number): void;
}>();

const searchQuery = ref('');
const searchInputRef = ref<HTMLInputElement | null>(null);

interface GroupedEra {
  era: EraDefinition;
  entries: Array<{ node: HistoricalNode; globalIndex: number }>;
}

const groupedEras = computed<GroupedEra[]>(() => {
  const q = searchQuery.value.trim().toLowerCase();
  const byEra = new Map<string, Array<{ node: HistoricalNode; globalIndex: number }>>();

  props.nodes.forEach((node, globalIndex) => {
    let bucket = byEra.get(node.eraId);
    if (!bucket) {
      bucket = [];
      byEra.set(node.eraId, bucket);
    }
    bucket.push({ node, globalIndex });
  });

  const groups: GroupedEra[] = [];
  for (const era of props.eras) {
    const rawEntries = byEra.get(era.id) ?? [];
    if (!q) {
      if (rawEntries.length > 0) {
        groups.push({ era, entries: rawEntries });
      }
      continue;
    }

    const eraMatches =
      era.name.toLowerCase().includes(q) ||
      era.shortLabel.toLowerCase().includes(q);

    const filtered = eraMatches
      ? rawEntries
      : rawEntries.filter(({ node }) => {
          if (node.title.toLowerCase().includes(q)) return true;
          if (node.yearRange.toLowerCase().includes(q)) return true;
          return node.poems.some(
            (p) =>
              p.title.toLowerCase().includes(q) ||
              p.author.toLowerCase().includes(q) ||
              p.dynasty.toLowerCase().includes(q),
          );
        });

    if (filtered.length > 0) {
      groups.push({ era, entries: filtered });
    }
  }

  return groups;
});

const totalMatchedNodes = computed(() =>
  groupedEras.value.reduce((sum, g) => sum + g.entries.length, 0),
);

function clearSearch() {
  searchQuery.value = '';
  searchInputRef.value?.focus();
}

watch(
  () => props.visible,
  async (open) => {
    if (open) {
      await nextTick();
      searchInputRef.value?.blur();
    } else {
      searchQuery.value = '';
    }
  },
);
</script>

<template>
  <Transition name="drawer-fade">
    <div
      v-if="visible"
      class="index-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="全卷目录"
      @click.self="emit('close')"
    >
      <aside class="index-drawer">
        <header class="index-header">
          <div>
            <p class="index-eyebrow">Poetic China · Index</p>
            <h2 class="index-title">全卷目录</h2>
          </div>
          <button
            type="button"
            class="index-close"
            aria-label="关闭目录"
            @click="emit('close')"
          >
            关闭
          </button>
        </header>

        <div class="index-search">
          <input
            ref="searchInputRef"
            v-model="searchQuery"
            type="search"
            class="index-search-input"
            placeholder="检索朝代、节点、诗题或作者"
            aria-label="检索目录"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="index-search-clear"
            aria-label="清空检索"
            @click="clearSearch"
          >
            清空
          </button>
        </div>

        <div class="index-body pc-scroll">
          <p v-if="totalMatchedNodes === 0" class="index-empty">
            未找到与“{{ searchQuery.trim() }}”相关的篇章
          </p>

          <section
            v-for="group in groupedEras"
            :key="group.era.id"
            class="index-era-group"
          >
            <h3 class="index-era-title">
              <span>{{ group.era.name }}</span>
              <span class="index-era-years">{{ group.era.yearRange }}</span>
            </h3>

            <ul class="index-node-list">
              <li
                v-for="{ node, globalIndex } in group.entries"
                :key="node.id"
              >
                <button
                  type="button"
                  class="index-node-btn"
                  :class="{ 'is-active': globalIndex === activeNodeIndex }"
                  @click="emit('select-node', globalIndex)"
                >
                  <span class="index-node-order">{{ String(globalIndex + 1).padStart(2, '0') }}</span>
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
                      'is-active': globalIndex === activeNodeIndex && pIdx === activePoemIndex,
                    }"
                    @click="emit('select-node', globalIndex, pIdx)"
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
</template>

<style scoped>
.index-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  justify-content: flex-end;
  background: color-mix(in srgb, var(--pc-ink, #23201c) 54%, transparent);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

.index-drawer {
  width: min(30rem, 92vw);
  height: 100dvh;
  padding: clamp(1.25rem, 3vw, 2rem);
  background: color-mix(in srgb, var(--pc-bg-mid, #ece4d6) 98%, transparent);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-left: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 18%, transparent);
  color: var(--pc-text-primary, #1f1c18);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.index-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding-bottom: 1rem;
  margin-bottom: 0.9rem;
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

.index-search {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1.15rem;
  padding-bottom: 0.45rem;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 16%, transparent);
  flex-shrink: 0;
}

.index-search-input {
  flex: 1;
  min-width: 0;
  appearance: none;
  background: transparent;
  border: none;
  padding: 0.22rem 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.84rem;
  letter-spacing: 0.06em;
  color: var(--pc-text-primary, #1f1c18);
  outline: none;
}

.index-search-input::placeholder {
  color: var(--pc-text-muted, #6f685d);
  opacity: 0.78;
}

.index-search-input:focus-visible {
  outline: none;
}

.index-search:focus-within {
  border-bottom-color: color-mix(in srgb, var(--pc-accent, #9a3b2e) 65%, transparent);
}

.index-search-clear {
  appearance: none;
  background: transparent;
  border: none;
  font-size: 0.74rem;
  letter-spacing: 0.1em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
  flex-shrink: 0;
}

.index-search-clear:hover {
  color: var(--pc-accent, #9a3b2e);
}

.index-empty {
  padding: 2rem 0;
  text-align: center;
  font-size: 0.84rem;
  letter-spacing: 0.08em;
  color: var(--pc-text-muted, #6f685d);
}

.index-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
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
</style>
