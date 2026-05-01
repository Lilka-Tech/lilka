import { Injectable } from '@nestjs/common';
import {
  APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN,
  type AppearanceThemeArtifact,
  type ColorThemeManifest,
  LILKA_DEFAULT_THEME_TOKENS,
  type ResolvedColorTheme,
  type VsCodeColorThemeDefinition,
  VsCodeColorThemeDefinitionSchema,
} from '@/server/shared/schemas/appearance-schemas';

@Injectable()
export class AppearanceColorThemeResolverService {
  resolve(manifest: ColorThemeManifest): ResolvedColorTheme {
    const warnings: string[] = [];
    const defaults = this.defaultsForManifest(manifest);
    const tokens = { ...defaults, ...(manifest.tokens ?? {}) };
    const parsedDefinition = manifest.definition ? VsCodeColorThemeDefinitionSchema.safeParse(manifest.definition) : null;

    if (parsedDefinition?.success) {
      Object.assign(tokens, this.resolveVsCodeDefinition(parsedDefinition.data, warnings));
    } else if (parsedDefinition && !parsedDefinition.success) {
      warnings.push('Color theme definition is invalid and was ignored');
    }

    return {
      id: manifest.id,
      label: manifest.label,
      sourceExtensionId: manifest.sourceExtensionId,
      uiTheme: manifest.uiTheme,
      tokens,
      preview: {
        background: tokens['--lk-bg'],
        foreground: tokens['--lk-fg'],
        accent: tokens['--lk-accent'],
      },
      warnings,
    };
  }

  private resolveVsCodeDefinition(definition: VsCodeColorThemeDefinition, warnings: string[]): Partial<AppearanceThemeArtifact['tokens']> {
    const tokens: Partial<AppearanceThemeArtifact['tokens']> = {};
    for (const [vscodeToken, lilkaToken] of Object.entries(APPEARANCE_VSCODE_COLOR_TOKEN_TO_LILKA_TOKEN)) {
      if (tokens[lilkaToken] === undefined) this.assignColor(tokens, lilkaToken, definition.colors[vscodeToken] ?? null, warnings);
    }
    this.assignDerivedUiColors(tokens, definition, warnings);
    this.assignTokenColor(tokens, '--lk-accent', definition, ['keyword', 'entity.name.function', 'support.function'], warnings);
    this.assignTokenColor(tokens, '--lk-ok', definition, ['string'], warnings);
    this.assignTokenColor(tokens, '--lk-info', definition, ['constant.numeric', 'variable.other.constant'], warnings);
    return tokens;
  }

  private assignColor(
    tokens: Partial<AppearanceThemeArtifact['tokens']>,
    token: keyof AppearanceThemeArtifact['tokens'],
    value: string | null,
    warnings: string[],
  ) {
    if (!value) return;
    if (!this.isSupportedColor(value)) {
      warnings.push(`Ignored unsupported color value for ${token}`);
      return;
    }
    tokens[token] = value;
  }

  private assignTokenColor(
    tokens: Partial<AppearanceThemeArtifact['tokens']>,
    token: keyof AppearanceThemeArtifact['tokens'],
    definition: VsCodeColorThemeDefinition,
    scopes: string[],
    warnings: string[],
  ) {
    const value = definition.tokenColors.find((item) => this.scopeMatches(item.scope, scopes))?.settings.foreground ?? null;
    if (!value || tokens[token]) return;
    this.assignColor(tokens, token, value, warnings);
  }

  private assignDerivedUiColors(tokens: Partial<AppearanceThemeArtifact['tokens']>, definition: VsCodeColorThemeDefinition, warnings: string[]) {
    const background = definition.colors['editor.background'];
    if (!background || !this.isSupportedColor(background)) return;
    const foreground =
      this.firstSupportedColor([definition.colors['editor.foreground'], definition.colors.foreground]) ?? this.mixHex(background, '#ffffff', 0.88);
    const accent =
      this.firstSupportedColor([
        definition.colors['button.background'],
        definition.colors['activityBarBadge.background'],
        definition.colors.focusBorder,
        this.findTokenColor(definition, ['keyword', 'entity.name.function', 'support.function']),
      ]) ?? this.draculaAccent(background);

    const derived: Partial<AppearanceThemeArtifact['tokens']> = {
      '--lk-bg': background,
      '--lk-bg-2':
        this.firstSupportedColor([definition.colors['sideBar.background'], definition.colors['titleBar.activeBackground']]) ??
        this.mixHex(background, '#ffffff', 0.035),
      '--lk-bg-3':
        this.firstSupportedColor([definition.colors['activityBar.background'], definition.colors['input.background']]) ??
        this.mixHex(background, '#ffffff', 0.07),
      '--lk-panel':
        this.firstSupportedColor([definition.colors['panel.background'], definition.colors['editorGroupHeader.tabsBackground']]) ??
        this.mixHex(background, '#ffffff', 0.045),
      '--lk-border':
        this.firstSupportedColor([
          definition.colors['sideBar.border'],
          definition.colors['panel.border'],
          definition.colors['editorGroup.border'],
          definition.colors.border,
        ]) ?? this.mixHex(background, '#ffffff', 0.16),
      '--lk-border-strong': this.firstSupportedColor([definition.colors.contrastBorder]) ?? this.mixHex(background, '#ffffff', 0.24),
      '--lk-divider': this.firstSupportedColor([definition.colors['editorGroup.border']]) ?? this.mixHex(background, '#ffffff', 0.12),
      '--lk-fg': foreground,
      '--lk-fg-2': this.firstSupportedColor([definition.colors['sideBar.foreground']]) ?? this.mixHex(background, foreground, 0.78),
      '--lk-fg-3':
        this.firstSupportedColor([definition.colors.descriptionForeground, definition.colors['input.placeholderForeground']]) ??
        this.mixHex(background, foreground, 0.6),
      '--lk-fg-4': this.firstSupportedColor([definition.colors.disabledForeground]) ?? this.mixHex(background, foreground, 0.45),
      '--lk-accent': accent,
      '--lk-accent-2': this.mixHex(accent, '#ffffff', 0.12),
      '--lk-accent-soft':
        this.firstSupportedColor([definition.colors['list.activeSelectionBackground'], definition.colors['editor.selectionBackground']]) ??
        this.mixHex(background, accent, 0.24),
      '--lk-accent-ring': this.mixHex(background, accent, 0.35),
      '--lk-ok': this.firstSupportedColor([this.findTokenColor(definition, ['string']), definition.colors['charts.green']]) ?? '#50fa7b',
      '--lk-ok-soft': this.mixHex(background, '#50fa7b', 0.18),
      '--lk-run': this.firstSupportedColor([this.findTokenColor(definition, ['constant.numeric'])]) ?? '#f1fa8c',
      '--lk-run-soft': this.mixHex(background, '#f1fa8c', 0.18),
      '--lk-err': this.firstSupportedColor([definition.colors.errorForeground]) ?? '#ff5555',
      '--lk-err-soft': this.mixHex(background, '#ff5555', 0.2),
      '--lk-info': this.firstSupportedColor([definition.colors['notificationsInfoIcon.foreground']]) ?? '#8be9fd',
      '--lk-info-soft': this.mixHex(background, '#8be9fd', 0.18),
    };

    for (const [token, value] of Object.entries(derived)) {
      if (tokens[token as keyof AppearanceThemeArtifact['tokens']] === undefined) {
        this.assignColor(tokens, token as keyof AppearanceThemeArtifact['tokens'], value ?? null, warnings);
      }
    }
  }

  private findTokenColor(definition: VsCodeColorThemeDefinition, scopes: string[]): string | null {
    return definition.tokenColors.find((item) => this.scopeMatches(item.scope, scopes))?.settings.foreground ?? null;
  }

  private scopeMatches(scope: string | string[] | undefined, targets: string[]): boolean {
    const scopes = Array.isArray(scope) ? scope : (scope ?? '').split(',');
    return scopes.some((entry) => targets.some((target) => entry.trim() === target || entry.trim().startsWith(`${target}.`)));
  }

  private defaultsForManifest(manifest: ColorThemeManifest): AppearanceThemeArtifact['tokens'] {
    return manifest.uiTheme === 'vs-light' || manifest.uiTheme === 'hc-light' || manifest.definition?.type === 'light'
      ? LILKA_DEFAULT_THEME_TOKENS.light
      : LILKA_DEFAULT_THEME_TOKENS.dark;
  }

  private isSupportedColor(value: string): boolean {
    return /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);
  }

  private firstSupportedColor(values: Array<string | null | undefined>): string | null {
    return values.find((value): value is string => Boolean(value && this.isSupportedColor(value))) ?? null;
  }

  private draculaAccent(background: string): string {
    return background.toLowerCase().startsWith('#282a36') ? '#bd93f9' : '#8be9fd';
  }

  private mixHex(a: string, b: string, amount: number): string {
    const left = this.hexToRgb(a);
    const right = this.hexToRgb(b);
    if (!left || !right) return a;
    const mix = (x: number, y: number) => Math.round(x + (y - x) * amount);
    return this.rgbToHex(mix(left.r, right.r), mix(left.g, right.g), mix(left.b, right.b));
  }

  private hexToRgb(value: string): { r: number; g: number; b: number } | null {
    const normalized = value.replace('#', '').trim();
    const hex =
      normalized.length === 3 || normalized.length === 4
        ? normalized
            .slice(0, 3)
            .split('')
            .map((part) => part + part)
            .join('')
        : normalized.slice(0, 6);
    if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
    };
  }

  private rgbToHex(r: number, g: number, b: number): string {
    return `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
  }
}
