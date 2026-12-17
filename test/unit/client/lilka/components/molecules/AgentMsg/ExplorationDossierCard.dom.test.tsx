import { describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { AgentMsgPart, AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg/AgentMsg.helpers';
import { segmentExecutionParts } from '@/client/lilka/components/molecules/AgentMsg/ExecutionPresentation';
import { ExplorationDossierCard } from '@/client/lilka/components/molecules/AgentMsg/ExplorationDossierCard';
import { extractExplorationDossierPresentation } from '@/client/lilka/components/molecules/AgentMsg/exploration-dossier.helpers';
import { isPromotedExplorationDossierPart } from '@/client/lilka/components/molecules/AgentMsg/tool-action-summary.helpers';

const SAMPLE_DOSSIER_OUTPUT = JSON.stringify({
  status: 'completed',
  stopReason: 'stop_confidence_reached',
  objective: 'Find checkout timeout root cause across Datadog and code',
  model: { id: 'laya-local', name: 'laya-local', provider: 'local-laya', contextWindow: 4096 },
  metrics: {
    steps: 3,
    providerCalls: 5,
    toolExecutions: 4,
    evidenceCount: 2,
    findingCount: 1,
    durationMs: 420,
  },
  findings: [
    {
      id: 'finding:2:1',
      category: 'error_handling',
      severity: 'high',
      title: 'Swallowed timeout in checkout-api',
      summary: 'Empty catch hides Redis lock expiration',
      confidence: 0.88,
      citations: [{ kind: 'file', ref: 'src/checkout/lock.ts', startLine: 42, endLine: 55 }],
      evidenceIds: ['ev:1'],
    },
  ],
  evidence: [
    {
      id: 'ev:1',
      pack: 'mcp:datadog',
      toolId: 'dd_search_logs',
      step: 1,
      summary: 'Datadog returned 3 error logs for service:checkout-api',
      excerpt: '[error] RedisLockTimeout trace_id=abc123',
      arguments: { service: 'checkout-api', status: 'error' },
      citations: [{ kind: 'mcp_trace', ref: 'datadog:trace:abc123' }],
      relevanceScore: 3.8,
    },
  ],
  entityPoolStats: { service: 2, trace_id: 1, path: 3 },
  trace: [
    { sequence: 1, step: 0, kind: 'bootstrap', toolId: 'mcp', durationMs: 20, outcome: 'mcp_catalogs:2' },
    { sequence: 2, step: 0, kind: 'decision_pass', selectedOptionId: 't:0', confidence: 0.78, stopProbability: 0.25, durationMs: 32, outcome: 't:0' },
    { sequence: 3, step: 1, kind: 'probe', toolId: 'dd_search_logs', beamSize: 2, durationMs: 95, outcome: 'ok:ev:1' },
  ],
  markdown: '# Exploration Dossier',
});

describe('ExplorationDossierCard', () => {
  it('promotes decision_explore tool calls to foreground execution segments', () => {
    const toolCall: AgentMsgToolCall = {
      id: 'tc-1',
      name: 'decision_explore',
      input: '{"objective":"Find timeout"}',
      out: SAMPLE_DOSSIER_OUTPUT,
      status: 'done',
    };
    const part: AgentMsgPart = { type: 'tool-call', toolCall };

    expect(isPromotedExplorationDossierPart(part)).toBe(true);
    const segments = segmentExecutionParts([{ type: 'reasoning', text: 'Planning' }, part]);
    expect(segments.some((seg) => seg.kind === 'foreground' && seg.part === part)).toBe(true);
  });

  it('renders findings, evidence, decisions trace, and entity pool tabs interactively', async () => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    const host = browser.document.createElement('div');
    browser.document.body.append(host);
    const root = createRoot(host as unknown as HTMLElement);

    const presentation = extractExplorationDossierPresentation({
      id: 'tc-1',
      name: 'decision_explore',
      input: '{}',
      out: SAMPLE_DOSSIER_OUTPUT,
      status: 'done',
    });
    expect(presentation).not.toBeNull();

    await act(async () => root.render(<ExplorationDossierCard presentation={presentation!} defaultOpen />));

    expect(host.querySelector('[data-exploration-dossier-card="true"]')).not.toBeNull();
    expect(host.textContent).toContain('Swallowed timeout in checkout-api');
    expect(host.textContent).toContain('src/checkout/lock.ts:L42-55');
    expect(host.textContent).toContain('datadog:trace:abc123');

    const tabs = [...host.querySelectorAll('[role="tab"]')] as HTMLButtonElement[];
    expect(tabs).toHaveLength(3);

    await act(async () => tabs[1]!.click());
    expect(host.textContent).toContain('dd_search_logs');
    expect(host.textContent).toContain('conf 78%');

    await act(async () => tabs[2]!.click());
    expect(host.textContent).toContain('trace_id');
    expect(host.textContent).toContain('stop_confidence_reached');

    await act(async () => root.unmount());
    await browser.happyDOM.close();
  });
});
