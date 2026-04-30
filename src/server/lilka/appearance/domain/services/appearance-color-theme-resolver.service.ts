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
}
