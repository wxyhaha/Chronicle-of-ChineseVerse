<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    eraCount?: number;
    nodeCount?: number;
    poemCount?: number;
    targetHint?: string;
  }>(),
  {
    eraCount: 9,
    nodeCount: 32,
    poemCount: 52,
    targetHint: '',
  },
);

const emit = defineEmits<{
  (e: 'enter', payload: { muted: boolean }): void;
}>();

function handleEnter(muted: boolean) {
  emit('enter', { muted });
}
</script>

<template>
  <section
    class="intro-overlay"
    aria-label="诗与山河 开场"
  >
    <div class="intro-scrim" aria-hidden="true" />

    <div class="intro-inner">
      <div class="intro-seal" aria-hidden="true">诗</div>

      <p class="intro-en">Poetic China</p>
      <h1 class="intro-title">诗与山河</h1>

      <div class="intro-rule" aria-hidden="true" />

      <p class="intro-tagline">以诗为舟，穿越千年山河</p>

      <p v-if="props.targetHint" class="intro-target-hint">
        将启程于：{{ props.targetHint }}
      </p>

      <p class="intro-note">
        本作品含古风合成配乐、自然环境音与诗词朗诵，建议佩戴耳机观览。
      </p>

      <div class="intro-actions">
        <button
          type="button"
          class="intro-btn-primary"
          @click="handleEnter(false)"
        >
          启程 · 观览
        </button>

        <button
          type="button"
          class="intro-btn-secondary"
          @click="handleEnter(true)"
        >
          静默浏览
        </button>
      </div>
    </div>

    <div class="intro-footnote">
      先秦至近现代 · {{ props.eraCount }} 个时期 · {{ props.nodeCount }} 节点 · {{ props.poemCount }} 篇
    </div>
  </section>
</template>

<style scoped>
.intro-overlay {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  padding: clamp(1.5rem, 4.5vw, 3.2rem) clamp(1.25rem, 5vw, 4rem) clamp(1.25rem, 3.5vw, 2.2rem);
  overflow-y: auto;
  color: var(--pc-text-primary, #1f1c18);
  text-align: center;
}

.intro-scrim {
  position: fixed;
  inset: 0;
  background: radial-gradient(
    ellipse at center,
    color-mix(in srgb, var(--pc-bg-mid, #eae4d8) 62%, transparent) 0%,
    color-mix(in srgb, var(--pc-bg-top, #e5dfd2) 34%, transparent) 60%,
    color-mix(in srgb, var(--pc-bg-bottom, #d7d0c2) 52%, transparent) 100%
  );
  pointer-events: none;
}

.intro-inner {
  position: relative;
  z-index: 1;
  max-width: 36rem;
  margin-block: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  animation: intro-rise 1.1s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.intro-seal {
  width: 2rem;
  height: 2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 1.5rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.95rem;
  font-weight: 500;
  line-height: 1;
  color: var(--pc-accent, #9a3b2e);
  border: 1px solid color-mix(in srgb, var(--pc-accent, #9a3b2e) 72%, transparent);
  letter-spacing: 0;
  opacity: 0.9;
}

.intro-en {
  margin: 0 0 0.65rem;
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: clamp(0.8rem, 1.4vw, 0.95rem);
  font-weight: 400;
  letter-spacing: 0.38em;
  text-transform: uppercase;
  color: var(--pc-text-secondary, #4a453c);
}

.intro-title {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(2.8rem, 7vw, 4.9rem);
  font-weight: 300;
  letter-spacing: 0.28em;
  padding-left: 0.28em;
  line-height: 1.15;
  color: var(--pc-text-primary, #1f1c18);
}

.intro-rule {
  width: 2.8rem;
  height: 1px;
  margin: 1.9rem 0 1.65rem;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 28%, transparent);
}

.intro-tagline {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.05rem, 2.1vw, 1.32rem);
  font-weight: 400;
  letter-spacing: 0.22em;
  padding-left: 0.22em;
  color: var(--pc-text-primary, #1f1c18);
  opacity: 0.9;
}

.intro-target-hint {
  margin: 1rem 0 0;
  padding: 0.22rem 0.72rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.78rem;
  letter-spacing: 0.12em;
  color: var(--pc-accent, #9a3b2e);
  border: 1px solid color-mix(in srgb, var(--pc-accent, #9a3b2e) 35%, transparent);
}

.intro-note {
  margin: 1.35rem 0 2.6rem;
  max-width: 26rem;
  font-size: 0.82rem;
  line-height: 1.85;
  letter-spacing: 0.06em;
  color: var(--pc-text-muted, #6f685d);
}

.intro-actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.95rem;
}

.intro-btn-primary {
  appearance: none;
  background: transparent;
  color: var(--pc-text-primary, #1f1c18);
  border: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 48%, transparent);
  padding: 0.82rem 2.75rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.98rem;
  font-weight: 400;
  letter-spacing: 0.26em;
  padding-left: calc(2.75rem + 0.26em);
  cursor: pointer;
  transition:
    background-color 0.35s ease,
    border-color 0.35s ease,
    color 0.35s ease;
}

.intro-btn-primary:hover {
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 88%, transparent);
  border-color: var(--pc-text-primary, #1f1c18);
  color: var(--pc-bg-mid, #eae4d8);
}

.intro-btn-primary:focus-visible,
.intro-btn-secondary:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 4px;
}

.intro-btn-secondary {
  appearance: none;
  background: transparent;
  border: none;
  padding: 0.35rem 0.6rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.8rem;
  letter-spacing: 0.18em;
  padding-left: calc(0.6rem + 0.18em);
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
  border-bottom: 1px solid transparent;
  transition: color 0.3s ease, border-color 0.3s ease;
}

.intro-btn-secondary:hover {
  color: var(--pc-text-primary, #1f1c18);
  border-bottom-color: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 32%, transparent);
}

.intro-footnote {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
  max-width: 100%;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.72rem;
  letter-spacing: 0.24em;
  line-height: 1.6;
  text-align: center;
  color: var(--pc-text-muted, #6f685d);
  opacity: 0.78;
}

@media (max-width: 480px) {
  .intro-footnote {
    font-size: 0.68rem;
    letter-spacing: 0.12em;
  }
}

@media (max-height: 680px) {
  .intro-rule {
    margin: 1.25rem 0 1.1rem;
  }

  .intro-note {
    margin: 1rem 0 1.5rem;
  }
}

@keyframes intro-rise {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

:global(.reduced-motion) .intro-inner {
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .intro-inner {
    animation: none;
  }
}
</style>
