import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { canonicalize } from '../domain/cloud-manifest';
import { CloudProjectFileStorePort, type FileBlobRef } from '../domain/cloud-project-file.port';
import type { CloudModulePublishInput } from '../domain/dtos/cloud-app-revision.dto';
import { CloudAppModuleRepository } from '../domain/repositories/cloud-app-module.repository';

@Injectable()
export class TypeOrmCloudAppModuleRepository extends CloudAppModuleRepository {
  constructor(
    private readonly db: DataSource,
    private readonly files: CloudProjectFileStorePort,
  ) {
    super();
  }

  async publish(tenantId: string, input: CloudModulePublishInput) {
    if (!this.files) throw new ServiceUnavailableException('Cloud project file storage is unavailable');
    if (Object.keys(input.parameters).length > 100 || new Set(input.files.map((file) => file.path)).size !== input.files.length)
      throw new BadRequestException('Invalid module manifest');
    const files = [...input.files].sort((a, b) => a.path.localeCompare(b.path));
    const digest =
      'sha256:' +
      createHash('sha256')
        .update(canonicalize({ files, parameters: input.parameters }))
        .digest('hex');
    return this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`module:${tenantId}:${input.name}:${digest}`]);
      const [existing] = await manager.query('SELECT id,digest FROM cloud_app_module_version WHERE "tenantId"=$1 AND name=$2 AND digest=$3', [
        tenantId,
        input.name,
        digest,
      ]);
      if (existing) return existing;
      const version = randomUUID();
      const pinned: Array<FileBlobRef & { path: string }> = [];
      for (const file of files) {
        const [source] = await manager.query(
          `SELECT "objectKey",checksum,size FROM cloud_project_file WHERE "tenantId"=$1 AND "projectId"=$2
            AND path=$3 AND checksum=$4 AND state <> 'archived' FOR SHARE`,
          [tenantId, input.projectId, file.path, file.checksum],
        );
        if (!source) throw new BadRequestException('Module file is unavailable at the requested checksum');
        const bytes = await this.files.read({ ...source, size: Number(source.size) }, tenantId);
        pinned.push({ path: file.path, ...(await this.files.put(tenantId, version, bytes)) });
      }
      const [published] = await manager.query(
        `INSERT INTO cloud_app_module_version (id,"tenantId",name,digest,manifest) VALUES ($1,$2,$3,$4,$5) RETURNING id,digest`,
        [version, tenantId, input.name, digest, { files: pinned, parameters: input.parameters }],
      );
      return published;
    });
  }

  async share(tenantId: string, versionId: string, recipientTenantId: string) {
    const [owner] = await this.db.query('SELECT id FROM cloud_app_module_version WHERE "tenantId"=$1 AND id=$2', [tenantId, versionId]);
    if (!owner) throw new NotFoundException('Module version not found');
    const [recipient] = await this.db.query("SELECT id FROM api_tenant WHERE id=$1 AND status='active'", [recipientTenantId]);
    if (!recipient) throw new NotFoundException('Recipient tenant not found');
    await this.db.query('INSERT INTO cloud_app_module_grant ("versionId","tenantId") VALUES ($1,$2) ON CONFLICT DO NOTHING', [versionId, recipientTenantId]);
  }

  async activeModule(tenantId: string, appId: string, revisionId: string, name: string) {
    const [result] = await this.db.query(
      `SELECT a."projectId", m.value AS module FROM cloud_app a JOIN cloud_app_revision r
           ON r."tenantId"=a."tenantId" AND r."appId"=a.id AND r.id=a."activeRevisionId"
         CROSS JOIN LATERAL jsonb_array_elements(r.manifest->'modules') m
        WHERE a."tenantId"=$1 AND a.id=$2 AND r.id=$3 AND m.value->>'name'=$4`,
      [tenantId, appId, revisionId, name],
    );
    return result ?? null;
  }
}
