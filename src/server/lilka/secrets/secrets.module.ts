import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { LocalSecretCacheEntity } from './domain/entities/local-secret-cache.entity';
import { LocalSecretVaultEntity } from './domain/entities/local-secret-vault.entity';
import { CloudSecretClientPort } from './domain/ports/cloud-secret-client.port';
import { SafeStoragePort } from './domain/ports/safe-storage.port';
import { ExternalVaultSyncService } from './domain/services/external-vault-sync.service';
import { LinkVerificationService } from './domain/services/link-verification.service';
import { LocalSecretCacheService } from './domain/services/local-secret-cache.service';
import { LocalSecretVaultService } from './domain/services/local-secret-vault.service';
import { RemotePlatformSessionService } from './domain/services/remote-platform-session.service';
import { RemotePlatformTransport } from './domain/services/remote-platform-transport.service';
import { SecretDirectoryPort, SecretRuntimeResolverService } from './domain/services/secret-runtime-resolver.service';
import { LocalSecretRouter } from './inbound/routers/local-secret.router';
import { RemoteSessionRouter } from './inbound/routers/remote-session.router';
import { VaultProviderRouter } from './inbound/routers/vault-provider.router';
import { DesktopSafeStorageAdapter } from './outbound/adapters/desktop-safe-storage.adapter';
import { HttpCloudSecretsAdapter } from './outbound/adapters/http-cloud-secrets.adapter';

@Module({
  imports: [UserSettingsModule, TypeOrmModule.forFeature([LocalSecretCacheEntity, LocalSecretVaultEntity, ProjectEntity])],
  providers: [
    LocalSecretCacheService,
    LocalSecretVaultService,
    ExternalVaultSyncService,
    LinkVerificationService,
    LocalSecretRouter,
    VaultProviderRouter,
    RemoteSessionRouter,
    RemotePlatformSessionService,
    RemotePlatformTransport,
    HttpCloudSecretsAdapter,
    SecretRuntimeResolverService,
    { provide: SecretDirectoryPort, useExisting: HttpCloudSecretsAdapter },
    { provide: SafeStoragePort, useClass: DesktopSafeStorageAdapter },
    { provide: CloudSecretClientPort, useExisting: HttpCloudSecretsAdapter },
  ],
  exports: [
    RemotePlatformSessionService,
    RemotePlatformTransport,
    LocalSecretCacheService,
    LocalSecretVaultService,
    LinkVerificationService,
    SecretRuntimeResolverService,
  ],
})
export class SecretsModule {}
