import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import type { AssetType } from '../entities/project-asset.entity';
import { ProjectAssetEntity } from '../entities/project-asset.entity';

@Injectable()
export class ProjectAssetRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ProjectAssetEntity)
    private readonly repo: Repository<ProjectAssetEntity>,
  ) {
    this.logger.setContext(ProjectAssetRepository.name);
  }

  async findAll(): Promise<ProjectAssetEntity[]> {
    this.logger.info('input={}');
    const result = await this.repo.find({
      order: { createdAt: 'DESC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<ProjectAssetEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.repo.findOne({ where: { id } });
    this.logger.info('completed');
    return result ?? null;
  }

  async findByProject(projectId: string): Promise<ProjectAssetEntity[]> {
    this.logger.info(`input=${projectId}`);
    const result = await this.repo.find({
      where: { projectId },
      order: { createdAt: 'DESC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findByProjectAndType(projectId: string, assetType: AssetType): Promise<ProjectAssetEntity[]> {
    this.logger.info(`input=${JSON.stringify({ projectId, assetType })}`);
    const result = await this.repo.find({
      where: { projectId, assetType },
      order: { createdAt: 'DESC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findByProjectAndAsset(
    projectId: string,
    assetType: AssetType,
    assetId: string,
  ): Promise<ProjectAssetEntity | null> {
    this.logger.info(`input=${JSON.stringify({ projectId, assetType, assetId })}`);
    const result = await this.repo.findOne({
      where: { projectId, assetType, assetId },
    });
    this.logger.info('completed');
    return result ?? null;
  }

  async create(data: Partial<ProjectAssetEntity>): Promise<ProjectAssetEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const entity = this.repo.create(data);
    const result = await this.repo.save(entity);
    this.logger.info('completed');
    return result;
  }

  async update(id: string, data: Partial<ProjectAssetEntity>): Promise<void> {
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
}
