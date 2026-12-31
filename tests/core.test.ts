import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createDefaultConfig,
  createDefaultDshBridgeConfig,
  createDefaultPluginsConfig,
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
import type {
  BiliCoursePreview,
  StudySceneId,
  TaskImportCommitOptions,
  UserPluginRecord,
} from '../src/types/studio';

test('createSampleSchedule generates 7 days across all 5 universal scenes & attaches demo video', () => {
  const scenes: StudySceneId[] = ['general', 'language', 'skill', 'exam', 'research'];
  for (const scene of scenes) {
    const cfg = { ...createDefaultConfig(), scene, startDate: '2026-12-27', targetDate: '2027-04-27' };
    const sched = createSampleSchedule(cfg, true);
    assert.equal(sched.days.length, 7, `scene ${scene} should produce 7 days`);
    const lectureBlock = sched.days.flatMap((d) => d.blocks).find((b) => b.type === 'lecture');
    assert.ok(lectureBlock, `scene ${scene} should contain at least one lecture block`);
    assert.deepEqual(lectureBlock.videoIds, ['sample_demo_video_01']);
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
  assert.equal(byId('timestamp-notes')?.enabled, true);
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
});
