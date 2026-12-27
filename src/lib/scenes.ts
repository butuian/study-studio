/**
 * ============================================================================
 * [PART P10b · Universal Multi-Scenario Study Presets]  src/lib/scenes.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 定义 5 套通用学习场景（语言学习 / 技能编程 / 考试考证 / 阅读科研 / 通用自驱），
 *      让 Study Studio 动态适配不同学习领域的文案、默认栏目与示例计划；
 *   2. 提供常用在线学习网页工具一键预设（词典 / Anki / 白板 / 笔记 / 论文检索），
 *      用户点「+ 添加栏目」即可将其变成侧边栏常驻工作区。
 * 改造指南：往 STUDY_SCENES 追加新场景或往 WEB_TOOL_PRESETS 追加常用工具即可立即生效。
 * ============================================================================
 */

import type { CustomTabIconId, CustomTabItem, StudySceneId, TaskBlockType } from '../types/studio';

export interface SceneMeta {
  id: StudySceneId;
  name: string;
  tagline: string;
  defaultWorkspaceName: string;
  defaultGoalTitle: string;
  navLabels: {
    today: string;
    video: string;
    study: string;
    resources: string;
    roadmap: string;
    mistakes: string;
  };
  blockLabels: Record<TaskBlockType, { label: string; actionLabel: string }>;
  reviewPageTitle: string;
  reviewEmptyHint: string;
  recommendedTabs: Array<Omit<CustomTabItem, 'id'>>;
}

export const STUDY_SCENES: Record<StudySceneId, SceneMeta> = {
  general: {
    id: 'general',
    name: '通用自驱学习',
    tagline: '适合跨学科自学、副业技能、个人成长与日常计划管理',
    defaultWorkspaceName: 'Study Studio',
    defaultGoalTitle: '阶段目标',
    navLabels: {
      today: '今日',
      video: '放映室',
      study: '资料与文档',
      resources: '搜索与网盘',
      roadmap: '排期',
      mistakes: '复盘库',
    },
    blockLabels: {
      lecture: { label: '输入学习', actionLabel: '进入放映室' },
      exercise: { label: '实践练习', actionLabel: '打开资料' },
      drill: { label: '巩固输出', actionLabel: '开始巩固' },
      review: { label: '复盘总结', actionLabel: '开始复盘' },
    },
    reviewPageTitle: '知识复盘与难点库',
    reviewEmptyHint: '把学习中遇到的难点、灵感或截屏收藏在这里，按 3 → 7 → 14 天节奏自动提醒回顾。',
    recommendedTabs: [
      { title: '灵感与笔记板', kind: 'board', icon: 'notebook', description: '随时记录学习摘录、想法与待办清单' },
      { title: 'Excalidraw 白板', kind: 'web', icon: 'layers', url: 'https://excalidraw.com', description: '画思维导图与知识框架' },
    ],
  },
  language: {
    id: 'language',
    name: '语言学习',
    tagline: '英语 / 日语 / 雅思托福 / 听说读写与生词句型积累',
    defaultWorkspaceName: 'Language Studio',
    defaultGoalTitle: '语言里程碑',
    navLabels: {
      today: '今日',
      video: '视听放映室',
      study: '精读材料',
      resources: '搜索与网盘',
      roadmap: '计划',
      mistakes: '生词与句型',
    },
    blockLabels: {
      lecture: { label: '视听输入', actionLabel: '进入视听' },
      exercise: { label: '精读跟读', actionLabel: '打开精读' },
      drill: { label: '词句输出', actionLabel: '词句巩固' },
      review: { label: '艾宾浩斯复盘', actionLabel: '复习生词' },
    },
    reviewPageTitle: '生词、长难句与表达复盘库',
    reviewEmptyHint: '在精读材料或视频里遇到地道表达、生词和长难句，一键截屏问 AI 并按遗忘曲线自动安排复习。',
    recommendedTabs: [
      { title: '词句速记板', kind: 'board', icon: 'languages', description: '高频词汇、地道句型、口语语料卡片' },
      { title: '剑桥词典', kind: 'web', icon: 'globe', url: 'https://dictionary.cambridge.org/zhs/', description: '英英/双语权威释义与例句' },
    ],
  },
  skill: {
    id: 'skill',
    name: '技能与编程实战',
    tagline: '编程开发 / 设计剪辑 / 数据分析 / 项目制学习',
    defaultWorkspaceName: 'Dev & Skill Studio',
    defaultGoalTitle: '项目交付',
    navLabels: {
      today: '今日',
      video: '教程放映室',
      study: '文档手册',
      resources: '搜索与网盘',
      roadmap: '路线图',
      mistakes: '踩坑笔记',
    },
    blockLabels: {
      lecture: { label: '原理教程', actionLabel: '看教程' },
      exercise: { label: '动手实战', actionLabel: '看文档' },
      drill: { label: '项目打磨', actionLabel: '去实战' },
      review: { label: '复盘重构', actionLabel: '查笔记' },
    },
    reviewPageTitle: '踩坑记录与代码片段复盘库',
    reviewEmptyHint: '记录报错排查、关键命令与最佳实践，遇问题随时让右侧 AI 助手帮你 Debug 或写示例。',
    recommendedTabs: [
      { title: '项目任务看板', kind: 'board', icon: 'code', description: '拆解实战里程碑、灵感与代码备忘' },
      { title: 'MDN / 文档查词', kind: 'web', icon: 'globe', url: 'https://developer.mozilla.org/zh-CN/', description: '常用开发文档速查' },
    ],
  },
  exam: {
    id: 'exam',
    name: '考试与考证冲刺',
    tagline: '考研 / 公考 / CPA / CFA / 法考 / 期末高分通关',
    defaultWorkspaceName: 'Exam Studio',
    defaultGoalTitle: '目标考试',
    navLabels: {
      today: '今日',
      video: '放映室',
      study: '讲义与习题',
      resources: '搜索与网盘',
      roadmap: '排期',
      mistakes: '错题本',
    },
    blockLabels: {
      lecture: { label: '听课输入', actionLabel: '进入放映室' },
      exercise: { label: '配套习题', actionLabel: '做习题' },
      drill: { label: '专题刷题', actionLabel: '刷专题' },
      review: { label: '错题复盘', actionLabel: '去复盘' },
    },
    reviewPageTitle: '错题复盘库',
    reviewEmptyHint: '在「讲义与习题」框选截题问 AI 会自动收入这里，按 3 → 7 → 14 天艾宾浩斯节奏提醒二刷。',
    recommendedTabs: [
      { title: '高频考点速记', kind: 'board', icon: 'checklist', description: '考前背诵清单、易混概念与公式备忘' },
    ],
  },
  research: {
    id: 'research',
    name: '阅读与学术科研',
    tagline: '论文精读 / 文献综述 / 专业书精读 / 写作输出',
    defaultWorkspaceName: 'Research Studio',
    defaultGoalTitle: '论文/成稿',
    navLabels: {
      today: '今日',
      video: '讲座放映室',
      study: '文献书库',
      resources: '搜索与网盘',
      roadmap: '进度',
      mistakes: '摘录与灵感',
    },
    blockLabels: {
      lecture: { label: '讲座/泛读', actionLabel: '看讲座' },
      exercise: { label: '文献精读', actionLabel: '读文献' },
      drill: { label: '批注写作', actionLabel: '整理笔记' },
      review: { label: '综述复盘', actionLabel: '回看摘录' },
    },
    reviewPageTitle: '文献摘录、研究问题与灵感库',
    reviewEmptyHint: '在双栏 PDF 文献阅读器里截取图表或核心段落，发给 AI 提炼论点并归档到此处。',
    recommendedTabs: [
      { title: '论文大纲与灵感', kind: 'board', icon: 'sparkles', description: '研究假设、数据来源与写作大纲卡片' },
      { title: 'Google Scholar', kind: 'web', icon: 'globe', url: 'https://scholar.google.com', description: '学术文献检索' },
    ],
  },
};

export const SCENE_LIST: SceneMeta[] = [
  STUDY_SCENES.general,
  STUDY_SCENES.language,
  STUDY_SCENES.skill,
  STUDY_SCENES.exam,
  STUDY_SCENES.research,
];

export const WEB_TOOL_PRESETS: Array<{
  title: string;
  url: string;
  icon: CustomTabIconId;
  desc: string;
}> = [
  { title: '剑桥词典', url: 'https://dictionary.cambridge.org/zhs/', icon: 'languages', desc: '语言查词与双语例句' },
  { title: 'AnkiWeb 闪卡', url: 'https://ankiweb.net/', icon: 'layers', desc: '在线间隔重复记忆卡' },
  { title: '多邻国', url: 'https://www.duolingo.cn/', icon: 'languages', desc: '趣味外语每日练习' },
  { title: 'Excalidraw 白板', url: 'https://excalidraw.com/', icon: 'sparkles', desc: '手绘感架构图与草稿白板' },
  { title: 'B 站学习区', url: 'https://www.bilibili.com/', icon: 'globe', desc: '在线公开课与技能视频' },
  { title: '飞书文档', url: 'https://www.feishu.cn/drive/home/', icon: 'notebook', desc: '云端知识库与协作文档' },
  { title: 'Notion', url: 'https://www.notion.so/', icon: 'notebook', desc: '个人数字花园与数据库' },
  { title: 'GitHub', url: 'https://github.com/', icon: 'code', desc: '开源代码与学习仓库' },
];

export function getSceneMeta(scene?: StudySceneId): SceneMeta {
  return STUDY_SCENES[scene ?? 'general'] ?? STUDY_SCENES.general;
}
