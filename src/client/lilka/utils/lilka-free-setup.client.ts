/** Client snapshot of {@link FreeSetupDescription} fields used for UI gating. */
export type LilkaFreeSetupSnapshot = {
  apiKeys: ReadonlyArray<{ configured: boolean }>;
  oauth: ReadonlyArray<{ connected: boolean }>;
  acps: ReadonlyArray<{ healthy: boolean }>;
};

/** True when at least one Lilka Free resource (key, OAuth account, or healthy ACP) is usable. */
export function isLilkaFreeConfigured(setup?: LilkaFreeSetupSnapshot | null): boolean {
  if (!setup) return false;
  return (
    setup.apiKeys.some((step) => step.configured) || setup.oauth.some((step) => step.connected) || setup.acps.some((step) => step.healthy)
  );
}
