/**
 * ============================================================================
 * [PART P10b · Universal Multi-Scenario Study Presets]  src/lib/scenes.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 定义 5 套通用学习场景（中 / 英独立地道文案），动态适配不同学习领域的
 *      导航标签、块类型文案、复盘库提示与推荐栏目；
 *   2. 提供常用在线学习网页工具一键预设（中 / 英独立预设）。
 * ============================================================================
 */

import type {
  AppLanguage,
  CustomTabIconId,
  CustomTabItem,
  StudySceneId,
  TaskBlockType,
} from '../types/studio';
import { getCurrentLanguage } from './langState';

export interface SceneMeta {
  id: StudySceneId;
  name: string;
  tagline: string;
  defaultWorkspaceName: string;
  defaultGoalTitle: string;
  navLabels: {
    plan: string;
    notes: string;
    video: string;
    study: string;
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
      plan: '计划',
      notes: '笔记',
      video: '放映室',
      study: '资料与文档',
      mistakes: '复盘库',
    },
    blockLabels: {
      lecture: { label: '输入学习', actionLabel: '进入放映室' },
      exercise: { label: '实践练习', actionLabel: '打开资料' },
      drill: { label: '巩固输出', actionLabel: '开始巩固' },
      review: { label: '复盘总结', actionLabel: '开始复盘' },
    },
    reviewPageTitle: '知识复盘与难点库',
    reviewEmptyHint: '把学习中遇到的难点、AI 答疑或笔记 Toggle 折叠卡收进这里，按 FSRS 智能遗忘曲线动态排期复习。',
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
      plan: '计划',
      notes: '语料笔记',
      video: '视听放映室',
      study: '精读材料',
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
      plan: '计划',
      notes: '技术笔记',
      video: '教程放映室',
      study: '文档手册',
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
      plan: '计划',
      notes: '考点笔记',
      video: '放映室',
      study: '讲义与习题',
      mistakes: '错题本',
    },
    blockLabels: {
      lecture: { label: '听课输入', actionLabel: '进入放映室' },
      exercise: { label: '配套习题', actionLabel: '做习题' },
      drill: { label: '专题刷题', actionLabel: '刷专题' },
      review: { label: '错题复盘', actionLabel: '去复盘' },
    },
    reviewPageTitle: '错题复盘库',
    reviewEmptyHint: '在「讲义与习题」框选截题问 AI 或从笔记同步 Toggle 回忆卡，按 FSRS 智能遗忘曲线动态安排二刷。',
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
      plan: '计划',
      notes: '研究笔记',
      video: '讲座放映室',
      study: '文献书库',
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

export const STUDY_SCENES_EN: Record<StudySceneId, SceneMeta> = {
  general: {
    id: 'general',
    name: 'Self-Study',
    tagline: 'Cross-disciplinary learning, personal projects, and daily focus plans',
    defaultWorkspaceName: 'Study Studio',
    defaultGoalTitle: 'Milestone',
    navLabels: {
      plan: 'Plan',
      notes: 'Notes',
      video: 'Cinema',
      study: 'Docs & PDF',
      mistakes: 'Review',
    },
    blockLabels: {
      lecture: { label: 'Lecture', actionLabel: 'Open Cinema' },
      exercise: { label: 'Practice', actionLabel: 'Open Docs' },
      drill: { label: 'Drill', actionLabel: 'Start Drill' },
      review: { label: 'Review', actionLabel: 'Start Review' },
    },
    reviewPageTitle: 'Review & Knowledge Bank',
    reviewEmptyHint:
      'Collect tricky concepts, AI Q&A takeaways, or Toggle recall cards here and review them with dynamic FSRS spaced repetition.',
    recommendedTabs: [
      { title: 'Scratchpad Board', kind: 'board', icon: 'notebook', description: 'Quick ideas, excerpts, and study checklists' },
      { title: 'Excalidraw', kind: 'web', icon: 'layers', url: 'https://excalidraw.com', description: 'Visual diagrams and mind maps' },
    ],
  },
  language: {
    id: 'language',
    name: 'Languages',
    tagline: 'IELTS / TOEFL / Japanese / Listening, reading & vocabulary bank',
    defaultWorkspaceName: 'Language Studio',
    defaultGoalTitle: 'Fluency Goal',
    navLabels: {
      plan: 'Plan',
      notes: 'Corpus Notes',
      video: 'Listening',
      study: 'Reading',
      mistakes: 'Vocab Bank',
    },
    blockLabels: {
      lecture: { label: 'Listening', actionLabel: 'Watch & Listen' },
      exercise: { label: 'Reading', actionLabel: 'Open Reader' },
      drill: { label: 'Output', actionLabel: 'Practice' },
      review: { label: 'Spaced Review', actionLabel: 'Review Vocab' },
    },
    reviewPageTitle: 'Vocabulary & Expressions Bank',
    reviewEmptyHint:
      'Capture unfamiliar phrases or idioms from videos and PDFs, ask AI for nuance, and review them on an Ebbinghaus curve.',
    recommendedTabs: [
      { title: 'Phrase Cards', kind: 'board', icon: 'languages', description: 'High-frequency words, idioms, and speaking cues' },
      { title: 'Cambridge Dict', kind: 'web', icon: 'globe', url: 'https://dictionary.cambridge.org/', description: 'Authoritative definitions and usage examples' },
    ],
  },
  skill: {
    id: 'skill',
    name: 'Dev & Skills',
    tagline: 'Software engineering, design, data science & project-based learning',
    defaultWorkspaceName: 'Dev & Skill Studio',
    defaultGoalTitle: 'Project Ship',
    navLabels: {
      plan: 'Plan',
      notes: 'Tech Notes',
      video: 'Tutorials',
      study: 'Manuals',
      mistakes: 'Debug Log',
    },
    blockLabels: {
      lecture: { label: 'Tutorial', actionLabel: 'Watch Tutorial' },
      exercise: { label: 'Hands-on', actionLabel: 'Read Docs' },
      drill: { label: 'Build', actionLabel: 'Start Build' },
      review: { label: 'Refactor', actionLabel: 'Review Log' },
    },
    reviewPageTitle: 'Debug Log & Code Snippets',
    reviewEmptyHint:
      'Save root causes, tricky CLI flags, and architecture takeaways. Ask the AI drawer anytime to debug or draft examples.',
    recommendedTabs: [
      { title: 'Sprint Board', kind: 'board', icon: 'code', description: 'Break down milestones, tasks, and snippets' },
      { title: 'MDN Docs', kind: 'web', icon: 'globe', url: 'https://developer.mozilla.org/en-US/', description: 'Fast web & API reference' },
    ],
  },
  exam: {
    id: 'exam',
    name: 'Exam Prep',
    tagline: 'Grad entrance exams, CPA, CFA, bar exams & university finals',
    defaultWorkspaceName: 'Exam Studio',
    defaultGoalTitle: 'Exam Day',
    navLabels: {
      plan: 'Plan',
      notes: 'Study Notes',
      video: 'Cinema',
      study: 'PDF & Drills',
      mistakes: 'Mistakes',
    },
    blockLabels: {
      lecture: { label: 'Lecture', actionLabel: 'Open Cinema' },
      exercise: { label: 'Problem Set', actionLabel: 'Practice' },
      drill: { label: 'Topic Drill', actionLabel: 'Start Drill' },
      review: { label: 'Mistake Review', actionLabel: 'Review Now' },
    },
    reviewPageTitle: 'Mistake Review Library',
    reviewEmptyHint:
      'Snip questions inside Docs & PDF or sync Toggle recall cards from Notes for dynamic FSRS spaced-repetition review.',
    recommendedTabs: [
      { title: 'High-Yield Sheet', kind: 'board', icon: 'checklist', description: 'Key formulas, edge cases, and exam checklists' },
    ],
  },
  research: {
    id: 'research',
    name: 'Research',
    tagline: 'Paper reading, literature synthesis, monographs & academic writing',
    defaultWorkspaceName: 'Research Studio',
    defaultGoalTitle: 'Manuscript',
    navLabels: {
      plan: 'Plan',
      notes: 'Research Notes',
      video: 'Seminars',
      study: 'Library',
      mistakes: 'Excerpts',
    },
    blockLabels: {
      lecture: { label: 'Seminar', actionLabel: 'Watch Talk' },
      exercise: { label: 'Deep Read', actionLabel: 'Read Paper' },
      drill: { label: 'Synthesis', actionLabel: 'Draft Notes' },
      review: { label: 'Lit Review', actionLabel: 'Revisit Clips' },
    },
    reviewPageTitle: 'Literature Excerpts & Ideas',
    reviewEmptyHint:
      'Snip key figures or theorems in the dual-pane PDF reader, extract takeaways with AI, and archive them here.',
    recommendedTabs: [
      { title: 'Paper Outline', kind: 'board', icon: 'sparkles', description: 'Hypotheses, datasets, and argument outlines' },
      { title: 'Google Scholar', kind: 'web', icon: 'globe', url: 'https://scholar.google.com', description: 'Academic search and citations' },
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

export const SCENE_LIST_EN: SceneMeta[] = [
  STUDY_SCENES_EN.general,
  STUDY_SCENES_EN.language,
  STUDY_SCENES_EN.skill,
  STUDY_SCENES_EN.exam,
  STUDY_SCENES_EN.research,
];

export interface WebToolPreset {
  title: string;
  url: string;
  icon: CustomTabIconId;
  desc: string;
}

export const WEB_TOOL_PRESETS: WebToolPreset[] = [
  { title: '剑桥词典', url: 'https://dictionary.cambridge.org/zhs/', icon: 'languages', desc: '语言查词与双语例句' },
  { title: 'AnkiWeb 闪卡', url: 'https://ankiweb.net/', icon: 'layers', desc: '在线间隔重复记忆卡' },
  { title: '多邻国', url: 'https://www.duolingo.cn/', icon: 'languages', desc: '趣味外语每日练习' },
  { title: 'Excalidraw 白板', url: 'https://excalidraw.com/', icon: 'sparkles', desc: '手绘感架构图与草稿白板' },
  { title: 'B 站学习区', url: 'https://www.bilibili.com/', icon: 'globe', desc: '在线公开课与技能视频' },
  { title: '飞书文档', url: 'https://www.feishu.cn/drive/home/', icon: 'notebook', desc: '云端知识库与协作文档' },
  { title: 'Notion', url: 'https://www.notion.so/', icon: 'notebook', desc: '个人数字花园与数据库' },
  { title: 'GitHub', url: 'https://github.com/', icon: 'code', desc: '开源代码与学习仓库' },
];

export const WEB_TOOL_PRESETS_EN: WebToolPreset[] = [
  { title: 'Cambridge Dict', url: 'https://dictionary.cambridge.org/', icon: 'languages', desc: 'Definitions and natural usage examples' },
  { title: 'AnkiWeb', url: 'https://ankiweb.net/', icon: 'layers', desc: 'Online spaced-repetition flashcards' },
  { title: 'Excalidraw', url: 'https://excalidraw.com/', icon: 'sparkles', desc: 'Hand-drawn diagrams and whiteboards' },
  { title: 'YouTube Learning', url: 'https://www.youtube.com/', icon: 'globe', desc: 'Open lectures and tutorials' },
  { title: 'Bilibili', url: 'https://www.bilibili.com/', icon: 'globe', desc: 'Video courses and lecture playlists' },
  { title: 'Google Scholar', url: 'https://scholar.google.com/', icon: 'notebook', desc: 'Research papers and citations' },
  { title: 'Notion', url: 'https://www.notion.so/', icon: 'notebook', desc: 'Cloud wiki and workspace' },
  { title: 'GitHub', url: 'https://github.com/', icon: 'code', desc: 'Repositories and open-source code' },
];

export function getSceneMeta(
  scene?: StudySceneId,
  lang: AppLanguage = getCurrentLanguage(),
): SceneMeta {
  const dict = lang === 'en' ? STUDY_SCENES_EN : STUDY_SCENES;
  return dict[scene ?? 'general'] ?? dict.general;
}

export function getSceneList(lang: AppLanguage = getCurrentLanguage()): SceneMeta[] {
  return lang === 'en' ? SCENE_LIST_EN : SCENE_LIST;
}

export function getWebToolPresets(lang: AppLanguage = getCurrentLanguage()): WebToolPreset[] {
  return lang === 'en' ? WEB_TOOL_PRESETS_EN : WEB_TOOL_PRESETS;
}
