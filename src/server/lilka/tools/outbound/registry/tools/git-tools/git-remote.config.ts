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
          properties: { remote: { type: 'string' }, branch: { type: 'string' } },
        },
        async execute({ remote = 'origin', branch = 'main' }: { remote?: string; branch?: string }) {
          return bashAdapter.runBashWithArgs('git', ['push', gitValidator.sanitizeRemoteName(remote), gitValidator.sanitizeBranchName(branch)]);
        },
      },
      git_pull: {
        name: 'git_pull',
        description: 'Pull remote changes into current branch',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { remote: { type: 'string' }, branch: { type: 'string' } },
        },
        async execute({ remote = 'origin', branch = 'main' }: { remote?: string; branch?: string }) {
          return bashAdapter.runBashWithArgs('git', ['pull', gitValidator.sanitizeRemoteName(remote), gitValidator.sanitizeBranchName(branch)]);
        },
      },
      git_fetch: {
        name: 'git_fetch',
        description: 'Download objects and refs from a remote repository',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { remote: { type: 'string' } },
        },
        async execute({ remote = 'origin' }: { remote?: string }) {
          return bashAdapter.runBashWithArgs('git', ['fetch', gitValidator.sanitizeRemoteName(remote)]);
        },
      },
      git_remote_list: {
        name: 'git_remote_list',
        description: 'List all remotes',
        group: 'git',
        parametersSchema: { type: 'object', properties: {} },
        async execute() {
          return bashAdapter.runBashWithArgs('git', ['remote', '-v']);
        },
      },
      git_clone: {
        name: 'git_clone',
        description: 'Clone a git repository',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { repo: { type: 'string' }, path: { type: 'string' } },
          required: ['repo'],
        },
        async execute({ repo, path }: { repo: string; path?: string }) {
          if (!repo.startsWith('http') && !repo.startsWith('git@')) {
            throw new Error('Invalid repository URL');
          }
          const safePath = path ? gitValidator.sanitizeBranchName(path) : '';
          return bashAdapter.runBashWithArgs('git', safePath ? ['clone', repo, safePath] : ['clone', repo]);
        },
      },
    };
  }
}
