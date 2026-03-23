import type { ToolDefinition } from './types/tool.type';
import { runBash } from './utils/bash.util';
import { sanitizeBranchName, sanitizeCommitMessage } from './utils/git.util';

export const GitTagTools: Record<string, ToolDefinition> = {
  git_tag_list: {
    name: 'git_tag_list',
    description: 'List all tags',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git tag');
    },
  },
  git_tag_create: {
    name: 'git_tag_create',
    description: 'Create a new tag',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, message: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name, message }: { name: string; message?: string }) {
      const safeName = sanitizeBranchName(name);
      const safeMessage = message ? sanitizeCommitMessage(message) : '';
      return runBash(
        safeMessage ? `git tag -a "${safeName}" -m "${safeMessage}"` : `git tag "${safeName}"`,
      );
    },
  },
  git_tag_delete: {
    name: 'git_tag_delete',
    description: 'Delete a tag',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name }: { name: string }) {
      return runBash(`git tag -d "${sanitizeBranchName(name)}"`);
    },
  },
};
