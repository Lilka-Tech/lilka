import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    messageRouter: {
      resumeClosedExecution: { useMutation: () => ({ isPending: false }) },
      cancelConversationGeneration: { useMutation: () => ({ isPending: false }) },
    },
  },
}));
async function mount(view: () => Promise<JSX.Element>, verify: (root: HTMLDivElement) => Promise<void>) {
  const browser = new Window({ width: 390, height: 844 });
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const root = document.createElement('div');
  document.body.append(root);
  const reactRoot = createRoot(root);
  try {
    await act(async () => reactRoot.render(await view()));
    await verify(root);
  } finally {
    await act(async () => reactRoot.unmount());
    root.remove();
    browser.happyDOM.abort();
  }
}

it('shows saved question kinds, routes, revision and capability error in runtime inspection (CSOL-11/19)', async () =>
  mount(
    async () => {
      const { AgentRuntimeMatrix } = await import('@/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix');
      return (
        <AgentRuntimeMatrix
          operations={[]}
          effectivePolicyHash="plan"
          decisionGraph={{
            version: 1,
            revision: 7,
            questions: [{ id: 'risk', kind: 'score', prompt: 'Risk score?', enabled: true, order: 2 }],
            routes: [{ id: 'high', from: 'risk', port: 'high', to: 'notify', priority: 1, enabled: true }],
            diagnostics: [{ code: 'unsupported_question_kind', message: 'risk: score is unsupported by the selected Engine' }],
          }}
        />
      );
    },
    async (root) => {
      const graph = root.querySelector('[aria-label="Effective decision graph"]');
      expect(graph?.textContent).toContain('Graph v1 · revision 7');
      expect(graph?.textContent).toContain('risk · score · Risk score?');
      expect(graph?.textContent).toContain('high: risk / high → notify · priority 1');
      expect(root.querySelector('[role="alert"]')?.textContent).toBe('risk: score is unsupported by the selected Engine');
    },
  ));

it('shows the actual normalized answer, route, effect and Engine from a persisted run at narrow width (CSOL-19/20)', async () =>
  mount(
    async () => {
      const { ConversationRunDetails } = await import('@/client/lilka/features/console/views/AgentsView/tabs/RunsTab');
      const run = {
        runId: 'run-1',
        conversationId: 'conversation-1',
        status: 'completed' as const,
        startedAt: new Date().toISOString(),
        conversationTitle: 'Risk review',
        projectId: 'project-1',
        executorKind: 'generative' as const,
        graphExecution: {
          version: 1 as const,
          revision: 3,
          engine: 'jev-1',
          path: [
            { nodeId: 'risk', kind: 'score', answer: { kind: 'score' as const, expected: 0.91 } },
            { nodeId: 'risk', kind: 'route', routeId: 'high-risk' },
            { nodeId: 'notify', kind: 'tool', effect: 'success' },
          ],
        },
      };
      return <ConversationRunDetails title="Risk review" href={null} onChanged={() => undefined} run={run} />;
    },
    async (root) => {
      expect(root.textContent).toContain('Decision graph v1 · revision 3 · Engine jev-1');
      const path = root.querySelector('[aria-label="Executed decision path"]');
      expect([...path!.querySelectorAll('li')].map((row) => row.textContent)).toEqual([
        '1. risk · score · answer {"kind":"score","expected":0.91}',
        '2. risk · route · route high-risk',
        '3. notify · tool · effect success',
      ]);
      expect(root.textContent).not.toContain('private instructions');
      expect(root.textContent).not.toContain('secret output');
    },
  ));
