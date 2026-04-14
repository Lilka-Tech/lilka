import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { CommandServiceContract } from './domain/contracts/command-service.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { CommandEntity } from './domain/entities/command.entity';
import { CommandsRepository } from './domain/repositories/commands.repository';
import { CommandService } from './domain/services/command.service';
import { CommandFormatter } from './inbound/formatters/command.formatter';
import { CommandRouter } from './inbound/routers/command.router';
import { CommandAdapter } from './outbound/adapters/command.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([CommandEntity]), EventsModule],

  providers: [
    CommandRouter,
    CommandsRepository,
    CommandService,
    CommandFormatter,
    CommandAdapter,
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: CommandServiceContract,
      useClass: CommandAdapter,
    },
  ],
  exports: [CommandService, CommandServiceContract],
})
export class CommandsModule {}
