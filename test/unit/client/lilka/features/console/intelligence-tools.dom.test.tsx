import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

let destination = '';
const query = (data: unknown) => ({ data, isLoading: false, isError: false });
const mutation = { useMutation: () => ({ mutateAsync: async () => ({}) }) };
const projects = ['p1', 'p2'].map((id) => ({ id, name: `Project ${id}` }));
mock.module('react-router-dom', () => ({
  useNavigate: () => (path: string) => {
    destination = path;
  },
}));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({}),
    agentRouter: { queryAgents: { useQuery: () => query([]) }, copyAgentToProject: mutation },
    agencyRouter: { queryAgencies: { useQuery: () => query([]) }, copyAgencyToProject: mutation },
    projectRouter: { queryProjects: { useQuery: () => query(projects) } },
    skillRouter: { querySkills: { useQuery: () => query([]) }, cloneSkillToProject: mutation },
    commandRouter: { copyCommandToProject: mutation },
    useQueries: (fn: any) =>
      fn({
        commandRouter: { queryCommands: () => query([]) },
        customToolRouter: {
          list: ({ projectId }: any) => query({ tools: [{ ref: 'tool/shared', name: `Tool ${projectId}`, description: 'Tool description' }] }),
        },
      }),
  },
}));
mock.module('@/client/lilka/components/molecules/ProjectPickerDialog', () => ({ ProjectPickerDialog: () => null }));
mock.module('@/client/lilka/components/shells/ContextNav', () => ({
  ContextNav: ({ items, onSelect }: any) => (
    <nav>
      {items.map((item: any) => (
        <button type="button" key={item.id} onClick={() => onSelect(item.id)}>
          {item.label}
        </button>
      ))}
    </nav>
  ),
}));
mock.module('@/client/lilka/components/shells/WorkspaceShell', () => ({ WorkspaceShell: ({ children }: any) => <div>{children}</div> }));
mock.module('@/client/lilka/components/shells/ContentShell', () => ({
  ContentShell: ({ children, headerActions }: any) => (
    <div>
      {headerActions}
      {children}
    </div>
  ),
}));
mock.module('@/client/lilka/features/console/components/ConsoleCatalogGrid', () => ({
  ConsoleBackButton: ({ onClick }: any) => (
    <button type="button" onClick={onClick}>
      Back
    </button>
  ),
  ConsoleCatalogGrid: ({ items, sections, onItemClick }: any) => (
    <div>
      {(items ?? sections?.flatMap((section: any) => section.items) ?? []).map((item: any) => (
        <button type="button" key={item.id} onClick={() => onItemClick(item.id)}>
          {item.name}
        </button>
      ))}
    </div>
  ),
}));
it('opens duplicate tool refs under their owning project without exposing install/copy action', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const { IntelligenceLayout } = await import('@/client/lilka/features/console/views/IntelligenceCatalogView/IntelligenceLayout');
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = async (label: string) => {
    const b = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    expect(b).toBeDefined();
    await act(async () => b!.click());
  };
  try {
    await act(async () => root.render(<IntelligenceLayout />));
    expect(container.textContent).toContain('Tool p1');
    expect(container.textContent).toContain('Tool p2');
    await click('Tool p2');
    expect(container.textContent).not.toContain('Install in project');
    await click('Open in project');
    expect(destination).toBe('/projects/p2/harness/workshop/tools/tool%2Fshared/overview');
    await click('Back');
    await click('Tool p1');
    await click('Open in project');
    expect(destination).toBe('/projects/p1/harness/workshop/tools/tool%2Fshared/overview');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
