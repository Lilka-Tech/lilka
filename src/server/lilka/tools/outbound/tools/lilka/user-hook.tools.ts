import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { HookDefinitionDraftSchema } from '@/server/lilka/hooks/inbound/dtos/hook-configuration.dto';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { registerTools } from '../register-tool';

export const USER_HOOK_TOOL_GROUP = 'user_hooks';
export const USER_HOOK_TOOL_NAMES = ['manage_user_hooks'] as const;
const InputSchema = z
  .object({
    operation: z.enum(['list', 'validate', 'create', 'update', 'delete', 'diagnostics']),
    draft: HookDefinitionDraftSchema.optional(),
    id: z.uuid().optional(),
    expectedRevision: z.number().int().positive().optional(),
  })
  .strict();

/** Global user automation is an explicit capability, excluded from workspace default grants. */
@Injectable()
export class UserHookTools {
  constructor(
    @Inject(ToolRegistryAdapter) private readonly registry: ToolRegistryAdapter,
    @Inject(HookConfigurationService) private readonly hooks: HookConfigurationService,
    @Inject(GetOrCreateDefaultUserSettingsUseCase) private readonly settings: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.registry, [
      {
        name: 'manage_user_hooks',
        group: USER_HOOK_TOOL_GROUP,
        readOnly: false,
        description:
          'Explicitly authorized management of the current user global lifecycle hooks across projects. Operations: list, validate, create, update, delete, diagnostics. Requires an explicit user_hooks permission grant. Owner must be the authenticated user; update/delete require the saved revision.',
        parametersSchema: z.toJSONSchema(InputSchema),
        execute: async (args: Record<string, unknown>) => {
          const input = InputSchema.parse({ operation: args.operation, draft: args.draft, id: args.id, expectedRevision: args.expectedRevision });
          const settings = await this.settings.execute();
          const actor = settings.activeAccountId ?? settings.id;
          if (!actor) throw new Error('AUTHENTICATION_REQUIRED');
          const owner = { type: 'user' as const, id: actor };
          if (input.operation === 'list') return this.hooks.list(actor, owner);
          if (input.operation === 'diagnostics') return this.hooks.diagnostics(actor, owner);
          if (input.operation === 'update' || input.operation === 'delete') {
            if (!input.id || !input.expectedRevision) throw new Error('HOOK_ID_AND_REVISION_REQUIRED');
            const saved = (await this.hooks.list(actor, owner)).find((hook) => hook.id === input.id);
            if (!saved || saved.ownerType !== 'user' || saved.ownerId !== actor) throw new Error('HOOK_OWNER_FORBIDDEN');
            if (input.operation === 'delete') return this.hooks.delete(actor, input.id, input.expectedRevision);
          }
          if (!input.draft) throw new Error('HOOK_DRAFT_REQUIRED');
          if (input.draft.owner.type !== 'user' || input.draft.owner.id !== actor) throw new Error('HOOK_OWNER_FORBIDDEN');
          switch (input.operation) {
            case 'validate':
              return this.hooks.validate(actor, input.draft);
            case 'create':
              return this.hooks.create(actor, input.draft);
            case 'update':
              if (!input.id || !input.expectedRevision) throw new Error('HOOK_ID_AND_REVISION_REQUIRED');
              return this.hooks.update(actor, input.id, input.expectedRevision, input.draft);
          }
        },
      },
    ]);
  }
}
