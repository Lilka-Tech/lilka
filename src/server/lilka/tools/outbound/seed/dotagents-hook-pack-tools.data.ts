export type HookPackToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  readOnly?: boolean;
};

export const HOOK_PACK_TOOL_SPECS: readonly HookPackToolSpec[] = [
  {
    slug: 'list_hook_packs',
    readOnly: true,
    description:
      'List all TypeScript Hook Packs available globally (~/.agents/hooks/) and in the active project (.agents/hooks/), including their configured hooks, lifecycle events, and active/inactive state.',
    parameters: { type: 'object', properties: {} },
  },
  {
    slug: 'create_hook_pack',
    description:
      'Create a new TypeScript Hook Pack (defineHookPack in index.ts) in the project or global ~/.agents scope. After creating a pack, add event hooks with save_pack_hook and assign it to an agent with set_agent_hook_pack.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'], description: 'Target scope: "project" (.agents/hooks) or "user" (~/.agents/hooks).' },
        packSlug: { type: 'string', description: 'Folder slug for the hook pack (e.g., "project-guardrails").' },
        name: { type: 'string', description: 'Display name of the hook pack.' },
        description: { type: 'string', description: 'Short summary of what this hook pack does.' },
      },
      required: ['scope', 'packSlug'],
    },
  },
  {
    slug: 'save_hook_pack_source',
    description: 'Update the index.ts configuration file (defineHookPack) of an existing Hook Pack to change metadata, enabled state, or exported hooks order.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'], description: 'Scope of the hook pack.' },
        packSlug: { type: 'string', description: 'Slug of the hook pack.' },
        source: { type: 'string', description: 'Complete TypeScript source for index.ts exporting default defineHookPack(...).' },
      },
      required: ['scope', 'packSlug', 'source'],
    },
  },
  {
    slug: 'save_pack_hook',
    description:
      'Create or update a TypeScript lifecycle hook file (<slug>.ts exporting default defineHook(...)) inside a Hook Pack and register it automatically in index.ts.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'], description: 'Scope of the hook pack.' },
        packSlug: { type: 'string', description: 'Slug of the hook pack.' },
        slug: { type: 'string', description: 'Hook file slug without .ts extension (e.g., "tool_calling_before" or "guard_shell").' },
        source: { type: 'string', description: 'Complete TypeScript source exporting default defineHook(...).' },
      },
      required: ['scope', 'packSlug', 'slug', 'source'],
    },
  },
  {
    slug: 'toggle_pack_hook',
    description: 'Enable or disable an existing hook inside a Hook Pack without rewriting its entire TypeScript implementation.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'], description: 'Scope of the hook pack.' },
        packSlug: { type: 'string', description: 'Slug of the hook pack.' },
        slug: { type: 'string', description: 'Slug of the hook file inside the pack.' },
        enabled: { type: 'boolean', description: 'True to activate the hook, false to deactivate it.' },
      },
      required: ['scope', 'packSlug', 'slug', 'enabled'],
    },
  },
  {
    slug: 'delete_pack_hook',
    description: 'Delete a hook file from a Hook Pack and remove its reference from index.ts.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'], description: 'Scope of the hook pack.' },
        packSlug: { type: 'string', description: 'Slug of the hook pack.' },
        slug: { type: 'string', description: 'Slug of the hook file to remove.' },
      },
      required: ['scope', 'packSlug', 'slug'],
    },
  },
  {
    slug: 'link_global_hook_pack',
    description: 'Import/link a global Hook Pack from ~/.agents/hooks/<packSlug> into the active project via re-export.',
    parameters: {
      type: 'object',
      properties: {
        packSlug: { type: 'string', description: 'Slug of the global hook pack to link into the active project.' },
      },
      required: ['packSlug'],
    },
  },
  {
    slug: 'delete_hook_pack',
    description: 'Permanently delete a Hook Pack directory and all hooks inside it.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'], description: 'Scope of the hook pack.' },
        packSlug: { type: 'string', description: 'Slug of the hook pack to delete.' },
      },
      required: ['scope', 'packSlug'],
    },
  },
  {
    slug: 'get_agent_hook_pack',
    readOnly: true,
    description: 'Read the active hook_pack and support_model configured in an agent AGENT.md frontmatter.',
    parameters: {
      type: 'object',
      properties: {
        agentName: { type: 'string', description: 'Name or slug of the agent.' },
      },
      required: ['agentName'],
    },
  },
  {
    slug: 'set_agent_hook_pack',
    description: 'Select (or clear with null) which Hook Pack and optional support_model an agent uses in its AGENT.md frontmatter.',
    parameters: {
      type: 'object',
      properties: {
        agentName: { type: 'string', description: 'Name or slug of the agent.' },
        hookPack: { type: ['string', 'null'], description: 'Hook pack slug to bind to this agent, or null to unassign.' },
        supportModel: {
          type: ['string', 'null'],
          description: 'Optional support_model override (provider/model) for ctx.supportModel in hooks, or null to clear.',
        },
      },
      required: ['agentName'],
    },
  },
  {
    slug: 'import_memory',
    description:
      'On-demand action that imports external agent memories (CLAUDE.md, AGENTS.md, .cursor/rules/*.mdc, GEMINI.md, etc.) into .agents/agents.md, .agents/memory/BRIEF.md, and .agents/memory/work/.',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['project', 'user'], description: 'Target scope to receive imported memories (defaults to "project").' },
        sourcePath: { type: 'string', description: 'Optional directory path to scan for external memory files (defaults to the active project root).' },
      },
    },
  },
];
