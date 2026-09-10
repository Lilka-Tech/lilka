import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabEntity } from '../entities/knowledge-lab.entity';

/** Reserved name for the per-project default Knowledge Lab. */
export const DEFAULT_KNOWLEDGE_LAB_NAME = 'Project Memory';

/**
 * Guarantees that every project has exactly one default Knowledge Lab. The default lab is the
 * ingestion target for the project's own memories, chronicles and conversations. Ordinary lab
 * operations must not create, rename or delete it — this service is the sole authority.
 *
 * Idempotent and concurrency-safe: it serializes the write and re-checks under the lock, so
 * repeated calls (project creation + startup backfill + retries) never produce duplicates.
 */
@Injectable()
export class EnsureProjectDefaultKnowledgeLabService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Returns the existing default lab id for a project, or null when none exists yet. */
  async findDefaultLabId(projectId: UUID): Promise<UUID | null> {
    const rows = (await this.dataSource.query('SELECT id FROM knowledge_lab_entity WHERE projectId = ? AND isDefault = 1 LIMIT 1', [projectId])) as Array<{
      id: UUID;
    }>;
    return rows[0]?.id ?? null;
  }

  /** Ensures a default lab exists for the project and returns its id. */
  async ensureForProject(projectId: UUID): Promise<UUID> {
    const existing = await this.findDefaultLabId(projectId);
    if (existing) return existing;

    return runSerializedTransaction(this.dataSource, async (manager) => {
      const repository = manager.getRepository(KnowledgeLabEntity);
      // Re-check under the write lock to avoid a duplicate created by a concurrent caller.
      const found = await repository.findOne({ where: { projectId, isDefault: true } });
      if (found) return found.id;

      // Avoid colliding with an existing user lab that happens to use the reserved name.
      const name = await this.resolveAvailableName(manager, projectId);
      const created = await repository.save(
        repository.create({
          name,
          description: "This project's own memories, chronicles and conversations, ingested for retrieval.",
          projectId,
          tags: [],
          status: 'active',
          isDefault: true,
          autoIngestConversations: false,
        }),
      );
      return created.id;
    });
  }

  private async resolveAvailableName(manager: { query: (sql: string, params: unknown[]) => Promise<unknown> }, projectId: UUID): Promise<string> {
    const base = DEFAULT_KNOWLEDGE_LAB_NAME;
    for (let attempt = 0; attempt < 50; attempt++) {
      const candidate = attempt === 0 ? base : `${base} ${attempt + 1}`;
      const rows = (await manager.query('SELECT 1 FROM knowledge_lab_entity WHERE projectId = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1', [
        projectId,
        candidate,
      ])) as unknown[];
      if (rows.length === 0) return candidate;
    }
    // Extremely unlikely; fall back to a unique suffix.
    return `${base} ${Date.now()}`;
  }
}
