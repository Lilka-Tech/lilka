import type { ProviderAuthField } from '../entities/provider.entity';

type ProviderLogInput = {
  id?: unknown;
  name?: unknown;
  enabled?: unknown;
  apiKey?: unknown;
  authFields?: unknown;
};

export type ProviderLogPayload = {
  id?: unknown;
  name?: unknown;
  enabled?: unknown;
  hasApiKey: boolean;
  authFieldsCount: number;
  authFieldTargets: Record<string, number>;
};

export function sanitizeProviderForLog(input: ProviderLogInput): ProviderLogPayload {
  const authFields = Array.isArray(input.authFields) ? (input.authFields as ProviderAuthField[]) : [];
  const payload: ProviderLogPayload = {
    hasApiKey: Boolean(input.apiKey),
    authFieldsCount: authFields.length,
    authFieldTargets: countAuthFieldTargets(authFields),
  };

  if (input.id !== undefined) payload.id = input.id;
  if (input.name !== undefined) payload.name = input.name;
  if (input.enabled !== undefined) payload.enabled = input.enabled;

  return payload;
}

function countAuthFieldTargets(authFields: ProviderAuthField[]): Record<string, number> {
  return authFields.reduce<Record<string, number>>((targets, field) => {
    targets[field.target] = (targets[field.target] ?? 0) + 1;
    return targets;
  }, {});
}
