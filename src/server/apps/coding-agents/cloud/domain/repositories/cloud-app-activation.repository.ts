export abstract class CloudAppActivationRepository {
  abstract setPolicy(tenantId: string, appId: string, actorId: string, approverIds: string[]): Promise<void>;
  abstract approve(tenantId: string, appId: string, revisionId: string, actorId: string): Promise<void>;
  abstract activate(tenantId: string, appId: string, revisionId: string, actorId: string): Promise<void>;
}
