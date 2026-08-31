import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  type CreateWorktreeRequest,
  type SwitcherRepository,
  WorkspaceSwitcherView,
  worktreeLabel,
} from '@/client/lilka/features/projects/components/CoworkWorkspaceSwitcher';

function makeWorktree(overrides: Partial<SwitcherRepository['worktrees'][number]>): SwitcherRepository['worktrees'][number] {
  return {
    repositoryPath: '/repo',
    repositoryRelativePath: 'repo',
    worktreePath: '/repo',
    branch: 'main',
    detached: false,
    managed: false,
    isMain: true,
    assignedTo: [],
    ...overrides,
  };
}

const apiMain = makeWorktree({ repositoryPath: '/workspace/api', worktreePath: '/workspace/api', branch: 'main', isMain: true });
const apiFeature = makeWorktree({
  repositoryPath: '/workspace/api',
  worktreePath: '/home/.lilka/worktrees/api-feature',
  branch: 'feature/x',
  managed: true,
  isMain: false,
});
const webMain = makeWorktree({
  repositoryPath: '/workspace/web',
  worktreePath: '/workspace/web',
  branch: 'develop',
  repositoryRelativePath: 'web',
  isMain: true,
});

const singleRepo: SwitcherRepository[] = [
  { repositoryPath: '/workspace/api', repositoryRelativePath: 'api', branches: ['main', 'feature/x'], worktrees: [apiMain, apiFeature] },
];
const multiRepo: SwitcherRepository[] = [
  { repositoryPath: '/workspace/api', repositoryRelativePath: 'api', branches: ['main', 'feature/x'], worktrees: [apiMain, apiFeature] },
  { repositoryPath: '/workspace/web', repositoryRelativePath: 'web', branches: ['develop'], worktrees: [webMain] },
];

describe('worktreeLabel', () => {
  it('labels the primary checkout as "principal" and others by their folder', () => {
    expect(worktreeLabel(apiMain)).toBe('principal');
    expect(worktreeLabel(apiFeature)).toBe('api-feature');
  });
});

describe('WorkspaceSwitcherView', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      HTMLInputElement: browser.HTMLInputElement,
      HTMLSelectElement: browser.HTMLSelectElement,
      Node: browser.Node,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      PointerEvent: browser.MouseEvent,
      KeyboardEvent: browser.KeyboardEvent,
      FocusEvent: browser.Event,
      getComputedStyle: browser.getComputedStyle.bind(browser),
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const baseProps = {
    selectedPaths: {} as Record<string, string>,
    disabled: false,
    applyLabel: 'Aplicar',
    creatingRepositoryPath: null,
    createError: null,
    onSelectWorktree: () => undefined,
    onApply: () => undefined,
    onCreateWorktree: () => undefined,
  };

  it('renders separate worktree and branch axes for a single repository', async () => {
    await act(async () =>
      root.render(<WorkspaceSwitcherView {...baseProps} repositories={singleRepo} selectedPaths={{ '/workspace/api': '/workspace/api' }} />),
    );
    const worktreeSelect = container.querySelector<HTMLSelectElement>('[aria-label="Worktree de api"]');
    const branchSelect = container.querySelector<HTMLSelectElement>('[aria-label="Branch de api"]');
    expect(worktreeSelect).not.toBeNull();
    expect(branchSelect).not.toBeNull();
    // Worktree axis lists both checkouts; branch axis reflects the selected worktree.
    expect(worktreeSelect?.textContent).toContain('principal');
    expect(worktreeSelect?.textContent).toContain('api-feature');
    expect(branchSelect?.value).toBe('main');
    // Branch is derived, not editable, for an existing worktree.
    expect(branchSelect?.disabled).toBe(true);
    // No expandable multi-repo header for a single repository.
    expect(container.textContent).not.toContain('repos');
  });

  it('collapses multiple repositories behind a header and expands into a per-repo list', async () => {
    await act(async () =>
      root.render(
        <WorkspaceSwitcherView
          {...baseProps}
          repositories={multiRepo}
          selectedPaths={{ '/workspace/api': '/workspace/api', '/workspace/web': '/workspace/web' }}
        />,
      ),
    );
    expect(container.textContent).toContain('Workspaces · 2 repos');
    // Collapsed: no per-repo list yet.
    expect(container.querySelector('[aria-label="Workspaces por repositório"]')).toBeNull();

    const toggle = container.querySelector<HTMLButtonElement>('[aria-expanded]');
    await act(async () => toggle?.click());

    const list = container.querySelector<HTMLUListElement>('[aria-label="Workspaces por repositório"]');
    expect(list).not.toBeNull();
    expect(list?.querySelectorAll('li').length).toBe(2);
    // Each repo row exposes both axes.
    expect(container.querySelector('[aria-label="Worktree de api"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Branch de web"]')).not.toBeNull();
    // The Aplicar button appears while expanded.
    expect([...container.querySelectorAll('button')].some((button) => button.textContent === 'Aplicar')).toBe(true);
  });

  it('stages a worktree change per repository via onSelectWorktree', async () => {
    const onSelectWorktree = mock((_repositoryPath: string, _worktreePath: string) => undefined);
    await act(async () =>
      root.render(
        <WorkspaceSwitcherView
          {...baseProps}
          repositories={multiRepo}
          selectedPaths={{ '/workspace/api': '/workspace/api', '/workspace/web': '/workspace/web' }}
          onSelectWorktree={onSelectWorktree}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-expanded]')?.click());
    const worktreeSelect = container.querySelector<HTMLSelectElement>('[aria-label="Worktree de api"]');
    await act(async () => {
      if (worktreeSelect) {
        worktreeSelect.value = '/home/.lilka/worktrees/api-feature';
        worktreeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(onSelectWorktree).toHaveBeenCalledWith('/workspace/api', '/home/.lilka/worktrees/api-feature');
  });

  it('creates a new worktree from the selected base branch through the inline form', async () => {
    const onCreateWorktree = mock((_request: CreateWorktreeRequest) => undefined);
    await act(async () =>
      root.render(
        <WorkspaceSwitcherView
          {...baseProps}
          repositories={singleRepo}
          selectedPaths={{ '/workspace/api': '/workspace/api' }}
          onCreateWorktree={onCreateWorktree}
        />,
      ),
    );
    // Open the inline creation form.
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Criar worktree em api"]')?.click());
    const baseSelect = container.querySelector<HTMLSelectElement>('[aria-label="Branch base do novo worktree"]');
    const nameInput = container.querySelector<HTMLInputElement>('[aria-label="Nome da nova branch (opcional)"]');
    expect(baseSelect).not.toBeNull();
    expect(nameInput).not.toBeNull();
    // The base branch defaults to the first branch; pick an explicit one.
    await act(async () => {
      if (baseSelect) {
        baseSelect.value = 'feature/x';
        baseSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    const createButton = [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'Criar');
    await act(async () => createButton?.click());
    // Creation is wired to the chosen base branch for this repository; an empty
    // name falls back to undefined so the service derives one from the base.
    expect(onCreateWorktree).toHaveBeenCalledWith({ repositoryPath: '/workspace/api', baseBranch: 'feature/x', branchName: undefined });
  });

  it('surfaces a creation error inside the form', async () => {
    await act(async () =>
      root.render(
        <WorkspaceSwitcherView
          {...baseProps}
          repositories={singleRepo}
          selectedPaths={{ '/workspace/api': '/workspace/api' }}
          createError="A branch já está aberta em outro worktree"
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Criar worktree em api"]')?.click());
    expect(container.querySelector('[role="alert"]')?.textContent ?? '').toContain('já está aberta');
  });
});
