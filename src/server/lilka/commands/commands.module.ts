import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommandEntity } from './domain/entities/command.entity';
import { CommandRepository } from './domain/repositories/command.repository';
import { CreateCommandUseCase } from './domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from './domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from './domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from './domain/use-cases/query-commands.use-case';
import { QueryCommandsByAgentIdUseCase } from './domain/use-cases/query-commands-by-agent-id.use-case';
import { QueryCommandsByAgentNamesUseCase } from './domain/use-cases/query-commands-by-agent-names.use-case';
import { UpdateCommandUseCase } from './domain/use-cases/update-command.use-case';
import { CommandRouter } from './inbound/routers/command.router';

@Module({
  imports: [TypeOrmModule.forFeature([CommandEntity])],
  providers: [
    CommandRouter,
    CommandRepository,
    QueryCommandsUseCase,
    QueryCommandByIdUseCase,
    QueryCommandsByAgentIdUseCase,
    QueryCommandsByAgentNamesUseCase,
    CreateCommandUseCase,
    UpdateCommandUseCase,
    DeleteCommandUseCase,
  ],
  exports: [QueryCommandsUseCase, QueryCommandByIdUseCase, QueryCommandsByAgentIdUseCase, QueryCommandsByAgentNamesUseCase, CreateCommandUseCase],
})
export class CommandsModule {}
