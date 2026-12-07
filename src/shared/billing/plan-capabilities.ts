/** Product capabilities only. Prices, checkout and resource quotas have separate contracts. */
export type PaidCapability = 'cloud_runs' | 'app:coding-agents' | 'webhooks' | 'project_secrets' | 'cloud_sharing' | 'sso' | 'audit' | 'dedicated_runner';

const TEAM_CAPABILITIES = ['cloud_runs', 'app:coding-agents', 'webhooks', 'project_secrets', 'cloud_sharing'] as const;
const ENTERPRISE_CAPABILITIES = [...TEAM_CAPABILITIES, 'sso', 'audit', 'dedicated_runner'] as const;

const PLAN_CAPABILITIES: Readonly<Record<string, readonly PaidCapability[]>> = Object.freeze({
  free: Object.freeze([]),
  team: Object.freeze([...TEAM_CAPABILITIES]),
  enterprise: Object.freeze([...ENTERPRISE_CAPABILITIES]),
  // Legacy subscription rows remain readable until the billing migration is replayed.
  plus: Object.freeze([...TEAM_CAPABILITIES]),
  pro: Object.freeze([...ENTERPRISE_CAPABILITIES]),
});

/** Unknown plans fail closed; callers must not infer benefits from a paid flag. */
export function planCapabilities(planCode: string | null | undefined): PaidCapability[] {
  return [...(planCode && Object.hasOwn(PLAN_CAPABILITIES, planCode) ? PLAN_CAPABILITIES[planCode] : [])];
}
