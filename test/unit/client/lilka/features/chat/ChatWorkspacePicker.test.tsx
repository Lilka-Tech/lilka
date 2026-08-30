import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { buildNewWorktreeBaseBranches, ChatWorkspacePicker, type ChatWorkspaceRepository } from '@/client/lilka/features/chat/ChatPage';

const repositories: ChatWorkspaceRepository[] = [
  {
    repositoryPath: '/workspace/api',
    repositoryRelativePath: 'api',
    branches: ['main', 'feature/api'],
    worktrees: [
      {
        worktreePath: '/workspace/api',
        branch: 'main',
        detached: false,
        isMain: true,
        assignedTo: [],
      },
      {
        worktreePath: '/tmp/api-detached',
        branch: 'c3dea0e',
        detached: true,
        isMain: false,
        assignedTo: [],
      },
    ],
  },
  {
    repositoryPath: '/workspace/web',
    repositoryRelativePath: 'web',
    branches: ['develop', 'feature/web'],
    worktrees: [],
  },
];

let root: Root;
let container: HTMLDivElement;

function Harness() {
  const [enabled, setEnabled] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({
    '/workspace/api': '__new__:main',
    '/workspace/web': '__new__:develop',
  });
  return <ChatWorkspacePicker repositories={repositories} values={values} onChange={setValues} enabled={enabled} onEnabledChange={setEnabled} />;
}

describe('ChatWorkspacePicker', () => {
  beforeEach(() => {
    const browser = new Window();
    Object.assign(globalThis, {
      window: browser,
      document: browser.document,
      HTMLElement: browser.HTMLElement,
      Node: browser.Node,
      Event: browser.Event,
      MouseEvent: browser.MouseEvent,
      navigator: browser.navigator,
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

  it('starts minimal and reveals repository plus branch selectors when enabled', async () => {
    await act(async () => root.render(<Harness />));

    const toggle = container.querySelector<HTMLButtonElement>('[role="switch"]');
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    expect(container.querySelectorAll('select')).toHaveLength(0);

    await act(async () => toggle?.click());

    expect(toggle?.getAttribute('aria-checked')).toBe('true');
    const selects = container.querySelectorAll<HTMLSelectElement>('select');
    expect(selects).toHaveLength(2);
    expect([...selects[0].options].map((option) => option.textContent)).toEqual(['api', 'web']);
    expect([...selects[1].options].map((option) => option.textContent)).toEqual(['main', 'feature/api']);
    expect(container.textContent).toContain('Base da worktree:');
    expect(container.textContent).not.toContain('checkout principal');
    expect(container.textContent).not.toContain('c3dea0e');
    expect(container.textContent).not.toContain('Nova worktree');
  });

  it('switches repositories and persists a branch as the new worktree base', async () => {
    await act(async () => root.render(<Harness />));
    await act(async () => container.querySelector<HTMLButtonElement>('[role="switch"]')?.click());

    const [repositorySelect] = container.querySelectorAll<HTMLSelectElement>('select');
    await act(async () => {
      repositorySelect.value = '/workspace/web';
      repositorySelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const branchSelect = container.querySelectorAll<HTMLSelectElement>('select')[1];
    expect([...branchSelect.options].map((option) => option.textContent)).toEqual(['develop', 'feature/web']);
    await act(async () => {
      branchSelect.value = 'feature/web';
      branchSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(branchSelect.value).toBe('feature/web');
  });
});

describe('buildNewWorktreeBaseBranches', () => {
  it('omits workspace creation when disabled', () => {
    expect(buildNewWorktreeBaseBranches(false, repositories, { '/workspace/api': '__new__:main' })).toBeUndefined();
  });

  it('returns only selected branch bases when enabled', () => {
    expect(
      buildNewWorktreeBaseBranches(true, repositories, {
        '/workspace/api': '__new__:feature/api',
        '/workspace/web': '__new__:develop',
      }),
    ).toEqual({
      '/workspace/api': 'feature/api',
      '/workspace/web': 'develop',
    });
  });
});
