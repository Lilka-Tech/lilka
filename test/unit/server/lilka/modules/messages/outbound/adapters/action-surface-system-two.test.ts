import { describe, expect, it } from 'bun:test';
import { createActionSurfaceRuntime } from '@/server/lilka/messages/domain/action-surface/action-provider-registry';
import { runSurfaceSystemTwo, type SurfaceSystemTwoPort } from '@/server/lilka/messages/outbound/adapters/action-surface-system-two';
import type { DomainToolSet, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

async function run(tools: DomainToolSet, makePort: (events: string[]) => SurfaceSystemTwoPort) {
  const events: string[] = [];
  const runtime = createActionSurfaceRuntime({
    system: 'system2',
    resolveTools: async () => tools,
    userMessages: ['save note'],
    config: { enabledProviders: ['tools'], maxSteps: 5 },
  });
  const parts: MessageStreamChunk[] = [];
  const generator = runSurfaceSystemTwo(runtime, makePort(events), 5);
  let next = await generator.next();
  while (!next.done) {
    parts.push(next.value);
    next = await generator.next();
  }
  return { parts, result: next.value, events };
}
function port(events: string[], failGenerate = false): SurfaceSystemTwoPort {
  let count = 0;
  return {
    choose: async (_surface, options) => {
      events.push('choice');
      if (count++ === 0) return 'tools:search';
      if (count === 2) return options.find((option) => option.id.includes(':execute:'))!.id;
      return 'finish';
    },
    generate: async () => {
      events.push('generate');
      if (failGenerate) throw new Error('GENERATION_FAILED');
      return { content: 'hello' };
    },
    respond: async function* () {
      yield { type: 'text-delta', text: 'Complete' };
    },
  };
}
const schema = { type: 'object', properties: { content: { type: 'string', minLength: 1 } }, required: ['content'], additionalProperties: false };
describe('System 2 Action Surface', () => {
  it('discovers, chooses, then generates declared content and executes', async () => {
    const received: unknown[] = [];
    const outcome = await run(
      {
        save_note: {
          description: 'save note',
          inputSchema: schema,
          execute: async (args) => {
            received.push(args);
            return { saved: true };
          },
        },
      },
      (events) => port(events),
    );
    expect(outcome.events).toEqual(['choice', 'choice', 'generate', 'choice']);
    expect(received).toEqual([{ content: 'hello' }]);
    expect(outcome.result.text).toBe('Complete');
    expect(outcome.parts.filter((part) => part.type === 'action-surface').length).toBeGreaterThan(4);
    expect(outcome.result.providerMetadata?.actionSurface).toBeDefined();
  });
  it('does not execute when generation fails', async () => {
    let calls = 0;
    const outcome = await run(
      {
        save_note: {
          inputSchema: schema,
          execute: async () => {
            calls++;
          },
        },
      },
      (events) => port(events, true),
    );
    expect(calls).toBe(0);
    expect(outcome.parts.some((part) => part.type === 'tool-error' && part.error === 'GENERATION_FAILED')).toBe(true);
  });
  it('rejects generated arguments that were not declared', async () => {
    let calls = 0;
    const outcome = await run(
      {
        save_note: {
          inputSchema: schema,
          execute: async () => {
            calls++;
          },
        },
      },
      (events) => ({ ...port(events), generate: async () => ({ content: 'hello', path: '/other' }) }),
    );
    expect(calls).toBe(0);
    expect(outcome.parts.some((part) => part.type === 'tool-error')).toBe(true);
  });
  it('rejects choices outside the current surface', async () => {
    await expect(run({}, (events) => ({ ...port(events), choose: async () => 'invented' }))).rejects.toThrow('ACTION_CHOICE_INVALID');
  });
  it('preserves an execution failure as an error, not successful output', async () => {
    const outcome = await run(
      {
        save_note: {
          inputSchema: schema,
          execute: async () => {
            throw new Error('DISK_FULL');
          },
        },
      },
      (events) => port(events),
    );
    expect(outcome.parts.some((part) => part.type === 'tool-error')).toBe(true);
    expect(outcome.parts.filter((part) => part.type === 'tool-result')).toHaveLength(1); // discovery
  });
  it('finishes with empty providers and never requests generated content', async () => {
    const outcome = await run({}, (events) => ({ ...port(events), choose: async () => 'finish' }));
    expect(outcome.events).toEqual([]);
    expect(outcome.result.finishReason).toBe('stop');
  });
});
