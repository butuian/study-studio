/**
 * ============================================================================
 * [PART P25 · Builtin Plugin Manifests]  src/plugins/builtinPlugins.ts
 * ----------------------------------------------------------------------------
 * 职责：集中定义 Study Studio v2.0 随客户端分发的 5 个官方内置插件清单，并
 *       提供幂等的注册函数把它们写入全局 pluginRegistry。
 * 约束：
 *   - 内置插件只声明清单（manifest），具体 UI 与核心视图由宿主按 id 挂载；
 *   - `dsh-bridge` 是 DeepSeek Harness 专属联动引擎，**默认关闭**：
 *     未启用时零端口占用、零界面打扰，非 DSH 用户日常完全无感。
 * 改造指南：新增官方插件只需往 BUILTIN_PLUGIN_MANIFESTS 追加一项，
 *   然后在 `npm run build` 前确认宿主已有对应视图即可。
 * ============================================================================
 */

import { pluginRegistry } from '../core/pluginRegistry';
import type { StudyPluginManifest } from '../types/plugin';
import type { AppLanguage } from '../types/studio';
import { getCurrentLanguage } from '../lib/langState';

const BUILTIN_PLUGIN_EN_OVERRIDES: Record<
  string,
  Pick<StudyPluginManifest, 'name' | 'description' | 'sidebarTitle' | 'tags'>
> = {
  'custom-boards': {
    name: 'Custom Note Boards',
    description:
      'Pin lightweight checklist & snippet boards right in the sidebar. Add, check off, and organize everything locally.',
    sidebarTitle: 'Boards',
    tags: ['Notes', 'Checklists', 'Local'],
  },
  'web-embeds': {
    name: 'Pinned Web Tools',
    description:
      'Keep Cambridge Dictionary, AnkiWeb, Excalidraw, or GitHub pinned in your sidebar with persistent keep-alive state.',
    sidebarTitle: 'Web Tools',
    tags: ['Dictionary', 'Anki', 'Keep-Alive'],
  },
  'ai-assistant': {
    name: 'Universal AI Companion',
    description:
      'Use any OpenAI-compatible API key, local Ollama, or embedded web AI. Snip problems, chat, and apply study plans directly.',
    sidebarTitle: 'AI Companion',
    tags: ['OpenAI-Compatible', 'Local AI', 'Web AI'],
  },
  'ai-memory': {
    name: 'AI Study Memory',
    description:
      'Persist your study profile, weak points, and explanation preferences locally in data/ai-memory.json, and inject only relevant token-budgeted context into AI.',
    sidebarTitle: 'AI Memory',
    tags: ['Memory', 'Local JSON', 'Optional'],
  },
  'timestamp-notes': {
    name: 'Cinema Timestamp Notes',
    description:
      'Capture second-accurate notes while watching lectures, click to jump back instantly, or send to AI for review.',
    sidebarTitle: 'Timestamps',
    tags: ['Timestamps', 'Cinema', 'Review'],
  },
  'dsh-bridge': {
    name: 'DeepSeek Harness',
    description:
      'Optional local desktop bridge for DeepSeek Harness. Completely silent with zero open ports when disabled.',
    sidebarTitle: 'DSH Chat',
    tags: ['Optional', 'Local Bridge'],
  },
};

export function getLocalizedPluginManifest(
  manifest: StudyPluginManifest,
  lang: AppLanguage = getCurrentLanguage(),
): StudyPluginManifest {
  if (lang !== 'en') return manifest;
  const ov = BUILTIN_PLUGIN_EN_OVERRIDES[manifest.id];
  if (!ov) return manifest;
  return { ...manifest, ...ov };
}

export const BUILTIN_PLUGIN_MANIFESTS: StudyPluginManifest[] = [
  {
    id: 'custom-boards',
    name: '自由笔记清单板',
    version: '2.0.0',
    description:
      '把学习清单、词句卡片与灵感自由钉在侧边栏：像便签一样随手添加、勾选完成，数据全部保存在本机。',
    author: 'Study Studio',
    builtin: true,
    defaultEnabled: true,
    category: 'learning-tool',
    slots: ['sidebar', 'workshop-card'],
    icon: 'notebook',
    sidebarTitle: '笔记板',
    keepAlive: true,
    entryType: 'board',
    tags: ['笔记', '清单', '本地'],
  },
  {
    id: 'web-embeds',
    name: '常驻网页工具栏',
    version: '2.0.0',
    description:
      '把剑桥词典、DeepL、AnkiWeb、GitHub 等常用学习网页固定在侧边栏，切换页面保持后台常驻不重载。',
    author: 'Study Studio',
    builtin: true,
    defaultEnabled: true,
    category: 'learning-tool',
    slots: ['sidebar', 'workshop-card'],
    icon: 'globe',
    sidebarTitle: '常驻网页',
    keepAlive: true,
    entryType: 'web',
    tags: ['词典', 'Anki', '常驻网页'],
  },
  {
    id: 'ai-assistant',
    name: '通用 AI 伴学抽屉',
    version: '2.0.0',
    description:
      '可切换豆包 / DeepSeek 等免 Key 网页版，或任意 OpenAI 兼容 API；支持截题问 AI、上传计划与一键应用学习计划。',
    author: 'Study Studio',
    builtin: true,
    defaultEnabled: true,
    category: 'ai-bridge',
    slots: ['ai-drawer', 'workshop-card'],
    icon: 'bot',
    sidebarTitle: 'AI 伴学',
    entryType: 'builtin',
    tags: ['豆包', 'DeepSeek', 'OpenAI 兼容'],
  },
  {
    id: 'ai-memory',
    name: 'AI 伴学记忆',
    version: '2.0.0',
    description:
      '把你的学习画像、易错薄弱点、讲解偏好与长期目标单独保存在本机，按相关度与字数预算轻量注入 AI 对话与笔记写作；随时可编辑、置顶或关闭。',
    author: 'Study Studio',
    builtin: true,
    defaultEnabled: true,
    category: 'ai-bridge',
    slots: ['ai-drawer', 'workshop-card'],
    icon: 'brain',
    sidebarTitle: 'AI 记忆',
    entryType: 'builtin',
    tags: ['长期记忆', '学习画像', '可开关'],
  },
  {
    id: 'timestamp-notes',
    name: '放映室时间戳笔记',
    version: '2.0.0',
    description:
      '可选扩展：在放映室看到关键处记下带秒数的碎片笔记，默认关闭以保持看课界面简洁，需要时可在此开启。',
    author: 'Study Studio',
    builtin: true,
    defaultEnabled: false,
    category: 'core-extension',
    slots: ['player-toolbar', 'workshop-card'],
    icon: 'clock',
    entryType: 'builtin',
    tags: ['时间戳', '放映室', '可选'],
  },
  {
    id: 'dsh-bridge',
    name: 'DeepSeek Harness',
    version: '2.1.0',
    description:
      '直连本机 DeepSeek Harness 桌面版：在侧边栏无缝嵌入原生对话栏，划词、截题、任务与笔记一键直接提问调用，自动同步学习上下文。关闭时完全静默零端口占用。',
    author: 'Study Studio',
    builtin: true,
    defaultEnabled: false,
    category: 'ai-bridge',
    slots: ['sidebar', 'ai-drawer', 'workshop-card'],
    icon: 'sparkles',
    sidebarTitle: 'DSH 对话',
    entryType: 'builtin',
    tags: ['原生对话', '自动直连', '上下文同步'],
  },
];

/**
 * 把官方内置插件注册进全局 pluginRegistry（幂等：已注册的同名 id 会被跳过，
 * 不会重复触发订阅者通知）。宿主应在启动早期调用一次；WorkshopModal 等组件
 * 也会兜底调用，保证清单始终可用。
 */
export function registerBuiltinPlugins(): void {
  for (const manifest of BUILTIN_PLUGIN_MANIFESTS) {
    if (pluginRegistry.getDefinition(manifest.id)) continue;
    pluginRegistry.registerBuiltin({ manifest });
  }
}

/** 按 id 查询官方内置插件清单（未找到返回 undefined） */
export function getBuiltinPluginManifest(pluginId: string): StudyPluginManifest | undefined {
  return BUILTIN_PLUGIN_MANIFESTS.find((manifest) => manifest.id === pluginId);
}
