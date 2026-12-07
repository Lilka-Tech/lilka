export abstract class CloudArtifactDeletionContract {
  abstract delete(objectKey: string, tenantId: string): Promise<void>;
}
