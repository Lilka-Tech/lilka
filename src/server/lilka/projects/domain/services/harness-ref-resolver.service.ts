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

  async registerMapping(input: {
    projectId: string;
    entityType: HarnessRefType;
    harnessRef: string;
    localId: string;
    remoteRef?: string | null;
  }): Promise<void> {
    await this.mappingRepository.upsert(input);
  }
}
