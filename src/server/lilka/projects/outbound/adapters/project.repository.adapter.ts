import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProjectEntity } from '../../domain/entities/project.entity';
import { ProjectRepository } from '../../domain/repositories/project.repository';

@Injectable()
export class ProjectRepositoryAdapter implements ProjectRepository {
  constructor(
    @InjectPinoLogger(ProjectRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ProjectEntity)
    private readonly repo: Repository<ProjectEntity>,
  ) {
    this.logger.setContext(ProjectRepository.name);
  }

  async findAll(): Promise<ProjectEntity[]> {
    this.logger.info('input={}');
    const result = await this.repo.find({
      order: { updatedAt: 'DESC' },
    });
    this.logger.debug('completed');
    return result.map((entity) => this.normalize(entity));
  }

  async findById(id: string): Promise<ProjectEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = await this.repo.findOne({ where: { id: id as string } });
    this.logger.debug('completed');
    return result ? this.normalize(result) : null;
  }

  async findByHarnessRepositoryPath(path: string): Promise<ProjectEntity | null> {
    this.logger.debug(`input=${path}`);
    const result = await this.repo.findOne({ where: { harnessRepositoryPath: path } });
    this.logger.debug('completed');
    return result ? this.normalize(result) : null;
  }

  async create(data: Partial<ProjectEntity>): Promise<ProjectEntity> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const entity = this.repo.create(data);
    try {
      const result = await runSerializedRepositoryWrite(this.repo, () => this.repo.save(entity));
      this.logger.debug('completed');
      return this.normalize(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/UNIQUE constraint failed/i.test(message) && /name/i.test(message)) {
        throw new ConflictException(`Project with name "${data.name}" already exists`);
      }
      throw error;
    }
  }

  async update(id: string, data: Partial<ProjectEntity>): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id, data })}`);
    try {
      // biome-ignore lint/suspicious/noExplicitAny: TypeORM QueryDeepPartialEntity type mismatch with Partial<Entity>
      await runSerializedRepositoryWrite(this.repo, () => this.repo.update(id as string, data as any));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Backstop the code-level 1:1 check against concurrent writers: the partial
      // unique index on harnessRepositoryPath is the authoritative guard.
      if (/UNIQUE constraint failed: .*harnessRepositoryPath/i.test(message) || /IDX_project_harness_repository_path/i.test(message)) {
        throw new ConflictException('Este repositório de harness já está vinculado a outro projeto. Cada harness pertence a um único projeto.');
      }
      throw error;
    }
    this.logger.debug('completed');
  }

  async markPendingSyncPush(id: string): Promise<void> {
    await this.update(id, { pendingSyncPush: true });
  }

  async clearPendingSyncPush(id: string): Promise<void> {
    await this.update(id, { pendingSyncPush: false });
  }

  async delete(id: string): Promise<void> {
    this.logger.debug(`input=${id}`);
    await runSerializedRepositoryWrite(this.repo, () => this.repo.delete(id as string));
    this.logger.debug('completed');
  }

  async clearAllEmojis(): Promise<void> {
    this.logger.info('input={}');
    await this.repo.createQueryBuilder().update(ProjectEntity).set({ emoji: null }).where('emoji IS NOT NULL').execute();
    this.logger.debug('completed');
  }

  private normalize(entity: ProjectEntity): ProjectEntity {
    entity.linkedAgentIds = entity.linkedAgentIds ?? [];
    entity.linkedAgencyIds = entity.linkedAgencyIds ?? (entity.linkedAgencyId ? [entity.linkedAgencyId] : []);
    return entity;
  }
}
