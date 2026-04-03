import { GitBranchTools } from './git-branch.tools';
import { GitCoreTools } from './git-core.tools';
import { GitRemoteTools } from './git-remote.tools';
import { GitStashTools } from './git-stash.tools';
import { GitTagTools } from './git-tag.tools';
import type { ToolDefinition } from '../../../../domain/types/tool.type';

export const GitTools: Record<string, ToolDefinition> = {
  ...GitCoreTools,
  ...GitBranchTools,
  ...GitRemoteTools,
  ...GitStashTools,
  ...GitTagTools,
};
