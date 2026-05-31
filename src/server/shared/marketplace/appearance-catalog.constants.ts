export const APPEARANCE_CATALOG_PLACEHOLDER_TOKEN = '--lk-catalog-pending';

export const APPEARANCE_CATALOG_PLACEHOLDER_TOKENS: Record<string, string> = {
  [APPEARANCE_CATALOG_PLACEHOLDER_TOKEN]: '1',
};

export function isAppearanceCatalogPlaceholder(tokens?: Record<string, string> | null): boolean {
  return Boolean(tokens?.[APPEARANCE_CATALOG_PLACEHOLDER_TOKEN]);
}
