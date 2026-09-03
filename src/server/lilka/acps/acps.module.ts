import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AcpStreamPort } from '@/server/lilka/messages/domain/contracts/acp-stream.port';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import { AcpProviderEntity } from './domain/entities/acp-provider.entity';
import { AcpProviderRepository } from './domain/repositories/acp-provider.repository';
import { AcpInstallService } from './domain/services/acp-install.service';
import { AcpRegistryService } from './domain/services/acp-registry.service';
import { CreateAcpProviderUseCase } from './domain/use-cases/create-acp-provider.use-case';
import { DeleteAcpProviderUseCase } from './domain/use-cases/delete-acp-provider.use-case';
import { InstallFromRegistryUseCase } from './domain/use-cases/install-from-registry.use-case';
import { LoginAcpProviderUseCase } from './domain/use-cases/login-acp-provider.use-case';
import { QueryAcpProviderByIdUseCase } from './domain/use-cases/query-acp-provider-by-id.use-case';
import { QueryAcpProvidersUseCase } from './domain/use-cases/query-acp-providers.use-case';
import { QueryAcpRegistryUseCase } from './domain/use-cases/query-acp-registry.use-case';
import { TestAcpProviderUseCase } from './domain/use-cases/test-acp-provider.use-case';
import { UpdateAcpProviderUseCase } from './domain/use-cases/update-acp-provider.use-case';
import { AcpRouter } from './inbound/routers/acp.router';
import { AcpProviderRepositoryAdapter } from './outbound/adapters/acp-provider.repository.adapter';
import { AcpContextWindowMigrationSeed } from './outbound/seed/acp-context-window-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([AcpProviderEntity]), ToolsModule, forwardRef(() => MessagesModule)],
  providers: [
    WorkspaceCommandSafetyService,
    AcpRouter,
    { provide: AcpProviderRepository, useClass: AcpProviderRepositoryAdapter },
    AcpRegistryService,
    AcpInstallService,
    QueryAcpProvidersUseCase,
    QueryAcpProviderByIdUseCase,
    QueryAcpRegistryUseCase,
    CreateAcpProviderUseCase,
    UpdateAcpProviderUseCase,
    DeleteAcpProviderUseCase,
    InstallFromRegistryUseCase,
    LoginAcpProviderUseCase,
    TestAcpProviderUseCase,
    AcpProcessManager,
    AcpStreamAdapter,
    AcpContextWindowMigrationSeed,
    { provide: AcpStreamPort, useExisting: AcpStreamAdapter },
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
