import { Injectable } from '@nestjs/common';
import { GitValidationService } from '@server/lilka/tools/domain/services/git-validation.service';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { BashAdapter } from '@server/lilka/tools/outbound/adapters/bash.adapter';

@Injectable()
export class GitBranchToolsProvider {
  constructor(
    private readonly bashAdapter: BashAdapter,
    private readonly gitValidator: GitValidationService,
  ) {}

  build(): Record<string, ToolDefinition> {
    const bashAdapter = this.bashAdapter;
    const gitValidator = this.gitValidator;

    return {
      git_branch_list: {
        name: 'git_branch_list',
        description: 'List all branches',
        group: 'git',
        parametersSchema: { type: 'object', properties: { cwd: { type: 'string' } } },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['branch', '-a'], undefined, abortSignal, cwd);
        },
      },
      git_branch_create: {
        name: 'git_branch_create',
        description: 'Create a new branch',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' }, cwd: { type: 'string' } },
          required: ['name'],
        },
        async execute({ name, cwd }: { name: string; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['branch', gitValidator.sanitizeBranchName(name)], undefined, abortSignal, cwd);
        },
      },
      git_branch_checkout: {
        name: 'git_branch_checkout',
        description: 'Switch to a different branch',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' }, cwd: { type: 'string' } },
          required: ['name'],
        },
        async execute({ name, cwd }: { name: string; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['checkout', gitValidator.sanitizeBranchName(name)], undefined, abortSignal, cwd);
        },
      },
      git_branch_delete: {
        name: 'git_branch_delete',
        description: 'Delete a branch (destructive)',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' }, cwd: { type: 'string' } },
          required: ['name'],
        },
        async execute({ name, cwd }: { name: string; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['branch', '-d', gitValidator.sanitizeBranchName(name)], undefined, abortSignal, cwd);
        },
      },
      git_branch_merge: {
        name: 'git_branch_merge',
        description: 'Merge a branch into current branch',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { name: { type: 'string' }, cwd: { type: 'string' } },
          required: ['name'],
        },
        async execute({ name, cwd }: { name: string; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['merge', gitValidator.sanitizeBranchName(name)], undefined, abortSignal, cwd);
        },
      },
    };
  }
}
