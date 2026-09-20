import { Injectable, Optional } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { applyProjectRuntimeContextPolicy } from '@/server/shared/cognitive/project-runtime-context-policy';
import { createProjectRuntimeBasePolicy } from '@/server/shared/cognitive/project-runtime-base-policy';
import type { CognitivePolicy } from '@/server/shared/types/cognitive-policy';
import {
  isRuntimeContextBehaviorKey,
  type RuntimeContextBehaviorKey,
  type RuntimeContextBehaviorSnapshot,
} from '@/server/shared/types/runtime-context-behavior';
import { SystemBehaviorService } from './system-behavior.service';

@Injectable()
export class ProjectRuntimeContextPolicyService {
  constructor(@Optional() private readonly behaviors?: SystemBehaviorService) {}

  async resolveEffectivePolicy(agent: AgentEntity, projectId?: string | null): Promise<CognitivePolicy> {
    if (!projectId || !this.behaviors) return createProjectRuntimeBasePolicy();
    const listed = await this.behaviors.list(projectId);
    const engineDenylist = listed.find((item) => item.key === 'engine-denylist');
    return applyProjectRuntimeContextPolicy(
      agent,
      this.snapshotsFromListed(listed),
      engineDenylist ? { enabled: engineDenylist.enabled, prompts: engineDenylist.prompts ?? {} } : undefined,
    );
  }

  private snapshotsFromListed(listed: Awaited<ReturnType<SystemBehaviorService['list']>>) {
    const snapshots: Partial<Record<RuntimeContextBehaviorKey, RuntimeContextBehaviorSnapshot>> = {};
    for (const item of listed) {
      if (!isRuntimeContextBehaviorKey(item.key)) continue;
      snapshots[item.key] = { enabled: item.enabled, prompts: item.prompts ?? {} };
    }
    return snapshots;
  }

}
