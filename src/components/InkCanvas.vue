<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  EraPalette,
  SeasonType,
  TransitionType,
  VisualMotif,
} from '../types/poetic'
import { InkRenderer } from '../visuals/inkRenderer'
import { getTransitionConfig } from '../visuals/transitions'

const props = withDefaults(
  defineProps<{
    palette: EraPalette
    motif: VisualMotif
    season: SeasonType
    reducedMotion: boolean
    paused: boolean
    backgroundImageUrl?: string
    sceneMotion?: 'dynamic' | 'still'
    scrimStrength?: 'light' | 'medium'
  }>(),
  {
    backgroundImageUrl: undefined,
    sceneMotion: 'dynamic',
    scrimStrength: 'medium',
  }
)

const containerRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)

// Dual-layer static painting crossfade state (ZERO whole-image sliding)
const activeImageUrl = ref<string | null>(null)
const previousImageUrl = ref<string | null>(null)
const activeImageReady = ref(false)
const transitionClass = ref('')

let renderer: InkRenderer | null = null
let resizeObserver: ResizeObserver | null = null
let transitionTimer: number | null = null
let crossfadeTimer: number | null = null
let imageRequestId = 0
let activeNaturalWidth = 0
let activeNaturalHeight = 0

function updateImageBounds(containerW?: number, containerH?: number) {
  const vw = containerW ?? containerRef.value?.clientWidth ?? window.innerWidth
  const vh = containerH ?? containerRef.value?.clientHeight ?? window.innerHeight
  if (!activeNaturalWidth || !activeNaturalHeight || !vw || !vh) {
    renderer?.setImageBounds(null)
    return
  }

  const scale = Math.max(vw / activeNaturalWidth, vh / activeNaturalHeight)
  const drawW = activeNaturalWidth * scale
  const drawH = activeNaturalHeight * scale
  const offsetX = (vw - drawW) / 2
  const offsetY = (vh - drawH) / 2

  renderer?.setImageBounds({ offsetX, offsetY, drawW, drawH })
}

const hasActivePainting = computed(() => Boolean(activeImageUrl.value))
const isDynamic = computed(() => props.sceneMotion === 'dynamic' && !props.reducedMotion)

function handlePointerMove(e: PointerEvent) {
  if (!renderer || props.reducedMotion || props.paused) return
  const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1
  const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1
  renderer.setPointerOffset(nx, ny)
}

function handlePointerLeave() {
  renderer?.setPointerOffset(0, 0)
}

function clearCrossfadeTimer() {
  if (crossfadeTimer !== null) {
    window.clearTimeout(crossfadeTimer)
    crossfadeTimer = null
  }
}

function preloadBackgroundImage(url?: string) {
  const reqId = ++imageRequestId

  if (!url) {
    clearCrossfadeTimer()
    previousImageUrl.value = null
    activeImageUrl.value = null
    activeImageReady.value = false
    activeNaturalWidth = 0
    activeNaturalHeight = 0
    renderer?.setImageBounds(null)
    renderer?.setAtmosphereOnly(false)
    return
  }

  if (url === activeImageUrl.value && activeImageReady.value) {
    renderer?.setAtmosphereOnly(true)
    updateImageBounds()
    return
  }

  const img = new Image()
  img.decoding = 'async'
  img.onload = () => {
    if (reqId !== imageRequestId) return

    clearCrossfadeTimer()
    previousImageUrl.value = activeImageUrl.value
    activeImageReady.value = false
    activeImageUrl.value = url
    activeNaturalWidth = img.naturalWidth
    activeNaturalHeight = img.naturalHeight
    updateImageBounds()
    renderer?.setAtmosphereOnly(true)

    const fadeDuration = props.reducedMotion ? 260 : 2100
    requestAnimationFrame(() => {
      if (reqId !== imageRequestId) return
      activeImageReady.value = true
    })

    crossfadeTimer = window.setTimeout(() => {
      if (reqId !== imageRequestId) return
      previousImageUrl.value = null
      crossfadeTimer = null
    }, fadeDuration)
  }
  img.onerror = () => {
    if (reqId !== imageRequestId) return
    clearCrossfadeTimer()
    previousImageUrl.value = null
    activeImageUrl.value = null
    activeImageReady.value = false
    activeNaturalWidth = 0
    activeNaturalHeight = 0
    renderer?.setImageBounds(null)
    renderer?.setAtmosphereOnly(false)
  }
  img.src = url
}

function triggerTransition(type: TransitionType = 'ink-bloom') {
  const cfg = getTransitionConfig(type)
  const duration = props.reducedMotion ? cfg.reducedDurationMs : cfg.durationMs

  renderer?.triggerInkBloom(duration, props.palette.inkPrimary, cfg.inkBloomIntensity)

  transitionClass.value = cfg.cssClass
  if (transitionTimer !== null) {
    window.clearTimeout(transitionTimer)
  }
  transitionTimer = window.setTimeout(() => {
    transitionClass.value = ''
    transitionTimer = null
  }, duration)
}

const scrimStyle = computed(() => {
  if (props.palette.isDark) {
    if (hasActivePainting.value) {
      return props.scrimStrength === 'light'
        ? {
            background:
              'radial-gradient(ellipse 54% 50% at 50% 48%, rgba(10, 12, 16, 0.28) 0%, rgba(10, 12, 16, 0.10) 54%, rgba(10, 12, 16, 0) 84%)',
          }
        : {
            background:
              'radial-gradient(ellipse 64% 58% at 50% 48%, rgba(10, 12, 16, 0.54) 0%, rgba(10, 12, 16, 0.28) 58%, rgba(10, 12, 16, 0.08) 100%)',
          }
    }
    return {
      background:
        'radial-gradient(ellipse 72% 68% at 50% 48%, rgba(10, 12, 16, 0.24) 0%, rgba(10, 12, 16, 0.38) 58%, rgba(8, 10, 14, 0.56) 100%)',
    }
  }

  if (hasActivePainting.value) {
    return props.scrimStrength === 'light'
      ? {
          background:
            'radial-gradient(ellipse 54% 50% at 50% 48%, rgba(244, 240, 232, 0.24) 0%, rgba(244, 240, 232, 0.08) 54%, rgba(244, 240, 232, 0) 84%)',
        }
      : {
          background:
            'radial-gradient(ellipse 64% 58% at 50% 48%, rgba(244, 240, 232, 0.52) 0%, rgba(244, 240, 232, 0.26) 58%, rgba(244, 240, 232, 0.04) 100%)',
        }
  }
  return {
    background:
      'radial-gradient(ellipse 72% 68% at 50% 48%, rgba(244, 240, 232, 0.24) 0%, rgba(244, 240, 232, 0.08) 58%, rgba(42, 38, 32, 0.10) 100%)',
  }
})

watch(
  isDynamic,
  (dyn) => {
    renderer?.setAtmosphereIntensity(dyn ? 1 : 0)
  },
  { immediate: true }
)

watch(
  () => [props.palette, props.motif, props.season, props.reducedMotion, props.paused] as const,
  () => {
    renderer?.setState({
      palette: props.palette,
      motif: props.motif,
      season: props.season,
      reducedMotion: props.reducedMotion,
      paused: props.paused,
      atmosphereOnly: hasActivePainting.value,
    })
    renderer?.setAtmosphereIntensity(isDynamic.value ? 1 : 0)
  },
  { deep: true }
)

watch(
  () => props.backgroundImageUrl,
  (url) => {
    preloadBackgroundImage(url)
  },
  { immediate: true }
)

onMounted(() => {
  if (!canvasRef.value || !containerRef.value) return

  renderer = new InkRenderer(canvasRef.value, {
    palette: props.palette,
    motif: props.motif,
    season: props.season,
    reducedMotion: props.reducedMotion,
    paused: props.paused,
    atmosphereOnly: hasActivePainting.value,
  })
  renderer.setAtmosphereIntensity(isDynamic.value ? 1 : 0)
  updateImageBounds()

  resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0]
    if (!entry || !renderer) return
    renderer.resize(entry.contentRect.width, entry.contentRect.height)
    updateImageBounds(entry.contentRect.width, entry.contentRect.height)
  })
  resizeObserver.observe(containerRef.value)

  window.addEventListener('pointermove', handlePointerMove, { passive: true })
  document.addEventListener('pointerleave', handlePointerLeave)
})

onBeforeUnmount(() => {
  if (transitionTimer !== null) {
    window.clearTimeout(transitionTimer)
    transitionTimer = null
  }
  clearCrossfadeTimer()
  resizeObserver?.disconnect()
  resizeObserver = null
  window.removeEventListener('pointermove', handlePointerMove)
  document.removeEventListener('pointerleave', handlePointerLeave)
  renderer?.dispose()
  renderer = null
})

defineExpose({
  triggerTransition,
})
</script>

<template>
  <div
    ref="containerRef"
    class="pc-ink-canvas-layer"
    :class="[
      transitionClass,
      {
        'is-reduced-motion': reducedMotion,
        'is-paused': paused,
        'is-dynamic': isDynamic,
        'is-still': !isDynamic,
        'has-painting': hasActivePainting,
      },
    ]"
    aria-hidden="true"
  >
    <!-- Rock-steady museum painting stage (ZERO whole-image pan/zoom sliding) -->
    <div v-if="previousImageUrl || activeImageUrl" class="pc-painting-stage">
      <img
        v-if="previousImageUrl"
        :key="`prev-${previousImageUrl}`"
        :src="previousImageUrl"
        alt=""
        class="pc-painting-img is-previous"
      />
      <img
        v-if="activeImageUrl"
        :key="`active-${activeImageUrl}`"
        :src="activeImageUrl"
        alt=""
        class="pc-painting-img is-active"
        :class="{ 'is-visible': activeImageReady }"
      />
    </div>

    <!-- Live Canvas 2D layer: localized cinemagraph details, atmosphere & ink blooms -->
    <canvas ref="canvasRef" class="pc-ink-canvas" />

    <!-- Subtle radial reading scrim ensuring crisp foreground poetry contrast -->
    <div class="pc-ink-scrim" :style="scrimStyle" />
  </div>
</template>

<style scoped>
.pc-ink-canvas-layer {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
  background: linear-gradient(
    180deg,
    var(--pc-bg-top, #f4efe6) 0%,
    var(--pc-bg-mid, #ece4d6) 52%,
    var(--pc-bg-bottom, #e2d8c6) 100%
  );
  transform: translateZ(0);
}

.pc-painting-stage {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  pointer-events: none;
}

.pc-painting-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  will-change: opacity;
}

.pc-painting-img.is-previous {
  opacity: 1;
  z-index: 1;
}

.pc-painting-img.is-active {
  opacity: 0;
  z-index: 2;
  transition: opacity 2s cubic-bezier(0.22, 1, 0.36, 1);
}

.pc-painting-img.is-active.is-visible {
  opacity: 1;
}

.pc-ink-canvas-layer.is-reduced-motion .pc-painting-img {
  transition: opacity 0.24s ease;
}

.pc-ink-canvas {
  position: relative;
  z-index: 4;
  display: block;
  width: 100%;
  height: 100%;
  transition: filter 1.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.pc-ink-canvas-layer.pc-transition-seasonal .pc-ink-canvas {
  filter: saturate(1.06);
}

.pc-ink-canvas-layer.pc-transition-chapter-card .pc-ink-canvas {
  filter: blur(1.2px) contrast(0.96);
}

.pc-ink-canvas-layer.is-reduced-motion .pc-ink-canvas {
  transition: none !important;
  filter: none !important;
}

.pc-ink-scrim {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  transition: background 1.6s ease;
}
</style>
