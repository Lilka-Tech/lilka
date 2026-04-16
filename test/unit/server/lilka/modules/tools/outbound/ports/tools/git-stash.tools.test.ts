import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { GitStashToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-stash.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('GitStashToolsProvider', () => {
  const loggerMock = createPinoLoggerMock() as any;
  const bash = new BashAdapter(loggerMock);
  const validator = new GitValidationService(loggerMock);
  const tools = new GitStashToolsProvider(bash, validator).build();

  it('has stash tools', () => {
    expect(tools.git_stash).toBeDefined();
    expect(tools.git_stash_list).toBeDefined();
    expect(tools.git_stash_pop).toBeDefined();
    expect(tools.git_stash_apply).toBeDefined();
    expect(tools.git_stash_drop).toBeDefined();
  });
});
