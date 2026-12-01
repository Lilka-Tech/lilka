import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { groupWorktrees, listBranchPickerEntries, WorkspaceChangesBar, worktreeDisplayLabel } from '@/client/lilka/features/projects/views/WorkspaceChangesBar';
import type { WorktreeDescriptor } from '@/server/lilka/projects/worktrees/domain/workspace-selection';

function makeWorktree(overrides: Partial<WorktreeDescriptor>): WorktreeDescriptor {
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

const mainWorktree = makeWorktree({ worktreePath: '/repo', branch: 'main', isMain: true });
const isolatedWorktree = makeWorktree({
  worktreePath: '/repo/.lilka/wt-1',
  branch: 'c3dea0eae',
  detached: true,
  managed: true,
  isMain: false,
  assignedTo: [{ kind: 'conversation', id: 'c1', label: 'Refatorar checkout' }],
});
const orphanWorktree = makeWorktree({
  worktreePath: '/repo/.lilka/wt-2',
  branch: 'c3dea0eae6929626',
  baseSha: 'a1b2c3d4e5f6',
  detached: true,
  managed: true,
  isMain: false,
  assignedTo: [],
});

const branchSegment = '[data-segment="branch"]';

describe('worktree grouping and labelling', () => {
  it('separates main, isolated (managed) and other worktrees', () => {
    const nonManaged = makeWorktree({ worktreePath: '/repo/wt-x', branch: 'feature', isMain: false, managed: false });
    const groups = groupWorktrees([mainWorktree, isolatedWorktree, orphanWorktree, nonManaged]);
    expect(groups.main.map((w) => w.worktreePath)).toEqual(['/repo']);
    expect(groups.isolated.map((w) => w.worktreePath)).toEqual(['/repo/.lilka/wt-1', '/repo/.lilka/wt-2']);
    expect(groups.others.map((w) => w.worktreePath)).toEqual(['/repo/wt-x']);
  });

  it('labels main by branch, isolated by owner label, and disambiguates orphans by short handle', () => {
    expect(worktreeDisplayLabel(mainWorktree)).toBe('main');
    expect(worktreeDisplayLabel(isolatedWorktree)).toBe('Refatorar checkout');
    // Orphan managed worktree without owner uses a short handle, never a constant "detached".
    expect(worktreeDisplayLabel(orphanWorktree)).toBe('a1b2c3d');
  });

  it('lists every user-facing branch and links checked-out refs to their worktree', () => {
    const featureWorktree = makeWorktree({ worktreePath: '/repo/.lilka/wt-3', branch: 'feature/login', managed: true, isMain: false });
    // Detached worktrees expose a SHA as `branch` and are therefore not listed as refs.
    expect(listBranchPickerEntries(['main', 'develop', 'lilka/task-1'], [mainWorktree, isolatedWorktree, featureWorktree])).toEqual([
      { branch: 'develop', worktree: null },
      { branch: 'feature/login', worktree: featureWorktree },
      { branch: 'main', worktree: mainWorktree },
    ]);
  });
});

describe('WorkspaceChangesBar', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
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

  const repository = {
    repositoryPath: '/repo',
    repositoryRelativePath: 'bfb-ms-bss-customer-subscription',
    branches: ['main', 'develop'],
    worktrees: [mainWorktree, isolatedWorktree],
  };

  it('shows the active branch/workspace label on the inline bar', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={isolatedWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
        />,
      ),
    );
    const segment = container.querySelector<HTMLButtonElement>(branchSegment);
    expect(segment?.textContent).toContain('Refatorar checkout');
  });

  it('hides the repository segment for a single-repository project', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={mainWorktree}
          showRepositoryPicker={false}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[data-segment="repository"]')).toBeNull();
    expect(container.querySelector(branchSegment)).not.toBeNull();
  });

  it('opens a popover listing branches first and detached worktrees after a separator, without group headers', async () => {
    const onActivateWorkspace = mock(() => undefined);
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={mainWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={onActivateWorkspace}
        />,
      ),
    );

    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Select branch or workspace"]');
    expect(menu).not.toBeNull();
    // Everything renders flat: no "Base branch" / "Isolated" / "Other" headers.
    expect(menu?.querySelectorAll('[role="group"]').length).toBe(0);
    expect(menu?.textContent).not.toContain('Isolated');
    expect(menu?.textContent).not.toContain('orphaned');
    expect(menu?.textContent).toContain('Refatorar checkout');

    const isolatedItem = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])].find((button) =>
      button.textContent?.includes('Refatorar checkout'),
    );
    await act(async () => isolatedItem?.click());
    expect(onActivateWorkspace).toHaveBeenCalledWith(isolatedWorktree);
  });

  it('offers a create-worktree action for branches without checkout and a delete action only for clean, unassigned worktrees', async () => {
    const onCreateWorktree = mock(() => undefined);
    const onDeleteWorktree = mock(() => undefined);
    const dirtyWorktree = makeWorktree({ worktreePath: '/repo/.lilka/wt-dirty', branch: 'feature/wip', managed: true, isMain: false, clean: false });
    const cleanWorktree = { ...orphanWorktree, clean: true };
    const repositoryWithBranches = {
      ...repository,
      branches: ['main', 'feature/login'],
      worktrees: [mainWorktree, { ...isolatedWorktree, clean: true }, cleanWorktree, dirtyWorktree],
    };
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repositoryWithBranches]}
          activeRepository={repositoryWithBranches}
          activeMember={mainWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
          onCreateWorktree={onCreateWorktree}
          onDeleteWorktree={onDeleteWorktree}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Select branch or workspace"]');
    expect(menu?.textContent).not.toContain('Not checked out');

    const create = menu?.querySelector<HTMLButtonElement>('[aria-label="Create worktree for this branch"]');
    expect(create).not.toBeNull();
    await act(async () => create?.click());
    expect(onCreateWorktree).toHaveBeenCalledWith(repository.repositoryPath, 'feature/login');
    // Row actions do not close the menu; the list refreshes in place.
    expect(document.querySelector('[aria-label="Select branch or workspace"]')).not.toBeNull();

    const deletes = [...(menu?.querySelectorAll<HTMLButtonElement>('[aria-label="Delete worktree and branch"]') ?? [])];
    // Non-main worktrees get a delete action; the main checkout never does.
    // Order follows the menu: branch rows (feature/wip) then extra rows (in-use, clean).
    expect(deletes).toHaveLength(3);
    const [dirty, inUse, clean] = deletes;
    // Uncommitted/unpushed work blocks deletion.
    expect(dirty?.disabled).toBe(true);
    // A worktree still assigned to a conversation cannot be deleted either, even when clean.
    expect(inUse?.disabled).toBe(true);
    await act(async () => inUse?.click());
    expect(onDeleteWorktree).not.toHaveBeenCalled();
    expect(clean?.disabled).toBe(false);
    await act(async () => clean?.click());
    expect(onDeleteWorktree).toHaveBeenCalledWith(cleanWorktree);
    // Deletable worktrees are flagged "clean" instead of the old "orphaned" hint.
    expect(menu?.textContent).toContain('clean');
    expect(menu?.textContent).not.toContain('orphaned');
  });

  it('closes the popover on Escape', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={mainWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    expect(document.querySelector('[aria-label="Select branch or workspace"]')).not.toBeNull();
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(document.querySelector('[aria-label="Select branch or workspace"]')).toBeNull();
  });

  it('moves focus to arrow-navigable menu items when opened (menu keyboard contract)', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={mainWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Select branch or workspace"]');
    const items = [...(menu?.querySelectorAll<HTMLElement>('[data-popover-item]') ?? [])];
    expect(items.length).toBeGreaterThan(1);
    const activeItem = items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0];
    // The active item receives focus on open.
    expect(document.activeElement).toBe(activeItem);
    await act(async () => menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    // Focus moved off the active item.
    expect(document.activeElement).not.toBe(activeItem);
  });

  it('marks selectable worktrees as menuitemradio and row actions as menuitem', async () => {
    const cleanWorktree = { ...orphanWorktree, clean: true };
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[{ ...repository, worktrees: [mainWorktree, cleanWorktree] }]}
          activeRepository={{ ...repository, worktrees: [mainWorktree, cleanWorktree] }}
          activeMember={cleanWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
          onDeleteWorktree={() => undefined}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Select branch or workspace"]');
    const remove = menu?.querySelector<HTMLButtonElement>('[aria-label="Delete worktree and branch"]');
    // Actions are menuitem (not radio) — no aria-checked.
    expect(remove?.getAttribute('role')).toBe('menuitem');
    expect(remove?.getAttribute('aria-checked')).toBeNull();
    // Worktree entries remain radios.
    expect(menu?.querySelectorAll('[role="menuitemradio"]').length).toBeGreaterThan(0);
    // The legacy orphan action is gone; the row action replaces it.
    expect(menu?.textContent).not.toContain('Remove orphan');
  });

  it('does not expose contextual actions for the main worktree', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={mainWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
          onDeleteWorktree={() => undefined}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Select branch or workspace"]');
    expect(menu?.textContent).not.toContain('Copy path');
    const mainRow = [...(menu?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])].find((b) => b.textContent?.trim() === 'main');
    expect(mainRow?.parentElement?.querySelector('[aria-label="Delete worktree and branch"]')).toBeNull();
  });

  it('lists unchecked-out branches as disabled and only activates checked-out branches', async () => {
    const onActivateWorkspace = mock(() => undefined);
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={mainWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={onActivateWorkspace}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Select branch or workspace"]');
    const develop = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])].find((button) => button.textContent?.includes('develop'));
    expect(develop?.disabled).toBe(true);
    const main = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])].find(
      (button) => button.textContent?.includes('main') && !button.textContent?.includes('develop'),
    );
    await act(async () => main?.click());
    expect(onActivateWorkspace).toHaveBeenCalledWith(mainWorktree);
  });

  it('does not flag a worktree as clean while its state is unknown', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[{ ...repository, worktrees: [mainWorktree, orphanWorktree] }]}
          activeRepository={{ ...repository, worktrees: [mainWorktree, orphanWorktree] }}
          activeMember={orphanWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
          onDeleteWorktree={() => undefined}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Select branch or workspace"]');
    expect(menu?.textContent).not.toContain('clean');
    expect(menu?.querySelector<HTMLButtonElement>('[aria-label="Delete worktree and branch"]')?.disabled).toBe(true);
  });
});
