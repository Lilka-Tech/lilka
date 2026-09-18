import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LocalSecretCacheEntity } from './domain/entities/local-secret-cache.entity';
import { SafeStoragePort } from './domain/ports/safe-storage.port';
import { LocalSecretCacheService } from './domain/services/local-secret-cache.service';
import { ElectronSafeStorageAdapter } from './outbound/adapters/electron-safe-storage.adapter';
import { LocalSecretCacheMigrationSeed } from './outbound/seed/local-secret-cache-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([LocalSecretCacheEntity])],
  providers: [LocalSecretCacheMigrationSeed, LocalSecretCacheService, { provide: SafeStoragePort, useClass: ElectronSafeStorageAdapter }],
  exports: [LocalSecretCacheMigrationSeed, LocalSecretCacheService],
})
export class SecretsModule {}
