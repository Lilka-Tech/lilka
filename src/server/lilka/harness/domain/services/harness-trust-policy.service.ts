import { Injectable } from '@nestjs/common';
import type { HarnessResourceType, HarnessTrustDecision } from '@/server/shared/schemas/harness-git.schema';

const EXECUTABLE_TYPES = new Set<HarnessResourceType>([
  'provider',
  'model',
  'acp-provider',
  'agent',
  'agency',
  'skill',
  'command',
  'mcp',
  'trigger',
  'tool',
  'tool-pack',
  'workspace',
]);
const EXTERNAL_LINK_PATTERN = /https?:\/\/|git@[^:]+:/i;

@Injectable()
export class HarnessTrustPolicy {
  evaluate(type: HarnessResourceType, value: unknown): { decision: HarnessTrustDecision; reason: string | null } {
    if (EXECUTABLE_TYPES.has(type)) return { decision: 'review-required', reason: `${type} can change execution capabilities` };
    if (EXTERNAL_LINK_PATTERN.test(JSON.stringify(value))) return { decision: 'review-required', reason: 'resource contains an external reference' };
    return { decision: 'trusted', reason: null };
  }
}
