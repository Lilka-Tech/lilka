export abstract class SkillMarketplaceAccessContract {
  abstract requireArtifactAccess(tenantId: string, artifact: { ref: string; version: string | null }): Promise<boolean>;
}
