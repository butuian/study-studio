/**
 * ============================================================================
 * [PART P13i · Notion Dual-Pane Knowledge Workbench]  src/components/NotionNotesView.tsx
 * ----------------------------------------------------------------------------
 * 职责：Study Studio 完整双栏 Notion 级知识库工作台：
 *   1. 左侧可折叠页面目录树（236px）：实时全文搜索 / 收藏置顶 / 无限层级嵌套树 /
 *      「放映室时间戳笔记」聚合面板（点击直达视频秒数 + 一键插入书签块到当前笔记）
 *   2. 右侧沉浸式文档画布：极简面包屑工具栏（收放目录 / 字数与保存态 / 收藏 /
 *      大纲目录 TOC 浮窗 / 导出 .md / 原生 AI 整页写作与闪卡生成）+ 6 色阶美学封面 +
 *      Emoji 图标选择器 + 32px 无边框标题 + 标签与关联任务属性行 + NotionBlockEditor
 *   3. 响应 `focusTaskNoteSignal`：从计划任务跳转时自动复用或新建带模板的任务笔记页
 * ============================================================================
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  Bookmark,
  Calendar,
  Check,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  FileText,
  Film,
  Hash,
  Image,
  ListTree,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiConfig,
  FocusTarget,
  NoteBlock,
  NoteCoverTone,
  NotePage,
  NotesWorkspaceData,
  ScheduleData,
  TaskBlock,
  VideoNote,
} from '../types/studio';
import { formatDateShort, formatTimecode } from '../lib/format';
import { POPOVER_ENTER, SPRING_PILL } from '../lib/motion';
import { useI18n } from '../lib/i18n';
import type { NotionAiActionId } from '../lib/notionAi';
import {
  NotionBlockEditor,
  blocksToMarkdown,
  createBlockId,
  createNoteBlock,
  type NotionBlockEditorHandle,
} from './notion/NotionBlockEditor';

export interface NotionNotesViewProps {
  workspace: NotesWorkspaceData;
  onSaveWorkspace: (next: NotesWorkspaceData) => Promise<void> | void;
  onExportMarkdown: (title: string, markdown: string) => Promise<string | null> | void;
  videoNotes: VideoNote[];
  schedule: ScheduleData;
  onOpenFocus: (target: FocusTarget) => void;
  onAskAi: (prompt: string) => void;
  aiConfig?: AiConfig;
  onOpenAiSettings?: () => void;
  onQuickSaveAiConfig?: (patch: Partial<AiConfig>) => Promise<void> | void;
  focusTaskNoteSignal?: {
    id: number;
    date: string;
    blockId: string;
    title: string;
    subtitle?: string;
  } | null;
}

/* -------------------------------------------------------------------------- */
/*  Visual Metadata: Cover Tones & Study Emojis                               */
/* -------------------------------------------------------------------------- */

const COVER_TONES: Array<{
  id: NoteCoverTone;
  label: string;
  labelEn: string;
  swatch: string;
  lightBg: string;
  darkBg: string;
}> = [
  {
    id: 'none',
    label: '无封面',
    labelEn: 'No cover',
    swatch: 'transparent',
    lightBg: 'none',
    darkBg: 'none',
  },
  {
    id: 'mist',
    label: '清晨冷雾',
    labelEn: 'Morning Mist',
    swatch: '#CBD5E1',
    lightBg:
      'linear-gradient(125deg, #EEF2F7 0%, #E4EBF5 48%, #F3F5F9 100%)',
    darkBg:
      'linear-gradient(125deg, rgba(148, 163, 184, 0.16) 0%, rgba(100, 116, 139, 0.10) 50%, rgba(30, 41, 59, 0.24) 100%)',
  },
  {
    id: 'sand',
    label: '暖宣纸沙',
    labelEn: 'Warm Sand',
    swatch: '#D6C7B2',
    lightBg:
      'linear-gradient(125deg, #F6F1E9 0%, #EFE6D8 52%, #F8F4EE 100%)',
    darkBg:
      'linear-gradient(125deg, rgba(214, 178, 130, 0.16) 0%, rgba(168, 132, 88, 0.09) 55%, rgba(44, 36, 28, 0.28) 100%)',
  },
  {
    id: 'sage',
    label: '松烟青雾',
    labelEn: 'Pine Sage',
    swatch: '#9EC4B2',
    lightBg:
      'linear-gradient(125deg, #EBF4F0 0%, #DCECE4 50%, #F1F6F3 100%)',
    darkBg:
      'linear-gradient(125deg, rgba(101, 180, 142, 0.16) 0%, rgba(61, 139, 104, 0.10) 52%, rgba(20, 36, 30, 0.26) 100%)',
  },
  {
    id: 'slate',
    label: '深海石板',
    labelEn: 'Deep Slate',
    swatch: '#94A3B8',
    lightBg:
      'linear-gradient(125deg, #E5EAF2 0%, #D5DEE9 48%, #EBF0F6 100%)',
    darkBg:
      'linear-gradient(125deg, rgba(107, 155, 245, 0.15) 0%, rgba(71, 85, 105, 0.16) 52%, rgba(15, 23, 42, 0.34) 100%)',
  },
  {
    id: 'ink',
    label: '静谧墨影',
    labelEn: 'Quiet Ink',
    swatch: '#1F242E',
    lightBg:
      'linear-gradient(125deg, #222630 0%, #151820 55%, #2A303D 100%)',
    darkBg:
      'linear-gradient(125deg, rgba(255, 255, 255, 0.09) 0%, rgba(255, 255, 255, 0.03) 55%, rgba(255, 255, 255, 0.06) 100%)',
  },
];

const STUDY_EMOJIS = [
  '📝', '📖', '🧠', '💡', '🎯', '⚡',
  '📐', '🧪', '💻', '🌐', '🗂️', '🔖',
  '✨', '📌', '📊', '🎓', '🚀', '🔍',
  '🧩', '📚', '✍️', '🌿', '🏛️', '⏳',
];

function createPageId(): string {
  return `page_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function createFreshPage(partial?: Partial<NotePage>): NotePage {
  const now = new Date().toISOString();
  return {
    id: createPageId(),
    parentId: null,
    title: '',
    icon: '📝',
    coverTone: 'none',
    tags: [],
    pinned: false,
    blocks: [createNoteBlock('paragraph')],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

function countPageCharacters(page: NotePage): number {
  let total = page.title.trim().length;
  for (const b of page.blocks) {
    total += (b.content || '').replace(/\s+/g, '').length;
    if (b.childrenText) {
      total += b.childrenText.replace(/\s+/g, '').length;
    }
  }
  return total;
}

function pageMatchesQuery(page: NotePage, q: string): boolean {
  if (!q) return true;
  if (page.title.toLowerCase().includes(q)) return true;
  if (page.tags.some((t) => t.toLowerCase().includes(q))) return true;
  return page.blocks.some(
    (b) =>
      b.content.toLowerCase().includes(q) ||
      (b.childrenText && b.childrenText.toLowerCase().includes(q)),
  );
}

/* -------------------------------------------------------------------------- */
/*  Main NotionNotesView Component                                            */
/* -------------------------------------------------------------------------- */

export const NotionNotesView: React.FC<NotionNotesViewProps> = ({
  workspace,
  onSaveWorkspace,
  onExportMarkdown,
  videoNotes,
  schedule,
  onOpenFocus,
  onAskAi,
  aiConfig,
  onOpenAiSettings,
  onQuickSaveAiConfig,
  focusTaskNoteSignal,
}) => {
  const { t } = useI18n();

  // Optimistic local workspace state + debounced disk persistence for silky 60fps typing
  const [localWorkspace, setLocalWorkspace] = useState<NotesWorkspaceData>(workspace);
  const localWorkspaceRef = useRef<NotesWorkspaceData>(localWorkspace);
  localWorkspaceRef.current = localWorkspace;

  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const pendingSaveTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const onSaveRef = useRef(onSaveWorkspace);
  onSaveRef.current = onSaveWorkspace;

  // Sync external workspace prop updates when there are no unsaved local edits
  useEffect(() => {
    if (dirtyRef.current) return;
    setLocalWorkspace(workspace);
  }, [workspace]);

  const flushSaveNow = useCallback(async (snapshot?: NotesWorkspaceData) => {
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
    }
    const payload = snapshot ?? localWorkspaceRef.current;
    dirtyRef.current = false;
    setSaveState('saving');
    try {
      await onSaveRef.current(payload);
    } finally {
      setSaveState('saved');
    }
  }, []);

  const commitWorkspace = useCallback(
    (updater: (prev: NotesWorkspaceData) => NotesWorkspaceData, immediate = false) => {
      const next = updater(localWorkspaceRef.current);
      localWorkspaceRef.current = next;
      setLocalWorkspace(next);
      dirtyRef.current = true;
      setSaveState('saving');

      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
      }

      if (immediate) {
        void flushSaveNow(next);
      } else {
        pendingSaveTimerRef.current = window.setTimeout(() => {
          void flushSaveNow(localWorkspaceRef.current);
        }, 380);
      }
    },
    [flushSaveNow],
  );

  // Flush any pending keystrokes on unmount
  useEffect(() => {
    return () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
      }
      if (dirtyRef.current) {
        dirtyRef.current = false;
        void onSaveRef.current(localWorkspaceRef.current);
      }
    };
  }, []);

  // Theme detection for cover banner light/dark adaptive gradients
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme') === 'ink'
      : false,
  );
  useEffect(() => {
    const check = () =>
      setIsDarkTheme(document.documentElement.getAttribute('data-theme') === 'ink');
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  // Sidebar & UI states
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<'pages' | 'video'>('pages');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [pageMenuState, setPageMenuState] = useState<{
    pageId: string;
    top: number;
    left: number;
  } | null>(null);

  // Right canvas popover states
  const [tocOpen, setTocOpen] = useState(false);
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [exporting, setExporting] = useState(false);
  const [externalAiRequest, setExternalAiRequest] = useState<{
    id: number;
    action: NotionAiActionId;
    customPrompt?: string;
  } | null>(null);
  const externalAiReqSeqRef = useRef(0);

  const editorApiRef = useRef<NotionBlockEditorHandle | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);

  // Close popovers on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (pageMenuState && !t.closest('[data-notion-page-menu]')) setPageMenuState(null);
      if (tocOpen && !t.closest('[data-notion-toc]')) setTocOpen(false);
      if (aiMenuOpen && !t.closest('[data-notion-ai-menu]')) setAiMenuOpen(false);
      if (emojiPickerOpen && !t.closest('[data-notion-emoji-picker]')) setEmojiPickerOpen(false);
      if (coverPickerOpen && !t.closest('[data-notion-cover-picker]')) setCoverPickerOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [aiMenuOpen, coverPickerOpen, emojiPickerOpen, pageMenuState, tocOpen]);

  // Active page resolution
  const pages = localWorkspace.pages;
  const pageMap = useMemo(() => {
    const m = new Map<string, NotePage>();
    for (const p of pages) m.set(p.id, p);
    return m;
  }, [pages]);

  const activePage = useMemo<NotePage | null>(() => {
    if (pages.length === 0) return null;
    if (localWorkspace.activePageId && pageMap.has(localWorkspace.activePageId)) {
      return pageMap.get(localWorkspace.activePageId)!;
    }
    return pages[0];
  }, [localWorkspace.activePageId, pageMap, pages]);

  // Ancestor breadcrumbs for active page
  const breadcrumbs = useMemo<NotePage[]>(() => {
    if (!activePage) return [];
    const chain: NotePage[] = [];
    const visited = new Set<string>();
    let cur: NotePage | undefined = activePage;
    while (cur && !visited.has(cur.id)) {
      visited.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? pageMap.get(cur.parentId) : undefined;
    }
    return chain;
  }, [activePage, pageMap]);

  // TOC headings for active page
  const tocItems = useMemo(() => {
    if (!activePage) return [];
    return activePage.blocks
      .filter(
        (b) =>
          (b.type === 'heading1' || b.type === 'heading2' || b.type === 'heading3') &&
          b.content.trim().length > 0,
      )
      .map((b) => ({
        id: b.id,
        level: b.type === 'heading1' ? 1 : b.type === 'heading2' ? 2 : 3,
        text: b.content.trim(),
      }));
  }, [activePage]);

  // Resolve linked task in schedule
  const linkedTaskInfo = useMemo<{ date: string; block: TaskBlock } | null>(() => {
    if (!activePage?.linkedTaskDate || !activePage?.linkedTaskBlockId) return null;
    const day = schedule.days.find((d) => d.date === activePage.linkedTaskDate);
    if (!day) return null;
    const block = day.blocks.find((b) => b.id === activePage.linkedTaskBlockId);
    if (!block) return null;
    return { date: day.date, block };
  }, [activePage?.linkedTaskBlockId, activePage?.linkedTaskDate, schedule.days]);

  // Handle `focusTaskNoteSignal` from PlanWorkspaceView / Side-Peek
  const lastHandledSignalIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusTaskNoteSignal) return;
    if (lastHandledSignalIdRef.current === focusTaskNoteSignal.id) return;
    lastHandledSignalIdRef.current = focusTaskNoteSignal.id;

    const { date, blockId, title, subtitle } = focusTaskNoteSignal;
    const existing = localWorkspaceRef.current.pages.find(
      (p) => p.linkedTaskDate === date && p.linkedTaskBlockId === blockId,
    );

    if (existing) {
      commitWorkspace((prev) => ({ ...prev, activePageId: existing.id }), true);
      toast.success(
        t(`已定位任务笔记：${existing.title || title}`, `Opened task note: ${existing.title || title}`),
      );
      return;
    }

    const newPage = createFreshPage({
      title: title || t('任务学习笔记', 'Task Study Notes'),
      icon: '🎯',
      coverTone: 'mist',
      tags: [t('任务笔记', 'Task Notes')],
      linkedTaskDate: date,
      linkedTaskBlockId: blockId,
      blocks: [
        createNoteBlock('callout', {
          icon: '📌',
          calloutTone: 'neutral',
          content: subtitle
            ? t(
                `关联计划 · ${formatDateShort(date)}：${subtitle}`,
                `Linked plan · ${formatDateShort(date)}: ${subtitle}`,
              )
            : t(
                `关联学习计划 · ${formatDateShort(date)}`,
                `Linked study plan · ${formatDateShort(date)}`,
              ),
        }),
        createNoteBlock('heading2', {
          content: t('核心要点与推导', 'Core Points & Derivations'),
        }),
        createNoteBlock('bullet', { content: '' }),
        createNoteBlock('heading2', {
          content: t('主动回忆自测', 'Active Recall Self-Test'),
        }),
        createNoteBlock('toggle', {
          content: t(
            '点击左侧三角收起或展开自测答案',
            'Click the triangle on the left to collapse or reveal the answer',
          ),
          childrenText: '',
          collapsed: false,
        }),
      ],
    });

    commitWorkspace(
      (prev) => ({
        pages: [newPage, ...prev.pages],
        activePageId: newPage.id,
      }),
      true,
    );
    toast.success(
      t(`已为「${title}」创建任务笔记`, `Created a task note for "${title}"`),
    );
  }, [commitWorkspace, focusTaskNoteSignal, t]);

  /* ------------------------------------------------------------------------ */
  /*  Page CRUD & Tree Helpers                                                */
  /* ------------------------------------------------------------------------ */

  const selectPage = useCallback(
    (pageId: string) => {
      if (localWorkspaceRef.current.activePageId === pageId) return;
      commitWorkspace((prev) => ({ ...prev, activePageId: pageId }), true);
      setTocOpen(false);
      setAiMenuOpen(false);
      setEmojiPickerOpen(false);
      setCoverPickerOpen(false);
      canvasScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [commitWorkspace],
  );

  const handleCreatePage = useCallback(
    (parentId: string | null = null, template?: 'blank' | 'lecture' | 'feynman') => {
      let blocks: NoteBlock[] = [createNoteBlock('paragraph')];
      let icon = '📝';
      let title = '';
      let coverTone: NoteCoverTone = 'none';
      let tags: string[] = [];

      if (template === 'lecture') {
        icon = '📖';
        title = t('课程精讲笔记', 'Lecture Notes');
        coverTone = 'mist';
        tags = [t('课程笔记', 'Course Notes')];
        blocks = [
          createNoteBlock('callout', {
            icon: '💡',
            calloutTone: 'blue',
            content: t(
              '本讲核心目标：用一句话概括这节课要解决的核心问题。',
              'Core objective: Summarize the key problem this lecture solves in one sentence.',
            ),
          }),
          createNoteBlock('heading2', { content: t('知识框架', 'Knowledge Framework') }),
          createNoteBlock('bullet', { content: '' }),
          createNoteBlock('heading2', {
            content: t('例题与推导', 'Worked Examples & Derivations'),
          }),
          createNoteBlock('code', { language: 'math', content: '' }),
          createNoteBlock('heading2', {
            content: t('课后复盘待办', 'Post-Lecture Review'),
          }),
          createNoteBlock('todo', {
            content: t('完成对应习题并整理错题', 'Complete the exercises and review your mistakes'),
          }),
        ];
      } else if (template === 'feynman') {
        icon = '🧠';
        title = t('费曼主动回忆卡', 'Feynman Recall Cards');
        coverTone = 'sage';
        tags = [t('费曼自测', 'Feynman Self-Test')];
        blocks = [
          createNoteBlock('callout', {
            icon: '🎯',
            calloutTone: 'sage',
            content: t(
              '规则：先合上书用自己的话复述，再展开折叠块核对细节。',
              'Rule: Close the book and restate the idea in your own words, then expand the toggle to check the details.',
            ),
          }),
          createNoteBlock('toggle', {
            content: t(
              '问题 1：这个概念的直觉本质是什么？',
              'Question 1: What is the intuitive essence of this concept?',
            ),
            childrenText: '',
            collapsed: false,
          }),
          createNoteBlock('toggle', {
            content: t(
              '问题 2：最容易混淆的边界条件有哪些？',
              'Question 2: Which boundary conditions are most easily confused?',
            ),
            childrenText: '',
            collapsed: false,
          }),
        ];
      }

      const fresh = createFreshPage({ parentId, title, icon, coverTone, tags, blocks });
      if (parentId) {
        setExpandedIds((prev) => ({ ...prev, [parentId]: true }));
      }
      commitWorkspace(
        (prev) => ({
          pages: [...prev.pages, fresh],
          activePageId: fresh.id,
        }),
        true,
      );
      setSidebarTab('pages');
      requestAnimationFrame(() => {
        titleInputRef.current?.focus();
        titleInputRef.current?.select();
      });
    },
    [commitWorkspace, t],
  );

  const updateActivePage = useCallback(
    (patch: Partial<NotePage>, immediate = false) => {
      if (!activePage) return;
      const targetId = activePage.id;
      const now = new Date().toISOString();
      commitWorkspace(
        (prev) => ({
          ...prev,
          pages: prev.pages.map((p) =>
            p.id === targetId ? { ...p, ...patch, updatedAt: now } : p,
          ),
        }),
        immediate,
      );
    },
    [activePage, commitWorkspace],
  );

  const updatePageById = useCallback(
    (pageId: string, patch: Partial<NotePage>, immediate = true) => {
      const now = new Date().toISOString();
      commitWorkspace(
        (prev) => ({
          ...prev,
          pages: prev.pages.map((p) =>
            p.id === pageId ? { ...p, ...patch, updatedAt: now } : p,
          ),
        }),
        immediate,
      );
    },
    [commitWorkspace],
  );

  const handleDuplicatePage = useCallback(
    (pageId: string) => {
      const source = pageMap.get(pageId);
      if (!source) return;
      const now = new Date().toISOString();
      const copy: NotePage = {
        ...source,
        id: createPageId(),
        title: source.title
          ? t(`${source.title}（副本）`, `${source.title} (Copy)`)
          : t('未命名笔记（副本）', 'Untitled Note (Copy)'),
        pinned: false,
        linkedTaskDate: undefined,
        linkedTaskBlockId: undefined,
        blocks: source.blocks.map((b) => ({ ...b, id: createBlockId() })),
        createdAt: now,
        updatedAt: now,
      };
      commitWorkspace(
        (prev) => ({
          pages: [...prev.pages, copy],
          activePageId: copy.id,
        }),
        true,
      );
      setPageMenuState(null);
      toast.success(t('已创建笔记副本', 'Note duplicated'));
    },
    [commitWorkspace, pageMap, t],
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      const target = pageMap.get(pageId);
      if (!target) return;
      // Re-parent direct children to target.parentId so nested notes are never silently lost
      commitWorkspace((prev) => {
        const remaining = prev.pages
          .filter((p) => p.id !== pageId)
          .map((p) =>
            p.parentId === pageId ? { ...p, parentId: target.parentId } : p,
          );
        const nextActive =
          prev.activePageId === pageId ? remaining[0]?.id : prev.activePageId;
        return {
          pages: remaining,
          activePageId: nextActive,
        };
      }, true);
      setPageMenuState(null);
      toast.success(t('已删除笔记页面', 'Note page deleted'));
    },
    [commitWorkspace, pageMap, t],
  );

  const handleExportPage = useCallback(
    async (page: NotePage) => {
      setExporting(true);
      try {
        const md = blocksToMarkdown(page);
        const savedPath = await onExportMarkdown(
          page.title || t('未命名笔记', 'Untitled Note'),
          md,
        );
        if (savedPath) {
          toast.success(t('已导出 Markdown 文件', 'Markdown file exported'));
        }
      } finally {
        setExporting(false);
      }
    },
    [onExportMarkdown, t],
  );

  const handleInsertVideoNoteToActivePage = useCallback(
    (note: VideoNote) => {
      const bookmarkBlock = createNoteBlock('bookmark', {
        content:
          note.text?.trim() ||
          note.lessonTitle ||
          t('放映室时间戳笔记', 'Cinema timestamp note'),
        videoId: note.source === 'bilibili' ? undefined : note.videoId,
        url: note.webUrl,
        timestampSec: note.timestampSec,
      });

      if (!activePage) {
        const fresh = createFreshPage({
          title: note.lessonTitle || t('课程时间戳笔记', 'Lecture Timestamp Notes'),
          icon: '🎬',
          blocks: [bookmarkBlock, createNoteBlock('paragraph')],
        });
        commitWorkspace(
          (prev) => ({
            pages: [fresh, ...prev.pages],
            activePageId: fresh.id,
          }),
          true,
        );
        toast.success(
          t('已新建笔记并插入时间戳卡片', 'Created a note and inserted the timestamp card'),
        );
        return;
      }

      editorApiRef.current?.insertBlockAtEnd(bookmarkBlock);
      toast.success(
        t(
          `已插入 [${formatTimecode(note.timestampSec)}] 时间戳到当前笔记`,
          `Inserted [${formatTimecode(note.timestampSec)}] timestamp into the current note`,
        ),
      );
    },
    [activePage, commitWorkspace, t],
  );

  const handleOpenBookmark = useCallback(
    (block: NoteBlock) => {
      if (typeof block.timestampSec === 'number' || block.videoId) {
        onOpenFocus({
          mode: 'video',
          videoId: block.videoId,
          webUrl: block.url,
          seekSec: block.timestampSec,
        });
        return;
      }
      if (block.url && /^https?:\/\//i.test(block.url.trim())) {
        if (/bilibili\.com/i.test(block.url)) {
          onOpenFocus({ mode: 'video', webUrl: block.url.trim() });
        } else {
          void window.study?.openExternalFile(block.url.trim());
        }
      }
    },
    [onOpenFocus],
  );

  const handleOpenLinkedTask = useCallback(() => {
    if (!linkedTaskInfo) return;
    const { date, block } = linkedTaskInfo;
    if (block.webUrl || (block.videoIds && block.videoIds.length > 0)) {
      onOpenFocus({
        mode: 'video',
        unitId: block.unitId,
        videoId: block.videoIds?.[0],
        webUrl: block.webUrl,
        taskDate: date,
        taskBlockId: block.id,
      });
    } else if (block.bookId) {
      onOpenFocus({
        mode: 'pdf',
        unitId: block.unitId,
        primaryBookId: block.bookId,
        secondaryBookId: block.secondaryBookId,
        taskDate: date,
        taskBlockId: block.id,
      });
    } else {
      toast.message(
        t(
          `关联任务：${block.title}（${formatDateShort(date)}）`,
          `Linked task: ${block.title} (${formatDateShort(date)})`,
        ),
      );
    }
  }, [linkedTaskInfo, onOpenFocus, t]);

  /* ------------------------------------------------------------------------ */
  /*  Tree structure & filtering                                              */
  /* ------------------------------------------------------------------------ */

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, NotePage[]>();
    for (const p of pages) {
      const effectiveParent = p.parentId && pageMap.has(p.parentId) ? p.parentId : null;
      const list = map.get(effectiveParent) ?? [];
      list.push(p);
      map.set(effectiveParent, list);
    }
    return map;
  }, [pageMap, pages]);

  const pinnedPages = useMemo(
    () =>
      pages.filter(
        (p) => p.pinned && (!normalizedQuery || pageMatchesQuery(p, normalizedQuery)),
      ),
    [normalizedQuery, pages],
  );

  const searchResultPages = useMemo(() => {
    if (!normalizedQuery) return [];
    return pages.filter((p) => pageMatchesQuery(p, normalizedQuery));
  }, [normalizedQuery, pages]);

  const sortedVideoNotes = useMemo(() => {
    const list = [...videoNotes].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    if (!normalizedQuery) return list;
    return list.filter(
      (n) =>
        n.text.toLowerCase().includes(normalizedQuery) ||
        (n.lessonTitle && n.lessonTitle.toLowerCase().includes(normalizedQuery)) ||
        n.videoId.toLowerCase().includes(normalizedQuery),
    );
  }, [normalizedQuery, videoNotes]);

  const openPageContextMenu = useCallback(
    (pageId: string, anchor: HTMLElement) => {
      const rect = anchor.getBoundingClientRect();
      const menuW = 176;
      const menuH = 164;
      let left = rect.right - menuW;
      let top = rect.bottom + 4;
      if (left < 12) left = rect.left;
      if (top + menuH > window.innerHeight - 12) {
        top = Math.max(12, rect.top - menuH - 4);
      }
      setPageMenuState({ pageId, top, left });
    },
    [],
  );

  const renderPageNode = (page: NotePage, depth = 0): React.ReactNode => {
    const children = childrenByParent.get(page.id) ?? [];
    const hasChildren = children.length > 0;
    const isExpanded = expandedIds[page.id] ?? depth < 2;
    const isActive = activePage?.id === page.id;

    return (
      <div key={page.id}>
        <div
          onClick={() => selectPage(page.id)}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group/item relative flex h-[31px] cursor-pointer items-center gap-1 rounded-[8px] pr-1.5 text-[12.5px] transition-colors ${
            isActive
              ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
              : 'text-[var(--ink-nav)] hover:bg-[var(--sidebar-hover)] hover:text-[var(--ink-primary)]'
          }`}
        >
          {/* Expand/collapse chevron */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!hasChildren) return;
              setExpandedIds((prev) => ({ ...prev, [page.id]: !isExpanded }));
            }}
            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] ${
              hasChildren ? 'cursor-pointer opacity-80' : 'pointer-events-none opacity-0'
            }`}
          >
            <ChevronRight
              className="h-3 w-3 transition-transform duration-150"
              style={{ transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
            />
          </button>

          <span className="shrink-0 text-[13.5px] leading-none">{page.icon || '📝'}</span>
          <span className="min-w-0 flex-1 truncate">
            {page.title.trim() || t('无标题页面', 'Untitled Page')}
          </span>

          {/* Hover actions: + child page, ··· menu */}
          <div
            className={`flex shrink-0 items-center gap-0.5 transition-opacity duration-150 ${
              pageMenuState?.pageId === page.id
                ? 'opacity-100'
                : 'opacity-0 group-hover/item:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCreatePage(page.id);
              }}
              className="pressable flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
              title={t('新建子页面', 'New Subpage')}
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (pageMenuState?.pageId === page.id) {
                  setPageMenuState(null);
                } else {
                  openPageContextMenu(page.id, e.currentTarget);
                }
              }}
              className="pressable flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-muted)] hover:bg-[var(--surface-solid)] hover:text-[var(--ink-primary)]"
              title={t('页面操作', 'Page actions')}
            >
              <MoreHorizontal className="h-3 w-3" />
            </button>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="mt-0.5">
            {children.map((child) => renderPageNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  /* ------------------------------------------------------------------------ */
  /*  Active Page Visuals & Derived Values                                    */
  /* ------------------------------------------------------------------------ */

  const activeCoverMeta =
    COVER_TONES.find((c) => c.id === (activePage?.coverTone ?? 'none')) ??
    COVER_TONES[0];
  const hasCover = Boolean(activePage && activeCoverMeta.id !== 'none');
  const charCount = useMemo(
    () => (activePage ? countPageCharacters(activePage) : 0),
    [activePage],
  );

  const handleAddTag = (raw: string) => {
    if (!activePage) return;
    const clean = raw.trim().replace(/^#+/, '');
    if (!clean) return;
    if (!activePage.tags.includes(clean)) {
      updateActivePage({ tags: [...activePage.tags, clean] }, true);
    }
    setTagDraft('');
  };

  const handleRemoveTag = (tag: string) => {
    if (!activePage) return;
    updateActivePage(
      { tags: activePage.tags.filter((t) => t !== tag) },
      true,
    );
  };

  const triggerInlinePageAi = (action: NotionAiActionId, customPrompt?: string) => {
    if (!activePage) return;
    setAiMenuOpen(false);
    externalAiReqSeqRef.current += 1;
    setExternalAiRequest({
      id: externalAiReqSeqRef.current,
      action,
      customPrompt,
    });
  };

  const handleSendPageToAiSidebar = () => {
    if (!activePage) return;
    setAiMenuOpen(false);
    const md = blocksToMarkdown(activePage).slice(0, 6000);
    const title = activePage.title.trim() || t('未命名笔记', 'Untitled Note');
    onAskAi(
      t(
        `这是我当前正在写的学习笔记《${title}》，请结合这份上下文与我讨论并解答后续问题：\n\n${md}`,
        `Here is the study note I'm currently writing, "${title}". Please use this context to discuss it with me and answer my follow-up questions:\n\n${md}`,
      ),
    );
  };

  const activeContextMenuPage = pageMenuState
    ? pageMap.get(pageMenuState.pageId) ?? null
    : null;

  /* ------------------------------------------------------------------------ */
  /*  Render                                                                  */
  /* ------------------------------------------------------------------------ */

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      {/* ==================================================================== */}
      {/*  Left Collapsible Notion Page Tree & Video Notes Sidebar (236px)     */}
      {/* ==================================================================== */}
      <AnimatePresence initial={false}>
        {sidebarOpen && (
          <motion.aside
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 236, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="flex h-full shrink-0 flex-col overflow-hidden border-r border-[var(--border-subtle)] bg-[var(--surface-base)]/75"
          >
            <div className="flex h-full w-[236px] flex-col">
              {/* Top Compact Search + New Page */}
              <div className="flex items-center gap-1.5 px-2.5 pt-2.5 pb-2">
                <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] px-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t('搜索标题、标签、正文…', 'Search notes...')}
                    className="selectable w-full min-w-0 bg-transparent text-[12px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/75"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleCreatePage(null)}
                  className="pressable flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-solid)] text-[var(--ink-primary)] hover:border-[var(--border-strong)]"
                  style={{ boxShadow: 'var(--shadow-card)' }}
                  title={t('新建笔记页面', 'New Page')}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Monochrome Underline Switcher: 页面目录 / 放映室时间戳 */}
              <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-3">
                <button
                  type="button"
                  onClick={() => setSidebarTab('pages')}
                  className={`relative flex cursor-pointer items-center gap-1.5 py-2 text-[12px] transition-colors ${
                    sidebarTab === 'pages'
                      ? 'font-semibold text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-secondary)]'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>{t('页面', 'Pages')}</span>
                  <span className="text-[10.5px] tabular-nums opacity-65">
                    {pages.length}
                  </span>
                  {sidebarTab === 'pages' && (
                    <motion.span
                      layoutId="notes-sidebar-underline"
                      transition={SPRING_PILL}
                      className="tab-indicator absolute right-0 bottom-0 left-0 h-[2px] rounded-full"
                    />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSidebarTab('video')}
                  className={`relative flex cursor-pointer items-center gap-1.5 py-2 text-[12px] transition-colors ${
                    sidebarTab === 'video'
                      ? 'font-semibold text-[var(--ink-primary)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-secondary)]'
                  }`}
                >
                  <Film className="h-3.5 w-3.5" />
                  <span>{t('放映室笔记', 'Cinema Notes')}</span>
                  {videoNotes.length > 0 && (
                    <span className="text-[10.5px] tabular-nums opacity-65">
                      {videoNotes.length}
                    </span>
                  )}
                  {sidebarTab === 'video' && (
                    <motion.span
                      layoutId="notes-sidebar-underline"
                      transition={SPRING_PILL}
                      className="tab-indicator absolute right-0 bottom-0 left-0 h-[2px] rounded-full"
                    />
                  )}
                </button>
              </div>

              {/* Sidebar Body */}
              {sidebarTab === 'pages' ? (
                <div className="scroll-thin flex-1 space-y-3 p-2">
                  {/* Search Results Flat Mode */}
                  {normalizedQuery ? (
                    <div className="space-y-1">
                      <div className="px-2 py-1 text-[10.5px] font-medium text-[var(--ink-muted)]">
                        {t(
                          `搜索结果（${searchResultPages.length}）`,
                          `Search results (${searchResultPages.length})`,
                        )}
                      </div>
                      {searchResultPages.length === 0 ? (
                        <div className="px-2 py-8 text-center text-[12px] text-[var(--ink-muted)]">
                          {t('未找到相关笔记', 'No matching notes')}
                        </div>
                      ) : (
                        searchResultPages.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => selectPage(p.id)}
                            className={`flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2 py-1.5 text-left text-[12.5px] transition-colors ${
                              activePage?.id === p.id
                                ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                                : 'text-[var(--ink-nav)] hover:bg-[var(--sidebar-hover)]'
                            }`}
                          >
                            <span className="shrink-0">{p.icon || '📝'}</span>
                            <span className="min-w-0 flex-1 truncate">
                              {p.title.trim() || t('无标题页面', 'Untitled Page')}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Pinned Section */}
                      {pinnedPages.length > 0 && (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1 px-2 py-1 text-[10.5px] font-medium text-[var(--ink-muted)]">
                            <Star className="h-3 w-3" />
                            <span>{t('收藏置顶', 'Favorites')}</span>
                          </div>
                          {pinnedPages.map((p) => (
                            <div
                              key={`pin-${p.id}`}
                              onClick={() => selectPage(p.id)}
                              className={`group/pin flex h-[30px] cursor-pointer items-center gap-2 rounded-[8px] px-2 text-[12.5px] transition-colors ${
                                activePage?.id === p.id
                                  ? 'bg-[var(--sidebar-active)] font-medium text-[var(--ink-primary)]'
                                  : 'text-[var(--ink-nav)] hover:bg-[var(--sidebar-hover)]'
                              }`}
                            >
                              <span className="shrink-0 text-[13.5px] leading-none">
                                {p.icon || '📝'}
                              </span>
                              <span className="min-w-0 flex-1 truncate">
                                {p.title.trim() || t('无标题页面', 'Untitled Page')}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updatePageById(p.id, { pinned: false }, true);
                                }}
                                className="cursor-pointer opacity-0 text-[var(--ink-muted)] hover:text-[var(--ink-primary)] group-hover/pin:opacity-100"
                                title={t('取消收藏', 'Remove from Favorites')}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Nested Page Tree */}
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between px-2 py-1 text-[10.5px] font-medium text-[var(--ink-muted)]">
                          <span>{t('全部笔记', 'All Pages')}</span>
                          <button
                            type="button"
                            onClick={() => handleCreatePage(null)}
                            className="cursor-pointer rounded p-0.5 hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                            title={t('新建根页面', 'New root page')}
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        {(childrenByParent.get(null) ?? []).length === 0 ? (
                          <button
                            type="button"
                            onClick={() => handleCreatePage(null)}
                            className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[9px] border border-dashed border-[var(--border-strong)] py-4 text-[12px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                          >
                            <FilePlus2 className="h-3.5 w-3.5" />
                            <span>{t('新建第一篇笔记', 'Create your first note')}</span>
                          </button>
                        ) : (
                          (childrenByParent.get(null) ?? []).map((rootPage) =>
                            renderPageNode(rootPage, 0),
                          )
                        )}
                      </div>
                    </>
                  )}
                </div>
              ) : (
                /* Video Timestamp Notes Aggregator Panel */
                <div className="scroll-thin flex-1 space-y-2 p-2.5">
                  {sortedVideoNotes.length === 0 ? (
                    <div className="flex flex-col items-center px-3 py-10 text-center">
                      <Film className="h-6 w-6 text-[var(--ink-muted)]/60" />
                      <p className="mt-2 text-[12px] font-medium text-[var(--ink-secondary)]">
                        {t('暂无放映室时间戳笔记', 'No cinema timestamp notes yet')}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                        {t(
                          '在「放映室」看课时随时记时间戳，这里会自动同步并支持一键插入到 Notion 笔记。',
                          'Jot timestamps while watching in Cinema — they sync here automatically and can be inserted into any note with one click.',
                        )}
                      </p>
                    </div>
                  ) : (
                    sortedVideoNotes.map((note) => (
                      <div
                        key={note.id}
                        className="notion-surface card-hover rounded-[10px] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenFocus({
                                mode: 'video',
                                videoId:
                                  note.source === 'bilibili' ? undefined : note.videoId,
                                webUrl: note.webUrl,
                                seekSec: note.timestampSec,
                              })
                            }
                            className="pressable inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums"
                            style={{
                              backgroundColor: 'var(--tab-underline)',
                              color: 'var(--surface-solid)',
                            }}
                            title={t('点击直达放映室对应秒数', 'Jump to this moment in Cinema')}
                          >
                            <Play className="h-2.5 w-2.5 fill-current" />
                            <span>{formatTimecode(note.timestampSec)}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleInsertVideoNoteToActivePage(note)}
                            className="pressable inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--m3-fill-strong)]"
                            title={t(
                              '将此时间戳卡片插入到当前笔记末尾',
                              'Insert this timestamp card at the end of the current note',
                            )}
                          >
                            <Bookmark className="h-3 w-3" />
                            <span>{t('插入当前笔记', 'Insert into note')}</span>
                          </button>
                        </div>

                        {note.lessonTitle && (
                          <div className="mt-1.5 truncate text-[11px] font-medium text-[var(--ink-muted)]">
                            {note.lessonTitle}
                          </div>
                        )}
                        <p className="selectable mt-1 line-clamp-3 text-[12px] leading-relaxed text-[var(--ink-primary)]">
                          {note.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Bottom Quick Footer inside Sidebar */}
              {sidebarTab === 'pages' && videoNotes.length > 0 && (
                <div className="border-t border-[var(--border-subtle)] p-2">
                  <button
                    type="button"
                    onClick={() => setSidebarTab('video')}
                    className="pressable flex w-full cursor-pointer items-center justify-between rounded-[8px] px-2.5 py-1.5 text-[11.5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Film className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                      <span>{t('放映室时间戳笔记', 'Cinema timestamp notes')}</span>
                    </span>
                    <span className="rounded-full bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums">
                      {videoNotes.length}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* ==================================================================== */}
      {/*  Right Immersive Notion Document Canvas                              */}
      {/* ==================================================================== */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--surface-solid)]/65">
        {/* Top Minimalist Breadcrumb Toolbar (42px) */}
        <header className="flex h-[42px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-3.5">
          {/* Left: Toggle sidebar + Breadcrumbs */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title={
                sidebarOpen
                  ? t('收起页面目录进入专注写作', 'Collapse page list for focused writing')
                  : t('展开页面目录', 'Expand page list')
              }
            >
              {sidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </button>

            {breadcrumbs.length > 0 ? (
              <nav className="flex min-w-0 items-center gap-1 overflow-hidden text-[12.5px]">
                {breadcrumbs.map((crumb, index) => {
                  const isLast = index === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={crumb.id}>
                      {index > 0 && (
                        <span className="shrink-0 text-[var(--ink-muted)]/60">/</span>
                      )}
                      <button
                        type="button"
                        onClick={() => selectPage(crumb.id)}
                        className={`flex max-w-[180px] cursor-pointer items-center gap-1 truncate rounded-[6px] px-1.5 py-0.5 transition-colors ${
                          isLast
                            ? 'font-medium text-[var(--ink-primary)]'
                            : 'text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        <span className="shrink-0 text-[13px]">{crumb.icon || '📝'}</span>
                        <span className="truncate">
                          {crumb.title.trim() || t('无标题页面', 'Untitled Page')}
                        </span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </nav>
            ) : (
              <span className="text-[12.5px] text-[var(--ink-muted)]">
                {t('知识库笔记', 'Knowledge Base')}
              </span>
            )}
          </div>

          {/* Right: Lightweight Toolbar Controls */}
          {activePage && (
            <div className="flex shrink-0 items-center gap-1">
              <span className="mr-1.5 hidden items-center gap-1.5 text-[11px] tabular-nums text-[var(--ink-muted)] sm:inline-flex">
                <span>{t(`${charCount} 字`, `${charCount} chars`)}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  {saveState === 'saving' ? (
                    t('保存中…', 'Saving...')
                  ) : (
                    <>
                      <Check className="h-3 w-3 text-[var(--tone-sage)]" />
                      <span>{t('已保存', 'Saved')}</span>
                    </>
                  )}
                </span>
              </span>

              {/* Favorite / Pin */}
              <button
                type="button"
                onClick={() =>
                  updateActivePage({ pinned: !activePage.pinned }, true)
                }
                className={`pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] hover:bg-[var(--surface-subtle)] ${
                  activePage.pinned
                    ? 'text-[var(--tone-ochre)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
                title={
                  activePage.pinned
                    ? t('取消收藏置顶', 'Unpin from Favorites')
                    : t('收藏置顶', 'Pin to Favorites')
                }
              >
                <Star
                  className="h-3.5 w-3.5"
                  fill={activePage.pinned ? 'currentColor' : 'none'}
                />
              </button>

              {/* TOC Outline Popover */}
              <div className="relative" data-notion-toc>
                <button
                  type="button"
                  onClick={() => setTocOpen((v) => !v)}
                  className={`pressable flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11.5px] transition-colors ${
                    tocOpen
                      ? 'bg-[var(--surface-subtle)] font-medium text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                  }`}
                  title={t('页面大纲目录', 'Page outline')}
                >
                  <ListTree className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">{t('大纲', 'Outline')}</span>
                </button>

                <AnimatePresence>
                  {tocOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 5, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 3, scale: 0.98 }}
                      transition={POPOVER_ENTER}
                      className="notion-popover absolute right-0 top-9 z-40 w-[236px] rounded-[12px] p-2"
                    >
                      <div className="px-2 py-1 text-[11px] font-medium text-[var(--ink-muted)]">
                        {t(`页面大纲（${tocItems.length}）`, `Page outline (${tocItems.length})`)}
                      </div>
                      {tocItems.length === 0 ? (
                        <div className="px-2 py-5 text-center text-[11.5px] text-[var(--ink-muted)]">
                          {t('输入 ', 'Type ')}
                          <span className="font-mono"># </span>
                          {t(' 或 ', ' or ')}
                          <span className="font-mono">/h1</span>
                          {t(
                            ' 添加标题后自动生成目录',
                            ' to add headings and build the outline automatically',
                          )}
                        </div>
                      ) : (
                        <div className="scroll-thin max-h-[260px] space-y-0.5">
                          {tocItems.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                editorApiRef.current?.scrollToBlock(item.id);
                                setTocOpen(false);
                              }}
                              style={{ paddingLeft: `${8 + (item.level - 1) * 12}px` }}
                              className="flex w-full cursor-pointer items-center rounded-[7px] py-1.5 pr-2 text-left text-[12px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                            >
                              <span className="truncate">{item.text}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Export .md */}
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportPage(activePage)}
                className="pressable flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11.5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                title={t('导出为标准 Markdown (.md)', 'Export as Markdown (.md)')}
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{t('导出 .md', 'Export .md')}</span>
              </button>

              {/* Native AI Writing Menu */}
              <div className="relative" data-notion-ai-menu>
                <button
                  type="button"
                  onClick={() => setAiMenuOpen((v) => !v)}
                  className="pressable inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[11.5px] font-semibold"
                  style={{
                    backgroundColor: 'var(--tab-underline)',
                    color: 'var(--surface-solid)',
                    boxShadow: 'var(--tab-underline-shadow)',
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t('AI 写作', 'AI Writing')}</span>
                </button>

                <AnimatePresence>
                  {aiMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 5, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 3, scale: 0.98 }}
                      transition={POPOVER_ENTER}
                      className="notion-popover absolute right-0 top-9 z-40 w-[244px] rounded-[12px] p-1.5"
                    >
                      <div className="px-2.5 py-1 text-[10.5px] font-medium text-[var(--ink-muted)]">
                        {t(
                          '原地流式生成 · 基于整页内容',
                          'Inline streaming · based on the whole page',
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => triggerInlinePageAi('summarize')}
                        className="flex w-full cursor-pointer flex-col rounded-[8px] px-2.5 py-2 text-left hover:bg-[var(--surface-subtle)]"
                      >
                        <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                          {t('提炼整页总结', 'Summarize the whole page')}
                        </span>
                        <span className="text-[10.5px] text-[var(--ink-muted)]">
                          {t(
                            '生成结论提示框与结构化核心要点',
                            'Generate a takeaway callout and structured key points',
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerInlinePageAi('flashcards')}
                        className="flex w-full cursor-pointer flex-col rounded-[8px] px-2.5 py-2 text-left hover:bg-[var(--surface-subtle)]"
                      >
                        <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                          {t('生成主动回忆折叠闪卡', 'Generate active-recall flashcards')}
                        </span>
                        <span className="text-[10.5px] text-[var(--ink-muted)]">
                          {t(
                            '直接生成原生折叠块，适合自测背诵',
                            'Native toggle blocks for self-testing and memorization',
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerInlinePageAi('todos')}
                        className="flex w-full cursor-pointer flex-col rounded-[8px] px-2.5 py-2 text-left hover:bg-[var(--surface-subtle)]"
                      >
                        <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                          {t('提取行动待办', 'Extract action items')}
                        </span>
                        <span className="text-[10.5px] text-[var(--ink-muted)]">
                          {t(
                            '自动提取可勾选的下一步待办清单',
                            'Auto-extract checkable next-step to-dos',
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerInlinePageAi('academic')}
                        className="flex w-full cursor-pointer flex-col rounded-[8px] px-2.5 py-2 text-left hover:bg-[var(--surface-subtle)]"
                      >
                        <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                          {t('学术润色整页', 'Polish the page in academic tone')}
                        </span>
                        <span className="text-[10.5px] text-[var(--ink-muted)]">
                          {t(
                            '优化术语规范与逻辑表达层次',
                            'Refine terminology and logical structure',
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerInlinePageAi('custom')}
                        className="flex w-full cursor-pointer flex-col rounded-[8px] px-2.5 py-2 text-left hover:bg-[var(--surface-subtle)]"
                      >
                        <span className="text-[12px] font-medium text-[var(--ink-primary)]">
                          {t('自定义 AI 写作…', 'Custom AI writing...')}
                        </span>
                        <span className="text-[10.5px] text-[var(--ink-muted)]">
                          {t(
                            '输入任意指令原地流式生成内容块',
                            'Enter any instruction to stream content blocks in place',
                          )}
                        </span>
                      </button>

                      <div className="my-1.5 h-px bg-[var(--border-subtle)]" />

                      <button
                        type="button"
                        onClick={handleSendPageToAiSidebar}
                        className="flex w-full cursor-pointer flex-col rounded-[8px] px-2.5 py-1.5 text-left hover:bg-[var(--surface-subtle)]"
                      >
                        <span className="text-[11.5px] font-medium text-[var(--ink-secondary)]">
                          {t('发送到右侧 AI 侧栏讨论', 'Send to AI sidebar for discussion')}
                        </span>
                        <span className="text-[10.5px] text-[var(--ink-muted)]">
                          {t(
                            '附带整页 Markdown 展开多轮问答',
                            'Includes the full page Markdown for multi-turn Q&A',
                          )}
                        </span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}
        </header>

        {/* Scrollable Document Body */}
        {!activePage ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="notion-surface max-w-[440px] rounded-[18px] p-8">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--surface-subtle)] text-[24px]">
                📝
              </div>
              <h2 className="mt-4 text-[18px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                {t(
                  '开始构建你的 Study Studio 知识库',
                  'Start building your Study Studio knowledge base',
                )}
              </h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                {t(
                  '支持 13 种 Notion 块、斜杠命令、折叠自测卡、放映室时间戳书签，以及原生 AI 写作、润色与折叠闪卡生成。',
                  'Supports 13 Notion block types, slash commands, collapsible self-test cards, cinema timestamp bookmarks, plus native AI writing, polishing, and flashcard generation.',
                )}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCreatePage(null, 'blank')}
                  className="cta-pill pressable h-9 cursor-pointer px-4 text-[12.5px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('空白页面', 'Blank page')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCreatePage(null, 'lecture')}
                  className="cta-secondary pressable h-9 cursor-pointer px-3.5 text-[12.5px]"
                >
                  <span>{t('课程精讲模板', 'Lecture Notes Template')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCreatePage(null, 'feynman')}
                  className="cta-secondary pressable h-9 cursor-pointer px-3.5 text-[12.5px]"
                >
                  <span>{t('费曼自测模板', 'Feynman Self-Test Template')}</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={canvasScrollRef}
            className="scroll-thin flex flex-1 flex-col overflow-y-auto"
          >
            {/* Notion Cover Banner */}
            {hasCover && (
              <div
                className="group/cover relative h-[126px] w-full shrink-0 border-b border-[var(--border-subtle)] transition-all duration-200"
                style={{
                  background: isDarkTheme
                    ? activeCoverMeta.darkBg
                    : activeCoverMeta.lightBg,
                }}
              >
                <div
                  data-notion-cover-picker
                  className="absolute right-5 bottom-3 flex items-center gap-1.5 opacity-0 transition-opacity duration-150 group-hover/cover:opacity-100"
                >
                  <button
                    type="button"
                    onClick={() => setCoverPickerOpen((v) => !v)}
                    className="notion-popover pressable cursor-pointer rounded-[8px] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink-primary)]"
                  >
                    {t('更换封面', 'Change cover')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateActivePage({ coverTone: 'none' }, true);
                      setCoverPickerOpen(false);
                    }}
                    className="notion-popover pressable cursor-pointer rounded-[8px] px-2.5 py-1 text-[11.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  >
                    {t('隐藏', 'Hide')}
                  </button>

                  <AnimatePresence>
                    {coverPickerOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 4, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 3, scale: 0.98 }}
                        transition={POPOVER_ENTER}
                        className="notion-popover absolute right-0 top-9 z-40 w-[238px] rounded-[12px] p-2.5"
                      >
                        <div className="mb-2 text-[11px] font-medium text-[var(--ink-muted)]">
                          {t('低饱和美学封面', 'Muted cover tones')}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {COVER_TONES.map((tone) => (
                            <button
                              key={tone.id}
                              type="button"
                              onClick={() => {
                                updateActivePage({ coverTone: tone.id }, true);
                                setCoverPickerOpen(false);
                              }}
                              className={`pressable flex cursor-pointer flex-col items-center gap-1 rounded-[8px] p-1.5 text-[11px] ${
                                (activePage.coverTone ?? 'none') === tone.id
                                  ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--ink-primary)] ring-1 ring-[var(--border-strong)]'
                                  : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)]/70'
                              }`}
                            >
                              <span
                                className="h-6 w-full rounded-[5px] border border-[var(--border-subtle)]"
                                style={{
                                  background:
                                    tone.id === 'none'
                                      ? 'var(--surface-subtle)'
                                      : isDarkTheme
                                        ? tone.darkBg
                                        : tone.lightBg,
                                }}
                              />
                              <span>{t(tone.label, tone.labelEn)}</span>
                            </button>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            )}

            {/* Centered Notion Document Column */}
            <div className="mx-auto flex w-full max-w-[780px] flex-1 flex-col px-8 pb-8">
              {/* Page Header: Ghost controls + Icon + Title + Properties */}
              <div
                className={`group/header relative pl-11 ${
                  hasCover ? '-mt-7 pt-0' : 'pt-9'
                }`}
              >
                {/* Icon + Subtle hover action chips */}
                <div className="flex items-end gap-3">
                  <div className="relative" data-notion-emoji-picker>
                    <button
                      type="button"
                      onClick={() => setEmojiPickerOpen((v) => !v)}
                      className={`pressable flex h-13 w-13 cursor-pointer items-center justify-center rounded-[14px] text-[34px] leading-none transition-colors hover:bg-[var(--surface-subtle)] ${
                        hasCover
                          ? 'border border-[var(--border-subtle)] bg-[var(--surface-solid)] shadow-[var(--shadow-card)]'
                          : ''
                      }`}
                      title={t('点击更换页面图标', 'Click to change page icon')}
                    >
                      {activePage.icon || '📝'}
                    </button>

                    <AnimatePresence>
                      {emojiPickerOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 5, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 3, scale: 0.98 }}
                          transition={POPOVER_ENTER}
                          className="notion-popover absolute left-0 top-15 z-40 w-[256px] rounded-[12px] p-2.5"
                        >
                          <div className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
                            {t('学习常用图标', 'Study icons')}
                          </div>
                          <div className="grid grid-cols-6 gap-1">
                            {STUDY_EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => {
                                  updateActivePage({ icon: emoji }, true);
                                  setEmojiPickerOpen(false);
                                }}
                                className={`pressable flex h-8 w-8 cursor-pointer items-center justify-center rounded-[7px] text-[17px] hover:bg-[var(--surface-subtle)] ${
                                  activePage.icon === emoji
                                    ? 'bg-[var(--surface-subtle)] ring-1 ring-[var(--border-strong)]'
                                    : ''
                                }`}
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {!hasCover && (
                    <div
                      data-notion-cover-picker
                      className="relative mb-1 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-hover/header:opacity-100"
                    >
                      <button
                        type="button"
                        onClick={() => setCoverPickerOpen((v) => !v)}
                        className="pressable inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 text-[11.5px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                      >
                        <Image className="h-3.5 w-3.5" />
                        <span>{t('添加封面', 'Add cover')}</span>
                      </button>

                      <AnimatePresence>
                        {coverPickerOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: 4, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 3, scale: 0.98 }}
                            transition={POPOVER_ENTER}
                            className="notion-popover absolute left-0 top-8 z-40 w-[238px] rounded-[12px] p-2.5"
                          >
                            <div className="mb-2 text-[11px] font-medium text-[var(--ink-muted)]">
                              {t('选择封面色调', 'Choose a cover tone')}
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {COVER_TONES.filter((tone) => tone.id !== 'none').map((tone) => (
                                <button
                                  key={tone.id}
                                  type="button"
                                  onClick={() => {
                                    updateActivePage({ coverTone: tone.id }, true);
                                    setCoverPickerOpen(false);
                                  }}
                                  className="pressable flex cursor-pointer flex-col items-center gap-1 rounded-[8px] p-1.5 text-[11px] text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
                                >
                                  <span
                                    className="h-6 w-full rounded-[5px] border border-[var(--border-subtle)]"
                                    style={{
                                      background: isDarkTheme
                                        ? tone.darkBg
                                        : tone.lightBg,
                                    }}
                                  />
                                  <span>{t(tone.label, tone.labelEn)}</span>
                                </button>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>

                {/* 32px Borderless Document Title */}
                <input
                  ref={titleInputRef}
                  value={activePage.title}
                  onChange={(e) => updateActivePage({ title: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      editorApiRef.current?.focusFirstBlock();
                    }
                  }}
                  placeholder={t('无标题页面', 'Untitled Page')}
                  className="selectable mt-3 w-full border-0 bg-transparent text-[32px] font-bold leading-[1.22] tracking-[-0.025em] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/45"
                />

                {/* Compact Properties Strip: Linked Task Badge + Tags */}
                <div className="mt-3 mb-5 flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] pb-3.5">
                  {activePage.linkedTaskDate && activePage.linkedTaskBlockId && (
                    <button
                      type="button"
                      onClick={handleOpenLinkedTask}
                      className="pressable inline-flex h-[24px] cursor-pointer items-center gap-1.5 rounded-[7px] px-2 text-[11.5px] font-medium"
                      style={{
                        backgroundColor: 'var(--tab-underline)',
                        color: 'var(--surface-solid)',
                      }}
                      title={t('点击打开关联任务学习资源', 'Open the linked task resources')}
                    >
                      <Calendar className="h-3 w-3" />
                      <span>
                        {t('关联任务 · ', 'Linked task · ')}
                        {formatDateShort(activePage.linkedTaskDate)}
                        {linkedTaskInfo ? ` · ${linkedTaskInfo.block.title}` : ''}
                      </span>
                    </button>
                  )}

                  {activePage.tags.map((tag) => (
                    <span
                      key={tag}
                      className="group/tag inline-flex h-[24px] items-center gap-1 rounded-[7px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-2 text-[11.5px] text-[var(--ink-secondary)]"
                    >
                      <Hash className="h-2.5 w-2.5 opacity-60" />
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        className="ml-0.5 cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                        title={t('移除标签', 'Remove tag')}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}

                  <input
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag(tagDraft);
                      } else if (
                        e.key === 'Backspace' &&
                        tagDraft === '' &&
                        activePage.tags.length > 0
                      ) {
                        handleRemoveTag(activePage.tags[activePage.tags.length - 1]);
                      }
                    }}
                    onBlur={() => {
                      if (tagDraft.trim()) handleAddTag(tagDraft);
                    }}
                    placeholder={t('+ 添加标签', '+ Add tag')}
                    className="selectable h-[24px] w-[96px] rounded-[7px] bg-transparent px-1.5 text-[11.5px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]/70 focus:w-[130px] focus:bg-[var(--surface-subtle)]"
                  />
                </div>
              </div>

              {/* Core Notion Block Editor */}
              <NotionBlockEditor
                pageId={activePage.id}
                pageTitle={activePage.title}
                blocks={activePage.blocks}
                onChange={(nextBlocks) => updateActivePage({ blocks: nextBlocks })}
                onOpenBookmark={handleOpenBookmark}
                onAskAi={onAskAi}
                editorApiRef={editorApiRef}
                aiConfig={aiConfig}
                onOpenAiSettings={onOpenAiSettings}
                onQuickSaveAiConfig={onQuickSaveAiConfig}
                externalAiRequest={externalAiRequest}
              />

              {/* Generous Click-Anywhere Bottom Canvas (Notion signature feel) */}
              <div
                onClick={() => editorApiRef.current?.focusLastOrAppendParagraph()}
                className="min-h-[220px] flex-1 cursor-text"
                aria-label={t('点击空白处继续写作', 'Click blank space to keep writing')}
              />
            </div>
          </div>
        )}
      </div>

      {/* ==================================================================== */}
      {/*  Sidebar Page Context Menu Popover (···)                             */}
      {/* ==================================================================== */}
      <AnimatePresence>
        {pageMenuState && activeContextMenuPage && (
          <motion.div
            data-notion-page-menu
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 3, scale: 0.98 }}
            transition={POPOVER_ENTER}
            className="notion-popover fixed z-50 w-[176px] rounded-[11px] p-1.5"
            style={{ top: pageMenuState.top, left: pageMenuState.left }}
          >
            <button
              type="button"
              onClick={() => {
                updatePageById(
                  activeContextMenuPage.id,
                  { pinned: !activeContextMenuPage.pinned },
                  true,
                );
                setPageMenuState(null);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            >
              <Star className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>
                {activeContextMenuPage.pinned
                  ? t('取消收藏', 'Remove from Favorites')
                  : t('收藏置顶', 'Pin to Favorites')}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleDuplicatePage(activeContextMenuPage.id)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            >
              <Copy className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>{t('复制页面', 'Duplicate')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPageMenuState(null);
                void handleExportPage(activeContextMenuPage);
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--ink-primary)] hover:bg-[var(--surface-subtle)]"
            >
              <Download className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <span>{t('导出 Markdown', 'Export Markdown')}</span>
            </button>
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            <button
              type="button"
              onClick={() => handleDeletePage(activeContextMenuPage.id)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-[12px] text-[var(--tone-terracotta)] hover:bg-[var(--surface-subtle)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('删除页面', 'Delete')}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
