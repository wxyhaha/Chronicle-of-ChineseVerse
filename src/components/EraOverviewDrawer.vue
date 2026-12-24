<script setup lang="ts">
import type { EraDefinition } from '../types/poetic';

defineProps<{
  visible: boolean;
  era: EraDefinition;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();
</script>

<template>
  <Transition name="drawer-fade">
    <div
      v-if="visible"
      class="index-backdrop"
      role="dialog"
      aria-modal="true"
      :aria-label="`${era.name} 脉络与大事记`"
      @click.self="emit('close')"
    >
      <aside class="index-drawer">
        <header class="index-header">
          <div>
            <p class="index-eyebrow">{{ era.englishName }} · {{ era.yearRange }}</p>
            <h2 class="index-title">{{ era.name }}</h2>
          </div>
          <button
            type="button"
            class="index-close"
            aria-label="关闭本朝脉络"
            @click="emit('close')"
          >
            关闭
          </button>
        </header>

        <div class="era-overview-body pc-scroll">
          <p class="era-overview-summary">{{ era.summary }}</p>

          <section v-if="era.eraComparison" class="era-comparison-box">
            <h3 class="era-section-label">时代转向对比</h3>
            <p class="era-comparison-text">{{ era.eraComparison }}</p>
          </section>

          <section v-if="era.keyEvents && era.keyEvents.length > 0">
            <h3 class="era-section-label">大事记</h3>
            <ol class="era-timeline-list">
              <li
                v-for="(ev, eIdx) in era.keyEvents"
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

.era-overview-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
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
  margin: 0 0 0 4px;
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
  left: calc(-0.6rem - 0.5px);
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
</style>
