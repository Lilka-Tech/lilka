import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '@/server/lilka/steps/domain/use-cases/delete-step.use-case';
import { QueryStepByIdUseCase } from '@/server/lilka/steps/domain/use-cases/query-step-by-id.use-case';
import { QueryStepsByAgencyUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { CreateStepSchema, UpdateStepSchema } from '@/server/lilka/steps/inbound/dtos/steps.dto';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';
import { WorkspaceToolsMappers } from '../workspace-mappers';

const PARALLEL_TASK_SCHEMA = {
  type: 'array',
  minItems: 2,
  items: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Existing branch step ID when updating a parallel group in place.' },
      name: { type: 'string', description: 'Branch label shown in the workflow graph.' },
      description: { type: 'string', description: 'What this branch should accomplish.' },
      agentId: { type: 'string', description: 'Agent that executes this branch.' },
      maxRetries: { type: 'integer', minimum: 1, maximum: 10, description: 'Maximum retries for this branch (1-10).' },
    },
    required: ['name', 'description', 'agentId'],
  },
} as const;

export const STEP_WORKSPACE_TOOL_NAMES = [
  'list_steps',
  'create_step',
  'create_parallel_step',
  'add_parallel_step',
  'set_step_sub_agency',
  'update_step',
  'delete_step',
] as const;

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
    @Optional() private readonly queryAgencyByIdUseCase?: QueryAgencyByIdUseCase,
  ) {}

  registerAll(): void {
    const definitions: ToolDefinition[] = [
      {
        name: 'list_steps',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List all discrete steps configured within a specific agency. ' +
          'Returns the graph routes, assigned agent, re-execution logic, and quality gate configurations. ' +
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
          '1. Routing: allowedNextStepIds define the next workflow step. ' +
          '2. Parallelism: use create_parallel_step for a new parallel group, or add_parallel_step to add a branch to an existing parent. ' +
          '3. Composition: Use subAgencyId to nest an entire workflow within a single step.',
        parametersSchema: {
          type: 'object',
          properties: {
            agencyId: { type: 'string', description: 'The unique ID of the agency to modify.' },
            name: { type: 'string', description: 'Action-oriented step label (e.g., "MarketAnalysis", "CodeReview").' },
            agentId: {
              type: 'string',
              description: 'The worker agent ID. Required for standard steps.',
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
              description: 'Number of times to repeat this step before moving to the next one (useful for generating variations).',
            },
            allowedNextStepIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'List of step IDs this agent is allowed to route tasks to. Empty array means sequential flow.',
            },
            maxRetries: {
              type: 'integer',
              minimum: 1,
              maximum: 10,
              description: 'Maximum allowed iterations through loop (1-10).',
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
          agentId,
          subAgencyId,
          parentId,
          numberOfReexecutions,
          allowedNextStepIds,
          maxRetries,
          description,
        }: {
          agencyId: string;
          name: string;
          agentId?: string;
          subAgencyId?: string;
          parentId?: string;
          numberOfReexecutions?: number;
          allowedNextStepIds?: string[];
          maxRetries?: number;
          description?: string;
        }) => {
          const step = await this.createStepUseCase.execute({
            agencyId,
            name,
            agentId,
            subAgencyId,
            parentId,
            numberOfReexecutions,
            allowedNextStepIds,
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
        name: 'create_parallel_step',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Create a parallel execution group with at least two concurrent branches. ' +
          'This creates the parent container and its child branches in one operation. ' +
          'All branches receive the same input and must complete before the workflow continues through the parent step.',
        parametersSchema: {
          type: 'object',
          properties: {
            agencyId: { type: 'string', description: 'The unique ID of the agency to modify.' },
            name: { type: 'string', description: 'Label for the parallel group container. Defaults to "Paralelo".' },
            allowedNextStepIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Optional single continuation step after the parallel group finishes.',
            },
            parallelTasks: {
              ...PARALLEL_TASK_SCHEMA,
              description: 'At least two concurrent branches. Each branch runs one agent.',
            },
          },
          required: ['agencyId', 'parallelTasks'],
        },
        execute: async ({
          agencyId,
          name,
          allowedNextStepIds,
          parallelTasks,
        }: {
          agencyId: string;
          name?: string;
          allowedNextStepIds?: string[];
          parallelTasks: Array<{ id?: string; name: string; description: string; agentId: string; maxRetries?: number }>;
        }) => {
          if (parallelTasks.length < 2) {
            throw new BadRequestException('A parallel step needs at least two branches.');
          }
          const parent = await this.createStepUseCase.execute({
            agencyId,
            name: name?.trim() || 'Paralelo',
            allowedNextStepIds,
          });
          await this.updateStepUseCase.execute({
            id: parent.id,
            parallelTasks,
          });
          return WorkspaceToolResultHelper.build('step', 'created', {
            id: parent.id,
            name: parent.name,
            navigateTo: { panel: 'AGENCY_DETAIL', agencyId },
          });
        },
      },
      {
        name: 'add_parallel_step',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Add one concurrent branch to an existing parallel parent step. ' +
          'Use create_parallel_step when bootstrapping a new group with two or more branches. ' +
          'Each branch must be assigned either an agent or a sub-agency.',
        parametersSchema: {
          type: 'object',
          properties: {
            agencyId: { type: 'string', description: 'The unique ID of the agency.' },
            parentStepId: { type: 'string', description: 'The ID of the parallel parent step.' },
            name: { type: 'string', description: 'Label for the new parallel branch.' },
            agentId: { type: 'string', description: 'Agent that executes this branch.' },
            subAgencyId: { type: 'string', description: 'Sub-agency that executes this branch instead of a single agent.' },
            description: { type: 'string', description: 'What this branch should accomplish.' },
          },
          required: ['agencyId', 'parentStepId', 'name'],
        },
        execute: async ({
          agencyId,
          parentStepId,
          name,
          agentId,
          subAgencyId,
          description,
        }: {
          agencyId: string;
          parentStepId: string;
          name: string;
          agentId?: string;
          subAgencyId?: string;
          description?: string;
        }) => {
          if (!agentId && !subAgencyId) {
            throw new BadRequestException('Provide agentId or subAgencyId for the parallel branch.');
          }
          if (agentId && subAgencyId) {
            throw new BadRequestException('A parallel branch can use either agentId or subAgencyId, not both.');
          }
          const step = await this.createStepUseCase.execute({
            agencyId,
            name,
            parentId: parentStepId,
            agentId,
            subAgencyId,
            description,
          });
          return WorkspaceToolResultHelper.build('step', 'created', {
            id: step.id,
            name: step.name,
            extra: { parentId: parentStepId },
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
          'Use this to change routes, swap agents, adjust quality gate parameters, or convert a standard step into a sub-agency call.',
        parametersSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'The unique identifier (UUID) of the step to update.' },
            name: { type: 'string', description: 'Updated step label.' },
            description: { type: 'string', description: 'Updated technical summary.' },
            agentId: { type: ['string', 'null'], description: 'ID of the new agent to assign.' },
            subAgencyId: { type: ['string', 'null'], description: 'ID of the sub-agency to attach (pass null to revert to agent step).' },
            parentId: { type: ['string', 'null'], description: 'New parent for parallel branching (pass null to make it a root step).' },
            numberOfReexecutions: {
              type: 'number',
              description: 'Number of repeated executions.',
            },
            allowedNextStepIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'List of allowed target step IDs this agent can route to.',
            },
            maxRetries: {
              type: 'integer',
              minimum: 1,
              maximum: 10,
              description: 'Updated maximum iteration count.',
            },
            parallelTasks: {
              ...PARALLEL_TASK_SCHEMA,
              description: 'Replace all branches of a parallel parent step. Requires at least two tasks.',
            },
            parallelAgentIds: {
              type: 'array',
              minItems: 2,
              items: { type: 'string' },
              description: 'Replace parallel branches using only agent IDs. Requires at least two agents.',
            },
          },
          required: ['id'],
        },
        execute: async ({
          id,
          name,
          description,
          agentId,
          subAgencyId,
          parentId,
          numberOfReexecutions,
          allowedNextStepIds,
          maxRetries,
          parallelTasks,
          parallelAgentIds,
        }: {
          id: string;
          name?: string;
          description?: string;
          agentId?: string | null;
          subAgencyId?: string | null;
          parentId?: string | null;
          numberOfReexecutions?: number;
          allowedNextStepIds?: string[];
          maxRetries?: number;
          parallelTasks?: Array<{ id?: string; name: string; description: string; agentId: string; maxRetries?: number }>;
          parallelAgentIds?: string[];
        }) => {
          if (parallelTasks && parallelAgentIds) {
            throw new BadRequestException('Use either parallelTasks or parallelAgentIds, not both.');
          }
          const step = await this.updateStepUseCase.execute({
            id,
            name,
            description,
            agentId,
            subAgencyId,
            parentId,
            numberOfReexecutions,
            allowedNextStepIds,
            maxRetries,
            parallelTasks,
            parallelAgentIds,
          });
          return WorkspaceToolResultHelper.build('step', 'updated', { id: step?.id, name: step?.name });
        },
      },
      {
        name: 'delete_step',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Permanently remove a step from an agency graph. Note: This may disconnect routes or parallel branches.',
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
    ];
    registerTools(
      this.toolRegistry,
      definitions.map((definition) => ({
        ...definition,
        execute: async (input, abortSignal, scope) => {
          const projectId = scope?.projectId ?? input.__activeProjectId;
          if (projectId) {
            const ownerStep = input.id || input.stepId ? await this.queryStepByIdUseCase.execute(input.id ?? input.stepId) : null;
            if ((input.id || input.stepId) && !ownerStep) throw new Error('Step not found');
            const agencyId = ownerStep?.agencyId ?? input.agencyId;
            const agency = ownerStep?.agency ?? (await this.queryAgencyByIdUseCase?.execute(agencyId as UUID));
            if (!agency || agency.projectId !== projectId) throw new Error('Step operation denied: agency does not belong to the active project');
            // Parent/reference validation in the native use case handles graph membership.
          }
          if (definition.name === 'update_step') {
            const { __activeProjectId, __activeAgentId, __activeConversationId, __activeTaskId, __activeMemoryPrincipal, ...publicInput } = input;
            UpdateStepSchema.parse(publicInput);
          }
          if (definition.name === 'create_step') {
            const { __activeProjectId, __activeAgentId, __activeConversationId, __activeTaskId, __activeMemoryPrincipal, ...publicInput } = input;
            CreateStepSchema.parse(publicInput);
          }
          return definition.execute?.(input, abortSignal, scope);
        },
      })),
    );
  }
}
