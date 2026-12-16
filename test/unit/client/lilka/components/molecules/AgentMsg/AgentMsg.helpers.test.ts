import { describe, expect, it } from 'bun:test';
import type { AgentMsgPart, AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { buildProtectedToolCallModel, formatToolDuration, resolveToolUiState } from '@/client/lilka/components/molecules/AgentMsg/agent-ui.adapter';
import { coalesceActionSurfaceText, partitionExecutionParts, segmentExecutionParts } from '@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation';
import {
  computeInlineDiffSegments,
  diffLineBlocks,
  extractFileEditDiffPresentation,
  inferLanguageBadge,
  parseUnifiedDiffText,
} from '@/client/lilka/components/molecules/AgentMsg/file-edit-diff.helpers';
import { resolveGenerationMetrics } from '@/client/lilka/components/molecules/AgentMsg/resolve-generation-metrics';
import { parseEnvPaste, parseSecretRequestRenderMarker } from '@/client/lilka/components/molecules/AgentMsg/secret-request.helpers';
import {
  classifyToolAction,
  isInternalTelemetryPart,
  isPromotedFileEditPart,
  isPromotedSecretRequestPart,
  summarizeActivitySegment,
} from '@/client/lilka/components/molecules/AgentMsg/tool-action-summary.helpers';

describe('agent-ui.adapter', () => {
  it('maps every AgentMsgToolCall lifecycle state into ToolUiState', () => {
    expect(resolveToolUiState({ name: 'read_file', input: '' }, null)).toBe('input-streaming');
    expect(resolveToolUiState({ name: 'read_file', input: '{"path":"a.ts"}' }, null)).toBe('input-available');
    expect(resolveToolUiState({ name: 'shell', input: '{}', awaitingConfirmation: true }, null)).toBe('approval-requested');
    expect(resolveToolUiState({ name: 'read_file', input: '{}', out: 'ok', status: 'done' }, null)).toBe('output-available');
    expect(resolveToolUiState({ name: 'shell', input: '{}', status: 'denied' }, 'Denied')).toBe('output-denied');
    expect(resolveToolUiState({ name: 'shell', input: '{}', status: 'error' }, 'Boom')).toBe('output-error');
  });

  it('redacts inherited secrets across name, input, output and errorMessage', () => {
    const secret = 'sk-test-super-secret-value-99999';
    const raw: AgentMsgToolCall = {
      id: 'tc-1',
      name: `call_api_${secret}`,
      input: JSON.stringify({ apiKey: secret, endpoint: '/v1/run' }),
      out: JSON.stringify({ error: `Unauthorized for ${secret}` }),
      status: 'error',
      errorMessage: `Token ${secret} rejected`,
      startedAt: '2026-12-15T10:00:00.000Z',
      completedAt: '2026-12-15T10:00:02.350Z',
    };

    const model = buildProtectedToolCallModel(raw, [secret]);

    expect(model.uiState).toBe('output-error');
    expect(model.durationLabel).toBe('2.4s');
    expect(model.toolCall.name).not.toContain(secret);
    expect(model.toolCall.input).not.toContain(secret);
    expect(model.toolCall.out).not.toContain(secret);
    expect(model.errorSummary).not.toContain(secret);
  });

  it('formats sub-second and multi-second durations cleanly', () => {
    expect(formatToolDuration('2026-12-15T10:00:00.000Z', '2026-12-15T10:00:00.420Z')).toBe('420ms');
    expect(formatToolDuration('2026-12-15T10:00:00.000Z', '2026-12-15T10:00:03.250Z')).toBe('3.3s');
    expect(formatToolDuration(undefined, '2026-12-15T10:00:03.250Z')).toBeNull();
  });
});

describe('file-edit-diff helpers', () => {
  it('infers language badges and tones from file paths', () => {
    expect(inferLanguageBadge('src/server/messages.repository.adapter.ts')).toEqual({ badge: 'TS', tone: 'ts' });
    expect(inferLanguageBadge('src/client/FileEditDiffCard.tsx')).toEqual({ badge: 'TSX', tone: 'ts' });
    expect(inferLanguageBadge('styles/panel.module.css')).toEqual({ badge: 'CSS', tone: 'css' });
    expect(inferLanguageBadge('package.json')).toEqual({ badge: 'JSON', tone: 'json' });
  });

  it('highlights inline token changes between removed and added lines', () => {
    const { removed, added } = computeInlineDiffSegments(
      'return size <= fieldBudget ? field : fallback;',
      'return size <= maxSingleFieldBytes ? field : fallback;',
    );
    expect(removed).toEqual([
      { text: 'return size <= ', emphasis: false },
      { text: 'fieldBudget', emphasis: true },
      { text: ' ? field : fallback;', emphasis: false },
    ]);
    expect(added).toEqual([
      { text: 'return size <= ', emphasis: false },
      { text: 'maxSingleFieldBytes', emphasis: true },
      { text: ' ? field : fallback;', emphasis: false },
    ]);
  });

  it('extracts multi-hunk edit_file payloads with normalized repo path and stats', () => {
    const presentation = extractFileEditDiffPresentation({
      id: 'tc-1',
      name: 'edit_file',
      input: JSON.stringify({
        Path: '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/messages.repository.adapter.ts',
        Edits: [
          {
            Target: 'const largeFields = new Set(FIELDS);\nconst fieldBudget = 512;',
            Replacement: 'const largeFields = new Set(FIELDS);\nconst maxSingleFieldBytes = 32 * 1024;\nconst maxPagePayloadBytes = 512 * 1024;',
          },
          {
            Target: 'return size <= fieldBudget;',
            Replacement: 'return size <= maxSingleFieldBytes;',
          },
        ],
      }),
    });

    expect(presentation).not.toBeNull();
    expect(presentation?.filePath).toBe('src/server/lilka/messages/outbound/adapters/messages.repository.adapter.ts');
    expect(presentation?.languageBadge).toBe('TS');
    expect(presentation?.hunks).toHaveLength(2);
    expect(presentation?.additions).toBe(3);
    expect(presentation?.deletions).toBe(2);
    expect(presentation?.hunks[1]?.lines[1]?.segments?.some((segment) => segment.emphasis && segment.text === 'maxSingleFieldBytes')).toBe(true);
  });

  it('parses unified diff patches and ignores non-edit tools', () => {
    const unified = parseUnifiedDiffText(
      ['--- a/src/client/App.tsx', '+++ b/src/client/App.tsx', '@@ -1,3 +1,3 @@', ' const title = "Lilka";', '-const oldVal = 1;', '+const newVal = 2;'].join(
        '\n',
      ),
    );
    expect(unified.filePath).toBe('src/client/App.tsx');
    expect(unified.hunks).toHaveLength(1);
    expect(unified.hunks[0]?.lines.map((line) => line.kind)).toEqual(['context', 'remove', 'add']);

    expect(
      extractFileEditDiffPresentation({
        id: 'tc-read',
        name: 'read_file',
        input: JSON.stringify({ path: 'src/client/App.tsx' }),
      }),
    ).toBeNull();
  });

  it('diffs line blocks cleanly for new files and edits', () => {
    const addedOnly = diffLineBlocks('', 'line 1\nline 2');
    expect(addedOnly.map((line) => line.kind)).toEqual(['add', 'add']);
  });
});

const textPart = (value: string): AgentMsgPart => ({ type: 'text', text: value });
const reasoningPart = (value = 'thinking'): AgentMsgPart => ({ type: 'reasoning', text: value });
const toolPart = (name: string, status: 'done' | 'error' = 'done'): AgentMsgPart => ({
  type: 'tool-call',
  toolCall: { name, input: '{}', status, out: status === 'error' ? '{"error":"boom"}' : '{}' },
});

describe('ExecutionPresentation partitioning and coalescing', () => {
  it('segments consecutive tool calls into activity dropdowns while keeping reasoning and lone tools foreground', () => {
    const withError = segmentExecutionParts([textPart('intro'), reasoningPart(), toolPart('shell', 'error'), textPart('final answer')]);
    expect(withError.map((s) => s.kind)).toEqual(['foreground', 'foreground', 'foreground', 'foreground']);

    const consecutive = segmentExecutionParts([textPart('intro'), reasoningPart(), toolPart('read_file'), toolPart('shell')]);
    expect(consecutive.map((s) => s.kind)).toEqual(['foreground', 'foreground', 'activity']);
    expect(consecutive[1]?.kind === 'foreground' ? consecutive[1].part.type : null).toBe('reasoning');
    expect(consecutive[2]?.kind === 'activity' ? consecutive[2].parts.map((p) => p.type) : []).toEqual(['tool-call', 'tool-call']);

    const sandwiched = segmentExecutionParts([textPart('first'), toolPart('read_file'), toolPart('shell'), textPart('second')]);
    expect(sandwiched.map((s) => s.kind)).toEqual(['foreground', 'activity', 'foreground']);

    const loneReasoning = segmentExecutionParts([textPart('intro'), reasoningPart('solo think'), textPart('final answer')]);
    expect(loneReasoning.map((s) => s.kind)).toEqual(['foreground', 'foreground', 'foreground']);

    const loneTool = segmentExecutionParts([toolPart('shell'), textPart('done')]);
    expect(loneTool.map((s) => s.kind)).toEqual(['foreground', 'foreground']);
  });

  it('partitions tool calls into activity bucket while reasoning and text remain foreground', () => {
    const { activityParts, foregroundParts } = partitionExecutionParts([
      reasoningPart(),
      toolPart('shell', 'error'),
      toolPart('shell', 'error'),
      textPart('final answer'),
    ]);
    expect(activityParts.map((part) => part.type)).toEqual(['tool-call', 'tool-call']);
    expect(foregroundParts.map((part) => part.type)).toEqual(['reasoning', 'text']);

    const failed = partitionExecutionParts([toolPart('task', 'error'), textPart('done')]);
    expect(failed.activityParts.map((part) => part.type)).toEqual(['tool-call']);
    expect(failed.foregroundParts.map((part) => part.type)).toEqual(['text']);
  });

  it('coalesces Action Surface text continuity while preserving tool boundaries, agent names, and errors', () => {
    const surface = (): AgentMsgPart => ({
      type: 'activity',
      activity: { id: 'surface-1', kind: 'action-surface', status: 'done', payload: { phase: 'surface', at: '2026-10-03T00:00:00Z', detail: {} } },
    });

    const joined = coalesceActionSurfaceText([textPart('Olá! T'), surface(), textPart('udo **certo'), textPart(' '), surface(), textPart('sim**.')]);
    expect(joined.filter((part) => part.type === 'text')).toEqual([textPart('Olá! Tudo **certo sim**.')]);
    expect(joined.map((part) => part.type)).toEqual(['activity', 'activity', 'text']);

    const bounded = coalesceActionSurfaceText([
      textPart('Before'),
      surface(),
      toolPart('read_file'),
      textPart('After'),
      { ...textPart('Other'), agentName: 'Other' },
    ]);
    expect(bounded.map((part) => part.type)).toEqual(['activity', 'text', 'tool-call', 'text', 'text']);
    expect(bounded.filter((part) => part.type === 'text').map((part) => part.text)).toEqual(['Before', 'After', 'Other']);

    const failure = surface();
    if (failure.type === 'activity') failure.activity.status = 'error';
    expect(coalesceActionSurfaceText([textPart('Before'), failure, textPart('After')])).toEqual([textPart('Before'), failure, textPart('After')]);
  });
});

describe('secret-request helpers', () => {
  it('parses a valid __lilka_render secret_request marker and sanitizes docsUrl', () => {
    const marker = parseSecretRequestRenderMarker(
      JSON.stringify({
        __lilka_render: 'secret_request',
        scope: 'project',
        projectId: 'proj-1',
        targetPath: '/repo/.agents/.env',
        title: 'Stripe credentials',
        reason: 'Needed to run webhook verification.',
        items: [
          {
            key: 'STRIPE_SECRET_KEY',
            label: 'Stripe Secret Key',
            description: 'Use your test key',
            placeholder: 'sk_test_...',
            required: true,
            docsUrl: 'https://dashboard.stripe.com/apikeys',
          },
          { key: 'STRIPE_WEBHOOK_SECRET', required: false, docsUrl: 'javascript:alert(1)' },
          { key: 'INVALID KEY WITH SPACES' },
        ],
        alreadyConfigured: ['STRIPE_WEBHOOK_SECRET'],
        missing: ['STRIPE_SECRET_KEY'],
      }),
    );

    expect(marker).not.toBeNull();
    expect(marker?.items).toHaveLength(2);
    expect(marker?.items[0]?.docsUrl).toBe('https://dashboard.stripe.com/apikeys');
    expect(marker?.items[1]?.docsUrl).toBeUndefined();
    expect(marker?.items[1]?.required).toBe(false);
    expect(marker?.alreadyConfigured).toEqual(['STRIPE_WEBHOOK_SECRET']);
  });

  it('extracts only matching keys from pasted .env blocks', () => {
    const parsed = parseEnvPaste(
      [
        '# comment line',
        'export OPENAI_API_KEY="sk-test-123"',
        "github_token='ghp_abc_456'",
        'UNRELATED_KEY=should-be-ignored',
        'MULTILINE_SECRET="line1\\nline2"',
      ].join('\n'),
      ['OPENAI_API_KEY', 'GITHUB_TOKEN', 'MULTILINE_SECRET'],
    );

    expect(parsed).toEqual({
      OPENAI_API_KEY: 'sk-test-123',
      GITHUB_TOKEN: 'ghp_abc_456',
      MULTILINE_SECRET: 'line1\nline2',
    });
  });

  it('promotes secret_request tool calls to foreground segments instead of collapsing them into activity', () => {
    const secretPart = {
      type: 'tool-call' as const,
      toolCall: {
        id: 'tc-secret',
        name: 'request_secrets',
        input: '{}',
        out: JSON.stringify({
          __lilka_render: 'secret_request',
          scope: 'project',
          targetPath: '.agents/.env',
          items: [{ key: 'API_KEY', required: true }],
          alreadyConfigured: [],
          missing: ['API_KEY'],
        }),
        status: 'done' as const,
      },
    };
    const otherTool = {
      type: 'tool-call' as const,
      toolCall: { id: 'tc-read', name: 'read_file', input: '{"path":"a.ts"}', out: 'ok', status: 'done' as const },
    };

    expect(isPromotedSecretRequestPart(secretPart)).toBe(true);
    expect(isPromotedSecretRequestPart(otherTool)).toBe(false);

    const segments = segmentExecutionParts([otherTool, otherTool, secretPart]);
    expect(segments).toHaveLength(2);
    expect(segments[0]?.kind).toBe('activity');
    expect(segments[1]?.kind).toBe('foreground');
  });
});

describe('tool-action-summary helpers', () => {
  it('classifies tool calls and extracts concise human targets', () => {
    expect(
      classifyToolAction({
        id: 't1',
        name: 'read_file',
        input: JSON.stringify({ path: '/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/home/HomePage.tsx', startLine: 1, endLine: 75 }),
      }),
    ).toEqual({ category: 'read', target: '…/home/HomePage.tsx (L1–75)' });

    expect(
      classifyToolAction({
        id: 't2',
        name: 'run_command',
        input: JSON.stringify({ command: 'bun test --isolate test/unit/client/lilka/features/home/lilkagent-onboarding.helpers.test.ts' }),
      }),
    ).toEqual({ category: 'shell', target: 'bun test --isolate test/unit/client/lilka/features/home/lilkagent-onboa…' });

    expect(
      classifyToolAction({
        id: 't3',
        name: 'search_files',
        input: JSON.stringify({ query: 'isProviderReady', path: 'src/client/lilka' }),
      }),
    ).toEqual({ category: 'search', target: '"isProviderReady" · src/client/lilka' });
  });

  it('promotes structured file edits to foreground while grouping consecutive read/shell steps separately from reasoning', () => {
    const parts = [
      { type: 'reasoning' as const, text: 'Checking file before edit' },
      { type: 'tool-call' as const, toolCall: { id: 'r1', name: 'read_file', input: '{"path":"src/a.ts"}', out: 'ok', status: 'done' as const } },
      { type: 'tool-call' as const, toolCall: { id: 'r2', name: 'run_command', input: '{"command":"bun test"}', out: 'ok', status: 'done' as const } },
      {
        type: 'tool-call' as const,
        toolCall: {
          id: 'e1',
          name: 'edit_file',
          input: JSON.stringify({ Path: 'src/a.ts', Target: 'const x = 1;', Replacement: 'const x = 2;' }),
          out: '{"applied":1}',
          status: 'done' as const,
        },
      },
      { type: 'text' as const, text: 'Updated x.' },
    ];

    expect(isPromotedFileEditPart(parts[1])).toBe(false);
    expect(isPromotedFileEditPart(parts[3])).toBe(true);

    const segments = segmentExecutionParts(parts);
    expect(segments.map((segment) => segment.kind)).toEqual(['foreground', 'activity', 'foreground', 'foreground']);
    expect(segments[0]?.kind === 'foreground' ? segments[0].part.type : null).toBe('reasoning');
    expect(segments[1]?.kind === 'activity' ? segments[1].parts.map((p) => p.type) : []).toEqual(['tool-call', 'tool-call']);
    expect(segments[2]?.kind === 'foreground' && segments[2].part.type === 'tool-call' ? segments[2].part.toolCall.id : null).toBe('e1');
  });

  it('summarizes activity segment counts and identifies non-error internal telemetry', () => {
    const stats = summarizeActivitySegment([
      { type: 'reasoning', text: 'Plan' },
      { type: 'tool-call', toolCall: { id: '1', name: 'read_file', input: '{"path":"a.ts"}', status: 'done' } },
      { type: 'tool-call', toolCall: { id: '2', name: 'read_file', input: '{"path":"b.ts"}', status: 'done' } },
      { type: 'tool-call', toolCall: { id: '3', name: 'run_command', input: '{"command":"rg foo"}', status: 'error', errorMessage: 'not found' } },
    ]);
    expect(stats).toEqual({
      readCount: 2,
      editCount: 0,
      shellCount: 1,
      searchCount: 0,
      webCount: 0,
      otherToolCount: 0,
      hasReasoning: true,
      errorCount: 1,
      totalTools: 3,
    });

    expect(
      isInternalTelemetryPart({
        type: 'activity',
        activity: {
          id: 'c1',
          kind: 'cognitive-operation',
          status: 'done',
          payload: { operation: 'tool_selection', source: 'explicit', outcome: 'completed' },
        },
      }),
    ).toBe(true);
    expect(
      isInternalTelemetryPart({
        type: 'activity',
        activity: {
          id: 'c2',
          kind: 'cognitive-operation',
          status: 'error',
          payload: { operation: 'tool_selection', source: 'explicit', outcome: 'rejected' },
        },
      }),
    ).toBe(false);
  });
});

describe('resolveGenerationMetrics', () => {
  it('estimates historical output and average from response text and saved duration', () => {
    expect(resolveGenerationMetrics({ streaming: false, outputText: 'x'.repeat(400), duration: '20s' })).toMatchObject({
      output: 100,
      rate: 5,
      estimatedOutput: true,
      estimatedRate: true,
      firstToken: undefined,
      rateBasis: 'recorded',
    });
  });

  it('uses provider output ahead of character estimates and request duration for ACP fallback', () => {
    expect(
      resolveGenerationMetrics({
        streaming: false,
        outputText: 'x',
        usage: { outputTokens: 200 },
        telemetry: { version: 1, source: 'lilka-observed-generation', requestDurationMs: 10000, requestTimeToFirstTokenMs: 1500, estimatedOutputTokens: 50 },
      }),
    ).toMatchObject({ output: 200, rate: 20, estimatedOutput: false, firstToken: 1500, rateBasis: 'request' });
  });

  it('preserves emission averages and does not invent timings, tokens or rates', () => {
    expect(
      resolveGenerationMetrics({
        streaming: false,
        telemetry: { version: 1, source: 'lilka-observed-ai-stream', outputTokens: 60, generationIntervalMs: 2000 },
        duration: '30s',
      }),
    ).toMatchObject({ rate: 30, estimatedRate: false });
    expect(resolveGenerationMetrics({ streaming: false, outputText: 'text', duration: '0s' }).rate).toBeUndefined();
    expect(resolveGenerationMetrics({ streaming: false }).output).toBeUndefined();
    expect(resolveGenerationMetrics({ streaming: false, usage: { outputTokens: 0 }, duration: '10s' })).toMatchObject({
      output: 0,
      rate: 0,
      estimatedOutput: false,
    });
    expect(resolveGenerationMetrics({ streaming: true, usage: { outputTokens: 100 }, duration: '10s' }).rate).toBeUndefined();
  });
});
