import { expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { type ToolItem, ToolSection } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';

const blocked: ToolItem = {
  id: 'spawn',
  key: 'subagent:spawn',
  name: 'spawn_subagent',
  description: 'Delegate work',
  selectable: false,
  selected: false,
  automatic: false,
  effective: false,
  availability: 'unavailable',
  reason: 'Select a native model executor. Existing grants are preserved.',
  reasonCode: 'ACP_NATIVE_DELEGATION_UNSUPPORTED',
  origin: 'subagent-runtime',
  owner: { type: 'subagent' },
  scopes: ['agent'],
};
function render(selected: boolean) {
  return renderToStaticMarkup(
    <ToolSection
      section={{ id: 'subagents', title: 'Subagents', items: [{ ...blocked, selected }] }}
      selected={new Set(selected ? ['spawn'] : [])}
      disabled={false}
      collapsed={false}
      onGroupToggle={() => {}}
      onGroupPermissionToggle={() => {}}
      onToggle={() => {}}
    />,
  );
}
it('shows an unavailable capability with a native alternative without offering a new grant', () => {
  const html = render(false);
  expect(html).toContain('Select a native model executor. Existing grants are preserved.');
  expect(html).not.toContain('aria-label="Toggle tool spawn_subagent"');
  expect(html).toContain('disabled=""');
});
it('keeps an existing grant visible and allows only an explicit removal', () => {
  const html = render(true);
  expect(html).toContain('aria-label="Toggle tool spawn_subagent"');
  expect(html).toContain('aria-checked="true"');
  expect(html).toContain('Existing grants are preserved.');
});
