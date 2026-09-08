import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { SystemBehaviorKeySchema } from '@/server/shared/types/system-behavior';

const ScopeInput = z.object({ projectId: z.string().uuid().nullable().optional() }).optional();
const BehaviorSchema = z.object({
  key: SystemBehaviorKeySchema,
  name: z.string(),
  description: z.string(),
  disabledEffect: z.string(),
  defaultEnabled: z.boolean(),
  defaultVersion: z.string(),
  projectId: z.string().nullable(),
  enabled: z.boolean(),
  globalEnabled: z.boolean(),
  hasOverride: z.boolean(),
  prompts: z.record(z.string(), z.string()),
  customized: z.boolean(),
  configuredTriggerCount: z.number().int(),
  activeTriggerCount: z.number().int(),
  blockedReason: z.string().nullable(),
});
const UpdateInput = z.object({
  behaviorKey: SystemBehaviorKeySchema,
  projectId: z.string().uuid().nullable().optional(),
  enabled: z.boolean().optional(),
  prompts: z.record(z.string(), z.string()).optional(),
});
const RestoreInput = z.object({ behaviorKey: SystemBehaviorKeySchema, projectId: z.string().uuid().nullable().optional() });

@Router()
export class SystemBehaviorRouter {
  constructor(private readonly service: SystemBehaviorService) {}
  @Query({ input: ScopeInput, output: z.array(BehaviorSchema) }) querySystemBehaviors(@Input() input?: { projectId?: string | null }) {
    return this.service.list(input?.projectId);
  }
  @Mutation({ input: UpdateInput, output: BehaviorSchema }) updateSystemBehavior(@Input() input: z.infer<typeof UpdateInput>) {
    return this.service.update(input);
  }
  @Mutation({ input: RestoreInput, output: BehaviorSchema }) restoreSystemBehavior(@Input() input: z.infer<typeof RestoreInput>) {
    return this.service.restore(input.behaviorKey, input.projectId);
  }
}
