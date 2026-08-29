export abstract class AgencyMarketplaceAccessContract {
  abstract requireArtifactAccess(tenantId: string, artifact: { ref: string; version: string | null }): Promise<boolean>;
}
