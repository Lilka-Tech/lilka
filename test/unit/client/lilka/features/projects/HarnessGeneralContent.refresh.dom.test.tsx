import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const originalProject = { id: 'project-a', name: 'Project A', localFolderPath: '/owned/a', harnessSharingEnabled: false, harnessAdoptionStatus: 'declined' };
const movedProject = { ...originalProject, localFolderPath: '/owned/new', orphanedHarnessPath: '/owned/a/.agents' };
const oldStatus = {
  harnessPath: '/owned/a/.agents',
  harnessMode: 'project',
  state: 'dirty',
  manifestVersion: 2,
  resourceCounts: { commands: 1 },
  changedPaths: [],
};
const newStatus = { harnessPath: '/owned/new/.agents', harnessMode: 'project', state: 'unconfigured', resourceCounts: {}, changedPaths: [] };
let updateSucceeded: (project: typeof movedProject) => unknown;
let refreshProject: () => Promise<void>;
let refreshStatus: () => Promise<void>;
let updateMutate: (input: Record<string, unknown>) => void;

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useActiveProject: () => {
    const [project, setProject] = useState(originalProject);
    refreshProject = async () => {
      setProject(movedProject);
    };
    return { projectId: project.id, project, refetch: () => refreshProject() };
  },
}));
const mutation = (options?: { onSuccess?: typeof updateSucceeded }) => ({
  mutate: (input: Record<string, unknown>) => {
    updateMutate(input);
    options?.onSuccess?.(movedProject);
  },
  reset: () => undefined,
  isPending: false,
  isError: false,
});
mock.module('@/client/lilka/service', () => ({
  trpc: {
    taskRouter: { queryTasksByAgency: { useQuery: () => ({ data: [] }) } },
    systemBehaviorRouter: {
      querySystemBehaviors: { useQuery: () => ({ data: [] }) },
      queryBehaviorHooks: { useQuery: () => ({ data: [] }) },
      updateBehaviorHook: { useMutation: mutation },
    },
    useUtils: () => ({
      invalidate: () => refreshStatus(),
      harnessRouter: { status: { invalidate: () => refreshStatus() } },
      modelRouter: { queryModels: { invalidate: async () => undefined } },
      userSettingsRouter: { queryUserSettings: { invalidate: async () => undefined } },
      knowledgeLabsRouter: {
        getEmbeddingSettings: { invalidate: async () => undefined },
        getProjectIndexStatus: { invalidate: async () => undefined },
      },
    }),
    modelRouter: {
      listLocalModels: { useQuery: () => ({ data: { ollamaAvailable: false, models: [] }, isLoading: false, isError: false, refetch: async () => undefined }) },
      downloadLocalModel: { useMutation: mutation },
      cancelLocalModelDownload: { useMutation: mutation },
      activateLocalModel: { useMutation: mutation },
      deleteLocalModel: { useMutation: mutation },
    },
    knowledgeLabsRouter: {
      getProjectIndexStatus: { useQuery: () => ({ data: undefined, isLoading: false, isError: false, refetch: async () => undefined }) },
      updateProjectIndexSettings: { useMutation: mutation },
      reindexProjectIndex: { useMutation: mutation },
      searchProjectIndex: { useQuery: () => ({ data: undefined, isFetching: false }) },
    },
    projectRouter: {
      listSubprojects: { useQuery: () => ({ data: [], refetch: async () => undefined }) },
      setSubprojects: { useMutation: mutation },
      updateProject: {
        useMutation: (options: { onSuccess: typeof updateSucceeded }) => {
          updateSucceeded = options.onSuccess;
          return mutation(options);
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
      ensureSharingFromDisk: { useMutation: mutation },
      reconcile: { useMutation: mutation },
      setHarnessRepository: { useMutation: mutation },
    },
    acpRouter: { queryAcpProviders: { useQuery: () => ({ data: [] }) } },
  },
}));
mock.module('@/client/lilka/components/molecules/FolderPickerDialog', () => ({ FolderPickerDialog: () => null }));
mock.module('@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
mock.module('@/client/lilka/layouts/ConsoleSidebar/ConsoleSidebar.helpers', () => ({ consoleSectionPath: () => '/console' }));

it('does not autosave an empty workspace folder before the form hydrates', async () => {
  updateMutate = () => {
    throw new Error('updateProject should not run before hydration');
  };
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
  const calls: Array<Record<string, unknown>> = [];
  updateMutate = (input) => {
    calls.push(input);
  };
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <HarnessGeneralContent />
        </MemoryRouter>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900));
    });
    expect(calls.some((input) => input.localFolderPath === null)).toBe(false);
    await act(async () => root.unmount());
    expect(calls.some((input) => input.localFolderPath === null)).toBe(false);
  } finally {
    browser.happyDOM.abort();
  }
});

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
    expect(container.textContent).toContain('Workspace portable root');
    await act(async () => {
      await updateSucceeded(movedProject);
    });
    expect(container.textContent).toContain('The previous Harness remains on disk at');
    expect(container.textContent).toContain('/owned/a/.agents');
    expect(container.textContent).toContain('Workspace portable root');
    expect(container.textContent).toContain('/owned/new/.agents');
    expect(container.textContent).not.toContain('Manifest v2');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
