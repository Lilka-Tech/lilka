import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { GitCoreToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-core.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('GitCoreToolsProvider', () => {
  const loggerMock = createPinoLoggerMock() as any;
  const bash = new BashAdapter(loggerMock);
  const validator = new GitValidationService(loggerMock);
  const tools = new GitCoreToolsProvider(bash, validator).build();

  it('has core git tools', () => {
    expect(tools.git_status).toBeDefined();
    expect(tools.git_add).toBeDefined();
    expect(tools.git_commit).toBeDefined();
    expect(tools.git_log).toBeDefined();
    expect(tools.git_diff).toBeDefined();
    expect(tools.git_reset).toBeDefined();
    expect(tools.git_reset_hard).toBeDefined();
  });
});
