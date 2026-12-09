import { expect, it } from 'bun:test';
import { hookToPortableYaml, parseHookYaml, portableDocumentToDraft, type PortableHookDefinitionRecord } from '@/server/shared/dotagents';

const actionId = '55555555-5555-4555-8555-555555555555';

const definition = (): PortableHookDefinitionRecord => ({
  id: '33333333-3333-4333-8333-333333333333',
  ownerType: 'project',
  ownerId: '44444444-4444-4444-8444-444444444444',
  event: 'tool_calling_before',
  resolution: 'compose',
  enabled: true,
  order: 0,
  condition: null,
  migrationSource: null,
  actions: [
    {
      id: actionId,
      enabled: true,
      order: 0,
      parallel: false,
      condition: null,
      failurePolicy: { kind: 'continue' },
      config: {
        id: actionId,
        kind: 'command',
        enabled: true,
        order: 0,
        condition: null,
        argv: ['cat'],
        cwd: 'project',
        timeoutMs: 1_000,
        outputLimit: 4_096,
        inputTemplate: '{"tool":"{{tool.name}}","event":{{event.json}}}',
      },
    },
  ],
});

it('round-trips the command stdin template through YAML', () => {
  const document = parseHookYaml(hookToPortableYaml(definition()));

  expect(document.steps[0].action).toMatchObject({
    kind: 'command',
    argv: ['cat'],
    input: '{"tool":"{{tool.name}}","event":{{event.json}}}',
  });
  const draft = portableDocumentToDraft(document);
  expect(draft.actions[0].config).toMatchObject({
    kind: 'command',
    inputTemplate: '{"tool":"{{tool.name}}","event":{{event.json}}}',
  });
});

it('keeps the definition revision in the portable document', () => {
  const document = parseHookYaml(hookToPortableYaml({ ...definition(), revision: 3 } as PortableHookDefinitionRecord));

  expect((document as { revision?: number }).revision).toBe(3);
  expect(portableDocumentToDraft(document).actions[0].config).toMatchObject({ kind: 'command' });
});

it('omits the stdin template when the command does not declare one', () => {
  const document = parseHookYaml(`schema: 1
name: plain
event: tool_calling_before
steps:
  - action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`);

  expect(document.steps[0].action).toMatchObject({ kind: 'command', input: '' });
});
