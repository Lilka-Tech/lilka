import { describe, expect, it } from 'bun:test';
import { PassThrough } from 'node:stream';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpSessionUpdateMapper, type AcpUsageCost, extractAcpUsageCost } from '@/server/lilka/messages/outbound/adapters/acp-session-update.mapper';
import { AcpStreamAdapter, extractAcpPromptUsage } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { QueryAiUsageUseCase } from '@/server/lilka/models/domain/use-cases/query-ai-usage.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

type WriteFn = (obj: unknown) => void;
type ScriptStep = (msg: any, write: WriteFn, ctx: Record<string, any>) => void | Promise<void>;

function createFakeAcpProcess(onLine: (line: string, write: WriteFn) => void | Promise<void>) {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let buffer = '';
  const write: WriteFn = (obj) => stdout.write(`${JSON.stringify(obj)}\n`);

  stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line.trim()) void onLine(line, write);
      idx = buffer.indexOf('\n');
    }
  });

  return { stdin, stdout, stderr, kill: () => {} };
}

function createScriptedAgent(steps: ScriptStep[]) {
  const received: any[] = [];
  const ctx: Record<string, any> = {};
  let index = 0;
  const process = createFakeAcpProcess(async (line, write) => {
    const msg = JSON.parse(line);
    received.push(msg);
    const step = steps[index];
    index += 1;
    if (step) await step(msg, write, ctx);
  });
  return { process, received, ctx };
}

function respondOk(): ScriptStep {
  return (msg, write) => write({ jsonrpc: '2.0', id: msg.id, result: {} });
}

function respondSessionNew(sessionId = 'sess-1', extra: Record<string, unknown> = {}): ScriptStep {
  return (msg, write) => write({ jsonrpc: '2.0', id: msg.id, result: { sessionId, ...extra } });
}

function createAgent(overrides: Record<string, any> = {}) {
  return {
    id: 'agent-1',
    type: AgentType.ACP,
    name: 'ACP Agent',
    description: 'External agent',
    systemPrompt: null,
    acpCommand: 'fake-acp-agent',
    acpArgs: null,
    acpEnv: null,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    injectSkillMarkdown: true,
    toolCallPermissions: [],
    ...overrides,
  } as any;
}

function createAdapter(process: unknown) {
  return new AcpStreamAdapter(
    { spawn: () => process } as any,
    new FileValidationService(createPinoLoggerMock() as any),
    { getSchema: () => null, execute: async () => ({}), listAll: () => [], has: () => false } as any,
    { get: () => undefined, getAll: () => ({}), register: () => undefined, unregister: () => undefined, values: () => [] } as any,
    { assertExecutableAllowed: () => undefined } as any,
    new AcpUserPromptCoordinator(),
    new StreamIdlePauseTracker(),
    createPinoLoggerMock() as any,
  );
}

async function drain<T>(gen: AsyncGenerator<any, T, unknown>): Promise<{ chunks: any[]; result: T }> {
  const chunks: any[] = [];
  let result!: T;
  while (true) {
    const next = await gen.next();
    if (next.done) {
      result = next.value;
      break;
    }
    chunks.push(next.value);
  }
  return { chunks, result };
}

describe('extractAcpUsageCost', () => {
  it('parses USD and omitted-currency cost payloads cleanly', () => {
    expect(extractAcpUsageCost({ cost: { amount: 0.042, currency: 'usd' } })).toEqual({ amount: 0.042, currency: 'USD' });
    expect(extractAcpUsageCost({ cost: { amount: 0.15 } })).toEqual({ amount: 0.15, currency: 'USD' });
    expect(extractAcpUsageCost({ cost: { amount: 0, currency: 'USD' } })).toEqual({ amount: 0, currency: 'USD' });
    expect(extractAcpUsageCost({ cost: { amount: 1.25, currency: 'eur' } })).toEqual({ amount: 1.25, currency: 'EUR' });
  });

  it('rejects missing, negative, or non-finite cost payloads', () => {
    expect(extractAcpUsageCost(null)).toBeNull();
    expect(extractAcpUsageCost({})).toBeNull();
    expect(extractAcpUsageCost({ cost: { amount: -0.01, currency: 'USD' } })).toBeNull();
    expect(extractAcpUsageCost({ cost: { amount: Number.NaN, currency: 'USD' } })).toBeNull();
    expect(extractAcpUsageCost({ cost: { amount: '0.05' } })).toBeNull();
  });

  it('keeps AcpSessionUpdateMapper context-usage chunks unchanged while surfacing cost via callback', () => {
    const observedCosts: AcpUsageCost[] = [];
    const mapper = new AcpSessionUpdateMapper(
      (value) => (typeof value === 'string' ? value : ''),
      undefined,
      (cost) => observedCosts.push(cost),
    );
    const chunks = mapper.map({
      sessionUpdate: 'usage_update',
      used: 12_000,
      size: 200_000,
      cost: { amount: 0.03, currency: 'USD' },
    });
    expect(chunks).toEqual([{ type: 'context-usage', usedTokens: 12_000, contextWindow: 200_000, source: 'acp' }]);
    expect(observedCosts).toEqual([{ amount: 0.03, currency: 'USD' }]);
  });
});

describe('extractAcpPromptUsage', () => {
  it('extracts camelCase usage fields, cached/thought tokens, and direct USD cost', () => {
    expect(
      extractAcpPromptUsage({
        stopReason: 'end_turn',
        usage: {
          inputTokens: 1_200,
          outputTokens: 350,
          totalTokens: 1_550,
          cachedReadTokens: 800,
          cachedWriteTokens: 200,
          thoughtTokens: 90,
        },
        cost: { amount: 0.0185, currency: 'USD' },
      }),
    ).toEqual({
      inputTokens: 1_200,
      outputTokens: 350,
      totalTokens: 1_550,
      cachedInputTokens: 800,
      cacheWriteTokens: 200,
      reasoningTokens: 90,
      costUsd: 0.0185,
    });
  });

  it('extracts snake_case usage fields, auto-sums totalTokens, and accepts omitted currency as USD', () => {
    expect(
      extractAcpPromptUsage({
        stopReason: 'end_turn',
        usage: {
          input_tokens: 640,
          output_tokens: 160,
          cached_read_tokens: 400,
          cached_write_tokens: 120,
          thought_tokens: 45,
        },
        cost: { amount: 0.009 },
      }),
    ).toEqual({
      inputTokens: 640,
      outputTokens: 160,
      totalTokens: 800,
      cachedInputTokens: 400,
      cacheWriteTokens: 120,
      reasoningTokens: 45,
      costUsd: 0.009,
    });
  });

  it('ignores non-USD currencies while preserving token metrics and returns null for empty results', () => {
    expect(
      extractAcpPromptUsage({
        usage: { inputTokens: 100, outputTokens: 25 },
        cost: { amount: 0.5, currency: 'EUR' },
      }),
    ).toEqual({
      inputTokens: 100,
      outputTokens: 25,
      totalTokens: 125,
    });
    expect(extractAcpPromptUsage({ stopReason: 'end_turn' })).toBeNull();
    expect(extractAcpPromptUsage({ usage: {} })).toBeNull();
    expect(extractAcpPromptUsage(null)).toBeNull();
  });
});

describe('AcpStreamAdapter usage telemetry', () => {
  it('captures exact session/prompt result.usage (camelCase) with cost and provenance', async () => {
    const { process } = createScriptedAgent([
      respondOk(),
      respondSessionNew('sess-claude-1', { models: { currentModelId: 'claude-sonnet-4-5' } }),
      (msg, write) => {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Fixed the issue.' } } },
        });
        write({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            stopReason: 'end_turn',
            usage: {
              inputTokens: 2_400,
              outputTokens: 420,
              totalTokens: 2_820,
              cachedReadTokens: 1_500,
              cachedWriteTokens: 300,
              thoughtTokens: 110,
            },
            cost: { amount: 0.024, currency: 'USD' },
          },
        });
      },
    ]);
    const adapter = createAdapter(process);
    const agent = createAgent({
      acpProvider: {
        id: 'prov-claude-acp',
        name: 'Claude Code',
        command: 'claude-code-acp',
        registryId: 'claude-code',
      },
    });

    const { result } = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'Fix the bug' }));

    expect(result.usage).toEqual({
      inputTokens: 2_400,
      outputTokens: 420,
      totalTokens: 2_820,
      cachedInputTokens: 1_500,
      cacheWriteTokens: 300,
      reasoningTokens: 110,
      tokenAccuracy: 'exact',
      costUsd: 0.024,
      costStatus: 'calculated',
      acpProviderId: 'prov-claude-acp',
      acpProviderName: 'Claude Code',
      acpRegistryId: 'claude-code',
      acpModel: 'claude-sonnet-4-5',
      acpSessionId: 'sess-claude-1',
    });
  });

  it('captures exact snake_case session/prompt result.usage and prefers agent.acpOptions.model', async () => {
    const { process } = createScriptedAgent([
      respondOk(),
      respondSessionNew('sess-codex-1', { models: { currentModelId: 'default-model' } }),
      (msg, write) => {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'All tests pass.' } } },
        });
        write({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            stopReason: 'end_turn',
            usage: {
              input_tokens: 900,
              output_tokens: 100,
              cached_read_tokens: 500,
              cached_write_tokens: 50,
              thought_tokens: 30,
            },
          },
        });
      },
    ]);
    const adapter = createAdapter(process);
    const agent = createAgent({
      acpOptions: { model: 'o3-pro' },
      acpProvider: { id: 'prov-codex', name: 'Codex CLI', command: 'codex-acp', registryId: 'codex' },
    });

    const { result } = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'Run tests' }));

    expect(result.usage).toMatchObject({
      inputTokens: 900,
      outputTokens: 100,
      totalTokens: 1_000,
      cachedInputTokens: 500,
      cacheWriteTokens: 50,
      reasoningTokens: 30,
      tokenAccuracy: 'exact',
      costStatus: 'unavailable',
      acpProviderId: 'prov-codex',
      acpProviderName: 'Codex CLI',
      acpRegistryId: 'codex',
      acpModel: 'o3-pro',
      acpSessionId: 'sess-codex-1',
    });
    expect(result.usage?.costUsd).toBeUndefined();
  });

  it('falls back to conservative estimated tokens without misusing usage_update.used context occupancy', async () => {
    const replyText = 'Here is a concise explanation of the module boundaries.';
    const { process, received } = createScriptedAgent([
      respondOk(),
      respondSessionNew('sess-kiro-1', {
        configOptions: [{ id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: 'claude-3-7-sonnet', options: [] }],
      }),
      (msg, write) => {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: replyText } } },
        });
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            update: {
              sessionUpdate: 'usage_update',
              used: 85_000,
              size: 200_000,
            },
          },
        });
        write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      },
    ]);
    const adapter = createAdapter(process);
    const agent = createAgent({
      acpProvider: { id: 'prov-kiro', name: 'Kiro', command: 'kiro-cli', registryId: 'kiro' },
    });

    const { result } = await drain(
      adapter.generateStream({
        agent,
        history: [],
        userPrompt: 'Explain the module boundaries',
        contextWindowCapTokens: 160_000,
      }),
    );

    const sentPromptText = received.find((m) => m.method === 'session/prompt').params.prompt[0].text as string;
    const expectedInput = Math.max(1, Math.ceil(sentPromptText.length / 4));
    const expectedOutput = Math.ceil(replyText.length / 4);

    expect(result.usage).toEqual({
      inputTokens: expectedInput,
      outputTokens: expectedOutput,
      totalTokens: expectedInput + expectedOutput,
      tokenAccuracy: 'estimated',
      costStatus: 'unavailable',
      contextWindow: 200_000,
      effectiveContextWindow: 160_000,
      acpProviderId: 'prov-kiro',
      acpProviderName: 'Kiro',
      acpRegistryId: 'kiro',
      acpModel: 'claude-3-7-sonnet',
      acpSessionId: 'sess-kiro-1',
    });
    expect(result.usage?.inputTokens).toBeLessThan(1_000);
    expect(result.usage?.inputTokens).not.toBe(85_000);
    expect(result.providerMetadata).toEqual({
      contextWindowSource: 'acp-usage-update',
      contextUsedTokens: 85_000,
      effectiveContextWindow: 160_000,
    });
  });

  it('tracks per-turn USD cost deltas from cumulative usage_update.cost on warm sessions', async () => {
    const { process } = createScriptedAgent([
      respondOk(),
      respondSessionNew('sess-warm-1'),
      (msg, write) => {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Turn 1' } } },
        });
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'usage_update', used: 5_000, size: 200_000, cost: { amount: 0.02, currency: 'USD' } } },
        });
        write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      },
      (msg, write) => {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Turn 2' } } },
        });
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'usage_update', used: 9_000, size: 200_000, cost: { amount: 0.055, currency: 'USD' } } },
        });
        write({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      },
    ]);
    const adapter = createAdapter(process);
    const agent = createAgent();
    const connection = await adapter.openConnection({ agent });
    try {
      const turn1 = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'first', connection, keepAlive: true }));
      const turn2 = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'second', connection, keepAlive: true }));

      expect(turn1.result.usage?.costStatus).toBe('calculated');
      expect(turn1.result.usage?.costUsd).toBe(0.02);
      expect(turn2.result.usage?.costStatus).toBe('calculated');
      expect(turn2.result.usage?.costUsd).toBe(0.035);
    } finally {
      await adapter.closeConnection(connection, { closeSession: false, killProcess: true });
    }
  });

  it('bounds provenance fields so serialized terminal payload stays strictly well under 1024 bytes', async () => {
    const oversizedSessionId = `session-${'s'.repeat(400)}`;
    const { process } = createScriptedAgent([
      respondOk(),
      respondSessionNew(oversizedSessionId),
      (msg, write) => {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } } },
        });
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'usage_update', used: 40_000, size: 200_000 } },
        });
        write({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            stopReason: 'end_turn',
            usage: {
              inputTokens: 123_456,
              outputTokens: 65_432,
              totalTokens: 188_888,
              cachedReadTokens: 90_000,
              cachedWriteTokens: 15_000,
              thoughtTokens: 4_500,
            },
            cost: { amount: 1.2345, currency: 'USD' },
          },
        });
      },
    ]);
    const adapter = createAdapter(process);
    const agent = createAgent({
      acpOptions: { model: `claude-${'🚀漢字'.repeat(100)}` },
      acpProvider: {
        id: '00000000-0000-0000-0000-000000000099',
        name: `Provider-${'🔥'.repeat(100)}`,
        command: 'claude-code-acp',
        registryId: `registry-${'r'.repeat(200)}`,
      },
    });

    const { result } = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'check budget' }));
    expect(result.usage).toBeDefined();

    const usage = result.usage!;
    expect(Buffer.byteLength(usage.acpProviderId ?? '', 'utf8')).toBeLessThanOrEqual(48);
    expect(Buffer.byteLength(usage.acpProviderName ?? '', 'utf8')).toBeLessThanOrEqual(64);
    expect(Buffer.byteLength(usage.acpRegistryId ?? '', 'utf8')).toBeLessThanOrEqual(48);
    expect(Buffer.byteLength(usage.acpModel ?? '', 'utf8')).toBeLessThanOrEqual(96);
    expect(Buffer.byteLength(usage.acpSessionId ?? '', 'utf8')).toBeLessThanOrEqual(96);

    const terminalPayloadBytes = Buffer.byteLength(JSON.stringify({ finishReason: result.finishReason, usage }), 'utf8');
    expect(terminalPayloadBytes).toBeLessThanOrEqual(800);
    expect(terminalPayloadBytes).toBeLessThan(1024);
  });

  it('strips ASCII control chars, preserves UTF-16 surrogate pairs, and enforces 800B JSON budget on escaped strings', async () => {
    const escapedSessionId = `\u0000"\\🔥`.repeat(60);
    const { process } = createScriptedAgent([
      respondOk(),
      respondSessionNew(escapedSessionId),
      (msg, write) => {
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } } },
        });
        write({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'usage_update', used: 120_000, size: 1_000_000 } },
        });
        write({
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            stopReason: 'end_turn',
            usage: {
              inputTokens: 999_999_999,
              outputTokens: 888_888_888,
              totalTokens: 1_888_888_887,
              cachedReadTokens: 777_777_777,
              cachedWriteTokens: 666_666_666,
              thoughtTokens: 555_555_555,
            },
            cost: { amount: 1234.567891, currency: 'USD' },
          },
        });
      },
    ]);
    const adapter = createAdapter(process);
    const agent = createAgent({
      acpOptions: { model: `\u0007"\\🚀${'\\"🔥'.repeat(50)}\u007f` },
      acpProvider: {
        id: `\u0001${'"\\'.repeat(40)}`,
        name: `\n\tProvider"\\${'🔥'.repeat(40)}\u001f`,
        command: 'claude-code-acp',
        registryId: `\u0000reg"\\${'🚀'.repeat(40)}`,
      },
    });

    const { result } = await drain(adapter.generateStream({ agent, history: [], userPrompt: 'escaped budget' }));
    const usage = result.usage!;
    const stringFields = [usage.acpProviderId, usage.acpProviderName, usage.acpRegistryId, usage.acpModel, usage.acpSessionId].filter(
      (value): value is string => typeof value === 'string',
    );
    expect(stringFields.length).toBeGreaterThan(0);

    for (const value of stringFields) {
      expect(value.isWellFormed()).toBe(true);
      for (const ch of value) {
        const cp = ch.codePointAt(0) ?? 0;
        expect(cp >= 0x20 && cp !== 0x7f).toBe(true);
      }
    }

    const terminalPayloadBytes = Buffer.byteLength(JSON.stringify({ finishReason: result.finishReason, usage }), 'utf8');
    expect(terminalPayloadBytes).toBeLessThanOrEqual(800);
  });
});

describe('QueryAiUsageUseCase ACP provenance compatibility', () => {
  it('prefers acpProviderName and acpModel when present while keeping legacy ACP fallbacks intact', async () => {
    const useCase = new QueryAiUsageUseCase({
      query: async () => [
        {
          projectId: null,
          projectName: null,
          projectLocalFolderPath: null,
          providerId: null,
          providerName: null,
          modelId: 'Claude Code',
          modelName: null,
          providerKind: 'acp',
          billingMode: null,
          hookCall: 0,
          usage: {
            inputTokens: 1_000,
            outputTokens: 200,
            totalTokens: 1_200,
            costStatus: 'unavailable',
            acpProviderId: 'acp-claude',
            acpProviderName: 'Claude Code',
            acpModel: 'claude-sonnet-4-5',
          },
        },
        {
          projectId: null,
          projectName: null,
          projectLocalFolderPath: null,
          providerId: null,
          providerName: null,
          modelId: 'Claude Code',
          modelName: null,
          providerKind: 'acp',
          billingMode: null,
          hookCall: 0,
          usage: {
            inputTokens: 500,
            outputTokens: 100,
            totalTokens: 600,
            costStatus: 'unavailable',
            acpProviderId: 'acp-claude',
            acpProviderName: 'Claude Code',
            acpModel: 'claude-opus-4',
          },
        },
        {
          projectId: null,
          projectName: null,
          projectLocalFolderPath: null,
          providerId: null,
          providerName: null,
          modelId: 'legacy-codex',
          modelName: null,
          providerKind: 'acp',
          billingMode: null,
          hookCall: 0,
          usage: {
            inputTokens: 50,
            outputTokens: 10,
            totalTokens: 60,
          },
        },
      ],
    } as never);

    const report = await useCase.execute();

    expect(report.calls).toBe(3);
    expect(report.totalTokens).toBe(1_860);
    expect(report.providers).toHaveLength(2);
    expect(report.providers[0]).toMatchObject({
      providerId: 'acp-claude',
      providerName: 'Claude Code',
      calls: 2,
      totalTokens: 1_800,
      models: [
        { modelId: 'claude-sonnet-4-5', modelName: 'claude-sonnet-4-5', totalTokens: 1_200 },
        { modelId: 'claude-opus-4', modelName: 'claude-opus-4', totalTokens: 600 },
      ],
    });
    expect(report.providers[1]).toMatchObject({
      providerId: null,
      providerName: 'ACP',
      calls: 1,
      totalTokens: 60,
      models: [{ modelId: 'legacy-codex', modelName: 'legacy-codex', totalTokens: 60 }],
    });
  });
});
