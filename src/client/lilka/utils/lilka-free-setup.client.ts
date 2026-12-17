/** Client snapshot of {@link FreeSetupDescription} fields used for UI gating. */
export type LilkaFreeSetupSnapshot = {
  apiKeys: ReadonlyArray<{ configured: boolean }>;
};

/** True when at least one curated remote HTTP free provider is ready to serve Lilka Free. */
export function isLilkaFreeConfigured(setup?: LilkaFreeSetupSnapshot | null): boolean {
  if (!setup) return false;
  return setup.apiKeys.some((step) => step.configured);
}
