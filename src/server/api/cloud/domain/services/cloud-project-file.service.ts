import { Injectable } from '@nestjs/common';
import { CloudProjectFileStorePort } from '../cloud-project-file.port';
import type { CloudProjectFileState } from '../entities/cloud-project-file.entity';
import { CloudProjectFileRepository } from '../repositories/cloud-project-file.repository';

export interface FileInput {
  path: string;
  bytes: Uint8Array;
}

export interface ProjectFileManifestEntry {
  path: string;
  checksum: string;
  size: number;
  version: number;
  state: CloudProjectFileState;
}

export interface PublishResult {
  files: ProjectFileManifestEntry[];
}

export type PushResult = { status: 'ok'; version: number } | { status: 'conflict'; version: number };

/**
 * Metering hook (implemented by ProjectStorageMeteringService in T8). Kept as a port so the file
 * service does not depend on the metering implementation; metering never blocks the write.
 */
export abstract class ProjectStorageMeteringPort {
  abstract recordStorageDelta(tenantId: string, projectId: string, byteHours: number, occurredAt: Date): Promise<void>;
}

@Injectable()
export class CloudProjectFileService {
  constructor(
    private readonly repository: CloudProjectFileRepository,
    private readonly store: CloudProjectFileStorePort,
    private readonly metering: ProjectStorageMeteringPort,
  ) {}

  async publish(tenantId: string, projectId: string, files: FileInput[], occurredAt = new Date()): Promise<PublishResult> {
    const manifest: ProjectFileManifestEntry[] = [];
    let totalBytes = 0;
    for (const file of files) {
      const ref = await this.store.put(tenantId, projectId, file.bytes);
      const saved = await this.repository.insertInitial({
        tenantId,
        projectId,
        path: file.path,
        objectKey: ref.objectKey,
        checksum: ref.checksum,
        size: ref.size,
      });
      totalBytes += ref.size;
      manifest.push({ path: saved.path, checksum: saved.checksum, size: saved.size, version: saved.version, state: saved.state });
    }
    // Measure usage without ever blocking the write (CLOUD-03).
    await this.metering.recordStorageDelta(tenantId, projectId, totalBytes, occurredAt);
    return { files: manifest };
  }

  async pull(_tenantId: string, projectId: string): Promise<ProjectFileManifestEntry[]> {
    const files = await this.repository.listByProject(projectId);
    return files.map((f) => ({ path: f.path, checksum: f.checksum, size: f.size, version: f.version, state: f.state }));
  }

  async push(tenantId: string, projectId: string, file: FileInput, baseVersion: number, occurredAt = new Date()): Promise<PushResult> {
    const current = await this.repository.findByPath(projectId, file.path);
    if (current && current.version !== baseVersion) {
      return { status: 'conflict', version: current.version };
    }
    const ref = await this.store.put(tenantId, projectId, file.bytes);
    if (!current) {
      const saved = await this.repository.insertInitial({
        tenantId,
        projectId,
        path: file.path,
        objectKey: ref.objectKey,
        checksum: ref.checksum,
        size: ref.size,
      });
      await this.metering.recordStorageDelta(tenantId, projectId, ref.size, occurredAt);
      return { status: 'ok', version: saved.version };
    }
    const updated = await this.repository.updateIfVersionMatches(projectId, file.path, baseVersion, {
      objectKey: ref.objectKey,
      checksum: ref.checksum,
      size: ref.size,
    });
    if (!updated) {
      const latest = await this.repository.findByPath(projectId, file.path);
      return { status: 'conflict', version: latest?.version ?? baseVersion };
    }
    await this.metering.recordStorageDelta(tenantId, projectId, ref.size, occurredAt);
    return { status: 'ok', version: updated.version };
  }
}
