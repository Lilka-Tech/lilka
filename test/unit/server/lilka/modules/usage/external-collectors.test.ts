import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import type { CollectorWatermark, ExternalCollectorRunContext } from '@/server/lilka/usage/domain/contracts/usage-external-collector.port';
import { UsageBillingCategory } from '@/server/lilka/usage/domain/enums/usage-billing-category.enum';
import { UsageSourceKind } from '@/server/lilka/usage/domain/enums/usage-source-kind.enum';
import { collectAntigravityUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/antigravity-usage.collector';
import { collectClaudeUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/claude-usage.collector';
import { collectCodexUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/codex-usage.collector';
import {
  buildCollectedEvent,
  readBoundedUtf8,
  readFileSliceUtf8,
  sanitizeErrorDetail,
} from '@/server/lilka/usage/outbound/adapters/external-collectors/collector-file-utils';
import { collectCursorUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/cursor-usage.collector';
import { ExternalCollectorRegistryAdapter } from '@/server/lilka/usage/outbound/adapters/external-collectors/external-collector-registry.adapter';
import { collectGeminiCliUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/gemini-cli-usage.collector';
import { collectKiloUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/kilo-usage.collector';
import { collectKiroUsage, estimateKiroJsonlTokens } from '@/server/lilka/usage/outbound/adapters/external-collectors/kiro-usage.collector';
import { collectOpenCodeUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/opencode-usage.collector';
import { collectZedUsage } from '@/server/lilka/usage/outbound/adapters/external-collectors/zed-usage.collector';
import { OpenRouterPricingCatalogAdapter, parseOpenRouterCatalogPayload } from '@/server/lilka/usage/outbound/adapters/openrouter-pricing-catalog.adapter';

const tempDirs: string[] = [];

function createTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'lilka-usage-collectors-'));
  tempDirs.push(dir);
  return dir;
}

function makeContext(
  source: UsageSourceKind,
  homeDir: string,
  options: { force?: boolean; nowMs?: number; watermarks?: Map<string, CollectorWatermark> } = {},
): ExternalCollectorRunContext {
  const watermarks = options.watermarks ?? new Map<string, CollectorWatermark>();
  return {
    source,
    force: options.force ?? false,
    nowMs: options.nowMs ?? Date.UTC(2026, 11, 17, 12, 0, 0),
    homeDir,
    getWatermark: (scope) => watermarks.get(scope) ?? null,
  };
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('OpenRouterPricingCatalogAdapter & parseOpenRouterCatalogPayload', () => {
  it('parses standard models, free flags, cache/reasoning rates, and sorted tiered overrides', () => {
    const models = parseOpenRouterCatalogPayload({
      data: [
        {
          id: 'anthropic/claude-sonnet-4.5',
          name: 'Claude Sonnet 4.5',
          context_length: 200000,
          pricing: {
            prompt: '0.000003',
            completion: '0.000015',
            input_cache_read: '0.0000003',
            input_cache_write: '0.00000375',
            input_cache_write_1h: '0.000006',
            internal_reasoning: '0.000015',
            overrides: [
              { min_prompt_tokens: 200000, prompt: '0.000006', completion: '0.0000225', input_cache_read: '0.0000006' },
              { min_prompt_tokens: 100000, prompt: '0.0000045', completion: '0.000018' },
              { min_prompt_tokens: 'invalid', prompt: '0.000099' },
            ],
          },
        },
        {
          id: 'deepseek/deepseek-r1:free',
          name: 'DeepSeek R1 Free',
          context_length: 64000,
          pricing: { prompt: '0.000001', completion: '0.000002' },
        },
        {
          id: 'openrouter/zero-model',
          pricing: { prompt: '0', completion: '0' },
        },
        { id: '' },
        null,
      ],
    });

    expect(models).toHaveLength(3);

    const sonnet = models[0]!;
    expect(sonnet.modelId).toBe('anthropic/claude-sonnet-4.5');
    expect(sonnet.contextLength).toBe(200000);
    expect(sonnet.promptPrice).toBeCloseTo(0.000003, 12);
    expect(sonnet.completionPrice).toBeCloseTo(0.000015, 12);
    expect(sonnet.cacheReadPrice).toBeCloseTo(0.0000003, 12);
    expect(sonnet.cacheWritePrice).toBeCloseTo(0.00000375, 12);
    expect(sonnet.cacheWrite1hPrice).toBeCloseTo(0.000006, 12);
    expect(sonnet.reasoningPrice).toBeCloseTo(0.000015, 12);
    expect(sonnet.isFree).toBe(false);
    expect(sonnet.overrides).toHaveLength(2);
    expect(sonnet.overrides![0]!.minPromptTokens).toBe(100000);
    expect(sonnet.overrides![1]!.minPromptTokens).toBe(200000);
    expect(sonnet.overrides![1]!.cacheRead).toBeCloseTo(0.0000006, 12);

    expect(models[1]!.isFree).toBe(true);
    expect(models[2]!.isFree).toBe(true);
    expect(models[2]!.name).toBe('openrouter/zero-model');
  });

  it('fetches catalog via adapter and handles HTTP errors and empty payloads', async () => {
    const adapter = new OpenRouterPricingCatalogAdapter();

    const okResult = await adapter.fetchCatalog({
      nowMs: 1_700_000_000_000,
      fetcher: (async (_url, init) => {
        expect(init?.redirect).toBe('error');
        return new Response(JSON.stringify({ data: [{ id: 'openai/gpt-4.1', pricing: { prompt: '0.000002', completion: '0.000008' } }] }), {
          status: 200,
        });
      }) as unknown as typeof fetch,
    });
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.models).toHaveLength(1);
      expect(okResult.fetchedAtMs).toBe(1_700_000_000_000);
    }

    const badProtocol = await adapter.fetchCatalog({ url: 'http://openrouter.ai/api/v1/models' });
    expect(badProtocol).toEqual({ ok: false, error: 'OPENROUTER_HOST_MISMATCH' });

    const badPort = await adapter.fetchCatalog({ url: 'https://openrouter.ai:8443/api/v1/models' });
    expect(badPort).toEqual({ ok: false, error: 'OPENROUTER_HOST_MISMATCH' });

    const sanitizedErr = await adapter.fetchCatalog({
      fetcher: (async () => {
        throw new Error('Failed https://user:topsecret@openrouter.ai/api/v1/models?api_key=sk-or-secret999999');
      }) as unknown as typeof fetch,
    });
    expect(sanitizedErr.ok).toBe(false);
    if (!sanitizedErr.ok) {
      expect(sanitizedErr.error).not.toContain('topsecret');
      expect(sanitizedErr.error).not.toContain('sk-or-secret999999');
    }

    const httpError = await adapter.fetchCatalog({
      fetcher: (async () => new Response('rate limited', { status: 429 })) as unknown as typeof fetch,
    });
    expect(httpError).toEqual({ ok: false, error: 'HTTP_429' });

    const emptyError = await adapter.fetchCatalog({
      fetcher: (async () => new Response(JSON.stringify({ data: [] }), { status: 200 })) as unknown as typeof fetch,
    });
    expect(emptyError).toEqual({ ok: false, error: 'EMPTY_CATALOG' });
  });
});

describe('Claude usage collector', () => {
  it('deduplicates by requestId keeping latest snapshot, preserves normalized cwd, and distinguishes bedrock vs anthropic', async () => {
    const home = createTempHome();
    const projectDir = join(home, '.claude', 'projects', 'demo');
    mkdirSync(projectDir, { recursive: true });
    const filePath = join(projectDir, 'session-1.jsonl');

    const lines = [
      JSON.stringify({
        requestId: 'req-1',
        sessionId: 'sess-1',
        cwd: '/Users/alice/projects/lilka///',
        timestamp: '2026-12-16T10:00:00Z',
        message: {
          model: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
          usage: {
            input_tokens: 1000,
            output_tokens: 50,
            cache_read_input_tokens: 500,
            cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 100 },
          },
        },
      }),
      // Later streaming chunk for same requestId with higher output_tokens and missing cwd
      JSON.stringify({
        requestId: 'req-1',
        sessionId: 'sess-1',
        timestamp: '2026-12-16T10:00:05Z',
        message: {
          model: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
          usage: {
            input_tokens: 1000,
            output_tokens: 320,
            cache_read_input_tokens: 500,
            cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 100 },
            output_tokens_details: { thinking_tokens: 120 },
          },
        },
      }),
      // Direct Anthropic model
      JSON.stringify({
        requestId: 'req-2',
        sessionId: 'sess-1',
        cwd: '/Users/alice/projects/web-app',
        timestamp: '2026-12-16T10:01:00Z',
        message: {
          model: 'claude-opus-4-5',
          usage: { input_tokens: 400, output_tokens: 150, cache_creation_input_tokens: 80 },
        },
      }),
      // Synthetic entry must be ignored
      JSON.stringify({
        requestId: 'req-syn',
        message: { model: '<synthetic>', usage: { input_tokens: 10, output_tokens: 10 } },
      }),
    ];
    writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');

    const result = await collectClaudeUsage(makeContext(UsageSourceKind.CLAUDE, home));
    expect(result.skipped).toBe(false);
    expect(result.filesScanned).toBe(1);
    expect(result.events).toHaveLength(2);

    const bedrockEvent = result.events.find((e) => e.eventKey === 'claude:req-1')!;
    expect(bedrockEvent.subProvider).toBe('bedrock');
    expect(bedrockEvent.defaultBillingMode).toBe(UsageBillingCategory.ENTERPRISE);
    expect(bedrockEvent.cwd).toBe('/Users/alice/projects/lilka');
    expect(bedrockEvent.projectName).toBe('lilka');
    expect(bedrockEvent.outputTokens).toBe(320);
    expect(bedrockEvent.cacheWriteTokens).toBe(200);
    expect(bedrockEvent.cacheWrite1hTokens).toBe(100);
    expect(bedrockEvent.reasoningTokens).toBe(120);
    expect(bedrockEvent.reasoningIncludedInOutput).toBe(true);
    expect(bedrockEvent.totalTokens).toBe(1000 + 320 + 500 + 200 + 100);

    const anthropicEvent = result.events.find((e) => e.eventKey === 'claude:req-2')!;
    expect(anthropicEvent.subProvider).toBe('anthropic');
    expect(anthropicEvent.cwd).toBe('/Users/alice/projects/web-app');
    expect(anthropicEvent.projectName).toBe('web-app');
    expect(anthropicEvent.cacheWriteTokens).toBe(80);

    // Watermark skips unchanged file on subsequent run
    const wmMap = new Map<string, CollectorWatermark>();
    for (const wm of result.watermarks) {
      wmMap.set(wm.scope, {
        source: UsageSourceKind.CLAUDE,
        scope: wm.scope,
        mtimeMs: wm.mtimeMs ?? null,
        byteOffset: wm.byteOffset ?? null,
        cursorValue: wm.cursorValue ?? null,
      });
    }
    const secondRun = await collectClaudeUsage(makeContext(UsageSourceKind.CLAUDE, home, { watermarks: wmMap }));
    expect(secondRun.filesScanned).toBe(0);
    expect(secondRun.events).toHaveLength(0);
  });
});

describe('Kiro usage collector', () => {
  it('estimates JSONL tokens, collects native/estimated turns with credits & cwd, and scans sqlite conversations_v2', async () => {
    const home = createTempHome();
    const cliDir = join(home, '.kiro', 'sessions', 'cli');
    mkdirSync(cliDir, { recursive: true });

    const jsonlLines = [
      JSON.stringify({
        kind: 'Prompt',
        data: { message_id: 'm1', content: [{ kind: 'text', data: 'a'.repeat(400) }], meta: { timestamp: '2026-12-16T11:00:00Z' } },
      }),
      JSON.stringify({
        kind: 'AssistantMessage',
        data: {
          message_id: 'm2',
          content: [
            { kind: 'thinking', data: { text: 't'.repeat(80), redactedContent: new Array(40).fill(1) } },
            { kind: 'text', data: 'b'.repeat(200) },
          ],
          meta: { timestamp: '2026-12-16T11:00:05Z' },
        },
      }),
      JSON.stringify({
        kind: 'ToolResults',
        data: { message_id: 'm3', content: [{ kind: 'text', data: 'c'.repeat(120) }] },
      }),
      JSON.stringify({
        kind: 'AssistantMessage',
        data: { message_id: 'm4', content: [{ kind: 'text', data: 'd'.repeat(160) }] },
      }),
    ].join('\n');

    const est = estimateKiroJsonlTokens(jsonlLines);
    expect(est.assistantCycles).toBe(2);
    expect(est.inputTokens).toBe(Math.round((400 + 120) / 4));
    expect(est.outputTokens).toBe(Math.round((80 + 20 + 200 + 160) / 4));
    expect(est.cacheReadTokens).toBe(Math.round((400 + 300) / 4));

    writeFileSync(join(cliDir, 'sess-kiro.jsonl'), `${jsonlLines}\n`, 'utf8');
    writeFileSync(
      join(cliDir, 'sess-kiro.json'),
      JSON.stringify({
        cwd: '/Users/alice/work/kiro-repo/',
        updated_at: '2026-12-16T11:01:00Z',
        session_state: {
          conversation_metadata: {
            user_turn_metadatas: [
              {
                model: 'claude-sonnet-4.5',
                input_token_count: 500,
                output_token_count: 250,
                cache_read_input_token_count: 1000,
                cache_write_input_token_count: 100,
                metering_usage: [{ value: 1.25 }, { value: 0.5 }],
                end_timestamp: '2026-12-16T11:00:10Z',
                loop_id: { rand: 'abc' },
              },
              {
                model: 'auto',
                message_ids: ['m4'],
                metering_usage: [{ value: 0.35 }],
                end_timestamp: '2026-12-16T11:00:20Z',
                loop_id: { rand: 'def' },
              },
            ],
          },
        },
      }),
      'utf8',
    );

    // Also add legacy sqlite conversations_v2 DB
    const dbDir = join(home, 'Library', 'Application Support', 'kiro-cli');
    mkdirSync(dbDir, { recursive: true });
    const dbPath = join(dbDir, 'data.sqlite3');
    const db = new Database(dbPath);
    db.exec('CREATE TABLE conversations_v2 (conversation_id TEXT, value TEXT, created_at INTEGER, updated_at INTEGER)');
    db.query('INSERT INTO conversations_v2 VALUES (?, ?, ?, ?)').run(
      'sess-v2-only',
      JSON.stringify({
        cwd: '/Users/alice/work/legacy-kiro',
        model_info: { model_id: 'claude-sonnet-4' },
        history: [
          {
            request_metadata: {
              request_id: 'req-v2-1',
              user_prompt_length: 800,
              response_size: 400,
              context_usage_percentage: 10,
              stream_end_timestamp_ms: 1_765_882_800_000,
            },
          },
        ],
      }),
      1_765_882_000_000,
      1_765_882_800_000,
    );
    // Duplicate of CLI session must not be double-counted
    db.query('INSERT INTO conversations_v2 VALUES (?, ?, ?, ?)').run('sess-kiro', '{}', 1, 2);
    db.close();

    const result = await collectKiroUsage(makeContext(UsageSourceKind.KIRO, home));
    expect(result.skipped).toBe(false);
    expect(result.events).toHaveLength(3);

    const exactTurn = result.events.find((e) => e.eventKey === 'kiro:turn:sess-kiro:0:abc')!;
    expect(exactTurn.tokenAccuracy).toBe('exact');
    expect(exactTurn.providerCredits).toBe(1.75);
    expect(exactTurn.cwd).toBe('/Users/alice/work/kiro-repo');
    expect(exactTurn.projectName).toBe('kiro-repo');
    expect(exactTurn.defaultBillingMode).toBe(UsageBillingCategory.ENTERPRISE);

    const estimatedTurn = result.events.find((e) => e.eventKey === 'kiro:turn:sess-kiro:1:def')!;
    expect(estimatedTurn.tokenAccuracy).toBe('estimated');
    expect(estimatedTurn.providerCredits).toBe(0.35);
    expect(estimatedTurn.inputTokens).toBe(30);
    expect(estimatedTurn.outputTokens).toBe(40);

    const v2Event = result.events.find((e) => e.eventKey === 'kiro:v2:req-v2-1')!;
    expect(v2Event.cwd).toBe('/Users/alice/work/legacy-kiro');
    expect(v2Event.projectName).toBe('legacy-kiro');
    expect(v2Event.inputTokens).toBe(200);
    expect(v2Event.outputTokens).toBe(100);
  });
});

describe('Antigravity usage collector', () => {
  it('parses PLANNER_RESPONSE entries and incrementally reads appended lines via byteOffset watermark', async () => {
    const home = createTempHome();
    const logDir = join(home, '.gemini', 'antigravity-acp', 'brain', 'conv-42', '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    const transcriptPath = join(logDir, 'transcript.jsonl');

    const firstLines = [
      JSON.stringify({ type: 'USER_PROMPT', text: 'secret prompt must never be stored' }),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 1,
        model: 'gemini-2.5-pro',
        input_tokens: 1200,
        cache_read_tokens: 300,
        output_tokens: 450,
        created_at: '2026-12-16T12:00:00Z',
      }),
    ].join('\n');
    writeFileSync(transcriptPath, `${firstLines}\n`, 'utf8');

    const first = await collectAntigravityUsage(makeContext(UsageSourceKind.ANTIGRAVITY, home));
    expect(first.skipped).toBe(false);
    expect(first.events).toHaveLength(1);
    expect(first.events[0]!.eventKey).toBe('antigravity:antigravity-acp:conv-42:1');
    expect(first.events[0]!.defaultBillingMode).toBe(UsageBillingCategory.SUBSCRIPTION);
    expect(first.events[0]!.subProvider).toBe('antigravity-acp');
    expect(JSON.stringify(first.events)).not.toContain('secret prompt');

    // Append second response and supply previous byteOffset watermark
    appendFileSync(
      transcriptPath,
      `${JSON.stringify({
        type: 'PLANNER_RESPONSE',
        step_index: 2,
        model: 'gemini-2.5-pro',
        input_tokens: 800,
        cache_read_tokens: 900,
        output_tokens: 200,
        created_at: '2026-12-16T12:05:00Z',
      })}\n`,
      'utf8',
    );

    const wmMap = new Map<string, CollectorWatermark>([
      [
        transcriptPath,
        {
          source: UsageSourceKind.ANTIGRAVITY,
          scope: transcriptPath,
          mtimeMs: first.watermarks[0]!.mtimeMs ?? null,
          byteOffset: first.watermarks[0]!.byteOffset ?? null,
          cursorValue: null,
        },
      ],
    ]);

    const second = await collectAntigravityUsage(makeContext(UsageSourceKind.ANTIGRAVITY, home, { watermarks: wmMap }));
    expect(second.events).toHaveLength(1);
    expect(second.events[0]!.eventKey).toBe('antigravity:antigravity-acp:conv-42:2');
    expect(second.events[0]!.outputTokens).toBe(200);
  });
});

describe('Codex usage collector', () => {
  it('parses session_meta, turn_context, last_token_usage and total_token_usage deltas while preserving cwd', async () => {
    const home = createTempHome();
    const sessDir = join(home, '.codex', 'sessions', '2026', '12');
    mkdirSync(sessDir, { recursive: true });
    const filePath = join(sessDir, 'rollout-1.jsonl');

    const lines = [
      JSON.stringify({ type: 'session_meta', payload: { id: 'codex-1', cwd: '/Users/alice/code/lilka/', model: 'gpt-5-codex' } }),
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-12-16T14:00:00Z',
        payload: {
          type: 'token_count',
          info: {
            last_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 300, reasoning_output_tokens: 100 },
          },
        },
      }),
      JSON.stringify({ type: 'turn_context', payload: { model: 'o3', cwd: '/Users/alice/code/lilka-core' } }),
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-12-16T14:01:00Z',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: { input_tokens: 2000, cached_input_tokens: 500, output_tokens: 250, reasoning_output_tokens: 50 },
          },
        },
      }),
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-12-16T14:02:00Z',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: { input_tokens: 2600, cached_input_tokens: 700, output_tokens: 400, reasoning_output_tokens: 90 },
          },
        },
      }),
    ];
    writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');

    const result = await collectCodexUsage(makeContext(UsageSourceKind.CODEX, home));
    expect(result.skipped).toBe(false);
    expect(result.events).toHaveLength(3);

    expect(result.events[0]!.cwd).toBe('/Users/alice/code/lilka');
    expect(result.events[0]!.projectName).toBe('lilka');
    expect(result.events[0]!.inputTokens).toBe(600);
    expect(result.events[0]!.cacheReadTokens).toBe(400);
    expect(result.events[0]!.defaultBillingMode).toBe(UsageBillingCategory.SUBSCRIPTION);

    expect(result.events[1]!.rawModel).toBe('o3');
    expect(result.events[1]!.cwd).toBe('/Users/alice/code/lilka-core');
    expect(result.events[1]!.projectName).toBe('lilka-core');
    expect(result.events[1]!.inputTokens).toBe(1500);

    // Delta between 2nd and 3rd cumulative totals
    expect(result.events[2]!.inputTokens).toBe(400);
    expect(result.events[2]!.cacheReadTokens).toBe(200);
    expect(result.events[2]!.outputTokens).toBe(150);
    expect(result.events[2]!.reasoningTokens).toBe(40);
  });
});

describe('OpenCode, Kilo, and FREE_AUTO SQLite collectors', () => {
  it('collects direct sessions with cwd and isolates proxy codex-acp-* sessions under FREE_AUTO', async () => {
    const home = createTempHome();

    // Create OpenCode fixture DB
    const opencodeDir = join(home, '.local', 'share', 'opencode');
    mkdirSync(opencodeDir, { recursive: true });
    const opencodeDb = new Database(join(opencodeDir, 'opencode.db'));
    opencodeDb.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, model TEXT);
      CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
    `);
    opencodeDb
      .query('INSERT INTO session VALUES (?, ?, ?)')
      .run('oc-direct', '/Users/alice/apps/frontend/', JSON.stringify({ id: 'qwen-3', providerID: 'openrouter' }));
    opencodeDb.query('INSERT INTO session VALUES (?, ?, ?)').run('oc-proxy', '/tmp/codex-acp-isolated-123', null);
    opencodeDb
      .query('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)')
      .run(
        'oc-msg-1',
        'oc-direct',
        'assistant',
        1_765_880_000_000,
        JSON.stringify({ tokens: { input: 500, output: 120, reasoning: 30, cache: { read: 200, write: 10 } }, cost: 0 }),
      );
    opencodeDb
      .query('INSERT INTO session_message VALUES (?, ?, ?, ?, ?)')
      .run(
        'oc-msg-2',
        'oc-proxy',
        'assistant',
        1_765_880_100_000,
        JSON.stringify({ modelID: 'deepseek/deepseek-v3:free', tokens: { input: 900, output: 200, reasoning: 0, cache: { read: 50, write: 0 } }, cost: 0 }),
      );
    // Legacy v1 message not in session_message
    opencodeDb
      .query('INSERT INTO message VALUES (?, ?, ?, ?)')
      .run(
        'oc-v1-legacy',
        'oc-direct',
        1_765_880_200_000,
        JSON.stringify({ role: 'assistant', modelID: 'glm-4.5', providerID: 'z-ai', tokens: { input: 300, output: 80 } }),
      );
    opencodeDb.close();

    // Create Kilo fixture DB
    const kiloDir = join(home, '.local', 'share', 'kilo');
    mkdirSync(kiloDir, { recursive: true });
    const kiloDb = new Database(join(kiloDir, 'kilo.db'));
    kiloDb.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, model TEXT);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
    `);
    kiloDb.query('INSERT INTO session VALUES (?, ?, ?)').run('k-direct', '/Users/alice/apps/backend', null);
    kiloDb.query('INSERT INTO session VALUES (?, ?, ?)').run('k-proxy', '/var/folders/codex-acp-999', null);
    kiloDb
      .query('INSERT INTO message VALUES (?, ?, ?, ?)')
      .run(
        'k-msg-1',
        'k-direct',
        1_765_880_300_000,
        JSON.stringify({ role: 'assistant', modelID: 'kilo-auto/free', tokens: { input: 400, output: 100, reasoning: 20, cache: { read: 40, write: 0 } } }),
      );
    kiloDb
      .query('INSERT INTO message VALUES (?, ?, ?, ?)')
      .run('k-msg-2', 'k-proxy', 1_765_880_400_000, JSON.stringify({ role: 'assistant', tokens: { input: 600, output: 150 } }));
    kiloDb.close();

    const ocDirect = await collectOpenCodeUsage(makeContext(UsageSourceKind.OPENCODE, home));
    expect(ocDirect.events).toHaveLength(2);
    expect(ocDirect.events[0]!.cwd).toBe('/Users/alice/apps/frontend');
    expect(ocDirect.events[0]!.projectName).toBe('frontend');
    expect(ocDirect.events[0]!.defaultBillingMode).toBe(UsageBillingCategory.FREE);
    expect(ocDirect.events[0]!.reasoningIncludedInOutput).toBe(false);
    expect(ocDirect.events[0]!.totalTokens).toBe(500 + 120 + 30 + 200 + 10);

    const kiloDirect = await collectKiloUsage(makeContext(UsageSourceKind.KILO, home));
    expect(kiloDirect.events).toHaveLength(1);
    expect(kiloDirect.events[0]!.cwd).toBe('/Users/alice/apps/backend');
    expect(kiloDirect.events[0]!.projectName).toBe('backend');
    expect(kiloDirect.events[0]!.defaultBillingMode).toBe(UsageBillingCategory.FREE);

    const registry = new ExternalCollectorRegistryAdapter();
    const freeAuto = await registry.collect(makeContext(UsageSourceKind.FREE_AUTO, home));
    expect(freeAuto.skipped).toBe(false);
    expect(freeAuto.events).toHaveLength(2);
    expect(freeAuto.events.every((e) => e.source === UsageSourceKind.FREE_AUTO && e.cwd === null && e.projectName === null)).toBe(true);
    expect(freeAuto.events.map((e) => e.subProvider).sort()).toEqual(['kilo', 'opencode']);
  });
});

describe('Gemini CLI, Zed, Cursor collectors & ExternalCollectorRegistryAdapter', () => {
  it('collects Gemini CLI json/jsonl chats and Zed zstd threads while skipping dedicated Zed providers', async () => {
    const home = createTempHome();

    // Gemini CLI fixture
    const chatDir = join(home, '.gemini', 'tmp', 'hash1', 'chats');
    mkdirSync(chatDir, { recursive: true });
    writeFileSync(
      join(chatDir, 'session-1.json'),
      JSON.stringify({
        sessionId: 'gem-1',
        messages: [{ id: 'm1', model: 'gemini-2.5-flash', timestamp: '2026-12-16T15:00:00Z', tokens: { input: 600, output: 150, cached: 200, thoughts: 50 } }],
      }),
      'utf8',
    );

    const gemRes = await collectGeminiCliUsage(makeContext(UsageSourceKind.GEMINI_CLI, home));
    expect(gemRes.events).toHaveLength(1);
    expect(gemRes.events[0]!.inputTokens).toBe(400);
    expect(gemRes.events[0]!.cacheReadTokens).toBe(200);
    expect(gemRes.events[0]!.reasoningTokens).toBe(50);
    expect(gemRes.events[0]!.defaultBillingMode).toBe(UsageBillingCategory.FREE);

    // Zed fixture with zstd compressed thread
    const zedDir = join(home, 'Library', 'Application Support', 'Zed', 'threads');
    mkdirSync(zedDir, { recursive: true });
    const zedDb = new Database(join(zedDir, 'threads.db'));
    zedDb.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, updated_at INTEGER, data_type TEXT, data BLOB)');

    const openrouterThread = zstdCompressSync(
      Buffer.from(
        JSON.stringify({
          model: { provider: 'openrouter', model: 'qwen/qwen3-coder' },
          worktree_root: '/Users/alice/projects/zed-app',
          request_token_usage: { msg1: { input_tokens: 700, output_tokens: 210, cache_read_input_tokens: 100 } },
        }),
      ),
    );
    const dedicatedThread = Buffer.from(
      JSON.stringify({
        model: { provider: 'anthropic', model: 'claude-sonnet-4' },
        cumulative_token_usage: { input_tokens: 999, output_tokens: 999 },
      }),
    );

    zedDb.query('INSERT INTO threads VALUES (?, ?, ?, ?)').run('thread-or', 1_765_885_000_000, 'zstd', openrouterThread);
    zedDb.query('INSERT INTO threads VALUES (?, ?, ?, ?)').run('thread-anth', 1_765_885_000_000, 'json', dedicatedThread);
    zedDb.close();

    const zedRes = await collectZedUsage(makeContext(UsageSourceKind.ZED, home));
    expect(zedRes.events).toHaveLength(1);
    expect(zedRes.events[0]!.eventKey).toBe('zed:thread-or:msg1');
    expect(zedRes.events[0]!.subProvider).toBe('openrouter');
    expect(zedRes.events[0]!.cwd).toBe('/Users/alice/projects/zed-app');
    expect(zedRes.events[0]!.defaultBillingMode).toBe(UsageBillingCategory.SUBSCRIPTION);
  });

  it('collects Cursor usage via read-only state.vscdb without leaking cookie tokens and detects installed sources', async () => {
    const home = createTempHome();
    const cursorDir = join(home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage');
    mkdirSync(cursorDir, { recursive: true });
    const db = new Database(join(cursorDir, 'state.vscdb'));
    db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)');
    const jwt = makeFakeJwt({ sub: 'auth0|user_12345', exp: 1_900_000_000 });
    db.query('INSERT INTO ItemTable VALUES (?, ?)').run('cursorAuth/accessToken', jwt);
    db.query('INSERT INTO ItemTable VALUES (?, ?)').run('cursorAuth/stripeMembershipType', 'enterprise');
    db.close();

    const nowMs = Date.UTC(2026, 11, 17, 12, 0, 0);
    let capturedRedirect: RequestRedirect | undefined;
    const result = await collectCursorUsage(makeContext(UsageSourceKind.CURSOR, home, { nowMs }), {
      backfillDays: 5,
      fetcher: (async (_url, init) => {
        capturedRedirect = init?.redirect;
        return new Response(
          JSON.stringify({
            totalUsageEventsCount: 1,
            usageEventsDisplay: [
              {
                usageEventId: 'ev-99',
                timestamp: String(nowMs - 10_000),
                conversationId: 'conv-cur',
                model: 'claude-4-sonnet',
                chargedCents: 12.5,
                tokenUsage: { inputTokens: 1500, outputTokens: 300, cacheReadTokens: 200, cacheWriteTokens: 50, totalCents: 25 },
              },
            ],
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    });

    expect(capturedRedirect).toBe('error');
    expect(result.skipped).toBe(false);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]!.providerCostUsd).toBeCloseTo(0.25, 6);
    expect(result.events[0]!.providerChargedUsd).toBeCloseTo(0.125, 6);
    expect(result.events[0]!.defaultBillingMode).toBe(UsageBillingCategory.ENTERPRISE);
    expect(JSON.stringify(result)).not.toContain(jwt);

    const registry = new ExternalCollectorRegistryAdapter();
    expect(registry.listSupportedSources()).toHaveLength(10);
    const detected = await registry.detectInstalledSources(home);
    expect(detected).toEqual([UsageSourceKind.CURSOR]);
  });

  it('hardens sanitizeErrorDetail, field bounds, bounded reads, Cursor expiry/clamping, Zed zstd cap, Kilo JSON model, and Gemini default model', async () => {
    const samples = [
      { raw: 'Authorization: Basic dXNlcjpwYXNz', secret: 'dXNlcjpwYXNz' },
      { raw: 'Cookie: session=supercookievalue; a=1', secret: 'supercookievalue' },
      { raw: 'Set-Cookie: sid=setcookieval; HttpOnly', secret: 'setcookieval' },
      { raw: 'Bearer my-secret-bearer-token', secret: 'my-secret-bearer-token' },
      { raw: 'WorkosCursorSessionToken=u1%3A%3Atok123', secret: 'tok123' },
      { raw: 'two-part eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0', secret: 'eyJzdWIiOiJ1c2VyIn0' },
      { raw: 'three-part eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.sig_secret_val', secret: 'sig_secret_val' },
      { raw: 'aws AKIAIOSFODNN7EXAMPLE and ASIAIOSFODNN7EXAMPLE', secret: 'AKIAIOSFODNN7EXAMPLE' },
      { raw: 'google AIzaSyD1234567890abcdefghijk', secret: 'AIzaSyD1234567890abcdefghijk' },
      { raw: 'gh ghp_1234567890abcdefghijklmno and gho_1234567890abcdefghijklmno', secret: 'ghp_1234567890abcdefghijklmno' },
      { raw: 'url https://alice:myPass123@example.com/v1?access_token=tok999&refresh_token=ref888', secret: 'myPass123' },
      { raw: '{"client_secret":"s3cr3tVal","password":"pwVal","refresh_token":"rtVal"}', secret: 's3cr3tVal' },
    ];
    for (const { raw, secret } of samples) {
      const cleaned = sanitizeErrorDetail(new Error(raw), 'fallback');
      expect(cleaned).not.toContain(secret);
    }

    const boundedEvent = buildCollectedEvent({
      eventKey: 'k'.repeat(400),
      source: UsageSourceKind.CLAUDE,
      subProvider: 'p'.repeat(120),
      defaultBillingMode: UsageBillingCategory.ENTERPRISE,
      occurredAtMs: 1_700_000_000_000,
      sessionId: 's'.repeat(240),
      cwd: null,
      rawModel: 'm'.repeat(300),
      inputTokens: 10,
      outputTokens: 5,
      reasoningIncludedInOutput: true,
      tokenAccuracy: 'exact',
    });
    expect(boundedEvent.eventKey.length).toBe(256);
    expect(boundedEvent.subProvider?.length).toBe(80);
    expect(boundedEvent.sessionId?.length).toBe(160);
    expect(boundedEvent.rawModel.length).toBe(200);

    const home = createTempHome();
    const bigFile = join(home, 'bounded.jsonl');
    writeFileSync(bigFile, `${'x'.repeat(200)}\n`, 'utf8');
    expect((await readBoundedUtf8(bigFile, 64))?.length).toBe(64);
    expect((await readFileSliceUtf8(bigFile, 0, 64)).text).toBe('');
    expect(await readBoundedUtf8(home)).toBeNull();

    // Cursor: expired token short-circuits without network calls; malformed uid/token rejected; ancient watermark clamped
    const cursorDir = join(home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage');
    mkdirSync(cursorDir, { recursive: true });
    const cursorDbPath = join(cursorDir, 'state.vscdb');
    const nowMs = Date.UTC(2026, 11, 17, 12, 0, 0);

    const expiredDb = new Database(cursorDbPath);
    expiredDb.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value TEXT)');
    expiredDb
      .query('INSERT INTO ItemTable VALUES (?, ?)')
      .run('cursorAuth/accessToken', makeFakeJwt({ sub: 'auth0|user_1', exp: Math.floor(nowMs / 1000) - 60 }));
    expiredDb.close();

    let cursorFetched = false;
    const expiredRes = await collectCursorUsage(makeContext(UsageSourceKind.CURSOR, home, { nowMs }), {
      fetcher: (async () => {
        cursorFetched = true;
        return new Response('{}', { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(cursorFetched).toBe(false);
    expect(expiredRes.errorCode).toBe('CURSOR_AUTH_EXPIRED');

    const clampDb = new Database(cursorDbPath);
    clampDb
      .query("UPDATE ItemTable SET value = ? WHERE key = 'cursorAuth/accessToken'")
      .run(makeFakeJwt({ sub: 'auth0|user_1', exp: Math.floor(nowMs / 1000) + 3600 }));
    clampDb.close();

    const startDates: number[] = [];
    const ancientWm = new Map<string, CollectorWatermark>([
      ['api_events', { source: UsageSourceKind.CURSOR, scope: 'api_events', mtimeMs: null, byteOffset: null, cursorValue: '1000' }],
    ]);
    await collectCursorUsage(makeContext(UsageSourceKind.CURSOR, home, { nowMs, watermarks: ancientWm }), {
      backfillDays: 5,
      fetcher: (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        startDates.push(Number(body.startDate));
        return new Response(JSON.stringify({ totalUsageEventsCount: 0, usageEventsDisplay: [] }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const minAllowedStart = nowMs - 365 * 86_400 * 1000;
    expect(startDates.length).toBeGreaterThan(0);
    expect(startDates[0]!).toBeGreaterThanOrEqual(minAllowedStart);

    const badUidDb = new Database(cursorDbPath);
    badUidDb
      .query("UPDATE ItemTable SET value = ? WHERE key = 'cursorAuth/accessToken'")
      .run(makeFakeJwt({ sub: 'auth0|user;evil=1', exp: Math.floor(nowMs / 1000) + 3600 }));
    badUidDb.close();
    const badUidRes = await collectCursorUsage(makeContext(UsageSourceKind.CURSOR, home, { nowMs }));
    expect(badUidRes.skipped).toBe(true);

    // Zed: zstd bomb exceeding 32 MiB output cap is safely dropped
    const zedDir = join(home, 'Library', 'Application Support', 'Zed', 'threads');
    mkdirSync(zedDir, { recursive: true });
    const zedDb = new Database(join(zedDir, 'threads.db'));
    zedDb.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, updated_at INTEGER, data_type TEXT, data BLOB)');
    const oversizedCompressed = zstdCompressSync(Buffer.alloc(33 * 1024 * 1024, 0x20));
    zedDb.query('INSERT INTO threads VALUES (?, ?, ?, ?)').run('thread-bomb', nowMs, 'zstd', oversizedCompressed);
    zedDb.close();
    const zedBombRes = await collectZedUsage(makeContext(UsageSourceKind.ZED, home, { nowMs }));
    expect(zedBombRes.events).toHaveLength(0);

    // Kilo: JSON session model without `.id` falls back to kilo-auto/free rather than raw JSON
    const kiloDir = join(home, '.local', 'share', 'kilo');
    mkdirSync(kiloDir, { recursive: true });
    const kiloDb = new Database(join(kiloDir, 'kilo.db'));
    kiloDb.exec(
      'CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, model TEXT); CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);',
    );
    kiloDb.query('INSERT INTO session VALUES (?, ?, ?)').run('k-json', '/Users/alice/app', JSON.stringify({ providerID: 'kilo', label: 'missing-id' }));
    kiloDb
      .query('INSERT INTO message VALUES (?, ?, ?, ?)')
      .run('k-m-1', 'k-json', nowMs, JSON.stringify({ role: 'assistant', tokens: { input: 100, output: 20 } }));
    kiloDb.close();
    const kiloJsonRes = await collectKiloUsage(makeContext(UsageSourceKind.KILO, home, { nowMs }));
    expect(kiloJsonRes.events).toHaveLength(1);
    expect(kiloJsonRes.events[0]!.rawModel).toBe('kilo-auto/free');

    // Gemini CLI: default fallback model is gemini-2.5-flash
    const gemChatDir = join(home, '.gemini', 'tmp', 'h2', 'chats');
    mkdirSync(gemChatDir, { recursive: true });
    writeFileSync(
      join(gemChatDir, 'fallback.json'),
      JSON.stringify({ sessionId: 'gem-fb', messages: [{ id: 'm1', timestamp: nowMs, tokens: { input: 50, output: 10 } }] }),
      'utf8',
    );
    const gemFallbackRes = await collectGeminiCliUsage(makeContext(UsageSourceKind.GEMINI_CLI, home, { nowMs }));
    expect(gemFallbackRes.events).toHaveLength(1);
    expect(gemFallbackRes.events[0]!.rawModel).toBe('gemini-2.5-flash');
  });
});
