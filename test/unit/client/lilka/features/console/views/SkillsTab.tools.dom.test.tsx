import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { groupTools, type ToolItem, ToolSection } from '@/client/lilka/features/console/views/AgentsView/tabs/SkillsTab';
import { t as uiText } from '@/client/lilka/i18n';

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
    expect(html).toContain('Permission selected');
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

  it('renders pipeline task chips, readiness badges, group readiness summary, and supports task search', () => {
    const readyTool: ToolItem = {
      ...tool,
      id: 't-desc',
      key: 'registry:describe_image',
      name: 'describe_image',
      modelRequirement: {
        slot: 'imageInput',
        pipelineTasks: ['image-to-text', 'image-text-to-text'],
        status: 'fallback_active_model',
        resolvedModelLabel: 'openai / gpt-4o',
      },
    };
    const missingTool: ToolItem = {
      ...tool,
      id: 't-audio',
      key: 'registry:generate_audio',
      name: 'generate_audio',
      modelRequirement: {
        slot: 'audioGeneration',
        pipelineTasks: ['text-to-audio'],
        status: 'unconfigured',
      },
    };
    const html = renderToStaticMarkup(
      <ToolSection
        section={{ id: 'media', title: 'Media', items: [readyTool, missingTool] }}
        selected={new Set()}
        disabled={false}
        collapsed={false}
        onGroupToggle={() => {}}
        onGroupPermissionToggle={() => {}}
        onToggle={() => {}}
      />,
    );
    expect(html).toContain('image-to-text');
    expect(html).toContain('text-to-audio');
    expect(html).toContain(uiText('skills.tools.modelFallback'));
    expect(html).toContain(uiText('skills.tools.modelUnconfigured'));
    expect(html).toContain(uiText('skills.tools.groupReadySummary', { value0: 1, value1: 2 }));

    const matched = groupTools([readyTool, missingTool], 'text-to-audio');
    expect(matched.flatMap((s) => s.items.map((i) => i.name))).toEqual(['generate_audio']);
  });
});
