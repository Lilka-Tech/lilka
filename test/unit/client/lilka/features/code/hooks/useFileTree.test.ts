import { describe, expect, it } from 'bun:test';
import {
  applyTargetedDirectoryRefresh,
  collectChangedDirectories,
  collectExpandedDirectoriesToRefresh,
  DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS,
  directoryPathForChangedPath,
  type FileNode,
  filterCodeExplorerProtectedNodes,
  filterCodeExplorerVisibleNodes,
  isCodeExplorerVisibleEntryName,
  isCodeExplorerVisiblePath,
  mergeRefreshedDirectoryChildren,
  sortCodeExplorerNodes,
} from '@/client/lilka/features/code/hooks/useFileTree';

describe('isCodeExplorerVisibleEntryName', () => {
  it('keeps dotfiles and configured-file examples visible by default', () => {
    expect(isCodeExplorerVisibleEntryName('.git')).toBe(true);
    expect(isCodeExplorerVisibleEntryName('.DS_Store')).toBe(true);
    expect(isCodeExplorerVisibleEntryName('.env')).toBe(true);
    expect(isCodeExplorerVisibleEntryName('.gitignore')).toBe(true);
    expect(isCodeExplorerVisibleEntryName('Thumbs.db')).toBe(true);
    expect(isCodeExplorerVisibleEntryName('desktop.ini')).toBe(true);
  });

  it('keeps regular files and the Code specs folder visible', () => {
    expect(isCodeExplorerVisibleEntryName('src')).toBe(true);
    expect(isCodeExplorerVisibleEntryName('package.json')).toBe(true);
    expect(isCodeExplorerVisibleEntryName('.specs')).toBe(true);
  });

  it('keeps lazy tool and worktree folders visible even in hide mode', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS,
    };

    expect(isCodeExplorerVisibleEntryName('.worktrees', options)).toBe(true);
    expect(isCodeExplorerVisibleEntryName('.codex-tmp', options)).toBe(true);
    expect(isCodeExplorerVisiblePath('/workspace/.worktrees', options)).toBe(true);
    expect(isCodeExplorerVisiblePath('/workspace/.codex-tmp', options)).toBe(true);
  });

  it('hides configured and sensitive names when hide mode is enabled', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS,
    };

    expect(isCodeExplorerVisibleEntryName('.git', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('.DS_Store', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('Thumbs.db', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('desktop.ini', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('.env', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('.gitignore', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('.specs', options)).toBe(true);
    expect(isCodeExplorerVisibleEntryName('.agents', options)).toBe(true);
    expect(isCodeExplorerVisibleEntryName('node_modules', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('dist', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('dist-electron-out', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('output', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('temp', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('.npmrc', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('deploy.pem', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('id_ed25519', options)).toBe(false);
  });

  it('pins .agents to the top of directories and preserves it even when gitignored', () => {
    const sorted = sortCodeExplorerNodes([
      { name: 'src', path: '/workspace/src', isDirectory: true },
      { name: 'README.md', path: '/workspace/README.md', isDirectory: false },
      { name: '.agents', path: '/workspace/.agents', isDirectory: true },
      { name: 'app', path: '/workspace/app', isDirectory: true },
    ]);
    expect(sorted.map((node) => node.name)).toEqual(['.agents', 'app', 'src', 'README.md']);

    const filtered = filterCodeExplorerProtectedNodes(
      sorted,
      { hideConfiguredFiles: true, hiddenPatterns: DEFAULT_CODE_EXPLORER_HIDDEN_PATTERNS, rootPath: '/workspace' },
      (path) => path === '/workspace/.agents',
    );
    expect(filtered.some((node) => node.name === '.agents')).toBe(true);
  });

  it('supports simple configured star globs when hide mode is enabled', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['*.log', '.env*'],
    };

    expect(isCodeExplorerVisibleEntryName('debug.log', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('.env.local', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('debug.txt', options)).toBe(true);
  });

  it('applies ordered gitignore-style negation for configured hidden patterns', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['*.log', '!important.log'],
    };

    expect(isCodeExplorerVisibleEntryName('debug.log', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('important.log', options)).toBe(true);
  });

  it('matches literal special characters instead of treating them as regex', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['file+(draft)[1].txt', 'config.{local}.json'],
    };

    expect(isCodeExplorerVisibleEntryName('file+(draft)[1].txt', options)).toBe(false);
    expect(isCodeExplorerVisibleEntryName('filexdraft1.txt', options)).toBe(true);
    expect(isCodeExplorerVisibleEntryName('config.{local}.json', options)).toBe(false);
  });
});

describe('isCodeExplorerVisiblePath', () => {
  it('applies basename patterns to nested files and folders', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['.env.*', '*.pem', '.cache'],
      rootPath: '/workspace',
    };

    expect(isCodeExplorerVisiblePath('/workspace/apps/web/.env.local', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/web/deploy.pem', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/web/.cache', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/web/package.json', options)).toBe(true);
  });

  it('applies slash patterns from the project root and hides matching folder roots', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['dist/**', 'src/generated/**', 'packages/*/build/**'],
      rootPath: '/workspace',
    };

    expect(isCodeExplorerVisiblePath('/workspace/dist', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/dist/client/app.js', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/src/generated', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/src/generated/types.ts', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/packages/app/build', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/packages/app/build/index.js', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/packages/app/src/index.ts', options)).toBe(true);
  });

  it('supports double-star path globs at root and nested levels', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['**/*.log', '**/coverage/**'],
      rootPath: '/workspace',
    };

    expect(isCodeExplorerVisiblePath('/workspace/debug.log', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/api/debug.log', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/coverage', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/api/coverage/lcov.info', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/api/src/logger.ts', options)).toBe(true);
  });

  it('matches common gitignore directory, file, and double-star patterns from the project root', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['node_modules/', 'dist/', '.env*', '*.log', 'coverage/', 'build/**/*.map'],
      rootPath: '/workspace',
    };

    expect(isCodeExplorerVisiblePath('/workspace/node_modules', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/web/node_modules/react/index.js', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/dist/client.js', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/.env.local', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/apps/api/debug.log', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/coverage/lcov.info', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/build/app.js.map', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/build/deep/app.js.map', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/build/app.js', options)).toBe(true);
  });

  it('matches gitignore-style path patterns when the project root uses a home alias', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['node_modules/', 'dist/', '.env*', '*.log', 'build/**/*.map'],
      rootPath: '~/Documents/Work/Projects/lilka',
    };

    expect(isCodeExplorerVisiblePath('~/Documents/Work/Projects/lilka/node_modules', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('~/Documents/Work/Projects/lilka/dist/index.js', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('~/Documents/Work/Projects/lilka/.env.local', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('~/Documents/Work/Projects/lilka/debug.log', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('~/Documents/Work/Projects/lilka/build/client/index.js.map', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('~/Documents/Work/Projects/lilka/src/index.ts', options)).toBe(true);
    expect(isCodeExplorerVisiblePath('~/Documents/Work/Projects/lilka/package.json', options)).toBe(true);
  });

  it('prunes gitignored nodes when tree paths use a home alias', () => {
    const nodes: FileNode[] = [
      { name: 'src', path: '~/Documents/Work/Projects/lilka/src', isDirectory: true },
      { name: 'node_modules', path: '~/Documents/Work/Projects/lilka/node_modules', isDirectory: true },
      { name: '.env.local', path: '~/Documents/Work/Projects/lilka/.env.local', isDirectory: false },
      { name: 'debug.log', path: '~/Documents/Work/Projects/lilka/debug.log', isDirectory: false },
      { name: 'package.json', path: '~/Documents/Work/Projects/lilka/package.json', isDirectory: false },
    ];
    const gitIgnored = new Set([
      '~/Documents/Work/Projects/lilka/node_modules',
      '~/Documents/Work/Projects/lilka/.env.local',
      '~/Documents/Work/Projects/lilka/debug.log',
    ]);

    expect(
      filterCodeExplorerProtectedNodes(
        nodes,
        {
          hideConfiguredFiles: true,
          hiddenPatterns: [],
          rootPath: '~/Documents/Work/Projects/lilka',
        },
        (path) => gitIgnored.has(path),
      ),
    ).toEqual([
      { name: 'src', path: '~/Documents/Work/Projects/lilka/src', isDirectory: true },
      { name: 'package.json', path: '~/Documents/Work/Projects/lilka/package.json', isDirectory: false },
    ]);
  });

  it('keeps negated gitignore-style path matches visible when parent is not ignored', () => {
    const options = {
      hideConfiguredFiles: true,
      hiddenPatterns: ['dist/*', '!dist/keep.js'],
      rootPath: '/workspace',
    };

    expect(isCodeExplorerVisiblePath('/workspace/dist', options)).toBe(true);
    expect(isCodeExplorerVisiblePath('/workspace/dist/app.js', options)).toBe(false);
    expect(isCodeExplorerVisiblePath('/workspace/dist/keep.js', options)).toBe(true);
  });

  it('recursively prunes already-loaded hidden files and folders', () => {
    const nodes: FileNode[] = [
      {
        name: '.cache',
        path: '/workspace/.cache',
        isDirectory: true,
        isExpanded: true,
        children: [{ name: 'data.json', path: '/workspace/.cache/data.json', isDirectory: false }],
      },
      { name: '.env', path: '/workspace/.env', isDirectory: false },
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        isExpanded: true,
        children: [
          { name: '.secret', path: '/workspace/src/.secret', isDirectory: true },
          { name: 'visible.ts', path: '/workspace/src/visible.ts', isDirectory: false },
        ],
      },
    ];

    expect(filterCodeExplorerVisibleNodes(nodes, { hideConfiguredFiles: true, hiddenPatterns: ['.*'] })).toEqual([
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        isExpanded: true,
        children: [{ name: 'visible.ts', path: '/workspace/src/visible.ts', isDirectory: false }],
      },
    ]);
  });

  it('recursively prunes path-pattern matches from already-loaded absolute tree nodes', () => {
    const nodes: FileNode[] = [
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        isExpanded: true,
        children: [
          {
            name: 'generated',
            path: '/workspace/src/generated',
            isDirectory: true,
            children: [{ name: 'schema.ts', path: '/workspace/src/generated/schema.ts', isDirectory: false }],
          },
          { name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false },
        ],
      },
      {
        name: 'packages',
        path: '/workspace/packages',
        isDirectory: true,
        isExpanded: true,
        children: [
          {
            name: 'web',
            path: '/workspace/packages/web',
            isDirectory: true,
            children: [{ name: 'debug.log', path: '/workspace/packages/web/debug.log', isDirectory: false }],
          },
        ],
      },
    ];

    expect(
      filterCodeExplorerVisibleNodes(nodes, { hideConfiguredFiles: true, hiddenPatterns: ['src/generated/**', '**/*.log'], rootPath: '/workspace' }),
    ).toEqual([
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        isExpanded: true,
        children: [{ name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false }],
      },
      {
        name: 'packages',
        path: '/workspace/packages',
        isDirectory: true,
        isExpanded: true,
        children: [
          {
            name: 'web',
            path: '/workspace/packages/web',
            isDirectory: true,
            children: [],
          },
        ],
      },
    ]);
  });

  it('combines manual hidden patterns with gitignored paths from wildcard rules', () => {
    const nodes: FileNode[] = [
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        children: [
          { name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false },
          {
            name: 'generated',
            path: '/workspace/src/generated',
            isDirectory: true,
            children: [{ name: 'types.ts', path: '/workspace/src/generated/types.ts', isDirectory: false }],
          },
        ],
      },
      {
        name: 'logs',
        path: '/workspace/logs',
        isDirectory: true,
        children: [{ name: 'app.log', path: '/workspace/logs/app.log', isDirectory: false }],
      },
      { name: 'debug.log', path: '/workspace/debug.log', isDirectory: false },
    ];
    const gitIgnored = new Set(['/workspace/logs/app.log', '/workspace/debug.log']);

    expect(
      filterCodeExplorerProtectedNodes(
        nodes,
        {
          hideConfiguredFiles: true,
          hiddenPatterns: ['src/generated/**'],
          rootPath: '/workspace',
        },
        (path) => gitIgnored.has(path),
      ),
    ).toEqual([
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        children: [{ name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false }],
      },
      {
        name: 'logs',
        path: '/workspace/logs',
        isDirectory: true,
        children: [],
      },
    ]);
  });

  it('keeps gitignored nodes visible when protected files are shown', () => {
    const nodes: FileNode[] = [
      { name: 'src', path: '/workspace/src', isDirectory: true },
      { name: 'dist', path: '/workspace/dist', isDirectory: true },
      { name: '.env.local', path: '/workspace/.env.local', isDirectory: false },
      { name: 'debug.log', path: '/workspace/debug.log', isDirectory: false },
      { name: 'README.md', path: '/workspace/README.md', isDirectory: false },
    ];
    const gitIgnored = new Set(['/workspace/dist', '/workspace/.env.local', '/workspace/debug.log']);

    expect(
      filterCodeExplorerProtectedNodes(
        nodes,
        {
          hideConfiguredFiles: false,
          hiddenPatterns: ['src'],
          rootPath: '/workspace',
        },
        (path) => gitIgnored.has(path),
      ),
    ).toEqual([
      { name: 'src', path: '/workspace/src', isDirectory: true },
      { name: 'dist', path: '/workspace/dist', isDirectory: true },
      { name: '.env.local', path: '/workspace/.env.local', isDirectory: false },
      { name: 'debug.log', path: '/workspace/debug.log', isDirectory: false },
      { name: 'README.md', path: '/workspace/README.md', isDirectory: false },
    ]);
  });
});

describe('directoryPathForChangedPath', () => {
  it('returns the parent directory of a nested absolute path', () => {
    expect(directoryPathForChangedPath('/workspace/src/index.ts')).toBe('/workspace/src');
  });

  it('returns the root slash for a top-level changed path', () => {
    expect(directoryPathForChangedPath('/workspace')).toBe('/');
  });

  it('strips trailing slashes before computing the parent', () => {
    expect(directoryPathForChangedPath('/workspace/src/')).toBe('/workspace');
  });
});

describe('collectChangedDirectories', () => {
  it('deduplicates parent directories from a batch of changed paths', () => {
    const dirs = collectChangedDirectories(['/workspace/src/index.ts', '/workspace/src/app.ts', '/workspace/package.json']);

    expect(dirs).toEqual(new Set(['/workspace/src', '/workspace']));
  });

  it('returns an empty set for an empty batch', () => {
    expect(collectChangedDirectories([])).toEqual(new Set());
  });
});

describe('collectExpandedDirectoriesToRefresh', () => {
  it('only returns directories that are both expanded and present in dirsToRefresh', () => {
    const nodes: FileNode[] = [
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        isExpanded: true,
        children: [
          {
            name: 'components',
            path: '/workspace/src/components',
            isDirectory: true,
            isExpanded: false,
            children: [],
          },
        ],
      },
      { name: 'dist', path: '/workspace/dist', isDirectory: true, isExpanded: true, children: [] },
      { name: 'README.md', path: '/workspace/README.md', isDirectory: false },
    ];

    const result = collectExpandedDirectoriesToRefresh(nodes, new Set(['/workspace/src', '/workspace/src/components', '/workspace/dist']));

    expect(result).toEqual(['/workspace/src', '/workspace/dist']);
  });

  it('returns an empty array when nothing expanded matches', () => {
    const nodes: FileNode[] = [{ name: 'src', path: '/workspace/src', isDirectory: true, isExpanded: false, children: [] }];

    expect(collectExpandedDirectoriesToRefresh(nodes, new Set(['/workspace/src']))).toEqual([]);
  });
});

describe('mergeRefreshedDirectoryChildren', () => {
  it('preserves expansion state and children of subfolders already expanded client-side', () => {
    const previous: FileNode[] = [
      {
        name: 'components',
        path: '/workspace/src/components',
        isDirectory: true,
        isExpanded: true,
        isLoading: false,
        children: [{ name: 'Button.tsx', path: '/workspace/src/components/Button.tsx', isDirectory: false }],
      },
      { name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false },
    ];
    const fresh: FileNode[] = [
      { name: 'components', path: '/workspace/src/components', isDirectory: true },
      { name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false },
      { name: 'new-file.ts', path: '/workspace/src/new-file.ts', isDirectory: false },
    ];

    expect(mergeRefreshedDirectoryChildren(previous, fresh)).toEqual([
      {
        name: 'components',
        path: '/workspace/src/components',
        isDirectory: true,
        isExpanded: true,
        isLoading: false,
        children: [{ name: 'Button.tsx', path: '/workspace/src/components/Button.tsx', isDirectory: false }],
      },
      { name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false },
      { name: 'new-file.ts', path: '/workspace/src/new-file.ts', isDirectory: false },
    ]);
  });

  it('does not carry over expansion state for a node that used to be a file', () => {
    const previous: FileNode[] = [{ name: 'thing', path: '/workspace/src/thing', isDirectory: false }];
    const fresh: FileNode[] = [{ name: 'thing', path: '/workspace/src/thing', isDirectory: true, children: [] }];

    expect(mergeRefreshedDirectoryChildren(previous, fresh)).toEqual([{ name: 'thing', path: '/workspace/src/thing', isDirectory: true, children: [] }]);
  });
});

describe('applyTargetedDirectoryRefresh', () => {
  it('replaces children only for the directory present in freshChildrenByDir, leaving siblings untouched', () => {
    const siblingChildren: FileNode[] = [{ name: 'app.ts', path: '/workspace/dist/app.ts', isDirectory: false }];
    const nodes: FileNode[] = [
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        isExpanded: true,
        children: [{ name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false }],
      },
      {
        name: 'dist',
        path: '/workspace/dist',
        isDirectory: true,
        isExpanded: true,
        children: siblingChildren,
      },
    ];
    const freshChildrenByDir = new Map<string, FileNode[]>([
      [
        '/workspace/src',
        [
          { name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false },
          { name: 'new.ts', path: '/workspace/src/new.ts', isDirectory: false },
        ],
      ],
    ]);

    const result = applyTargetedDirectoryRefresh(nodes, new Set(['/workspace/src']), freshChildrenByDir);

    const srcNode = result.find((node) => node.path === '/workspace/src');
    const distNode = result.find((node) => node.path === '/workspace/dist');
    expect(srcNode?.children).toEqual([
      { name: 'index.ts', path: '/workspace/src/index.ts', isDirectory: false },
      { name: 'new.ts', path: '/workspace/src/new.ts', isDirectory: false },
    ]);
    // Sibling folder must keep the exact same children array reference: proof that it was not
    // refetched/rebuilt by this refresh.
    expect(distNode?.children).toBe(siblingChildren);
  });

  it('returns the same array reference when no node needs refreshing', () => {
    const nodes: FileNode[] = [{ name: 'src', path: '/workspace/src', isDirectory: true, isExpanded: false, children: [] }];

    const result = applyTargetedDirectoryRefresh(nodes, new Set(['/workspace/other']), new Map());

    expect(result).toBe(nodes);
  });

  it('recurses into nested expanded directories to apply a deeper refresh', () => {
    const nodes: FileNode[] = [
      {
        name: 'src',
        path: '/workspace/src',
        isDirectory: true,
        isExpanded: true,
        children: [
          {
            name: 'components',
            path: '/workspace/src/components',
            isDirectory: true,
            isExpanded: true,
            children: [{ name: 'Button.tsx', path: '/workspace/src/components/Button.tsx', isDirectory: false }],
          },
        ],
      },
    ];
    const freshChildrenByDir = new Map<string, FileNode[]>([
      [
        '/workspace/src/components',
        [
          { name: 'Button.tsx', path: '/workspace/src/components/Button.tsx', isDirectory: false },
          { name: 'Input.tsx', path: '/workspace/src/components/Input.tsx', isDirectory: false },
        ],
      ],
    ]);

    const result = applyTargetedDirectoryRefresh(nodes, new Set(['/workspace/src/components']), freshChildrenByDir);

    expect(result[0].children?.[0].children).toEqual([
      { name: 'Button.tsx', path: '/workspace/src/components/Button.tsx', isDirectory: false },
      { name: 'Input.tsx', path: '/workspace/src/components/Input.tsx', isDirectory: false },
    ]);
  });
});
