import { describe, expect, it } from 'bun:test';
import { buildToolTooltip, groupTools, type ToolItem } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';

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
  it('searches stable ref, runtime name and pack even when display names repeat', () => {
    const tools = [
      capability({ id: 'a', name: 'Deploy', ref: 'deploy-local-ref', runtimeName: 'deploy_local', packRef: 'deployment-pack' } as Partial<ToolItem>),
      capability({ id: 'b', name: 'Deploy', ref: 'deploy-remote-ref', runtimeName: 'deploy_remote' } as Partial<ToolItem>),
    ];
    for (const query of ['deploy-local-ref', 'deploy_local', 'deployment-pack']) {
      expect(
        groupTools(tools, query)
          .flatMap((group) => group.items)
          .map((tool) => tool.id),
      ).toEqual(['a']);
    }
  });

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

  it('keeps same-name project tools distinct by stable id and searchable revision state', () => {
    const tools = [
      capability({ id: 'tool-a', key: 'project-tool:tool-a', name: 'Deploy', origin: 'project-tool', reason: 'v1.0.0 ready' }),
      capability({ id: 'tool-b', key: 'project-tool:tool-b', name: 'Deploy', origin: 'project-tool', reason: 'v2.0.0 review-required' }),
    ];

    const sections = groupTools(tools, 'review-required');
    expect(sections.flatMap((section) => section.items).map((tool) => tool.id)).toEqual(['tool-b']);
  });
});

it('reports effective System 1 delegated generation instead of contradicting the capability chip', () => {
  const tool = capability({ actionSurface: { provider: 'tools', mode: 'choice+generate', generatedFields: ['content'], systemOne: 'unavailable' } });
  expect(buildToolTooltip(tool, false, true)).toContain('System 1: unavailable');
  expect(buildToolTooltip(tool, true, true)).toContain('System 1: delegated_after_choice');
  expect(buildToolTooltip(tool, true, true)).not.toContain('System 1: unavailable');
});

it('omits Action Surface delivery claims for System 2 and ACP catalog tooltips', () => {
  const tool = capability({ actionSurface: { provider: 'tools', mode: 'choice+generate', generatedFields: ['content'], systemOne: 'unavailable' } });
  expect(buildToolTooltip(tool)).not.toContain('System 1:');
  expect(buildToolTooltip(tool)).not.toContain('discovery required');
  expect(buildToolTooltip(tool)).toContain('Routes work');
});
