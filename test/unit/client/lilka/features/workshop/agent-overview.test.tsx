import { expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentOverviewSection } from '@/client/lilka/features/workshop/editors/agents/AgentOverviewSection';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    stationRouter: { queryStationsByLine: { useQuery: () => ({ data: undefined }) } },
    agentRouter: { queryAgentsByProject: { useQuery: () => ({ data: undefined }) } },
  },
}));

test('summarizes persisted permission selections and labels the count as selected', () => {
  const permissions = Array.from({ length: 27 }, (_, i) => ({ kind: 'tool', toolId: `tool-${i}` }));
  const agent = {
    name: 'QA',
    type: 'internal',
    model: { name: 'Qwen' },
    toolCallPermissions: [
      ...permissions,
      permissions[0],
      { kind: 'tool', toolId: null },
      { kind: 'skill', skillId: 'skill-1' },
      { kind: 'mcp', mcpId: 'mcp-1' },
    ],
  } as any;
  const html = renderToStaticMarkup(<AgentOverviewSection agent={agent} onNavigate={() => {}} />);
  expect(html).toContain('27 selected tools');
  expect(html).toContain('1 selected skills');
  expect(html).toContain('1 selected MCPs');
  expect(html).toContain('Qwen');
  expect(html).toContain('Hooks');
  expect(html).not.toContain('View executions');
  expect(html).not.toContain('[object Object]');
  const acp = renderToStaticMarkup(<AgentOverviewSection agent={{ ...agent, type: 'acp' }} onNavigate={() => {}} />);
  expect(acp).not.toContain('Qwen');
});

test('renders Details, Workflow, Participants, and Shortcuts cards for Lines using fallback steps', async () => {
  const { AgencyOverviewSection } = await import('@/client/lilka/features/workshop/editors/agencies/AgencyOverviewSection');
  const agency = {
    id: 'line-1',
    name: 'Feature Delivery Line',
    description: 'Plans, builds, and verifies features.',
    projectId: 'project-1',
    entryStepId: 'step-1',
    continuousLoop: false,
    steps: [
      { id: 'step-1', name: 'Plan', agentId: 'agent-1', parentId: null },
      { id: 'step-2', name: 'Implement', agentId: 'agent-2', parentId: null },
      { id: 'step-3', name: 'Subtask', agentId: 'agent-3', parentId: 'step-2' },
    ],
  } as any;

  const html = renderToStaticMarkup(<AgencyOverviewSection agency={agency} onNavigate={() => {}} />);
  expect(html).toContain('Details');
  expect(html).toContain('Workflow');
  expect(html).toContain('Participants');
  expect(html).toContain('Shortcuts');
  expect(html).toContain('2 stations');
  expect(html).toContain('Finite flow');
  expect(html).toContain('Plan → Implement');
  expect(html).toContain('Plans, builds, and verifies features.');
  expect(html).toContain('3 agents');
  expect(html).toContain('Edit workflow');
  expect(html).toContain('View participants');
  expect(html).not.toContain('View executions');
  expect(html).not.toContain('View versions');
});
