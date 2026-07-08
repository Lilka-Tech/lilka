import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DeepPartial, Repository } from 'typeorm';
import { ConnectorEntity } from '../../domain/entities/connector.entity';
import { type ConnectorCreateData, ConnectorsRepository } from '../../domain/repositories/connectors.repository';
import type { ConnectorStatus } from '../../domain/types/connector.types';

@Injectable()
export class ConnectorsRepositoryAdapter extends ConnectorsRepository {
  constructor(
    @InjectRepository(ConnectorEntity)
    private readonly repo: Repository<ConnectorEntity>,
  ) {
    super();
  }

  async findAll(): Promise<ConnectorEntity[]> {
    return this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async findById(id: string): Promise<ConnectorEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  async findByProvider(providerSlug: string): Promise<ConnectorEntity[]> {
    return this.repo.find({ where: { providerSlug }, order: { createdAt: 'DESC' } });
  }

  async create(data: ConnectorCreateData): Promise<ConnectorEntity> {
    const entity = this.repo.create(data as DeepPartial<ConnectorEntity>);
    return this.repo.save(entity);
  }

  async update(id: string, data: Partial<ConnectorCreateData>): Promise<void> {
    await this.repo.update(id, data as any);
  }

  async updateStatus(id: string, status: ConnectorStatus): Promise<void> {
    await this.repo.update(id, { status } as any);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}
