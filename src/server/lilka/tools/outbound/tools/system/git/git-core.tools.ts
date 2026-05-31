import { Injectable } from '@nestjs/common';
import { GitValidationService } from '@server/lilka/tools/domain/services/git-validation.service';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { BashAdapter } from '@server/lilka/tools/outbound/adapters/bash.adapter';

@Injectable()
export class GitCoreToolsProvider {
  constructor(
    private readonly bashAdapter: BashAdapter,
    private readonly gitValidator: GitValidationService,
  ) {}

  build(): Record<string, ToolDefinition> {
    const bashAdapter = this.bashAdapter;
    const gitValidator = this.gitValidator;

    return {
      git_status: {
        name: 'git_status',
        description: 'Get current git repository status',
        group: 'git',
        parametersSchema: { type: 'object', properties: {} },
        async execute(_args: unknown, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['status'], undefined, abortSignal);
        },
      },
      git_add: {
        name: 'git_add',
        description: 'Stage files for commit',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { files: { type: 'array', items: { type: 'string' } } },
          required: ['files'],
        },
        async execute({ files }: { files: string[] }, abortSignal?: AbortSignal) {
          gitValidator.validateFilePaths(files);
          return bashAdapter.runBashWithArgs('git', ['add', ...files], undefined, abortSignal);
        },
      },
      git_commit: {
        name: 'git_commit',
        description: 'Create a git commit with a message',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { message: { type: 'string' } },
          required: ['message'],
        },
        async execute({ message }: { message: string }, abortSignal?: AbortSignal) {
          const sanitized = gitValidator.sanitizeCommitMessage(message);
          return bashAdapter.runBashWithArgs('git', ['commit', '-m', sanitized], undefined, abortSignal);
        },
      },
      git_log: {
        name: 'git_log',
        description: 'Show git commit history',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { limit: { type: 'number' } },
        },
        async execute({ limit = 10 }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['log', '-n', String(limit), '--oneline'], undefined, abortSignal);
        },
      },
      git_diff: {
        name: 'git_diff',
        description: 'Show changes between commits or working tree',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { staged: { type: 'boolean' } },
        },
        async execute({ staged = false }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', staged ? ['diff', '--staged'] : ['diff'], undefined, abortSignal);
        },
      },
      git_reset: {
        name: 'git_reset',
        description: 'Reset current HEAD to the specified state (destructive)',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['soft', 'mixed', 'hard'] },
            commit: { type: 'string' },
          },
        },
        async execute({ mode = 'mixed', commit = 'HEAD' }: { mode?: string; commit?: string }, abortSignal?: AbortSignal) {
          if (!['soft', 'mixed', 'hard'].includes(mode)) throw new Error('Invalid reset mode');
          if (!/^[a-zA-Z0-9._\-/]+$/.test(commit)) throw new Error('Invalid commit reference');
          return bashAdapter.runBashWithArgs('git', ['reset', `--${mode}`, commit], undefined, abortSignal);
        },
      },
      git_reset_hard: {
        name: 'git_reset_hard',
        description: 'Reset repository to last commit (destructive)',
        group: 'git',
        parametersSchema: { type: 'object', properties: {} },
        async execute(_args: unknown, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['reset', '--hard'], undefined, abortSignal);
        },
      },
    };
  }
}
