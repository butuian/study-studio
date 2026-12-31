/**
 * ============================================================================
 * [PART P16 · Minimal One-Screen Onboarding]  src/components/OnboardingWizard.tsx
 * ----------------------------------------------------------------------------
 * 职责：首次打开时的一屏极简上手（30 秒见效），取代旧版 5 步重问卷：
 *   - 不再在门口逼用户选 AI Key、看 Agent 部署教程或勾选常驻网页；
 *   - 顶部一句话核心价值；场景胶囊点选即切（无需下一步）；
 *   - 三张大卡片任选其一直接开始：粘贴 B 站课程链接 / 导入本地课程文件夹 /
 *     1 秒逛自带示例（示例课 + 12 秒演示视频）；
 *   - 底部轻提示：AI 助手、自由笔记板与更多扩展随时在左下角「工坊」按需开启，
 *     右下角可「先跳过，直接进入」。
 * ============================================================================
 */

import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  FolderOpen,
  Link2,
  Loader2,
  Play,
  Sparkles,
  Tv,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AppLanguage, StudioConfig, StudySceneId } from '../types/studio';
import { getSceneList } from '../lib/scenes';
import { POPOVER_ENTER } from '../lib/motion';
import { useI18n } from '../lib/i18n';

export interface OnboardingWizardProps {
  /** 当前 Studio 配置（读取 scene 作为初始选中项） */
  config: StudioConfig;
  /** 点选场景胶囊后立即持久化切换（不需要点下一步） */
  onSelectScene: (scene: StudySceneId) => Promise<void>;
  /** 卡片 1：带着（可选的）B 站链接呼出统一导入弹窗 */
  onStartBiliImport: (initialUrl?: string) => void;
  /** 卡片 2：选择本地课程文件夹并扫描排期 */
  onStartLocalImport: () => Promise<void>;
  /** 卡片 3：载入自带示例课与 12 秒演示视频 */
  onLoadSample: () => Promise<void>;
  /** 右下角「先跳过，直接进入」 */
  onSkip: () => Promise<void>;
  /** 首次上手即可切换界面语言（可选；由宿主写回 config.language） */
  onChangeLanguage?: (lang: AppLanguage) => Promise<void> | void;
}

type PendingAction = 'local' | 'sample' | 'skip' | null;

/** 一屏内的场景胶囊展示顺序（标签取自 getSceneList(lang) 的本地化场景名） */
const SCENE_PILL_ORDER: StudySceneId[] = ['general', 'exam', 'skill', 'language', 'research'];

const CARD_CLASS =
  'flex h-full flex-col gap-3 rounded-[18px] bg-[var(--surface-solid)] p-4 text-left sm:p-5';

const CARD_STYLE: React.CSSProperties = {
  boxShadow: 'inset 0 0 0 1px var(--border-subtle), var(--shadow-card)',
};

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  config,
  onSelectScene,
  onStartBiliImport,
  onStartLocalImport,
  onLoadSample,
  onSkip,
  onChangeLanguage,
}) => {
  const { lang, t } = useI18n();
  const [scene, setScene] = useState<StudySceneId>(config.scene ?? 'general');
  const [pendingScene, setPendingScene] = useState<StudySceneId | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [biliUrl, setBiliUrl] = useState('');

  const sceneList = getSceneList(lang);
  const sceneMeta = sceneList.find((entry) => entry.id === scene) ?? sceneList[0];
  const scenePills = SCENE_PILL_ORDER.map(
    (id) => sceneList.find((entry) => entry.id === id) ?? sceneList[0],
  );

  const handleSwitchLanguage = (next: AppLanguage) => {
    if (next === lang) return;
    void onChangeLanguage?.(next);
  };

  const handleSelectScene = async (next: StudySceneId) => {
    if (pendingScene !== null) return;
    if (next === scene) return;
    const previous = scene;
    setScene(next);
    setPendingScene(next);
    try {
      await onSelectScene(next);
    } catch (error) {
      setScene(previous);
      toast.error(
        t(`切换学习场景失败：${errorText(error)}`, `Failed to switch scene: ${errorText(error)}`),
      );
    } finally {
      setPendingScene(null);
    }
  };

  const handleBiliSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = biliUrl.trim();
    try {
      onStartBiliImport(url || undefined);
    } catch (error) {
      toast.error(
        t(`无法打开 B 站导入：${errorText(error)}`, `Unable to open Bilibili import: ${errorText(error)}`),
      );
    }
  };

  const handleLocalImport = async () => {
    if (pendingAction) return;
    setPendingAction('local');
    try {
      await onStartLocalImport();
    } catch (error) {
      toast.error(
        t(`导入本地课程失败：${errorText(error)}`, `Failed to import local course: ${errorText(error)}`),
      );
    } finally {
      setPendingAction(null);
    }
  };

  const handleLoadSample = async () => {
    if (pendingAction) return;
    setPendingAction('sample');
    try {
      await onLoadSample();
    } catch (error) {
      toast.error(
        t(`载入示例失败：${errorText(error)}`, `Failed to load sample: ${errorText(error)}`),
      );
    } finally {
      setPendingAction(null);
    }
  };

  const handleSkip = async () => {
    if (pendingAction) return;
    setPendingAction('skip');
    try {
      await onSkip();
    } catch (error) {
      toast.error(
        t(`无法跳过引导：${errorText(error)}`, `Unable to skip onboarding: ${errorText(error)}`),
      );
    } finally {
      setPendingAction(null);
    }
  };

  const actionLocked = pendingAction !== null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="titlebar-no-drag absolute inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 sm:p-5"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--surface-base) 64%, transparent)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={t('Study Studio 快速上手', 'Study Studio quick start')}
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={POPOVER_ENTER}
        className="surface-float flex max-h-[calc(100vh-32px)] w-full max-w-[880px] flex-col gap-5 overflow-y-auto rounded-[24px] p-5 sm:p-7"
      >
        {/* ===== 右上角语言切换胶囊（首次上手即可切换） ===== */}
        <div className="-mb-2.5 flex items-center justify-end">
          <div
            role="group"
            aria-label={t('界面语言', 'Language')}
            className="soft-pill-inset inline-flex items-center gap-0.5 rounded-full p-0.5"
          >
            {(
              [
                {
                  id: 'zh-CN' as AppLanguage,
                  label: t('中文', 'ZH'),
                  aria: t('切换为简体中文', 'Switch to Simplified Chinese'),
                },
                {
                  id: 'en' as AppLanguage,
                  label: 'EN',
                  aria: t('切换为英文', 'Switch to English'),
                },
              ] as const
            ).map((opt) => {
              const active = lang === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={opt.aria}
                  title={opt.aria}
                  onClick={() => handleSwitchLanguage(opt.id)}
                  className={`pressable h-6 cursor-pointer rounded-full px-2.5 text-[10.5px] ${
                    active ? 'soft-pill-raised font-semibold' : 'font-medium'
                  }`}
                  style={{
                    color: active ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    boxShadow: active
                      ? '0 0 0 1.5px var(--accent-primary), var(--shadow-card)'
                      : undefined,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ===== 核心价值（一句话） ===== */}
        <div className="flex flex-col items-center gap-2.5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-subtle)] px-3 py-1 text-[10.5px] font-medium tracking-[0.1em] text-[var(--ink-muted)]">
            <Sparkles className="h-3 w-3 text-[var(--ink-primary)]" aria-hidden="true" />
            {t('STUDY STUDIO · 30 秒开始学习', 'STUDY STUDIO · START IN 30 SECONDS')}
          </span>
          <h1 className="text-balance text-[21px] font-semibold leading-[1.25] tracking-[-0.02em] text-[var(--ink-primary)] sm:text-[26px]">
            {t(
              'Study Studio · Notion 风格计划、块级笔记与防分心桌面工作台',
              'Study Studio · Notion-style plans, block notes, and a distraction-free desktop workbench',
            )}
          </h1>
          <p className="max-w-[600px] text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
            {t(
              '选一个学习场景，再任选下方一种方式开始。没有问卷，也不用先折腾任何本地环境。',
              'Pick a study scene, then start with any option below. No questionnaires, and no local environment to set up first.',
            )}
          </p>
        </div>

        {/* ===== 场景胶囊：点选即切 ===== */}
        <div className="flex flex-col items-center gap-2">
          <div
            className="flex flex-wrap items-center justify-center gap-1.5"
            role="group"
            aria-label={t('学习场景', 'Study scene')}
          >
            {scenePills.map((pill) => {
              const active = scene === pill.id && pendingScene === null;
              const pending = pendingScene === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  disabled={pendingScene !== null}
                  onClick={() => void handleSelectScene(pill.id)}
                  className="pressable inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[12px] transition-colors disabled:cursor-wait disabled:opacity-70"
                  style={{
                    backgroundColor: active ? 'var(--ink-primary)' : 'var(--surface-subtle)',
                    color: active ? 'var(--surface-solid)' : 'var(--ink-secondary)',
                    boxShadow: active
                      ? 'var(--shadow-card)'
                      : 'inset 0 0 0 1px var(--border-subtle)',
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {pending ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : active ? (
                    <Check className="h-3 w-3" strokeWidth={2.8} aria-hidden="true" />
                  ) : null}
                  <span>{pill.name}</span>
                </button>
              );
            })}
          </div>
          <p className="min-h-[17px] text-[11px] leading-relaxed text-[var(--ink-muted)]" aria-live="polite">
            {pendingScene ? t('正在切换场景…', 'Switching scene…') : sceneMeta.tagline}
          </p>
        </div>

        {/* ===== 三种开始方式（任选其一直接进入） ===== */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* 卡片 1 · 粘贴 B 站课程链接 */}
          <form
            onSubmit={handleBiliSubmit}
            className={`${CARD_CLASS} transition-[transform,box-shadow] duration-200 focus-within:-translate-y-0.5 hover:-translate-y-0.5 hover:shadow-[0_0_0_1.5px_var(--accent-primary),var(--shadow-card)]`}
            style={CARD_STYLE}
            aria-label={t('粘贴 B 站课程链接开始学习', 'Paste a Bilibili course link to start')}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                <Tv className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                {t('自动拆课排期', 'Auto-planned lessons')}
              </span>
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                {t('粘贴 B 站课程链接', 'Paste a Bilibili course link')}
              </h2>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                {t(
                  '把课程合集或单个视频链接贴进来，自动识别分 P / 合集并排成每日计划；留空直接点按钮也能打开统一导入弹窗。',
                  'Paste a course playlist or a single video link to auto-detect parts and collections and build a daily plan. Leave it blank and click the button to open the unified import dialog.',
                )}
              </p>
            </div>
            <div className="mt-auto flex flex-col gap-2 pt-1">
              <div className="relative">
                <Link2
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={biliUrl}
                  onChange={(event) => setBiliUrl(event.target.value)}
                  placeholder="https://www.bilibili.com/video/BV…"
                  aria-label={t('B 站课程链接', 'Bilibili course link')}
                  spellCheck={false}
                  autoComplete="off"
                  className="soft-pill-inset h-10 w-full rounded-full pl-8 pr-3 text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)] focus:shadow-[inset_0_0_0_1.5px_var(--accent-primary)]"
                />
              </div>
              <button
                type="submit"
                className="cta-pill pressable inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 text-xs"
              >
                <span>{t('解析排期', 'Build schedule')}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </form>

          {/* 卡片 2 · 导入本地课程文件夹 */}
          <button
            type="button"
            onClick={() => void handleLocalImport()}
            disabled={actionLocked}
            className={`${CARD_CLASS} pressable group cursor-pointer transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_0_1.5px_var(--accent-primary),var(--shadow-card)] focus-visible:shadow-[0_0_0_1.5px_var(--accent-primary),var(--shadow-card)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-70`}
            style={CARD_STYLE}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                {pendingAction === 'local' ? (
                  <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FolderOpen className="h-4.5 w-4.5" aria-hidden="true" />
                )}
              </span>
              <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                {t('本地视频 + PDF', 'Local video + PDF')}
              </span>
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                {t('导入本地课程文件夹', 'Import a local course folder')}
              </h2>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                {t(
                  '直接选硬盘里的网课文件夹，自动扫描视频与 PDF 并按目录排期，全部资料只留在本机。',
                  'Pick a course folder on your drive to auto-scan videos and PDFs and schedule them by folder. Everything stays on this device.',
                )}
              </p>
            </div>
            <span className="mt-auto inline-flex items-center gap-1.5 pt-1 text-[12px] font-medium text-[var(--accent-primary)]">
              <span>
                {pendingAction === 'local'
                  ? t('正在扫描本地课程…', 'Scanning local courses…')
                  : t('选择文件夹并扫描', 'Choose folder & scan')}
              </span>
              {pendingAction !== 'local' && (
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
              )}
            </span>
          </button>

          {/* 卡片 3 · 1 秒逛自带示例 */}
          <button
            type="button"
            onClick={() => void handleLoadSample()}
            disabled={actionLocked}
            className={`${CARD_CLASS} pressable group cursor-pointer transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_0_1.5px_var(--accent-primary),var(--shadow-card)] focus-visible:shadow-[0_0_0_1.5px_var(--accent-primary),var(--shadow-card)] focus-visible:outline-none disabled:cursor-wait disabled:opacity-70`}
            style={CARD_STYLE}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-10 w-10 items-center justify-center rounded-[13px] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                {pendingAction === 'sample' ? (
                  <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-4.5 w-4.5" aria-hidden="true" />
                )}
              </span>
              <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                {t('零文件 · 12 秒上手', 'No files · 12-second tour')}
              </span>
            </div>
            <div>
              <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">
                {t('1 秒逛自带示例', 'Try the built-in sample')}
              </h2>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                {t(
                  '载入自带示例课与 12 秒演示视频，立刻体验放映室氛围光、今日打卡与复盘。',
                  'Load a sample course and a 12-second demo video to try cinema ambient glow, daily check-ins, and reviews right away.',
                )}
              </p>
            </div>
            <span className="mt-auto inline-flex items-center gap-1.5 pt-1 text-[12px] font-medium text-[var(--accent-primary)]">
              <span>
                {pendingAction === 'sample'
                  ? t('正在载入示例课…', 'Loading sample course…')
                  : t('立即体验自带示例', 'Try the sample now')}
              </span>
              {pendingAction !== 'sample' && (
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
              )}
            </span>
          </button>
        </div>

        {/* ===== 底部轻提示 + 跳过 ===== */}
        <div
          className="flex flex-col-reverse items-center justify-between gap-3 border-t pt-4 sm:flex-row"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <p className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>
              {t(
                'AI 助手、自由笔记板和更多扩展随时在左下角「工坊」按需开启',
                'Enable the AI assistant, free-form boards, and more extensions anytime from Workshop in the bottom-left corner',
              )}
            </span>
          </p>
          <button
            type="button"
            onClick={() => void handleSkip()}
            disabled={actionLocked}
            className="pressable inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)] disabled:cursor-wait disabled:opacity-60"
          >
            {pendingAction === 'skip' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            <span>{t('先跳过，直接进入', 'Skip and jump in')}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default OnboardingWizard;
