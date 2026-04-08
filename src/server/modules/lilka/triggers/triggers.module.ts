import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/modules/lilka/agencies/agency.module';
import { TasksModule } from '@/server/modules/lilka/tasks/tasks.module';
import { TriggerEntity } from './domain/entities/trigger.entity';
import { TriggerService } from './domain/services/trigger.service';
import { TriggerRouter } from './inbound/routers/trigger.router';
import { TriggerWatcherAdapter } from './outbound/adapters/trigger-watcher.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([TriggerEntity]), TasksModule, AgencyModule],
  providers: [TriggerRouter, TriggerService, TriggerWatcherAdapter],
  exports: [TriggerService],
})
export class TriggersModule {}
