import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const originalProject = { id: 'project-a', name: 'Project A', localFolderPath: '/owned/a', harnessSharingEnabled: false };
const movedProject = { ...originalProject, localFolderPath: '/owned/new', orphanedHarnessPath: '/owned/a/.lilka' };
const oldStatus = {
  harnessPath: '/owned/a/.lilka',
  harnessMode: 'project',
  state: 'dirty',
  manifestVersion: 2,
  resourceCounts: { commands: 1 },
  changedPaths: [],
};
const newStatus = { harnessPath: '/owned/new/.lilka', harnessMode: 'project', state: 'unconfigured', resourceCounts: {}, changedPaths: [] };
let updateSucceeded: (project: typeof movedProject) => unknown;
let refreshProject: () => Promise<void>;
let refreshStatus: () => Promise<void>;

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useActiveProject: () => {
    const [project, setProject] = useState(originalProject);
    refreshProject = async () => {
      setProject(movedProject);
    };
    return { projectId: project.id, project, refetch: () => refreshProject() };
  },
}));
const mutation = () => ({ mutate: () => undefined, reset: () => undefined, isPending: false, isError: false });
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ invalidate: () => refreshStatus(), harnessRouter: { status: { invalidate: () => refreshStatus() } } }),
    projectRouter: {
      updateProject: {
        useMutation: (options: { onSuccess: typeof updateSucceeded }) => {
          updateSucceeded = options.onSuccess;
          return mutation();
        },
      },
      deleteProject: { useMutation: mutation },
    },
    harnessRouter: {
      status: {
        useQuery: () => {
          const [data, setData] = useState<typeof oldStatus | typeof newStatus>(oldStatus);
          refreshStatus = async () => {
            setData(newStatus);
          };
          return { data, refetch: () => refreshStatus() };
        },
      },
      setSharing: { useMutation: mutation },
      reconcile: { useMutation: mutation },
      decideTrust: { useMutation: mutation },
      setHarnessRepository: { useMutation: mutation },
    },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [] }) } },
  },
}));
mock.module('@/client/lilka/components/molecules/FolderPickerDialog', () => ({ FolderPickerDialog: () => null }));
mock.module('@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
mock.module('@/client/lilka/layouts/ConsoleSidebar', () => ({ consoleSectionPath: () => '/console' }));

it('refreshes the effective Harness location and manifest after saving a changed project folder', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { HarnessGeneralContent } = await import('@/client/lilka/features/projects/harness/sections/HarnessGeneralContent');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <HarnessGeneralContent />
        </MemoryRouter>,
      ),
    );
    expect(container.textContent).toContain('Harness embedded in project');
    await act(async () => {
      await updateSucceeded(movedProject);
    });
    expect(container.textContent).toContain('The previous Harness remains on disk at');
    expect(container.textContent).toContain('/owned/a/.lilka');
    expect(container.textContent).toContain('Harness embedded in project');
    expect(container.textContent).toContain('/owned/new/.lilka');
    expect(container.textContent).not.toContain('Manifest v2');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
