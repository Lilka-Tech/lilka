import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { DeleteAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/delete-agency.use-case';
import { QueryAgenciesUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agencies.use-case';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { agencyImprovementVersion } from '@/server/lilka/improvements/domain/services/improvement-target-version';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const AGENCY_WORKSPACE_TOOL_NAMES = ['list_agencies', 'get_agency', 'create_agency', 'update_agency', 'delete_agency'] as const;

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

  private async scopedAgency(id: string, projectId?: string) {
    if (!projectId) throw new Error('Agency operations require an active project');
    const agency = await this.queryAgencyByIdUseCase.execute(id as UUID);
    if (!agency || agency.projectId !== projectId) throw new Error('Agency does not belong to the active project');
    return agency;
  }

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_agencies',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Retrieve agencies in the active project. ' +
          'Returns the unique ID, name, description, and execution group for each agency. ' +
          'Use this to identify existing workflows before creating new ones or modifying current structures. ' +
          'An agency represents a high-level automated workflow composed of multiple discrete steps.',
        parametersSchema: { type: 'object', properties: {} },
        execute: async ({ __activeProjectId }: { __activeProjectId?: string }) => {
          if (!__activeProjectId) throw new Error('Agency operations require an active project');
          const agencies = await this.queryAgenciesUseCase.execute(__activeProjectId as UUID);
          return agencies.map((agency) => ({ ...this.workspaceMappers.mapAgencySummary(agency), expectedVersion: agencyImprovementVersion(agency) }));
        },
      },
      {
        name: 'get_agency',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Read an agency configuration, entry step and workflow relations before editing or verifying a change.',
        parametersSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        execute: async ({ id, __activeProjectId }: { id: string; __activeProjectId?: string }) => {
          const agency = await this.scopedAgency(id, __activeProjectId);
          return {
            id: agency.id,
            name: agency.name,
            description: agency.description,
            projectId: agency.projectId,
            entryStepId: agency.entryStepId,
            outputPath: agency.outputPath,
            outputFormat: agency.outputFormat,
            parentAgencyId: agency.parentAgencyId,
            steps: agency.steps?.map((step) => ({
              id: step.id,
              name: step.name,
              description: step.description,
              agencyId: step.agencyId,
              agentId: step.agentId,
              subAgencyId: step.subAgencyId,
              parentId: step.parentId,
              stepKind: step.stepKind,
              allowedNextStepIds: step.allowedNextStepIds,
              maxRetries: step.maxRetries,
              parallelChildIds: step.parallelChildren?.map((child) => child.id),
            })),
            expectedVersion: agencyImprovementVersion(agency),
          };
        },
      },
      {
        name: 'create_agency',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Initialize a new agency (orchestrated workflow). ' +
          'Agencies serve as blueprints for complex tasks, linking multiple specialized agents in a directed pipeline. ' +
          'The workflow follows a sequence of steps where outputs from one stage are passed as inputs to the next. ' +
          'Supports advanced features like parallel execution, nested sub-agencies, recursive loops, and quality gates. ' +
          'A conditional step acts as an automated reviewer that can validate outputs and redirect execution to previous steps via allowedNextStepIds if criteria are not met. ' +
          'Note: A newly created agency is a container only; you must use create_step to define its operational logic.',
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Clear and actionable name for the workflow (e.g., "ResearchToScript", "BugTriagePipeline").' },
            description: { type: 'string', description: 'Detailed objective and behavioral specification of the agency.' },
            outputPath: {
              type: 'string',
              description: 'Target directory for execution artifacts and final results. Defaults to "./output". Support relative or absolute paths.',
            },
          },
          required: ['name', 'description'],
        },
        execute: async ({
          name,
          description,
          outputPath,
          __activeProjectId,
        }: {
          name: string;
          description: string;
          outputPath?: string;
          __activeProjectId?: string;
        }) => {
          if (!__activeProjectId) throw new Error('Agency operations require an active project');
          const agency = await this.createAgencyUseCase.execute({
            name,
            description,
            projectId: __activeProjectId as UUID,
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
        description:
          'Modify the metadata of an existing agency. ' +
          'Updates the administrative details such as name and descriptive intent without altering the underlying steps. ' +
          'Requires the specific agency ID, obtainable via list_agencies.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the agency to update.' },
            name: { type: 'string', description: 'The updated display name for the agency.' },
            description: { type: 'string', description: 'The updated descriptive summary of the agency purpose.' },
            entryStepId: { type: ['string', 'null'], description: 'Existing root step in this agency; null clears the entry.' },
            outputPath: { type: 'string', description: 'Directory for workflow artifacts.' },
            outputFormat: { type: 'string', enum: Object.values(OutputFormat), description: 'Artifact format.' },
          },
          required: ['id'],
        },
        execute: async ({
          id,
          name,
          description,
          entryStepId,
          outputPath,
          outputFormat,
          __activeProjectId,
        }: {
          __activeProjectId?: string;
          id: string;
          name?: string;
          description?: string;
          entryStepId?: string | null;
          outputPath?: string;
          outputFormat?: OutputFormat;
        }) => {
          await this.scopedAgency(id, __activeProjectId);
          const agency = await this.updateAgencyUseCase.execute(id as UUID, {
            name,
            description,
            entryStepId: entryStepId as UUID | null | undefined,
            outputPath,
            outputFormat,
          });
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
        description:
          'Permanently remove an agency and its associated step configurations from the workspace. ' +
          'This action is destructive and non-reversible. ' +
          'Linked agents are not deleted, but the workflow context is lost.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the agency to be destroyed.' } },
          required: ['id'],
        },
        execute: async ({ id, __activeProjectId }: { id: string; __activeProjectId?: string }) => {
          const agency = await this.scopedAgency(id, __activeProjectId);
          await this.deleteAgencyUseCase.execute(id as UUID);
          return WorkspaceToolResultHelper.build('agency', 'deleted', { id, name: agency?.name });
        },
      },
    ]);
  }
}
