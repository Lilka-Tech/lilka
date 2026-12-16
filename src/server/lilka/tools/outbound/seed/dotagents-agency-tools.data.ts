export type AgencyToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Expression executed as `context.lilka.agencies.<call>`, with `id` bound to the active project. */
  call: string;
};

export const AGENCY_TOOL_SPECS: readonly AgencyToolSpec[] = [
  {
    slug: 'list_lines',
    description:
      'Retrieve lines in the active project. Returns the unique ID, name, description, execution group and expected version for each line. Use this to identify existing workflows before creating new ones or modifying current structures.',
    parameters: { type: 'object', properties: {} },
    call: 'list(id)',
  },
  {
    slug: 'get_line',
    description: 'Read a line configuration, entry station and workflow relations before editing or verifying a change.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    call: 'get(id, String(input.id ?? ""))',
  },
  {
    slug: 'create_line',
    description:
      'Initialize a new line (orchestrated workflow). Lines are blueprints for complex tasks linking multiple agents in a directed pipeline. A newly created line is a container only; use create_station to define its operational logic.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Clear and actionable name for the workflow (e.g., "ResearchToScript", "BugTriagePipeline").' },
        description: { type: 'string', description: 'Detailed objective and behavioral specification of the line.' },
        outputPath: { type: 'string', description: 'Target directory for execution artifacts and final results. Defaults to "./output".' },
      },
      required: ['name', 'description'],
    },
    call: 'create(id, { name: String(input.name ?? ""), description: String(input.description ?? ""), ...(typeof input.outputPath === "string" ? { outputPath: input.outputPath } : {}) })',
  },
  {
    slug: 'update_line',
    description:
      'Modify the metadata of an existing line: name, description, entry station, output path or format, without altering the underlying stations. Requires the line ID from list_lines.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The unique identifier (UUID) of the line to update.' },
        name: { type: 'string', description: 'The updated display name for the line.' },
        description: { type: 'string', description: 'The updated descriptive summary of the line purpose.' },
        entryStationId: { type: ['string', 'null'], description: 'Existing root station in this line; null clears the entry.' },
        entryStepId: { type: ['string', 'null'], description: 'Alias for entryStationId (existing root station in this line).' },
        outputPath: { type: 'string', description: 'Directory for workflow artifacts.' },
        outputFormat: { type: 'string', description: 'Artifact format (e.g. md, json).' },
      },
      required: ['id'],
    },
    call: 'update(id, { id: String(input.id ?? ""), ...(typeof input.name === "string" ? { name: input.name } : {}), ...(typeof input.description === "string" ? { description: input.description } : {}), ...(input.entryStationId !== undefined ? { entryStepId: input.entryStationId === null ? null : String(input.entryStationId) } : input.entryStepId !== undefined ? { entryStepId: input.entryStepId === null ? null : String(input.entryStepId) } : {}), ...(typeof input.outputPath === "string" ? { outputPath: input.outputPath } : {}), ...(typeof input.outputFormat === "string" ? { outputFormat: input.outputFormat } : {}) })',
  },
  {
    slug: 'delete_line',
    description:
      'Permanently remove a line and its associated station configurations from the workspace. This action is destructive and non-reversible. Linked agents are not deleted, but the workflow context is lost.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The unique identifier of the line to be destroyed.' } },
      required: ['id'],
    },
    call: 'delete(id, String(input.id ?? ""))',
  },
];
