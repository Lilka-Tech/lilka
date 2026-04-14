import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.type';
import { GitBranchTools } from './git-branch.config';
import { GitCoreTools } from './git-core.config';
import { GitRemoteTools } from './git-remote.config';
import { GitStashTools } from './git-stash.config';
import { GitTagTools } from './git-tag.config';

export const GitTools: Record<string, ToolDefinition> = {
  ...GitCoreTools,
  ...GitBranchTools,
  ...GitRemoteTools,
  ...GitStashTools,
  ...GitTagTools,
};
