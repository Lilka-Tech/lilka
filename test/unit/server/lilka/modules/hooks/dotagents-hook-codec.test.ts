import { expect, test } from 'bun:test';
import {
  hookToPortableDocument,
  hookToPortableYaml,
  type PortableHookDefinitionRecord,
  parseHookYaml,
  portableDocumentToDraft,
  portableHookName,
} from '@/server/shared/dotagents';

const agentId = '11111111-1111-4111-8111-111111111111';
const secondAgentId = '22222222-2222-4222-8222-222222222222';

function definition(): PortableHookDefinitionRecord {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    ownerType: 'project',
    ownerId: '44444444-4444-4444-8444-444444444444',
    event: 'tool_calling_before',
    resolution: 'compose',
    enabled: true,
    order: 4,
    condition: { op: 'eq', path: 'tool.name', value: 'edit_file' },
    migrationSource: null,
    actions: [
      {
        id: '55555555-5555-4555-8555-555555555555',
        enabled: true,
        order: 0,
        parallel: false,
        condition: null,
        config: {
          id: '55555555-5555-4555-8555-555555555555',
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          agent: { type: 'agent', id: agentId },
          engineSource: 'agent',
          inputTemplate: 'Review {{tool.name}}',
          memoryScope: 'project',
          timeoutMs: 30_000,
        },
        failurePolicy: { kind: 'stop' },
      },
      {
        id: '66666666-6666-4666-8666-666666666666',
        enabled: true,
        order: 1,
        parallel: true,
        condition: null,
        config: {
          id: '66666666-6666-4666-8666-666666666666',
          kind: 'agent',
          enabled: true,
          order: 1,
          condition: null,
          agent: { type: 'agent', id: secondAgentId },
          inputTemplate: 'Check policy',
          timeoutMs: 60_000,
        },
        failurePolicy: { kind: 'retry', maxAttempts: 2, delayMs: 5 },
      },
      {
        id: '77777777-7777-4777-8777-777777777777',
        enabled: false,
        order: 2,
        parallel: false,
        condition: null,
        config: {
          id: '77777777-7777-4777-8777-777777777777',
          kind: 'command',
          enabled: false,
          order: 2,
          condition: null,
          argv: ['bun', 'run', 'audit'],
          cwd: 'project',
          timeoutMs: 10_000,
          outputLimit: 4_096,
        },
        failurePolicy: { kind: 'continue' },
      },
    ],
  };
}

test('hooks export to portable .agents yaml with ordered sequential and parallel steps', () => {
  const doc = hookToPortableDocument(definition(), { name: 'guard-edits', describeReference: (_kind, id) => (id === agentId ? 'reviewer' : 'policy-checker') });
  expect(doc.name).toBe('guard-edits');
  expect(doc.event).toBe('tool_calling_before');
  expect(doc.steps.map((step) => step.name)).toEqual(['agent-1', 'agent-2', 'command-3']);
  expect(doc.steps.map((step) => step.parallel)).toEqual([false, true, false]);
  expect(doc.steps[0].action).toMatchObject({ kind: 'agent', agent: 'agent:reviewer', input: 'Review {{tool.name}}' });
  expect(doc.steps[1].on_failure).toEqual({ kind: 'retry', max_attempts: 2, delay_ms: 5 });
  expect(doc.steps[2].enabled).toBe(false);

  const yaml = hookToPortableYaml(definition(), { name: 'guard-edits' });
  expect(yaml).toContain('steps:');
  expect(yaml).toContain('parallel: true');
});

test('portable yaml parses back into the hook draft with stable order and failure policies', () => {
  const yaml = hookToPortableYaml(definition(), { name: 'guard-edits' });
  const parsed = parseHookYaml(yaml);
  const draft = portableDocumentToDraft(parsed, {
    resolveReference: (_kind, value) => (value === 'reviewer' ? agentId : value === 'policy-checker' ? secondAgentId : value),
  });
  expect(draft.name).toBe('guard-edits');
  expect(draft.order).toBe(4);
  expect(draft.actions.map((action) => action.order)).toEqual([0, 1, 2]);
  expect(draft.actions.map((action) => action.parallel)).toEqual([false, true, false]);
  expect(draft.actions[0].config).toMatchObject({ kind: 'agent', agent: { type: 'agent', id: agentId } });
  expect(draft.actions[1].failurePolicy).toEqual({ kind: 'retry', maxAttempts: 2, delayMs: 5 });
  expect(draft.actions[2].failurePolicy).toEqual({ kind: 'continue' });
});

test('portable name follows the dotagents source file and falls back to event plus hook id', () => {
  expect(portableHookName({ ...definition(), migrationSource: { kind: 'dotagents-hook', id: 'guard.yaml' } })).toBe('guard');
  expect(portableHookName(definition())).toBe('tool_calling_before-33333333');
});

test('unknown named references fail with an actionable diagnostic', () => {
  const yaml = hookToPortableYaml(definition(), { name: 'guard-edits' });
  const parsed = parseHookYaml(yaml);
  expect(() =>
    portableDocumentToDraft(parsed, {
      resolveReference: (kind, value) => {
        throw new Error(`HOOK_DOTAGENTS_REFERENCE_NOT_FOUND:${kind}:${value}`);
      },
    }),
  ).toThrow('HOOK_DOTAGENTS_REFERENCE_NOT_FOUND:agent:11111111-1111-4111-8111-111111111111');
});
