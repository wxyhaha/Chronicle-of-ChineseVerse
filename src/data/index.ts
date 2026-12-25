import type { EraDefinition, EraId, EraPalette, HistoricalNode, PoemEntry } from '../types/poetic'
import { ERAS } from './eras'
import { EARLY_NODES } from './nodes/early'
import { MIDDLE_NODES } from './nodes/middle'
import { LATE_NODES } from './nodes/late'
import { RECITATION_MANIFEST } from './recitationManifest'
import { NARRATIVE_AUDIO_MANIFEST } from './narrativeAudioManifest'

export { ERAS }

export const ERA_SCENE_IMAGES: Record<EraId, string> = {
  'pre-qin': '/images/scenes/pre-qin.webp',
  'qin-han': '/images/scenes/qin-han.webp',
  'wei-jin': '/images/scenes/wei-jin.webp',
  'sui-tang': '/images/scenes/sui-tang.webp',
  song: '/images/scenes/song.webp',
  'liao-jin-yuan': '/images/scenes/liao-jin-yuan.webp',
  ming: '/images/scenes/ming.webp',
  qing: '/images/scenes/qing.webp',
  modern: '/images/scenes/modern.webp',
}

export const NODE_SCENE_IMAGE_OVERRIDES: Record<string, string> = {
  'sui-tang-anshi': '/images/scenes/node-anshi.webp',
  'song-northern': '/images/scenes/node-chibi.webp',
  'qing-late-awakening': '/images/scenes/node-late-qing.webp',
}

export const POEM_SCENE_IMAGE_OVERRIDES: Record<string, string> = {
  'shijing-jianjia': '/images/poems/shijing-jianjia.webp',
  'shijing-caiwei': '/images/poems/shijing-caiwei.webp',
  'quyuan-guoshang': '/images/poems/quyuan-guoshang.webp',
  'quyuan-lisao': '/images/poems/quyuan-lisao.webp',
  'xiangyu-gaixiage': '/images/poems/xiangyu-gaixiage.webp',
  'liubang-dafengge': '/images/poems/liubang-dafengge.webp',
  'hanwudi-qiufengci': '/images/poems/hanwudi-qiufengci.webp',
  'yuefu-shiwu-congjunzheng': '/images/poems/yuefu-shiwu-congjunzheng.webp',
  'gushi-xingxing-chong-xingxing': '/images/poems/gushi-xingxing-chong-xingxing.webp',
  'caocao-guancanghai': '/images/poems/caocao-guancanghai.webp',
  'caozhi-baimapian': '/images/poems/caozhi-baimapian.webp',
  'taoyuanming-yinjiu-5': '/images/poems/taoyuanming-yinjiu-5.webp',
  'beichao-chilege': '/images/poems/beichao-chilege.webp',
  'beichao-mulanshi': '/images/poems/beichao-mulanshi.webp',
  'chen-ziang-youzhoutai': '/images/poems/chen-ziang-youzhoutai.webp',
  'wang-bo-song-dushaofu': '/images/poems/wang-bo-song-dushaofu.webp',
  'zhang-ruoxu-chunjiang': '/images/poems/zhang-ruoxu-chunjiang.webp',
  'wang-wei-shanju-qiuming': '/images/poems/wang-wei-shanju-qiuming.webp',
  'wang-changling-chusai': '/images/poems/wang-changling-chusai.webp',
  'li-bai-qiangjinjiu': '/images/poems/li-bai-qiangjinjiu.webp',
  'li-bai-xinglunan-1': '/images/poems/li-bai-xinglunan-1.webp',
  'du-fu-chunwang': '/images/poems/du-fu-chunwang.webp',
  'du-fu-denggao': '/images/poems/du-fu-denggao.webp',
  'bai-juyi-pipaxing': '/images/poems/bai-juyi-pipaxing.webp',
  'liu-yuxi-wuyixiang': '/images/poems/liu-yuxi-wuyixiang.webp',
  'du-mu-bo-qinhuai': '/images/poems/du-mu-bo-qinhuai.webp',
  'li-shangyin-jinse': '/images/poems/li-shangyin-jinse.webp',
  'li-yu-yumeiren': '/images/poems/li-yu-yumeiren.webp',
  'fan-zhongyan-yujiaao': '/images/poems/fan-zhongyan-yujiaao.webp',
  'liu-yong-yulinling': '/images/poems/liu-yong-yulinling.webp',
  'su-shi-shuidiaogetou': '/images/poems/su-shi-shuidiaogetou.webp',
  'su-shi-chibi-huaigu': '/images/poems/su-shi-chibi-huaigu.webp',
  'li-qingzhao-shengshengman': '/images/poems/li-qingzhao-shengshengman.webp',
  'yue-fei-manjianghong': '/images/poems/yue-fei-manjianghong.webp',
  'xin-qiji-pozhenzi': '/images/poems/xin-qiji-pozhenzi.webp',
  'lu-you-shier': '/images/poems/lu-you-shier.webp',
  'wen-tianxiang-guolingdingyang': '/images/poems/wen-tianxiang-guolingdingyang.webp',
  'yuan-haowen-yanqiuci': '/images/poems/yuan-haowen-yanqiuci.webp',
  'zhang-yanghao-tongguan': '/images/poems/zhang-yanghao-tongguan.webp',
  'ma-zhiyuan-tianjingsha': '/images/poems/ma-zhiyuan-tianjingsha.webp',
  'yuqian-shihuiyin': '/images/poems/yuqian-shihuiyin.webp',
  'tang-yin-taohuaan': '/images/poems/tang-yin-taohuaan.webp',
  'yangshen-linjiangxian': '/images/poems/yangshen-linjiangxian.webp',
  'xia-wanchun-bieyunjian': '/images/poems/xia-wanchun-bieyunjian.webp',
  'nalan-changxiangsi': '/images/poems/nalan-changxiangsi.webp',
  'zheng-xie-zhushi': '/images/poems/zheng-xie-zhushi.webp',
  'gongzizhen-jihaizashi-5': '/images/poems/gongzizhen-jihaizashi-5.webp',
  'lin-zexu-fushu': '/images/poems/lin-zexu-fushu.webp',
  'luxun-zitixiaoxiang': '/images/poems/luxun-zitixiaoxiang.webp',
  'qiu-jin-manjianghong': '/images/poems/qiu-jin-manjianghong.webp',
  'wen-yiduo-sishui': '/images/poems/wen-yiduo-sishui.webp',
  'xuzhimo-zaibiekangqiao-excerpt': '/images/poems/xuzhimo-zaibiekangqiao-excerpt.webp',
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
  textSecondary: '#D2CCC0',
  textMuted: '#B5AEA2',
  isDark: true,
}

const DARK_SCENE_TEXT_TOKENS: Pick<
  EraPalette,
  'textPrimary' | 'textSecondary' | 'textMuted' | 'isDark'
> = {
  textPrimary: '#EDEAE2',
  textSecondary: '#D2CCC0',
  textMuted: '#B5AEA2',
  isDark: true,
}

function withBaseUrl(url: string): string {
  if (/^(https?:)?\/\//i.test(url) || url.startsWith('data:')) return url
  if (url.startsWith('/')) {
    return `${import.meta.env.BASE_URL}${url.slice(1)}`
  }
  return url
}

export function getSceneImageUrl(
  node: Pick<HistoricalNode, 'id' | 'eraId' | 'backgroundImageUrl'>
): string {
  const url =
    node.backgroundImageUrl ??
    NODE_SCENE_IMAGE_OVERRIDES[node.id] ??
    ERA_SCENE_IMAGES[node.eraId]
  return withBaseUrl(url)
}

function attachRecitationAudio(poem: PoemEntry): PoemEntry {
  const rawBgUrl =
    poem.backgroundImageUrl ??
    POEM_SCENE_IMAGE_OVERRIDES[poem.id] ??
    `/images/poems/${poem.id}.webp`
  const bgFields = rawBgUrl ? { backgroundImageUrl: withBaseUrl(rawBgUrl) } : {}
  const entry = RECITATION_MANIFEST[poem.id]
  if (!entry) {
    return rawBgUrl ? { ...poem, ...bgFields } : poem
  }
  const introDurationSec =
    poem.introDurationSec ??
    (entry as { introDurationSec?: number }).introDurationSec
  const audioUrl = poem.audioUrl ?? entry.audioUrl
  return {
    ...poem,
    ...bgFields,
    audioUrl: audioUrl ? withBaseUrl(audioUrl) : audioUrl,
    ...(introDurationSec !== undefined ? { introDurationSec } : {}),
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
    const narrativeEntry = NARRATIVE_AUDIO_MANIFEST[node.id]
    const rawNarrativeAudioUrl =
      node.narrativeAudioUrl ?? narrativeEntry?.audioUrl
    const narrativeFields = narrativeEntry
      ? {
          narrativeAudioUrl: rawNarrativeAudioUrl
            ? withBaseUrl(rawNarrativeAudioUrl)
            : rawNarrativeAudioUrl,
          narrativeTimings: node.narrativeTimings ?? narrativeEntry.timings,
        }
      : {}

    if (!DARK_SCENE_NODE_IDS.has(node.id)) {
      return {
        ...node,
        backgroundImageUrl,
        ...narrativeFields,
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
      ...narrativeFields,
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
