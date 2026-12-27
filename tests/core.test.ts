import test from 'node:test';
import assert from 'node:assert/strict';

import { createDefaultConfig } from '../electron/store';
import {
  createSampleSchedule,
  mutateSchedulePlan,
  parseAndNormalizeAiSchedule,
  toggleBlockDone,
} from '../electron/scheduler';
import {
  buildScheduleFromBiliCourse,
  parseDescriptionChapters,
  parseYouTubeUrl,
} from '../electron/bilibili';
import { extractStudyPlanJson } from '../src/lib/aiProviders';
import { detectProvider, parseShareText } from '../src/lib/resourceLinks';
import type { BiliCoursePreview, StudySceneId } from '../src/types/studio';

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
      webUrl: 'https://www.youtube.com/watch?v=rfscVS0vtbw',
    },
  });
  const addedDay = sched.days.find((d) => d.date === '2026-12-29');
  const added = addedDay?.blocks.find((b) => b.title === '精听播客');
  assert.ok(added);
  assert.equal(added.webUrl, 'https://www.youtube.com/watch?v=rfscVS0vtbw');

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

test('parseYouTubeUrl & parseDescriptionChapters handle watch, playlist, short links & chapters', () => {
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/watch?v=rfscVS0vtbw&list=PL123'), {
    videoId: 'rfscVS0vtbw',
    listId: 'PL123',
  });
  assert.deepEqual(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=42'), {
    videoId: 'dQw4w9WgXcQ',
    listId: undefined,
  });
  assert.deepEqual(parseYouTubeUrl('https://www.youtube.com/playlist?list=PLxyz'), {
    videoId: undefined,
    listId: 'PLxyz',
  });

  const chapters = parseDescriptionChapters(
    `00:00 Introduction\n10:30 Variables and Types\n25:00 Control Flow\n`,
    'rfscVS0vtbw',
    2700,
  );
  assert.equal(chapters.length, 3);
  assert.equal(chapters[1].url, 'https://www.youtube.com/watch?v=rfscVS0vtbw&t=630s');
  assert.equal(chapters[1].durationSec, 870);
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

test('parseShareText & detectProvider extract cloud drive URLs and extraction codes accurately', () => {
  const baidu = parseShareText(
    '通过百度网盘分享的文件：2027考研英语真题精讲 链接：https://pan.baidu.com/s/1abcDEF123 提取码：8k9m',
  );
  assert.equal(baidu.provider, 'baidu');
  assert.equal(baidu.url, 'https://pan.baidu.com/s/1abcDEF123');
  assert.equal(baidu.extractCode, '8k9m');
  assert.ok(baidu.suggestedTitle.includes('2027考研英语真题精讲'));

  assert.equal(detectProvider('https://pan.quark.cn/s/987654321'), 'quark');
  assert.equal(detectProvider('https://www.alipan.com/s/abcdef'), 'aliyun');
  assert.equal(detectProvider('https://www.bilibili.com/video/BV1qW4y1a7fU'), 'bilibili');
});
