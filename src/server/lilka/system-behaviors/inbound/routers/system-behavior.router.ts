import { ConflictException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { SystemBehaviorKeySchema } from '@/server/shared/types/system-behavior';
import { ActivityMessageService } from '../../application/services/activity-message.service';

const ScopeInput = z.object({ projectId: z.string().uuid().nullable().optional() }).optional();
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
  promptRevision: z.string().nullable(),
  mode: z.enum(['fixed', 'agent']),
  configuredTriggerCount: z.number().int(),
  activeTriggerCount: z.number().int(),
  triggerCron: z.string().nullable(),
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
});

@Router()
export class SystemBehaviorRouter {
  constructor(
    private readonly service: SystemBehaviorService,
    private readonly activity: ActivityMessageService,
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
}
