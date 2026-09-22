import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LocalSecretCacheEntity } from './domain/entities/local-secret-cache.entity';
import { CloudSecretClientPort } from './domain/ports/cloud-secret-client.port';
import { SafeStoragePort } from './domain/ports/safe-storage.port';
import { LinkVerificationService } from './domain/services/link-verification.service';
import { LocalSecretCacheService } from './domain/services/local-secret-cache.service';
import { SecretDirectoryPort, SecretRuntimeResolverService } from './domain/services/secret-runtime-resolver.service';
import { ElectronSafeStorageAdapter } from './outbound/adapters/electron-safe-storage.adapter';
import { UnconfiguredCloudSecretClient } from './outbound/adapters/unconfigured-cloud-secret-client.adapter';
import { UnconfiguredSecretDirectory } from './outbound/adapters/unconfigured-secret-directory.adapter';
import { LocalSecretCacheMigrationSeed } from './outbound/seed/local-secret-cache-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([LocalSecretCacheEntity])],
  providers: [
    LocalSecretCacheMigrationSeed,
    LocalSecretCacheService,
    LinkVerificationService,
    SecretRuntimeResolverService,
    { provide: SafeStoragePort, useClass: ElectronSafeStorageAdapter },
    { provide: CloudSecretClientPort, useClass: UnconfiguredCloudSecretClient },
    { provide: SecretDirectoryPort, useClass: UnconfiguredSecretDirectory },
  ],
  exports: [LocalSecretCacheMigrationSeed, LocalSecretCacheService, LinkVerificationService, SecretRuntimeResolverService],
})
export class SecretsModule {}
