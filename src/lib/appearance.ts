import type {
  AccentPresetId,
  AppearanceConfig,
  CinemaGlowStrength,
  CornerStyleId,
  DarkPaletteId,
  LightPaletteId,
  SurfaceStyleId,
} from '../types/studio';

export const DEFAULT_APPEARANCE: AppearanceConfig = {
  lightPalette: 'porcelain',
  darkPalette: 'obsidian',
  customLightBg: '#F6F7FB',
  customDarkBg: '#0B0D12',
  accentPreset: 'cobalt',
  customAccent: '#3B6FD8',
  surfaceStyle: 'balanced',
  workspaceGlow: true,
  cornerStyle: 'balanced',
  fontScale: 1,
  density: 'comfortable',
  cinemaAmbient: true,
  cinemaAmbientStrength: 'standard',
  reducedEffects: false,
};

export interface PalettePreset<T extends string> {
  id: T;
  name: string;
  desc: string;
  previewChrome: string;
  previewCanvas: string;
  previewCard: string;
  tokens: Record<string, string>;
}

export const LIGHT_PALETTES: Array<PalettePreset<Exclude<LightPaletteId, 'custom'>>> = [
  {
    id: 'porcelain',
    name: '清透瓷白',
    desc: '默认冷云灰框 × 雪白画布',
    previewChrome: '#F3F4F6',
    previewCanvas: '#FAFAFC',
    previewCard: '#FFFFFF',
    tokens: {
      '--shell-chrome': '#F3F4F6',
      '--surface-sidebar': '#F3F4F6',
      '--surface-base': '#FAFAFC',
      '--surface-solid': '#FFFFFF',
      '--m3-canvas-deep': '#EEF0F4',
      '--m3-chrome-bg': 'rgba(243, 244, 246, 0.88)',
      '--window-border': 'rgba(15, 23, 42, 0.11)',
      '--workspace-rim': 'rgba(15, 23, 42, 0.075)',
      '--sidebar-active': 'rgba(15, 23, 42, 0.068)',
      '--sidebar-hover': 'rgba(15, 23, 42, 0.038)',
      '--workspace-bg': 'linear-gradient(180deg, #FCFDFF 0%, #F7F8FB 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(58% 42% at 22% -4%, rgba(191, 219, 254, 0.30) 0%, rgba(191, 219, 254, 0.08) 48%, rgba(191, 219, 254, 0) 78%), radial-gradient(46% 38% at 86% 8%, rgba(167, 243, 208, 0.18) 0%, rgba(167, 243, 208, 0.05) 52%, rgba(167, 243, 208, 0) 78%), radial-gradient(50% 42% at 50% 104%, rgba(226, 232, 240, 0.32) 0%, rgba(226, 232, 240, 0) 72%)',
    },
  },
  {
    id: 'warm-paper',
    name: '羊皮暖纸',
    desc: '温润象牙纸感，久看护眼',
    previewChrome: '#EFECE3',
    previewCanvas: '#F8F5EE',
    previewCard: '#FFFEFA',
    tokens: {
      '--shell-chrome': '#EFECE3',
      '--surface-sidebar': '#EFECE3',
      '--surface-base': '#F8F5EE',
      '--surface-solid': '#FFFEFA',
      '--m3-canvas-deep': '#E8E3D8',
      '--m3-chrome-bg': 'rgba(239, 236, 227, 0.90)',
      '--window-border': 'rgba(62, 51, 36, 0.13)',
      '--workspace-rim': 'rgba(62, 51, 36, 0.085)',
      '--sidebar-active': 'rgba(62, 51, 36, 0.078)',
      '--sidebar-hover': 'rgba(62, 51, 36, 0.042)',
      '--workspace-bg': 'linear-gradient(180deg, #FBF9F3 0%, #F5F1E7 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(56% 42% at 24% -6%, rgba(253, 230, 186, 0.34) 0%, rgba(253, 230, 186, 0.08) 50%, rgba(253, 230, 186, 0) 78%), radial-gradient(46% 36% at 86% 12%, rgba(231, 213, 186, 0.24) 0%, rgba(231, 213, 186, 0) 76%)',
    },
  },
  {
    id: 'celadon',
    name: '青瓷微蓝',
    desc: '淡雾湖蓝调，冷静专注',
    previewChrome: '#E9EFF2',
    previewCanvas: '#F3F7F9',
    previewCard: '#FAFCFD',
    tokens: {
      '--shell-chrome': '#E9EFF2',
      '--surface-sidebar': '#E9EFF2',
      '--surface-base': '#F3F7F9',
      '--surface-solid': '#FAFCFD',
      '--m3-canvas-deep': '#E0E8ED',
      '--m3-chrome-bg': 'rgba(233, 239, 242, 0.90)',
      '--window-border': 'rgba(20, 46, 66, 0.12)',
      '--workspace-rim': 'rgba(20, 46, 66, 0.08)',
      '--sidebar-active': 'rgba(20, 46, 66, 0.075)',
      '--sidebar-hover': 'rgba(20, 46, 66, 0.04)',
      '--workspace-bg': 'linear-gradient(180deg, #F7FAFC 0%, #EFF4F7 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(58% 42% at 24% -4%, rgba(165, 216, 243, 0.32) 0%, rgba(165, 216, 243, 0.08) 50%, rgba(165, 216, 243, 0) 78%), radial-gradient(44% 38% at 84% 10%, rgba(186, 230, 223, 0.24) 0%, rgba(186, 230, 223, 0) 76%)',
    },
  },
  {
    id: 'matcha',
    name: '松烟淡绿',
    desc: '柔和浅青豆绿，缓解疲劳',
    previewChrome: '#E9EFEA',
    previewCanvas: '#F2F6F2',
    previewCard: '#FAFDF9',
    tokens: {
      '--shell-chrome': '#E9EFEA',
      '--surface-sidebar': '#E9EFEA',
      '--surface-base': '#F2F6F2',
      '--surface-solid': '#FAFDF9',
      '--m3-canvas-deep': '#DFE7E0',
      '--m3-chrome-bg': 'rgba(233, 239, 234, 0.90)',
      '--window-border': 'rgba(24, 52, 36, 0.12)',
      '--workspace-rim': 'rgba(24, 52, 36, 0.08)',
      '--sidebar-active': 'rgba(24, 52, 36, 0.075)',
      '--sidebar-hover': 'rgba(24, 52, 36, 0.04)',
      '--workspace-bg': 'linear-gradient(180deg, #F6FAF6 0%, #EEF4EE 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(58% 42% at 24% -4%, rgba(167, 232, 196, 0.28) 0%, rgba(167, 232, 196, 0.07) 50%, rgba(167, 232, 196, 0) 78%), radial-gradient(46% 38% at 86% 10%, rgba(209, 235, 198, 0.24) 0%, rgba(209, 235, 198, 0) 76%)',
    },
  },
  {
    id: 'rose-mist',
    name: '樱灰柔雾',
    desc: '微薰雾粉灰，柔和克制',
    previewChrome: '#F1ECEE',
    previewCanvas: '#F8F4F6',
    previewCard: '#FFFCFD',
    tokens: {
      '--shell-chrome': '#F1ECEE',
      '--surface-sidebar': '#F1ECEE',
      '--surface-base': '#F8F4F6',
      '--surface-solid': '#FFFCFD',
      '--m3-canvas-deep': '#E8E0E3',
      '--m3-chrome-bg': 'rgba(241, 236, 238, 0.90)',
      '--window-border': 'rgba(64, 34, 48, 0.12)',
      '--workspace-rim': 'rgba(64, 34, 48, 0.08)',
      '--sidebar-active': 'rgba(64, 34, 48, 0.072)',
      '--sidebar-hover': 'rgba(64, 34, 48, 0.038)',
      '--workspace-bg': 'linear-gradient(180deg, #FCF9FA 0%, #F5EFF2 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(58% 42% at 24% -4%, rgba(244, 200, 214, 0.28) 0%, rgba(244, 200, 214, 0.07) 50%, rgba(244, 200, 214, 0) 78%), radial-gradient(46% 38% at 86% 12%, rgba(226, 212, 238, 0.22) 0%, rgba(226, 212, 238, 0) 76%)',
    },
  },
];

export const DARK_PALETTES: Array<PalettePreset<Exclude<DarkPaletteId, 'custom'>>> = [
  {
    id: 'obsidian',
    name: '黑曜石',
    desc: '默认 Codex 炭黑 × 冷月微光',
    previewChrome: '#111111',
    previewCanvas: '#050507',
    previewCard: '#17181C',
    tokens: {
      '--shell-chrome': '#111111',
      '--surface-sidebar': '#111111',
      '--surface-base': '#050507',
      '--surface-solid': '#141519',
      '--m3-canvas-deep': '#030305',
      '--m3-chrome-bg': 'rgba(17, 17, 17, 0.88)',
      '--window-border': '#363636',
      '--workspace-rim': '#242424',
      '--sidebar-active': '#232323',
      '--sidebar-hover': '#1A1A1B',
      '--workspace-bg': '#050507',
      '--workspace-ambient-bg':
        'radial-gradient(62% 40% at 50% -10%, rgba(156, 184, 224, 0.095) 0%, rgba(156, 184, 224, 0.032) 48%, rgba(156, 184, 224, 0) 78%), radial-gradient(42% 36% at 88% 12%, rgba(101, 180, 142, 0.055) 0%, rgba(101, 180, 142, 0.014) 50%, rgba(101, 180, 142, 0) 78%), radial-gradient(40% 34% at 10% 82%, rgba(148, 163, 184, 0.035) 0%, rgba(148, 163, 184, 0) 74%)',
    },
  },
  {
    id: 'midnight',
    name: '午夜靛蓝',
    desc: '深海冷蓝底，层次通透',
    previewChrome: '#0E1420',
    previewCanvas: '#070B14',
    previewCard: '#121A2B',
    tokens: {
      '--shell-chrome': '#0E1420',
      '--surface-sidebar': '#0E1420',
      '--surface-base': '#070B14',
      '--surface-solid': '#111827',
      '--m3-canvas-deep': '#050810',
      '--m3-chrome-bg': 'rgba(14, 20, 32, 0.90)',
      '--window-border': '#29354D',
      '--workspace-rim': '#1D273B',
      '--sidebar-active': '#1B253A',
      '--sidebar-hover': '#141C2D',
      '--workspace-bg': 'linear-gradient(180deg, #090E1A 0%, #060912 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(62% 42% at 46% -8%, rgba(96, 152, 245, 0.14) 0%, rgba(96, 152, 245, 0.04) 52%, rgba(96, 152, 245, 0) 80%), radial-gradient(44% 38% at 86% 16%, rgba(56, 189, 248, 0.07) 0%, rgba(56, 189, 248, 0) 76%)',
    },
  },
  {
    id: 'forest',
    name: '松烟墨绿',
    desc: '深松针墨绿，夜间舒缓',
    previewChrome: '#0E1512',
    previewCanvas: '#070C0A',
    previewCard: '#121D18',
    tokens: {
      '--shell-chrome': '#0E1512',
      '--surface-sidebar': '#0E1512',
      '--surface-base': '#070C0A',
      '--surface-solid': '#111A16',
      '--m3-canvas-deep': '#040806',
      '--m3-chrome-bg': 'rgba(14, 21, 18, 0.90)',
      '--window-border': '#25382F',
      '--workspace-rim': '#1B2B23',
      '--sidebar-active': '#1A2922',
      '--sidebar-hover': '#131F19',
      '--workspace-bg': 'linear-gradient(180deg, #09100D 0%, #060A08 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(62% 42% at 50% -10%, rgba(82, 183, 136, 0.13) 0%, rgba(82, 183, 136, 0.035) 52%, rgba(82, 183, 136, 0) 80%), radial-gradient(44% 38% at 85% 18%, rgba(116, 198, 157, 0.06) 0%, rgba(116, 198, 157, 0) 76%)',
    },
  },
  {
    id: 'espresso',
    name: '暖炭可可',
    desc: '微暖棕炭底，减少蓝光刺眼',
    previewChrome: '#161311',
    previewCanvas: '#0D0B0A',
    previewCard: '#1E1A17',
    tokens: {
      '--shell-chrome': '#161311',
      '--surface-sidebar': '#161311',
      '--surface-base': '#0D0B0A',
      '--surface-solid': '#1B1715',
      '--m3-canvas-deep': '#090706',
      '--m3-chrome-bg': 'rgba(22, 19, 17, 0.90)',
      '--window-border': '#38302B',
      '--workspace-rim': '#29231F',
      '--sidebar-active': '#28221E',
      '--sidebar-hover': '#1F1A17',
      '--workspace-bg': 'linear-gradient(180deg, #110E0C 0%, #0B0908 100%)',
      '--workspace-ambient-bg':
        'radial-gradient(62% 42% at 48% -10%, rgba(217, 168, 108, 0.11) 0%, rgba(217, 168, 108, 0.03) 50%, rgba(217, 168, 108, 0) 78%), radial-gradient(44% 36% at 88% 16%, rgba(196, 146, 114, 0.06) 0%, rgba(196, 146, 114, 0) 74%)',
    },
  },
  {
    id: 'oled',
    name: '纯黑 OLED',
    desc: '纯粹零漏光黑，最高对比度',
    previewChrome: '#080808',
    previewCanvas: '#000000',
    previewCard: '#111113',
    tokens: {
      '--shell-chrome': '#080808',
      '--surface-sidebar': '#080808',
      '--surface-base': '#000000',
      '--surface-solid': '#0E0E10',
      '--m3-canvas-deep': '#000000',
      '--m3-chrome-bg': 'rgba(8, 8, 8, 0.92)',
      '--window-border': '#2B2B2E',
      '--workspace-rim': '#1C1C1F',
      '--sidebar-active': '#1B1B1E',
      '--sidebar-hover': '#121214',
      '--workspace-bg': '#000000',
      '--workspace-ambient-bg': 'none',
    },
  },
];

export interface AccentPresetItem {
  id: Exclude<AccentPresetId, 'custom'>;
  name: string;
  lightHex: string;
  darkHex: string;
}

export const ACCENT_PRESETS: AccentPresetItem[] = [
  { id: 'cobalt', name: '冰川钴蓝', lightHex: '#3B6FD8', darkHex: '#6B9BF5' },
  { id: 'monochrome', name: '极简墨银', lightHex: '#181B21', darkHex: '#E8EBF2' },
  { id: 'emerald', name: '松烟翠青', lightHex: '#2E855F', darkHex: '#5AC092' },
  { id: 'amber', name: '琥珀暖金', lightHex: '#C27D2C', darkHex: '#E4AC5E' },
  { id: 'crimson', name: '绯红朱砂', lightHex: '#C24A3E', darkHex: '#E47E70' },
  { id: 'violet', name: '暮云紫罗兰', lightHex: '#7156C9', darkHex: '#A28BF2' },
];

export function normalizeHexColor(value: string | undefined, fallback: string): string {
  if (!value || typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHexColor(hex, '#808080').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, weightB));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function deriveCustomLightTokens(rawHex: string): Record<string, string> {
  // Keep custom light canvas gently high-luminance so dark ink stays effortlessly readable
  const safeBase =
    getRelativeLuminance(rawHex) < 0.42 ? mixHex(rawHex, '#FFFFFF', 0.68) : rawHex;
  const chrome = mixHex(safeBase, '#1E293B', 0.055);
  const canvasTop = mixHex(safeBase, '#FFFFFF', 0.35);
  const canvasBottom = mixHex(safeBase, '#0F172A', 0.025);
  const solid = mixHex(safeBase, '#FFFFFF', 0.75);
  const deep = mixHex(safeBase, '#0F172A', 0.08);
  const ambientOrb = mixHex(rawHex, '#FFFFFF', 0.25);

  return {
    '--shell-chrome': chrome,
    '--surface-sidebar': chrome,
    '--surface-base': safeBase,
    '--surface-solid': solid,
    '--m3-canvas-deep': deep,
    '--m3-chrome-bg': rgba(chrome, 0.9),
    '--window-border': 'rgba(15, 23, 42, 0.12)',
    '--workspace-rim': 'rgba(15, 23, 42, 0.08)',
    '--sidebar-active': 'rgba(15, 23, 42, 0.074)',
    '--sidebar-hover': 'rgba(15, 23, 42, 0.04)',
    '--workspace-bg': `linear-gradient(180deg, ${canvasTop} 0%, ${canvasBottom} 100%)`,
    '--workspace-ambient-bg': `radial-gradient(58% 42% at 24% -4%, ${rgba(ambientOrb, 0.34)} 0%, ${rgba(ambientOrb, 0.08)} 50%, ${rgba(ambientOrb, 0)} 78%)`,
  };
}

function deriveCustomDarkTokens(rawHex: string): Record<string, string> {
  // Keep custom dark canvas deep enough so light ink maintains crisp WCAG contrast
  const safeBase =
    getRelativeLuminance(rawHex) > 0.14 ? mixHex(rawHex, '#050608', 0.72) : rawHex;
  const chrome = mixHex(safeBase, '#FFFFFF', 0.055);
  const solid = mixHex(safeBase, '#FFFFFF', 0.08);
  const deep = mixHex(safeBase, '#000000', 0.45);
  const rim = mixHex(safeBase, '#FFFFFF', 0.13);
  const border = mixHex(safeBase, '#FFFFFF', 0.2);
  const active = mixHex(safeBase, '#FFFFFF', 0.125);
  const hover = mixHex(safeBase, '#FFFFFF', 0.075);
  const glowTint = mixHex(rawHex, '#FFFFFF', 0.35);

  return {
    '--shell-chrome': chrome,
    '--surface-sidebar': chrome,
    '--surface-base': safeBase,
    '--surface-solid': solid,
    '--m3-canvas-deep': deep,
    '--m3-chrome-bg': rgba(chrome, 0.9),
    '--window-border': border,
    '--workspace-rim': rim,
    '--sidebar-active': active,
    '--sidebar-hover': hover,
    '--workspace-bg': `linear-gradient(180deg, ${mixHex(safeBase, '#FFFFFF', 0.02)} 0%, ${safeBase} 100%)`,
    '--workspace-ambient-bg': `radial-gradient(62% 42% at 50% -10%, ${rgba(glowTint, 0.16)} 0%, ${rgba(glowTint, 0.04)} 52%, ${rgba(glowTint, 0)} 80%)`,
  };
}

function resolveSurfaceTokens(
  resolvedTheme: 'paper' | 'ink',
  surfaceStyle: SurfaceStyleId,
  surfaceSolid: string,
  reducedEffects: boolean,
): Record<string, string> {
  const effectiveStyle: SurfaceStyleId = reducedEffects ? 'solid' : surfaceStyle;

  if (resolvedTheme === 'paper') {
    if (effectiveStyle === 'translucent') {
      return {
        '--card-bg': 'rgba(255, 255, 255, 0.68)',
        '--card-backdrop': 'blur(26px) saturate(155%)',
        '--float-bg': 'rgba(255, 255, 255, 0.82)',
        '--cinema-glass-bg': 'rgba(255, 255, 255, 0.46)',
      };
    }
    if (effectiveStyle === 'solid') {
      return {
        '--card-bg': surfaceSolid,
        '--card-backdrop': 'none',
        '--float-bg': surfaceSolid,
        '--cinema-glass-bg': rgba(surfaceSolid, 0.92),
      };
    }
    return {
      '--card-bg': 'rgba(255, 255, 255, 0.86)',
      '--card-backdrop': 'blur(22px) saturate(140%)',
      '--float-bg': 'rgba(255, 255, 255, 0.92)',
      '--cinema-glass-bg': 'rgba(255, 255, 255, 0.56)',
    };
  }

  // Dark mode
  if (effectiveStyle === 'translucent') {
    return {
      '--card-bg': `linear-gradient(180deg, ${rgba(mixHex(surfaceSolid, '#FFFFFF', 0.08), 0.66)} 0%, ${rgba(surfaceSolid, 0.72)} 100%)`,
      '--card-backdrop': 'blur(26px) saturate(150%)',
      '--float-bg': rgba(mixHex(surfaceSolid, '#FFFFFF', 0.05), 0.82),
      '--cinema-glass-bg': rgba(surfaceSolid, 0.44),
    };
  }
  if (effectiveStyle === 'solid') {
    return {
      '--card-bg': surfaceSolid,
      '--card-backdrop': 'none',
      '--float-bg': mixHex(surfaceSolid, '#FFFFFF', 0.03),
      '--cinema-glass-bg': rgba(surfaceSolid, 0.92),
    };
  }
  return {
    '--card-bg': `linear-gradient(180deg, ${rgba(mixHex(surfaceSolid, '#FFFFFF', 0.07), 0.84)} 0%, ${rgba(surfaceSolid, 0.89)} 100%)`,
    '--card-backdrop': 'blur(22px) saturate(130%)',
    '--float-bg': rgba(mixHex(surfaceSolid, '#FFFFFF', 0.05), 0.92),
    '--cinema-glass-bg': rgba(surfaceSolid, 0.58),
  };
}

function resolveCornerRadius(cornerStyle: CornerStyleId): string {
  if (cornerStyle === 'sharp') return '12px';
  if (cornerStyle === 'rounded') return '24px';
  return '18px';
}

function resolveCinemaGlowTokens(
  resolvedTheme: 'paper' | 'ink',
  strength: CinemaGlowStrength,
): Record<string, string> {
  if (resolvedTheme === 'paper') {
    if (strength === 'soft') {
      return {
        '--cinema-ambient-bg-opacity': '0.26',
        '--cinema-ambient-edge-opacity': '0.30',
      };
    }
    if (strength === 'vivid') {
      return {
        '--cinema-ambient-bg-opacity': '0.62',
        '--cinema-ambient-edge-opacity': '0.68',
      };
    }
    return {
      '--cinema-ambient-bg-opacity': '0.44',
      '--cinema-ambient-edge-opacity': '0.48',
    };
  }

  if (strength === 'soft') {
    return {
      '--cinema-ambient-bg-opacity': '0.58',
      '--cinema-ambient-edge-opacity': '0.50',
    };
  }
  if (strength === 'vivid') {
    return {
      '--cinema-ambient-bg-opacity': '1',
      '--cinema-ambient-edge-opacity': '0.96',
    };
  }
  return {
    '--cinema-ambient-bg-opacity': '0.94',
    '--cinema-ambient-edge-opacity': '0.82',
  };
}

export function applyAppearanceToDocument(
  resolvedTheme: 'paper' | 'ink',
  appearance: AppearanceConfig | undefined,
): void {
  const cfg: AppearanceConfig = { ...DEFAULT_APPEARANCE, ...(appearance ?? {}) };
  const root = document.documentElement;

  // 1. Resolve active page palette tokens
  let paletteTokens: Record<string, string>;
  if (resolvedTheme === 'paper') {
    if (cfg.lightPalette === 'custom') {
      paletteTokens = deriveCustomLightTokens(
        normalizeHexColor(cfg.customLightBg, DEFAULT_APPEARANCE.customLightBg),
      );
    } else {
      const preset =
        LIGHT_PALETTES.find((p) => p.id === cfg.lightPalette) ?? LIGHT_PALETTES[0];
      paletteTokens = preset.tokens;
    }
  } else {
    if (cfg.darkPalette === 'custom') {
      paletteTokens = deriveCustomDarkTokens(
        normalizeHexColor(cfg.customDarkBg, DEFAULT_APPEARANCE.customDarkBg),
      );
    } else {
      const preset =
        DARK_PALETTES.find((p) => p.id === cfg.darkPalette) ?? DARK_PALETTES[0];
      paletteTokens = preset.tokens;
    }
  }

  // 2. Resolve accent color
  let accentHex: string;
  if (cfg.accentPreset === 'custom') {
    accentHex = normalizeHexColor(cfg.customAccent, DEFAULT_APPEARANCE.customAccent);
  } else {
    const preset =
      ACCENT_PRESETS.find((a) => a.id === cfg.accentPreset) ?? ACCENT_PRESETS[0];
    accentHex = resolvedTheme === 'paper' ? preset.lightHex : preset.darkHex;
  }

  const accentStrong =
    resolvedTheme === 'paper'
      ? mixHex(accentHex, '#000000', 0.16)
      : mixHex(accentHex, '#FFFFFF', 0.22);

  const accentTokens: Record<string, string> = {
    '--accent-primary': accentHex,
    '--accent-soft': rgba(accentHex, resolvedTheme === 'paper' ? 0.11 : 0.16),
    '--accent-cyan': accentHex,
    '--m3-accent': accentHex,
    '--m3-accent-strong': accentStrong,
    '--m3-accent-soft': rgba(accentHex, resolvedTheme === 'paper' ? 0.11 : 0.16),
    '--m3-accent-ring': rgba(accentHex, resolvedTheme === 'paper' ? 0.24 : 0.34),
    '--m3-blue': accentHex,
    '--m3-blue-soft': rgba(accentHex, resolvedTheme === 'paper' ? 0.10 : 0.15),
    '--m3-seg-lecture': accentHex,
    '--focus-glow-border': rgba(accentHex, resolvedTheme === 'paper' ? 0.18 : 0.26),
    '--focus-glow-shadow': rgba(accentHex, resolvedTheme === 'paper' ? 0.14 : 0.24),
  };

  // 3. Surface glass style, corner radius, cinema glow strength, font scale
  const surfaceSolid =
    paletteTokens['--surface-solid'] ?? (resolvedTheme === 'paper' ? '#FFFFFF' : '#141519');
  const surfaceTokens = resolveSurfaceTokens(
    resolvedTheme,
    cfg.surfaceStyle,
    surfaceSolid,
    cfg.reducedEffects,
  );
  const cinemaTokens = resolveCinemaGlowTokens(resolvedTheme, cfg.cinemaAmbientStrength);

  const clampedScale = Math.max(0.88, Math.min(1.2, Number(cfg.fontScale) || 1));

  const allTokens: Record<string, string> = {
    ...paletteTokens,
    ...accentTokens,
    ...surfaceTokens,
    ...cinemaTokens,
    '--radius-card': resolveCornerRadius(cfg.cornerStyle),
    '--ui-font-scale': String(clampedScale),
  };

  for (const [key, val] of Object.entries(allTokens)) {
    root.style.setProperty(key, val);
  }

  root.dataset.surface = cfg.surfaceStyle;
  root.dataset.corners = cfg.cornerStyle;
  root.dataset.density = cfg.density;
  root.dataset.workspaceGlow = cfg.workspaceGlow ? 'on' : 'off';
  root.dataset.reducedEffects = cfg.reducedEffects ? 'on' : 'off';
}
