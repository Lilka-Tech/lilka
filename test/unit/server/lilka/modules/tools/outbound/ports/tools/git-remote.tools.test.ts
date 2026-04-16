import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { GitRemoteToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-remote.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('GitRemoteToolsProvider', () => {
  const loggerMock = createPinoLoggerMock() as any;
  const bash = new BashAdapter(loggerMock);
  const validator = new GitValidationService(loggerMock);
  const tools = new GitRemoteToolsProvider(bash, validator).build();

  it('has remote tools', () => {
    expect(tools.git_push).toBeDefined();
    expect(tools.git_pull).toBeDefined();
    expect(tools.git_fetch).toBeDefined();
    expect(tools.git_remote_list).toBeDefined();
    expect(tools.git_clone).toBeDefined();
  });
});
