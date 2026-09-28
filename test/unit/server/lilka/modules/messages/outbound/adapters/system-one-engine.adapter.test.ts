import { describe, expect, it } from 'bun:test';
import { jsonSchema } from '@ai-sdk/provider-utils';
import type { SystemOnePendingInput } from '@/server/lilka/messages/domain/types/system-one-resume.types';
import { type RunInput, SystemOneEngineAdapter } from '@/server/lilka/messages/outbound/adapters/system-one-engine.adapter';
import type { ChoiceRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';
import type { DecisionRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-question.codec';
import type { DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { DomainToolSet } from '@/server/shared/types/message-generation.type';

const engine = new SystemOneEngineAdapter();
const respond = (request: ChoiceRequest, id: string) => ({
  answers: {
    [Object.keys(request.questions)[0]!]: { type: 'choice', choice: id },
  },
});
const collect = async (stream: ReturnType<SystemOneEngineAdapter['run']>) => {
  const chunks = [];
  let next = await stream.next();
  while (!next.done) {
    chunks.push(next.value);
    next = await stream.next();
  }
  return { chunks, result: next.value };
};
const noArgs = jsonSchema({ type: 'object', properties: {} });

describe('System One bounded action loop', () => {
  it('reads a grounded package.json through two Tools and returns that result without prose generation', async () => {
    const requests: ChoiceRequest[] = [];
    const effects: string[] = [];
    const tools: DomainToolSet = {
      file_list: {
        description: 'List directory',
        inputSchema: jsonSchema({
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        }),
        execute: (args: { path: string }) => {
          effects.push(`list:${args.path}`);
          return 'package.json\nREADME.md';
        },
      },
      file_read: {
        description: 'Read file',
        inputSchema: jsonSchema({
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        }),
        execute: (args: { path: string }) => {
          effects.push(`read:${args.path}`);
          return '{"@nestjs/core":"11.0.0"}';
        },
      },
    };
    const choices = ['tool:file_list', 'value:0', 'tool:file_read', 'value:0'];
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        systemPrompt: 'Use files as evidence.',
        userMessages: ['Qual versão do NestJS está sendo usada?'],
        defaultResponses: [],
        workspaceRoot: '.',
        resolveTools: async () => tools,
        choice: async (request) => {
          requests.push(request);
          const id =
            choices.shift() ??
            Object.keys(request.questions.next_action!.criteria)
              .filter((candidate) => candidate.startsWith('result:'))
              .at(-1)!;
          return respond(request, id);
        },
      }),
    );
    expect(effects).toEqual(['list:.', 'read:package.json']);
    expect(result.text).toBe('{"@nestjs/core":"11.0.0"}');
    expect(chunks.filter((chunk) => chunk.type === 'tool-result')).toHaveLength(2);
    expect(requests.filter((request) => request.questions.next_action)).toHaveLength(3);
    expect(requests[0]!.state).toMatchObject({
      instructions: { agent: 'Use files as evidence.' },
      userMessages: ['Qual versão do NestJS está sendo usada?'],
      observations: [],
    });
    expect(requests[4]!.state).toMatchObject({
      observations: [
        { ok: true, toolName: 'file_list' },
        { ok: true, toolName: 'file_read' },
      ],
    });
  });

  it('returns an exact configured default before any Tool', async () => {
    let effects = 0;
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Hi'],
        defaultResponses: [
          {
            id: 'd3bd8e14-0ba2-469c-8f63-e0e4b2bd6b19',
            label: 'Greeting',
            text: 'Hello.',
          },
        ],
        resolveTools: async () => ({
          ping: {
            inputSchema: noArgs,
            execute: () => {
              effects += 1;
              return 'pong';
            },
          },
        }),
        choice: async (request) => respond(request, 'default:d3bd8e14-0ba2-469c-8f63-e0e4b2bd6b19'),
      }),
    );
    expect(result.text).toBe('Hello.');
    expect(result.providerMetadata?.terminal).toEqual({
      source: 'agent_default_response',
      responseId: 'd3bd8e14-0ba2-469c-8f63-e0e4b2bd6b19',
    });
    expect(chunks).toEqual([
      { type: 'text-delta', text: 'Hello.' },
      { type: 'finish', finishReason: 'stop' },
    ]);
    expect(effects).toBe(0);
  });

  it('records Tool errors as observations and makes another next_action choice', async () => {
    const states: unknown[] = [];
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Try'],
        defaultResponses: [],
        resolveTools: async () => ({
          fail: {
            inputSchema: noArgs,
            execute: () => {
              throw new Error('disk failed');
            },
          },
        }),
        choice: async (request) => {
          states.push(request.state);
          return respond(request, states.length === 1 ? 'tool:fail' : 'blocked');
        },
      }),
    );
    expect(chunks.find((chunk) => chunk.type === 'tool-error')).toMatchObject({
      toolName: 'fail',
      error: 'disk failed',
    });
    expect(states[1]).toMatchObject({
      observations: [{ toolName: 'fail', ok: false, error: 'disk failed' }],
    });
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('Não foi possível atender ao pedido com as Tools disponíveis.');
    expect(result.providerMetadata?.terminal).toEqual({ source: 'blocked' });
  });

  it('stops a repeated completed effect and respects the step budget', async () => {
    let effects = 0;
    const tools = {
      ping: {
        inputSchema: noArgs,
        execute: () => {
          effects += 1;
          return 'pong';
        },
      },
    };
    const repeat = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Ping'],
        defaultResponses: [],
        resolveTools: async () => tools,
        choice: async (request) => respond(request, 'tool:ping'),
      }),
    );
    expect(repeat.result.finishReason).toBe('repeated_effect');
    expect(effects).toBe(1);
    const bounded = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Ping'],
        defaultResponses: [],
        resolveTools: async () => tools,
        maxSteps: 1,
        choice: async (request) => respond(request, 'tool:ping'),
      }),
    );
    expect(bounded.result.finishReason).toBe('step_limit');
  });

  it('stops a cancelled run before any effect', async () => {
    const signal = AbortSignal.abort();
    const result = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Ping'],
        defaultResponses: [],
        signal,
        resolveTools: async () => ({
          ping: {
            inputSchema: noArgs,
            execute: () => {
              throw new Error('unexpected');
            },
          },
        }),
        choice: async () => {
          throw new Error('unexpected');
        },
      }),
    );
    expect(result.result.finishReason).toBe('cancelled');
    expect(result.chunks).toEqual([]);
  });

  it('resolves a required free-text argument from the latest user message without a human checkpoint', async () => {
    const requests: ChoiceRequest[] = [];
    let asked: string | undefined;
    const tools: DomainToolSet = {
      ask_advisor: {
        description: 'Consult an advisor',
        inputSchema: jsonSchema({
          type: 'object',
          properties: { question: { type: 'string' } },
          required: ['question'],
        }),
        execute: (args: { question: string }) => {
          asked = args.question;
          return `advice for: ${args.question}`;
        },
      },
    };
    const checkpoints: string[] = [];
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['How should I structure the payment retry flow?'],
        defaultResponses: [],
        resolveTools: async () => tools,
        choice: async (request) => {
          requests.push(request);
          // Only the next_action choice is ever asked: the free-text `question` arg is derived
          // autonomously, so no follow-up argument choice and no human checkpoint occur.
          return respond(request, 'tool:ask_advisor');
        },
        onInputRequest: async (checkpoint) => {
          checkpoints.push(checkpoint.toolName);
          return { version: 1 };
        },
      }),
    );
    expect(asked).toBe('How should I structure the payment retry flow?');
    expect(checkpoints).toEqual([]);
    expect(chunks.some((chunk) => chunk.type === 'closed-input-request')).toBe(false);
    expect(chunks.find((chunk) => chunk.type === 'tool-call')).toMatchObject({
      toolName: 'ask_advisor',
      input: { question: 'How should I structure the payment retry flow?' },
    });
    expect(result.finishReason).not.toBe('waiting_input');
    // The free-text arg was derived autonomously: no `argument` follow-up choice was ever requested
    // (the only decisions asked are `next_action` selections).
    expect(requests.every((request) => Boolean(request.questions.next_action))).toBe(true);
    expect(requests.some((request) => Object.keys(request.questions).some((key) => key.startsWith('argument')))).toBe(false);
  });

  it('fails autonomously (no human checkpoint) when a constrained required arg cannot be resolved', async () => {
    const tools: DomainToolSet = {
      set_flag: {
        description: 'Toggle a boolean flag',
        inputSchema: jsonSchema({
          type: 'object',
          properties: { enabled: { type: 'boolean' } },
          required: ['enabled'],
        }),
        execute: () => 'ok',
      },
    };
    const checkpoints: string[] = [];
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['flip it'],
        defaultResponses: [],
        resolveTools: async () => tools,
        choice: async (request) => respond(request, 'tool:set_flag'),
        onInputRequest: async (checkpoint) => {
          checkpoints.push(checkpoint.toolName);
          return { version: 1 };
        },
      }),
    );
    expect(checkpoints).toEqual([]);
    expect(chunks.some((chunk) => chunk.type === 'closed-input-request')).toBe(false);
    expect(result.finishReason).toBe('unavailable_reference');
  });

  it('starts a fresh run with no seeded observations (the model must call a Tool for workspace facts)', async () => {
    const requests: ChoiceRequest[] = [];
    await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Confirme a pasta de trabalho atual'],
        defaultResponses: [],
        workspaceRoot: '/Users/dev/lilka',
        resolveTools: async () => ({
          shell_print_work_directory: {
            inputSchema: noArgs,
            execute: () => '/Users/dev/lilka',
          },
        }),
        choice: async (request) => {
          requests.push(request);
          return respond(request, 'blocked');
        },
      }),
    );
    // No workspace context is injected: the first state the model sees has an empty
    // observation list. It must select a real Tool (e.g. shell_print_work_directory) to learn the path.
    expect(requests[0]!.state.observations).toEqual([]);
  });

  it('never sends more than 255 candidates after adding terminal actions', async () => {
    const tools = Object.fromEntries(Array.from({ length: 255 }, (_, index) => [`tool_${index}`, { inputSchema: noArgs }]));
    let count = 0;
    const result = await collect(
      engine.run({
        model: 'jev-latest',
        userMessages: ['Stop'],
        defaultResponses: [],
        resolveTools: async () => tools,
        choice: async (request) => {
          count = Object.keys(request.questions.next_action!.criteria).length;
          return respond(request, 'blocked');
        },
      }),
    );
    expect(count).toBe(255);
    expect(result.result.finishReason).toBe('blocked');
  });
});

describe('configured System One graph', () => {
  // Decision Card v2 (Phase A) — the shipped preset is now single-decision, so it no longer
  // drives the runtime's legacy choice/tool loop. That loop stays DORMANT (the adapter code is
  // untouched) and still executes legacy in-memory graphs. `preset()` reproduces the
  // pre-Phase-A "next_action" graph as a raw fixture (not schema-validated — the top-level schema
  // now rejects these kinds) so the legacy runtime behavior these tests assert remains covered.
  const preset = (): DecisionGraphV1 =>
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
  const input = (graph: DecisionGraphV1, overrides: Partial<RunInput> = {}): RunInput => ({
    model: 'jev-latest',
    userMessages: ['Do it'],
    defaultResponses: [],
    graph,
    resolveTools: async () => ({}),
    choice: async (request) => respond(request, 'blocked'),
    ...overrides,
  });

  it('executes the unedited preset blocked route', async () => {
    const { result } = await collect(engine.run(input(preset())));
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('Não foi possível atender ao pedido com as Tools disponíveis.');
    expect(result.providerMetadata?.graphRevision).toBe(0);
  });

  it('stops re-offering a satisfied Tool and delivers a readable presentation of its result via prior_results', async () => {
    // Reproduces the reported bug: after a Tool succeeds, next_action used to keep
    // offering the same Tool, so the model re-selected it (a wasted, duplicated
    // decision) and the run dead-ended on repeated_effect. Now a satisfied Tool is
    // suppressed from next_action while its `result:` candidate is available, so the
    // model must present the result — ending in `completed` with legible text.
    const guides = [
      { id: 'g1', title: 'Setup' },
      { id: 'g2', title: 'Deploy' },
    ];
    const seenNextActionCandidates: string[][] = [];
    const { result } = await collect(
      engine.run(
        input(preset(), {
          userMessages: ['List the guides'],
          resolveTools: async () => ({
            list_guides: {
              description: 'List guides',
              inputSchema: noArgs,
              execute: () => guides,
            },
          }),
          choice: async (request) => {
            const questionId = Object.keys(request.questions)[0]!;
            const question = request.questions[questionId] as {
              criteria?: Record<string, string>;
            };
            const ids = Object.keys(question.criteria ?? {});
            if (questionId === 'next_action') seenNextActionCandidates.push(ids);
            // Execute the tool while it is offered; once suppressed (satisfied),
            // present the result via the prior_results candidate.
            const toolId = ids.find((id) => id === 'tool:list_guides');
            const resultId = ids.find((id) => id.startsWith('result:'));
            return respond(request, toolId ?? resultId ?? ids[0]!);
          },
        }),
      ),
    );
    // The run completes by presenting the prior result, not by a repeated-effect dead end.
    expect(result.finishReason).not.toBe('repeated_effect');
    expect(result.text).toBe(['```json', JSON.stringify(guides, null, 2), '```'].join('\n'));
    expect(result.text).toContain('\n');
    // The FIRST next_action offered the tool; a LATER next_action no longer offered it
    // (it was satisfied) — proving the re-offer loop is broken.
    expect(seenNextActionCandidates[0]).toContain('tool:list_guides');
    expect(seenNextActionCandidates.at(-1)).not.toContain('tool:list_guides');
    expect(seenNextActionCandidates.at(-1)?.some((id) => id.startsWith('result:'))).toBe(true);
  });

  it('does not request next_action again after deleting the success repeat edge', async () => {
    const graph = preset();
    graph.edges = graph.edges.filter((edge) => edge.id !== 'repeat_after_tool');
    let requests = 0;
    let effects = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            ping: {
              inputSchema: noArgs,
              execute: () => {
                effects += 1;
                return 'pong';
              },
            },
          }),
          choice: async (request) => {
            requests += 1;
            return respond(request, 'tool:ping');
          },
        }),
      ),
    );
    expect(requests).toBe(1);
    expect(effects).toBe(1);
    expect(result.finishReason).toBe('graph_complete');
  });

  it('resolves an open schema_arguments Tool argument autonomously without a human checkpoint', async () => {
    // The graph `schema_arguments` path (preset `arguments` node) is not `user_input`: a required
    // free-text arg with no enumerable candidates is derived from context (the latest user message),
    // so the Tool runs autonomously and never emits a `closed-input-request`.
    const pending: string[] = [];
    let captured: unknown;
    let effects = 0;
    const tools = async () => ({
      lookup: {
        inputSchema: jsonSchema({
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        }),
        execute: (args: { query: string }) => {
          effects += 1;
          captured = args;
          return `done:${args.query}`;
        },
      },
    });
    const { chunks, result } = await collect(
      engine.run(
        input(preset(), {
          userMessages: ['find the retry policy'],
          resolveTools: tools as any,
          choice: async (request) => {
            const resultId = Object.keys(request.questions.next_action?.criteria ?? {}).find((candidate) => candidate.startsWith('result:'));
            return respond(request, resultId ?? 'tool:lookup');
          },
          onInputRequest: async (checkpoint) => {
            pending.push(checkpoint.toolName);
            return { version: 3 };
          },
        }),
      ),
    );
    expect(pending).toEqual([]);
    expect(chunks.some((chunk) => chunk.type === 'closed-input-request')).toBe(false);
    expect(result.finishReason).not.toBe('waiting_input');
    expect(effects).toBe(1);
    expect(captured).toEqual({ query: 'find the retry policy' });
    expect(chunks.find((chunk) => chunk.type === 'tool-call')).toMatchObject({
      toolName: 'lookup',
      input: { query: 'find the retry policy' },
    });
  });

  it('emits a human checkpoint only for a user_input Tool argument', async () => {
    // A1/A2 boundary: `argumentSource: 'user_input'` is the ONLY case that legitimately prompts the
    // human. It must still emit `closed-input-request` and suspend for the user.
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 9,
      entryNodeId: 'lookup',
      maxSteps: 3,
      maxProviderCalls: 1,
      nodes: [
        {
          id: 'lookup',
          kind: 'tool',
          toolId: 'lookup',
          argumentSource: 'user_input',
        },
      ],
      edges: [],
    };
    const pending: string[] = [];
    let savedCheckpoint: SystemOnePendingInput | undefined;
    const tools = async () => ({
      lookup: {
        inputSchema: jsonSchema({
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        }),
        execute: () => 'done',
      },
    });
    const { chunks, result } = await collect(
      engine.run(
        input(graph, {
          userMessages: ['find the retry policy'],
          resolveTools: tools as any,
          choice: async () => ({}),
          onInputRequest: async (checkpoint) => {
            pending.push(checkpoint.toolName);
            savedCheckpoint = checkpoint;
            return { version: 3 };
          },
        }),
      ),
    );
    expect(pending).toEqual(['lookup']);
    expect(savedCheckpoint?.graphNodeId).toBe('lookup');
    expect(chunks.find((chunk) => chunk.type === 'closed-input-request')).toMatchObject({ type: 'closed-input-request', version: 3 });
    expect(result.finishReason).toBe('waiting_input');
  });

  it('checkpoints a direct user-input Tool and resumes its saved call exactly once', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 7,
      entryNodeId: 'lookup',
      maxSteps: 3,
      maxProviderCalls: 1,
      nodes: [
        {
          id: 'lookup',
          kind: 'tool',
          toolId: 'lookup',
          argumentSource: 'user_input',
        },
      ],
      edges: [],
    };
    let checkpoint: SystemOnePendingInput | undefined;
    let providerCalls = 0;
    const tools = async () => ({
      lookup: {
        inputSchema: jsonSchema({
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        }),
        execute: ({ query }: { query: string }) => `found:${query}`,
      },
    });
    const waiting = await collect(
      engine.run(
        input(graph, {
          resolveTools: tools as any,
          choice: async () => {
            providerCalls += 1;
            return {};
          },
          onInputRequest: async (pending) => {
            checkpoint = pending;
            return { version: 2 };
          },
        }),
      ),
    );
    expect(waiting.result.finishReason).toBe('waiting_input');
    expect(checkpoint).toMatchObject({
      graphNodeId: 'lookup',
      toolName: 'lookup',
    });
    expect(providerCalls).toBe(0);
    const resumed = await collect(
      engine.run(
        input(graph, {
          resolveTools: tools as any,
          choice: async () => {
            providerCalls += 1;
            return {};
          },
          resume: {
            ...(checkpoint as SystemOnePendingInput),
            values: { query: 'package' },
          },
        }),
      ),
    );
    expect(resumed.chunks.map((chunk) => chunk.type)).toEqual(['tool-call', 'tool-result']);
    expect(resumed.chunks[0]).toMatchObject({
      toolCallId: checkpoint?.toolCallId,
      input: { query: 'package' },
    });
    expect(resumed.result.providerMetadata?.observations).toMatchObject([{ toolCallId: checkpoint?.toolCallId, result: 'found:package' }]);
    expect(providerCalls).toBe(0);
  });

  it('uses a structured prior result as Tool arguments and stops when none exists', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 8,
      entryNodeId: 'source',
      maxSteps: 4,
      maxProviderCalls: 1,
      nodes: [
        {
          id: 'source',
          kind: 'tool',
          toolId: 'source',
          argumentSource: 'fixed',
          arguments: {},
        },
        {
          id: 'destination',
          kind: 'tool',
          toolId: 'destination',
          argumentSource: 'prior_result',
        },
      ],
      edges: [
        {
          id: 'next',
          from: 'source',
          port: 'success',
          to: 'destination',
          priority: 0,
          enabled: true,
        },
      ],
    };
    const used: unknown[] = [];
    const resolveTools = async () => ({
      source: { inputSchema: noArgs, execute: () => ({ query: 'package' }) },
      destination: {
        inputSchema: jsonSchema({
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        }),
        execute: (args: unknown) => {
          used.push(args);
          return 'done';
        },
      },
    });
    await collect(engine.run(input(graph, { resolveTools: resolveTools as any })));
    expect(used).toEqual([{ query: 'package' }]);
    const missing = await collect(engine.run(input({ ...graph, entryNodeId: 'destination' }, { resolveTools: resolveTools as any })));
    expect(missing.result.finishReason).toBe('unavailable_reference');
    expect(missing.result.providerMetadata?.terminal).toMatchObject({
      code: 'SYSTEM_ONE_PRIOR_RESULT_UNAVAILABLE',
    });
    expect(used).toHaveLength(1);
  });

  it('makes zero provider calls for an empty graph', async () => {
    const graph = { ...preset(), entryNodeId: null, nodes: [], edges: [] };
    let requests = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          choice: async () => {
            requests += 1;
            return {};
          },
        }),
      ),
    );
    expect(requests).toBe(0);
    expect(result.finishReason).toBe('unconfigured');
  });

  it('evaluates two true Noul routes against one state, then executes effects by edge priority', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 2,
      entryNodeId: 'a',
      maxSteps: 8,
      maxProviderCalls: 4,
      nodes: [
        {
          id: 'a',
          kind: 'noul',
          prompt: 'A?',
          enabled: true,
          order: 0,
          threshold: 0.8,
        },
        {
          id: 'b',
          kind: 'noul',
          prompt: 'B?',
          enabled: true,
          order: 1,
          threshold: 0.8,
        },
        { id: 'first', kind: 'tool', toolId: 'first', argumentSource: 'fixed' },
        {
          id: 'second',
          kind: 'tool',
          toolId: 'second',
          argumentSource: 'fixed',
        },
      ],
      edges: [
        {
          id: 'next',
          from: 'a',
          port: 'match',
          to: 'b',
          priority: 0,
          enabled: true,
        },
        {
          id: 'first-effect',
          from: 'a',
          port: 'match',
          to: 'first',
          priority: 2,
          enabled: true,
        },
        {
          id: 'second-effect',
          from: 'b',
          port: 'match',
          to: 'second',
          priority: 1,
          enabled: true,
        },
      ],
    };
    const effects: string[] = [];
    const states: unknown[] = [];
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            first: {
              inputSchema: noArgs,
              execute: () => {
                effects.push('first');
                return 'first';
              },
            },
            second: {
              inputSchema: noArgs,
              execute: () => {
                effects.push('second');
                return 'second';
              },
            },
          }),
          ask: async (request) => {
            states.push(request.state);
            return {
              answers: {
                [Object.keys(request.questions)[0]!]: {
                  type: 'noul',
                  noul: 0.9,
                },
              },
            };
          },
        }),
      ),
    );
    expect(effects).toEqual(['second', 'first']);
    expect(states[0]).toEqual(states[1]);
    expect(result.providerMetadata?.graphRevision).toBe(2);

    effects.length = 0;
    states.length = 0;
    const firstPriorityGraph: DecisionGraphV1 = {
      ...graph,
      edges: graph.edges.map((edge) => (edge.id === 'first-effect' ? { ...edge, priority: 0 } : edge)),
    };
    await collect(
      engine.run(
        input(firstPriorityGraph, {
          resolveTools: async () => ({
            first: {
              inputSchema: noArgs,
              execute: () => effects.push('first'),
            },
            second: {
              inputSchema: noArgs,
              execute: () => effects.push('second'),
            },
          }),
          ask: async (request) => {
            states.push(request.state);
            return {
              answers: {
                [Object.keys(request.questions)[0]!]: {
                  type: 'noul',
                  noul: 0.9,
                },
              },
            };
          },
        }),
      ),
    );
    expect(effects).toEqual(['first', 'second']);
    expect(states[0]).toEqual(states[1]);
  });

  it('evaluates sibling questions by configured order before applying effect priority', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 3,
      entryNodeId: 'root',
      maxSteps: 8,
      maxProviderCalls: 4,
      nodes: [
        {
          id: 'root',
          kind: 'noul',
          prompt: 'Root?',
          enabled: true,
          order: 0,
          threshold: 0.8,
        },
        {
          id: 'later',
          kind: 'noul',
          prompt: 'Later?',
          enabled: true,
          order: 2,
          threshold: 0.8,
        },
        {
          id: 'earlier',
          kind: 'noul',
          prompt: 'Earlier?',
          enabled: true,
          order: 1,
          threshold: 0.8,
        },
        { id: 'first', kind: 'tool', toolId: 'first', argumentSource: 'fixed' },
        {
          id: 'second',
          kind: 'tool',
          toolId: 'second',
          argumentSource: 'fixed',
        },
      ],
      edges: [
        {
          id: 'later-question',
          from: 'root',
          port: 'match',
          to: 'later',
          priority: 0,
          enabled: true,
        },
        {
          id: 'earlier-question',
          from: 'root',
          port: 'match',
          to: 'earlier',
          priority: 1,
          enabled: true,
        },
        {
          id: 'first-effect',
          from: 'later',
          port: 'match',
          to: 'first',
          priority: 0,
          enabled: true,
        },
        {
          id: 'second-effect',
          from: 'earlier',
          port: 'match',
          to: 'second',
          priority: 1,
          enabled: true,
        },
      ],
    };
    const questions: string[] = [];
    const effects: string[] = [];
    await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            first: {
              inputSchema: noArgs,
              execute: () => effects.push('first'),
            },
            second: {
              inputSchema: noArgs,
              execute: () => effects.push('second'),
            },
          }),
          ask: async (request) => {
            const id = Object.keys(request.questions)[0]!;
            questions.push(id);
            return { answers: { [id]: { type: 'noul', noul: 0.9 } } };
          },
        }),
      ),
    );
    expect(questions).toEqual(['root', 'earlier', 'later']);
    expect(effects).toEqual(['first', 'second']);
  });

  it('stops later effects at a terminal route', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 0,
      entryNodeId: 'q',
      maxSteps: 4,
      maxProviderCalls: 2,
      nodes: [
        {
          id: 'q',
          kind: 'noul',
          prompt: 'Stop?',
          enabled: true,
          order: 0,
          threshold: 0.8,
        },
        { id: 'done', kind: 'terminal', result: 'completed', reason: 'done' },
        { id: 'effect', kind: 'tool', toolId: 'ping', argumentSource: 'fixed' },
      ],
      edges: [
        {
          id: 'stop',
          from: 'q',
          port: 'match',
          to: 'done',
          priority: 0,
          enabled: true,
        },
        {
          id: 'late',
          from: 'q',
          port: 'match',
          to: 'effect',
          priority: 1,
          enabled: true,
        },
      ],
    };
    let effects = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            ping: {
              inputSchema: noArgs,
              execute: () => {
                effects += 1;
                return 'pong';
              },
            },
          }),
          ask: async () => ({ answers: { q: { type: 'noul', noul: 0.9 } } }),
        }),
      ),
    );
    expect(result.text).toBe('done');
    expect(effects).toBe(0);
  });

  it('routes a Score to a terminal outcome', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 0,
      entryNodeId: 'risk',
      maxSteps: 3,
      maxProviderCalls: 1,
      nodes: [
        {
          id: 'risk',
          kind: 'score',
          prompt: 'Risk?',
          enabled: true,
          order: 0,
          legend: [
            { id: 'low', label: 'Low', value: 0 },
            { id: 'high', label: 'High', value: 1 },
          ],
          ranges: [{ id: 'high', minimum: 0.7, maximum: 1 }],
        },
        {
          id: 'blocked',
          kind: 'terminal',
          result: 'blocked',
          reason: 'High risk',
        },
      ],
      edges: [
        {
          id: 'risk-high',
          from: 'risk',
          port: 'high',
          to: 'blocked',
          priority: 0,
          enabled: true,
        },
      ],
    };
    const { result } = await collect(
      engine.run(
        input(graph, {
          ask: async () => ({
            answers: {
              risk: {
                type: 'score',
                score: 0.9,
                probabilities: { 0: 0.1, 1: 0.9 },
              },
            },
          }),
        }),
      ),
    );
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('High risk');
  });

  it('revalidates a selected Tool before the effect', async () => {
    const graph = preset();
    let checks = 0;
    let effects = 0;
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => {
            checks += 1;
            return checks <= 2
              ? {
                  ping: {
                    inputSchema: noArgs,
                    execute: () => {
                      effects += 1;
                      return 'pong';
                    },
                  },
                }
              : {};
          },
          choice: async (request) => respond(request, 'tool:ping'),
        }),
      ),
    );
    expect(effects).toBe(0);
    expect(result.finishReason).toBe('unavailable_reference');
  });

  it('respects cancellation and the provider-call budget', async () => {
    const cancelled = await collect(engine.run(input(preset(), { signal: AbortSignal.abort() })));
    expect(cancelled.result.finishReason).toBe('cancelled');
    const graph = { ...preset(), maxProviderCalls: 0 };
    const limited = await collect(engine.run(input(graph)));
    expect(limited.result.finishReason).toBe('provider_call_limit');
  });

  it('propagates a provider transport failure instead of yielding an empty error terminal', async () => {
    // A transport failure (the provider call rejects) means no valid decision response
    // was received. It must abort the run so the caller surfaces a real error, rather
    // than mapping to `answer: { kind: 'error' }` and routing to an empty terminal.
    await expect(
      collect(
        engine.run(
          input(preset(), {
            choice: async () => {
              throw new Error('SYSTEM_ONE_PROVIDER_UNREACHABLE: laya-local at http://127.0.0.1:1235/v1/systemone (connection failed)');
            },
          }),
        ),
      ),
    ).rejects.toThrow('SYSTEM_ONE_PROVIDER_UNREACHABLE');
  });

  it('maps a genuine decode failure on a received response to the error port', async () => {
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 5,
      entryNodeId: 'question',
      maxSteps: 3,
      maxProviderCalls: 2,
      nodes: [
        {
          id: 'question',
          kind: 'noul',
          prompt: 'Done?',
          enabled: true,
          order: 0,
          threshold: 0.8,
        },
        {
          id: 'terminal',
          kind: 'terminal',
          result: 'completed',
          reason: 'Recovered',
        },
      ],
      edges: [
        {
          id: 'route',
          from: 'question',
          port: 'error',
          to: 'terminal',
          priority: 0,
          enabled: true,
        },
      ],
    };
    const { result } = await collect(
      engine.run(
        input(graph, {
          // A well-formed HTTP response whose answer shape is invalid: decode throws and
          // must route the graph `error` port (unchanged behavior), not abort the run.
          ask: async () => ({
            answers: { question: { type: 'noul', noul: 'not-a-number' } },
          }),
        }),
      ),
    );
    expect(result.text).toBe('Recovered');
    expect(result.providerMetadata?.graphPath).toContainEqual(
      expect.objectContaining({
        nodeId: 'question',
        effect: 'SYSTEM_ONE_PROVIDER_ERROR',
      }),
    );
    expect(result.providerMetadata?.graphPath).toContainEqual(expect.objectContaining({ routeId: 'route' }));
  });

  it('passes the encoded request and decoded response to onProviderExchange for trace capture', async () => {
    const exchanges: Array<{
      request: unknown;
      response?: unknown;
      error?: string;
    }> = [];
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 6,
      entryNodeId: 'question',
      maxSteps: 3,
      maxProviderCalls: 2,
      nodes: [
        {
          id: 'question',
          kind: 'noul',
          prompt: 'Done?',
          enabled: true,
          order: 0,
          threshold: 0.8,
        },
        {
          id: 'terminal',
          kind: 'terminal',
          result: 'completed',
          reason: 'Done',
        },
      ],
      edges: [
        {
          id: 'route',
          from: 'question',
          port: 'match',
          to: 'terminal',
          priority: 0,
          enabled: true,
        },
      ],
    };
    const { result } = await collect(
      engine.run(
        input(graph, {
          systemPrompt: 'Answer from evidence',
          onProviderExchange: (exchange) => {
            exchanges.push(exchange);
          },
          ask: async () => ({
            answers: { question: { type: 'noul', noul: 0.9 } },
          }),
        }),
      ),
    );
    expect(result.text).toBe('Done');
    // The encoded request (state + questions) is surfaced before the call and the
    // decoded response after success, so Activity can render the full object sent.
    const requestExchange = exchanges.find((exchange) => exchange.response === undefined && !exchange.error);
    expect(requestExchange?.request).toMatchObject({
      model: 'jev-latest',
      state: { instructions: { agent: 'Answer from evidence' } },
      questions: { question: { type: 'noul', instructions: 'Done?' } },
    });
    const responseExchange = exchanges.find((exchange) => exchange.response !== undefined);
    expect(responseExchange?.request).toMatchObject({
      questions: { question: { type: 'noul' } },
    });
    expect(responseExchange?.response).toEqual({
      answers: { question: { type: 'noul', noul: 0.9 } },
    });
  });

  it('surfaces the transport error to onProviderExchange before propagating it', async () => {
    const exchanges: Array<{
      request: unknown;
      response?: unknown;
      error?: string;
    }> = [];
    await expect(
      collect(
        engine.run(
          input(preset(), {
            onProviderExchange: (exchange) => {
              exchanges.push(exchange);
            },
            choice: async () => {
              throw new Error('connection failed');
            },
          }),
        ),
      ),
    ).rejects.toThrow('connection failed');
    expect(exchanges.at(-1)?.error).toBe('connection failed');
    expect(exchanges.some((exchange) => exchange.error === undefined && exchange.response === undefined)).toBe(true);
  });

  const itemsGraph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 1,
    entryNodeId: 'list',
    maxSteps: 6,
    maxProviderCalls: 4,
    nodes: [
      {
        id: 'list',
        kind: 'tool',
        toolId: 'list',
        argumentSource: 'fixed',
        arguments: {},
      },
      {
        id: 'pick',
        kind: 'choice',
        prompt: 'Which item?',
        enabled: true,
        order: 0,
        options: [],
        sources: ['prior_result_items'],
      },
      {
        id: 'deliver',
        kind: 'terminal',
        result: 'completed',
        selectedCandidate: 'prior_result_item',
      },
    ],
    edges: [
      {
        id: 'listed',
        from: 'list',
        port: 'success',
        to: 'pick',
        priority: 0,
        enabled: true,
      },
      {
        id: 'picked',
        from: 'pick',
        port: 'prior_result_items',
        to: 'deliver',
        priority: 0,
        enabled: true,
      },
    ],
  });

  it('explodes the last successful array result into one candidate per element and delivers the chosen item', async () => {
    const guides = [
      { id: 'g1', title: 'Setup' },
      { id: 'g2', title: 'Deploy' },
      { id: 'g3', title: 'Rollback' },
    ];
    let offered: string[] = [];
    const { result } = await collect(
      engine.run(
        input(itemsGraph(), {
          resolveTools: async () => ({
            list: { inputSchema: noArgs, execute: () => guides },
          }),
          choice: async (request) => {
            const ids = Object.keys(request.questions[Object.keys(request.questions)[0]!]!.criteria ?? {});
            offered = ids;
            // Choose the SECOND element.
            return respond(request, ids.find((id) => id.endsWith(':1')) ?? ids[0]!);
          },
        }),
      ),
    );
    // One candidate per array element, each carrying an `item:` id.
    expect(offered).toHaveLength(3);
    expect(offered.every((id) => /^item:[^:]+:\d+$/.test(id))).toBe(true);
    // The delivered text is a JSON presentation of exactly the chosen element (index 1).
    expect(result.finishReason).toBe('stop');
    expect(result.text).toBe(['```json', JSON.stringify(guides[1], null, 2), '```'].join('\n'));
    expect(result.providerMetadata?.terminal).toMatchObject({
      source: 'tool_result_item',
      index: 1,
    });
  });

  it('offers no prior_result_items candidates when the last successful result is not an array', async () => {
    // The pick node carries a static option so the choice is always non-empty; when the last
    // successful result is not an array, NO `item:` candidate is added alongside it.
    const graph: DecisionGraphV1 = {
      version: 1,
      revision: 1,
      entryNodeId: 'list',
      maxSteps: 6,
      maxProviderCalls: 4,
      nodes: [
        {
          id: 'list',
          kind: 'tool',
          toolId: 'list',
          argumentSource: 'fixed',
          arguments: {},
        },
        {
          id: 'pick',
          kind: 'choice',
          prompt: 'Which item?',
          enabled: true,
          order: 0,
          options: [{ id: 'stop', description: 'Stop here' }],
          sources: ['prior_result_items'],
        },
        {
          id: 'done',
          kind: 'terminal',
          result: 'completed',
          reason: 'stopped',
        },
      ],
      edges: [
        {
          id: 'listed',
          from: 'list',
          port: 'success',
          to: 'pick',
          priority: 0,
          enabled: true,
        },
        {
          id: 'chose_stop',
          from: 'pick',
          port: 'stop',
          to: 'done',
          priority: 0,
          enabled: true,
        },
      ],
    };
    let offered: string[] = [];
    const { result } = await collect(
      engine.run(
        input(graph, {
          resolveTools: async () => ({
            list: {
              inputSchema: noArgs,
              execute: () => ({ note: 'not an array' }),
            },
          }),
          choice: async (request) => {
            offered = Object.keys(request.questions[Object.keys(request.questions)[0]!]!.criteria ?? {});
            return respond(request, 'stop');
          },
        }),
      ),
    );
    // A non-array result yields zero item candidates; only the static `stop` option is offered.
    expect(offered.some((id) => id.startsWith('item:'))).toBe(false);
    expect(offered).toContain('stop');
    expect(result.text).toBe('stopped');
  });

  it('never exceeds the 255-candidate codec ceiling when exploding a large array', async () => {
    const big = Array.from({ length: 300 }, (_, index) => ({ index }));
    let count = 0;
    await collect(
      engine.run(
        input(itemsGraph(), {
          resolveTools: async () => ({
            list: { inputSchema: noArgs, execute: () => big },
          }),
          choice: async (request) => {
            const questionId = Object.keys(request.questions)[0]!;
            const ids = Object.keys(request.questions[questionId]!.criteria ?? {});
            count = ids.length;
            return respond(request, ids[0]!);
          },
        }),
      ),
    );
    // The array had 300 elements but the codec accepts at most 255 candidates: it must be truncated.
    expect(count).toBeLessThanOrEqual(255);
    expect(count).toBeGreaterThan(0);
  });

  it('truncates a long item description to at most 1000 characters', async () => {
    const long = 'x'.repeat(5_000);
    let longest = 0;
    await collect(
      engine.run(
        input(itemsGraph(), {
          resolveTools: async () => ({
            list: { inputSchema: noArgs, execute: () => [long] },
          }),
          choice: async (request) => {
            const questionId = Object.keys(request.questions)[0]!;
            const criteria = request.questions[questionId]!.criteria ?? {};
            for (const description of Object.values(criteria)) longest = Math.max(longest, description.length);
            return respond(request, Object.keys(criteria).find((id) => id.startsWith('item:')) ?? 'blocked');
          },
        }),
      ),
    );
    expect(longest).toBeLessThanOrEqual(1_000);
    expect(longest).toBeGreaterThan(0);
  });

  // Phase 4: an `item:` selection can feed the chosen element into a downstream Tool as its
  // arguments (`argumentSource: 'prior_result_item'`). The `pick` choice routes through the
  // aggregate `prior_result_items` port (which matches any item) into the `apply` Tool.
  const applyItemGraph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 1,
    entryNodeId: 'list',
    maxSteps: 6,
    maxProviderCalls: 4,
    nodes: [
      {
        id: 'list',
        kind: 'tool',
        toolId: 'list',
        argumentSource: 'fixed',
        arguments: {},
      },
      {
        id: 'pick',
        kind: 'choice',
        prompt: 'Which item?',
        enabled: true,
        order: 0,
        options: [],
        sources: ['prior_result_items'],
      },
      {
        id: 'apply',
        kind: 'tool',
        toolId: 'apply',
        argumentSource: 'prior_result_item',
      },
      { id: 'done', kind: 'terminal', result: 'completed', reason: 'applied' },
    ],
    edges: [
      {
        id: 'listed',
        from: 'list',
        port: 'success',
        to: 'pick',
        priority: 0,
        enabled: true,
      },
      {
        id: 'picked',
        from: 'pick',
        port: 'prior_result_items',
        to: 'apply',
        priority: 0,
        enabled: true,
      },
      {
        id: 'applied',
        from: 'apply',
        port: 'success',
        to: 'done',
        priority: 0,
        enabled: true,
      },
    ],
  });

  it('feeds the chosen object item into a prior_result_item Tool as its arguments', async () => {
    const items = [
      { query: 'first', limit: 1 },
      { query: 'second', limit: 2 },
    ];
    const received: unknown[] = [];
    const { result } = await collect(
      engine.run(
        input(applyItemGraph(), {
          resolveTools: async () => ({
            list: { inputSchema: noArgs, execute: () => items },
            apply: {
              inputSchema: jsonSchema({
                type: 'object',
                properties: {
                  query: { type: 'string' },
                  limit: { type: 'number' },
                },
                required: ['query'],
              }),
              execute: (args: unknown) => {
                received.push(args);
                return 'ok';
              },
            },
          }),
          choice: async (request) => {
            const questionId = Object.keys(request.questions)[0]!;
            const ids = Object.keys(request.questions[questionId]!.criteria ?? {});
            return respond(request, ids.find((id) => id.endsWith(':1')) ?? ids[0]!);
          },
        }),
      ),
    );
    // The Tool ran with a shallow copy of exactly the chosen element (index 1).
    expect(received).toEqual([{ query: 'second', limit: 2 }]);
    expect(result.finishReason).toBe('stop');
    expect(result.text).toBe('applied');
  });

  it('routes the graph error path when the chosen prior_result_item is a scalar (not an object)', async () => {
    const received: unknown[] = [];
    const { result } = await collect(
      engine.run(
        input(applyItemGraph(), {
          resolveTools: async () => ({
            list: { inputSchema: noArgs, execute: () => ['alpha', 'beta'] },
            apply: {
              inputSchema: jsonSchema({
                type: 'object',
                properties: { query: { type: 'string' } },
                required: ['query'],
              }),
              execute: (args: unknown) => {
                received.push(args);
                return 'ok';
              },
            },
          }),
          choice: async (request) => {
            const questionId = Object.keys(request.questions)[0]!;
            const ids = Object.keys(request.questions[questionId]!.criteria ?? {});
            return respond(request, ids.find((id) => id.startsWith('item:')) ?? ids[0]!);
          },
        }),
      ),
    );
    // A scalar element cannot become an argument object → unavailable_reference, Tool never runs.
    expect(received).toEqual([]);
    expect(result.finishReason).toBe('unavailable_reference');
    expect(result.providerMetadata?.terminal).toMatchObject({
      code: 'SYSTEM_ONE_PRIOR_RESULT_UNAVAILABLE',
    });
  });

  // The three resolution cases of the resolver in isolation (object → shallow copy; scalar/array →
  // null; missing observation or out-of-range index → null). Exercised directly because a normal
  // run only ever offers valid, in-range `item:` candidates.
  it('resolves prior_result_item arguments: object copies, scalar/array/out-of-range yield null', () => {
    const resolve = (observations: unknown, selectedCandidate: string) =>
      (
        engine as unknown as {
          priorResultItemArguments: (obs: unknown, id: string) => Record<string, unknown> | null;
        }
      ).priorResultItemArguments(observations, selectedCandidate);
    const observations = [
      {
        toolCallId: 'call-1',
        ok: true,
        result: [{ a: 1 }, 'scalar', [1, 2, 3]],
      },
    ];
    // Object element → shallow copy.
    expect(resolve(observations, 'item:call-1:0')).toEqual({ a: 1 });
    expect(resolve(observations, 'item:call-1:0')).not.toBe(observations[0]!.result[0]);
    // Scalar element → null.
    expect(resolve(observations, 'item:call-1:1')).toBeNull();
    // Nested-array element → null (symmetric to prior_result rejecting arrays).
    expect(resolve(observations, 'item:call-1:2')).toBeNull();
    // Out-of-range index → null.
    expect(resolve(observations, 'item:call-1:9')).toBeNull();
    // Negative index → null.
    expect(resolve(observations, 'item:call-1:-1')).toBeNull();
    // Missing observation → null.
    expect(resolve(observations, 'item:absent:0')).toBeNull();
    // Non-item candidate → null.
    expect(resolve(observations, 'result:call-1')).toBeNull();
    // A failed (ok:false) observation is not a valid source → null.
    expect(resolve([{ toolCallId: 'call-1', ok: false, result: [{ a: 1 }] }], 'item:call-1:0')).toBeNull();
  });

  // --- Phase 5: single-call group node through the engine adapter ---
  const groupTriageGraph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 4,
    entryNodeId: 'triage',
    maxSteps: 8,
    maxProviderCalls: 4,
    nodes: [
      {
        id: 'triage',
        kind: 'group',
        enabled: true,
        order: 0,
        members: [
          { id: 'urgent', kind: 'noul', prompt: 'Urgent?', threshold: 0.8 },
          {
            id: 'topic',
            kind: 'choice',
            prompt: 'Topic?',
            options: [
              { id: 'billing', description: 'Billing' },
              { id: 'tech', description: 'Tech' },
            ],
            sources: [],
          },
          {
            id: 'risk',
            kind: 'score',
            prompt: 'Risk?',
            legend: [
              { id: 'low', label: 'Low', value: 0 },
              { id: 'high', label: 'High', value: 1 },
            ],
            ranges: [
              { id: 'lo', minimum: 0, maximum: 0.5 },
              { id: 'hi', minimum: 0.500001, maximum: 1 },
            ],
          },
        ],
      },
      {
        id: 'urgentEnd',
        kind: 'terminal',
        result: 'completed',
        reason: 'urgent',
      },
      {
        id: 'topicEnd',
        kind: 'terminal',
        result: 'completed',
        reason: 'topic',
      },
      { id: 'riskEnd', kind: 'terminal', result: 'blocked', reason: 'risky' },
      {
        id: 'groupErr',
        kind: 'terminal',
        result: 'blocked',
        reason: 'group failed',
      },
    ],
    edges: [
      {
        id: 'urgent_yes',
        from: 'triage',
        port: 'urgent:match',
        to: 'urgentEnd',
        priority: 2,
        enabled: true,
      },
      {
        id: 'topic_billing',
        from: 'triage',
        port: 'topic:billing',
        to: 'topicEnd',
        priority: 3,
        enabled: true,
      },
      {
        id: 'risk_hi',
        from: 'triage',
        port: 'risk:hi',
        to: 'riskEnd',
        priority: 4,
        enabled: true,
      },
      {
        id: 'group_error',
        from: 'triage',
        port: 'error',
        to: 'groupErr',
        priority: 5,
        enabled: true,
      },
      {
        id: 'group_abstain',
        from: 'triage',
        port: 'abstain',
        to: 'groupErr',
        priority: 6,
        enabled: true,
      },
    ],
  });

  it('sends all group members in ONE provider call and generates N composite routes (budget += 1)', async () => {
    const requests: DecisionRequest[] = [];
    const { result } = await collect(
      engine.run(
        input(groupTriageGraph(), {
          ask: async (request) => {
            requests.push(request);
            return {
              answers: {
                urgent: { type: 'noul', noul: 0.9 },
                topic: { type: 'choice', choice: 'billing' },
                risk: {
                  type: 'score',
                  score: 0.9,
                  probabilities: { 0: 0.1, 1: 0.9 },
                },
              },
            };
          },
        }),
      ),
    );
    // Exactly ONE provider call carried ALL three members.
    expect(requests).toHaveLength(1);
    expect(Object.keys(requests[0]!.questions).sort()).toEqual(['risk', 'topic', 'urgent']);
    // The provider budget was incremented by +1 for the whole group, not +N.
    expect(result.providerMetadata?.graphRevision).toBe(4);
    // All three composite member ports produced routes; the highest-priority terminal
    // (urgent, priority 2) cuts the rest, so `urgent_yes` is the surviving route.
    const routeIds = (result.providerMetadata?.graphPath as Array<{ routeId?: string }>).filter((entry) => entry.routeId).map((entry) => entry.routeId);
    expect(routeIds).toEqual(['urgent_yes']);
    // All three members were recorded as answered in the path (one provider call, N answers).
    const answered = (
      result.providerMetadata?.graphPath as Array<{
        answer?: { memberId?: string };
      }>
    )
      .filter((entry) => entry.answer && 'memberId' in (entry.answer as object))
      .map((entry) => (entry.answer as { memberId?: string }).memberId);
    expect(answered.sort()).toEqual(['risk', 'topic', 'urgent']);
    // The highest-priority terminal (urgent, priority 2) presents its reason.
    expect(result.text).toBe('urgent');
  });

  it('decodes a member absent from the group response as abstain for that member only', async () => {
    // The absent member's composite abstain is the highest-priority route so it survives the cut.
    const graph = groupTriageGraph();
    graph.edges = [
      {
        id: 'urgent_abstain',
        from: 'triage',
        port: 'urgent:abstain',
        to: 'groupErr',
        priority: 0,
        enabled: true,
      },
      {
        id: 'topic_billing',
        from: 'triage',
        port: 'topic:billing',
        to: 'topicEnd',
        priority: 1,
        enabled: true,
      },
      {
        id: 'risk_hi',
        from: 'triage',
        port: 'risk:hi',
        to: 'riskEnd',
        priority: 2,
        enabled: true,
      },
    ];
    const { result } = await collect(
      engine.run(
        input(graph, {
          // `urgent` is omitted → abstain for that member; `topic` answered; `risk` answered.
          ask: async () => ({
            answers: {
              topic: { type: 'choice', choice: 'billing' },
              risk: {
                type: 'score',
                score: 0.9,
                probabilities: { 0: 0.1, 1: 0.9 },
              },
            },
          }),
        }),
      ),
    );
    // The absent `urgent` member routed its composite abstain (priority 0), which wins the terminal cut.
    expect(result.text).toBe('group failed');
    const routeIds = (result.providerMetadata?.graphPath as Array<{ routeId?: string }>).filter((entry) => entry.routeId).map((entry) => entry.routeId);
    expect(routeIds).toEqual(['urgent_abstain']);
    // The absent member was recorded as an abstain answer for exactly that member.
    const urgentAnswer = (
      result.providerMetadata?.graphPath as Array<{
        answer?: { memberId?: string; kind?: string };
      }>
    ).find((entry) => entry.answer && (entry.answer as { memberId?: string }).memberId === 'urgent');
    expect(urgentAnswer?.answer).toMatchObject({
      memberId: 'urgent',
      kind: 'abstain',
    });
  });

  it('routes the group-level error terminal when the whole response fails to decode', async () => {
    const { result } = await collect(
      engine.run(
        input(groupTriageGraph(), {
          // A malformed answers container (not an object) makes decodeMany throw for the whole group.
          ask: async () => ({ answers: 'broken' }),
        }),
      ),
    );
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('group failed');
  });

  it('respects the provider-call budget for a group (a single group costs one call)', async () => {
    const graph = { ...groupTriageGraph(), maxProviderCalls: 0 };
    const { result } = await collect(engine.run(input(graph)));
    expect(result.finishReason).toBe('provider_call_limit');
  });

  it('preserves the preset run unchanged (retrocompat: no group means identical behavior)', async () => {
    const { result } = await collect(engine.run(input(preset())));
    expect(result.finishReason).toBe('blocked');
    expect(result.text).toBe('Não foi possível atender ao pedido com as Tools disponíveis.');
  });
});

// --- Phase 2: Decision Card runtime (graphDecision + tool plan executor), isolated ---
describe('Decision Card runtime (Phase 2)', () => {
  const decisionGraph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 11,
    entryNodeId: 'decide',
    maxSteps: 8,
    maxProviderCalls: 4,
    nodes: [
      {
        id: 'decide',
        kind: 'decision',
        enabled: true,
        order: 0,
        questions: [
          { id: 'urgent', kind: 'noul', prompt: 'Urgent?', threshold: 0.8 },
          {
            id: 'risk',
            kind: 'score',
            prompt: 'Risk?',
            legend: [
              { id: 'low', label: 'Low', value: 0 },
              { id: 'high', label: 'High', value: 1 },
            ],
            ranges: [{ id: 'lo', minimum: 0, maximum: 1 }],
          },
          {
            id: 'pick',
            kind: 'choice',
            prompt: 'Which tool?',
            options: [],
            sources: ['authorized_tools'],
          },
        ],
      },
    ],
    edges: [],
  });
  const decisionNode = () => decisionGraph().nodes[0] as Extract<DecisionGraphV1['nodes'][number], { kind: 'decision' }>;

  const input = (graph: DecisionGraphV1, overrides: Partial<RunInput> = {}): RunInput => ({
    model: 'jev-latest',
    userMessages: ['Do it'],
    defaultResponses: [],
    graph,
    resolveTools: async () => ({}),
    choice: async () => ({}),
    ...overrides,
  });

  // Drains a `decisionPlans` generator, collecting emitted chunks and the returned value.
  const drainPlans = async (gen: ReturnType<SystemOneEngineAdapter['decisionPlans']>) => {
    const chunks = [];
    let next = await gen.next();
    while (!next.done) {
      chunks.push(next.value);
      next = await gen.next();
    }
    return { chunks, value: next.value };
  };

  it('asks ALL questions in ONE provider call and injects tool candidates for a choice question', async () => {
    const requests: DecisionRequest[] = [];
    const result = await engine.decisionAnswers(
      input(decisionGraph(), {
        resolveTools: async () => ({ deploy: { description: 'Deploy it', inputSchema: noArgs, execute: () => 'ok' } }),
        ask: async (request) => {
          requests.push(request);
          return {
            answers: {
              urgent: { type: 'noul', noul: 0.9 },
              risk: { type: 'score', score: 0.4, probabilities: { 0: 0.6, 1: 0.4 } },
              pick: { type: 'choice', choice: 'tool:deploy', confidence: 0.9 },
            },
          };
        },
      }),
      decisionGraph(),
      decisionNode(),
      [],
    );
    // Exactly one provider call carried all three questions.
    expect(requests).toHaveLength(1);
    expect(Object.keys(requests[0]!.questions).sort()).toEqual(['pick', 'risk', 'urgent']);
    // The choice question was offered the authorized tool as a dynamic candidate.
    expect((requests[0]!.questions.pick as { criteria: Record<string, string> }).criteria['tool:deploy']).toBe('Deploy it');
    expect(result).toEqual({
      kind: 'answers',
      answers: {
        urgent: { kind: 'noul', probabilityTrue: 0.9 },
        risk: { kind: 'score', expected: 0.4, probabilities: { 0: 0.6, 1: 0.4 } },
        pick: { kind: 'choice', selectedId: 'tool:deploy', confidence: 0.9 },
      },
    });
  });

  it('bumps the provider budget by exactly +1 and finishes on provider_call_limit', async () => {
    let calls = 0;
    const overBudget = { ...decisionGraph(), maxProviderCalls: 0 };
    const result = await engine.decisionAnswers(
      input(overBudget, {
        ask: async () => {
          calls += 1;
          return { answers: {} };
        },
      }),
      overBudget,
      decisionNode(),
      [],
    );
    expect(result).toEqual({ kind: 'finished', reason: 'provider_call_limit' });
    expect(calls).toBe(0);
  });

  it('routes the decision error path when the whole response fails to decode', async () => {
    const result = await engine.decisionAnswers(
      input(decisionGraph(), {
        resolveTools: async () => ({ deploy: { description: 'Deploy', inputSchema: noArgs, execute: () => 'ok' } }),
        ask: async () => ({ answers: 'broken' }),
      }),
      decisionGraph(),
      decisionNode(),
      [],
    );
    expect(result).toEqual({ kind: 'error' });
  });

  it('propagates a transport failure (aborts the run) instead of hiding it as an error', async () => {
    await expect(
      engine.decisionAnswers(
        input(decisionGraph(), {
          resolveTools: async () => ({ deploy: { description: 'Deploy', inputSchema: noArgs, execute: () => 'ok' } }),
          ask: async () => {
            throw new Error('ECONNREFUSED');
          },
        }),
        decisionGraph(),
        decisionNode(),
        [],
      ),
    ).rejects.toThrow('ECONNREFUSED');
  });

  it('executes a gated tool plan, composing arguments from multiple answer sources', async () => {
    const captured: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const node = {
      ...decisionNode(),
      assembly: {
        toolPlans: [
          {
            id: 'ship',
            // Tool chosen by the `pick` choice question (tool:deploy).
            toolRef: { kind: 'fromQuestion' as const, questionId: 'pick' },
            arguments: {
              env: { kind: 'fixed' as const, value: 'prod' },
              target: { kind: 'fromQuestionChoice' as const, questionId: 'pick' },
              severity: { kind: 'fromQuestionScore' as const, questionId: 'risk' },
            },
            when: [{ questionId: 'urgent', kind: 'noulAtLeast' as const, threshold: 0.8 }],
          },
        ],
      },
    };
    const answers = {
      urgent: { kind: 'noul' as const, probabilityTrue: 0.95 },
      risk: { kind: 'score' as const, expected: 2, probabilities: { 0: 0.2, 2: 0.8 } },
      pick: { kind: 'choice' as const, selectedId: 'tool:deploy' },
    };
    const { chunks, value } = await drainPlans(
      engine.decisionPlans(
        input(decisionGraph(), {
          resolveTools: async () => ({
            deploy: {
              description: 'Deploy',
              inputSchema: noArgs,
              execute: (args: Record<string, unknown>) => {
                captured.push({ tool: 'deploy', args });
                return 'shipped';
              },
            },
          }),
        }),
        node,
        answers,
        [],
        new Set(),
      ),
    );
    // The tool resolved from the choice answer; each argument came from a different source.
    expect(captured).toEqual([{ tool: 'deploy', args: { env: 'prod', target: 'tool:deploy', severity: 2 } }]);
    expect(chunks.some((chunk) => chunk.type === 'tool-call')).toBe(true);
    expect(chunks.some((chunk) => chunk.type === 'tool-result')).toBe(true);
    expect(value.plans).toEqual([{ kind: 'effect', planId: 'ship', signalKind: 'tool_success' }]);
    expect(value.route).toBeNull();
  });

  it('skips a plan whose gate fails and reports the winning route by precedence', async () => {
    let ran = 0;
    const node = {
      ...decisionNode(),
      assembly: {
        routes: [
          { id: 'escalate', when: [{ questionId: 'urgent', kind: 'noulAtLeast' as const, threshold: 0.9 }], to: 'escalateEnd' },
          { id: 'auto', when: [{ questionId: 'risk', kind: 'scoreAtLeast' as const, level: 0 }], to: 'autoEnd' },
        ],
        toolPlans: [
          {
            id: 'never',
            toolRef: { kind: 'fixed' as const, toolId: 'deploy' },
            arguments: {},
            when: [{ questionId: 'urgent', kind: 'noulAtLeast' as const, threshold: 0.9 }],
          },
        ],
      },
    };
    const { value } = await drainPlans(
      engine.decisionPlans(
        input(decisionGraph(), {
          resolveTools: async () => ({ deploy: { inputSchema: noArgs, execute: () => (ran += 1) } }),
        }),
        node,
        { urgent: { kind: 'noul', probabilityTrue: 0.5 }, risk: { kind: 'score', expected: 1, probabilities: { 0: 0.5, 1: 0.5 } } },
        [],
        new Set(),
      ),
    );
    expect(ran).toBe(0);
    expect(value.plans).toEqual([]);
    // `escalate` gate fails (urgent 0.5 < 0.9); `auto` matches (risk 1 >= 0) and wins.
    expect(value.route).toEqual({ id: 'auto' });
  });

  it('reports an unavailable reference (no execution) when a fromQuestion tool was not selected', async () => {
    const node = {
      ...decisionNode(),
      assembly: {
        toolPlans: [{ id: 'ship', toolRef: { kind: 'fromQuestion' as const, questionId: 'pick' }, arguments: {} }],
      },
    };
    const { chunks, value } = await drainPlans(
      engine.decisionPlans(
        input(decisionGraph(), { resolveTools: async () => ({ deploy: { inputSchema: noArgs, execute: () => 'ok' } }) }),
        node,
        // `pick` abstained → no tool selected.
        { pick: { kind: 'abstain' } },
        [],
        new Set(),
      ),
    );
    expect(chunks.some((chunk) => chunk.type === 'tool-call')).toBe(false);
    expect(value.plans).toEqual([{ kind: 'finished', planId: 'ship', reason: 'unavailable_reference', metadata: { code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE' } }]);
  });

  it('resolves a fromPriorResult argument from the latest successful object observation', async () => {
    const captured: Array<Record<string, unknown>> = [];
    const node = {
      ...decisionNode(),
      assembly: {
        toolPlans: [
          {
            id: 'apply',
            toolRef: { kind: 'fixed' as const, toolId: 'apply' },
            arguments: { payload: { kind: 'fromPriorResult' as const } },
          },
        ],
      },
    };
    const { value } = await drainPlans(
      engine.decisionPlans(
        input(decisionGraph(), {
          resolveTools: async () => ({
            apply: {
              inputSchema: noArgs,
              execute: (args: Record<string, unknown>) => {
                captured.push(args);
                return 'applied';
              },
            },
          }),
        }),
        node,
        {},
        [{ toolCallId: 't1', toolName: 'fetch', ok: true, result: { key: 'v' } }],
        new Set(),
      ),
    );
    expect(captured).toEqual([{ payload: { key: 'v' } }]);
    expect(value.plans).toEqual([{ kind: 'effect', planId: 'apply', signalKind: 'tool_success' }]);
  });
});

describe('Decision Card runner fan-out (Phase 3)', () => {
  // Decision with a route (auto/escalate) AND a tool plan; both success and error edges wired.
  const graph = (): DecisionGraphV1 => ({
    version: 1,
    revision: 12,
    entryNodeId: 'decide',
    maxSteps: 8,
    maxProviderCalls: 4,
    nodes: [
      {
        id: 'decide',
        kind: 'decision',
        enabled: true,
        order: 0,
        questions: [
          { id: 'urgent', kind: 'noul', prompt: 'Urgent?', threshold: 0.8 },
          { id: 'pick', kind: 'choice', prompt: 'Which tool?', options: [], sources: ['authorized_tools'] },
        ],
        assembly: {
          routes: [{ id: 'escalate', when: [{ questionId: 'urgent', kind: 'noulAtLeast', threshold: 0.9 }], to: 'escalateEnd' }],
          toolPlans: [
            {
              id: 'ship',
              toolRef: { kind: 'fromQuestion', questionId: 'pick' },
              arguments: { env: { kind: 'fixed', value: 'prod' } },
              when: [{ questionId: 'urgent', kind: 'noulAtLeast', threshold: 0.8 }],
            },
          ],
        },
      },
      { id: 'escalateEnd', kind: 'terminal', result: 'blocked', reason: 'Escalated' },
      // Terminates the run right after a successful plan; the tool-result chunk was already emitted.
      { id: 'deliver', kind: 'terminal', result: 'completed', reason: 'Shipped' },
    ],
    edges: [
      { id: 'to_escalate', from: 'decide', port: 'route:escalate', to: 'escalateEnd', priority: 0, enabled: true },
      { id: 'ship_ok', from: 'decide', port: 'plan:ship:success', to: 'deliver', priority: 5, enabled: true },
    ],
  });

  it('routes the winning route to a terminal, cutting the plan effect by precedence', async () => {
    // urgent 0.95 ≥ 0.9 → both the `escalate` route AND the `ship` plan fire; the route
    // targets a terminal at priority 0, so the terminal cut drops the plan effect route.
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev',
        userMessages: ['ship it'],
        defaultResponses: [],
        graph: graph(),
        resolveTools: async () => ({ deploy: { description: 'Deploy', inputSchema: noArgs, execute: () => 'shipped' } }),
        ask: async () => ({
          answers: {
            urgent: { type: 'noul', noul: 0.95 },
            pick: { type: 'choice', choice: 'tool:deploy' },
          },
        }),
      }),
    );
    // The tool plan STILL executes (plans run before routing); the route just cuts its edge.
    expect(chunks.some((chunk) => chunk.type === 'tool-call')).toBe(true);
    expect(result.finishReason).toBe('blocked');
    const path = (result.providerMetadata as { graphPath: Array<Record<string, unknown>> }).graphPath;
    // The winning assembly route + the executed edge to the terminal are recorded.
    expect(path).toContainEqual({ nodeId: 'decide', kind: 'decision', routeId: 'escalate' });
    expect(path.some((entry) => entry.kind === 'route' && entry.routeId === 'to_escalate')).toBe(true);
    expect(path.some((entry) => entry.nodeId === 'escalateEnd' && entry.kind === 'terminal')).toBe(true);
  });

  it('routes a tool plan success to the next node when no route fires', async () => {
    // urgent 0.85 < 0.9 → the `escalate` route does NOT fire, but the `ship` plan gate
    // (≥ 0.8) passes, so plan:ship:success routes to `present`, which delivers the result.
    const { chunks, result } = await collect(
      engine.run({
        model: 'jev',
        userMessages: ['ship it'],
        defaultResponses: [],
        graph: graph(),
        resolveTools: async () => ({ deploy: { description: 'Deploy', inputSchema: noArgs, execute: () => 'shipped-result' } }),
        ask: async () => ({
          answers: {
            urgent: { type: 'noul', noul: 0.85 },
            pick: { type: 'choice', choice: 'tool:deploy' },
          },
        }),
      }),
    );
    expect(chunks.some((chunk) => chunk.type === 'tool-call')).toBe(true);
    expect(chunks.some((chunk) => chunk.type === 'tool-result')).toBe(true);
    expect(result.finishReason).toBe('stop');
    const path = (result.providerMetadata as { graphPath: Array<Record<string, unknown>> }).graphPath;
    // No winning route; the plan effect entry + its wired edge are recorded.
    expect(path.some((entry) => entry.kind === 'decision' && entry.routeId === 'escalate')).toBe(false);
    expect(path).toContainEqual({ nodeId: 'decide', kind: 'decision', effect: 'plan:ship:success' });
    expect(path.some((entry) => entry.kind === 'route' && entry.routeId === 'ship_ok')).toBe(true);
    expect(path.some((entry) => entry.nodeId === 'deliver' && entry.kind === 'terminal')).toBe(true);
    // Per-question answers are recorded safely (no prompt/probabilities leaked into the shape).
    expect(path).toContainEqual({ nodeId: 'decide', kind: 'decision', answer: { questionId: 'urgent', kind: 'noul', probabilityTrue: 0.85 } });
  });

  it('routes the decision-level error port when the whole response fails to decode', async () => {
    const decodeErrorGraph = graph();
    decodeErrorGraph.edges.push({ id: 'decide_err', from: 'decide', port: 'error', to: 'escalateEnd', priority: 9, enabled: true });
    const { result } = await collect(
      engine.run({
        model: 'jev',
        userMessages: ['ship it'],
        defaultResponses: [],
        graph: decodeErrorGraph,
        resolveTools: async () => ({ deploy: { description: 'Deploy', inputSchema: noArgs, execute: () => 'ok' } }),
        ask: async () => ({ answers: 'broken' }),
      }),
    );
    expect(result.finishReason).toBe('blocked');
    const path = (result.providerMetadata as { graphPath: Array<Record<string, unknown>> }).graphPath;
    expect(path).toContainEqual({ nodeId: 'decide', kind: 'decision', effect: 'SYSTEM_ONE_PROVIDER_ERROR' });
    expect(path.some((entry) => entry.kind === 'route' && entry.routeId === 'decide_err')).toBe(true);
  });
});
