import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CloudProjectFileStorePort, type FileBlobRef } from '../domain/cloud-project-file.port';
import type { CloudAppRevisionInput } from '../domain/dtos/cloud-app-revision.dto';
import { CloudAppRevisionRepository, type PublishedCloudAppRevision } from '../domain/repositories/cloud-app-revision.repository';

@Injectable()
export class TypeOrmCloudAppRevisionRepository extends CloudAppRevisionRepository {
  constructor(
    private readonly data: DataSource,
    private readonly store: CloudProjectFileStorePort,
  ) {
    super();
  }

  async createApp(tenantId: string, projectId: string, name: string): Promise<{ id: string }> {
    const [app] = await this.data.query(
      `INSERT INTO cloud_app ("tenantId","projectId",name)
       SELECT $1, id, $3 FROM api_project WHERE id=$2 AND "tenantId"=$1
       ON CONFLICT ("tenantId",name) DO NOTHING RETURNING id`,
      [tenantId, projectId, name],
    );
    if (!app) throw new ConflictException('Cloud app could not be created for this project and name');
    return app;
  }

  async projectForApp(tenantId: string, appId: string): Promise<string | null> {
    const [app] = await this.data.query('SELECT "projectId" FROM cloud_app WHERE "tenantId"=$1 AND id=$2', [tenantId, appId]);
    return app?.projectId ?? null;
  }

  async read(tenantId: string, appId: string, revisionId?: string, path?: string) {
    const [row] = await this.data.query(
      `SELECT r.id,r.digest,r.manifest,(a."activeRevisionId" IS NOT DISTINCT FROM r.id) AS active
         FROM cloud_app a JOIN cloud_app_revision r ON r."tenantId"=a."tenantId" AND r."appId"=a.id
        WHERE a."tenantId"=$1 AND a.id=$2 AND r.id=COALESCE($3::uuid,a."activeRevisionId")`,
      [tenantId, appId, revisionId ?? null],
    );
    if (!row) throw new NotFoundException('Cloud app revision not found');
    const files: Array<FileBlobRef & { path: string }> = row.manifest.files;
    let contents: string | null = null;
    if (path !== undefined) {
      const file = files.find((entry) => entry.path === path);
      if (!file) throw new NotFoundException('App file not found');
      if (!this.store) throw new ServiceUnavailableException('Cloud project file storage is unavailable');
      contents = Buffer.from(await this.store.read(file, tenantId)).toString('base64');
    }
    return {
      id: row.id,
      digest: row.digest,
      active: row.active,
      contents,
      files: files.map(({ path, checksum, size }) => ({ path, checksum, size })),
      agencies: row.manifest.agencies.map((agency: { name: string }) => agency.name),
      modules: row.manifest.modules.map((module: { name: string }) => module.name),
    };
  }

  async publish(tenantId: string, actorId: string, projectId: string, digest: string, manifest: CloudAppRevisionInput): Promise<PublishedCloudAppRevision> {
    return this.data.transaction(async (manager) => {
      const [app] = await manager.query('SELECT id FROM cloud_app WHERE "tenantId"=$1 AND id=$2 AND "projectId"=$3 FOR UPDATE', [
        tenantId,
        manifest.appId,
        projectId,
      ]);
      if (!app) throw new BadRequestException('Cloud app is unavailable');
      const [existing] = await manager.query('SELECT id,digest,"appId" FROM cloud_app_revision WHERE "tenantId"=$1 AND "appId"=$2 AND digest=$3', [
        tenantId,
        manifest.appId,
        digest,
      ]);
      if (existing) return existing;

      const files = await manager.query(
        `SELECT path,"objectKey",checksum,size FROM cloud_project_file
          WHERE "tenantId"=$1 AND "projectId"=$2 AND path=ANY($3::text[]) AND state <> 'archived' FOR SHARE`,
        [tenantId, projectId, manifest.files.map((file) => file.path)],
      );
      const byPath = new Map<string, { objectKey: string; checksum: string; size: string }>(
        files.map((file: { path: string; objectKey: string; checksum: string; size: string }) => [file.path, file]),
      );
      for (const file of manifest.files) {
        if (byPath.get(file.path)?.checksum !== file.checksum) throw new BadRequestException('App file is unavailable at the requested checksum');
      }

      const agencyIds = [...new Set(manifest.agencies.map((agency) => agency.deploymentRevisionId))];
      const agencies = await manager.query(
        `SELECT r.id, r.bindings FROM cloud_deployment_revision r JOIN cloud_artifact a ON a.digest=r."artifactDigest"
          WHERE r."tenantId"=$1 AND r.id=ANY($2::uuid[]) AND r."targetKind"='agency'
            AND a."publisherId"=$1::uuid::text AND a.status='approved' AND a."suspendedAt" IS NULL`,
        [tenantId, agencyIds],
      );
      if (agencies.length !== agencyIds.length) throw new BadRequestException('Agency revision is unavailable for this tenant');
      const secretIds = [...new Set(manifest.secrets.map((secret) => secret.secretId))];
      const secrets = await manager.query(`SELECT id FROM cloud_secret_metadata WHERE "tenantId"=$1 AND id=ANY($2::uuid[]) AND status='active'`, [
        tenantId,
        secretIds,
      ]);
      if (secrets.length !== secretIds.length) throw new BadRequestException('Secret reference is unavailable for this tenant');

      const declaredSecrets = new Map(manifest.secrets.map((secret) => [secret.name, secret.secretId]));
      for (const agency of agencies) {
        if (Object.entries(agency.bindings ?? {}).some(([name, secretId]) => declaredSecrets.get(name) !== secretId)) {
          throw new BadRequestException('Agency bindings must match the app secret references');
        }
      }

      const moduleIds = [...new Set(manifest.modules.map((module) => module.versionId))];
      const modules: Array<{
        id: string;
        tenantId: string;
        digest: string;
        manifest: {
          files: Array<FileBlobRef & { path: string }>;
          parameters: Record<string, string>;
        };
      }> = await manager.query(
        `SELECT m.id,m."tenantId",m.digest,m.manifest FROM cloud_app_module_version m
          WHERE m.id=ANY($2::uuid[]) AND (m."tenantId"=$1 OR EXISTS (
            SELECT 1 FROM cloud_app_module_grant g WHERE g."versionId"=m.id AND g."tenantId"=$1
          ))`,
        [tenantId, moduleIds],
      );
      if (modules.length !== moduleIds.length) throw new BadRequestException('Module version is unavailable for this tenant');

      if (!this.store) throw new ServiceUnavailableException('Cloud project file storage is unavailable');
      const pinnedModules: Array<CloudAppRevisionInput['modules'][number] & { digest: string; files: Array<FileBlobRef & { path: string }> }> = [];
      for (const selected of manifest.modules) {
        const module = modules.find((entry) => entry.id === selected.versionId)!;
        const parameters = Object.entries(module.manifest.parameters);
        if (
          Object.keys(selected.configuration).length !== parameters.length ||
          parameters.some(([key, type]) => !Object.hasOwn(selected.configuration, key) || typeof selected.configuration[key] !== type)
        )
          throw new BadRequestException('Module configuration does not match the version parameters');
        const files: Array<FileBlobRef & { path: string }> = [];
        for (const file of module.manifest.files) {
          const bytes = await this.store.read(file, module.tenantId);
          files.push({ path: file.path, ...(await this.store.put(tenantId, manifest.appId, bytes)) });
        }
        pinnedModules.push({ ...selected, digest: module.digest, files });
      }
      const pinnedFiles: Array<FileBlobRef & { path: string }> = [];
      for (const file of manifest.files) {
        const source = byPath.get(file.path)!;
        const bytes = await this.store.read({ ...source, size: Number(source.size) }, tenantId);
        const pinned = await this.store.put(tenantId, manifest.appId, bytes);
        pinnedFiles.push({ path: file.path, ...pinned });
      }
      const [published] = await manager.query(
        `INSERT INTO cloud_app_revision ("tenantId","appId",digest,manifest,"publishedBy")
         VALUES ($1,$2,$3,$4,$5) RETURNING id,digest,"appId"`,
        [tenantId, manifest.appId, digest, { ...manifest, files: pinnedFiles, modules: pinnedModules }, actorId],
      );
      await manager.query(
        `INSERT INTO cloud_audit_event ("tenantId","correlationId","actorId",action,details)
         VALUES ($1,$2,$3,'cloud_app.revision_published',$4)`,
        [tenantId, randomUUID(), actorId, { appId: manifest.appId, revisionId: published.id }],
      );
      return published;
    });
  }
}
