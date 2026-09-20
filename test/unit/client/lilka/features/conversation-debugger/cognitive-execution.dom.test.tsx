import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const selector = {
  kind: 'decision',
  id: '30000000-0000-4000-8000-000000000001',
};
const writer = { kind: 'model', id: '30000000-0000-4000-8000-000000000002' };
const event = (sequence: number, payload: Record<string, unknown>) => ({
  id: `cognitive-${sequence}`,
  type: 'cognitive.operation',
  sequence,
  occurredAt: new Date('2026-09-19T12:00:00Z'),
  payload,
});

it('shows cognitive choices, fallback, escalation and policy provenance in the existing execution activity (CRU-26)', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { AgentActivityTimeline } = await import('@/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskActivityTimeline');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const requested = event(1, {
    operation: 'tool_selection',
    engine: selector,
    engineName: 'Local selector',
    source: 'explicit',
    outcome: 'requested',
  });
  const completed = event(2, {
    operation: 'memory_selection',
    engine: selector,
    engineName: 'Local selector',
    source: 'explicit',
    outcome: 'completed',
    summary: '2 validated selections',
  });
  const fallback = event(3, {
    operation: 'tool_selection',
    engine: selector,
    engineName: 'Local selector',
    destination: writer,
    destinationName: 'Local writer',
    source: 'explicit',
    outcome: 'fallback',
    reason: 'timeout',
  });
  const escalated = event(4, {
    operation: 'tool_arguments',
    engine: selector,
    escalationOperation: 'generation',
    source: 'explicit',
    outcome: 'escalated',
    reason: 'unsupported',
  });
  const skipped = event(5, {
    operation: 'knowledge_selection',
    source: 'legacy',
    outcome: 'skipped',
    reason: 'route_missing',
  });
  const rejected = event(6, {
    operation: 'coding',
    engine: writer,
    source: 'explicit',
    outcome: 'rejected',
    reason: 'Engine is denied',
  });
  try {
    await act(async () => root.render(<AgentActivityTimeline events={[requested]} snapshots={[]} grouped={false} />));
    expect(container.textContent).toContain('Tool selection · Requested');
    expect(container.textContent).toContain('Local selector');
    await act(async () =>
      root.render(<AgentActivityTimeline events={[requested, completed, fallback, escalated, skipped, rejected]} snapshots={[]} grouped={false} />),
    );
    expect(container.textContent).toContain('Memory selection · Completed');
    expect(container.textContent).toContain('Local selector → Local writer');
    expect(container.textContent).toContain('Engine timed out');
    expect(container.textContent).toContain('Tool arguments · Escalated');
    expect(container.textContent).toContain('Generation');
    expect(container.textContent).toContain('Knowledge selection · Skipped');
    expect(container.textContent).toContain('Legacy policy');
    const rejection = [...container.querySelectorAll('details')].find((details) =>
      details.querySelector('summary')?.textContent?.includes('Coding · Rejected'),
    );
    expect(rejection?.open).toBe(true);
    expect(rejection?.textContent).toContain('Engine is denied');
    expect(rejection?.textContent).toContain(`model:${writer.id}`);
    expect(rejection?.textContent).toContain('Explicit policy');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});

it('renders only cognitive audit fields and redacts credentials embedded in reasons and summaries (CRU-26)', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { CognitiveOperationDetails } = await import('@/client/lilka/components/molecules/CognitiveOperationDetails');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <CognitiveOperationDetails
          event={event(1, {
            operation: 'coding',
            engine: writer,
            outcome: 'rejected',
            source: 'explicit',
            reason: 'Authorization: Bearer should-not-appear',
            summary: 'apiKey=also-private',
            apiKey: 'also-private',
            unrelatedContext: 'PRIVATE_CONTEXT',
          })}
        />,
      ),
    );
    expect(container.textContent).toContain('Coding');
    expect(container.textContent).toContain('Rejected');
    expect(container.textContent).toContain('Policy source');
    expect(container.textContent).toContain('[REDACTED]');
    expect(container.textContent).not.toContain('should-not-appear');
    expect(container.textContent).not.toContain('also-private');
    expect(container.textContent).not.toContain('PRIVATE_CONTEXT');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
