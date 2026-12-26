export type AgencyToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Expression executed as `context.lilka.agencies.<call>`, with `id` bound to the active project (or `null` for global `~/.agents/lines/`). */
  call: string;
};

export const AGENCY_TOOL_SPECS: readonly AgencyToolSpec[] = [
  {
    slug: 'list_lines',
    description:
      'Retrieve lines in the active project (./.agents/lines/) and/or global profile (~/.agents/lines/). Works both inside an active project (defaults to scope="all" showing project and global lines) and outside a project at ~/ (defaults to scope="global"). Returns the unique ID, name, description, scope ("project" | "global"), stepCount, and expectedVersion for each line.',
    parameters: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['all', 'project', 'global'],
          description:
            'Which lines to list: "all" (default in a project: project + global ~/.agents/lines/), "project" (active project only), or "global" (~/.agents/lines/ only; default when no active project).',
        },
      },
    },
    call: 'list(id, typeof input.scope === "string" ? input.scope : undefined)',
  },
  {
    slug: 'get_line',
    description:
      'Read a line configuration, entry station, stations, and workflow relations in either the active project (./.agents/lines/) or the global profile (~/.agents/lines/) before editing or verifying a change. Accepts a line UUID or line name via id or lineId.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Line UUID or line name (resolved in the active project first, then global ~/.agents/lines/). Alias: lineId.' },
        lineId: { type: 'string', description: 'Alias for id (line UUID or line name).' },
      },
    },
    call: 'get(id, (() => { const targetId = String(input.id ?? "").trim() || String(input.lineId ?? "").trim(); if (!targetId) throw new Error("Either id or lineId is required"); return targetId; })())',
  },
  {
    slug: 'create_line',
    description:
      'Initialize a new line (orchestrated workflow) in either the active project (./.agents/lines/, default when inside a project) or the global profile (~/.agents/lines/, default when no active project or with scope="global"). A newly created line is a container only; use create_station to add stations, or prefer create_line_workflow to create the complete Line with agents and wired stations in one atomic call.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Clear and actionable name for the workflow (e.g., "ResearchToScript", "BugTriagePipeline").' },
        description: { type: 'string', description: 'Detailed objective and behavioral specification of the line.' },
        scope: {
          type: 'string',
          enum: ['project', 'global'],
          description:
            'Target scope: "project" (active ./.agents/lines/, default when inside a project) or "global" (reusable ~/.agents/lines/, default when no active project).',
        },
        outputPath: { type: 'string', description: 'Target directory for execution artifacts and final results. Defaults to "./output".' },
      },
      required: ['name', 'description'],
    },
    call: 'create(id, { name: String(input.name ?? ""), description: String(input.description ?? ""), ...(typeof input.outputPath === "string" ? { outputPath: input.outputPath } : {}), ...(input.scope === "project" || input.scope === "global" ? { scope: input.scope } : {}) })',
  },
  {
    slug: 'create_line_workflow',
    description:
      'Atomically create (or reuse) a complete Line workflow with its agents, stations, quality gates, rework loops, parallel branches, and entry station in a single call. Works in both the active project (./.agents/lines/, default inside a project) and the global profile (~/.agents/lines/, default when no active project or with scope="global"). Rolls back cleanly if any station fails.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Unique name for the Line workflow (e.g., "FeatureDeliveryLine").' },
        description: { type: 'string', description: 'Objective and behavioral specification of the Line.' },
        scope: {
          type: 'string',
          enum: ['project', 'global'],
          description: 'Target scope: "project" (./.agents/lines/, default inside a project) or "global" (~/.agents/lines/, default when no active project).',
        },
        outputPath: { type: 'string', description: 'Target directory for execution artifacts. Defaults to "./output".' },
        reuseExisting: {
          type: 'boolean',
          description: 'When true (default), returns the existing Line (with stations and agents) if a Line with the same name already exists in scope.',
        },
        template: {
          type: 'string',
          enum: ['plan-execute-validate-review', 'execute-and-review'],
          description:
            'Optional built-in domain-agnostic Line blueprint ("plan-execute-validate-review" for 4-station Planner -> Executor -> Validator -> QualityReviewer, or "execute-and-review" for 2-station Executor -> QualityReviewer). Stations may be omitted when template is set.',
        },
        agents: {
          type: 'array',
          description: 'Optional specialized agents to ensure (reused by name in scope by default, or created inheriting the active caller model).',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Agent display name.' },
              description: { type: 'string', description: 'Functional summary of the agent role.' },
              systemPrompt: { type: 'string', description: 'Core behavioral instructions for the agent.' },
              toolIds: { type: 'array', items: { type: 'string' }, description: 'Tool UUIDs or canonical names (discover via list_assignable_tools).' },
              toolNames: { type: 'array', items: { type: 'string' }, description: 'Alias for toolIds.' },
              tools: { type: 'array', items: { type: 'string' }, description: 'Alias for toolIds.' },
              skillIds: { type: 'array', items: { type: 'string' }, description: 'Skill UUIDs or names to attach.' },
              skills: { type: 'array', items: { type: 'string' }, description: 'Alias for skillIds.' },
              mcpIds: { type: 'array', items: { type: 'string' }, description: 'MCP server UUIDs or names to grant.' },
              temperature: { type: ['number', 'null'], description: 'Optional sampling temperature override (0..2) or null.' },
              topP: { type: ['number', 'null'], description: 'Optional top-p sampling override (0..1) or null (inherits caller when omitted).' },
              reasoningEffort: {
                type: ['number', 'null'],
                description: 'Optional reasoning effort override (0..1) or null (inherits caller when omitted).',
              },
              hookPack: { type: ['string', 'null'], description: 'Optional Hook Pack slug to bind, or null.' },
              injectProjectMemory: { type: 'boolean', description: 'Whether to inject project-scoped memory.' },
              injectUserMemory: { type: 'boolean', description: 'Whether to inject user-scoped memory (defaults to false for line stations).' },
              injectKnowledgeContext: { type: 'boolean', description: 'Whether to inject knowledge lab context.' },
              injectSkillMarkdown: { type: 'boolean', description: 'Whether to inline attached skill SKILL.md markdown.' },
              generativeUiEnabled: { type: 'boolean', description: 'Whether to enable generative UI instructions (defaults to false for line stations).' },
              reuseExisting: { type: 'boolean', description: 'When true (default), reuses an existing agent with the same name in scope.' },
            },
            required: ['name', 'description', 'systemPrompt'],
          },
        },
        stations: {
          type: 'array',
          description: 'Ordered list of workflow stations to create and wire. Required unless template is set.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Unique station name within this Line.' },
              stationKind: {
                type: 'string',
                enum: ['normal', 'quality_gate'],
                description: 'Station kind: "normal" (default) or "quality_gate".',
              },
              description: { type: 'string', description: 'Instructions or objective for this station.' },
              agentName: { type: 'string', description: 'Name of an agent declared in `agents` or an existing agent in scope.' },
              agentId: { type: 'string', description: 'Explicit agent UUID.' },
              subLineId: { type: 'string', description: 'Optional sub-Line UUID or line name executed by this station.' },
              nextStations: {
                type: 'array',
                items: { type: 'string' },
                description:
                  'Forward target station names, "completed", "failed", or UUIDs. When omitted, stations auto-wire to the next station (or "completed" if last). For quality_gate stations, provide exactly one forward target (e.g. ["completed"]); rejection loops use returnStation.',
              },
              returnStation: {
                type: 'string',
                description: 'Rework target station name or UUID for quality_gate stations.',
              },
              maxRetries: {
                type: 'integer',
                description: 'Max retries (1..10). Defaults to 3 for quality_gate stations.',
              },
              onMaxRetriesExceeded: {
                type: 'string',
                enum: ['fail', 'bypass'],
                description: 'Policy when a quality_gate exhausts retries without passing: "fail" (default, fail-closed) or "bypass" (opt-in advisory gate).',
              },
              preCheck: {
                type: 'object',
                description:
                  'Optional deterministic pre-check executed before the station model runs, with compact output injected in <station_precheck_evidence>.',
                properties: {
                  mode: {
                    type: 'string',
                    enum: ['auto'],
                    description: 'Automatically detect and run project typecheck/test commands from workspace markers.',
                  },
                  command: { type: 'string', description: 'Shell command to execute in the task workspace before invoking the station.' },
                  toolName: { type: 'string', description: 'Authorized tool name to execute before invoking the station.' },
                  args: { type: 'object', description: 'Arguments passed to preCheck.toolName.' },
                  timeoutMs: {
                    type: 'integer',
                    minimum: 1000,
                    maximum: 300000,
                    description: 'Execution timeout in milliseconds (1000..300000, defaults to 60000).',
                  },
                },
              },
              stationConfig: {
                type: 'object',
                description: 'Optional station configuration object containing onMaxRetriesExceeded and/or preCheck.',
                properties: {
                  onMaxRetriesExceeded: { type: 'string', enum: ['fail', 'bypass'] },
                  preCheck: {
                    type: 'object',
                    properties: {
                      mode: {
                        type: 'string',
                        enum: ['auto'],
                        description: 'Automatically detect and run project typecheck/test commands from workspace markers.',
                      },
                      command: { type: 'string' },
                      toolName: { type: 'string' },
                      args: { type: 'object' },
                      timeoutMs: { type: 'integer', minimum: 1000, maximum: 300000 },
                    },
                  },
                },
              },
              parallelTasks: {
                type: 'array',
                description: 'At least 2 parallel branch tasks executed concurrently at this station.',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string', description: 'Branch name.' },
                    description: { type: 'string', description: 'Branch instructions.' },
                    agentName: { type: 'string', description: 'Name of the branch agent.' },
                    agentId: { type: 'string', description: 'Explicit UUID of the branch agent.' },
                    maxRetries: { type: 'integer', description: 'Optional branch max retries (1..10).' },
                  },
                  required: ['name', 'description'],
                },
              },
            },
            required: ['name'],
          },
        },
        entryStation: {
          type: 'string',
          description: 'Entry station name or UUID. Defaults to the first station in `stations`.',
        },
      },
      required: ['name', 'description'],
    },
    call: 'createWorkflow(id, input, context.agentId ?? null)',
  },
  {
    slug: 'update_line',
    description:
      'Modify the metadata of an existing line in the active project (./.agents/lines/) or the global profile (~/.agents/lines/ when no active project): name, description, entry station, output path or format, without altering the underlying stations. Accepts a line UUID or line name via id or lineId.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Line UUID or line name of the line to update. Alias: lineId.' },
        lineId: { type: 'string', description: 'Alias for id (line UUID or line name of the line to update).' },
        name: { type: 'string', description: 'The updated display name for the line.' },
        description: { type: 'string', description: 'The updated descriptive summary of the line purpose.' },
        entryStationId: { type: ['string', 'null'], description: 'Existing root station in this line; null clears the entry.' },
        entryStepId: { type: ['string', 'null'], description: 'Alias for entryStationId (existing root station in this line).' },
        outputPath: { type: 'string', description: 'Directory for workflow artifacts.' },
        outputFormat: { type: 'string', description: 'Artifact format (e.g. md, json).' },
      },
    },
    call: 'update(id, { id: (() => { const targetId = String(input.id ?? "").trim() || String(input.lineId ?? "").trim(); if (!targetId) throw new Error("Either id or lineId is required"); return targetId; })(), ...(typeof input.name === "string" ? { name: input.name } : {}), ...(typeof input.description === "string" ? { description: input.description } : {}), ...(input.entryStationId !== undefined ? { entryStepId: input.entryStationId === null ? null : String(input.entryStationId) } : input.entryStepId !== undefined ? { entryStepId: input.entryStepId === null ? null : String(input.entryStepId) } : {}), ...(typeof input.outputPath === "string" ? { outputPath: input.outputPath } : {}), ...(typeof input.outputFormat === "string" ? { outputFormat: input.outputFormat } : {}) })',
  },
  {
    slug: 'delete_line',
    description:
      'Permanently remove a line and its associated station configurations from the active project (./.agents/lines/) or the global profile (~/.agents/lines/ when no active project). This action is destructive and non-reversible. Linked agents are not deleted, but the workflow context is lost. Accepts a line UUID or line name via id or lineId.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Line UUID or line name of the line to be destroyed. Alias: lineId.' },
        lineId: { type: 'string', description: 'Alias for id (line UUID or line name of the line to be destroyed).' },
      },
    },
    call: 'delete(id, (() => { const targetId = String(input.id ?? "").trim() || String(input.lineId ?? "").trim(); if (!targetId) throw new Error("Either id or lineId is required"); return targetId; })())',
  },
];
