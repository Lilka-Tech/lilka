import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  type GeminiGenerateRequest,
  type GeminiGenerateResponse,
  type GeminiProtocolBridge,
  normalizeGeminiContents,
  sanitizeGeminiSchema,
  startGeminiProtocolBridge,
} from '../../benchmarks/adapters/gemini-protocol-bridge';
import {
  buildHarnessInvocation,
  type HardSuiteModule,
  type HardSuiteTaskSpec,
  type HardSuiteVerification,
  isLilkaHarness,
  LILKA_OUTER_TIMEOUT_GRACE_MS,
  loadHardSuite,
  parseRunnerConfig,
  resolveOuterTimeoutMs,
  verifyTaskLocal,
} from '../../benchmarks/adapters/multi-harness-runner';

interface CapturedCall {
  url: string;
  body: GeminiGenerateRequest;
}

function createMockGeminiFetch(responses: Array<GeminiGenerateResponse | { status: number; body: string }>) {
  const captured: CapturedCall[] = [];
  let cursor = 0;

  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const body = init?.body ? (JSON.parse(String(init.body)) as GeminiGenerateRequest) : ({ contents: [] } as GeminiGenerateRequest);
    captured.push({ url, body });

    const next = responses[Math.min(cursor, responses.length - 1)];
    cursor += 1;
    if ('status' in next && typeof next.status === 'number') {
      return new Response(next.body, { status: next.status, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify(next), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  return { fetchImpl, captured };
}

function parseSseEvents(raw: string): Array<{ event?: string; data: string }> {
  const blocks = raw.split('\n\n').filter((chunk) => chunk.trim().length > 0);
  return blocks.map((block) => {
    const lines = block.split('\n');
    let event: string | undefined;
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    return { event, data: dataLines.join('\n') };
  });
}

describe('gemini-protocol-bridge', () => {
  let activeBridge: GeminiProtocolBridge | null = null;

  afterEach(() => {
    activeBridge?.close();
    activeBridge = null;
  });

  test('sanitizes JSON schemas and normalizes Gemini turn alternation', () => {
    const sanitized = sanitizeGeminiSchema({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      additionalProperties: false,
      title: 'IgnoredTitle',
      properties: {
        path: { anyOf: [{ type: 'string', format: 'uri' }, { type: 'null' }], description: 'File path' },
        tags: { type: 'array' },
        mode: { type: ['string', 'null'], enum: ['fast', 'safe'] },
      },
      required: ['path', 'nonexistentField'],
    });

    expect(sanitized.$schema).toBeUndefined();
    expect(sanitized.additionalProperties).toBeUndefined();
    expect(sanitized.title).toBeUndefined();
    expect(sanitized.required).toEqual(['path']);

    const props = sanitized.properties as Record<string, Record<string, unknown>>;
    expect(props.path).toEqual({ type: 'string', nullable: true, description: 'File path' });
    expect(props.tags).toEqual({ type: 'array', items: { type: 'string' } });
    expect(props.mode).toEqual({ type: 'string', nullable: true, enum: ['fast', 'safe'] });

    const normalized = normalizeGeminiContents([
      { role: 'model', parts: [{ text: 'orphan model' }] },
      { role: 'user', parts: [{ text: 'u1' }] },
      { role: 'user', parts: [{ text: 'u2' }] },
      { role: 'model', parts: [] },
      { role: 'model', parts: [{ text: 'm1' }] },
    ]);

    expect(normalized.map((c) => c.role)).toEqual(['user', 'model', 'user', 'model']);
    expect(normalized[2].parts).toEqual([{ text: 'u1' }, { text: 'u2' }]);
  });

  test('forces target model, serves health/models, and never leaks apiKey on errors', async () => {
    const secretKey = 'AIzaSy-SUPER-SECRET-BENCH-KEY';
    const { fetchImpl, captured } = createMockGeminiFetch([
      { status: 429, body: `Quota exceeded at https://generativelanguage.googleapis.com/v1beta/models/x?key=${secretKey}` },
    ]);
    activeBridge = startGeminiProtocolBridge({
      apiKey: secretKey,
      forceModel: 'gemini-3-flash-preview',
      fetchImpl,
    });

    const healthRes = await fetch(`${activeBridge.url}/health`);
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true, model: 'gemini-3-flash-preview' });

    const modelsRes = await fetch(`${activeBridge.url}/v1/models`);
    expect(modelsRes.status).toBe(200);
    const modelsJson = (await modelsRes.json()) as { data: Array<{ id: string }> };
    expect(modelsJson.data[0].id).toBe('gemini-3-flash-preview');

    const errRes = await fetch(`${activeBridge.url}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    expect(errRes.status).toBe(429);
    const errBody = await errRes.text();
    expect(errBody).not.toContain(secretKey);
    expect(captured[0].url).toContain('/models/gemini-3-flash-preview:generateContent');

    const stats = activeBridge.getStats();
    expect(stats.requestCount).toBe(1);
    expect(stats.errorCount).toBe(1);
    expect(stats.errors[0]).not.toContain(secretKey);
    expect(stats.errors[0]).toContain('key=[REDACTED]');
  });

  test('handles Anthropic /v1/messages multi-turn tool_use with thoughtSignature preservation, streaming SSE, and count_tokens', async () => {
    const { fetchImpl, captured } = createMockGeminiFetch([
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              role: 'model',
              parts: [
                { thought: true, text: 'Need to read file first', thoughtSignature: 'sig-anthropic-turn-1' },
                { text: 'Reading package.json.' },
                { functionCall: { name: 'read_file', args: { path: 'package.json' } } },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 1200,
          cachedContentTokenCount: 200,
          candidatesTokenCount: 150,
          thoughtsTokenCount: 300,
        },
      },
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              role: 'model',
              parts: [{ text: 'All done.' }],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 1800,
          cachedContentTokenCount: 900,
          candidatesTokenCount: 80,
          thoughtsTokenCount: 40,
        },
      },
    ]);

    activeBridge = startGeminiProtocolBridge({
      apiKey: 'test-key',
      forceModel: 'gemini-3-flash-preview',
      fetchImpl,
    });

    // count_tokens never hits upstream
    const countRes = await fetch(`${activeBridge.url}/v1/messages/count_tokens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'claude-sonnet-4-5', messages: [{ role: 'user', content: 'hello world' }] }),
    });
    expect(countRes.status).toBe(200);
    expect(((await countRes.json()) as { input_tokens: number }).input_tokens).toBeGreaterThan(0);
    expect(captured.length).toBe(0);

    // Turn 1: Streaming Anthropic request with tools
    const turn1Res = await fetch(`${activeBridge.url}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-5',
        max_tokens: 4096,
        stream: true,
        system: [{ type: 'text', text: 'You are an expert coder.' }],
        tools: [
          {
            name: 'read_file',
            description: 'Read a file',
            input_schema: {
              $schema: 'http://json-schema.org/draft-07/schema#',
              type: 'object',
              additionalProperties: false,
              properties: { path: { type: 'string' } },
              required: ['path'],
            },
          },
        ],
        messages: [{ role: 'user', content: 'Inspect package.json' }],
      }),
    });
    expect(turn1Res.status).toBe(200);
    const events = parseSseEvents(await turn1Res.text());
    const eventNames = events.map((e) => e.event);
    expect(eventNames).toContain('message_start');
    expect(eventNames).toContain('content_block_start');
    expect(eventNames).toContain('content_block_delta');
    expect(eventNames).toContain('content_block_stop');
    expect(eventNames).toContain('message_delta');
    expect(eventNames[eventNames.length - 1]).toBe('message_stop');

    const toolStart = events
      .filter((e) => e.event === 'content_block_start')
      .map((e) => JSON.parse(e.data) as { content_block: { type: string; id?: string; name?: string } })
      .find((payload) => payload.content_block.type === 'tool_use');
    expect(toolStart?.content_block.name).toBe('read_file');
    const toolUseId = toolStart?.content_block.id ?? '';
    expect(toolUseId.startsWith('toolu_')).toBe(true);

    const msgDelta = JSON.parse(events.find((e) => e.event === 'message_delta')?.data ?? '{}') as {
      delta: { stop_reason: string };
      usage: { output_tokens: number };
    };
    expect(msgDelta.delta.stop_reason).toBe('tool_use');
    expect(msgDelta.usage.output_tokens).toBe(450);

    // Turn 2: Non-streaming follow-up echoing tool_use + tool_result
    const turn2Res = await fetch(`${activeBridge.url}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-5',
        messages: [
          { role: 'user', content: 'Inspect package.json' },
          {
            role: 'assistant',
            content: [
              { type: 'text', text: 'Reading package.json.' },
              { type: 'tool_use', id: toolUseId, name: 'read_file', input: { path: 'package.json' } },
            ],
          },
          {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: toolUseId, content: '{"name":"demo"}' }],
          },
        ],
      }),
    });
    expect(turn2Res.status).toBe(200);
    const turn2Json = (await turn2Res.json()) as {
      stop_reason: string;
      content: Array<{ type: string; text?: string }>;
      usage: { input_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number; output_tokens: number };
    };
    expect(turn2Json.stop_reason).toBe('end_turn');
    expect(turn2Json.content).toEqual([{ type: 'text', text: 'All done.' }]);
    expect(turn2Json.usage).toEqual({
      input_tokens: 900,
      cache_read_input_tokens: 900,
      cache_creation_input_tokens: 0,
      output_tokens: 120,
    });

    // Verify Gemini Turn 2 received the preserved thoughtSignature and resolved functionResponse name!
    const geminiTurn2 = captured[1].body;
    const modelTurn = geminiTurn2.contents.find((c) => c.role === 'model');
    const fcPart = modelTurn?.parts.find((p) => p.functionCall);
    expect(fcPart?.thoughtSignature).toBe('sig-anthropic-turn-1');
    const frTurn = geminiTurn2.contents[geminiTurn2.contents.length - 1];
    expect(frTurn.parts[0].functionResponse?.name).toBe('read_file');

    // Verify ground-truth telemetry
    const stats = activeBridge.getStats();
    expect(stats.requestCount).toBe(2);
    expect(stats.errorCount).toBe(0);
    expect(stats.firstTurnInputTokens).toBe(1200);
    expect(stats.inputTokens).toBe(3000);
    expect(stats.cachedInputTokens).toBe(1100);
    expect(stats.outputTokens).toBe(570);
    expect(stats.reasoningTokens).toBe(340);
    expect(stats.toolCallCount).toBe(1);
    expect(stats.totalLlmMs).toBeGreaterThanOrEqual(0);
  });

  test('handles OpenAI /v1/responses streaming & non-streaming with thoughtSignature echo', async () => {
    const { fetchImpl, captured } = createMockGeminiFetch([
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              role: 'model',
              parts: [{ text: 'Running test suite.' }, { functionCall: { name: 'shell', args: { cmd: 'bun test' } }, thoughtSignature: 'sig-responses-fc-1' }],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 950,
          cachedContentTokenCount: 100,
          candidatesTokenCount: 70,
          thoughtsTokenCount: 130,
        },
      },
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: { role: 'model', parts: [{ text: 'Tests passed.' }] },
          },
        ],
        usageMetadata: {
          promptTokenCount: 1100,
          cachedContentTokenCount: 600,
          candidatesTokenCount: 30,
          thoughtsTokenCount: 20,
        },
      },
    ]);

    activeBridge = startGeminiProtocolBridge({
      apiKey: 'test-key',
      forceModel: 'gemini-3-flash-preview',
      fetchImpl,
    });

    // Turn 1: Streaming Responses API
    const res1 = await fetch(`${activeBridge.url}/v1/responses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-5',
        instructions: 'Follow repository invariants.',
        stream: true,
        tools: [
          {
            type: 'function',
            name: 'shell',
            description: 'Execute shell command',
            parameters: { type: 'object', properties: { cmd: { type: 'string' } }, required: ['cmd'], additionalProperties: false },
          },
        ],
        input: [{ type: 'message', role: 'user', content: 'Run tests' }],
      }),
    });
    expect(res1.status).toBe(200);
    const sse = parseSseEvents(await res1.text());
    const types = sse.map((e) => e.event);
    expect(types).toContain('response.created');
    expect(types).toContain('response.in_progress');
    expect(types).toContain('response.output_item.added');
    expect(types).toContain('response.content_part.added');
    expect(types).toContain('response.output_text.delta');
    expect(types).toContain('response.output_text.done');
    expect(types).toContain('response.content_part.done');
    expect(types).toContain('response.function_call_arguments.delta');
    expect(types).toContain('response.function_call_arguments.done');
    expect(types).toContain('response.output_item.done');
    expect(types[types.length - 1]).toBe('response.completed');

    const completed = JSON.parse(sse[sse.length - 1].data) as {
      response: {
        output: Array<{ type: string; call_id?: string; name?: string; arguments?: string }>;
        usage: { input_tokens: number; input_tokens_details: { cached_tokens: number }; output_tokens_details: { reasoning_tokens: number } };
      };
    };
    const fcItem = completed.response.output.find((item) => item.type === 'function_call');
    expect(fcItem?.name).toBe('shell');
    expect(fcItem?.arguments).toBe('{"cmd":"bun test"}');
    expect(completed.response.usage.input_tokens_details.cached_tokens).toBe(100);
    expect(completed.response.usage.output_tokens_details.reasoning_tokens).toBe(130);

    // Turn 2: Non-streaming follow-up with function_call + function_call_output
    const res2 = await fetch(`${activeBridge.url}/v1/responses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-5',
        instructions: 'Follow repository invariants.',
        input: [
          { type: 'message', role: 'user', content: 'Run tests' },
          { type: 'function_call', call_id: fcItem?.call_id, name: 'shell', arguments: '{"cmd":"bun test"}' },
          { type: 'function_call_output', call_id: fcItem?.call_id, output: '3 pass, 0 fail' },
        ],
      }),
    });
    expect(res2.status).toBe(200);
    const json2 = (await res2.json()) as { output_text: string };
    expect(json2.output_text).toBe('Tests passed.');

    // Verify thoughtSignature echoed in turn 2 upstream request
    const turn2Model = captured[1].body.contents.find((c) => c.role === 'model');
    expect(turn2Model?.parts[0].thoughtSignature).toBe('sig-responses-fc-1');
    const turn2FnResp = captured[1].body.contents[captured[1].body.contents.length - 1];
    expect(turn2FnResp.parts[0].functionResponse?.name).toBe('shell');
  });

  test('handles OpenAI /v1/chat/completions streaming & non-streaming with thoughtSignature echo and stats reset', async () => {
    const { fetchImpl, captured } = createMockGeminiFetch([
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              role: 'model',
              parts: [{ functionCall: { name: 'edit_file', args: { file: 'a.ts' } }, thoughtSignature: 'sig-chat-1' }],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 500,
          cachedContentTokenCount: 50,
          candidatesTokenCount: 40,
          thoughtsTokenCount: 60,
        },
      },
      {
        candidates: [
          {
            finishReason: 'STOP',
            content: { role: 'model', parts: [{ text: 'Updated a.ts.' }] },
          },
        ],
        usageMetadata: {
          promptTokenCount: 650,
          cachedContentTokenCount: 300,
          candidatesTokenCount: 25,
          thoughtsTokenCount: 15,
        },
      },
    ]);

    activeBridge = startGeminiProtocolBridge({
      apiKey: 'test-key',
      forceModel: 'gemini-3-flash-preview',
      fetchImpl,
    });

    // Turn 1: Streaming chat completions
    const res1 = await fetch(`${activeBridge.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'bench/gemini-3-flash-preview',
        stream: true,
        messages: [
          { role: 'system', content: 'Be concise.' },
          { role: 'user', content: 'Update a.ts' },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'edit_file',
              parameters: { type: 'object', properties: { file: { type: 'string' } }, required: ['file'] },
            },
          },
        ],
      }),
    });
    expect(res1.status).toBe(200);
    const rawSse = await res1.text();
    const events = parseSseEvents(rawSse);
    expect(events[events.length - 1].data).toBe('[DONE]');

    const jsonChunks = events.slice(0, -1).map((e) => JSON.parse(e.data) as Record<string, unknown>);
    const tcChunk = jsonChunks.find((chunk) => {
      const choices = chunk.choices as Array<{ delta?: { tool_calls?: unknown[] } }>;
      return Boolean(choices[0]?.delta?.tool_calls);
    });
    const toolCallId = (tcChunk?.choices as Array<{ delta: { tool_calls: Array<{ id: string }> } }>)[0].delta.tool_calls[0].id;
    expect(toolCallId.startsWith('call_')).toBe(true);

    const finalChunk = jsonChunks[jsonChunks.length - 1] as {
      choices: Array<{ finish_reason: string }>;
      usage: { prompt_tokens: number; completion_tokens: number };
    };
    expect(finalChunk.choices[0].finish_reason).toBe('tool_calls');
    expect(finalChunk.usage.prompt_tokens).toBe(500);
    expect(finalChunk.usage.completion_tokens).toBe(100);

    // Turn 2: Non-streaming chat completions with tool response
    const res2 = await fetch(`${activeBridge.url}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'bench/gemini-3-flash-preview',
        messages: [
          { role: 'system', content: 'Be concise.' },
          { role: 'user', content: 'Update a.ts' },
          {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: toolCallId, type: 'function', function: { name: 'edit_file', arguments: '{"file":"a.ts"}' } }],
          },
          { role: 'tool', tool_call_id: toolCallId, content: 'ok' },
        ],
      }),
    });
    expect(res2.status).toBe(200);
    const json2 = (await res2.json()) as { choices: Array<{ message: { content: string }; finish_reason: string }> };
    expect(json2.choices[0].message.content).toBe('Updated a.ts.');
    expect(json2.choices[0].finish_reason).toBe('stop');

    // Verify thoughtSignature echoed in turn 2
    const turn2Model = captured[1].body.contents.find((c) => c.role === 'model');
    expect(turn2Model?.parts[0].thoughtSignature).toBe('sig-chat-1');
    expect(captured[1].body.contents[captured[1].body.contents.length - 1].parts[0].functionResponse?.name).toBe('edit_file');

    // Verify resetStats clears counters cleanly
    expect(activeBridge.getStats().requestCount).toBe(2);
    activeBridge.resetStats();
    const afterReset = activeBridge.getStats();
    expect(afterReset.requestCount).toBe(0);
    expect(afterReset.inputTokens).toBe(0);
    expect(afterReset.toolCallCount).toBe(0);
  });

  test('multi-harness-runner builds isolated invocations for lilka-meta and peers and parses cache flags', async () => {
    const cfg = parseRunnerConfig(['--harnesses', 'lilka-meta,claude-code,codex,opencode', '--max-tasks', '3'], {
      BENCH_MODEL: 'gemini-3-flash-preview',
      BENCH_REPORT_NAME: 'unit-test-report',
    });
    expect(cfg.harnesses).toEqual(['lilka-meta', 'claude-code', 'codex', 'opencode']);
    expect(cfg.maxTasks).toBe(3);
    expect(cfg.reportName).toBe('unit-test-report');
    expect(cfg.useBaselines).toBe(true);
    expect(cfg.forceRerun).toBe(false);

    const forceCfg = parseRunnerConfig(['--force-rerun'], {});
    expect(forceCfg.forceRerun).toBe(true);

    const noCacheCfg = parseRunnerConfig(['--no-cache', '--use-baselines', 'false'], {});
    expect(noCacheCfg.forceRerun).toBe(true);
    expect(noCacheCfg.useBaselines).toBe(false);

    const tmp = mkdtempSync(path.join(tmpdir(), 'bench-runner-test-'));
    try {
      const common = {
        model: 'gemini-3-flash-preview',
        apiKey: 'fake-key',
        bridgeUrl: 'http://127.0.0.1:43210',
        repoDir: path.join(tmp, 'repo'),
        harnessHome: path.join(tmp, 'home'),
        traceOutPath: path.join(tmp, 'trace.json'),
        timeoutMs: 120_000,
        prompt: 'Solve task 1',
      };

      const lilkaMeta = buildHarnessInvocation({ ...common, harness: 'lilka-meta', env: { BENCH_TOOL_DELIVERY: 'hybrid' } });
      expect(lilkaMeta.command).not.toContain('--skills-dir');
      expect(lilkaMeta.command).not.toContain('--tool-delivery');
      expect(lilkaMeta.command).toContain('--no-hooks');
      expect(lilkaMeta.env.GEMINI_API_KEY).toBe('fake-key');

      for (const removedVariant of [
        'lilka-base',
        'lilka-base-hybrid',
        'lilka-base-direct',
        'lilka-meta-hybrid',
        'lilka-meta-direct',
        'lilka-line',
        'lilka-line-hybrid',
        'lilka-line-direct',
      ]) {
        expect(isLilkaHarness(removedVariant)).toBe(false);
        expect(() => buildHarnessInvocation({ ...common, harness: removedVariant, env: {} })).toThrow(/Unsupported harness/);
      }

      const claude = buildHarnessInvocation({ ...common, harness: 'claude-code' });
      expect(claude.command[0]).toBe('claude');
      expect(claude.command).toContain('--dangerously-skip-permissions');
      expect(claude.env.ANTHROPIC_BASE_URL).toBe('http://127.0.0.1:43210');
      expect(claude.env.ANTHROPIC_API_KEY).toBe('bench-local-bridge');
      expect(claude.env.HOME).toBe(path.join(tmp, 'home', 'claude-home'));
      expect(claude.env.CLAUDE_CODE_USE_BEDROCK).toBeUndefined();

      const codex = buildHarnessInvocation({ ...common, harness: 'codex' });
      expect(codex.command.slice(0, 3)).toEqual(['bunx', '@openai/codex', 'exec']);
      expect(codex.command).toContain('model_providers.bench.wire_api="responses"');
      expect(codex.command).toContain('model_providers.bench.base_url="http://127.0.0.1:43210/v1"');
      expect(codex.env.CODEX_HOME).toBe(path.join(tmp, 'home', 'codex-home'));

      const opencode = buildHarnessInvocation({ ...common, harness: 'opencode' });
      expect(opencode.command.slice(0, 3)).toEqual(['opencode', 'run', '--standalone']);
      expect(opencode.command).toContain('bench/gemini-3-flash-preview');
      const ocConfig = JSON.parse(opencode.env.OPENCODE_CONFIG_CONTENT) as {
        provider: { bench: { npm: string; options: { baseURL: string } } };
      };
      expect(ocConfig.provider.bench.npm).toBe('@ai-sdk/openai-compatible');
      expect(ocConfig.provider.bench.options.baseURL).toBe('http://127.0.0.1:43210/v1');

      const suite = await loadHardSuite(path.resolve('test/benchmarks/suites/hard-stateful/suite.ts'));
      expect(suite.tasks.length).toBeGreaterThanOrEqual(6);
      expect(typeof suite.seedHardBaseRepo).toBe('function');
      expect(typeof suite.verifyHardTask).toBe('function');

      expect(LILKA_OUTER_TIMEOUT_GRACE_MS).toBe(30_000);
      expect(isLilkaHarness('lilka-meta')).toBe(true);
      expect(resolveOuterTimeoutMs('lilka-meta', 300_000)).toBe(330_000);
      expect(isLilkaHarness('claude-code')).toBe(false);
      expect(resolveOuterTimeoutMs('claude-code', 300_000)).toBe(300_000);
      expect(resolveOuterTimeoutMs('codex', 300_000)).toBe(300_000);
      expect(resolveOuterTimeoutMs('opencode', 300_000)).toBe(300_000);
      expect(resolveOuterTimeoutMs('dsh', 300_000)).toBe(300_000);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('verifyTaskLocal reuses cumulative verification on task 1 and runs task-local verification on tasks 2..N', async () => {
    const task1: HardSuiteTaskSpec = { id: 't1', step: 1, title: 'T1', prompt: 'p1', forbiddenPaths: [], hiddenTestCode: '' };
    const task2: HardSuiteTaskSpec = { id: 't2', step: 2, title: 'T2', prompt: 'p2', forbiddenPaths: [], hiddenTestCode: '' };
    const cumulativeFail: HardSuiteVerification = {
      passed: false,
      violations: ['hidden_tests_failed:t1'],
      failedInvariants: [],
      hiddenTestsPassed: 5,
      hiddenTestsFailed: 2,
    };
    const localPass: HardSuiteVerification = {
      passed: true,
      violations: [],
      failedInvariants: [],
      hiddenTestsPassed: 4,
      hiddenTestsFailed: 0,
    };

    const calls: Array<{ taskId: string; cumulativeIds: string[] }> = [];
    const mockSuite: HardSuiteModule = {
      suiteId: 'mock-suite',
      seedHardBaseRepo: () => undefined,
      tasks: [task1, task2],
      verifyHardTask: (_dir, task, cumulative) => {
        calls.push({ taskId: task.id, cumulativeIds: cumulative.map((item) => item.id) });
        return localPass;
      },
    };

    const step1Result = await verifyTaskLocal(mockSuite, '/tmp/repo', task1, [task1], cumulativeFail);
    expect(step1Result).toBe(cumulativeFail);
    expect(calls).toHaveLength(0);

    const step2Result = await verifyTaskLocal(mockSuite, '/tmp/repo', task2, [task1, task2], cumulativeFail);
    expect(step2Result).toEqual(localPass);
    expect(calls).toEqual([{ taskId: 't2', cumulativeIds: ['t2'] }]);
  });
});
