import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { ActivityMessageService } from './application/services/activity-message.service';
import { SystemBehaviorSettingEntity } from './domain/entities/system-behavior-setting.entity';
import { SystemBehaviorRouter } from './inbound/routers/system-behavior.router';
import { SystemBehaviorMigrationSeed } from './outbound/seed/system-behavior-migration.seed';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SystemBehaviorSettingEntity, TriggerEntity, AgencyEntity])],
  providers: [AiPort, CustomOpenAiCompatibleProviderFactory, ActivityMessageService, SystemBehaviorMigrationSeed, SystemBehaviorService, SystemBehaviorRouter],
  exports: [SystemBehaviorService, SystemBehaviorMigrationSeed],
})
export class SystemBehaviorsModule {}
