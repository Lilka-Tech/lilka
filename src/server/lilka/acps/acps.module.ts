import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { AcpProviderEntity } from './domain/entities/acp-provider.entity';
import { AcpProviderRepository } from './domain/repositories/acp-provider.repository';
import { CreateAcpProviderUseCase } from './domain/use-cases/create-acp-provider.use-case';
import { DeleteAcpProviderUseCase } from './domain/use-cases/delete-acp-provider.use-case';
import { QueryAcpProviderByIdUseCase } from './domain/use-cases/query-acp-provider-by-id.use-case';
import { QueryAcpProvidersUseCase } from './domain/use-cases/query-acp-providers.use-case';
import { UpdateAcpProviderUseCase } from './domain/use-cases/update-acp-provider.use-case';
import { AcpRouter } from './inbound/routers/acp.router';
import { AcpProviderRepositoryAdapter } from './outbound/adapters/acp-provider.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([AcpProviderEntity]), ToolsModule],
  providers: [
    AcpRouter,
    { provide: AcpProviderRepository, useClass: AcpProviderRepositoryAdapter },
    QueryAcpProvidersUseCase,
    QueryAcpProviderByIdUseCase,
    CreateAcpProviderUseCase,
    UpdateAcpProviderUseCase,
    DeleteAcpProviderUseCase,
    AcpProcessManager,
    AcpStreamAdapter,
  ],
  exports: [
    AcpProviderRepository,
    QueryAcpProvidersUseCase,
    QueryAcpProviderByIdUseCase,
    CreateAcpProviderUseCase,
    UpdateAcpProviderUseCase,
    DeleteAcpProviderUseCase,
  ],
})
export class AcpsModule {}
