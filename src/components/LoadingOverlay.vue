<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    title?: string;
    subtitle?: string;
    loaded: number;
    total: number;
    reducedMotion?: boolean;
  }>(),
  {
    title: '展卷备墨',
    subtitle: '正在载入山河画卷与吟诵音频',
    loaded: 0,
    total: 0,
    reducedMotion: false,
  },
);

const emit = defineEmits<{
  (e: 'skip'): void;
}>();

const showSkipButton = ref(false);
let skipRevealTimer: number | null = null;

const progressRatio = computed(() => {
  if (props.total <= 0) return 0;
  return Math.max(0, Math.min(1, props.loaded / props.total));
});

const progressPct = computed(() => Math.round(progressRatio.value * 100));

function clearSkipTimer() {
  if (skipRevealTimer !== null) {
    window.clearTimeout(skipRevealTimer);
    skipRevealTimer = null;
  }
}

watch(
  () => props.visible,
  (isVisible) => {
    clearSkipTimer();
    if (!isVisible) {
      showSkipButton.value = false;
      return;
    }
    showSkipButton.value = false;
    skipRevealTimer = window.setTimeout(() => {
      if (props.visible) {
        showSkipButton.value = true;
      }
    }, 4000);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearSkipTimer();
});
</script>

<template>
  <Transition name="loading-fade">
    <div
      v-if="visible"
      class="loading-overlay"
      :class="{ 'is-reduced-motion': reducedMotion }"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div class="loading-inner">
        <div class="loading-seal-wrap" aria-hidden="true">
          <span class="loading-ripple" />
          <span class="loading-seal">卷</span>
        </div>

        <h2 class="loading-title">{{ title }}</h2>
        <p class="loading-subtitle">{{ subtitle }}</p>

        <div class="loading-bar-track" aria-hidden="true">
          <div
            class="loading-bar-fill"
            :style="{ transform: `scaleX(${progressRatio})` }"
          />
        </div>

        <p class="loading-meta">
          <span>{{ loaded }} / {{ total }}</span>
          <span class="loading-dot" aria-hidden="true">·</span>
          <span>{{ progressPct }}%</span>
        </p>

        <Transition name="skip-fade">
          <button
            v-if="showSkipButton"
            type="button"
            class="loading-skip-btn"
            @click="emit('skip')"
          >
            跳过等待，边看边下
          </button>
        </Transition>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  background-color: var(--pc-bg-mid, #ece4d6);
  background-image: linear-gradient(
    180deg,
    var(--pc-bg-top, #f4efe6) 0%,
    var(--pc-bg-mid, #ece4d6) 52%,
    var(--pc-bg-bottom, #e2d8c6) 100%
  );
  opacity: 1;
  color: var(--pc-text-primary, #1f1c18);
}

.loading-inner {
  width: min(24rem, 88vw);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.loading-seal-wrap {
  position: relative;
  width: 3.4rem;
  height: 3.4rem;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 1.5rem;
}

.loading-ripple {
  position: absolute;
  inset: -0.45rem;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--pc-accent, #9a3b2e) 42%, transparent);
  animation: loading-pulse 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite;
}

.loading-seal {
  position: relative;
  width: 2.35rem;
  height: 2.35rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 1rem;
  font-weight: 500;
  line-height: 1;
  color: var(--pc-accent, #9a3b2e);
  border: 1px solid color-mix(in srgb, var(--pc-accent, #9a3b2e) 76%, transparent);
  background: color-mix(in srgb, var(--pc-bg-mid, #ece4d6) 72%, transparent);
}

.loading-title {
  margin: 0;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: clamp(1.35rem, 2.6vw, 1.75rem);
  font-weight: 400;
  letter-spacing: 0.24em;
  padding-left: 0.24em;
  color: var(--pc-text-primary, #1f1c18);
}

.loading-subtitle {
  margin: 0.65rem 0 1.65rem;
  font-size: 0.82rem;
  letter-spacing: 0.1em;
  color: var(--pc-text-secondary, #4a453c);
}

.loading-bar-track {
  width: 100%;
  height: 1px;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 18%, transparent);
  overflow: hidden;
}

.loading-bar-fill {
  width: 100%;
  height: 100%;
  background: var(--pc-accent, #9a3b2e);
  transform-origin: left center;
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

.loading-meta {
  margin: 0.72rem 0 0;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-family: var(--pc-font-latin, 'Cormorant Garamond', Georgia, serif);
  font-size: 0.86rem;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.12em;
  color: var(--pc-text-secondary, #4a453c);
}

.loading-dot {
  opacity: 0.5;
}

.loading-skip-btn {
  margin-top: 1.45rem;
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-secondary, #4a453c) 40%, transparent);
  padding: 0.22rem 0.18rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.76rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-secondary, #4a453c);
  cursor: pointer;
  transition: color 0.25s ease, border-color 0.25s ease;
}

.loading-skip-btn:hover {
  color: var(--pc-accent, #9a3b2e);
  border-bottom-color: var(--pc-accent, #9a3b2e);
}

@keyframes loading-pulse {
  0% {
    transform: scale(0.84);
    opacity: 0.7;
  }
  70% {
    transform: scale(1.22);
    opacity: 0;
  }
  100% {
    transform: scale(1.22);
    opacity: 0;
  }
}

.loading-fade-enter-active,
.loading-fade-leave-active {
  transition: opacity 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}

.loading-fade-enter-from,
.loading-fade-leave-to {
  opacity: 0;
}

.skip-fade-enter-active,
.skip-fade-leave-active {
  transition: opacity 0.35s ease;
}

.skip-fade-enter-from,
.skip-fade-leave-to {
  opacity: 0;
}

.is-reduced-motion .loading-ripple {
  animation: none;
  opacity: 0.35;
}

.is-reduced-motion .loading-bar-fill {
  transition: none;
}
</style>
