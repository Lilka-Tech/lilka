import { runBashWithArgs } from '@/server/shared/common/utils/bash.util';
import { sanitizeCommitMessage } from '@/server/shared/common/utils/git.util';
import type { ToolDefinition } from '../../../../domain/types/tool.type';

export const GitStashTools: Record<string, ToolDefinition> = {
  git_stash: {
    name: 'git_stash',
    description: 'Save uncommitted changes and revert to last commit',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: { message: { type: 'string' } },
    },
    async execute({ message }: { message?: string }) {
      const safeMessage = message ? sanitizeCommitMessage(message) : '';
      return runBashWithArgs(
        'git',
        safeMessage ? ['stash', 'push', '-m', safeMessage] : ['stash', 'push'],
      );
    },
  },
  git_stash_list: {
    name: 'git_stash_list',
    description: 'List all stashes',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['stash', 'list']);
    },
  },
  git_stash_pop: {
    name: 'git_stash_pop',
    description: 'Apply the last stash and remove it from the stash list',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['stash', 'pop']);
    },
  },
  git_stash_apply: {
    name: 'git_stash_apply',
    description: 'Apply the last stash without removing it',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['stash', 'apply']);
    },
  },
  git_stash_drop: {
    name: 'git_stash_drop',
    description: 'Remove the last stash',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['stash', 'drop']);
    },
  },
};
