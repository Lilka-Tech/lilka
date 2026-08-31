import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { groupWorktrees, WorkspaceChangesBar, worktreeDisplayLabel } from '@/client/lilka/features/projects/views/WorkspaceChangesBar';
import type { WorktreeDescriptor } from '@/server/lilka/worktrees/domain/workspace-selection';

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

  const repository = { repositoryPath: '/repo', repositoryRelativePath: 'bfb-ms-bss-customer-subscription', worktrees: [mainWorktree, isolatedWorktree] };

  it('shows the active branch/workspace label and an isolation badge on the inline bar', async () => {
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
    expect(container.textContent).toContain('isolado');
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

  it('opens a popover grouping worktrees into Principal and Isolados and activates the picked workspace', async () => {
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
    const menu = document.querySelector<HTMLElement>('[aria-label="Selecionar branch ou workspace"]');
    expect(menu).not.toBeNull();
    // Groups are exposed as ARIA radio groups.
    expect(menu?.querySelector('[role="group"][aria-label="Principal"]')).not.toBeNull();
    expect(menu?.querySelector('[role="group"][aria-label="Isolados"]')).not.toBeNull();
    expect(menu?.textContent).toContain('Refatorar checkout');

    const isolatedItem = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])].find((button) =>
      button.textContent?.includes('Refatorar checkout'),
    );
    await act(async () => isolatedItem?.click());
    expect(onActivateWorkspace).toHaveBeenCalledWith(isolatedWorktree);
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
    expect(document.querySelector('[aria-label="Selecionar branch ou workspace"]')).not.toBeNull();
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(document.querySelector('[aria-label="Selecionar branch ou workspace"]')).toBeNull();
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
    const menu = document.querySelector<HTMLElement>('[aria-label="Selecionar branch ou workspace"]');
    const items = [...(menu?.querySelectorAll<HTMLElement>('[data-popover-item]') ?? [])];
    expect(items.length).toBeGreaterThan(1);
    // The active item receives focus on open.
    expect(document.activeElement).toBe(items[0]);
    await act(async () => menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    // Focus moved off the first item.
    expect(document.activeElement).not.toBe(items[0]);
  });

  it('marks selectable worktrees as menuitemradio and contextual actions as menuitem', async () => {
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[{ ...repository, worktrees: [mainWorktree, orphanWorktree] }]}
          activeRepository={{ ...repository, worktrees: [mainWorktree, orphanWorktree] }}
          activeMember={orphanWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
          onCopyPath={() => undefined}
          onCleanupOrphan={() => undefined}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Selecionar branch ou workspace"]');
    const cleanup = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].find((b) => b.textContent?.includes('Remover órfã'));
    // Actions are menuitem (not radio) — no aria-checked.
    expect(cleanup).not.toBeUndefined();
    expect(cleanup?.getAttribute('aria-checked')).toBeNull();
    // Worktree entries remain radios.
    expect(menu?.querySelectorAll('[role="menuitemradio"]').length).toBeGreaterThan(0);
  });

  it('exposes Copiar caminho for the main worktree (no discovery regression)', async () => {
    const onCopyPath = mock(() => undefined);
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[repository]}
          activeRepository={repository}
          activeMember={mainWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
          onCopyPath={onCopyPath}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Selecionar branch ou workspace"]');
    const copy = [...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])].find((b) => b.textContent?.includes('Copiar caminho'));
    expect(copy).not.toBeUndefined();
    await act(async () => copy?.click());
    expect(onCopyPath).toHaveBeenCalledWith(mainWorktree);
  });

  it('exposes orphan cleanup only when the active managed worktree has no owner', async () => {
    const onCleanupOrphan = mock(() => undefined);
    await act(async () =>
      root.render(
        <WorkspaceChangesBar
          repositories={[{ ...repository, worktrees: [mainWorktree, orphanWorktree] }]}
          activeRepository={{ ...repository, worktrees: [mainWorktree, orphanWorktree] }}
          activeMember={orphanWorktree}
          onSelectRepository={() => undefined}
          onSelectWorktree={() => undefined}
          onActivateWorkspace={() => undefined}
          onCleanupOrphan={onCleanupOrphan}
        />,
      ),
    );
    await act(async () => container.querySelector<HTMLButtonElement>(branchSegment)?.click());
    const menu = document.querySelector<HTMLElement>('[aria-label="Selecionar branch ou workspace"]');
    const cleanupButton = [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((button) => button.textContent?.includes('Remover órfã'));
    expect(cleanupButton).not.toBeUndefined();
    await act(async () => cleanupButton?.click());
    expect(onCleanupOrphan).toHaveBeenCalledWith(orphanWorktree);
  });
});
