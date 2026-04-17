import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { GitToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git.tool';
import { GitBranchToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-branch.config';
import { GitCoreToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-core.config';
import { GitRemoteToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-remote.config';
import { GitStashToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-stash.config';
import { GitTagToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-tag.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('GitToolsProvider', () => {
  const loggerMock = createPinoLoggerMock() as any;
  const bash = new BashAdapter(loggerMock);
  const validator = new GitValidationService(loggerMock);
  const provider = new GitToolsProvider(
    new GitCoreToolsProvider(bash, validator),
    new GitBranchToolsProvider(bash, validator),
    new GitRemoteToolsProvider(bash, validator),
    new GitStashToolsProvider(bash, validator),
    new GitTagToolsProvider(bash, validator),
  );
  const tools = provider.build();

  it('combines all git sub-tools', () => {
    expect(tools.git_status).toBeDefined();
    expect(tools.git_branch_list).toBeDefined();
    expect(tools.git_push).toBeDefined();
    expect(tools.git_stash).toBeDefined();
    expect(tools.git_tag_list).toBeDefined();
  });
});
