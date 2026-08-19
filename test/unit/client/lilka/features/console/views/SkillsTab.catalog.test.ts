import { describe, expect, it } from 'bun:test';
import { groupTools, type ToolItem } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';

function capability(overrides: Partial<ToolItem>): ToolItem {
  return {
    id: 'runtime:send_task',
    key: 'agency-runtime:send_task',
    name: 'send_task',
    description: 'Routes work',
    selectable: false,
    selected: false,
    automatic: true,
    effective: false,
    availability: 'conditional',
    reason: 'Requires an agency task',
    origin: 'agency-runtime',
    owner: { type: 'agency-runtime' },
    scopes: ['agency-task'],
    groupId: 'agency-runtime',
    group: { id: 'agency-runtime', name: 'Agency runtime', slug: 'agency-runtime', icon: null },
    ...overrides,
  };
}

describe('SkillsTab capability catalog projection', () => {
  it('keeps automatic non-selectable capabilities visible in their own section', () => {
    const sections = groupTools([capability({})], '');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.items[0]).toMatchObject({ name: 'send_task', selectable: false, automatic: true });
  });

  it('searches owner, scope, reason and origin instead of only persisted metadata', () => {
    const tools = [capability({ owner: { type: 'agency', name: 'Delivery agency' } })];
    expect(groupTools(tools, 'delivery')).toHaveLength(1);
    expect(groupTools(tools, 'agency-task')).toHaveLength(1);
    expect(groupTools(tools, 'requires')).toHaveLength(1);
    expect(groupTools(tools, 'mcp')).toHaveLength(0);
  });
});
