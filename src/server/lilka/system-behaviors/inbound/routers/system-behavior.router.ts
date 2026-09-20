import { ConflictException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { BehaviorHookService } from '@/server/lilka/system-behaviors/application/services/behavior-hook.service';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { BehaviorHookBindingSchema, BehaviorHookKeySchema, HookHandlerSchema, LifecycleHookEventSchema } from '@/server/shared/types/lifecycle-hook';
import { SystemBehaviorKeySchema } from '@/server/shared/types/system-behavior';
import { ActivityMessageService } from '../../application/services/activity-message.service';

const ScopeInput = z.object({ projectId: z.string().uuid().nullable().optional() }).optional();
const BehaviorStepSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  maxRetries: z.number().int(),
  curationStage: z.string().nullable(),
});
const BehaviorSchema = z.object({
  key: SystemBehaviorKeySchema,
  name: z.string(),
  description: z.string(),
  disabledEffect: z.string(),
  defaultEnabled: z.boolean(),
  defaultVersion: z.string(),
  kind: z.enum(['agent-less', 'agency-backed']),
  agencyName: z.string().optional(),
  projectId: z.string().nullable(),
  enabled: z.boolean(),
  globalEnabled: z.boolean(),
  hasOverride: z.boolean(),
  prompts: z.record(z.string(), z.string()),
  customized: z.boolean(),
  agentId: z.string().nullable(),
  ownedAgencyId: z.string().nullable(),
  sharedPrompt: z.string().nullable(),
  steps: z.array(BehaviorStepSchema),
  promptRevision: z.string().nullable(),
  mode: z.enum(['fixed', 'agent']),
  configuredTriggerCount: z.number().int(),
  activeTriggerCount: z.number().int(),
  triggerCron: z.string().nullable(),
  triggerTimezone: z.string().nullable(),
  triggerActive: z.boolean(),
  blockedReason: z.string().nullable(),
});
const UpdateInput = z.object({
  behaviorKey: SystemBehaviorKeySchema,
  projectId: z.string().uuid().nullable().optional(),
  enabled: z.boolean().optional(),
  expectedRevision: z.string().optional(),
  reason: z.string().max(2000).optional(),
  prompts: z.record(z.string(), z.string()).optional(),
});
const RestoreInput = z.object({ behaviorKey: SystemBehaviorKeySchema, projectId: z.string().uuid(), expectedRevision: z.string().optional() });
const TriggerInput = z.object({
  behaviorKey: SystemBehaviorKeySchema,
  projectId: z.string().uuid(),
  isActive: z.boolean().optional(),
  cronExpression: z.string().max(200).nullable().optional(),
  timezone: z.string().max(200).nullable().optional(),
});
const SharedPromptInput = z.object({
  behaviorKey: SystemBehaviorKeySchema,
  projectId: z.string().uuid(),
  prompt: z.string().max(100_000),
  expectedRevision: z.string().optional(),
});
const StepsInput = z.object({
  behaviorKey: SystemBehaviorKeySchema,
  projectId: z.string().uuid(),
  steps: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().max(200),
        description: z.string().max(20_000),
        maxRetries: z.number().int().min(0).max(10).optional(),
      }),
    )
    .min(1)
    .max(20),
});

const HookQueryInput = z.object({ projectId: z.string().uuid(), behaviorKey: BehaviorHookKeySchema });
const HookUpdateInput = z.object({
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  behaviorKey: BehaviorHookKeySchema,
  enabled: z.boolean().optional(),
  matcher: z.string().max(500).nullable().optional(),
  handlers: z.array(HookHandlerSchema).max(20).optional(),
  name: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  cronExpression: z.string().max(200).nullable().optional(),
  timezone: z.string().max(200).nullable().optional(),
});
const HookCreateInput = z.object({
  projectId: z.string().uuid(),
  behaviorKey: BehaviorHookKeySchema,
  event: LifecycleHookEventSchema,
  name: z.string().max(200),
  description: z.string().max(2000).optional(),
  matcher: z.string().max(500).nullable().optional(),
  handlers: z.array(HookHandlerSchema).max(20),
  cronExpression: z.string().max(200).nullable().optional(),
  timezone: z.string().max(200).nullable().optional(),
});
const HookDeleteInput = z.object({ id: z.string().uuid(), projectId: z.string().uuid(), behaviorKey: BehaviorHookKeySchema });
const HookRestoreInput = z.object({ id: z.string().uuid(), projectId: z.string().uuid(), behaviorKey: BehaviorHookKeySchema });

@Router()
export class SystemBehaviorRouter {
  constructor(
    private readonly service: SystemBehaviorService,
    private readonly activity: ActivityMessageService,
    private readonly behaviorHooks: BehaviorHookService,
  ) {}
  @Mutation({ input: z.object({ runId: z.string().uuid() }), output: z.object({ runId: z.string(), text: z.string().nullable() }) })
  generateActivityMessage(@Input() input: { runId: string }) {
    return this.activity.generate(input.runId);
  }
  @Query({ input: ScopeInput, output: z.array(BehaviorSchema) }) querySystemBehaviors(@Input() input?: { projectId?: string | null }) {
    return this.service.list(input?.projectId);
  }
  @Query({
    input: z.object({ projectId: z.string().uuid() }),
    output: z.object({ selectedVariant: z.string().nullable(), alternatives: z.array(z.object({ key: z.string(), label: z.string(), prompt: z.string() })) }),
  })
  queryCompressionPromptAlternatives(@Input() input: { projectId: string }) {
    return this.service.compressionPromptAlternatives(input.projectId);
  }
  @Mutation({ input: UpdateInput, output: BehaviorSchema }) updateSystemBehavior(@Input() input: z.infer<typeof UpdateInput>) {
    return this.service.update(input).catch((error: unknown) => {
      if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
      throw error;
    });
  }
  @Mutation({ input: RestoreInput, output: BehaviorSchema }) restoreSystemBehavior(@Input() input: z.infer<typeof RestoreInput>) {
    return this.service.restore(input.behaviorKey, input.projectId, input.expectedRevision).catch((error: unknown) => {
      if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
      throw error;
    });
  }
  @Mutation({ input: TriggerInput, output: BehaviorSchema }) updateBehaviorTrigger(@Input() input: z.infer<typeof TriggerInput>) {
    return this.service.updateTrigger(input);
  }
  @Mutation({ input: SharedPromptInput, output: BehaviorSchema }) updateBehaviorSharedPrompt(@Input() input: z.infer<typeof SharedPromptInput>) {
    return this.service.updateSharedPrompt(input).catch((error: unknown) => {
      if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
      throw error;
    });
  }
  @Mutation({ input: StepsInput, output: BehaviorSchema }) updateBehaviorSteps(@Input() input: z.infer<typeof StepsInput>) {
    return this.service.updateSteps(input);
  }
  @Query({ input: HookQueryInput, output: z.array(BehaviorHookBindingSchema) })
  queryBehaviorHooks(@Input() input: z.infer<typeof HookQueryInput>) {
    return this.behaviorHooks.list(input.projectId, input.behaviorKey);
  }
  @Mutation({ input: HookUpdateInput, output: BehaviorHookBindingSchema })
  updateBehaviorHook(@Input() input: z.infer<typeof HookUpdateInput>) {
    return this.behaviorHooks.update(input);
  }
  @Mutation({ input: HookCreateInput, output: BehaviorHookBindingSchema })
  createBehaviorHook(@Input() input: z.infer<typeof HookCreateInput>) {
    return this.behaviorHooks.create(input);
  }
  @Mutation({ input: HookDeleteInput, output: z.object({ ok: z.literal(true) }) })
  async deleteBehaviorHook(@Input() input: z.infer<typeof HookDeleteInput>) {
    await this.behaviorHooks.delete(input);
    return { ok: true as const };
  }
  @Mutation({ input: HookRestoreInput, output: BehaviorHookBindingSchema })
  restoreBehaviorHook(@Input() input: z.infer<typeof HookRestoreInput>) {
    return this.behaviorHooks.restore(input);
  }
}
