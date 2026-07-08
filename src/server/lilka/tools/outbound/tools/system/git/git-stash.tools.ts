import { Injectable } from '@nestjs/common';
import { GitValidationService } from '@server/lilka/tools/domain/services/git-validation.service';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { BashAdapter } from '@server/lilka/tools/outbound/adapters/bash.adapter';

@Injectable()
export class GitStashToolsProvider {
  constructor(
    private readonly bashAdapter: BashAdapter,
    private readonly gitValidator: GitValidationService,
  ) {}

  build(): Record<string, ToolDefinition> {
    const bashAdapter = this.bashAdapter;
    const gitValidator = this.gitValidator;

    return {
      git_stash: {
        name: 'git_stash',
        description: 'Save uncommitted changes and revert to last commit',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { message: { type: 'string' }, cwd: { type: 'string' } },
        },
        async execute({ message, cwd }: { message?: string; cwd?: string } = {}, abortSignal?: AbortSignal) {
          const safeMessage = message ? gitValidator.sanitizeCommitMessage(message) : '';
          return bashAdapter.runBashWithArgs('git', safeMessage ? ['stash', 'push', '-m', safeMessage] : ['stash', 'push'], undefined, abortSignal, cwd);
        },
      },
      git_stash_list: {
        name: 'git_stash_list',
        description: 'List all stashes',
        group: 'git',
        parametersSchema: { type: 'object', properties: { cwd: { type: 'string' } } },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['stash', 'list'], undefined, abortSignal, cwd);
        },
      },
      git_stash_pop: {
        name: 'git_stash_pop',
        description: 'Apply the last stash and remove it from the stash list (destructive)',
        group: 'git',
        parametersSchema: { type: 'object', properties: { cwd: { type: 'string' } } },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['stash', 'pop'], undefined, abortSignal, cwd);
        },
      },
      git_stash_apply: {
        name: 'git_stash_apply',
        description: 'Apply the last stash without removing it',
        group: 'git',
        parametersSchema: { type: 'object', properties: { cwd: { type: 'string' } } },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['stash', 'apply'], undefined, abortSignal, cwd);
        },
      },
      git_stash_drop: {
        name: 'git_stash_drop',
        description: 'Remove the last stash (destructive)',
        group: 'git',
        parametersSchema: { type: 'object', properties: { cwd: { type: 'string' } } },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['stash', 'drop'], undefined, abortSignal, cwd);
        },
      },
    };
  }
}
