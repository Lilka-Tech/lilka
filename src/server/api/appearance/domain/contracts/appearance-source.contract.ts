export type AppearanceSourceThemeResult = {
  ref: string;
  name: string;
  description: string;
  tokens: Record<string, string>;
  editor: Record<string, unknown> | null;
  preview: Record<string, unknown> | null;
};

export type AppearanceSourceIconResult = {
  ref: string;
  name: string;
  description: string;
  definition: Record<string, unknown>;
  assets: Record<string, string>;
  fallback: Record<string, unknown> | null;
};

export type OpenVsxExtensionSummary = {
  namespace: string;
  name: string;
  displayName?: string;
  description?: string;
  version: string;
  files?: { download?: string };
  categories?: string[];
};

export abstract class AppearanceSourceContract {
  abstract listThemes(query: string, limit: number): Promise<AppearanceSourceThemeResult[]>;
  abstract listIcons(query: string, limit: number): Promise<AppearanceSourceIconResult[]>;
  abstract resolveTheme(ref: string): Promise<AppearanceSourceThemeResult | null>;
  abstract resolveIcon(ref: string): Promise<AppearanceSourceIconResult | null>;
}
