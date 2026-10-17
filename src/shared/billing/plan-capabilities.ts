/** Product capabilities only. Prices, checkout and resource quotas have separate contracts. */
export type PaidCapability = 'cloud_runs' | 'webhooks' | 'project_secrets' | 'cloud_sharing';
const PLAN_CAPABILITIES: Readonly<Record<string, readonly PaidCapability[]>> = Object.freeze({
  free: Object.freeze([]),
  plus: Object.freeze(['cloud_runs'] as const),
  pro: Object.freeze(['cloud_runs', 'webhooks', 'project_secrets', 'cloud_sharing'] as const),
});
/** Unknown plans fail closed; callers must not infer benefits from a paid flag. */
export function planCapabilities(planCode: string | null | undefined): PaidCapability[] {
  return [...(planCode && Object.hasOwn(PLAN_CAPABILITIES, planCode) ? PLAN_CAPABILITIES[planCode] : [])];
}
