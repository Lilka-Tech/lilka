import { describe, expect, it } from 'bun:test';
import { CONSOLE_CATEGORIES, consolePath, findConsoleLocation, legacyConsolePath } from '@/client/lilka/features/console/console-navigation';

describe('Console navigation v2', () => {
  it('keeps exactly four primary categories and unique sections', () => {
    expect(CONSOLE_CATEGORIES.map((category) => category.id)).toEqual(['intelligence', 'capabilities', 'integrations', 'system']);
    const sections = CONSOLE_CATEGORIES.flatMap((category) => category.sections.map((section) => section.id));
    expect(new Set(sections).size).toBe(sections.length);
  });

  it('marks every system setting with an explicit owner', () => {
    const system = CONSOLE_CATEGORIES.find((category) => category.id === 'system');
    expect(system?.sections.map((section) => [section.id, section.owner])).toEqual([
      ['usage', 'runtime'],
      ['computer-use', 'device'],
      ['transcription', 'device'],
      ['execution', 'device'],
      ['secrets', 'runtime'],
      ['updates', 'device'],
    ]);
  });

  it('maps legacy destinations without losing their intent', () => {
    expect(legacyConsolePath('knowledge')).toBe('/console/intelligence/knowledge');
    expect(legacyConsolePath('skills')).toBe('/console/intelligence/catalog');
    expect(legacyConsolePath('ai')).toBe('/console/integrations/models');
    expect(legacyConsolePath('appearance')).toBe('/projects?view=settings&section=appearance');
  });

  it('rejects mismatched category and section pairs', () => {
    expect(findConsoleLocation('system', 'models')).toBeNull();
    expect(consolePath('system', 'models')).toBe('/console/system/usage');
  });
});
