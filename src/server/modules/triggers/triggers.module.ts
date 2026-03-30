import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/modules/agencies/agency.module';
import { MessagesModule } from '@/server/modules/messages/messages.module';
import { TriggerEntity } from './domain/entities/trigger.entity';
import { TriggerService } from './domain/services/trigger.service';
import { TriggerRouter } from './inbound/routers/trigger.router';
import { TriggerWatcherAdapter } from './outbound/adapters/trigger-watcher.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([TriggerEntity]), MessagesModule, AgencyModule],

  providers: [TriggerRouter, TriggerService, TriggerWatcherAdapter],
})
export class TriggersModule {}
