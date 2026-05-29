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

export abstract class AppearanceSourceContract {
  abstract searchThemes(query: string, limit: number): Promise<AppearanceSourceThemeResult[]>;
  abstract searchIcons(query: string, limit: number): Promise<AppearanceSourceIconResult[]>;
}
