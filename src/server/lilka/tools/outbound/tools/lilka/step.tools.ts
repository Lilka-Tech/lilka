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
          'List all steps of a specific agency. Returns id, name, description, order (position in sequence), ' +
          'agentId (assigned agent), parentId (if it is a parallel step), subAgencyId (attached sub-agency), ' +
          'numberOfReexecutions, isQualityGate, returnToStepId and maxRetries. ' +
          'Use this to inspect an agency structure before modifying it.',
        parametersSchema: {
          type: 'object',
          properties: { agencyId: { type: 'string', description: 'ID of the agency whose steps will be listed' } },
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
          'Create a new step inside an agency. Steps are executed sequentially by their order. ' +
          'Each step receives the output of the previous step as input and must have an assigned agent (agentId). ' +
          'A step can also be a quality gate: set isQualityGate=true, provide an agentId for the reviewer, ' +
          'set returnToStepId to an earlier root step, and set maxRetries if needed. When the quality gate output is not approved, ' +
          'the task loops back to returnToStepId with the gate feedback until it passes or maxRetries is reached. ' +
          'For non-gate steps, numberOfReexecutions controls repeated execution of the same step before moving forward. ' +
          'Use subAgencyId when this step should run another agency, or parentId when creating a parallel child manually. ' +
          'CORRECT FLOW: 1) create agents with create_agent, 2) create the agency with create_agency, 3) create steps with create_step using the agent and agency IDs. ' +
          'The step with order=0 is the first to execute (receives the initial user input).',
        parametersSchema: {
          type: 'object',
          properties: {
            agencyId: { type: 'string', description: 'ID of the agency where the step will be added' },
            name: { type: 'string', description: 'Descriptive step name (e.g. "Market Research", "Script Writing")' },
            order: {
              type: 'number',
              description:
                'Position of the step in the execution sequence (starts at 0). Order 0 = first step, 1 = second, etc. Steps without order are appended at the end.',
            },
            agentId: {
              type: 'string',
              description: 'ID of the agent that will execute this step. Get it from create_agent or list_agents. Without an agent, the step cannot execute.',
            },
            subAgencyId: {
              type: 'string',
              description: 'Optional ID of an agency to execute as a nested sub-agency for this step instead of a direct agent step.',
            },
            parentId: {
              type: 'string',
              description: 'Optional parent step ID when creating a parallel child. Prefer add_parallel_step for ordinary parallel branches.',
            },
            numberOfReexecutions: {
              type: 'number',
              description:
                'For normal non-quality-gate steps, how many times to execute this step before continuing. Quality gates ignore this and execute once per attempt.',
            },
            isQualityGate: {
              type: 'boolean',
              description: 'Set true for a review/validation step that can approve the current output or request changes. Requires agentId and returnToStepId.',
            },
            returnToStepId: {
              type: 'string',
              description:
                'For quality gates, ID of an earlier root step to loop back to when the gate requests changes. Must point to a lower-order non-parallel step.',
            },
            maxRetries: {
              type: 'number',
              description: 'For quality gates, maximum number of failed gate attempts before bypassing and continuing. Valid range is 1-10.',
            },
            description: {
              type: 'string',
              description: 'Description of what this step does and which output it produces for the next step',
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
          'Add a parallel step as a child of an existing step. Parallel steps execute simultaneously at the same point in the workflow. ' +
          'Useful when multiple independent tasks need to run at the same time (e.g. web research + trend analysis in parallel).',
        parametersSchema: {
          type: 'object',
          properties: {
            agencyId: { type: 'string', description: 'ID of the agency' },
            parentStepId: { type: 'string', description: 'ID of the parent step to which this parallel step will be attached' },
            name: { type: 'string', description: 'Parallel step name' },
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
          'Attach a sub-agency to a step. The sub-agency is a complete workflow that will run as part of the step. ' +
          'Useful for composing complex workflows where a step needs to execute an entire pipeline.',
        parametersSchema: {
          type: 'object',
          properties: {
            stepId: { type: 'string', description: 'ID of the step that will receive the sub-agency' },
            subAgencyId: { type: 'string', description: 'ID of the agency to be used as sub-agency' },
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
          'Update an existing step. Lets you change name, description, order, assigned agent, parent/parallel placement, sub-agency, number of re-executions, ' +
          'and quality-gate loop settings. Use list_steps to find IDs. To add a feedback loop, update the reviewer step with isQualityGate=true, ' +
          'agentId set to a review agent, returnToStepId set to an earlier root step, and maxRetries set to the allowed retry count.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID of the step to update' },
            name: { type: 'string', description: 'New name' },
            description: { type: 'string', description: 'New description' },
            order: { type: 'number', description: 'New sequential order. Quality gates must remain after their returnToStepId target.' },
            agentId: { type: 'string', description: 'ID of the new agent to assign' },
            subAgencyId: { type: 'string', description: 'ID of the sub-agency to attach' },
            parentId: { type: 'string', description: 'Parent step ID for a parallel child, or null through the API to make it a root step.' },
            numberOfReexecutions: {
              type: 'number',
              description: 'For normal non-quality-gate steps, number of times the step should be re-executed before continuing.',
            },
            isQualityGate: {
              type: 'boolean',
              description: 'Set true to make this a quality gate/review step. On rejection, execution loops back to returnToStepId with feedback.',
            },
            returnToStepId: {
              type: 'string',
              description: 'Earlier root step ID to return to when this quality gate fails. Required when isQualityGate is true.',
            },
            maxRetries: {
              type: 'number',
              description: 'Maximum failed quality-gate attempts before bypassing and continuing. Valid range is 1-10.',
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
        description: 'Delete a step from an agency.',
        parametersSchema: {
          type: 'object',
          properties: { id: { type: 'string', description: 'ID of the step to delete' } },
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
