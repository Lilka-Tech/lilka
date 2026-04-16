import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { GitBranchToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-branch.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('GitBranchToolsProvider', () => {
  const loggerMock = createPinoLoggerMock() as any;
  const bash = new BashAdapter(loggerMock);
  const validator = new GitValidationService(loggerMock);
  const tools = new GitBranchToolsProvider(bash, validator).build();

  it('has branch tools', () => {
    expect(tools.git_branch_list).toBeDefined();
    expect(tools.git_branch_create).toBeDefined();
    expect(tools.git_branch_checkout).toBeDefined();
    expect(tools.git_branch_delete).toBeDefined();
    expect(tools.git_branch_merge).toBeDefined();
  });
});
