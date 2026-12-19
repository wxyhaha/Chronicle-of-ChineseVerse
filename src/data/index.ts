import type { EraDefinition, EraId, EraPalette, HistoricalNode, PoemEntry } from '../types/poetic'
import { ERAS } from './eras'
import { EARLY_NODES } from './nodes/early'
import { MIDDLE_NODES } from './nodes/middle'
import { LATE_NODES } from './nodes/late'
import { RECITATION_MANIFEST } from './recitationManifest'

export { ERAS }

export const ERA_SCENE_IMAGES: Record<EraId, string> = {
  'pre-qin': '/images/scenes/pre-qin.jpg',
  'qin-han': '/images/scenes/qin-han.jpg',
  'wei-jin': '/images/scenes/wei-jin.jpg',
  'sui-tang': '/images/scenes/sui-tang.jpg',
  song: '/images/scenes/song.jpg',
  'liao-jin-yuan': '/images/scenes/liao-jin-yuan.jpg',
  ming: '/images/scenes/ming.jpg',
  qing: '/images/scenes/qing.jpg',
  modern: '/images/scenes/modern.jpg',
}

export const NODE_SCENE_IMAGE_OVERRIDES: Record<string, string> = {
  'sui-tang-anshi': '/images/scenes/node-anshi.jpg',
  'song-northern': '/images/scenes/node-chibi.jpg',
  'qing-late-awakening': '/images/scenes/node-late-qing.jpg',
}

const DARK_SCENE_NODE_IDS = new Set([
  'sui-tang-anshi',
  'qing-prosperity-change',
  'qing-late-awakening',
])

const DARK_SCENE_BASE_PALETTE: Partial<EraPalette> = {
  bgTop: '#191D24',
  bgMid: '#232933',
  bgBottom: '#14171D',
  inkPrimary: '#EDEAE2',
  inkSecondary: '#A8A298',
  mistColor: 'rgba(196, 192, 184, 0.16)',
  accent: '#B9785A',
  textPrimary: '#EDEAE2',
  textSecondary: '#C8C3B8',
  textMuted: '#989288',
  isDark: true,
}

const DARK_SCENE_TEXT_TOKENS: Pick<
  EraPalette,
  'textPrimary' | 'textSecondary' | 'textMuted' | 'isDark'
> = {
  textPrimary: '#EDEAE2',
  textSecondary: '#C8C3B8',
  textMuted: '#989288',
  isDark: true,
}

export function getSceneImageUrl(
  node: Pick<HistoricalNode, 'id' | 'eraId' | 'backgroundImageUrl'>
): string {
  return (
    node.backgroundImageUrl ??
    NODE_SCENE_IMAGE_OVERRIDES[node.id] ??
    ERA_SCENE_IMAGES[node.eraId]
  )
}

function attachRecitationAudio(poem: PoemEntry): PoemEntry {
  const entry = RECITATION_MANIFEST[poem.id]
  if (!entry) return poem
  return {
    ...poem,
    audioUrl: poem.audioUrl ?? entry.audioUrl,
    lines: poem.lines.map((line, idx) => {
      const timing = entry.timings[idx]
      if (!timing) return line
      return {
        ...line,
        startSec: line.startSec ?? timing.startSec,
        endSec: line.endSec ?? timing.endSec,
      }
    }),
  }
}

export const ALL_NODES: HistoricalNode[] = [
  ...EARLY_NODES,
  ...MIDDLE_NODES,
  ...LATE_NODES,
]
  .map((node) => {
    const backgroundImageUrl = getSceneImageUrl(node)
    const poems = node.poems.map(attachRecitationAudio)

    if (!DARK_SCENE_NODE_IDS.has(node.id)) {
      return {
        ...node,
        backgroundImageUrl,
        poems,
      }
    }

    const paletteOverride: Partial<EraPalette> = node.paletteOverride
      ? {
          ...DARK_SCENE_BASE_PALETTE,
          ...node.paletteOverride,
          ...DARK_SCENE_TEXT_TOKENS,
        }
      : { ...DARK_SCENE_BASE_PALETTE }

    return {
      ...node,
      backgroundImageUrl,
      paletteOverride,
      poems,
    }
  })
  .sort((a, b) => a.order - b.order)

export function getEraById(id: EraId): EraDefinition {
  const era = ERAS.find((item) => item.id === id)
  if (!era) {
    throw new Error(`Unknown era id: ${id}`)
  }
  return era
}

export function getNodeById(id: string): HistoricalNode | undefined {
  return ALL_NODES.find((node) => node.id === id)
}

export function getNodesByEra(eraId: EraId): HistoricalNode[] {
  return ALL_NODES.filter((node) => node.eraId === eraId)
}

export function getEraStartNodeIndex(eraId: EraId): number {
  return ALL_NODES.findIndex((node) => node.eraId === eraId)
}
