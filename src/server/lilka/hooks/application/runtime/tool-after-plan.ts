import type { ModuleRef } from '@nestjs/core';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';

export interface ResolvedToolAfterPlan {
  readonly transforms: readonly string[];
}

export const EMPTY_TOOL_AFTER_PLAN: ResolvedToolAfterPlan = Object.freeze({ transforms: Object.freeze([]) });

export function includesToolAfterTransform(plan: ResolvedToolAfterPlan | undefined, transform: string): boolean {
  return plan?.transforms.includes(transform) ?? false;
}

export async function resolveProjectToolAfterPlan(moduleRef: ModuleRef | undefined, projectId?: string): Promise<ResolvedToolAfterPlan> {
  if (!moduleRef || !projectId) return EMPTY_TOOL_AFTER_PLAN;
  try {
    const repository = moduleRef.get(HookConfigurationRepository, { strict: false });
    const definitions = await repository.listForOwner('project', projectId);
    const transforms = definitions
      .filter((definition) => definition.enabled && definition.boundary === 'tool' && definition.phase === 'after')
      .flatMap((definition) => definition.actions)
      .filter((action) => action.enabled && action.kind === 'transform')
      .map((action) => (action.config as { transform?: { id?: string } }).transform?.id)
      .filter((id): id is string => Boolean(id));
    return Object.freeze({ transforms: Object.freeze([...new Set(transforms)]) });
  } catch {
    return EMPTY_TOOL_AFTER_PLAN;
  }
}
