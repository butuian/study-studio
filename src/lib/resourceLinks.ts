/**
 * ============================================================================
 * [PART P10c · Pure Cloud Drive & Resource Link Parser]  src/lib/resourceLinks.ts
 * ----------------------------------------------------------------------------
 * 职责：纯函数工具，自动识别百度/夸克/阿里云盘/115/蓝奏云/B站/GitHub/飞书/Notion 链接，
 *       并从整段网盘分享口令中自动提取 URL、4-8 位提取码与建议标题。
 * ============================================================================
 */

import type { ResourceLinkProvider } from '../types/studio';

export const PROVIDER_META: Record<ResourceLinkProvider, { label: string; color: string }> = {
  baidu: { label: '百度网盘', color: '#2932E1' },
  quark: { label: '夸克网盘', color: '#2563EB' },
  aliyun: { label: '阿里云盘', color: '#6366F1' },
  '115': { label: '115 网盘', color: '#0284C7' },
  lanzou: { label: '蓝奏云', color: '#0EA5E9' },
  bilibili: { label: 'bilibili 资源', color: '#FB7299' },
  github: { label: 'GitHub', color: '#64748B' },
  feishu: { label: '飞书文档', color: '#3370FF' },
  notion: { label: 'Notion', color: '#71717A' },
  web: { label: '在线资料', color: '#10B981' },
};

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
