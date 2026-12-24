import type { EraPalette, SeasonType, VisualMotif } from '../types/poetic'

export interface ImageCoverBounds {
  offsetX: number
  offsetY: number
  drawW: number
  drawH: number
}

export interface InkRendererState {
  palette: EraPalette
  motif: VisualMotif
  season: SeasonType
  reducedMotion: boolean
  paused: boolean
  atmosphereOnly?: boolean
}

interface RGBA {
  r: number
  g: number
  b: number
  a: number
}

interface InterpolatedPalette {
  bgTop: RGBA
  bgMid: RGBA
  bgBottom: RGBA
  inkPrimary: RGBA
  inkSecondary: RGBA
  mistColor: RGBA
  accent: RGBA
  textPrimary: RGBA
  textSecondary: RGBA
  textMuted: RGBA
  isDark: number // 0..1 smooth blend
}

interface Particle {
  x: number // normalized 0..1
  y: number // normalized 0..1
  vx: number
  vy: number
  size: number
  alpha: number
  phase: number
  speed: number
  rotation: number
  rotSpeed: number
  season: SeasonType
  kind: number
}

interface InkBloom {
  x: number // normalized 0..1
  y: number // normalized 0..1
  startTime: number
  durationMs: number
  color: RGBA
  intensity: number
  seed: number
  maxRadiusRatio: number
}

interface Ripple {
  x: number // normalized 0..1
  y: number // normalized 0..1
  age: number
  duration: number
  maxRadius: number
}

interface RidgeLayerConfig {
  baseY: number // 0..1
  amplitude: number // 0..1
  alpha: number
  freq: number
  seed: number
  useSecondaryInk?: boolean
  dryBrush?: boolean
  fadeBottom?: number // extra height of gradient fade
  parallax: number
  mistBelow?: number
  flattenCenter?: number // 0..1 valley carve
}

const MAX_DPR = 2
const PALETTE_TRANSITION_SEC = 2.2
const MOTIF_TRANSITION_SEC = 2.4
const ATMOSPHERE_TRANSITION_SEC = 1.4

// --- Deterministic helpers ---

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

function easeOutQuart(t: number): number {
  const x = clamp01(t)
  return 1 - Math.pow(1 - x, 4)
}

function parseColor(input: string, fallback: RGBA = { r: 24, g: 26, b: 28, a: 1 }): RGBA {
  if (!input) return { ...fallback }
  const s = input.trim()

  if (s.startsWith('#')) {
    const hex = s.slice(1)
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: 1,
      }
    }
    if (hex.length === 4) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: parseInt(hex[3] + hex[3], 16) / 255,
      }
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      }
    }
    if (hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: parseInt(hex.slice(6, 8), 16) / 255,
      }
    }
  }

  const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i)
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] !== undefined ? Number(m[4]) : 1,
    }
  }

  return { ...fallback }
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpRGBA(a: RGBA, b: RGBA, t: number): RGBA {
  return {
    r: lerpNum(a.r, b.r, t),
    g: lerpNum(a.g, b.g, t),
    b: lerpNum(a.b, b.b, t),
    a: lerpNum(a.a, b.a, t),
  }
}

function rgbaStr(c: RGBA, alphaMul = 1): string {
  const a = clamp01(c.a * alphaMul)
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a.toFixed(3)})`
}

function paletteToRGBA(p: EraPalette): InterpolatedPalette {
  return {
    bgTop: parseColor(p.bgTop, { r: 236, g: 232, b: 223, a: 1 }),
    bgMid: parseColor(p.bgMid, { r: 226, g: 221, b: 210, a: 1 }),
    bgBottom: parseColor(p.bgBottom, { r: 214, g: 208, b: 196, a: 1 }),
    inkPrimary: parseColor(p.inkPrimary, { r: 34, g: 37, b: 36, a: 1 }),
    inkSecondary: parseColor(p.inkSecondary, { r: 84, g: 92, b: 90, a: 1 }),
    mistColor: parseColor(p.mistColor, { r: 244, g: 240, b: 232, a: 0.85 }),
    accent: parseColor(p.accent, { r: 158, g: 58, b: 46, a: 1 }),
    textPrimary: parseColor(p.textPrimary, { r: 30, g: 30, b: 28, a: 1 }),
    textSecondary: parseColor(p.textSecondary, { r: 80, g: 78, b: 72, a: 1 }),
    textMuted: parseColor(p.textMuted, { r: 130, g: 126, b: 118, a: 1 }),
    isDark: p.isDark ? 1 : 0,
  }
}

function lerpPalette(
  a: InterpolatedPalette,
  b: InterpolatedPalette,
  t: number
): InterpolatedPalette {
  return {
    bgTop: lerpRGBA(a.bgTop, b.bgTop, t),
    bgMid: lerpRGBA(a.bgMid, b.bgMid, t),
    bgBottom: lerpRGBA(a.bgBottom, b.bgBottom, t),
    inkPrimary: lerpRGBA(a.inkPrimary, b.inkPrimary, t),
    inkSecondary: lerpRGBA(a.inkSecondary, b.inkSecondary, t),
    mistColor: lerpRGBA(a.mistColor, b.mistColor, t),
    accent: lerpRGBA(a.accent, b.accent, t),
    textPrimary: lerpRGBA(a.textPrimary, b.textPrimary, t),
    textSecondary: lerpRGBA(a.textSecondary, b.textSecondary, t),
    textMuted: lerpRGBA(a.textMuted, b.textMuted, t),
    isDark: lerpNum(a.isDark, b.isDark, t),
  }
}

function hash1D(n: number, seed: number): number {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453123
  return x - Math.floor(x)
}

function smoothNoise(x: number, seed: number): number {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return lerpNum(hash1D(i, seed), hash1D(i + 1, seed), u)
}

function fbm1D(x: number, seed: number, octaves = 4): number {
  let value = 0
  let amp = 0.5
  let freq = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    value += amp * smoothNoise(x * freq, seed + i * 17.3)
    norm += amp
    freq *= 2.04
    amp *= 0.48
  }
  return value / norm
}

function particleCountForSeason(season: SeasonType): number {
  switch (season) {
    case 'spring':
      return 22
    case 'summer':
      return 28
    case 'autumn':
      return 18
    case 'winter':
      return 34
    case 'mist':
      return 10
    case 'dusk':
      return 24
    default:
      return 16
  }
}

export class InkRenderer {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private grainPattern: CanvasPattern | null = null

  private width = 1280
  private height = 720
  private dpr = 1

  private rafId: number | null = null
  private lastFrameMs = 0
  private elapsedSec = 0
  private disposed = false

  // State & smooth interpolation
  private currentPalette: InterpolatedPalette
  private fromPalette: InterpolatedPalette
  private targetPalette: InterpolatedPalette
  private paletteProgress = 1

  private previousMotif: VisualMotif
  private currentMotif: VisualMotif
  private motifProgress = 1

  private season: SeasonType
  private reducedMotion: boolean
  private paused: boolean
  private atmosphereOnly = false
  private atmosphereIntensity = 1
  private targetAtmosphereIntensity = 1
  private imageBounds: ImageCoverBounds | null = null

  // Pointer parallax (normalized -1..1)
  private pointerX = 0
  private pointerY = 0
  private smoothPointerX = 0
  private smoothPointerY = 0

  // Atmosphere
  private particles: Particle[] = []
  private blooms: InkBloom[] = []
  private ripples: Ripple[] = []
  private rippleTimer = 0

  constructor(canvas: HTMLCanvasElement, initialState: InkRendererState) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for InkRenderer')
    }
    this.ctx = ctx

    const initPal = paletteToRGBA(initialState.palette)
    this.currentPalette = initPal
    this.fromPalette = initPal
    this.targetPalette = initPal
    this.paletteProgress = 1

    this.previousMotif = initialState.motif
    this.currentMotif = initialState.motif
    this.motifProgress = 1

    this.season = initialState.season
    this.reducedMotion = initialState.reducedMotion
    this.paused = initialState.paused
    this.atmosphereOnly = initialState.atmosphereOnly ?? false

    this.initGrainTexture()
    this.resize()
    this.seedParticles(this.season)
    this.render()
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange)
    }
    this.ensureLoop()
  }

  private handleVisibilityChange = (): void => {
    if (this.disposed) return
    if (typeof document !== 'undefined' && !document.hidden) {
      this.lastFrameMs = performance.now()
      this.ensureLoop()
    }
  }

  private initGrainTexture(): void {
    const size = 256
    const off = document.createElement('canvas')
    off.width = size
    off.height = size
    const octx = off.getContext('2d')
    if (!octx) return

    const img = octx.createImageData(size, size)
    const data = img.data
    const rand = mulberry32(42197)

    for (let i = 0; i < size * size; i++) {
      const idx = i * 4
      const v = rand()
      // Subtle organic paper grain with delicate fiber variation
      const shade = v > 0.5 ? 245 : 35
      const alpha = Math.floor(Math.abs(v - 0.5) * 26)
      data[idx] = shade
      data[idx + 1] = shade - 2
      data[idx + 2] = shade - 6
      data[idx + 3] = alpha
    }
    octx.putImageData(img, 0, 0)

    // Delicate horizontal paper fibers
    octx.strokeStyle = 'rgba(110, 102, 90, 0.035)'
    octx.lineWidth = 0.7
    for (let i = 0; i < 42; i++) {
      const y = rand() * size
      const x = rand() * size
      const len = 18 + rand() * 54
      octx.beginPath()
      octx.moveTo(x, y)
      octx.quadraticCurveTo(x + len * 0.5, y + (rand() - 0.5) * 2.5, x + len, y)
      octx.stroke()
    }

    this.grainPattern = this.ctx.createPattern(off, 'repeat')
  }

  public resize(width?: number, height?: number): void {
    if (this.disposed) return
    const rect = this.canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(width ?? rect.width ?? window.innerWidth))
    const h = Math.max(1, Math.round(height ?? rect.height ?? window.innerHeight))
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)

    if (this.width === w && this.height === h && this.dpr === dpr) return
    this.width = w
    this.height = h
    this.dpr = dpr

    this.canvas.width = Math.round(w * dpr)
    this.canvas.height = Math.round(h * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.render()
    this.ensureLoop()
  }

  public setPointerOffset(nx: number, ny: number): void {
    this.pointerX = Math.max(-1, Math.min(1, nx))
    this.pointerY = Math.max(-1, Math.min(1, ny))
    if (!this.reducedMotion && !this.paused && (!this.atmosphereOnly || this.atmosphereIntensity > 0.004)) {
      this.ensureLoop()
    }
  }

  public setAtmosphereOnly(enabled: boolean): void {
    if (this.disposed || this.atmosphereOnly === enabled) return
    this.atmosphereOnly = enabled
    this.render()
    this.ensureLoop()
  }

  public setAtmosphereIntensity(target: number): void {
    if (this.disposed) return
    const clamped = clamp01(target)
    this.targetAtmosphereIntensity = clamped
    if (this.reducedMotion) {
      this.atmosphereIntensity = clamped
      this.render()
      return
    }
    this.ensureLoop()
  }

  public setImageBounds(bounds: ImageCoverBounds | null): void {
    if (this.disposed) return
    this.imageBounds = bounds ? { ...bounds } : null
    this.render()
  }

  private mapImg(nx: number, ny: number): { x: number; y: number } {
    if (this.imageBounds) {
      return {
        x: this.imageBounds.offsetX + nx * this.imageBounds.drawW,
        y: this.imageBounds.offsetY + ny * this.imageBounds.drawH,
      }
    }
    return { x: nx * this.width, y: ny * this.height }
  }

  public setState(next: Partial<InkRendererState>): void {
    if (this.disposed) return
    let needsRender = false

    if (next.atmosphereOnly !== undefined && next.atmosphereOnly !== this.atmosphereOnly) {
      this.atmosphereOnly = next.atmosphereOnly
      needsRender = true
    }

    if (next.reducedMotion !== undefined && next.reducedMotion !== this.reducedMotion) {
      this.reducedMotion = next.reducedMotion
      needsRender = true
    }

    if (next.paused !== undefined && next.paused !== this.paused) {
      this.paused = next.paused
      needsRender = true
    }

    if (next.palette) {
      const nextPal = paletteToRGBA(next.palette)
      const changed =
        Math.abs(nextPal.bgTop.r - this.targetPalette.bgTop.r) > 0.5 ||
        Math.abs(nextPal.bgMid.g - this.targetPalette.bgMid.g) > 0.5 ||
        Math.abs(nextPal.inkPrimary.b - this.targetPalette.inkPrimary.b) > 0.5 ||
        Math.abs(nextPal.accent.r - this.targetPalette.accent.r) > 0.5 ||
        Math.abs(nextPal.isDark - this.targetPalette.isDark) > 0.01

      if (changed) {
        this.fromPalette = this.currentPalette
        this.targetPalette = nextPal
        if (this.reducedMotion) {
          this.currentPalette = nextPal
          this.paletteProgress = 1
        } else {
          this.paletteProgress = 0
        }
        needsRender = true
      }
    }

    if (next.motif && next.motif !== this.currentMotif) {
      this.previousMotif = this.currentMotif
      this.currentMotif = next.motif
      this.motifProgress = this.reducedMotion ? 1 : 0
      needsRender = true
    }

    if (next.season && next.season !== this.season) {
      this.season = next.season
      this.seedParticles(next.season)
      needsRender = true
    }

    if (needsRender) {
      this.render()
      this.ensureLoop()
    }
  }

  public triggerInkBloom(durationMs = 1650, color?: string, intensity = 0.8): void {
    if (this.disposed) return
    const now = performance.now()
    const baseColor = color
      ? parseColor(color, this.currentPalette.inkPrimary)
      : this.currentPalette.inkPrimary

    const dur = this.reducedMotion ? Math.min(durationMs, 420) : durationMs
    const count = this.reducedMotion ? 1 : 3
    for (let i = 0; i < count; i++) {
      const rand = mulberry32(Math.floor(now) + i * 971)
      this.blooms.push({
        x: i === 0 ? 0.5 + (rand() - 0.5) * 0.14 : 0.25 + rand() * 0.5,
        y: i === 0 ? 0.48 + (rand() - 0.5) * 0.12 : 0.3 + rand() * 0.42,
        startTime: now + i * 110,
        durationMs: dur * (0.9 + i * 0.12),
        color: baseColor,
        intensity: intensity * (i === 0 ? 1 : 0.65),
        seed: Math.floor(rand() * 10000),
        maxRadiusRatio: i === 0 ? 0.72 : 0.44 + rand() * 0.18,
      })
    }
    this.ensureLoop()
  }

  public dispose(): void {
    this.disposed = true
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.blooms = []
    this.particles = []
    this.ripples = []
    this.grainPattern = null
  }

  private needsAnimationFrame(): boolean {
    if (this.disposed) return false
    if (typeof document !== 'undefined' && document.hidden) return false
    if (
      this.paletteProgress < 1 ||
      this.motifProgress < 1 ||
      Math.abs(this.atmosphereIntensity - this.targetAtmosphereIntensity) > 0.001 ||
      this.blooms.length > 0
    ) {
      return true
    }
    if (this.paused || this.reducedMotion) return false
    if (this.atmosphereOnly && this.atmosphereIntensity <= 0.004) return false
    return true
  }

  private ensureLoop(): void {
    if (this.rafId !== null || !this.needsAnimationFrame()) return
    this.lastFrameMs = performance.now()
    const tick = (now: number) => {
      if (this.disposed) {
        this.rafId = null
        return
      }
      if (typeof document !== 'undefined' && document.hidden) {
        this.rafId = null
        return
      }
      const rawDt = (now - this.lastFrameMs) / 1000
      this.lastFrameMs = now
      const dt = Math.min(Math.max(rawDt, 0), 0.05)

      this.update(dt, now)
      this.render(now)

      if (this.needsAnimationFrame()) {
        this.rafId = requestAnimationFrame(tick)
      } else {
        this.rafId = null
      }
    }
    this.rafId = requestAnimationFrame(tick)
  }

  private update(dt: number, now: number): void {
    // Smooth transitions always proceed even when paused so era changes never freeze half-way
    if (this.paletteProgress < 1) {
      this.paletteProgress = clamp01(this.paletteProgress + dt / PALETTE_TRANSITION_SEC)
      const eased = easeInOutCubic(this.paletteProgress)
      this.currentPalette = lerpPalette(this.fromPalette, this.targetPalette, eased)
    }

    if (this.motifProgress < 1) {
      this.motifProgress = clamp01(this.motifProgress + dt / MOTIF_TRANSITION_SEC)
    }

    // Smoothly fade atmosphere intensity (dynamic history -> still poem)
    if (Math.abs(this.atmosphereIntensity - this.targetAtmosphereIntensity) > 0.001) {
      const step = dt / ATMOSPHERE_TRANSITION_SEC
      if (this.atmosphereIntensity < this.targetAtmosphereIntensity) {
        this.atmosphereIntensity = Math.min(this.targetAtmosphereIntensity, this.atmosphereIntensity + step)
      } else {
        this.atmosphereIntensity = Math.max(this.targetAtmosphereIntensity, this.atmosphereIntensity - step)
      }
    } else {
      this.atmosphereIntensity = this.targetAtmosphereIntensity
    }

    // Smooth pointer parallax
    const parallaxFactor = this.reducedMotion ? 0 : 1
    this.smoothPointerX += (this.pointerX * parallaxFactor - this.smoothPointerX) * Math.min(1, dt * 2.5)
    this.smoothPointerY += (this.pointerY * parallaxFactor - this.smoothPointerY) * Math.min(1, dt * 2.5)

    // Prune expired ink blooms
    if (this.blooms.length > 0) {
      this.blooms = this.blooms.filter((b) => now - b.startTime < b.durationMs + 200)
    }

    if (this.paused || this.reducedMotion) {
      return
    }

    this.elapsedSec += dt

    // Update particles
    for (const p of this.particles) {
      p.phase += dt * p.speed
      p.rotation += dt * p.rotSpeed

      if (p.season === 'spring') {
        p.x += (p.vx + Math.sin(p.phase * 1.4) * 0.008) * dt
        p.y += p.vy * dt
      } else if (p.season === 'summer') {
        if (p.kind === 1) {
          // fine light rain streak
          p.x += p.vx * dt
          p.y += p.vy * dt
        } else {
          // drifting mist wisp
          p.x += p.vx * dt
          p.y += Math.sin(p.phase * 0.6) * 0.002 * dt
        }
      } else if (p.season === 'autumn') {
        p.x += (p.vx + Math.sin(p.phase * 1.8) * 0.012) * dt
        p.y += p.vy * dt
      } else if (p.season === 'winter') {
        p.x += (p.vx + Math.sin(p.phase * 1.1) * 0.006) * dt
        p.y += p.vy * dt
      } else if (p.season === 'mist') {
        p.x += p.vx * dt
        p.y += Math.sin(p.phase * 0.4) * 0.0012 * dt
      } else {
        // dusk golden motes
        p.x += (p.vx + Math.sin(p.phase * 0.7) * 0.004) * dt
        p.y += (p.vy + Math.cos(p.phase * 0.5) * 0.003) * dt
      }

      if (p.x > 1.15) p.x = -0.15
      if (p.x < -0.15) p.x = 1.15
      if (p.y > 1.12) {
        p.y = -0.06
        p.x = Math.random()
      }
      if (p.y < -0.12) {
        p.y = 1.06
        p.x = Math.random()
      }
    }

    // Update water ripples for jiangnan-rain
    if (this.currentMotif === 'jiangnan-rain' || this.previousMotif === 'jiangnan-rain') {
      this.rippleTimer += dt
      const interval = this.atmosphereOnly ? 0.42 : 1.15
      const maxRipples = this.atmosphereOnly ? 14 : 7
      if (this.rippleTimer > interval && this.ripples.length < maxRipples) {
        this.rippleTimer = 0
        this.ripples.push({
          x: 0.08 + Math.random() * 0.84,
          y: 0.68 + Math.random() * 0.24,
          age: 0,
          duration: 2.8 + Math.random() * 2.0,
          maxRadius: 24 + Math.random() * 38,
        })
      }
    }
    if (this.ripples.length > 0) {
      for (const r of this.ripples) r.age += dt
      this.ripples = this.ripples.filter((r) => r.age < r.duration)
    }
  }

  private seedParticles(season: SeasonType): void {
    const count = particleCountForSeason(season)
    const rand = mulberry32(season.charCodeAt(0) * 997 + count * 31)
    const list: Particle[] = []

    for (let i = 0; i < count; i++) {
      const kind = season === 'summer' ? (i % 3 === 0 ? 1 : 0) : i % 2
      let vx = 0.006
      let vy = 0.015
      let size = 3
      let alpha = 0.35

      if (season === 'spring') {
        vx = 0.008 + rand() * 0.012
        vy = 0.014 + rand() * 0.016
        size = 2.6 + rand() * 3.8
        alpha = 0.22 + rand() * 0.32
      } else if (season === 'summer') {
        if (kind === 1) {
          // fine diagonal rain
          vx = -0.045 - rand() * 0.025
          vy = 0.28 + rand() * 0.16
          size = 14 + rand() * 18
          alpha = 0.08 + rand() * 0.09
        } else {
          // soft distant mist ribbon
          vx = 0.005 + rand() * 0.006
          vy = 0
          size = 90 + rand() * 140
          alpha = 0.04 + rand() * 0.05
        }
      } else if (season === 'autumn') {
        vx = 0.01 + rand() * 0.015
        vy = 0.018 + rand() * 0.018
        size = 3.2 + rand() * 4.2
        alpha = 0.22 + rand() * 0.28
      } else if (season === 'winter') {
        vx = -0.004 + rand() * 0.012
        vy = 0.012 + rand() * 0.016
        size = 1.4 + rand() * 2.8
        alpha = 0.24 + rand() * 0.38
      } else if (season === 'mist') {
        vx = 0.004 + rand() * 0.005
        vy = 0
        size = 140 + rand() * 190
        alpha = 0.055 + rand() * 0.06
      } else {
        // dusk golden motes
        vx = (rand() - 0.45) * 0.008
        vy = -0.004 - rand() * 0.006
        size = 1.2 + rand() * 2.4
        alpha = 0.18 + rand() * 0.28
      }

      list.push({
        x: rand(),
        y: rand(),
        vx,
        vy,
        size,
        alpha,
        phase: rand() * Math.PI * 2,
        speed: 0.7 + rand() * 1.1,
        rotation: rand() * Math.PI * 2,
        rotSpeed: (rand() - 0.5) * 1.2,
        season,
        kind,
      })
    }

    this.particles = list
  }

  private render(now = performance.now()): void {
    const ctx = this.ctx
    const w = this.width
    const h = this.height
    const pal = this.currentPalette

    // Transparent atmosphere-only overlay mode (layered above rock-steady ink paintings)
    if (this.atmosphereOnly) {
      ctx.clearRect(0, 0, w, h)

      // 1. Localized 2.5D cinemagraph details + mist ribbons + seasonal particles
      if (this.atmosphereIntensity > 0.004) {
        ctx.save()
        ctx.globalAlpha = this.atmosphereIntensity
        this.drawCinemagraphDetails(ctx, w, h, pal, this.elapsedSec)
        this.drawAtmosphereMist(ctx, w, h, pal, this.elapsedSec)
        this.renderParticles(ctx, pal, w, h)
        ctx.restore()
      }

      // 2. Organic ink-bloom transition pulses (always visible for chapter changes)
      if (this.blooms.length > 0) {
        this.renderInkBlooms(ctx, w, h, now)
      }
      return
    }

    // Full procedural landscape fallback mode
    // 1. Atmospheric sky / rice-paper gradient backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, rgbaStr(pal.bgTop))
    sky.addColorStop(0.54, rgbaStr(pal.bgMid))
    sky.addColorStop(1, rgbaStr(pal.bgBottom))
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)

    // Subtle slow Ken Burns breathing offset
    const kenX = this.reducedMotion ? 0 : Math.sin(this.elapsedSec * 0.07) * 14 + this.smoothPointerX * 16
    const kenY = this.reducedMotion ? 0 : Math.cos(this.elapsedSec * 0.05) * 6 + this.smoothPointerY * 8

    // 2. Render motif layers (with smooth crossfade when changing motifs)
    if (this.motifProgress < 1 && this.previousMotif !== this.currentMotif) {
      const t = easeInOutCubic(this.motifProgress)
      ctx.save()
      ctx.globalAlpha = 1 - t
      this.renderMotif(this.previousMotif, pal, w, h, kenX, kenY)
      ctx.restore()

      ctx.save()
      ctx.globalAlpha = t
      this.renderMotif(this.currentMotif, pal, w, h, kenX, kenY)
      ctx.restore()
    } else {
      this.renderMotif(this.currentMotif, pal, w, h, kenX, kenY)
    }

    // 3. Soft horizon mist veil unifying the bottom (留白 negative space)
    const bottomVeil = ctx.createLinearGradient(0, h * 0.72, 0, h)
    bottomVeil.addColorStop(0, rgbaStr(pal.mistColor, 0))
    bottomVeil.addColorStop(1, rgbaStr(pal.bgBottom, 0.28))
    ctx.fillStyle = bottomVeil
    ctx.fillRect(0, h * 0.72, w, h * 0.28)

    // 4. Atmospheric particles
    this.renderParticles(ctx, pal, w, h)

    // 5. Ink-bloom transition pulses
    if (this.blooms.length > 0) {
      this.renderInkBlooms(ctx, w, h, now)
    }

    // 6. Subtle organic paper / ink brushwork grain
    if (this.grainPattern) {
      ctx.save()
      ctx.globalAlpha = pal.isDark > 0.5 ? 0.35 : 0.45
      ctx.fillStyle = this.grainPattern
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
    }
  }

  private renderMotif(
    motif: VisualMotif,
    pal: InterpolatedPalette,
    w: number,
    h: number,
    kenX: number,
    kenY: number
  ): void {
    const ctx = this.ctx
    const t = this.elapsedSec

    switch (motif) {
      case 'bronze-mist': {
        this.drawCelestialDisc(ctx, w * 0.72 + kenX * 0.08, h * 0.24 + kenY * 0.08, Math.min(w, h) * 0.068, pal, 0.42, true)
        this.drawMistBand(ctx, w, h, 0.48, 0.16, pal, 0.28, t * 0.014, 1)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.52, amplitude: 0.19, alpha: 0.16, freq: 2.2, seed: 101,
          useSecondaryInk: true, parallax: 0.18, fadeBottom: 0.22,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.6, 0.18, pal, 0.38, -t * 0.011, 2)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.62, amplitude: 0.17, alpha: 0.3, freq: 2.6, seed: 202,
          dryBrush: true, parallax: 0.34, fadeBottom: 0.2,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.72, 0.16, pal, 0.42, t * 0.009, 3)
        this.drawAncientRiver(ctx, w, h, pal, kenX * 0.5)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.81, amplitude: 0.11, alpha: 0.46, freq: 3.1, seed: 309,
          flattenCenter: 0.65, parallax: 0.55, fadeBottom: 0.16,
        }, pal, kenX, kenY)
        break
      }

      case 'frontier-pass': {
        this.drawCelestialDisc(ctx, w * 0.22 + kenX * 0.06, h * 0.28 + kenY * 0.06, Math.min(w, h) * 0.056, pal, 0.52, false)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.57, amplitude: 0.09, alpha: 0.15, freq: 1.9, seed: 411,
          useSecondaryInk: true, parallax: 0.16, fadeBottom: 0.2,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.62, 0.14, pal, 0.26, t * 0.016, 4)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.66, amplitude: 0.11, alpha: 0.34, freq: 2.3, seed: 428,
          dryBrush: true, parallax: 0.32, fadeBottom: 0.18,
        }, pal, kenX, kenY)
        // Distant frontier watchtower / beacon silhouette perched on ridge
        this.drawWatchtower(ctx, w * 0.66 + kenX * 0.35, h * 0.585 + kenY * 0.3, Math.min(w, h) * 0.048, pal)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.79, amplitude: 0.075, alpha: 0.52, freq: 2.7, seed: 449,
          dryBrush: true, parallax: 0.58, fadeBottom: 0.15,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.85, 0.14, pal, 0.24, -t * 0.01, 5)
        break
      }

      case 'bamboo-grove': {
        this.drawCelestialDisc(ctx, w * 0.52 + kenX * 0.05, h * 0.22 + kenY * 0.05, Math.min(w, h) * 0.078, pal, 0.36, true)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.56, amplitude: 0.16, alpha: 0.13, freq: 2.4, seed: 511,
          useSecondaryInk: true, parallax: 0.14, fadeBottom: 0.25,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.64, 0.2, pal, 0.45, t * 0.01, 6)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.7, amplitude: 0.12, alpha: 0.22, freq: 2.8, seed: 523,
          useSecondaryInk: true, parallax: 0.28, fadeBottom: 0.2,
        }, pal, kenX, kenY)
        // Graceful swaying ink bamboo framing left & right edges
        this.drawBambooEdge(ctx, w, h, pal, 'left', t, kenX * 0.45)
        this.drawBambooEdge(ctx, w, h, pal, 'right', t, kenX * 0.45)
        break
      }

      case 'changan-grand': {
        this.drawCelestialDisc(ctx, w * 0.5 + kenX * 0.06, h * 0.23 + kenY * 0.06, Math.min(w, h) * 0.095, pal, 0.42, true)
        this.drawCloudRibbons(ctx, w, h, pal, t, 0.32)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.55, amplitude: 0.15, alpha: 0.18, freq: 2.1, seed: 601,
          useSecondaryInk: true, flattenCenter: 0.55, parallax: 0.18, fadeBottom: 0.22,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.63, 0.16, pal, 0.34, t * 0.012, 7)
        // Distant imperial tiered pagoda rising softly through mist
        this.drawPagoda(ctx, w * 0.5 + kenX * 0.25, h * 0.665 + kenY * 0.22, Math.min(w, h) * 0.15, pal)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.72, amplitude: 0.13, alpha: 0.34, freq: 2.6, seed: 619,
          flattenCenter: 0.72, dryBrush: true, parallax: 0.38, fadeBottom: 0.18,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.78, 0.18, pal, 0.38, -t * 0.008, 8)
        break
      }

      case 'jiangnan-rain': {
        this.drawCelestialDisc(ctx, w * 0.32 + kenX * 0.04, h * 0.22 + kenY * 0.04, Math.min(w, h) * 0.062, pal, 0.26, true)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.54, amplitude: 0.12, alpha: 0.14, freq: 2.2, seed: 701,
          useSecondaryInk: true, parallax: 0.15, fadeBottom: 0.16,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.6, 0.15, pal, 0.44, t * 0.01, 9)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.63, amplitude: 0.09, alpha: 0.26, freq: 2.7, seed: 719,
          useSecondaryInk: true, parallax: 0.26, fadeBottom: 0.12,
        }, pal, kenX, kenY)
        // Calm reflective water plane
        this.drawWaterHorizon(ctx, w, h, 0.66, pal, t, kenX * 0.2)
        // Solitary tiny skiff (孤舟)
        const skiffDrift = this.reducedMotion ? 0 : Math.sin(t * 0.08) * 18
        this.drawSolitarySkiff(ctx, w * 0.36 + skiffDrift + kenX * 0.38, h * 0.745 + kenY * 0.2, Math.min(w, h) * 0.055, pal, t)
        // Gentle water ripples
        this.drawRipples(ctx, w, h, pal)
        break
      }

      case 'sparse-steppe': {
        this.drawCelestialDisc(ctx, w * 0.78 + kenX * 0.05, h * 0.26 + kenY * 0.05, Math.min(w, h) * 0.052, pal, 0.45, false)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.64, amplitude: 0.065, alpha: 0.14, freq: 1.8, seed: 809,
          useSecondaryInk: true, parallax: 0.16, fadeBottom: 0.16,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.69, 0.11, pal, 0.24, t * 0.015, 10)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.74, amplitude: 0.055, alpha: 0.34, freq: 2.1, seed: 823,
          dryBrush: true, parallax: 0.34, fadeBottom: 0.14,
        }, pal, kenX, kenY)
        this.drawMigratingGeese(ctx, w, h, pal, t, kenX * 0.2)
        this.drawSteppeLine(ctx, w, h, pal, kenX * 0.5)
        break
      }

      case 'palace-garden': {
        this.drawCelestialDisc(ctx, w * 0.28 + kenX * 0.05, h * 0.25 + kenY * 0.05, Math.min(w, h) * 0.06, pal, 0.36, true)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.6, amplitude: 0.1, alpha: 0.15, freq: 2.3, seed: 907,
          useSecondaryInk: true, parallax: 0.16, fadeBottom: 0.2,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.66, 0.16, pal, 0.38, t * 0.011, 11)
        this.drawPalaceEaves(ctx, w, h, pal, kenX * 0.32)
        this.drawGardenBranch(ctx, w, h, pal, t, kenX * 0.45)
        break
      }

      case 'courtyard-twilight': {
        this.drawCelestialDisc(ctx, w * 0.74 + kenX * 0.04, h * 0.21 + kenY * 0.04, Math.min(w, h) * 0.042, pal, 0.65, true)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.52, amplitude: 0.18, alpha: 0.22, freq: 2.2, seed: 1013,
          useSecondaryInk: true, parallax: 0.16, fadeBottom: 0.24,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.64, 0.16, pal, 0.28, t * 0.008, 12)
        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.69, amplitude: 0.13, alpha: 0.44, freq: 2.5, seed: 1021,
          dryBrush: true, parallax: 0.36, fadeBottom: 0.2,
        }, pal, kenX, kenY)
        // Distant quiet courtyard with a single subtle warm glowing window dot
        this.drawTwilightCourtyard(ctx, w * 0.64 + kenX * 0.42, h * 0.77 + kenY * 0.22, Math.min(w, h) * 0.08, pal, t)
        break
      }

      case 'modern-dawn': {
        // Soft dawn glow rising near horizon center-left
        const glowX = w * 0.5 + kenX * 0.08
        const glowY = h * 0.68 + kenY * 0.06
        const glow = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, Math.max(w, h) * 0.48)
        glow.addColorStop(0, rgbaStr(pal.accent, 0.14))
        glow.addColorStop(0.45, rgbaStr(pal.mistColor, 0.12))
        glow.addColorStop(1, rgbaStr(pal.bgMid, 0))
        ctx.fillStyle = glow
        ctx.fillRect(0, 0, w, h)

        this.drawRidgeLayer(ctx, w, h, {
          baseY: 0.62, amplitude: 0.06, alpha: 0.12, freq: 1.9, seed: 1103,
          useSecondaryInk: true, parallax: 0.14, fadeBottom: 0.12,
        }, pal, kenX, kenY)
        this.drawMistBand(ctx, w, h, 0.66, 0.1, pal, 0.36, t * 0.009, 13)
        // Minimal vertical architectural skyline silhouettes fading into mist
        this.drawModernSkyline(ctx, w, h, 0.69, pal, kenX * 0.26)
        this.drawWaterHorizon(ctx, w, h, 0.69, pal, t, kenX * 0.15)
        break
      }
    }
  }

  private drawCelestialDisc(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    pal: InterpolatedPalette,
    opacity: number,
    softHalo: boolean
  ): void {
    const color = pal.isDark > 0.5
      ? { r: 235, g: 229, b: 214, a: 1 }
      : lerpRGBA(pal.mistColor, pal.accent, 0.14)

    if (softHalo) {
      const halo = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 3.1)
      halo.addColorStop(0, rgbaStr(color, opacity * 0.42))
      halo.addColorStop(0.45, rgbaStr(color, opacity * 0.12))
      halo.addColorStop(1, rgbaStr(color, 0))
      ctx.fillStyle = halo
      ctx.beginPath()
      ctx.arc(cx, cy, r * 3.1, 0, Math.PI * 2)
      ctx.fill()
    }

    const disc = ctx.createRadialGradient(cx - r * 0.1, cy - r * 0.1, r * 0.1, cx, cy, r)
    disc.addColorStop(0, rgbaStr(color, opacity))
    disc.addColorStop(0.86, rgbaStr(color, opacity * 0.78))
    disc.addColorStop(1, rgbaStr(color, 0))
    ctx.fillStyle = disc
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fill()
  }

  private drawRidgeLayer(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cfg: RidgeLayerConfig,
    pal: InterpolatedPalette,
    kenX: number,
    kenY: number
  ): void {
    const ink = cfg.useSecondaryInk ? pal.inkSecondary : pal.inkPrimary
    const steps = Math.max(48, Math.round(w / 18))
    const offsetX = kenX * cfg.parallax
    const offsetY = kenY * cfg.parallax * 0.4
    const pts: Array<{ x: number; y: number }> = []

    let minY = h
    let maxY = 0
    for (let i = 0; i <= steps; i++) {
      const nx = i / steps
      const x = nx * w + offsetX
      const raw = fbm1D(nx * cfg.freq + (cfg.seed % 100) * 0.037, cfg.seed, 4)
      let heightFactor = Math.pow(raw, 1.25)

      if (cfg.flattenCenter) {
        const distFromCenter = Math.abs(nx - 0.5) * 2
        const valleyMask = 0.25 + 0.75 * Math.pow(clamp01(distFromCenter), 1.35)
        heightFactor *= lerpNum(1, valleyMask, cfg.flattenCenter)
      }

      const y = h * cfg.baseY - heightFactor * h * cfg.amplitude + offsetY
      pts.push({ x, y })
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }

    const fadeEndY = Math.min(h + 2, maxY + h * (cfg.fadeBottom ?? 0.2))

    ctx.beginPath()
    ctx.moveTo(pts[0].x - 40, fadeEndY)
    ctx.lineTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) * 0.5
      const my = (pts[i].y + pts[i + 1].y) * 0.5
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my)
    }
    const last = pts[pts.length - 1]
    ctx.lineTo(last.x + 40, last.y)
    ctx.lineTo(last.x + 40, fadeEndY)
    ctx.closePath()

    const grad = ctx.createLinearGradient(0, minY, 0, fadeEndY)
    grad.addColorStop(0, rgbaStr(ink, cfg.alpha))
    grad.addColorStop(0.58, rgbaStr(ink, cfg.alpha * 0.42))
    grad.addColorStop(1, rgbaStr(pal.mistColor, 0))
    ctx.fillStyle = grad
    ctx.fill()

    // Subtle Song Dynasty dry-brush ridge stroke
    if (cfg.dryBrush) {
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5
        const my = (pts[i].y + pts[i + 1].y) * 0.5
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my)
      }
      ctx.strokeStyle = rgbaStr(ink, cfg.alpha * 0.48)
      ctx.lineWidth = 1.15
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.restore()
    }
  }

  private drawMistBand(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    centerYRatio: number,
    thicknessRatio: number,
    pal: InterpolatedPalette,
    opacity: number,
    drift: number,
    seed: number
  ): void {
    const cy = h * centerYRatio + Math.sin(drift * 6.283 + seed) * h * 0.008
    const half = h * thicknessRatio * 0.5
    const grad = ctx.createLinearGradient(0, cy - half, 0, cy + half)
    grad.addColorStop(0, rgbaStr(pal.mistColor, 0))
    grad.addColorStop(0.5, rgbaStr(pal.mistColor, opacity))
    grad.addColorStop(1, rgbaStr(pal.mistColor, 0))
    ctx.fillStyle = grad
    ctx.fillRect(0, cy - half, w, half * 2)
  }

  private drawAtmosphereMist(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const isLight = pal.isDark < 0.5
    const mistStrength = isLight ? 0.24 : 0.2
    this.drawMistBand(ctx, w, h, 0.62, 0.2, pal, mistStrength * 0.72, t * 0.025, 21)
    this.drawMistBand(ctx, w, h, 0.76, 0.22, pal, mistStrength * 0.9, -t * 0.019, 34)

    // Subtle ink-wash cloud veils drifting horizontally at calm pace
    const count = 4
    for (let i = 0; i < count; i++) {
      const speed = 18 + (i % 3) * 8
      const span = w + 520
      const baseY = h * (0.34 + (i % 3) * 0.2)
      const cx = (((i * 340 + (this.reducedMotion ? 0 : t * speed)) % span) + span) % span - 260
      const rx = w * (0.18 + (i % 2) * 0.08)
      const ry = h * (0.04 + (i % 2) * 0.014)

      const useInkVeil = isLight && i % 2 === 0
      const veilColor = useInkVeil ? pal.inkSecondary : pal.mistColor
      const veilAlpha = useInkVeil ? 0.08 : isLight ? 0.18 : 0.13

      const g = ctx.createRadialGradient(cx, baseY, ry * 0.2, cx, baseY, rx)
      g.addColorStop(0, rgbaStr(veilColor, veilAlpha))
      g.addColorStop(0.58, rgbaStr(veilColor, veilAlpha * 0.35))
      g.addColorStop(1, rgbaStr(veilColor, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(cx, baseY, rx, ry, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.restore()
  }

  private drawCinemagraphDetails(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    const isDark = pal.isDark > 0.5

    switch (this.currentMotif) {
      case 'bronze-mist': {
        // Swaying ink reeds (蒹葭) anchored at far bottom-left & bottom-right corners
        this.drawSwayingReeds(ctx, w, h, pal, t, 'left')
        this.drawSwayingReeds(ctx, w, h, pal, t, 'right')
        // Subtle shimmering water glints locked to the painted lower river band
        this.drawWaterShimmers(ctx, w, h, pal, t, 0.66, 0.92, 14)
        // Tiny distant ink birds gliding across upper mist
        this.drawAtmosphereBirds(ctx, w, h, pal, t, 0.21, 22)
        break
      }

      case 'frontier-pass': {
        // Curling rising beacon smoke (烽燧袅袅青烟) locked to distant ridge on painting
        const beacon = this.mapImg(0.74, 0.56)
        this.drawBeaconSmoke(ctx, beacon.x, beacon.y, pal, t)
        // Low frontier wind dust wisps drifting across lower plateau
        this.drawWindDustWisps(ctx, w, h, pal, t)
        break
      }

      case 'bamboo-grove': {
        // Graceful swaying ink bamboo fronds framing far left & right edges only
        this.drawBambooEdge(ctx, w, h, pal, 'left', t, 0)
        this.drawBambooEdge(ctx, w, h, pal, 'right', t, 0)
        break
      }

      case 'changan-grand': {
        if (!isDark) {
          // High Tang: soft breathing diagonal warm sunbeam shafts
          this.drawSunbeamShafts(ctx, w, h, pal, t)
        } else {
          // An Lushan Rebellion: slow rolling dark smoke along the lower city horizon
          this.drawHorizonSmoke(ctx, w, h, pal, t)
        }
        break
      }

      case 'jiangnan-rain': {
        // Continuous expanding concentric raindrop ripples locked to painted water band
        this.drawRipples(ctx, w, h, pal, true)
        this.drawWaterShimmers(ctx, w, h, pal, t, 0.68, 0.94, 10)
        break
      }

      case 'sparse-steppe': {
        // V-formation of ink wild geese gliding steadily across upper sky
        this.drawAtmosphereBirds(ctx, w, h, pal, t, 0.24, 26)
        break
      }

      case 'palace-garden': {
        // Gently swaying willow/pine twigs at far lower-left edge + water light shimmer
        this.drawSwayingWillowCorner(ctx, w, h, pal, t)
        this.drawWaterShimmers(ctx, w, h, pal, t, 0.66, 0.92, 12)
        break
      }

      case 'courtyard-twilight': {
        if (this.season === 'winter') {
          // Qing winter night: warm amber lantern glow locked to painted lower-right window
          const lantern = this.mapImg(0.66, 0.76)
          const unit = this.imageBounds
            ? Math.min(this.imageBounds.drawW, this.imageBounds.drawH)
            : Math.min(w, h)
          this.drawAmberLanternGlow(ctx, lantern.x, lantern.y, unit * 0.14, t)
        } else {
          // Late Qing dusk: soft breathing muted sunset horizon glow
          this.drawHorizonSunsetGlow(ctx, w, h, pal, t)
        }
        break
      }

      case 'modern-dawn': {
        // Warm dawn shimmer glints locked to painted lower river + occasional distant gliding gull
        this.drawWaterShimmers(ctx, w, h, pal, t, 0.66, 0.92, 16, true)
        this.drawSingleGull(ctx, w, h, pal, t)
        break
      }
    }
  }

  private drawSwayingReeds(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number,
    side: 'left' | 'right'
  ): void {
    const isLeft = side === 'left'
    const stems = isLeft
      ? [
          { x: 0.025, len: 0.26, lean: 24, phase: 0.2, lw: 2.0 },
          { x: 0.048, len: 0.34, lean: 36, phase: 1.1, lw: 2.2 },
          { x: 0.072, len: 0.22, lean: 28, phase: 2.0, lw: 1.6 },
          { x: 0.095, len: 0.19, lean: 18, phase: 2.8, lw: 1.4 },
        ]
      : [
          { x: 0.975, len: 0.28, lean: -26, phase: 0.6, lw: 2.0 },
          { x: 0.952, len: 0.36, lean: -38, phase: 1.5, lw: 2.2 },
          { x: 0.928, len: 0.24, lean: -24, phase: 2.4, lw: 1.6 },
        ]

    ctx.save()
    ctx.strokeStyle = rgbaStr(pal.inkPrimary, 0.32)
    ctx.fillStyle = rgbaStr(pal.inkSecondary, 0.28)
    ctx.lineCap = 'round'

    for (const s of stems) {
      const sway = this.reducedMotion ? 0 : Math.sin(t * 0.95 + s.phase) * 14
      const bx = w * s.x
      const by = h + 6
      const tx = bx + s.lean + sway
      const ty = h - h * s.len
      const cx = bx + (s.lean + sway) * 0.35
      const cy = h - h * s.len * 0.52

      ctx.lineWidth = s.lw
      ctx.beginPath()
      ctx.moveTo(bx, by)
      ctx.quadraticCurveTo(cx, cy, tx, ty)
      ctx.stroke()

      // Soft reed plume (芦花)
      const angle = Math.atan2(ty - cy, tx - cx)
      ctx.save()
      ctx.translate(tx, ty)
      ctx.rotate(angle)
      ctx.beginPath()
      ctx.ellipse(8, 0, 12, 3.2, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
  }

  private drawWaterShimmers(
    ctx: CanvasRenderingContext2D,
    _w: number,
    _h: number,
    pal: InterpolatedPalette,
    t: number,
    yStartRatio: number,
    yEndRatio: number,
    count: number,
    warm = false
  ): void {
    ctx.save()
    const baseColor = warm
      ? { r: 248, g: 222, b: 178, a: 1 }
      : pal.isDark > 0.5
        ? pal.mistColor
        : { r: 252, g: 248, b: 238, a: 1 }
    ctx.lineCap = 'round'

    for (let i = 0; i < count; i++) {
      const seed = i * 97.3
      const pulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * (0.9 + (i % 4) * 0.25) + seed), 2)
      const ny = yStartRatio + ((i + 0.5) / count) * (yEndRatio - yStartRatio)
      const nx = 0.1 + (Math.sin(seed) * 0.5 + 0.5) * 0.8
      const pos = this.mapImg(nx, ny)
      const x = pos.x + (this.reducedMotion ? 0 : Math.sin(t * 0.4 + i) * 18)
      const len = 28 + (i % 5) * 20
      ctx.strokeStyle = rgbaStr(baseColor, (warm ? 0.34 : 0.28) * pulse)
      ctx.lineWidth = warm ? 1.5 : 1.15
      ctx.beginPath()
      ctx.moveTo(x - len * 0.5, pos.y)
      ctx.lineTo(x + len * 0.5, pos.y)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawBeaconSmoke(
    ctx: CanvasRenderingContext2D,
    originX: number,
    originY: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const puffs = 11
    for (let i = 0; i < puffs; i++) {
      const life = ((t * 0.14 + i / puffs) % 1)
      const x = originX + life * 92 + Math.sin(life * 5.2 + t * 0.8) * (10 + life * 18)
      const y = originY - life * 145
      const r = 7 + life * 34
      const env = Math.sin(life * Math.PI)
      const alpha = env * 0.24
      const smokeColor = lerpRGBA(pal.inkPrimary, pal.inkSecondary, life * 0.65)
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r)
      g.addColorStop(0, rgbaStr(smokeColor, alpha))
      g.addColorStop(0.6, rgbaStr(smokeColor, alpha * 0.45))
      g.addColorStop(1, rgbaStr(smokeColor, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawWindDustWisps(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const dust = lerpRGBA(pal.mistColor, { r: 196, g: 168, b: 126, a: 1 }, 0.35)
    for (let i = 0; i < 4; i++) {
      const span = w + 360
      const cx = (((i * 310 + t * (48 + i * 10)) % span) + span) % span - 180
      const cy = this.mapImg(0.5, 0.68 + (i % 3) * 0.08).y
      const rx = 140 + (i % 2) * 80
      const ry = 18
      const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx)
      g.addColorStop(0, rgbaStr(dust, 0.14))
      g.addColorStop(1, rgbaStr(dust, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawSunbeamShafts(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    _pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const shafts = [
      { x: 0.22, width: 130, angle: 0.28, phase: 0 },
      { x: 0.48, width: 160, angle: 0.25, phase: 1.8 },
      { x: 0.71, width: 110, angle: 0.22, phase: 3.1 },
    ]
    for (const s of shafts) {
      const breath = this.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(t * 0.45 + s.phase)
      ctx.save()
      ctx.translate(w * s.x, -40)
      ctx.rotate(s.angle)
      const g = ctx.createLinearGradient(0, 0, 0, h * 1.15)
      g.addColorStop(0, `rgba(255, 236, 192, ${(0.11 * breath).toFixed(3)})`)
      g.addColorStop(0.55, `rgba(255, 228, 178, ${(0.05 * breath).toFixed(3)})`)
      g.addColorStop(1, 'rgba(255, 228, 178, 0)')
      ctx.fillStyle = g
      ctx.fillRect(-s.width * 0.5, 0, s.width, h * 1.15)
      ctx.restore()
    }
    ctx.restore()
  }

  private drawHorizonSmoke(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    for (let i = 0; i < 6; i++) {
      const span = w + 420
      const cx = (((i * 250 + t * (20 + (i % 3) * 8)) % span) + span) % span - 210
      const cy = this.mapImg(0.5, 0.62 + (i % 3) * 0.08).y
      const r = 120 + (i % 2) * 70
      const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r)
      g.addColorStop(0, rgbaStr(pal.inkPrimary, 0.24))
      g.addColorStop(0.6, rgbaStr(pal.inkPrimary, 0.1))
      g.addColorStop(1, rgbaStr(pal.inkPrimary, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(cx, cy, r * 1.6, r * 0.55, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawSwayingWillowCorner(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const baseY = h * 0.42
    ctx.strokeStyle = rgbaStr(pal.inkPrimary, 0.26)
    ctx.lineCap = 'round'
    for (let i = 0; i < 5; i++) {
      const bx = w * (0.015 + i * 0.024)
      const by = baseY + i * 16
      const drop = 110 + (i % 3) * 44
      const sway = this.reducedMotion ? 0 : Math.sin(t * 0.8 + i * 0.7) * 16
      ctx.lineWidth = 1.25
      ctx.beginPath()
      ctx.moveTo(bx - 18, by - 22)
      ctx.quadraticCurveTo(bx + sway * 0.4, by + drop * 0.5, bx + sway, by + drop)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawAmberLanternGlow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    t: number
  ): void {
    ctx.save()
    const flicker = this.reducedMotion
      ? 1
      : 0.78 + 0.14 * Math.sin(t * 2.1) + 0.08 * Math.sin(t * 4.7)
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, radius * (0.95 + flicker * 0.15))
    g.addColorStop(0, `rgba(255, 214, 138, ${(0.52 * flicker).toFixed(3)})`)
    g.addColorStop(0.28, `rgba(235, 162, 74, ${(0.24 * flicker).toFixed(3)})`)
    g.addColorStop(0.62, `rgba(196, 114, 48, ${(0.08 * flicker).toFixed(3)})`)
    g.addColorStop(1, 'rgba(196, 114, 48, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(cx, cy, radius * 1.15, 0, Math.PI * 2)
    ctx.fill()

    // Crisp warm lantern core dot
    ctx.fillStyle = `rgba(255, 234, 184, ${(0.88 * flicker).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  private drawHorizonSunsetGlow(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const breath = this.reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(t * 0.42)
    const center = this.mapImg(0.5, 0.66)
    const rx = (this.imageBounds?.drawW ?? w) * 0.46
    const ry = (this.imageBounds?.drawH ?? h) * 0.18
    const g = ctx.createRadialGradient(center.x, center.y, 10, center.x, center.y, rx)
    g.addColorStop(0, `rgba(218, 136, 92, ${(0.2 * breath).toFixed(3)})`)
    g.addColorStop(0.5, rgbaStr(pal.accent, 0.08 * breath))
    g.addColorStop(1, 'rgba(218, 136, 92, 0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(center.x, center.y, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  private drawSingleGull(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    const span = w + 200
    const x = (((w * 0.25 + (this.reducedMotion ? 0 : t * 24)) % span) + span) % span - 100
    const y = this.mapImg(0.5, 0.26).y + (this.reducedMotion ? 0 : Math.sin(t * 0.5) * 10)
    const flap = this.reducedMotion ? 0 : Math.sin(t * 2.4) * 4.5
    ctx.save()
    ctx.strokeStyle = rgbaStr(pal.inkPrimary, 0.38)
    ctx.lineWidth = 1.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x - 13, y - flap)
    ctx.quadraticCurveTo(x - 6, y - 5, x, y)
    ctx.quadraticCurveTo(x + 6, y - 5, x + 13, y - flap)
    ctx.stroke()
    ctx.restore()
  }

  private drawAtmosphereBirds(
    ctx: CanvasRenderingContext2D,
    w: number,
    _h: number,
    pal: InterpolatedPalette,
    t: number,
    yRatio = 0.22,
    speed = 28
  ): void {
    const span = w + 260
    const leadX = (((w * 0.18 + (this.reducedMotion ? 0 : t * speed)) % span) + span) % span - 130
    const leadY = this.mapImg(0.5, yRatio).y + (this.reducedMotion ? 0 : Math.sin(t * 0.35) * 10)
    const birds = [
      { dx: 0, dy: 0, s: 1.0 },
      { dx: -26, dy: 12, s: 0.85 },
      { dx: -52, dy: -8, s: 0.78 },
      { dx: -76, dy: 18, s: 0.68 },
      { dx: -102, dy: 4, s: 0.62 },
    ]
    const birdColor = pal.isDark > 0.5 ? pal.mistColor : pal.inkPrimary
    ctx.save()
    ctx.strokeStyle = rgbaStr(birdColor, 0.44)
    ctx.lineWidth = 1.4
    ctx.lineCap = 'round'
    birds.forEach((b, i) => {
      const flap = this.reducedMotion ? 0 : Math.sin(t * 2.8 + i * 0.9) * 3.2
      const bx = leadX + b.dx
      const by = leadY + b.dy
      const half = 9 * b.s
      ctx.beginPath()
      ctx.moveTo(bx - half, by - flap)
      ctx.quadraticCurveTo(bx - half * 0.45, by - 4 * b.s, bx, by)
      ctx.quadraticCurveTo(bx + half * 0.45, by - 4 * b.s, bx + half, by - flap)
      ctx.stroke()
    })
    ctx.restore()
  }

  private drawCloudRibbons(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number,
    opacity: number
  ): void {
    ctx.save()
    const cloudColor = lerpRGBA(pal.mistColor, pal.accent, pal.isDark > 0.5 ? 0.1 : 0.08)
    for (let i = 0; i < 4; i++) {
      const baseY = h * (0.3 + i * 0.075)
      const cx = ((w * (0.2 + i * 0.24) + (this.reducedMotion ? 0 : t * (6 + i * 2))) % (w + 400)) - 200
      const rx = w * (0.22 + (i % 2) * 0.08)
      const ry = h * 0.022
      const g = ctx.createRadialGradient(cx, baseY, ry * 0.2, cx, baseY, rx)
      g.addColorStop(0, rgbaStr(cloudColor, opacity * 0.48))
      g.addColorStop(0.6, rgbaStr(cloudColor, opacity * 0.16))
      g.addColorStop(1, rgbaStr(cloudColor, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(cx, baseY, rx, ry, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawAncientRiver(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    offsetX: number
  ): void {
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(w * 0.44 + offsetX, h * 0.67)
    ctx.bezierCurveTo(w * 0.34 + offsetX, h * 0.74, w * 0.58 + offsetX, h * 0.81, w * 0.46 + offsetX, h * 0.98)
    ctx.lineTo(w * 0.56 + offsetX, h * 0.98)
    ctx.bezierCurveTo(w * 0.66 + offsetX, h * 0.8, w * 0.41 + offsetX, h * 0.73, w * 0.49 + offsetX, h * 0.67)
    ctx.closePath()
    const g = ctx.createLinearGradient(0, h * 0.67, 0, h * 0.98)
    g.addColorStop(0, rgbaStr(pal.mistColor, 0.36))
    g.addColorStop(0.65, rgbaStr(pal.mistColor, 0.18))
    g.addColorStop(1, rgbaStr(pal.mistColor, 0))
    ctx.fillStyle = g
    ctx.fill()
    ctx.restore()
  }

  private drawWatchtower(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    size: number,
    pal: InterpolatedPalette
  ): void {
    ctx.save()
    const ink = pal.inkPrimary
    ctx.fillStyle = rgbaStr(ink, 0.44)
    // Tapered beacon tower body
    ctx.beginPath()
    ctx.moveTo(cx - size * 0.28, baseY)
    ctx.lineTo(cx - size * 0.18, baseY - size * 0.78)
    ctx.lineTo(cx + size * 0.18, baseY - size * 0.78)
    ctx.lineTo(cx + size * 0.28, baseY)
    ctx.closePath()
    ctx.fill()
    // Battlement crown
    ctx.fillRect(cx - size * 0.24, baseY - size * 0.9, size * 0.48, size * 0.12)
    // Soft low wall extending gently along ridge
    ctx.strokeStyle = rgbaStr(ink, 0.28)
    ctx.lineWidth = Math.max(1.2, size * 0.06)
    ctx.beginPath()
    ctx.moveTo(cx - size * 1.4, baseY + size * 0.18)
    ctx.quadraticCurveTo(cx - size * 0.7, baseY + size * 0.04, cx - size * 0.24, baseY - size * 0.06)
    ctx.stroke()
    ctx.restore()
  }

  private drawBambooEdge(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    side: 'left' | 'right',
    t: number,
    offsetX: number
  ): void {
    ctx.save()
    const isLeft = side === 'left'
    const stalks = isLeft
      ? [
          { x: w * 0.045, lean: 24, height: h * 0.92, width: 3.6, alpha: 0.34, seed: 11 },
          { x: w * 0.088, lean: 38, height: h * 0.74, width: 2.2, alpha: 0.2, seed: 23 },
        ]
      : [
          { x: w * 0.955, lean: -28, height: h * 0.88, width: 3.4, alpha: 0.32, seed: 37 },
          { x: w * 0.912, lean: -18, height: h * 0.68, width: 2.0, alpha: 0.18, seed: 53 },
        ]

    for (const s of stalks) {
      const sway = this.reducedMotion ? 0 : Math.sin(t * 0.48 + s.seed) * 9
      const baseX = s.x + offsetX
      const baseY = h + 10
      const topX = baseX + s.lean + sway
      const topY = h - s.height
      const ctrlX = baseX + (s.lean + sway) * 0.38
      const ctrlY = h - s.height * 0.55

      // Segmented bamboo culm
      const segs = 7
      ctx.strokeStyle = rgbaStr(pal.inkPrimary, s.alpha)
      ctx.lineWidth = s.width
      ctx.lineCap = 'round'

      let px = baseX
      let py = baseY
      for (let i = 1; i <= segs; i++) {
        const u = i / segs
        const inv = 1 - u
        const nx = inv * inv * baseX + 2 * inv * u * ctrlX + u * u * topX
        const ny = inv * inv * baseY + 2 * inv * u * ctrlY + u * u * topY

        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(nx, ny)
        ctx.lineWidth = Math.max(0.9, s.width * (1 - u * 0.55))
        ctx.stroke()

        // Node tick
        if (i < segs) {
          ctx.beginPath()
          ctx.moveTo(nx - s.width * 0.9, ny)
          ctx.lineTo(nx + s.width * 0.9, ny)
          ctx.lineWidth = 1.2
          ctx.stroke()

          // Sparse ink bamboo leaves from upper nodes
          if (i >= 3) {
            const dir = isLeft ? 1 : -1
            this.drawBambooLeafCluster(ctx, nx, ny, dir, pal, s.alpha * 0.85, s.seed + i * 19, t)
          }
        }

        px = nx
        py = ny
      }
    }
    ctx.restore()
  }

  private drawBambooLeafCluster(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    dir: number,
    pal: InterpolatedPalette,
    alpha: number,
    seed: number,
    t: number
  ): void {
    const rand = mulberry32(seed)
    const leafCount = 3 + Math.floor(rand() * 3)
    const flutter = this.reducedMotion ? 0 : Math.sin(t * 1.1 + seed) * 0.06
    ctx.fillStyle = rgbaStr(pal.inkPrimary, alpha)
    for (let i = 0; i < leafCount; i++) {
      const angle = dir * (0.25 + rand() * 0.85) + flutter + (rand() - 0.5) * 0.35
      const len = 18 + rand() * 26
      const wid = 2.6 + rand() * 1.8
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(dir > 0 ? angle : Math.PI - angle)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.quadraticCurveTo(len * 0.4, -wid, len, 0)
      ctx.quadraticCurveTo(len * 0.4, wid, 0, 0)
      ctx.fill()
      ctx.restore()
    }
  }

  private drawPagoda(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    totalH: number,
    pal: InterpolatedPalette
  ): void {
    ctx.save()
    const tiers = 5
    const ink = pal.inkPrimary
    const bodyGrad = ctx.createLinearGradient(0, baseY - totalH, 0, baseY)
    bodyGrad.addColorStop(0, rgbaStr(ink, 0.38))
    bodyGrad.addColorStop(0.75, rgbaStr(ink, 0.2))
    bodyGrad.addColorStop(1, rgbaStr(pal.mistColor, 0))
    ctx.fillStyle = bodyGrad

    let curY = baseY
    for (let i = 0; i < tiers; i++) {
      const ratio = i / tiers
      const tierH = (totalH * 0.84) / tiers * (1 - ratio * 0.2)
      const bodyW = totalH * 0.24 * (1 - ratio * 0.42)
      const eaveW = bodyW * 1.72

      // Tier wall
      ctx.fillRect(cx - bodyW * 0.5, curY - tierH, bodyW, tierH)
      // Upturned eaves
      ctx.beginPath()
      ctx.moveTo(cx - eaveW * 0.5, curY - tierH + 2)
      ctx.quadraticCurveTo(cx - eaveW * 0.35, curY - tierH - tierH * 0.12, cx - bodyW * 0.52, curY - tierH - tierH * 0.22)
      ctx.lineTo(cx + bodyW * 0.52, curY - tierH - tierH * 0.22)
      ctx.quadraticCurveTo(cx + eaveW * 0.35, curY - tierH - tierH * 0.12, cx + eaveW * 0.5, curY - tierH + 2)
      ctx.closePath()
      ctx.fill()

      curY -= tierH * 1.02
    }

    // Slender spire
    ctx.strokeStyle = rgbaStr(ink, 0.36)
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(cx, curY)
    ctx.lineTo(cx, curY - totalH * 0.18)
    ctx.stroke()
    ctx.restore()
  }

  private drawWaterHorizon(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    horizonRatio: number,
    pal: InterpolatedPalette,
    t: number,
    offsetX: number
  ): void {
    const hy = h * horizonRatio
    const g = ctx.createLinearGradient(0, hy, 0, h)
    g.addColorStop(0, rgbaStr(pal.mistColor, 0.28))
    g.addColorStop(0.35, rgbaStr(pal.inkSecondary, 0.08))
    g.addColorStop(1, rgbaStr(pal.bgBottom, 0.24))
    ctx.fillStyle = g
    ctx.fillRect(0, hy, w, h - hy)

    // Delicate ink-reflection horizontal shimmer lines
    ctx.save()
    ctx.strokeStyle = rgbaStr(pal.mistColor, 0.26)
    ctx.lineWidth = 0.8
    for (let i = 0; i < 12; i++) {
      const ly = hy + (i + 1) * ((h - hy) / 14)
      const lx = ((i * 173 + offsetX + (this.reducedMotion ? 0 : Math.sin(t * 0.25 + i) * 14)) % w)
      const len = 36 + (i % 4) * 28
      ctx.beginPath()
      ctx.moveTo(lx, ly)
      ctx.lineTo(lx + len, ly)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawSolitarySkiff(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    size: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const bob = this.reducedMotion ? 0 : Math.sin(t * 0.9) * 1.6
    const y = cy + bob
    const ink = pal.inkPrimary

    // Subtle reflection beneath hull
    ctx.fillStyle = rgbaStr(ink, 0.12)
    ctx.beginPath()
    ctx.ellipse(cx, y + size * 0.18, size * 0.62, size * 0.08, 0, 0, Math.PI * 2)
    ctx.fill()

    // Slender wooden hull
    ctx.fillStyle = rgbaStr(ink, 0.56)
    ctx.beginPath()
    ctx.moveTo(cx - size * 0.72, y - size * 0.08)
    ctx.quadraticCurveTo(cx, y + size * 0.16, cx + size * 0.76, y - size * 0.06)
    ctx.quadraticCurveTo(cx, y + size * 0.03, cx - size * 0.72, y - size * 0.08)
    ctx.closePath()
    ctx.fill()

    // Curved woven canopy (乌篷)
    ctx.fillStyle = rgbaStr(ink, 0.44)
    ctx.beginPath()
    ctx.moveTo(cx - size * 0.22, y - size * 0.02)
    ctx.quadraticCurveTo(cx, y - size * 0.34, cx + size * 0.24, y - size * 0.02)
    ctx.closePath()
    ctx.fill()

    // Tiny silhouetted rower / boatman
    ctx.beginPath()
    ctx.arc(cx - size * 0.34, y - size * 0.24, size * 0.06, 0, Math.PI * 2)
    ctx.fill()
    // Bamboo hat (斗笠)
    ctx.beginPath()
    ctx.moveTo(cx - size * 0.46, y - size * 0.25)
    ctx.lineTo(cx - size * 0.34, y - size * 0.33)
    ctx.lineTo(cx - size * 0.22, y - size * 0.25)
    ctx.closePath()
    ctx.fill()
    // Resting oar/pole
    ctx.strokeStyle = rgbaStr(ink, 0.38)
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cx - size * 0.36, y - size * 0.12)
    ctx.lineTo(cx - size * 0.85, y + size * 0.16)
    ctx.stroke()

    ctx.restore()
  }

  private drawRipples(
    ctx: CanvasRenderingContext2D,
    _w: number,
    _h: number,
    pal: InterpolatedPalette,
    boosted = false
  ): void {
    if (this.ripples.length === 0) return
    ctx.save()
    const color = pal.isDark > 0.5 ? pal.mistColor : pal.inkSecondary
    for (const r of this.ripples) {
      const p = r.age / r.duration
      const rad = 4 + easeOutQuart(p) * r.maxRadius
      const alpha = (1 - p) * (boosted ? 0.36 : 0.16)
      const pt = this.atmosphereOnly ? this.mapImg(r.x, r.y) : { x: r.x * this.width, y: r.y * this.height }
      ctx.strokeStyle = rgbaStr(color, alpha)
      ctx.lineWidth = boosted ? 1.15 : 0.8
      ctx.beginPath()
      ctx.ellipse(pt.x, pt.y, rad, rad * 0.24, 0, 0, Math.PI * 2)
      ctx.stroke()
      if (boosted && p > 0.18) {
        const inner = rad * 0.58
        ctx.strokeStyle = rgbaStr(color, alpha * 0.58)
        ctx.lineWidth = 0.85
        ctx.beginPath()
        ctx.ellipse(pt.x, pt.y, inner, inner * 0.24, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  private drawMigratingGeese(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number,
    offsetX: number
  ): void {
    ctx.save()
    const drift = this.reducedMotion ? 0 : (t * 9) % (w * 0.6)
    const baseX = w * 0.32 + drift * 0.25 + offsetX
    const baseY = h * 0.31
    const flock = [
      { dx: 0, dy: 0, s: 1.0 },
      { dx: -22, dy: 12, s: 0.86 },
      { dx: -42, dy: 24, s: 0.78 },
      { dx: -24, dy: -10, s: 0.82 },
      { dx: -48, dy: -18, s: 0.72 },
      { dx: -68, dy: 34, s: 0.68 },
    ]
    ctx.strokeStyle = rgbaStr(pal.inkPrimary, 0.38)
    ctx.lineWidth = 1.2
    ctx.lineCap = 'round'

    flock.forEach((b, i) => {
      const flap = this.reducedMotion ? 0 : Math.sin(t * 2.2 + i * 0.8) * 2.2
      const bx = baseX + b.dx
      const by = baseY + b.dy
      const span = 8 * b.s
      ctx.beginPath()
      ctx.moveTo(bx - span, by - flap)
      ctx.quadraticCurveTo(bx - span * 0.4, by - 3.5 * b.s, bx, by)
      ctx.quadraticCurveTo(bx + span * 0.4, by - 3.5 * b.s, bx + span, by - flap)
      ctx.stroke()
    })
    ctx.restore()
  }

  private drawSteppeLine(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    offsetX: number
  ): void {
    ctx.save()
    ctx.strokeStyle = rgbaStr(pal.inkSecondary, 0.22)
    ctx.lineWidth = 1
    ctx.beginPath()
    const y = h * 0.82
    ctx.moveTo(0, y)
    for (let x = 0; x <= w; x += 40) {
      const n = fbm1D(x * 0.008 + offsetX * 0.002, 881, 3)
      ctx.lineTo(x, y + (n - 0.5) * 14)
    }
    ctx.stroke()
    ctx.restore()
  }

  private drawPalaceEaves(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    offsetX: number
  ): void {
    ctx.save()
    const ink = pal.inkPrimary
    const eaves = [
      { cx: w * 0.26 + offsetX, y: h * 0.72, span: w * 0.22, height: h * 0.08, alpha: 0.24 },
      { cx: w * 0.74 + offsetX * 1.15, y: h * 0.75, span: w * 0.26, height: h * 0.095, alpha: 0.34 },
    ]
    for (const e of eaves) {
      ctx.fillStyle = rgbaStr(ink, e.alpha)
      // Upturned layered roof
      ctx.beginPath()
      ctx.moveTo(e.cx - e.span * 0.5, e.y)
      ctx.quadraticCurveTo(e.cx - e.span * 0.25, e.y - e.height * 0.25, e.cx - e.span * 0.16, e.y - e.height * 0.65)
      ctx.lineTo(e.cx + e.span * 0.16, e.y - e.height * 0.65)
      ctx.quadraticCurveTo(e.cx + e.span * 0.25, e.y - e.height * 0.25, e.cx + e.span * 0.5, e.y)
      ctx.lineTo(e.cx + e.span * 0.36, e.y + e.height * 0.08)
      ctx.lineTo(e.cx - e.span * 0.36, e.y + e.height * 0.08)
      ctx.closePath()
      ctx.fill()

      // Soft body fading into mist
      const bg = ctx.createLinearGradient(0, e.y, 0, e.y + h * 0.18)
      bg.addColorStop(0, rgbaStr(ink, e.alpha * 0.7))
      bg.addColorStop(1, rgbaStr(pal.mistColor, 0))
      ctx.fillStyle = bg
      ctx.fillRect(e.cx - e.span * 0.32, e.y + e.height * 0.06, e.span * 0.64, h * 0.18)
    }
    ctx.restore()
  }

  private drawGardenBranch(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    pal: InterpolatedPalette,
    t: number,
    offsetX: number
  ): void {
    ctx.save()
    const sway = this.reducedMotion ? 0 : Math.sin(t * 0.38) * 6
    const startX = -10 + offsetX * 0.4
    const startY = h * 0.18
    const endX = w * 0.24 + sway + offsetX * 0.5
    const endY = h * 0.34 + sway * 0.4

    ctx.strokeStyle = rgbaStr(pal.inkPrimary, 0.34)
    ctx.lineWidth = 4.2
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(startX, startY)
    ctx.bezierCurveTo(w * 0.08, h * 0.12, w * 0.15, h * 0.29, endX, endY)
    ctx.stroke()

    // Subtle drooping willow/pine wisps
    const rand = mulberry32(991)
    for (let i = 0; i < 6; i++) {
      const u = 0.28 + i * 0.13
      const bx = lerpNum(startX, endX, u)
      const by = lerpNum(startY, endY, u) + (rand() - 0.5) * 14
      const drop = 48 + rand() * 72
      const tipSway = this.reducedMotion ? 0 : Math.sin(t * 0.7 + i) * 7
      ctx.strokeStyle = rgbaStr(pal.inkPrimary, 0.16 + rand() * 0.08)
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(bx, by)
      ctx.quadraticCurveTo(bx + tipSway * 0.5, by + drop * 0.5, bx + tipSway, by + drop)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawTwilightCourtyard(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    size: number,
    pal: InterpolatedPalette,
    t: number
  ): void {
    ctx.save()
    const ink = pal.inkPrimary
    ctx.fillStyle = rgbaStr(ink, 0.62)
    // Quiet low pavilion roof
    ctx.beginPath()
    ctx.moveTo(cx - size * 0.85, baseY - size * 0.24)
    ctx.lineTo(cx, baseY - size * 0.58)
    ctx.lineTo(cx + size * 0.85, baseY - size * 0.24)
    ctx.closePath()
    ctx.fill()
    ctx.fillRect(cx - size * 0.64, baseY - size * 0.24, size * 1.28, size * 0.42)

    // Subtle warm glowing window dot
    const flicker = this.reducedMotion ? 1 : 0.88 + Math.sin(t * 1.4) * 0.12
    const wx = cx + size * 0.12
    const wy = baseY - size * 0.05
    const wg = ctx.createRadialGradient(wx, wy, 1, wx, wy, size * 0.42)
    wg.addColorStop(0, `rgba(242, 198, 126, ${(0.45 * flicker).toFixed(3)})`)
    wg.addColorStop(0.4, `rgba(218, 152, 82, ${(0.14 * flicker).toFixed(3)})`)
    wg.addColorStop(1, 'rgba(218, 152, 82, 0)')
    ctx.fillStyle = wg
    ctx.beginPath()
    ctx.arc(wx, wy, size * 0.42, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = `rgba(255, 224, 162, ${(0.88 * flicker).toFixed(3)})`
    ctx.fillRect(wx - 2.5, wy - 3.5, 5, 7)
    ctx.restore()
  }

  private drawModernSkyline(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    horizonRatio: number,
    pal: InterpolatedPalette,
    offsetX: number
  ): void {
    ctx.save()
    const hy = h * horizonRatio
    const rand = mulberry32(2025)
    const count = 26
    const clusterWidth = w * 0.72
    const startX = (w - clusterWidth) * 0.5 + offsetX

    for (let i = 0; i < count; i++) {
      const u = i / (count - 1)
      const centerBias = 1 - Math.abs(u - 0.5) * 1.65
      const bw = 10 + rand() * 20
      const bh = Math.max(12, (28 + rand() * 125) * clamp01(centerBias + 0.35))
      const bx = startX + u * clusterWidth - bw * 0.5

      const g = ctx.createLinearGradient(0, hy - bh, 0, hy)
      g.addColorStop(0, rgbaStr(pal.inkPrimary, 0.24 * clamp01(centerBias + 0.35)))
      g.addColorStop(1, rgbaStr(pal.mistColor, 0.02))
      ctx.fillStyle = g
      ctx.fillRect(bx, hy - bh, bw, bh)
    }
    ctx.restore()
  }

  private renderParticles(
    ctx: CanvasRenderingContext2D,
    pal: InterpolatedPalette,
    w: number,
    h: number
  ): void {
    if (this.particles.length === 0) return
    ctx.save()
    const visBoost = this.atmosphereOnly ? 1.65 : 1
    const sizeBoost = this.atmosphereOnly ? 1.28 : 1

    for (const p of this.particles) {
      const x = p.x * w
      const y = p.y * h
      const sz = p.size * sizeBoost
      const al = Math.min(0.85, p.alpha * visBoost)

      if (p.season === 'spring') {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(p.rotation)
        const c = lerpRGBA(pal.mistColor, pal.accent, 0.36)
        ctx.fillStyle = rgbaStr(c, al)
        ctx.beginPath()
        ctx.ellipse(0, 0, sz, sz * 0.55, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (p.season === 'summer') {
        if (p.kind === 1) {
          ctx.strokeStyle = rgbaStr(pal.inkSecondary, al)
          ctx.lineWidth = this.atmosphereOnly ? 1.05 : 0.85
          ctx.beginPath()
          ctx.moveTo(x, y)
          ctx.lineTo(x - sz * 0.16, y + sz)
          ctx.stroke()
        } else {
          const g = ctx.createRadialGradient(x, y, 2, x, y, sz)
          g.addColorStop(0, rgbaStr(pal.mistColor, al))
          g.addColorStop(1, rgbaStr(pal.mistColor, 0))
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.ellipse(x, y, sz, sz * 0.22, 0, 0, Math.PI * 2)
          ctx.fill()
        }
      } else if (p.season === 'autumn') {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(p.rotation)
        const leaf = lerpRGBA({ r: 168, g: 108, b: 56, a: 1 }, pal.inkSecondary, p.kind * 0.45)
        ctx.fillStyle = rgbaStr(leaf, al)
        ctx.beginPath()
        ctx.moveTo(0, -sz * 0.6)
        ctx.quadraticCurveTo(sz * 0.8, 0, 0, sz * 0.8)
        ctx.quadraticCurveTo(-sz * 0.8, 0, 0, -sz * 0.6)
        ctx.fill()
        ctx.restore()
      } else if (p.season === 'winter') {
        const snow = pal.isDark > 0.5 ? { r: 242, g: 244, b: 248, a: 1 } : pal.mistColor
        const g = ctx.createRadialGradient(x, y, 0, x, y, sz * 1.5)
        g.addColorStop(0, rgbaStr(snow, al))
        g.addColorStop(1, rgbaStr(snow, 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(x, y, sz * 1.5, 0, Math.PI * 2)
        ctx.fill()
      } else if (p.season === 'mist') {
        if (this.atmosphereOnly && p.kind === 1) {
          // Gentle drifting willow / reed wisp over misty rice-paper scenes
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(p.rotation * 0.5)
          const wisp = pal.isDark > 0.5 ? pal.mistColor : pal.inkSecondary
          ctx.fillStyle = rgbaStr(wisp, Math.min(0.45, al * 2.2))
          ctx.beginPath()
          ctx.ellipse(0, 0, 3.6, 1.3, 0, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
        } else {
          const mistTint = pal.isDark < 0.5 && this.atmosphereOnly ? pal.inkSecondary : pal.mistColor
          const g = ctx.createRadialGradient(x, y, 4, x, y, sz)
          g.addColorStop(0, rgbaStr(mistTint, this.atmosphereOnly && pal.isDark < 0.5 ? 0.08 : al))
          g.addColorStop(1, rgbaStr(mistTint, 0))
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.ellipse(x, y, sz, sz * 0.24, 0, 0, Math.PI * 2)
          ctx.fill()
        }
      } else {
        // dusk golden motes
        const pulse = this.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(p.phase * 1.3)
        const dust = lerpRGBA({ r: 224, g: 186, b: 122, a: 1 }, pal.accent, 0.25)
        ctx.fillStyle = rgbaStr(dust, al * pulse)
        ctx.beginPath()
        ctx.arc(x, y, sz, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    ctx.restore()
  }

  private renderInkBlooms(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number
  ): void {
    const diag = Math.hypot(w, h)
    ctx.save()
    for (const b of this.blooms) {
      const elapsed = now - b.startTime
      if (elapsed < 0 || elapsed > b.durationMs) continue
      const p = elapsed / b.durationMs
      const expand = easeOutQuart(p)
      // Smooth rise and dissolve so it breathes like ink dispersing on rice paper
      const env = Math.sin(p * Math.PI)
      const alpha = env * 0.24 * b.intensity
      const maxR = diag * b.maxRadiusRatio * (0.14 + expand * 0.86)
      const cx = b.x * w
      const cy = b.y * h

      // Organic multi-lobe ink wash bloom
      const lobes = 4
      for (let i = 0; i < lobes; i++) {
        const ang = (i / lobes) * Math.PI * 2 + b.seed * 0.01
        const ox = Math.cos(ang) * maxR * 0.08 * expand
        const oy = Math.sin(ang) * maxR * 0.06 * expand
        const lr = maxR * (0.86 + ((i * 37) % 10) * 0.025)

        const g = ctx.createRadialGradient(cx + ox, cy + oy, lr * 0.05, cx + ox, cy + oy, lr)
        g.addColorStop(0, rgbaStr(b.color, alpha * 0.72))
        g.addColorStop(0.55, rgbaStr(b.color, alpha * 0.36))
        g.addColorStop(0.84, rgbaStr(b.color, alpha * 0.14))
        g.addColorStop(1, rgbaStr(b.color, 0))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.arc(cx + ox, cy + oy, lr, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }
}
