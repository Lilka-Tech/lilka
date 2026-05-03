import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProjectMemberEntity } from '../entities/project-member.entity';

@Injectable()
export class ProjectMemberRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ProjectMemberEntity)
    private readonly repo: Repository<ProjectMemberEntity>,
  ) {
    this.logger.setContext(ProjectMemberRepository.name);
  }

  async findAll(): Promise<ProjectMemberEntity[]> {
    this.logger.info('input={}');
    const result = await this.repo.find();
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<ProjectMemberEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.repo.findOne({ where: { id } });
    this.logger.info('completed');
    return result ?? null;
  }

  async findByProjectAndUser(projectId: string, userId: string): Promise<ProjectMemberEntity | null> {
    this.logger.info(`input=${JSON.stringify({ projectId, userId })}`);
    const result = await this.repo.findOne({ where: { projectId, userId } });
    this.logger.info('completed');
    return result ?? null;
  }

  async findByProject(projectId: string): Promise<ProjectMemberEntity[]> {
    this.logger.info(`input=${projectId}`);
    const result = await this.repo.find({ where: { projectId } });
    this.logger.info('completed');
    return result;
  }

  async create(data: Partial<ProjectMemberEntity>): Promise<ProjectMemberEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const entity = this.repo.create(data);
    const result = await this.repo.save(entity);
    this.logger.info('completed');
    return result;
  }

  async update(id: string, data: Partial<ProjectMemberEntity>): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, data })}`);
    // biome-ignore lint/suspicious/noExplicitAny: TypeORM QueryDeepPartialEntity type mismatch with Partial<Entity>
    await this.repo.update(id, data as any);
    this.logger.info('completed');
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`input=${id}`);
    await this.repo.delete(id);
    this.logger.info('completed');
  }

  async deleteByProjectAndUser(projectId: string, userId: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ projectId, userId })}`);
    await this.repo.delete({ projectId, userId });
    this.logger.info('completed');
  }
}
