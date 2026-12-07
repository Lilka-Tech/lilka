import type { CloudAppRevisionInput } from '../dtos/cloud-app-revision.dto';

export interface PublishedCloudAppRevision {
  id: string;
  digest: string;
  appId: string;
}

export abstract class CloudAppRevisionRepository {
  abstract createApp(tenantId: string, projectId: string, name: string): Promise<{ id: string }>;
  abstract projectForApp(tenantId: string, appId: string): Promise<string | null>;
  abstract read(
    tenantId: string,
    appId: string,
    revisionId?: string,
    path?: string,
  ): Promise<{
    id: string;
    digest: string;
    active: boolean;
    files: Array<{ path: string; checksum: string; size: number }>;
    agencies: string[];
    modules: string[];
    contents: string | null;
  }>;
  abstract publish(tenantId: string, actorId: string, projectId: string, digest: string, manifest: CloudAppRevisionInput): Promise<PublishedCloudAppRevision>;
}
