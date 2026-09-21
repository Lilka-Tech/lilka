import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

let resumeInput: Record<string, unknown> | null = null;
let cancelInput: Record<string, unknown> | null = null;
let resumeError: Error | null = null;

mock.module('@/client/lilka/service', () => ({
  trpc: {
    messageRouter: {
      resumeClosedExecution: {
        useMutation: (options: { onSuccess?: () => void }) => ({
          mutate: (input: Record<string, unknown>) => {
            resumeInput = input;
            options.onSuccess?.();
          },
          isPending: false,
          error: resumeError,
        }),
      },
      cancelConversationGeneration: {
        useMutation: (options: { onSuccess?: () => void }) => ({
          mutate: (input: Record<string, unknown>) => {
            cancelInput = input;
            options.onSuccess?.();
          },
          isPending: false,
        }),
      },
    },
  },
}));

const run = {
  runId: '00000000-0000-4000-8000-000000000501',
  conversationId: '00000000-0000-4000-8000-000000000502',
  status: 'waiting_input' as const,
  startedAt: new Date().toISOString(),
  conversationTitle: 'Waiting Laya run',
  projectId: null,
  executorKind: 'closed' as const,
  effectivePolicyHash: 'policy-hash',
  capabilitySetHash: 'capability-hash',
  stepCount: 2,
  effectCount: 1,
  closedTrace: [
    { sequence: 3, kind: 'stop' as const, questionKind: 'noul' as const, durationMs: 2, outcome: 'done' },
    {
      sequence: 2,
      kind: 'effect' as const,
      argumentProvenance: { path: 'user_input' },
      durationMs: 12,
      outcome: 'completed',
    },
    {
      sequence: 1,
      kind: 'decision' as const,
      questionKind: 'choice' as const,
      confidence: 0.91,
      probability: 0.8,
      fallback: 'none',
      durationMs: 4,
      outcome: 'execute',
    },
  ],
  waitingInput: {
    requestId: 'request-1',
    version: 4,
    fields: ['folder', 'recursive'],
    schema: {
      type: 'object',
      properties: { folder: { type: 'string', title: 'Folder name' }, recursive: { type: 'boolean', title: 'Search recursively' } },
      required: ['folder'],
    },
  },
};

it('renders and submits schema-derived waiting input with ordered semantic trace at narrow width (S1OA-10/24/25)', async () => {
  const browser = new Window({ width: 390, height: 844 });
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { ConversationRunDetails } = await import('@/client/lilka/features/console/views/AgentsView/tabs/RunsTab');
  const container = document.createElement('div');
  const root = createRoot(container);
  let changed = 0;
  try {
    await act(async () =>
      root.render(
        <ConversationRunDetails
          title="Waiting Laya run"
          href={null}
          onChanged={() => {
            changed += 1;
          }}
          run={run}
        />,
      ),
    );
    expect(container.textContent).toContain('policy-hash');
    expect(container.textContent).toContain('capability-hash');
    const trace = container.querySelector('[aria-label="Ordered closed runtime trace"]');
    expect(trace?.textContent).toContain('1. decision · choice · confidence 0.91 · probability 0.8 · fallback none · execute · 4ms');
    expect(trace?.textContent).toContain('2. effect · provenance path=user_input · completed · 12ms');
    expect(trace?.textContent).toContain('3. stop · noul · done · 2ms');
    expect([...trace!.querySelectorAll('li')].map((item) => item.textContent?.trim())).toEqual([
      '1. decision · choice · confidence 0.91 · probability 0.8 · fallback none · execute · 4ms',
      '2. effect · provenance path=user_input · completed · 12ms',
      '3. stop · noul · done · 2ms',
    ]);
    const folder = container.querySelector('input[type="text"]') as HTMLInputElement;
    await act(async () => {
      folder.value = 'src';
      folder.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    await act(async () => (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(resumeInput).toEqual({ runId: run.runId, expectedVersion: 4, values: { folder: 'src', recursive: true } });
    expect(changed).toBe(1);
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Cancel run')?.click());
    expect(cancelInput).toEqual({ runId: run.runId, conversationId: run.conversationId });
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('explains stale optimistic resume without dropping the form', async () => {
  resumeError = new Error('Checkpoint version is stale');
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { ConversationRunDetails } = await import('@/client/lilka/features/console/views/AgentsView/tabs/RunsTab');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ConversationRunDetails title="Stale" href={null} onChanged={() => undefined} run={run} />));
    expect(container.textContent).toContain('This form is stale. Reload the run and try again.');
    expect(container.querySelector('form')).not.toBeNull();
  } finally {
    resumeError = null;
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
