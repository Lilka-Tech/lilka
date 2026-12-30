import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';

const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
const principal = 'guard-account';
const invalidations: string[] = [];
const writes: any[] = [];
let finishWrite: (() => void) | undefined;
let finishDraft: (() => void) | undefined;
let finishValidation: (() => void) | undefined;
const engineDocument = {
  schemaVersion: 1,
  stages: [{ kind: 'extraction', executor: 'memory.extract.v1', prompt: 'Durable evidence', options: {} }],
  selection: { minimumSources: 1, allowHypotheses: false, personalKnowledge: false },
  retrieval: { strategy: 'text-v1', maxResults: 8, maxCharacters: 24000 },
};
const memories = new Map([
  ['memory.md', { path: 'memory.md', title: 'Principal', body: 'Principal body', revision: 3 }],
  ['facts/a.md', { path: 'facts/a.md', title: 'Secondary A', body: 'Original A', revision: 7 }],
  ['facts/b.md', { path: 'facts/b.md', title: 'Secondary B', body: 'Original B', revision: 8 }],
]);
let drafts = [
  { id: 'draft-a', revision: 3, state: 'draft', digest: 'a', document: engineDocument },
  {
    id: 'draft-b',
    revision: 8,
    state: 'draft',
    digest: 'b',
    document: { ...engineDocument, stages: [{ ...engineDocument.stages[0], prompt: 'Second draft' }] },
  },
];
let proposal = {
  id: 'auto-skill',
  source: 'eval-engine',
  targetType: 'skill',
  targetName: 'Owned skill',
  title: 'Validated automatic skill',
  rationale: 'Source feedback',
  proposedChange: { learningPackage: true, files: [{ path: 'SKILL.md', content: 'Owned procedure' }] },
  validationPlan: 'Run isolated validation',
  riskAssessment: null,
  status: 'pending',
  metadata: {},
};
const query = (name: string, read: (input: any) => any) => ({
  useQuery: (input?: any, options: any = {}) => useQuery({ queryKey: [name, input ?? null], queryFn: async () => read(input), enabled: options.enabled }),
});
const mutation = (execute: (input: any) => Promise<any> = async () => ({})) => ({
  useMutation: (options: any = {}) => useMutation({ mutationFn: execute, ...options }),
});
const invalidate = (name: string) => async () => {
  invalidations.push(name);
  await cache.invalidateQueries({ queryKey: [name] });
};
const utils = {
  memoryRouter: Object.fromEntries(
    [
      'listMemories',
      'readMemory',
      'searchMemories',
      'memorySyncStatus',
      'queryPrincipalInjection',
      'previewMemoryMigration',
      'listMemoryDirectoryTree',
      'readMemoryFile',
    ].map((name) => [name, { invalidate: invalidate(name) }]),
  ),
  memoryEngineRouter: {
    invalidate: async () => {
      invalidations.push('engine');
      await cache.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('engine') });
    },
  },
  evalRouter: {
    queryProposals: { invalidate: invalidate('proposals') },
    listSuites: { invalidate: invalidate('suites') },
    listRuns: { invalidate: invalidate('runs') },
  },
  skillRouter: { querySkills: { invalidate: invalidate('skills') } },
  notificationRouter: { getPreferences: { invalidate: invalidate('preferences') } },
};
mock.module('@/client/lilka/features/evals/components/CreateEvalProposalDialog', () => ({ CreateEvalProposalDialog: () => null }));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utils,
    userSettingsRouter: { queryUserSettings: query('settings', () => ({ id: 'offline', activeAccountId: principal })) },
    notificationRouter: {
      getPreferences: query('preferences', () => ({ evalProposal: true, autoApplyEvalPolicy: 'always' })),
      updatePreferences: mutation(),
    },
    skillRouter: { querySkills: query('skills', () => []) },
    memoryRouter: {
      listMemories: query('listMemories', () => ({ records: [...memories.values()], total: 3 })),
      readMemory: query('readMemory', (input) => memories.get(input.path)),
      listMemoryDirectoryTree: query('listMemoryDirectoryTree', () => ({
        root: '/test/.agents/memories',
        entries: [
          {
            kind: 'directory',
            name: 'facts',
            relativePath: 'facts',
            children: [
              { kind: 'file', name: 'a.md', relativePath: 'facts/a.md', sizeBytes: 10 },
              { kind: 'file', name: 'b.md', relativePath: 'facts/b.md', sizeBytes: 10 },
            ],
          },
        ],
      })),
      readMemoryFile: query('readMemoryFile', (input) => {
        const row = memories.get(input.relativePath);
        if (!row) return null;
        return { relativePath: row.path, content: row.body, sizeBytes: row.body.length, updatedAt: '2026-12-15T00:00:00.000Z' };
      }),
      writeMemoryFile: mutation(
        (input) =>
          new Promise((resolve) => {
            writes.push(input);
            finishWrite = () => {
              memories.set(input.relativePath, { path: input.relativePath, title: input.relativePath, body: input.content, revision: 8 });
              resolve({ relativePath: input.relativePath, sizeBytes: input.content.length, updatedAt: '2026-12-15T00:00:00.000Z' });
            };
          }),
      ),
      createMemoryDirectory: mutation(),
      deleteMemoryEntry: mutation(),
      searchMemories: query('searchMemories', () => ({ records: [], total: 0 })),
      previewMemoryMigration: query('previewMemoryMigration', () => ({ files: [] })),
      memorySyncStatus: query('memorySyncStatus', () => ({ enabled: false, pending: 0, errors: [], conflicts: [] })),
      queryPrincipalInjection: query('queryPrincipalInjection', () => ({ enabled: true })),
      writeMemory: mutation(
        (input) =>
          new Promise((resolve) => {
            writes.push(input);
            finishWrite = () => {
              memories.set(input.path, { ...input, revision: input.expectedRevision + 1 });
              resolve({});
            };
          }),
      ),
      deleteMemory: mutation(),
      moveMemory: mutation(),
      syncMemories: mutation(),
      resolveMemoryConflict: mutation(),
      resolveMemoryMigration: mutation(),
      updatePrincipalInjection: mutation(),
    },
    memoryEngineRouter: {
      readEngine: query('engineActive', () => ({
        binding: { revision: 2, scope: 'project:test', configuration: { enabled: true, maxCandidates: 30, maxCharacters: 24000 } },
        definition: { name: 'Owned engine' },
        revision: { id: 'v2', number: 2, document: engineDocument },
      })),
      listEngineRevisions: query('engineRevisions', () => []),
      listEngineDrafts: query('engineDrafts', () => drafts),
      listEngineEvaluations: query('engineEvaluations', () => []),
      listEngineCandidates: query('engineCandidates', () => ({ records: [], total: 0 })),
      listMemoryDomains: query('engineDomains', () => []),
      previewEngineMigration: query('engineMigration', () => ({ pending: false, agencies: [], hooks: [] })),
      updateEngineDraft: mutation(
        (input) =>
          new Promise((resolve) => {
            writes.push(input);
            finishDraft = () => {
              drafts = drafts.map((d) => (d.id === input.draftId ? { ...d, document: input.document, revision: d.revision + 1 } : d));
              resolve({});
            };
          }),
      ),
      createEngineDraft: mutation(),
      createEngineRollbackDraft: mutation(),
      resolveEngineCandidate: mutation(),
      evaluateEngineDraft: mutation(),
      proposeEngineActivation: mutation(),
      configureEngine: mutation(),
      migrateEngineConfiguration: mutation(),
      saveMemoryDomain: mutation(),
    },
    evalRouter: {
      queryProposals: query('proposals', () => [proposal]),
      queryEvalSignals: query('signals', () => []),
      queryEvalRuntimeStatus: query('runtime', () => ({ queued: 0, running: 0, failed: 0, replay: {} })),
      resolveEvalSignal: mutation(),
      listSuites: query('suites', () => []),
      listRuns: query('runs', () => []),
      listCombinedSignals: query('combinedSignals', () => []),
      runProposalComparison: mutation(),
      validateSkillProposal: mutation(
        (input) =>
          new Promise((resolve) => {
            writes.push(input);
            finishValidation = () => {
              proposal = { ...proposal, status: 'applied' };
              resolve({ passed: true, scripts: [] });
            };
          }),
      ),
      applyProposal: mutation(),
      rejectProposal: mutation(),
      deriveCompensatingProposal: mutation(),
    },
  },
}));
async function flush() {
  for (let i = 0; i < 4; i++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
}
async function setup() {
  cache.clear();
  writes.length = 0;
  invalidations.length = 0;
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  });
  const { createRoot } = await import('react-dom/client');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as unknown as HTMLElement);
  const render = async (component: any) => {
    await act(async () => root.render(<QueryClientProvider client={cache}>{component}</QueryClientProvider>));
    await flush();
  };
  const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const edit = async (element: any, value: string) => {
    await act(async () => {
      const prototype = element.tagName === 'TEXTAREA' ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
      element.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
  };
  const close = async () => {
    await act(async () => root.unmount());
    cache.clear();
    browser.happyDOM.abort();
  };
  return { browser, host, render, button, edit, close };
}

it('locks a genuinely pending memory save against editing, file navigation and creating another memory', async () => {
  const ui = await setup();
  const { NativeMemoryPanel } = await import('@/client/lilka/features/memories/components/NativeMemoryPanel');
  try {
    await ui.render(<NativeMemoryPanel target={{ scopeType: 'project' as any, projectId: 'test' }} editable />);
    await act(async () => ui.button('a.md').click());
    await flush();
    const editor = ui.host.querySelector('textarea')!;
    await ui.edit(editor, 'Saved A');
    await act(async () => ui.button('Save memory').click());
    await flush();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ relativePath: 'facts/a.md', content: 'Saved A' });
    expect(editor.readOnly).toBe(true);
    expect(ui.host.querySelector<HTMLInputElement>('input[aria-label="New memory file"]')?.disabled).toBe(true);
    expect(ui.button('b.md').disabled).toBe(true);
    await act(async () => ui.button('b.md').click());
    expect(editor.value).toBe('Saved A');
    expect(writes).toHaveLength(1);
    await act(async () => finishWrite!());
    await flush();
    expect(editor.readOnly).toBe(false);
    expect(editor.value).toBe('Saved A');
    expect(ui.button('b.md').disabled).toBe(false);
  } finally {
    await ui.close();
  }
});

it('refreshes an automatically applied skill proposal after actual asynchronous validation completes', async () => {
  const ui = await setup();
  const { EvalsView } = await import('@/client/lilka/features/console/views/EvalsView');
  try {
    await ui.render(<EvalsView embedded projectId="test" initialProposalId="auto-skill" />);
    const dialog = ui.host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Pending');
    await act(async () => ui.button('Validate skill package').click());
    await flush();
    expect(writes[0]).toMatchObject({ id: 'auto-skill', expectedPrincipal: principal });
    expect(ui.button('Apply').disabled).toBe(true);
    expect(invalidations).not.toContain('proposals');
    await act(async () => finishValidation!());
    await flush();
    expect(invalidations).toContain('proposals');
    expect(invalidations).toContain('skills');
    expect(ui.host.querySelector('[role="dialog"]')?.textContent).toContain('Applied');
    expect([...ui.host.querySelectorAll('[role="dialog"] button')].some((b) => b.textContent?.trim() === 'Apply')).toBe(false);
  } finally {
    await ui.close();
  }
});
