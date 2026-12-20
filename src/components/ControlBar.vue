<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { AudioStatus, AudioVolumes, PlaybackPhase } from '../types/poetic';

const props = withDefaults(
  defineProps<{
    isPlaying: boolean;
    canPrev: boolean;
    canNext: boolean;
    autoPlay: boolean;
    reducedMotion: boolean;
    verticalPoem?: boolean;
    lineIndex?: number;
    totalLines?: number;
    muted: boolean;
    volumes: AudioVolumes;
    speechRate: number;
    phase: PlaybackPhase;
    audioStatus: AudioStatus;
  }>(),
  {
    verticalPoem: false,
    lineIndex: -1,
    totalLines: 0,
  },
);

const emit = defineEmits<{
  (e: 'toggle-play'): void;
  (e: 'prev-node'): void;
  (e: 'next-node'): void;
  (e: 'replay-poem'): void;
  (e: 'toggle-autoplay'): void;
  (e: 'toggle-reduced-motion'): void;
  (e: 'toggle-vertical-poem'): void;
  (e: 'toggle-mute'): void;
  (e: 'update-volume', key: keyof AudioVolumes, value: number): void;
  (e: 'update-speech-rate', value: number): void;
}>();

const mixerOpen = ref(false);
const mixerRef = ref<HTMLElement | null>(null);

const phaseLabel = computed(() => {
  switch (props.phase) {
    case 'history':
      return '历史';
    case 'poem':
      if (props.lineIndex >= 0 && props.totalLines > 0) {
        return `吟诵 ${props.lineIndex + 1}/${props.totalLines}`;
      }
      return '吟诵';
    case 'insight':
      return '解读';
    case 'transition':
      return '换章';
    default:
      return '序幕';
  }
});

const recitationModeLabel = computed(() => {
  if (props.muted) return '静音';
  if (props.audioStatus.recitationMode === 'audio') return '原声';
  if (props.audioStatus.recitationMode === 'speech') return '朗诵';
  return '静默计时';
});

function closeMixer() {
  mixerOpen.value = false;
}

function toggleMixer() {
  mixerOpen.value = !mixerOpen.value;
}

function handleDocumentClick(e: MouseEvent) {
  if (!mixerOpen.value) return;
  const target = e.target as Node | null;
  if (mixerRef.value && target && !mixerRef.value.contains(target)) {
    mixerOpen.value = false;
  }
}

function onVolumeInput(key: keyof AudioVolumes, e: Event) {
  const input = e.target as HTMLInputElement;
  emit('update-volume', key, Number(input.value));
}

function onRateInput(e: Event) {
  const input = e.target as HTMLInputElement;
  emit('update-speech-rate', Number(input.value));
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick);
});

defineExpose({ closeMixer });
</script>

<template>
  <div class="control-bar" role="toolbar" aria-label="播放控制">
    <!-- Left: subtle status -->
    <div class="ctrl-left">
      <span class="status-dot" :class="{ playing: isPlaying }" aria-hidden="true" />
      <span class="status-text">{{ phaseLabel }}</span>
      <span class="status-sep hide-sm" aria-hidden="true">·</span>
      <span class="status-mode hide-sm">{{ recitationModeLabel }}</span>
    </div>

    <!-- Center: transport controls -->
    <div class="ctrl-center">
      <button
        type="button"
        class="ctrl-btn"
        :disabled="!canPrev"
        title="上一章 (←)"
        aria-label="上一章"
        @click="emit('prev-node')"
      >
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3">
          <path d="M5 4.5v11" stroke-linecap="round" />
          <path d="M14.5 5L7.5 10l7 5V5z" stroke-linejoin="round" />
        </svg>
      </button>

      <button
        type="button"
        class="ctrl-btn ctrl-play"
        :title="isPlaying ? '暂停 (Space)' : '播放 (Space)'"
        :aria-label="isPlaying ? '暂停' : '播放'"
        @click="emit('toggle-play')"
      >
        <svg v-if="!isPlaying" viewBox="0 0 20 20" width="16" height="16" fill="currentColor">
          <path d="M6.5 4.8L15.2 10l-8.7 5.2V4.8z" />
        </svg>
        <svg v-else viewBox="0 0 20 20" width="16" height="16" fill="currentColor">
          <rect x="5.8" y="4.5" width="2.6" height="11" rx="0.5" />
          <rect x="11.6" y="4.5" width="2.6" height="11" rx="0.5" />
        </svg>
      </button>

      <button
        type="button"
        class="ctrl-btn"
        :disabled="!canNext"
        title="下一章 (→)"
        aria-label="下一章"
        @click="emit('next-node')"
      >
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3">
          <path d="M15 4.5v11" stroke-linecap="round" />
          <path d="M5.5 5l7 5-7 5V5z" stroke-linejoin="round" />
        </svg>
      </button>

      <button
        type="button"
        class="ctrl-btn"
        title="重诵本篇"
        aria-label="重诵本篇"
        @click="emit('replay-poem')"
      >
        <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3">
          <path d="M4.5 10a5.5 5.5 0 1 0 1.8-4.1L4.5 7.5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M4.5 4.2v3.3h3.3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>

    <!-- Right: mode, layout, audio mixer, reduced motion -->
    <div class="ctrl-right">
      <button
        type="button"
        class="ctrl-text-btn hide-sm"
        :class="{ active: verticalPoem }"
        :title="verticalPoem ? '切换为横排诗句' : '切换为古典竖排（短诗）'"
        @click="emit('toggle-vertical-poem')"
      >
        {{ verticalPoem ? '竖排' : '横排' }}
      </button>

      <button
        type="button"
        class="ctrl-text-btn hide-sm"
        :class="{ active: autoPlay }"
        :title="autoPlay ? '当前为自动播放，点击切换为手动浏览' : '当前为手动浏览，点击切换为自动播放'"
        @click="emit('toggle-autoplay')"
      >
        {{ autoPlay ? '自动' : '手动' }}
      </button>

      <button
        type="button"
        class="ctrl-text-btn hide-sm"
        :class="{ active: reducedMotion }"
        title="减弱动态效果"
        @click="emit('toggle-reduced-motion')"
      >
        静景
      </button>

      <!-- Audio Mixer & Settings Popover -->
      <div ref="mixerRef" class="mixer-anchor">
        <button
          type="button"
          class="ctrl-btn"
          :class="{ active: mixerOpen }"
          :title="muted ? '音频（已静音）' : '音轨、语速与阅读设置'"
          aria-label="打开音频与设置面板"
          :aria-expanded="mixerOpen"
          @click.stop="toggleMixer"
        >
          <svg v-if="!muted" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3">
            <path d="M3.5 8h3l4-3.5v11l-4-3.5h-3V8z" stroke-linejoin="round" />
            <path d="M13.5 7.5a3.5 3.5 0 0 1 0 5" stroke-linecap="round" />
            <path d="M15.6 5.5a6.5 6.5 0 0 1 0 9" stroke-linecap="round" />
          </svg>
          <svg v-else viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3">
            <path d="M3.5 8h3l4-3.5v11l-4-3.5h-3V8z" stroke-linejoin="round" />
            <path d="M13.5 8l3.5 4M17 8l-3.5 4" stroke-linecap="round" />
          </svg>
        </button>

        <Transition name="popover-fade">
          <div
            v-if="mixerOpen"
            class="mixer-popover"
            role="dialog"
            aria-label="音频与阅读设置"
          >
            <div class="mixer-head">
              <span>音轨</span>
              <button
                type="button"
                class="mixer-mute-btn"
                @click="emit('toggle-mute')"
              >
                {{ muted ? '取消静音 (M)' : '静音 (M)' }}
              </button>
            </div>

            <label class="mixer-row">
              <span class="mixer-label">朗诵</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                :value="volumes.recitation"
                @input="onVolumeInput('recitation', $event)"
              />
              <span class="mixer-val">{{ Math.round(volumes.recitation * 100) }}</span>
            </label>

            <label class="mixer-row">
              <span class="mixer-label">配乐</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                :value="volumes.music"
                @input="onVolumeInput('music', $event)"
              />
              <span class="mixer-val">{{ Math.round(volumes.music * 100) }}</span>
            </label>

            <label class="mixer-row">
              <span class="mixer-label">环境</span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                :value="volumes.ambient"
                @input="onVolumeInput('ambient', $event)"
              />
              <span class="mixer-val">{{ Math.round(volumes.ambient * 100) }}</span>
            </label>

            <div class="mixer-divider" />

            <label class="mixer-row">
              <span class="mixer-label">语速</span>
              <input
                type="range"
                min="0.6"
                max="1.25"
                step="0.05"
                :value="speechRate"
                @input="onRateInput"
              />
              <span class="mixer-val">{{ speechRate.toFixed(2) }}</span>
            </label>

            <div class="mixer-mobile-toggles">
              <button
                type="button"
                class="ctrl-text-btn"
                :class="{ active: autoPlay }"
                @click="emit('toggle-autoplay')"
              >
                {{ autoPlay ? '自动' : '手动' }}
              </button>
              <button
                type="button"
                class="ctrl-text-btn"
                :class="{ active: reducedMotion }"
                @click="emit('toggle-reduced-motion')"
              >
                静景
              </button>
              <button
                type="button"
                class="ctrl-text-btn"
                :class="{ active: verticalPoem }"
                @click="emit('toggle-vertical-poem')"
              >
                {{ verticalPoem ? '竖排' : '横排' }}
              </button>
            </div>
          </div>
        </Transition>
      </div>
    </div>
  </div>
</template>

<style scoped>
.control-bar {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0.75rem;
  padding: 0.55rem clamp(1rem, 3.8vw, 3.5rem) clamp(0.65rem, 1.8vh, 1rem);
  color: var(--pc-text-secondary, #4a453c);
}

.ctrl-left {
  display: flex;
  align-items: center;
  gap: 0.48rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.74rem;
  letter-spacing: 0.12em;
  color: var(--pc-text-muted, #6f685d);
  min-width: 0;
  white-space: nowrap;
}

.status-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--pc-text-muted, #6f685d) 55%, transparent);
  flex-shrink: 0;
}

.status-dot.playing {
  background: var(--pc-accent, #9a3b2e);
}

.status-sep {
  opacity: 0.45;
}

.ctrl-center {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.ctrl-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.85rem;
}

.ctrl-btn {
  appearance: none;
  background: transparent;
  border: 1px solid transparent;
  width: 2rem;
  height: 2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--pc-text-secondary, #4a453c);
  cursor: pointer;
  transition: color 0.25s ease, border-color 0.25s ease;
}

.ctrl-btn:hover:not(:disabled) {
  color: var(--pc-text-primary, #1f1c18);
}

.ctrl-btn.active {
  color: var(--pc-accent, #9a3b2e);
}

.ctrl-btn:disabled {
  opacity: 0.28;
  cursor: default;
}

.ctrl-play {
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 50%;
  border-color: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 28%, transparent);
  color: var(--pc-text-primary, #1f1c18);
}

.ctrl-play:hover:not(:disabled) {
  border-color: var(--pc-accent, #9a3b2e);
  color: var(--pc-accent, #9a3b2e);
}

.ctrl-text-btn {
  appearance: none;
  background: transparent;
  border: none;
  border-bottom: 1px solid transparent;
  padding: 0.15rem 0.08rem;
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.74rem;
  letter-spacing: 0.14em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
  transition: color 0.25s ease, border-color 0.25s ease;
}

.ctrl-text-btn:hover {
  color: var(--pc-text-primary, #1f1c18);
}

.ctrl-text-btn.active {
  color: var(--pc-text-primary, #1f1c18);
  border-bottom-color: color-mix(in srgb, var(--pc-accent, #9a3b2e) 70%, transparent);
}

.ctrl-btn:focus-visible,
.ctrl-text-btn:focus-visible,
.mixer-mute-btn:focus-visible {
  outline: 1px solid var(--pc-accent, #9a3b2e);
  outline-offset: 2px;
}

/* Mixer popover */
.mixer-anchor {
  position: relative;
}

.mixer-popover {
  position: absolute;
  right: 0;
  bottom: calc(100% + 0.75rem);
  width: 15.8rem;
  padding: 1rem 1.05rem 0.9rem;
  background: color-mix(in srgb, var(--pc-bg-mid, #eae4d8) 95%, transparent);
  border: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 20%, transparent);
  color: var(--pc-text-primary, #1f1c18);
  z-index: 30;
}

.mixer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.85rem;
  padding-bottom: 0.45rem;
  border-bottom: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 12%, transparent);
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  font-size: 0.76rem;
  letter-spacing: 0.16em;
}

.mixer-mute-btn {
  appearance: none;
  background: transparent;
  border: none;
  font-size: 0.7rem;
  letter-spacing: 0.08em;
  color: var(--pc-text-muted, #6f685d);
  cursor: pointer;
}

.mixer-mute-btn:hover {
  color: var(--pc-accent, #9a3b2e);
}

.mixer-row {
  display: grid;
  grid-template-columns: 2.3rem 1fr 2.1rem;
  align-items: center;
  gap: 0.55rem;
  margin-bottom: 0.65rem;
  font-size: 0.72rem;
}

.mixer-label {
  font-family: var(--pc-font-serif, 'Noto Serif SC', 'Songti SC', serif);
  letter-spacing: 0.1em;
  color: var(--pc-text-secondary, #4a453c);
}

.mixer-val {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--pc-text-muted, #6f685d);
}

.mixer-row input[type='range'] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 1px;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 28%, transparent);
  outline: none;
  cursor: pointer;
}

.mixer-row input[type='range']::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--pc-accent, #9a3b2e);
  border: none;
}

.mixer-row input[type='range']::-moz-range-thumb {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--pc-accent, #9a3b2e);
  border: none;
}

.mixer-divider {
  height: 1px;
  margin: 0.6rem 0 0.7rem;
  background: color-mix(in srgb, var(--pc-text-primary, #1f1c18) 12%, transparent);
}

.mixer-mobile-toggles {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
  padding-top: 0.5rem;
  border-top: 1px solid color-mix(in srgb, var(--pc-text-primary, #1f1c18) 12%, transparent);
}

.popover-fade-enter-active,
.popover-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.popover-fade-enter-from,
.popover-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

@media (max-width: 768px) {
  .hide-sm {
    display: none;
  }

  .ctrl-center {
    gap: 0.35rem;
  }
}
</style>
