import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '@/server/lilka/steps/domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '@/server/lilka/steps/domain/use-cases/query-step-by-id.use-case';
import { QueryStepsByAgencyUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

export const STEP_WORKSPACE_TOOL_NAMES = ['list_steps', 'create_step', 'add_parallel_step', 'set_step_sub_agency', 'update_step', 'delete_step'] as const;

@Injectable()
export class StepTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly queryStepByIdUseCase: QueryStepByIdUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
    private readonly workspaceMappers: WorkspaceToolsMappers,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_steps',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all discrete steps configured within a specific agency. ' +
          'Returns a detailed sequence including order, assigned agent, re-execution logic, and quality gate configurations. ' +
          'Use this to map out the execution flow of a workflow before performing surgical modifications.',
        parametersSchema: {
          type: 'object',
          properties: { agencyId: { type: 'string', description: 'The unique identifier (UUID) of the target agency.' } },
          required: ['agencyId'],
        },
        execute: async ({ agencyId }: { agencyId: string }) => {
          const steps = await this.queryStepsByAgencyUseCase.execute(agencyId);
          return steps.map((step) => this.workspaceMappers.mapStepSummary(step));
        },
      },
      {
        name: 'create_step',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Append or insert a new execution step into an agency workflow. ' +
          'Steps are the atomic units of work in Lilka, usually delegating a task to a specialized agent. ' +
          'Key configurations: ' +
          '1. Sequential Order: Determines the execution chain (starts at 0). ' +
          '2. Quality Gates: Advanced review steps. Set isQualityGate=true to allow an agent to approve or reject outputs. ' +
          '   Rejection triggers a loop back to returnToStepId for iteration. ' +
          '3. Parallelism: Use parentId to create concurrent execution branches. ' +
          '4. Composition: Use subAgencyId to nest an entire workflow within a single step.',
        parametersSchema: {
          type: 'object',
          properties: {
            agencyId: { type: 'string', description: 'The unique ID of the agency to modify.' },
            name: { type: 'string', description: 'Action-oriented step label (e.g., "MarketAnalysis", "CodeReview").' },
            order: {
              type: 'number',
              description:
                'Sequential index. 0 is the entry point. Omit to append to the end of the current sequence.',
            },
            agentId: {
              type: 'string',
              description: 'The worker agent ID. Required for standard and quality gate steps.',
            },
            subAgencyId: {
              type: 'string',
              description: 'The ID of another agency to run as a nested sub-process.',
            },
            parentId: {
              type: 'string',
              description: 'The ID of a step to execute this one in parallel with. Enables branching workflows.',
            },
            numberOfReexecutions: {
              type: 'number',
              description:
                'Number of times to repeat this step before moving to the next one (useful for generating variations).',
            },
            isQualityGate: {
              type: 'boolean',
              description: 'Enable iteration logic. Requires a reviewer agent and a return target.',
            },
            returnToStepId: {
              type: 'string',
              description:
                'The ID of an earlier step to restart from if this quality gate fails validation.',
            },
            maxRetries: {
              type: 'number',
              description: 'Maximum allowed iterations through the quality gate loop (1-10).',
            },
            description: {
              type: 'string',
              description: 'Technical summary of the steps input/output expectations.',
            },
          },
          required: ['agencyId', 'name'],
        },
        execute: async ({
          agencyId,
          name,
          order,
          agentId,
          subAgencyId,
          parentId,
          numberOfReexecutions,
          isQualityGate,
          returnToStepId,
          maxRetries,
          description,
        }: {
          agencyId: string;
          name: string;
          order?: number;
          agentId?: string;
          subAgencyId?: string;
          parentId?: string;
          numberOfReexecutions?: number;
          isQualityGate?: boolean;
          returnToStepId?: string;
          maxRetries?: number;
          description?: string;
        }) => {
          const step = await this.createStepUseCase.execute({
            agencyId,
            name,
            order,
            agentId,
            subAgencyId,
            parentId,
            numberOfReexecutions,
            isQualityGate,
            returnToStepId,
            maxRetries,
            description,
          });
          return WorkspaceToolResultHelper.build('step', 'created', {
            id: step.id,
            name: step.name,
            navigateTo: { panel: 'AGENCY_DETAIL', agencyId },
          });
        },
      },
      {
        name: 'add_parallel_step',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a concurrent branch in the workflow. ' +
          'Parallel steps are children of a parent step and execute simultaneously when the parent is reached. ' +
          'Ideal for independent sub-tasks like "FrontEndImplementation" and "BackEndImplementation" that don\'t depend on each other.',
        parametersSchema: {
          type: 'object',
          properties: {
            agencyId: { type: 'string', description: 'The unique ID of the agency.' },
            parentStepId: { type: 'string', description: 'The ID of the step to branch from.' },
            name: { type: 'string', description: 'Label for the new parallel branch.' },
          },
          required: ['agencyId', 'parentStepId', 'name'],
        },
        execute: async ({ agencyId, parentStepId, name }: { agencyId: string; parentStepId: string; name: string }) => {
          const step = await this.createStepUseCase.execute({ agencyId, name, parentId: parentStepId });
          return WorkspaceToolResultHelper.build('step', 'created', {
            id: step.id,
            name: step.name,
            navigateTo: { panel: 'AGENCY_DETAIL', agencyId },
          });
        },
      },
      {
        name: 'set_step_sub_agency',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Encapsulate an existing agency as a sub-process within a specific step. ' +
          'This allows for modularity and the reuse of entire workflows as individual stages of a larger pipeline.',
        parametersSchema: {
          type: 'object',
          properties: {
            stepId: { type: 'string', description: 'The ID of the step to be converted/updated.' },
            subAgencyId: { type: 'string', description: 'The ID of the agency to be embedded.' },
          },
          required: ['stepId', 'subAgencyId'],
        },
        execute: async ({ stepId, subAgencyId }: { stepId: string; subAgencyId: string }) => {
          const step = await this.updateStepUseCase.execute({ id: stepId, subAgencyId });
          return WorkspaceToolResultHelper.build('step', 'updated', { id: step?.id, name: step?.name });
        },
      },
      {
        name: 'update_step',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Modify the configuration of an existing workflow step. ' +
          'Use this to re-order steps, swap agents, adjust quality gate parameters, or convert a standard step into a sub-agency call.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the step to update.' },
            name: { type: 'string', description: 'Updated step label.' },
            description: { type: 'string', description: 'Updated technical summary.' },
            order: { type: 'number', description: 'New sequence index. Note: Re-ordering may affect quality gate validity.' },
            agentId: { type: 'string', description: 'ID of the new agent to assign.' },
            subAgencyId: { type: 'string', description: 'ID of the sub-agency to attach (pass null to revert to agent step).' },
            parentId: { type: 'string', description: 'New parent for parallel branching (pass null to make it a root step).' },
            numberOfReexecutions: {
              type: 'number',
              description: 'Number of repeated executions.',
            },
            isQualityGate: {
              type: 'boolean',
              description: 'Toggle quality gate iteration logic.',
            },
            returnToStepId: {
              type: 'string',
              description: 'New loop-back target for quality gate iterations.',
            },
            maxRetries: {
              type: 'number',
              description: 'Updated maximum iteration count.',
            },
          },
          required: ['id'],
        },
        execute: async ({
          id,
          name,
          description,
          order,
          agentId,
          subAgencyId,
          parentId,
          numberOfReexecutions,
          isQualityGate,
          returnToStepId,
          maxRetries,
        }: {
          id: string;
          name?: string;
          description?: string;
          order?: number;
          agentId?: string;
          subAgencyId?: string | null;
          parentId?: string | null;
          numberOfReexecutions?: number;
          isQualityGate?: boolean;
          returnToStepId?: string | null;
          maxRetries?: number;
        }) => {
          const step = await this.updateStepUseCase.execute({
            id,
            name,
            description,
            order,
            agentId,
            subAgencyId,
            parentId,
            numberOfReexecutions,
            isQualityGate,
            returnToStepId,
            maxRetries,
          });
          return WorkspaceToolResultHelper.build('step', 'updated', { id: step?.id, name: step?.name });
        },
      },
      {
        name: 'delete_step',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Permanently remove a step from an agency sequence. Note: This may break sequential order or parallel branches.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'The unique identifier of the step to delete.' } },
          required: ['id'],
        },
        execute: async ({ id }: { id: string }) => {
          const step = await this.queryStepByIdUseCase.execute(id);
          await this.deleteStepUseCase.execute(id);
          return WorkspaceToolResultHelper.build('step', 'deleted', { id, name: step?.name });
        },
      },
    ]);
  }
}
