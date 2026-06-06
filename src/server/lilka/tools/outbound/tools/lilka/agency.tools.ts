import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const AGENCY_WORKSPACE_TOOL_NAMES = ['list_agencies', 'create_agency', 'update_agency', 'delete_agency'] as const;

@Injectable()
export class AgencyTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryAgenciesUseCase: QueryAgenciesUseCase,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly createAgencyUseCase: CreateAgencyUseCase,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly deleteAgencyUseCase: DeleteAgencyUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_agencies',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all agencies in the workspace. Returns id, name and description of each agency. ' +
          'Use this to discover existing agencies before creating or modifying. ' +
          'An agency is a workflow of sequential steps executed by agents.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async () => {
          const agencies = await this.queryAgenciesUseCase.execute();
          return agencies.map((agency) => this.workspaceMappers.mapAgencySummary(agency));
        },
      },
      {
        name: 'create_agency',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a new agency (workflow). An agency is a pipeline of sequential steps where each step is executed by a specialized agent. ' +
          'The output of one step feeds the next one. Steps can also be parallel children, nested sub-agencies, repeated steps, or quality gates. ' +
          'A quality gate is a reviewer step that can request changes and loop execution back to a previous step via returnToStepId. ' +
          'IMPORTANT: after creating the agency you MUST create the agents (create_agent) and the steps (create_step) so the agency is usable. ' +
          'An agency without steps is useless.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Agency name (e.g. "Ideas to Script")' },
            description: { type: 'string', description: 'Detailed description of the agency purpose and behavior' },
            outputPath: {
              type: 'string',
              description:
                'Directory where the RESULTS of the execution will be saved (not where the agency itself is stored). Examples: "~/Downloads", "./output". Default: ./output',
            },
          },
          required: ['name', 'description'],
        },
        execute: async ({ name, description, outputPath }: { name: string; description: string; outputPath?: string }) => {
          const agency = await this.createAgencyUseCase.execute({
            name,
            description,
            outputPath: outputPath || './output',
            outputFormat: OutputFormat.MD,
          });
          return WorkspaceToolResultHelper.build('agency', 'created', {
            id: agency.id,
            name: agency.name,
            navigateTo: { panel: 'AGENCY_DETAIL', agencyId: agency.id },
          });
        },
      },
      {
        name: 'update_agency',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Update an existing agency. Lets you change name and description. Use list_agencies to find the ID.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID of the agency to update' },
            name: { type: 'string', description: 'New name' },
            description: { type: 'string', description: 'New description' },
          },
          required: ['id'],
        },
        execute: async ({ id, name, description }: { id: string; name?: string; description?: string }) => {
          const agency = await this.updateAgencyUseCase.execute(id as UUID, { name, description });
          return WorkspaceToolResultHelper.build('agency', 'updated', {
            id: agency.id,
            name: agency.name,
            navigateTo: { panel: 'AGENCY_DETAIL', agencyId: id },
          });
        },
      },
      {
        name: 'delete_agency',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Delete an agency and all its steps. This action is irreversible.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the agency to delete' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const agency = await this.queryAgencyByIdUseCase.execute(id as UUID);
          await this.deleteAgencyUseCase.execute(id as UUID);
          return WorkspaceToolResultHelper.build('agency', 'deleted', { id, name: agency?.name });
        },
      },
    ]);
  }
}
