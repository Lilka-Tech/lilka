export type TriggerPackToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  readOnly?: boolean;
};

export const TRIGGER_PACK_TOOL_SPECS: readonly TriggerPackToolSpec[] = [
  {
    slug: 'list_trigger_packs',
    readOnly: true,
    description:
      'List all portable Trigger Packs available globally (~/.agents/triggers/<pack>/) and in the active project (.agents/triggers/<pack>/), including override flags and official packs status.',
    parameters: { type: 'object', properties: {} },
  },
  {
    slug: 'create_trigger_pack',
    description: 'Create a new Trigger Pack manifest (pack.yaml) in .agents/triggers/<pack>/ or ~/.agents/triggers/<pack>/.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'] },
        packSlug: { type: 'string', description: 'Folder slug for the trigger pack (e.g., "team-evals").' },
        name: { type: 'string', description: 'Display name of the pack.' },
        description: { type: 'string', description: 'Short summary of what this trigger pack automates.' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['scope', 'packSlug'],
    },
  },
  {
    slug: 'install_official_trigger_pack',
    description: 'Install an official opt-in Trigger Pack such as "lilka-evals" into project or user scope and sync its runtime triggers.',
    parameters: {
      type: 'object',
      properties: {
        packSlug: { type: 'string', description: 'Official pack slug (e.g., "lilka-evals").' },
        scope: { type: 'string', enum: ['project', 'user'], default: 'project' },
      },
      required: ['packSlug'],
    },
  },
  {
    slug: 'save_pack_trigger',
    description: 'Create or update a trigger definition (<triggerSlug>.md) inside a Trigger Pack and sync active triggers.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'] },
        packSlug: { type: 'string' },
        triggerSlug: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
        type: { type: 'string', enum: ['file-watch', 'cron', 'idle', 'agency-task-complete', 'eval-run-failed', 'task-complete', 'error-detected'] },
        active: { type: 'boolean', default: true },
        targetKind: { type: 'string', enum: ['agency', 'agent', 'conversation', 'eval'], default: 'eval' },
        evalAction: { type: 'string', enum: ['run_suite', 'run_regression_suites', 'consolidate_signals'] },
        evalSuiteSlug: { type: 'string' },
        evalOptions: { type: 'object' },
        folderPath: { type: 'string' },
        filePattern: { type: 'string' },
        cronExpression: { type: 'string' },
        timezone: { type: 'string' },
        idleDuration: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['scope', 'packSlug', 'triggerSlug', 'type'],
    },
  },
  {
    slug: 'toggle_pack_trigger',
    description: 'Enable or disable an existing trigger inside a Trigger Pack without deleting its file.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'] },
        packSlug: { type: 'string' },
        triggerSlug: { type: 'string' },
        active: { type: 'boolean' },
      },
      required: ['scope', 'packSlug', 'triggerSlug', 'active'],
    },
  },
  {
    slug: 'delete_trigger_pack',
    description: 'Delete a Trigger Pack directory and remove its synced triggers from runtime.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'] },
        packSlug: { type: 'string' },
      },
      required: ['scope', 'packSlug'],
    },
  },
];
