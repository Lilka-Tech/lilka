import type { ToolDefinition } from '../../../../domain/types/tool.type';
import { runBashWithArgs } from '@/server/shared/common/utils/bash.util';
import { sanitizeBranchName, sanitizeCommitMessage } from '@/server/shared/common/utils/git.util';

export const GitTagTools: Record<string, ToolDefinition> = {
  git_tag_list: {
    name: 'git_tag_list',
    description: 'List all tags',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['tag']);
    },
  },
  git_tag_create: {
    name: 'git_tag_create',
    description: 'Create a new tag',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, message: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name, message }: { name: string; message?: string }) {
      const safeName = sanitizeBranchName(name);
      const safeMessage = message ? sanitizeCommitMessage(message) : '';
      return runBashWithArgs(
        'git',
        safeMessage ? ['tag', '-a', safeName, '-m', safeMessage] : ['tag', safeName],
      );
    },
  },
  git_tag_delete: {
    name: 'git_tag_delete',
    description: 'Delete a tag',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name }: { name: string }) {
      return runBashWithArgs('git', ['tag', '-d', sanitizeBranchName(name)]);
    },
  },
};
