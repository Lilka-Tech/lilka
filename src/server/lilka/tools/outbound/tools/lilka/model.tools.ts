import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const MODEL_WORKSPACE_TOOL_NAMES = ['list_models'] as const;

@Injectable()
export class ModelTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_models',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all available LLM models in the workspace. ' +
          'Returns a summary including ID, name, provider, and technical capabilities (supportsTools, contextWindow). ' +
          'Use this to find a suitable model ID to assign to an agent during creation or update.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const models = await this.queryModelsUseCase.execute();
          return models.map((model) => this.workspaceMappers.mapModelSummary(model));
        },
      },
    ]);
  }
}
