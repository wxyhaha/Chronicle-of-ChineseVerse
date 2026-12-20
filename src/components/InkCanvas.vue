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

const WATER_MOTIFS: ReadonlySet<VisualMotif> = new Set([
  'bronze-mist',
  'bamboo-grove',
  'jiangnan-rain',
  'palace-garden',
  'modern-dawn',
])

const props = withDefaults(
  defineProps<{
    palette: EraPalette
    motif: VisualMotif
    season: SeasonType
    reducedMotion: boolean
    paused: boolean
    backgroundImageUrl?: string
    transitionKey?: string
    sceneMotion?: 'dynamic' | 'still'
  }>(),
  {
    backgroundImageUrl: undefined,
    transitionKey: undefined,
    sceneMotion: 'dynamic',
  }
)

const containerRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const turbulenceRef = ref<SVGFETurbulenceElement | null>(null)
const displacementRef = ref<SVGFEDisplacementMapElement | null>(null)

// Dual-layer static painting crossfade state (ZERO whole-image sliding)
const activeImageUrl = ref<string | null>(null)
const previousImageUrl = ref<string | null>(null)
const activeImageReady = ref(false)
const transitionClass = ref('')

let renderer: InkRenderer | null = null
let resizeObserver: ResizeObserver | null = null
let transitionTimer: number | null = null
let crossfadeTimer: number | null = null
let waterRafId: number | null = null
let lastWaterFrameMs = 0
let waterTimeSec = 0
let currentRippleScale = 0
let imageRequestId = 0
let activeNaturalWidth = 0
let activeNaturalHeight = 0

const waterMaskStops = ref({ p0: 60, p1: 72, p2: 85 })

const waterMaskStyle = computed(() => {
  const { p0, p1, p2 } = waterMaskStops.value
  const grad = `linear-gradient(to bottom, transparent 0%, transparent ${p0.toFixed(1)}%, rgba(0, 0, 0, 0.65) ${p1.toFixed(1)}%, black ${p2.toFixed(1)}%, black 100%)`
  return {
    maskImage: grad,
    WebkitMaskImage: grad,
  }
})

function updateImageBounds(containerW?: number, containerH?: number) {
  const vw = containerW ?? containerRef.value?.clientWidth ?? window.innerWidth
  const vh = containerH ?? containerRef.value?.clientHeight ?? window.innerHeight
  if (!activeNaturalWidth || !activeNaturalHeight || !vw || !vh) {
    renderer?.setImageBounds(null)
    waterMaskStops.value = { p0: 60, p1: 72, p2: 85 }
    return
  }

  const scale = Math.max(vw / activeNaturalWidth, vh / activeNaturalHeight)
  const drawW = activeNaturalWidth * scale
  const drawH = activeNaturalHeight * scale
  const offsetX = (vw - drawW) / 2
  const offsetY = (vh - drawH) / 2

  renderer?.setImageBounds({ offsetX, offsetY, drawW, drawH })

  const toPct = (ny: number) =>
    Math.max(0, Math.min(100, ((offsetY + ny * drawH) / Math.max(1, vh)) * 100))
  waterMaskStops.value = {
    p0: toPct(0.6),
    p1: toPct(0.72),
    p2: toPct(0.85),
  }
}

const hasActivePainting = computed(() => Boolean(activeImageUrl.value))
const isDynamic = computed(() => props.sceneMotion === 'dynamic' && !props.reducedMotion)

const motifHasWater = computed(() => {
  if (WATER_MOTIFS.has(props.motif)) return true
  if (props.motif === 'changan-grand' && !props.palette.isDark) return true
  return false
})

const hasWaterLayer = computed(
  () => hasActivePainting.value && !props.reducedMotion && motifHasWater.value
)

function applyWaterFilter(scale: number, bfX: number, bfY: number) {
  displacementRef.value?.setAttribute('scale', scale.toFixed(2))
  turbulenceRef.value?.setAttribute('baseFrequency', `${bfX.toFixed(4)} ${bfY.toFixed(4)}`)
}

function startWaterLoop() {
  if (waterRafId !== null) return
  lastWaterFrameMs = performance.now()

  const tick = (now: number) => {
    const elapsedMs = now - lastWaterFrameMs
    // Throttle SVG turbulence update to ~26fps for silky low-CPU cinemagraph shimmer
    if (elapsedMs < 36) {
      waterRafId = requestAnimationFrame(tick)
      return
    }
    const dt = Math.min(Math.max(elapsedMs / 1000, 0), 0.08)
    lastWaterFrameMs = now

    if (!hasWaterLayer.value) {
      currentRippleScale = 0
      applyWaterFilter(0, 0.014, 0.055)
      waterRafId = null
      return
    }

    const activeMotion = isDynamic.value
    const targetScale = activeMotion ? 6.5 : 0
    // Smooth ~1.2s ease in/out between shimmering river and mirror stillness
    const lerpSpeed = activeMotion ? 1.8 : 2.6
    currentRippleScale += (targetScale - currentRippleScale) * Math.min(1, dt * lerpSpeed)

    if (activeMotion && !props.paused) {
      waterTimeSec += dt
    }

    const bfX = 0.014 + Math.sin(waterTimeSec * 0.55) * 0.003
    const bfY = 0.058 + Math.cos(waterTimeSec * 0.72) * 0.01
    applyWaterFilter(currentRippleScale, bfX, bfY)

    // Stop looping cleanly once water settles completely still
    if (!activeMotion && currentRippleScale < 0.08) {
      currentRippleScale = 0
      applyWaterFilter(0, 0.014, 0.055)
      waterRafId = null
      return
    }

    waterRafId = requestAnimationFrame(tick)
  }

  waterRafId = requestAnimationFrame(tick)
}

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

    startWaterLoop()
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
    return hasActivePainting.value
      ? {
          background:
            'linear-gradient(to top, rgba(8, 10, 14, 0.62) 0%, rgba(8, 10, 14, 0.24) 12%, rgba(8, 10, 14, 0) 20%), radial-gradient(ellipse 68% 64% at 50% 48%, rgba(10, 12, 16, 0.52) 0%, rgba(10, 12, 16, 0.34) 56%, rgba(8, 10, 14, 0.54) 100%)',
        }
      : {
          background:
            'linear-gradient(to top, rgba(8, 10, 14, 0.42) 0%, rgba(8, 10, 14, 0) 18%), radial-gradient(ellipse 72% 68% at 50% 48%, rgba(10, 12, 16, 0.24) 0%, rgba(10, 12, 16, 0.42) 58%, rgba(8, 10, 14, 0.68) 100%)',
        }
  }

  return hasActivePainting.value
    ? {
        background:
          'linear-gradient(to top, rgba(242, 238, 229, 0.72) 0%, rgba(242, 238, 229, 0.28) 11%, rgba(242, 238, 229, 0) 19%), radial-gradient(ellipse 68% 64% at 50% 48%, rgba(244, 240, 232, 0.36) 0%, rgba(244, 240, 232, 0.14) 56%, rgba(42, 38, 32, 0.12) 100%)',
      }
    : {
        background:
          'linear-gradient(to top, rgba(242, 238, 229, 0.46) 0%, rgba(242, 238, 229, 0) 16%), radial-gradient(ellipse 72% 68% at 50% 48%, rgba(244, 240, 232, 0.26) 0%, rgba(244, 240, 232, 0.08) 58%, rgba(42, 38, 32, 0.14) 100%)',
      }
})

watch(
  [isDynamic, hasWaterLayer],
  ([dyn]) => {
    renderer?.setAtmosphereIntensity(dyn ? 1 : 0)
    startWaterLoop()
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
    startWaterLoop()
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

watch(
  () => props.transitionKey,
  (next, prev) => {
    if (prev !== undefined && next !== prev) {
      triggerTransition('mood-shift')
    }
  }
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
  startWaterLoop()
})

onBeforeUnmount(() => {
  if (transitionTimer !== null) {
    window.clearTimeout(transitionTimer)
    transitionTimer = null
  }
  if (waterRafId !== null) {
    cancelAnimationFrame(waterRafId)
    waterRafId = null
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
    <!-- Hidden SVG displacement filter powering localized water surface shimmer -->
    <svg class="pc-svg-filters" width="0" height="0" focusable="false" aria-hidden="true">
      <defs>
        <filter id="pc-water-ripple" x="-4%" y="-4%" width="108%" height="108%">
          <feTurbulence
            ref="turbulenceRef"
            type="fractalNoise"
            baseFrequency="0.014 0.055"
            numOctaves="2"
            seed="3"
            result="noise"
          />
          <feDisplacementMap
            ref="displacementRef"
            in="SourceGraphic"
            in2="noise"
            scale="0"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>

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
      <!-- Localized lower-water cinemagraph shimmer overlay -->
      <img
        v-if="hasWaterLayer && activeImageUrl"
        :key="`water-${activeImageUrl}`"
        :src="activeImageUrl"
        alt=""
        class="pc-painting-water"
        :class="{ 'is-visible': activeImageReady }"
        :style="waterMaskStyle"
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
  background-color: var(--pc-bg-mid, #e2ddd2);
  transform: translateZ(0);
}

.pc-svg-filters {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
  overflow: hidden;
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

/* Localized water surface ripple overlay clipped smoothly to the lower river/lake band */
.pc-painting-water {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  z-index: 3;
  opacity: 0;
  filter: url(#pc-water-ripple);
  -webkit-mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    transparent 60%,
    rgba(0, 0, 0, 0.65) 72%,
    black 85%,
    black 100%
  );
  mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    transparent 60%,
    rgba(0, 0, 0, 0.65) 72%,
    black 85%,
    black 100%
  );
  pointer-events: none;
  transition: opacity 1.8s cubic-bezier(0.22, 1, 0.36, 1);
}

.pc-painting-water.is-visible {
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
