import { Injectable } from '@nestjs/common';
import type { HarnessResourceType, HarnessTrustDecision } from '@/server/shared/schemas/harness-git.schema';

/** Sharing is one project-wide consent. Callers must still validate schema and filesystem integrity. */
@Injectable()
export class HarnessTrustPolicy {
  evaluate(_type: HarnessResourceType, _value: unknown): { decision: HarnessTrustDecision; reason: string | null } {
    return { decision: 'trusted', reason: null };
  }
}
