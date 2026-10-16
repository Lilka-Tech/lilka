import { describe, expect, it } from 'bun:test';
import type { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { BashAdapter } from '@/server/lilka/tools/outbound/adapters/bash.adapter';
import { ToolRegistryAdapter as ToolRegistry } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { TranscriptionToolsProvider } from '@/server/lilka/tools/outbound/tools/system/ai/transcription.tools';
import { ShellToolsProvider } from '@/server/lilka/tools/outbound/tools/system/bash/shell.tools';
import { ShellCommandsToolsProvider } from '@/server/lilka/tools/outbound/tools/system/bash/shell-commands.tools';
import { AstGrepToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/code.tools';
import { CodeModeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code-mode/code-mode.tools';
import { ComputerUseToolsProvider } from '@/server/lilka/tools/outbound/tools/system/computer-use/computer-use.tools';
import { DapToolsProvider } from '@/server/lilka/tools/outbound/tools/system/dap/dap.tools';
import { DirToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/dir.tools';
import { FileOpsToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-ops.tools';
import { FileReadToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-read.tools';
import { FileWriteToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-write.tools';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/http.tools';
import { GitToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git.tools';
import { GitBranchToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-branch.tools';
import { GitCoreToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-core.tools';
import { GitRemoteToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-remote.tools';
import { GitStashToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-stash.tools';
import { GitTagToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git-tag.tools';
import { LspToolsProvider } from '@/server/lilka/tools/outbound/tools/system/lsp/lsp.tools';
import { OfficeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/office/office.tools';
import { VideoEditingToolsProvider } from '@/server/lilka/tools/outbound/tools/system/video/video-editing.tools';
import { WorkBrowserToolsProvider } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.tools';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { ReviewRouterService } from '@/server/lilka/video-editing/domain/services/review-router.service';
import { SilenceDetectionService } from '@/server/lilka/video-editing/domain/services/silence-detection.service';
import { TimelineMapperService } from '@/server/lilka/video-editing/domain/services/timeline-mapper.service';
import { VideoCompilerService } from '@/server/lilka/video-editing/domain/services/video-compiler.service';
import { VideoRendererService } from '@/server/lilka/video-editing/domain/services/video-renderer.service';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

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

  const shellTools = new ShellToolsProvider({ execute: async () => ({ output: '', exitCode: 0, timedOut: false }) } as any);
  const shellCommandsTools = new ShellCommandsToolsProvider({ execute: async () => ({ output: '', exitCode: 0, timedOut: false }) } as any);

  const computerUseTools = new ComputerUseToolsProvider();
  const codeTools = new CodeToolsProvider();
  const astGrepTools = new AstGrepToolsProvider();
  const lspTools = new LspToolsProvider();
  const dapTools = new DapToolsProvider();
  const transcriptionTools = new TranscriptionToolsProvider({ transcribeAudio: async () => ({}), transcribeVideo: async () => ({}) } as TranscriptionService);
  const videoEditingTools = new VideoEditingToolsProvider(
    new VideoCompilerService(new TimelineMapperService()),
    new VideoRendererService(fileValidator),
    new ReviewRouterService(),
    new SilenceDetectionService(fileValidator),
  );
  const officeTools = new OfficeToolsProvider(fileValidator, {} as any);
  const codeModeTools = { build: () => ({}) } as CodeModeToolsProvider;
  class StubWorkBrowserPort extends WorkBrowserPort {
    isAvailable = () => false;
    listTabs = async () => ({ tabs: [] });
    openTab = async () => ({ accepted: true });
    focusTab = async () => ({ accepted: true });
    navigate = async () => ({ url: '' });
    screenshot = async () => ({ mimeType: 'image/png', dataUrl: '' });
    snapshot = async () => ({ tree: '', url: '', title: '', refs: [] });
    click = async () => ({ clicked: '' });
    type = async () => ({ typed: '' });
    listPageTools = async () => ({});
    callPageTool = async () => ({});
  }
  const workBrowserTools = new WorkBrowserToolsProvider(new StubWorkBrowserPort());

  return new ToolRegistry(
    httpTools,
    fileOpsTools,
    fileReadTools,
    fileWriteTools,
    dirTools,
    gitTools,
    shellTools,
    shellCommandsTools,
    computerUseTools,
    codeTools,
    astGrepTools,
    lspTools,
    dapTools,
    transcriptionTools,
    videoEditingTools,
    officeTools,
    codeModeTools,
    workBrowserTools,
  );
};

describe('ToolRegistryAdapter', () => {
  it('has built-in tools loaded', () => {
    const registry = buildRegistry();
    const all = registry.getAll();

    expect(all.file_read).toBeDefined();
    expect(all.file_write).toBeDefined();
    expect(all.git_status).toBeDefined();
    expect(all.calculate).toBeDefined();
    expect(all.http_request).toBeDefined();
    expect(all.run_shell).toBeDefined();
    expect(all.shell_print_work_directory).toBeDefined();
    expect(all.shell_grep).toBeDefined();
    expect(all.shell_cat).toBeDefined();
    expect(all.shell_print_work_directory?.group).toBe('shell');
    expect(all.transcribe_audio).toBeDefined();
    expect(all.transcribe_video).toBeDefined();
    expect(all.probe_media).toBeDefined();
    expect(all.compile_video_ir).toBeDefined();
    expect(all.render_video).toBeDefined();
    expect(all.route_review_result).toBeDefined();
    expect(all.browse_open).toBeUndefined();
    expect(all.spreadsheet_read).toBeDefined();
    expect(all.document_read).toBeDefined();
  });

  it('keeps Computer Use tools in their dedicated permission group', () => {
    const registry = buildRegistry();
    const computerTools = Object.values(registry.getAll()).filter((tool) => tool.name.startsWith('computer_'));

    expect(computerTools.length).toBeGreaterThan(0);
    expect(computerTools.every((tool) => tool.group === 'computer_use')).toBe(true);
  });

  it('get() looks up a single tool by name and returns undefined for unknown names', () => {
    const registry = buildRegistry();
    expect(registry.get('git_status')?.name).toBe('git_status');
    expect(registry.get('does_not_exist')).toBeUndefined();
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

  it('registering a tool under an existing name overwrites it', () => {
    const registry = buildRegistry();
    const original = registry.get('calculate');
    expect(original).toBeDefined();

    registry.register('calculate', {
      name: 'calculate',
      description: 'overridden',
      group: 'general',
      parametersSchema: {},
      execute: async () => 'overridden result',
    });

    expect(registry.get('calculate')?.description).toBe('overridden');
  });

  it('returns all values as a non-empty array matching getAll()', () => {
    const registry = buildRegistry();
    const values = registry.values();
    const all = registry.getAll();

    expect(values.length).toBeGreaterThan(0);
    expect(values.length).toBe(Object.keys(all).length);
    expect(values).toContainEqual(all.file_read);
  });
});
