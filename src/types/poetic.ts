export type EraId =
  | 'pre-qin'
  | 'qin-han'
  | 'wei-jin'
  | 'sui-tang'
  | 'song'
  | 'liao-jin-yuan'
  | 'ming'
  | 'qing'
  | 'modern'

export type TransitionType =
  | 'ink-bloom'
  | 'scroll-pan'
  | 'seasonal'
  | 'chapter-card'
  | 'mood-shift'

export type SeasonType =
  | 'spring'
  | 'summer'
  | 'autumn'
  | 'winter'
  | 'mist'
  | 'dusk'

export type PlaybackPhase =
  | 'intro'
  | 'history'
  | 'poem'
  | 'insight'
  | 'transition'

export type AmbientPreset =
  | 'mountain-wind'
  | 'river'
  | 'bamboo-breeze'
  | 'rain-eaves'
  | 'snow-wind'
  | 'frontier-wind'
  | 'distant-drums'
  | 'temple-bell'
  | 'city-dusk'
  | 'dawn-harbor'

export type MusicPreset =
  | 'bianzhong'
  | 'qin-han'
  | 'wei-jin'
  | 'sui-tang'
  | 'song'
  | 'yuan'
  | 'ming'
  | 'qing'
  | 'modern'

export type VisualMotif =
  | 'bronze-mist'
  | 'frontier-pass'
  | 'bamboo-grove'
  | 'changan-grand'
  | 'jiangnan-rain'
  | 'sparse-steppe'
  | 'palace-garden'
  | 'courtyard-twilight'
  | 'modern-dawn'

export interface EraPalette {
  bgTop: string
  bgMid: string
  bgBottom: string
  inkPrimary: string
  inkSecondary: string
  mistColor: string
  accent: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  isDark?: boolean
}

export interface EraKeyEvent {
  year: string
  title: string
  detail: string
}

export interface EraDefinition {
  id: EraId
  name: string
  englishName: string
  yearRange: string
  shortLabel: string
  epigraph: string
  summary: string
  eraComparison?: string
  keyEvents?: EraKeyEvent[]
  palette: EraPalette
  visualMotif: VisualMotif
  musicPreset: MusicPreset
  musicUrl?: string
  ambientPreset: AmbientPreset
  defaultTransition: TransitionType
  season: SeasonType
}

export interface PoemAnnotation {
  term: string
  reading?: string
  note: string
}

export interface PoemLine {
  text: string
  startSec?: number
  endSec?: number
}

export interface PoemEntry {
  id: string
  title: string
  subtitle?: string
  author: string
  authorDates?: string
  dynasty: string
  compositionYear: string
  depictedPeriod?: string
  genre: string
  certaintyNote?: string
  lines: PoemLine[]
  annotations?: PoemAnnotation[]
  historicalLink: string
  appreciation: string
  audioUrl?: string
  backgroundImageUrl?: string
  introDurationSec?: number
  copyrightNote: string
  copyrightStatus: 'public-domain' | 'excerpt-fair-use' | 'pending-check'
}

export interface HistoricalNode {
  id: string
  eraId: EraId
  order: number
  title: string
  yearRange: string
  historicalEvent?: string
  atmosphere: string
  narrative: string[]
  narrativeAudioUrl?: string
  narrativeTimings?: Array<{ startSec: number; endSec: number }>
  visualMood: string
  visualMotif?: VisualMotif
  backgroundImageUrl?: string
  season?: SeasonType
  ambientPreset?: AmbientPreset
  musicPreset?: MusicPreset
  transitionType?: TransitionType
  paletteOverride?: Partial<EraPalette>
  poems: PoemEntry[]
  durationHintSec?: number
}

export interface AudioVolumes {
  recitation: number
  music: number
  ambient: number
}

export interface PlayerSettings {
  autoPlay: boolean
  reducedMotion: boolean
  showPinyin?: boolean
  verticalPoem?: boolean
  speechRate: number
  volumes: AudioVolumes
  muted: boolean
}

export interface AudioStatus {
  unlocked: boolean
  recitationAvailable: boolean
  recitationMode: 'audio' | 'speech' | 'timer'
  activeEraMusic: MusicPreset | null
  activeAmbient: AmbientPreset | null
  error?: string
}
