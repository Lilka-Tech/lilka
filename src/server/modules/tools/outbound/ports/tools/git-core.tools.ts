import type { ToolDefinition } from './types/tool.type';
import { runBash } from './utils/bash.util';
import { sanitizeCommitMessage, validateFilePaths } from './utils/git.util';

export const GitCoreTools: Record<string, ToolDefinition> = {
  git_status: {
    name: 'git_status',
    description: 'Get current git repository status',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git status');
    },
  },
  git_add: {
    name: 'git_add',
    description: 'Stage files for commit',
    parametersSchema: {
      type: 'object',
      properties: { files: { type: 'array', items: { type: 'string' } } },
      required: ['files'],
    },
    async execute({ files }: { files: string[] }) {
      validateFilePaths(files);
      return runBash(`git add ${files.map((f) => `"${f}"`).join(' ')}`);
    },
  },
  git_commit: {
    name: 'git_commit',
    description: 'Create a git commit with a message',
    parametersSchema: {
      type: 'object',
      properties: { message: { type: 'string' } },
      required: ['message'],
    },
    async execute({ message }: { message: string }) {
      const sanitized = sanitizeCommitMessage(message);
      return runBash(`git commit -m "${sanitized}"`);
    },
  },
  git_log: {
    name: 'git_log',
    description: 'Show git commit history',
    parametersSchema: {
      type: 'object',
      properties: { limit: { type: 'number' } },
    },
    async execute({ limit = 10 }) {
      return runBash(`git log -n ${limit} --oneline`);
    },
  },
  git_diff: {
    name: 'git_diff',
    description: 'Show changes between commits or working tree',
    parametersSchema: {
      type: 'object',
      properties: { staged: { type: 'boolean' } },
    },
    async execute({ staged = false }) {
      return runBash(staged ? 'git diff --staged' : 'git diff');
    },
  },
  git_reset: {
    name: 'git_reset',
    description: 'Reset current HEAD to the specified state',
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
      return runBash(`git reset --${mode} "${commit}"`);
    },
  },
  git_reset_hard: {
    name: 'git_reset_hard',
    description: 'Reset repository to last commit (destructive)',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git reset --hard');
    },
  },
};
