import { BadRequestException } from '@nestjs/common';
import { type AgentIoProfile, AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';

const LITERAL_SECRET_PATTERN = /\b(?:Bearer\s+[A-Za-z0-9._~+/=-]{16,}|sk-[A-Za-z0-9_-]{20,})/;

function containsLiteralSecret(value: unknown, depth = 0): boolean {
  if (depth > 32) return true;
  if (typeof value === 'string') return LITERAL_SECRET_PATTERN.test(value);
  if (Array.isArray(value)) return value.some((item) => containsLiteralSecret(item, depth + 1));
  if (value && typeof value === 'object') return Object.values(value).some((item) => containsLiteralSecret(item, depth + 1));
  return false;
}

/**
 * Validates the optional specialized-agent I/O profile for create/update. `undefined` means "leave
 * unchanged / not provided"; `null` clears the profile. Invalid profiles and literal credentials are
 * rejected with a field path so the client never receives raw validation causes.
 */
export function normalizeAgentIoProfile(value: unknown): AgentIoProfile | null | undefined {
  if (value === undefined || value === null) return value;
  const parsed = AgentIoProfileSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new BadRequestException({
      code: 'AGENT_IO_PROFILE_INVALID',
      path: ['ioProfile', ...(issue?.path ?? [])].map(String).join('.'),
      message: 'Agent ioProfile is invalid',
    });
  }
  if (containsLiteralSecret(parsed.data)) {
    throw new BadRequestException({
      code: 'AGENT_IO_PROFILE_LITERAL_SECRET',
      path: 'ioProfile',
      message: 'Agent ioProfile must reference credentials by binding, never embed them',
    });
  }
  return parsed.data;
}
