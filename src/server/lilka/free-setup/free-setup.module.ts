import { Module } from '@nestjs/common';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { AcpProviderRepository } from '@/server/lilka/acps/domain/repositories/acp-provider.repository';
import { AcpRegistryService } from '@/server/lilka/acps/domain/services/acp-registry.service';
import { InstallFromRegistryUseCase } from '@/server/lilka/acps/domain/use-cases/install-from-registry.use-case';
import { LoginAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/login-acp-provider.use-case';
import { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { FreeSetupOrchestrator } from './domain/services/free-setup-orchestrator.service';
import { FreeSetupRouter } from './inbound/routers/free-setup.router';

/**
 * Composes the existing provider/OAuth/ACP capabilities into the single
 * "Configurar Lilka Free" wizard surface. It is a leaf module: nothing imports
 * it back, so pulling in AcpsModule (which reaches Messages -> CognitiveRuntime)
 * introduces no dependency cycle.
 */
@Module({
  imports: [ProvidersModule, OAuthConnectionsModule, AcpsModule],
  providers: [
    {
      provide: FreeSetupOrchestrator,
      useFactory: (
        logger: PinoLogger,
        providers: ProvidersRepository,
        updateProvider: UpdateProviderUseCase,
        acpRegistry: AcpRegistryService,
        acpProviders: AcpProviderRepository,
        installFromRegistry: InstallFromRegistryUseCase,
        loginAcpUseCase: LoginAcpProviderUseCase,
        oauthConnections: OAuthConnectionsRepository,
        connectOAuth: ConnectOAuthUseCase,
      ) =>
        new FreeSetupOrchestrator(
          logger,
          providers,
          updateProvider,
          acpRegistry,
          acpProviders,
          installFromRegistry,
          loginAcpUseCase,
          oauthConnections,
          connectOAuth,
        ),
      inject: [
        getLoggerToken(FreeSetupOrchestrator.name),
        ProvidersRepository,
        UpdateProviderUseCase,
        AcpRegistryService,
        AcpProviderRepository,
        InstallFromRegistryUseCase,
        LoginAcpProviderUseCase,
        OAuthConnectionsRepository,
        ConnectOAuthUseCase,
      ],
    },
    FreeSetupRouter,
  ],
})
export class FreeSetupModule {}
