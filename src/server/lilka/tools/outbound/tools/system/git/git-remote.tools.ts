import { Injectable } from '@nestjs/common';
import { GitValidationService } from '@server/lilka/tools/domain/services/git-validation.service';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { BashAdapter } from '@server/lilka/tools/outbound/adapters/bash.adapter';

@Injectable()
export class GitRemoteToolsProvider {
  constructor(
    private readonly bashAdapter: BashAdapter,
    private readonly gitValidator: GitValidationService,
  ) {}

  build(): Record<string, ToolDefinition> {
    const bashAdapter = this.bashAdapter;
    const gitValidator = this.gitValidator;

    return {
      git_push: {
        name: 'git_push',
        description: 'Push current branch to remote',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { remote: { type: 'string' }, branch: { type: 'string' }, cwd: { type: 'string' } },
        },
        async execute({ remote = 'origin', branch, cwd }: { remote?: string; branch?: string; cwd?: string }, abortSignal?: AbortSignal) {
          if (!branch) throw new Error('git_push requires an explicit branch or refspec; detached HEAD must use HEAD:<destination>.');
          return bashAdapter.runBashWithArgs(
            'git',
            ['push', gitValidator.sanitizeRemoteName(remote), gitValidator.sanitizeRefspec(branch)],
            undefined,
            abortSignal,
            cwd,
          );
        },
      },
      git_pull: {
        name: 'git_pull',
        description: 'Pull remote changes into current branch',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { remote: { type: 'string' }, branch: { type: 'string' }, cwd: { type: 'string' } },
        },
        async execute({ remote = 'origin', branch, cwd }: { remote?: string; branch?: string; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs(
            'git',
            branch
              ? ['pull', gitValidator.sanitizeRemoteName(remote), gitValidator.sanitizeBranchName(branch)]
              : ['pull', gitValidator.sanitizeRemoteName(remote)],
            undefined,
            abortSignal,
            cwd,
          );
        },
      },
      git_fetch: {
        name: 'git_fetch',
        description: 'Download objects and refs from a remote repository',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { remote: { type: 'string' }, cwd: { type: 'string' } },
        },
        async execute({ remote = 'origin', cwd }: { remote?: string; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['fetch', gitValidator.sanitizeRemoteName(remote)], undefined, abortSignal, cwd);
        },
      },
      git_remote_list: {
        name: 'git_remote_list',
        description: 'List all remotes',
        group: 'git',
        parametersSchema: { type: 'object', properties: { cwd: { type: 'string' } } },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['remote', '-v'], undefined, abortSignal, cwd);
        },
      },
      git_clone: {
        name: 'git_clone',
        description: 'Clone a git repository',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { repo: { type: 'string' }, path: { type: 'string' }, cwd: { type: 'string' } },
          required: ['repo'],
        },
        async execute({ repo, path, cwd }: { repo: string; path?: string; cwd?: string }, abortSignal?: AbortSignal) {
          if (!repo.startsWith('http') && !repo.startsWith('git@')) {
            throw new Error('Invalid repository URL');
          }
          const safePath = path ? gitValidator.sanitizeBranchName(path) : '';
          return bashAdapter.runBashWithArgs('git', safePath ? ['clone', repo, safePath] : ['clone', repo], undefined, abortSignal, cwd);
        },
      },
    };
  }
}
