export type StepToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
};

const PARALLEL_TASKS = {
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
};

export const STEP_TOOL_SPECS: readonly StepToolSpec[] = [
  {
    slug: 'list_steps',
    description:
      'List all discrete steps configured within a specific agency. Returns the graph routes, assigned agent, re-execution logic and quality gate configurations. Use this to map a workflow before surgical modifications.',
    parameters: {
      type: 'object',
      properties: { agencyId: { type: 'string', description: 'The unique identifier (UUID) of the target agency.' } },
      required: ['agencyId'],
    },
  },
  {
    slug: 'create_step',
    description:
      'Append or insert a new execution step into an agency workflow. Steps are the atomic units of work, usually delegating to a specialized agent. Use allowedNextStepIds for routing, create_parallel_step/add_parallel_step for parallelism and subAgencyId to nest a workflow.',
    parameters: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'The unique ID of the agency to modify.' },
        name: { type: 'string', description: 'Action-oriented step label (e.g., "MarketAnalysis", "CodeReview").' },
        agentId: { type: 'string', description: 'The worker agent ID. Required for standard steps.' },
        subAgencyId: { type: 'string', description: 'The ID of another agency to run as a nested sub-process.' },
        parentId: { type: 'string', description: 'The ID of a step to execute this one in parallel with.' },
        numberOfReexecutions: { type: 'number', description: 'Number of times to repeat this step before moving on.' },
        allowedNextStepIds: { type: 'array', items: { type: 'string' }, description: 'Step IDs this agent may route to. Empty means sequential flow.' },
        maxRetries: { type: 'integer', minimum: 1, maximum: 10, description: 'Maximum allowed iterations through loop (1-10).' },
        description: { type: 'string', description: 'Technical summary of the step input/output expectations.' },
      },
      required: ['agencyId', 'name'],
    },
  },
  {
    slug: 'create_parallel_step',
    description:
      'Create a parallel execution group with at least two concurrent branches. Creates the parent container and its child branches in one operation. All branches receive the same input and must complete before the workflow continues through the parent.',
    parameters: {
      type: 'object',
      properties: {
        agencyId: { type: 'string', description: 'The unique ID of the agency to modify.' },
        name: { type: 'string', description: 'Label for the parallel group container. Defaults to "Paralelo".' },
        allowedNextStepIds: { type: 'array', items: { type: 'string' }, description: 'Optional single continuation step after the group finishes.' },
        parallelTasks: { ...PARALLEL_TASKS, description: 'At least two concurrent branches. Each branch runs one agent.' },
      },
      required: ['agencyId', 'parallelTasks'],
    },
  },
  {
    slug: 'add_parallel_step',
    description:
      'Add one concurrent branch to an existing parallel parent step. Use create_parallel_step when bootstrapping a new group. Each branch must be assigned either an agent or a sub-agency.',
    parameters: {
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
  },
  {
    slug: 'set_step_sub_agency',
    description:
      'Encapsulate an existing agency as a sub-process within a specific step. Allows modularity and reuse of entire workflows as stages of a larger pipeline.',
    parameters: {
      type: 'object',
      properties: {
        stepId: { type: 'string', description: 'The ID of the step to be converted/updated.' },
        subAgencyId: { type: 'string', description: 'The ID of the agency to be embedded.' },
      },
      required: ['stepId', 'subAgencyId'],
    },
  },
  {
    slug: 'update_step',
    description:
      'Modify the configuration of an existing workflow step: routes, agents, quality gates or convert a standard step into a sub-agency call.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The unique identifier (UUID) of the step to update.' },
        name: { type: 'string', description: 'Updated step label.' },
        description: { type: 'string', description: 'Updated technical summary.' },
        agentId: { type: ['string', 'null'], description: 'ID of the new agent to assign.' },
        subAgencyId: { type: ['string', 'null'], description: 'ID of the sub-agency to attach (null reverts to agent step).' },
        parentId: { type: ['string', 'null'], description: 'New parent for parallel branching (null makes it a root step).' },
        numberOfReexecutions: { type: 'number', description: 'Number of repeated executions.' },
        allowedNextStepIds: { type: 'array', items: { type: 'string' }, description: 'Allowed target step IDs this agent can route to.' },
        maxRetries: { type: 'integer', minimum: 1, maximum: 10, description: 'Updated maximum iteration count.' },
        parallelTasks: { ...PARALLEL_TASKS, description: 'Replace all branches of a parallel parent step. Requires at least two tasks.' },
        parallelAgentIds: {
          type: 'array',
          minItems: 2,
          items: { type: 'string' },
          description: 'Replace parallel branches using only agent IDs. Requires at least two agents.',
        },
      },
      required: ['id'],
    },
  },
  {
    slug: 'delete_step',
    description: 'Permanently remove a step from an agency graph. This may disconnect routes or parallel branches.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The unique identifier of the step to delete.' } },
      required: ['id'],
    },
  },
];
