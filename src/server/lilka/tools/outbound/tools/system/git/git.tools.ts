import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { GitBranchToolsProvider } from './git-branch.tools';
import { GitCoreToolsProvider } from './git-core.tools';
import { GitRemoteToolsProvider } from './git-remote.tools';
import { GitStashToolsProvider } from './git-stash.tools';
import { GitTagToolsProvider } from './git-tag.tools';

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
