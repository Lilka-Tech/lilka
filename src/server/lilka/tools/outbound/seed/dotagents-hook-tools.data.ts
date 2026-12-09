import { z } from 'zod';
import {
  HookExecutionInputSchema,
  HookIdInputSchema,
  HookMutationInputSchema,
  HookOwnerInputSchema,
  HookPreviewInputSchema,
} from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';

export type HookToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  readOnly?: boolean;
};

const UpdateSchema = HookMutationInputSchema.extend({ id: z.uuid(), expectedRevision: z.number().int().positive() });
const DeleteSchema = HookIdInputSchema.extend({ expectedRevision: z.number().int().positive() });
const SimulationSchema = HookPreviewInputSchema.extend({ draft: HookMutationInputSchema.shape.draft });

/** Keep local refs rooted at the public envelope rather than the nested input. */
function hookInputJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dialect, $defs, ...input } = z.toJSONSchema(schema, { io: 'input' });
  return { properties: { input }, ...($defs ? { $defs } : {}) };
}

const parameters = (schema: z.ZodType): Record<string, unknown> => ({
  type: 'object',
  ...hookInputJsonSchema(schema),
  required: ['input'],
  additionalProperties: false,
});

export const HOOK_TOOL_SPECS: readonly HookToolSpec[] = [
  {
    slug: 'list_hooks',
    readOnly: true,
    description: 'List hook definitions and revisions for the active project or its agents. User hooks are only visible through effective composition preview.',
    parameters: parameters(HookOwnerInputSchema),
  },
  {
    slug: 'validate_hook_draft',
    readOnly: true,
    description: 'Validate a hook draft and its action references without saving or executing it.',
    parameters: parameters(HookMutationInputSchema),
  },
  {
    slug: 'create_hook',
    description: 'Create a scoped lifecycle hook using the native hook configuration service. Validate and preview the draft first.',
    parameters: parameters(HookMutationInputSchema),
  },
  {
    slug: 'update_hook',
    description: 'Replace a hook using its observed revision. Read current definitions before editing; revision conflicts must be reread.',
    parameters: parameters(UpdateSchema),
  },
  {
    slug: 'delete_hook',
    description: 'Delete a hook using its observed revision.',
    parameters: parameters(DeleteSchema),
  },
  {
    slug: 'preview_effective_hooks',
    readOnly: true,
    description: 'Inspect effective hook composition, conditions and resolution across user, project and agent scopes without executing actions.',
    parameters: parameters(HookPreviewInputSchema),
  },
  {
    slug: 'simulate_hook_draft',
    readOnly: true,
    description: 'Simulate a required hook draft in the effective plan without saving or executing actions.',
    parameters: parameters(SimulationSchema),
  },
  {
    slug: 'inspect_hook_executions',
    readOnly: true,
    description: 'Read paginated hook execution traces for a project.',
    parameters: parameters(HookExecutionInputSchema),
  },
  {
    slug: 'hook_migration_diagnostics',
    readOnly: true,
    description: 'Inspect migration diagnostics and enabled state for scoped hook definitions.',
    parameters: parameters(HookOwnerInputSchema),
  },
];
