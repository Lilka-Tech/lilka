export interface CloudRunRequest {
  tenantId: string;
  deploymentRevisionId: string;
  deliveryId: string;
  correlationId: string;
  input: Record<string, unknown>;
  projectId: string;
  agencyId: string;
}

export abstract class CloudRunDispatcher {
  abstract enqueue(request: CloudRunRequest): Promise<{ runId: string }>;
}

export abstract class DeploymentRevisionReader {
  abstract isActive(tenantId: string, revisionId: string): Promise<boolean>;
}

export abstract class TenantLimitReader {
  abstract assertCanCreateWebhook(tenantId: string): Promise<void>;
  abstract assertCanUseWebhook(tenantId: string): Promise<void>;
}

export class UnconfiguredCloudRunDispatcher extends CloudRunDispatcher {
  async enqueue(): Promise<{ runId: string }> {
    throw new Error('Cloud execution dispatcher is not configured');
  }
}

export class PermissiveDeploymentRevisionReader extends DeploymentRevisionReader {
  async isActive(): Promise<boolean> {
    return true;
  }
}

export class PermissiveTenantLimitReader extends TenantLimitReader {
  async assertCanCreateWebhook(): Promise<void> {}
  async assertCanUseWebhook(): Promise<void> {}
}
