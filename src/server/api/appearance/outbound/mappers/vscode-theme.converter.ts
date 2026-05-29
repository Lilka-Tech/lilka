import { Injectable } from '@nestjs/common';

/**
 * Maps VS Code theme colors to Lilka --lk-* CSS tokens.
 *
 * VS Code themes have a `colors` object with keys like:
 *   editor.background, editor.foreground, activityBar.background, etc.
 *
 * Lilka uses CSS custom properties:
 *   --lk-bg, --lk-fg, --lk-accent, --lk-border, etc.
 */

type VscodeColors = Record<string, string>;

type VscodeTokenColor = {
  scope?: string | string[];
  settings: { foreground?: string; background?: string; fontStyle?: string };
};

export type VscodeThemeJson = {
  name?: string;
  type?: string; // 'dark' | 'light' | 'hc'
  colors?: VscodeColors;
  tokenColors?: VscodeTokenColor[];
};

// Priority-ordered fallback chains for each Lilka token
const TOKEN_MAP: Record<string, string[]> = {
  '--lk-bg': ['editor.background', 'editorGroup.background'],
  '--lk-bg-2': ['sideBar.background', 'editorGroupHeader.tabsBackground'],
  '--lk-bg-3': ['activityBar.background', 'tab.inactiveBackground'],
  '--lk-panel': ['panel.background', 'editor.background'],
  '--lk-border': ['panel.border', 'editorGroup.border', 'sideBar.border'],
  '--lk-border-strong': ['contrastBorder', 'panel.border'],
  '--lk-divider': ['panel.border', 'editorGroup.border'],
  '--lk-fg': ['editor.foreground', 'foreground'],
  '--lk-fg-2': ['sideBar.foreground', 'foreground'],
  '--lk-fg-3': ['descriptionForeground', 'editorLineNumber.foreground'],
  '--lk-fg-4': ['editorLineNumber.foreground', 'tab.inactiveForeground'],
  '--lk-accent': ['focusBorder', 'button.background', 'textLink.foreground'],
  '--lk-accent-2': ['button.hoverBackground', 'textLink.activeForeground'],
  '--lk-accent-soft': ['badge.background', 'editor.selectionBackground'],
  '--lk-ok': ['terminal.ansiGreen', 'gitDecoration.addedResourceForeground'],
  '--lk-ok-soft': ['diffEditor.insertedTextBackground'],
  '--lk-run': ['terminal.ansiYellow', 'gitDecoration.modifiedResourceForeground'],
  '--lk-run-soft': ['editorWarning.background'],
  '--lk-err': ['errorForeground', 'terminal.ansiRed', 'editorError.foreground'],
  '--lk-err-soft': ['diffEditor.removedTextBackground', 'inputValidation.errorBackground'],
  '--lk-info': ['terminal.ansiBlue', 'editorInfo.foreground'],
  '--lk-info-soft': ['editorInfo.background'],
};

@Injectable()
export class VscodeThemeConverter {
  convert(theme: VscodeThemeJson): { tokens: Record<string, string>; editor: Record<string, unknown> | null } {
    const colors = theme.colors ?? {};
    const tokens: Record<string, string> = {};

    for (const [lilkaToken, vscodeFallbacks] of Object.entries(TOKEN_MAP)) {
      const value = this.resolveColor(colors, vscodeFallbacks);
      if (value) tokens[lilkaToken] = value;
    }

    // Preserve full VS Code editor colors + tokenColors for Monaco
    const editor: Record<string, unknown> = {};
    if (theme.colors) editor.colors = theme.colors;
    if (theme.tokenColors) editor.tokenColors = theme.tokenColors;
    if (theme.type) editor.type = theme.type;

    return { tokens, editor: Object.keys(editor).length > 0 ? editor : null };
  }

  detectUiTheme(theme: VscodeThemeJson): string {
    if (theme.type === 'light') return 'vs-light';
    if (theme.type === 'hc') return 'hc-black';
    if (theme.type === 'hcLight') return 'hc-light';
    return 'vs-dark';
  }

  private resolveColor(colors: VscodeColors, fallbacks: string[]): string | null {
    for (const key of fallbacks) {
      const value = colors[key];
      if (value) return this.normalizeColor(value);
    }
    return null;
  }

  private normalizeColor(value: string): string {
    // VS Code colors can be #RRGGBB or #RRGGBBAA
    if (/^#[0-9a-f]{6}$/i.test(value)) return value;
    if (/^#[0-9a-f]{8}$/i.test(value)) return value;
    if (/^#[0-9a-f]{3}$/i.test(value)) {
      const [, r, g, b] = value;
      return `#${r}${r}${g}${g}${b}${b}`;
    }
    return value;
  }
}
