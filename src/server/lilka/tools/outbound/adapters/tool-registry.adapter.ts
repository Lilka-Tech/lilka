import { Injectable, Optional } from '@nestjs/common';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition, ToolExecuteIn } from '../../domain/types/tool.types';
import { InstructionTools, MetaDiscoveryTools } from '../tools/runtime';
import { BackgroundProcessTools } from '../tools/system/ai/background-process.tools';
import { SubagentTools } from '../tools/system/ai/subagent.tools';
import { TranscriptionToolsProvider } from '../tools/system/ai/transcription.tools';
import { ShellToolsProvider } from '../tools/system/bash/shell.tools';
import { ShellCommandsToolsProvider } from '../tools/system/bash/shell-commands.tools';
import { AstGrepToolsProvider } from '../tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from '../tools/system/code/code.tools';
import { CodeModeToolsProvider } from '../tools/system/code-mode/code-mode.tools';
import { ComputerUseToolsProvider } from '../tools/system/computer-use/computer-use.tools';
import { WorkBrowserToolsProvider } from '../tools/system/work-browser/work-browser.tools';
import { DapToolsProvider } from '../tools/system/dap/dap.tools';
import { DirToolsProvider } from '../tools/system/filesystem/dir.tools';
import { FileOpsToolsProvider } from '../tools/system/filesystem/file-ops.tools';
import { FileReadToolsProvider } from '../tools/system/filesystem/file-read.tools';
import { FileWriteToolsProvider } from '../tools/system/filesystem/file-write.tools';
import { HttpToolsProvider } from '../tools/system/general/http.tools';
import { WebFetchToolsProvider } from '../tools/system/general/web-fetch.tools';
import { WebSearchToolsProvider } from '../tools/system/general/web-search.tools';
import { JsonTools } from '../tools/system/general/json.tools';
import { MathTools } from '../tools/system/general/math.tools';
import { GitToolsProvider } from '../tools/system/git/git.tools';
import { LspToolsProvider } from '../tools/system/lsp/lsp.tools';
import { OfficeToolsProvider } from '../tools/system/office/office.tools';
import { VideoEditingToolsProvider } from '../tools/system/video/video-editing.tools';

function withExecuteIn(tools: Record<string, ToolDefinition>, executeIn: ToolExecuteIn): Record<string, ToolDefinition> {
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, { ...tool, executeIn }]));
}

@Injectable()
export class ToolRegistryAdapter implements ToolRegistryContract {
  private readonly tools: Record<string, ToolDefinition>;

  constructor(
    private readonly httpToolsProvider: HttpToolsProvider,
    private readonly webSearchToolsProvider: WebSearchToolsProvider,
    private readonly webFetchToolsProvider: WebFetchToolsProvider,
    private readonly fileOpsToolsProvider: FileOpsToolsProvider,
    private readonly fileReadToolsProvider: FileReadToolsProvider,
    private readonly fileWriteToolsProvider: FileWriteToolsProvider,
    private readonly dirToolsProvider: DirToolsProvider,
    private readonly gitToolsProvider: GitToolsProvider,
    private readonly shellToolsProvider: ShellToolsProvider,
    private readonly shellCommandsToolsProvider: ShellCommandsToolsProvider,
    private readonly computerUseToolsProvider: ComputerUseToolsProvider,
    private readonly codeToolsProvider: CodeToolsProvider,
    private readonly astGrepToolsProvider: AstGrepToolsProvider,
    private readonly lspToolsProvider: LspToolsProvider,
    private readonly dapToolsProvider: DapToolsProvider,
    private readonly transcriptionToolsProvider: TranscriptionToolsProvider,
    private readonly videoEditingToolsProvider: VideoEditingToolsProvider,
    private readonly officeToolsProvider: OfficeToolsProvider,
    private readonly codeModeToolsProvider: CodeModeToolsProvider,
    @Optional() private readonly workBrowserToolsProvider?: WorkBrowserToolsProvider,
  ) {
    this.tools = {
      ...this.httpToolsProvider.build(),
      ...this.webSearchToolsProvider.build(),
      ...this.webFetchToolsProvider.build(),
      ...this.transcriptionToolsProvider.build(),
      ...this.videoEditingToolsProvider.build(),
      ...this.shellToolsProvider.build(),
      ...this.shellCommandsToolsProvider.build(),
      ...JsonTools,
      ...MathTools,
      ...this.fileOpsToolsProvider.build(),
      ...this.fileReadToolsProvider.build(),
      ...this.fileWriteToolsProvider.build(),
      ...this.dirToolsProvider.build(),
      ...this.gitToolsProvider.build(),
      ...this.computerUseToolsProvider.build(),
      ...(this.workBrowserToolsProvider?.build() ?? {}),
      ...this.codeToolsProvider.build(),
      ...this.astGrepToolsProvider.build(),
      ...this.lspToolsProvider.build(),
      ...this.dapToolsProvider.build(),
      ...this.officeToolsProvider.build(),
      ...(this.codeModeToolsProvider?.build() ?? []),
      ...InstructionTools,
      ...MetaDiscoveryTools,
      ...withExecuteIn(SubagentTools, 'subagent'),
      ...BackgroundProcessTools,
    };
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools[name];
  }

  getAll(): Record<string, ToolDefinition> {
    return { ...this.tools };
  }

  register(name: string, definition: ToolDefinition): void {
    this.tools[name] = definition;
  }

  unregister(name: string): void {
    delete this.tools[name];
  }

  values(): ToolDefinition[] {
    return Object.values(this.tools);
  }
}
