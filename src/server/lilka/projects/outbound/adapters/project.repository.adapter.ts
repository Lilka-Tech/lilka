import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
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

  async create(data: Partial<ProjectEntity>): Promise<ProjectEntity> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const entity = this.repo.create(data);
    const result = await this.repo.save(entity);
    this.logger.debug('completed');
    return this.normalize(result);
  }

  async update(id: string, data: Partial<ProjectEntity>): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id, data })}`);
    // biome-ignore lint/suspicious/noExplicitAny: TypeORM QueryDeepPartialEntity type mismatch with Partial<Entity>
    await this.repo.update(id as string, data as any);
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
    await this.repo.delete(id as string);
    this.logger.debug('completed');
  }

  async clearAllEmojis(): Promise<void> {
    this.logger.info('input={}');
    await this.repo.createQueryBuilder().update(ProjectEntity).set({ emoji: null }).execute();
    this.logger.debug('completed');
  }

  private normalize(entity: ProjectEntity): ProjectEntity {
    entity.linkedAgentIds = entity.linkedAgentIds ?? [];
    entity.linkedAgencyIds = entity.linkedAgencyIds ?? (entity.linkedAgencyId ? [entity.linkedAgencyId] : []);
    return entity;
  }
}
