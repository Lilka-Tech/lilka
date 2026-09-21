export enum ProviderBillingMode {
  LOCAL = 'local',
  METERED = 'metered',
  SUBSCRIPTION = 'subscription',
  /** Aggregated no-cost usage: free tiers, connected subscriptions, and installed ACP agents. */
  FREE = 'free',
  UNKNOWN = 'unknown',
}
