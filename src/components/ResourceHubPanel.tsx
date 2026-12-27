/**
 * ============================================================================
 * [PART P13h · Resource Search & Cloud Drive Import Hub]  ResourceHubPanel.tsx
 * ----------------------------------------------------------------------------
 * 职责：
 *   1. 在「资料与文档 -> 资料搜索与网盘」中提供一站式学习资料搜索与导入工作台；
 *   2. 支持一键解析百度网盘 / 夸克网盘 / 阿里云盘 / 115 / 蓝奏云 / 飞书 / Notion /
 *      GitHub / B 站分享口令，自动提取链接与 4 位提取码并持久化到 data/resources.json；
 *   3. 支持输入关键词同时检索本地 PDF、已收藏网盘资料，并可一键内嵌搜索 B 站 / GitHub /
 *      知乎 / 学术文献 / 网盘公开资源，看到好资料一键收藏入库。
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  CalendarPlus,
  Check,
  Cloud,
  Copy,
  ExternalLink,
  FolderPlus,
  Globe,
  Link2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  PdfBook,
  ResourceLinkItem,
  ResourceLinkProvider,
} from '../types/studio';
import type { ElectronWebviewElement } from '../types/webview';

export interface ResourceHubPanelProps {
  books: PdfBook[];
  resources: ResourceLinkItem[];
  onSaveResources: (next: ResourceLinkItem[]) => void;
  onOpenLocalBook: (book: PdfBook) => void;
  onPickFolders: () => void;
  onAskAi: (text: string) => void;
  onOpenBiliImport?: (url: string) => void;
}

const PROVIDER_META: Record<ResourceLinkProvider, { label: string; color: string }> = {
  baidu: { label: '百度网盘', color: '#2932E1' },
  quark: { label: '夸克网盘', color: '#2563EB' },
  aliyun: { label: '阿里云盘', color: '#6366F1' },
  '115': { label: '115 网盘', color: '#0284C7' },
  lanzou: { label: '蓝奏云', color: '#0EA5E9' },
  bilibili: { label: 'B 站资源', color: '#FB7299' },
  github: { label: 'GitHub', color: '#64748B' },
  feishu: { label: '飞书文档', color: '#3370FF' },
  notion: { label: 'Notion', color: '#71717A' },
  web: { label: '在线资料', color: '#10B981' },
};

const SEARCH_ENGINES: Array<{
  id: string;
  label: string;
  buildUrl: (q: string) => string;
}> = [
  {
    id: 'bilibili',
    label: 'B 站教程',
    buildUrl: (q) => `https://search.bilibili.com/all?keyword=${encodeURIComponent(q)}`,
  },
  {
    id: 'pan',
    label: '网盘资料搜',
    buildUrl: (q) =>
      `https://www.bing.com/search?q=${encodeURIComponent(`${q} 夸克网盘 OR 百度网盘 OR 阿里云盘`)}`,
  },
  {
    id: 'github',
    label: 'GitHub 仓库',
    buildUrl: (q) => `https://github.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'zhihu',
    label: '知乎笔记',
    buildUrl: (q) => `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(q)}`,
  },
  {
    id: 'scholar',
    label: '百度学术',
    buildUrl: (q) => `https://xueshu.baidu.com/s?wd=${encodeURIComponent(q)}`,
  },
];

export function detectProvider(url: string): ResourceLinkProvider {
  const lower = url.toLowerCase();
  if (lower.includes('pan.baidu.com') || lower.includes('yun.baidu.com')) return 'baidu';
  if (lower.includes('pan.quark.cn')) return 'quark';
  if (lower.includes('alipan.com') || lower.includes('aliyundrive.com')) return 'aliyun';
  if (lower.includes('115.com') || lower.includes('115cdn.com')) return '115';
  if (lower.includes('lanzou')) return 'lanzou';
  if (lower.includes('bilibili.com') || lower.includes('b23.tv')) return 'bilibili';
  if (lower.includes('github.com')) return 'github';
  if (lower.includes('feishu.cn') || lower.includes('larksuite.com')) return 'feishu';
  if (lower.includes('notion.so') || lower.includes('notion.site')) return 'notion';
  return 'web';
}

/**
 * 智能解析网盘分享整段口令（如：通过网盘分享的文件：xxx 链接：https://pan.baidu.com/s/... 提取码：8888）
 */
export function parseShareText(raw: string): {
  url: string;
  extractCode: string;
  suggestedTitle: string;
  provider: ResourceLinkProvider;
} {
  const urlMatch = raw.match(/https?:\/\/[^\s"'<>，。；）\]]+/i);
  const url = urlMatch ? urlMatch[0].trim() : '';
  const codeMatch = raw.match(/(?:提取码|密码|pwd|code)[：:\s=]*([a-zA-Z0-9]{4,8})/i);
  const extractCode = codeMatch ? codeMatch[1].trim() : '';
  const provider = url ? detectProvider(url) : 'web';

  let suggestedTitle = '';
  const namedMatch = raw.match(/(?:分享的文件|分享了|「|《)([^「」《》\n\r：:]{2,40})/);
  if (namedMatch) {
    suggestedTitle = namedMatch[1].trim();
  } else if (url) {
    const cleaned = raw
      .replace(url, '')
      .replace(/(?:链接|提取码|密码|复制这段内容|打开百度网盘|夸克网盘)[：:\s]*/gi, ' ')
      .replace(extractCode, '')
      .trim()
      .split(/[\r\n]/)[0]
      ?.trim();
    if (cleaned && cleaned.length >= 2 && cleaned.length <= 40) {
      suggestedTitle = cleaned;
    } else {
      suggestedTitle = `${PROVIDER_META[provider].label}学习资料`;
    }
  }

  return { url, extractCode, suggestedTitle, provider };
}

export const ResourceHubPanel: React.FC<ResourceHubPanelProps> = ({
  books,
  resources,
  onSaveResources,
  onOpenLocalBook,
  onPickFolders,
  onAskAi,
  onOpenBiliImport,
}) => {
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sharePaste, setSharePaste] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('网盘资料');
  const [noteInput, setNoteInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [browserUrl, setBrowserUrl] = useState<string | null>(null);
  const [browserDraft, setBrowserDraft] = useState('');

  useEffect(() => {
    if (!browserUrl) return;
    const el = webviewRef.current;
    if (!el) return;
    const handleNav = (evt: Event) => {
      const url = (evt as Event & { url?: string }).url;
      if (url && /^https?:\/\//i.test(url)) {
        setBrowserDraft(url);
      }
    };
    el.addEventListener('did-navigate', handleNav);
    el.addEventListener('did-navigate-in-page', handleNav);
    return () => {
      el.removeEventListener('did-navigate', handleNav);
      el.removeEventListener('did-navigate-in-page', handleNav);
    };
  }, [browserUrl]);

  const handleSmartPasteChange = (val: string) => {
    setSharePaste(val);
    const parsed = parseShareText(val);
    if (parsed.url) {
      setUrlInput(parsed.url);
      if (parsed.extractCode) setCodeInput(parsed.extractCode);
      if (!titleInput.trim() && parsed.suggestedTitle) setTitleInput(parsed.suggestedTitle);
    }
  };

  const handleAddResource = (e: React.FormEvent) => {
    e.preventDefault();
    let finalUrl = urlInput.trim();
    if (!finalUrl && sharePaste.trim()) {
      const parsed = parseShareText(sharePaste);
      finalUrl = parsed.url;
    }
    if (!finalUrl) {
      toast.error('请先填写或粘贴包含 https:// 的网盘或资料链接');
      return;
    }
    if (!/^https?:\/\//i.test(finalUrl)) finalUrl = `https://${finalUrl}`;
    const provider = detectProvider(finalUrl);
    const item: ResourceLinkItem = {
      id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: titleInput.trim() || `${PROVIDER_META[provider].label}资料`,
      url: finalUrl,
      provider,
      extractCode: codeInput.trim() || undefined,
      category: categoryInput.trim() || '网盘资料',
      note: noteInput.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    onSaveResources([item, ...resources]);
    setSharePaste('');
    setTitleInput('');
    setUrlInput('');
    setCodeInput('');
    setNoteInput('');
    toast.success(`已导入「${item.title}」到资料库`);
  };

  const openEmbeddedUrl = (url: string) => {
    setBrowserUrl(url);
    setBrowserDraft(url);
  };

  const handleQuickSearch = (engineId: string) => {
    const q = searchQuery.trim();
    if (!q) {
      toast('先输入要搜索的课程、书名或知识点关键词');
      return;
    }
    const eng = SEARCH_ENGINES.find((e) => e.id === engineId);
    if (eng) openEmbeddedUrl(eng.buildUrl(q));
  };

  const handleBookmarkCurrentPage = () => {
    const cur = (browserDraft || browserUrl || '').trim();
    if (!cur) return;
    const provider = detectProvider(cur);
    const item: ResourceLinkItem = {
      id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      title: searchQuery.trim()
        ? `${searchQuery.trim()} · ${PROVIDER_META[provider].label}`
        : `${PROVIDER_META[provider].label}收藏`,
      url: cur,
      provider,
      category: '搜索收藏',
      createdAt: new Date().toISOString(),
    };
    onSaveResources([item, ...resources]);
    toast.success(`已收藏当前页面到资料库`);
  };

  const filteredLocalBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return books.slice(0, 6);
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.categoryName.toLowerCase().includes(q) ||
        b.fileName.toLowerCase().includes(q),
    );
  }, [books, searchQuery]);

  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return resources;
    return resources.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.note || '').toLowerCase().includes(q),
    );
  }, [resources, searchQuery]);

  // Embedded web viewer when user opens a search result or cloud drive link inline
  if (browserUrl) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4">
        <header className="glass-panel flex shrink-0 items-center justify-between gap-2 rounded-[14px] px-3 py-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setBrowserUrl(null)}
              className="pressable soft-pill-inset inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-3 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回资料库</span>
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.goBack()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="后退"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.goForward()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="前进"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.reload()}
              className="pressable flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="刷新"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              let next = browserDraft.trim();
              if (!next) return;
              if (!/^https?:\/\//i.test(next)) next = `https://${next}`;
              setBrowserDraft(next);
              setBrowserUrl(next);
              void webviewRef.current?.loadURL(next);
            }}
            className="flex min-w-0 flex-1 items-center gap-2"
          >
            <input
              value={browserDraft}
              onChange={(e) => setBrowserDraft(e.target.value)}
              className="soft-pill-inset h-7.5 min-w-0 flex-1 rounded-full px-3.5 font-mono text-[11.5px] text-[var(--ink-primary)] outline-none"
            />
          </form>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleBookmarkCurrentPage}
              className="cta-pill pressable inline-flex h-7.5 cursor-pointer items-center gap-1 px-3 text-xs"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>收藏此页</span>
            </button>
            <button
              type="button"
              onClick={() => void window.study.openExternalFile(browserUrl)}
              className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="在系统浏览器打开"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setBrowserUrl(null)}
              className="pressable flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
              title="关闭内嵌浏览"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <div className="glass-panel min-h-0 flex-1 overflow-hidden rounded-[16px]">
          <webview
            ref={webviewRef}
            src={browserUrl}
            partition="persist:study-resources"
            allowpopups={'true' as unknown as boolean}
            className="h-full w-full border-0"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[1120px] space-y-6 px-8 py-7 pb-14">
        {/* Top Search Bar: Local + Online Resource Search */}
        <section className="glass-panel space-y-4 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                资料搜索与网盘链接导入
              </h1>
              <p className="mt-1 text-[12.5px] text-[var(--ink-secondary)]">
                一站检索本地文档、搜 B 站/网盘/GitHub/学术公开资料，并直接粘贴百度/夸克/阿里云盘分享口令统一归档。
              </p>
            </div>
            <button
              type="button"
              onClick={onPickFolders}
              className="pressable soft-pill-inset inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>导入本地 PDF 文件夹</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="soft-pill-inset flex h-10 min-w-[260px] flex-1 items-center gap-2 rounded-[12px] px-3.5">
              <Search className="h-4 w-4 text-[var(--ink-muted)]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    e.preventDefault();
                    handleQuickSearch('pan');
                  }
                }}
                placeholder="输入课程名、书名、外刊或关键词（实时过滤本地与收藏，或点右侧搜全网）…"
                className="w-full bg-transparent text-[13px] text-[var(--ink-primary)] outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11.5px] text-[var(--ink-muted)]">内嵌搜全网资料：</span>
            {SEARCH_ENGINES.map((eng) => (
              <button
                key={eng.id}
                type="button"
                onClick={() => handleQuickSearch(eng.id)}
                className="pressable soft-pill-inset inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs hover:text-[var(--ink-primary)]"
              >
                <Globe className="h-3 w-3 opacity-75" />
                <span>{eng.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Cloud Drive & URL Smart Import Card */}
        <section className="glass-panel space-y-3.5 p-6">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
            <Cloud className="h-4 w-4 text-[var(--accent-primary)]" />
            <span>导入网盘链接 / 在线资料（支持整段分享口令自动识别提取码）</span>
          </div>

          <form onSubmit={handleAddResource} className="space-y-3">
            <textarea
              rows={2}
              value={sharePaste}
              onChange={(e) => handleSmartPasteChange(e.target.value)}
              placeholder="直接粘贴百度网盘 / 夸克网盘 / 阿里云盘 / 115 / 飞书 / Notion / B 站分享口令，例如：链接：https://pan.baidu.com/s/1xxx 提取码：8888"
              className="soft-pill-inset w-full rounded-[12px] p-3 text-xs text-[var(--ink-primary)] outline-none"
            />

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <input
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="资料标题（如：雅思精听语料库 / CS61B 讲义）"
                className="soft-pill-inset h-9.5 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none sm:col-span-4"
              />
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://pan.quark.cn/s/..."
                className="soft-pill-inset h-9.5 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none sm:col-span-4"
              />
              <input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="提取码（可选）"
                className="soft-pill-inset h-9.5 rounded-[10px] px-3 font-mono text-xs text-[var(--ink-primary)] outline-none sm:col-span-2"
              />
              <button
                type="submit"
                className="cta-pill pressable inline-flex h-9.5 cursor-pointer items-center justify-center gap-1.5 px-4 text-xs sm:col-span-2"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>导入资料库</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <input
                value={categoryInput}
                onChange={(e) => setCategoryInput(e.target.value)}
                placeholder="分类标签（如：网盘资料 / 精读 / 视频合集）"
                className="soft-pill-inset h-8.5 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none sm:col-span-3"
              />
              <input
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="备注说明（可选，例如内含讲义 PDF 与配套音频）"
                className="soft-pill-inset h-8.5 rounded-[10px] px-3 text-xs text-[var(--ink-primary)] outline-none sm:col-span-9"
              />
            </div>
          </form>
        </section>

        {/* Saved Cloud Drive & Online Resources */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">
              已导入的网盘与在线资料（{filteredResources.length}）
            </h2>
          </div>

          {filteredResources.length === 0 ? (
            <div className="glass-panel flex flex-col items-center p-8 text-center">
              <Cloud className="mb-2.5 h-7 w-7 text-[var(--ink-muted)]" />
              <p className="text-[13.5px] font-medium text-[var(--ink-primary)]">
                还没有收藏网盘或在线资料链接
              </p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                在上方直接粘贴百度/夸克/阿里云盘分享文本即可一键解析入库，或用搜索栏搜 B 站/GitHub/网盘资源后点「收藏此页」。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredResources.map((item) => {
                const pMeta = PROVIDER_META[item.provider] ?? PROVIDER_META.web;
                return (
                  <article
                    key={item.id}
                    className="glass-panel flex flex-col gap-2.5 p-4.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span
                            className="rounded-full px-2 py-0.5 font-medium text-white"
                            style={{ backgroundColor: pMeta.color }}
                          >
                            {pMeta.label}
                          </span>
                          <span className="soft-pill-inset rounded-full px-2 py-0.5 text-[var(--ink-secondary)]">
                            {item.category}
                          </span>
                          {item.extractCode && (
                            <button
                              type="button"
                              onClick={async () => {
                                await window.study.setClipboardText(item.extractCode!);
                                setCopiedId(item.id);
                                window.setTimeout(() => setCopiedId(null), 1600);
                                toast.success(`已复制提取码：${item.extractCode}`);
                              }}
                              className="pressable inline-flex cursor-pointer items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[var(--ink-primary)]"
                              title="点击复制提取码"
                            >
                              {copiedId === item.id ? (
                                <Check className="h-2.5 w-2.5 text-[var(--tone-sage)]" />
                              ) : (
                                <Copy className="h-2.5 w-2.5 opacity-70" />
                              )}
                              <span>码: {item.extractCode}</span>
                            </button>
                          )}
                        </div>
                        <h3 className="mt-2 truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                          {item.title}
                        </h3>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--ink-muted)]">
                          {item.url}
                        </p>
                        {item.note && (
                          <p className="mt-1 text-[12px] text-[var(--ink-secondary)]">
                            {item.note}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onSaveResources(resources.filter((r) => r.id !== item.id))
                        }
                        className="pressable flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] hover:text-[var(--tone-terracotta)]"
                        title="移除此资料"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEmbeddedUrl(item.url)}
                          className="cta-secondary pressable inline-flex h-7.5 cursor-pointer items-center gap-1 px-3 text-[11.5px]"
                        >
                          <Globe className="h-3 w-3" />
                          <span>内嵌打开</span>
                        </button>
                        {(item.provider === 'bilibili' || /youtube\.com|youtu\.be/i.test(item.url)) && onOpenBiliImport && (
                          <button
                            type="button"
                            onClick={() => onOpenBiliImport(item.url)}
                            className="cta-pill pressable inline-flex h-7.5 cursor-pointer items-center gap-1 px-3 text-[11.5px]"
                          >
                            <CalendarPlus className="h-3 w-3" />
                            <span>自动拆课排期</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void window.study.openExternalFile(item.url)}
                          className="soft-pill-inset pressable inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>浏览器</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onAskAi(
                            `我刚导入了一份学习资料，请帮我把它拆解进我的学习计划里：\n标题：${item.title}\n来源：${pMeta.label}\n链接：${item.url}\n备注：${item.note || '无'}`,
                          )
                        }
                        className="pressable inline-flex cursor-pointer items-center gap-1 text-[11.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>让 AI 排计划</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Local PDF Quick Search Matches */}
        {books.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-[14px] font-semibold text-[var(--ink-primary)]">
              匹配的本地 PDF 资料（{filteredLocalBooks.length} / {books.length}）
            </h2>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredLocalBooks.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onOpenLocalBook(b)}
                  className="glass-panel pressable flex cursor-pointer items-center gap-3 p-3.5 text-left hover:border-[var(--accent-primary)]"
                >
                  <BookOpen className="h-4 w-4 shrink-0 text-[var(--ink-muted)]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      {b.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">
                      {b.categoryName} · {b.fileName}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
