import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  areWorktreeBranchNamesValid,
  buildNewWorktreeBaseBranches,
  buildNewWorktreeBranchNames,
  type ChatWorkspaceRepository,
  invalidWorktreeBranchRepos,
  NewChatWorktreeBasePicker,
} from '@/client/lilka/features/chat/ChatPage';

const repositories: ChatWorkspaceRepository[] = [
  {
    repositoryPath: '/workspace/api',
    repositoryRelativePath: 'api',
    branches: ['main', 'feature/api'],
    worktrees: [
      { worktreePath: '/workspace/api', branch: 'main', detached: false, isMain: true, assignedTo: [] },
      { worktreePath: '/tmp/api-detached', branch: 'c3dea0e', detached: true, isMain: false, assignedTo: [] },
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

function Harness({ initial }: { initial?: Record<string, string> }) {
  const [values, setValues] = useState<Record<string, string>>({
    '/workspace/api': '__new__:main',
    '/workspace/web': '__new__:develop',
  });
  const [branchNames, setBranchNames] = useState<Record<string, string>>(initial ?? {});
  return (
    <NewChatWorktreeBasePicker
      repositories={repositories}
      values={values}
      onValuesChange={setValues}
      branchNames={branchNames}
      onBranchNamesChange={setBranchNames}
    />
  );
}

describe('NewChatWorktreeBasePicker', () => {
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

  it('renders a branch-name input wired to aria-describedby', async () => {
    await act(async () => root.render(<Harness />));
    const input = container.querySelector<HTMLInputElement>('input');
    expect(input).not.toBeNull();
    expect(input?.getAttribute('aria-describedby')).toBe('lk-worktree-branch-hint');
    expect(container.querySelector('#lk-worktree-branch-hint')).not.toBeNull();
    // Blank -> fallback hint.
    expect(container.textContent).toContain('nome gerenciado será gerado automaticamente');
  });

  it('flags an invalid name via aria-invalid and an alert message', async () => {
    await act(async () => root.render(<Harness initial={{ '/workspace/api': '~^:?' }} />));
    const input = container.querySelector<HTMLInputElement>('input');
    expect(input?.getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Nome inválido');
  });

  it('shows the normalized name that will be created', async () => {
    await act(async () => root.render(<Harness initial={{ '/workspace/api': 'Minha Branch' }} />));
    expect(container.textContent).toContain('Será criada como');
    expect(container.textContent).toContain('Minha-Branch');
  });

  it('marks other repositories with an invalid name and lists them', async () => {
    // web is invalid but api is selected first, so the footer + option marker surface it.
    await act(async () => root.render(<Harness initial={{ '/workspace/web': '///' }} />));
    const options = [...container.querySelectorAll('option')].map((option) => option.textContent);
    expect(options.some((label) => label?.startsWith('⚠ web'))).toBe(true);
    const alerts = [...container.querySelectorAll('[role="alert"]')].map((node) => node.textContent).join(' ');
    expect(alerts).toContain('web');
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

describe('buildNewWorktreeBranchNames', () => {
  it('omits branch names when disabled', () => {
    expect(buildNewWorktreeBranchNames(false, repositories, { '/workspace/api': 'my-branch' })).toBeUndefined();
  });

  it('sanitizes names and omits repositories with a blank/unusable name', () => {
    expect(
      buildNewWorktreeBranchNames(true, repositories, {
        '/workspace/api': 'Minha Branch Nova',
        '/workspace/web': '   ',
      }),
    ).toEqual({
      '/workspace/api': 'Minha-Branch-Nova',
    });
  });

  it('returns an empty object when no repository has a usable name', () => {
    expect(buildNewWorktreeBranchNames(true, repositories, {})).toEqual({});
  });
});

describe('areWorktreeBranchNamesValid / invalidWorktreeBranchRepos', () => {
  it('accepts blank names (auto-generated fallback)', () => {
    expect(areWorktreeBranchNamesValid(repositories, {})).toBe(true);
    expect(areWorktreeBranchNamesValid(repositories, { '/workspace/api': '   ' })).toBe(true);
    expect(invalidWorktreeBranchRepos(repositories, {})).toEqual([]);
  });

  it('accepts names that sanitize to a non-empty value', () => {
    expect(areWorktreeBranchNamesValid(repositories, { '/workspace/api': 'fix bug' })).toBe(true);
  });

  it('rejects names that become empty after sanitization and reports the repos', () => {
    expect(areWorktreeBranchNamesValid(repositories, { '/workspace/api': '///' })).toBe(false);
    expect(areWorktreeBranchNamesValid(repositories, { '/workspace/api': '~^:?' })).toBe(false);
    expect(invalidWorktreeBranchRepos(repositories, { '/workspace/web': '///' }).map((repository) => repository.repositoryRelativePath)).toEqual(['web']);
  });
});
