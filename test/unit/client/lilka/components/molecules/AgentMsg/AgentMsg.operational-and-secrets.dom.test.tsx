import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { OperationalResultView, parseOperationalResult } from '@/client/lilka/components/molecules/AgentMsg/OperationalResultView';
import type { OperationalResult } from '@/server/shared/types/operational-result';
import { renderWithProviders, type TrpcHandlerMap, useClientDom } from '../../../../../../harnesses/client-dom.harness';

const v1Result: OperationalResult = {
  version: 1,
  engine: { kind: 'decision', provider: 'jev', model: 'configured-selector' },
  durationMs: 45,
  outcomes: [
    {
      kind: 'decision',
      id: 'decision-1',
      evaluation: 'Next operation',
      selectedCandidateId: 'none',
      candidates: [
        { id: 'none', description: 'No action required' },
        { id: 'write', description: 'Propose memory' },
      ],
      criteria: 'No durable information in this greeting.',
      measures: {
        probability: {
          value: 0.8,
          meaning: 'exclusive_candidate_probability',
          alternatives: { none: 0.8, write: 0.2 },
        },
        confidence: { value: 0.6, meaning: 'engine_reported_confidence' },
        score: {
          value: 7,
          meaning: 'retrieval relevance',
          scale: { minimum: 0, maximum: 10 },
        },
      },
      evidence: [{ sourceId: 'conversation', messageId: 'message-1', excerpt: 'Hello' }],
    },
    {
      kind: 'conclusion',
      id: 'done',
      status: 'completed',
      result: { action: 'none' },
    },
  ],
};

describe('OperationalResultView and parseOperationalResult', () => {
  it('renders a purely decisive conclusion with distinct probability, confidence, score and source evidence (ACP-03)', () => {
    const parsed = parseOperationalResult(JSON.stringify(v1Result));
    expect(parsed).toEqual(v1Result);
    const html = renderToStaticMarkup(<OperationalResultView result={parsed!} />);
    expect(html).toContain('Decision result');
    expect(html).toContain('No action required');
    expect(html).toContain('No durable information in this greeting.');
    expect(html).toContain('Probability among exclusive candidates');
    expect(html).toContain('Confidence');
    expect(html).toContain('retrieval relevance');
    expect(html).toContain('configured-selector');
    expect(html).toContain('message-1');
    expect(html).toContain('Hello');
  });

  it('does not interpret arbitrary or malformed model JSON as an operational result (ACP-03/10)', () => {
    expect(parseOperationalResult('{"version":1,"engine":{"kind":"decision"},"outcomes":[{"kind":"decision"}]}')).toBeNull();
    expect(parseOperationalResult('Normal answer.')).toBeNull();
    expect(
      parseOperationalResult(
        JSON.stringify({
          ...v1Result,
          outcomes: [{ kind: 'execute', command: 'invented' }],
        }),
      ),
    ).toBeNull();
  });

  it('renders every operational result v2 outcome as native accessible content (S1OA-22/24)', () => {
    const v2: OperationalResult = {
      version: 2,
      engine: { kind: 'decision', provider: 'custom', model: 'Laya local' },
      effectivePolicyHash: 'policy-hash',
      capabilitySetHash: 'capability-hash',
      traceRefs: ['trace-1'],
      durationMs: 31,
      outcomes: [
        {
          kind: 'decision',
          id: 'd1',
          questionId: 'q1',
          questionKind: 'choice',
          answer: { kind: 'choice', selectedId: 'jira', probabilities: { jira: 0.9 }, confidence: 0.8 },
          disposition: 'qualified',
          threshold: 0.7,
          evidence: [],
        },
        {
          kind: 'action_proposal',
          id: 'p1',
          decisionIds: ['d1'],
          capability: { kind: 'mcp', id: 'jira.search' },
          operation: 'tool_selection',
          arguments: { owner: { value: 'me', source: 'authenticated_identity', sourceId: 'connector' } },
          effect: 'read',
          requiresConfirmation: false,
        },
        {
          kind: 'decision',
          id: 'score',
          questionId: 'rank',
          questionKind: 'score',
          answer: {
            kind: 'score',
            expected: 71,
            legend: [
              { id: 'low', label: 'Low', value: 0 },
              { id: 'high', label: 'High', value: 100 },
            ],
            probabilities: { low: 0.29, high: 0.71 },
            confidence: 0.9,
          },
          disposition: 'qualified',
          threshold: 0.7,
          evidence: [],
        },
        {
          kind: 'decision',
          id: 'noul',
          questionId: 'done',
          questionKind: 'noul',
          answer: { kind: 'noul', probabilityTrue: 0.83, confidence: 0.8 },
          disposition: 'qualified',
          threshold: 0.7,
          evidence: [],
        },
        {
          kind: 'tool_call',
          id: 't1',
          proposalId: 'p1',
          capabilityId: 'jira.search',
          arguments: { owner: 'me' },
          effectFingerprint: 'effect-1',
        },
        {
          kind: 'observation',
          id: 'o1',
          proposalId: 'p1',
          capability: { kind: 'mcp', id: 'jira.search' },
          arguments: { owner: { value: 'me', source: 'authenticated_identity', sourceId: 'connector' } },
          result: { count: 1 },
          evidence: [],
        },
        {
          kind: 'input_request',
          id: 'i1',
          requestId: 'request-1',
          checkpointVersion: 2,
          schema: { type: 'object' },
          fields: ['folder'],
        },
        {
          kind: 'conclusion',
          id: 'c1',
          status: 'partial',
          stopReason: 'mcp_timeout',
          partialResult: { tickets: 1 },
          recoverableAction: { kind: 'retry', detail: 'Retry Jira' },
        },
      ],
    };

    const parsed = parseOperationalResult(JSON.stringify(v2));
    expect(parsed).toEqual(v2);
    const html = renderToStaticMarkup(<OperationalResultView result={parsed!} />);
    expect(html).toContain('choice: jira');
    expect(html).toContain('score: 71');
    expect(html).toContain('High: 100');
    expect(html).toContain('high: 0.71');
    expect(html).toContain('noul: 0.83');
    expect(html).toContain('Probability true');
    expect(html).toContain('tool_selection');
    expect(html).toContain('authenticated_identity');
    expect(html).toContain('jira.search');
    expect(html).toContain('Input required:');
    expect(html).toContain('folder');
    expect(html).toContain('partial: mcp_timeout');
    expect(html).toContain('Partial result');
    expect(html).toContain('Recovery: retry');
  });

  it('renders only declared collection fields and preserves a safe raw fallback (S1OA-23)', () => {
    const base = {
      version: 2 as const,
      engine: { kind: 'decision' as const, provider: 'custom' },
      effectivePolicyHash: 'p',
      capabilitySetHash: 'c',
      traceRefs: [],
      durationMs: 1,
    };
    const table = parseOperationalResult(
      JSON.stringify({
        ...base,
        outcomes: [
          {
            kind: 'collection',
            id: 'tickets',
            sourceObservationId: 'o1',
            presentation: { kind: 'table', columns: [{ key: 'key', label: 'Ticket' }] },
            rows: [{ key: 'ABC-1', secret: 'must-not-render-in-table' }],
          },
        ],
      }),
    );
    const tableHtml = renderToStaticMarkup(<OperationalResultView result={table!} />);
    expect(tableHtml).toContain('Ticket');
    expect(tableHtml).toContain('ABC-1');
    expect(tableHtml).not.toContain('must-not-render-in-table');

    const raw = parseOperationalResult(
      JSON.stringify({
        ...base,
        outcomes: [
          {
            kind: 'collection',
            id: 'raw',
            sourceObservationId: 'o1',
            presentation: { kind: 'raw' },
            raw: { unknown: 'kept' },
          },
        ],
      }),
    );
    const rawHtml = renderToStaticMarkup(<OperationalResultView result={raw!} />);
    expect(rawHtml).toContain('Raw collection');
    expect(rawHtml).toContain('kept');
  });

  it('S1OA-34/35/36 renders an actionable empty-authority result without duplicate empty arrays', () => {
    const parsed = parseOperationalResult(
      JSON.stringify({
        version: 2,
        engine: { kind: 'decision', provider: 'not_invoked' },
        effectivePolicyHash: 'policy',
        capabilitySetHash: 'empty',
        traceRefs: [],
        durationMs: 4,
        outcomes: [
          {
            kind: 'conclusion',
            id: 'conclusion',
            status: 'partial',
            stopReason: 'no_authorized_capabilities',
            failedOperation: { operation: 'loop' },
            partialResult: [],
            result: [],
            recoverableAction: { kind: 'none' },
          },
        ],
      }),
    );
    const html = renderToStaticMarkup(<OperationalResultView result={parsed!} />);
    expect(html).toContain('No decision engine invoked');
    expect(html).toContain('No capability authorized for this request.');
    expect(html).toContain('Recovery: none');
    expect(html).not.toContain('Partial result</span><pre>[]</pre>');
    expect(html).not.toContain('<pre>[]</pre>');
  });
});

describe('SecretRequestCard', () => {
  useClientDom();

  it('saves secrets via tRPC and sends only key names (never secret values) when continuing', async () => {
    let configuredNames: string[] = [];
    const savedPayloads: Array<unknown> = [];
    const continuedMessages: string[] = [];

    const trpcHandlers: TrpcHandlerMap = {
      'localSecretRouter.queryScopedSecretsStatus': () => ({
        scope: 'project',
        targetPath: '/repo/.agents/.env',
        configuredNames,
      }),
      'localSecretRouter.saveScopedSecrets': (input: { entries: Array<{ name: string; value: string }> }) => {
        savedPayloads.push(input);
        configuredNames = [...new Set([...configuredNames, ...input.entries.map((entry) => entry.name)])];
        return {
          scope: 'project',
          targetPath: '/repo/.agents/.env',
          savedNames: input.entries.map((entry) => entry.name),
        };
      },
    };

    const { SecretRequestCard } = await import('@/client/lilka/components/molecules/AgentMsg/SecretRequestCard');
    const view = await renderWithProviders(
      <SecretRequestCard
        projectId="00000000-0000-4000-8000-000000000101"
        onContinue={(text) => continuedMessages.push(text)}
        marker={{
          scope: 'project',
          targetPath: '/repo/.agents/.env',
          title: 'Configure GitHub access',
          reason: 'Required to open pull requests.',
          items: [
            { key: 'GITHUB_TOKEN', label: 'GitHub Token', required: true },
            { key: 'OPTIONAL_HOOK', required: false },
          ],
          alreadyConfigured: [],
          missing: ['GITHUB_TOKEN', 'OPTIONAL_HOOK'],
        }}
      />,
      { trpcHandlers, strictTrpc: false },
    );

    expect(view.container.textContent).toContain('Configure GitHub access');
    expect(view.container.textContent).toContain('GITHUB_TOKEN');
    expect(view.container.textContent).toContain('.agents/.env');

    const input = view.container.querySelector('input[aria-label="GITHUB_TOKEN"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.type).toBe('password');

    const secretValue = 'ghp_super_secret_do_not_leak_12345';
    await view.type(input, secretValue);

    const submitButton = view.container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitButton).toBeTruthy();
    expect(submitButton.disabled).toBe(false);

    await view.click(submitButton);

    await view.waitFor(() => {
      expect(savedPayloads).toHaveLength(1);
    });
    expect(savedPayloads[0]).toEqual({
      scope: 'project',
      projectId: '00000000-0000-4000-8000-000000000101',
      entries: [{ name: 'GITHUB_TOKEN', value: secretValue }],
    });

    expect(continuedMessages).toHaveLength(1);
    expect(continuedMessages[0]).toContain('GITHUB_TOKEN');
    expect(continuedMessages[0]).not.toContain(secretValue);
    expect(view.container.textContent).not.toContain(secretValue);
  });
});
