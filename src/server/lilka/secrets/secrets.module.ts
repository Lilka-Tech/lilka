import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { LocalSecretCacheEntity } from './domain/entities/local-secret-cache.entity';
import { LocalSecretVaultEntity } from './domain/entities/local-secret-vault.entity';
import { CloudSecretClientPort } from './domain/ports/cloud-secret-client.port';
import { SafeStoragePort } from './domain/ports/safe-storage.port';
import { LinkVerificationService } from './domain/services/link-verification.service';
import { LocalSecretCacheService } from './domain/services/local-secret-cache.service';
import { LocalSecretVaultService } from './domain/services/local-secret-vault.service';
import { SecretDirectoryPort, SecretRuntimeResolverService } from './domain/services/secret-runtime-resolver.service';
import { UnconfiguredSecretDirectory } from './outbound/adapters/unconfigured-secret-directory.adapter';
import { LocalSecretRouter } from './inbound/routers/local-secret.router';
import { DesktopSafeStorageAdapter } from './outbound/adapters/desktop-safe-storage.adapter';
import { UnconfiguredCloudSecretClient } from './outbound/adapters/unconfigured-cloud-secret-client.adapter';
import { LocalSecretCacheMigrationSeed } from './outbound/seed/local-secret-cache-migration.seed';

@Module({
  imports: [UserSettingsModule, TypeOrmModule.forFeature([LocalSecretCacheEntity, LocalSecretVaultEntity])],
  providers: [
    LocalSecretCacheMigrationSeed,
    LocalSecretCacheService,
    LocalSecretVaultService,
    LinkVerificationService,
    LocalSecretRouter,
    SecretRuntimeResolverService,
    { provide: SecretDirectoryPort, useClass: UnconfiguredSecretDirectory },
    { provide: SafeStoragePort, useClass: DesktopSafeStorageAdapter },
    { provide: CloudSecretClientPort, useClass: UnconfiguredCloudSecretClient },
  ],
  exports: [LocalSecretCacheMigrationSeed, LocalSecretCacheService, LocalSecretVaultService, LinkVerificationService, SecretRuntimeResolverService],
})
export class SecretsModule {}
