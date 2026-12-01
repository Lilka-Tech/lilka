import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { QueryAcpProvidersUseCase } from '@/server/lilka/acps/domain/use-cases/query-acp-providers.use-case';
import { UpdateAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/update-acp-provider.use-case';
import { toAcpProviderResponse, UpdateAcpProviderSchema } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';
import { CloneLocalProjectUseCase } from '@/server/lilka/projects/domain/use-cases/clone-local-project.use-case';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { registerTools } from '../register-tool';

@Injectable()
export class AcpProviderTools {
  constructor(
    private readonly registry: ToolRegistryAdapter,
    private readonly modules: ModuleRef,
  ) {}
  registerAll() {
    registerTools(this.registry, [
      {
        name: 'clone_local_project',
        group: WORKSPACE_TOOL_GROUP,
        readOnly: false,
        description:
          'Create a private, owned portable copy of an owned or unclaimed local project. Preserves the original. Copies no credentials or workspace folder access; triggers start paused. Foreign and unclaimed remote projects are rejected.',
        parametersSchema: {
          type: 'object',
          properties: { projectId: { type: 'string', format: 'uuid' } },
          required: ['projectId'],
          additionalProperties: false,
        },
        execute: async (input, _signal, scope) => {
          if (scope?.projectId && scope.projectId !== input.projectId) throw new Error('PROJECT_SCOPE_MISMATCH');
          const result = await this.modules.get(CloneLocalProjectUseCase, { strict: false }).execute(input.projectId, scope?.memoryPrincipal);
          return { id: result.id, name: result.name, localFolderPath: null };
        },
      },
      {
        name: 'list_acp_providers',
        group: WORKSPACE_TOOL_GROUP,
        readOnly: true,
        description: 'List ACP profile connections and stored environment key names. Never returns stored environment values.',
        parametersSchema: { type: 'object', properties: {}, additionalProperties: false },
        execute: async () => (await this.modules.get(QueryAcpProvidersUseCase, { strict: false }).execute()).map(toAcpProviderResponse),
      },
      {
        name: 'update_acp_provider',
        group: WORKSPACE_TOOL_GROUP,
        readOnly: false,
        description:
          'Update an ACP connection after validating a candidate without initiating login. Preserve stored secrets by naming preserveEnvKeys; omitted keys are removed when an env replacement is provided. Values are never returned. Failure preserves the old connection.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            command: { type: 'string' },
            args: { type: 'array', items: { type: 'string' } },
            envData: { type: 'object', additionalProperties: { type: 'string' } },
            preserveEnvKeys: { type: 'array', items: { type: 'string' }, maxItems: 500 },
          },
          required: ['id'],
          additionalProperties: false,
        },
        execute: async (input: Record<string, unknown>) => {
          const { id, ...changes } = UpdateAcpProviderSchema.parse(input);
          return toAcpProviderResponse(await this.modules.get(UpdateAcpProviderUseCase, { strict: false }).execute(id, changes));
        },
      },
    ]);
  }
}
