import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentOverviewSection } from '@/client/lilka/features/workshop/editors/agents/AgentOverviewSection';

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
  expect(html).toContain('27 tools selecionadas');
  expect(html).toContain('1 skills selecionadas');
  expect(html).toContain('1 MCPs selecionados');
  expect(html).toContain('Qwen');
  expect(html).not.toContain('[object Object]');
  const acp = renderToStaticMarkup(<AgentOverviewSection agent={{ ...agent, type: 'acp' }} onNavigate={() => {}} />);
  expect(acp).not.toContain('Qwen');
});
