import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemBehaviorSettingEntity } from './domain/entities/system-behavior-setting.entity';
import { SystemBehaviorService } from './domain/services/system-behavior.service';
import { SystemBehaviorRouter } from './inbound/routers/system-behavior.router';
import { SystemBehaviorMigrationSeed } from './outbound/seed/system-behavior-migration.seed';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SystemBehaviorSettingEntity])],
  providers: [SystemBehaviorMigrationSeed, SystemBehaviorService, SystemBehaviorRouter],
  exports: [SystemBehaviorService],
})
export class SystemBehaviorsModule {}
