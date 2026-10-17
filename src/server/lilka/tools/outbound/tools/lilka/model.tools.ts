import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { DeleteModelUseCase } from '@/server/lilka/models/domain/use-cases/delete-model.use-case';
import { QueryModelsUseCase } from '@/server/lilka/models/domain/use-cases/query-models.use-case';
import { UpdateModelUseCase } from '@/server/lilka/models/domain/use-cases/update-model.use-case';
import { CreateModelSchema, DeleteModelSchema, UpdateModelSchema } from '@/server/lilka/models/inbound/dtos/model.dto';
import { QueryProvidersUseCase } from '@/server/lilka/providers/domain/use-cases/query-providers.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const MODEL_WORKSPACE_TOOL_NAMES = ['list_model_providers', 'list_models', 'create_model', 'update_model', 'delete_model'] as const;

@Injectable()
export class ModelTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryModelsUseCase: QueryModelsUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly createModel: CreateModelUseCase,
    private readonly updateModel: UpdateModelUseCase,
    private readonly deleteModel: DeleteModelUseCase,
    private readonly queryProviders: QueryProvidersUseCase,
  ) {}

  registerAll(): void {
    const pricing = {
      pricePerMTokensIn: { type: 'number', minimum: 0 },
      pricePerMTokensOut: { type: 'number', minimum: 0 },
      pricePerMTokensCachedIn: { type: 'number', minimum: 0 },
    };
    const nullablePricing = Object.fromEntries(Object.entries(pricing).map(([key, schema]) => [key, { ...schema, type: ['number', 'null'] }]));
    registerTools(this.toolRegistry, [
      {
        name: 'list_model_providers',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List configured model provider identities, including providers without models. Returns provider ID for create_model, name, configuration requirement and billing mode. Credentials and connection details are omitted.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () =>
          (await this.queryProviders.execute()).map(({ id, name, configurationRequired, billingMode }) => ({ id, name, configurationRequired, billingMode })),
      },
      {
        name: 'create_model',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a model configuration for an existing provider. Changes the workspace model catalog. Does not create credentials or call the model provider.',
        parametersSchema: {
          type: 'object',
          properties: {
            providerId: { type: 'string' },
            name: { type: 'string' },
            interactionKind: { type: 'string', enum: ['generative', 'choice'] },
            supportsTools: { type: 'boolean' },
            supportsStreaming: { type: 'boolean' },
            contextWindow: { type: 'number' },
            ...pricing,
          },
          required: ['providerId', 'name'],
        },
        execute: async (input: Record<string, unknown>) =>
          this.workspaceMappers.mapModelSummary(await this.createModel.execute(CreateModelSchema.parse(input))),
      },
      {
        name: 'update_model',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Update the workspace model name, interaction kind or token pricing using the native model contract. Does not change provider credentials.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            interactionKind: { type: 'string', enum: ['generative', 'choice'] },
            ...nullablePricing,
          },
          required: ['id'],
        },
        execute: async (input: Record<string, unknown>) => {
          const { id, ...patch } = UpdateModelSchema.parse(input);
          const model = await this.updateModel.execute(id, patch);
          return model ? this.workspaceMappers.mapModelSummary(model) : null;
        },
      },
      {
        name: 'delete_model',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete a model configuration from the workspace catalog. This can affect agents referencing it; inspect assignments before deleting.',
        parametersSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        execute: async (input: Record<string, unknown>) => {
          const { id } = DeleteModelSchema.parse(input);
          await this.deleteModel.execute(id);
          return { id, deleted: true };
        },
      },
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
