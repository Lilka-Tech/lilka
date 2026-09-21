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
        readOnly: true,
        description: 'Get current git repository status',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { cwd: { type: 'string' } },
        },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['status'], undefined, abortSignal, cwd);
        },
      },
      git_add: {
        name: 'git_add',
        description: 'Stage files for commit',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: {
            files: { type: 'array', items: { type: 'string' } },
            cwd: { type: 'string' },
          },
          required: ['files'],
        },
        async execute({ files, cwd }: { files: string[]; cwd?: string }, abortSignal?: AbortSignal) {
          gitValidator.validateFilePaths(files);
          return bashAdapter.runBashWithArgs('git', ['add', ...files], undefined, abortSignal, cwd);
        },
      },
      git_commit: {
        name: 'git_commit',
        description: 'Create a git commit with a message',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { message: { type: 'string' }, cwd: { type: 'string' } },
          required: ['message'],
        },
        async execute({ message, cwd }: { message: string; cwd?: string }, abortSignal?: AbortSignal) {
          const sanitized = gitValidator.sanitizeCommitMessage(message);
          return bashAdapter.runBashWithArgs('git', ['commit', '-m', sanitized], undefined, abortSignal, cwd);
        },
      },
      git_log: {
        name: 'git_log',
        description: 'Show git commit history',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { limit: { type: 'number' }, cwd: { type: 'string' } },
        },
        async execute({ limit = 10, cwd }: { limit?: number; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['log', '-n', String(limit), '--oneline'], undefined, abortSignal, cwd);
        },
      },
      git_diff: {
        name: 'git_diff',
        description: 'Show changes between commits or working tree',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { staged: { type: 'boolean' }, cwd: { type: 'string' } },
        },
        async execute({ staged = false, cwd }: { staged?: boolean; cwd?: string }, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', staged ? ['diff', '--staged'] : ['diff'], undefined, abortSignal, cwd);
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
            cwd: { type: 'string' },
          },
        },
        async execute({ mode = 'mixed', commit = 'HEAD', cwd }: { mode?: string; commit?: string; cwd?: string }, abortSignal?: AbortSignal) {
          if (!['soft', 'mixed', 'hard'].includes(mode)) throw new Error('Invalid reset mode');
          if (!/^[a-zA-Z0-9._\-/]+$/.test(commit)) throw new Error('Invalid commit reference');
          return bashAdapter.runBashWithArgs('git', ['reset', `--${mode}`, commit], undefined, abortSignal, cwd);
        },
      },
      git_reset_hard: {
        name: 'git_reset_hard',
        description: 'Reset repository to last commit (destructive)',
        group: 'git',
        parametersSchema: {
          type: 'object',
          properties: { cwd: { type: 'string' } },
        },
        async execute({ cwd }: { cwd?: string } = {}, abortSignal?: AbortSignal) {
          return bashAdapter.runBashWithArgs('git', ['reset', '--hard'], undefined, abortSignal, cwd);
        },
      },
    };
  }
}
