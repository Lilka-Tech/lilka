import { expect, test } from 'bun:test';
import { HookDefinitionDraftSchema } from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';

const owner = { type: 'project' as const, id: '11111111-1111-4111-8111-111111111111' };
const actionId = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, '0')}`;

function commandAction(order: number, parallel: boolean) {
  const id = actionId(String(order + 1));
  return {
    parallel,
    failurePolicy: { kind: 'continue' as const },
    config: {
      id,
      kind: 'command' as const,
      enabled: true,
      order,
      condition: null,
      argv: ['bun', 'run', 'check'],
      cwd: 'project' as const,
      timeoutMs: 30_000,
      outputLimit: 10_000,
    },
  };
}

test('accepts ordered multi-step hooks with parallel steps', () => {
  const parsed = HookDefinitionDraftSchema.parse({
    owner,
    event: 'user_message_before',
    resolution: 'compose',
    enabled: true,
    order: 0,
    condition: null,
    actions: [commandAction(0, false), commandAction(1, true), commandAction(2, false)],
  });
  expect(parsed.actions.map((action) => action.parallel)).toEqual([false, true, false]);
});

test('rejects an empty step list', () => {
  expect(() =>
    HookDefinitionDraftSchema.parse({
      owner,
      event: 'user_message_before',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: null,
      actions: [],
    }),
  ).toThrow();
});
