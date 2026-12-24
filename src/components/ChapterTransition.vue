<script setup lang="ts">
import { computed } from 'vue'
import type { EraDefinition } from '../types/poetic'

const props = withDefaults(
  defineProps<{
    visible: boolean
    era: EraDefinition | null
    reducedMotion?: boolean
  }>(),
  {
    reducedMotion: false,
  }
)

const backdropStyle = computed(() => {
  if (!props.era) return {}
  const { bgTop, bgMid, bgBottom, textPrimary, textSecondary, accent, isDark } = props.era.palette
  return {
    '--ct-bg-top': bgTop,
    '--ct-bg-mid': bgMid,
    '--ct-bg-bottom': bgBottom,
    '--ct-text': textPrimary,
    '--ct-muted': textSecondary,
    '--ct-accent': accent,
    '--ct-veil-alpha': isDark ? '0.96' : '0.97',
  }
})
</script>

<template>
  <Transition :name="reducedMotion ? 'pc-chapter-reduced' : 'pc-chapter-veil'">
    <div
      v-if="visible && era"
      class="pc-chapter-overlay"
      :class="{ 'is-dark': era.palette.isDark, 'is-reduced-motion': reducedMotion }"
      :style="backdropStyle"
      role="status"
      aria-live="polite"
    >
      <div class="pc-chapter-backdrop" aria-hidden="true" />
      <div class="pc-chapter-bloom" aria-hidden="true" />

      <div class="pc-chapter-content">
        <p class="pc-chapter-year">{{ era.yearRange }}</p>
        <div class="pc-chapter-rule" aria-hidden="true" />
        <h2 class="pc-chapter-title">{{ era.name }}</h2>
        <p class="pc-chapter-english">{{ era.englishName }}</p>
        <p class="pc-chapter-epigraph">{{ era.epigraph }}</p>
        <p v-if="era.eraComparison" class="pc-chapter-comparison">{{ era.eraComparison }}</p>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.pc-chapter-overlay {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  overflow: hidden;
  padding: 2rem;
}

.pc-chapter-backdrop {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    var(--ct-bg-top, #e7e2d7) 0%,
    var(--ct-bg-mid, #dbd5c8) 52%,
    var(--ct-bg-bottom, #cfc8ba) 100%
  );
  opacity: var(--ct-veil-alpha, 0.97);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.pc-chapter-bloom {
  position: absolute;
  width: min(72vmax, 760px);
  height: min(72vmax, 760px);
  border-radius: 50%;
  background: radial-gradient(
    circle,
    color-mix(in srgb, var(--ct-accent, #8f3d32) 10%, transparent) 0%,
    transparent 68%
  );
  filter: blur(24px);
  opacity: 0.7;
  transform: scale(1);
}

.pc-chapter-content {
  position: relative;
  z-index: 1;
  text-align: center;
  max-width: 36rem;
  color: var(--ct-text, #23211e);
}

.pc-chapter-year {
  margin: 0 0 1.25rem;
  font-family: 'Cormorant Garamond', 'Noto Serif SC', Georgia, serif;
  font-size: clamp(0.88rem, 1.3vw, 1.05rem);
  font-weight: 400;
  letter-spacing: 0.28em;
  color: var(--ct-muted, #5c574f);
  opacity: 0.88;
}

.pc-chapter-rule {
  width: 2.6rem;
  height: 1px;
  margin: 0 auto 1.65rem;
  background-color: var(--ct-accent, #9a3d32);
  opacity: 0.55;
}

.pc-chapter-title {
  margin: 0;
  font-family: 'Noto Serif SC', 'Songti SC', 'STSong', serif;
  font-size: clamp(2.4rem, 5.2vw, 3.85rem);
  font-weight: 400;
  letter-spacing: 0.32em;
  padding-left: 0.32em;
  line-height: 1.22;
  color: var(--ct-text, #23211e);
}

.pc-chapter-english {
  margin: 0.9rem 0 2rem;
  font-family: 'Cormorant Garamond', Georgia, serif;
  font-size: clamp(0.82rem, 1.15vw, 0.96rem);
  font-weight: 400;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--ct-muted, #5c574f);
  opacity: 0.72;
}

.pc-chapter-epigraph {
  margin: 0 auto;
  max-width: 28rem;
  font-family: 'Noto Serif SC', 'Songti SC', 'STSong', serif;
  font-size: clamp(0.95rem, 1.35vw, 1.1rem);
  font-weight: 300;
  letter-spacing: 0.14em;
  line-height: 1.9;
  color: var(--ct-muted, #5c574f);
}

.pc-chapter-comparison {
  margin: 1.35rem auto 0;
  max-width: 30rem;
  padding-top: 1rem;
  border-top: 1px solid color-mix(in srgb, var(--ct-accent, #9a3d32) 24%, transparent);
  font-family: 'Noto Serif SC', 'Songti SC', 'STSong', serif;
  font-size: clamp(0.82rem, 1.05vw, 0.9rem);
  font-weight: 300;
  letter-spacing: 0.08em;
  line-height: 1.75;
  color: var(--ct-muted, #5c574f);
  opacity: 0.78;
}

/* Normal cinematic veil transition */
.pc-chapter-veil-enter-active {
  transition: opacity 0.95s cubic-bezier(0.22, 1, 0.36, 1);
}

.pc-chapter-veil-leave-active {
  transition: opacity 1.15s cubic-bezier(0.4, 0, 0.2, 1);
}

.pc-chapter-veil-enter-from,
.pc-chapter-veil-leave-to {
  opacity: 0;
}

.pc-chapter-veil-enter-active .pc-chapter-content {
  transition:
    transform 1.1s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.95s ease;
}

.pc-chapter-veil-enter-from .pc-chapter-content {
  opacity: 0;
  transform: translateY(14px);
}

.pc-chapter-veil-leave-active .pc-chapter-content {
  transition:
    transform 0.95s cubic-bezier(0.4, 0, 0.2, 1),
    opacity 0.85s ease;
}

.pc-chapter-veil-leave-to .pc-chapter-content {
  opacity: 0;
  transform: translateY(-10px);
}

.pc-chapter-veil-enter-active .pc-chapter-bloom {
  transition: transform 2.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.pc-chapter-veil-enter-from .pc-chapter-bloom {
  transform: scale(0.72);
}

/* Reduced motion transition */
.pc-chapter-reduced-enter-active,
.pc-chapter-reduced-leave-active {
  transition: opacity 0.24s ease;
}

.pc-chapter-reduced-enter-from,
.pc-chapter-reduced-leave-to {
  opacity: 0;
}

.is-reduced-motion .pc-chapter-content,
.is-reduced-motion .pc-chapter-bloom {
  transition: none !important;
  transform: none !important;
}
</style>
