import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import { AcpDelegationReceiptsService } from './domain/services/acp-delegation-receipts.service';
import { AcpDelegationInvocationEntity } from './domain/entities/acp-delegation-invocation.entity';
import { AcpDelegationSchemaMigrationSeed } from './outbound/seed/acp-delegation-schema-migration.seed';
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
import { RemoveProfileAcpBindingsSeed } from './outbound/seed/remove-profile-acp-bindings.seed';

@Module({
  imports: [TypeOrmModule.forFeature([AcpProviderEntity, AcpDelegationInvocationEntity]), ToolsModule, forwardRef(() => MessagesModule)],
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
    AcpContextWindowMigrationSeed,
    RemoveProfileAcpBindingsSeed,
    AcpDelegationSchemaMigrationSeed,
    AcpDelegationReceiptsService,
  ],
  exports: [
    AcpProviderRepository,
    AcpRegistryService,
    QueryAcpProvidersUseCase,
    QueryAcpProviderByIdUseCase,
    CreateAcpProviderUseCase,
    UpdateAcpProviderUseCase,
    DeleteAcpProviderUseCase,
    InstallFromRegistryUseCase,
    LoginAcpProviderUseCase,
  ],
})
export class AcpsModule {}
