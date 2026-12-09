import { Injectable, Optional } from '@nestjs/common';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition, ToolExecuteIn } from '../../domain/types/tool.types';
import { InstructionTools, MetaDiscoveryTools } from '../tools/runtime';
import { SubagentTools } from '../tools/system/ai/subagent.tools';
import { AstGrepToolsProvider } from '../tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from '../tools/system/code/code.tools';
import { HttpToolsProvider } from '../tools/system/general/http.tools';
import { JsonTools } from '../tools/system/general/json.tools';
import { MathTools } from '../tools/system/general/math.tools';

function withExecuteIn(tools: Record<string, ToolDefinition>, executeIn: ToolExecuteIn): Record<string, ToolDefinition> {
  return Object.fromEntries(Object.entries(tools).map(([name, tool]) => [name, { ...tool, executeIn }]));
}

@Injectable()
export class ToolRegistryAdapter implements ToolRegistryContract {
  private readonly tools: Record<string, ToolDefinition>;

  constructor(
    private readonly httpToolsProvider: HttpToolsProvider,
    private readonly codeToolsProvider: CodeToolsProvider,
    private readonly astGrepToolsProvider: AstGrepToolsProvider,
  ) {
    this.tools = {
      ...this.httpToolsProvider.build(),
      ...JsonTools,
      ...MathTools,
      ...this.codeToolsProvider.build(),
      ...this.astGrepToolsProvider.build(),
      ...InstructionTools,
      ...MetaDiscoveryTools,
      ...withExecuteIn(SubagentTools, 'subagent'),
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
