import { Injectable } from '@nestjs/common';
import { buildHarnessRef, type HarnessRefType, parseHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import { ProjectSyncMappingRepository } from '../repositories/project-sync-mapping.repository';

@Injectable()
export class HarnessRefResolverService {
  constructor(private readonly mappingRepository: ProjectSyncMappingRepository) {}

  async getOrCreateHarnessRef(projectId: string, entityType: HarnessRefType, localId: string): Promise<string> {
    const existing = await this.mappingRepository.findByLocalId(projectId, entityType, localId);
    if (existing) {
      return existing.harnessRef;
    }

    const harnessRef = buildHarnessRef(entityType, localId);
    await this.mappingRepository.upsert({
      projectId,
      entityType,
      harnessRef,
      localId,
    });
    return harnessRef;
  }

  async resolveLocalId(projectId: string, harnessRef: string): Promise<string | null> {
    const mapping = await this.mappingRepository.findByHarnessRef(projectId, harnessRef);
    if (mapping?.localId) {
      return mapping.localId;
    }

    try {
      const parsed = parseHarnessRef(harnessRef);
      return parsed.id;
    } catch {
      return null;
    }
  }

  /**
   * Resolves only durable project mappings.
   *
   * Snapshot refs are portable identities (for example `command:main`), not
   * local entity IDs. Import/reconciliation must therefore never use the
   * legacy `type:id` parser fallback from `resolveLocalId`, otherwise a first
   * import is mistaken for an update of local ID `main`.
   */
  async resolveMappedLocalId(projectId: string, harnessRef: string): Promise<string | null> {
    return (await this.mappingRepository.findByHarnessRef(projectId, harnessRef))?.localId ?? null;
  }

  async registerMapping(input: {
    projectId: string;
    entityType: HarnessRefType;
    harnessRef: string;
    localId: string;
    remoteRef?: string | null;
  }): Promise<void> {
    await this.mappingRepository.upsert(input);
  }

  async reserveCopy(projectId: string, entityType: HarnessRefType, harnessRef: string): Promise<{ ownerToken: string | null; localId: string | null }> {
    const ownerToken = crypto.randomUUID();
    const reservation = await this.mappingRepository.reserve({ projectId, entityType, harnessRef, ownerToken });
    return { ownerToken: reservation.acquired ? ownerToken : null, localId: reservation.localId };
  }

  async waitForCopy(projectId: string, harnessRef: string, timeoutMs = 10_000): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const mapping = await this.mappingRepository.findByHarnessRef(projectId, harnessRef);
      if (mapping?.localId) return mapping.localId;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return null;
  }

  releaseCopy(projectId: string, harnessRef: string, ownerToken: string): Promise<void> {
    return this.mappingRepository.releaseReservation(projectId, harnessRef, ownerToken);
  }
}
