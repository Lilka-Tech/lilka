import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { getLoggerToken, type PinoLogger } from 'nestjs-pino';
import { LocalSecretCacheEntity } from './domain/entities/local-secret-cache.entity';
import { CloudSecretClientPort } from './domain/ports/cloud-secret-client.port';
import { SafeStoragePort } from './domain/ports/safe-storage.port';
import { LinkVerificationService } from './domain/services/link-verification.service';
import { LocalSecretCacheService } from './domain/services/local-secret-cache.service';
import { ElectronSafeStorageAdapter } from './outbound/adapters/electron-safe-storage.adapter';
import { UnconfiguredCloudSecretClient } from './outbound/adapters/unconfigured-cloud-secret-client.adapter';
import { LocalSecretCacheMigrationSeed } from './outbound/seed/local-secret-cache-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([LocalSecretCacheEntity])],
  providers: [
    LocalSecretCacheMigrationSeed,
    LocalSecretCacheService,
    {
      provide: LinkVerificationService,
      useFactory: (cloud: CloudSecretClientPort, cache: LocalSecretCacheService, logger: PinoLogger) => new LinkVerificationService(cloud, cache, logger),
      inject: [CloudSecretClientPort, LocalSecretCacheService, getLoggerToken(LinkVerificationService.name)],
    },
    { provide: SafeStoragePort, useClass: ElectronSafeStorageAdapter },
    { provide: CloudSecretClientPort, useClass: UnconfiguredCloudSecretClient },
  ],
})
export class SecretsModule {}
