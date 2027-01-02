import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDefaultConfig,
  createDefaultDshBridgeConfig,
  createDefaultPluginsConfig,
  normalizeMistakesList,
  normalizeNotesWorkspaceData,
} from '../electron/store';
import {
  buildScheduleFromTaskDraft,
  createEmptySchedule,
  createSampleSchedule,
  mutateSchedulePlan,
  parseAndNormalizeAiSchedule,
  toggleBlockDone,
} from '../electron/scheduler';
import {
  buildScheduleFromBiliCourse,
} from '../electron/bilibili';
import { extractStudyPlanJson } from '../src/lib/aiProviders';
import {
  canUseInlineApi,
  formatNotionAiError,
  getNotionAiGroupLabels,
  getNotionAiPresets,
  markdownToNoteBlocks,
} from '../src/lib/notionAi';
import { formatDateShort, getStageMetaMap } from '../src/lib/format';
import { getSceneList, getWebToolPresets } from '../src/lib/scenes';
import {
  buildDraftFromTextPlan,
  DEFAULT_TASK_MINUTES,
} from '../src/importers/tasks/textPlanImporter';
import { PluginRegistry, pluginRegistry } from '../src/core/pluginRegistry';
import {
  BUILTIN_PLUGIN_MANIFESTS,
  getLocalizedPluginManifest,
  registerBuiltinPlugins,
} from '../src/plugins/builtinPlugins';
import {
  applyFsrsReviewToMistake,
  computeCardRetentionPercent,
  createInitialFsrsState,
  formatFsrsInterval,
  getFsrsRatingMeta,
  hydrateFsrsFromMistake,
  isMistakeDue,
  previewFsrsIntervals,
  reviewFsrsState,
} from '../src/lib/fsrs';
import {
  buildGlobalSearchItems,
  buildPageConnections,
  extractWikiLinks,
  resolveWikiTargetPage,
} from '../src/lib/knowledgeGraph';
import {
  appendDistilledBlocksToWorkspace,
  heuristicDistillQaToBlocks,
} from '../src/lib/aiDistill';
import {
  buildAiMemoryPromptBlock,
  createDefaultAiMemory,
  extractMemoryCandidateFromText,
  normalizeAiMemoryData,
  selectRelevantMemories,
  upsertAiMemoryItem,
} from '../src/lib/aiMemory';
import {
  buildAppHelpPromptBlock,
  buildSanitizedStudioDiagnostic,
  isAppHelpQuestion,
} from '../src/lib/appHelpManual';
import {
  SHORTCUT_DISABLED,
  findShortcutConflicts,
  keyboardEventToCombo,
  matchesShortcut,
  normalizeShortcutCombo,
  resolveShortcutMap,
} from '../src/lib/shortcuts';
import {
  extractWorkspaceActionPlan,
  isWorkspaceCustomizationQuestion,
  sanitizePluginSlug,
} from '../src/lib/aiWorkspaceActions';
import type {
  BiliCoursePreview,
  MistakeItem,
  NotePage,
  NotesWorkspaceData,
  StudySceneId,
  TaskImportCommitOptions,
  UserPluginRecord,
} from '../src/types/studio';

test('createSampleSchedule generates 7 days across all 5 universal scenes & attaches Bilibili demo video', () => {
  const scenes: StudySceneId[] = ['general', 'language', 'skill', 'exam', 'research'];
  for (const scene of scenes) {
    const cfg = { ...createDefaultConfig(), scene, startDate: '2026-12-27', targetDate: '2027-04-27' };
    const sched = createSampleSchedule(cfg, true);
    assert.equal(sched.days.length, 7, `scene ${scene} should produce 7 days`);
    const lectureBlock = sched.days.flatMap((d) => d.blocks).find((b) => b.type === 'lecture');
    assert.ok(lectureBlock, `scene ${scene} should contain at least one lecture block`);
    assert.equal(lectureBlock.videoIds, undefined);
    assert.equal(lectureBlock.webUrl, 'https://www.bilibili.com/video/BV1xE2tzoEfa');
    assert.equal(lectureBlock.biliBvid, 'BV1xE2tzoEfa');
  }
});

test('mutateSchedulePlan supports postpone_day, cascadeAllFollowing, move_block, add/edit/delete', () => {
  const cfg = { ...createDefaultConfig(), startDate: '2026-12-27', targetDate: '2027-04-27' };
  let sched = createSampleSchedule(cfg, false);
  const day1 = sched.days[0];
  const day1Count = day1.blocks.length;

  // Mark block 0 done, then postpone day 1 by 1 day: done stays on day 1, undone moves to day 2
  sched = toggleBlockDone(sched, cfg.targetDate, day1.date, day1.blocks[0].id, true);
  sched = mutateSchedulePlan(sched, cfg, {
    kind: 'postpone_day',
    fromDate: day1.date,
    offsetDays: 1,
    cascadeAllFollowing: false,
  });

  const updatedDay1 = sched.days.find((d) => d.date === '2026-12-27');
  const updatedDay2 = sched.days.find((d) => d.date === '2026-12-28');
  assert.equal(updatedDay1?.blocks.length, 1);
  assert.equal(updatedDay1?.blocks[0].done, true);
  assert.ok((updatedDay2?.blocks.length ?? 0) >= day1Count);

  // Add a custom webUrl-linked block and edit it
  sched = mutateSchedulePlan(sched, cfg, {
    kind: 'add_block',
    date: '2026-12-29',
    block: {
      type: 'lecture',
      title: '精听播客',
      subtitle: 'BBC 6 Minute English',
      estimatedMin: 30,
      webUrl: 'https://www.bilibili.com/video/BV1qW4y1a7fU?p=1',
    },
  });
  const addedDay = sched.days.find((d) => d.date === '2026-12-29');
  const added = addedDay?.blocks.find((b) => b.title === '精听播客');
  assert.ok(added);
  assert.equal(added.webUrl, 'https://www.bilibili.com/video/BV1qW4y1a7fU?p=1');

  // Cascade remaining days from 2026-12-28 forward by 2 days
  const beforeMaxDate = sched.days[sched.days.length - 1].date;
  sched = mutateSchedulePlan(sched, cfg, {
    kind: 'postpone_day',
    fromDate: '2026-12-28',
    offsetDays: 2,
    cascadeAllFollowing: true,
  });
  const afterMaxDate = sched.days[sched.days.length - 1].date;
  assert.ok(afterMaxDate > beforeMaxDate, 'cascading should push last scheduled date forward');
});

test('extractStudyPlanJson & parseAndNormalizeAiSchedule parse fenced AI replies cleanly', () => {
  const aiReply = [
    '好的，为你排好未来两天的英语学习计划：',
    '```study-plan-json',
    JSON.stringify({
      days: [
        {
          date: '2026-12-28',
          phase: 'foundation',
          title: '精读与听力入门',
          isBufferDay: false,
          blocks: [
            { type: 'lecture', title: '精听 1 篇', subtitle: 'BBC', estimatedMin: 30 },
            { type: 'review', title: '复习生词', subtitle: '15 个表达', estimatedMin: 20 },
          ],
        },
      ],
    }),
    '```',
    '祝学习顺利！',
  ].join('\n');

  const extracted = extractStudyPlanJson(aiReply);
  assert.ok(extracted);
  const cfg = createDefaultConfig();
  const normalized = parseAndNormalizeAiSchedule(extracted, cfg, null);
  assert.equal(normalized.days.length, 1);
  assert.equal(normalized.days[0].blocks.length, 2);
  assert.equal(normalized.days[0].totalEstMin, 50);
});

test('buildScheduleFromBiliCourse splits episodes across days with exact episode webUrl bindings', () => {
  const cfg = { ...createDefaultConfig(), playbackSpeed: 1.0, startDate: '2026-12-27' };
  const preview: BiliCoursePreview = {
    bvid: 'BV1Test12345',
    platform: 'bilibili',
    title: '高等数学强化课',
    owner: '测试老师',
    totalDurationSec: 10800,
    sourceKind: 'multipage',
    episodes: [
      { index: 1, title: '第 1 讲 极限', durationSec: 3600, url: 'https://www.bilibili.com/video/BV1Test12345?p=1', bvid: 'BV1Test12345', page: 1 },
      { index: 2, title: '第 2 讲 导数', durationSec: 3600, url: 'https://www.bilibili.com/video/BV1Test12345?p=2', bvid: 'BV1Test12345', page: 2 },
      { index: 3, title: '第 3 讲 积分', durationSec: 3600, url: 'https://www.bilibili.com/video/BV1Test12345?p=3', bvid: 'BV1Test12345', page: 3 },
    ],
  };

  const sched = buildScheduleFromBiliCourse(
    { preview, startDate: '2026-12-27', dailyMinutes: 70, mode: 'replace' },
    cfg,
    null,
  );
  assert.equal(sched.days.length, 3);
  assert.equal(sched.days[0].blocks[0].webUrl, 'https://www.bilibili.com/video/BV1Test12345?p=1');
  assert.equal(sched.days[2].blocks[0].webUrl, 'https://www.bilibili.com/video/BV1Test12345?p=3');
});

test('buildScheduleFromTaskDraft packs draft items into daily plans & keeps web/video/book bindings', () => {
  const config = {
    ...createDefaultConfig(),
    startDate: '2026-12-28',
    targetDate: '2027-04-28',
    bufferWeekday: 0,
    dailyMinutes: 80,
  };
  const base = createEmptySchedule(config);
  const options: TaskImportCommitOptions = {
    draft: {
      sourceId: 'test-draft',
      sourceLabel: '测试清单',
      courseTitle: '高数强化课',
      items: [
        {
          title: '第 1 讲 极限',
          estimatedMin: 40,
          type: 'lecture',
          webUrl: 'https://www.bilibili.com/video/BV1Test12345?p=1',
          biliBvid: 'BV1Test12345',
          biliPart: 1,
        },
        {
          title: '第 2 讲 导数',
          estimatedMin: 40,
          type: 'lecture',
          webUrl: 'https://www.bilibili.com/video/BV1Test12345?p=2',
          biliBvid: 'BV1Test12345',
          biliPart: 2,
        },
        {
          title: '配套练习 1',
          subtitle: '习题册 P12',
          estimatedMin: 40,
          type: 'exercise',
          videoIds: ['video_ex_1'],
          bookId: 'book_wb_1',
        },
      ],
      totalMinutes: 120,
    },
    startDate: '2026-12-28',
    dailyMinutes: 80,
    mode: 'replace',
  };

  const next = buildScheduleFromTaskDraft(options, config, base);
  assert.equal(next.days.length, 2);
  assert.equal(next.days[0].date, '2026-12-28');
  assert.equal(next.days[0].blocks.length, 2);
  assert.equal(next.days[0].totalEstMin, 80);
  assert.equal(next.days[0].blocks[0].webUrl, 'https://www.bilibili.com/video/BV1Test12345?p=1');
  assert.equal(next.days[0].blocks[0].biliBvid, 'BV1Test12345');
  assert.equal(next.days[0].blocks[0].biliPart, 1);
  assert.equal(next.days[1].date, '2026-12-29');
  assert.equal(next.days[1].blocks.length, 1);
  assert.equal(next.days[1].blocks[0].title, '配套练习 1');
  assert.deepEqual(next.days[1].blocks[0].videoIds, ['video_ex_1']);
  assert.equal(next.days[1].blocks[0].bookId, 'book_wb_1');
  assert.equal(next.summary.totalBlocks, 3);
  assert.equal(next.summary.completedBlocks, 0);
  assert.equal(next.updatedBy, 'user');
});

test('textPlanImporter parses markdown checklist lines with durations & section subtitles', () => {
  const draft = buildDraftFromTextPlan(
    [
      '# 第一周 · 基础',
      '- [ ] 英语精读 45分钟',
      '- 高数极限 1.5小时',
      '2. 背单词',
      '- 纯符号行：',
    ].join('\n'),
  );
  assert.equal(draft.items.length, 3);
  assert.equal(draft.items[0].title, '英语精读');
  assert.equal(draft.items[0].estimatedMin, 45);
  assert.equal(draft.items[0].subtitle, '第一周 · 基础');
  assert.equal(draft.items[1].title, '高数极限');
  assert.equal(draft.items[1].estimatedMin, 90);
  assert.equal(draft.items[2].title, '背单词');
  assert.equal(draft.items[2].estimatedMin, DEFAULT_TASK_MINUTES);
  assert.equal(draft.totalMinutes, 45 + 90 + DEFAULT_TASK_MINUTES);
});

test('pluginRegistry enables builtin plugins by default except optional dsh-bridge', () => {
  const registry = new PluginRegistry();
  for (const manifest of BUILTIN_PLUGIN_MANIFESTS) registry.registerBuiltin({ manifest });

  const defaults = registry.listAll({});
  const byId = (id: string) => defaults.find((p) => p.manifest.id === id);
  assert.equal(byId('custom-boards')?.enabled, true);
  assert.equal(byId('web-embeds')?.enabled, true);
  assert.equal(byId('ai-assistant')?.enabled, true);
  assert.equal(byId('timestamp-notes')?.enabled, false);
  assert.equal(byId('dsh-bridge')?.enabled, false);
  assert.deepEqual(
    registry
      .getBySlot('sidebar', {})
      .map((p) => p.manifest.id)
      .sort(),
    ['custom-boards', 'web-embeds'],
  );

  const withDsh = registry.listAll({ 'dsh-bridge': true });
  assert.equal(withDsh.find((p) => p.manifest.id === 'dsh-bridge')?.enabled, true);
  const boardsOff = registry.getBySlot('sidebar', { 'custom-boards': false });
  assert.equal(boardsOff.some((p) => p.manifest.id === 'custom-boards'), false);

  const userRecord: UserPluginRecord = {
    manifest: {
      id: 'my-study-tool',
      name: '我的学习小工具',
      version: '1.0.0',
      description: '测试用户插件',
      category: 'user',
      slots: ['sidebar'],
      defaultEnabled: true,
      entryType: 'html-widget',
    },
    dirPath: 'data/plugins/my-study-tool',
    valid: true,
    loadedAt: new Date().toISOString(),
  };
  registry.syncUserPlugins([userRecord]);
  assert.ok(
    registry
      .getBySlot('sidebar', {})
      .some((p) => p.origin === 'user' && p.manifest.id === 'my-study-tool'),
  );

  // 全局注册表单例的幂等注册（重复调用不会产生重复条目）
  registerBuiltinPlugins();
  registerBuiltinPlugins();
  assert.equal(
    pluginRegistry.listAll({}).filter((p) => p.manifest.id === 'dsh-bridge').length,
    1,
  );
});

test('DSH bridge stays off by default: config normalization keeps optional extension silent', () => {
  const config = createDefaultConfig();
  assert.equal(config.dshBridge.enabled, false);
  assert.equal(config.dshBridge.mode, 'auto-detect');
  assert.equal(config.dshBridge.enableLocalBridge, true);
  assert.equal(config.dshBridge.bridgePort, 17862);
  assert.equal(config.dshBridge.autoSyncContext, true);
  assert.equal(config.plugins.enabledPlugins['dsh-bridge'], false);
  assert.equal(config.plugins.enabledPlugins['custom-boards'], true);
  assert.deepEqual(config.roots, []);
  assert.deepEqual(createDefaultDshBridgeConfig(), config.dshBridge);
  assert.deepEqual(createDefaultPluginsConfig(), config.plugins);

  const dshManifest = BUILTIN_PLUGIN_MANIFESTS.find((m) => m.id === 'dsh-bridge');
  assert.equal(dshManifest?.defaultEnabled, false);
  assert.equal(dshManifest?.builtin, true);
});

test('markdownToNoteBlocks parses Notion headings, toggles, callouts, indented lists & code cleanly', () => {
  const md = [
    '```markdown',
    '# 核心框架',
    '> [!TIP] 先搭框架再填细节',
    '- [ ] 完成一轮精读',
    '  - [x] 核对核心公式',
    '<details><summary>什么是流动性陷阱？</summary>',
    '名义利率逼近零下界时，货币需求弹性趋于无穷大。',
    '</details>',
    '```ts',
    'const x = 1;',
    '```',
    '---',
    '```',
  ].join('\n');

  const blocks = markdownToNoteBlocks(md);
  assert.equal(blocks.length, 7);
  assert.equal(blocks[0].type, 'heading1');
  assert.equal(blocks[0].content, '核心框架');
  assert.equal(blocks[1].type, 'callout');
  assert.equal(blocks[1].calloutTone, 'sage');
  assert.equal(blocks[2].type, 'todo');
  assert.equal(blocks[2].checked, false);
  assert.equal(blocks[3].type, 'todo');
  assert.equal(blocks[3].checked, true);
  assert.equal(blocks[3].indent, 1);
  assert.equal(blocks[4].type, 'toggle');
  assert.equal(blocks[4].collapsed, true);
  assert.equal(blocks[4].content, '什么是流动性陷阱？');
  assert.ok(blocks[4].childrenText?.includes('货币需求弹性'));
  assert.equal(blocks[5].type, 'code');
  assert.equal(blocks[5].language, 'ts');
  assert.equal(blocks[6].type, 'divider');

  const defaultCfg = createDefaultConfig();
  assert.equal(
    canUseInlineApi({ ...defaultCfg.ai, mode: 'webview', providerPreset: 'ollama', apiKey: '' }).ready,
    false,
  );
  assert.equal(
    canUseInlineApi({ ...defaultCfg.ai, mode: 'api', providerPreset: 'ollama', apiKey: '' }).ready,
    true,
  );
  assert.equal(canUseInlineApi({ ...defaultCfg.ai, providerPreset: 'deepseek', apiKey: '' }).ready, false);
  assert.equal(canUseInlineApi({ ...defaultCfg.ai, providerPreset: 'deepseek', apiKey: 'sk-test' }).ready, true);

  assert.ok(
    formatNotionAiError(new TypeError('Failed to fetch'), {
      ...defaultCfg.ai,
      providerPreset: 'ollama',
      apiBaseUrl: 'http://127.0.0.1:11434/v1',
    }).includes('Ollama'),
  );
  assert.ok(
    formatNotionAiError(new Error('HTTP 401 Unauthorized'), defaultCfg.ai).includes('API Key'),
  );
});

test('English localization helpers emit zero CJK characters across scenes, stages, dates, AI & plugins', () => {
  const CJK = /[\u4e00-\u9fff]/;
  const assertNoCjk = (label: string, text: string) => {
    assert.equal(CJK.test(text), false, `Found CJK leak in ${label}: ${text}`);
  };

  for (const scene of getSceneList('en')) {
    assertNoCjk(`scene.${scene.id}`, JSON.stringify(scene));
  }
  assertNoCjk('webToolPresets', JSON.stringify(getWebToolPresets('en')));
  assertNoCjk('stageMeta', JSON.stringify(getStageMetaMap('en')));
  assertNoCjk('formatDateShort', formatDateShort('2026-12-31', 'en'));
  assertNoCjk('notionAiGroups', JSON.stringify(getNotionAiGroupLabels('en')));
  assertNoCjk('notionAiPresets', JSON.stringify(getNotionAiPresets('en')));

  const defaultCfg = createDefaultConfig();
  assert.equal(defaultCfg.language, 'zh-CN');
  assertNoCjk('canUseInlineApi(en)', JSON.stringify(canUseInlineApi(defaultCfg.ai, 'en')));
  assertNoCjk(
    'formatNotionAiError(en,401)',
    formatNotionAiError(new Error('HTTP 401 Unauthorized'), defaultCfg.ai, 'en'),
  );
  assertNoCjk(
    'formatNotionAiError(en,fetch)',
    formatNotionAiError(new TypeError('Failed to fetch'), { ...defaultCfg.ai, providerPreset: 'ollama' }, 'en'),
  );
  for (const manifest of BUILTIN_PLUGIN_MANIFESTS) {
    assertNoCjk(`plugin.${manifest.id}`, JSON.stringify(getLocalizedPluginManifest(manifest, 'en')));
  }
  assertNoCjk('fsrsRatingMeta(en)', JSON.stringify(getFsrsRatingMeta('en')));
  assertNoCjk('formatFsrsInterval(en)', `${formatFsrsInterval(1, 'en')} ${formatFsrsInterval(45, 'en')}`);
});

test('FSRS engine enforces rating monotonicity, handles lapses & migrates legacy 3/7/14/30 cards', () => {
  const today = '2027-01-02';
  const fresh = createInitialFsrsState();
  const rAgain = reviewFsrsState(fresh, 1, today);
  const rHard = reviewFsrsState(fresh, 2, today);
  const rGood = reviewFsrsState(fresh, 3, today);
  const rEasy = reviewFsrsState(fresh, 4, today);

  assert.equal(rAgain.intervalDays, 1);
  assert.equal(rAgain.nextState.lapses, 1);
  assert.ok(rAgain.intervalDays <= rHard.intervalDays);
  assert.ok(rHard.intervalDays <= rGood.intervalDays);
  assert.ok(rGood.intervalDays < rEasy.intervalDays);

  // Subsequent Good review grows stability & interval; Again resets interval to 1 and increments lapses
  const afterGood = reviewFsrsState(rGood.nextState, 3, rGood.nextReviewDate);
  assert.ok(afterGood.intervalDays > rGood.intervalDays);
  const afterLapse = reviewFsrsState(afterGood.nextState, 1, afterGood.nextReviewDate);
  assert.equal(afterLapse.intervalDays, 1);
  assert.equal(afterLapse.nextState.lapses, 1);
  assert.equal(afterLapse.nextState.state, 'relearning');

  // Legacy card without `fsrs` migrates transparently
  const legacyCard: MistakeItem = {
    id: 'mis_legacy_1',
    createdAt: '2026-12-20T00:00:00.000Z',
    title: '泰勒展开余项估计',
    stage: 'foundation',
    category: '数学',
    unitLabel: '',
    source: '课后练习',
    tags: ['高数'],
    note: '注意佩亚诺与拉格朗日余项区分',
    reviewCount: 2,
    nextReviewDate: '2027-01-01',
    mastered: false,
  };
  const hydrated = hydrateFsrsFromMistake(legacyCard, today);
  assert.equal(hydrated.reps, 2);
  assert.ok(hydrated.stability >= 7);
  assert.equal(isMistakeDue(legacyCard, today), true);

  const preview = previewFsrsIntervals(legacyCard, today);
  assert.equal(preview[1], 1);
  assert.ok(preview[2] <= preview[3]);
  assert.ok(preview[3] < preview[4]);

  const retention = computeCardRetentionPercent(legacyCard, today);
  assert.ok(retention !== null && retention >= 0 && retention <= 100);

  const { patch } = applyFsrsReviewToMistake(legacyCard, 3, today);
  assert.equal(patch.reviewCount, 3);
  assert.ok((patch.nextReviewDate ?? '') > today);
});

test('knowledgeGraph extracts [[wiki-links]] ignoring code, builds backlinks & global search index', () => {
  const text = '复习 [[CAPM 模型]] 和 [[有效市场假说|EMH]]，不要匹配 `[[代码里的双括号]]` 或 ```\n[[Fence]]\n```';
  const links = extractWikiLinks(text);
  assert.equal(links.length, 2);
  assert.equal(links[0].target, 'CAPM 模型');
  assert.equal(links[1].target, '有效市场假说');
  assert.equal(links[1].alias, 'EMH');

  const now = '2027-01-02T10:00:00.000Z';
  const pageA: NotePage = {
    id: 'page_capm',
    parentId: null,
    title: 'CAPM 模型',
    icon: '📐',
    tags: ['金融'],
    blocks: [
      { id: 'b1', type: 'paragraph', content: '参考 [[有效市场假说]]' },
      { id: 'b2', type: 'bookmark', content: '431讲义 P.42', bookId: 'book_1', bookTitle: '431讲义', pdfPage: 42 },
      { id: 'b3', type: 'toggle', content: 'Beta 系数的定义？', childrenText: '$\\beta_i = \\frac{Cov(R_i, R_m)}{Var(R_m)}$', mistakeId: 'card_1' },
    ],
    createdAt: now,
    updatedAt: now,
  };
  const pageB: NotePage = {
    id: 'page_emh',
    parentId: null,
    title: '有效市场假说',
    icon: '📝',
    tags: ['金融'],
    blocks: [{ id: 'b4', type: 'paragraph', content: '与 [[CAPM 模型]] 联合检验' }],
    createdAt: now,
    updatedAt: now,
  };
  const card: MistakeItem = {
    id: 'card_1',
    createdAt: now,
    title: 'Beta 系数的定义？',
    answer: '$\\beta_i = \\frac{Cov(R_i, R_m)}{Var(R_m)}$',
    cardKind: 'flashcard',
    stage: 'foundation',
    category: '金融',
    unitLabel: 'CAPM 模型',
    source: '其他',
    tags: ['金融'],
    note: '',
    reviewCount: 0,
    nextReviewDate: '2027-01-02',
    mastered: false,
    sourceNotePageId: 'page_capm',
    sourceNoteBlockId: 'b3',
  };

  assert.equal(resolveWikiTargetPage('capm 模型', [pageA, pageB])?.id, 'page_capm');

  const conn = buildPageConnections(pageA, [pageA, pageB], [card]);
  assert.equal(conn.incomingBacklinks.length, 1);
  assert.equal(conn.incomingBacklinks[0].sourcePageId, 'page_emh');
  assert.equal(conn.linkedMistakes.length, 1);
  assert.equal(conn.linkedMistakes[0].id, 'card_1');
  assert.ok(conn.outgoingResources.some((r) => r.kind === 'pdf' && r.pdfPage === 42));
  assert.ok(conn.outgoingResources.some((r) => r.kind === 'page' && r.targetPageId === 'page_emh'));

  const searchResults = buildGlobalSearchItems({
    pages: [pageA, pageB],
    books: [],
    mistakes: [card],
    schedule: null,
    todayIso: '2027-01-02',
    query: 'beta',
  });
  assert.ok(searchResults.some((item) => item.kind === 'card' && item.id === 'card:card_1'));
});

test('aiDistill strips conversational fluff, builds toggle card + PDF anchor & merges cleanly', () => {
  const distilled = heuristicDistillQaToBlocks({
    question: '什么是无风险套利？',
    answer: [
      '好的，这是一个很好的问题！下面我为你详细解答：',
      '- 零初始投入即可构造正现金流组合',
      '- 不承担任何系统性或非系统性风险',
      '- 一价定律要求无套利均衡下相同现金流资产价格相等',
      '希望以上回答对你有帮助！',
    ].join('\n'),
    source: { bookId: 'bk_431', bookTitle: '公司理财讲义', pdfPage: 18 },
    lang: 'zh-CN',
  });

  assert.equal(distilled.topic, '什么是无风险套利？');
  assert.ok(distilled.blocks.some((b) => b.type === 'toggle'));
  assert.ok(distilled.blocks.some((b) => b.type === 'bookmark' && b.bookId === 'bk_431' && b.pdfPage === 18));
  assert.equal(
    distilled.blocks.some((b) => b.content.includes('希望以上回答对你有帮助')),
    false,
  );

  const emptyWs: NotesWorkspaceData = { pages: [] };
  const mergedInbox = appendDistilledBlocksToWorkspace(emptyWs, {
    blocks: distilled.blocks,
    targetMode: 'ai-inbox',
    lang: 'zh-CN',
  });
  assert.equal(mergedInbox.nextWorkspace.pages.length, 1);
  assert.equal(mergedInbox.targetPageTitle, 'AI 答疑复盘');
  assert.ok(mergedInbox.nextWorkspace.pages[0].blocks.length >= distilled.blocks.length);
});

test('store sanitizers defend against malformed mistakes & notes payloads without crashing', () => {
  const dirtyMistakes = normalizeMistakesList([
    null,
    42,
    { id: 'dup', title: '有效卡', stage: 'invalid_stage', nextReviewDate: 'bad-date', fsrs: { stability: -5, difficulty: 99, state: 'weird' } },
    { id: 'dup', title: '重复 ID 应被忽略' },
  ]);
  assert.equal(dirtyMistakes.length, 1);
  assert.equal(dirtyMistakes[0].stage, 'foundation');
  assert.match(dirtyMistakes[0].nextReviewDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(dirtyMistakes[0].fsrs?.stability, 1);
  assert.equal(dirtyMistakes[0].fsrs?.difficulty, 10);
  assert.equal(dirtyMistakes[0].fsrs?.state, 'new');

  const dirtyNotes = normalizeNotesWorkspaceData({
    pages: [
      { id: 'p1', title: '测试页', blocks: [{ id: 'b1', type: 'unknown_type', content: 'hello' }] },
      { id: 'p1', title: '重复页应被去重', blocks: [] },
    ],
    activePageId: 'non_existent',
  });
  assert.ok(dirtyNotes);
  assert.equal(dirtyNotes.pages.length, 1);
  assert.equal(dirtyNotes.activePageId, 'p1');
  assert.equal(dirtyNotes.pages[0].blocks[0].type, 'paragraph');
});

test('aiMemory engine sanitizes, deduplicates, ranks by pin + relevance, and respects prompt budget', () => {
  const clean = normalizeAiMemoryData({
    items: [
      null,
      { id: 'm1', category: 'invalid', content: '  ' },
      { id: 'm2', category: 'profile', content: '金融本科在读，正在备考431金融专硕', pinned: true },
    ],
  });
  assert.equal(clean.items.length, 1);
  assert.equal(clean.items[0].id, 'm2');

  let state = createDefaultAiMemory();
  const r1 = upsertAiMemoryItem(state, {
    category: 'preference',
    content: '讲解数学或金融推导时先给直观直觉，再给公式推导',
    pinned: true,
  });
  state = r1.data;
  const rDup = upsertAiMemoryItem(state, {
    category: 'preference',
    content: '讲解数学或金融推导时，先给直观直觉再给公式推导。',
  });
  assert.equal(rDup.deduplicated, true);
  assert.equal(rDup.data.items.length, 1);

  state = upsertAiMemoryItem(rDup.data, {
    category: 'weakness',
    content: '货币乘数与超额准备金率变动方向容易混淆',
  }).data;
  state = upsertAiMemoryItem(state, {
    category: 'knowledge',
    content: '英语二阅读细节题先定位题干关键词再回原文比对',
  }).data;

  const ranked = selectRelevantMemories(state.items, '帮我讲讲货币乘数公式怎么推导', 2);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].pinned, true);
  assert.ok(ranked[1].content.includes('货币乘数'));

  const promptBlock = buildAiMemoryPromptBlock(state.items, '货币乘数', 180, 'zh-CN');
  assert.ok(promptBlock.length > 0 && promptBlock.length <= 185);
  assert.ok(promptBlock.includes('偏好'));

  const extracted = extractMemoryCandidateFromText('好的，你在货币乘数推导这里总是错，建议多练。', 'assistant');
  assert.equal(extracted.category, 'weakness');
  assert.equal(extracted.content.startsWith('好的'), false);
});

test('mutateSchedulePlan supports batch delete_blocks, set_blocks_done, delete_day, and clear_schedule', () => {
  const cfg = { ...createDefaultConfig(), startDate: '2026-12-27', targetDate: '2027-04-27' };
  let sched = createSampleSchedule(cfg, true);
  const firstDay = sched.days[0];
  const secondDay = sched.days[1];
  const totalBefore = sched.summary.totalBlocks;

  sched = mutateSchedulePlan(sched, cfg, {
    kind: 'set_blocks_done',
    items: [{ date: firstDay.date, blockId: firstDay.blocks[0].id }],
    done: true,
  });
  assert.equal(sched.days[0].blocks[0].done, true);

  sched = mutateSchedulePlan(sched, cfg, {
    kind: 'delete_blocks',
    items: [
      { date: firstDay.date, blockId: firstDay.blocks[1].id },
      { date: secondDay.date, blockId: secondDay.blocks[0].id },
    ],
  });
  assert.equal(sched.summary.totalBlocks, totalBefore - 2);

  sched = mutateSchedulePlan(sched, cfg, { kind: 'clear_schedule', keepCompleted: true });
  assert.equal(sched.summary.totalBlocks, 1);
  assert.equal(sched.summary.completedBlocks, 1);

  sched = mutateSchedulePlan(sched, cfg, { kind: 'clear_schedule', keepCompleted: false });
  assert.equal(sched.days.length, 0);
  assert.equal(sched.summary.totalBlocks, 0);
});

test('FSRS targetRetention adjusts interval lengths monotonically (0.85 > 0.90 > 0.93)', () => {
  const reviewed = {
    stability: 12,
    difficulty: 5,
    elapsedDays: 10,
    scheduledDays: 10,
    reps: 3,
    lapses: 0,
    state: 'review' as const,
    lastReviewDate: '2026-12-20',
  };
  const relaxed = reviewFsrsState(reviewed, 3, '2026-12-30', 0.85).intervalDays;
  const balanced = reviewFsrsState(reviewed, 3, '2026-12-30', 0.9).intervalDays;
  const sprint = reviewFsrsState(reviewed, 3, '2026-12-30', 0.93).intervalDays;
  assert.ok(relaxed > balanced, `expected 0.85 (${relaxed}) > 0.90 (${balanced})`);
  assert.ok(balanced > sprint, `expected 0.90 (${balanced}) > 0.93 (${sprint})`);
});

test('appHelpManual detects software usage questions and never leaks API keys in diagnostics', () => {
  assert.equal(isAppHelpQuestion('Study Studio 怎么批量删除计划？'), true);
  assert.equal(isAppHelpQuestion('API Key 在哪里填，测试连接 401 怎么办？'), true);
  assert.equal(isAppHelpQuestion('FSRS 目标保持率怎么调？'), true);
  assert.equal(isAppHelpQuestion('帮我推导一下凯恩斯货币需求函数'), false);

  const cfg = createDefaultConfig();
  cfg.ai.apiKey = 'sk-super-secret-do-not-leak-99999';
  const diag = buildSanitizedStudioDiagnostic(cfg, {
    totalTasks: 41,
    completedTasks: 3,
    notePages: 5,
    mistakes: 12,
    aiMemoryItems: 4,
    localVideos: 0,
    localBooks: 2,
  });
  assert.equal(diag.includes('sk-super-secret'), false);
  assert.ok(diag.includes('已填密钥：是'));

  const fullPrompt = buildAppHelpPromptBlock(cfg, {
    totalTasks: 41,
    completedTasks: 3,
    notePages: 5,
    mistakes: 12,
    aiMemoryItems: 4,
    localVideos: 0,
    localBooks: 2,
  });
  assert.ok(fullPrompt.includes('批量管理'));
  assert.ok(fullPrompt.includes('实验室功能'));
  assert.equal(fullPrompt.includes('sk-super-secret'), false);
});

test('shortcuts engine normalizes combos, guards plain typing, matches events, and flags conflicts', () => {
  assert.equal(normalizeShortcutCombo('cmd + shift + s'), 'Ctrl+Shift+S');
  assert.equal(normalizeShortcutCombo('alt + n'), 'Alt+N');
  assert.equal(normalizeShortcutCombo('f11'), 'F11');
  assert.equal(normalizeShortcutCombo('disabled'), SHORTCUT_DISABLED);
  // Reject plain characters and lone modifiers so typing is never hijacked
  assert.equal(normalizeShortcutCombo('a'), '');
  assert.equal(normalizeShortcutCombo('Shift+A'), '');
  assert.equal(normalizeShortcutCombo('Ctrl'), '');

  const ev = { key: 'k', code: 'KeyK', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false };
  assert.equal(keyboardEventToCombo(ev), 'Ctrl+K');
  assert.equal(matchesShortcut(ev, 'Ctrl+K'), true);
  assert.equal(matchesShortcut(ev, SHORTCUT_DISABLED), false);

  const resolved = resolveShortcutMap({
    toggle_quick_note: 'Ctrl+K',
    open_settings: 'disabled',
    nav_plan: 'invalid-key',
  });
  assert.equal(resolved.toggle_quick_note, 'Ctrl+K');
  assert.equal(resolved.open_settings, SHORTCUT_DISABLED);
  assert.equal(resolved.nav_plan, 'Ctrl+1'); // invalid falls back to default

  const conflicts = findShortcutConflicts(resolved);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].combo, 'Ctrl+K');
  assert.ok(conflicts[0].actions.includes('command_palette'));
  assert.ok(conflicts[0].actions.includes('toggle_quick_note'));
});

test('aiWorkspaceActions extracts valid fenced plans and rejects unsafe URLs or path-traversal plugin IDs', () => {
  assert.equal(isWorkspaceCustomizationQuestion('帮我把侧边栏的计划改名叫 431 冲刺，并做个番茄钟小工具'), true);
  assert.equal(isWorkspaceCustomizationQuestion('推导一下 IS-LM 曲线'), false);
  assert.equal(sanitizePluginSlug('../evil/path'), '');
  assert.equal(sanitizePluginSlug('Pomodoro Timer!!'), 'pomodoro-timer');

  const aiReply = [
    '已为你定制 431 金融冲刺工作台：',
    '```study-studio-actions',
    JSON.stringify({
      summary: '431 金融专硕工作台定制',
      actions: [
        {
          type: 'update_config',
          workspaceName: '431 金融冲刺',
          sidebarLabels: { plan: '冲刺计划', mistakes: '错题闪卡' },
          shortcuts: { toggle_quick_note: 'Alt+Q', bad_action: 'Ctrl+X' },
          noteDefaultWidth: 'full',
        },
        {
          type: 'add_custom_tab',
          kind: 'web',
          title: '非法协议应过滤',
          url: 'javascript:alert(1)',
        },
        {
          type: 'add_custom_tab',
          kind: 'web',
          title: '剑桥词典',
          url: 'https://dictionary.cambridge.org/',
        },
        {
          type: 'add_memory',
          category: 'goal',
          content: '2027 备考 431 金融专硕',
          pinned: true,
        },
        {
          type: 'install_html_plugin',
          id: 'finance-formula-card',
          name: '金融公式速查',
          html: '<!doctype html><html><body><h1>Formula</h1></body></html>',
        },
      ],
    }),
    '```',
  ].join('\n');

  const plan = extractWorkspaceActionPlan(aiReply);
  assert.ok(plan);
  assert.equal(plan.summary, '431 金融专硕工作台定制');
  // javascript: tab must be stripped, leaving 4 valid actions
  assert.equal(plan.actions.length, 4);
  assert.equal(plan.actions[0].type, 'update_config');
  if (plan.actions[0].type === 'update_config') {
    assert.equal(plan.actions[0].sidebarLabels?.plan, '冲刺计划');
    assert.equal(plan.actions[0].shortcuts?.toggle_quick_note, 'Alt+Q');
    assert.equal(plan.actions[0].shortcuts?.bad_action, undefined);
  }
  assert.equal(plan.actions[1].type, 'add_custom_tab');
  assert.equal(plan.actions[3].type, 'install_html_plugin');
});
