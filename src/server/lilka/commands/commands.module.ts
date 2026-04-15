import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { CommandServiceContract } from './domain/contracts/command-service.contract';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { CommandEntity } from './domain/entities/command.entity';
import { CommandsRepository } from './domain/repositories/commands.repository';
import { CreateCommandUseCase } from './domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from './domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from './domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from './domain/use-cases/query-commands.use-case';
import { QueryCommandsByAgentUseCase } from './domain/use-cases/query-commands-by-agent.use-case';
import { UpdateCommandUseCase } from './domain/use-cases/update-command.use-case';
import { CommandFormatter } from './inbound/formatters/command.formatter';
import { CommandRouter } from './inbound/routers/command.router';
import { CommandAdapter } from './outbound/adapters/command.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([CommandEntity]), EventsModule],

  providers: [
    CommandRouter,
    CommandsRepository,
    QueryCommandsUseCase,
    QueryCommandByIdUseCase,
    QueryCommandsByAgentUseCase,
    CreateCommandUseCase,
    UpdateCommandUseCase,
    DeleteCommandUseCase,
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
  exports: [
    QueryCommandsUseCase,
    QueryCommandByIdUseCase,
    QueryCommandsByAgentUseCase,
    CreateCommandUseCase,
    UpdateCommandUseCase,
    DeleteCommandUseCase,
    CommandServiceContract,
  ],
})
export class CommandsModule {}
