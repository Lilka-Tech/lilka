import { Injectable } from '@nestjs/common';
import { CloudArtifactDeletionContract } from '../domain/contracts/cloud-artifact-deletion.contract';
import { LocalCloudArtifactStore } from './local-cloud-artifact.store';

@Injectable()
export class ConfiguredCloudArtifactDeletionAdapter implements CloudArtifactDeletionContract {
  async delete(objectKey: string, tenantId: string): Promise<void> {
    const root = process.env.CLOUD_ARTIFACT_PATH;
    const encodedKey = process.env.CLOUD_ARTIFACT_SIGNING_KEY;
    if (!root || !encodedKey) throw Object.assign(new Error('Artifact store is not configured for deletion'), { code: 'ARTIFACT_STORE_UNCONFIGURED' });
    await new LocalCloudArtifactStore(root, Buffer.from(encodedKey, 'base64'), process.env.CLOUD_TENANT_ARTIFACT_PARTITIONS === 'true').delete(
      objectKey,
      tenantId,
    );
  }
}
