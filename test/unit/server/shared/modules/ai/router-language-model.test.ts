import { describe, expect, it } from 'bun:test';
import type { LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { generateText, jsonSchema, stepCountIs, streamText, tool } from 'ai';
import { createRouterLanguageModel } from '@/server/shared/modules/ai/router-language-model';
import type { CustomModelRouterConfig } from '@/server/shared/types/custom-model-router';

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 2, text: 2, reasoning: 0 },
};
const config: CustomModelRouterConfig = {
  version: 1,
  candidates: [
    { type: 'model', id: 'a' },
    { type: 'model', id: 'b' },
  ],
  decisionModel: { type: 'model', id: 'd' },
  mode: 'select',
  timeoutMs: 100,
  decisionTimeoutMs: 100,
  maxOutputTokens: 128,
  criteria: 'Correctness and relevance',
};
function response(text: string): LanguageModelV3GenerateResult {
  return {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage,
    warnings: [],
  };
}
function model(run: (call: LanguageModelV3CallOptions) => Promise<LanguageModelV3GenerateResult> | LanguageModelV3GenerateResult): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'fixture',
    modelId: 'fixture',
    supportedUrls: {},
    doGenerate: run,
    doStream: () => {
      throw new Error('candidate streaming must remain private');
    },
  };
}
const prompt: LanguageModelV3CallOptions = {
  prompt: [{ role: 'user', content: [{ type: 'text', text: 'Question' }] }],
};
const decision = () => model(() => response('{"action":"select","candidateIds":["candidate-2"]}'));
const router = (overrides: Partial<Parameters<typeof createRouterLanguageModel>[0]> = {}) =>
  createRouterLanguageModel({
    id: 'r',
    name: 'Router',
    config,
    candidates: [
      { id: 'a', model: model(() => response('discard')) },
      { id: 'b', model: model(() => response('winner')) },
    ],
    decisionModel: decision(),
    ...overrides,
  });

describe('parallel router model', () => {
  it('starts candidates in parallel with identical context and includes discarded usage', async () => {
    let started = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const candidate = model(async (call) => {
      expect(call.prompt).toEqual(prompt.prompt);
      expect(call.maxOutputTokens).toBe(128);
      if (++started === 2) release();
      await gate;
      return response('answer');
    });
    const result = await router({
      candidates: [
        { id: 'a', model: candidate },
        { id: 'b', model: candidate },
      ],
    }).doGenerate(prompt);
    expect(started).toBe(2);
    expect(result.usage.inputTokens.total).toBe(30);
    expect(result.providerMetadata?.router.action).toBe('select');
  });
  it('never leaks discarded responses into the SDK stream', async () => {
    const output = streamText({
      model: router(),
      prompt: 'question',
      maxRetries: 0,
    });
    expect(await output.text).toBe('winner');
  });
  it('still asks the decision model when only one candidate succeeds', async () => {
    let decisions = 0;
    const result = await router({
      candidates: [
        {
          id: 'a',
          model: model(() => {
            throw new Error('offline');
          }),
        },
        { id: 'b', model: model(() => response('winner')) },
      ],
      decisionModel: model(() => {
        decisions++;
        return response('{"action":"select","candidateIds":["candidate-2"]}');
      }),
    }).doGenerate(prompt);
    expect(decisions).toBe(1);
    expect(result.content).toEqual(response('winner').content);
    expect(result.usage.inputTokens.total).toBeUndefined();
  });
  it('bounds a hung candidate even if its provider ignores cancellation', async () => {
    const started = Date.now();
    const result = await router({
      candidates: [
        { id: 'a', model: model(() => new Promise(() => {})) },
        { id: 'b', model: model(() => response('winner')) },
      ],
    }).doGenerate(prompt);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(result.content).toEqual(response('winner').content);
  });
  it('fails when all candidates fail without asking the decision model', async () => {
    let decisions = 0;
    await expect(
      router({
        candidates: [
          {
            id: 'a',
            model: model(() => {
              throw new Error('offline');
            }),
          },
        ],
        choose: async () => {
          decisions++;
          return { action: 'select', candidateIds: ['candidate-1'] };
        },
      }).doGenerate(prompt),
    ).rejects.toThrow('ROUTER_NO_CANDIDATE_RESPONSE');
    expect(decisions).toBe(0);
  });
  it('fails closed for unknown choices, duplicates, wrong mode and decision timeouts', async () => {
    for (const value of [
      { action: 'select', candidateIds: ['missing'] },
      { action: 'select', candidateIds: ['candidate-1', 'candidate-1'] },
      { action: 'synthesize', candidateIds: ['candidate-1'] },
    ])
      await expect(
        router({
          decisionModel: model(() => response(JSON.stringify(value))),
        }).doGenerate(prompt),
      ).rejects.toThrow('ROUTER_DECISION_INVALID');
    await expect(router({ decisionModel: model(() => new Promise(() => {})) }).doGenerate(prompt)).rejects.toThrow('ROUTER_TIMEOUT');
  });
  it('cancels the entire request without selecting a completed draft', async () => {
    const controller = new AbortController();
    const pending = router({
      candidates: [{ id: 'a', model: model(() => new Promise(() => {})) }],
    }).doGenerate({ ...prompt, abortSignal: controller.signal });
    controller.abort(new Error('stopped'));
    await expect(pending).rejects.toThrow('stopped');
  });
  it('allows a closed System 1 decision and invokes synthesis only when selected', async () => {
    let decisions = 0;
    const result = await router({
      config: { ...config, mode: 'auto' },
      choose: async (state) => {
        decisions++;
        expect(state.candidates).toHaveLength(2);
        return {
          action: 'synthesize',
          candidateIds: ['candidate-1', 'candidate-2'],
        };
      },
      synthesisModel: model((call) => {
        expect(call.tools).toBeUndefined();
        expect(JSON.stringify(call.prompt)).toContain('discard');
        return response('combined');
      }),
    }).doGenerate(prompt);
    expect(decisions).toBe(1);
    expect(result.content).toEqual(response('combined').content);
  });
  it('executes only the selected function proposal and routes again after the tool result', async () => {
    let decisions = 0;
    const executed: string[] = [];
    const candidate = (label: string) =>
      model((call) =>
        call.prompt.some((item) => item.role === 'tool')
          ? response(`final ${label}`)
          : {
              ...response(''),
              content: [
                {
                  type: 'tool-call',
                  toolCallId: `call-${label}`,
                  toolName: 'echo',
                  input: JSON.stringify({ text: label }),
                },
              ],
              finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            },
      );
    const sdk = await generateText({
      model: router({
        candidates: [
          { id: 'a', model: candidate('a') },
          { id: 'b', model: candidate('b') },
        ],
        decisionModel: model(() => {
          decisions++;
          return response('{"action":"select","candidateIds":["candidate-2"]}');
        }),
      }),
      prompt: 'echo',
      maxRetries: 0,
      stopWhen: stepCountIs(3),
      tools: {
        echo: tool({
          inputSchema: jsonSchema<{ text: string }>({
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
          }),
          execute: async ({ text }) => {
            executed.push(text);
            return text;
          },
        }),
      },
    });
    expect(executed).toEqual(['b']);
    expect(decisions).toBe(2);
    expect(sdk.text).toBe('final b');
  });
  it('blocks server-executed tools before any candidate request', async () => {
    await expect(
      router().doGenerate({
        ...prompt,
        tools: [{ type: 'provider', id: 'x.y', name: 'remote', args: {} }],
      }),
    ).rejects.toThrow('ROUTER_PROVIDER_TOOLS_UNSUPPORTED');
  });
  it('does not synthesize tool calls or release a truncated candidate', async () => {
    await expect(
      router({
        candidates: [
          {
            id: 'a',
            model: model(() => ({
              ...response('partial'),
              finishReason: { unified: 'length', raw: 'length' },
            })),
          },
        ],
      }).doGenerate(prompt),
    ).rejects.toThrow('ROUTER_NO_CANDIDATE_RESPONSE');
  });
  it('streams synthesis after the decision without exposing candidate drafts', async () => {
    let decisionCompleted = false;
    const synthesis = model(() => {
      throw new Error('Synthesis should stream');
    });
    synthesis.doStream = async () => ({
      stream: new ReadableStream({
        start(controller) {
          expect(decisionCompleted).toBe(true);
          controller.enqueue({ type: 'text-start', id: 'synthesis' });
          controller.enqueue({
            type: 'text-delta',
            id: 'synthesis',
            delta: 'new answer',
          });
          controller.enqueue({ type: 'text-end', id: 'synthesis' });
          controller.enqueue({
            type: 'finish',
            usage,
            finishReason: { unified: 'stop', raw: 'stop' },
          });
          controller.close();
        },
      }),
    });
    const output = streamText({
      model: router({
        config: { ...config, mode: 'synthesize' },
        synthesisModel: synthesis,
        choose: async () => {
          decisionCompleted = true;
          return {
            action: 'synthesize',
            candidateIds: ['candidate-1', 'candidate-2'],
          };
        },
      }),
      prompt: 'question',
      maxRetries: 0,
    });
    expect(await output.text).toBe('new answer');
  });
  it('selects tools even in synthesis mode and synthesizes only the final prose', async () => {
    let asked = false;
    const candidate = model(() => ({
      ...response(''),
      content: [{ type: 'tool-call', toolCallId: 'id', toolName: 'read', input: '{}' }],
      finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    }));
    const result = await router({
      config: { ...config, mode: 'synthesize' },
      candidates: [{ id: 'a', model: candidate }],
      choose: async (state) => {
        asked = true;
        expect(state.mode).toBe('select');
        return { action: 'select', candidateIds: ['candidate-1'] };
      },
    }).doGenerate(prompt);
    expect(asked).toBe(true);
    expect(result.content[0].type).toBe('tool-call');
  });
});

it('local capacity failure in one Router candidate stops before decision while ordinary provider failure can recover', async () => {
  for (const local of [true, false]) {
    let decisions = 0;
    const failure = new Error(local ? 'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED' : 'ordinary provider unavailable');
    const subject = router({
      candidates: [
        {
          id: 'a',
          model: model(() => {
            throw failure;
          }),
        },
        { id: 'b', model: model(() => response('winner')) },
      ],
      choose: async () => {
        decisions++;
        return { action: 'select', candidateIds: ['candidate-2'] };
      },
    });
    if (local) await expect(subject.doGenerate(prompt)).rejects.toBe(failure);
    else expect((await subject.doGenerate(prompt)).content).toEqual([{ type: 'text', text: 'winner' }]);
    expect(decisions).toBe(local ? 0 : 1);
  }
});
