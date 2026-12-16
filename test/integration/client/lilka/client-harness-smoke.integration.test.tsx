import { describe, expect, it } from 'bun:test';
import { createTRPCClient } from '@trpc/client';
import { TRPCError } from '@trpc/server';
import { useState } from 'react';
import { Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { trpc } from '@/client/lilka/service';
import type { AppRouter } from '@/client/lilka/trpc/server';
import { cleanupClientDom, createTrpcStubLink, installClientDom, renderWithProviders, useClientDom } from '../../../harnesses/client-dom.harness';

function makeProject(id: string, name: string) {
  const now = '2026-12-16T00:00:00.000Z';
  return {
    id,
    name,
    emoji: null,
    description: null,
    localFolderPath: null,
    workspaceKind: 'none' as const,
    gitRepositories: [],
    harnessRepositoryPath: null,
    orphanedHarnessPath: null,
    harnessAdoptionStatus: 'not_checked' as const,
    harnessSharingEnabled: false,
    harnessDiscovery: null,
    recordingsTtlDays: null,
    systemOneSettings: null,
    ownerId: null,
    remoteId: null,
    gitOrigins: [],
    linkedAgentIds: [],
    linkedAgencyIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

function ProjectsDirectoryPage() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();
  const createProject = trpc.projectRouter.createProject.useMutation({
    onSuccess: async () => {
      await utils.projectRouter.queryProjects.invalidate();
    },
  });
  const [draftName, setDraftName] = useState('');

  if (projectsQuery.isLoading) {
    return <p data-testid="status">Loading projects...</p>;
  }
  if (projectsQuery.error) {
    return (
      <p role="alert" data-testid="error">
        {projectsQuery.error.message}
      </p>
    );
  }

  return (
    <section>
      <ul data-testid="project-list">
        {(projectsQuery.data ?? []).map((project) => (
          <li key={project.id}>
            <button type="button" data-project-id={project.id} onClick={() => navigate(`/projects/${project.id}`)}>
              {project.name}
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!draftName.trim()) return;
          createProject.mutate({ name: draftName.trim() });
          setDraftName('');
        }}
      >
        <input aria-label="New project name" data-testid="project-name-input" value={draftName} onChange={(event) => setDraftName(event.target.value)} />
        <button type="submit" data-testid="create-project-btn">
          Create Project
        </button>
      </form>
    </section>
  );
}

function ProjectDetailPage() {
  const { id } = useParams();
  return <h1 data-testid="project-detail">Project Detail: {id}</h1>;
}

function ProjectsSmokeApp() {
  return (
    <Routes>
      <Route path="/" element={<ProjectsDirectoryPage />} />
      <Route path="/projects/:id" element={<ProjectDetailPage />} />
    </Routes>
  );
}

function ReducedMotionProbe() {
  const reduced = useReducedMotion();
  return <output data-testid="motion-state">{reduced ? 'reduced' : 'full'}</output>;
}

it('installs happy-dom with browser polyfills and reversibly restores every globalThis descriptor on cleanup', async () => {
  const trackedAbsentKeys = ['window', 'document', 'localStorage', 'sessionStorage', 'IS_REACT_ACT_ENVIRONMENT'] as const;
  const trackedExistingKeys = ['navigator', 'URL', 'HTMLElement', 'Node'] as const;

  const priorAbsent = new Map(trackedAbsentKeys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const priorExisting = new Map(trackedExistingKeys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));

  for (const key of trackedAbsentKeys) {
    expect(priorAbsent.get(key)).toBeUndefined();
    expect(key in globalThis).toBe(false);
  }

  const dom = installClientDom({ url: 'http://localhost:3000/workspace', reducedMotion: true });
  try {
    expect(globalThis.window).toBe(dom.window as unknown as Window & typeof globalThis);
    expect(globalThis.document).toBe(dom.document);
    expect((globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT).toBe(true);
    expect(globalThis.window.location.href).toBe('http://localhost:3000/workspace');
    expect(globalThis.window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    expect(typeof globalThis.ResizeObserver).toBe('function');
    expect(typeof globalThis.IntersectionObserver).toBe('function');
    expect(typeof globalThis.Element.prototype.scrollIntoView).toBe('function');

    const dialog = globalThis.document.createElement('dialog');
    globalThis.document.body.appendChild(dialog);
    dialog.showModal();
    expect(dialog.open).toBe(true);
    dialog.close('confirmed');
    expect(dialog.open).toBe(false);
  } finally {
    await cleanupClientDom();
  }

  for (const key of trackedAbsentKeys) {
    expect(key in globalThis).toBe(false);
    expect(Object.getOwnPropertyDescriptor(globalThis, key)).toBeUndefined();
  }
  for (const key of trackedExistingKeys) {
    expect(Object.getOwnPropertyDescriptor(globalThis, key)).toEqual(priorExisting.get(key));
  }
});

describe('renderWithProviders + in-memory tRPC stub link (zero mock.module)', () => {
  useClientDom();

  it('executes real query, mutation, QueryClient invalidation, and react-router navigation', async () => {
    const projects = [makeProject('proj-1', 'Atlas')];

    const view = await renderWithProviders(<ProjectsSmokeApp />, {
      route: '/',
      trpcHandlers: {
        'projectRouter.queryProjects': () => [...projects],
        'projectRouter.createProject': (input: { name: string }) => {
          const created = makeProject(`proj-${projects.length + 1}`, input.name);
          projects.push(created);
          return { ...created, conversationIds: [] };
        },
      },
    });

    await view.waitFor(() => {
      const items = [...view.container.querySelectorAll('[data-testid="project-list"] button')].map((el) => el.textContent);
      expect(items).toEqual(['Atlas']);
    });

    await view.type('[data-testid="project-name-input"]', 'Phoenix');
    await view.click('[data-testid="create-project-btn"]');

    await view.waitFor(() => {
      const items = [...view.container.querySelectorAll('[data-testid="project-list"] button')].map((el) => el.textContent);
      expect(items).toEqual(['Atlas', 'Phoenix']);
    });

    expect(view.trpcCalls).toEqual([
      { type: 'query', path: 'projectRouter.queryProjects', input: undefined },
      { type: 'mutation', path: 'projectRouter.createProject', input: { name: 'Phoenix' } },
      { type: 'query', path: 'projectRouter.queryProjects', input: undefined },
    ]);

    await view.click('button[data-project-id="proj-2"]');

    await view.waitFor(() => {
      expect(view.container.querySelector('[data-testid="project-detail"]')?.textContent).toBe('Project Detail: proj-2');
    });
  });

  it('toggles prefers-reduced-motion via options and setReducedMotion()', async () => {
    const view = await renderWithProviders(<ReducedMotionProbe />, {
      reducedMotion: true,
    });

    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    expect(view.container.querySelector('[data-testid="motion-state"]')?.textContent).toBe('reduced');

    await view.setReducedMotion(false);
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(false);
    expect(view.container.querySelector('[data-testid="motion-state"]')?.textContent).toBe('full');

    await view.setReducedMotion(true);
    expect(window.matchMedia('(prefers-reduced-motion: reduce)').matches).toBe(true);
    expect(view.container.querySelector('[data-testid="motion-state"]')?.textContent).toBe('reduced');
  });

  it('reports crisp diagnostics on unhandled tRPC calls in strict mode and surfaces TRPCError codes', async () => {
    const strictView = await renderWithProviders(<ProjectsSmokeApp />, {
      trpcHandlers: {},
      strictTrpc: true,
    });

    await strictView.waitFor(() => {
      expect(strictView.container.querySelector('[data-testid="error"]')?.textContent).toBe('Unhandled tRPC operation: query projectRouter.queryProjects');
    });
    await strictView.unmount();

    const conflictView = await renderWithProviders(<ProjectsSmokeApp />, {
      trpcHandlers: {
        'projectRouter.queryProjects': () => {
          throw new TRPCError({ code: 'CONFLICT', message: 'PROJECT_LOCKED' });
        },
      },
    });

    await conflictView.waitFor(() => {
      expect(conflictView.container.querySelector('[data-testid="error"]')?.textContent).toBe('PROJECT_LOCKED');
    });
  });

  it('supports non-strict fallback and subscription streams on createTrpcStubLink', async () => {
    const nonStrictView = await renderWithProviders(<ProjectsSmokeApp />, {
      trpcHandlers: {},
      strictTrpc: false,
    });

    await nonStrictView.waitFor(() => {
      expect(nonStrictView.container.querySelector('[data-testid="project-list"]')).not.toBeNull();
      expect(nonStrictView.container.querySelector('[data-testid="error"]')).toBeNull();
    });

    let unsubscribed = false;
    const streamLink = createTrpcStubLink<AppRouter>({
      'taskRouter.subscribeTaskExecutionEvents': (_input, { emit }) => {
        emit.next({ type: 'started', step: 1 });
        emit.next({ type: 'done', step: 2 });
        return () => {
          unsubscribed = true;
        };
      },
    });

    const client = createTRPCClient<AppRouter>({ links: [streamLink] });
    const received: unknown[] = [];

    const subscription = (client as any).taskRouter.subscribeTaskExecutionEvents.subscribe(
      { taskId: 'task-1' },
      {
        onData: (data: unknown) => {
          received.push(data);
        },
      },
    );

    await nonStrictView.waitFor(() => {
      expect(received).toEqual([
        { type: 'started', step: 1 },
        { type: 'done', step: 2 },
      ]);
    });

    subscription.unsubscribe();
    expect(unsubscribed).toBe(true);
    expect(streamLink.calls).toEqual([{ type: 'subscription', path: 'taskRouter.subscribeTaskExecutionEvents', input: { taskId: 'task-1' } }]);
  });
});

it('leaves no DOM globals behind after a useClientDom() suite completes', () => {
  expect('window' in globalThis).toBe(false);
  expect('document' in globalThis).toBe(false);
  expect('IS_REACT_ACT_ENVIRONMENT' in globalThis).toBe(false);
});
