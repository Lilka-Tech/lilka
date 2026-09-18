import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LocalSecretCacheEntity } from './domain/entities/local-secret-cache.entity';
import { LocalSecretCacheMigrationSeed } from './outbound/seed/local-secret-cache-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([LocalSecretCacheEntity])],
  providers: [LocalSecretCacheMigrationSeed],
  exports: [LocalSecretCacheMigrationSeed],
})
export class SecretsModule {}
