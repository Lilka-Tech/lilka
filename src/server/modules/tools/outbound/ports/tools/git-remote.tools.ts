import type { ToolDefinition } from './types/tool.type';
import { runBash } from './utils/bash.util';
import { sanitizeBranchName, sanitizeRemoteName } from './utils/git.util';

export const GitRemoteTools: Record<string, ToolDefinition> = {
  git_push: {
    name: 'git_push',
    description: 'Push current branch to remote',
    parametersSchema: {
      type: 'object',
      properties: { remote: { type: 'string' }, branch: { type: 'string' } },
    },
    async execute({ remote = 'origin', branch = 'main' }: { remote?: string; branch?: string }) {
      return runBash(`git push "${sanitizeRemoteName(remote)}" "${sanitizeBranchName(branch)}"`);
    },
  },
  git_pull: {
    name: 'git_pull',
    description: 'Pull remote changes into current branch',
    parametersSchema: {
      type: 'object',
      properties: { remote: { type: 'string' }, branch: { type: 'string' } },
    },
    async execute({ remote = 'origin', branch = 'main' }: { remote?: string; branch?: string }) {
      return runBash(`git pull "${sanitizeRemoteName(remote)}" "${sanitizeBranchName(branch)}"`);
    },
  },
  git_fetch: {
    name: 'git_fetch',
    description: 'Download objects and refs from a remote repository',
    parametersSchema: {
      type: 'object',
      properties: { remote: { type: 'string' } },
    },
    async execute({ remote = 'origin' }: { remote?: string }) {
      return runBash(`git fetch "${sanitizeRemoteName(remote)}"`);
    },
  },
  git_remote_list: {
    name: 'git_remote_list',
    description: 'List all remotes',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git remote -v');
    },
  },
  git_clone: {
    name: 'git_clone',
    description: 'Clone a git repository',
    parametersSchema: {
      type: 'object',
      properties: { repo: { type: 'string' }, path: { type: 'string' } },
      required: ['repo'],
    },
    async execute({ repo, path }: { repo: string; path?: string }) {
      if (!repo.startsWith('http') && !repo.startsWith('git@')) {
        throw new Error('Invalid repository URL');
      }
      const safePath = path ? sanitizeBranchName(path) : '';
      return runBash(safePath ? `git clone "${repo}" "${safePath}"` : `git clone "${repo}"`);
    },
  },
};
