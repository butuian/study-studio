/**
 * ============================================================================
 * [PART P16b · Interactive Animated Operation Walkthroughs for Onboarding]
 * File: src/components/onboarding/OnboardingDemoStage.tsx
 * ----------------------------------------------------------------------------
 * 职责：沿用 Study Studio 原生极简纸墨美术风格（paper / ink 令牌），
 *       用真实的「模拟光标点击 + 敲字打字机 + 拖拽拉框 + 3D 翻卡 + 实时拨动开关」
 *       动画演示 5 大模块的具体实操动线，让新用户看几秒就会用。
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
  MousePointer2,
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
    { zh: '② 全屏 + 框选截屏', en: '2. Fullscreen & Snip' },
    { zh: '③ 记笔记 + 时间戳 + 画中画', en: '3. Notes + Timestamps + PiP' },
  ],
  notes: [
    { zh: '① 敲 / 插折叠块与公式', en: '1. Type / → Toggle' },
    { zh: '② 敲 [[ 弹出双链联想', en: '2. Type [[ → Link' },
    { zh: '③ FSRS 翻面打分', en: '3. FSRS Flip & Rate' },
  ],
  ai: [
    { zh: '① 截题发给伴学 AI', en: '1. Snip → Ask AI' },
    { zh: '② 一键精简入笔记', en: '2. Distill to Note' },
    { zh: '③ 记入伴学记忆 / 答疑', en: '3. Memory & Help' },
  ],
  plugins: [
    { zh: '① 工坊拨动插件开关', en: '1. Toggle Extension' },
    { zh: '② 侧栏实时增删重排', en: '2. Live Sidebar Sync' },
    { zh: '③ HTML 放进即热加载', en: '3. Drop HTML Widget' },
  ],
  appearance: [
    { zh: '① 纸墨主题实时切换', en: '1. Paper ↔ Ink' },
    { zh: '② 6 类总设置自调细项', en: '2. 6-Tab Settings' },
    { zh: '③ 实验室隔离 + 问 AI', en: '3. Labs & AI Help' },
  ],
};

/** 模拟极简鼠标光标，按时间点移动到真实操作目标并呈现轻量点击涟漪 */
const DemoCursor: React.FC<{ x: number; y: number; click?: boolean }> = ({ x, y, click }) => (
  <motion.div
    aria-hidden="true"
    className="pointer-events-none absolute top-0 left-0 z-30"
    animate={{ x, y, scale: click ? [1, 0.86, 1] : 1 }}
    transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
  >
    <MousePointer2 className="h-4 w-4 fill-[var(--ink-primary)] text-[var(--surface-solid)] drop-shadow-sm" />
    {click && (
      <motion.span
        initial={{ scale: 0.3, opacity: 0.85 }}
        animate={{ scale: 2.2, opacity: 0 }}
        transition={{ duration: 0.55 }}
        className="absolute -top-1 -left-1 h-4 w-4 rounded-full border border-[var(--accent-primary)]"
      />
    )}
  </motion.div>
);

export interface OnboardingDemoStageProps {
  moduleId: OnboardingDemoModuleId;
  /** 大画幅纯动画模式（用于放大版点状步进新手引导） */
  large?: boolean;
}

export const OnboardingDemoStage: React.FC<OnboardingDemoStageProps> = ({
  moduleId,
  large = false,
}) => {
  const { isEn, t } = useI18n();
  const reduceMotion = useReducedMotion();
  const [stepIdx, setStepIdx] = useState(0);
  const [phase, setPhase] = useState(0); // 0 -> 1 sub-beat inside each step for click/typing/flip

  useEffect(() => {
    setStepIdx(0);
    setPhase(0);
  }, [moduleId]);

  useEffect(() => {
    if (reduceMotion) {
      setPhase(1);
      return;
    }
    setPhase(0);
    const midTimer = window.setTimeout(() => setPhase(1), 950);
    const nextTimer = window.setTimeout(() => {
      setStepIdx((prev) => (prev + 1) % 3);
    }, 3400);
    return () => {
      window.clearTimeout(midTimer);
      window.clearTimeout(nextTimer);
    };
  }, [moduleId, stepIdx, reduceMotion]);

  const steps = MODULE_STEPS[moduleId];

  return (
    <div
      className={`flex h-full flex-col justify-between border border-[var(--border-subtle)] bg-[var(--surface-base)] ${
        large ? 'rounded-[20px] p-5' : 'rounded-[16px] p-3.5'
      }`}
      style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.04)' }}
    >
      {/* Miniature Window Header */}
      <div className="mb-2.5 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--border-strong)]" />
          <span className="h-2 w-2 rounded-full bg-[var(--border-strong)]/70" />
          <span className="h-2 w-2 rounded-full bg-[var(--border-strong)]/45" />
          <span className="ml-1.5 text-[10.5px] font-medium text-[var(--ink-muted)]">
            {t('具体实操演示', 'Interactive Walkthrough')}
          </span>
        </div>
        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]">
          {isEn ? steps[stepIdx].en : steps[stepIdx].zh}
        </span>
      </div>

      {/* Live Miniature Animated Screen */}
      <div
        className={`relative flex flex-1 items-center justify-center overflow-hidden rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] ${
          large ? 'min-h-[340px] p-6' : 'min-h-[212px] p-3.5'
        }`}
      >
        <div className={large ? 'w-full max-w-[440px] origin-center sm:scale-[1.18]' : 'w-full'}>
        <AnimatePresence mode="wait">
          {/* 1. Courses & Unified Cinema */}
          {moduleId === 'courses' && (
            <motion.div
              key={`courses-${stepIdx}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="relative w-full space-y-2"
            >
              {stepIdx === 0 && (
                <>
                  <DemoCursor x={phase === 0 ? 120 : 255} y={phase === 0 ? 16 : 16} click={phase === 1} />
                  <div className="flex items-center gap-2 rounded-[9px] border border-[var(--accent-primary)]/45 bg-[var(--surface-base)] px-2.5 py-1.5 font-mono text-[10.5px] text-[var(--ink-primary)]">
                    <Tv className="h-3.5 w-3.5 shrink-0 text-[#FB7299]" />
                    <motion.span
                      initial={{ width: '24%' }}
                      animate={{ width: '100%' }}
                      transition={{ duration: 0.7 }}
                      className="overflow-hidden whitespace-nowrap"
                    >
                      bilibili.com/video/BV1xE2tzoEfa
                    </motion.span>
                    <span
                      className={`ml-auto shrink-0 rounded px-1.5 py-0.5 text-[9.5px] transition-transform ${
                        phase === 1
                          ? 'scale-95 bg-[var(--accent-primary)] text-white'
                          : 'bg-[var(--tab-underline)] text-[var(--surface-solid)]'
                      }`}
                    >
                      {t('解析排课', 'Import')}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {[
                      { d: 'Day 1', n: t('P1 导论与框架 · 45m', 'P1 Framework · 45m') },
                      { d: 'Day 2', n: t('P2 核心例题精讲 · 50m', 'P2 Examples · 50m') },
                      { d: 'Day 3', n: t('P3 复盘与巩固 · 35m', 'P3 Review · 35m') },
                    ].map((row, i) => (
                      <motion.div
                        key={row.d}
                        initial={{ opacity: 0, x: -12 }}
                        animate={{ opacity: phase === 1 ? 1 : 0.25, x: phase === 1 ? 0 : -6 }}
                        transition={{ delay: i * 0.12, duration: 0.28 }}
                        className="flex items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-base)]/80 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-mono text-[10px] text-[var(--ink-muted)]">{row.d}</span>
                        <span className="truncate text-[var(--ink-primary)]">{row.n}</span>
                        <Check className="ml-auto h-3 w-3 text-[var(--tone-sage)]" />
                      </motion.div>
                    ))}
                  </div>
                </>
              )}

              {stepIdx === 1 && (
                <div className="relative space-y-2">
                  <DemoCursor x={phase === 0 ? 74 : 210} y={phase === 0 ? 44 : 96} click={phase === 1} />
                  <div className="relative flex h-[126px] flex-col justify-between overflow-hidden rounded-[10px] bg-[#12151C] p-2.5 text-white">
                    <motion.div
                      animate={{ y: phase === 1 ? 0 : -24, opacity: phase === 1 ? 1 : 0.4 }}
                      className="mx-auto flex items-center gap-1.5 rounded-full bg-white/14 px-2.5 py-1 text-[10px] backdrop-blur-sm"
                    >
                      <Camera className="h-3 w-3 text-sky-300" />
                      <span>Ctrl+Shift+S</span>
                      <span className="opacity-40">·</span>
                      <span>Alt+N</span>
                      <span className="opacity-40">·</span>
                      <span>Esc {t('退全屏', 'Exit')}</span>
                    </motion.div>
                    {/* Animated Drag-Select Marquee */}
                    <motion.div
                      initial={{ width: 24, height: 14, opacity: 0.35 }}
                      animate={{
                        width: phase === 1 ? 156 : 54,
                        height: phase === 1 ? 54 : 26,
                        opacity: 1,
                      }}
                      transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute top-[36px] left-[54px] flex items-center justify-center rounded-[6px] border-2 border-dashed border-sky-400 bg-sky-400/18 text-[10px] font-medium text-sky-200"
                    >
                      {phase === 1 ? t('一键框住纯视频', 'Pure Video Snip') : ''}
                    </motion.div>
                    <div className="flex items-center justify-between text-[10px] text-white/75">
                      <span>{t('本地 / B 站同一套全屏交互', 'Unified Local + Bilibili Fullscreen')}</span>
                      <Maximize2 className="h-3 w-3" />
                    </div>
                  </div>
                  <div className="flex items-center justify-center gap-1.5 text-[10.5px]">
                    <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-medium text-[var(--accent-primary)]">
                      {t('问 AI', 'Ask AI')}
                    </span>
                    <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[var(--ink-primary)]">
                      {t('贴当前笔记', 'Paste Note')}
                    </span>
                    <span className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[var(--ink-primary)]">
                      {t('存复盘', 'Save Card')}
                    </span>
                  </div>
                </div>
              )}

              {stepIdx === 2 && (
                <div className="relative grid grid-cols-[0.95fr_1.05fr] gap-2">
                  <DemoCursor x={phase === 0 ? 90 : 212} y={phase === 0 ? 98 : 88} click={phase === 1} />
                  <div className="relative flex h-[138px] flex-col justify-between rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5">
                    <span className="text-[10px] font-medium text-[var(--ink-muted)]">
                      {t('切去写笔记 / 看 PDF', 'Switch to Notes / PDF')}
                    </span>
                    <motion.div
                      animate={{ x: phase === 1 ? 8 : 0, y: phase === 1 ? -6 : 0 }}
                      className="flex items-center gap-1.5 rounded-[8px] bg-[#151820] px-2.5 py-2 text-[10px] text-white shadow-md"
                    >
                      <PictureInPicture2 className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                      <span className="truncate">{t('画中画小窗持续播放', 'PiP keeps playing')}</span>
                    </motion.div>
                  </div>
                  <motion.div
                    initial={{ x: 18, opacity: 0.5 }}
                    animate={{ x: 0, opacity: 1 }}
                    transition={{ duration: 0.35 }}
                    className="flex flex-col justify-between rounded-[10px] border border-[var(--accent-primary)]/40 bg-[var(--surface-base)] p-2.5"
                  >
                    <div className="flex items-center gap-1 text-[10.5px] font-semibold text-[var(--ink-primary)]">
                      <NotebookPen className="h-3 w-3 text-[var(--accent-primary)]" />
                      <span>{t('随看随记 Alt+N', 'Quick Note')}</span>
                    </div>
                    <div className="rounded bg-[var(--surface-solid)] px-2 py-1 text-[10px] text-[var(--ink-secondary)]">
                      {phase === 1
                        ? t('✓ 已自动写入本课笔记页', '✓ Saved to lesson note')
                        : t('自动关联当前正在看的课…', 'Auto-linked to active lesson…')}
                    </div>
                    <div className="rounded bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-medium text-[var(--accent-primary)]">
                      {t('支持贴图 + 建 FSRS 闪卡', 'Images + FSRS Toggle')}
                    </div>
                  </motion.div>
                </div>
              )}
            </motion.div>
          )}

          {/* 2. Notes & FSRS */}
          {moduleId === 'notes' && (
            <motion.div
              key={`notes-${stepIdx}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="relative w-full space-y-2"
            >
              {stepIdx === 0 && (
                <>
                  <DemoCursor x={phase === 0 ? 58 : 138} y={phase === 0 ? 32 : 76} click={phase === 1} />
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--ink-primary)]">
                    <span>📝 {t('货币供给与乘数', 'Money Multiplier')}</span>
                    <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--ink-muted)]">
                      Aa {phase === 1 ? '110%' : '100%'}
                    </span>
                  </div>
                  <div className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5 text-[11px]">
                    {phase === 0 ? (
                      <div className="space-y-1">
                        <span className="font-mono text-[var(--accent-primary)]">/toggle</span>
                        <div className="rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2 py-1 text-[10px] text-[var(--ink-secondary)]">
                          ▸ {t('折叠回忆块（可自动同步 FSRS 闪卡）', 'Toggle Flashcard (auto-sync FSRS)')}
                        </div>
                      </div>
                    ) : (
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                        <div className="flex items-center gap-1 font-medium text-[var(--ink-primary)]">
                          <ChevronRight className="h-3.5 w-3.5 rotate-90 text-[var(--accent-primary)]" />
                          <span>{t('超额准备金率上升如何影响乘数？', 'Effect of higher excess reserves?')}</span>
                        </div>
                        <div className="mt-1 ml-4 border-l-2 border-[var(--border-strong)] pl-2 font-mono text-[10.5px] text-[var(--ink-secondary)]">
                          m = (1 + c) / (r + e + c) ⇒ m↓
                        </div>
                      </motion.div>
                    )}
                  </div>
                </>
              )}

              {stepIdx === 1 && (
                <div className="relative space-y-2">
                  <DemoCursor x={phase === 0 ? 110 : 148} y={phase === 0 ? 28 : 74} click={phase === 1} />
                  <div className="rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2 text-[11.5px] text-[var(--ink-primary)]">
                    {phase === 0 ? (
                      <span>
                        {t('对比 ', 'Compare ')}
                        <span className="font-mono text-[var(--accent-primary)]">[[货币政策</span>
                      </span>
                    ) : (
                      <span>
                        {t('对比 ', 'Compare ')}
                        <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent-primary)]">
                          [[{t('央行货币政策工具', 'Monetary Policy Tools')}]]
                        </span>
                      </span>
                    )}
                  </div>
                  <motion.div
                    animate={{ opacity: 1, y: phase === 1 ? 0 : 4 }}
                    className="flex items-center justify-between rounded-[9px] border border-dashed border-[var(--accent-primary)]/45 bg-[var(--accent-soft)]/35 px-3 py-2 text-[10.5px] text-[var(--accent-primary)]"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Link2 className="h-3.5 w-3.5" />
                      <span>
                        {phase === 0
                          ? t('联想命中：📝 央行货币政策工具（回车插入）', 'Match: 📝 Monetary Policy Tools (Enter)')
                          : t('底部反向链接已自动建立 · 点击互跳', 'Backlink created automatically')}
                      </span>
                    </span>
                  </motion.div>
                </div>
              )}

              {stepIdx === 2 && (
                <div className="relative space-y-2">
                  <DemoCursor x={phase === 0 ? 140 : 190} y={phase === 0 ? 64 : 132} click={phase === 1} />
                  <motion.div
                    animate={{ rotateX: phase === 1 ? [0, 8, 0] : 0 }}
                    transition={{ duration: 0.4 }}
                    className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-3"
                  >
                    <div className="flex items-center justify-between text-[10px] text-[var(--ink-muted)]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)]">
                        <Layers className="h-3 w-3" />
                        FSRS-4.5
                      </span>
                      <span>{phase === 1 ? t('已翻面 · 请打分', 'Revealed · Rate') : 'Space'}</span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] font-medium text-[var(--ink-primary)]">
                      {t('超额准备金率 e 上升，货币乘数 m 怎么变？', 'When e rises, what happens to m?')}
                    </p>
                    {phase === 1 && (
                      <motion.p
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="mt-1.5 border-t border-[var(--border-subtle)] pt-1.5 text-[10.5px] text-[var(--tone-sage)]"
                      >
                        {t('答案：银行放贷减少，货币乘数 m 变小。', 'Answer: Banks lend less, so m decreases.')}
                      </motion.p>
                    )}
                  </motion.div>
                  <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] font-medium">
                    <span className="rounded-[7px] bg-[var(--m3-danger-soft)] py-1 text-[var(--m3-danger)]">1 {t('忘了', 'Again')}</span>
                    <span className="rounded-[7px] bg-[var(--surface-subtle)] py-1 text-[var(--ink-secondary)]">2 {t('模糊', 'Hard')}</span>
                    <span
                      className={`rounded-[7px] py-1 transition-all ${
                        phase === 1
                          ? 'bg-[var(--tone-sage)] text-white shadow-xs'
                          : 'bg-[var(--tone-sage)]/15 text-[var(--tone-sage)]'
                      }`}
                    >
                      3 {t('掌握 · 4天', 'Good · 4d')}
                    </span>
                    <span className="rounded-[7px] bg-[var(--accent-soft)] py-1 text-[var(--accent-primary)]">4 {t('秒答', 'Easy')}</span>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* 3. AI Companion & Memory */}
          {moduleId === 'ai' && (
            <motion.div
              key={`ai-${stepIdx}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="relative w-full space-y-2.5"
            >
              <DemoCursor
                x={stepIdx === 0 ? 130 : stepIdx === 1 ? 66 : 152}
                y={stepIdx === 0 ? 64 : 124}
                click={phase === 1}
              />
              <div className="flex items-center justify-between text-[10.5px] text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink-primary)]">
                  <Bot className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{t('AI 伴学抽屉 (Ctrl+J)', 'AI Companion')}</span>
                </span>
                <motion.span
                  animate={{ scale: stepIdx === 2 && phase === 1 ? [1, 1.15, 1] : 1 }}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-primary)]"
                >
                  <Brain className="h-2.5 w-2.5" />
                  <span>{t(`记忆 ${stepIdx === 2 && phase === 1 ? 4 : 3}`, `Mem ${stepIdx === 2 && phase === 1 ? 4 : 3}`)}</span>
                </motion.span>
              </div>
              <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5 text-[11px] leading-relaxed text-[var(--ink-primary)]">
                {stepIdx === 0 && (phase === 1
                  ? t('已识别截图公式 → 正在流式拆解直觉与关键推导步骤…', 'Formula detected → streaming intuitive derivation…')
                  : t('发送截图题或软件疑问给 AI（支持免 Key 网页与 API）…', 'Send a problem snip or app question (Web AI or API)…'))}
                {stepIdx === 1 && (phase === 1
                  ? t('✓ 已精简提炼为「核心要点 + Toggle 闪卡 + 原 PDF 页码锚点」写入当前笔记！', '✓ Distilled into Takeaways + Toggle card + PDF anchor!')
                  : t('点击「精简入笔记」，自动过滤客套话沉淀知识…', 'Click "Distill to Note" to keep only high-signal takeaways…'))}
                {stepIdx === 2 && (phase === 1
                  ? t('✓ 已记入 AI 伴学记忆（薄弱点/偏好），后续提问自动懂你；软件用法也可点「软件答疑」直接问。', '✓ Saved to AI Study Memory; click App Help anytime for settings help.')
                  : t('点击「记入记忆」，让 AI 长期记住你的专业背景与易错点…', 'Click "Remember" to save durable learning preferences…'))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-all ${
                    stepIdx === 1 && phase === 1
                      ? 'scale-95 bg-[var(--tab-underline)] font-medium text-[var(--surface-solid)]'
                      : 'border border-[var(--border-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <NotebookPen className="h-3 w-3" />
                  {t('精简入笔记', 'Distill to Note')}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-all ${
                    stepIdx === 2 && phase === 1
                      ? 'scale-95 bg-[var(--accent-primary)] font-medium text-white'
                      : 'border border-[var(--border-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <Brain className="h-3 w-3" />
                  {t('记入记忆', 'Remember')}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-[var(--ink-muted)]">
                  <Sparkles className="h-3 w-3" />
                  {t('软件答疑', 'App Help')}
                </span>
              </div>
            </motion.div>
          )}

          {/* 4. Plugins & Workshop */}
          {moduleId === 'plugins' && (
            <motion.div
              key={`plugins-${stepIdx}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="relative w-full space-y-2"
            >
              <DemoCursor x={238} y={stepIdx === 0 ? 18 : stepIdx === 1 ? 62 : 106} click={phase === 1} />
              {[
                { name: t('AI 伴学记忆', 'AI Study Memory'), on: true, hi: stepIdx === 0 },
                { name: t('常驻网页工具栏（词典 / Anki）', 'Pinned Web Tools'), on: stepIdx > 1 || (stepIdx === 1 && phase === 1), hi: stepIdx === 1 },
                { name: t('data/plugins/ 零编译 HTML 插件', 'data/plugins/ HTML Widget'), on: stepIdx === 2 && phase === 1, hi: stepIdx === 2 },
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
                    <motion.span layout className="h-3.5 w-3.5 rounded-full bg-white shadow-xs" />
                  </span>
                </div>
              ))}
            </motion.div>
          )}

          {/* 5. Appearance & Settings */}
          {moduleId === 'appearance' && (
            <motion.div
              key={`appearance-${stepIdx}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2 }}
              className="relative w-full space-y-2.5"
            >
              <DemoCursor x={phase === 0 ? 78 : 206} y={phase === 0 ? 52 : 52} click={phase === 1} />
              {stepIdx === 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <div
                    className={`rounded-[10px] border bg-[#FAF9F6] p-3 text-[#1E2430] transition-all ${
                      phase === 0 ? 'border-[#3B6FD8] ring-2 ring-[#3B6FD8]/25' : 'border-[#E2E8F0] opacity-75'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <Palette className="h-3.5 w-3.5 text-[#3B6FD8]" />
                      <span>{t('纸感浅色', 'Paper Light')}</span>
                    </div>
                    <div className="mt-2 h-1.5 w-3/4 rounded-full bg-[#CBD5E1]" />
                    <div className="mt-1 h-1.5 w-1/2 rounded-full bg-[#E2E8F0]" />
                  </div>
                  <div
                    className={`rounded-[10px] border bg-[#14161C] p-3 text-[#ECEFF4] transition-all ${
                      phase === 1 ? 'border-[#6B9BF5] ring-2 ring-[#6B9BF5]/30' : 'border-white/12 opacity-75'
                    }`}
                  >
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
                      className={`rounded-[8px] border px-2 py-2 text-center font-medium transition-colors ${
                        (phase === 0 ? i === 2 : i === 3)
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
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
                  <div className="flex items-center justify-between font-semibold text-[var(--ink-primary)]">
                    <span>{t('不稳功能归入「实验室」，疑难直接问 AI', 'Experimental toggles live in Labs; ask AI anytime')}</span>
                  </div>
                  <p className="text-[10.5px] leading-relaxed text-[var(--ink-secondary)]">
                    {t(
                      '所有细项参数按 6 大功能分好类，旁附安静「?」教学气泡；点击「软件答疑」AI 可读内置完整手册精准解答。',
                      'Every open parameter is grouped into 6 tabs with quiet "?" guides and an AI that reads the full manual.',
                    )}
                  </p>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>

      {/* Interactive 3-Step Indicator Pills */}
      <div className={`grid grid-cols-3 gap-2 ${large ? 'mt-4' : 'mt-2.5'}`}>
        {steps.map((st, idx) => (
          <button
            key={st.zh}
            type="button"
            onClick={() => {
              setStepIdx(idx);
              setPhase(0);
            }}
            className={`cursor-pointer truncate rounded-[9px] px-2.5 text-center font-medium transition-colors ${
              large ? 'py-1.5 text-[11.5px]' : 'py-1 text-[10.5px]'
            } ${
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
