<script setup lang="ts">
defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  (e: 'restart'): void;
  (e: 'stay'): void;
}>();
</script>

<template>
  <Transition name="curtain-fade">
    <section
      v-if="visible"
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
            @click="emit('restart')"
          >
            重游山河（从先秦再启）
          </button>
          <button
            type="button"
            class="finale-btn-secondary"
            @click="emit('stay')"
          >
            停驻此篇
          </button>
        </div>
      </div>
    </section>
  </Transition>
</template>

<style scoped>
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
    color-mix(in srgb, var(--pc-bg-mid, #eae4d8) 97%, transparent) 0%,
    color-mix(in srgb, var(--pc-bg-bottom, #d7d0c2) 96%, transparent) 100%
  );
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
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
</style>
