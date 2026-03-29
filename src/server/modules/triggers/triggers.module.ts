import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TriggerEntity } from './domain/entities/trigger.entity';
import { TriggerService } from './domain/services/trigger.service';
import { TriggerRouter } from './inbound/routers/trigger.router';
import { TriggerWatcherAdapter } from './outbound/adapters/trigger-watcher.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([TriggerEntity])],

  providers: [TriggerRouter, TriggerService, TriggerWatcherAdapter],
})
export class TriggersModule {}
