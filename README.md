# 诗与山河 · Poetic China

> 以诗为舟，穿越千年山河。

**诗与山河**是一款基于 Vue 3 + TypeScript + Vite 构建的沉浸式中国历史诗词纪录片式单页体验。全卷串联先秦至近现代 **9 个历史时期、20 个历史节点与 20 篇经典诗/词/曲**，将东方水墨长卷、克制的 2.5D 局部微动、逐句同步朗诵与程序化五声音阶配乐融为一体。

---

## 核心特性

- **九代长卷，二十节点**：涵盖先秦、秦汉、魏晋南北朝、隋唐、五代十国与宋、辽金西夏与元、明、清、近现代。明确区分**创作年代**与**描写年代**（如苏轼《念奴娇·赤壁怀古》、杜牧《泊秦淮》、杨慎《临江仙》），并如实标注存疑系年与版本异文。
- **水墨意境与 2.5D 局部微动**：12 幅定制水墨画卷配合 HTML5 Canvas 2D 实时氛围层（芦苇摇曳、烽烟、竹影、水面涟漪、雨滴波纹、大雁南飞、冬夜孤灯、破晓微光与四季粒子），在进入诗句阶段后自然沉静，确保阅读专注度。支持 `reducedMotion` 静景模式与多屏比例坐标对齐。
- **三轨独立音景系统**：
  - **朗诵轨**：20 篇 `edge-tts` 普通话 MP3 逐句时间戳同步朗诵，支持点击诗句跳转、题名与作者引读，并具备 Web Speech API 与字数定时器双重降级机制。
  - **配乐轨**：基于 Web Audio API 的程序化五声音阶声学合成（编钟、古琴/琵琶/古筝拨弦、箫声呼吸、现代柔音钢琴），支持跨时代 5–7 秒平滑交叉淡入淡出，并预留可选真实器乐 MP3 挂载入口（`EraDefinition.musicUrl`）。
  - **环境轨**：山风、江流、竹风、檐雨、雪风、边塞风沙、远鼓、古寺钟声、暮城与晨港 10 种程序化环境声景。
- **古典与现代兼顾的阅读体验**：
  - 宣纸底纹与随时代渐变的东方传统色板（亮色宣纸 / 暗色墨蓝）。
  - 支持关键词/典故微注（`PoemAnnotation`）悬停与点击释义。
  - 支持古典竖排 / 现代横排切换（长诗与窄屏自动回退横排）。
  - 顶部序号可随时呼出全卷目录抽屉；自动播放至末章后呈现终章落幕。

---

## 目录结构

```text
PoeticChina/
├── index.html                  # 页面入口与字体加载（含离线衬线回退）
├── public/
│   ├── audio/recitations/      # 20 篇诗词普通话朗诵 MP3
│   └── images/scenes/          # 12 幅水墨意境场景画
├── src/
│   ├── audio/
│   │   ├── ambientEngine.ts    # 环境声景合成引擎
│   │   ├── audioManager.ts     # 三轨统一调度与权限解锁
│   │   ├── musicEngine.ts      # 五声音阶配乐合成与可选外部音频接入
│   │   └── recitationEngine.ts # 朗诵播放、时间戳同步与降级机制
│   ├── components/
│   │   ├── ChapterTransition.vue # 跨时代章节过渡帷幕
│   │   ├── ControlBar.vue      # 播放控制与三轨混音/阅读设置抽屉
│   │   ├── InkCanvas.vue       # 画卷容器、坐标映射与水墨画布
│   │   ├── IntroOverlay.vue    # 开卷序幕（支持带声启程 / 静默浏览）
│   │   ├── StageContent.vue    # 历史叙述、诗歌高亮、微注与赏析舞台
│   │   └── TimelineBar.vue     # 九代历史时间轴与精确进度条
│   ├── data/
│   │   ├── eras.ts             # 9 个时代的色板、意象与音景定义
│   │   ├── nodes/
│   │   │   ├── early.ts        # 先秦至魏晋（order 1–6）
│   │   │   ├── middle.ts       # 隋唐至辽金元（order 7–14）
│   │   │   └── late.ts         # 明清至近现代（order 15–20）
│   │   ├── recitationManifest.ts # 朗诵音频路径与逐句时间戳清单
│   │   └── index.ts            # 数据聚合与查询工具
│   ├── styles/
│   │   └── main.css            # 东方水墨编辑设计系统与 CSS 变量
│   ├── types/
│   │   └── poetic.ts           # 全局共享 TypeScript 类型定义
│   ├── visuals/
│   │   ├── inkRenderer.ts      # Canvas 2D 水墨山水与 2.5D 微动渲染器
│   │   └── transitions.ts      # 转场参数与时长映射
│   ├── App.vue                 # 单页状态编排、目录抽屉与终章帷幕
│   └── main.ts                 # 应用挂载入口
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## 本地运行与构建

环境要求：Node.js 18+

```bash
# 安装依赖
npm install

# 启动开发服务器（默认 http://localhost:5173）
npm run dev

# 类型检查
npm run typecheck

# 生产环境构建（含 vue-tsc 类型检查 + vite build）
npm run build

# 预览生产构建产物
npm run preview
```

---

## 键盘快捷键

| 按键 | 功能 |
| --- | --- |
| `Space` | 播放 / 暂停 |
| `ArrowLeft` | 上一个历史节点 |
| `ArrowRight` | 下一个历史节点 |
| `M` | 全局静音 / 取消静音 |
| `Escape` | 关闭当前弹层（混音抽屉、全卷目录、词句注释） |

---

## 素材与版权清单（Asset & Copyright Ledger）

| 类别 | 数量 | 来源与说明 | 版权 / 合规状态 |
| --- | --- | --- | --- |
| **诗词文本** | 20 篇 | 通行权威点校/选注本逐字核对，含异文与存疑系年说明。 | 均为 `public-domain`（公有领域）。其中 **18 篇**古代作品作者卒年均逾百年以上；近现代 **2 篇**需特别说明：**鲁迅**《自题小像》（卒于 1936 年，中国大陆自 1987 年进入公有领域）、**徐志摩**《再别康桥（节选）》（卒于 1931 年，中国大陆自 1982 年进入公有领域，采用首末节选；部分采取更长保护期的法域可能存在差异，已在数据字段 `copyrightNote` 中如实标注）。 |
| **水墨场景画** | 12 幅 | 项目定制 AI 生成水墨画作（`public/images/scenes/*.jpg`），覆盖 9 大时代与 3 个重点历史节点（安史之乱、赤壁怀古、晚清变局）。 | 项目自制素材，无第三方商业图库版权争议。 |
| **朗诵音频** | 20 轨 | 使用 `edge-tts` 生成的普通话朗诵 MP3（`public/audio/recitations/*.mp3`），配逐句时间戳；加载失败时自动降级为浏览器 Web Speech API 或定时器。 | 项目自生成合成音频，无真人声优版权纠纷。 |
| **背景配乐与环境音** | 9 + 10 种 | 默认 100% 由浏览器端 Web Audio API 实时程序化合成，无外部 MP3 依赖。同时在 `EraDefinition.musicUrl` 预留可选真实器乐 MP3 挂载入口，便于后续自行替换正版/CC0 实录音源。 | 实时合成音频 100% 无版权负担；如用户自行接入 `musicUrl`，需自行核验音源授权。 |
| **字体** | 3 款 | 通过 Google Fonts 异步加载 `Noto Serif SC`、`Zhi Mang Xing`、`Cormorant Garamond`（含 `display=swap` 与本地中英文衬线字体回退栈）。 | 均采用 SIL Open Font License (OFL) 开源字体。 |
