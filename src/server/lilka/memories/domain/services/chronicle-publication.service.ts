import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ChronicleEntriesSchema, type ChronicleEntry } from '../chronicle-content';
import { ChronicleEntity } from '../entities/chronicle.entity';
import { CurationBatchEntity } from '../entities/curation-batch.entity';

@Injectable()
export class ChroniclePublicationService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Execution fields come from the task runner, never model-provided arguments. */
  async publish(
    input: {
      batchId: string;
      leaseToken: string;
      principalId: string;
      taskId: string;
      agencyVersion: string;
      promptVersion: string;
      localDate: string;
      summary: string;
      sourceIds: string[];
      baseRevision?: number;
      entries?: ChronicleEntry[];
    },
    now = new Date(),
  ): Promise<ChronicleEntity> {
    if (!input.summary.trim() || input.summary.length > 100_000) throw new Error('Chronicle summary must contain between 1 and 100000 characters');
    if (!input.sourceIds.length) throw new Error('Chronicle requires evidence');
    const entries = input.entries === undefined ? null : ChronicleEntriesSchema.parse(input.entries);
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const batch = await manager.getRepository(CurationBatchEntity).findOneBy({ id: input.batchId });
      if (
        !batch ||
        batch.purpose !== 'chronicle' ||
        batch.authority.principalId !== input.principalId ||
        batch.state !== 'running' ||
        batch.leaseToken !== input.leaseToken ||
        !batch.leaseUntil ||
        batch.leaseUntil <= now
      ) {
        throw new Error('Chronicle publication requires a valid authorized batch lease');
      }
      const sources = [...new Set(input.sourceIds)].map((id) => {
        const source = batch.sources.find((item) => item.id === id && item.localDate === input.localDate);
        if (!source) throw new Error('Chronicle cited evidence outside its authorized batch or day');
        return source;
      });
      const repo = manager.getRepository(ChronicleEntity);
      const scope = { scopeType: batch.authority.target.type, scopeId: batch.authority.target.id, localDate: input.localDate };
      const priorBatch = await repo.findOne({ where: { ...scope, batchId: batch.id } });
      if (priorBatch) {
        if (JSON.stringify(priorBatch.entries ?? null) !== JSON.stringify(entries)) throw new Error('Published Chronicle entries cannot be overwritten');
        const currentBatchIds = new Set(batch.sources.map((source) => source.id));
        if (
          priorBatch.summary !== input.summary ||
          JSON.stringify(
            priorBatch.sources
              .filter((source) => currentBatchIds.has(source.id))
              .map((source) => source.id)
              .sort(),
          ) !== JSON.stringify(sources.map((source) => source.id).sort())
        ) {
          throw new Error('A published batch revision cannot be overwritten');
        }
        return priorBatch;
      }
      const previous = await repo.findOne({ where: scope, order: { revision: 'DESC' } });
      if ((input.baseRevision ?? 0) !== (previous?.revision ?? 0))
        throw new Error('Chronicle revision changed; read the latest daily Chronicle before publishing');
      const combinedSources = new Map((previous?.sources ?? []).map((source) => [source.id, source]));
      for (const source of sources) combinedSources.set(source.id, source);
      for (const entry of entries ?? []) {
        if (entry.sourceIds.some((id) => !combinedSources.has(id))) throw new Error('Chronicle entry cited evidence outside the daily provenance');
      }
      return repo.save(
        repo.create({
          ...scope,
          revision: (previous?.revision ?? 0) + 1,
          summary: input.summary,
          entries,
          sources: [...combinedSources.values()],
          batchId: batch.id,
          taskId: input.taskId,
          agencyVersion: input.agencyVersion,
          promptVersion: input.promptVersion,
        }),
      );
    });
  }
}
