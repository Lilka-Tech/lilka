import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';

let agency: Record<string, unknown> = { id: 'agency-a', projectId: 'project-a', name: 'Private agency A', description: 'Private flow' };
mock.module('@/client/lilka/service', () => ({
  trpc: { lineRouter: { queryLineById: { useQuery: () => ({ data: agency, isLoading: false, isError: false }) } } },
}));
mock.module('@/client/lilka/features/chat/components/AgencyConfigDrawer', () => ({ AgencyConfigPanel: () => null }));
for (const name of ['AgencyFlowSection', 'AgencyOverviewSection', 'AgencyParticipantsSection', 'AgencyRulesSection', 'AgencyVariablesSection']) {
  mock.module(`@/client/lilka/features/workshop/editors/agencies/${name}`, () => ({ [name]: () => <span>Private editor content</span> }));
}

it('does not mount foreign or global agency editors under a project URL', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { AgencyEditorShell } = await import('@/client/lilka/features/workshop/editors/agencies/AgencyEditorShell');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = async (projectId: string) =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <AgencyEditorShell
            agencyId="agency-a"
            section="flow"
            onSectionChange={() => {}}
            projectId={projectId}
            toast={{ showSuccess: () => {}, showInfo: () => {} }}
          />
        </MemoryRouter>,
      ),
    );
  try {
    await render('project-b');
    expect(container.textContent).toContain('Line not found');
    expect(container.textContent).not.toContain('Private agency A');
    expect(container.textContent).not.toContain('Open execution');
    await render('project-a');
    expect(container.textContent).toContain('Private editor content');
    expect(container.textContent).toContain('Open execution');
    const tabLabels = [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim());
    expect(tabLabels).toEqual(['Overview', 'Details', 'Workflow', 'Participants']);
    expect(tabLabels).not.toContain('Runs');
    expect(tabLabels).not.toContain('Versions');
    agency = { ...agency, projectId: null };
    await render('project-a');
    expect(container.textContent).toContain('Line not found');
    expect(container.textContent).not.toContain('Private editor content');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
