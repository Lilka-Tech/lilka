import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { GitBranchToolsProvider } from './git-branch.config';
import { GitCoreToolsProvider } from './git-core.config';
import { GitRemoteToolsProvider } from './git-remote.config';
import { GitStashToolsProvider } from './git-stash.config';
import { GitTagToolsProvider } from './git-tag.config';

@Injectable()
export class GitToolsProvider {
  constructor(
    private readonly core: GitCoreToolsProvider,
    private readonly branch: GitBranchToolsProvider,
    private readonly remote: GitRemoteToolsProvider,
    private readonly stash: GitStashToolsProvider,
    private readonly tag: GitTagToolsProvider,
  ) {}

  build(): Record<string, ToolDefinition> {
    return {
      ...this.core.build(),
      ...this.branch.build(),
      ...this.remote.build(),
      ...this.stash.build(),
      ...this.tag.build(),
    };
  }
}
