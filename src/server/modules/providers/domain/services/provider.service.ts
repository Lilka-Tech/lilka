import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { CreateProviderInput, UpdateProviderInput } from '../../inbound/dtos/provider.dtos';
import { ProviderEntity } from '../entities/provider.entity';

@Injectable()
export class ProviderService {
  constructor(
    @InjectRepository(ProviderEntity)
    private readonly repository: Repository<ProviderEntity>,
  ) {}

  async queryProviders(): Promise<ProviderEntity[]> {
    return this.repository.find();
  }

  async queryProviderById(id: string): Promise<ProviderEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async createProvider(data: CreateProviderInput): Promise<ProviderEntity> {
    const provider = this.repository.create(data);
    return this.repository.save(provider);
  }

  async updateProvider(data: UpdateProviderInput): Promise<ProviderEntity | null> {
    await this.repository.update(data.id, data);
    return this.queryProviderById(data.id);
  }

  async deleteProvider(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }
}
