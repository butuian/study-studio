/**
 * ============================================================================
 * [PART P07 · Universal Auto-Scheduler & AI Plan Importer]  electron/scheduler.ts
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 根据扫描出的课程单元（CatalogData）与学习参数自动生成每日学习任务；
 *   2. 支持低电量 60m 保底模式、每周缓冲复盘日、打卡进度保留；
 *   3. 提供 parseAndNormalizeAiSchedule()，校验并导入 AI 生成的 JSON 学习计划；
 *   4. 提供 createSampleSchedule()，支持零文件开箱体验示例日程。
 * 改造指南：
 *   - 想改每日任务拆分节奏（例如番茄钟/艾宾浩斯间隔），改 generateSchedule() 即可。
 * ============================================================================
 */

import type {
  CatalogData,
  CourseUnit,
  DayPlan,
  ScheduleData,
  ScheduleMutationAction,
  ScheduleSummary,
  StageId,
  StudioConfig,
  TaskImportCommitOptions,
  TaskImportDraftItem,
  TaskBlock,
  TaskBlockType,
  VideoItem,
} from '../src/types/studio';

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const VALID_STAGES = new Set<StageId>(['warmup', 'foundation', 'intensive', 'practice', 'review']);
const VALID_BLOCK_TYPES = new Set<TaskBlockType>(['lecture', 'exercise', 'drill', 'review']);

function parseIsoDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return new Date();
  return new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
}

function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function diffDays(fromIso: string, toIso: string): number {
  return Math.round(
    (parseIsoDate(toIso).getTime() - parseIsoDate(fromIso).getTime()) / 86400000,
  );
}

function getWatchMinutes(video: VideoItem, playbackSpeed: number): number {
  const speed = playbackSpeed > 0 ? playbackSpeed : 1.25;
  const rawSec = video.durationSec > 0 ? video.durationSec : 1800;
  return Math.max(8, Math.round(rawSec / 60 / speed));
}

export function computeScheduleSummary(days: DayPlan[], targetDate: string): ScheduleSummary {
  let completedBlocks = 0;
  let totalBlocks = 0;
  for (const day of days) {
    for (const block of day.blocks) {
      totalBlocks += 1;
      if (block.done) completedBlocks += 1;
    }
  }
  const estimatedFinishDate = days.length > 0 ? days[days.length - 1].date : targetDate;
  return {
    totalDays: days.length,
    estimatedFinishDate,
    daysBeforeTarget: diffDays(estimatedFinishDate, targetDate),
    completedBlocks,
    totalBlocks,
  };
}

export function createEmptySchedule(config: StudioConfig): ScheduleData {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: 'auto',
    summary: computeScheduleSummary([], config.targetDate),
    days: [],
  };
}

/**
 * 零文件开箱体验：按所选学习场景生成 7 天针对性示例日程（语言/技能编程/考试/阅读科研/通用）
 */
export const SAMPLE_DEMO_VIDEO_ID = 'sample_demo_video_01';
export const SAMPLE_DEMO_UNIT_ID = 'sample_demo_unit_01';
export const SAMPLE_BILI_DEMO_URL = 'https://www.bilibili.com/video/BV1xE2tzoEfa';
export const SAMPLE_BILI_DEMO_BVID = 'BV1xE2tzoEfa';

/** 移除早期版本遗留在 catalog.json 中的 12 秒旧本地演示视频 */
export function stripLegacySampleVideoFromCatalog(catalog: CatalogData): CatalogData {
  const hasLegacy =
    catalog.videos.some((v) => v.id === SAMPLE_DEMO_VIDEO_ID) ||
    catalog.units.some((u) => u.id === SAMPLE_DEMO_UNIT_ID);
  if (!hasLegacy) return catalog;
  const videos = catalog.videos.filter((v) => v.id !== SAMPLE_DEMO_VIDEO_ID);
  const units = catalog.units.filter((u) => u.id !== SAMPLE_DEMO_UNIT_ID);
  return {
    ...catalog,
    videos,
    units,
    stats: {
      ...catalog.stats,
      videoCount: videos.filter((v) => !v.excluded).length,
      unitCount: units.length,
      totalVideoHours:
        Math.round(
          (videos.filter((v) => !v.excluded).reduce((s, v) => s + v.durationSec, 0) / 3600) * 10,
        ) / 10,
    },
  };
}

export function createSampleSchedule(
  config: StudioConfig,
  includeSampleVideo = true,
): ScheduleData {
  const start = parseIsoDate(config.startDate);
  type DayTpl = {
    phase: StageId;
    title: string;
    isBuffer?: boolean;
    blocks: Array<{ type: TaskBlockType; title: string; subtitle: string; estimatedMin: number }>;
  };

  const sceneTemplates: Record<StudioConfig['scene'], DayTpl[]> = {
    language: [
      {
        phase: 'warmup',
        title: '语言诊断与听说热身',
        blocks: [
          { type: 'lecture', title: '原声播客/剧集盲听 + 精听 15 分钟', subtitle: '用「视听放映室」慢速跟读，标出没听懂的连读', estimatedMin: 35 },
          { type: 'exercise', title: '精读 1 篇外刊短文并拆解长难句', subtitle: '遇生词直接点左侧「剑桥词典」或框选问右侧 AI', estimatedMin: 40 },
          { type: 'drill', title: '核心词句造句与口语复述', subtitle: '把 10 个地道表达收进「生词与句型」自动艾宾浩斯复习', estimatedMin: 30 },
        ],
      },
      {
        phase: 'foundation',
        title: '影子跟读与高频表达积累',
        blocks: [
          { type: 'lecture', title: '脱稿跟读 20 分钟（模仿语音语调）', subtitle: '逐句暂停跟读，记录易卡壳发音', estimatedMin: 35 },
          { type: 'exercise', title: '外刊精读 + 同义替换摘录', subtitle: '整理 5 组高级替换表达到自定义「词句速记板」', estimatedMin: 45 },
          { type: 'drill', title: '用目标语写 120 词日记并让 AI 润色', subtitle: '发给右侧豆包/DeepSeek 让它给地道改写建议', estimatedMin: 30 },
        ],
      },
      {
        phase: 'foundation',
        title: '主题场景口语与听力精练',
        blocks: [
          { type: 'lecture', title: '主题视频/纪录片片段精听', subtitle: '关注逻辑连接词与说话人态度', estimatedMin: 40 },
          { type: 'exercise', title: '模拟场景自由对话 15 分钟', subtitle: '让右侧 AI 扮演面试官或母语者陪练', estimatedMin: 30 },
          { type: 'drill', title: '回顾前两天生词卡片', subtitle: '清空今日待复盘词条', estimatedMin: 25 },
        ],
      },
      {
        phase: 'intensive',
        title: '长难句结构与深度阅读',
        blocks: [
          { type: 'lecture', title: 'TED / 公开课无字幕挑战', subtitle: '先盲听记笔记再核对字幕', estimatedMin: 45 },
          { type: 'exercise', title: '长篇文章结构梳理与摘要写作', subtitle: '用 3 句话总结作者核心观点', estimatedMin: 45 },
          { type: 'drill', title: '固定搭配与易混词辨析', subtitle: '让 AI 出 5 道语境填空题自测', estimatedMin: 30 },
        ],
      },
      {
        phase: 'intensive',
        title: '写作输出与母语级改写',
        blocks: [
          { type: 'exercise', title: '完成 1 篇观点短文写作', subtitle: '尽量用上本周积累的 6 个新表达', estimatedMin: 50 },
          { type: 'review', title: 'AI 逐句精批 + 整理母语级改写对比', subtitle: '把精彩改写记入词句板', estimatedMin: 35 },
        ],
      },
      {
        phase: 'practice',
        title: '沉浸式综合语言实战',
        blocks: [
          { type: 'lecture', title: '完整看一集目标语纪录片/播客', subtitle: '享受输入，只记最打动你的 5 句话', estimatedMin: 50 },
          { type: 'drill', title: '3 分钟口语主题即兴总结', subtitle: '复述主要内容并自查流利度', estimatedMin: 30 },
        ],
      },
      {
        phase: 'review',
        title: '周末轻松复盘与下周微调',
        isBuffer: true,
        blocks: [
          { type: 'review', title: '清空本周生词与句型复盘库', subtitle: '根据体感让 AI 调整下周听说读写比重', estimatedMin: 40 },
        ],
      },
    ],
    skill: [
      {
        phase: 'warmup',
        title: '环境搭建与技术栈全景图',
        blocks: [
          { type: 'lecture', title: '通览核心架构与工具链教程', subtitle: '在「教程放映室」1.25x 倍速建立全局心智模型', estimatedMin: 50 },
          { type: 'exercise', title: '跑通第一个最小原型 Demo', subtitle: '把踩到的环境报错记入「踩坑笔记」', estimatedMin: 50 },
          { type: 'drill', title: '整理常用命令速查卡片', subtitle: '写进左侧自定义「项目任务看板」', estimatedMin: 30 },
        ],
      },
      {
        phase: 'foundation',
        title: '核心模块一 · 原理与编码实践',
        blocks: [
          { type: 'lecture', title: '核心原理课 · 第 1 模块', subtitle: '边看教程边记关键数据流', estimatedMin: 55 },
          { type: 'exercise', title: '不看答案独立复现核心功能', subtitle: '遇到报错截图发给右侧 AI 一起 Debug', estimatedMin: 60 },
          { type: 'drill', title: '提炼代码模板与边界测试', subtitle: '记录 3 条可复用最佳实践', estimatedMin: 35 },
        ],
      },
      {
        phase: 'foundation',
        title: '核心模块二 · 状态管理与交互打磨',
        blocks: [
          { type: 'lecture', title: '核心原理课 · 第 2 模块', subtitle: '重点理解组件拆分与数据通信', estimatedMin: 55 },
          { type: 'exercise', title: '完成一个可交互子功能 Demo', subtitle: '提交一次干净的 Git Commit', estimatedMin: 65 },
        ],
      },
      {
        phase: 'intensive',
        title: '专题进阶 · 性能与工程化规范',
        blocks: [
          { type: 'lecture', title: '进阶专题：调试、性能与架构设计', subtitle: '对照官方文档核对关键 API', estimatedMin: 50 },
          { type: 'drill', title: '重构前两天的代码并补文档', subtitle: '让 AI 帮忙做一次 Code Review', estimatedMin: 60 },
        ],
      },
      {
        phase: 'intensive',
        title: '实战项目冲刺（前半程）',
        blocks: [
          { type: 'exercise', title: '搭建完整小型实战项目主流程', subtitle: '拆成 3 个小里程碑逐个打勾', estimatedMin: 90 },
          { type: 'review', title: '复盘今日遇到的坑与解决路径', subtitle: '沉淀为可搜索的踩坑笔记', estimatedMin: 30 },
        ],
      },
      {
        phase: 'practice',
        title: '实战项目打磨与发布展示',
        blocks: [
          { type: 'drill', title: '修完边界 Bug + 写清楚 README', subtitle: '整理截图与运行说明', estimatedMin: 80 },
          { type: 'review', title: '推送 GitHub 并写一段技术复盘', subtitle: '用输出倒逼真正掌握', estimatedMin: 40 },
        ],
      },
      {
        phase: 'review',
        title: '每周技术复盘与规划',
        isBuffer: true,
        blocks: [
          { type: 'review', title: '回顾本周踩坑笔记与下周技术目标', subtitle: '让 AI 按你当前进度生成下周实战路线', estimatedMin: 45 },
        ],
      },
    ],
    research: [
      {
        phase: 'warmup',
        title: '选题界定与文献检索框架',
        blocks: [
          { type: 'lecture', title: '梳理核心综述与经典基准论文', subtitle: '在「文献书库」双栏阅读，标记关键引用脉络', estimatedMin: 60 },
          { type: 'exercise', title: '整理研究问题与关键词清单', subtitle: '把核心假设写入自定义「论文大纲与灵感」板', estimatedMin: 45 },
        ],
      },
      {
        phase: 'foundation',
        title: '精读核心文献 #1（方法与模型）',
        blocks: [
          { type: 'exercise', title: '精读论文引言、模型设定与实证设计', subtitle: '关键图表与公式框选截屏问 AI 拆解推导', estimatedMin: 75 },
          { type: 'drill', title: '用 300 字写一份结构化文献卡片', subtitle: '含研究问题、边际贡献、数据与局限', estimatedMin: 40 },
        ],
      },
      {
        phase: 'foundation',
        title: '精读核心文献 #2（对比与批判）',
        blocks: [
          { type: 'exercise', title: '精读对比文献并核对变量口径', subtitle: '双栏对照两篇论文的结论差异', estimatedMin: 75 },
          { type: 'drill', title: '补充文献对比矩阵与批评性思考', subtitle: '归档至摘录与灵感库', estimatedMin: 40 },
        ],
      },
      {
        phase: 'intensive',
        title: '数据核验与方法复现',
        blocks: [
          { type: 'exercise', title: '整理数据来源与核心指标计算脚本', subtitle: '核验缺失值、稳健性与异常样本', estimatedMin: 80 },
          { type: 'review', title: '记录分析中发现的反常现象与解释', subtitle: '与右侧 AI 讨论替代性解释', estimatedMin: 40 },
        ],
      },
      {
        phase: 'intensive',
        title: '章节初稿撰写（文献综述 / 实证）',
        blocks: [
          { type: 'drill', title: '专注完成 1500 字核心章节初稿', subtitle: '开启右上角专注计时器保持心流', estimatedMin: 90 },
          { type: 'review', title: '自查逻辑链条与引用规范', subtitle: '标记待补证据段落', estimatedMin: 35 },
        ],
      },
      {
        phase: 'practice',
        title: '同行视角审读与精修',
        blocks: [
          { type: 'review', title: '让 AI 扮演审稿人挑刺并逐条回应', subtitle: '补强论证薄弱处与图表可读性', estimatedMin: 70 },
        ],
      },
      {
        phase: 'review',
        title: '每周学术复盘与下周阅读清单',
        isBuffer: true,
        blocks: [
          { type: 'review', title: '整理本周灵感摘录，排出下周精读篇目', subtitle: '保持稳定节奏，不贪多求精', estimatedMin: 50 },
        ],
      },
    ],
    exam: [
      {
        phase: 'warmup',
        title: '考纲拆解与基线诊断',
        blocks: [
          { type: 'lecture', title: '通览考试大纲与高频分值分布', subtitle: '明确主攻模块与保底得分策略', estimatedMin: 45 },
          { type: 'exercise', title: '限时完成一组基础诊断题', subtitle: '定位薄弱章节，交由 AI 定制个性化冲刺计划', estimatedMin: 50 },
          { type: 'drill', title: '建立错题标签体系', subtitle: '按「概念不清 / 计算失误 / 思路卡壳」分类', estimatedMin: 30 },
        ],
      },
      {
        phase: 'foundation',
        title: '基础模块一 · 核心精讲与配套题',
        blocks: [
          { type: 'lecture', title: '视频精讲 · 第 1 讲', subtitle: '在「放映室」1.25x 倍速高效推进', estimatedMin: 65 },
          { type: 'exercise', title: '独立完成本讲配套课后习题', subtitle: '打开「讲义与习题」双栏对照，卡壳题框选问 AI', estimatedMin: 55 },
          { type: 'drill', title: '错题整理与公式默写', subtitle: '收入错题本自动排入 3/7/14 天二刷', estimatedMin: 40 },
        ],
      },
      {
        phase: 'foundation',
        title: '基础模块二 · 题型归纳与变式',
        blocks: [
          { type: 'lecture', title: '视频精讲 · 第 2 讲', subtitle: '重点记下老师强调的易错边界条件', estimatedMin: 60 },
          { type: 'exercise', title: '完成配套习题与典型例题重做', subtitle: '不看解析先独立写出完整步骤', estimatedMin: 55 },
          { type: 'drill', title: '专题刷题巩固', subtitle: '限时 40 分钟提升做题速度', estimatedMin: 40 },
        ],
      },
      {
        phase: 'intensive',
        title: '强化突破 · 重难点题型攻坚',
        blocks: [
          { type: 'lecture', title: '重难点专题强化课', subtitle: '串联跨章节综合考点', estimatedMin: 70 },
          { type: 'drill', title: '高频难题限时训练', subtitle: '逐题复盘失分点并总结母题模型', estimatedMin: 60 },
        ],
      },
      {
        phase: 'intensive',
        title: '综合提速与错题清零',
        blocks: [
          { type: 'exercise', title: '二刷本周全部错题', subtitle: '遮住答案重写一遍，做对即点「完成复盘」', estimatedMin: 60 },
          { type: 'drill', title: '计算/选择填空限时提速练', subtitle: '把基础题正确率拉满', estimatedMin: 45 },
        ],
      },
      {
        phase: 'practice',
        title: '全真套卷模拟演练',
        blocks: [
          { type: 'exercise', title: '严格计时完成 1 套阶段模拟/真题', subtitle: '训练时间分配与临场心态', estimatedMin: 120 },
          { type: 'review', title: '逐题批改、算分与错题归档', subtitle: '把失分题发给 AI 剖析出题陷阱', estimatedMin: 45 },
        ],
      },
      {
        phase: 'review',
        title: '每周缓冲复盘日',
        isBuffer: true,
        blocks: [
          { type: 'review', title: '清空错题本待复盘队列 & 调整下周节奏', subtitle: '状态累时可点左下角低电量保底模式', estimatedMin: 60 },
        ],
      },
    ],
    general: [
      {
        phase: 'warmup',
        title: '目标拆解与学习环境准备',
        blocks: [
          { type: 'lecture', title: '明确本阶段核心目标与资料清单', subtitle: '可导入本地课程文件夹，或直接把大纲发给豆包/DeepSeek 生成计划', estimatedMin: 40 },
          { type: 'exercise', title: '按习惯定制侧边栏与外观配色', subtitle: '试试左侧「+ 添加栏目」或按 Ctrl+, 调出悬浮外观工坊', estimatedMin: 25 },
          { type: 'drill', title: '完成第一个轻量输出小任务', subtitle: '先动起来，进入学习心流', estimatedMin: 30 },
        ],
      },
      {
        phase: 'foundation',
        title: '模块一 · 核心输入与笔记沉淀',
        blocks: [
          { type: 'lecture', title: '主课 / 书籍核心章节学习', subtitle: '打开「放映室」或「资料与文档」专注输入', estimatedMin: 55 },
          { type: 'exercise', title: '用自己的话复述关键概念', subtitle: '把卡壳点发给右侧 AI 助手互动追问', estimatedMin: 45 },
          { type: 'drill', title: '归档难点与灵感卡片', subtitle: '加入复盘库按遗忘曲线提醒回顾', estimatedMin: 30 },
        ],
      },
      {
        phase: 'foundation',
        title: '模块二 · 迁移应用与实践',
        blocks: [
          { type: 'lecture', title: '延伸案例与方法论学习', subtitle: '对比不同视角，建立知识关联', estimatedMin: 50 },
          { type: 'exercise', title: '完成 1 组动手实践 / 练习题', subtitle: '先独立思考，再核对参考或让 AI 点评', estimatedMin: 50 },
        ],
      },
      {
        phase: 'intensive',
        title: '专题深入 · 攻克关键难点',
        blocks: [
          { type: 'lecture', title: '高频难点专题精读', subtitle: '聚焦最值得花时间的 20% 核心内容', estimatedMin: 60 },
          { type: 'drill', title: '综合应用与刻意练习', subtitle: '尝试解决一个稍微超纲的实际问题', estimatedMin: 50 },
        ],
      },
      {
        phase: 'intensive',
        title: '阶段串联与作品输出',
        blocks: [
          { type: 'exercise', title: '写一篇阶段总结 / 做一个小作品', subtitle: '以教代学，把零散笔记串成体系', estimatedMin: 65 },
          { type: 'review', title: '清空本周复盘库待回顾条目', subtitle: '检验自己是否真正内化', estimatedMin: 35 },
        ],
      },
      {
        phase: 'practice',
        title: '综合实战演练',
        blocks: [
          { type: 'exercise', title: '完成一次完整综合演练/模拟', subtitle: '检验本周学习成果并记录短板', estimatedMin: 75 },
          { type: 'review', title: '复盘改进清单', subtitle: '让 AI 帮你就短板设计下周针对性任务', estimatedMin: 35 },
        ],
      },
      {
        phase: 'review',
        title: '每周留白与弹性复盘日',
        isBuffer: true,
        blocks: [
          { type: 'review', title: '轻量复盘本周节奏，好好休息充电', subtitle: '学习是长跑，保持可持续最重要', estimatedMin: 45 },
        ],
      },
    ],
  };

  const templates = sceneTemplates[config.scene] ?? sceneTemplates.general;

  const days: DayPlan[] = templates.map((tpl, idx) => {
    const dt = addDays(start, idx);
    const date = formatIsoDate(dt);
    const blocks: TaskBlock[] = tpl.blocks.map((b, bIdx) => ({
      id: `sample_${date}_${bIdx + 1}`,
      type: b.type,
      title: b.title,
      subtitle: b.subtitle,
      estimatedMin: b.estimatedMin,
      webUrl: includeSampleVideo && b.type === 'lecture' ? SAMPLE_BILI_DEMO_URL : undefined,
      biliBvid: includeSampleVideo && b.type === 'lecture' ? SAMPLE_BILI_DEMO_BVID : undefined,
      biliPart: includeSampleVideo && b.type === 'lecture' ? 1 : undefined,
      done: false,
    }));
    return {
      date,
      weekday: WEEKDAY_NAMES[dt.getUTCDay()],
      phase: tpl.phase,
      title: tpl.title,
      isBufferDay: Boolean(tpl.isBuffer),
      isLowEnergy: false,
      totalEstMin: blocks.reduce((acc, b) => acc + b.estimatedMin, 0),
      blocks,
      editedBy: 'auto',
    };
  });

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: 'auto',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

/**
 * 根据扫描后的本地课程库自动排期
 */
export function generateSchedule(
  catalog: CatalogData,
  config: StudioConfig,
  existing?: ScheduleData | null,
  updatedBy: 'auto' | 'user' | 'ai' = 'auto',
): ScheduleData {
  if (!catalog.units.length && !catalog.videos.length) {
    // 若还没有本地资料，保留现有用户/AI 手工计划；否则返回空日程等待引导
    if (existing && existing.days.length > 0) {
      return {
        ...existing,
        summary: computeScheduleSummary(existing.days, config.targetDate),
      };
    }
    return createEmptySchedule(config);
  }

  const videoMap = new Map<string, VideoItem>();
  for (const v of catalog.videos) videoMap.set(v.id, v);

  const preservedDone = new Map<string, { done: boolean; actualMin?: number; note?: string }>();
  if (existing?.days) {
    for (const d of existing.days) {
      for (const b of d.blocks) {
        if (b.done || b.actualMin !== undefined || b.note) {
          preservedDone.set(b.id, { done: b.done, actualMin: b.actualMin, note: b.note });
        }
      }
    }
  }

  const daily = Math.max(45, Math.round(config.dailyMinutes || 180));
  const rSum = Math.max(1, config.ratios.lecture + config.ratios.exercise + config.ratios.drill);
  const lectureBudget = Math.max(25, Math.round((daily * config.ratios.lecture) / rSum));
  const exerciseBudget = Math.max(15, Math.round((daily * config.ratios.exercise) / rSum));
  const drillBudget = Math.max(15, daily - lectureBudget - exerciseBudget);

  // Flatten all active lecture videos across units
  const queue: Array<{
    unit: CatalogData['units'][number];
    video: VideoItem;
    watchMin: number;
  }> = [];

  for (const unit of catalog.units) {
    const ids =
      unit.lectureVideoIds.length > 0
        ? unit.lectureVideoIds
        : [...unit.exerciseVideoIds, ...unit.drillVideoIds];
    for (const vidId of ids) {
      const vid = videoMap.get(vidId);
      if (!vid || vid.excluded) continue;
      queue.push({
        unit,
        video: vid,
        watchMin: getWatchMinutes(vid, config.playbackSpeed),
      });
    }
  }

  const days: DayPlan[] = [];
  let cursorDate = parseIsoDate(config.startDate);
  let qIdx = 0;

  while (qIdx < queue.length && days.length < 730) {
    const weekdayIdx = cursorDate.getUTCDay();
    const dateIso = formatIsoDate(cursorDate);
    const weekday = WEEKDAY_NAMES[weekdayIdx];

    if (weekdayIdx === config.bufferWeekday && days.length > 0) {
      const reviewBlockId = `blk_${dateIso}_review`;
      const prev = preservedDone.get(reviewBlockId);
      const reviewBlock: TaskBlock = {
        id: reviewBlockId,
        type: 'review',
        title: '每周缓冲复盘与错题清空',
        subtitle: '回看本周标记难点、清空待复盘错题并微调下周节奏',
        estimatedMin: Math.min(90, Math.max(45, Math.round(daily * 0.45))),
        bookId: catalog.books[0]?.id,
        done: prev?.done ?? false,
        actualMin: prev?.actualMin,
        note: prev?.note,
      };
      days.push({
        date: dateIso,
        weekday,
        phase: days[days.length - 1]?.phase ?? 'foundation',
        title: '缓冲复盘日',
        isBufferDay: true,
        isLowEnergy: false,
        totalEstMin: reviewBlock.estimatedMin,
        blocks: [reviewBlock],
        editedBy: updatedBy,
      });
      cursorDate = addDays(cursorDate, 1);
      continue;
    }

    // Pack videos up to lectureBudget
    const picked: typeof queue = [];
    let accMin = 0;
    while (qIdx < queue.length) {
      const item = queue[qIdx];
      if (picked.length > 0 && accMin + item.watchMin > lectureBudget * 1.2) {
        break;
      }
      picked.push(item);
      accMin += item.watchMin;
      qIdx += 1;
      if (accMin >= lectureBudget * 0.85) break;
    }

    const primaryUnit = picked[0].unit;
    const blocks: TaskBlock[] = [];

    const lecId = `blk_${dateIso}_lecture`;
    const prevLec = preservedDone.get(lecId);
    blocks.push({
      id: lecId,
      type: 'lecture',
      title: `课程学习 · ${primaryUnit.title}`,
      subtitle: `${primaryUnit.category} · ${picked.length} 节视频`,
      estimatedMin: Math.max(15, accMin),
      unitId: primaryUnit.id,
      videoIds: picked.map((p) => p.video.id),
      bookId: primaryUnit.textbookId,
      done: prevLec?.done ?? false,
      actualMin: prevLec?.actualMin,
      note: prevLec?.note,
    });

    if (config.ratios.exercise > 0) {
      const exId = `blk_${dateIso}_exercise`;
      const prevEx = preservedDone.get(exId);
      blocks.push({
        id: exId,
        type: 'exercise',
        title: `配套练习 · ${primaryUnit.title}`,
        subtitle: primaryUnit.workbookId ? '结合配套习题册完成本单元练习' : '整理本节笔记并完成课后自测',
        estimatedMin: exerciseBudget,
        unitId: primaryUnit.id,
        videoIds: primaryUnit.exerciseVideoIds.length > 0 ? primaryUnit.exerciseVideoIds : undefined,
        bookId: primaryUnit.workbookId ?? primaryUnit.textbookId,
        secondaryBookId: primaryUnit.answerBookId,
        done: prevEx?.done ?? false,
        actualMin: prevEx?.actualMin,
        note: prevEx?.note,
      });
    }

    if (config.ratios.drill > 0) {
      const drId = `blk_${dateIso}_drill`;
      const prevDr = preservedDone.get(drId);
      blocks.push({
        id: drId,
        type: 'drill',
        title: `强化巩固 · ${primaryUnit.category}`,
        subtitle: '专题刷题 / 错题回顾与核心知识点输出',
        estimatedMin: drillBudget,
        unitId: primaryUnit.id,
        videoIds: primaryUnit.drillVideoIds.length > 0 ? primaryUnit.drillVideoIds : undefined,
        bookId: primaryUnit.drillBookId ?? primaryUnit.referenceBookId ?? primaryUnit.textbookId,
        secondaryBookId: primaryUnit.answerBookId,
        done: prevDr?.done ?? false,
        actualMin: prevDr?.actualMin,
        note: prevDr?.note,
      });
    }

    days.push({
      date: dateIso,
      weekday,
      phase: primaryUnit.stage,
      title: `${primaryUnit.category} · ${primaryUnit.title}`,
      isBufferDay: false,
      isLowEnergy: false,
      totalEstMin: blocks.reduce((s, b) => s + b.estimatedMin, 0),
      blocks,
      editedBy: updatedBy,
    });

    cursorDate = addDays(cursorDate, 1);
  }

  return {
    version: (existing?.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
    updatedBy,
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

/**
 * 校验并标准化由任意 AI 生成的 study-plan-json 计划
 */
export function parseAndNormalizeAiSchedule(
  rawJson: string,
  config: StudioConfig,
  existing?: ScheduleData | null,
): ScheduleData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(`JSON 格式无法解析：${err instanceof Error ? err.message : String(err)}`);
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { days?: unknown }).days)) {
    throw new Error('缺少有效的 days 数组（参见 docs/SCHEDULE_SCHEMA.md）');
  }

  const rawDays = (parsed as { days: unknown[] }).days;
  if (rawDays.length === 0) {
    throw new Error('days 数组为空，至少需要 1 天计划');
  }

  const startBase = parseIsoDate(config.startDate);
  const days: DayPlan[] = rawDays.map((item, idx) => {
    const d = (item && typeof item === 'object' ? item : {}) as Partial<DayPlan>;
    const fallbackDate = formatIsoDate(addDays(startBase, idx));
    const date =
      typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : fallbackDate;
    const dt = parseIsoDate(date);
    const phase: StageId =
      d.phase && VALID_STAGES.has(d.phase) ? d.phase : 'foundation';

    const rawBlocks = Array.isArray(d.blocks) ? d.blocks : [];
    const blocks: TaskBlock[] = rawBlocks.map((bItem, bIdx) => {
      const b = (bItem && typeof bItem === 'object' ? bItem : {}) as Partial<TaskBlock>;
      const type: TaskBlockType =
        b.type && VALID_BLOCK_TYPES.has(b.type) ? b.type : 'lecture';
      const estimatedMin =
        typeof b.estimatedMin === 'number' && Number.isFinite(b.estimatedMin) && b.estimatedMin > 0
          ? Math.round(b.estimatedMin)
          : 45;
      return {
        id: typeof b.id === 'string' && b.id.trim() ? b.id.trim() : `ai_${date}_${bIdx + 1}`,
        type,
        title: typeof b.title === 'string' && b.title.trim() ? b.title.trim() : `学习任务 ${bIdx + 1}`,
        subtitle: typeof b.subtitle === 'string' ? b.subtitle.trim() : '',
        estimatedMin,
        unitId: typeof b.unitId === 'string' ? b.unitId : undefined,
        videoIds: Array.isArray(b.videoIds) ? b.videoIds.filter((x): x is string => typeof x === 'string') : undefined,
        webUrl: typeof b.webUrl === 'string' && b.webUrl.trim() ? b.webUrl.trim() : undefined,
        biliBvid: typeof b.biliBvid === 'string' && b.biliBvid.trim() ? b.biliBvid.trim() : undefined,
        biliPart:
          typeof b.biliPart === 'number' && Number.isFinite(b.biliPart)
            ? Math.max(1, Math.round(b.biliPart))
            : undefined,
        bookId: typeof b.bookId === 'string' ? b.bookId : undefined,
        secondaryBookId: typeof b.secondaryBookId === 'string' ? b.secondaryBookId : undefined,
        done: Boolean(b.done),
        actualMin: typeof b.actualMin === 'number' ? b.actualMin : undefined,
        note: typeof b.note === 'string' ? b.note : undefined,
      };
    });

    if (blocks.length === 0) {
      blocks.push({
        id: `ai_${date}_1`,
        type: 'review',
        title: typeof d.title === 'string' && d.title.trim() ? d.title.trim() : '自主复盘任务',
        subtitle: 'AI 生成日程',
        estimatedMin: 45,
        done: false,
      });
    }

    return {
      date,
      weekday:
        typeof d.weekday === 'string' && d.weekday.trim()
          ? d.weekday.trim()
          : WEEKDAY_NAMES[dt.getUTCDay()],
      phase,
      title: typeof d.title === 'string' && d.title.trim() ? d.title.trim() : `第 ${idx + 1} 天学习`,
      isBufferDay: Boolean(d.isBufferDay),
      isLowEnergy: Boolean(d.isLowEnergy),
      totalEstMin: blocks.reduce((acc, b) => acc + b.estimatedMin, 0),
      blocks,
      editedBy: 'ai',
    };
  });

  days.sort((a, b) => a.date.localeCompare(b.date));

  return {
    version: (existing?.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
    updatedBy: 'ai',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

function cloneDay(day: DayPlan): DayPlan {
  return {
    ...day,
    blocks: day.blocks.map((block) => ({
      ...block,
      videoIds: block.videoIds ? [...block.videoIds] : undefined,
    })),
  };
}

function isRawScheduleLike(raw: unknown): raw is ScheduleData {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<ScheduleData>;
  if (!Array.isArray(candidate.days) || candidate.days.length === 0) return false;
  return candidate.days.every(
    (day) => day && typeof day === 'object' && Array.isArray((day as Partial<DayPlan>).blocks),
  );
}

function mergeDayIntoMap(dayMap: Map<string, DayPlan>, incoming: DayPlan): void {
  const existingDay = dayMap.get(incoming.date);
  if (!existingDay) {
    dayMap.set(incoming.date, cloneDay(incoming));
    return;
  }
  const existingIds = new Set(existingDay.blocks.map((block) => block.id));
  for (const block of incoming.blocks) {
    if (existingIds.has(block.id)) continue;
    existingDay.blocks.push({
      ...block,
      videoIds: block.videoIds ? [...block.videoIds] : undefined,
    });
    existingIds.add(block.id);
  }
  existingDay.totalEstMin = existingDay.blocks.reduce((sum, block) => sum + block.estimatedMin, 0);
  if (!existingDay.title && incoming.title) existingDay.title = incoming.title;
  if (incoming.editedBy) existingDay.editedBy = incoming.editedBy;
}

/**
 * 将新计划合并进已有排期：
 * - append  ：保留全部已有日期与完成态，再把新任务块并入同日或新增日期；
 * - replace ：只保留「已有完成记录」的历史天中的已完成块，未完成的旧任务被新计划替换。
 */
function combineScheduleDays(
  existing: ScheduleData | null | undefined,
  incomingDays: DayPlan[],
  mode: TaskImportCommitOptions['mode'],
): DayPlan[] {
  const dayMap = new Map<string, DayPlan>();
  if (existing?.days?.length) {
    for (const day of existing.days) {
      if (mode === 'replace') {
        // 替换模式：只保留历史已完成记录（已完成天里未完成的旧任务随旧计划一并被替换）
        const doneBlocks = day.blocks.filter((block) => block.done);
        if (doneBlocks.length === 0) continue;
        const keptDay: DayPlan = { ...cloneDay(day), blocks: doneBlocks.map((block) => ({ ...block })) };
        keptDay.totalEstMin = keptDay.blocks.reduce((sum, block) => sum + block.estimatedMin, 0);
        dayMap.set(day.date, keptDay);
        continue;
      }
      dayMap.set(day.date, cloneDay(day));
    }
  }
  for (const incoming of incomingDays) {
    mergeDayIntoMap(dayMap, incoming);
  }
  return [...dayMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((day) => ({
      ...day,
      totalEstMin: day.blocks.reduce((sum, block) => sum + Math.max(5, Math.round(block.estimatedMin || 0)), 0),
    }));
}

function buildDraftBlock(
  item: TaskImportDraftItem,
  draft: TaskImportCommitOptions['draft'],
  dateIso: string,
  stamp: string,
  seq: number,
): TaskBlock {
  const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : `学习任务 ${seq}`;
  const subtitle =
    typeof item.subtitle === 'string' && item.subtitle.trim()
      ? item.subtitle.trim()
      : [draft.sourceLabel, draft.courseTitle].filter(Boolean).join(' · ');
  const type: TaskBlockType =
    item.type && VALID_BLOCK_TYPES.has(item.type) ? item.type : 'lecture';
  const estimatedMin =
    typeof item.estimatedMin === 'number' && Number.isFinite(item.estimatedMin) && item.estimatedMin > 0
      ? Math.max(5, Math.round(item.estimatedMin))
      : 30;
  return {
    id: `imp_${dateIso}_${stamp}_${seq}`,
    type,
    title,
    subtitle,
    estimatedMin,
    unitId: typeof item.unitId === 'string' && item.unitId ? item.unitId : undefined,
    videoIds:
      Array.isArray(item.videoIds) && item.videoIds.length > 0
        ? item.videoIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
        : undefined,
    webUrl: typeof item.webUrl === 'string' && item.webUrl.trim() ? item.webUrl.trim() : undefined,
    biliBvid: typeof item.biliBvid === 'string' && item.biliBvid.trim() ? item.biliBvid.trim() : undefined,
    biliPart:
      typeof item.biliPart === 'number' && Number.isFinite(item.biliPart)
        ? Math.max(1, Math.round(item.biliPart))
        : undefined,
    bookId: typeof item.bookId === 'string' && item.bookId ? item.bookId : undefined,
    done: false,
  };
}

/**
 * 把任务导入草稿落盘为学习排期：
 * 1. 草稿自带合法 rawSchedule（ScheduleData）时直接规范化合并/覆盖；
 * 2. 否则按 selectedIndices（0-based，缺省全选）过滤 items，按 startDate / dailyMinutes /
 *    config.bufferWeekday 均匀装箱到每日 DayPlan，并完整保留 B 站/本地视频/书籍引用字段；
 * 3. append 保留已有完成态并合并；replace 仅保留历史已完成块，其余替换为新计划。
 */
export function buildScheduleFromTaskDraft(
  options: TaskImportCommitOptions,
  config: StudioConfig,
  existing: ScheduleData,
): ScheduleData {
  const draft = options.draft;
  const mode: TaskImportCommitOptions['mode'] = options.mode === 'replace' ? 'replace' : 'append';
  const base = existing ?? createEmptySchedule(config);
  const nowIso = new Date().toISOString();

  if (isRawScheduleLike(draft?.rawSchedule)) {
    let normalized: ScheduleData | null = null;
    try {
      normalized = parseAndNormalizeAiSchedule(JSON.stringify(draft.rawSchedule), config, base);
    } catch {
      normalized = null;
    }
    if (normalized) {
      const days = combineScheduleDays(base, normalized.days, mode);
      return {
        version: (base.version ?? 0) + 1,
        updatedAt: nowIso,
        updatedBy: 'ai',
        summary: computeScheduleSummary(days, config.targetDate),
        days,
      };
    }
  }

  const rawItems = Array.isArray(draft?.items) ? draft.items : [];
  const pickedSet =
    Array.isArray(options.selectedIndices) && options.selectedIndices.length > 0
      ? new Set(options.selectedIndices)
      : null;
  const items = rawItems.filter((_item, idx) => !pickedSet || pickedSet.has(idx));
  if (items.length === 0) {
    throw new Error('没有可排期的任务项，请至少勾选 1 项');
  }

  const dailyBudget = Math.max(20, Math.round(options.dailyMinutes || config.dailyMinutes || 120));
  const startIso =
    typeof options.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate)
      ? options.startDate
      : config.startDate;
  const bufferWeekday =
    typeof config.bufferWeekday === 'number' && config.bufferWeekday >= 0 && config.bufferWeekday <= 6
      ? config.bufferWeekday
      : -1;

  // 预算占用：append 看全部已有日；replace 仅看被保留的「有完成记录」历史天
  const occupancy = new Map<string, number>();
  if (base.days) {
    for (const day of base.days) {
      if (mode === 'replace' && !day.blocks.some((block) => block.done)) continue;
      const countedBlocks =
        mode === 'replace' ? day.blocks.filter((block) => block.done) : day.blocks;
      occupancy.set(
        day.date,
        countedBlocks.reduce((sum, block) => sum + Math.max(5, Math.round(block.estimatedMin || 0)), 0),
      );
    }
  }

  const dayTitle = draft.courseTitle?.trim() || draft.sourceLabel?.trim() || '导入的学习计划';
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const incomingDays: DayPlan[] = [];
  let cursor = parseIsoDate(startIso);
  let itemIdx = 0;
  let seq = 0;
  let guard = 0;

  while (itemIdx < items.length && guard < 3650) {
    guard += 1;
    const weekdayIdx = cursor.getUTCDay();
    if (weekdayIdx === bufferWeekday) {
      cursor = addDays(cursor, 1);
      continue;
    }

    const dateIso = formatIsoDate(cursor);
    const used = occupancy.get(dateIso) ?? 0;
    let remaining = dailyBudget - used;
    if (remaining <= 0) {
      cursor = addDays(cursor, 1);
      continue;
    }

    const blocks: TaskBlock[] = [];
    while (itemIdx < items.length) {
      const item = items[itemIdx];
      const block = buildDraftBlock(item, draft, dateIso, stamp, seq + 1);
      if (blocks.length > 0 && block.estimatedMin > remaining) break;
      blocks.push(block);
      remaining = Math.max(0, remaining - block.estimatedMin);
      itemIdx += 1;
      seq += 1;
      if (remaining <= 0) break;
    }

    if (blocks.length > 0) {
      const dt = parseIsoDate(dateIso);
      incomingDays.push({
        date: dateIso,
        weekday: WEEKDAY_NAMES[dt.getUTCDay()],
        phase: incomingDays.length === 0 ? 'warmup' : 'foundation',
        title: dayTitle,
        isBufferDay: false,
        isLowEnergy: false,
        totalEstMin: blocks.reduce((sum, block) => sum + block.estimatedMin, 0),
        blocks,
        editedBy: 'user',
      });
    }
    cursor = addDays(cursor, 1);
  }

  if (itemIdx < items.length) {
    throw new Error('任务项过多，超出可排期天数上限');
  }

  const days = combineScheduleDays(base, incomingDays, mode);
  return {
    version: (base.version ?? 0) + 1,
    updatedAt: nowIso,
    updatedBy: 'user',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

export function toggleBlockDone(
  schedule: ScheduleData,
  targetDate: string,
  date: string,
  blockId: string,
  done: boolean,
  actualMin?: number,
): ScheduleData {
  const days = schedule.days.map((day) => {
    if (day.date !== date) return day;
    return {
      ...day,
      editedBy: 'user' as const,
      blocks: day.blocks.map((block) =>
        block.id === blockId
          ? { ...block, done, actualMin: actualMin ?? block.actualMin }
          : block,
      ),
    };
  });

  return {
    ...schedule,
    updatedAt: new Date().toISOString(),
    updatedBy: 'user',
    summary: computeScheduleSummary(days, targetDate),
    days,
  };
}

export function toggleLowEnergyDay(
  schedule: ScheduleData,
  config: StudioConfig,
  date: string,
  enable: boolean,
): ScheduleData {
  const days = schedule.days.map((day) => {
    if (day.date !== date) return day;
    if (!enable) {
      return {
        ...day,
        isLowEnergy: false,
        editedBy: 'user' as const,
      };
    }

    const cap = Math.max(30, config.lowEnergyMinutes || 60);
    const trimmedBlocks = day.blocks.map((b, idx) =>
      idx === 0 ? { ...b, estimatedMin: Math.min(b.estimatedMin, cap) } : b,
    );
    return {
      ...day,
      isLowEnergy: true,
      editedBy: 'user' as const,
      blocks: trimmedBlocks,
      totalEstMin: trimmedBlocks.reduce((acc, b) => acc + b.estimatedMin, 0),
    };
  });

  return {
    ...schedule,
    updatedAt: new Date().toISOString(),
    updatedBy: 'user',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}

function recalcDay(day: DayPlan): DayPlan {
  const dt = parseIsoDate(day.date);
  return {
    ...day,
    weekday: WEEKDAY_NAMES[dt.getUTCDay()],
    totalEstMin: day.blocks.reduce((acc, b) => acc + Math.max(5, Math.round(b.estimatedMin || 0)), 0),
    editedBy: 'user',
  };
}

function ensureDayInMap(map: Map<string, DayPlan>, dateIso: string, fallbackPhase: StageId = 'foundation'): DayPlan {
  const existing = map.get(dateIso);
  if (existing) return existing;
  const dt = parseIsoDate(dateIso);
  const created: DayPlan = {
    date: dateIso,
    weekday: WEEKDAY_NAMES[dt.getUTCDay()],
    phase: fallbackPhase,
    title: '顺延调整学习日',
    isBufferDay: false,
    isLowEnergy: false,
    totalEstMin: 0,
    blocks: [],
    editedBy: 'user',
  };
  map.set(dateIso, created);
  return created;
}

/**
 * 任务修改与推后顺延引擎（支持整日顺延、整体后续顺延、单条任务推后/改期、增删改任务）
 */
export function mutateSchedulePlan(
  schedule: ScheduleData,
  config: StudioConfig,
  action: ScheduleMutationAction,
): ScheduleData {
  const dayMap = new Map<string, DayPlan>();
  for (const d of schedule.days) {
    dayMap.set(d.date, {
      ...d,
      blocks: d.blocks.map((b) => ({ ...b })),
    });
  }

  if (action.kind === 'postpone_day') {
    const offset = Math.max(1, Math.min(60, Math.round(action.offsetDays ?? 1)));
    const fromDate = action.fromDate;

    if (action.cascadeAllFollowing) {
      // Shift all undone blocks on days >= fromDate forward by `offset` days
      const affectedDates = [...dayMap.keys()].filter((d) => d >= fromDate).sort().reverse();
      for (const dIso of affectedDates) {
        const src = dayMap.get(dIso);
        if (!src) continue;
        const undone = src.blocks.filter((b) => !b.done);
        if (undone.length === 0) continue;
        const keptDone = src.blocks.filter((b) => b.done);
        const targetIso = formatIsoDate(addDays(parseIsoDate(dIso), offset));
        const dst = ensureDayInMap(dayMap, targetIso, src.phase);
        if (dst.blocks.length === 0 && src.title) dst.title = src.title;
        dst.blocks = [...undone, ...dst.blocks];
        if (keptDone.length > 0) {
          src.blocks = keptDone;
        } else {
          dayMap.delete(dIso);
        }
      }
    } else {
      const src = dayMap.get(fromDate);
      if (src) {
        const undone = src.blocks.filter((b) => !b.done);
        if (undone.length > 0) {
          const targetIso =
            action.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(action.targetDate)
              ? action.targetDate
              : formatIsoDate(addDays(parseIsoDate(fromDate), offset));
          if (targetIso !== fromDate) {
            const dst = ensureDayInMap(dayMap, targetIso, src.phase);
            dst.blocks = [...dst.blocks, ...undone];
            src.blocks = src.blocks.filter((b) => b.done);
          }
        }
      }
    }
  } else if (action.kind === 'move_block') {
    const src = dayMap.get(action.fromDate);
    if (src && /^\d{4}-\d{2}-\d{2}$/.test(action.targetDate) && action.targetDate !== action.fromDate) {
      const idx = src.blocks.findIndex((b) => b.id === action.blockId);
      if (idx >= 0) {
        const [moved] = src.blocks.splice(idx, 1);
        const dst = ensureDayInMap(dayMap, action.targetDate, src.phase);
        dst.blocks.push(moved);
      }
    }
  } else if (action.kind === 'update_block') {
    const day = dayMap.get(action.date);
    if (day) {
      day.blocks = day.blocks.map((b) =>
        b.id === action.blockId
          ? {
              ...b,
              title:
                typeof action.patch.title === 'string' && action.patch.title.trim()
                  ? action.patch.title.trim()
                  : b.title,
              subtitle:
                typeof action.patch.subtitle === 'string' ? action.patch.subtitle.trim() : b.subtitle,
              estimatedMin:
                typeof action.patch.estimatedMin === 'number' && action.patch.estimatedMin > 0
                  ? Math.round(action.patch.estimatedMin)
                  : b.estimatedMin,
              type: action.patch.type ?? b.type,
              webUrl:
                action.patch.webUrl !== undefined
                  ? action.patch.webUrl.trim() || undefined
                  : b.webUrl,
            }
          : b,
      );
    }
  } else if (action.kind === 'add_block') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(action.date) && action.block.title.trim()) {
      const day = ensureDayInMap(dayMap, action.date);
      day.blocks.push({
        id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: action.block.type,
        title: action.block.title.trim(),
        subtitle: (action.block.subtitle || '').trim(),
        estimatedMin: Math.max(5, Math.round(action.block.estimatedMin || 30)),
        webUrl: action.block.webUrl?.trim() || undefined,
        done: false,
      });
    }
  } else if (action.kind === 'delete_block') {
    const day = dayMap.get(action.date);
    if (day) {
      day.blocks = day.blocks.filter((b) => b.id !== action.blockId);
    }
  } else if (action.kind === 'delete_blocks') {
    const byDate = new Map<string, Set<string>>();
    for (const item of action.items) {
      if (!item?.date || !item?.blockId) continue;
      let set = byDate.get(item.date);
      if (!set) {
        set = new Set();
        byDate.set(item.date, set);
      }
      set.add(item.blockId);
    }
    for (const [date, ids] of byDate.entries()) {
      const day = dayMap.get(date);
      if (day) {
        day.blocks = day.blocks.filter((b) => !ids.has(b.id));
      }
    }
  } else if (action.kind === 'set_blocks_done') {
    const byDate = new Map<string, Set<string>>();
    for (const item of action.items) {
      if (!item?.date || !item?.blockId) continue;
      let set = byDate.get(item.date);
      if (!set) {
        set = new Set();
        byDate.set(item.date, set);
      }
      set.add(item.blockId);
    }
    for (const [date, ids] of byDate.entries()) {
      const day = dayMap.get(date);
      if (day) {
        day.blocks = day.blocks.map((b) => (ids.has(b.id) ? { ...b, done: action.done } : b));
      }
    }
  } else if (action.kind === 'delete_day') {
    const day = dayMap.get(action.date);
    if (day) {
      if (action.onlyUndone) {
        day.blocks = day.blocks.filter((b) => b.done);
      } else {
        day.blocks = [];
        day.isBufferDay = false;
      }
    }
  } else if (action.kind === 'clear_schedule') {
    if (action.keepCompleted) {
      for (const day of dayMap.values()) {
        day.blocks = day.blocks.filter((b) => b.done);
        if (day.blocks.length === 0) day.isBufferDay = false;
      }
    } else {
      dayMap.clear();
    }
  }

  const days = [...dayMap.values()]
    .filter((d) => d.blocks.length > 0 || d.isBufferDay)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(recalcDay);

  return {
    ...schedule,
    updatedAt: new Date().toISOString(),
    updatedBy: 'user',
    summary: computeScheduleSummary(days, config.targetDate),
    days,
  };
}
