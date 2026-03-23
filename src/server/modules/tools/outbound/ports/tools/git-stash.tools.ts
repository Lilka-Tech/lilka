import type { ToolDefinition } from './types/tool.type';
import { runBash } from './utils/bash.util';
import { sanitizeCommitMessage } from './utils/git.util';

export const GitStashTools: Record<string, ToolDefinition> = {
  git_stash: {
    name: 'git_stash',
    description: 'Save uncommitted changes and revert to last commit',
    parametersSchema: {
      type: 'object',
      properties: { message: { type: 'string' } },
    },
    async execute({ message }: { message?: string }) {
      const safeMessage = message ? sanitizeCommitMessage(message) : '';
      return runBash(safeMessage ? `git stash push -m "${safeMessage}"` : 'git stash push');
    },
  },
  git_stash_list: {
    name: 'git_stash_list',
    description: 'List all stashes',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git stash list');
    },
  },
  git_stash_pop: {
    name: 'git_stash_pop',
    description: 'Apply the last stash and remove it from the stash list',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git stash pop');
    },
  },
  git_stash_apply: {
    name: 'git_stash_apply',
    description: 'Apply the last stash without removing it',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git stash apply');
    },
  },
  git_stash_drop: {
    name: 'git_stash_drop',
    description: 'Remove the last stash',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBash('git stash drop');
    },
  },
};
