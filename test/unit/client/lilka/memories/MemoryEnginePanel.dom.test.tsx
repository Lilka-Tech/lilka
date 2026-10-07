import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';

let account = 'account-A';
let configurationEnabled = true;
const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
const document = {
  schemaVersion: 1,
  stages: [{ kind: 'extraction', executor: 'memory.extract.v1', prompt: 'Select durable facts', options: {} }],
  selection: { minimumSources: 1, allowHypotheses: false, personalKnowledge: true },
  retrieval: { strategy: 'text-v1', maxResults: 8, maxCharacters: 24000 },
};
const records = new Map<string, any[]>();
let evaluations: any[] = [];
const writes: any[] = [];
const resolutions: any[] = [];
const pending: Array<() => void> = [];
const query = (name: string, read: (input: any) => any) => ({
  useQuery: (input: any, options: any = {}) => useQuery({ queryKey: [name, input], queryFn: async () => read(input), enabled: options.enabled }),
});
const mutation = (execute: (input: any) => Promise<any>) => ({ useMutation: (options: any) => useMutation({ mutationFn: execute, ...options }) });
const utilities = {
  memoryEngineRouter: { invalidate: () => cache.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'settings' }) },
  improvementRouter: { queryProposals: { invalidate: async () => {} } },
};
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utilities,
    improvementRouter: {
      queryLearningRuntimeStatus: query('runtime', () => ({
        queued: 1,
        running: 0,
        failed: 0,
        oldestQueuedAt: null,
        replay: { lastAttemptAt: null, lastSuccessAt: null, lastErrorCode: null },
      })),
      queryProposals: query('proposals', () => []),
      resolveLearningSignal: { useMutation: () => ({ mutate: () => {}, isPending: false, error: null }) },
      queryLearningSignals: query('learning', (input) => [
        {
          id: 'signal-' + input.expectedPrincipal,
          principalId: input.expectedPrincipal,
          scope: { type: 'user' },
          state: 'awaiting-resolution',
          input: {
            problem: 'Private feedback ' + input.expectedPrincipal,
            cause: { status: 'confirmed', explanation: 'Preserved evidence' },
            routes: [{ targetType: 'skill', title: 'Improve procedure', reason: 'Missing validation' }],
          },
          proposalIds: [],
          errorCode: null,
        },
      ]),
    },
    userSettingsRouter: { queryUserSettings: query('settings', () => ({ id: 'offline', activeAccountId: account })) },
    skillRouter: { querySkills: query('skills', () => []) },
    memoryEngineRouter: {
      listEngineRevisions: query('revisions', () => []),
      resolveEngineCandidate: mutation(async (input) => {
        resolutions.push(input);
        return {};
      }),
      createEngineRollbackDraft: mutation(async () => ({})),
      readEngine: query('active', (input) => ({
        binding: {
          scope: `user:${input.expectedPrincipal}`,
          revision: 1,
          configuration: { enabled: configurationEnabled, maxCandidates: 30, maxCharacters: 24000 },
        },
        definition: { name: `Engine ${input.expectedPrincipal}` },
        revision: { id: 'active-v1', number: 1, document },
      })),
      listEngineDrafts: query('drafts', (input) => records.get(input.expectedPrincipal) ?? []),
      listEngineEvaluations: query('evaluations', () => evaluations),
      listEngineCandidates: query('candidates', (input) => ({
        records: [{ id: 'candidate', input: { title: `Candidate ${input.expectedPrincipal}`, kind: 'decision' }, state: 'awaiting-resolution', revision: 3 }],
        total: 1,
      })),
      listMemoryDomains: query('domains', () => []),
      previewEngineMigration: query('migration', () => ({
        digest: 'digest',
        pending: true,
        customized: true,
        agencies: [],
        hooks: [{ enabled: false }],
        checkpoint: null,
        historyReplay: false,
      })),
      engineSyncStatus: query('sharing', () => ({ root: null, path: 'memory-engines/active.json', enabled: false, pending: 0, conflict: null, errors: [] })),
      createEngineDraft: mutation(async (input) => {
        const draft = { id: '00000000-0000-4000-8000-000000000001', revision: 1, state: 'draft', digest: 'v1', document };
        records.set(input.expectedPrincipal, [draft]);
        return draft;
      }),
      updateEngineDraft: mutation(
        (input) =>
          new Promise((resolve) => {
            writes.push(input);
            pending.push(() => {
              const draft = { ...records.get(input.expectedPrincipal)![0], document: input.document, revision: 2, digest: 'v2' };
              records.set(input.expectedPrincipal, [draft]);
              resolve(draft);
            });
          }),
      ),
      evaluateEngineDraft: mutation(async () => {
        const evaluation = { id: 'eval', draftDigest: 'v1', draftRevision: 1, passed: true, fixtureVersion: 'fixtures-v1', report: { isolated: true } };
        evaluations = [evaluation];
        return evaluation;
      }),
      proposeEngineActivation: mutation(async (input) => {
        writes.push(input);
        return { id: 'proposal', status: 'pending' };
      }),
      configureEngine: mutation(async (input) => {
        configurationEnabled = input.configuration.enabled;
        return {};
      }),
      migrateEngineConfiguration: mutation(async () => ({ checkpoint: null })),
      saveMemoryDomain: mutation(async () => ({})),
      syncEngine: mutation(async () => ({})),
      resolveEngineConflict: mutation(async () => ({})),
    },
  },
}));
async function flush() {
  for (let i = 0; i < 3; i++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
}
it('shows scoped configuration/candidates and requires exact evaluated draft, preserving dirty editor and stale-account callback', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    MutationObserver: window.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { MemoryEnginePanel } = await import('@/client/lilka/features/memories/components/MemoryEnginePanel');
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={cache}>
        <MemoryEnginePanel target={{ scopeType: 'user' as any }} />
      </QueryClientProvider>,
    );
  });
  await flush();
  expect(container.textContent).toContain('Engine account-A');
  expect(container.textContent).not.toContain('Candidate account-A');
  expect(container.textContent).toContain('Private feedback account-A');
  const expand = container.querySelector<HTMLButtonElement>('button[aria-label="Expand section Memory engine"]')!;
  expect(expand.getAttribute('aria-expanded')).toBe('false');
  await act(async () => {
    expand.click();
  });
  await flush();
  expect(container.textContent).toContain('Candidate account-A');
  expect(container.textContent).toContain('Private feedback account-A');
  expect(container.textContent).toContain('This feedback is private.');
  await act(async () => {
    (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Discard candidate') as HTMLButtonElement).click();
  });
  await flush();
  expect(resolutions[0]).toMatchObject({ expectedPrincipal: 'account-A', expectedRevision: 3, resolution: 'discard', id: 'candidate' });
  expect(container.textContent).toContain('Existing customization');
  const button = (name: string) =>
    Array.from(container.querySelectorAll('button'))
      .reverse()
      .find((item) => item.textContent === name)!;
  await act(async () => {
    button('Create draft').click();
  });
  await flush();
  expect(button('Propose activation').disabled).toBe(true);
  await act(async () => {
    button('Evaluate draft').click();
  });
  await flush();
  expect(button('Propose activation').disabled).toBe(false);
  const editor = container.querySelector('textarea')!;
  const changed = { ...document, stages: [{ ...document.stages[0], prompt: 'User changed classification' }] };
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(editor, JSON.stringify(changed));
    editor.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await flush();
  expect(button('Propose activation').disabled).toBe(true);
  await act(async () => {
    await cache.invalidateQueries({ queryKey: ['drafts'] });
  });
  await flush();
  expect(editor.value).toContain('User changed classification');
  await act(async () => {
    container.querySelector<HTMLButtonElement>('button[aria-label="Collapse section Memory engine"]')!.click();
  });
  expect(container.querySelector('textarea')).toBeNull();
  expect(container.textContent).toContain('Private feedback account-A');
  await act(async () => {
    container.querySelector<HTMLButtonElement>('button[aria-label="Expand section Memory engine"]')!.click();
  });
  await flush();
  expect(container.querySelector('textarea')!.value).toContain('User changed classification');
  await act(async () => {
    button('Save draft').click();
  });
  await flush();
  expect(writes[0].expectedPrincipal).toBe('account-A');
  expect(writes[0].expectedRevision).toBe(1);
  account = 'account-B';
  await act(async () => {
    await cache.invalidateQueries({ queryKey: ['settings'] });
  });
  await flush();
  expect(container.textContent).toContain('Engine account-B');
  expect(container.textContent).not.toContain('Candidate account-A');
  expect(container.textContent).not.toContain('Private feedback account-A');
  expect(container.textContent).toContain('Private feedback account-B');
  expect(container.querySelector('button[aria-label="Expand section Memory engine"]')?.getAttribute('aria-expanded')).toBe('false');
  expect(container.querySelector('textarea')).toBeNull();
  await act(async () => {
    pending.shift()!();
  });
  await flush();
  expect(container.textContent).toContain('Engine account-B');
  expect(container.querySelector('textarea')).toBeNull();
  await act(async () => {
    root.unmount();
  });
  window.happyDOM.abort();
  cache.clear();
});
