import type { DeepPartial } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';

export abstract class AcpProviderRepository {
  abstract findAll(): Promise<AcpProviderEntity[]>;
  abstract findByIds(ids: UUID[]): Promise<AcpProviderEntity[]>;
  abstract findById(id: UUID): Promise<AcpProviderEntity>;
  abstract create(data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity>;
  abstract updateIfUnchanged(id: UUID, expected: AcpProviderEntity, data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity>;
  abstract update(id: UUID, data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity>;
  abstract findByRegistryId(registryId: string): Promise<AcpProviderEntity | null>;
  abstract delete(
    id: UUID,
    commitWithInstall?: (provider: AcpProviderEntity, commit: () => Promise<AcpProviderEntity>, removeInstall: boolean) => Promise<AcpProviderEntity>,
  ): Promise<AcpProviderEntity>;
}
