import type { ToolDefinition } from '../../../../domain/types/tool.type';
import { runBashWithArgs } from '@/server/shared/common/utils/bash.util';
import { sanitizeCommitMessage, validateFilePaths } from '@/server/shared/common/utils/git.util';

export const GitCoreTools: Record<string, ToolDefinition> = {
  git_status: {
    name: 'git_status',
    description: 'Get current git repository status',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['status']);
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
    async execute({ files }: { files: string[] }) {
      validateFilePaths(files);
      return runBashWithArgs('git', ['add', ...files]);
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
    async execute({ message }: { message: string }) {
      const sanitized = sanitizeCommitMessage(message);
      return runBashWithArgs('git', ['commit', '-m', sanitized]);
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
    async execute({ limit = 10 }) {
      return runBashWithArgs('git', ['log', '-n', String(limit), '--oneline']);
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
    async execute({ staged = false }) {
      return runBashWithArgs('git', staged ? ['diff', '--staged'] : ['diff']);
    },
  },
  git_reset: {
    name: 'git_reset',
    description: 'Reset current HEAD to the specified state',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['soft', 'mixed', 'hard'] },
        commit: { type: 'string' },
      },
    },
    async execute({ mode = 'mixed', commit = 'HEAD' }: { mode?: string; commit?: string }) {
      if (!['soft', 'mixed', 'hard'].includes(mode)) throw new Error('Invalid reset mode');
      if (!/^[a-zA-Z0-9._\-/]+$/.test(commit)) throw new Error('Invalid commit reference');
      return runBashWithArgs('git', ['reset', `--${mode}`, commit]);
    },
  },
  git_reset_hard: {
    name: 'git_reset_hard',
    description: 'Reset repository to last commit (destructive)',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['reset', '--hard']);
    },
  },
};
