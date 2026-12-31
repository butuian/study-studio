/**
 * ============================================================================
 * [PART P27 · DSH Prompt Builders & User-Plugin Protocol]  dshPromptBuilder.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 生成发给 DeepSeek Harness (DSH) 的结构化提示词：
 *      - buildDshCreatePluginPrompt：让 DSH 在 data/plugins/<id>/ 现造一个
 *        「零编译 · 保存即热加载」的 html-widget 用户插件；
 *      - buildDshDailyReviewPrompt：让 DSH 根据今日学习上下文、时间戳笔记与
 *        错题生成今日复盘。
 *   2. 导出用户插件主题 / 上下文注入协议（消息类型 + CSS 变量清单），
 *      与 src/plugins/UserPluginView.tsx 的 postMessage 实现保持同一份事实来源。
 * 约束：本文件为纯 TypeScript 工具模块，不依赖 React / Electron / Node API。
 * ============================================================================
 */

import type { ActiveStudyContextState } from '../../types/plugin';
import type { MistakeItem, VideoNote } from '../../types/studio';

/** 注入给用户插件 iframe 的主题 CSS 变量清单（与 UserPluginView 共用） */
export const STUDY_PLUGIN_THEME_VARIABLES = [
  '--surface-solid',
  '--surface-base',
  '--surface-elevated',
  '--surface-subtle',
  '--ink-primary',
  '--ink-secondary',
  '--ink-muted',
  '--accent-primary',
  '--accent-soft',
  '--accent-success',
  '--border-subtle',
  '--border-strong',
  '--m3-danger',
  '--m3-danger-soft',
  '--tone-sage',
  '--tone-ochre',
  '--radius-card',
  '--font-sans',
] as const;

/** Study Studio 宿主 <-> 用户插件 iframe 的 postMessage 协议 */
export const STUDY_PLUGIN_PROTOCOL = {
  /** 宿主 -> 插件：主题与主题 CSS 变量 */
  theme: 'study-studio:theme',
  /** 宿主 -> 插件：当前学习上下文快照 */
  context: 'study-studio:context',
  /** 插件 -> 宿主：页面已就绪，请求补发主题与上下文 */
  ready: 'study-studio:ready',
} as const;

export type StudyPluginThemeMessage = {
  type: typeof STUDY_PLUGIN_PROTOCOL.theme;
  theme: 'ink' | 'paper';
  variables: Record<string, string>;
};

export type StudyPluginContextMessage = {
  type: typeof STUDY_PLUGIN_PROTOCOL.context;
  activeContext: ActiveStudyContextState | null;
};

export type StudyPluginReadyMessage = {
  type: typeof STUDY_PLUGIN_PROTOCOL.ready;
};

function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

/** 跨平台拼接路径：沿用 base 的分隔符（Windows 用反斜杠，其余用斜杠） */
export function joinFsPath(base: string, ...parts: string[]): string {
  const normalizedBase = (base || '.').trim() || '.';
  const sep = normalizedBase.includes('\\') ? '\\' : '/';
  const segments = [normalizedBase.replace(/[\\/]+$/, '') || sep, ...parts]
    .flatMap((part) => String(part).split(/[\\/]+/))
    .filter((part) => part.length > 0);
  const [root, ...rest] = segments;
  return [root, ...rest].join(sep);
}

/** 秒 -> 时间戳文本：不足 1 小时用 mm:ss，否则 h:mm:ss */
export function formatTimestampSec(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 把 ActiveStudyContextState 概括成一句中文，用于提示词与面板预览 */
export function describeActiveContext(ctx: ActiveStudyContextState | null | undefined): string {
  if (!ctx) return '暂无学习上下文';
  const parts: string[] = [];
  if (ctx.activeTask) {
    parts.push(
      `当前任务：《${ctx.activeTask.title}》${ctx.activeTask.subtitle ? `（${ctx.activeTask.subtitle}）` : ''}`,
    );
  }
  if (ctx.activeLesson) {
    const lesson = ctx.activeLesson;
    parts.push(
      `正在${lesson.source === 'bilibili' ? '看 B 站课程' : '看本地课程'}《${lesson.title}》，进度 ${formatTimestampSec(lesson.currentSec)} / ${formatTimestampSec(lesson.durationSec)}${lesson.url ? `（${lesson.url}）` : ''}`,
    );
  }
  if (ctx.activePdf) {
    parts.push(`正在读《${ctx.activePdf.title}》第 ${ctx.activePdf.page} 页`);
  }
  if (parts.length === 0) {
    return `暂无正在进行的课程或阅读（当前位于 ${ctx.activeNav}）`;
  }
  return parts.join('；');
}

export interface DshCreatePluginPromptParams {
  projectDir: string;
  dataDir: string;
  idea: string;
  activeContext: ActiveStudyContextState;
  /**
   * 可选：宿主已用 window.study.scaffoldUserPlugin 创建好的脚手架信息。
   * 传入后提示词会明确告知 DSH 直接写入该目录、保持该 id 不变。
   */
  scaffold?: {
    id: string;
    name?: string;
    dirPath?: string;
  };
}

/**
 * 生成「让 DSH 现造一个 Study Studio 工作台插件」的结构化提示词。
 * 覆盖：交付位置、manifest 契约、单文件 index.html 要求、主题变量与上下文
 * 消息协议、深度改源码时的 AGENTS.md / pluginRegistry 指引、完成自检清单。
 */
export function buildDshCreatePluginPrompt(params: DshCreatePluginPromptParams): string {
  const { projectDir, dataDir, activeContext } = params;
  const idea = collapseWhitespace(params.idea) || '一个帮助我当前学习的小工具';
  const scaffold = params.scaffold;
  const scaffolded = Boolean(scaffold && scaffold.id);
  const pluginId = scaffolded && scaffold?.id ? scaffold.id.trim() : '<plugin-id>';
  const pluginDir =
    (scaffolded && scaffold?.dirPath?.trim()) ||
    (scaffolded ? joinFsPath(dataDir, 'plugins', pluginId) : joinFsPath(dataDir, 'plugins', '<plugin-id>'));
  const pluginName =
    (scaffolded && scaffold?.name?.trim()) || '插件显示名称（6~12 个汉字，贴合用途）';
  const shortIdea = idea.length > 60 ? `${idea.slice(0, 60)}…` : idea;

  const manifestExample = JSON.stringify(
    {
      id: pluginId,
      name: pluginName,
      version: '1.0.0',
      description: shortIdea,
      author: 'DSH × 用户',
      builtin: false,
      defaultEnabled: true,
      category: 'user',
      icon: 'puzzle',
      slots: ['sidebar', 'workshop-card'],
      entryType: 'html-widget',
      htmlFile: 'index.html',
      tags: ['DSH 现造'],
    },
    null,
    2,
  );

  const contextJson = JSON.stringify(activeContext ?? null, null, 2);
  const dirInstruction = scaffolded
    ? `- 脚手架目录已由 Study Studio 创建（里面可能有空白的 manifest.json 与占位 index.html）。请直接覆盖 / 补全这两个文件；manifest.id 必须保持为 ${pluginId}，不要另建目录或改 id。`
    : `- 请自行创建目录 ${pluginDir}（把 <plugin-id> 换成你选定的 kebab-case id，并保证 manifest.id 与目录名一致）。`;

  return [
    '# 任务：用 DSH 为 Study Studio 现造一个「保存即热加载」的工作台插件',
    '',
    '你是运行在用户本机的 DeepSeek Harness (DSH)。请直接动手，把下面这个想法做成一个真正可用的 Study Studio 用户插件，而不是只给方案或代码片段。',
    '',
    '## 1. 用户想造的小工具',
    idea,
    '',
    '## 2. 用户此刻的学习上下文',
    `- ${describeActiveContext(activeContext)}`,
    '- 原始上下文（随后续学习进度变化）：',
    '~~~json',
    contextJson,
    '~~~',
    '',
    '## 3. 交付位置与零编译热加载约定',
    `- Study Studio 数据目录：${dataDir}`,
    `- 目标插件目录：${pluginDir}`,
    dirInstruction,
    '- 只需落盘两个 UTF-8 文件：manifest.json 与 index.html。不要运行 npm install、打包或重启 Study Studio。',
    `- Study Studio 在监听 ${joinFsPath(dataDir, 'plugins')}，文件保存后会自动扫描并热加载该插件，无需手动注册。`,
    '- 不要改动该插件目录以外的任何文件或用户数据。',
    '',
    '### manifest.json（字段必须与 Study Studio 契约一致）',
    '~~~json',
    manifestExample,
    '~~~',
    '- id 必须与目录名一致，只能包含小写字母、数字、连字符；name / description 用简洁中文。',
    '- entryType 固定为 html-widget，htmlFile 固定为 index.html，category 固定为 user。',
    '- 可用 icon：bookmark、languages、code、notebook、globe、sparkles、checklist、layers、bot、puzzle、terminal、clock、video、file-text。',
    '- slots 可从 sidebar、workshop-card、player-toolbar、reader-toolbar、task-action、importer、ai-drawer 中选择（建议保留 sidebar 与 workshop-card）。',
    '',
    '### index.html（单文件、零构建、离线可用）',
    '- 内联 CSS 与原生 JavaScript（可用内联 SVG），不依赖 npm、CDN、打包器或本地服务器；断网也能正常打开。',
    '- 页面运行在沙箱 iframe 中：没有 Node / Electron / require 权限，不要尝试读写本地文件。',
    '- 宽度自适应 320px ~ 760px（会出现在侧栏或工坊的窄容器里），高度撑满，不允许横向滚动条。',
    `- 持久化用 localStorage，键名加插件 id 前缀（例如 "${pluginId}:state"）。`,
    '- 把用户想法中的核心功能做完整、可直接上手：内置示例数据或一键载入示例，操作有即时反馈，空状态友好。',
    '',
    '## 4. 主题与上下文注入协议（必须实现，插件才能自动融入纯黑 / 浅色主题）',
    "Study Studio 会在 iframe 加载完成后、主题或外观切换时、以及学习上下文变化时，调用 iframe.contentWindow.postMessage(message, '*') 发送以下消息（父窗口 → 插件页面）：",
    '1. { "type": "study-studio:theme", "theme": "ink" | "paper", "variables": { "--surface-solid": "...", "--ink-primary": "...", ... } }',
    '2. { "type": "study-studio:context", "activeContext": { ... } }',
    '',
    '注入的 CSS 变量名（以实际收到的键为准；未注入时使用下方兜底值）：',
    STUDY_PLUGIN_THEME_VARIABLES.join('、'),
    '',
    '含义：--surface-solid 是卡片 / 面板的实心底色，--surface-base 是页面底色，--surface-elevated / --surface-subtle 是浮层与轻底，--ink-primary / --ink-secondary / --ink-muted 是三级文字，--accent-primary 是强调色，--accent-soft 是强调色浅底，--accent-success 是成功色，--border-subtle / --border-strong 是边框，--m3-danger 是危险色，--radius-card 是圆角，--font-sans 是字体。',
    '',
    'activeContext 结构（除 activeNav、updatedAt 外均可缺省；插件必须对缺省字段做防御）：',
    '~~~json',
    '{',
    '  "activeNav": "plan | video | study | mistakes | custom:xxx | plugin:xxx",',
    '  "activeTask": { "date": "YYYY-MM-DD", "blockId": "…", "title": "…", "subtitle": "…" },',
    '  "activeLesson": { "source": "local | bilibili", "id": "…", "title": "…", "url": "…", "currentSec": 123, "durationSec": 900 },',
    '  "activePdf": { "bookId": "…", "title": "…", "page": 12 },',
    '  "updatedAt": "ISO 时间"',
    '}',
    '~~~',
    '',
    '请把下面这段接入 index.html（可按需改写，但消息类型与变量名必须一致）：',
    '~~~html',
    '<style>',
    '  :root {',
    '    --surface-solid: #141519;',
    '    --surface-base: #050507;',
    '    --surface-subtle: rgba(255, 255, 255, 0.055);',
    '    --ink-primary: #F7F7F9;',
    '    --ink-secondary: #A1A3AC;',
    '    --ink-muted: #7C7F88;',
    '    --accent-primary: #6B9BF5;',
    '    --accent-soft: rgba(107, 155, 245, 0.14);',
    '    --border-subtle: rgba(255, 255, 255, 0.075);',
    '    --border-strong: rgba(255, 255, 255, 0.14);',
    '    --m3-danger: #DF816D;',
    '    --radius-card: 18px;',
    "    --font-sans: 'Segoe UI Variable Text', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', sans-serif;",
    '  }',
    '  html, body { height: 100%; margin: 0; background: var(--surface-base); color: var(--ink-primary); font-family: var(--font-sans); }',
    '</style>',
    '<script>',
    '  (function () {',
    '    var latestContext = null;',
    '    function applyTheme(payload) {',
    '      var vars = (payload && payload.variables) || {};',
    '      Object.keys(vars).forEach(function (key) {',
    "        if (key.indexOf('--') === 0) document.documentElement.style.setProperty(key, vars[key]);",
    '      });',
    "      document.documentElement.dataset.theme = (payload && payload.theme) || 'ink';",
    '    }',
    "    window.addEventListener('message', function (event) {",
    '      var data = event.data;',
    "      if (!data || typeof data !== 'object') return;",
    "      if (data.type === 'study-studio:theme') applyTheme(data);",
    "      if (data.type === 'study-studio:context') {",
    '        latestContext = data.activeContext || null;',
    "        if (typeof window.updateFromContext === 'function') window.updateFromContext(latestContext);",
    '      }',
    '    });',
    '    window.studyPlugin = { get context() { return latestContext; } };',
    "    window.parent.postMessage({ type: 'study-studio:ready' }, '*');",
    '  })();',
    '</script>',
    '~~~',
    "- 插件也可以在需要时再次向父窗口发送 { type: 'study-studio:ready' }，父窗口会重新推送主题与上下文。",
    '- 所有卡片、按钮与文字都必须使用这些 CSS 变量（或基于它们的 color-mix），禁止硬编码纯白 / 纯黑底色，保证深色与浅色主题都清晰可读。',
    '',
    '## 5. 如果这个想法确实超出单文件 HTML 的能力',
    '- 仅当确实必须改源码模块（例如需要调用 Electron 主进程新能力、读写本地文件、新增原生视图）时才改源码，并先向用户说明原因。',
    `- 项目目录：${projectDir}`,
    '- 动手前先阅读：',
    `  - ${joinFsPath(projectDir, 'AGENTS.md')}（架构铁律、零件索引与校验命令）`,
    `  - ${joinFsPath(projectDir, 'src', 'core', 'pluginRegistry.ts')}（插件注册表、插槽过滤与启用规则）`,
    '- 渲染进程（src/）禁止直接 import Node 的 fs；新增本地能力按 src/types/ipc.ts → electron/preload.ts → electron/main.ts 三步同步。',
    '- 改动完成后必须运行 npm run typecheck 与 npm run build 并保证零报错；能用上面的单文件用户插件方式交付时优先用它。',
    '',
    '## 6. 完成标准（逐项自检）',
    `- [ ] ${pluginDir} 下 manifest.json 与 index.html 已写入，manifest.id 与目录名一致，JSON 合法。`,
    '- [ ] index.html 单文件离线可直接运行，无外部构建依赖，控制台无报错。',
    '- [ ] 用户想法的核心交互完整可用，并带有示例数据 / 空状态 / 即时反馈。',
    '- [ ] 已监听 study-studio:theme 与 study-studio:context，并发送过 study-studio:ready；深 / 浅主题均清晰可读。',
    '- [ ] 未改动插件目录以外的任何用户数据或源码文件（除非确实走了第 5 节的源码方案）。',
    '- [ ] 完成后用 2~3 句话汇报：插件名称、怎么用、文件写在哪里；不要粘贴整份 index.html。',
  ].join('\n');
}

export interface DshDailyReviewPromptParams {
  dataDir: string;
  projectDir?: string;
  activeContext: ActiveStudyContextState;
  /** 时间戳笔记（可选；未提供时提示词会让 DSH 只读 data/progress.json） */
  notes?: VideoNote[];
  /** 错题 / 难点（可选；未提供时提示词会让 DSH 只读 data/mistakes.json） */
  mistakes?: MistakeItem[];
  /** 今日专注秒数（可选） */
  focusSec?: number;
  /** 今日日期 YYYY-MM-DD；缺省取本地今天 */
  today?: string;
}

function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localDateOfIso(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return localDateKey(parsed);
}

function buildNotesBlock(notes: VideoNote[] | undefined, today: string, dataDir: string): string {
  const progressPath = joinFsPath(dataDir, 'progress.json');
  if (!notes) {
    return `- 宿主未随附笔记列表。请只读 ${progressPath}，取其中 notes 数组里 createdAt 落在 ${today}（本地日期）的条目；如果没有或文件不存在，就如实写「今日暂无时间戳笔记」。`;
  }
  const todays = notes
    .filter((note) => localDateOfIso(note.createdAt) === today)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  let picked = todays;
  let heading = '今日笔记：';
  if (picked.length === 0) {
    picked = [...notes]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 8);
    heading = '今日暂无新笔记；以下为最近 8 条（供参考，不要当作今天记的）：';
  }
  if (picked.length === 0) return '- 今日暂无时间戳笔记，错题库之外也没有历史笔记。';
  const lines = picked.map((note) => {
    const src = note.source === 'bilibili' ? 'B 站' : note.source === 'local' ? '本地' : '';
    const where = note.lessonTitle || note.videoId || '未命名课程';
    const text = collapseWhitespace(note.text) || '（空笔记）';
    return `- [${formatTimestampSec(note.timestampSec)}]${src ? `（${src}）` : ''} ${where}：${text}`;
  });
  return `${heading}\n${lines.join('\n')}`;
}

function buildMistakesBlock(mistakes: MistakeItem[] | undefined, dataDir: string): string {
  const mistakesPath = joinFsPath(dataDir, 'mistakes.json');
  if (!mistakes) {
    return `- 宿主未随附错题列表。请只读 ${mistakesPath}（若存在），优先选取未掌握（mastered=false）的条目；没有或文件不存在就写「暂无错题记录」。`;
  }
  const unmastered = mistakes
    .filter((item) => !item.mastered)
    .sort((a, b) => (a.nextReviewDate || '').localeCompare(b.nextReviewDate || ''));
  const picked = (unmastered.length > 0 ? unmastered : mistakes).slice(0, 12);
  if (picked.length === 0) return '- 暂无错题记录。';
  return picked
    .map((item) => {
      const tags = item.tags && item.tags.length > 0 ? `；标签：${item.tags.join('、')}` : '';
      const note = item.note ? `；我的笔记 / 错因：${collapseWhitespace(item.note)}` : '；未填写错因笔记';
      return `- ${item.mastered ? '[已掌握]' : '[未掌握]'} ${item.title}（${item.unitLabel || item.category}｜${item.source || '其他'}｜已复习 ${item.reviewCount} 次｜下次复习 ${item.nextReviewDate || '未安排'}）${note}${tags}`;
    })
    .join('\n');
}

/**
 * 生成「让 DSH 根据今日学习上下文、时间戳笔记和错题生成今日复盘」的提示词。
 * 若宿主未提供 notes / mistakes，提示词会明确要求 DSH 只读对应的 data 文件。
 */
export function buildDshDailyReviewPrompt(params: DshDailyReviewPromptParams): string {
  const { dataDir, projectDir, activeContext } = params;
  const today = params.today?.trim() || localDateKey(new Date());
  const focusBlock =
    typeof params.focusSec === 'number' && Number.isFinite(params.focusSec)
      ? `约 ${Math.max(0, Math.round(params.focusSec / 60))} 分钟（${Math.round(params.focusSec)} 秒）`
      : `未随附；如需请只读 ${joinFsPath(dataDir, 'progress.json')} 的 dailyFocusSec["${today}"]（单位：秒）`;
  const contextJson = JSON.stringify(activeContext ?? null, null, 2);
  const notesBlock = buildNotesBlock(params.notes, today, dataDir);
  const mistakesBlock = buildMistakesBlock(params.mistakes, dataDir);

  return [
    '# 任务：请根据我今天的真实学习记录，生成一份 Study Studio 今日复盘',
    '',
    '你是运行在用户本机的 DeepSeek Harness (DSH)。请只基于下面给出的信息（以及你被允许只读的 data 文件）来复盘；信息不足时明确写「信息不足」，不要编造。全文用中文，克制、具体、可执行，总字数控制在 600 字以内。',
    '',
    '## 已知信息',
    `- 日期：${today}`,
    `- 当前学习上下文：${describeActiveContext(activeContext)}`,
    `- 今日专注时长：${focusBlock}`,
    `- 数据目录：${dataDir}`,
    `- 可只读补充（不要修改任何文件）：${joinFsPath(dataDir, 'progress.json')}（时间戳笔记、视频进度、PDF 页码、每日专注秒数）、${joinFsPath(dataDir, 'mistakes.json')}（错题 / 生词 / 难点）、${joinFsPath(dataDir, 'schedule.json')}（今日任务与完成情况）、${joinFsPath(dataDir, 'config.json')}（学习场景与目标）。`,
    ...(projectDir ? [`- 项目目录（仅当需要了解软件功能时参考，不要改代码）：${projectDir}`] : []),
    '',
    '### 此刻上下文 JSON',
    '~~~json',
    contextJson,
    '~~~',
    '',
    '### 今日时间戳笔记',
    notesBlock,
    '',
    '### 错题与难点（优先未掌握）',
    mistakesBlock,
    '',
    '## 输出格式（Markdown，严格按以下 5 节）',
    '### 1. 今日概览',
    '2~3 句话：今天实际学了什么、投入如何、完成度怎样。',
    '### 2. 真正带走的收获',
    '最多 3 条，尽量引用具体的视频秒数、章节或错题。',
    '### 3. 卡点与错因',
    '指出最值得处理的一个卡点或一类错题，并说明可能的原因；没有足够信息就写「信息不足」。',
    '### 4. 明日 3 个最小行动',
    '每条不超过 30 字、动词开头、今天就能开始；优先对应未掌握错题与下次复习日期。',
    '### 5. 建议补记的时间戳笔记',
    '给 1~3 条可复制进放映室的 [mm:ss] 笔记草稿；如果不知道具体秒数，请写「[时间点待补]」并说明对应知识点。',
    '',
    '只输出复盘正文，不要输出额外寒暄，不要修改任何文件。',
  ].join('\n');
}
