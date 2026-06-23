import type { DeepPartial } from 'typeorm';
import type { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { UUID } from '@/server/shared/types/uuid';

export abstract class AgencyUpdateContract {
  abstract update(id: UUID, data: DeepPartial<AgencyEntity>): Promise<AgencyEntity>;
}
