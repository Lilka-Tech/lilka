import { describe, expect, test } from 'bun:test';
import { AppearanceIconThemeArtifactSchema, AppearanceThemeArtifactSchema } from '@/server/shared/schemas/appearance-schemas';
import { MarketplaceListingTypeSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';

describe('appearance marketplace schemas', () => {
  test('accepts a valid theme artifact', () => {
    const result = AppearanceThemeArtifactSchema.safeParse({
      manifestVersion: '1.0',
      type: 'theme',
      name: 'VSCode Dark',
      description: 'Dark editor theme',
      semver: '1.0.0',
      modeHint: 'dark',
      tokens: {
        '--lk-bg': 'oklch(0.17 0.008 300)',
        '--lk-panel': 'oklch(0.21 0.009 300)',
        '--lk-fg': 'oklch(0.97 0.005 300)',
      },
    });

    expect(result.success).toBe(true);
  });

  test('rejects theme tokens outside the allowlist', () => {
    const result = AppearanceThemeArtifactSchema.safeParse({
      manifestVersion: '1.0',
      type: 'theme',
      name: 'Unsafe',
      description: 'Unsafe theme',
      semver: '1.0.0',
      modeHint: 'dark',
      tokens: {
        '--lk-bg': 'black',
        '--unsafe-token': 'red',
      },
    });

    expect(result.success).toBe(false);
  });

  test('rejects icon themes without fallback', () => {
    const result = AppearanceIconThemeArtifactSchema.safeParse({
      manifestVersion: '1.0',
      type: 'iconTheme',
      name: 'Files',
      description: 'File icon theme',
      semver: '1.0.0',
      fileIcons: { '.ts': 'Code' },
      folderIcons: { src: 'Folder' },
    });

    expect(result.success).toBe(false);
  });

  test('accepts all marketplace listing types', () => {
    expect(MarketplaceListingTypeSchema.options).toEqual(['agency', 'agent', 'skill', 'theme', 'iconTheme']);
  });
});
