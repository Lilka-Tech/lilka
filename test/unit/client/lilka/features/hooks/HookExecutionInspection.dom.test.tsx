import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

mock.module('@/client/lilka/service', () => ({ trpc: { hookConfigurationRouter: { inspectHookExecutions: { useQuery: () => ({ data: { items: [] } }) } } } }));

import { HookExecutionInspection, type HookInspectionItem, redactHookInspection } from '@/client/lilka/features/hooks';

const item: HookInspectionItem = {
  id: 'event-1',
  sourceScope: 'agent',
  resolutionReason: 'Agent override wins',
  conditionOutcome: 'matched',
  order: 2,
  tieBreak: 'action-a',
  executor: 'tool:read',
  failurePolicy: 'fallback',
  fallback: 'action-b',
  status: 'succeeded',
  timingMs: 18,
  attempt: 2,
  effectSummary: 'patched /output',
  correlationId: 'run-1/tool-2',
};
async function view() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<HookExecutionInspection items={[item]} />));
  return { browser, container, root };
}
async function text(assertion: (value: string) => void) {
  const result = await view();
  try {
    assertion(result.container.textContent ?? '');
  } finally {
    await act(async () => result.root.unmount());
    result.browser.happyDOM.abort();
  }
}

it('shows source scope and winning reason', () =>
  text((value) => {
    expect(value).toContain('agent');
    expect(value).toContain('Agent override wins');
  }));
it('shows condition outcome', () => text((value) => expect(value).toContain('Conditionmatched')));
it('shows order and deterministic tie-break', () => text((value) => expect(value).toContain('2 · tie-break action-a')));
it('shows referenced executor', () => text((value) => expect(value).toContain('tool:read')));
it('shows failure policy and fallback', () => text((value) => expect(value).toContain('fallback → action-b')));
it('shows status and timing', () => text((value) => expect(value).toContain('succeeded · 18ms')));
it('shows retry attempt', () => text((value) => expect(value).toContain('attempt 2')));
it('shows safe effect summary and correlation', () =>
  text((value) => {
    expect(value).toContain('patched /output');
    expect(value).toContain('run-1/tool-2');
  }));
it('redacts protected execution values', () => {
  expect(redactHookInspection('secret token bearer')).toBe('[REDACTED]');
  expect(redactHookInspection('sha256:abc')).toBe('sha256:abc');
});
