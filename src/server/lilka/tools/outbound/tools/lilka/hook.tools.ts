import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import {
  HookExecutionInputSchema,
  HookIdInputSchema,
  HookMutationInputSchema,
  HookOwnerInputSchema,
  HookPreviewInputSchema,
} from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';

export const HOOK_WORKSPACE_TOOL_NAMES = [
  'list_hooks',
  'validate_hook_draft',
  'create_hook',
  'update_hook',
  'delete_hook',
  'preview_effective_hooks',
  'simulate_hook_draft',
  'inspect_hook_executions',
  'hook_migration_diagnostics',
] as const;

const UpdateSchema = HookMutationInputSchema.extend({
  id: z.uuid(),
  expectedRevision: z.number().int().positive(),
});
const DeleteSchema = HookIdInputSchema.extend({
  expectedRevision: z.number().int().positive(),
});
const SimulationSchema = HookPreviewInputSchema.extend({
  draft: HookMutationInputSchema.shape.draft,
});

@Injectable()
export class HookTools {
  constructor(
    @Inject(ToolRegistryAdapter) private readonly registry: ToolRegistryAdapter,
    @Inject(HookConfigurationService) private readonly hooks: HookConfigurationService,
    @Inject(GetOrCreateDefaultUserSettingsUseCase) private readonly settings: GetOrCreateDefaultUserSettingsUseCase,
    @Inject(QueryAgentByIdUseCase) private readonly agents: QueryAgentByIdUseCase,
  ) {}

  registerAll(): void {
    const definitions = [
      {
        name: 'list_hooks',
        schema: HookOwnerInputSchema,
        readOnly: true,
        description:
          'List hook definitions and revisions for the active project or its agents. User hooks are only visible through effective composition preview.',
      },
      {
        name: 'validate_hook_draft',
        schema: HookMutationInputSchema,
        readOnly: true,
        description: 'Validate a hook draft and its action references without saving or executing it.',
      },
      {
        name: 'create_hook',
        schema: HookMutationInputSchema,
        readOnly: false,
        description: 'Create a scoped lifecycle hook using the native hook configuration service. Validate and preview the draft first.',
      },
      {
        name: 'update_hook',
        schema: UpdateSchema,
        readOnly: false,
        description: 'Replace a hook using its observed revision. Read current definitions before editing; revision conflicts must be reread.',
      },
      {
        name: 'delete_hook',
        schema: DeleteSchema,
        readOnly: false,
        description: 'Delete a hook using its observed revision.',
      },
      {
        name: 'preview_effective_hooks',
        schema: HookPreviewInputSchema,
        readOnly: true,
        description: 'Inspect effective hook composition, conditions and resolution across user, project and agent scopes without executing actions.',
      },
      {
        name: 'simulate_hook_draft',
        schema: SimulationSchema,
        readOnly: true,
        description: 'Simulate a required hook draft in the effective plan without saving or executing actions.',
      },
      {
        name: 'inspect_hook_executions',
        schema: HookExecutionInputSchema,
        readOnly: true,
        description: 'Read paginated hook execution traces for a project.',
      },
      {
        name: 'hook_migration_diagnostics',
        schema: HookOwnerInputSchema,
        readOnly: true,
        description: 'Inspect migration diagnostics and enabled state for scoped hook definitions.',
      },
    ];
    registerTools(
      this.registry,
      definitions.map((definition) => ({
        name: definition.name,
        group: WORKSPACE_TOOL_GROUP,
        readOnly: definition.readOnly,
        description: `${definition.description} Requires an active project. Operates only on that project and its agents; user hooks cannot be listed or changed here. Effective previews may include the authenticated user scope.`,
        parametersSchema: {
          type: 'object',
          ...hookInputJsonSchema(definition.schema),
          required: ['input'],
          additionalProperties: false,
        },
        execute: async ({ input, __activeProjectId }: { input: unknown; __activeProjectId?: string }) => {
          if (!__activeProjectId) throw new Error('Hook operations require an active project');
          const projectId = __activeProjectId;
          // Resolve the actor on the server, matching desktop tRPC authentication.
          const settings = await this.settings.execute();
          const actor = settings.activeAccountId ?? settings.id;
          if (!actor) throw new Error('AUTHENTICATION_REQUIRED');
          switch (definition.name) {
            case 'list_hooks': {
              const { owner } = HookOwnerInputSchema.parse(input);
              await this.assertOwnerScope(owner, projectId);
              return this.hooks.list(actor, owner);
            }
            case 'validate_hook_draft': {
              const { draft } = HookMutationInputSchema.parse(input);
              await this.assertOwnerScope(draft.owner, projectId);
              return this.hooks.validate(actor, draft);
            }
            case 'create_hook': {
              const { draft } = HookMutationInputSchema.parse(input);
              await this.assertOwnerScope(draft.owner, projectId);
              return this.hooks.create(actor, draft);
            }
            case 'update_hook': {
              const value = UpdateSchema.parse(input);
              await this.assertOwnerScope(value.draft.owner, projectId);
              await this.assertDefinitionScope(actor, value.id, projectId);
              return this.hooks.update(actor, value.id, value.expectedRevision, value.draft);
            }
            case 'delete_hook': {
              const value = DeleteSchema.parse(input);
              await this.assertDefinitionScope(actor, value.id, projectId);
              return this.hooks.delete(actor, value.id, value.expectedRevision);
            }
            case 'preview_effective_hooks':
            case 'simulate_hook_draft': {
              const value = (definition.name === 'simulate_hook_draft' ? SimulationSchema : HookPreviewInputSchema).parse(input);
              if (value.owners.user !== actor) throw new Error('HOOK_OWNER_FORBIDDEN');
              if (value.owners.project !== projectId) throw new Error('HOOK_PROJECT_SCOPE_FORBIDDEN');
              if (value.draft) await this.assertOwnerScope(value.draft.owner, projectId);
              if (value.replaceDefinitionId) await this.assertDefinitionScope(actor, value.replaceDefinitionId, projectId);
              // Preview reads every scope; check each owner before retrieving its plan.
              if (value.owners.agent !== '00000000-0000-0000-0000-000000000000') {
                await this.assertOwnerScope({ type: 'agent', id: value.owners.agent }, projectId);
                await this.hooks.list(actor, { type: 'agent', id: value.owners.agent });
              }
              return this.hooks.preview(actor, value);
            }
            case 'inspect_hook_executions': {
              const value = HookExecutionInputSchema.parse(input);
              if (value.projectId !== projectId) throw new Error('HOOK_PROJECT_SCOPE_FORBIDDEN');
              return this.hooks.executions(actor, value.projectId, value.cursor, value.limit);
            }
            case 'hook_migration_diagnostics': {
              const { owner } = HookOwnerInputSchema.parse(input);
              await this.assertOwnerScope(owner, projectId);
              return this.hooks.diagnostics(actor, owner);
            }
          }
        },
      })),
    );
  }
  private async assertOwnerScope(owner: { type: 'user' | 'project' | 'agent'; id: string }, projectId: string) {
    if (owner.type === 'project' && owner.id === projectId) return;
    if (owner.type === 'agent') {
      const agent = await this.agents.execute(owner.id as UUID);
      if (agent?.scopeProjectId === projectId) return;
    }
    throw new Error('HOOK_PROJECT_SCOPE_FORBIDDEN');
  }

  private async assertDefinitionScope(actor: string, id: string, projectId: string) {
    const definition = await this.hooks.readDefinition(actor, id);
    await this.assertOwnerScope({ type: definition.ownerType, id: definition.ownerId }, projectId);
  }
}

/** Keep local refs rooted at the public envelope rather than the nested input. */
function hookInputJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dialect, $defs, ...input } = z.toJSONSchema(schema, { io: 'input' });
  return { properties: { input }, ...($defs ? { $defs } : {}) };
}
