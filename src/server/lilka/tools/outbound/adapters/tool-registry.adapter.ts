import { Injectable } from '@nestjs/common';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition, ToolExecuteIn } from '../../domain/types/tool.types';
import { InstructionTools, MetaDiscoveryTools } from '../tools/runtime';
import { BackgroundProcessTools } from '../tools/system/ai/background-process.tools';
import { SubagentTools } from '../tools/system/ai/subagent.tools';
import { ShellToolsProvider } from '../tools/system/bash/shell.tools';
import { ComputerUseToolsProvider } from '../tools/system/computer-use/computer-use.tools';
import { DirToolsProvider } from '../tools/system/filesystem/dir.tools';
import { FileOpsToolsProvider } from '../tools/system/filesystem/file-ops.tools';
import { FileReadToolsProvider } from '../tools/system/filesystem/file-read.tools';
import { FileWriteToolsProvider } from '../tools/system/filesystem/file-write.tools';
import { HttpToolsProvider } from '../tools/system/general/http.tools';
import { JsonTools } from '../tools/system/general/json.tools';
import { MathTools } from '../tools/system/general/math.tools';
import { GitToolsProvider } from '../tools/system/git/git.tools';

function withExecuteIn(tools: Record<string, ToolDefinition>, executeIn: ToolExecuteIn): Record<string, ToolDefinition> {
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, { ...tool, executeIn }]));
}

@Injectable()
export class ToolRegistryAdapter implements ToolRegistryContract {
  private readonly tools: Record<string, ToolDefinition>;

  constructor(
    private readonly httpToolsProvider: HttpToolsProvider,
    private readonly fileOpsToolsProvider: FileOpsToolsProvider,
    private readonly fileReadToolsProvider: FileReadToolsProvider,
    private readonly fileWriteToolsProvider: FileWriteToolsProvider,
    private readonly dirToolsProvider: DirToolsProvider,
    private readonly gitToolsProvider: GitToolsProvider,
    private readonly shellToolsProvider: ShellToolsProvider,
    private readonly computerUseToolsProvider: ComputerUseToolsProvider,
  ) {
    this.tools = {
      ...this.httpToolsProvider.build(),
      ...this.shellToolsProvider.build(),
      ...JsonTools,
      ...MathTools,
      ...this.fileOpsToolsProvider.build(),
      ...this.fileReadToolsProvider.build(),
      ...this.fileWriteToolsProvider.build(),
      ...this.dirToolsProvider.build(),
      ...this.gitToolsProvider.build(),
      ...this.computerUseToolsProvider.build(),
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
