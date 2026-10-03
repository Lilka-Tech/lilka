import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { type ToolItem, ToolSection } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';

const tool: ToolItem = {
  id: 'video-tool',
  key: 'registry:video-tool',
  name: 'generate_video_with_a_long_name',
  description: 'Generate video',
  selectable: true,
  selected: true,
  automatic: false,
  effective: true,
  availability: 'available',
  reason: 'Permission selected',
  origin: 'registry',
  owner: { type: 'video' },
  scopes: ['agent'],
  actionSurface: { provider: 'tools', mode: 'contextual', generatedFields: ['prompt'], systemOne: 'context_dependent' },
};

function renderTool(actionSurfaceEnabled: boolean) {
  return renderToStaticMarkup(
    <ToolSection
      actionSurfaceEnabled={actionSurfaceEnabled}
      delegatedGeneration={false}
      section={{ id: 'video', title: 'Video', items: [tool] }}
      selected={new Set([tool.id])}
      disabled={false}
      collapsed={false}
      onGroupToggle={() => {}}
      onGroupPermissionToggle={() => {}}
      onToggle={() => {}}
    />,
  );
}

describe('tool permission card delivery', () => {
  it('keeps the complete tool name on its own wrapping row for System 1', () => {
    const html = renderTool(true);
    expect(html).toContain('generate_video_with_a_long_name</div>');
    expect(html).toContain('overflow-wrap:anywhere');
    expect(html).toContain('System 1: context_dependent');
    expect(html).not.toContain('choice / generate by context');
    expect(html).toContain('flex-direction:column');
  });

  it('shows permitted tool names without Action Surface claims for ACP and System 2', () => {
    const html = renderTool(false);
    expect(html).toContain('generate_video_with_a_long_name</div>');
    expect(html).not.toContain('System 1:');
    expect(html).not.toContain('discovery required');
    expect(html).not.toContain('Contextual action');
  });
});
