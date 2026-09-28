import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import { SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';

const engine = new SystemOneEngineAdapter();

// Decision Card v2 (Phase A) — the shipped `createSystemOneGraphPreset()` is now
// SINGLE-DECISION and no longer drives the runtime's legacy `next_action` choice/tool loop.
// That loop stays DORMANT (the adapter code is untouched) and still executes legacy in-memory
// graphs. This suite reproduces the pre-Phase-A "next_action" preset as a RAW inline fixture
// (route (a): a legacy fixture, not schema-validated — the top-level schema now rejects the
// choice/tool kinds) so the dormant runtime behavior it asserts remains covered without any
// dependency on the shipped preset. Mirrors the same pattern applied in
// `system-one-engine.adapter.test.ts`.
const legacyPreset = (): DecisionGraphV1 =>
  ({
    version: 1,
    revision: 0,
    entryNodeId: 'next_action',
    maxSteps: 12,
    maxProviderCalls: 48,
    nodes: [
      {
        id: 'next_action',
        kind: 'choice',
        prompt: 'Choose the next action that best serves the user request.',
        enabled: true,
        order: 0,
        options: [{ id: 'blocked', description: 'Stop because no authorized action can make progress' }],
        sources: ['authorized_tools', 'default_responses', 'prior_results'],
      },
      {
        id: 'arguments',
        kind: 'choice',
        prompt: 'Choose schema-derived arguments for the selected Tool.',
        enabled: true,
        order: 1,
        options: [],
        sources: ['schema_arguments'],
      },
      { id: 'invoke_tool', kind: 'tool', toolId: 'selected', selectedCandidate: true, argumentSource: 'schema_choice' },
      { id: 'return_default', kind: 'terminal', result: 'completed', selectedCandidate: 'default_response', reason: 'Entregar a resposta pronta escolhida.' },
      {
        id: 'return_result',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result',
        reason: 'Entregar o resultado de uma Tool já executada.',
      },
      { id: 'blocked', kind: 'terminal', result: 'blocked', reason: 'Não foi possível atender ao pedido com as Tools disponíveis.' },
    ],
    edges: [
      { id: 'choose_tool', from: 'next_action', port: 'authorized_tools', to: 'arguments', priority: 0, enabled: true },
      { id: 'choose_default', from: 'next_action', port: 'default_responses', to: 'return_default', priority: 1, enabled: true },
      { id: 'choose_result', from: 'next_action', port: 'prior_results', to: 'return_result', priority: 2, enabled: true },
      { id: 'choose_blocked', from: 'next_action', port: 'blocked', to: 'blocked', priority: 3, enabled: true },
      { id: 'next_action_error', from: 'next_action', port: 'error', to: 'blocked', priority: 4, enabled: true },
      { id: 'next_action_abstain', from: 'next_action', port: 'abstain', to: 'blocked', priority: 5, enabled: true },
      { id: 'arguments_ready', from: 'arguments', port: 'selected', to: 'invoke_tool', priority: 0, enabled: true },
      { id: 'arguments_error', from: 'arguments', port: 'error', to: 'blocked', priority: 1, enabled: true },
      { id: 'arguments_abstain', from: 'arguments', port: 'abstain', to: 'blocked', priority: 2, enabled: true },
      { id: 'repeat_after_tool', from: 'invoke_tool', port: 'success', to: 'next_action', priority: 0, enabled: true },
      { id: 'repeat_after_error', from: 'invoke_tool', port: 'error', to: 'next_action', priority: 1, enabled: true },
    ],
    defaultResponses: [],
  }) as DecisionGraphV1;

describe('System 1 preset flow (repro)', () => {
  it('selects a tool, invokes it, and returns a non-empty terminal', async () => {
    const chunks: unknown[] = [];
    const calls: Array<{ id: string; options: string[] }> = [];
    let effects = 0;

    const stream = engine.run({
      model: 'jev',
      engineId: 'jev-engine',
      graph: legacyPreset(),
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
      graph: legacyPreset(),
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
      graph: legacyPreset(),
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
      graph: legacyPreset(),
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
