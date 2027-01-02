/**
 * ============================================================================
 * [PART P16b · Interactive Miniature Operation Demos for Onboarding]
 * File: src/components/onboarding/OnboardingDemoStage.tsx
 * ----------------------------------------------------------------------------
 * 职责：沿用 Study Studio 原生极简纸墨美术风格（paper / ink 令牌），
 *       为新手引导的 5 大核心模块提供「步骤式具体实操演示动画」：
 *   - 借鉴「从 0 到 1 按真实操作步骤串场景」的内容编排；
 *   - 每模块 3 步自动循环演示，点击下方步骤胶囊亦可手动定格细看；
 *   - 自动尊重 prefers-reduced-motion。
 * ============================================================================
 */

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bot,
  Brain,
  Camera,
  Check,
  ChevronRight,
  Layers,
  Link2,
  Maximize2,
  NotebookPen,
  Palette,
  PictureInPicture2,
  Puzzle,
  Sparkles,
  Tv,
} from 'lucide-react';
import { useI18n } from '../../lib/i18n';

export type OnboardingDemoModuleId = 'courses' | 'notes' | 'ai' | 'plugins' | 'appearance';

interface StepMeta {
  zh: string;
  en: string;
}

const MODULE_STEPS: Record<OnboardingDemoModuleId, [StepMeta, StepMeta, StepMeta]> = {
  courses: [
    { zh: '① 贴链接自动排期', en: '1. Paste URL → Plan' },
    { zh: '② 统一全屏与画中画', en: '2. Fullscreen & PiP' },
    { zh: '③ 框选截屏 + 随看随记', en: '3. Snip + Quick Note' },
  ],
  notes: [
    { zh: '① / 插折叠块与公式', en: '1. / Toggle & Math' },
    { zh: '② [[ 自动关联双链', en: '2. [[ Wiki-Links' },
    { zh: '③ 同步 FSRS 间隔刷卡', en: '3. FSRS Active Recall' },
  ],
  ai: [
    { zh: '① 截题发给伴学 AI', en: '1. Ask AI with Snip' },
    { zh: '② 一键精简入笔记', en: '2. Distill to Notes' },
    { zh: '③ 记入长期伴学记忆', en: '3. Save to AI Memory' },
  ],
  plugins: [
    { zh: '① 工坊一键开关插件', en: '1. Toggle in Workshop' },
    { zh: '② 侧栏实时增删排序', en: '2. Live Sidebar Reorder' },
    { zh: '③ 零编译自建小工具', en: '3. Zero-Compile HTML' },
  ],
  appearance: [
    { zh: '① 纸墨主题实时切换', en: '1. Paper / Ink Theme' },
    { zh: '② 6 类总设置开放细调', en: '2. 6-Category Settings' },
    { zh: '③ 实验室隔离 + 问 AI', en: '3. Labs + AI Help' },
  ],
};

export interface OnboardingDemoStageProps {
  moduleId: OnboardingDemoModuleId;
}

export const OnboardingDemoStage: React.FC<OnboardingDemoStageProps> = ({ moduleId }) => {
  const { isEn, t } = useI18n();
  const reduceMotion = useReducedMotion();
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    setStepIdx(0);
  }, [moduleId]);

  useEffect(() => {
    if (reduceMotion) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % 3);
    }, 2900);
    return () => window.clearInterval(timer);
  }, [moduleId, reduceMotion]);

  const steps = MODULE_STEPS[moduleId];

  return (
    <div
      className="flex h-full flex-col justify-between rounded-[16px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3.5"
      style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.04)' }}
    >
      {/* Miniature Window Chrome */}
      <div className="mb-2.5 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--border-strong)]" />
          <span className="h-2 w-2 rounded-full bg-[var(--border-strong)]/70" />
          <span className="h-2 w-2 rounded-full bg-[var(--border-strong)]/45" />
          <span className="ml-1.5 text-[10.5px] font-medium text-[var(--ink-muted)]">
            {t('实操演示', 'Live Walkthrough')}
          </span>
        </div>
        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]">
          {isEn ? steps[stepIdx].en : steps[stepIdx].zh}
        </span>
      </div>

      {/* Animated Miniature Screen */}
      <div className="relative flex min-h-[198px] flex-1 items-center justify-center overflow-hidden rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] p-3.5">
        <AnimatePresence mode="wait">
          {/* 1. Courses & Unified Cinema */}
          {moduleId === 'courses' && (
            <motion.div
              key={`courses-${stepIdx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24 }}
              className="w-full space-y-2.5"
            >
              {stepIdx === 0 && (
                <>
                  <div className="flex items-center gap-2 rounded-[9px] border border-[var(--accent-primary)]/40 bg-[var(--surface-base)] px-2.5 py-1.5 font-mono text-[10.5px] text-[var(--ink-primary)]">
                    <Tv className="h-3.5 w-3.5 shrink-0 text-[#FB7299]" />
                    <span className="truncate">bilibili.com/video/BV1xE2tzoEfa</span>
                    <span className="ml-auto rounded bg-[var(--tab-underline)] px-1.5 py-0.5 text-[9.5px] text-[var(--surface-solid)]">
                      {t('排课', 'Plan')}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {[
                      { d: 'Day 1', n: t('P1 导论与核心框架 · 45 min', 'P1 Core Framework · 45 min'), done: true },
                      { d: 'Day 2', n: t('P2 专题精讲与例题 · 50 min', 'P2 Worked Examples · 50 min'), done: false },
                      { d: 'Day 3', n: t('P3 复盘与强化巩固 · 35 min', 'P3 Consolidation · 35 min'), done: false },
                    ].map((row, i) => (
                      <motion.div
                        key={row.d}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className="flex items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-base)]/75 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-mono text-[10px] text-[var(--ink-muted)]">{row.d}</span>
                        <span className="truncate text-[var(--ink-primary)]">{row.n}</span>
                        {row.done && <Check className="ml-auto h-3 w-3 text-[var(--tone-sage)]" />}
                      </motion.div>
                    ))}
                  </div>
                </>
              )}

              {stepIdx === 1 && (
                <div className="space-y-2">
                  <div className="relative flex h-[112px] flex-col justify-between overflow-hidden rounded-[10px] bg-[#101218] p-2.5 text-white">
                    <div className="mx-auto flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 text-[10px] backdrop-blur-sm">
                      <Camera className="h-3 w-3" />
                      <span>{t('框选截屏', 'Snip')}</span>
                      <span className="opacity-40">·</span>
                      <NotebookPen className="h-3 w-3" />
                      <span>{t('随看随记', 'Notes')}</span>
                      <span className="opacity-40">·</span>
                      <span>Esc {t('退出', 'Exit')}</span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-white/80">
                      <span>{t('本地 / B 站统一沉浸全屏', 'Unified Local + Bilibili Fullscreen')}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <PictureInPicture2 className="h-3.5 w-3.5 text-sky-300" />
                        <Maximize2 className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2.5 py-1.5 text-[10.5px] text-[var(--ink-secondary)]">
                    <span>{t('画中画小窗：切去写笔记或看 PDF 不中断播放', 'PiP stays smooth when switching to Notes or PDFs')}</span>
                  </div>
                </div>
              )}

              {stepIdx === 2 && (
                <div className="grid grid-cols-[1fr_0.92fr] gap-2">
                  <div className="relative flex h-[132px] items-center justify-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2">
                    <motion.div
                      initial={{ scale: 0.9, opacity: 0.4 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.4 }}
                      className="flex h-[74px] w-[86%] flex-col items-center justify-center rounded-[7px] border-2 border-dashed border-[var(--accent-primary)] bg-[var(--accent-soft)]/50 text-[10.5px] font-medium text-[var(--accent-primary)]"
                    >
                      <Camera className="mb-1 h-4 w-4" />
                      <span>Ctrl+Shift+S</span>
                    </motion.div>
                  </div>
                  <div className="flex flex-col justify-between rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5">
                    <div className="flex items-center gap-1 text-[10.5px] font-semibold text-[var(--ink-primary)]">
                      <NotebookPen className="h-3 w-3 text-[var(--accent-primary)]" />
                      <span>{t('随看随记 (Alt+N)', 'Quick Note (Alt+N)')}</span>
                    </div>
                    <div className="space-y-1 text-[10px] text-[var(--ink-secondary)]">
                      <div className="rounded bg-[var(--surface-solid)] px-2 py-1">
                        {t('• 自动关联当前课笔记', '• Auto-linked to lesson')}
                      </div>
                      <div className="rounded bg-[var(--accent-soft)] px-2 py-1 font-medium text-[var(--accent-primary)]">
                        {t('→ 问 AI / 贴笔记 / 存复盘', '→ AI / Note / Review')}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* 2. Notes & FSRS */}
          {moduleId === 'notes' && (
            <motion.div
              key={`notes-${stepIdx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24 }}
              className="w-full space-y-2.5"
            >
              {stepIdx === 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--ink-primary)]">
                    <span>📝 {t('货币供给与乘数推导', 'Money Multiplier Derivation')}</span>
                    <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--ink-muted)]">
                      Aa 110%
                    </span>
                  </div>
                  <div className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5 text-[11px]">
                    <div className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
                      <ChevronRight className="h-3.5 w-3.5 rotate-90 text-[var(--accent-primary)]" />
                      <span>{t('超额准备金率上升如何影响货币乘数？', 'How does excess reserve ratio affect multiplier?')}</span>
                    </div>
                    <div className="mt-1.5 ml-4 border-l-2 border-[var(--border-strong)] pl-2.5 font-mono text-[10.5px] text-[var(--ink-secondary)]">
                      m = (1 + c) / (r + e + c) → e↑ ⇒ m↓
                    </div>
                  </div>
                </div>
              )}

              {stepIdx === 1 && (
                <div className="space-y-2">
                  <div className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2 text-[11.5px] text-[var(--ink-primary)]">
                    {t('结合 ', 'Compare with ')}
                    <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent-primary)]">
                      [[{t('央行货币政策工具', 'Monetary Policy Tools')}]]
                    </span>
                    {t(' 一起理解', ' for context')}
                  </div>
                  <div className="flex items-center justify-between rounded-[9px] border border-dashed border-[var(--accent-primary)]/45 bg-[var(--accent-soft)]/35 px-3 py-2 text-[10.5px] text-[var(--ink-secondary)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent-primary)]">
                      <Link2 className="h-3.5 w-3.5" />
                      <span>{t('反向链接 · 2 篇笔记引用了本页', 'Backlinks · 2 notes reference this page')}</span>
                    </span>
                    <span>↗</span>
                  </div>
                </div>
              )}

              {stepIdx === 2 && (
                <div className="space-y-2">
                  <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3">
                    <div className="flex items-center justify-between text-[10px] text-[var(--ink-muted)]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)]">
                        <Layers className="h-3 w-3" />
                        FSRS-4.5 · {t('主动回忆刷卡', 'Active Recall')}
                      </span>
                      <span>Space {t('翻面', 'Flip')}</span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] font-medium text-[var(--ink-primary)]">
                      {t('超额准备金率 e 上升，货币乘数 m 怎么变？', 'When excess reserve ratio e rises, what happens to m?')}
                    </p>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] font-medium">
                    <span className="rounded-[7px] bg-[var(--m3-danger-soft)] py-1.5 text-[var(--m3-danger)]">1 {t('忘了', 'Again')}</span>
                    <span className="rounded-[7px] bg-[var(--surface-subtle)] py-1.5 text-[var(--ink-secondary)]">2 {t('模糊', 'Hard')}</span>
                    <span className="rounded-[7px] bg-[var(--tone-sage)]/15 py-1.5 text-[var(--tone-sage)]">3 {t('掌握 · 4天', 'Good · 4d')}</span>
                    <span className="rounded-[7px] bg-[var(--accent-soft)] py-1.5 text-[var(--accent-primary)]">4 {t('秒答 · 9天', 'Easy · 9d')}</span>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* 3. AI Companion & Memory */}
          {moduleId === 'ai' && (
            <motion.div
              key={`ai-${stepIdx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24 }}
              className="w-full space-y-2.5"
            >
              <div className="flex items-center justify-between text-[10.5px] text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink-primary)]">
                  <Bot className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{t('AI 伴学抽屉 (Ctrl+J)', 'AI Companion (Ctrl+J)')}</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-primary)]">
                  <Brain className="h-2.5 w-2.5" />
                  <span>{t('记忆 3', 'Mem 3')}</span>
                </span>
              </div>

              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5 text-[11px] leading-relaxed text-[var(--ink-primary)]">
                {stepIdx === 0 && t('你发来一道截图题 → AI 先讲直观思路，再给清晰步骤推导…', 'Send a snipped problem → AI explains intuition first, then clean steps…')}
                {stepIdx === 1 && t('点击「精简入笔记」→ 自动剔除废话，生成要点 + Toggle 闪卡 + 原 PDF 页码锚点。', 'Click "Distill to Note" → strips fluff and appends takeaways + Toggle + PDF anchor.')}
                {stepIdx === 2 && t('点击「记入记忆」→ 自动记住你的薄弱点与讲解偏好，下次提问直接懂你。', 'Click "Remember" → saves your weak points & preferences for future sessions.')}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                    stepIdx === 1
                      ? 'bg-[var(--tab-underline)] font-medium text-[var(--surface-solid)]'
                      : 'border border-[var(--border-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <NotebookPen className="h-3 w-3" />
                  {t('精简入笔记', 'Distill to Note')}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                    stepIdx === 2
                      ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent-primary)]'
                      : 'border border-[var(--border-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <Brain className="h-3 w-3" />
                  {t('记入记忆', 'Remember')}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-[var(--ink-muted)]">
                  <Sparkles className="h-3 w-3" />
                  {t('软件不会用也可直接问', 'Ask app help too')}
                </span>
              </div>
            </motion.div>
          )}

          {/* 4. Plugins & Workshop */}
          {moduleId === 'plugins' && (
            <motion.div
              key={`plugins-${stepIdx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24 }}
              className="w-full space-y-2"
            >
              {[
                { name: t('AI 伴学记忆', 'AI Study Memory'), on: true, hi: stepIdx === 0 },
                { name: t('常驻网页工具栏（词典 / Anki）', 'Pinned Web Tools (Dict / Anki)'), on: stepIdx >= 1, hi: stepIdx === 1 },
                { name: t('data/plugins/ 零编译 HTML 小工具', 'data/plugins/ Custom HTML Widget'), on: stepIdx === 2, hi: stepIdx === 2 },
              ].map((item) => (
                <div
                  key={item.name}
                  className={`flex items-center justify-between rounded-[10px] border px-3 py-2 text-[11.5px] transition-colors ${
                    item.hi
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/50 font-medium text-[var(--ink-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <Puzzle className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span
                    className={`flex h-4.5 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      item.on ? 'justify-end bg-[var(--accent-primary)]' : 'justify-start bg-[var(--border-strong)]'
                    }`}
                  >
                    <span className="h-3.5 w-3.5 rounded-full bg-white shadow-xs" />
                  </span>
                </div>
              ))}
            </motion.div>
          )}

          {/* 5. Appearance & Settings */}
          {moduleId === 'appearance' && (
            <motion.div
              key={`appearance-${stepIdx}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.24 }}
              className="w-full space-y-2.5"
            >
              {stepIdx === 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-[10px] border border-[#E2E8F0] bg-[#FAF9F6] p-3 text-[#1E2430]">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <Palette className="h-3.5 w-3.5 text-[#3B6FD8]" />
                      <span>{t('纸感浅色', 'Paper Light')}</span>
                    </div>
                    <div className="mt-2 h-1.5 w-3/4 rounded-full bg-[#CBD5E1]" />
                    <div className="mt-1 h-1.5 w-1/2 rounded-full bg-[#E2E8F0]" />
                  </div>
                  <div className="rounded-[10px] border border-white/12 bg-[#14161C] p-3 text-[#ECEFF4]">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <Sparkles className="h-3.5 w-3.5 text-[#6B9BF5]" />
                      <span>{t('墨感深色', 'Ink Dark')}</span>
                    </div>
                    <div className="mt-2 h-1.5 w-3/4 rounded-full bg-white/25" />
                    <div className="mt-1 h-1.5 w-1/2 rounded-full bg-white/12" />
                  </div>
                </div>
              )}
              {stepIdx === 1 && (
                <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                  {[
                    t('外观与界面', 'Appearance'),
                    t('课程与排期', 'Schedule'),
                    t('笔记与复盘', 'Notes & FSRS'),
                    t('AI 助手接入', 'AI Assistant'),
                    t('资料与备份', 'Backup'),
                    t('实验室 Labs', 'Labs'),
                  ].map((label, i) => (
                    <div
                      key={label}
                      className={`rounded-[8px] border px-2 py-2 text-center font-medium ${
                        i === 2 || i === 5
                          ? 'border-[var(--accent-primary)]/45 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {label}
                    </div>
                  ))}
                </div>
              )}
              {stepIdx === 2 && (
                <div className="space-y-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3 text-[11px]">
                  <div className="font-semibold text-[var(--ink-primary)]">
                    {t('细节全在「总设置 (Ctrl+,)」，不稳功能归入「实验室」', 'Fine settings live in Settings (Ctrl+,); experimental toggles stay in Labs')}
                  </div>
                  <p className="text-[10.5px] leading-relaxed text-[var(--ink-secondary)]">
                    {t(
                      '每个功能旁都有安静的「?」小问号；遇到任何操作问题，也能在 AI 抽屉直接提问，AI 已内置完整软件操作手册。',
                      'Quiet "?" hints sit beside controls, and AI has the full Study Studio manual built in whenever you ask.',
                    )}
                  </p>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Interactive 3-Step Indicator Pills */}
      <div className="mt-2.5 grid grid-cols-3 gap-1.5">
        {steps.map((st, idx) => (
          <button
            key={st.zh}
            type="button"
            onClick={() => setStepIdx(idx)}
            className={`cursor-pointer truncate rounded-[7px] px-2 py-1 text-center text-[10.5px] font-medium transition-colors ${
              stepIdx === idx
                ? 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                : 'bg-[var(--surface-solid)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {isEn ? st.en : st.zh}
          </button>
        ))}
      </div>
    </div>
  );
};
