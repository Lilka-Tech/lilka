import { Injectable } from '@nestjs/common';

/**
 * Maps VS Code color theme definitions into Lilka's `--lk-*` token set,
 * surface metadata, preview palette, and Monaco editor configuration.
 */

export type VscodeColors = Record<string, string>;

export type VscodeTokenColor = {
  name?: string;
  scope?: string | string[];
  settings?: { foreground?: string; background?: string; fontStyle?: string };
};

export type VscodeThemeJson = {
  name?: string;
  type?: string; // 'dark' | 'light' | 'hc' | 'hcLight'
  include?: string;
  colors?: VscodeColors;
  tokenColors?: VscodeTokenColor[];
};

export type ConvertedLilkaTheme = {
  tokens: Record<string, string>;
  background: Record<string, unknown>;
  ui: Record<string, unknown>;
  editor: Record<string, unknown>;
  preview: Record<string, unknown>;
};

const TOKEN_MAP: Readonly<Record<string, readonly string[]>> = {
  '--lk-bg': ['editor.background', 'editorGroup.background'],
  '--lk-bg-2': ['sideBar.background', 'editorGroupHeader.tabsBackground', 'panel.background'],
  '--lk-bg-3': ['activityBar.background', 'tab.inactiveBackground', 'editorWidget.background'],
  '--lk-panel': ['panel.background', 'sideBar.background', 'editorWidget.background', 'editor.background'],
  '--lk-border': ['panel.border', 'editorGroup.border', 'sideBar.border', 'widget.border'],
  '--lk-border-strong': ['contrastBorder', 'focusBorder', 'panel.border', 'sideBar.border'],
  '--lk-divider': ['panel.border', 'editorGroup.border', 'sideBar.border'],
  '--lk-fg': ['editor.foreground', 'foreground'],
  '--lk-fg-2': ['sideBar.foreground', 'foreground', 'editor.foreground'],
  '--lk-fg-3': ['descriptionForeground', 'editorLineNumber.foreground', 'sideBar.foreground'],
  '--lk-fg-4': ['editorLineNumber.foreground', 'tab.inactiveForeground', 'descriptionForeground'],
  '--lk-accent': ['textLink.foreground', 'button.background', 'activityBarBadge.background', 'focusBorder'],
  '--lk-accent-2': ['textLink.activeForeground', 'button.hoverBackground', 'textLink.foreground', 'button.background'],
  '--lk-accent-soft': ['editor.selectionBackground', 'badge.background', 'list.activeSelectionBackground'],
  '--lk-ok': ['terminal.ansiGreen', 'gitDecoration.addedResourceForeground'],
  '--lk-ok-soft': ['diffEditor.insertedTextBackground'],
  '--lk-run': ['terminal.ansiYellow', 'gitDecoration.modifiedResourceForeground', 'editorWarning.foreground'],
  '--lk-run-soft': ['editorWarning.background'],
  '--lk-err': ['errorForeground', 'terminal.ansiRed', 'editorError.foreground'],
  '--lk-err-soft': ['diffEditor.removedTextBackground', 'inputValidation.errorBackground'],
  '--lk-info': ['terminal.ansiBlue', 'editorInfo.foreground', 'textLink.foreground'],
  '--lk-info-soft': ['editorInfo.background'],
};

const OPAQUE_PREFERRED_TOKENS = new Set([
  '--lk-bg',
  '--lk-bg-2',
  '--lk-bg-3',
  '--lk-panel',
  '--lk-fg',
  '--lk-fg-2',
  '--lk-accent',
  '--lk-accent-2',
  '--lk-ok',
  '--lk-run',
  '--lk-err',
  '--lk-info',
]);

const DARK_FALLBACKS = {
  bg: '#1e1e1e',
  bg2: '#252526',
  bg3: '#2d2d30',
  panel: '#252526',
  border: '#3c3c3c',
  borderStrong: '#6c6c6c',
  fg: '#d4d4d4',
  fg2: '#b8b8b8',
  fg3: '#8c8c8c',
  fg4: '#6e6e6e',
  accent: '#4da6ff',
  accent2: '#7abaff',
  accentSoft: '#264f78',
  ok: '#4ec9b0',
  run: '#dcdcaa',
  err: '#f48771',
  info: '#75beff',
} as const;

const LIGHT_FALLBACKS = {
  bg: '#ffffff',
  bg2: '#f3f3f3',
  bg3: '#e8e8e8',
  panel: '#f5f5f5',
  border: '#d4d4d4',
  borderStrong: '#a6a6a6',
  fg: '#1f2328',
  fg2: '#424a53',
  fg3: '#656d76',
  fg4: '#8c959f',
  accent: '#0969da',
  accent2: '#0550ae',
  accentSoft: '#ddf4ff',
  ok: '#1a7f37',
  run: '#9a6700',
  err: '#cf222e',
  info: '#0969da',
} as const;

/** Strips `//` and `/* ... *\/` comments plus trailing commas outside JSON strings. */
export function parseJsonc<T>(raw: string): T | null {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  try {
    return JSON.parse(withoutBom) as T;
  } catch {
    // Fall through to JSONC stripping.
  }

  let stripped = '';
  let inString = false;
  let escaped = false;
  let index = 0;

  while (index < withoutBom.length) {
    const current = withoutBom[index];
    const next = withoutBom[index + 1];

    if (inString) {
      stripped += current;
      if (escaped) {
        escaped = false;
      } else if (current === '\\') {
        escaped = true;
      } else if (current === '"') {
        inString = false;
      }
      index += 1;
      continue;
    }

    if (current === '"') {
      inString = true;
      stripped += current;
      index += 1;
      continue;
    }

    if (current === '/' && next === '/') {
      index += 2;
      while (index < withoutBom.length && withoutBom[index] !== '\n' && withoutBom[index] !== '\r') {
        index += 1;
      }
      continue;
    }

    if (current === '/' && next === '*') {
      index += 2;
      while (index < withoutBom.length && !(withoutBom[index] === '*' && withoutBom[index + 1] === '/')) {
        index += 1;
      }
      index += 2;
      continue;
    }

    stripped += current;
    index += 1;
  }

  const normalized = stripped.replace(/,\s*([}\]])/g, '$1');
  try {
    return JSON.parse(normalized) as T;
  } catch {
    return null;
  }
}

@Injectable()
export class VscodeThemeConverter {
  convert(theme: VscodeThemeJson, uiThemeHint?: string): ConvertedLilkaTheme {
    const colors = theme.colors ?? {};
    const uiTheme = this.detectUiTheme(theme, uiThemeHint);
    const isLight = uiTheme === 'vs-light' || uiTheme === 'hc-light';
    const fallback = isLight ? LIGHT_FALLBACKS : DARK_FALLBACKS;

    const tokens: Record<string, string> = {};
    for (const [lilkaToken, vscodeFallbacks] of Object.entries(TOKEN_MAP)) {
      const value = this.resolveColor(colors, vscodeFallbacks, OPAQUE_PREFERRED_TOKENS.has(lilkaToken));
      if (value) tokens[lilkaToken] = value;
    }

    const bg = tokens['--lk-bg'] ?? fallback.bg;
    const bg2 = tokens['--lk-bg-2'] ?? tokens['--lk-panel'] ?? fallback.bg2;
    const bg3 = tokens['--lk-bg-3'] ?? bg2 ?? fallback.bg3;
    const panel = tokens['--lk-panel'] ?? bg2 ?? fallback.panel;
    const border = tokens['--lk-border'] ?? fallback.border;
    const borderStrong = tokens['--lk-border-strong'] ?? border ?? fallback.borderStrong;
    const fg = tokens['--lk-fg'] ?? fallback.fg;
    const fg2 = tokens['--lk-fg-2'] ?? fg ?? fallback.fg2;
    const fg3 = tokens['--lk-fg-3'] ?? fg2 ?? fallback.fg3;
    const fg4 = tokens['--lk-fg-4'] ?? fg3 ?? fallback.fg4;
    const accent = tokens['--lk-accent'] ?? fallback.accent;
    const accent2 = tokens['--lk-accent-2'] ?? accent ?? fallback.accent2;
    const accentSoft = tokens['--lk-accent-soft'] ?? bg3 ?? fallback.accentSoft;
    const ok = tokens['--lk-ok'] ?? fallback.ok;
    const run = tokens['--lk-run'] ?? fallback.run;
    const err = tokens['--lk-err'] ?? fallback.err;
    const info = tokens['--lk-info'] ?? accent ?? fallback.info;

    tokens['--lk-bg'] = bg;
    tokens['--lk-bg-2'] = bg2;
    tokens['--lk-bg-3'] = bg3;
    tokens['--lk-panel'] = panel;
    tokens['--lk-border'] = border;
    tokens['--lk-border-strong'] = borderStrong;
    tokens['--lk-divider'] = tokens['--lk-divider'] ?? border;
    tokens['--lk-fg'] = fg;
    tokens['--lk-fg-2'] = fg2;
    tokens['--lk-fg-3'] = fg3;
    tokens['--lk-fg-4'] = fg4;
    tokens['--lk-accent'] = accent;
    tokens['--lk-accent-2'] = accent2;
    tokens['--lk-accent-soft'] = accentSoft;
    tokens['--lk-ok'] = ok;
    tokens['--lk-run'] = run;
    tokens['--lk-err'] = err;
    tokens['--lk-info'] = info;

    const selection = this.resolveColor(colors, ['editor.selectionBackground', 'list.activeSelectionBackground']) ?? accentSoft;
    const cursor = this.resolveColor(colors, ['editorCursor.foreground']) ?? accent;
    const lineHighlight = this.resolveColor(colors, ['editor.lineHighlightBackground']) ?? bg2;
    const lineNumber = this.resolveColor(colors, ['editorLineNumber.foreground']) ?? fg3;
    const lineNumberActive = this.resolveColor(colors, ['editorLineNumber.activeForeground']) ?? fg;
    const gutter = this.resolveColor(colors, ['editorGutter.background']) ?? bg;

    const background = {
      type: 'color',
      value: bg,
      image: null,
      texture: null,
      opacity: 1,
      fit: 'cover',
      repeat: 'no-repeat',
      position: 'center',
    };

    const ui = {
      surface: { app: bg, panel, sidebar: bg2, popover: bg3 },
      highlight: { selection, focusRing: accent, hover: bg3, active: borderStrong },
      semantic: { success: ok, warning: run, error: err, info },
    };

    const editor: Record<string, unknown> = {
      source: 'open-vsx',
      compatibility: { vscodeTheme: true, openVsx: true },
      type: theme.type ?? (isLight ? 'light' : 'dark'),
      uiTheme,
      background: bg,
      foreground: fg,
      selection,
      cursor,
      lineHighlight,
      lineNumber,
      lineNumberActive,
      gutter,
      ...(theme.colors ? { colors: theme.colors } : {}),
      ...(theme.tokenColors ? { tokenColors: theme.tokenColors } : {}),
    };

    const preview = {
      background: bg,
      foreground: fg,
      accent,
      border,
    };

    return { tokens, background, ui, editor, preview };
  }

  detectUiTheme(theme: VscodeThemeJson, uiThemeHint?: string): 'vs-dark' | 'vs-light' | 'hc-black' | 'hc-light' {
    const rawType = theme.type?.toLowerCase();
    if (rawType === 'light') return 'vs-light';
    if (rawType === 'hc' || rawType === 'hc-black' || rawType === 'hcblack') return 'hc-black';
    if (rawType === 'hclight' || rawType === 'hc-light') return 'hc-light';
    if (rawType === 'dark') return 'vs-dark';

    const hint = uiThemeHint?.toLowerCase();
    if (hint === 'vs' || hint === 'vs-light') return 'vs-light';
    if (hint === 'hc-black') return 'hc-black';
    if (hint === 'hc-light') return 'hc-light';
    if (hint === 'vs-dark') return 'vs-dark';

    const bg = this.resolveColor(theme.colors ?? {}, ['editor.background', 'editorGroup.background']);
    return bg && isLightHexColor(bg) ? 'vs-light' : 'vs-dark';
  }

  private resolveColor(colors: VscodeColors, fallbacks: readonly string[], preferOpaque = false): string | null {
    let translucentFallback: string | null = null;
    for (const key of fallbacks) {
      const value = colors[key];
      if (typeof value === 'string' && value.trim()) {
        const normalized = this.normalizeColor(value.trim());
        if (!normalized) continue;
        if (!preferOpaque || !isLowAlphaHex(normalized)) return normalized;
        translucentFallback ??= normalized;
      }
    }
    return translucentFallback;
  }

  private normalizeColor(value: string): string | null {
    if (/^#[0-9a-f]{6}$/i.test(value) || /^#[0-9a-f]{8}$/i.test(value)) return value.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(value)) {
      const [, r, g, b] = value;
      return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    }
    if (/^#[0-9a-f]{4}$/i.test(value)) {
      const [, r, g, b, a] = value;
      return `#${r}${r}${g}${g}${b}${b}${a}${a}`.toLowerCase();
    }
    return null;
  }
}

function isLowAlphaHex(value: string): boolean {
  const match = /^#[0-9a-f]{6}([0-9a-f]{2})$/i.exec(value);
  if (!match) return false;
  return Number.parseInt(match[1], 16) < 0x80;
}

function isLightHexColor(value: string): boolean {
  const match = /^#([0-9a-f]{6})/i.exec(value);
  if (!match) return false;
  const rgb = [0, 2, 4].map((offset) => Number.parseInt(match[1].slice(offset, offset + 2), 16) / 255);
  const linear = rgb.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  return luminance > 0.5;
}
