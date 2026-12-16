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
      id: { type: 'string', description: 'Existing branch station ID when updating a parallel group in place.' },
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
    slug: 'list_stations',
    description:
      'List all discrete stations configured within a specific line. Returns the graph routes, assigned agent, re-execution logic and quality gate configurations. Use this to map a workflow before surgical modifications.',
    parameters: {
      type: 'object',
      properties: { lineId: { type: 'string', description: 'The unique identifier (UUID) of the target line.' } },
      required: ['lineId'],
    },
  },
  {
    slug: 'create_station',
    description:
      'Append or insert a new execution station into a line workflow. Stations are the atomic units of work, usually delegating to a specialized agent. Use allowedNextStationIds for routing, create_parallel_station/add_parallel_station for parallelism and subLineId to nest a sub-line.',
    parameters: {
      type: 'object',
      properties: {
        lineId: { type: 'string', description: 'The unique ID of the line to modify.' },
        name: { type: 'string', description: 'Action-oriented station label (e.g., "MarketAnalysis", "CodeReview").' },
        stationKind: {
          type: 'string',
          enum: ['normal', 'quality_gate'],
          description: 'Station kind: "normal" for work stations or "quality_gate" for review/approval gates.',
        },
        agentId: { type: 'string', description: 'The worker agent ID. Required for standard stations.' },
        subLineId: { type: 'string', description: 'The ID of another line to run as a nested sub-process.' },
        parentId: { type: 'string', description: 'The ID of a station to execute this one in parallel with.' },
        numberOfReexecutions: { type: 'number', description: 'Number of times to repeat this station before moving on.' },
        allowedNextStationIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Station IDs this agent may route to. Empty means sequential flow.',
        },
        maxRetries: { type: 'integer', minimum: 1, maximum: 10, description: 'Maximum allowed iterations through loop (1-10).' },
        description: { type: 'string', description: 'Technical summary of the station input/output expectations.' },
      },
      required: ['lineId', 'name'],
    },
  },
  {
    slug: 'create_parallel_station',
    description:
      'Create a parallel execution group with at least two concurrent branches. Creates the parent container and its child branches in one operation. All branches receive the same input and must complete before the workflow continues through the parent.',
    parameters: {
      type: 'object',
      properties: {
        lineId: { type: 'string', description: 'The unique ID of the line to modify.' },
        name: { type: 'string', description: 'Label for the parallel group container. Defaults to "Paralelo".' },
        allowedNextStationIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional single continuation station after the group finishes.',
        },
        parallelTasks: { ...PARALLEL_TASKS, description: 'At least two concurrent branches. Each branch runs one agent.' },
      },
      required: ['lineId', 'parallelTasks'],
    },
  },
  {
    slug: 'add_parallel_station',
    description:
      'Add one concurrent branch to an existing parallel parent station. Use create_parallel_station when bootstrapping a new group. Each branch must be assigned either an agent or a sub-line.',
    parameters: {
      type: 'object',
      properties: {
        lineId: { type: 'string', description: 'The unique ID of the line.' },
        parentStationId: { type: 'string', description: 'The ID of the parallel parent station.' },
        name: { type: 'string', description: 'Label for the new parallel branch.' },
        agentId: { type: 'string', description: 'Agent that executes this branch.' },
        subLineId: { type: 'string', description: 'Sub-line that executes this branch instead of a single agent.' },
        description: { type: 'string', description: 'What this branch should accomplish.' },
      },
      required: ['lineId', 'parentStationId', 'name'],
    },
  },
  {
    slug: 'set_station_sub_line',
    description:
      'Encapsulate an existing line as a sub-process within a specific station. Allows modularity and reuse of entire workflows as stages of a larger pipeline.',
    parameters: {
      type: 'object',
      properties: {
        stationId: { type: 'string', description: 'The ID of the station to be converted/updated.' },
        subLineId: { type: 'string', description: 'The ID of the line to be embedded.' },
      },
      required: ['stationId', 'subLineId'],
    },
  },
  {
    slug: 'update_station',
    description: 'Modify the configuration of an existing workflow station: routes, agents, quality gates or convert a standard station into a sub-line call.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The unique identifier (UUID) of the station to update.' },
        name: { type: 'string', description: 'Updated station label.' },
        stationKind: { type: 'string', enum: ['normal', 'quality_gate'], description: 'Updated station kind: "normal" or "quality_gate".' },
        description: { type: 'string', description: 'Updated technical summary.' },
        agentId: { type: ['string', 'null'], description: 'ID of the new agent to assign.' },
        subLineId: { type: ['string', 'null'], description: 'ID of the sub-line to attach (null reverts to agent station).' },
        parentId: { type: ['string', 'null'], description: 'New parent for parallel branching (null makes it a root station).' },
        numberOfReexecutions: { type: 'number', description: 'Number of repeated executions.' },
        allowedNextStationIds: { type: 'array', items: { type: 'string' }, description: 'Allowed target station IDs this agent can route to.' },
        maxRetries: { type: 'integer', minimum: 1, maximum: 10, description: 'Updated maximum iteration count.' },
        parallelTasks: { ...PARALLEL_TASKS, description: 'Replace all branches of a parallel parent station. Requires at least two tasks.' },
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
    slug: 'delete_station',
    description: 'Permanently remove a station from a line graph. This may disconnect routes or parallel branches.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The unique identifier of the station to delete.' } },
      required: ['id'],
    },
  },
];
