import { runBashWithArgs } from '@/server/shared/common/utils/bash.util';
import { sanitizeBranchName } from '@/server/shared/common/utils/git.util';
import type { ToolDefinition } from '../../../../domain/types/tool.type';

export const GitBranchTools: Record<string, ToolDefinition> = {
  git_branch_list: {
    name: 'git_branch_list',
    description: 'List all branches',
    group: 'git',
    parametersSchema: { type: 'object', properties: {} },
    async execute() {
      return runBashWithArgs('git', ['branch', '-a']);
    },
  },
  git_branch_create: {
    name: 'git_branch_create',
    description: 'Create a new branch',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name }: { name: string }) {
      return runBashWithArgs('git', ['branch', sanitizeBranchName(name)]);
    },
  },
  git_branch_checkout: {
    name: 'git_branch_checkout',
    description: 'Switch to a different branch',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name }: { name: string }) {
      return runBashWithArgs('git', ['checkout', sanitizeBranchName(name)]);
    },
  },
  git_branch_delete: {
    name: 'git_branch_delete',
    description: 'Delete a branch',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name }: { name: string }) {
      return runBashWithArgs('git', ['branch', '-d', sanitizeBranchName(name)]);
    },
  },
  git_branch_merge: {
    name: 'git_branch_merge',
    description: 'Merge a branch into current branch',
    group: 'git',
    parametersSchema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    async execute({ name }: { name: string }) {
      return runBashWithArgs('git', ['merge', sanitizeBranchName(name)]);
    },
  },
};
