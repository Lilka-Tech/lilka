import { expect, it, mock } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

mock.module('@/client/lilka/service', () => {
  const query = (data: unknown) => ({ useQuery: () => ({ data, isLoading: false, isError: false, refetch: async () => undefined }) });
  const mutation = () => ({ useMutation: () => ({ mutate: () => undefined, reset: () => undefined, isPending: false, isError: false, error: null }) });
  return {
    trpc: {
      useUtils: () => ({
        notificationRouter: { getPreferences: { invalidate: async () => undefined } },
        evalRouter: {
          queryProposals: { invalidate: async () => undefined },
          listSuites: { invalidate: async () => undefined },
          listRuns: { invalidate: async () => undefined },
        },
        triggerRouter: {
          listTriggerPacks: { invalidate: async () => undefined },
          listOfficialTriggerPacks: { invalidate: async () => undefined },
          queryTriggers: { invalidate: async () => undefined },
        },
        skillRouter: { querySkills: { invalidate: async () => undefined } },
      }),
      userSettingsRouter: { queryUserSettings: query({ id: 'u1', activeAccountId: 'u1' }) },
      notificationRouter: {
        getPreferences: query({ evalProposal: true, autoApplyEvalPolicy: 'only_when_eval_passes' }),
        updatePreferences: mutation(),
      },
      evalRouter: {
        queryProposals: query([
          {
            id: 'p1',
            targetType: 'agent_prompt',
            targetName: 'lilkagent',
            title: 'Optional eval proposal',
            rationale: 'Test rationale',
            proposedChange: {},
            validationPlan: null,
            riskAssessment: null,
            status: 'pending',
            suiteSlug: null,
            latestEvalRunId: null,
            metadata: null,
          },
        ]),
        listSuites: query([]),
        listRuns: query([
          {
            id: 'r1',
            suiteSlug: 'security-auditor',
            status: 'completed',
            mode: 'lightweight',
            costUsd: 0.0012,
            durationMs: 420,
            summaryJson: { passRate: 1, passAtK: 1, passPowK: 1 },
          },
        ]),
        listCombinedSignals: query([]),
        getRun: query({
          run: {
            id: 'r1',
            suiteSlug: 'security-auditor',
            status: 'completed',
            mode: 'lightweight',
            costUsd: 0.0012,
            durationMs: 420,
            summaryJson: { passRate: 1, passAtK: 1, passPowK: 1 },
          },
          trials: [
            {
              id: 't1',
              caseId: 'path-traversal-and-secret-boundary',
              trialIndex: 0,
              variant: 'baseline',
              passed: true,
              graderResultsJson: [{ graderId: 'verdict-json-schema', layer: 'code', type: 'json_schema', passed: true, score: 1, reason: 'Matches schema' }],
              outputText: '{"approved":false}',
              sandboxDiff: null,
              transcriptJson: [{ role: 'assistant', text: '{"approved":false}' }],
              humanOverrideJson: null,
              error: null,
            },
          ],
        }),
        saveSuite: mutation(),
        saveCase: mutation(),
        deleteSuite: mutation(),
        runSuite: mutation(),
        runProposalComparison: mutation(),
        overrideTrialGrade: mutation(),
        promoteTraceToEvalCase: mutation(),
        validateSkillProposal: mutation(),
        applyProposal: mutation(),
        rejectProposal: mutation(),
        createProposal: mutation(),
        deriveCompensatingProposal: mutation(),
      },
      triggerRouter: {
        listTriggerPacks: query([
          {
            slug: 'lilka-evals',
            name: 'Lilka Evals',
            description: 'Official opt-in eval pack',
            version: '1.0.0',
            enabled: true,
            tags: ['evals'],
            scope: 'project',
            projectId: 'proj-1',
            overridesGlobal: false,
            overriddenByProject: false,
            triggers: [
              {
                slug: 'nightly-regression',
                name: 'Nightly regression',
                type: 'cron',
                active: true,
                targetKind: 'eval',
                evalAction: 'run_regression_suites',
                relativePath: 'triggers/lilka-evals/nightly-regression.md',
              },
            ],
          },
        ]),
        listOfficialTriggerPacks: query([]),
        installOfficialTriggerPack: mutation(),
        togglePackTrigger: mutation(),
        deleteTriggerPack: mutation(),
      },
      agentRouter: { queryAgents: query([]), queryAgentsByProject: query([]) },
      lineRouter: { queryLines: query([]), queryLinesByProject: query([]) },
      skillRouter: { querySkills: query([]) },
    },
  };
});

it('renders EvalsView 4 tabs, optional empty state, policy selector, and TriggerPacksPanel', async () => {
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
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const qc = new QueryClient();
  const { EvalsView } = await import('@/client/lilka/features/console/views/EvalsView');
  const { TriggerPacksPanel } = await import('@/client/lilka/features/console/views/TriggerPacksPanel');
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={qc}>
          <EvalsView embedded projectId="proj-1" />
          <TriggerPacksPanel projectId="proj-1" />
        </QueryClientProvider>,
      ),
    );
    const tabs = [...container.querySelectorAll('[role="tab"]')].map((el) => el.textContent?.trim());
    expect(tabs).toEqual(['Suites', 'Runs & Transcripts', 'Signals', 'Proposals']);
    expect(container.textContent).toContain('Install lilka-evals Trigger Pack');
    expect(container.textContent).toContain('Nightly regression');

    const proposalsTab = [...container.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.trim() === 'Proposals') as HTMLButtonElement;
    await act(async () => proposalsTab.click());
    expect(container.textContent).toContain('Optional eval proposal');
    expect(container.querySelector('select')?.value).toBe('only_when_eval_passes');

    const runsTab = [...container.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.trim() === 'Runs & Transcripts') as HTMLButtonElement;
    await act(async () => runsTab.click());
    expect(container.textContent).toContain('verdict-json-schema');
    expect(container.textContent).toContain('(code)');
    expect(container.textContent).toContain('Matches schema');

    const suitesTab = [...container.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.trim() === 'Suites') as HTMLButtonElement;
    await act(async () => suitesTab.click());
    expect(container.textContent).toContain('hook');
    expect(container.textContent).toContain('tool');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
