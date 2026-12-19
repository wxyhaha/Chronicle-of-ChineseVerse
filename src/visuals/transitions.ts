import type { TransitionType } from '../types/poetic'

export interface TransitionConfig {
  type: TransitionType
  label: string
  durationMs: number
  reducedDurationMs: number
  cssClass: string
  inkBloomIntensity: number
  showChapterVeil: boolean
  easing: string
}

export const TRANSITION_CONFIGS: Record<TransitionType, TransitionConfig> = {
  'ink-bloom': {
    type: 'ink-bloom',
    label: '墨晕',
    durationMs: 1800,
    reducedDurationMs: 280,
    cssClass: 'pc-transition-ink-bloom',
    inkBloomIntensity: 0.9,
    showChapterVeil: true,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  'scroll-pan': {
    type: 'scroll-pan',
    label: '展卷',
    durationMs: 1500,
    reducedDurationMs: 260,
    cssClass: 'pc-transition-scroll-pan',
    inkBloomIntensity: 0.35,
    showChapterVeil: false,
    easing: 'cubic-bezier(0.25, 0.85, 0.35, 1)',
  },
  seasonal: {
    type: 'seasonal',
    label: '流年',
    durationMs: 1650,
    reducedDurationMs: 260,
    cssClass: 'pc-transition-seasonal',
    inkBloomIntensity: 0.5,
    showChapterVeil: false,
    easing: 'cubic-bezier(0.3, 0.9, 0.35, 1)',
  },
  'chapter-card': {
    type: 'chapter-card',
    label: '启章',
    durationMs: 2400,
    reducedDurationMs: 420,
    cssClass: 'pc-transition-chapter-card',
    inkBloomIntensity: 0.78,
    showChapterVeil: true,
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  },
  'mood-shift': {
    type: 'mood-shift',
    label: '移境',
    durationMs: 1350,
    reducedDurationMs: 240,
    cssClass: 'pc-transition-mood-shift',
    inkBloomIntensity: 0.42,
    showChapterVeil: false,
    easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
  },
}

export function getTransitionConfig(type: TransitionType): TransitionConfig {
  return TRANSITION_CONFIGS[type] ?? TRANSITION_CONFIGS['ink-bloom']
}

export function getTransitionDuration(
  type: TransitionType,
  reducedMotion: boolean
): number {
  const cfg = getTransitionConfig(type)
  return reducedMotion ? cfg.reducedDurationMs : cfg.durationMs
}
