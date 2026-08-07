import { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyEntity } from '../entities/agency.entity';

export abstract class AgencyRepository {
  abstract findAll(): Promise<AgencyEntity[]>;
  abstract findByProjectId(projectId: UUID): Promise<AgencyEntity[]>;
  abstract findById(id: UUID): Promise<AgencyEntity>;
  abstract findAgenciesByIds(ids: UUID[]): Promise<AgencyEntity[]>;
  abstract create(data: DeepPartial<AgencyEntity>): Promise<AgencyEntity>;
  abstract update(id: UUID, data: DeepPartial<AgencyEntity>): Promise<AgencyEntity>;
  abstract delete(id: UUID): Promise<AgencyEntity>;
}
