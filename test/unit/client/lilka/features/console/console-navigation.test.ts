import { describe, expect, it } from 'bun:test';
import {
  CONSOLE_CATEGORIES,
  consolePath,
  findConsoleLocation,
  findConsoleSection,
  legacyConsolePath,
  resolveConsoleSectionId,
  retiredConsoleDestination,
} from '@/client/lilka/features/console/console-navigation';

describe('Console navigation v3 (Intelligence + Providers)', () => {
  it('organizes sections into INTELLIGENCE and PROVIDERS groups with unique ids', () => {
    expect(CONSOLE_CATEGORIES.map((category) => category.id)).toEqual(['intelligence', 'providers']);
    expect(CONSOLE_CATEGORIES[0]?.sections.map((section) => section.id)).toEqual([
      'overview',
      'agents',
      'lines',
      'commands',
      'skills',
      'tools',
      'hooks',
      'mcp',
      'plugins',
      'knowledge',
    ]);
    expect(CONSOLE_CATEGORIES[1]?.sections.map((section) => section.id)).toEqual(['providers', 'models', 'acp', 'oauth']);
    const sections = CONSOLE_CATEGORIES.flatMap((category) => category.sections.map((section) => section.id));
    expect(new Set(sections).size).toBe(sections.length);
  });

  it('keeps Updates outside Console (moved to Settings) and rejects retired system routes', () => {
    expect(CONSOLE_CATEGORIES.flatMap((category) => category.sections).some((section) => section.id === 'updates')).toBe(false);
    expect(findConsoleLocation('system', 'updates')).toBeNull();
    expect(findConsoleLocation('system', 'usage')).toBeNull();
    expect(findConsoleLocation('system', 'transcription')).toBeNull();
    expect(findConsoleLocation('system', 'execution')).toBeNull();
  });

  it('resolves legacy aliases such as catalog -> overview and agencies -> lines', () => {
    expect(resolveConsoleSectionId('catalog')).toBe('overview');
    expect(resolveConsoleSectionId('agencies')).toBe('lines');
    expect(findConsoleSection('catalog')?.id).toBe('overview');
    expect(findConsoleLocation('intelligence', 'catalog')?.section.id).toBe('overview');
  });

  it('maps legacy and retired destinations to their new surfaces', () => {
    expect(legacyConsolePath('knowledge')).toBe('/console/intelligence/knowledge');
    expect(legacyConsolePath('skills')).toBe('/console/intelligence/skills');
    expect(legacyConsolePath('tools')).toBe('/console/intelligence/tools');
    expect(legacyConsolePath('hooks')).toBe('/console/intelligence/hooks');
    expect(legacyConsolePath('ai')).toBe('/console/providers/models');
    expect(legacyConsolePath('updates')).toBe('/projects?view=settings&section=execution');
    expect(legacyConsolePath('appearance')).toBe('/projects?view=marketplace&category=theme');
    expect(legacyConsolePath('usage')).toBe('/projects?view=usage');
    expect(legacyConsolePath('transcription')).toBe('/projects?view=settings&section=handoff&tab=transcription');
    expect(legacyConsolePath('execution')).toBe('/projects?view=settings&section=execution');
    expect(retiredConsoleDestination('/console/intelligence/catalog')).toBe('/console/intelligence/overview');
    expect(retiredConsoleDestination('/console/capabilities/skills')).toBe('/console/intelligence/skills');
    expect(retiredConsoleDestination('/console/integrations/providers')).toBe('/console/providers/providers');
    expect(retiredConsoleDestination('/console/system/updates')).toBe('/projects?view=settings&section=execution');
    expect(retiredConsoleDestination('/console/system/usage')).toBe('/projects?view=usage');
    expect(retiredConsoleDestination('/console/system/transcription')).toBe('/projects?view=settings&section=handoff&tab=transcription');
    expect(retiredConsoleDestination('/console/system/execution')).toBe('/projects?view=settings&section=execution');
  });

  it('rejects mismatched category and section pairs', () => {
    expect(findConsoleLocation('providers', 'hooks')).toBeNull();
    expect(consolePath('providers', 'hooks')).toBe('/console/providers/providers');
  });
});
