import { describe, expect, it } from 'bun:test';
import { CONSOLE_CATEGORIES, legacyConsolePath, retiredConsoleDestination } from '@/client/lilka/features/console/console-navigation';
import { effectiveSkillGroup } from '@/client/lilka/features/console/views/SkillsView/skill-groups';

describe('global skill grouping', () => {
  it('moves a download into a custom group and back without losing origin', () => {
    const downloaded = { installationOrigin: 'downloaded' as const, groupId: null, group: null };
    expect(effectiveSkillGroup(downloaded).id).toBe('downloaded');
    expect(effectiveSkillGroup({ ...downloaded, groupId: '123', group: { id: '123', name: 'My group', description: null, icon: null } })).toEqual({
      id: 'custom:123',
      name: 'My group',
    });
    expect(effectiveSkillGroup(downloaded).id).toBe('downloaded');
  });
  it('keeps system identity distinct from translated/custom group names', () => {
    expect(effectiveSkillGroup({ installationOrigin: 'system', groupId: null }).id).toBe('system');
    expect(effectiveSkillGroup({ installationOrigin: 'local', groupId: 'system' }).id).toBe('custom:system');
  });
});

describe('retired console entries', () => {
  it('redirects direct and legacy memory routes to personal configuration', () => {
    expect(retiredConsoleDestination('/console/intelligence/memory')).toBe('/projects?view=settings&section=memory');
    expect(legacyConsolePath('memories')).toBe('/projects?view=settings&section=memory');
    expect(retiredConsoleDestination('/console/intelligence/behaviors')).toBe('/projects');
    expect(CONSOLE_CATEGORIES.flatMap((category) => category.sections).some((section) => ['memory', 'behaviors'].includes(section.id))).toBe(false);
  });
});
