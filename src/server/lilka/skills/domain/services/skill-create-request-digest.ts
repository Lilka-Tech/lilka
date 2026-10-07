import { createHash } from 'node:crypto';
import type { SkillCreateData } from '../types/skill.types';

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}
export function skillCreateRequestDigest(data: SkillCreateData): string {
  const { operationKey: _operationKey, ...payload } = data;
  return skillPackageRequestDigest(payload);
}

export function skillPackageRequestDigest(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(payload)))
    .digest('hex');
}
