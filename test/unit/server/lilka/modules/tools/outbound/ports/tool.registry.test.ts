import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { ToolRegistryAdapter as ToolRegistry } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { DirToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/dir.config';
import { FileOpsToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-ops.config';
import { FileReadToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-read.config';
import { FileWriteToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-write.config';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/general-tools/http.tool';
import { GitToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git.tool';
import { GitBranchToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-branch.config';
import { GitCoreToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-core.config';
import { GitRemoteToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-remote.config';
import { GitStashToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-stash.config';
import { GitTagToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-tag.config';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

class StubHttpFetch implements HttpFetchContract {
  async fetch(_options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    return ResultHelper.ok({ status: 200, body: '' });
  }
}

const buildRegistry = () => {
  const loggerMock = createPinoLoggerMock() as any;
  const bash = new BashAdapter(loggerMock);
  const gitValidator = new GitValidationService(loggerMock);
  const httpValidator = new HttpValidationService(loggerMock);
  const fileValidator = new FileValidationService(loggerMock);
  const httpFetch = new StubHttpFetch();

  const httpTools = new HttpToolsProvider(httpFetch, httpValidator);
  const fileOpsTools = new FileOpsToolsProvider(fileValidator);
  const fileReadTools = new FileReadToolsProvider(fileValidator);
  const fileWriteTools = new FileWriteToolsProvider(fileValidator);
  const dirTools = new DirToolsProvider(fileValidator);
  const gitTools = new GitToolsProvider(
    new GitCoreToolsProvider(bash, gitValidator),
    new GitBranchToolsProvider(bash, gitValidator),
    new GitRemoteToolsProvider(bash, gitValidator),
    new GitStashToolsProvider(bash, gitValidator),
    new GitTagToolsProvider(bash, gitValidator),
  );

  return new ToolRegistry(loggerMock, httpTools, fileOpsTools, fileReadTools, fileWriteTools, dirTools, gitTools);
};

describe('ToolRegistry', () => {
  it('has built-in tools loaded', () => {
    const registry = buildRegistry();
    const all = registry.getAll();

    expect(all.file_read).toBeDefined();
    expect(all.file_write).toBeDefined();
    expect(all.git_status).toBeDefined();
    expect(all.calculate).toBeDefined();
    expect(all.http_request).toBeDefined();
  });

  it('registers and unregisters tools', () => {
    const registry = buildRegistry();

    registry.register('custom_tool', {
      name: 'custom_tool',
      description: 'A custom tool',
      group: 'system',
      parametersSchema: {},
      execute: async () => 'done',
    });

    expect(registry.get('custom_tool')).toBeDefined();

    registry.unregister('custom_tool');
    expect(registry.get('custom_tool')).toBeUndefined();
  });

  it('returns all values', () => {
    const registry = buildRegistry();
    const values = registry.values();
    expect(values.length).toBeGreaterThan(0);
  });
});
