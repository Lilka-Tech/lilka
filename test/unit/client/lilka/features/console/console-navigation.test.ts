import { describe, expect, it } from 'bun:test';
import {
  CONSOLE_CATEGORIES,
  consolePath,
  findConsoleLocation,
  legacyConsolePath,
  retiredConsoleDestination,
} from '@/client/lilka/features/console/console-navigation';

describe('Console navigation v2', () => {
  it('keeps exactly four primary categories and unique sections', () => {
    expect(CONSOLE_CATEGORIES.map((category) => category.id)).toEqual(['intelligence', 'capabilities', 'integrations', 'system']);
    const sections = CONSOLE_CATEGORIES.flatMap((category) => category.sections.map((section) => section.id));
    expect(new Set(sections).size).toBe(sections.length);
  });

  it('keeps only device updates in Console › System (usage, transcription and execution live outside Console)', () => {
    const system = CONSOLE_CATEGORIES.find((category) => category.id === 'system');
    expect(system?.sections.map((section) => [section.id, section.owner])).toEqual([['updates', 'device']]);
    expect(findConsoleLocation('system', 'usage')).toBeNull();
    expect(findConsoleLocation('system', 'transcription')).toBeNull();
    expect(findConsoleLocation('system', 'execution')).toBeNull();
  });

  it('maps legacy and retired destinations to their new surfaces', () => {
    expect(legacyConsolePath('knowledge')).toBe('/console/intelligence/knowledge');
    expect(legacyConsolePath('skills')).toBe('/console/intelligence/catalog');
    expect(legacyConsolePath('ai')).toBe('/console/integrations/models');
    expect(legacyConsolePath('appearance')).toBe('/projects?view=settings&section=appearance');
    expect(legacyConsolePath('usage')).toBe('/projects?view=usage');
    expect(legacyConsolePath('transcription')).toBe('/projects?view=settings&section=transcription');
    expect(legacyConsolePath('execution')).toBe('/projects?view=settings&section=execution');
    expect(retiredConsoleDestination('/console/system/usage')).toBe('/projects?view=usage');
    expect(retiredConsoleDestination('/console/system/transcription')).toBe('/projects?view=settings&section=transcription');
    expect(retiredConsoleDestination('/console/system/execution')).toBe('/projects?view=settings&section=execution');
  });

  it('rejects mismatched category and section pairs', () => {
    expect(findConsoleLocation('system', 'models')).toBeNull();
    expect(consolePath('system', 'models')).toBe('/console/system/updates');
  });
});
