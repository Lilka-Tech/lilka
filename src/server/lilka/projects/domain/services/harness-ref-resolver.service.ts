import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { buildHarnessRef, type HarnessRefType, parseHarnessRef } from '@/server/shared/helpers/harness-ref.helper';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProjectSyncMappingRepository } from '../repositories/project-sync-mapping.repository';

@Injectable()
export class HarnessRefResolverService {
  constructor(
    private readonly mappingRepository: ProjectSyncMappingRepository,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async legacyEventAliases(projectId: string): Promise<Record<string, string>> {
    const eventTypes = new Set(['agent', 'agency', 'command', 'conversation', 'message', 'step', 'task', 'task-comment', 'trace', 'improvement']);
    const mappings = await this.mappingRepository.findByProjectId(projectId);
    const aliases: Record<string, string> = {};
    for (const mapping of mappings) {
      if (!mapping.localId || !eventTypes.has(mapping.entityType)) continue;
      const typed = this.typedCheckpointRef(mapping.entityType, mapping.harnessRef);
      const canonical = typed
        ? (mappings.find(
            (candidate) =>
              candidate.entityType === mapping.entityType &&
              candidate.localId === mapping.localId &&
              !this.typedCheckpointRef(candidate.entityType, candidate.harnessRef),
          )?.harnessRef ?? typed)
        : mapping.harnessRef;
      for (const legacy of [buildHarnessRef(mapping.entityType, mapping.localId), ...(typed ? [typed] : [])]) {
        if (legacy === canonical) continue;
        if (aliases[legacy] && aliases[legacy] !== canonical) throw new Error('Harness checkpoint reference conflicts with another entity');
        aliases[legacy] = canonical;
      }
    }
    return aliases;
  }

  async getOrCreateHarnessRef(projectId: string, entityType: HarnessRefType, localId: string): Promise<string> {
    const resolve = () => this.getOrCreateOwned(projectId, entityType, localId);
    return this.dataSource ? serializeDataSourceWrite(this.dataSource, resolve) : resolve();
  }

  private async getOrCreateOwned(projectId: string, entityType: HarnessRefType, localId: string): Promise<string> {
    const existing = await this.mappingRepository.findByLocalId(projectId, entityType, localId);
    const typed = existing && this.typedCheckpointRef(entityType, existing.harnessRef);
    if (existing && !typed) return existing.harnessRef;

    let harnessRef = typed || buildHarnessRef(entityType, localId);
    if (existing) {
      const mappings = await this.mappingRepository.findByProjectId(projectId);
      const canonical = mappings.find(
        (mapping) => mapping.entityType === entityType && mapping.localId === localId && !this.typedCheckpointRef(entityType, mapping.harnessRef),
      );
      if (canonical) harnessRef = canonical.harnessRef;
      const owner = await this.mappingRepository.findByHarnessRef(projectId, harnessRef);
      if (owner) {
        if (owner.localId !== localId || owner.entityType !== entityType) throw new Error('Harness checkpoint reference conflicts with another entity');
        return owner.harnessRef;
      }
    }
    await this.mappingRepository.upsert({ projectId, entityType, harnessRef, localId });
    return harnessRef;
  }

  private typedCheckpointRef(type: HarnessRefType, ref: string): string | null {
    if ((type !== 'task' && type !== 'trace') || !ref.startsWith('tool:')) return null;
    const id = ref.slice('tool:'.length);
    return z.uuid().safeParse(id).success ? buildHarnessRef(type, id) : null;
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

  async findMappedHarnessRef(projectId: string, entityType: HarnessRefType, localId: string): Promise<string | null> {
    return (await this.mappingRepository.findByLocalId(projectId, entityType, localId))?.harnessRef ?? null;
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
