export enum ProviderBillingMode {
  LOCAL = 'local',
  METERED = 'metered',
  SUBSCRIPTION = 'subscription',
  ENTERPRISE = 'enterprise',
  /** Aggregated no-cost usage: free tiers, connected subscriptions, and installed ACP agents. */
  FREE = 'free',
  UNKNOWN = 'unknown',
}
