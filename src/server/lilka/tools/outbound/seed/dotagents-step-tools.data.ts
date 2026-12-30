import { z } from 'zod';
import { StationHarnessSchema } from '@/server/shared/schemas/station-config.schema';

export type StepToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
};

const { $schema: _schema, ...harnessSchema } = z.toJSONSchema(StationHarnessSchema, { target: 'draft-7', io: 'input' });
export const STATION_HARNESS_SCHEMA = {
  ...harnessSchema,
  description:
    'Station-only limits on existing access. Omit to inherit; [] disables a resource list, false disables a context source. Names never grant permissions.',
};

export const STATION_CONFIG_SCHEMA = {
  type: ['object', 'null'],
  additionalProperties: false,
  description:
    'Station configuration including harness limits, retry policy and deterministic preCheck ({ mode?: "auto", command?, toolName? }). On update this replaces the configuration; null clears it.',
  properties: {
    harness: STATION_HARNESS_SCHEMA,
    onMaxRetriesExceeded: {
      type: 'string',
      enum: ['fail', 'bypass'],
      description: 'Policy when a quality_gate exhausts retries: "fail" (default) or "bypass" (opt-in advisory gate).',
    },
    preCheck: {
      type: 'object',
      additionalProperties: false,
      description: 'Deterministic check run before the station model, injected in <station_precheck_evidence>.',
      properties: {
        mode: {
          type: 'string',
          enum: ['auto'],
          description: 'Automatically detect and run project typecheck/test commands from workspace markers.',
        },
        command: { type: 'string', description: 'Shell command executed in the task workspace before the station runs.' },
        toolName: { type: 'string', description: 'Authorized tool name executed before the station runs.' },
        args: { type: 'object', description: 'Optional arguments for preCheck.toolName.' },
        timeoutMs: { type: 'integer', minimum: 1000, maximum: 1800000, description: 'Timeout in milliseconds (default 60000, or 90000 in auto mode).' },
      },
    },
  },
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
      stationConfig: STATION_CONFIG_SCHEMA,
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
          enum: ['normal', 'quality_gate', 'human_gate'],
          description:
            'Station kind: "normal" for agent work stations, "quality_gate" for automated JSON review gates, or "human_gate" to pause the Line for a human reviewer who routes via send_task.',
        },
        agentId: { type: 'string', description: 'The worker agent ID. Required for standard agent stations; omit for human_gate stations.' },
        subLineId: { type: 'string', description: 'The ID of another line to run as a nested sub-process.' },
        parentId: { type: 'string', description: 'The ID of a station to execute this one in parallel with.' },
        numberOfReexecutions: { type: 'number', description: 'Number of times to repeat this station before moving on.' },
        allowedNextStationIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Station IDs this agent may route to. Empty means sequential flow.',
        },
        returnStationId: {
          type: 'string',
          description: 'For quality_gate stations: station ID to route back to on rework/changes_required.',
        },
        maxRetries: { type: 'integer', minimum: 1, maximum: 10, description: 'Maximum allowed iterations through loop (1-10).' },
        stationConfig: STATION_CONFIG_SCHEMA,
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
        stationConfig: STATION_CONFIG_SCHEMA,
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
        stationConfig: STATION_CONFIG_SCHEMA,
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
        stationKind: {
          type: 'string',
          enum: ['normal', 'quality_gate', 'human_gate'],
          description: 'Updated station kind: "normal", "quality_gate", or "human_gate".',
        },
        description: { type: 'string', description: 'Updated technical summary.' },
        agentId: { type: ['string', 'null'], description: 'ID of the new agent to assign.' },
        subLineId: { type: ['string', 'null'], description: 'ID of the sub-line to attach (null reverts to agent station).' },
        parentId: { type: ['string', 'null'], description: 'New parent for parallel branching (null makes it a root station).' },
        numberOfReexecutions: { type: 'number', description: 'Number of repeated executions.' },
        allowedNextStationIds: { type: 'array', items: { type: 'string' }, description: 'Allowed target station IDs this agent can route to.' },
        returnStationId: {
          type: ['string', 'null'],
          description: 'For quality_gate stations: station ID to route back to on rework/changes_required (null clears it).',
        },
        maxRetries: { type: 'integer', minimum: 1, maximum: 10, description: 'Updated maximum iteration count.' },
        stationConfig: STATION_CONFIG_SCHEMA,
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
