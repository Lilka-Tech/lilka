import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { GitTagToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-tag.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('GitTagToolsProvider', () => {
  const loggerMock = createPinoLoggerMock() as any;
  const bash = new BashAdapter(loggerMock);
  const validator = new GitValidationService(loggerMock);
  const tools = new GitTagToolsProvider(bash, validator).build();

  it('has tag tools', () => {
    expect(tools.git_tag_list).toBeDefined();
    expect(tools.git_tag_create).toBeDefined();
    expect(tools.git_tag_delete).toBeDefined();
  });
});
