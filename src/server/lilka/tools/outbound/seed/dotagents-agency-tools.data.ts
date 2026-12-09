export type AgencyToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Expression executed as `context.lilka.agencies.<call>`, with `id` bound to the active project. */
  call: string;
};

export const AGENCY_TOOL_SPECS: readonly AgencyToolSpec[] = [
  {
    slug: 'list_agencies',
    description:
      'Retrieve agencies in the active project. Returns the unique ID, name, description, execution group and expected version for each agency. Use this to identify existing workflows before creating new ones or modifying current structures.',
    parameters: { type: 'object', properties: {} },
    call: 'list(id)',
  },
  {
    slug: 'get_agency',
    description: 'Read an agency configuration, entry step and workflow relations before editing or verifying a change.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    call: 'get(id, String(input.id ?? ""))',
  },
  {
    slug: 'create_agency',
    description:
      'Initialize a new agency (orchestrated workflow). Agencies are blueprints for complex tasks linking multiple agents in a directed pipeline. A newly created agency is a container only; use create_step to define its operational logic.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Clear and actionable name for the workflow (e.g., "ResearchToScript", "BugTriagePipeline").' },
        description: { type: 'string', description: 'Detailed objective and behavioral specification of the agency.' },
        outputPath: { type: 'string', description: 'Target directory for execution artifacts and final results. Defaults to "./output".' },
      },
      required: ['name', 'description'],
    },
    call: 'create(id, { name: String(input.name ?? ""), description: String(input.description ?? ""), ...(typeof input.outputPath === "string" ? { outputPath: input.outputPath } : {}) })',
  },
  {
    slug: 'update_agency',
    description:
      'Modify the metadata of an existing agency: name, description, entry step, output path or format, without altering the underlying steps. Requires the agency ID from list_agencies.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The unique identifier (UUID) of the agency to update.' },
        name: { type: 'string', description: 'The updated display name for the agency.' },
        description: { type: 'string', description: 'The updated descriptive summary of the agency purpose.' },
        entryStepId: { type: ['string', 'null'], description: 'Existing root step in this agency; null clears the entry.' },
        outputPath: { type: 'string', description: 'Directory for workflow artifacts.' },
        outputFormat: { type: 'string', description: 'Artifact format (e.g. md, json).' },
      },
      required: ['id'],
    },
    call: 'update(id, { id: String(input.id ?? ""), ...(typeof input.name === "string" ? { name: input.name } : {}), ...(typeof input.description === "string" ? { description: input.description } : {}), ...(input.entryStepId !== undefined ? { entryStepId: input.entryStepId === null ? null : String(input.entryStepId) } : {}), ...(typeof input.outputPath === "string" ? { outputPath: input.outputPath } : {}), ...(typeof input.outputFormat === "string" ? { outputFormat: input.outputFormat } : {}) })',
  },
  {
    slug: 'delete_agency',
    description:
      'Permanently remove an agency and its associated step configurations from the workspace. This action is destructive and non-reversible. Linked agents are not deleted, but the workflow context is lost.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'The unique identifier of the agency to be destroyed.' } },
      required: ['id'],
    },
    call: 'delete(id, String(input.id ?? ""))',
  },
];
