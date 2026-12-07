import type { CloudModulePublishInput } from '../dtos/cloud-app-revision.dto';

export abstract class CloudAppModuleRepository {
  abstract publish(tenantId: string, input: CloudModulePublishInput): Promise<{ id: string; digest: string }>;
  abstract share(tenantId: string, versionId: string, recipientTenantId: string): Promise<void>;
  abstract activeModule(
    tenantId: string,
    appId: string,
    revisionId: string,
    name: string,
  ): Promise<{
    projectId: string;
    module: {
      versionId: string;
      digest: string;
      configuration: Record<string, string | number | boolean>;
      files: Array<{ path: string; objectKey: string; checksum: string; size: number }>;
    };
  } | null>;
}
