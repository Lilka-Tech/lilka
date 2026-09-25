import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';

const engine = new SystemOneEngineAdapter();

describe('System 1 preset flow (repro)', () => {
  it('selects a tool, invokes it, and returns a non-empty terminal', async () => {
    const chunks: unknown[] = [];
    const calls: Array<{ id: string; options: string[] }> = [];
    let effects = 0;

    const stream = engine.run({
      model: 'jev',
      engineId: 'jev-engine',
      graph: createSystemOneGraphPreset(),
      userMessages: ['List the files'],
      defaultResponses: [],
      resolveTools: async () => ({
        echo: {
          description: 'Echo something',
          inputSchema: jsonSchema({ type: 'object', properties: {} }),
          execute: () => {
            effects += 1;
            return 'echoed result';
          },
        },
      }),
      choice: async (request) => {
        const id = Object.keys(request.questions)[0]!;
        const options = Object.keys((request.questions[id] as { criteria: Record<string, string> }).criteria);
        calls.push({ id, options });
        // next_action: prefer a tool the first time; after a tool result, return the prior result.
        if (id === 'next_action') {
          if (options.includes('result:') || options.some((o) => o.startsWith('result:'))) {
            const priorId = options.find((o) => o.startsWith('result:'))!;
            return { answers: { [id]: { type: 'choice', choice: priorId } } };
          }
          const toolId = options.find((o) => o.startsWith('tool:'))!;
          return { answers: { [id]: { type: 'choice', choice: toolId } } };
        }
        // arguments node has no required fields; if asked, just pick value:0.
        return { answers: { [id]: { type: 'choice', choice: 'value:0' } } };
      },
    });

    let step = await stream.next();
    while (!step.done) {
      chunks.push(step.value);
      step = await stream.next();
    }
    const result = step.value;
    expect(effects).toBe(1);
    expect(result.text).toBe('echoed result');
    expect(chunks.length).toBeGreaterThan(0);
  });

  const runProbabilitiesOnly = async () => {
    const chunks: unknown[] = [];
    let effects = 0;
    const stream = engine.run({
      model: 'jev',
      engineId: 'jev-engine',
      graph: createSystemOneGraphPreset(),
      userMessages: ['Do the thing'],
      defaultResponses: [],
      resolveTools: async () => ({
        echo: {
          description: 'Echo something',
          inputSchema: jsonSchema({ type: 'object', properties: {} }),
          execute: () => {
            effects += 1;
            return 'echoed result';
          },
        },
      }),
      choice: async (request) => {
        const id = Object.keys(request.questions)[0]!;
        const options = Object.keys((request.questions[id] as { criteria: Record<string, string> }).criteria);
        if (id === 'next_action') {
          const priorId = options.find((o) => o.startsWith('result:'));
          if (priorId) {
            // probabilities-only answer favoring the prior result — no explicit choice
            const probs = Object.fromEntries(options.map((o) => [o, o === priorId ? 0.9 : 0.01]));
            return { answers: { [id]: { type: 'choice', probabilities: probs } } };
          }
          const toolId = options.find((o) => o.startsWith('tool:'))!;
          const probs = Object.fromEntries(options.map((o) => [o, o === toolId ? 0.9 : 0.01]));
          return { answers: { [id]: { type: 'choice', probabilities: probs } } };
        }
        return { answers: { [id]: { type: 'choice', choice: 'value:0' } } };
      },
    });
    let step = await stream.next();
    while (!step.done) {
      chunks.push(step.value);
      step = await stream.next();
    }
    return { result: step.value, chunks, effects };
  };

  it('honors a probabilities-only (argmax) tool selection end-to-end', async () => {
    const { result, effects } = await runProbabilitiesOnly();
    expect(effects).toBe(1);
    expect(result.text).toBe('echoed result');
  });

  it('returns the last tool result and a finish chunk when the model never routes the result back (no empty hang)', async () => {
    const chunks: Array<{ type: string }> = [];
    let effects = 0;
    const stream = engine.run({
      model: 'jev',
      engineId: 'jev-engine',
      graph: createSystemOneGraphPreset(),
      userMessages: ['Do the thing'],
      defaultResponses: [],
      resolveTools: async () => ({
        echo: {
          description: 'Echo something',
          inputSchema: jsonSchema({ type: 'object', properties: {} }),
          execute: () => {
            effects += 1;
            return 'echoed result';
          },
        },
      }),
      // The provider favors acting (a tool) while one is offered. After the tool
      // runs, it is no longer offered (a satisfied tool is suppressed once its
      // result can be presented), so the model falls through to the prior-result
      // candidate and the run presents that result via `return_result` — no
      // repeated-effect dead end, no empty hang.
      choice: async (request) => {
        const id = Object.keys(request.questions)[0]!;
        const options = Object.keys((request.questions[id] as { criteria: Record<string, string> }).criteria);
        if (id === 'next_action') {
          const toolId = options.find((o) => o.startsWith('tool:'));
          const resultId = options.find((o) => o.startsWith('result:'));
          const favored = toolId ?? resultId ?? options[0]!;
          const probs = Object.fromEntries(options.map((o) => [o, o === favored ? 0.6 : 0.1]));
          return { answers: { [id]: { type: 'choice', probabilities: probs } } };
        }
        return { answers: { [id]: { type: 'choice', choice: 'value:0' } } };
      },
    });
    let step = await stream.next();
    while (!step.done) {
      chunks.push(step.value as { type: string });
      step = await stream.next();
    }
    const result = step.value;
    // The tool ran once; the run then presents that result rather than re-running or hanging.
    expect(effects).toBe(1);
    expect(result.text).toBe('echoed result');
    // A visible finish chunk must always close the stream so the client settles.
    expect(chunks.at(-1)).toEqual({ type: 'finish', finishReason: 'stop' });
    expect(chunks.some((c) => c.type === 'text-delta')).toBe(true);
    // Suppressing the satisfied tool routes through the proper prior-result terminal,
    // so the run completes with `stop` — not the `repeated_effect` dead end.
    expect(result.finishReason).not.toBe('repeated_effect');
  });

  it('emits a finish chunk even when a run ends with no tool result (blocked-equivalent empty end)', async () => {
    // A graph whose only path loops back with no producible result must still emit finish.
    const chunks: Array<{ type: string }> = [];
    const stream = engine.run({
      model: 'jev',
      engineId: 'jev-engine',
      graph: createSystemOneGraphPreset(),
      userMessages: ['nothing available'],
      defaultResponses: [],
      resolveTools: async () => ({}),
      choice: async (request) => {
        const id = Object.keys(request.questions)[0]!;
        // Only `blocked` is offered when there are no tools; the preset routes it to a terminal.
        return { answers: { [id]: { type: 'choice', choice: 'blocked' } } };
      },
    });
    let step = await stream.next();
    while (!step.done) {
      chunks.push(step.value as { type: string });
      step = await stream.next();
    }
    const result = step.value;
    // `blocked` is a real terminal with its own non-empty text + finish part.
    expect(result.finishReason).toBe('blocked');
    expect(chunks.some((c) => c.type === 'finish')).toBe(true);
  });
});
