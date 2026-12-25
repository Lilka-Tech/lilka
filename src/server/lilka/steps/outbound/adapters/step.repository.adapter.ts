import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager, In, IsNull, type Repository } from 'typeorm';
import { compareAgencySteps } from '@/server/shared/constants/step-kind.constants';
import { runSerializedRepositoryWrite, runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { StepEntity } from '../../domain/entities/step.entity';
import { StepCreateData, StepRepository, StepUpdateData } from '../../domain/repositories/step.repository';

@Injectable()
export class StepRepositoryAdapter implements StepRepository {
  constructor(
    @InjectPinoLogger(StepRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(StepEntity)
    private readonly repository: Repository<StepEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async runInTransaction<T>(work: (repository: StepRepository) => Promise<T>): Promise<T> {
    return runSerializedTransaction(this.dataSource, async (manager) =>
      work(new StepRepositoryAdapter(this.logger, manager.getRepository(StepEntity), this.dataSource)),
    );
  }

  async remapStepReferences(duplicateIds: string[], canonicalId: string): Promise<boolean> {
    if (duplicateIds.length === 0) return true;
    const manager = this.repository.manager;
    for (const metadata of this.dataSource.entityMetadatas) {
      await this.remapEntityMetadata(manager, metadata, new Set(duplicateIds), canonicalId);
    }
    return true;
  }

  private async remapEntityMetadata(
    manager: EntityManager,
    metadata: (typeof this.dataSource.entityMetadatas)[number],
    duplicateIds: Set<string>,
    canonicalId: string,
  ): Promise<void> {
    const primary = metadata.primaryColumns[0];
    if (!primary) return;
    const columns = metadata.columns.filter((column) => !column.isPrimary);
    if (columns.length === 0) return;
    const quoteIdentifier = (identifier: string) => this.dataSource.driver.escape(identifier);
    const table = quoteIdentifier(metadata.tablePath);
    const selected = [primary, ...columns].map((column) => quoteIdentifier(column.databaseName)).join(', ');
    const rows = (await manager.query(`SELECT ${selected} FROM ${table}`)) as Array<Record<string, unknown>>;
    for (const row of rows) {
      const updates: Record<string, unknown> = {};
      for (const column of columns) {
        const stored = row[column.databaseName];
        const next = this.remapStoredValue(stored, column.type, duplicateIds, canonicalId);
        if (next !== stored) updates[column.databaseName] = next;
      }
      const entries = Object.entries(updates);
      if (entries.length === 0) continue;
      const assignments = entries.map(([name]) => `${quoteIdentifier(name)} = ?`).join(', ');
      await manager.query(`UPDATE ${table} SET ${assignments} WHERE ${quoteIdentifier(primary.databaseName)} = ?`, [
        ...entries.map(([, value]) => value),
        row[primary.databaseName],
      ]);
    }
  }

  private remapStoredValue(value: unknown, columnType: unknown, duplicateIds: Set<string>, canonicalId: string): unknown {
    if (typeof value !== 'string') return value;
    if (columnType === 'simple-json') {
      try {
        const parsed = JSON.parse(value);
        const remapped = this.remapJsonValue(parsed, duplicateIds, canonicalId);
        return remapped.changed ? JSON.stringify(remapped.value) : value;
      } catch {
        return value;
      }
    }
    if (columnType === 'simple-array') {
      const values = value.split(',');
      const remapped = values.map((item) => (duplicateIds.has(item) ? canonicalId : item));
      return remapped.some((item, index) => item !== values[index]) ? remapped.join(',') : value;
    }
    return duplicateIds.has(value) ? canonicalId : value;
  }

  private remapJsonValue(value: unknown, duplicateIds: Set<string>, canonicalId: string): { value: unknown; changed: boolean } {
    if (typeof value === 'string') return duplicateIds.has(value) ? { value: canonicalId, changed: true } : { value, changed: false };
    if (Array.isArray(value)) {
      let changed = false;
      const next = value.map((item) => {
        const remapped = this.remapJsonValue(item, duplicateIds, canonicalId);
        changed ||= remapped.changed;
        return remapped.value;
      });
      return { value: next, changed };
    }
    if (value && typeof value === 'object') {
      let changed = false;
      const next = Object.fromEntries(
        Object.entries(value).map(([key, item]) => {
          const remapped = this.remapJsonValue(item, duplicateIds, canonicalId);
          changed ||= remapped.changed;
          return [key, remapped.value];
        }),
      );
      return { value: next, changed };
    }
    return { value, changed: false };
  }

  async findAll(options: { limit?: number; offset?: number } = {}): Promise<{ data: StepEntity[]; total: number }> {
    this.logger.debug(`input=${JSON.stringify(options)}`);
    const { limit = 50, offset = 0 } = options;
    const [data, total] = await this.repository.findAndCount({
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren'],
      take: limit,
      skip: offset,
    });
    const result = { data, total };
    this.logger.debug('completed');
    return result;
  }

  async findById(id: string): Promise<StepEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = this.repository.findOne({
      where: { id: id as UUID },
      relations: ['agency', 'agent', 'subAgency', 'parent', 'parallelChildren'],
    });
    this.logger.debug('completed');
    return result;
  }

  async findByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.debug(`input=${agencyId}`);
    const result = await this.repository.find({
      where: { agencyId: agencyId as UUID },
      relations: ['agent', 'subAgency', 'parent', 'parallelChildren'],
    });
    this.logger.debug('completed');
    return (await result).sort(compareAgencySteps);
  }

  async findSequenceByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.debug(`input=${agencyId}`);
    const result = await this.repository.find({
      where: { agencyId: agencyId as UUID, parentId: IsNull() },
      relations: [
        'agent',
        'agent.model',
        'agent.model.provider',
        'parent',
        'subAgency',
        'parallelChildren',
        'parallelChildren.agent',
        'parallelChildren.agent.model',
        'parallelChildren.agent.model.provider',
      ],
    });
    this.logger.debug('completed');
    return result.sort(compareAgencySteps);
  }

  async create(data: StepCreateData): Promise<StepEntity> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const step = this.repository.create({
      agencyId: data.agencyId as UUID,
      agentId: data.agentId as UUID | undefined,
      subAgencyId: data.subAgencyId as UUID | undefined,
      name: data.name,
      curationStage: data.curationStage ?? null,
      description: data.description,
      parentId: data.parentId as UUID | undefined,
      numberOfReexecutions: data.numberOfReexecutions,
      allowedNextStepIds: data.allowedNextStepIds ?? [],
      returnStepId: (data.returnStepId ?? null) as UUID | null,
      maxRetries: data.maxRetries,
      stepKind: data.stepKind ?? 'normal',
      stationConfig: data.stationConfig ?? null,
    });
    const result = runSerializedRepositoryWrite(this.repository, () => this.repository.save(step));
    this.logger.debug('completed');
    return result;
  }

  async update(data: StepUpdateData): Promise<StepEntity | null> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const { id, parallelAgentIds: _parallelAgentIds, parallelTasks: _parallelTasks, ...rest } = data;
    const updatePayload: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) updatePayload[key] = value;
    }

    await runSerializedRepositoryWrite(this.repository, () => this.repository.update(id as UUID, updatePayload));
    const result = await this.findById(id);
    this.logger.debug('completed');
    return result;
  }

  async delete(id: string) {
    this.logger.debug(`input=${id}`);
    const result = runSerializedRepositoryWrite(this.repository, () => this.repository.delete(id as UUID));
    this.logger.debug('completed');
    return result;
  }

  async findByAgencyIdOrdered(agencyId: string, deep: boolean): Promise<StepEntity[]> {
    this.logger.debug(`input=${agencyId} deep=${deep}`);
    const result = await this.repository.find({
      where: { agencyId: agencyId as UUID },
      relations: deep ? ['agent', 'subAgency', 'parallelChildren', 'parallelChildren.agent', 'parallelChildren.subAgency'] : [],
    });
    this.logger.debug('completed');
    return result.sort(compareAgencySteps);
  }

  async findByAgencyIdsOrdered(agencyIds: string[]): Promise<StepEntity[]> {
    this.logger.debug(`input=${agencyIds.length} ids`);
    if (agencyIds.length === 0) return [];
    const result = await this.repository.find({
      where: { agencyId: In(agencyIds as UUID[]) },
    });
    this.logger.debug('completed');
    return result.sort((left, right) => left.agencyId.localeCompare(right.agencyId) || compareAgencySteps(left, right));
  }

  async findRootStepsByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.debug(`input=${agencyId}`);
    const result = await this.repository.find({
      where: { agencyId: agencyId as UUID, parentId: IsNull() },
      relations: ['agent', 'subAgency', 'parent'],
    });
    this.logger.debug(`completed`);
    return result.sort(compareAgencySteps);
  }

  async findChildrenByParentId(parentId: string): Promise<StepEntity[]> {
    this.logger.debug(`input=${parentId}`);
    const result = await this.repository.find({
      where: { parentId: parentId as UUID },
      relations: ['agent', 'subAgency', 'parent'],
    });
    this.logger.debug(`completed`);
    return result.sort(compareAgencySteps);
  }
}
