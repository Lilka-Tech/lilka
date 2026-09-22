import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { FreeAcpCatalogRepository, FreeModelCatalogRepository } from '../../domain/repositories/free-model-catalog.repository';

@Injectable()
export class TypeOrmFreeModelCatalogRepository extends FreeModelCatalogRepository {
  constructor(@InjectRepository(ModelEntity) private readonly repository: Repository<ModelEntity>) {
    super();
  }

  find(options: { relations: { provider: true } }): Promise<ModelEntity[]> {
    return this.repository.find(options);
  }
}

@Injectable()
export class TypeOrmFreeAcpCatalogRepository extends FreeAcpCatalogRepository {
  constructor(@InjectRepository(AcpProviderEntity) private readonly repository: Repository<AcpProviderEntity>) {
    super();
  }

  find(): Promise<AcpProviderEntity[]> {
    return this.repository.find();
  }
}
