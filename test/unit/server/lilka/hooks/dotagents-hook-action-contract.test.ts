import { describe, expect, it } from 'bun:test';
import { hookToPortableYaml, type PortableHookDefinitionRecord, parseHookYaml, portableDocumentToDraft } from '@/server/shared/dotagents';
import { HookActionConfigSchema } from '@/server/shared/hooks';

const id = (seed: string) => `${seed.repeat(8)}-${seed.repeat(4)}-4${seed.repeat(3)}-8${seed.repeat(3)}-${seed.repeat(12)}`;

const definitionWith = (actions: PortableHookDefinitionRecord['actions']): PortableHookDefinitionRecord => ({
  id: id('1'),
  ownerType: 'project',
  ownerId: id('2'),
  event: 'tool_calling_before',
  resolution: 'compose',
  enabled: true,
  order: 0,
  condition: null,
  migrationSource: null,
  actions,
});

const action = (kind: string, index: number, config: Record<string, unknown>): PortableHookDefinitionRecord['actions'][number] => ({
  id: id(String(index + 3)),
  enabled: true,
  order: index,
  parallel: false,
  condition: null,
  failurePolicy: { kind: 'continue' },
  config: { id: id(String(index + 3)), kind, enabled: true, order: index, condition: null, ...config } as never,
});

describe('DotAgents hook action contract', () => {
  it('keeps the runtime action kinds and the portable codec in sync', () => {
    const runtimeKinds = HookActionConfigSchema.options.map((option) => option.shape.kind.value).sort();
    expect(runtimeKinds).toEqual(['agency', 'agent', 'command', 'mcp', 'retrieval', 'script', 'tool', 'transform']);
  });

  it('round-trips every action kind through YAML and back into a draft', () => {
    const entries = [
      action('agent', 0, {
        agent: { type: 'agent', id: id('3') },
        model: { type: 'model', id: id('9') },
        engineSource: 'conversation',
        inputTemplate: 'Review {{tool.name}}',
        memoryScope: 'project',
        timeoutMs: 30_000,
      }),
      action('agency', 1, { agency: { type: 'agency', id: id('4') }, inputTemplate: 'Run', awaitResult: true, timeoutMs: 60_000 }),
      action('command', 2, { argv: ['bun', 'run', 'audit'], cwd: 'project', timeoutMs: 10_000, outputLimit: 4_096 }),
      action('script', 3, { script: { type: 'script', id: id('5') }, args: ['--check'], timeoutMs: 10_000, outputLimit: 4_096 }),
      action('tool', 4, { tool: { type: 'tool', id: id('6') }, inputTemplate: '{"path":"{{tool.name}}"}' }),
      action('mcp', 5, { server: { type: 'mcp', id: id('7') }, toolName: 'search', inputTemplate: '{"q":"{{prompt}}"}' }),
      action('retrieval', 6, { source: { type: 'retrieval', id: 'knowledge' }, queryTemplate: '{{prompt}}', limit: 8 }),
      action('transform', 7, { transform: { type: 'transform', id: 'dotagents:trim' }, config: { threshold: 3 } }),
    ];
    const yaml = hookToPortableYaml(definitionWith(entries));
    const document = parseHookYaml(yaml);
    const draft = portableDocumentToDraft(document);

    expect(document.steps.map((step) => step.action.kind)).toEqual(['agent', 'agency', 'command', 'script', 'tool', 'mcp', 'retrieval', 'transform']);
    expect(draft.actions.map((entry) => entry.config.kind)).toEqual(document.steps.map((step) => step.action.kind));
    expect(draft.actions[0].config).toMatchObject({
      engineSource: 'conversation',
      model: { type: 'model', id: id('9') },
      memoryScope: 'project',
      timeoutMs: 30_000,
    });
    expect(draft.actions[2].config).toMatchObject({ argv: ['bun', 'run', 'audit'], cwd: 'project', outputLimit: 4_096 });
    expect(draft.actions[3].config).toMatchObject({ args: ['--check'], timeoutMs: 10_000 });
    expect(draft.actions[4].config).toMatchObject({ inputTemplate: '{"path":"{{tool.name}}"}' });
    expect(draft.actions[5].config).toMatchObject({ toolName: 'search' });
    expect(draft.actions[6].config).toMatchObject({ queryTemplate: '{{prompt}}', limit: 8 });
    expect(draft.actions[7].config).toMatchObject({ config: { threshold: 3 } });
  });
});
