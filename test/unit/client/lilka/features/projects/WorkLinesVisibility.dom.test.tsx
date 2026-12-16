import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';

const mountedRoots: Array<{ root: Root; host: HTMLElement }> = [];
let happyWindow: Window | null = null;

beforeEach(() => {
  happyWindow = new Window();
  Object.assign(globalThis, {
    window: happyWindow,
    document: happyWindow.document,
    navigator: happyWindow.navigator,
    HTMLElement: happyWindow.HTMLElement,
    Node: happyWindow.Node,
    SVGElement: happyWindow.SVGElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterEach(async () => {
  for (const { root, host } of mountedRoots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  happyWindow?.happyDOM.abort();
  happyWindow = null;
});

describe('Work surface Lines & Tasks visibility', () => {
  it('always renders the Lines/Tasks tab in ReviewPanelViewToggle when showTasksOption is enabled', async () => {
    const [{ createRoot }, { ReviewPanelViewToggle }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/projects/views/ReviewPanelViewToggle'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    let selected: string | null = null;
    await act(async () =>
      root.render(
        createElement(ReviewPanelViewToggle, {
          view: 'conversations',
          showConversationsOption: true,
          showTasksOption: true,
          showChangesOption: true,
          onViewChange: (next) => {
            selected = next;
          },
        }),
      ),
    );

    const tasksSegment = host.querySelector('[data-view="tasks"] button') as HTMLButtonElement | null;
    expect(tasksSegment).not.toBeNull();
    await act(async () => {
      tasksSegment?.click();
    });
    expect(selected).toBe('tasks');
  });

  it('renders task final output in LineExecutionView when a portable completed/failed task has output without granular stepExecutions', async () => {
    const [{ createRoot }, { LineExecutionView }] = await Promise.all([
      import('react-dom/client'),
      import('@/client/lilka/features/task-workflow/components/LineExecution/LineExecutionView'),
    ]);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    mountedRoots.push({ root, host });

    await act(async () =>
      root.render(
        createElement(LineExecutionView, {
          task: {
            id: 'task-1',
            status: 'completed',
            input: 'Implement Home onboarding persistence',
            output: 'All steps passed, including Security & QA Sub-Line sign-off.',
          },
          records: [],
          messages: [],
        }),
      ),
    );

    const outputCard = host.querySelector('[data-testid="line-task-output"]');
    expect(outputCard).not.toBeNull();
    expect(outputCard?.textContent).toContain('All steps passed, including Security & QA Sub-Line sign-off.');
    expect(host.textContent).not.toContain('Aguardando a primeira station ser registrada.');
  });

  it('replaces legacy AgencyDagView canvas in AgencyKanbanMonitorPane and removes orphaned Hook execution details from AgencyConversationExecutionPanel', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const monitorSource = readFileSync(
      join(process.cwd(), 'src/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.tsx'),
      'utf-8',
    );
    const panelSource = readFileSync(
      join(process.cwd(), 'src/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel.tsx'),
      'utf-8',
    );
    expect(monitorSource).not.toContain('AgencyDagView');
    expect(monitorSource).toContain('orderStationsFromEntry');
    expect(monitorSource).toContain('Trilha de Stations');
    expect(panelSource).not.toContain('<HookExecutionInspection');
    expect(panelSource).toContain('entryStepId={entryStepId}');
  });
});
