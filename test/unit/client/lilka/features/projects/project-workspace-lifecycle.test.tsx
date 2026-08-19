import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { Activity, act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import type { ProjectWorkspaceTab } from '@/client/lilka/features/projects/types';
import {
  useWorkspaceNavigationPerformance,
  WORKSPACE_ROUTE_PAINT_BUDGET_MS,
  WORKSPACE_ROUTE_PERFORMANCE_EVENT,
  type WorkspaceRoutePerformanceDetail,
} from '@/client/lilka/features/projects/workspaceNavigationPerformance';

interface ReplayStore {
  append(value: string): void;
  subscribe(listener: (values: string[]) => void): () => void;
}

function createReplayStore(): ReplayStore {
  const values: string[] = [];
  const listeners = new Set<(values: string[]) => void>();
  return {
    append(value) {
      values.push(value);
      for (const listener of listeners) listener([...values]);
    },
    subscribe(listener) {
      listeners.add(listener);
      listener([...values]);
      return () => listeners.delete(listener);
    },
  };
}

function VisibleTerminal({ store, effectEvents }: { store: ReplayStore; effectEvents: string[] }) {
  const [output, setOutput] = useState<string[]>([]);
  const [draft, setDraft] = useState('draft-preserved');
  useEffect(() => {
    effectEvents.push('connected');
    const unsubscribe = store.subscribe(setOutput);
    return () => {
      effectEvents.push('disconnected');
      unsubscribe();
    };
  }, [store, effectEvents]);
  return (
    <section data-testid="terminal-view">
      <output>{output.join('|')}</output>
      <input aria-label="draft" value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
    </section>
  );
}

function ProjectSurface({
  projectId,
  active,
  store,
  effectEvents,
  destroySession,
  closeAllTerminals,
}: {
  projectId: string;
  active: boolean;
  store: ReplayStore;
  effectEvents: string[];
  destroySession: (sessionId: string) => Promise<unknown>;
  closeAllTerminals: () => unknown;
}) {
  return (
    <div key={projectId} data-project-id={projectId}>
      <TerminalSessionLifetimeOwner
        openTerminals={[{ type: 'terminal', id: 'terminal-1', sessionId: `${projectId}-pty`, label: 'shell' }]}
        closeAllTerminals={closeAllTerminals}
        destroySession={destroySession}
      />
      <Activity mode={active ? 'visible' : 'hidden'}>
        <VisibleTerminal store={store} effectEvents={effectEvents} />
      </Activity>
    </div>
  );
}

function NavigationProbe({ tab }: { tab: ProjectWorkspaceTab }) {
  useWorkspaceNavigationPerformance(tab);
  return <div data-tab={tab}>{tab}</div>;
}

let root: Root;
let container: HTMLDivElement;

describe('project workspace surface lifecycle', () => {
  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      navigator: browser.navigator,
      Node: browser.Node,
      Element: browser.Element,
      HTMLElement: browser.HTMLElement,
      HTMLInputElement: browser.HTMLInputElement,
      Event: browser.Event,
      CustomEvent: browser.CustomEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = browser.document.createElement('div') as unknown as HTMLDivElement;
    browser.document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('pauses hidden view effects without destroying PTYs, then restores state and replay exactly once', async () => {
    const store = createReplayStore();
    const effectEvents: string[] = [];
    const destroySession = mock(async () => undefined);
    const closeAllTerminals = mock(() => []);
    const render = (active: boolean) =>
      root.render(
        <ProjectSurface
          projectId="project-a"
          active={active}
          store={store}
          effectEvents={effectEvents}
          destroySession={destroySession}
          closeAllTerminals={closeAllTerminals}
        />,
      );

    await act(async () => render(true));
    const input = container.querySelector('input') as HTMLInputElement;
    input.value = 'dirty-buffer';
    const reactPropsKey = Object.keys(input).find((key) => key.startsWith('__reactProps')) as string;
    await act(async () =>
      (input as unknown as Record<string, { onChange: (event: { currentTarget: HTMLInputElement }) => void }>)[reactPropsKey].onChange({
        currentTarget: input,
      }),
    );
    await act(async () => store.append('before-hide'));

    await act(async () => render(false));
    expect(effectEvents).toEqual(['connected', 'disconnected']);
    expect(destroySession).not.toHaveBeenCalled();
    expect(closeAllTerminals).not.toHaveBeenCalled();
    await act(async () => store.append('while-hidden'));

    await act(async () => render(true));
    expect(effectEvents).toEqual(['connected', 'disconnected', 'connected']);
    expect((container.querySelector('input') as HTMLInputElement).value).toBe('dirty-buffer');
    expect(container.querySelector('output')?.textContent).toBe('before-hide|while-hidden');
    expect(destroySession).not.toHaveBeenCalled();
  });

  it('cleans the previous project key once with the latest PTY identity', async () => {
    const destroySession = mock(async () => undefined);
    const closeAllTerminals = mock(() => []);
    const props = { active: true, store: createReplayStore(), effectEvents: [] as string[], destroySession, closeAllTerminals };
    await act(async () => root.render(<ProjectSurface key="project-a" projectId="project-a" {...props} />));
    await act(async () => root.render(<ProjectSurface key="project-b" projectId="project-b" {...props} />));

    expect(destroySession).toHaveBeenCalledTimes(1);
    expect(destroySession).toHaveBeenCalledWith('project-a-pty');
    expect(closeAllTerminals).toHaveBeenCalledTimes(1);
  });

  it('emits a measurable route-to-paint metric within the workspace budget', async () => {
    let clock = 1_000;
    const details: WorkspaceRoutePerformanceDetail[] = [];
    Object.assign(globalThis, {
      performance: {
        now: () => clock,
        measure: mock(() => undefined),
      },
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        clock += 16;
        callback(clock);
        return 1;
      },
      cancelAnimationFrame: mock(() => undefined),
    });
    window.addEventListener(WORKSPACE_ROUTE_PERFORMANCE_EVENT, (event) => details.push((event as CustomEvent<WorkspaceRoutePerformanceDetail>).detail));

    await act(async () => root.render(<NavigationProbe tab="chat" />));
    await act(async () => root.render(<NavigationProbe tab="agencies" />));

    expect(details).toEqual([{ from: 'chat', to: 'agencies', durationMs: 16, withinBudget: true }]);
    expect(details[0].durationMs).toBeLessThanOrEqual(WORKSPACE_ROUTE_PAINT_BUDGET_MS);
  });
});
