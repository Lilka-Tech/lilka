import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type DeepPartial, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AppearanceBackgroundEntity } from '../entities/appearance-background.entity';

@Injectable()
export class AppearanceBackgroundRepository {
  constructor(
    @InjectRepository(AppearanceBackgroundEntity) private readonly repository: Repository<AppearanceBackgroundEntity>,
    private readonly dataSource: DataSource,
  ) {}

  list(): Promise<AppearanceBackgroundEntity[]> {
    return serializeDataSourceWrite(this.dataSource, () => this.repository.find({ order: { isBuiltin: 'DESC', name: 'ASC' } }));
  }

  async findById(id: UUID): Promise<AppearanceBackgroundEntity> {
    const item = await serializeDataSourceWrite(this.dataSource, () => this.repository.findOne({ where: { id } }));
    if (!item) throw new NotFoundException(`Appearance background with id ${id} not found`);
    return item;
  }

  findByName(name: string): Promise<AppearanceBackgroundEntity | null> {
    return serializeDataSourceWrite(this.dataSource, () => this.repository.findOne({ where: { name } }));
  }

  async findActive(): Promise<AppearanceBackgroundEntity> {
    const item = await serializeDataSourceWrite(this.dataSource, () => this.repository.findOne({ where: { isActive: true }, order: { updatedAt: 'DESC' } }));
    if (!item) throw new NotFoundException('Active appearance background not found');
    return item;
  }

  create(input: DeepPartial<AppearanceBackgroundEntity>): Promise<AppearanceBackgroundEntity> {
    return this.repository.save(this.repository.create(input));
  }

  async update(id: UUID, input: DeepPartial<AppearanceBackgroundEntity>): Promise<AppearanceBackgroundEntity> {
    await this.repository.update(id, input as QueryDeepPartialEntity<AppearanceBackgroundEntity>);
    return this.findById(id);
  }

  async activate(id: UUID): Promise<AppearanceBackgroundEntity> {
    // The immediate unique index requires deactivation first. Serialize public
    // reads on this connection too, so they cannot observe the intermediate state.
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const existing = await manager.findOne(AppearanceBackgroundEntity, { where: { id } });
      if (!existing) throw new NotFoundException(`Appearance background with id ${id} not found`);
      await manager.createQueryBuilder().update(AppearanceBackgroundEntity).set({ isActive: false }).execute();
      await manager.update(AppearanceBackgroundEntity, { id }, { isActive: true });
      return manager.findOneOrFail(AppearanceBackgroundEntity, { where: { id } });
    });
  }

  async delete(id: UUID): Promise<void> {
    await this.repository.delete(id);
  }
}
