import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { GitToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git.tools';
import { GitBranchToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-branch.tools';
import { GitCoreToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-core.tools';
import { GitRemoteToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-remote.tools';
import { GitStashToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-stash.tools';
import { GitTagToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-tag.tools';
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
