/**
 * ============================================================================
 * [PART P09c · AI-Readable Study Studio Operations & Parameter Manual]
 * File: src/lib/appHelpManual.ts
 * ----------------------------------------------------------------------------
 * 职责：给内置 AI 助手（及网页 AI 复制）提供权威、精炼、与真实代码 100% 同步的
 *       Study Studio 操作指南与参数字典：
 *   1. 自动识别用户是否在询问 Study Studio 软件本身的用法、设置路径或排障；
 *   2. 生成严格脱敏的当前运行态快照（绝不含 API Key 或本机绝对路径隐私）；
 *   3. 仅在软件答疑场景按需注入，不污染日常学科问答上下文。
 * ============================================================================
 */

import type { AppLanguage, StudioConfig } from '../types/studio';

export interface StudioDiagnosticCounts {
  totalTasks: number;
  completedTasks: number;
  notePages: number;
  mistakes: number;
  aiMemoryItems: number;
  localVideos: number;
  localBooks: number;
}

export const APP_HELP_MANUAL_ZH = `【Study Studio 官方操作与参数指南（权威参考，回答软件用法时严格以此为准，勿编造不存在的菜单）】
1. 五大核心栏目（快捷键默认 Ctrl+1~5，全部支持自定义；左侧栏支持直接拖拽重排与**双击改名**）：
   - 计划（Ctrl+1）：含「今日 / 总览 / 日历」三视图 + 左侧可折叠可调宽「计划导航」附属侧栏（快速切换视图、按整门课筛选或一键删整门课、近 10 天日程快跳）。
     * 导入课程：点右上「导入课程」支持粘贴 B 站单视频/多 P/合集链接、选择本地文件夹、粘贴文本大纲/JSON。
     * 批量删除与清空：进入「今日」或「总览 → 表格」点「批量管理」勾选多条批量完成或删除；「计划导航」与「总览 → 按课程分组」可一键删除整门课；点「清空计划」可一键清空。所有排期改动自动留存撤销快照，点左下 Toast 的「撤销」立即恢复。
   - 笔记（Ctrl+2）：Notion 风格块级编辑器（14 种块），**默认铺满全宽（full）**。
     * 输入 / 唤起块命令菜单（含 /ai 原地写作）；输入 [[ 关联其他笔记页并自动在底部生成反向链接；任意处 Ctrl+V 直接贴图（存 data/note-images/）；按 Ctrl+Shift+A 原地唤起 AI 写作；空格键仅正常输入空格不会抢焦点。
     * 缩放与排版：顶栏点 Aa 图标切换「标准 / 宽幅 / 铺满（默认）」和「90%–120%」字号缩放；左侧目录右边缘可拖拽调宽（双击还原）；支持多选批量删页与 Toast 一键撤销。
     * Toggle 折叠块点「+ 闪卡」同步进 FSRS 复盘库，默认开启修改失焦后自动同步。
   - 放映室（Ctrl+3）：本地视频与 B 站统一沉浸看课剧场。
     * 统一顶栏与全屏体验：B 站播放器点全屏或本地按 F / F11 / 双击画面均进入无缝沉浸全屏，全屏顶边悬停滑出学习浮条，按 1 次 Esc 一步退出全屏。
     * 画中画小窗：本地点底栏画中画图标、B 站点播放器小窗，切去写笔记或看 PDF 均持续流畅播放。
     * 截屏与统一记笔记：Ctrl+Shift+S 直达视频画面框选（一键框住纯视频，三出口：问 AI / 贴入当前笔记 / 存复盘）；点顶栏唯一「记笔记」按钮或按 Alt+N / N 呼出紧凑侧滑轻笔记栏，自动关联当前课程，支持一键插入带当前视频秒数 [mm:ss] 的可回跳书签、贴图或回忆闪卡，直接写入正式块级笔记。
   - 资料与文档（Ctrl+4）：本地 PDF 单栏/双栏阅读器，支持「记页入笔记」和框选截题（自动带原 PDF 页码回跳锚点）。
   - 复盘库（Ctrl+5）：FSRS-4.5 动态间隔重复刷卡（Space 翻面、1忘了/2模糊/3掌握/4秒答、Esc 退出）+ 左侧可折叠可调宽「复盘导航」附属侧栏（按状态、学科、卡片来源、热门标签筛选）；右上「批量管理」支持批量标掌握或批量删除；卡片支持一键跳回原笔记块/PDF页/视频。

2. 可自定义全局快捷键（在「总设置 Ctrl+, → 快捷键」里点击键帽即可录制、检测冲突、禁用或还原）：
   - 默认映射：Ctrl+Shift+S 框选截屏、Alt+N 记笔记浮窗、Ctrl+K 全局命令面板、Ctrl+J AI 抽屉、Ctrl+\\ 折叠主侧栏、Ctrl+, 总设置、Ctrl+1~5 切换五大栏目；F11 / Esc 进出沉浸全屏。

3. 总设置（Ctrl+,）7 大功能分类：
   - 外观与界面：纸/墨/自动主题、色盘与自定义色、强调色、玻璃材质、圆角、紧凑度、字号、减弱动效、中英切换（右上「按住预览」可透视背后画面）。
   - 课程与排期：统一通用工作台（支持批量自定义侧栏名称）、空间名称、目标日期、每日时长、低能量日时长、默认倍速、听课/练习/巩固占比、每周缓冲日。
   - 笔记与复盘：默认笔记宽度（默认铺满 full）/字号缩放、Toggle 自动同步开关、AI 精简默认落点（当前页/AI答疑复盘专页）、FSRS 目标保持率（85% 轻松 / 90% 均衡 / 93% 考前冲刺）。
   - 快捷键：自由录制全部 11 项全局快捷键、冲突高亮提醒、单项禁用与恢复默认，附视图内快捷键速查表。
   - AI 助手接入：支持免 Key 网页版（豆包/DeepSeek 等）、云端 API（点平台胶囊自动填 Base URL 与模型，点输入框旁 ? 可直达各家官方 API Key 申请页，密钥用系统 safeStorage 加密存本机）、Ollama 本地离线；可调 Temperature（0.0–1.4）与 AI 记忆预算字数。
   - 资料与备份：增删本地目录（绝不移动原文件）、显示/隐藏过滤视频、打开 data/ 目录、导出/恢复单文件 JSON 备份（自动剔除 API Key；所有 JSON 写入带 .bak 自动自愈）。
   - 实验室功能（Labs）：收纳实验性或依赖外部网页 DOM 的开关——网页 AI 自动聚焦粘贴、B 站实验动态环境光/净化、笔记公式行内预览、旧版放映室时间戳笔记、DeepSeek Harness 本地桥接；任意项若因外部网页改版偶发不顺手，在此一键关闭即可。

4. AI 可编程定制与工作台工坊（左下角拼图图标入口）：
   - 在 AI 抽屉点「定制」或直接描述需求，AI 可生成预览卡片并一键执行：重命名/重排侧栏、改配置与快捷键、添加常驻网页工具或清单板、写入 AI 记忆、生成起始笔记页，甚至编写并安装零编译单文件 HTML 侧栏小工具到 data/plugins/<id>/ 立即热加载。
   - 内置插件按需开关：AI 伴学记忆（data/ai-memory.json，可置顶/分类/编辑/关闭）、自由笔记板、常驻网页工具栏（词典/AnkiWeb/GitHub 等）、通用 AI 抽屉。`;

export const APP_HELP_MANUAL_EN = `[Study Studio Official Manual — authoritative reference for answering software usage & settings questions]
1. Five Core Modules (default Ctrl+1..5, customizable; drag sidebar items vertically to reorder or double-click to rename):
   - Plan (Ctrl+1): Today / Overview / Calendar + collapsible resizable Plan Explorer sidebar (view switch, course list with 1-click filter & whole-course delete, recent days jump). Batch mode & Clear Plan with Undo Toast.
   - Notes (Ctrl+2): Full-width by default Notion-grade block editor (14 blocks). Type / for commands (/ai), [[ for bi-directional wiki links & backlinks, Ctrl+V to paste images, Ctrl+Shift+A for inline AI. Top bar Aa adjusts width (Full default / Wide / Standard) & scale (90%–120%). Batch page delete & Undo Toast.
   - Cinema (Ctrl+3): Unified Local + Bilibili theater. Shared fullscreen HUD, persistent PiP, Ctrl+Shift+S region snip, and one unified "Notes" button (Alt+N / N) opening a compact drawer with 1-click clickable [mm:ss] timestamp bookmarks directly into real Notes.
   - Docs & PDF (Ctrl+4): Single/dual-pane PDF reader with Pin Page to Note and snipping with clickable page backlinks.
   - Review (Ctrl+5): FSRS-4.5 deck (Space to reveal, 1–4 to rate, Esc to exit) + collapsible resizable Deck Explorer sidebar (status, subjects, card origin, tags) + Batch mode.
2. Settings (Ctrl+,) — 7 categories:
   - Appearance, Courses & Plan (universal workbench + sidebar rename), Notes & FSRS (default Full width, scale, Toggle auto-sync, FSRS retention), Shortcuts (click to record 11 global hotkeys with conflict detection & reset), AI Assistant (Web AI / Cloud API with clickable ? console links / Ollama, Temperature, Memory budget), Library & Backup, Labs.
3. Programmable AI & Workshop (bottom-left Puzzle icon): Click "Build" in AI Drawer (or ask directly) to preview & 1-click apply workspace configs, sidebar renames, web tools, AI memories, starter notes, or AI-generated zero-compile HTML sidebar widgets in data/plugins/.`;

const APP_HELP_KEYWORDS =
  /study\s*studio|怎么用|怎么设置|在哪(里|儿)?(调|改|开|关|找|设)|快捷键|api\s*key|base\s*url|测试连接|报错|401|批量删|清空计划|删除整门课|删(除)?计划|怎么退(出)?全屏|画中画|随看随记|框选截屏|fsrs|保持率|双链|反向链接|缩放|实验室|labs|工作台工坊|插件怎么|伴学记忆|备份|恢复|data目录|笔记卡住|输不了字|新手引导|教程|功能介绍|how\s+to\s+use|shortcut|setting|batch\s+delete|labs|api\s*key/i;

/** 判断用户提问是否在咨询 Study Studio 软件本身的操作、参数或故障排查 */
export function isAppHelpQuestion(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return false;
  return APP_HELP_KEYWORDS.test(clean);
}

/** 生成严格脱敏的当前软件状态摘要（绝不包含 API Key 或本机绝对路径） */
export function buildSanitizedStudioDiagnostic(
  config: StudioConfig,
  counts: StudioDiagnosticCounts,
  lang: AppLanguage = 'zh-CN',
): string {
  const enabledPlugins = Object.entries(config.plugins?.enabledPlugins ?? {})
    .filter(([, on]) => Boolean(on))
    .map(([id]) => id);
  const prefs = config.studyPrefs;
  const labs = config.labs;

  if (lang === 'en') {
    return [
      '[Current Sanitized App State — no API keys or private paths]',
      `- AI mode: ${config.ai.mode} (preset: ${config.ai.providerPreset}, model: ${config.ai.model || 'unset'}, key configured: ${config.ai.apiKey ? 'yes' : 'no'}, temp: ${config.ai.temperature ?? 0.4})`,
      `- Theme: ${config.theme} | Scene: ${config.scene} | Language: ${config.language ?? 'zh-CN'}`,
      `- StudyPrefs: noteWidth=${prefs?.noteDefaultWidth ?? 'full'}, noteScale=${prefs?.noteDefaultScale ?? 100}%, toggleAutoSync=${prefs?.toggleAutoSyncFsrs ?? true}, fsrsRetention=${Math.round((prefs?.fsrsTargetRetention ?? 0.9) * 100)}%, memoryBudget=${prefs?.aiMemoryBudgetChars ?? 1200}`,
      `- Labs: webAiAutoPaste=${labs?.webAiAutoPaste ?? true}, biliAmbientExperiment=${labs?.biliAmbientExperiment ?? true}, noteInlineLatexPreview=${labs?.noteInlineLatexPreview ?? true}`,
      `- Enabled plugins: ${enabledPlugins.join(', ') || 'none'}`,
      `- Workspace counts: tasks=${counts.completedTasks}/${counts.totalTasks}, notes=${counts.notePages}, reviewCards=${counts.mistakes}, aiMemories=${counts.aiMemoryItems}, localVideos=${counts.localVideos}, pdfs=${counts.localBooks}`,
    ].join('\n');
  }

  return [
    '【当前软件脱敏运行态（不含任何 API Key 或隐私路径）】',
    `- AI 模式：${config.ai.mode}（预设：${config.ai.providerPreset}，模型：${config.ai.model || '未填'}，已填密钥：${config.ai.apiKey ? '是' : '否'}，温度：${config.ai.temperature ?? 0.4}）`,
    `- 外观与场景：主题=${config.theme}，场景=${config.scene}，语言=${config.language ?? 'zh-CN'}`,
    `- 笔记与复盘参数：默认宽=${prefs?.noteDefaultWidth ?? 'full'}，默认缩放=${prefs?.noteDefaultScale ?? 100}%，Toggle自动同步=${prefs?.toggleAutoSyncFsrs ?? true ? '开' : '关'}，FSRS目标保持率=${Math.round((prefs?.fsrsTargetRetention ?? 0.9) * 100)}%，记忆注入预算=${prefs?.aiMemoryBudgetChars ?? 1200}字`,
    `- 实验室开关：网页AI自动粘贴=${labs?.webAiAutoPaste ?? true ? '开' : '关'}，B站实验环境光=${labs?.biliAmbientExperiment ?? true ? '开' : '关'}，公式行内预览=${labs?.noteInlineLatexPreview ?? true ? '开' : '关'}`,
    `- 已启用插件：${enabledPlugins.join('、') || '无'}`,
    `- 数据概览：计划任务 ${counts.completedTasks}/${counts.totalTasks}、笔记 ${counts.notePages} 页、复盘卡 ${counts.mistakes} 张、AI 记忆 ${counts.aiMemoryItems} 条、本地视频 ${counts.localVideos} 节、PDF ${counts.localBooks} 份`,
  ].join('\n');
}

export function buildAppHelpPromptBlock(
  config: StudioConfig,
  counts: StudioDiagnosticCounts,
  lang: AppLanguage = 'zh-CN',
): string {
  const manual = lang === 'en' ? APP_HELP_MANUAL_EN : APP_HELP_MANUAL_ZH;
  const diag = buildSanitizedStudioDiagnostic(config, counts, lang);
  return `${manual}\n\n${diag}`;
}
